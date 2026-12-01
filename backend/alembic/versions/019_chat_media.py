"""Chatda ovozli va video xabar: chat_messages.media_kind ('image' | 'audio' | 'video') va duration_sec

Fayl yo'li avvalgidek chat_messages.image ustunida (yopiq papka). Eski yozuvlar — rasm.

Revision ID: 019
Revises: 018
Create Date: 2026-12-01
"""

revision = "019"
down_revision = "018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    op.execute("ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS media_kind VARCHAR(10)")
    op.execute("ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS duration_sec INTEGER")
    op.execute("UPDATE chat_messages SET media_kind='image' WHERE image IS NOT NULL AND media_kind IS NULL")


def downgrade() -> None:
    from alembic import op
    op.execute("ALTER TABLE chat_messages DROP COLUMN IF EXISTS duration_sec")
    op.execute("ALTER TABLE chat_messages DROP COLUMN IF EXISTS media_kind")
