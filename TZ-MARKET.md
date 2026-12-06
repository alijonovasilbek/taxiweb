# Chortoq Market — Texnik topshiriq (TZ)

**Versiya:** 1.1 (MVP — amalga oshirildi)
**Sana:** 2026-12-03
**Holat:** MVP amalga oshirildi (2026-12-06), §16 dagi qarorlar qabul qilingan
**Joyi:** Chortoq Services platformasidagi alohida servis — `market`

---

## 1. Maqsad va qisqacha mazmun

X-Hamroh Market — mahalliy do'konlardan mahsulotni **bron qilish** servisi. Mijoz mahsulotni ilovada tanlaydi.
Do'kon mahsulot bor-yo'qligini va narxini tasdiqlaydi. Keyin mijoz mahsulotni o'zi olib ketadi yoki yetkazib
berishni so'raydi. Yetkazishni platformadagi haydovchilar (kuryerlar) yoki do'konning o'z kuryeri bajaradi.

MVP'da **onlayn to'lov yo'q**. Mijoz mahsulot pulini olayotganda do'konga yoki kuryerga naqd yoki karta orqali
to'laydi. Platforma daromadi — do'kon va kuryer balansidan yechiladigan xizmat haqi. Bu mexanizm taksida
allaqachon ishlayapti.

### Nima uchun alohida servis

- Taksi, po'puti, yuk va texnika "transport xizmati". Market esa "mahsulot savdosi": katalog, do'kon, savat,
  zaxira — boshqacha ma'lumotlar va boshqacha jarayon.
- Kod, jadvallar va API alohida bo'ladi: `backend/app/routers/market*.py`, `market_*` jadvallari, `/api/market/*`.
- Platformaning umumiy qismlari qayta ishlatiladi: foydalanuvchi va kirish, rollar, balans va xizmat haqi,
  chat, bildirishnomalar (push, Telegram, socket), Yandex xarita va manzillar, admin panel, haydovchi ilovasi.

## 2. MVP chegarasi

| MVP'ga kiradi | MVP'ga kirmaydi (keyingi versiyalar) |
|---|---|
| Do'kon va mahsulot katalogi, qidiruv, kategoriyalar | Onlayn to'lov (Payme/Click) va pulni do'konga o'tkazish |
| Bitta do'kondan savat va bron | Bir buyurtmada bir nechta do'kon |
| Do'kon tasdiqlashi, narx yoki sonni o'zgartirishi | Ombor hisobi va kassa (1C, MoySklad) bilan integratsiya |
| O'zi olib ketish yoki yetkazib berish | Aksiya, promo-kod, keshbek, sodiqlik dasturi |
| Platforma kuryeri (haydovchilar) yoki do'kon kuryeri | Rejalashtirilgan yetkazish (ertaga, soat 15:00 da) |
| Do'kon kabineti (veb va Telegram bot) | Do'kon uchun alohida mobil ilova |
| Chat (mijoz ↔ do'kon, mijoz ↔ kuryer) | Mahsulotga sharh va rasm qo'yish |
| Reyting (do'kon va kuryer), admin moderatsiyasi | Reklama va do'konni yuqoriga chiqarish |

## 3. Ishtirokchilar va rollar

| Ishtirokchi | Rol (`users.roles`) | Qayerda ishlaydi |
|---|---|---|
| **Mijoz** | `client` (mavjud) | "Chortoq" mijoz ilovasi (`client-mobile`) va Telegram Mini App (`passenger-app`) — yangi "Market" bo'limi |
| **Do'kon egasi** | `merchant` (yangi) | Do'kon kabineti `/merchant/` (veb, telefonga moslangan) va Telegram bot (bronni tasdiqlash tugmalari) |
| **Do'kon xodimi** | do'konga biriktirilgan foydalanuvchi | O'sha kabinet, cheklangan huquq (§6.4) |
| **Kuryer** | mavjud ijrochi: `driver` yoki `cargo` (yengil mashina, damas, labo) | "Chortoq Ijrochi" ilovasi (`driver-mobile`) — "Yetkazish" bo'limi |
| **Administrator** | admin (mavjud) | Admin panel — yangi "Market" bo'limlari |

Bitta odam bir vaqtda mijoz, do'kon egasi va kuryer bo'lishi mumkin. Bu hozirgi ko'p rolli tizim bilan bir xil.

## 4. Asosiy jarayon

```
 Mijoz            Do'kon                 Kuryer
 ─────            ──────                 ──────
 1 Mahsulot tanlaydi (soni, izoh)
 2 Bron yuboradi ─────► xabar (bot / kabinet / push)
                    3 Tasdiqlaydi (bor, narx to'g'ri)
                      yoki o'zgartiradi (soni, narxi)
                      yoki rad etadi (sabab)
 ◄──── natija ──────┘
 4 Olish usulini tanlaydi:
     a) O'zim olib ketaman ──────► "Tayyorlash" → "Tayyor"
     b) Yetkazib bering ─────────► "Tayyorlash" ──► kuryer qidiriladi ─► qabul qiladi
 5 Bajariladi:  a) do'konda beriladi      b) kuryer do'kondan oladi → mijozga olib boradi
 6 Mijoz olganini tasdiqlaydi → yakunlandi → reyting
```

### 4.1 Buyurtma holatlari (`market_orders.status`)

| Holat | Ma'nosi | Kim o'tkazadi | Keyingi holatlar |
|---|---|---|---|
| `pending` | Bron yuborildi, do'kon javobini kutmoqda | mijoz | `confirmed`, `changed`, `rejected`, `expired`, `cancelled` |
| `changed` | Do'kon soni yoki narxini o'zgartirdi, mijoz roziligi kerak | do'kon | `confirmed` (mijoz rozi), `cancelled` |
| `confirmed` | Do'kon tasdiqladi, mijoz olish usulini tanlashi kerak | do'kon / mijoz | `preparing`, `cancelled`, `expired` |
| `preparing` | Do'kon yig'moqda; usul tanlangan | mijoz | `ready`, `cancelled` |
| `ready` | Tayyor: mijoz olib ketishi yoki kuryer kelishi mumkin | do'kon | `completed` (o'zi olib ketsa), `delivering` |
| `delivering` | Kuryer mahsulotni do'kondan oldi va yo'lda | kuryer | `delivered`, `failed` |
| `delivered` | Kuryer topshirdi, mijoz tasdig'i kutilmoqda | kuryer | `completed` |
| `completed` | Yakunlandi | mijoz (yoki 24 soatdan keyin avtomatik) | — |
| `rejected` | Do'kon rad etdi | do'kon | — |
| `expired` | Muddat o'tdi (§4.2) | tizim | — |
| `cancelled` | Bekor qilindi (kim va nima sababdan — saqlanadi) | mijoz / do'kon / admin | — |
| `failed` | Yetkazib bo'lmadi (mijoz javob bermadi, manzil topilmadi) | kuryer / admin | — |

Yetkazishning o'z holatlari bor (`market_deliveries.status`):
`searching → assigned → at_store → picked_up → delivered`, yoki `no_couriers` / `cancelled`.

### 4.2 Vaqt cheklovlari (admin sozlaydi)

| Qoida | Standart qiymat |
|---|---|
| Do'kon bronga javob beradi | 15 daqiqa, keyin `expired` va mijozga xabar |
| Mijoz tasdiqlangan bronda olish usulini tanlaydi | 30 daqiqa |
| Mijoz o'zgartirishga rozilik beradi (`changed`) | 30 daqiqa |
| O'zi olib ketishda bron saqlanadi | do'kon belgilaydi, standart 3 soat |
| Kuryer topilmasa | 10 daqiqa; keyin mijozga "o'zim olib ketaman"ga o'tish yoki bekor qilish taklif qilinadi |
| `delivered` → avtomatik `completed` | 24 soat |
| Do'konning ish vaqtidan tashqari bron | qabul qilinmaydi, "Ertaga 09:00 dan" deb ko'rsatiladi |

## 5. Mijoz uchun funksiyalar

### 5.1 Market bosh sahifasi
- Qidiruv qatori (mahsulot va do'kon), kategoriyalar (oziq-ovqat, qurilish mollari, xo'jalik, dorixona va h.k.).
- "Yaqin do'konlar": masofa, reyting, hozir ochiq yoki yopiq, yetkazish bor-yo'qligi.
- Oxirgi buyurtmalar va "Takrorlash" tugmasi.

### 5.2 Do'kon sahifasi
- Logo, nom, manzil (xaritada), ish vaqti, telefon, reyting, yetkazish shartlari (radius, minimal summa).
- Mahsulotlar do'kon kategoriyalari bo'yicha, ichida qidiruv.
- Mavjud bo'lmagan mahsulot kulrang bo'ladi va savatga qo'shilmaydi.

### 5.3 Mahsulot
- Rasmlar (1–5), nom, tavsif, narx, o'lchov birligi (dona, kg, litr, metr, qop), minimal miqdor va qadam (0,5 kg).
- Son tanlash va izoh ("yangi bo'lsin", "katta o'lchamli").

### 5.4 Savat va bron
- Savat **bitta do'kon** uchun. Boshqa do'kon mahsuloti qo'shilsa: "Savatni tozalab, yangi do'kondan boshlaymi?".
- Bron oynasi:
  - mahsulotlar ro'yxati va jami (taxminiy) narx;
  - umumiy izoh;
  - olish usulini oldindan tanlash ixtiyoriy — tasdiqlangandan keyin ham o'zgartirsa bo'ladi;
  - telefon raqami (tasdiqlangan bo'lishi shart).
- Bir vaqtda faol bronlar soni cheklanadi (standart 3) — spamga qarshi.

### 5.5 Buyurtmani kuzatish
- Holat chizig'i, har bir qadam vaqti bilan.
- `changed` holatida eski va yangi farqi (mahsulot, soni, narxi) va "Roziman" / "Bekor qilish" tugmalari.
- Olish usuli:
  - **O'zim olib ketaman**: do'kon manzili, "Yo'nalish" tugmasi, bron qancha vaqt saqlanishi.
  - **Yetkazib bering**: manzil (xaritadan yoki saqlangan joylardan), yetkazish narxi (§8.2), taxminiy vaqt.
- Yetkazishda xaritada kuryer joylashuvi, kuryer ismi, mashinasi va telefoni.
- Chat do'kon bilan (bron davomida) va kuryer bilan (yetkazish davomida). Mavjud chat moduli ishlatiladi.
- "Oldim" tugmasi → `completed` → do'kon va kuryerga baho (1–5) va izoh.

### 5.6 Bekor qilish
- `pending`, `changed`, `confirmed` holatlarida — bepul.
- `preparing` va undan keyin — sabab so'raladi. Do'kon va admin ko'radi. Ko'p bekor qiladigan mijoz admin
  ro'yxatida ajralib turadi.

## 6. Do'kon uchun funksiyalar

### 6.1 Ro'yxatdan o'tish
- Ilovada "Do'kon ochish" arizasi: nomi, kategoriyasi, manzili (xaritada), ish vaqti, telefon, egasi (F.I.Sh.),
  guvohnoma yoki STIR rasmi (ixtiyoriy), logo.
- Admin tasdiqlaydi → foydalanuvchiga `merchant` roli beriladi → do'kon `active` bo'ladi.

### 6.2 Do'kon kabineti (`/merchant/`, veb, telefonga moslangan)
- **Bronlar** (asosiy ekran):
  - yangi bronlar yuqorida, ovozli signal bilan;
  - qolgan vaqt hisoblagichi (15 daqiqa);
  - tugmalar: "Tasdiqlash", "O'zgartirish" (har bir qatorda soni va narxi), "Rad etish" (sabab tanlanadi:
    tugagan, narx o'zgargan, yopilmoqdamiz, boshqa).
- **Jarayondagilar**: "Tayyor" tugmasi. O'zi olib ketganda — "Mijozga berildi". Kuryer kelganda — "Kuryerga
  berildi" (kuryer kodi bilan tekshiriladi, §8.4).
- **Mahsulotlar**: qo'shish, tahrirlash, rasm, narx, "Mavjud" yoki "Tugagan", kategoriya. Excel (CSV) orqali
  ommaviy yuklash.
- **Do'kon sozlamalari**:
  - ish vaqti (haftaning har kuni);
  - vaqtincha yopish ("Bugun ishlamaymiz");
  - yetkazish: o'z kuryeri, platforma kuryeri yoki yo'q; radius; minimal summa;
  - bronni saqlash muddati.
- **Hisobot**: kunlik va oylik buyurtmalar soni, summasi, rad etilganlar foizi, o'rtacha javob vaqti.
- **Balans**: mavjud balans sahifasi qayta ishlatiladi — to'ldirish, xizmat haqlari.

### 6.3 Telegram bot orqali
- Yangi bron haqida xabar: mahsulotlar ro'yxati va "✅ Tasdiqlash" / "❌ Rad etish" tugmalari.
- O'zgartirish faqat kabinetda qilinadi (xabarda havola bo'ladi).
- Mijoz bekor qilsa yoki kuryer yetib kelsa — bot xabar beradi.

### 6.4 Xodimlar
- Do'kon egasi xodim qo'shadi (telefon raqami orqali). Xodim bronlar bilan ishlaydi, lekin mahsulot narxini,
  sozlamalarni va balansni o'zgartira olmaydi.

## 7. Kuryer uchun funksiyalar (Chortoq Ijrochi ilovasi)

- Kuryer bo'lishi mumkin: tasdiqlangan **yengil mashina, miniven, damas yoki labo**si bor ijrochi. Admin
  kategoriyalarni o'zgartira oladi.
- Profilda "Yetkazishlarni qabul qilaman" tugmasi.
- Taklif taksidagi kabi: eng yaqin onlayn kuryerga yuboriladi; 20 soniyada javob bermasa — keyingisiga.
  Taklifda: do'kon nomi va manzili, mijoz manzili, masofa, yetkazish haqi, mahsulotlar soni va og'irligi
  (taxminiy).
- Bosqichlar: "Do'konga yetib keldim" → "Mahsulotni oldim" (do'kon tasdiqlaydi yoki kod) → "Topshirdim".
- Pulni olish: kuryer mijozdan **mahsulot puli + yetkazish haqi**ni oladi. Mahsulot puli kuryer do'kondan
  mahsulotni olayotganda unga to'lanadi (MVP'da "kuryer sotib olib keladi" modeli, §8.3).
- Taksi safari paytida yetkazish takliflari kelmaydi (va aksincha).
- Xizmat haqi va paketlar taksidagi balans tizimi bilan bir xil (§9).

## 8. Yetkazib berish

### 8.1 Kim yetkazadi
| Do'kon sozlamasi | Ma'nosi |
|---|---|
| `platform` | Platforma kuryeri — haydovchilarga taklif (§7) |
| `own` | Do'konning o'z kuryeri. Do'kon xodimga "Kuryer" deb belgilaydi, u kabinetda yetkazishni yakunlaydi |
| `none` | Faqat o'zi olib ketish |

### 8.2 Yetkazish narxi
- Formula: `boshlang'ich narx + km narxi × masofa` (ko'chalar bo'yicha, OSRM yoki Yandex). Minimal narx bor.
  Tariflar admin panelda.
- Og'ir yoki katta buyurtma uchun koeffitsient: mahsulotda "og'ir" yoki "katta" belgisi bo'lsa ×1.5.
  Bunday buyurtma faqat damas yoki labo kuryeriga yuboriladi.
- Do'kon belgilagan summadan yuqori buyurtmaga yetkazish bepul bo'lishi mumkin — farqni do'kon to'laydi.
- Mijoz manzilini tanlagan zahoti narx ko'rsatiladi va "Tasdiqlash" bosilganda qotiriladi.

### 8.3 Pul oqimi (MVP, onlayn to'lovsiz)
- **O'zi olib ketish:** mijoz do'konga to'laydi.
- **Platforma kuryeri:** kuryer do'konga mahsulot pulini to'laydi va mijozdan *mahsulot puli + yetkazish haqi*ni
  oladi. Mahsulot summasi katta bo'lsa (standart > 300 000 so'm), do'kon "mijoz to'g'ridan-to'g'ri to'laydi
  (kartaga)" variantini yoqishi mumkin. Unda kuryer faqat yetkazish haqini oladi.
- Kuryer taklifni qabul qilishdan oldin mahsulot summasini ko'radi va rad etish huquqiga ega.

### 8.4 Topshirish xavfsizligi
- Har bir buyurtmada 4 xonali **olish kodi** bo'ladi. Mijoz uni kuryerga, kuryer esa do'konga aytadi.
- "Topshirdim" bosilganda mijozdan kod so'raladi (ixtiyoriy, admin yoqadi). Bu soxta "yetkazdim"ga qarshi.
- Kuryer GPS izi saqlanadi. Mavjud joylashuv tarixi va soxta GPS himoyasi ishlatiladi.

## 9. Moliyaviy model (platforma daromadi)

Mavjud **balans** tizimi kengaytiriladi: `users.balance`, `balance_tx`, `service_fees`, chek orqali to'ldirish.

| Kimdan | Nima uchun | Standart (admin o'zgartiradi) |
|---|---|---|
| Do'kon | Har bir **yakunlangan** buyurtma uchun | buyurtma summasining 3% (min 1 000 so'm) yoki qat'iy summa |
| Do'kon | Yoki oylik paket ("cheksiz buyurtma") | 30 kun — 150 000 so'm (taksi paketlari kabi) |
| Kuryer | Har bir yetkazish uchun | 1 000 so'm yoki yetkazish haqining 10% |

- Balansi yetmagan do'kon katalogda "Hozir bron qabul qilmaydi" bo'lib ko'rinadi. Kuryerga esa yetkazish
  takliflari kelmaydi.
- Bekor qilingan va rad etilgan buyurtmalar uchun haq olinmaydi.
- `balance_tx.kind`ga yangi turlar qo'shiladi: `market_fee`, `delivery_fee`.

## 10. Bildirishnomalar

| Hodisa | Kimga | Kanal |
|---|---|---|
| Yangi bron | Do'kon (ega + xodimlar) | Bot (tugmalar bilan), kabinet (ovoz), push |
| 10 daqiqa javob yo'q | Do'kon | Bot (eslatma) |
| Tasdiqlandi / o'zgartirildi / rad etildi | Mijoz | Push, socket, bot |
| Muddat o'tdi | Mijoz, do'kon | Push, bot |
| Tayyor | Mijoz (o'zi olib ketsa) | Push |
| Kuryer topildi / do'konda / yo'lda | Mijoz | Push, socket |
| Kuryer topilmadi | Mijoz, do'kon | Push |
| Yetkazildi | Mijoz ("Oldim"ni bosing) | Push |
| Mijoz bekor qildi | Do'kon, kuryer | Bot, push, socket |
| Balans kam | Do'kon, kuryer | Push, bot (mavjud) |

## 11. Admin panel

- **Market → Do'konlar**: arizalar (tasdiqlash yoki rad etish), ro'yxat, holat (faol, to'xtatilgan, bloklangan),
  reyting, javob tezligi, rad etish foizi, balans; do'kon kartochkasi va mahsulotlari.
- **Market → Buyurtmalar**: filtr (holat, do'kon, sana), buyurtma kartasi (mahsulotlar, holatlar tarixi, chat,
  kuryer izi), admin bekor qilishi va izoh.
- **Market → Kategoriyalar**: platformaning umumiy kategoriyalari (nom, ikonka, tartib).
- **Market → Sozlamalar**: vaqt cheklovlari (§4.2), yetkazish tariflari (§8.2), xizmat haqlari (§9), kuryer
  bo'la oladigan transport turlari, olish kodi majburiyligi.
- **Moderatsiya**: taqiqlangan mahsulotlar (alkogol, tamaki, dori — §16), shikoyatlar.
- **Jonli xarita**: mavjud xaritaga "Kuryer" turi va yetkazishdagi buyurtmalar qo'shiladi.
- **Hisobotlar**: market aylanmasi, buyurtmalar, o'rtacha chek, platforma daromadi.

## 12. Ma'lumotlar modeli (PostgreSQL, alembic `025_market`)

```
market_categories    id, name, icon, sort_order, is_active
merchants            id, owner_id→users, name, slug, logo_url, description, category_id,
                     address, location GEOGRAPHY(Point), phone,
                     work_hours JSONB  -- {"mon":["09:00","20:00"], ..., "sun":null}
                     closed_until TIMESTAMPTZ, delivery_mode ('platform'|'own'|'none'),
                     delivery_radius_km, min_order, free_delivery_from, hold_minutes,
                     status ('pending'|'active'|'suspended'|'blocked'|'rejected'), reject_reason,
                     rating, rating_count, created_at, updated_at
merchant_staff       merchant_id, user_id, role ('owner'|'staff'|'courier'), PK(merchant_id,user_id)
merchant_sections    id, merchant_id, name, sort_order          -- do'kon ichidagi kategoriyalar
products             id, merchant_id, section_id, name, description, unit ('pcs'|'kg'|'l'|'m'|'bag'),
                     price NUMERIC(12,2), min_qty, step, is_available, is_heavy,
                     images TEXT[], sort_order, search_tsv TSVECTOR, created_at, updated_at
market_orders        id, client_id→users, merchant_id, status, fulfillment ('pickup'|'delivery'|NULL),
                     items_total, delivery_price, total, pickup_code CHAR(4), note,
                     delivery_address, delivery_location GEOGRAPHY, cancelled_by, cancel_reason,
                     confirm_deadline, choose_deadline, hold_until,
                     created_at, confirmed_at, ready_at, completed_at
market_order_items   id, order_id, product_id, name, unit, price, qty,          -- buyurtma paytidagi nusxa
                     new_price, new_qty, status ('ok'|'changed'|'missing'), note
market_order_events  id, order_id, status, actor_id, note, created_at        -- holatlar tarixi
market_deliveries    id, order_id UNIQUE, courier_id→users, mode ('platform'|'own'), status,
                     price, distance_m, assigned_at, at_store_at, picked_up_at, delivered_at
market_delivery_offers  delivery_id, courier_id, status, offered_at, answered_at   -- taksi offers kabi
market_ratings       order_id, from_user, target ('merchant'|'courier'), score, comment
```

Indekslar:
- `merchants(location)` GIST;
- `products(merchant_id, is_available)`;
- `products(search_tsv)` GIN;
- `market_orders(merchant_id, status)`;
- `market_orders(client_id, created_at DESC)`.

Chat xonalari mavjud `chat_messages`da bo'ladi, thread `market:<order_id>`.

## 13. API (asosiy)

**Mijoz** (`/api/market`):
```
GET  /categories
GET  /merchants?lat&lng&category&q&open_now&delivery     — yaqin do'konlar
GET  /merchants/{id}                                     — do'kon + bo'limlar
GET  /merchants/{id}/products?section&q&page
GET  /search?q&lat&lng                                   — mahsulot + do'kon
POST /orders                     {merchant_id, items:[{product_id, qty, note}], note, fulfillment?}
GET  /orders?status / GET /orders/{id}
POST /orders/{id}/accept-changes
POST /orders/{id}/fulfillment    {type:'pickup'|'delivery', address?, lat?, lng?}
GET  /delivery-quote?merchant_id&lat&lng
POST /orders/{id}/cancel         {reason}
POST /orders/{id}/received
POST /orders/{id}/rate           {merchant_score, courier_score?, comment}
POST /merchant-applications      — do'kon ochish arizasi
```

**Do'kon** (`/api/merchant`, `merchant` roli va `merchant_staff` tekshiriladi):
```
GET  /me                                    — mening do'konlarim
GET  /orders?status / POST /orders/{id}/confirm | /change | /reject | /ready | /handover
CRUD /products, /sections, POST /products/import (CSV)
PUT  /settings, PUT /hours, POST /close-today
GET  /staff, POST /staff, DELETE /staff/{user_id}
GET  /stats?from&to
```

**Kuryer** (`/api/courier`):
```
PUT  /status {accepting:true|false}
POST /offers/{delivery_id}/accept | /reject
POST /deliveries/{id}/at-store | /picked-up | /delivered {code?}
```

**Admin** (`/api/admin/market/...`): do'konlar, arizalar, buyurtmalar, kategoriyalar, sozlamalar, hisobotlar.

**Socket hodisalari:**
- `market:new_order` (do'kon xonasi);
- `market:order_updated` (mijoz);
- `market:delivery_offer`, `market:delivery_cancelled` (kuryer);
- `market:courier_location` (mijoz).

## 14. Texnik talablar

- **Stek:** mavjud — FastAPI + asyncpg + PostgreSQL/PostGIS + Redis + Socket.IO; React (admin va do'kon
  kabineti), Expo/React Native (ilovalar).
- **Do'kon kabineti:** yangi Vite loyihasi `merchant-panel/`, gateway'da `/merchant/`. Kirish Telegram yoki
  login/parol orqali (mavjud `app_auth`). Telefon ekraniga moslangan, ish stolida ham qulay.
- **Qidiruv:** PostgreSQL full-text (`simple` konfiguratsiya + `unaccent`) va kirill↔lotin transliteratsiyasi
  ("non" ↔ "нон").
- **Rasmlar:** yuklashda siqiladi (maks. 1280 px, WebP yoki JPEG ~200 KB) va 320 px'lik kichik nusxa yaratiladi.
  Bitta mahsulotga maksimal 5 ta rasm, rasm hajmi 10 MB gacha.
- **Tezlik:** katalog javobi < 300 ms; do'konlar ro'yxati Redis'da 60 soniya keshlanadi.
- **Raqobat holatlari:**
  - holat o'tishlari `UPDATE ... WHERE status=...` bilan atomar bajariladi;
  - bir yetkazishni ikki kuryer qabul qila olmaydi (unique);
  - muddatlar `maintenance` siklida tekshiriladi (mavjud 30 soniyalik sikl).
- **Xavfsizlik:** do'kon faqat o'z buyurtma va mahsulotlarini ko'radi (har bir so'rovda `merchant_staff`
  tekshiruvi). Mijoz telefoni do'konga faqat bron faol paytida ko'rinadi.
- **Testlar:** har bir holat o'tishi, muddatlar, ruxsatlar va raqobat (ikki kuryer, ikki tasdiqlash) uchun pytest.

## 15. Bosqichlar va taxminiy hajm

| Bosqich | Ish | Taxminiy |
|---|---|---|
| 1. Backend asosi | Migratsiya, do'kon/mahsulot CRUD, katalog va qidiruv API, admin tasdiqlashi | 4–5 kun |
| 2. Bron jarayoni | Buyurtma holatlari, muddatlar, bildirishnomalar, bot tugmalari, testlar | 4–5 kun |
| 3. Do'kon kabineti | `merchant-panel`: bronlar, mahsulotlar, sozlamalar, xodimlar, hisobot | 5–6 kun |
| 4. Mijoz ilovasi | Market bo'limi: katalog, do'kon, savat, bron, kuzatish, chat, reyting (+ Mini App) | 5–6 kun |
| 5. Yetkazish | Narx, kuryer takliflari, haydovchi ilovasida "Yetkazish", xaritada kuzatish, olish kodi | 5–6 kun |
| 6. Moliya va admin | Xizmat haqlari va paket, admin bo'limlari, hisobotlar, jonli xarita | 3–4 kun |
| 7. Sinov va ishga tushirish | E2E (BlueStacks), 2–3 haqiqiy do'kon bilan pilot | 3–5 kun |

**Jami:** taxminan 6–7 hafta.

Tavsiya etilgan tartib: 1 → 2 → 3 → 4 (faqat o'zi olib ketish bilan pilot) → 5 → 6. Yetkazishsiz ishlaydigan
versiya 3–4 haftada tayyor bo'ladi va haqiqiy do'konlarda sinab ko'rish mumkin.

## 16. Qabul qilingan qarorlar (2026-12-06)

1. **Nomi:** "Chortoq Market" — do'konlar bo'yicha marketplace (ko'p do'kon, bitta ilova).
2. **Kategoriyalar:** oziq-ovqat, meva-sabzavot, non va shirinliklar, kiyim, maishiy texnika, telefon, qurilish,
   xo'jalik, bolalar uchun, boshqa. Alkogol va tamaki — yo'q; dorixona — keyinroq. Admin kategoriyalarni o'zi qo'shadi.
3. **Platforma daromadi:** do'kondan yakunlangan bron mahsulot summasining 3% (admin o'zgartiradi), kuryerdan har
   yetkazish uchun qat'iy xizmat haqi (`service_fees.market_delivery`). Do'kon uchun paket — keyingi versiyada.
4. **Pul oqimi:** MVP'da mijoz to'lovni mahsulotni olganda beradi (do'konga yoki kuryerga). "Kuryer o'z pulidan
   sotib oladi" modeli yo'q.
5. **Hudud:** Chortoq; qidiruv radiusi sozlanadi (`market_radius_km`), tizim ko'p shaharga tayyor.
6. **Do'kon kabineti:** veb (`/merchant/`, telefonga moslangan, Telegram ichida ham ochiladi) + bot tugmalari.
7. **Pilot:** do'kon o'zi ro'yxatdan o'tadi va mahsulotlarini kiritadi, admin tasdiqlaydi.

## 17. Amalga oshirilgan qismlar

| Qism | Joyi |
|---|---|
| Baza | `backend/alembic/versions/025_market.py` |
| Mantiq | `backend/app/services/market.py` (holatlar, narx, xizmat haqi, bildirishnoma, muddat tugashi) |
| API | `backend/app/routers/market.py` (mijoz, do'kon, kuryer, chat), `admin_market.py` |
| Bot | `mk:c:<id>` / `mk:r:<id>` — bronni botdan tasdiqlash/rad etish |
| Do'kon kabineti | `merchant-panel/` → `/merchant/` |
| Admin | `admin-panel` → Market (do'konlar, bronlar, kategoriyalar, sozlamalar) |
| Mijoz ilovasi | `client-mobile/src/app/market/*` |
| Mini App | `passenger-app/src/pages/Market` |
| Kuryer | `driver-mobile` → "Yetkazish" bo'limi |
| Testlar | `backend/tests/test_market.py` |
