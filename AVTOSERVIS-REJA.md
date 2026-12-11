# Avtoservis bo'limi: reja

Moyka, ustaxona, shinomontaj va boshqa avtoxizmatlar. Bosh sahifada **Sanatoriyalar tagida** alohida karta.
Holat: 9-bo'limdagi qarorlar qabul qilindi (2026-12-10). 1-bosqich (backend), 2-bosqich (kabinet, admin) va 3-bosqich (Mini App) tayyor, qolganlari navbatda.

## 1. Asosiy g'oya

Market, dorixona va sanatoriya kabi **bo'lim** (section) bo'ladi: `market_categories.section = 'auto'`.
Farqi shundaki, sanatoriyada xona **kunga**, bu yerda xizmat **soatga** bron qilinadi.

| Sanatoriya | Avtoservis |
|---|---|
| Xona turi (`resort_rooms`) | Xizmat: "Kompleks yuvish", narxi, davomiyligi |
| Xona raqami (`resort_units`) | Post: "1-boks", "2-boks", "Ko'targich" |
| Kirish va chiqish sanasi | Kun va soat |
| Korpus, qavat sxemasi | Postlar × soatlar jadvali (yashil/qizil/kulrang) |
| 3D xarita | Kerak emas |

**Tayyor, qayta ishlatiladi:** egasi va xodimlar, admin tasdig'i, xaritadan joy tanlash, ish vaqti/kunlari/tanaffus,
rasmlar, sevimlilar, balans va xizmat haqi, bildirishnomalar (Telegram + push), `/merchant/` kabineti.

## 2. Kategoriyalar

Birinchi versiyada: Avtomoyka · Ustaxona (motor, yurish qismi) · Shinomontaj · Avtoelektrik va diagnostika ·
Moy almashtirish · Kuzov va bo'yoq · Gaz uskunasi (GBO) · Detaling va tonirovka.
Admin panelda kategoriya qo'shish, o'chirish va tartiblash mumkin.

## 3. Mijoz yo'li

1. Bosh sahifa → **Avtoservis** → kategoriya, qidiruv, "hozir ochiq", "hozir bo'sh", yaqinlik yoki reyting bo'yicha.
2. Servis sahifasi: rasmlar, manzil, ish vaqti, reyting, xizmatlar va narxlar.
3. Mashina turini tanlaydi (yengil / krossover / mikroavtobus / yuk), narx shunga qarab o'zgaradi.
   Mashina bir marta saqlanadi ("Mening mashinam": model, raqam, turi).
4. Bir yoki bir nechta xizmat → kun → bo'sh soat → izoh → **Bron qilish**.
5. Servisgacha yo'l, qo'ng'iroq, vaqtidan 1 soat oldin eslatma.
6. Tugagach baho va sharh. To'lov joyida.

Aniq narxi yo'q ishlar (masalan, "motor ta'miri") "**...dan boshlab**" yoki "**ko'rikdan keyin**" deb ko'rsatiladi,
yakuniy narxni usta ish tugaganda kiritadi.

## 4. Bron holatlari

`pending` → `confirmed` → `in_progress` → `completed`
Boshqa yakunlar: `rejected`, `cancelled`, `no_show` (mijoz kelmadi)

- **Moyka, shinomontaj:** bo'sh soat tanlansa, bron **darhol tasdiqlanadi** (egasi sozlamada o'chira oladi).
- **Ustaxona:** egasi tasdiqlaydi yoki **boshqa vaqt taklif qiladi**. 30 daqiqada javob bo'lmasa, bekor bo'ladi.
- Mijoz boshlanishiga 1 soat qolguncha bekor qila oladi.
- 30 kunda 3 marta kelmagan mijozda darhol tasdiq o'chadi, egasi qo'lda tasdiqlaydi.

## 5. Servis egasi (`/merchant/`)

- **Bugun:** postlar × soatlar jadvali. Telefonda vaqt bo'yicha ro'yxat.
- **"Navbatsiz mijoz" tugmasi:** ko'chadan kelgan mashina 2 bosishda postni band qiladi.
  Bu bo'lmasa, ilovadagi bo'sh soatlar haqiqatga to'g'ri kelmaydi.
- **Xizmatlar:** nomi, narxi (mashina turi bo'yicha), davomiyligi, qaysi postda bajariladi. Kategoriya uchun tayyor shablonlar.
- **Postlar:** qo'shish, ta'mirga yopish.
- **Hisobot:** bugun/hafta/oy tushumi, eng ko'p xizmatlar, kelmaganlar.
- Telegram'da bron kartasi: tasdiqlash va rad etish tugmalari.

## 6. Admin

Market sahifasida "Avtoservis" filtri, "Avtoservis qo'shish" (xaritadan joy tanlab), bronlar ro'yxati (qidiruv, Excel),
xizmat haqi foizi, butun bo'limni o'chirib qo'yish.

## 7. Texnik qism

**Migratsiya 033** (nomlar umumiy, keyin sartaroshxona kabi soatlik xizmatlarga ham yaraydi):

| Jadval | Asosiy maydonlar |
|---|---|
| `shop_services` | merchant_id, name, price_type (fixed/from/inspect), prices (mashina turi bo'yicha), duration_min, is_active |
| `shop_posts` | merchant_id, name, service_ids (bo'sh = hamma xizmat), is_active, note |
| `shop_visits` | merchant_id, post_id, client_id (navbatsizda bo'sh), car (nusxa), starts_at, ends_at, status, total, final_total, source (app/walkin) |
| `shop_visit_items` | visit_id, service_id, nom va narx nusxasi |
| `user_cars` | user_id, model, plate, car_class |

- **Bitta postga ikki bron tushmasligi** bazaning o'zida ta'minlanadi: `EXCLUDE USING gist (post_id, vaqt oralig'i)`,
  faqat faol holatlar uchun. `btree_gist` kengaytmasi serverda borligi oldin tekshiriladi.
- Bo'sh soatlar ish vaqti, tanaffus, postlar va bronlardan hisoblanadi, qadam 15 daqiqa, vaqt zonasi Asia/Tashkent.
- Yangi `routers/autoservice.py` (`/api/auto/...`), `market.py` kattalashtirilmaydi.
- Xizmat haqi faqat `completed` holatda, yakuniy summadan. Navbatsiz mijozdan **olinmaydi**.
- Akkauntni o'chirish (`account_delete.py`) `user_cars` va faol bronlarni ham hisobga oladi.
- Bo'limni o'chirish uchun `service_switch` naqshi: yangi bron ochilmaydi, mavjudlari saqlanadi.

## 8. Bosqichlar

1. ✅ **Backend:** migratsiya, bo'sh soat hisobi, bronlar, testlar (bir vaqtda ikki bron, tanaffus, tungi ish vaqti).
2. ✅ **Kabinet va admin:** xizmatlar, postlar, kunlik jadval, navbatsiz mijoz, admin qo'shishi.
3. ✅ **Mini App:** bosh sahifa kartasi, ro'yxat, xarita, servis sahifasi, bron. *Shu yerda haqiqiy sinov mumkin.*
4. ✅ **Android mijoz ilovasi:** xuddi shu ekranlar, yangi APK.
5. ✅ **Sayqal:** eslatmalar (bir kun oldin, javob muddati), kelmaganlar hisobi va «Adashibman» tugmasi, kabinet va admin hisoboti.

**Keyinga:** evakuator va joyga usta chaqirish, ehtiyot qismlar (Market bilan bog'lash), moyka abonementi,
xizmat tarixi ("moy 8 000 km oldin almashgan"), haydovchilarga chegirma.

## 9. Qarorlar (taklif qilingan javob bilan)

1. **Qamrov:** faqat avtoxizmatlar. Sartaroshxona va boshqalar keyin alohida bo'lim bo'ladi.
2. **Nomi:** "Avtoservis".
3. **Xizmat haqi:** yakunlangan bron summasidan 3%, Market bilan bir xil.
4. **Tasdiqlash:** moyka va shinomontaj darhol, ustaxona qo'lda.
5. **Kim qo'shadi:** egasi ariza beradi yoki admin o'zi qo'shadi.
