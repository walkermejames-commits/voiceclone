from __future__ import annotations

from services.voice_server.tests.helpers import assert_error, enroll, synthesis_body, wait_job


def test_queued_job_can_be_cancelled(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    voice = enroll(client).json()
    submitted = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    job_id = submitted.json()["jobId"]
    assert submitted.json()["state"] == "queued"
    cancelled = client.delete(f"/v1/jobs/{job_id}")
    assert cancelled.status_code == 202
    assert cancelled.json()["state"] == "cancelled"
    app.state.runner.unpause()
    finished = wait_job(client, job_id)
    assert finished["state"] == "cancelled"
    audio = client.get(f"/v1/jobs/{job_id}/audio")
    assert_error(audio, "JOB_NOT_READY", 409)


def test_cancel_is_idempotent_for_cancelled_jobs(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    voice = enroll(client).json()
    job_id = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"])).json()["jobId"]
    first = client.delete(f"/v1/jobs/{job_id}")
    second = client.delete(f"/v1/jobs/{job_id}")
    assert first.status_code == 202
    assert second.status_code == 202
    assert first.json()["state"] == "cancelled"
    assert second.json()["state"] == "cancelled"
    app.state.runner.unpause()


def test_cancellation_race_does_not_succeed_after_cancel(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    app.state.runner.run_delay_seconds = 0.2
    voice = enroll(client).json()
    job_id = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"])).json()["jobId"]
    cancelled = client.delete(f"/v1/jobs/{job_id}")
    assert cancelled.status_code == 202
    app.state.runner.unpause()
    finished = wait_job(client, job_id)
    assert finished["state"] == "cancelled"
    assert client.get(f"/v1/jobs/{job_id}").json()["state"] == "cancelled"


def test_succeeded_job_cannot_be_cancelled(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    job_id = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"])).json()["jobId"]
    wait_job(client, job_id)
    response = client.delete(f"/v1/jobs/{job_id}")
    assert_error(response, "JOB_TERMINAL", 409)


def test_unknown_job_not_found(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/jobs/job_0123456789abcdef")
    assert_error(response, "JOB_NOT_FOUND", 404)
