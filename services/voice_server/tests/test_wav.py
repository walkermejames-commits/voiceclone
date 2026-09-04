from __future__ import annotations

import struct

from services.voice_server.audio import parse_wav, synthesize_tone
from services.voice_server.tests.helpers import enroll, synthesis_body, wait_job


def test_generated_tone_is_valid_pcm_wav():
    info = synthesize_tone("hello world", seed=3, sample_rate=24000)
    assert info.container[:4] == b"RIFF"
    assert info.container[8:12] == b"WAVE"
    assert struct.unpack_from("<I", info.container, 4)[0] + 8 == len(info.container)
    assert info.channels == 1
    assert info.sample_width == 2
    assert info.sample_rate == 24000
    assert 200 <= info.duration_ms <= 3000
    assert info.sha256 == parse_wav(info.container).sha256


def test_same_normalized_request_is_byte_identical():
    first = synthesize_tone("Hello   world", seed=42)
    second = synthesize_tone("Hello world", seed=42)
    third = synthesize_tone("Hello world", seed=43)
    fourth = synthesize_tone("Hello there", seed=42)
    assert first.container == second.container
    assert first.container != third.container
    assert first.container != fourth.container


def test_http_audio_matches_engine_bytes(app_client):
    import uuid

    _app, client, _settings = app_client
    voice = enroll(client).json()
    first = client.post(
        "/v1/synthesis",
        json=synthesis_body(voice["voiceId"], requestId=str(uuid.uuid4()), text="Same line", seed=99),
    )
    second = client.post(
        "/v1/synthesis",
        json=synthesis_body(voice["voiceId"], requestId=str(uuid.uuid4()), text="Same line", seed=99),
    )
    wait_job(client, first.json()["jobId"])
    wait_job(client, second.json()["jobId"])
    audio_a = client.get(f"/v1/jobs/{first.json()['jobId']}/audio").content
    audio_b = client.get(f"/v1/jobs/{second.json()['jobId']}/audio").content
    assert audio_a == audio_b
    info = parse_wav(audio_a)
    assert info.sample_rate == 24000
    assert info.channels == 1
