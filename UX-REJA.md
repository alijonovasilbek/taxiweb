# Chortoq Services — UI/UX tahlili va rivojlantirish rejasi

Sana: 2026-12-09. Butun kod ko'rib chiqildi: 3 ta mijoz ilovasi (Android mijoz, Android ijrochi, Telegram Mini App),
2 ta veb panel (admin, kabinet) va backend — jami ~40 ming qator.
Har bir "yo'q" degan band kod bo'yicha qidirib tekshirilgan.

**Muhimlik belgilari:** 🔴 foydalanuvchiga chiqishdan oldin shart · 🟠 muhim · 🟡 keyinroq

---

## 1. Eng katta muammolar (birinchi navbatda)

| # | Muammo | Nega yomon | Yechim |
|---|---|---|---|
| 1 🔴 | **Ro'yxatdan o'tish faqat Telegram orqali** (yoki admin bergan login/parol) | Telegrami yo'q odam (keksa yoshdagilar, ba'zi haydovchilar) ilovadan foydalana olmaydi | **SMS kod bilan kirish** (Eskiz.uz / Playmobile). Telegram — qo'shimcha yo'l bo'lib qoladi |
| 2 🔴 | **Akkauntni o'chirish yo'q** | Google Play bu talabsiz ilovani qabul qilmaydi | Profil → "Akkauntni o'chirish" + veb sahifa (Play talabi) |
| 3 🔴 | **Domen yo'q, ngrok bepul tarifi** | Brauzerda (admin, kabinet, Mini App) ngrok ogohlantirish sahifasi chiqadi, so'rovlar soni cheklangan, tezlik past | Domen + Oracle portlarini ochish yoki boshqa VPS (DEPLOY.md tayyor) |
| 4 🔴 | **Haqiqiy to'lov ishlamaydi** — Payme/Click test rejimida | Karta bilan to'lab bo'lmaydi, faqat naqd | Payme/Click bilan shartnoma, ishchi kalitlar, to'lov sinovi |
| 5 🟠 | **Inglizcha xato xabarlari foydalanuvchiga chiqadi** — "Driver not found", "Order not found", "Not approved", "Order cannot be cancelled", "Already rated" va boshqalar (~20 joy) | Foydalanuvchi tushunmaydi | Hammasini o'zbekcha qilish, bitta xatolar lug'ati |
| 6 🟠 | **Xatolar jim yutiladi** — `catch(() => {})`: Mini App'da 25, admin panelda 22, kabinetda 6, mijoz ilovasida 7 joy | Internet uzilsa yoki server xato bersa, ekran shunchaki bo'sh qoladi, foydalanuvchi sababini bilmaydi | Umumiy xato ko'rsatkichi: "Yuklab bo'lmadi · Qayta urinish" |
| 7 🟠 | **Brauzerning oddiy `confirm()/alert()` oynalari** — Mini App'da 16, admin panelda 16, kabinetda 5 | Telegram ichida xunuk ko'rinadi, uslubga mos emas, ba'zi telefonlarda bloklanadi | Mini App'da `Telegram.WebApp.showConfirm`, panellarda o'zimizning tasdiqlash oynasi |

---

## 2. Har bir ilova bo'yicha

### 2.1 Yo'lovchi (Android mijoz ilovasi + Mini App)

**Yaxshi tomonlari:** taksi oqimi to'liq; safarni ulashish va xavfsizlik oynasi bor; uy/ish manzillari saqlanadi; tungi tarif; 3D sanatoriya va xona tanlash.

**Qiyin yoki yomon joylar:**
- 🟠 **Haydovchiga izoh yozib bo'lmaydi** ("2-podyezd", "bolalar o'rindig'i kerak"). Haydovchi qo'ng'iroq qilishga majbur.
- 🟠 **Taksini oldindan buyurtma qilib bo'lmaydi** (ertalab 6:00 ga aeroportga). Po'putchida bor, taksida yo'q.
- 🟠 **Oraliq bekat yo'q** — "bolani bog'chaga tashlab, keyin ishga" kabi safarni bir buyurtmada qilib bo'lmaydi.
- 🟡 Buyurtmalar tarixida qidiruv yoki filtr yo'q, chek (PDF/rasm) yo'q.
- 🟡 Ikkita mijoz ilovasi (Android va Mini App) bir xil funksiyani alohida kod bilan qiladi. Har bir yangilik ikki marta yoziladi. **Taklif:** asosiy ilova — Android; Mini App faqat taksi va buyurtmalarni kuzatish uchun qolsin.
- 🟡 Faqat o'zbek tili (lotin). Rus tili va kirill yo'q — Chortoqda rus tilida yozadiganlar ham bor.

### 2.2 Haydovchi (ijrochi ilovasi)

**Yaxshi tomonlari:** xaritaga birinchi tushadi; taklifni surib qabul qilish; Yandex Navigator'ga o'tish; balans va paketlar; soxta GPS himoyasi; xatolar jim yutilmaydi (0 ta).

**Qiyin yoki yomon joylar:**
- 🟠 **Kutish puli yo'q** — yo'lovchi 15 daqiqa chiqmasa, haydovchi hech narsa olmaydi. Yechim: 3 daqiqa bepul, keyin har daqiqasi pullik.
- 🟠 **Bekor qilish jarimasi yo'q** — yo'lovchi haydovchi yetib kelgach bekor qilsa, haydovchi zarar ko'radi.
- 🟠 Qulflangan ekranda to'liq ekranli "qo'ng'iroq" ko'rinishidagi taklif yo'q (Firebase/Notifee kerak) — haydovchi buyurtmani o'tkazib yuboradi.
- 🟡 Daromad statistikasi kunlik; haftalik/oylik grafik yo'q.
- 🟡 Haydovchi uchun "issiq zonalar" (qayerda buyurtma ko'p) xaritasi yo'q.

### 2.3 Market, dorixona, sanatoriya (mijoz tomoni)

- 🟠 To'lov faqat joyida yoki naqd — onlayn oldindan to'lov yo'q (bron qilib kelmay qolish xavfi).
- 🟠 Sanatoriyada bron uchun avans (masalan, 20%) yo'q — bo'sh bronlar ko'payadi.
- 🟡 Dorixonada "dori topilmasa xabar berish" (obuna) yo'q.
- 🟡 Mahsulot va sanatoriya rasmlarini kattalashtirib ko'rish (galereya) — tekshirish kerak.

### 2.4 Kabinet (do'kon, dorixona, sanatoriya egasi)

- 🟠 **Telefonda ishlatish noqulay** — CSS'da faqat bitta moslashuvchanlik qoidasi (`@media`) bor. Egalar ko'pincha telefondan kiradi. Jadvallar va yon menyu telefonga moslashtirilishi kerak, yoki kabinetni Android ilovaga ham qo'shish kerak.
- 🟠 Yangi buyurtma signali faqat sahifa ochiq turganda chalinadi. Brauzer yopiq bo'lsa, ega bilmaydi → Telegram bot xabari yoki push kerak.
- 🟡 Ombor qoldig'i tugay boshlasa ogohlantirish yo'q.
- 🟡 Sanatoriya uchun narxni mavsumga yoki kunga qarab o'zgartirish (bayram narxi) yo'q.

### 2.5 Admin panel

- 🟠 **Qidiruv faqat 6 sahifada bor** (Foydalanuvchilar, Buyurtmalar, Market, Balans, Chatlar, Joylar). **Haydovchilar, Transport, Qatnovlar, So'rovlar, Audit** sahifalarida qidiruv yo'q — telefon yoki raqam bo'yicha topish qiyin.
- 🟠 Jadvallarda ustun bo'yicha saralash yo'q.
- 🟠 Excel'ga eksport faqat Buyurtmalar sahifasida bor. Hisobotlar, balans va haydovchilar uchun ham kerak (buxgalteriya uchun).
- 🟡 Ommaviy amallar yo'q (10 ta hujjatni birdan tasdiqlash, hammaga xabar yuborish).
- 🟡 Admin rollari yo'q — hamma admin hamma narsani qila oladi. Kerak: "operator" (faqat buyurtma va chat), "moliya" (faqat balans), "bosh admin".
- 🟡 Dashboard'da kunlik/haftalik dinamika grafigi yo'q.

### 2.6 Backend va texnik

- 🟠 Xatolarni kuzatish tizimi (Sentry) yo'q — ilova telefonda qulasa, bilmaymiz.
- 🟠 Avtomatik zaxira nusxa (bazani har kecha nusxalash) serverda sozlanmagan.
- 🟡 Bitta jarayonda ishlaydi — foydalanuvchi ko'paysa Redis pub/sub va bir nechta worker kerak bo'ladi.
- 🟡 Mobil ilovalar uchun avtomatik testlar yo'q (backend testlari bor: 84 ta).

---

## 3. Qo'shilishi kerak bo'lgan yangi funksiyalar

| Funksiya | Kimga | Foydasi | Muhimlik |
|---|---|---|---|
| SMS orqali kirish | Hamma | Telegramsiz ham foydalanish mumkin bo'ladi | 🔴 |
| Akkauntni o'chirish | Hamma | Google Play talabi | 🔴 |
| Haydovchiga izoh | Yo'lovchi | Qo'ng'iroqlar kamayadi | 🟠 |
| Oldindan taksi buyurtma | Yo'lovchi | Aeroport, vokzal, erta tong safarlari | 🟠 |
| Kutish puli va bekor qilish jarimasi | Haydovchi | Adolatli to'lov, haydovchilar ketib qolmaydi | 🟠 |
| Promokod va chegirma | Yo'lovchi | Yangi mijoz jalb qilish (birinchi safar −50%) | 🟠 |
| Do'stni taklif qilish (referal) | Hamma | Arzon reklama: ikkalasiga bonus | 🟡 |
| Rus tili | Hamma | Ko'proq foydalanuvchi | 🟡 |
| Sevimli haydovchi | Yo'lovchi | Ishonchli haydovchiga birinchi taklif | 🟡 |
| Oraliq bekat | Yo'lovchi | Murakkab safarlar | 🟡 |
| Saqlangan karta | Yo'lovchi | Bir bosishda to'lov (Payme/Click tokeni) | 🟡 |
| Admin rollari | Admin | Xavfsizlik, vazifalarni bo'lish | 🟡 |
| Issiq zonalar xaritasi | Haydovchi | Haydovchilar to'g'ri joyda kutadi | 🟡 |

---

## 4. Bosqichma-bosqich reja

### 1-bosqich — Ishga chiqishga tayyorlash (1–2 hafta) 🔴
1. Domen olish, serverni ngrok'siz ishlatish (HTTPS).
2. SMS bilan kirish (Eskiz.uz).
3. Akkauntni o'chirish (ilova + veb sahifa).
4. Inglizcha xato xabarlarini o'zbekchaga o'girish.
5. Har kecha bazaning zaxira nusxasi + Sentry.
6. Google Play'ga yuklash (ikkala ilova).

### 2-bosqich — Foydalanish qulayligi (2 hafta) 🟠
1. Hamma joyda jim yutilgan xatolar o'rniga "Qayta urinish" ko'rsatkichi.
2. `confirm()/alert()` → chiroyli tasdiqlash oynalari.
3. Admin: barcha sahifalarga qidiruv, saralash, Excel eksport.
4. Kabinetni telefonga moslashtirish + yangi buyurtma uchun Telegram xabari.
5. Haydovchiga izoh, oldindan buyurtma.

### 3-bosqich — Pul va adolat (2 hafta) 🟠
1. Payme/Click ishchi rejimda, sanatoriya avansi.
2. Kutish puli va bekor qilish jarimasi (admin sozlaydi).
3. Promokodlar (admin yaratadi: foiz yoki summa, muddat, limit).
4. Qulflangan ekrandagi taklif (Firebase).

### 4-bosqich — O'sish (keyinroq) 🟡
1. Referal tizimi, sevimli haydovchi, saqlangan karta.
2. Rus tili.
3. Admin rollari, ommaviy amallar, dashboard grafiklari.
4. Haydovchi uchun issiq zonalar, haftalik daromad grafigi.
5. Mini App'ni soddalashtirish (asosiy ilova — Android).

---

**Tavsiya:** 1-bosqichdagi 1–4-bandlardan boshlash kerak. Ularsiz haqiqiy foydalanuvchilarga chiqib bo'lmaydi,
qolganlari esa foydalanuvchilar paydo bo'lgach ularning fikriga qarab tartiblanadi.
