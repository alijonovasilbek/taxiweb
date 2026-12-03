"""Soxta GPS (mock location) hisoblagichi: haydovchi soxta joylashuv yuborgan marta va oxirgi vaqt

Revision ID: 023
Revises: 022
Create Date: 2026-12-03
"""

revision = "023"
down_revision = "022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    op.execute("""
        ALTER TABLE drivers ADD COLUMN IF NOT EXISTS mock_location_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE drivers ADD COLUMN IF NOT EXISTS mock_location_at TIMESTAMPTZ;
    """)


def downgrade() -> None:
    from alembic import op
    op.execute("""
        ALTER TABLE drivers DROP COLUMN IF EXISTS mock_location_at;
        ALTER TABLE drivers DROP COLUMN IF EXISTS mock_location_count;
    """)
