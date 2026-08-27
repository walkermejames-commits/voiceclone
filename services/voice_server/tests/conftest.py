from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from services.voice_server.app import create_app
from services.voice_server.config import Settings


@pytest.fixture
def client_factory(tmp_path):
    opened: list[TestClient] = []

    def factory(**overrides):
        settings = Settings.for_test(tmp_path / uuid.uuid4().hex, **overrides)
        app = create_app(settings)
        client = TestClient(app)
        client.__enter__()
        opened.append(client)
        return app, client, settings

    yield factory
    for client in opened:
        client.__exit__(None, None, None)


@pytest.fixture
def app_client(client_factory):
    return client_factory()
