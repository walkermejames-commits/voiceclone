from __future__ import annotations

from pathlib import Path

from services.voice_server.audio import parse_wav, sha256_hex
from services.voice_server.ids import VOICE_ID_RE
from services.voice_server.tests.helpers import assert_error, consent_json, enroll, pcm_tone


def test_enrollment_returns_server_ids_and_hashes(app_client):
    _app, client, settings = app_client
    wav = pcm_tone()
    expected = parse_wav(wav).sha256
    response = enroll(client, wav=wav, name="Mara")
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["profileName"] == "Mara"
    assert body["enrollmentState"] == "ready"
    assert body["engine"]["engineId"] == "fake"
    assert VOICE_ID_RE.fullmatch(body["voiceId"])
    assert body["sourceHashes"] == [expected]
    assert body["consent"]["sourceHashes"] == [expected]
    assert str(settings.data_root) not in response.text


def test_get_and_delete_voice(app_client):
    _app, client, _settings = app_client
    created = enroll(client).json()
    fetched = client.get(f"/v1/voices/{created['voiceId']}")
    assert fetched.status_code == 200
    assert fetched.json()["voiceId"] == created["voiceId"]
    deleted = client.delete(f"/v1/voices/{created['voiceId']}")
    assert deleted.status_code == 200
    body = deleted.json()
    assert body["outcome"] == "deleted"
    assert created["voiceId"] in body["voiceId"]
    missing = client.get(f"/v1/voices/{created['voiceId']}")
    assert_error(missing, "VOICE_NOT_FOUND", 404)
    again = client.delete(f"/v1/voices/{created['voiceId']}")
    assert again.status_code == 200
    assert again.json()["outcome"] == "already-deleted"


def test_deleted_voice_blocks_synthesis_as_revoked(app_client):
    from services.voice_server.tests.helpers import synthesis_body

    _app, client, _settings = app_client
    created = enroll(client).json()
    client.delete(f"/v1/voices/{created['voiceId']}")
    response = client.post("/v1/synthesis", json=synthesis_body(created["voiceId"]))
    assert_error(response, "CONSENT_REVOKED", 409)


def test_unknown_voice_is_not_found(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/voices/voice_missingmissingxx")
    assert_error(response, "VOICE_NOT_FOUND", 404)


def test_client_paths_are_not_used_as_filenames(app_client):
    _app, client, settings = app_client
    sneaky = "../etc/passwd.wav"
    wav = pcm_tone()
    response = client.post(
        "/v1/voices",
        data={"profileName": "Safe", "consentRecord": consent_json([sha256_hex(wav)])},
        files=[("samples", (sneaky, wav, "audio/wav"))],
    )
    assert response.status_code == 201, response.text
    body = response.json()
    stored = list((settings.data_root / "voices" / body["voiceId"] / "samples").glob("*.wav"))
    assert stored
    assert "passwd" not in stored[0].name
    assert ".." not in stored[0].name
    assert not Path("/etc/passwd.wav").exists()


def test_failed_multi_sample_enrollment_is_transactional(app_client):
    _app, client, settings = app_client
    good = pcm_tone()
    bad = b"not-a-wav"
    response = client.post(
        "/v1/voices",
        data={
            "profileName": "Partial",
            "consentRecord": consent_json([sha256_hex(good), sha256_hex(bad)]),
        },
        files=[
            ("samples", ("one.wav", good, "audio/wav")),
            ("samples", ("two.wav", bad, "audio/wav")),
        ],
    )
    assert_error(response, "INVALID_AUDIO", 422)
    voices = [path for path in (settings.data_root / "voices").iterdir() if path.is_dir()]
    quarantine = [path for path in (settings.data_root / "quarantine").iterdir() if path.exists()]
    staging = [path for path in (settings.data_root / "tmp").iterdir() if path.name.startswith("enroll-")]
    assert voices == []
    assert quarantine == []
    assert staging == []
