"""Merge attachment and task-assignment migration heads."""

from typing import Sequence, Union

revision: str = "b8c64f2a1e93"
down_revision: Union[str, Sequence[str], None] = (
    "6647b23067bb",
    "7d2e5b9a41c0",
)
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
