from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from services.voice_server.audio import wrap_pcm_wav


def uid(prefix: str = "req") -> str:
    return f"{prefix}-{uuid.uuid4().hex[:16]}"


def pcm_tone(duration_ms: int = 250, sample_rate: int = 24000, amplitude: int = 12000) -> bytes:
    frame_count = max(1, int(sample_rate * duration_ms / 1000))
    pcm = bytearray()
    for index in range(frame_count):
        value = amplitude if (index // 20) % 2 == 0 else -amplitude
        pcm.extend(int(value).to_bytes(2, "little", signed=True))
    return wrap_pcm_wav(bytes(pcm), sample_rate=sample_rate)


def consent_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "subjectName": "Synthetic Subject",
        "subjectRole": "voice-owner",
        "confirmedBy": "studio-operator",
        "confirmedAt": datetime.now(timezone.utc).isoformat(),
        "evidenceReference": "studio://consent/synthetic",
        "allowedUses": ["enrollment", "synthesis", "evaluation"],
        "expiresAt": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
        "status": "confirmed",
        "revoked": False,
        "notes": "synthetic fixture",
    }
    payload.update(overrides)
    return payload


def consent_json(**overrides: Any) -> str:
    return json.dumps(consent_payload(**overrides))


def enroll(client, wav: bytes | None = None, name: str = "Test Voice", **consent_overrides: Any):
    files = [("samples", ("clip.wav", wav or pcm_tone(), "audio/wav"))]
    data = {"profileName": name, "consentRecord": consent_json(**consent_overrides)}
    return client.post("/v1/voices", data=data, files=files)


def wait_job(client, job_id: str, timeout: float = 3.0, headers: dict[str, str] | None = None) -> dict[str, Any]:
    deadline = time.time() + timeout
    last: dict[str, Any] | None = None
    while time.time() < deadline:
        response = client.get(f"/v1/jobs/{job_id}", headers=headers)
        last = response.json()
        if response.status_code == 200 and last.get("status") in {"succeeded", "failed", "cancelled"}:
            return last
        time.sleep(0.02)
    raise AssertionError(f"job {job_id} did not finish: {last}")


def synthesis_body(voice_id: str, **overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "requestId": uid(),
        "projectId": "project-demo",
        "voiceId": voice_id,
        "text": "The lane was empty.",
        "language": "en",
        "seed": 7,
        "controls": {},
        "output": {"format": "wav", "sampleRate": 24000, "channels": 1},
    }
    body.update(overrides)
    return body


def assert_error(response, code: str, status: int | None = None) -> None:
    payload = response.json()
    assert "error" in payload, payload
    assert payload["error"]["code"] == code, payload
    assert "message" in payload["error"]
    if status is not None:
        assert response.status_code == status, response.text
    assert "traceback" not in response.text.lower()
