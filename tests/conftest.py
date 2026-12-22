import pytest
from fastapi.testclient import TestClient

from server.main import LOGIN_ATTEMPTS, app

HEADERS = {"X-RecruitAI-Request": "1"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("RECRUITAI_DB", str(tmp_path / "test.sqlite3"))
    monkeypatch.delenv("RECRUITAI_PASSWORD", raising=False)
    monkeypatch.delenv("APP_ENV", raising=False)
    LOGIN_ATTEMPTS.clear()
    with TestClient(app, headers=HEADERS) as c:
        yield c
