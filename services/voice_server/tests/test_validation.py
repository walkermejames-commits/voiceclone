from __future__ import annotations

from services.voice_server.audio import sha256_hex, wrap_pcm_wav
from services.voice_server.tests.helpers import assert_error, consent_json, pcm_tone


def test_rejects_truncated_wav(app_client):
    _app, client, _settings = app_client
    wav = pcm_tone()[:40]
    response = client.post(
        "/v1/voices",
        data={"profileName": "Bad", "consentRecord": consent_json([sha256_hex(wav)])},
        files=[("samples", ("clip.wav", wav, "audio/wav"))],
    )
    assert_error(response, "INVALID_AUDIO", 422)


def test_rejects_spoofed_extension(app_client):
    _app, client, _settings = app_client
    payload = b"ID3\x04fake-mp3"
    response = client.post(
        "/v1/voices",
        data={"profileName": "Bad", "consentRecord": consent_json([sha256_hex(payload)])},
        files=[("samples", ("clip.wav", payload, "audio/wav"))],
    )
    assert_error(response, "INVALID_AUDIO", 422)


def test_rejects_empty_upload(app_client):
    _app, client, _settings = app_client
    response = client.post(
        "/v1/voices",
        data={"profileName": "Bad", "consentRecord": consent_json(["a" * 64])},
        files=[("samples", ("clip.wav", b"", "audio/wav"))],
    )
    assert_error(response, "INVALID_AUDIO", 422)


def test_rejects_silent_pcm(app_client):
    _app, client, _settings = app_client
    pcm = b"\x00\x00" * 2400
    wav = wrap_pcm_wav(pcm, 24000)
    response = client.post(
        "/v1/voices",
        data={"profileName": "Silent", "consentRecord": consent_json([sha256_hex(wav)])},
        files=[("samples", ("clip.wav", wav, "audio/wav"))],
    )
    assert_error(response, "INVALID_AUDIO", 422)
