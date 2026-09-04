from __future__ import annotations


def test_studio_origin_is_allowed(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/health", headers={"Origin": "http://localhost:3000"})
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert response.headers.get("access-control-allow-credentials") == "true"


def test_unknown_origin_is_not_reflected(app_client):
    _app, client, _settings = app_client
    response = client.get("/v1/health", headers={"Origin": "https://evil.example"})
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") != "https://evil.example"


def test_preflight_allows_token_header(app_client):
    _app, client, _settings = app_client
    response = client.options(
        "/v1/synthesis",
        headers={
            "Origin": "http://127.0.0.1:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,x-chipvoice-token",
        },
    )
    assert response.status_code in {200, 204}
    allow_headers = response.headers.get("access-control-allow-headers", "").lower()
    assert "x-chipvoice-token" in allow_headers
    assert response.headers.get("access-control-allow-origin") == "http://127.0.0.1:3000"


def test_wildcard_cors_rejected_at_startup(tmp_path):
    from services.voice_server.config import Settings

    settings = Settings.for_test(tmp_path, allow_origins=("*",))
    try:
        settings.validate_startup()
    except SystemExit as exc:
        assert "Wildcard" in str(exc)
    else:
        raise AssertionError("wildcard CORS must fail closed")
