"""add chunk embeddings

Session 3.3: `paper_chunks.embedding vector(384)` (BAAI/bge-small-en-v1.5; the
dimension is fixed by the column type) and the embedding lifecycle on `paper_files`
(status, error, attempts as the lease, timestamps, the model that made the vectors).

Edited by hand after autogenerate:
  * `import pgvector.sqlalchemy` (autogenerate references it without importing it);
  * the two CHECK constraints on paper_files (autogenerate doesn't detect checks
    added to an existing table);
  * existing chunked files are marked 'pending', so the backfill command
    (`python -m app.commands.embed`) finds them.

No vector index yet: semantic search (and the HNSW vs IVFFlat decision) is the next
session. Until then nothing queries by distance.

Revision ID: 4c27429b1601
Revises: 735561bc0a6e
Create Date: 2026-12-23 09:12:48.379936

"""
from typing import Sequence, Union

import pgvector.sqlalchemy
import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '4c27429b1601'
down_revision: Union[str, Sequence[str], None] = '735561bc0a6e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('paper_chunks', sa.Column('embedding', pgvector.sqlalchemy.vector.VECTOR(dim=384), nullable=True))
    op.add_column('paper_files', sa.Column('embedding_status', sa.String(length=20), nullable=True))
    op.add_column('paper_files', sa.Column('embedding_error_code', sa.String(length=50), nullable=True))
    op.add_column('paper_files', sa.Column('embedding_error', sa.Text(), nullable=True))
    op.add_column('paper_files', sa.Column('embedding_attempts', sa.Integer(), server_default='0', nullable=False))
    op.add_column('paper_files', sa.Column('embedding_started_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('paper_files', sa.Column('embedded_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('paper_files', sa.Column('embedding_model', sa.String(length=200), nullable=True))
    op.create_check_constraint(
        op.f('ck_paper_files_embedding_status_valid'),
        'paper_files',
        "embedding_status IN ('pending', 'processing', 'completed', 'failed')",
    )
    op.create_check_constraint(
        op.f('ck_paper_files_embedding_error_code_iff_failed'),
        'paper_files',
        "coalesce(embedding_status = 'failed', false) = (embedding_error_code IS NOT NULL)",
    )
    # Files chunked before this migration have chunks without vectors.
    op.execute(
        "UPDATE paper_files SET embedding_status = 'pending' "
        "WHERE EXISTS (SELECT 1 FROM paper_chunks c WHERE c.paper_file_id = paper_files.id)"
    )


def downgrade() -> None:
    op.drop_constraint(op.f('ck_paper_files_embedding_error_code_iff_failed'), 'paper_files', type_='check')
    op.drop_constraint(op.f('ck_paper_files_embedding_status_valid'), 'paper_files', type_='check')
    op.drop_column('paper_files', 'embedding_model')
    op.drop_column('paper_files', 'embedded_at')
    op.drop_column('paper_files', 'embedding_started_at')
    op.drop_column('paper_files', 'embedding_attempts')
    op.drop_column('paper_files', 'embedding_error')
    op.drop_column('paper_files', 'embedding_error_code')
    op.drop_column('paper_files', 'embedding_status')
    op.drop_column('paper_chunks', 'embedding')
