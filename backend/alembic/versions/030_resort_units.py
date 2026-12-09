"""Sanatoriya xonalari alohida: raqami, qavati, korpusi, turi — qavat sxemasida band/bo'sh ko'rinadi.

resort_units            — har bir jismoniy xona (101, 102 …). Turi (resort_rooms) narx va sig'imni beradi.
                          is_active=false — yopiq (ta'mir). Xona turida birorta xona bo'lsa, uning soni
                          (resort_rooms.quantity) faol xonalar soniga tenglanadi.
resort_bookings.unit_ids — bronga biriktirilgan xonalar (mijoz tanlaydi yoki tizim bo'sh xonani beradi,
                          egasi almashtira oladi). Xona band = kesishgan pending/confirmed bronda bor.

Revision ID: 030
Revises: 029
Create Date: 2026-12-09
"""
from alembic import op

revision = "030"
down_revision = "029"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE resort_units (
            id SERIAL PRIMARY KEY,
            merchant_id INT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
            room_id INT NOT NULL REFERENCES resort_rooms(id) ON DELETE CASCADE,
            building VARCHAR(40),
            floor INT NOT NULL DEFAULT 1 CHECK (floor BETWEEN -3 AND 60),
            number VARCHAR(12) NOT NULL,
            is_active BOOLEAN NOT NULL DEFAULT true,
            note VARCHAR(200),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )""")
    # Raqam korpus ichida noyob: A va B korpusda 201-xona bo'lishi mumkin
    op.execute("CREATE UNIQUE INDEX uq_resort_units_number ON resort_units(merchant_id, (COALESCE(building, '')), number)")
    op.execute("CREATE INDEX idx_resort_units_room ON resort_units(room_id)")
    op.execute("CREATE INDEX idx_resort_units_building ON resort_units(merchant_id, building, floor)")
    op.execute("ALTER TABLE resort_bookings ADD COLUMN unit_ids INT[] NOT NULL DEFAULT '{}'")
    op.execute("CREATE INDEX idx_resort_bookings_units ON resort_bookings USING GIN (unit_ids)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS idx_resort_bookings_units")
    op.execute("ALTER TABLE resort_bookings DROP COLUMN IF EXISTS unit_ids")
    op.execute("DROP TABLE IF EXISTS resort_units")
