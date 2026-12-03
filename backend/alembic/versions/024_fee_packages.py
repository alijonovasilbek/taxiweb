"""Taksi haydovchilari uchun muddatli paketlar (10/20/30 kun): paket faol bo'lsa har buyurtma uchun xizmat haqi
yechilmaydi. Paket balansdan sotib olinadi; faol paket ustiga olinsa — muddati uzayadi.

Revision ID: 024
Revises: 023
Create Date: 2026-12-03
"""

revision = "024"
down_revision = "023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    op.execute("""
        CREATE TABLE IF NOT EXISTS fee_plans (
            id SERIAL PRIMARY KEY,
            days INTEGER NOT NULL UNIQUE CHECK (days BETWEEN 1 AND 365),
            price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
            is_active BOOLEAN NOT NULL DEFAULT true,
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )""")
    op.execute("""
        INSERT INTO fee_plans(days, price) VALUES (10, 50000), (20, 90000), (30, 120000)
        ON CONFLICT (days) DO NOTHING""")
    op.execute("""
        CREATE TABLE IF NOT EXISTS fee_subscriptions (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            plan_id INTEGER REFERENCES fee_plans(id) ON DELETE SET NULL,
            days INTEGER NOT NULL,
            price NUMERIC(12,2) NOT NULL,
            starts_at TIMESTAMPTZ NOT NULL,
            ends_at TIMESTAMPTZ NOT NULL,
            notified_soon BOOLEAN NOT NULL DEFAULT false,
            notified_end BOOLEAN NOT NULL DEFAULT false,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_fee_sub_user ON fee_subscriptions(user_id, ends_at DESC)")
    op.execute("ALTER TABLE balance_tx DROP CONSTRAINT IF EXISTS balance_tx_kind_check")
    op.execute("""ALTER TABLE balance_tx ADD CONSTRAINT balance_tx_kind_check
                  CHECK (kind IN ('topup','fee','adjust','refund','package'))""")


def downgrade() -> None:
    from alembic import op
    op.execute("DROP TABLE IF EXISTS fee_subscriptions")
    op.execute("DROP TABLE IF EXISTS fee_plans")
    op.execute("ALTER TABLE balance_tx DROP CONSTRAINT IF EXISTS balance_tx_kind_check")
    op.execute("""ALTER TABLE balance_tx ADD CONSTRAINT balance_tx_kind_check
                  CHECK (kind IN ('topup','fee','adjust','refund'))""")
