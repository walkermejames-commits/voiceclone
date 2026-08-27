from __future__ import annotations

from services.voice_server.audio import parse_wav
from services.voice_server.tests.helpers import (
    assert_error,
    enroll,
    synthesis_body,
    wait_job,
)


def test_synthesis_job_lifecycle_and_wav(app_client):
    _app, client, settings = app_client
    voice = enroll(client).json()
    submitted = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"], seed=11))
    assert submitted.status_code == 202, submitted.text
    job = submitted.json()
    assert job["state"] in {"queued", "running", "succeeded"}
    finished = wait_job(client, job["jobId"])
    assert finished["state"] == "succeeded"
    manifest = finished["manifest"]
    assert manifest["engine"]["engineId"] == "fake"
    assert manifest["seed"] == 11
    assert manifest["output"]["format"] == "wav"
    assert manifest["output"]["sampleRateHz"] == 24000
    assert manifest["output"]["channels"] == 1
    assert manifest["output"]["bitDepth"] == 16
    assert manifest["sourceHashes"] == voice["sourceHashes"]
    assert "queuedMs" in manifest["timings"]
    assert set(manifest["appliedControls"]) == {"accepted", "approximated", "ignored", "rejected"}
    assert str(settings.data_root) not in submitted.text

    audio = client.get(f"/v1/jobs/{job['jobId']}/audio")
    assert audio.status_code == 200
    assert audio.headers["content-type"].startswith("audio/wav")
    assert audio.headers["etag"] == f'"{manifest["output"]["sha256"]}"'
    info = parse_wav(audio.content)
    assert info.sha256 == manifest["output"]["sha256"]
    assert info.duration_ms == manifest["output"]["durationMs"]
    assert info.byte_length == manifest["output"]["bytes"]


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
    response = client.post("/v1/synthesis", json=synthesis_body("voice_missingmissingxx"))
    assert_error(response, "VOICE_NOT_FOUND", 404)


def test_unsupported_language_is_capability_error(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    response = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"], language="fr"))
    assert_error(response, "CAPABILITY_UNSUPPORTED", 422)


def test_style_prompt_is_capability_error(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    body = synthesis_body(voice["voiceId"])
    body["controls"]["stylePrompt"] = "do an impression"
    response = client.post("/v1/synthesis", json=body)
    assert_error(response, "CAPABILITY_UNSUPPORTED", 422)


def test_required_controls_are_ignored_not_applied(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    submitted = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    finished = wait_job(client, submitted.json()["jobId"])
    assert finished["state"] == "succeeded"
    report = finished["manifest"]["appliedControls"]
    assert report["accepted"] == {}
    assert "emotion" in report["ignored"]
    assert "pace" in report["ignored"]
