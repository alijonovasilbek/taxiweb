"""Market: do'kon muqovasi (katta rasm) va kategoriya ikonkasi xaritada.

Revision ID: 026
Revises: 025
Create Date: 2026-12-06
"""
from alembic import op

revision = "026"
down_revision = "025"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE merchants ADD COLUMN IF NOT EXISTS cover_url VARCHAR(255)")


def downgrade():
    op.execute("ALTER TABLE merchants DROP COLUMN IF EXISTS cover_url")
