"""embeddings: the real embedder's error handling, and (opt-in) the real model itself.

The model test downloads/loads ~130 MB and takes seconds, so it runs only with
AXIOM_TEST_MODEL=1:  AXIOM_TEST_MODEL=1 uv run pytest tests/services/test_embeddings.py
"""

import math
import os
import sys

import pytest

from app.models.paper_chunk import EMBEDDING_DIMENSION
from app.services.embeddings import MODEL_ID, EmbeddingError, SentenceTransformerEmbedder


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
