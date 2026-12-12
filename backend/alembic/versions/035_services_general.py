"""Avtoservis → umumiy «Xizmatlar» bo'limi: sartaroshxona, go'zallik saloni, klinika, ta'mirlash va h.k.

Bo'lim kaliti 'auto' (va /auto yo'llari) o'zgarmaydi — ilovalarning eski versiyalari ham ishlayveradi.
  market_categories.vehicle — mashina bilan keladigan xizmat (moyka, ustaxona...): mashina turi, raqami va
                              mashina turiga qarab narx faqat shularda so'raladi
  shop_visits.car_class     — mashinasiz xizmatlarda NULL

Revision ID: 035
"""
from alembic import op

revision = "035"
down_revision = "034"
branch_labels = None
depends_on = None

# (nomi, ikonka, tartib, darhol tasdiqlanadimi)
CATEGORIES = [
    ("Sartaroshxona", "cut", 20, True), ("Go'zallik saloni", "rose", 21, False),
    ("Manikyur va pedikyur", "hand", 22, False), ("Kosmetolog", "flower", 23, False),
    ("Massaj", "body", 24, False), ("Stomatologiya", "tooth", 25, False),
    ("Klinika va shifokor", "medkit", 26, False), ("Fitnes va trener", "barbell", 27, False),
    ("Telefon va kompyuter ta'miri", "phone", 28, False), ("Maishiy texnika ta'miri", "tv", 29, False),
    ("Tikuvchi va atelye", "shirt", 30, False), ("Foto studiya", "camera", 31, False),
    ("Repetitor va kurslar", "school", 32, False), ("Veterinar", "paw", 33, False),
]


def upgrade() -> None:
    op.execute("ALTER TABLE market_categories ADD COLUMN IF NOT EXISTS vehicle BOOLEAN NOT NULL DEFAULT false")
    op.execute("UPDATE market_categories SET vehicle=true WHERE section='auto'")
    values = ", ".join(f"('{n.replace(chr(39), chr(39) * 2)}', '{i}', {o}, 'auto', {str(x).lower()}, false)"
                       for n, i, o, x in CATEGORIES)
    op.execute(f"""INSERT INTO market_categories(name, icon, sort_order, section, instant, vehicle) VALUES {values}
                   ON CONFLICT (name) DO NOTHING""")
    op.execute("ALTER TABLE shop_visits ALTER COLUMN car_class DROP NOT NULL, ALTER COLUMN car_class DROP DEFAULT")


def downgrade() -> None:
    op.execute("UPDATE shop_visits SET car_class='sedan' WHERE car_class IS NULL")
    op.execute("ALTER TABLE shop_visits ALTER COLUMN car_class SET DEFAULT 'sedan', ALTER COLUMN car_class SET NOT NULL")
    names = ", ".join(f"'{n.replace(chr(39), chr(39) * 2)}'" for n, *_ in CATEGORIES)
    op.execute(f"""UPDATE merchants SET category_id=NULL, status='blocked' WHERE category_id IN
                   (SELECT id FROM market_categories WHERE name IN ({names}))""")
    op.execute(f"DELETE FROM market_categories WHERE name IN ({names})")
    op.execute("ALTER TABLE market_categories DROP COLUMN IF EXISTS vehicle")
