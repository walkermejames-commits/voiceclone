from __future__ import annotations

import threading
import uuid

from services.voice_server.tests.helpers import assert_error, enroll, synthesis_body, wait_job


def test_duplicate_request_id_replays_same_job(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    request_id = str(uuid.uuid4())
    body = synthesis_body(voice["voiceId"], requestId=request_id)
    first = client.post("/v1/synthesis", json=body)
    second = client.post("/v1/synthesis", json=body)
    assert first.status_code == 202
    assert second.status_code == 200
    assert first.json()["jobId"] == second.json()["jobId"]
    wait_job(client, first.json()["jobId"])
    third = client.post("/v1/synthesis", json=body)
    assert third.status_code == 200
    assert third.json()["jobId"] == first.json()["jobId"]
    assert third.json()["state"] == "succeeded"


def test_duplicate_request_id_with_different_payload_conflicts(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    request_id = str(uuid.uuid4())
    body = synthesis_body(voice["voiceId"], requestId=request_id, text="First line")
    first = client.post("/v1/synthesis", json=body)
    assert first.status_code == 202
    body["text"] = "Second line"
    second = client.post("/v1/synthesis", json=body)
    assert_error(second, "REQUEST_ID_CONFLICT", 409)


def test_duplicate_request_race_returns_one_job(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    voice = enroll(client).json()
    body = synthesis_body(voice["voiceId"])
    results: list = []

    def post() -> None:
        results.append(client.post("/v1/synthesis", json=body))

    workers = [threading.Thread(target=post) for _ in range(8)]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()
    app.state.runner.unpause()
    assert results
    job_ids = {item.json()["jobId"] for item in results if item.status_code in {200, 202}}
    assert len(job_ids) == 1
    assert {item.status_code for item in results} <= {200, 202}
    wait_job(client, next(iter(job_ids)))
