from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from services.voice_server.audio import sha256_hex, wrap_pcm_wav


def pcm_tone(duration_ms: int = 250, sample_rate: int = 24000, amplitude: int = 12000) -> bytes:
    frame_count = max(1, int(sample_rate * duration_ms / 1000))
    pcm = bytearray()
    for index in range(frame_count):
        value = amplitude if (index // 20) % 2 == 0 else -amplitude
        pcm.extend(int(value).to_bytes(2, "little", signed=True))
    return wrap_pcm_wav(bytes(pcm), sample_rate=sample_rate)


def consent_payload(source_hashes: list[str], **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "subject": "Synthetic Subject",
        "confirmer": "studio-operator",
        "confirmedAt": datetime.now(timezone.utc).isoformat(),
        "evidenceReference": "studio://consent/synthetic",
        "allowedUses": ["local-synthesis", "evaluation"],
        "expiresAt": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
        "revocation": {"state": "active", "revokedAt": None, "reason": None},
        "sourceHashes": source_hashes,
    }
    payload.update(overrides)
    return payload


def consent_json(source_hashes: list[str], **overrides: Any) -> str:
    return json.dumps(consent_payload(source_hashes, **overrides))


def enroll(client, wav: bytes | None = None, name: str = "Test Voice", **consent_overrides: Any):
    audio = wav or pcm_tone()
    hashes = consent_overrides.pop("sourceHashes", [sha256_hex(audio)])
    files = [("samples", ("clip.wav", audio, "audio/wav"))]
    data = {"profileName": name, "consentRecord": consent_json(hashes, **consent_overrides)}
    return client.post("/v1/voices", data=data, files=files)


def wait_job(client, job_id: str, timeout: float = 3.0, headers: dict[str, str] | None = None) -> dict[str, Any]:
    deadline = time.time() + timeout
    last: dict[str, Any] | None = None
    while time.time() < deadline:
        response = client.get(f"/v1/jobs/{job_id}", headers=headers)
        last = response.json()
        if response.status_code == 200 and last.get("state") in {"succeeded", "failed", "cancelled"}:
            return last
        time.sleep(0.02)
    raise AssertionError(f"job {job_id} did not finish: {last}")


def synthesis_body(voice_id: str, **overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "requestId": str(uuid.uuid4()),
        "projectId": "project_01",
        "voiceId": voice_id,
        "text": "The lane was empty.",
        "language": "en",
        "seed": 7,
        "controls": {"emotion": "neutral", "pace": "normal", "pitch": "normal", "energy": "normal"},
        "output": {"format": "wav", "sampleRateHz": 24000, "channels": 1, "bitDepth": 16},
    }
    body.update(overrides)
    return body


def assert_error(response, code: str, status: int | None = None) -> None:
    payload = response.json()
    assert "error" in payload, payload
    assert payload["error"]["code"] == code, payload
    assert "message" in payload["error"]
    assert "retryable" in payload["error"]
    assert isinstance(payload["error"]["retryable"], bool)
    if status is not None:
        assert response.status_code == status, response.text
    assert "traceback" not in response.text.lower()
    blob = response.text.lower()
    assert "/users/" not in blob
    assert "\\users\\" not in blob
