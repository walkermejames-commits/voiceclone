from __future__ import annotations

from datetime import datetime, timedelta, timezone

from services.voice_server.audio import sha256_hex
from services.voice_server.tests.helpers import assert_error, consent_json, enroll, pcm_tone


def test_enrollment_requires_consent_json(app_client):
    _app, client, _settings = app_client
    response = client.post(
        "/v1/voices",
        data={"profileName": "No Consent"},
        files=[("samples", ("clip.wav", pcm_tone(), "audio/wav"))],
    )
    assert_error(response, "INVALID_REQUEST", 400)


def test_enrollment_rejects_malformed_consent(app_client):
    _app, client, _settings = app_client
    response = client.post(
        "/v1/voices",
        data={"profileName": "Bad", "consentRecord": "{not-json"},
        files=[("samples", ("clip.wav", pcm_tone(), "audio/wav"))],
    )
    assert_error(response, "INVALID_REQUEST")


def test_enrollment_rejects_missing_subject(app_client):
    _app, client, _settings = app_client
    wav = pcm_tone()
    response = client.post(
        "/v1/voices",
        data={
            "profileName": "Bad",
            "consentRecord": consent_json([sha256_hex(wav)], subject=""),
        },
        files=[("samples", ("clip.wav", wav, "audio/wav"))],
    )
    assert_error(response, "INVALID_REQUEST")


def test_enrollment_rejects_revoked_consent(app_client):
    _app, client, _settings = app_client
    response = enroll(
        client,
        revocation={
            "state": "revoked",
            "revokedAt": datetime.now(timezone.utc).isoformat(),
            "reason": "withdrawn",
        },
    )
    assert_error(response, "CONSENT_REVOKED", 409)


def test_enrollment_rejects_expired_consent(app_client):
    _app, client, _settings = app_client
    expired = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    response = enroll(client, expiresAt=expired)
    assert_error(response, "CONSENT_REQUIRED", 409)


def test_enrollment_rejects_missing_synthesis_use(app_client):
    _app, client, _settings = app_client
    response = enroll(client, allowedUses=["evaluation"])
    assert_error(response, "CONSENT_REQUIRED", 409)


def test_enrollment_rejects_hash_mismatch(app_client):
    _app, client, _settings = app_client
    response = enroll(client, sourceHashes=["a" * 64])
    assert_error(response, "INVALID_REQUEST", 400)


def test_confirmed_consent_enrolls(app_client):
    _app, client, _settings = app_client
    response = enroll(client)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["consent"]["revocation"]["state"] == "active"
    assert "local-synthesis" in body["consent"]["allowedUses"]
    assert body["enrollmentState"] == "ready"
