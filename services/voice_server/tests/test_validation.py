from __future__ import annotations

from services.voice_server.tests.helpers import assert_error, consent_json, pcm_tone


def truncated_wav() -> bytes:
    return pcm_tone()[:40]


def test_rejects_truncated_wav(app_client):
    _app, client, _settings = app_client
    response = client.post(
        "/v1/voices",
        data={"profileName": "Bad", "consentRecord": consent_json()},
        files=[("samples", ("clip.wav", truncated_wav(), "audio/wav"))],
    )
    assert_error(response, "INVALID_AUDIO", 400)


def test_rejects_spoofed_extension(app_client):
    _app, client, _settings = app_client
    response = client.post(
        "/v1/voices",
        data={"profileName": "Bad", "consentRecord": consent_json()},
        files=[("samples", ("clip.wav", b"ID3\x04fake-mp3", "audio/wav"))],
    )
    assert_error(response, "INVALID_AUDIO", 400)


def test_rejects_empty_upload(app_client):
    _app, client, _settings = app_client
    response = client.post(
        "/v1/voices",
        data={"profileName": "Bad", "consentRecord": consent_json()},
        files=[("samples", ("clip.wav", b"", "audio/wav"))],
    )
    assert_error(response, "INVALID_AUDIO", 400)


def test_rejects_silent_pcm(app_client):
    _app, client, _settings = app_client
    from services.voice_server.audio import wrap_pcm_wav

    pcm = b"\x00\x00" * 2400
    wav = wrap_pcm_wav(pcm, 24000)
    response = client.post(
        "/v1/voices",
        data={"profileName": "Silent", "consentRecord": consent_json()},
        files=[("samples", ("clip.wav", wav, "audio/wav"))],
    )
    assert_error(response, "INVALID_AUDIO", 400)


def test_rejected_uploads_do_not_remain_in_quarantine(app_client):
    _app, client, settings = app_client
    client.post(
        "/v1/voices",
        data={"profileName": "Bad", "consentRecord": consent_json()},
        files=[("samples", ("clip.wav", b"not-a-wav", "audio/wav"))],
    )
    leftover = [path for path in (settings.data_root / "quarantine").iterdir() if path.is_file()]
    assert leftover == []
