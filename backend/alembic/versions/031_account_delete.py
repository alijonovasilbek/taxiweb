"""Akkauntni o'chirish (Google Play talabi): shaxsiy ma'lumotlar tozalanadi, tarix saqlanadi.

Revision ID: 031
"""
from alembic import op

revision = "031"
down_revision = "030"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP")


def downgrade() -> None:
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS deleted_at")
