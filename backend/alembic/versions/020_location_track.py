"""Admin xaritasi: haydovchining kunlik yo'li uchun indeks (driver_location_history endi onlayn paytda ham yoziladi)

Revision ID: 020
Revises: 019
Create Date: 2026-12-02
"""

revision = "020"
down_revision = "019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    op.execute("CREATE INDEX IF NOT EXISTS idx_loc_history_driver_time ON driver_location_history(driver_id, recorded_at)")


def downgrade() -> None:
    from alembic import op
    op.execute("DROP INDEX IF EXISTS idx_loc_history_driver_time")
