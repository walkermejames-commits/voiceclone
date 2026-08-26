from __future__ import annotations

import json
import os
import shutil
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from services.voice_server.audio import WavInfo
from services.voice_server.errors import IDEMPOTENCY_CONFLICT, JOB_NOT_FOUND, VOICE_NOT_FOUND, GatewayError
from services.voice_server.schemas import ConsentRecord


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return uuid.uuid4().hex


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
        return value.isoformat()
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
        self._lock = threading.RLock()

    def quarantine_path(self) -> Path:
        return self.quarantine_dir / new_id()

    def promote_sample(self, source: Path, voice_id: str, sample_id: str) -> Path:
        destination = self.voices_dir / voice_id / "samples" / f"{sample_id}.wav"
        destination.parent.mkdir(parents=True, exist_ok=True)
        os.replace(source, destination)
        return destination

    def discard_quarantine(self, path: Path | None) -> None:
        if path is None:
            return
        path.unlink(missing_ok=True)

    def write_voice(self, payload: dict[str, Any]) -> None:
        voice_id = payload["voiceId"]
        with self._lock:
            atomic_write_json(self.voices_dir / voice_id / "profile.json", payload)

    def load_voice(self, voice_id: str) -> dict[str, Any]:
        path = self.voices_dir / voice_id / "profile.json"
        if not path.is_file():
            raise GatewayError(VOICE_NOT_FOUND, "The requested voice profile was not found.")
        return read_json(path)

    def delete_voice(self, voice_id: str) -> dict[str, Any]:
        with self._lock:
            live = self.voices_dir / voice_id
            profile_path = live / "profile.json"
            if not live.exists():
                raise GatewayError(VOICE_NOT_FOUND, "The requested voice profile was not found.")
            profile = (
                read_json(profile_path)
                if profile_path.is_file()
                else {"voiceId": voice_id, "sourceHashes": []}
            )
            trash = self.tmp_dir / f"deleted-voice-{voice_id}-{new_id()}"
            os.replace(live, trash)
            shutil.rmtree(trash, ignore_errors=True)
            profile["status"] = "deleted"
            profile["deletedAt"] = utcnow().isoformat()
            audit_path = self.audit_dir / "voice-deletes.jsonl"
            with open(audit_path, "a", encoding="utf-8") as handle:
                handle.write(
                    json.dumps(
                        {
                            "voiceId": voice_id,
                            "deletedAt": profile["deletedAt"],
                            "sourceHashes": profile.get("sourceHashes", []),
                        }
                    )
                    + "\n"
                )
                handle.flush()
                os.fsync(handle.fileno())
            return profile

    def write_job(self, payload: dict[str, Any]) -> None:
        job_id = payload["jobId"]
        with self._lock:
            atomic_write_json(self.jobs_dir / job_id / "job.json", payload)

    def load_job(self, job_id: str) -> dict[str, Any]:
        path = self.jobs_dir / job_id / "job.json"
        if not path.is_file():
            raise GatewayError(JOB_NOT_FOUND, "The requested job was not found.")
        return read_json(path)

    def write_audio(self, job_id: str, wav_bytes: bytes) -> None:
        atomic_write_bytes(self.jobs_dir / job_id / "audio.wav", wav_bytes)

    def audio_path(self, job_id: str) -> Path:
        path = self.jobs_dir / job_id / "audio.wav"
        if not path.is_file():
            raise GatewayError(JOB_NOT_FOUND, "The requested job was not found.")
        return path

    def remember_request(self, request_id: str, job_id: str, fingerprint: str) -> None:
        atomic_write_json(
            self.requests_dir / f"{request_id}.json",
            {"requestId": request_id, "jobId": job_id, "fingerprint": fingerprint},
        )

    def lookup_request(self, request_id: str) -> dict[str, Any] | None:
        path = self.requests_dir / f"{request_id}.json"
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
                        IDEMPOTENCY_CONFLICT,
                        "This requestId was already used with a different payload.",
                    )
                return self.load_job(existing["jobId"]), True
            self.write_job(job)
            self.remember_request(request_id, job["jobId"], fingerprint)
            return job, False

    def commit_job_if(self, job_id: str, expected_statuses: set[str], payload: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            current = self.load_job(job_id)
            if current.get("status") not in expected_statuses:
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
            if job.get("status") == "running":
                job["status"] = "failed"
                job["finishedAt"] = utcnow().isoformat()
                job["updatedAt"] = job["finishedAt"]
                job["error"] = {
                    "code": "ENGINE_UNAVAILABLE",
                    "message": "The job was interrupted by a server restart.",
                }
                job["progress"] = {
                    "percent": 100,
                    "stage": "failed",
                    "message": "The job was interrupted by a server restart.",
                }
                self.write_job(job)
            elif job.get("status") == "queued":
                queued.append(job["jobId"])
        return queued


def build_voice_record(
    *,
    voice_id: str,
    profile_name: str,
    consent: ConsentRecord,
    samples: list[dict[str, Any]],
    capabilities: dict[str, Any],
) -> dict[str, Any]:
    now = utcnow()
    hashes = [sample["sha256"] for sample in samples]
    return {
        "voiceId": voice_id,
        "profileName": profile_name,
        "status": "ready",
        "createdAt": now.isoformat(),
        "updatedAt": now.isoformat(),
        "engineId": capabilities["engineId"],
        "engineKind": capabilities["engineKind"],
        "sampleCount": len(samples),
        "sourceHashes": hashes,
        "samples": samples,
        "consent": {
            "status": consent.status,
            "allowedUses": consent.allowedUses,
            "expiresAt": consent.expiresAt.isoformat() if consent.expiresAt else None,
            "revoked": consent.revoked,
            "sourceHashes": hashes,
            "subjectRole": consent.subjectRole,
            "confirmedBy": consent.confirmedBy,
            "confirmedAt": consent.confirmedAt.isoformat(),
            "evidenceReference": consent.evidenceReference,
            "raw": consent.model_dump(mode="json"),
        },
        "capabilities": capabilities,
    }


def sample_receipt(sample_id: str, info: WavInfo) -> dict[str, Any]:
    return {
        "sampleId": sample_id,
        "sha256": info.sha256,
        "durationMs": info.duration_ms,
        "sampleRate": info.sample_rate,
        "channels": info.channels,
        "byteLength": info.byte_length,
    }
