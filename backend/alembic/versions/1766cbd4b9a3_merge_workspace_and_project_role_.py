"""merge workspace and project role migration heads

Revision ID: 1766cbd4b9a3
Revises: d4d8bdb482c1, c8f4a1b2d3e4
Create Date: 2026-11-20 15:53:41.889507

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '1766cbd4b9a3'
down_revision: Union[str, Sequence[str], None] = ('d4d8bdb482c1', 'c8f4a1b2d3e4')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
