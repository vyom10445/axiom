"""llm: the Gemini client's requests, responses, retries and errors.

No network: httpx2.MockTransport answers in Gemini's real formats (including its
google.rpc error details). The live API is checked by hand with
`uv run python -m app.commands.llm` (docs/ARCHITECTURE.md §6.11).
"""

import json
from collections.abc import Callable

import httpx2
import pytest
from pydantic import SecretStr

from app.services.errors import LLMError
from app.services.llm import GeminiClient, build_user_text

KEY = "test-key-123"
MODEL = "gemini-test-flash"


def answer(text: str = "An answer.", finish: str = "STOP", **extra) -> dict:
    return {
        "candidates": [{"content": {"role": "model", "parts": [{"text": text}]}, "finishReason": finish}],
        "usageMetadata": {"promptTokenCount": 12, "candidatesTokenCount": 5, "totalTokenCount": 17},
        "modelVersion": "gemini-test-flash-001",
        **extra,
    }


def google_error(status: int, code: str, message: str = "error", details: list | None = None) -> httpx2.Response:
    return httpx2.Response(status, json={"error": {"code": status, "message": message, "status": code, "details": details or []}})


def rate_limit(delay: str | None = "2s", per_day: bool = False) -> httpx2.Response:
    quota = "GenerateRequestsPerDayPerProjectPerModel-FreeTier" if per_day else "GenerateRequestsPerMinutePerProjectPerModel-FreeTier"
    details: list = [{"@type": "type.googleapis.com/google.rpc.QuotaFailure", "violations": [{"quotaId": quota}]}]
    if delay:
        details.append({"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": delay})
    return google_error(429, "RESOURCE_EXHAUSTED", "Quota exceeded", details)


class Recorder:
    """A scripted Gemini: returns the given responses in order, records every request."""

    def __init__(self, *responses: httpx2.Response | dict | Exception) -> None:
        self.responses = list(responses)
        self.requests: list[httpx2.Request] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        item = self.responses.pop(0) if len(self.responses) > 1 else self.responses[0]
        if isinstance(item, Exception):
            raise item
        return httpx2.Response(200, json=item) if isinstance(item, dict) else item

    def body(self, index: int = 0) -> dict:
        return json.loads(self.requests[index].content)


@pytest.fixture
def make_client() -> Callable[..., tuple[GeminiClient, Recorder, list[float]]]:
    def _make(*responses, key: str | None = KEY, **settings) -> tuple[GeminiClient, Recorder, list[float]]:
        recorder = Recorder(*(responses or (answer(),)))
        sleeps: list[float] = []
        client = GeminiClient(
            api_key=SecretStr(key) if key is not None else None,
            model=MODEL,
            transport=httpx2.MockTransport(recorder),
            sleep=sleeps.append,
            **settings,
        )
        return client, recorder, sleeps

    return _make


# --- the request ---------------------------------------------------------------------------


def test_the_request_carries_system_context_and_settings(make_client) -> None:
    client, gemini, _ = make_client(temperature=0.3, max_output_tokens=500)

    client.generate("What is attention?", system="Answer briefly.", context=["First passage.", "Second passage."])

    request = gemini.requests[0]
    assert request.method == "POST"
    assert request.url.path == f"/v1beta/models/{MODEL}:generateContent"
    assert request.headers["x-goog-api-key"] == KEY
    assert KEY not in str(request.url)  # never in the URL (URLs end up in logs)
    body = gemini.body()
    assert body["systemInstruction"] == {"parts": [{"text": "Answer briefly."}]}
    assert body["generationConfig"] == {"temperature": 0.3, "maxOutputTokens": 500}
    text = body["contents"][0]["parts"][0]["text"]
    assert body["contents"][0]["role"] == "user"
    assert text.index('<context index="1">\nFirst passage.') < text.index('<context index="2">') < text.index("What is attention?")


def test_per_call_settings_override_the_defaults_and_system_is_optional(make_client) -> None:
    client, gemini, _ = make_client()

    client.generate("Hi", temperature=0.9, max_output_tokens=64)

    body = gemini.body()
    assert body["generationConfig"] == {"temperature": 0.9, "maxOutputTokens": 64}
    assert "systemInstruction" not in body
    assert body["contents"][0]["parts"][0]["text"] == "Hi"  # no context: the prompt as is


def test_a_response_schema_asks_for_json_of_that_shape(make_client) -> None:
    schema = {"type": "object", "properties": {"title": {"type": "string"}}, "required": ["title"]}
    client, gemini, _ = make_client(answer('{"title": "Attention"}'))

    response = client.generate("Extract the title.", response_schema=schema)

    config = gemini.body()["generationConfig"]
    assert config["responseMimeType"] == "application/json"
    assert config["responseJsonSchema"] == schema
    assert response.text == '{"title": "Attention"}'  # returned as text: the caller validates it


def test_build_user_text_numbers_context_blocks() -> None:
    assert build_user_text("Q?") == "Q?"
    assert build_user_text("Q?", ["  a  ", "b"]) == '<context index="1">\na\n</context>\n\n<context index="2">\nb\n</context>\n\nQ?'


# --- the response --------------------------------------------------------------------------


def test_a_response_gives_text_model_tokens_and_latency(make_client) -> None:
    client, _, _ = make_client(answer("  Attention weighs tokens.  "))

    response = client.generate("Q")

    assert response.text == "Attention weighs tokens."
    assert response.model == "gemini-test-flash-001" and response.finish_reason == "STOP"
    assert (response.input_tokens, response.output_tokens) == (12, 5)
    assert response.truncated is False and response.latency_ms >= 0


def test_thinking_parts_are_not_the_answer_but_count_as_output(make_client) -> None:
    data = answer()
    data["candidates"][0]["content"]["parts"] = [{"text": "Let me think…", "thought": True}, {"text": "The answer."}]
    data["usageMetadata"]["thoughtsTokenCount"] = 40
    client, _, _ = make_client(data)

    response = client.generate("Q")

    assert response.text == "The answer." and response.output_tokens == 45


def test_a_cut_off_answer_is_returned_but_marked_truncated(make_client) -> None:
    client, _, _ = make_client(answer("A partial answ", finish="MAX_TOKENS"))
    response = client.generate("Q")
    assert response.truncated is True and response.text == "A partial answ"


@pytest.mark.parametrize(
    ("data", "code"),
    [
        ({"promptFeedback": {"blockReason": "SAFETY"}}, "blocked"),
        (answer("", finish="SAFETY"), "blocked"),
        (answer("text", finish="RECITATION"), "blocked"),
        ({"candidates": []}, "empty_response"),
        (answer("   "), "empty_response"),
        (answer("", finish="MAX_TOKENS"), "empty_response"),  # all of the budget spent thinking
    ],
)
def test_unusable_responses_are_errors(make_client, data: dict, code: str) -> None:
    client, gemini, _ = make_client(data)
    with pytest.raises(LLMError) as raised:
        client.generate("Q")
    assert raised.value.code == code and len(gemini.requests) == 1  # not retried


def test_a_response_that_is_not_json_is_a_bad_response(make_client) -> None:
    client, _, _ = make_client(httpx2.Response(200, text="<html>proxy error</html>"))
    with pytest.raises(LLMError) as raised:
        client.generate("Q")
    assert raised.value.code == "bad_response"


# --- refused before sending ----------------------------------------------------------------


@pytest.mark.parametrize("key", [None, ""])
def test_without_a_key_nothing_is_sent(make_client, key) -> None:
    client, gemini, _ = make_client(key=key)
    assert client.configured is False
    with pytest.raises(LLMError) as raised:
        client.generate("Q")
    assert raised.value.code == "not_configured" and gemini.requests == []


def test_an_empty_or_oversized_prompt_is_refused_locally(make_client) -> None:
    client, gemini, _ = make_client(max_input_chars=1000)
    for prompt, context in (("   ", ()), ("Q", ["x" * 1000])):
        with pytest.raises(LLMError) as raised:
            client.generate(prompt, context=context)
        assert raised.value.code == "invalid_request"
    assert gemini.requests == []  # no quota spent


# --- rate limits and retries ---------------------------------------------------------------


def test_a_short_rate_limit_is_waited_out_and_retried(make_client) -> None:
    client, gemini, sleeps = make_client(rate_limit("3s"), answer("ok"))

    assert client.generate("Q").text == "ok"

    assert len(gemini.requests) == 2 and sleeps == [3.0]  # the wait the provider asked for


def test_a_long_rate_limit_is_reported_with_retry_after_not_waited(make_client) -> None:
    client, gemini, sleeps = make_client(rate_limit("45s"))

    with pytest.raises(LLMError) as raised:
        client.generate("Q")

    assert (raised.value.code, raised.value.retry_after) == ("rate_limited", 45.0)
    assert len(gemini.requests) == 1 and sleeps == []


def test_the_daily_quota_is_never_retried(make_client) -> None:
    client, gemini, sleeps = make_client(rate_limit("3s", per_day=True))

    with pytest.raises(LLMError) as raised:
        client.generate("Q")

    assert raised.value.code == "quota_exhausted" and raised.value.retry_after == 3.0
    assert len(gemini.requests) == 1 and sleeps == []


def test_persistent_rate_limits_give_up_after_max_retries(make_client) -> None:
    client, gemini, sleeps = make_client(rate_limit("1s"), max_retries=2)
    with pytest.raises(LLMError) as raised:
        client.generate("Q")
    assert raised.value.code == "rate_limited" and len(gemini.requests) == 3 and sleeps == [1.0, 1.0]


def test_server_errors_are_retried_with_growing_waits(make_client) -> None:
    client, gemini, sleeps = make_client(google_error(503, "UNAVAILABLE"), google_error(500, "INTERNAL"), answer("ok"))

    assert client.generate("Q").text == "ok"

    assert len(gemini.requests) == 3
    assert 1.0 <= sleeps[0] <= 1.25 and 2.0 <= sleeps[1] <= 2.5  # exponential backoff with jitter


def test_an_outage_is_reported_after_the_retries(make_client) -> None:
    client, gemini, _ = make_client(google_error(503, "UNAVAILABLE"), max_retries=1)
    with pytest.raises(LLMError) as raised:
        client.generate("Q")
    assert raised.value.code == "unavailable" and len(gemini.requests) == 2


@pytest.mark.parametrize(
    ("failure", "code"),
    [
        (httpx2.ReadTimeout("slow"), "timeout"),
        (httpx2.ConnectError("refused"), "unavailable"),
    ],
)
def test_timeouts_and_connection_errors_are_retried_then_reported(make_client, failure, code) -> None:
    client, gemini, _ = make_client(failure, max_retries=2)
    with pytest.raises(LLMError) as raised:
        client.generate("Q")
    assert raised.value.code == code and len(gemini.requests) == 3

    recovering, gemini, _ = make_client(failure, answer("back"))
    assert recovering.generate("Q").text == "back" and len(gemini.requests) == 2


@pytest.mark.parametrize(
    ("response", "code"),
    [
        (
            google_error(400, "INVALID_ARGUMENT", "API key not valid", [
                {"@type": "type.googleapis.com/google.rpc.ErrorInfo", "reason": "API_KEY_INVALID"},
            ]),
            "auth_failed",
        ),
        (google_error(403, "PERMISSION_DENIED"), "auth_failed"),
        (google_error(404, "NOT_FOUND", "models/x is not found"), "model_not_found"),
        (google_error(400, "INVALID_ARGUMENT", "input too long"), "invalid_request"),
        (httpx2.Response(418, text="teapot"), "unavailable"),
    ],
)  # fmt: skip
def test_errors_that_cannot_succeed_are_not_retried(make_client, response, code) -> None:
    client, gemini, sleeps = make_client(response)
    with pytest.raises(LLMError) as raised:
        client.generate("Q")
    assert raised.value.code == code and len(gemini.requests) == 1 and sleeps == []
    assert KEY not in raised.value.message


# --- listing models ------------------------------------------------------------------------


def test_list_models_keeps_generating_models_across_pages(make_client) -> None:
    page1 = {"models": [
        {"name": "models/gemini-b", "supportedGenerationMethods": ["generateContent", "countTokens"]},
        {"name": "models/embedding-x", "supportedGenerationMethods": ["embedContent"]},
    ], "nextPageToken": "p2"}  # fmt: skip
    page2 = {"models": [{"name": "models/gemini-a", "supportedGenerationMethods": ["generateContent"]}]}
    client, gemini, _ = make_client(page1, page2)

    assert client.list_models() == ["gemini-a", "gemini-b"]
    assert gemini.requests[1].url.params["pageToken"] == "p2"
