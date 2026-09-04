from __future__ import annotations

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1] / "openapi.yaml"


def test_openapi_document_parses_and_resolves_refs():
    document = yaml.safe_load(ROOT.read_text(encoding="utf-8"))
    assert document["openapi"].startswith("3.")
    schemas = document["components"]["schemas"]
    required_schemas = {
        "HealthResponse",
        "CapabilitiesResponse",
        "EngineCapabilities",
        "ConsentRecord",
        "VoiceResource",
        "SynthesisRequest",
        "JobResource",
        "JobProgress",
        "GenerationManifest",
        "AppliedControls",
        "OutputMetadata",
        "DeletionAudit",
        "ErrorResponse",
        "GatewayError",
    }
    assert required_schemas <= set(schemas)
    error_codes = set(schemas["GatewayError"]["properties"]["code"]["enum"])
    assert {
        "CONSENT_REQUIRED",
        "CONSENT_REVOKED",
        "CAPABILITY_UNSUPPORTED",
        "INVALID_AUDIO",
        "VOICE_NOT_FOUND",
        "JOB_NOT_FOUND",
        "JOB_NOT_READY",
        "JOB_TERMINAL",
        "ENGINE_UNAVAILABLE",
        "REQUEST_ID_CONFLICT",
        "INVALID_REQUEST",
        "PAYLOAD_TOO_LARGE",
        "INTERNAL_ERROR",
    } <= error_codes
    assert schemas["GatewayError"]["required"] == ["code", "message", "retryable"]
    assert schemas["JobResource"]["properties"]["state"]["enum"] == [
        "queued",
        "running",
        "succeeded",
        "failed",
        "cancelled",
    ]
    voice_pattern = document["components"]["parameters"]["VoiceId"]["schema"]["pattern"]
    job_pattern = document["components"]["parameters"]["JobId"]["schema"]["pattern"]
    assert voice_pattern.startswith("^voice_")
    assert job_pattern.startswith("^job_")

    def walk(node):
        if isinstance(node, dict):
            if "$ref" in node:
                ref = node["$ref"]
                assert ref.startswith("#/components/")
                cursor = document
                for part in ref[2:].split("/"):
                    cursor = cursor[part]
                assert cursor is not None
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(document)


def test_health_and_job_required_fields_match_implementation(app_client):
    _app, client, _settings = app_client
    from services.voice_server.tests.helpers import enroll, synthesis_body, wait_job

    document = yaml.safe_load(ROOT.read_text(encoding="utf-8"))
    health_required = set(document["components"]["schemas"]["HealthResponse"]["required"])
    health = client.get("/v1/health").json()
    assert health_required <= set(health)
    voice = enroll(client).json()
    voice_required = set(document["components"]["schemas"]["VoiceResource"]["required"])
    assert voice_required <= set(voice)
    job = wait_job(client, client.post("/v1/synthesis", json=synthesis_body(voice["voiceId"])).json()["jobId"])
    job_required = set(document["components"]["schemas"]["JobResource"]["required"])
    assert job_required <= set(job)
    manifest_required = set(document["components"]["schemas"]["GenerationManifest"]["required"])
    assert manifest_required <= set(job["manifest"])
    output_required = set(document["components"]["schemas"]["OutputMetadata"]["required"])
    assert output_required <= set(job["manifest"]["output"])
