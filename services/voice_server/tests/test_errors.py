from __future__ import annotations

from datetime import datetime, timedelta, timezone

from services.voice_server.tests.helpers import assert_error, enroll, synthesis_body


def test_error_envelope_is_stable(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/voices/not-a-valid")
    payload = response.json()
    assert set(payload.keys()) == {"error"}
    assert payload["error"]["code"]
    assert payload["error"]["message"]
    assert isinstance(payload["error"]["retryable"], bool)


def test_validation_error_uses_envelope(app_client):
    _app, client, _settings = app_client
    response = client.post("/v1/synthesis", json={"text": "missing fields"})
    assert_error(response, "INVALID_REQUEST", 400)


def test_synthesis_expired_consent_blocks_generation(client_factory):
    _app, client, _settings = client_factory()
    future = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    voice = enroll(client, expiresAt=future).json()
    store = _app.state.store
    record = store.load_voice_or_missing(voice["voiceId"])
    record["consent"]["expiresAt"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    from services.voice_server.persistence import atomic_write_json

    atomic_write_json(store.voices_dir / voice["voiceId"] / "profile.json", record)
    response = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    assert_error(response, "CONSENT_REQUIRED", 409)
