from __future__ import annotations

import threading
from pathlib import Path

import yaml

from services.voice_server.audio import sha256_hex
from services.voice_server.tests.helpers import (
    assert_error,
    enroll,
    pcm_tone,
    synthesis_body,
    wait_job,
)

ROOT = Path(__file__).resolve().parents[3]
IMPL_SPEC = yaml.safe_load((ROOT / "services/voice_server/openapi.yaml").read_text(encoding="utf-8"))
DOCS_SPEC = yaml.safe_load((ROOT / "docs/voice-gateway/openapi.yaml").read_text(encoding="utf-8"))


def required_fields(spec: dict, name: str) -> set[str]:
    return set(spec["components"]["schemas"][name]["required"])


def test_CT_OPENAPI_001_live_health_matches_implementation_spec(app_client):
    _app, client, _settings = app_client
    body = client.get("/v1/health").json()
    assert required_fields(IMPL_SPEC, "HealthResponse") <= set(body)
    assert required_fields(IMPL_SPEC, "QueueDepth") <= set(body["queue"])


def test_CT_OPENAPI_002_live_capabilities_match_implementation_spec(app_client):
    _app, client, _settings = app_client
    body = client.get("/v1/capabilities").json()
    assert required_fields(IMPL_SPEC, "CapabilitiesResponse") <= set(body)
    assert body["engines"]
    engine = body["engines"][0]
    assert required_fields(IMPL_SPEC, "EngineCapabilities") <= set(engine)
    caps = engine["capabilities"]
    for feature in (
        "cloning",
        "emotion",
        "pace",
        "pitch",
        "energy",
        "stylePrompt",
        "guidePerformance",
        "languages",
        "streaming",
        "diarization",
    ):
        assert feature in caps
        if feature != "languages":
            assert caps[feature]["status"] in {"supported", "unsupported", "planned"}


def test_CT_OPENAPI_003_implementation_and_docs_openapi_still_diverge():
    impl_health = required_fields(IMPL_SPEC, "HealthResponse")
    docs_health = required_fields(DOCS_SPEC, "HealthResponse")
    assert impl_health != docs_health
    impl_errors = set(IMPL_SPEC["components"]["schemas"]["GatewayError"]["properties"]["code"]["enum"])
    docs_errors = set(DOCS_SPEC["components"]["schemas"]["GatewayError"]["properties"]["code"]["enum"])
    assert impl_errors != docs_errors


def test_CT_AUTH_001_health_is_public_when_token_configured(client_factory):
    _app, client, _settings = client_factory(token="contract-token")
    health = client.get("/v1/health")
    assert health.status_code == 200
    denied = client.get("/v1/capabilities")
    assert_error(denied, "INVALID_REQUEST", 401)
    allowed = client.get("/v1/capabilities", headers={"X-ChipVoice-Token": "contract-token"})
    assert allowed.status_code == 200


def test_CT_SYN_001_synthesis_request_validation(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    missing = client.post("/v1/synthesis", json={"text": "nope"})
    assert_error(missing, "INVALID_REQUEST", 400)
    bad_lang = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"], language="fr"))
    assert_error(bad_lang, "CAPABILITY_UNSUPPORTED", 422)
    extra = synthesis_body(voice["voiceId"])
    extra["controls"]["stylePrompt"] = "imitate a person"
    assert_error(client.post("/v1/synthesis", json=extra), "CAPABILITY_UNSUPPORTED", 422)


def test_CT_JOB_001_lifecycle_and_terminal_state(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    voice = enroll(client).json()
    created = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    assert created.status_code == 202
    job = created.json()
    assert job["state"] == "queued"
    assert required_fields(IMPL_SPEC, "JobResource") <= set(job)
    assert_error(client.get(f"/v1/jobs/{job['jobId']}/audio"), "JOB_NOT_READY", 409)
    app.state.runner.unpause()
    finished = wait_job(client, job["jobId"])
    assert finished["state"] == "succeeded"
    assert required_fields(IMPL_SPEC, "GenerationManifest") <= set(finished["manifest"])
    assert required_fields(IMPL_SPEC, "OutputMetadata") <= set(finished["manifest"]["output"])
    assert_error(client.delete(f"/v1/jobs/{job['jobId']}"), "JOB_TERMINAL", 409)


def test_CT_IDEM_001_replay_and_conflict(app_client):
    _app, client, _settings = app_client
    voice = enroll(client).json()
    body = synthesis_body(voice["voiceId"])
    first = client.post("/v1/synthesis", json=body)
    second = client.post("/v1/synthesis", json=body)
    assert first.status_code == 202
    assert second.status_code == 200
    assert first.json()["jobId"] == second.json()["jobId"]
    body["text"] = "Different normalized content."
    assert_error(client.post("/v1/synthesis", json=body), "REQUEST_ID_CONFLICT", 409)


def test_CT_IDEM_002_duplicate_request_race(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    voice = enroll(client).json()
    body = synthesis_body(voice["voiceId"])
    results: list = []

    def post() -> None:
        results.append(client.post("/v1/synthesis", json=body))

    workers = [threading.Thread(target=post) for _ in range(6)]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()
    app.state.runner.unpause()
    job_ids = {item.json()["jobId"] for item in results if item.status_code in {200, 202}}
    assert len(job_ids) == 1
    wait_job(client, next(iter(job_ids)))


def test_CT_CANCEL_001_queued_cancel_and_race(client_factory):
    app, client, _settings = client_factory()
    app.state.runner.pause()
    app.state.runner.run_delay_seconds = 0.2
    voice = enroll(client).json()
    job_id = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"])).json()["jobId"]
    cancelled = client.delete(f"/v1/jobs/{job_id}")
    assert cancelled.status_code == 202
    assert cancelled.json()["state"] == "cancelled"
    again = client.delete(f"/v1/jobs/{job_id}")
    assert again.status_code == 202
    app.state.runner.unpause()
    assert wait_job(client, job_id)["state"] == "cancelled"


def test_CT_ENROLL_001_failed_multi_sample_leaves_no_artifacts(app_client):
    _app, client, settings = app_client
    good = pcm_tone()
    bad = b"not-a-wav"
    response = client.post(
        "/v1/voices",
        data={
            "profileName": "Partial",
            "consentRecord": __import__("json").dumps(
                {
                    "subject": "Synthetic",
                    "confirmer": "QA",
                    "confirmedAt": "2026-08-26T12:00:00Z",
                    "evidenceReference": "local://qa",
                    "allowedUses": ["local-synthesis"],
                    "expiresAt": "2099-01-01T00:00:00Z",
                    "revocation": {"state": "active", "revokedAt": None, "reason": None},
                    "sourceHashes": [sha256_hex(good), sha256_hex(bad)],
                }
            ),
        },
        files=[
            ("samples", ("one.wav", good, "audio/wav")),
            ("samples", ("two.wav", bad, "audio/wav")),
        ],
    )
    assert_error(response, "INVALID_AUDIO", 422)
    assert list((settings.data_root / "voices").glob("*")) == []
    assert [path for path in (settings.data_root / "quarantine").iterdir() if path.is_file()] == []
    assert [path for path in (settings.data_root / "tmp").iterdir() if path.name.startswith("enroll-")] == []


def test_CT_TRAV_001_voice_and_job_ids_reject_traversal(app_client):
    _app, client, settings = app_client
    for path in ("/v1/voices/not-valid", "/v1/voices/voice_.._aaaaaaa", "/v1/jobs/job_short"):
        response = client.get(path)
        assert response.status_code in {400, 404}
        assert "error" in response.json()
        assert str(settings.data_root) not in response.text


def test_CT_CONSENT_001_expired_revoked_and_post_delete(app_client):
    _app, client, _settings = app_client
    from datetime import datetime, timedelta, timezone

    expired = enroll(client, expiresAt=(datetime.now(timezone.utc) - timedelta(hours=1)).isoformat())
    assert_error(expired, "CONSENT_REQUIRED", 409)
    revoked = enroll(
        client,
        revocation={"state": "revoked", "revokedAt": datetime.now(timezone.utc).isoformat(), "reason": "qa"},
    )
    assert_error(revoked, "CONSENT_REVOKED", 409)
    voice = enroll(client).json()
    client.delete(f"/v1/voices/{voice['voiceId']}")
    blocked = client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"]))
    assert_error(blocked, "CONSENT_REVOKED", 409)


def test_CT_ERR_001_error_envelope_includes_retryable(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/voices/voice_missingmissingxx")
    payload = response.json()
    assert set(payload.keys()) == {"error"}
    assert payload["error"]["code"] == "VOICE_NOT_FOUND"
    assert isinstance(payload["error"]["retryable"], bool)
    assert payload["error"]["retryable"] is False


def test_CT_AUDIO_001_download_metadata_and_etag(app_client):
    from services.voice_server.audio import parse_wav

    _app, client, _settings = app_client
    voice = enroll(client).json()
    job = wait_job(client, client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"])).json()["jobId"])
    audio = client.get(f"/v1/jobs/{job['jobId']}/audio")
    assert audio.status_code == 200
    assert audio.headers["content-type"].startswith("audio/wav")
    info = parse_wav(audio.content)
    output = job["manifest"]["output"]
    assert audio.headers["etag"] == f'"{output["sha256"]}"'
    assert info.sha256 == output["sha256"]
    assert info.sample_rate == output["sampleRateHz"]
    assert info.channels == output["channels"]
    assert info.byte_length == output["bytes"]
    assert int(audio.headers["content-length"]) >= 44


def test_CT_OPENAPI_004_routes_exist_on_running_app(app_client):
    _app, client, _settings = app_client
    routes = {getattr(route, "path", None) for route in _app.routes}
    for path in (
        "/v1/health",
        "/v1/capabilities",
        "/v1/voices",
        "/v1/voices/{voiceId}",
        "/v1/synthesis",
        "/v1/jobs/{jobId}",
        "/v1/jobs/{jobId}/audio",
    ):
        assert path in routes, path
