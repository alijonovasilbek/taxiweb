"""Sanatoriyalar va dam olish maskanlari: Market'ning 'resort' bo'limi, 3D hudud rejasi, xona turlari va bronlar.

Sanatoriya — oddiy `merchants` yozuvi (egasi, xodimlari, tasdiqlash, balans o'sha-o'sha), kategoriyasi
section='resort'. Qo'shimcha:
  merchants.plan        — hudud rejasi (JSONB): {"w":..,"d":..,"objects":[{id,type,x,z,w,d,rot,floors,shape,label,info}]}
                          metrda, markaz (0,0) = hudud o'rtasi. Admin panelda chiziladi, ilovada 3D ko'rinadi.
  resort_rooms          — xona turlari (narx/kecha, sig'imi, soni, rasmlari, qaysi korpusda)
  resort_bookings       — bronlar: sana oralig'i, mehmonlar; holatlar pending → confirmed → completed
                          (yoki rejected / cancelled). Bo'sh xona = soni − (pending+confirmed bronlar kesishmasi).

Revision ID: 029
Revises: 028
Create Date: 2026-12-09
"""
from alembic import op

revision = "029"
down_revision = "028"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE market_categories DROP CONSTRAINT IF EXISTS market_categories_section_check")
    op.execute("""ALTER TABLE market_categories ADD CONSTRAINT market_categories_section_check
                  CHECK (section IN ('market','pharmacy','resort'))""")
    op.execute("""
        INSERT INTO market_categories(name, icon, sort_order, section) VALUES
            ('Sanatoriya', 'leaf', 1, 'resort'), ('Dam olish maskani', 'umbrella', 2, 'resort'),
            ('Bolalar oromgohi', 'happy', 3, 'resort')
        ON CONFLICT (name) DO UPDATE SET section='resort'""")
    op.execute("ALTER TABLE merchants ADD COLUMN IF NOT EXISTS plan JSONB")
    op.execute("ALTER TABLE merchants ADD COLUMN IF NOT EXISTS amenities TEXT[] NOT NULL DEFAULT '{}'")
    op.execute("ALTER TABLE merchants ADD COLUMN IF NOT EXISTS check_in_time TIME NOT NULL DEFAULT '14:00'")
    op.execute("ALTER TABLE merchants ADD COLUMN IF NOT EXISTS check_out_time TIME NOT NULL DEFAULT '12:00'")
    op.execute("""
        CREATE TABLE IF NOT EXISTS resort_rooms (
            id SERIAL PRIMARY KEY,
            merchant_id INT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            name VARCHAR(120) NOT NULL,
            description TEXT,
            price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
            capacity SMALLINT NOT NULL DEFAULT 2 CHECK (capacity BETWEEN 1 AND 20),
            quantity SMALLINT NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 0 AND 1000),
            amenities TEXT[] NOT NULL DEFAULT '{}',
            image_url VARCHAR(255),
            images JSONB NOT NULL DEFAULT '[]',
            building VARCHAR(40),
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            sort_order INT NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_resort_rooms_merchant ON resort_rooms(merchant_id)")
    op.execute("""
        CREATE TABLE IF NOT EXISTS resort_bookings (
            id SERIAL PRIMARY KEY,
            merchant_id INT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            room_id INT NOT NULL REFERENCES resort_rooms(id) ON DELETE RESTRICT,
            client_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            check_in DATE NOT NULL,
            check_out DATE NOT NULL,
            guests SMALLINT NOT NULL CHECK (guests BETWEEN 1 AND 20),
            rooms SMALLINT NOT NULL DEFAULT 1 CHECK (rooms BETWEEN 1 AND 10),
            nights SMALLINT NOT NULL CHECK (nights BETWEEN 1 AND 60),
            price NUMERIC(12,2) NOT NULL,
            total NUMERIC(14,2) NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','confirmed','completed','rejected','cancelled')),
            phone VARCHAR(20),
            comment TEXT,
            merchant_note TEXT,
            cancel_reason TEXT,
            cancelled_by VARCHAR(20),
            rating SMALLINT CHECK (rating BETWEEN 1 AND 5),
            review TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CHECK (check_out > check_in)
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_resort_bookings_room ON resort_bookings(room_id, check_in, check_out)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_resort_bookings_client ON resort_bookings(client_id, created_at DESC)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_resort_bookings_merchant ON resort_bookings(merchant_id, status)")
    # Bannerlar sanatoriyalar bo'limida ham chiqadi
    op.execute("ALTER TABLE market_banners DROP CONSTRAINT IF EXISTS market_banners_section_check")
    op.execute("""ALTER TABLE market_banners ADD CONSTRAINT market_banners_section_check
                  CHECK (section IN ('market','pharmacy','resort'))""")


def downgrade():
    op.execute("DELETE FROM market_banners WHERE section='resort'")
    op.execute("ALTER TABLE market_banners DROP CONSTRAINT IF EXISTS market_banners_section_check")
    op.execute("""ALTER TABLE market_banners ADD CONSTRAINT market_banners_section_check
                  CHECK (section IN ('market','pharmacy'))""")
    op.execute("DROP TABLE IF EXISTS resort_bookings")
    op.execute("DROP TABLE IF EXISTS resort_rooms")
    op.execute("ALTER TABLE merchants DROP COLUMN IF EXISTS plan, DROP COLUMN IF EXISTS amenities, "
               "DROP COLUMN IF EXISTS check_in_time, DROP COLUMN IF EXISTS check_out_time")
    op.execute("UPDATE merchants SET category_id=NULL WHERE category_id IN "
               "(SELECT id FROM market_categories WHERE section='resort')")
    op.execute("DELETE FROM market_categories WHERE section='resort'")
    op.execute("ALTER TABLE market_categories DROP CONSTRAINT IF EXISTS market_categories_section_check")
    op.execute("""ALTER TABLE market_categories ADD CONSTRAINT market_categories_section_check
                  CHECK (section IN ('market','pharmacy'))""")
