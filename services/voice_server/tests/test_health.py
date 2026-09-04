from __future__ import annotations

from services.voice_server import API_VERSION, ENGINE_ID, ENGINE_REVISION, __version__


def test_health_reports_fake_engine(app_client):
    _app, client, settings = app_client
    response = client.get("/v1/health")
    assert response.status_code == 200
    body = response.json()
    assert body["apiVersion"] == API_VERSION
    assert body["serviceVersion"] == __version__
    assert body["ready"] is True
    assert body["engineReady"] is True
    assert body["engineId"] == ENGINE_ID
    assert body["engineRevision"] == ENGINE_REVISION
    assert body["device"] == "cpu"
    assert body["queue"]["queued"] == 0
    assert body["queue"]["running"] == 0
    assert body["queue"]["concurrencyLimit"] == settings.max_concurrency
    assert "serverTime" in body
    assert str(settings.data_root) not in response.text


def test_capabilities_are_truthful(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/capabilities")
    assert response.status_code == 200
    body = response.json()
    assert body["apiVersion"] == API_VERSION
    assert len(body["engines"]) == 1
    engine = body["engines"][0]
    assert engine["engineId"] == ENGINE_ID
    assert engine["ready"] is True
    caps = engine["capabilities"]
    for name in ("cloning", "emotion", "pace", "pitch", "energy", "stylePrompt", "streaming"):
        assert caps[name]["status"] == "unsupported"
    assert caps["guidePerformance"]["status"] == "planned"
    assert caps["diarization"]["status"] == "planned"
    assert caps["languages"] == ["en"]
