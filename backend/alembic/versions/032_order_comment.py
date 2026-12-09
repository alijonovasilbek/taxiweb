"""Buyurtmaga yo'lovchining haydovchiga izohi ("podyezd oldida", "bolalar o'rindig'i kerak").

Revision ID: 032
"""
from alembic import op

revision = "032"
down_revision = "031"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE orders ADD COLUMN IF NOT EXISTS comment VARCHAR(200)")


def downgrade() -> None:
    op.execute("ALTER TABLE orders DROP COLUMN IF EXISTS comment")
