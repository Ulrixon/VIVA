from fastapi.testclient import TestClient

from app import app

client = TestClient(app)


def test_health_returns_ok_and_version():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": "dev"}


def test_unknown_route_returns_404():
    response = client.get("/does-not-exist")
    assert response.status_code == 404
