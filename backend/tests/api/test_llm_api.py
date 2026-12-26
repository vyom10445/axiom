"""The LLM at the HTTP boundary: the status endpoint, and how LLMError codes become
responses (status, Retry-After, a safe message). No network: get_llm is overridden."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.api.deps import get_llm
from app.api.errors import STATUS_BY_LLM_CODE, install_error_handlers
from app.core.config import Settings
from app.main import app
from app.services.errors import LLMError
from app.services.llm import GeminiClient
from tests.fakes import FakeLLM


@pytest.mark.parametrize("configured", [True, False])
def test_llm_status_reports_configuration_without_calling_the_provider(signed_in_client: TestClient, configured: bool) -> None:
    fake = FakeLLM(model="gemini-x", configured=configured)
    app.dependency_overrides[get_llm] = lambda: fake
    try:
        response = signed_in_client.get("/api/v1/health/llm")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json() == {"provider": "fake", "model": "gemini-x", "configured": configured}
    assert fake.calls == []  # no quota spent on health checks


def test_the_real_client_status_never_reveals_the_key(signed_in_client: TestClient) -> None:
    key = "AIza-secret-test-key"
    real = GeminiClient(api_key=SecretStr(key), model="gemini-x")
    app.dependency_overrides[get_llm] = lambda: real
    try:
        response = signed_in_client.get("/api/v1/health/llm")
    finally:
        app.dependency_overrides.clear()

    assert response.json()["configured"] is True and key not in response.text


def test_the_key_is_a_secret_in_settings() -> None:
    settings = Settings(database_url="postgresql+psycopg://u:p@localhost/db", gemini_api_key="AIza-secret")
    assert "AIza-secret" not in repr(settings) and "AIza-secret" not in str(settings.model_dump())


@pytest.fixture
def raising_app() -> TestClient:
    """A throwaway app whose route raises whatever LLMError the test sets."""
    test_app = FastAPI()
    install_error_handlers(test_app)
    state: dict = {}

    @test_app.get("/llm")
    def call_llm() -> None:
        raise state["error"]

    client = TestClient(test_app)
    client.state = state  # type: ignore[attr-defined]
    return client


@pytest.mark.parametrize(
    ("code", "status"),
    [
        ("rate_limited", 429), ("quota_exhausted", 429),
        ("not_configured", 503), ("auth_failed", 503), ("model_not_found", 503), ("unavailable", 503), ("timeout", 503),
        ("invalid_request", 502), ("blocked", 502), ("empty_response", 502), ("bad_response", 502),
    ],
)  # fmt: skip
def test_each_llm_error_code_has_its_status(raising_app: TestClient, code: str, status: int) -> None:
    raising_app.state["error"] = LLMError(code, f"safe message for {code}")

    response = raising_app.get("/llm")

    assert response.status_code == status
    assert response.json() == {"detail": f"safe message for {code}", "code": code}
    assert "retry-after" not in response.headers


def test_every_code_is_mapped() -> None:
    assert set(STATUS_BY_LLM_CODE) == {
        "rate_limited", "quota_exhausted", "not_configured", "auth_failed", "model_not_found", "unavailable",
        "timeout", "invalid_request", "blocked", "empty_response", "bad_response", "daily_limit_reached",
    }  # fmt: skip


def test_rate_limits_tell_the_client_when_to_retry(raising_app: TestClient) -> None:
    raising_app.state["error"] = LLMError("rate_limited", "slow down", retry_after=12.3)

    response = raising_app.get("/llm")

    assert response.status_code == 429 and response.headers["retry-after"] == "13"  # whole seconds, rounded up
