from __future__ import annotations

from services.voice_server.audio import sha256_hex
from services.voice_server.tests.helpers import assert_error, consent_json, enroll, pcm_tone, synthesis_body


def test_too_many_samples(client_factory):
    _app, client, _settings = client_factory(max_samples=2)
    wav = pcm_tone()
    files = [("samples", (f"clip{index}.wav", wav, "audio/wav")) for index in range(3)]
    response = client.post(
        "/v1/voices",
        data={"profileName": "Too Many", "consentRecord": consent_json([sha256_hex(wav)] * 3)},
        files=files,
    )
    assert_error(response, "PAYLOAD_TOO_LARGE", 413)


def test_sample_byte_limit(client_factory):
    _app, client, _settings = client_factory(max_sample_bytes=8000)
    wav = pcm_tone(duration_ms=1000)
    assert len(wav) > 8000
    response = client.post(
        "/v1/voices",
        data={"profileName": "Huge", "consentRecord": consent_json([sha256_hex(wav)])},
        files=[("samples", ("clip.wav", wav, "audio/wav"))],
    )
    assert_error(response, "PAYLOAD_TOO_LARGE", 413)


def test_text_limit(client_factory):
    _app, client, _settings = client_factory(max_text_chars=12)
    voice = enroll(client).json()
    response = client.post(
        "/v1/synthesis",
        json=synthesis_body(voice["voiceId"], text="this text is definitely too long"),
    )
    assert_error(response, "PAYLOAD_TOO_LARGE", 413)


def test_content_length_limit(client_factory):
    _app, client, settings = client_factory(max_request_bytes=1024)
    response = client.post(
        "/v1/synthesis",
        json=synthesis_body("voice_abcdefghijklmno", text="x" * 20),
        headers={"content-length": str(settings.max_request_bytes + 10)},
    )
    assert_error(response, "PAYLOAD_TOO_LARGE", 413)
