from __future__ import annotations

import json
import os
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID

from services.voice_server.audio import WavInfo
from services.voice_server.errors import (
    CONSENT_REVOKED,
    JOB_NOT_FOUND,
    REQUEST_ID_CONFLICT,
    VOICE_NOT_FOUND,
    GatewayError,
)
from services.voice_server.ids import require_job_id, require_voice_id, safe_child
from services.voice_server.schemas import ConsentRecord, EngineCapabilities, EngineIdentity


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def utc_stamp(value: datetime | None = None) -> str:
    current = value or utcnow()
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    return current.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def atomic_write_bytes(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "wb") as handle:
        handle.write(data)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(tmp, path)


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    encoded = json.dumps(payload, indent=2, sort_keys=True, default=_json_default).encode("utf-8")
    atomic_write_bytes(path, encoded)


def _json_default(value: object) -> object:
    if isinstance(value, datetime):
        return utc_stamp(value)
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, Path):
        raise TypeError("filesystem paths cannot be serialized")
    raise TypeError(f"Unsupported JSON value: {type(value)!r}")


def read_json(path: Path) -> dict[str, Any]:
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


class Store:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.voices_dir = root / "voices"
        self.jobs_dir = root / "jobs"
        self.quarantine_dir = root / "quarantine"
        self.tmp_dir = root / "tmp"
        self.audit_dir = root / "audit"
        self.requests_dir = root / "requests"
        self.tombstones_dir = root / "tombstones"
        self._lock = threading.RLock()

    def quarantine_path(self) -> Path:
        from uuid import uuid4

        return self.quarantine_dir / uuid4().hex

    def discard_quarantine(self, path: Path | None) -> None:
        if path is None:
            return
        path.unlink(missing_ok=True)

    def commit_voice(self, voice_id: str, payload: dict[str, Any], samples: list[tuple[str, bytes]]) -> None:
        voice_id = require_voice_id(voice_id)
        staging = self.tmp_dir / f"enroll-{voice_id}"
        destination = safe_child(self.voices_dir, voice_id)
        if staging.exists():
            shutil.rmtree(staging, ignore_errors=True)
        try:
            samples_dir = staging / "samples"
            samples_dir.mkdir(parents=True)
            for sample_id, data in samples:
                if Path(sample_id).name != sample_id or ".." in sample_id:
                    raise GatewayError("INVALID_REQUEST", "The identifier is invalid.")
                atomic_write_bytes(samples_dir / f"{sample_id}.wav", data)
            atomic_write_json(staging / "profile.json", payload)
            if destination.exists():
                raise GatewayError("INVALID_REQUEST", "The voice profile could not be stored.")
            os.replace(staging, destination)
        except Exception:
            shutil.rmtree(staging, ignore_errors=True)
            if destination.exists() and not (destination / "profile.json").is_file():
                shutil.rmtree(destination, ignore_errors=True)
            raise

    def load_voice(self, voice_id: str) -> dict[str, Any]:
        voice_id = require_voice_id(voice_id)
        path = safe_child(self.voices_dir, voice_id) / "profile.json"
        if not path.is_file():
            tombstone = self._tombstone_path(voice_id)
            if tombstone.is_file():
                raise GatewayError(CONSENT_REVOKED, "Consent for this voice has been revoked.")
            raise GatewayError(VOICE_NOT_FOUND, "The requested voice profile was not found.")
        return read_json(path)

    def load_voice_or_missing(self, voice_id: str) -> dict[str, Any]:
        voice_id = require_voice_id(voice_id)
        path = safe_child(self.voices_dir, voice_id) / "profile.json"
        if not path.is_file():
            raise GatewayError(VOICE_NOT_FOUND, "The requested voice profile was not found.")
        return read_json(path)

    def _tombstone_path(self, voice_id: str) -> Path:
        voice_id = require_voice_id(voice_id)
        return self.tombstones_dir / f"{voice_id}.json"

    def read_tombstone(self, voice_id: str) -> dict[str, Any] | None:
        path = self._tombstone_path(voice_id)
        if not path.is_file():
            return None
        return read_json(path)

    def list_jobs_for_voice(self, voice_id: str) -> list[str]:
        found: list[str] = []
        if not self.jobs_dir.exists():
            return found
        for job_dir in self.jobs_dir.iterdir():
            manifest = job_dir / "job.json"
            if not manifest.is_file():
                continue
            job = read_json(manifest)
            if job.get("voiceId") == voice_id:
                found.append(job["jobId"])
        return found

    def delete_voice(self, voice_id: str) -> dict[str, Any]:
        voice_id = require_voice_id(voice_id)
        with self._lock:
            existing_tombstone = self.read_tombstone(voice_id)
            live = safe_child(self.voices_dir, voice_id)
            if not live.exists() and existing_tombstone:
                return {**existing_tombstone, "outcome": "already-deleted"}
            if not live.exists():
                raise GatewayError(VOICE_NOT_FOUND, "The requested voice profile was not found.")
            affected = [
                job_id
                for job_id in self.list_jobs_for_voice(voice_id)
            ]
            queued_or_running: list[str] = []
            for job_id in affected:
                job = self.load_job(job_id)
                if job.get("state") in {"queued", "running"}:
                    queued_or_running.append(job_id)
                    now = utc_stamp()
                    job["state"] = "cancelled"
                    job["completedAt"] = now
                    job["updatedAt"] = now
                    job["cancellationRequestedAt"] = now
                    job["progress"] = {
                        "phase": "cancelled",
                        "percent": 100,
                        "message": "The job was cancelled because the voice was deleted.",
                    }
                    self.write_job(job)
            profile_path = live / "profile.json"
            profile = read_json(profile_path) if profile_path.is_file() else {"voiceId": voice_id}
            trash = self.tmp_dir / f"deleted-{voice_id}"
            os.replace(live, trash)
            shutil.rmtree(trash, ignore_errors=True)
            audit = {
                "voiceId": voice_id,
                "outcome": "deleted",
                "revokedAt": utc_stamp(),
                "affectedJobIds": affected,
            }
            atomic_write_json(self._tombstone_path(voice_id), audit)
            audit_log = self.audit_dir / "voice-deletes.jsonl"
            with open(audit_log, "a", encoding="utf-8") as handle:
                handle.write(json.dumps(audit) + "\n")
                handle.flush()
                os.fsync(handle.fileno())
            return audit

    def write_job(self, payload: dict[str, Any]) -> None:
        job_id = require_job_id(payload["jobId"])
        with self._lock:
            atomic_write_json(safe_child(self.jobs_dir, job_id) / "job.json", payload)

    def load_job(self, job_id: str) -> dict[str, Any]:
        job_id = require_job_id(job_id)
        path = safe_child(self.jobs_dir, job_id) / "job.json"
        if not path.is_file():
            raise GatewayError(JOB_NOT_FOUND, "The requested job was not found.")
        return read_json(path)

    def write_audio(self, job_id: str, wav_bytes: bytes) -> None:
        job_id = require_job_id(job_id)
        atomic_write_bytes(safe_child(self.jobs_dir, job_id) / "audio.wav", wav_bytes)

    def audio_path(self, job_id: str) -> Path:
        job_id = require_job_id(job_id)
        path = safe_child(self.jobs_dir, job_id) / "audio.wav"
        if not path.is_file():
            raise GatewayError(JOB_NOT_FOUND, "The requested job was not found.")
        return path

    def remember_request(self, request_id: str, job_id: str, fingerprint: str) -> None:
        atomic_write_json(
            self._request_path(request_id),
            {"requestId": request_id, "jobId": job_id, "fingerprint": fingerprint},
        )

    def _request_path(self, request_id: str) -> Path:
        UUID(request_id)
        if Path(request_id).name != request_id or ".." in request_id or "/" in request_id:
            raise GatewayError("INVALID_REQUEST", "The identifier is invalid.")
        return self.requests_dir / f"{request_id}.json"

    def lookup_request(self, request_id: str) -> dict[str, Any] | None:
        path = self._request_path(request_id)
        if not path.is_file():
            return None
        return read_json(path)

    def create_job_idempotent(
        self, request_id: str, fingerprint: str, job: dict[str, Any]
    ) -> tuple[dict[str, Any], bool]:
        with self._lock:
            existing = self.lookup_request(request_id)
            if existing:
                if existing["fingerprint"] != fingerprint:
                    raise GatewayError(
                        REQUEST_ID_CONFLICT,
                        "This requestId was already used with a different payload.",
                    )
                return self.load_job(existing["jobId"]), True
            self.write_job(job)
            self.remember_request(request_id, job["jobId"], fingerprint)
            return job, False

    def commit_job_if(self, job_id: str, expected_states: set[str], payload: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            current = self.load_job(job_id)
            if current.get("state") not in expected_states:
                return current
            self.write_job(payload)
            return payload

    def recover_jobs(self) -> list[str]:
        queued: list[str] = []
        if not self.jobs_dir.exists():
            return queued
        for job_dir in self.jobs_dir.iterdir():
            manifest = job_dir / "job.json"
            if not manifest.is_file():
                continue
            job = read_json(manifest)
            if job.get("state") == "running":
                now = utc_stamp()
                job["state"] = "failed"
                job["completedAt"] = now
                job["updatedAt"] = now
                job["error"] = {
                    "code": "ENGINE_UNAVAILABLE",
                    "message": "The job was interrupted by a server restart.",
                    "retryable": True,
                }
                job["progress"] = {
                    "phase": "failed",
                    "percent": 100,
                    "message": "The job was interrupted by a server restart.",
                }
                self.write_job(job)
            elif job.get("state") == "queued":
                queued.append(job["jobId"])
        return queued

    def leftover_enrollment_artifacts(self) -> list[Path]:
        leftovers: list[Path] = []
        if self.quarantine_dir.exists():
            leftovers.extend(path for path in self.quarantine_dir.iterdir() if path.is_file())
        if self.tmp_dir.exists():
            leftovers.extend(path for path in self.tmp_dir.iterdir() if path.name.startswith("enroll-"))
        if self.voices_dir.exists():
            for voice_dir in self.voices_dir.iterdir():
                if voice_dir.is_dir() and not (voice_dir / "profile.json").is_file():
                    leftovers.append(voice_dir)
        return leftovers


def build_voice_record(
    *,
    voice_id: str,
    profile_name: str,
    consent: ConsentRecord,
    source_hashes: list[str],
    engine: EngineIdentity,
    capability_snapshot: EngineCapabilities,
) -> dict[str, Any]:
    now = utc_stamp()
    consent_payload = consent.model_dump(mode="json")
    consent_payload["sourceHashes"] = source_hashes
    return {
        "voiceId": voice_id,
        "profileName": profile_name,
        "enrollmentState": "ready",
        "engine": engine.model_dump(mode="json"),
        "sourceHashes": source_hashes,
        "consent": consent_payload,
        "capabilitySnapshot": capability_snapshot.model_dump(mode="json"),
        "createdAt": now,
        "updatedAt": now,
    }


def sample_receipt(sample_id: str, info: WavInfo) -> dict[str, Any]:
    return {
        "sampleId": sample_id,
        "sha256": info.sha256,
        "durationMs": info.duration_ms,
        "sampleRateHz": info.sample_rate,
        "channels": info.channels,
        "bytes": info.byte_length,
    }
