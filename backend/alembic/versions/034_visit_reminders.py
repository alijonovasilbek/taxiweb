"""Avtoservis eslatmalari: bir kun oldin (mijozga) va javob muddati tugashidan oldin (servis yoki mijozga).

Revision ID: 034
"""
from alembic import op

revision = "034"
down_revision = "033"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""ALTER TABLE shop_visits ADD COLUMN IF NOT EXISTS day_reminded BOOLEAN NOT NULL DEFAULT false,
                                          ADD COLUMN IF NOT EXISTS answer_reminded BOOLEAN NOT NULL DEFAULT false""")


def downgrade() -> None:
    op.execute("ALTER TABLE shop_visits DROP COLUMN IF EXISTS day_reminded, DROP COLUMN IF EXISTS answer_reminded")
