"""Chortoq Market: do'konlar marketplace'i (TZ-MARKET.md).

Mijoz do'kondan mahsulotni bron qiladi → do'kon tasdiqlaydi (narx/sonni o'zgartirishi mumkin) →
mijoz o'zi olib ketadi yoki kuryer (platforma ijrochisi yoki do'konning o'z kuryeri) yetkazadi.
Onlayn to'lov yo'q: platforma daromadi — do'kon balansidan foiz va kuryer balansidan xizmat haqi.

Revision ID: 025
Revises: 024
Create Date: 2026-12-06
"""

revision = "025"
down_revision = "024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    op.execute("""
        CREATE TABLE IF NOT EXISTS market_categories (
            id SERIAL PRIMARY KEY,
            name VARCHAR(80) NOT NULL UNIQUE,
            icon VARCHAR(40),
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT true
        )""")
    op.execute("""
        INSERT INTO market_categories(name, icon, sort_order) VALUES
            ('Oziq-ovqat', 'basket', 1), ('Meva va sabzavot', 'leaf', 2), ('Non va shirinliklar', 'cake', 3),
            ('Kiyim-kechak', 'shirt', 4), ('Maishiy texnika', 'tv', 5), ('Telefon va aksessuarlar', 'phone', 6),
            ('Qurilish mollari', 'hammer', 7), ('Xo''jalik mollari', 'home', 8), ('Bolalar uchun', 'gift', 9),
            ('Boshqa', 'grid', 99)
        ON CONFLICT (name) DO NOTHING""")
    op.execute("""
        CREATE TABLE IF NOT EXISTS merchants (
            id SERIAL PRIMARY KEY,
            owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            category_id INTEGER REFERENCES market_categories(id) ON DELETE SET NULL,
            name VARCHAR(120) NOT NULL,
            description TEXT,
            phone VARCHAR(20),
            address VARCHAR(255) NOT NULL,
            lat DOUBLE PRECISION NOT NULL,
            lng DOUBLE PRECISION NOT NULL,
            logo_url VARCHAR(255),
            work_from TIME NOT NULL DEFAULT '08:00',
            work_to TIME NOT NULL DEFAULT '21:00',
            is_open BOOLEAN NOT NULL DEFAULT true,
            pickup BOOLEAN NOT NULL DEFAULT true,
            platform_delivery BOOLEAN NOT NULL DEFAULT true,
            own_delivery BOOLEAN NOT NULL DEFAULT false,
            own_delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (own_delivery_fee >= 0),
            min_order NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (min_order >= 0),
            status VARCHAR(12) NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','approved','rejected','blocked')),
            admin_note TEXT,
            rating NUMERIC(3,2) NOT NULL DEFAULT 0,
            rating_count INTEGER NOT NULL DEFAULT 0,
            orders_done INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_merchants_status ON merchants(status, category_id)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_merchants_owner ON merchants(owner_id)")
    op.execute("""
        CREATE TABLE IF NOT EXISTS merchant_staff (
            merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            role VARCHAR(10) NOT NULL DEFAULT 'staff' CHECK (role IN ('owner','staff')),
            created_at TIMESTAMPTZ DEFAULT NOW(),
            PRIMARY KEY (merchant_id, user_id)
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_merchant_staff_user ON merchant_staff(user_id)")
    op.execute("""
        CREATE TABLE IF NOT EXISTS products (
            id SERIAL PRIMARY KEY,
            merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            section VARCHAR(60),
            name VARCHAR(150) NOT NULL,
            description TEXT,
            price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
            old_price NUMERIC(12,2),
            unit VARCHAR(12) NOT NULL DEFAULT 'dona',
            image_url VARCHAR(255),
            in_stock BOOLEAN NOT NULL DEFAULT true,
            is_active BOOLEAN NOT NULL DEFAULT true,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_products_merchant ON products(merchant_id, is_active)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_products_name ON products(lower(name))")
    op.execute("""
        CREATE TABLE IF NOT EXISTS market_orders (
            id SERIAL PRIMARY KEY,
            client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            status VARCHAR(12) NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','changed','confirmed','ready','delivering','completed','cancelled')),
            delivery_type VARCHAR(10) NOT NULL DEFAULT 'pickup' CHECK (delivery_type IN ('pickup','platform','own')),
            items_total NUMERIC(12,2) NOT NULL DEFAULT 0,
            delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
            total NUMERIC(12,2) NOT NULL DEFAULT 0,
            address VARCHAR(255),
            lat DOUBLE PRECISION,
            lng DOUBLE PRECISION,
            distance_km NUMERIC(8,2),
            phone VARCHAR(20),
            comment VARCHAR(500),
            code CHAR(4) NOT NULL,
            courier_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            courier_lat DOUBLE PRECISION,
            courier_lng DOUBLE PRECISION,
            cancelled_by VARCHAR(10),
            cancel_reason VARCHAR(300),
            merchant_note VARCHAR(300),
            notified_courier_wait BOOLEAN NOT NULL DEFAULT false,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            confirmed_at TIMESTAMPTZ,
            ready_at TIMESTAMPTZ,
            picked_at TIMESTAMPTZ,
            completed_at TIMESTAMPTZ
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_morders_client ON market_orders(client_id, id DESC)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_morders_merchant ON market_orders(merchant_id, status, id DESC)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_morders_courier ON market_orders(courier_id, status)")
    op.execute("""
        CREATE TABLE IF NOT EXISTS market_order_items (
            id SERIAL PRIMARY KEY,
            order_id INTEGER NOT NULL REFERENCES market_orders(id) ON DELETE CASCADE,
            product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
            name VARCHAR(150) NOT NULL,
            unit VARCHAR(12) NOT NULL DEFAULT 'dona',
            image_url VARCHAR(255),
            price NUMERIC(12,2) NOT NULL,
            qty NUMERIC(10,2) NOT NULL CHECK (qty >= 0),
            asked_price NUMERIC(12,2) NOT NULL,
            asked_qty NUMERIC(10,2) NOT NULL,
            note VARCHAR(200)
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_mitems_order ON market_order_items(order_id)")
    op.execute("""
        CREATE TABLE IF NOT EXISTS market_order_events (
            id SERIAL PRIMARY KEY,
            order_id INTEGER NOT NULL REFERENCES market_orders(id) ON DELETE CASCADE,
            status VARCHAR(12) NOT NULL,
            actor VARCHAR(10) NOT NULL,
            note VARCHAR(300),
            created_at TIMESTAMPTZ DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_mevents_order ON market_order_events(order_id, id)")
    op.execute("""
        CREATE TABLE IF NOT EXISTS market_ratings (
            order_id INTEGER PRIMARY KEY REFERENCES market_orders(id) ON DELETE CASCADE,
            merchant_stars SMALLINT CHECK (merchant_stars BETWEEN 1 AND 5),
            courier_stars SMALLINT CHECK (courier_stars BETWEEN 1 AND 5),
            comment VARCHAR(500),
            created_at TIMESTAMPTZ DEFAULT NOW()
        )""")
    # Platforma daromadi: do'kondan foiz, kuryerdan har yetkazish uchun xizmat haqi
    op.execute("""
        INSERT INTO service_fees(code, name, amount, sort_order) VALUES ('market_delivery', 'Market yetkazish', 1000, 50)
        ON CONFLICT (code) DO NOTHING""")
    op.execute("""
        INSERT INTO app_settings(key, value) VALUES
            ('market_fee_percent', '3'), ('market_delivery_base', '7000'), ('market_delivery_per_km', '1500'),
            ('market_confirm_min', '15'), ('market_radius_km', '30')
        ON CONFLICT (key) DO NOTHING""")
    op.execute("ALTER TABLE balance_tx DROP CONSTRAINT IF EXISTS balance_tx_kind_check")
    op.execute("""ALTER TABLE balance_tx ADD CONSTRAINT balance_tx_kind_check
                  CHECK (kind IN ('topup','fee','adjust','refund','package','market'))""")


def downgrade() -> None:
    from alembic import op
    for t in ("market_ratings", "market_order_events", "market_order_items", "market_orders", "products",
              "merchant_staff", "merchants", "market_categories"):
        op.execute(f"DROP TABLE IF EXISTS {t}")
    op.execute("DELETE FROM service_fees WHERE code='market_delivery'")
    op.execute("DELETE FROM app_settings WHERE key LIKE 'market_%'")
    op.execute("ALTER TABLE balance_tx DROP CONSTRAINT IF EXISTS balance_tx_kind_check")
    op.execute("""ALTER TABLE balance_tx ADD CONSTRAINT balance_tx_kind_check
                  CHECK (kind IN ('topup','fee','adjust','refund','package'))""")
