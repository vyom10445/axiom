"""Generate missing chunk embeddings.

    uv run python -m app.commands.embed            # pending, failed, stalled, or another model's
    uv run python -m app.commands.embed --dry-run
    uv run python -m app.commands.embed --download # only get the model (when building a server)

New uploads are embedded automatically after extraction. This is for papers chunked
before embeddings existed (Session 3.3), failed runs, and after re-chunking
(`app.commands.rechunk` leaves the new chunks pending). Only chunks without a vector
are embedded; a paper already embedded by the current model is skipped. Safe to
interrupt and run again: saved batches are kept.
"""

import argparse
import sys
import time

from app.api.deps import get_embedder
from app.core.config import get_settings
from app.db.session import session_scope
from app.models import PaperFile
from app.services import paper_embedding


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.commands.embed", description=__doc__.split("\n\n")[0])
    parser.add_argument("--dry-run", action="store_true", help="list what would be embedded, change nothing")
    parser.add_argument("--download", action="store_true", help="download the model and check that it works, nothing else")
    args = parser.parse_args(argv)

    embedder = get_embedder(get_settings())
    if args.download:
        print(f"{embedder.model_id} is ready ({len(embedder.embed_query('test'))} dimensions)")
        return 0
    with session_scope() as db:
        file_ids = paper_embedding.files_to_embed(db, embedder.model_id)
        db.rollback()
    print(f"{len(file_ids)} file(s) need embeddings from {embedder.model_id}")
    if args.dry_run:
        return 0

    failures = 0
    for file_id in file_ids:
        with session_scope() as db:
            paper_file = db.get(PaperFile, file_id, with_for_update=True)
            ready = paper_file is not None and paper_embedding.prepare_for_embedding(db, paper_file, embedder.model_id)
            db.commit()
        if not ready:
            print(f"  {file_id}: nothing to do")
            continue
        started = time.perf_counter()
        status = paper_embedding.run_embedding(session_scope, embedder, file_id)
        with session_scope() as db:
            done, total = paper_embedding.embedding_counts(db, file_id)
        failures += status != "completed"
        print(f"  {file_id}: {status or 'skipped (running elsewhere)'}, {done}/{total} chunks, {time.perf_counter() - started:.1f} s")
    print(f"Done: {len(file_ids) - failures} completed, {failures} not completed.")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
