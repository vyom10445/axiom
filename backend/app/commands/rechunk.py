"""Rebuild stored chunks from the extracted pages.

    uv run python -m app.commands.rechunk          # files missing chunks or made with other settings
    uv run python -m app.commands.rechunk --all    # every completed file
    uv run python -m app.commands.rechunk --dry-run

New extractions are chunked automatically (services/paper_processing.py). This is
for files extracted before chunking existed, and after changing CHUNK_SIZE_TOKENS /
CHUNK_OVERLAP_TOKENS / CHUNK_MIN_TOKENS or the chunker itself (CHUNKER_VERSION).
Each file is re-chunked in its own transaction, from the stored pages: the PDF is
not parsed again and the extracted text is not changed. Safe to run repeatedly.
"""

import argparse
import sys

from app.core.config import get_settings
from app.db.session import session_scope
from app.services import paper_processing


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.commands.rechunk", description=__doc__.split("\n\n")[0])
    parser.add_argument("--all", action="store_true", help="re-chunk every completed file, not only stale ones")
    parser.add_argument("--dry-run", action="store_true", help="list what would be re-chunked, change nothing")
    args = parser.parse_args(argv)

    config = paper_processing.chunking_config(get_settings())
    with session_scope() as db:
        file_ids = paper_processing.files_to_rechunk(db, config, everything=args.all)
        db.rollback()  # end the read transaction; each file gets its own below
        print(f"{len(file_ids)} file(s) to re-chunk with {config.describe()}")
        if args.dry_run:
            return 0
        done = 0
        for file_id in file_ids:
            count = paper_processing.rechunk_file(db, file_id, config)
            if count is None:
                print(f"  {file_id}: skipped (no longer completed)")
            else:
                done += 1
                print(f"  {file_id}: {count} chunks")
    print(f"Re-chunked {done} file(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
