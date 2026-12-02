"""Po'putida o'rindiq tanlash: qatnov sxemasi, old o'rindiq narxi, yopilgan o'rindiqlar; bron qilingan o'rindiqlar

carpool_seats(trip_id, seat_code) — birlamchi kalit: bitta o'rindiqqa ikki kishi bron qila olmaydi
(bir vaqtda bosilsa ham, ikkinchisi xato oladi). Bron bekor/rad bo'lsa yozuv o'chiriladi.

Revision ID: 021
Revises: 020
Create Date: 2026-12-02
"""

revision = "021"
down_revision = "020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    op.execute("ALTER TABLE carpool_trips ADD COLUMN IF NOT EXISTS seat_layout VARCHAR(20)")
    op.execute("ALTER TABLE carpool_trips ADD COLUMN IF NOT EXISTS front_seat_price DECIMAL(10,2)")
    op.execute("ALTER TABLE carpool_trips ADD COLUMN IF NOT EXISTS blocked_seats TEXT[] NOT NULL DEFAULT '{}'")
    op.execute("ALTER TABLE carpool_bookings ADD COLUMN IF NOT EXISTS seat_codes TEXT[]")
    op.execute("ALTER TABLE carpool_bookings ADD COLUMN IF NOT EXISTS amount DECIMAL(12,2)")
    op.execute("""
    CREATE TABLE IF NOT EXISTS carpool_seats (
        trip_id    INTEGER NOT NULL REFERENCES carpool_trips(id) ON DELETE CASCADE,
        seat_code  VARCHAR(5) NOT NULL,
        booking_id INTEGER NOT NULL REFERENCES carpool_bookings(id) ON DELETE CASCADE,
        PRIMARY KEY (trip_id, seat_code)
    )""")
    op.execute("CREATE INDEX IF NOT EXISTS idx_carpool_seats_booking ON carpool_seats(booking_id)")


def downgrade() -> None:
    from alembic import op
    op.execute("DROP TABLE IF EXISTS carpool_seats")
    op.execute("ALTER TABLE carpool_bookings DROP COLUMN IF EXISTS amount")
    op.execute("ALTER TABLE carpool_bookings DROP COLUMN IF EXISTS seat_codes")
    op.execute("ALTER TABLE carpool_trips DROP COLUMN IF EXISTS blocked_seats")
    op.execute("ALTER TABLE carpool_trips DROP COLUMN IF EXISTS front_seat_price")
    op.execute("ALTER TABLE carpool_trips DROP COLUMN IF EXISTS seat_layout")
