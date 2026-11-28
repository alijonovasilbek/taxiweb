"""Haydovchiga transport biriktirish (admin panel): drivers.vehicle_id

Revision ID: 016
Revises: 015
Create Date: 2026-11-28
"""

revision = "016"
down_revision = "015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    op.execute("ALTER TABLE drivers ADD COLUMN IF NOT EXISTS vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL")
    # Bitta mashina — bitta haydovchida
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_drivers_vehicle ON drivers(vehicle_id) WHERE vehicle_id IS NOT NULL")


def downgrade() -> None:
    from alembic import op
    op.execute("DROP INDEX IF EXISTS uq_drivers_vehicle")
    op.execute("ALTER TABLE drivers DROP COLUMN IF EXISTS vehicle_id")
