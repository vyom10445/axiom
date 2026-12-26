"""embeddings: the real embedder's error handling, and (opt-in) the real model itself.

The model test downloads/loads ~130 MB and takes seconds, so it runs only with
AXIOM_TEST_MODEL=1:  AXIOM_TEST_MODEL=1 uv run pytest tests/services/test_embeddings.py
"""

import math
import os
import sys
from types import SimpleNamespace

import numpy as np
import pytest

from app.models.paper_chunk import EMBEDDING_DIMENSION
from app.services.embeddings import (
    EMBEDDING_REVISION,
    MAX_INPUT_TOKENS,
    MODEL_ID,
    QUERY_INSTRUCTION,
    EmbeddingError,
    OnnxEmbedder,
    model_file,
)


def test_the_model_id_names_the_pinned_revision() -> None:
    assert MODEL_ID.startswith("BAAI/bge-small-en-v1.5@") and len(MODEL_ID.split("@")[1]) == 12
    assert OnnxEmbedder.dimension == EMBEDDING_DIMENSION == 384


def test_a_model_that_cannot_load_is_reported_as_unavailable(monkeypatch) -> None:
    monkeypatch.setitem(sys.modules, "onnxruntime", None)  # makes the import fail
    with pytest.raises(EmbeddingError) as raised:
        OnnxEmbedder().embed(["text"])
    assert raised.value.code == "model_unavailable"


class FakeSession:
    """Stands in for the model: records what each run got."""

    def __init__(self, dimension: int = EMBEDDING_DIMENSION) -> None:
        self.dimension = dimension
        self.masks: list[list[list[int]]] = []

    def get_outputs(self) -> list[SimpleNamespace]:
        return [SimpleNamespace(shape=["batch", "tokens", self.dimension])]

    def run(self, _, inputs: dict) -> list[np.ndarray]:
        self.masks.append(inputs["attention_mask"].tolist())
        output = np.zeros((*inputs["input_ids"].shape, self.dimension))
        output[:, 0] = 2.0  # the first token stands for the text...
        output[:, 1:] = 9.0  # ...and no other token may count
        return [output]


@pytest.fixture
def use_session(monkeypatch, tmp_path):
    """Put a fake model behind a real, tiny tokenizer (one token per word), so a change in the
    tokenizers library shows here and not first on a server."""
    import onnxruntime
    from tokenizers import Tokenizer
    from tokenizers.models import WordLevel
    from tokenizers.pre_tokenizers import WhitespaceSplit

    tokenizer = Tokenizer(WordLevel({"[PAD]": 0, "[UNK]": 1}, unk_token="[UNK]"))
    tokenizer.pre_tokenizer = WhitespaceSplit()
    file = tmp_path / "tokenizer.json"
    tokenizer.save(str(file))

    def use(session: FakeSession) -> FakeSession:
        monkeypatch.setattr("app.services.embeddings.model_file", lambda name: str(file))
        monkeypatch.setattr(onnxruntime, "InferenceSession", lambda *args, **kwargs: session)
        return session

    return use


def test_a_model_of_another_size_is_refused(use_session) -> None:
    use_session(FakeSession(768))
    with pytest.raises(EmbeddingError) as raised:
        OnnxEmbedder().embed(["text"])
    assert raised.value.code == "model_mismatch" and "768" in raised.value.message


@pytest.mark.parametrize(("downloaded", "calls"), [(True, [True]), (False, [True, False])])
def test_the_local_copy_is_used_first_and_downloaded_only_when_missing(monkeypatch, downloaded, calls) -> None:
    import huggingface_hub

    asked: list[bool] = []

    def download(repo: str, name: str, *, revision: str, local_files_only: bool = False) -> str:
        assert revision == EMBEDDING_REVISION
        asked.append(local_files_only)
        if local_files_only and not downloaded:
            raise OSError("not in the cache")
        return name

    monkeypatch.setattr(huggingface_hub, "hf_hub_download", download)
    assert model_file("tokenizer.json") == "tokenizer.json"
    assert asked == calls


def test_embed_runs_one_batch_per_lock_and_makes_unit_vectors_from_the_first_token(use_session) -> None:
    session = use_session(FakeSession())
    vectors = OnnxEmbedder(batch_size=3).embed(["a", "b c d", *(f"passage {i}" for i in range(5))])

    assert len(vectors) == 7
    assert vectors[0] == pytest.approx([1 / math.sqrt(EMBEDDING_DIMENSION)] * EMBEDDING_DIMENSION)
    # Batches of 3, each under its own lock: a query can run between them.
    assert [len(mask) for mask in session.masks] == [3, 3, 1]
    assert session.masks[0] == [[1, 0, 0], [1, 1, 1], [1, 1, 0]]  # padding is hidden from the model


def test_a_text_longer_than_the_model_reads_is_cut(use_session, caplog) -> None:
    session = use_session(FakeSession())
    OnnxEmbedder().embed(["word " * 600])
    assert len(session.masks[0][0]) == MAX_INPUT_TOKENS
    assert "cut off" in caplog.text


def test_only_queries_get_the_instruction(use_session) -> None:
    session = use_session(FakeSession())
    embedder = OnnxEmbedder()
    embedder.embed(["what is attention?"])
    embedder.embed_query("what is attention?")
    assert [len(mask[0]) for mask in session.masks] == [3, 3 + len(QUERY_INSTRUCTION.split())]


@pytest.mark.skipif(os.environ.get("AXIOM_TEST_MODEL") != "1", reason="loads the real model; set AXIOM_TEST_MODEL=1")
def test_the_real_model_makes_unit_vectors_that_reflect_meaning() -> None:
    embedder = OnnxEmbedder()
    texts = [
        "The Transformer relies entirely on self-attention to compute representations of its input.",
        "Self-attention lets the model relate every position of a sequence to every other position.",
        "Viral fitness was measured across serial transfers of bacteriophage populations.",
    ]
    attention_a, attention_b, virus = embedder.embed(texts)

    for vector in (attention_a, attention_b, virus):
        assert len(vector) == 384 and math.isclose(math.sqrt(sum(x * x for x in vector)), 1.0, abs_tol=1e-5)

    def cosine(a, b):
        return sum(x * y for x, y in zip(a, b, strict=True))  # unit vectors: dot product = cosine

    assert cosine(attention_a, attention_b) > cosine(attention_a, virus) + 0.1
    assert embedder.embed(texts[:1])[0] == pytest.approx(attention_a, abs=1e-5)  # deterministic


@pytest.mark.skipif(os.environ.get("AXIOM_TEST_MODEL") != "1", reason="loads the real model; set AXIOM_TEST_MODEL=1")
def test_a_real_query_is_closest_to_the_passage_that_answers_it() -> None:
    embedder = OnnxEmbedder()
    passages = [
        "We scale the dot products by one over the square root of the key dimension, because for large "
        "values the dot products grow large and push the softmax into regions with tiny gradients.",
        "Residual learning reformulates layers as learning residual functions with reference to the inputs.",
        "Viral fitness was measured across serial transfers of bacteriophage populations.",
    ]
    vectors = embedder.embed(passages)
    query = embedder.embed_query("Why are attention scores divided by the square root of the dimension?")

    scores = [sum(q * p for q, p in zip(query, vector, strict=True)) for vector in vectors]
    assert math.isclose(math.sqrt(sum(x * x for x in query)), 1.0, abs_tol=1e-5)
    assert scores.index(max(scores)) == 0 and scores[0] > max(scores[1:]) + 0.1


@pytest.mark.skipif(os.environ.get("AXIOM_TEST_MODEL") != "1", reason="loads the real model; set AXIOM_TEST_MODEL=1")
def test_batching_does_not_change_the_vectors() -> None:
    texts = ["short", "A much longer passage about attention, so that the short one is padded. " * 5]
    together, alone = OnnxEmbedder(batch_size=2).embed(texts), OnnxEmbedder(batch_size=1).embed(texts)
    for a, b in zip(together, alone, strict=True):
        assert a == pytest.approx(b, abs=1e-5)
