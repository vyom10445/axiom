from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

FRONTEND_ORIGIN = "http://localhost:5173"


def test_health_returns_ok() -> None:
    response = client.get("/api/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "axiom-backend"
    assert body["version"] == "0.1.0"
    assert body["environment"] in {"development", "test", "production"}


def test_cors_allows_frontend_origin() -> None:
    response = client.get("/api/health", headers={"Origin": FRONTEND_ORIGIN})

    assert response.headers.get("access-control-allow-origin") == FRONTEND_ORIGIN


def test_cors_preflight_from_frontend_origin() -> None:
    # Browsers send this OPTIONS "preflight" before non-simple requests (e.g. JSON POSTs).
    response = client.options(
        "/api/health",
        headers={
            "Origin": FRONTEND_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        },
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == FRONTEND_ORIGIN


def test_cors_rejects_unknown_origin() -> None:
    response = client.get("/api/health", headers={"Origin": "https://evil.example"})

    # The request itself is served, but without the CORS header the browser
    # refuses to hand the response to the other site's JavaScript.
    assert "access-control-allow-origin" not in response.headers


def test_unknown_route_returns_404() -> None:
    assert client.get("/api/does-not-exist").status_code == 404
