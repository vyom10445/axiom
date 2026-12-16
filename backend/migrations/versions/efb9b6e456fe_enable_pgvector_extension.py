"""enable pgvector extension

Adds the `vector` column type and similarity operators (<-> L2 distance,
<=> cosine distance, <#> negative inner product) plus HNSW / IVFFlat indexes.
No tables use it yet; module tables come in later migrations.

Revision ID: efb9b6e456fe
Revises:
Create Date: 2026-12-16 19:11:47.147330

"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'efb9b6e456fe'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # IF NOT EXISTS: safe on databases where the extension was already enabled
    # (e.g. some hosted Postgres providers enable it for you).
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")


def downgrade() -> None:
    # Fails loudly if any column still uses the vector type, which is what we want.
    op.execute("DROP EXTENSION IF EXISTS vector")
