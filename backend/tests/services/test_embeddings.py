"""embeddings: the real embedder's error handling, and (opt-in) the real model itself.

The model test downloads/loads ~130 MB and takes seconds, so it runs only with
AXIOM_TEST_MODEL=1:  AXIOM_TEST_MODEL=1 uv run pytest tests/services/test_embeddings.py
"""

import math
import os
import sys

import pytest

from app.models.paper_chunk import EMBEDDING_DIMENSION
from app.services.embeddings import MODEL_ID, QUERY_INSTRUCTION, EmbeddingError, SentenceTransformerEmbedder


def test_the_model_id_names_the_pinned_revision() -> None:
    assert MODEL_ID.startswith("BAAI/bge-small-en-v1.5@") and len(MODEL_ID.split("@")[1]) == 12
    assert SentenceTransformerEmbedder.dimension == EMBEDDING_DIMENSION == 384


def test_a_model_that_cannot_load_is_reported_as_unavailable(monkeypatch) -> None:
    monkeypatch.setitem(sys.modules, "sentence_transformers", None)  # makes the import fail
    with pytest.raises(EmbeddingError) as raised:
        SentenceTransformerEmbedder().embed(["text"])
    assert raised.value.code == "model_unavailable"


def test_a_model_of_another_size_is_refused(monkeypatch) -> None:
    class WrongSizeModel:
        def __init__(self, *args, **kwargs) -> None:
            pass

        def get_embedding_dimension(self) -> int:
            return 768

    import sentence_transformers

    monkeypatch.setattr(sentence_transformers, "SentenceTransformer", WrongSizeModel)
    with pytest.raises(EmbeddingError) as raised:
        SentenceTransformerEmbedder().embed(["text"])
    assert raised.value.code == "model_mismatch" and "768" in raised.value.message


@pytest.mark.parametrize(("downloaded", "calls"), [(True, [True]), (False, [True, False])])
def test_the_local_copy_is_used_first_and_downloaded_only_when_missing(monkeypatch, downloaded, calls) -> None:
    asked: list[bool] = []

    class Model:
        def __init__(self, *args, local_files_only: bool = False, **kwargs) -> None:
            asked.append(local_files_only)
            if local_files_only and not downloaded:
                raise OSError("not in the cache")

        def get_embedding_dimension(self) -> int:
            return EMBEDDING_DIMENSION

    import sentence_transformers

    monkeypatch.setattr(sentence_transformers, "SentenceTransformer", Model)
    SentenceTransformerEmbedder()._load()
    assert asked == calls


class RecordingModel:
    """Stands in for a loaded SentenceTransformer: records what each encode() got."""

    def __init__(self) -> None:
        self.encoded: list[list[str]] = []

    def tokenizer(self, texts: list[str]) -> dict:
        return {"input_ids": [text.split() for text in texts]}

    def encode(self, texts: list[str], **kwargs):
        import numpy

        self.encoded.append(list(texts))
        vectors = numpy.ones((len(texts), EMBEDDING_DIMENSION))
        return vectors / numpy.linalg.norm(vectors, axis=1, keepdims=True)


def test_embed_runs_one_batch_per_lock_and_queries_get_the_instruction() -> None:
    embedder = SentenceTransformerEmbedder(batch_size=3)
    model = embedder._model = RecordingModel()  # already "loaded"

    vectors = embedder.embed([f"passage {i}" for i in range(7)])
    query_vector = embedder.embed_query("what is attention?")

    assert len(vectors) == 7 and len(query_vector) == EMBEDDING_DIMENSION
    # Batches of 3, each under its own lock: a query can run between them.
    assert [len(batch) for batch in model.encoded[:3]] == [3, 3, 1]
    assert model.encoded[3] == [QUERY_INSTRUCTION + "what is attention?"]  # bge's query prefix; passages have none


@pytest.mark.skipif(os.environ.get("AXIOM_TEST_MODEL") != "1", reason="loads the real model; set AXIOM_TEST_MODEL=1")
def test_the_real_model_makes_unit_vectors_that_reflect_meaning() -> None:
    embedder = SentenceTransformerEmbedder()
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
    embedder = SentenceTransformerEmbedder()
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
