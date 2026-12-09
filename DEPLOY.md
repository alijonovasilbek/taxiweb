# Serverga chiqarish (deploy)

Butun platforma — backend, Mini App, admin, do'kon/sanatoriya kabineti, baza, Redis, OSRM — bitta serverda
Docker orqali ishlaydi. HTTPS'ni Caddy o'zi oladi (Let's Encrypt, bepul).

## 0. Kerak bo'ladi

| Nima | Izoh |
|---|---|
| VPS | Ubuntu 22.04/24.04, **4 GB RAM** (+4 GB swap), 2 vCPU, 60–80 GB SSD. 8 GB RAM — xotirjam variant |
| Domen | masalan `chortoq.uz`; A-yozuvi server IP'siga qaratilgan bo'lsin |
| Kalitlar | Telegram bot tokeni, Yandex Maps kaliti(lari), (keyinroq) Payme/Click |

> **Muhim (O'zbekiston qonuni):** O'zbekiston fuqarolarining shaxsiy ma'lumotlari (telefon, ism, manzil)
> O'zbekiston hududidagi serverlarda saqlanishi talab qilinadi ("Shaxsga doir ma'lumotlar to'g'risida"gi
> qonun, 27¹-modda). Tijorat ishga tushirishda mahalliy VPS tanlash yoki yurist bilan aniqlashtirish tavsiya etiladi.

## 1. Serverni tayyorlash (bir marta)

```bash
# Docker
curl -fsSL https://get.docker.com | sh

# Swap 4 GB (OSRM xaritani birinchi marta tayyorlaganda ko'p xotira oladi)
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

# Faervol: faqat SSH, HTTP, HTTPS
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

> Eslatma: Docker o'zi ochgan portlarni ufw to'smaydi — shuning uchun `docker-compose.prod.yml` da
> baza/Redis/backend portlari umuman tashqariga chiqarilmagan (faqat 80/443).

## 2. Kodni olish

```bash
git clone https://github.com/alijonovasilbek/taxiweb.git /opt/chortoq
cd /opt/chortoq
```

## 3. `.env` (loyiha ildizida)

`.env.example` dan nusxa olib to'ldiring. Server uchun asosiylari:

```ini
DOMAIN=chortoq.uz
POSTGRES_PASSWORD=<openssl rand -hex 24>
DATABASE_URL=postgresql://taxigo:<POSTGRES_PASSWORD>@postgres:5432/taxigo_db
REDIS_URL=redis://redis:6379
OSRM_URL=http://osrm:5000

JWT_SECRET=<openssl rand -hex 64>
ADMIN_JWT_SECRET=<openssl rand -hex 64>

PASSENGER_APP_URL=https://chortoq.uz
DRIVER_APP_URL=https://chortoq.uz/driver/
ADMIN_URL=https://chortoq.uz/admin/
SOCKET_CORS_ORIGIN=https://chortoq.uz

TELEGRAM_BOT_TOKEN=...
ADMIN_TELEGRAM_IDS=...
YANDEX_MAPS_API_KEY=...
YANDEX_GEOCODER_API_KEY=...
DEV_MODE=false

# SMS bilan kirish (Eskiz.uz). Bo'sh qolsa — ilovada SMS tugmasi ko'rinmaydi
SMS_PROVIDER=eskiz
ESKIZ_EMAIL=...
ESKIZ_PASSWORD=...
ESKIZ_FROM=4546
# Eskiz'da shablon sifatida tasdiqlatiladi — matn aynan shu bo'lsin
SMS_LOGIN_TEXT=Chortoq ilovasiga kirish kodi: {code}. Kodni hech kimga bermang.

# Xatolarni kuzatish (ixtiyoriy): sentry.io → loyiha → DSN
SENTRY_DSN=
```

- Sirlarni har safar yangidan yarating (`openssl rand -hex 64`); lokal kompyuterdagi qiymatlarni ko'chirmang.
- `.env` gitga tushmaydi — uni faqat serverda saqlang.

## 4. Ishga tushirish

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose logs -f backend      # "[bot] ... starting polling" va migratsiyalar o'tganini kuting
```

- Backend har ishga tushganda `alembic upgrade head` ni o'zi bajaradi (030 — sanatoriya xonalari ham).
- OSRM birinchi marta O'zbekiston xaritasini yuklab tayyorlaydi — **10–30 daqiqa**, keyin tez.
- Caddy domen IP'ga qaraganini ko'rgach sertifikatni o'zi oladi: `https://chortoq.uz` ochilishi kerak.

Tekshirish: brauzerda `https://DOMEN/` (Mini App), `/admin/`, `/merchant/`; backend holati:

```bash
docker compose exec backend python -c "import urllib.request as u; print(u.urlopen('http://localhost:3000/health').read())"
```

## 5. Telegram bot

- **Bitta token — bitta joyda.** Bot polling rejimida ishlaydi: server ishga tushgach, lokal kompyuterdagi
  backendni shu token bilan **ishlatmang**, aks holda ikkalasi xabarlarni talashadi (`Conflict` xatosi).
  Lokal sinov uchun alohida test bot yarating.
- BotFather → Bot Settings → Menu Button / Mini App URL → `https://DOMEN/`.

## 6. Mobil ilovalar (Android)

1. GitHub → repo → Settings → Secrets and variables → Actions → **Variables** → `API_URL` = `https://DOMEN`
   (oxirida `/` siz).
2. `android-app` ga push (yoki Actions'da Android workflow'ni qo'lda ishga tushiring).
3. Yangi APK'lar `android-dev` relizida paydo bo'ladi — ularni tarqating. Eski APK'lar ngrok manzilga
   ulangan, ular endi ishlamaydi.

## 7. Ma'lumotlarni ko'chirish (ixtiyoriy)

Toza boshlash tavsiya etiladi (sinov foydalanuvchilari/buyurtmalarisiz). Baribir ko'chirish kerak bo'lsa:

```bash
# lokalda:   pg_dump -Fc -h localhost -p 5433 -U taxigo taxigo_db > taxigo.dump
scp taxigo.dump root@SERVER:/opt/chortoq/
docker compose exec -T postgres pg_restore -U taxigo -d taxigo_db --clean --if-exists < taxigo.dump
# yuklangan rasmlar:  backend/uploads/  papkasini ham serverga ko'chiring
```

## 8. Yangilash (har safar kod o'zgarganda)

```bash
cd /opt/chortoq && git pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

## 9. Zaxira nusxa (har kuni)

```bash
mkdir -p /opt/backups
crontab -e
# har kuni 03:00 — baza; 14 kundan eskilari o'chadi
0 3 * * * docker exec taxigo_postgres pg_dump -Fc -U taxigo taxigo_db > /opt/backups/db_$(date +\%F).dump && find /opt/backups -name 'db_*.dump' -mtime +14 -delete
# har yakshanba — yuklangan rasmlar
0 4 * * 0 tar czf /opt/backups/uploads_$(date +\%F).tgz -C /opt/chortoq/backend uploads
```

Zaxiralarni vaqti-vaqti bilan serverdan tashqariga ham ko'chirib turing.

**Hozirgi Oracle serverda (Docker'siz)** — systemd taymer: `chortoq-backup.timer` har kuni 03:00 (Toshkent)
`/opt/chortoq/backup.sh` ni ishga tushiradi → `/opt/chortoq/backups/db-*.dump` va `uploads-*.tgz`, 14 kun saqlanadi.
Qo'lda: `sudo systemctl start chortoq-backup`. Tiklash: `sudo cat db-….dump | sudo -u postgres pg_restore -d <yangi_baza>`.

## 10. Ishga tushirishdan oldingi ro'yxat

- [ ] `DEV_MODE=false` (prod faylida majburan o'chiq)
- [ ] Yangi `JWT_SECRET`, `ADMIN_JWT_SECRET`, `POSTGRES_PASSWORD`
- [ ] Yandex Maps kaliti: tijorat foydalanish shartlari va kunlik limit tekshirilgan
- [ ] `PAYME_IS_TEST=true` — haqiqiy to'lovga o'tishda `false` va haqiqiy kalitlar
- [ ] BotFather'da Mini App URL yangilangan, lokal backend shu token bilan o'chirilgan
- [ ] Android APK'lar yangi `API_URL` bilan qayta yig'ilgan
- [ ] Zaxira cron ishlayapti (`ls /opt/backups` ertasi kuni)
- [ ] Eskiz.uz: akkaunt, shablon tasdiqlangan, `SMS_PROVIDER=eskiz` — kirish ekranida «Telefon raqam (SMS)» tugmasi chiqadi
- [ ] Google Play → «Data safety» → akkauntni o'chirish havolasi: `https://<domen>/api/account-delete`
