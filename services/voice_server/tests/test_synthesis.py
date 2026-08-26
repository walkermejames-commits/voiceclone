from __future__ import annotations

from services.voice_server.audio import parse_wav
from services.voice_server.tests.helpers import (
    assert_error,
    enroll,
    synthesis_body,
    uid,
    wait_job,
)


def test_synthesis_job_lifecycle_and_wav(app_client):
    _app, client, settings = app_client
    voice = enroll(client).json()
    submitted = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"], seed=11))
    assert submitted.status_code == 202, submitted.text
    job = submitted.json()
    assert job["status"] in {"queued", "running", "succeeded"}
    finished = wait_job(client, job["jobId"])
    assert finished["status"] == "succeeded"
    result = finished["result"]
    assert result["engineKind"] == "fake"
    assert result["seed"] == 11
    assert result["output"]["format"] == "wav"
    assert result["output"]["codec"] == "pcm_s16le"
    assert result["output"]["channels"] == 1
    assert result["output"]["sampleRate"] == 24000
    assert result["output"]["sampleWidth"] == 2
    assert result["sourceHashes"] == voice["sourceHashes"]
    assert str(settings.data_root) not in submitted.text
    assert str(settings.data_root) not in client.get(f"/v1/jobs/{job['jobId']}").text

    audio = client.get(f"/v1/jobs/{job['jobId']}/audio")
    assert audio.status_code == 200
    assert audio.headers["content-type"].startswith("audio/wav")
    info = parse_wav(audio.content)
    assert info.sha256 == result["output"]["sha256"]
    assert info.duration_ms == result["output"]["durationMs"]
    assert info.byte_length == result["output"]["byteLength"]
    assert abs(info.duration_ms - result["output"]["durationMs"]) == 0


def test_audio_unavailable_before_success(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    voice = enroll(client).json()
    submitted = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    job_id = submitted.json()["jobId"]
    pending = client.get(f"/v1/jobs/{job_id}/audio")
    assert_error(pending, "JOB_NOT_READY", 409)
    app.state.runner.unpause()
    wait_job(client, job_id)


def test_missing_voice_on_synthesis(app_client):
    _app, client, _settings = app_client
    response = client.post("/v1/synthesis", json=synthesis_body(uid("voice")))
    assert_error(response, "VOICE_NOT_FOUND", 404)


def test_deleted_voice_cannot_synthesize(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    client.delete(f"/v1/voices/{voice['voiceId']}")
    response = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    assert_error(response, "VOICE_NOT_FOUND", 404)


def test_unsupported_language_is_capability_error(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    response = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"], language="fr"))
    assert_error(response, "CAPABILITY_UNSUPPORTED", 400)


def test_guide_performance_is_capability_error(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    response = client.post(
        "/v1/synthesis",
        json=synthesis_body(voice["voiceId"], controls={"guidePerformance": True}),
    )
    assert_error(response, "CAPABILITY_UNSUPPORTED", 400)


def test_optional_controls_are_ignored_not_applied(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    submitted = client.post(
        "/v1/synthesis",
        json=synthesis_body(
            voice["voiceId"],
            controls={"emotion": "angry", "pace": "fast", "pitch": "high", "energy": "intense"},
        ),
    )
    finished = wait_job(client, submitted.json()["jobId"])
    assert finished["status"] == "succeeded"
    report = finished["result"]["controls"]
    assert report["applied"] == {}
    assert "emotion" in report["ignored"]
    assert "pace" in report["ignored"]
    assert finished["result"]["engineKind"] == "fake"
