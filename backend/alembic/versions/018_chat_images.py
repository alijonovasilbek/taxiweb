"""Chatda rasm yuborish: chat_messages.image (yopiq papkadagi fayl, imzoli havola orqali beriladi)

Revision ID: 018
Revises: 017
Create Date: 2026-12-01
"""

revision = "018"
down_revision = "017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    op.execute("ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS image TEXT")


def downgrade() -> None:
    from alembic import op
    op.execute("ALTER TABLE chat_messages DROP COLUMN IF EXISTS image")
