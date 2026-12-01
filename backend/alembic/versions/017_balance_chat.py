"""Ijrochi balansi (to'ldirish cheklari, har buyurtma uchun xizmat haqi) va chat (buyurtma + qo'llab-quvvatlash)

Revision ID: 017
Revises: 016
Create Date: 2026-12-01
"""

revision = "017"
down_revision = "016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    op.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS balance NUMERIC(12,2) NOT NULL DEFAULT 0")
    # Xizmat haqi: 'taxi' — har bir taksi safari, qolganlari — transport turi (vehicles.category) bo'yicha
    op.execute("""
        CREATE TABLE IF NOT EXISTS service_fees (
            code VARCHAR(30) PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            amount NUMERIC(12,2) NOT NULL DEFAULT 1000 CHECK (amount >= 0),
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at TIMESTAMP DEFAULT NOW()
        )""")
    op.execute("""
        INSERT INTO service_fees(code, name, amount, sort_order) VALUES
            ('taxi', 'Taksi safari', 1000, 0),
            ('sedan', 'Yengil avtomobil', 1000, 10), ('minivan', 'Miniven', 1000, 11),
            ('bus', 'Mikroavtobus', 1000, 12), ('damas', 'Damas', 1000, 13),
            ('labo', 'Labo', 2000, 20), ('gazel', 'Gazel', 3000, 21), ('isuzu', 'Isuzu', 4000, 22),
            ('kamaz', 'KamAZ', 5000, 23), ('dump_truck', 'Samosval', 5000, 24),
            ('excavator', 'Ekskavator', 10000, 30), ('bulldozer', 'Buldozer', 10000, 31),
            ('crane', 'Avtokran', 10000, 32), ('loader', 'Yuklagich', 8000, 33),
            ('tractor', 'Traktor', 5000, 34), ('concrete_mixer', 'Beton aralashtirgich', 8000, 35)
        ON CONFLICT (code) DO NOTHING""")
    op.execute("""
        CREATE TABLE IF NOT EXISTS balance_tx (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            amount NUMERIC(12,2) NOT NULL,
            kind VARCHAR(20) NOT NULL CHECK (kind IN ('topup','fee','adjust','refund')),
            ref_type VARCHAR(20),
            ref_id INTEGER,
            note TEXT,
            admin_tg BIGINT,
            balance_after NUMERIC(12,2),
            created_at TIMESTAMP DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_balance_tx_user ON balance_tx(user_id, created_at DESC)")
    # Bir buyurtma uchun xizmat haqi faqat bir marta yechiladi
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_balance_fee_ref ON balance_tx(ref_type, ref_id) WHERE kind='fee'")
    op.execute("""
        CREATE TABLE IF NOT EXISTS topup_requests (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            amount NUMERIC(12,2),
            receipt_url TEXT,
            source VARCHAR(10) NOT NULL DEFAULT 'app',
            comment TEXT,
            status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
            reject_reason TEXT,
            approved_amount NUMERIC(12,2),
            reviewed_by BIGINT,
            reviewed_at TIMESTAMP,
            created_at TIMESTAMP DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_topups_status ON topup_requests(status, created_at DESC)")
    # Chat: thread = 'order:<id>' (yo'lovchi ↔ haydovchi) yoki 'support:<user_id>' (foydalanuvchi ↔ admin)
    op.execute("""
        CREATE TABLE IF NOT EXISTS chat_messages (
            id SERIAL PRIMARY KEY,
            thread VARCHAR(40) NOT NULL,
            sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            sender_role VARCHAR(12) NOT NULL,
            admin_tg BIGINT,
            text TEXT NOT NULL,
            is_read BOOLEAN NOT NULL DEFAULT false,
            created_at TIMESTAMP DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_chat_thread ON chat_messages(thread, id)")
    # Admin paneldan o'zgartiriladigan sozlamalar (masalan, balans to'ldirish uchun karta raqami)
    op.execute("CREATE TABLE IF NOT EXISTS app_settings (key VARCHAR(50) PRIMARY KEY, value TEXT NOT NULL DEFAULT '')")


def downgrade() -> None:
    from alembic import op
    op.execute("DROP TABLE IF EXISTS app_settings")
    op.execute("DROP TABLE IF EXISTS chat_messages")
    op.execute("DROP TABLE IF EXISTS topup_requests")
    op.execute("DROP TABLE IF EXISTS balance_tx")
    op.execute("DROP TABLE IF EXISTS service_fees")
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS balance")
