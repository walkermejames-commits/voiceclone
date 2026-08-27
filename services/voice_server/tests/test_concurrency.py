from __future__ import annotations

import time

from services.voice_server.tests.helpers import enroll, synthesis_body, wait_job


def test_max_concurrency_actually_runs_parallel_jobs(client_factory):
    app, client, _settings = client_factory(max_concurrency=2, max_queue=8)
    app.state.runner.run_delay_seconds = 0.35
    voice = enroll(client).json()
    first = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    second = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    assert first.status_code == 202
    assert second.status_code == 202
    seen_running = 0
    deadline = time.time() + 2
    while time.time() < deadline:
        health = client.get("/v1/health").json()
        seen_running = max(seen_running, health["queue"]["running"])
        if seen_running >= 2:
            break
        time.sleep(0.02)
    assert health["queue"]["concurrencyLimit"] == 2
    assert seen_running == 2
    wait_job(client, first.json()["jobId"])
    wait_job(client, second.json()["jobId"])
