# راهنمای جامع استقرار خودمیزبان **MatchMind CS2** روی سرور شخصی (`SELF_HOSTING_GUIDE.md`)

> **دامنهٔ کاربرد:** استقرار ایمن و مرحله‌به‌مرحلهٔ **MatchMind CS2** روی VPS لینوکسی از مقیاس **`۵` کاربر تا `۱۰۰,۰۰۰` کاربر** با پشتیبانی از **`lbzip2`** بومی، کش ناشناس ۲۴ساعتهٔ **`match_hash`**، صف **`Memory` / `Redis`** و گواهی HTTPS خودکار با **Caddy**.  
> **پیش‌نیاز معماری:** تمام فایل‌های زیرساخت در [`/deploy/`](../../deploy/) (`Dockerfile`، `docker-compose.yml`، `Caddyfile`)، الگوی متغیرها در [`/.env.example`](../../.env.example) و چک‌لیست انتشار OAuth در [`/docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./OAUTH_PRODUCTION_GUIDE.md).

---

## ۱. انتخاب و سایزبندی VPS بر اساس تعداد کاربران

| مقیاس کاربر | سخت‌افزار پیشنهادی VPS | حالت صف و نقش‌ها (`env`) | سرویس‌های فعال Compose | توضیح عملیاتی |
| :---: | :--- | :--- | :--- | :--- |
| **`۵ – ۵۰۰` کاربر** | `2 vCPU` · `4 GB RAM` · `40 GB NVMe` (Ubuntu 24.04 LTS) | `APP_ROLE=all`<br>`QUEUE_DRIVER=memory`<br>`ALLOW_NATIVE_BZIP2=true`<br>`DEDUPE_CACHE_TTL_SEC=86400` | `app` + `caddy` (پیش‌فرض) | اقتصادی‌ترین چیدمان تک‌سروری؛ وب‌سرور و پردازشگر دمو در یک کانتینر اجرا می‌شوند و نیاز به Redis نیست. |
| **`۵۰۰ – ۱۰,۰۰۰` کاربر** | `4–8 vCPU` · `8–16 GB RAM` · `80–120 GB NVMe` | `APP_ROLE=web` روی `app`<br>`APP_ROLE=worker` روی `worker`<br>`QUEUE_DRIVER=redis`<br>`REDIS_URL=redis://redis:6379` | `app` + `worker` + `redis` + `caddy` (`--profile scale`) | جداسازی کامل API از پردازش CPU-محور دمو؛ ری‌استارت وب دیگر صف پردازش را متوقف نمی‌کند. |
| **`۱۰,۰۰۰ – ۱۰۰,۰۰۰` کاربر** | `۱–۲` سرور Web (`4 vCPU`) + `۲–۴` سرور Demo Worker (`8–16 vCPU`) + Redis مجزا + Cloudflare CDN | `QUEUE_DRIVER=redis` + `DEDUPE_CACHE_TTL_SEC=86400` + `DEMO_MAX_CONCURRENT_JOBS=4` | خوشهٔ `web`/`worker` + Redis اختصاصی + Caddy/CDN | کش ناشناس `match_hash` (`24h`) از پارس دوبارهٔ مسابقات مشترک ۱۰نفره جلوگیری می‌کند و بار اصلی به سهمیهٔ Firestore/API منتقل می‌شود. |

> **نکتهٔ مهم فایل‌های دمو و فضای دیسک:** فایل‌های خام `.dem` / `.dem.bz2` بلافاصله پس از استخراج پاک می‌شوند (`runner.js`)، اما در اوج ترافیک هم‌زمان هر جاب تا `~700 MB` فضای موقت داخل `/tmp/cs2-demo-jobs` نیاز دارد؛ همچنین کش ناشناس `/tmp/cs2-match-dedupe` به‌صورت پیش‌فرض به **`180 MB`** (`24` مسابقه) محدود شده است.

---

## ۲. آماده‌سازی سیستم‌عامل، فایروال و نصب Docker

1. **به‌روزرسانی سیستم‌عامل و نصب ابزارهای پایه (Ubuntu 24.04 / Debian 12):**
   ```bash
   sudo apt-get update && sudo apt-get upgrade -y
   sudo apt-get install -y ca-certificates curl git ufw openssl
   ```
2. **تنظیم فایروال `UFW` (بستن کامل پورت‌های داخلی):**
   فقط SSH (`22`) و HTTP/HTTPS (`80`/`443`) باید باز باشند؛ پورت‌های **`3000`** و **`6379`** هرگز نباید روی شبکهٔ عمومی باز شوند:
   ```bash
   sudo ufw default deny incoming
   sudo ufw default allow outgoing
   sudo ufw allow OpenSSH
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw allow 443/udp   # HTTP/3 برای Caddy
   sudo ufw enable
   sudo ufw status
   ```
3. **نصب رسمی Docker Engine و Docker Compose v2:**
   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker "$USER"
   newgrp docker
   docker version && docker compose version
   ```

---

## ۳. تنظیم دامنه، HTTPS خودکار (`Caddy`) و دامنه‌های مجاز گوگل

1. **ثبت رکورد DNS:** در پنل دامنهٔ خود (یا Cloudflare با DNS Only در مرحلهٔ صدور اولیه)، یک رکورد `A` (و در صورت داشتن IPv6 یک رکورد `AAAA`) برای دامنهٔ اصلی (مثلاً `matchmind.example.com`) به IP سرور اضافه کنید و از انتشار آن مطمئن شوید:
   ```bash
   dig +short A matchmind.example.com
   ```
2. **نحوهٔ کار `/deploy/Caddyfile`:**
   - مقدار متغیر `MATCHMIND_DOMAIN` را روی دامنهٔ واقعی تنظیم کنید (`Caddy` به‌طور خودکار گواهی TLS رایگان از Let's Encrypt دریافت و تمدید می‌کند).
   - سقف بدنهٔ آپلود روی **`620MB`** تنظیم شده است تا آپلود تکه‌ای دموهای تا `600 MB` با خطای `413` مواجه نشود.
   - تایم‌اوت خواندن (`60m`) و هدر پاسخ (`30m`) همراه `flush_interval -1` برقرار است تا استریم لحظه‌ای آپلود Drive (`NDJSON`) بدون بافر شدن به مرورگر برسد.
   - هدر `Cross-Origin-Opener-Policy: "same-origin-allow-popups"` برای کارکرد بی‌نقص پنجرهٔ پاپ‌آپ **Google Sign-In** و **Google Drive OAuth** لحاظ شده است.
3. **ثبت دامنه در Firebase و Google Cloud Console (الزامی پیش از ورود کاربران):**
   - در **Firebase Console ← Authentication ← Settings ← Authorized domains** دامنهٔ `matchmind.example.com` را اضافه کنید.
   - در **Google Cloud Console ← APIs & Services ← Credentials** در تنظیمات OAuth 2.0 Client (`Authorized JavaScript origins` و در صورت نیاز `Authorized redirect URIs`) نشانی `https://matchmind.example.com` را ثبت کنید (جزئیات کامل در [`OAUTH_PRODUCTION_GUIDE.md`](./OAUTH_PRODUCTION_GUIDE.md)).

---

## ۴. پیکربندی ایمن فایل `.env` (اصل صفر راز در Git/کانتینر)

1. **دریافت کد و ساخت `.env` خصوصی با مجوز محدود:**
   ```bash
   git clone <REPO_URL> matchmind-cs2
   cd matchmind-cs2
   cp .env.example .env
   chmod 600 .env
   ```
2. **تولید کلیدهای رمزنگاری و نشست روی سرور (هرگز مقادیر نمونه را تکرار نکنید):**
   ```bash
   openssl rand -hex 32   # برای SESSION_SECRET
   openssl rand -hex 32   # برای BYOK_ENCRYPTION_SECRET
   openssl rand -hex 32   # برای USER_VAULT_SECRET
   ```
3. **پرکردن متغیرهای ضروری در `.env`:**
   - **زیرساخت خودمیزبان:**
     - `MATCHMIND_DOMAIN=matchmind.example.com`
     - `APP_URL=https://matchmind.example.com`
     - `PORT=3000`
     - `APP_BIND_PORT=3000` *(فقط روی `127.0.0.1` میزبان بایند می‌شود)*
     - `APP_ROLE=all` *(برای تک‌سرور؛ در حالت `--profile scale` مقدار `web` بدهید)*
     - `QUEUE_DRIVER=memory` *(یا `redis` در حالت مقیاس‌دهی)*
     - `REDIS_URL=` *(در حالت `scale` با کانتینر محلی: `redis://redis:6379`)*
     - `ALLOW_NATIVE_BZIP2=true`
     - `DEDUPE_CACHE_TTL_SEC=86400` *(کش ناشناس ۲۴ساعته؛ برای غیرفعال‌سازی مقدار `0` بگذارید)*
   - **امنیت، احراز هویت و APIها:**
     - `SESSION_SECRET`, `BYOK_ENCRYPTION_SECRET`, `USER_VAULT_SECRET` *(کلیدهای تصادفی بالا)*
     - `ADMIN_PIN` *(پین قدرتمند برای پنل ادمین کلاب — هرگز از مقدار پیش‌فرض ضعیف استفاده نکنید)*
     - `FIREBASE_API_KEY`, `FIRESTORE_DATABASE_ID`
     - `GEMINI_API_KEY`, `STEAM_WEB_API_KEY`, `FACEIT_API_KEY`
     - `GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SPREADSHEET_ID`, `GOOGLE_DRIVE_FOLDER_ID`, `GOOGLE_DRIVE_DEMO_FOLDER_ID`
   - **یادآوری امنیتی:** فایل `/.dockerignore` به‌طور خودکار `.env` و `.data/` را از کانتینر بیلد حذف می‌کند تا هیچ رازی داخل Image کپی نشود.

---

## ۵. اجرای استقرار و راستی‌آزمایی سلامت (`GET /api/health`)

### حالت الف: استقرار تک‌نود استاندارد (`5 – 500` کاربر)
```bash
docker compose -f deploy/docker-compose.yml up -d --build
```

### حالت ب: استقرار مقیاس‌پذیر با `Worker` و `Redis` (`500 – 100,000` کاربر)
در `.env` مقادیر `APP_ROLE=web`، `QUEUE_DRIVER=redis` و `REDIS_URL=redis://redis:6379` را ثبت کرده و اجرا کنید:
```bash
docker compose -f deploy/docker-compose.yml --profile scale up -d --build
```

### راستی‌آزمایی پس از بالا آمدن سرویس‌ها
```bash
docker compose -f deploy/docker-compose.yml ps
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS https://matchmind.example.com/api/health
```
خروجی باید شامل موارد زیر باشد و **هیچ کلید، توکن یا رمز عبوری نمایش ندهد**:
- `"ok": true` و `"status": "healthy"`
- `"decompression": { "allowNativeBzip2": true, "preferredEngine": "lbzip2", "nativeTools": ["lbzip2", "bzip2"] }`
- `"dedupe": { "enabled": true, "ttlSec": 86400, ... }`
- `"queue": { "driver": "...", "appRole": "...", "workerEnabled": true|false, ... }`

---

## ۶. بکاپ و بازیابی داده‌ها (Backup & Restore)

| بخش داده | محل ذخیره | نیاز به بکاپ VPS؟ | توضیح |
| :--- | :--- | :---: | :--- |
| اطلاعات حساب کاربران، اهداف، To-Do و Vaultهای رمزنگاری‌شده | Cloud Firestore | ❌ (سرویس ابری) | توصیه: فعال‌سازی بکاپ دوره‌ای GCP/Firestore در کنسول ابری |
| آرشیو دموها، `lineups.json` و `strats.json` کاربران | Google Drive شخصی کاربر (`CS2 Data`) | ❌ (متعلق به کاربر) | سرور نسخهٔ دائمی نگه نمی‌دارد |
| داده‌های کلاب ۵v۵ و تاریخچه | Google Sheets / Drive ادمین | ❌ (ابری) | قابل export دوره‌ای از Google Sheets |
| وضعیت محلی fallback، فایل‌های quota/vault و گواهی TLS | ولوم‌های `matchmind_data` و `caddy_data` + فایل `.env` | ✅ **بله (حیاتی)** | بدون `.env` و کلیدهای Vault رمزگشایی داده‌های محلی ممکن نیست |
| صف موقت و کش ۲۴ساعتهٔ دمو | `matchmind_jobs` و `matchmind_dedupe` | ❌ (موقت) | در صورت پاک شدن، به‌طور خودکار بازسازی می‌شوند |

### گرفتن بکاپ امن از ولوم `matchmind_data` و `.env` رمزنگاری‌شده
```bash
mkdir -p ~/backups/matchmind
STAMP=$(date -u +%Y%m%d-%H%M%S)

# ۱. بکاپ رمزنگاری‌شده از .env (با رمز عبور آفلاین امن)
tar czf - .env deploy/docker-compose.yml deploy/Caddyfile \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -out ~/backups/matchmind/config-${STAMP}.tar.gz.enc

# ۲. بکاپ ولوم دادهٔ سرور (.data)
docker run --rm \
  -v matchmind-cs2_matchmind_data:/src:ro \
  -v ~/backups/matchmind:/backup \
  alpine:3.20 tar czf "/backup/data-${STAMP}.tar.gz" -C /src .
```
> **بازیابی (`Restore`):** پس از بازگرداندن `.env`، پیش از `docker compose up -d` دستور زیر را اجرا کنید:
> ```bash
> docker run --rm -v matchmind-cs2_matchmind_data:/dst -v ~/backups/matchmind:/backup alpine:3.20 \
>   sh -c "rm -rf /dst/* && tar xzf /backup/data-<STAMP>.tar.gz -C /dst"
> ```

---

## ۷. مانیتورینگ و نگهداری روزمره

1. **بررسی لحظه‌ای وضعیت کانتینرها و مصرف منابع:**
   ```bash
   docker compose -f deploy/docker-compose.yml ps
   docker stats --no-stream
   ```
2. **مشاهدهٔ لاگ‌های ساختاریافتهٔ Caddy و برنامه:**
   ```bash
   docker compose -f deploy/docker-compose.yml logs --tail=150 -f app caddy
   ```
3. **پایش سلامت خودکار بیرون از سرور (Uptime Monitor):**
   - هر سرویس پایش (مثل UptimeRobot / BetterStack / Cron) را به **`GET https://matchmind.example.com/api/health`** وصل کنید و شرط `HTTP 200` + وجود `"ok":true` بگذارید (این مسیر با `Cache-Control: no-store` و سقف `120 req/min` پاسخ می‌دهد).
   - شاخص‌های مهم برای تصمیم ارتقای سرور: اگر `queue.queued` پیوسته نزدیک `queue.maxQueued` ماند یا `df -h` بیش از `80%` شد، حالت `--profile scale` با `worker` دوم را فعال کنید.

---

## ۸. به‌روزرسانی بدون قطعی محسوس (Minimal-Downtime Update & Rollback)

برای آنکه زمان ساخت Image جدید (`npm install` و کپی لایه‌ها) هیچ قطعی روی سایت ایجاد نکند، **ابتدا بیلد را انجام دهید و سپس جایگزینی کانتینر را بزنید**:

```bash
cd ~/matchmind-cs2
git fetch --all --tags
git checkout <TARGET_BRANCH_OR_TAG>   # مثلاً main یا تگ نسخه

# ۱. بیلد نسخهٔ جدید در پس‌زمینه بدون متوقف کردن سرویس فعال فعلی
docker compose -f deploy/docker-compose.yml build --pull

# ۲. جایگزینی سریع فقط سرویس‌های تغییریافته (معمولاً ۲ تا ۵ ثانیه)
docker compose -f deploy/docker-compose.yml up -d --remove-orphans

# ۳. انتظار برای عبور HEALTHCHECK جدید و پاک‌سازی Imageهای قدیمی
docker compose -f deploy/docker-compose.yml ps
curl -fsS https://matchmind.example.com/api/health
docker image prune -f
```

> **بازگشت فوری (`Rollback`) در صورت خطا:**
> ```bash
> git checkout <PREVIOUS_WORKING_COMMIT_OR_TAG>
> docker compose -f deploy/docker-compose.yml up -d --build
> ```
