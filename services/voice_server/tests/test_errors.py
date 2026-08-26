from __future__ import annotations

from services.voice_server.tests.helpers import assert_error, enroll, synthesis_body


def test_error_envelope_is_stable(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/voices/not-a-valid")
    payload = response.json()
    assert set(payload.keys()) == {"error"}
    assert set(payload["error"].keys()) == {"code", "message"}
    assert payload["error"]["code"]
    assert payload["error"]["message"]


def test_validation_error_uses_envelope(app_client):
    _app, client, _settings = app_client
    response = client.post("/v1/synthesis", json={"text": "missing fields"})
    assert_error(response, "VALIDATION_ERROR", 422)


def test_synthesis_expired_consent_blocks_generation(client_factory):
    from datetime import datetime, timedelta, timezone

    _app, client, _settings = client_factory()
    future = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    voice = enroll(client, expiresAt=future).json()
    # Mutate stored consent to expire without going through enrollment checks.
    store = _app.state.store
    record = store.load_voice(voice["voiceId"])
    record["consent"]["raw"]["expiresAt"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    store.write_voice(record)
    response = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    assert_error(response, "CONSENT_EXPIRED", 403)
