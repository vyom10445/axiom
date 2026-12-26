"""Embeddings: turn chunk text into vectors, with a local Sentence Transformers model.

An embedding is a list of numbers (here 384) that places a piece of text in a space
where texts with similar meaning are close together. Retrieval (next session) will
embed a question the same way and look for the chunks nearest to it.

The model: BAAI/bge-small-en-v1.5 (docs/ARCHITECTURE.md §6.9 has the comparison).
  * 384 dimensions, 33M parameters, ~130 MB, MIT license, runs on the CPU;
  * reads at most 512 of its own (WordPiece) tokens; our default 300-token chunks
    measure 260–480 of them on real papers, so nothing is cut off;
  * pinned to one revision of the weights: the same text always gives the same
    vector, even if the model's repository changes.

The vectors are normalized to length 1. Then the cosine similarity of two vectors
(the cosine of the angle between them) equals their dot product, and pgvector's
cosine distance `<=>` is 1 − similarity.

bge models embed *passages* as they are (embed); a *query* gets an instruction
prefix first (embed_query, QUERY_INSTRUCTION), as the model was trained: a short
question and the passage that answers it then land close together. Both go through
the same model, so query vectors and chunk vectors live in the same space.

This module only computes vectors: no database. services/paper_embedding.py runs it
for a paper's chunks and stores the result. The model is loaded once per process, on
first use (not at startup: the API starts fast, and tests use a fake embedder).
"""

import logging
import threading
from typing import Protocol

from app.models.paper_chunk import EMBEDDING_DIMENSION

logger = logging.getLogger(__name__)

EMBEDDING_MODEL = "BAAI/bge-small-en-v1.5"
EMBEDDING_REVISION = "5c38ec7c405ec4b44b94cc5a9bb96e735b38267a"  # the weights' commit on Hugging Face
MODEL_ID = f"{EMBEDDING_MODEL}@{EMBEDDING_REVISION[:12]}"  # stored as paper_files.embedding_model
MAX_INPUT_TOKENS = 512
QUERY_INSTRUCTION = "Represent this sentence for searching relevant passages: "  # for queries only


class EmbeddingError(Exception):
    """The model couldn't be loaded or run. `code` is stored on paper_files."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class Embedder(Protocol):
    """What paper_embedding needs: a model id, its dimension, and texts → vectors."""

    model_id: str
    dimension: int

    def embed(self, texts: list[str]) -> list[list[float]]:
        """One unit-length vector per passage, in order."""
        ...

    def embed_query(self, text: str) -> list[float]:
        """A unit-length vector for a search query, comparable with embed()'s."""
        ...


class SentenceTransformerEmbedder:
    """The real embedder. Thread-safe: one model per process, one batch at a time."""

    model_id = MODEL_ID
    dimension = EMBEDDING_DIMENSION

    def __init__(self, *, batch_size: int = 8, threads: int = 4) -> None:
        self.batch_size = batch_size
        self.threads = threads
        self._model = None
        # One lock for loading and for encoding: concurrent background tasks share
        # the model, and running two batches at once would only fight over the CPU.
        # embed() takes it once per batch, not per call, so a search query waits for
        # at most one batch of a running background job (well under a second).
        self._lock = threading.Lock()

    def _load(self):
        if self._model is not None:
            return self._model
        try:
            # Imported here: torch takes seconds to import, and only embedding needs it.
            import torch
            from sentence_transformers import SentenceTransformer

            torch.set_num_threads(self.threads)
            options = {"revision": EMBEDDING_REVISION, "device": "cpu"}
            try:
                # The revision is pinned, so a downloaded copy can't be out of date: don't ask
                # Hugging Face, which would make every start depend on reaching it.
                model = SentenceTransformer(EMBEDDING_MODEL, local_files_only=True, **options)
            except Exception:  # not downloaded yet, or incomplete
                logger.info("No usable local copy of the embedding model: downloading it")
                model = SentenceTransformer(EMBEDDING_MODEL, **options)
        except Exception as error:  # no network on first use, a corrupt cache, ...
            logger.exception("Loading the embedding model failed")
            raise EmbeddingError(
                "model_unavailable",
                "The embedding model couldn't be loaded. It's downloaded once from Hugging Face "
                "on first use; check the connection and retry.",
            ) from error
        dimension = model.get_embedding_dimension()
        if dimension != EMBEDDING_DIMENSION:  # the column is vector(EMBEDDING_DIMENSION)
            raise EmbeddingError(
                "model_mismatch",
                f"The embedding model makes {dimension}-dimensional vectors; the database stores {EMBEDDING_DIMENSION}.",
            )
        model.max_seq_length = MAX_INPUT_TOKENS
        self._model = model
        logger.info("Loaded embedding model %s (%d dimensions)", MODEL_ID, dimension)
        return model

    def embed(self, texts: list[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        for start in range(0, len(texts), self.batch_size):
            vectors.extend(self._encode(texts[start : start + self.batch_size]))
        return vectors

    def embed_query(self, text: str) -> list[float]:
        return self._encode([QUERY_INSTRUCTION + text])[0]

    def _encode(self, texts: list[str]) -> list[list[float]]:
        with self._lock:
            model = self._load()
            truncated = sum(len(ids) > MAX_INPUT_TOKENS for ids in model.tokenizer(texts)["input_ids"])
            if truncated:  # possible only with CHUNK_SIZE_TOKENS well above the default
                logger.warning("%d of %d texts exceed %d model tokens and were truncated", truncated, len(texts), MAX_INPUT_TOKENS)
            try:
                vectors = model.encode(
                    texts, batch_size=self.batch_size, normalize_embeddings=True, convert_to_numpy=True
                )
            except Exception as error:
                logger.exception("Embedding failed")
                raise EmbeddingError("internal_error", "Generating embeddings failed unexpectedly. Try again later.") from error
        return vectors.tolist()
