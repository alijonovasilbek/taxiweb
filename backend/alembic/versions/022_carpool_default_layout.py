"""Faol, bronsiz, sxemasiz po'puti qatnovlariga transport turiga mos o'rindiq sxemasi (yo'lovchi o'rindiq tanlay olsin)

Revision ID: 022
Revises: 021
Create Date: 2026-12-02
"""

revision = "022"
down_revision = "021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    from app.services.seats import DEFAULT_LAYOUT, seat_codes
    for category, layout in DEFAULT_LAYOUT.items():
        codes = seat_codes(layout)
        arr = "ARRAY[" + ",".join(f"'{c}'" for c in codes) + "]::text[]"
        n = len(codes)
        # Ortiqcha o'rindiqlar orqadan yopiladi; sxemadan ko'p o'rin bo'lsa — hammasi ochiq
        op.execute(f"""
        UPDATE carpool_trips t SET seat_layout='{layout}',
               blocked_seats=COALESCE(({arr})[LEAST(t.seats_total, {n}) + 1:{n}], '{{}}'),
               seats_total=LEAST(t.seats_total, {n}), seats_available=LEAST(t.seats_total, {n})
        FROM vehicles v
        WHERE v.id=t.vehicle_id AND v.category='{category}' AND t.seat_layout IS NULL
          AND t.status IN ('active','full')
          AND NOT EXISTS(SELECT 1 FROM carpool_bookings b WHERE b.trip_id=t.id AND b.status IN ('pending','confirmed'))""")


def downgrade() -> None:
    pass
