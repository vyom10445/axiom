from fastapi.testclient import TestClient

FRONTEND_ORIGIN = "http://localhost:5173"


def test_health_returns_ok(client: TestClient) -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "axiom-backend"
    assert body["version"] == "0.1.0"
    assert body["environment"] in {"development", "test", "production"}


def test_unversioned_path_is_gone(client: TestClient) -> None:
    # All endpoints live under /api/v1; the Session 1.2 path no longer exists.
    assert client.get("/api/health").status_code == 404


def test_unknown_route_returns_404(client: TestClient) -> None:
    assert client.get("/api/v1/does-not-exist").status_code == 404


def test_openapi_schema_lists_versioned_routes(client: TestClient) -> None:
    paths = client.get("/api/v1/openapi.json").json()["paths"]

    assert "/api/v1/health" in paths
    assert "/api/v1/health/db" in paths


def test_cors_allows_frontend_origin(client: TestClient) -> None:
    response = client.get("/api/v1/health", headers={"Origin": FRONTEND_ORIGIN})

    assert response.headers.get("access-control-allow-origin") == FRONTEND_ORIGIN
    assert response.headers.get("access-control-allow-credentials") == "true"  # the session cookie


def test_cors_preflight_from_frontend_origin(client: TestClient) -> None:
    # Browsers send this OPTIONS "preflight" before non-simple requests (e.g. JSON POSTs).
    response = client.options(
        "/api/v1/health",
        headers={
            "Origin": FRONTEND_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        },
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == FRONTEND_ORIGIN


def test_cors_allows_range_requests_for_the_pdf_reader(client: TestClient) -> None:
    # pdf.js sends Range headers cross-origin; the preflight must allow them...
    preflight = client.options(
        "/api/v1/health",
        headers={
            "Origin": FRONTEND_ORIGIN,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "range",
        },
    )
    assert preflight.status_code == 200
    assert "range" in preflight.headers["access-control-allow-headers"].lower()

    # ...and the response must let it read Accept-Ranges / Content-Range.
    response = client.get("/api/v1/health", headers={"Origin": FRONTEND_ORIGIN})
    exposed = {h.strip().lower() for h in response.headers["access-control-expose-headers"].split(",")}
    assert {"accept-ranges", "content-range"} <= exposed


def test_cors_rejects_unknown_origin(client: TestClient) -> None:
    response = client.get("/api/v1/health", headers={"Origin": "https://evil.example"})

    # The request itself is served, but without the CORS header the browser
    # refuses to hand the response to the other site's JavaScript.
    assert "access-control-allow-origin" not in response.headers
