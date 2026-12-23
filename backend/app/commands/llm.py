"""Check the language-model setup from the command line.

    uv run python -m app.commands.llm                     # one short test prompt
    uv run python -m app.commands.llm "Explain BM25 in one sentence."
    uv run python -m app.commands.llm --list-models       # models your key can use (no quota spent)

Uses the same settings and client as the API (GEMINI_API_KEY, LLM_MODEL, … in
backend/.env). Each prompt is one request against the free tier's daily quota.
The key itself is never printed.
"""

import argparse
import sys

from app.api.deps import get_llm
from app.core.config import get_settings
from app.services.errors import LLMError
from app.services.llm import GeminiClient

DEFAULT_PROMPT = "In one sentence: what is retrieval-augmented generation?"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.commands.llm", description=__doc__.split("\n\n")[0])
    parser.add_argument("prompt", nargs="?", default=DEFAULT_PROMPT, help="the prompt to send")
    parser.add_argument("--list-models", action="store_true", help="list the models this key can use, send nothing")
    args = parser.parse_args(argv)

    llm = get_llm(get_settings())
    print(f"provider: {llm.provider}   model: {llm.model}   key set: {'yes' if llm.configured else 'no'}")
    try:
        if args.list_models:
            assert isinstance(llm, GeminiClient)
            for name in llm.list_models():
                print(("* " if name == llm.model else "  ") + name)
            return 0
        response = llm.generate(args.prompt)
    except LLMError as error:
        retry = f" (retry after {error.retry_after:.0f} s)" if error.retry_after is not None else ""
        print(f"error [{error.code}]: {error.message}{retry}", file=sys.stderr)
        return 1
    print(f"answered by {response.model} in {response.latency_ms} ms: {response.finish_reason}, "
          f"{response.input_tokens} tokens in, {response.output_tokens} out{' (TRUNCATED)' if response.truncated else ''}")
    print()
    print(response.text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
