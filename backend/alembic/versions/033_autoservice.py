"""Avtoservis (moyka, ustaxona, shinomontaj...): Market'ning 'auto' bo'limi, xizmatlar, bokslar va soatlik bronlar.

Servis — oddiy `merchants` yozuvi (egasi, xodimlari, tasdiqlash, balans o'sha-o'sha), kategoriyasi section='auto'.
Jadval nomlari umumiy (shop_*): keyin boshqa soatlik xizmatlarga ham yaraydi.
  shop_services     — xizmat: narx (mashina turi bo'yicha farqi `prices`da), davomiyligi
  shop_posts        — boks/post/ko'targich; service_ids bo'sh = hamma xizmat bajariladi
  shop_visits       — bron yoki navbatsiz mijoz. Bitta postga kesishgan ikki faol yozuv bazaning o'zida taqiqlanadi
  shop_visit_items  — brondagi xizmatlar (nom va narx nusxasi)
  user_cars         — mijozning mashinalari

Revision ID: 033
"""
from alembic import op

revision = "033"
down_revision = "032"
branch_labels = None
depends_on = None

TABLES = ("market_categories", "market_banners")


def _sections(values: str) -> None:
    for t in TABLES:
        op.execute(f"ALTER TABLE {t} DROP CONSTRAINT IF EXISTS {t}_section_check")
        op.execute(f"ALTER TABLE {t} ADD CONSTRAINT {t}_section_check CHECK (section IN ({values}))")


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS btree_gist")
    _sections("'market','pharmacy','resort','auto'")
    # instant: bo'sh vaqt tanlansa bron darhol tasdiqlanadi (moyka, shinomontaj)
    op.execute("ALTER TABLE market_categories ADD COLUMN IF NOT EXISTS instant BOOLEAN NOT NULL DEFAULT false")
    op.execute("""
        INSERT INTO market_categories(name, icon, sort_order, section, instant) VALUES
            ('Avtomoyka', 'water', 1, 'auto', true), ('Ustaxona', 'build', 2, 'auto', false),
            ('Shinomontaj', 'disc', 3, 'auto', true), ('Avtoelektrik va diagnostika', 'flash', 4, 'auto', false),
            ('Moy almashtirish', 'color-fill', 5, 'auto', false), ('Kuzov va bo''yoq', 'color-palette', 6, 'auto', false),
            ('Gaz uskunasi (GBO)', 'flame', 7, 'auto', false), ('Detaling va tonirovka', 'sparkles', 8, 'auto', false)
        ON CONFLICT (name) DO UPDATE SET section='auto', instant=EXCLUDED.instant""")
    # NULL — kategoriya bo'yicha, true/false — egasi o'zi tanlagan
    op.execute("ALTER TABLE merchants ADD COLUMN IF NOT EXISTS auto_confirm BOOLEAN")
    op.execute("""
        CREATE TABLE shop_services (
            id SERIAL PRIMARY KEY,
            merchant_id INT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            name VARCHAR(120) NOT NULL,
            description VARCHAR(500),
            price_type VARCHAR(10) NOT NULL DEFAULT 'fixed' CHECK (price_type IN ('fixed','from','inspect')),
            price NUMERIC(12,2) CHECK (price >= 0),
            prices JSONB NOT NULL DEFAULT '{}',
            car_classes TEXT[] NOT NULL DEFAULT '{sedan,suv,minivan,truck}',
            duration_min SMALLINT NOT NULL CHECK (duration_min BETWEEN 5 AND 720),
            is_active BOOLEAN NOT NULL DEFAULT true,
            sort_order INT NOT NULL DEFAULT 0,
            deleted_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CHECK (price_type = 'inspect' OR price IS NOT NULL)
        )""")
    op.execute("CREATE INDEX idx_shop_services_merchant ON shop_services(merchant_id) WHERE deleted_at IS NULL")
    op.execute("""
        CREATE TABLE shop_posts (
            id SERIAL PRIMARY KEY,
            merchant_id INT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            name VARCHAR(60) NOT NULL,
            service_ids INT[] NOT NULL DEFAULT '{}',
            is_active BOOLEAN NOT NULL DEFAULT true,
            note VARCHAR(200),
            sort_order INT NOT NULL DEFAULT 0,
            deleted_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX idx_shop_posts_merchant ON shop_posts(merchant_id) WHERE deleted_at IS NULL")
    op.execute("""
        CREATE TABLE shop_visits (
            id SERIAL PRIMARY KEY,
            merchant_id INT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            post_id INT NOT NULL REFERENCES shop_posts(id) ON DELETE CASCADE,
            client_id INT REFERENCES users(id) ON DELETE CASCADE,
            source VARCHAR(10) NOT NULL DEFAULT 'app' CHECK (source IN ('app','walkin')),
            car_class VARCHAR(10) NOT NULL DEFAULT 'sedan',
            car_model VARCHAR(60),
            car_plate VARCHAR(20),
            starts_at TIMESTAMPTZ NOT NULL,
            ends_at TIMESTAMPTZ NOT NULL,
            orig_starts_at TIMESTAMPTZ,
            respond_by TIMESTAMPTZ,
            status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN
                ('pending','proposed','confirmed','in_progress','completed','rejected','cancelled','no_show')),
            total NUMERIC(14,2) NOT NULL DEFAULT 0,
            price_fixed BOOLEAN NOT NULL DEFAULT true,
            final_total NUMERIC(14,2),
            phone VARCHAR(20),
            comment TEXT,
            merchant_note TEXT,
            cancel_reason TEXT,
            cancelled_by VARCHAR(20),
            rating SMALLINT CHECK (rating BETWEEN 1 AND 5),
            review TEXT,
            reminded BOOLEAN NOT NULL DEFAULT false,
            close_reminded BOOLEAN NOT NULL DEFAULT false,
            started_at TIMESTAMPTZ,
            completed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CHECK (ends_at > starts_at),
            CHECK (source = 'walkin' OR client_id IS NOT NULL),
            CONSTRAINT shop_visits_no_overlap EXCLUDE USING gist
                (post_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
                WHERE (status IN ('pending','proposed','confirmed','in_progress'))
        )""")
    op.execute("CREATE INDEX idx_shop_visits_merchant ON shop_visits(merchant_id, starts_at)")
    op.execute("CREATE INDEX idx_shop_visits_client ON shop_visits(client_id, created_at DESC)")
    op.execute("""CREATE INDEX idx_shop_visits_active ON shop_visits(status, starts_at)
                  WHERE status IN ('pending','proposed','confirmed','in_progress')""")
    op.execute("""
        CREATE TABLE shop_visit_items (
            id SERIAL PRIMARY KEY,
            visit_id INT NOT NULL REFERENCES shop_visits(id) ON DELETE CASCADE,
            service_id INT REFERENCES shop_services(id) ON DELETE SET NULL,
            name VARCHAR(120) NOT NULL,
            price_type VARCHAR(10) NOT NULL,
            price NUMERIC(12,2),
            duration_min SMALLINT NOT NULL
        )""")
    op.execute("CREATE INDEX idx_shop_visit_items_visit ON shop_visit_items(visit_id)")
    op.execute("""
        CREATE TABLE user_cars (
            id SERIAL PRIMARY KEY,
            user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            model VARCHAR(60) NOT NULL,
            plate VARCHAR(20),
            car_class VARCHAR(10) NOT NULL DEFAULT 'sedan' CHECK (car_class IN ('sedan','suv','minivan','truck')),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX idx_user_cars_user ON user_cars(user_id)")


def downgrade() -> None:
    for t in ("user_cars", "shop_visit_items", "shop_visits", "shop_posts", "shop_services"):
        op.execute(f"DROP TABLE IF EXISTS {t}")
    op.execute("ALTER TABLE merchants DROP COLUMN IF EXISTS auto_confirm")
    op.execute("DELETE FROM market_banners WHERE section='auto'")
    # Kategoriyasiz qolgan servis "do'kon" bo'lib ko'rinib qolmasin
    op.execute("UPDATE merchants SET category_id=NULL, status='blocked' WHERE category_id IN "
               "(SELECT id FROM market_categories WHERE section='auto')")
    op.execute("DELETE FROM market_categories WHERE section='auto'")
    op.execute("ALTER TABLE market_categories DROP COLUMN IF EXISTS instant")
    _sections("'market','pharmacy','resort'")
