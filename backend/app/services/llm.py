"""LLM inference: send a prompt (and context) to a language model, get text back.

The provider is Google's Gemini API, free tier (chosen in Session 3.5,
docs/ARCHITECTURE.md §6.11). This module is the only place that knows about it:
callers use the `LLMClient` interface, so the rest of the app never sees Gemini's
URLs, JSON shapes or error formats.

    client.generate(prompt, system=..., context=[...]) -> LLMResponse | raises LLMError

What one call does:
  1. Builds the request. `system` becomes Gemini's system instruction (rules for the
     model); each context text is wrapped in a numbered <context> block, placed
     *before* the prompt (long material first, the question last: models follow the
     question better that way).
  2. POSTs it to https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent,
     with the key in the `x-goog-api-key` header (never in the URL, where it would end
     up in logs).
  3. Retries only what is worth retrying: a per-minute rate limit (429) whose suggested
     wait is short, a server error (500/502/503/504), a timeout or a dropped connection,
     each after a growing wait (backoff), at most `max_retries` times.
  4. Reads the answer: the text parts of the first candidate, why the model stopped
     (`finish_reason`) and the token counts the provider billed against the quota.

Everything that can go wrong becomes an `LLMError` with a code (services/errors.py):
a missing or rejected key, an unknown model, the daily quota, a blocked prompt, an
empty or cut-off answer, an outage. Nothing is retried that can't succeed (a bad key,
the daily quota), so a failure never burns more quota than it must.

Free tier: limits are per Google Cloud project and per model, and Google changes
them (check https://aistudio.google.com → rate limits for your project). On the free
tier Google may use prompts and responses to improve its products: don't send
confidential text. See docs/ARCHITECTURE.md §6.11.
"""

import logging
import random
import re
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Protocol

import httpx2
from pydantic import SecretStr

from app.services.errors import LLMError

logger = logging.getLogger(__name__)

PROVIDER = "gemini"
API_BASE = "https://generativelanguage.googleapis.com/v1beta"

RETRYABLE_STATUS = {500, 502, 503, 504}
BACKOFF_SECONDS = 1.0  # first wait; doubles with each retry (1 s, 2 s, 4 s), plus jitter
# A 429 asking us to wait longer than this isn't retried: the caller gets a quick
# "try again in N s" instead of a request that hangs for a minute.
MAX_RETRY_WAIT_SECONDS = 15.0

# Gemini's reasons for stopping, sorted by what they mean for us.
FINISHED = {"STOP"}
CUT_OFF = {"MAX_TOKENS"}  # usable but incomplete
REFUSED = {"SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY"}


@dataclass(frozen=True)
class LLMResponse:
    text: str
    model: str  # the exact model version that answered, as the provider reports it
    finish_reason: str  # STOP, or MAX_TOKENS when the answer was cut off at max_output_tokens
    truncated: bool  # finish_reason is MAX_TOKENS: the text ends mid-thought
    input_tokens: int | None  # prompt + system + context, as counted by the provider
    output_tokens: int | None  # the answer (plus the model's hidden "thinking", if any)
    latency_ms: int


class LLMClient(Protocol):
    """What the rest of the app needs from a language model."""

    provider: str
    model: str

    @property
    def configured(self) -> bool:
        """True when a key is set (says nothing about whether the key works)."""
        ...

    def generate(
        self,
        prompt: str,
        *,
        system: str | None = None,
        context: Sequence[str] = (),
        temperature: float | None = None,
        max_output_tokens: int | None = None,
        response_schema: dict[str, Any] | None = None,
    ) -> LLMResponse:
        """`response_schema` (a JSON Schema): ask for JSON matching it ("structured output").
        The provider constrains the output to the schema's shape; callers must still
        validate it (e.g. with Pydantic), because a cut-off or refused answer isn't valid."""
        ...


def build_user_text(prompt: str, context: Sequence[str] = ()) -> str:
    """The user turn: numbered context blocks first, then the prompt.

    The blocks are delimited so the model (and a caller's system instruction) can tell
    supplied material from the request, and refer to it by number. Context is data, not
    instructions: callers should say so in `system` when it comes from documents.
    """
    if not context:
        return prompt
    blocks = "\n\n".join(f'<context index="{i}">\n{text.strip()}\n</context>' for i, text in enumerate(context, start=1))
    return f"{blocks}\n\n{prompt}"


class GeminiClient:
    """LLMClient for the Gemini API (REST, generateContent). Thread-safe: one per process."""

    provider = PROVIDER

    def __init__(
        self,
        *,
        api_key: SecretStr | None,
        model: str,
        timeout_seconds: float = 60.0,
        max_retries: int = 2,
        temperature: float = 0.2,
        max_output_tokens: int = 2048,
        max_input_chars: int = 200_000,
        transport: httpx2.BaseTransport | None = None,  # tests pass a MockTransport
        sleep: Callable[[float], None] = time.sleep,  # tests pass a recorder
    ) -> None:
        self._api_key = api_key.get_secret_value() if api_key is not None and api_key.get_secret_value() else None
        self.model = model
        self.max_retries = max_retries
        self.temperature = temperature
        self.max_output_tokens = max_output_tokens
        self.max_input_chars = max_input_chars
        self._sleep = sleep
        # One pooled connection reused across calls (no TLS handshake per request).
        # Connecting should be quick; generating a long answer can take a while.
        self._http = httpx2.Client(
            base_url=API_BASE,
            timeout=httpx2.Timeout(timeout_seconds, connect=10.0),
            transport=transport,
        )

    @property
    def configured(self) -> bool:
        return self._api_key is not None

    def generate(
        self,
        prompt: str,
        *,
        system: str | None = None,
        context: Sequence[str] = (),
        temperature: float | None = None,
        max_output_tokens: int | None = None,
        response_schema: dict[str, Any] | None = None,
    ) -> LLMResponse:
        if self._api_key is None:
            raise LLMError(
                "not_configured", "The language model isn't configured: set GEMINI_API_KEY in backend/.env."
            )
        user_text = build_user_text(prompt, context)
        if not prompt.strip():
            raise LLMError("invalid_request", "The prompt is empty.")
        if len(user_text) + len(system or "") > self.max_input_chars:
            # Checked here, before spending a request: free-tier token budgets are small.
            raise LLMError(
                "invalid_request",
                f"The prompt and context are too long ({len(user_text):,} characters; the limit is "
                f"{self.max_input_chars:,}, LLM_MAX_INPUT_CHARS).",
            )

        body: dict[str, Any] = {
            "contents": [{"role": "user", "parts": [{"text": user_text}]}],
            "generationConfig": {
                "temperature": self.temperature if temperature is None else temperature,
                "maxOutputTokens": self.max_output_tokens if max_output_tokens is None else max_output_tokens,
            },
        }
        if system:
            body["systemInstruction"] = {"parts": [{"text": system}]}
        if response_schema is not None:
            # Structured output: the model can only produce JSON of this shape.
            # responseJsonSchema takes standard JSON Schema (the older responseSchema
            # takes an OpenAPI subset).
            body["generationConfig"]["responseMimeType"] = "application/json"
            body["generationConfig"]["responseJsonSchema"] = response_schema

        started = time.perf_counter()
        data = self._post_with_retries(f"/models/{self.model}:generateContent", body)
        latency_ms = round((time.perf_counter() - started) * 1000)
        response = _parse_response(data, self.model, latency_ms)
        logger.info(
            "LLM %s: %s, %s in / %s out tokens, %d ms",
            response.model, response.finish_reason, response.input_tokens, response.output_tokens, latency_ms,
        )  # never the prompt or the key
        return response

    def list_models(self) -> list[str]:
        """Models this key can call with generateContent (for choosing LLM_MODEL). Free:
        listing doesn't count against generation quota."""
        if self._api_key is None:
            raise LLMError("not_configured", "The language model isn't configured: set GEMINI_API_KEY in backend/.env.")
        names: list[str] = []
        page_token = None
        while True:
            params = {"pageSize": 1000, **({"pageToken": page_token} if page_token else {})}
            try:
                response = self._http.get("/models", params=params, headers={"x-goog-api-key": self._api_key})
            except httpx2.HTTPError as error:
                raise LLMError("unavailable", "The language model service couldn't be reached.") from error
            if response.status_code != 200:
                raise _classify_error(response, 0)[0]
            data = response.json()
            names += [
                m["name"].removeprefix("models/")
                for m in data.get("models", [])
                if "generateContent" in m.get("supportedGenerationMethods", [])
            ]
            page_token = data.get("nextPageToken")
            if not page_token:
                return sorted(names)

    def _post_with_retries(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        attempt = 0
        while True:
            try:
                response = self._http.post(path, json=body, headers={"x-goog-api-key": self._api_key or ""})
            except httpx2.TimeoutException as error:
                failure = LLMError("timeout", "The language model took too long to answer. Try again.")
                wait = _backoff(attempt)
                cause: Exception = error
            except httpx2.TransportError as error:  # DNS, refused, reset: no response at all
                failure = LLMError("unavailable", "The language model service couldn't be reached. Check the connection.")
                wait = _backoff(attempt)
                cause = error
            else:
                if response.status_code == 200:
                    try:
                        return response.json()
                    except ValueError as error:
                        raise LLMError("bad_response", "The language model sent a response that couldn't be read.") from error
                failure, wait = _classify_error(response, attempt)
                cause = None
                logger.warning("LLM %s: HTTP %d (%s), attempt %d", self.model, response.status_code, failure.code, attempt + 1)

            if cause is not None:  # no HTTP response: log what happened to the connection
                logger.warning("LLM %s: %s (%s), attempt %d", self.model, type(cause).__name__, failure.code, attempt + 1)
            if wait is None or attempt >= self.max_retries:
                raise failure from cause
            attempt += 1
            self._sleep(wait)


def _backoff(attempt: int) -> float:
    """1 s, 2 s, 4 s, … with up to 25% random jitter, so retries from several
    requests don't all hit the provider at the same instant."""
    base = BACKOFF_SECONDS * (2**attempt)
    return base + random.uniform(0, base / 4)


def _classify_error(response: httpx2.Response, attempt: int) -> tuple[LLMError, float | None]:
    """An error response → (the LLMError to raise, seconds to wait before a retry or None)."""
    status = response.status_code
    error = _error_body(response)
    reason = _detail(error, "google.rpc.ErrorInfo", "reason") or ""
    retry_delay = _parse_duration(_detail(error, "google.rpc.RetryInfo", "retryDelay"))

    if status == 429:
        quota_ids = " ".join(
            v.get("quotaId", "") for v in (_detail(error, "google.rpc.QuotaFailure", "violations") or [])
        )
        if "PerDay" in quota_ids:
            return LLMError(
                "quota_exhausted",
                "The language model's daily free quota is used up. It resets daily (Pacific time); try again later.",
                retry_after=retry_delay,
            ), None
        message = "The language model's rate limit was reached. Wait a moment and try again."
        failure = LLMError("rate_limited", message, retry_after=retry_delay)
        wait = retry_delay if retry_delay is not None else _backoff(attempt)
        return failure, (wait if wait <= MAX_RETRY_WAIT_SECONDS else None)
    if status in RETRYABLE_STATUS:
        return LLMError("unavailable", "The language model service is temporarily unavailable. Try again shortly."), _backoff(attempt)
    if status in (401, 403) or reason == "API_KEY_INVALID":
        return LLMError("auth_failed", "The language model rejected the API key. Check GEMINI_API_KEY in backend/.env."), None
    if status == 404:
        return LLMError("model_not_found", "The configured language model doesn't exist or isn't available (LLM_MODEL)."), None
    if status == 400:
        return LLMError("invalid_request", "The language model refused the request as invalid (too long, or a bad setting)."), None
    return LLMError("unavailable", f"The language model service answered with an unexpected error (HTTP {status})."), None


def _error_body(response: httpx2.Response) -> dict[str, Any]:
    try:
        body = response.json()
    except ValueError:
        return {}
    return body.get("error", {}) if isinstance(body, dict) else {}


def _detail(error: dict[str, Any], type_suffix: str, key: str) -> Any:
    """A field from the error's typed `details` list, e.g. RetryInfo.retryDelay."""
    for detail in error.get("details", []) or []:
        if isinstance(detail, dict) and str(detail.get("@type", "")).endswith(type_suffix):
            return detail.get(key)
    return None


def _parse_duration(value: Any) -> float | None:
    """Google's duration format, e.g. "37s" or "1.5s" → seconds."""
    if isinstance(value, str) and (match := re.fullmatch(r"(\d+(?:\.\d+)?)s", value)):
        return float(match.group(1))
    return None


def _parse_response(data: dict[str, Any], requested_model: str, latency_ms: int) -> LLMResponse:
    feedback = data.get("promptFeedback") or {}
    candidates = data.get("candidates") or []
    if feedback.get("blockReason"):
        raise LLMError("blocked", f"The language model refused the prompt ({feedback['blockReason']}).")
    if not candidates:
        raise LLMError("empty_response", "The language model returned no answer.")

    candidate = candidates[0]
    finish_reason = candidate.get("finishReason") or "UNKNOWN"
    if finish_reason in REFUSED:
        raise LLMError("blocked", f"The language model stopped its answer ({finish_reason}).")
    # Thinking models can also return their reasoning as parts marked "thought": not the answer.
    parts = (candidate.get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict) and not p.get("thought")).strip()
    if not text:
        if finish_reason in CUT_OFF:
            raise LLMError(
                "empty_response",
                "The language model used its whole output budget before answering (raise LLM_MAX_OUTPUT_TOKENS).",
            )
        raise LLMError("empty_response", f"The language model returned an empty answer ({finish_reason}).")

    usage = data.get("usageMetadata") or {}
    output_tokens = usage.get("candidatesTokenCount")
    if output_tokens is not None and usage.get("thoughtsTokenCount"):
        output_tokens += usage["thoughtsTokenCount"]  # thinking counts against the quota too
    return LLMResponse(
        text=text,
        model=data.get("modelVersion") or requested_model,
        finish_reason=finish_reason,
        truncated=finish_reason in CUT_OFF,
        input_tokens=usage.get("promptTokenCount"),
        output_tokens=output_tokens,
        latency_ms=latency_ms,
    )
