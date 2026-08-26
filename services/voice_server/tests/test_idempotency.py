from __future__ import annotations

from services.voice_server.tests.helpers import assert_error, enroll, synthesis_body, wait_job


def test_duplicate_request_id_replays_same_job(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    body = synthesis_body(voice["voiceId"], requestId="request-idempotent-1")
    first = client.post("/v1/synthesis", json=body)
    second = client.post("/v1/synthesis", json=body)
    assert first.status_code == 202
    assert second.status_code == 202
    assert first.json()["jobId"] == second.json()["jobId"]
    wait_job(client, first.json()["jobId"])
    third = client.post("/v1/synthesis", json=body)
    assert third.json()["jobId"] == first.json()["jobId"]
    assert third.json()["status"] == "succeeded"


def test_duplicate_request_id_with_different_payload_conflicts(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    body = synthesis_body(voice["voiceId"], requestId="request-idempotent-2", text="First line")
    first = client.post("/v1/synthesis", json=body)
    assert first.status_code == 202
    body["text"] = "Second line"
    second = client.post("/v1/synthesis", json=body)
    assert_error(second, "IDEMPOTENCY_CONFLICT", 409)
