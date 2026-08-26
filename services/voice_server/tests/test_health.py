from __future__ import annotations

from services.voice_server import ENGINE_ID, ENGINE_REVISION, SERVICE_NAME, __version__


def test_health_reports_fake_engine(app_client):
    _app, client, settings = app_client
    response = client.get("/v1/health")
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["status"] == "ready"
    assert body["version"] == __version__
    assert body["service"] == SERVICE_NAME
    assert body["engine"]["id"] == ENGINE_ID
    assert body["engine"]["kind"] == "fake"
    assert body["engine"]["ready"] is True
    assert body["engine"]["device"] == "cpu"
    assert body["engine"]["revision"] == ENGINE_REVISION
    assert body["device"] == "cpu"
    assert body["bind"]["loopback"] is True
    assert "maxConcurrency" in body["queue"]
    assert str(settings.data_root) not in response.text


def test_capabilities_are_truthful(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/capabilities")
    assert response.status_code == 200
    body = response.json()
    assert body["engineKind"] == "fake"
    assert body["supportsCloning"] is False
    assert body["supportsEmotion"] is False
    assert body["supportsPace"] is False
    assert body["supportsPitch"] is False
    assert body["supportsEnergy"] is False
    assert body["supportsStylePrompt"] is False
    assert body["supportsGuidePerformance"] is False
    assert body["supportsStreaming"] is False
    assert body["supportsDiarization"] is False
    assert body["output"]["formats"] == ["wav"]
    assert body["output"]["codec"] == "pcm_s16le"
    assert "does not clone" in body["description"].lower()
