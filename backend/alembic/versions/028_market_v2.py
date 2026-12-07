"""Market v2: dorixona litsenziyasi, ish kunlari va tanaffus, mahsulot qoldig'i, retsept, bir nechta rasm,
analog taklifi, sevimli do'konlar, bannerlar, kirill/lotin qidiruv va do'konlar uchun xizmat haqi paketlari.

Revision ID: 028
Revises: 027
Create Date: 2026-12-07
"""
from alembic import op

revision = "028"
down_revision = "027"
branch_labels = None
depends_on = None

# Kirill → lotin (o'zbekcha). Ko'p harflilar avval, keyin bitta harflilar translate() bilan.
MULTI = [("ш", "sh"), ("ч", "ch"), ("ё", "yo"), ("ю", "yu"), ("я", "ya"), ("ц", "ts"), ("щ", "sh"),
         ("ў", "o"), ("ғ", "g"), ("ж", "j"), ("х", "x"), ("ҳ", "h"), ("қ", "q"), ("ъ", ""), ("ь", ""), ("е", "e")]
SINGLE_FROM = "абвгдзийклмнопрстуфэы"
SINGLE_TO = "abvgdziyklmnoprstufei"


def _norm_sql() -> str:
    expr = "lower(coalesce(t, ''))"
    for a, b in MULTI:
        expr = f"replace({expr}, '{a}', '{b}')"
    expr = f"translate({expr}, '{SINGLE_FROM}', '{SINGLE_TO}')"
    # Apostroflar (o‘, g', oʻ) va ortiqcha bo'shliqlar olib tashlanadi
    return f"regexp_replace({expr}, '[''`‘’ʻʼ]', '', 'g')"


def upgrade():
    op.execute(f"""CREATE OR REPLACE FUNCTION market_norm(t text) RETURNS text
                   LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT {_norm_sql()} $$""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_products_norm ON products(market_norm(name))")

    # Do'kon: litsenziya (dorixona uchun majburiy), ish kunlari (1=Du … 7=Ya), tushlik tanaffusi
    op.execute("""ALTER TABLE merchants
        ADD COLUMN IF NOT EXISTS license_no VARCHAR(60),
        ADD COLUMN IF NOT EXISTS license_url VARCHAR(255),
        ADD COLUMN IF NOT EXISTS work_days SMALLINT[] NOT NULL DEFAULT '{1,2,3,4,5,6,7}',
        ADD COLUMN IF NOT EXISTS break_from TIME,
        ADD COLUMN IF NOT EXISTS break_to TIME""")

    # Mahsulot: qoldiq (NULL — cheklanmagan), retsept bilan, qo'shimcha rasmlar
    op.execute("""ALTER TABLE products
        ADD COLUMN IF NOT EXISTS stock_qty NUMERIC(10,2) CHECK (stock_qty IS NULL OR stock_qty >= 0),
        ADD COLUMN IF NOT EXISTS rx_required BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS images JSONB NOT NULL DEFAULT '[]'::jsonb""")

    # Buyurtma: retsept rasmi; mahsulot o'rniga taklif qilingan analog
    op.execute("ALTER TABLE market_orders ADD COLUMN IF NOT EXISTS prescription_url VARCHAR(255)")
    op.execute("ALTER TABLE market_order_items ADD COLUMN IF NOT EXISTS substitute VARCHAR(150)")

    op.execute("""
        CREATE TABLE IF NOT EXISTS market_favorites (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            PRIMARY KEY (user_id, merchant_id)
        )""")
    op.execute("""
        CREATE TABLE IF NOT EXISTS market_banners (
            id SERIAL PRIMARY KEY,
            section VARCHAR(20) NOT NULL DEFAULT 'market' CHECK (section IN ('market','pharmacy')),
            title VARCHAR(80) NOT NULL,
            subtitle VARCHAR(160),
            image_url VARCHAR(255),
            merchant_id INTEGER REFERENCES merchants(id) ON DELETE CASCADE,
            is_active BOOLEAN NOT NULL DEFAULT true,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )""")

    # Xizmat haqi paketlari: taksi va do'kon paketlari alohida (kind)
    op.execute("ALTER TABLE fee_plans ADD COLUMN IF NOT EXISTS kind VARCHAR(10) NOT NULL DEFAULT 'taxi'")
    op.execute("ALTER TABLE fee_plans DROP CONSTRAINT IF EXISTS fee_plans_days_key")
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_fee_plans_kind_days ON fee_plans(kind, days)")
    op.execute("ALTER TABLE fee_subscriptions ADD COLUMN IF NOT EXISTS kind VARCHAR(10) NOT NULL DEFAULT 'taxi'")
    op.execute("""INSERT INTO fee_plans(kind, days, price) VALUES ('market', 30, 150000), ('market', 90, 400000)
                  ON CONFLICT (kind, days) DO NOTHING""")


def downgrade():
    op.execute("DELETE FROM fee_subscriptions WHERE kind='market'")
    op.execute("DELETE FROM fee_plans WHERE kind='market'")
    op.execute("DROP INDEX IF EXISTS uq_fee_plans_kind_days")
    op.execute("ALTER TABLE fee_plans DROP COLUMN IF EXISTS kind")
    op.execute("ALTER TABLE fee_plans ADD CONSTRAINT fee_plans_days_key UNIQUE (days)")
    op.execute("ALTER TABLE fee_subscriptions DROP COLUMN IF EXISTS kind")
    op.execute("DROP TABLE IF EXISTS market_banners")
    op.execute("DROP TABLE IF EXISTS market_favorites")
    op.execute("ALTER TABLE market_order_items DROP COLUMN IF EXISTS substitute")
    op.execute("ALTER TABLE market_orders DROP COLUMN IF EXISTS prescription_url")
    op.execute("ALTER TABLE products DROP COLUMN IF EXISTS stock_qty, DROP COLUMN IF EXISTS rx_required, "
               "DROP COLUMN IF EXISTS images")
    op.execute("ALTER TABLE merchants DROP COLUMN IF EXISTS license_no, DROP COLUMN IF EXISTS license_url, "
               "DROP COLUMN IF EXISTS work_days, DROP COLUMN IF EXISTS break_from, DROP COLUMN IF EXISTS break_to")
    op.execute("DROP INDEX IF EXISTS idx_products_norm")
    op.execute("DROP FUNCTION IF EXISTS market_norm(text)")
