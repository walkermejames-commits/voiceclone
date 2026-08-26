from __future__ import annotations

from pathlib import Path

from services.voice_server.audio import parse_wav
from services.voice_server.tests.helpers import assert_error, consent_json, enroll, pcm_tone, uid


def test_enrollment_returns_server_ids_and_hashes(app_client):
    _app, client, settings = app_client
    wav = pcm_tone()
    expected = parse_wav(wav).sha256
    response = enroll(client, wav=wav, name="Mara")
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["profileName"] == "Mara"
    assert body["status"] == "ready"
    assert body["engineKind"] == "fake"
    assert len(body["voiceId"]) == 32
    assert body["sourceHashes"] == [expected]
    assert body["samples"][0]["sampleId"] != "clip.wav"
    assert body["samples"][0]["sha256"] == expected
    assert str(settings.data_root) not in response.text
    assert "clip.wav" not in body["samples"][0]["sampleId"]


def test_get_and_delete_voice(app_client):
    _app, client, _settings = app_client
    created = enroll(client).json()
    fetched = client.get(f"/v1/voices/{created['voiceId']}")
    assert fetched.status_code == 200
    assert fetched.json()["voiceId"] == created["voiceId"]
    deleted = client.delete(f"/v1/voices/{created['voiceId']}")
    assert deleted.status_code == 200
    body = deleted.json()
    assert body["deleted"] is True
    assert body["sourceHashes"] == created["sourceHashes"]
    missing = client.get(f"/v1/voices/{created['voiceId']}")
    assert_error(missing, "VOICE_NOT_FOUND", 404)


def test_unknown_voice_is_not_found(app_client):
    _app, client, _settings = app_client
    response = client.get(f"/v1/voices/{uid('voice')}")
    assert_error(response, "VOICE_NOT_FOUND", 404)


def test_client_paths_are_not_used_as_filenames(app_client):
    _app, client, settings = app_client
    sneaky = "../etc/passwd.wav"
    response = client.post(
        "/v1/voices",
        data={"profileName": "Safe", "consentRecord": consent_json()},
        files=[("samples", (sneaky, pcm_tone(), "audio/wav"))],
    )
    assert response.status_code == 201, response.text
    body = response.json()
    sample_id = body["samples"][0]["sampleId"]
    assert ".." not in sample_id
    assert "passwd" not in sample_id
    stored = list((settings.data_root / "voices" / body["voiceId"] / "samples").glob("*.wav"))
    assert stored
    assert stored[0].name == f"{sample_id}.wav"
    assert not Path("/etc/passwd.wav").exists()
