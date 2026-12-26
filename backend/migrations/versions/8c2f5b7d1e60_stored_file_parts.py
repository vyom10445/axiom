"""stored file parts

Revision ID: 8c2f5b7d1e60
Revises: 3367fc491e37
Create Date: 2026-12-26 20:10:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '8c2f5b7d1e60'
down_revision: Union[str, Sequence[str], None] = '3367fc491e37'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('stored_file_parts',
    sa.Column('key', sa.String(length=255), nullable=False),
    sa.Column('part', sa.Integer(), nullable=False),
    sa.Column('content', sa.LargeBinary(), nullable=False),
    sa.PrimaryKeyConstraint('key', 'part', name=op.f('pk_stored_file_parts'))
    )
    # PDFs are compressed already: don't spend processor time on trying again.
    op.execute("ALTER TABLE stored_file_parts ALTER COLUMN content SET STORAGE EXTERNAL")


def downgrade() -> None:
    """Downgrade schema. The files stored in the database are deleted with the table."""
    op.drop_table('stored_file_parts')
