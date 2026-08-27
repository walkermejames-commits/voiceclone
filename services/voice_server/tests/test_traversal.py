from __future__ import annotations

import pytest

from services.voice_server.errors import GatewayError
from services.voice_server.ids import require_job_id, require_voice_id, safe_child
from services.voice_server.tests.helpers import enroll


def test_voice_and_job_ids_reject_traversal_tokens():
    for value in (
        "../etc/passwd",
        "voice_../etc/passwd",
        "voice_.._aaaaaaa",
        "voice_ok/../../tmp",
        "job_../audio",
        r"job_..\tmp",
        "voice_abcdefgh/secret",
    ):
        with pytest.raises(GatewayError) as raised:
            if value.startswith("job_"):
                require_job_id(value)
            else:
                require_voice_id(value)
        assert raised.value.code == "INVALID_REQUEST"


def test_safe_child_stays_under_root(tmp_path):
    root = tmp_path / "voices"
    root.mkdir()
    safe = safe_child(root, "voice_abcdefghijkl")
    assert safe.parent == root.resolve()
    with pytest.raises(GatewayError):
        safe_child(root, "../etc")
    with pytest.raises(GatewayError):
        safe_child(root, "voice_ok/../../etc")


def test_http_rejects_malformed_voice_and_job_ids(app_client):
    _app, client, settings = app_client
    for path in (
        "/v1/voices/voice_.._aaaaaaa",
        "/v1/voices/not-valid",
        "/v1/jobs/job_short",
        "/v1/jobs/not-a-job-id-at-all",
    ):
        response = client.get(path)
        assert response.status_code in {400, 404}
        body = response.json()
        assert body["error"]["code"] in {"INVALID_REQUEST", "VOICE_NOT_FOUND", "JOB_NOT_FOUND"}
        assert str(settings.data_root) not in response.text


def test_valid_ids_cannot_escape_data_root(app_client):
    _app, client, settings = app_client
    voice = enroll(client).json()
    fetched = client.get(f"/v1/voices/{voice['voiceId']}")
    assert fetched.status_code == 200
    live = settings.data_root / "voices" / voice["voiceId"]
    assert live.is_dir()
    assert settings.data_root.resolve() in live.resolve().parents
