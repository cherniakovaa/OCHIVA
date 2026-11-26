"""merge attachment and workspace qualification heads

Revision ID: 61902890840b
Revises: b8c64f2a1e93, 8f67be91c2a4
Create Date: 2026-11-23 20:57:41.893199

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '61902890840b'
down_revision: Union[str, Sequence[str], None] = ('b8c64f2a1e93', '8f67be91c2a4')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
