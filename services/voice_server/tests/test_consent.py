from __future__ import annotations

from datetime import datetime, timedelta, timezone

from services.voice_server.tests.helpers import assert_error, enroll, pcm_tone


def test_enrollment_requires_consent_json(app_client):
    _app, client, _settings = app_client
    response = client.post(
        "/v1/voices",
        data={"profileName": "No Consent"},
        files=[("samples", ("clip.wav", pcm_tone(), "audio/wav"))],
    )
    assert_error(response, "VALIDATION_ERROR", 422)


def test_enrollment_rejects_malformed_consent(app_client):
    _app, client, _settings = app_client
    response = client.post(
        "/v1/voices",
        data={"profileName": "Bad", "consentRecord": "{not-json"},
        files=[("samples", ("clip.wav", pcm_tone(), "audio/wav"))],
    )
    assert_error(response, "VALIDATION_ERROR")


def test_enrollment_rejects_unknown_consent(app_client):
    _app, client, _settings = app_client
    response = enroll(client, status="unknown")
    assert_error(response, "CONSENT_REQUIRED", 403)


def test_enrollment_rejects_denied_consent(app_client):
    _app, client, _settings = app_client
    response = enroll(client, status="denied")
    assert_error(response, "CONSENT_DENIED", 403)


def test_enrollment_rejects_reference_only_consent(app_client):
    _app, client, _settings = app_client
    response = enroll(client, status="reference-only")
    assert_error(response, "CONSENT_DENIED", 403)


def test_enrollment_rejects_revoked_consent(app_client):
    _app, client, _settings = app_client
    response = enroll(client, status="revoked", revoked=True, revokedAt=datetime.now(timezone.utc).isoformat())
    assert_error(response, "CONSENT_REVOKED", 403)


def test_enrollment_rejects_expired_consent(app_client):
    _app, client, _settings = app_client
    expired = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    response = enroll(client, expiresAt=expired)
    assert_error(response, "CONSENT_EXPIRED", 403)


def test_enrollment_rejects_missing_enrollment_use(app_client):
    _app, client, _settings = app_client
    response = enroll(client, allowedUses=["synthesis"])
    assert_error(response, "CONSENT_DENIED", 403)


def test_confirmed_consent_enrolls(app_client):
    _app, client, _settings = app_client
    response = enroll(client)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["consent"]["status"] == "confirmed"
    assert "enrollment" in body["consent"]["allowedUses"]
