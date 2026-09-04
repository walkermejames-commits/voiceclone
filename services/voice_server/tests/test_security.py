from __future__ import annotations

import pytest

from services.voice_server.app import create_app
from services.voice_server.config import Settings, is_loopback_host
from services.voice_server.tests.helpers import assert_error, consent_json, pcm_tone, synthesis_body, wait_job
from services.voice_server.audio import sha256_hex


def test_loopback_hosts():
    assert is_loopback_host("127.0.0.1")
    assert is_loopback_host("localhost")
    assert is_loopback_host("::1")
    assert not is_loopback_host("0.0.0.0")
    assert not is_loopback_host("192.168.1.10")


def test_non_loopback_without_token_fails_closed(tmp_path):
    settings = Settings.for_test(tmp_path, host="0.0.0.0", token="")
    with pytest.raises(SystemExit):
        settings.validate_startup()


def test_health_is_unauthenticated_when_token_configured(client_factory):
    _app, client, _settings = client_factory(token="secret-token")
    ok = client.get("/v1/health")
    assert ok.status_code == 200
    denied = client.get("/v1/capabilities")
    assert_error(denied, "INVALID_REQUEST", 401)
    wrong = client.get("/v1/capabilities", headers={"X-ChipVoice-Token": "nope"})
    assert_error(wrong, "INVALID_REQUEST", 401)
    allowed = client.get("/v1/capabilities", headers={"X-ChipVoice-Token": "secret-token"})
    assert allowed.status_code == 200


def test_responses_do_not_leak_paths_or_tokens(client_factory):
    _app, client, settings = client_factory(token="super-secret-token")
    headers = {"X-ChipVoice-Token": "super-secret-token"}
    wav = pcm_tone()
    created = client.post(
        "/v1/voices",
        headers=headers,
        data={"profileName": "Safe", "consentRecord": consent_json([sha256_hex(wav)])},
        files=[("samples", ("clip.wav", wav, "audio/wav"))],
    )
    assert created.status_code == 201, created.text
    voice_id = created.json()["voiceId"]
    submitted = client.post("/v1/synthesis", headers=headers, json=synthesis_body(voice_id))
    job = wait_job(client, submitted.json()["jobId"], headers=headers)
    blobs = [created.text, submitted.text, client.get(f"/v1/jobs/{job['jobId']}", headers=headers).text]
    for blob in blobs:
        assert str(settings.data_root) not in blob
        assert "super-secret-token" not in blob
        assert "quarantine" not in blob


def test_unknown_engine_fails_startup(tmp_path):
    settings = Settings.for_test(tmp_path, engine_id="xtts")
    with pytest.raises(SystemExit):
        create_app(settings)


def test_excessive_concurrency_is_rejected(tmp_path):
    settings = Settings.for_test(tmp_path, max_concurrency=64)
    with pytest.raises(SystemExit):
        settings.validate_startup()
