"""Link task feed entries to their testing return reports."""

import sqlalchemy as sa
from alembic import op


revision = "d9c4a79e3b61"
down_revision = "ba1a8cfbe937"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("task_comments", sa.Column("status_history_id", sa.Integer(), nullable=True))
    op.create_unique_constraint("uq_task_history_task_id", "task_status_history", ["task_id", "id"])
    op.create_foreign_key(
        "fk_task_comment_history", "task_comments", "task_status_history",
        ["task_id", "status_history_id"], ["task_id", "id"],
    )
    op.create_unique_constraint("uq_task_comment_status_history", "task_comments", ["status_history_id"])
    op.create_index("ix_task_comments_feed", "task_comments", ["task_id", "created_at", "id"])

    # Earlier returns wrote both rows together, but used different timestamp defaults.
    # Preserve the original comment unless the match is unique in both directions.
    op.execute("""
        WITH candidates AS (
            SELECT c.id AS comment_id, h.id AS history_id,
                   count(*) OVER (PARTITION BY c.id) AS matching_returns,
                   count(*) OVER (PARTITION BY h.id) AS matching_comments
            FROM task_comments AS c
            JOIN task_status_history AS h
              ON h.task_id = c.task_id AND h.changed_by = c.user_id AND h.reason = c.body
             AND c.created_at BETWEEN h.created_at AND h.created_at + INTERVAL '1 minute'
            WHERE h.old_status = 'In Testing' AND h.new_status = 'Needs Fixes'
              AND btrim(h.reason) <> ''
        )
        UPDATE task_comments AS c
        SET status_history_id = candidates.history_id
        FROM candidates
        WHERE c.id = candidates.comment_id
          AND candidates.matching_returns = 1 AND candidates.matching_comments = 1
    """)
    # Preserve report links for historical returns recorded before comments existed
    # or where several old comments could match the same return.
    op.execute("""
        INSERT INTO task_comments (task_id, user_id, body, created_at, status_history_id)
        SELECT h.task_id, h.changed_by, h.reason, h.created_at, h.id
        FROM task_status_history AS h
        WHERE h.old_status = 'In Testing' AND h.new_status = 'Needs Fixes'
          AND btrim(h.reason) <> ''
          AND NOT EXISTS (SELECT 1 FROM task_comments AS c WHERE c.status_history_id = h.id)
        ORDER BY h.created_at, h.id
    """)


def downgrade() -> None:
    op.drop_index("ix_task_comments_feed", table_name="task_comments")
    op.drop_constraint("uq_task_comment_status_history", "task_comments", type_="unique")
    op.drop_constraint("fk_task_comment_history", "task_comments", type_="foreignkey")
    op.drop_constraint("uq_task_history_task_id", "task_status_history", type_="unique")
    op.drop_column("task_comments", "status_history_id")
