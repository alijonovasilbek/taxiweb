"""Market bo'limlari: 'market' (do'konlar) va 'pharmacy' (dorixonalar) — kategoriya orqali.

Revision ID: 027
Revises: 026
Create Date: 2026-12-07
"""
from alembic import op

revision = "027"
down_revision = "026"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE market_categories ADD COLUMN IF NOT EXISTS section VARCHAR(20) NOT NULL DEFAULT 'market'")
    op.execute("""ALTER TABLE market_categories ADD CONSTRAINT market_categories_section_check
                  CHECK (section IN ('market','pharmacy'))""")
    op.execute("""
        INSERT INTO market_categories(name, icon, sort_order, section) VALUES
            ('Dorixona', 'medkit', 1, 'pharmacy'), ('Tibbiy jihozlar', 'pulse', 2, 'pharmacy'),
            ('Optika', 'eye', 3, 'pharmacy')
        ON CONFLICT (name) DO UPDATE SET section='pharmacy'""")


def downgrade():
    op.execute("DELETE FROM market_categories WHERE section='pharmacy'")
    op.execute("ALTER TABLE market_categories DROP CONSTRAINT IF EXISTS market_categories_section_check")
    op.execute("ALTER TABLE market_categories DROP COLUMN IF EXISTS section")
