"""Usta tanlash: mijoz bron qilishda aniq ustani (joyni) tanlay oladi.

  shop_posts.about       — usta haqida qisqacha ("8 yil tajriba, faqat erkaklar soch turmagi")
  shop_posts.photo_url   — usta rasmi (ochiq /uploads)
  shop_visits.post_chosen — mijoz ustani o'zi tanlagan: servis bronni boshqa ustaga o'tkazsa, mijozga aytiladi

Revision ID: 036
"""
from alembic import op

revision = "036"
down_revision = "035"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE shop_posts ADD COLUMN IF NOT EXISTS about VARCHAR(200), ADD COLUMN IF NOT EXISTS photo_url VARCHAR(500)")
    op.execute("ALTER TABLE shop_visits ADD COLUMN IF NOT EXISTS post_chosen BOOLEAN NOT NULL DEFAULT false")


def downgrade() -> None:
    op.execute("ALTER TABLE shop_visits DROP COLUMN IF EXISTS post_chosen")
    op.execute("ALTER TABLE shop_posts DROP COLUMN IF EXISTS about, DROP COLUMN IF EXISTS photo_url")
