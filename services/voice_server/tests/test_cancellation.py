from __future__ import annotations

from services.voice_server.tests.helpers import assert_error, enroll, synthesis_body, wait_job


def test_queued_job_can_be_cancelled(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    voice = enroll(client).json()
    submitted = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    job_id = submitted.json()["jobId"]
    assert submitted.json()["status"] == "queued"
    cancelled = client.delete(f"/v1/jobs/{job_id}")
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    app.state.runner.unpause()
    finished = wait_job(client, job_id)
    assert finished["status"] == "cancelled"
    audio = client.get(f"/v1/jobs/{job_id}/audio")
    assert_error(audio, "JOB_NOT_READY", 409)


def test_cancel_is_idempotent_for_cancelled_jobs(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    voice = enroll(client).json()
    job_id = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"])).json()["jobId"]
    first = client.delete(f"/v1/jobs/{job_id}")
    second = client.delete(f"/v1/jobs/{job_id}")
    assert first.json()["status"] == "cancelled"
    assert second.json()["status"] == "cancelled"
    app.state.runner.unpause()


def test_succeeded_job_cannot_be_cancelled(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    job_id = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"])).json()["jobId"]
    wait_job(client, job_id)
    response = client.delete(f"/v1/jobs/{job_id}")
    assert_error(response, "JOB_NOT_CANCELLABLE", 409)


def test_unknown_job_not_found(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/jobs/0123456789abcdef0123456789abcdef")
    assert_error(response, "JOB_NOT_FOUND", 404)
