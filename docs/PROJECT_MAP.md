# نقشهٔ جامع معماری پروژهٔ `MatchMind CS2` (`PROJECT_MAP.md`)

> **وضعیت سند:** 🟢 فعال — همگام با ساختار نهایی نسخهٔ `v4.0` (**`۵۶ / ۵۶ ✅`**)  
> **زبان محصول:** دوزبانه (`fa` راست‌به‌چپ / `en` چپ‌به‌راست)  
> **سرویس‌ورکر فعال:** `cs2-lobby-pwa-v84` (`/public/sw.js` — `79` مسیر در `CORE_ASSETS`، پوشش ۱۰۰٪ `/public/js/`)  
> **مستندات مکمل:** [`/docs/DOCS_INDEX.md`](./DOCS_INDEX.md) · [`/STATUS.md`](../STATUS.md) · [`/docs/V4_ANALYTICS_AND_REPLAY_SPEC.md`](./V4_ANALYTICS_AND_REPLAY_SPEC.md) · [`/docs/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md`](./V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md) · [`/docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./guides/OAUTH_PRODUCTION_GUIDE.md) · [`/docs/guides/I18N_CONTRIBUTING.md`](./guides/I18N_CONTRIBUTING.md)

---

## ۱. اهداف محصول و دو فضای کاملاً ایزوله

**MatchMind CS2** یک پلتفرم حرفه‌ای تحلیل دمو (`.dem` / `.dem.bz2`) و مربی‌گری هوشمند **Counter-Strike 2** است که به‌صورت آگاهانه دو فضای کاملاً جداگانه را بدون نشت داده بین آن‌ها ارائه می‌دهد:

| فضا | مخاطب و احراز هویت | محل نگهداری داده‌ها | اصول جداسازی و محدودیت‌ها |
| :--- | :--- | :--- | :--- |
| **۱. فضای تحلیل فردی (`Personal Demo Analytics` / `solo_pro`)** | هر بازیکن CS2 از طریق **Google Sign-In** (شناسهٔ `fb_*` / `public_user`) | **Cloud Firestore** (`/users/{uid}`، `goals`، `matches`، `vault/gemini`، `vault/sync`) + پوشهٔ شخصی **`CS2 Data`** در **Google Drive** خود کاربر (دموها، `lineups.json` و `strats.json` با `drive.file` و توکن صرفاً در RAM) | هیچ دسترسی به داده‌ها یا کپی کلاب ۵v۵ ندارد؛ `POST /api/lobby` با قفل `allowPublicUser: false` برای کاربران عمومی بسته است و کانتکست مربی هوشمند و ماتریس هم‌تیمی‌های مکرر در حالت `solo_pro` کاملاً از اصطلاحات کلاب ۵v۵ پاکسازی می‌شوند. |
| **۲. کلاب دوستانهٔ ۵v۵ (`5v5 Community Club Showcase`)** | اعضای دعوت‌شده/تأییدشدهٔ کلاب (شناسهٔ تیم‌ها: بهاره و فرتنگ) و مدیران سیستم | **Google Sheets / Drive** تحت مدیریت ادمین (سرویس `sheets-store` با لینک دعوت `CS2L-` و تختهٔ تاکتیک ایزولهٔ کلاب) | صرفاً توسط اعضای رسمی (`isLobbyMember`) و ادمین قابل نوشتن است؛ نمای عمومی فقط به‌شکل ویترین خواندنی/نمایشی ارائه می‌شود و توکن یا اطلاعات شخصی کاربران عمومی هرگز وارد آن نمی‌شود. |

### اصول غیرقابل‌مذاکرهٔ معماری
- **Zero Secrets in Browser:** هیچ کلید سرور (`STEAM_WEB_API_KEY`, `FACEIT_API_KEY`)، کلید BYOK، کد `steamAuthCode` یا توکن Drive در `localStorage` یا `sessionStorage` ذخیره نمی‌شود.
- **RAM-Only Google Drive Token:** توکن دسترسی `drive.file` صرفاً در حافظهٔ رم مرورگر نگه داشته می‌شود (`45s` بافر انقضا، تمدید خودکار پس‌زمینه، پاکسازی کامل در خروج و لغو پاسخ اگر کاربر حین تمدید عوض شود).
- **Zero-Hallucination & `null`-Safe Coaching:** مربی هوشمند، بنچمارک رنک و متریک‌های `v4.0` در صورت نبود دادهٔ کافی یا دموهای قدیمی (۰ مسابقه، `<15` شلیک یا نبود `deep.json`) هرگز با `0` پر نمی‌شوند و صادقانه مقدار `null`/کمبود نمونه را اعلام می‌کنند.
- **Strict Tenant Isolation:** رمزنگاری کلیدهای BYOK (`vault/gemini`) و کد همگام‌سازی استیم (`vault/sync`) با `AES-256-GCM + AAD` مقید به `uid` کاربر است؛ قوانین `firestore.rules` از الگوی Master Deny تبعیت می‌کنند.

---

## ۲. دیاگرام متنی جریان داده‌ها (Architecture & Data Flow)

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        مرورگر کاربر (Browser / PWA)                        │
│  landing.html · sample.html · app.html (SPA) · admin.html · feature/legal  │
│  - Firebase Web SDK (Google Sign-In / email_verified)                      │
│  - Google Identity Services (GIS) -> drive.file token [RAM ONLY]           │
│  - i18n (fa RTL / en LTR · 2,790 keys) + SW (cs2-lobby-pwa-v84)            │
│  - Radar & 2D Replay Engine (/public/radar-map.js — IIFE/UMD)              │
│  - Lineups, Strat Board, Hitbox SVG, Trend Chart, To-Do, Match Health      │
└───────────────┬───────────────────────────────────┬────────────────────────┘
                │ ID Token / HttpOnly Session       │ Direct Drive API
                │ JSON / SSE / Multipart Upload     │ (Bearer RAM Token)
                ▼                                   ▼
┌───────────────────────────────────┐   ┌────────────────────────────────────┐
│  سرور Express (server.js — 98 خط)  │   │  Google Drive شخصی کاربر            │
│  ├─ Security Headers & Global RL  │   │  پوشه: "CS2 Data"                  │
│  ├─ Auth Guards (requirePlayer /  │   │  ├─ ایندکس مسابقات و امتیاز        │
│  │   requireAdminOrPlayer)        │   │  ├─ خروجی JSON دموها (overview/deep)│
│  ├─ SSR & SEO (/server/seo/*)     │   │  └─ lineups.json · strats.json     │
│  └─ 10 Route Modules (/api/*)     │   └────────────────────────────────────┘
└───────┬─────────────┬─────────────┼──────────┬─────────────────┬───────────┘
        │             │             │          │                 │
        ▼             ▼             ▼          ▼                 ▼
┌──────────────┐ ┌──────────────┐ ┌────────┐ ┌──────────────┐ ┌──────────────┐
│ Cloud        │ │ Demo & Sync  │ │ Quota  │ │ Gemini AI    │ │ Google       │
│ Firestore    │ │ Pipeline     │ │ & BYOK │ │ API          │ │ Sheets/Drive │
│ (rules v2)   │ │ Node/Python  │ │ Engine │ │ (SSE + JSON) │ │ (کلاب ۵v۵)   │
├──────────────┤ ├──────────────┤ ├────────┤ ├──────────────┤ ├──────────────┤
│ /users/{uid} │ │ Magic Bytes  │ │ UTC    │ │ Key priority:│ │ tabs, roster │
│ /goals/*     │ │ & BZ2 Bomb   │ │ daily  │ │ 1) User BYOK │ │ teams, veto  │
│ /matches/*   │ │ Guards +     │ │ buckets│ │    (AES-GCM  │ │ matches,     │
│ /system/*    │ │ SSRF-safe    │ │ Refund │ │    + AAD)    │ │ medals,      │
│  (membership,│ │ Steam/FACEIT │ │ on err │ │ 2) Site Key  │ │ strats,      │
│   quota)     │ │ Auto-Sync    │ │        │ │    (quota)   │ │ invites      │
│ /vault/gemini│ │ node_pipeline│ │        │ │              │ │ (CS2L-)      │
│ /vault/sync  │ │ Aim/Mistakes │ │        │ │ Zero-Leak    │ │ Isolated     │
│ /admins/{uid}│ │ 2D Replay    │ │        │ │ err handler  │ │ from public  │
└──────────────┘ └──────────────┘ └────────┘ └──────────────┘ └──────────────┘
```

### خلاصهٔ ۶ مسیر اصلی داده
1. **ورود و نشست (`Auth -> Session`):** کاربر با Google Sign-In در Firebase احراز هویت می‌شود ← توکن به `POST /api/auth/google` ارسال می‌شود ← نشست `HttpOnly` ایجاد و در هر درخواست از طریق `server/middleware/auth.js` بررسی می‌شود.
2. **پروفایل، اهداف و صندوق‌های رمزنگاری‌شده (`Firestore`):** اسناد `/users/{uid}`، `/users/{uid}/goals/{goalId}`، `/users/{uid}/matches/{matchId}`، `/vault/gemini` و `/vault/sync` تحت قوانین `firestore.rules` (الگوی Master Deny) نگهداری می‌شوند؛ `/system/membership` و `/system/quota` صرفاً توسط سرور/ادمین قابل نوشتن هستند.
3. **آرشیو دموها، لاین‌آپ و استراتژی شخصی (`Google Drive`):** فایل‌های JSON دمو، ایندکس مسابقات، `lineups.json` و `strats.json` شخصی توسط `public/js/core/drive/` (زیرماژول‌های `drive-auth.js`، `drive-fs.js`، `drive-index.js`) مستقیماً در پوشهٔ `CS2 Data` گوگل درایو کاربر خوانده/نوشته می‌شوند.
4. **استخراج و تحلیل دمو + Auto-Sync (`Demo Pipeline & Sync`):** فایل `.dem`/`.dem.bz2` (آپلود قطعه‌ای، لینک URL یا دریافت خودکار از Steam Share Code / FACEIT Open API v4) از گاردهای ضد-SSRF، `demo-security.js` (Magic Header و ضدبمب BZ2) و صف محدود FIFO (`demo-queue.js`) عبور کرده و توسط `node_pipeline.mjs` به JSONهای `overview` و `deep` (شامل مکانیک ایم، Hitbox، مدت فلش، ۸ دسته اشتباه راندی و اسنپ‌شات‌های Replay) تبدیل می‌شود.
5. **سهمیهٔ روزانه، BYOK و Steam Bans (`Quota/BYOK/Steam`):** درخواست‌های هوش مصنوعی (`ai.routes.js`) ابتدا کلید رمزنگاری‌شدهٔ BYOK کاربر (`vault/gemini`) را بررسی می‌کنند وگرنه از سهمیهٔ روزانهٔ UTC (`quota.js` با `refund` در خطا) بهره می‌برند. بررسی بن بازیکنان (`POST /api/steam/player-bans`) به‌صورت دسته‌ای (`<=100`) و با کش ۱۲ ساعته سمت سرور انجام می‌شود.
6. **کلاب دوستانهٔ ۵v۵ (`Google Sheets`):** تمام داده‌های تیم‌های بهاره/فرتنگ، درفت، وتو، استراتژی‌های کلاب، مدال‌ها و لینک‌های دعوت `CS2L-` از طریق `server/services/sheets-store/` مدیریت می‌شوند و در فضای کاملاً ایزولهٔ کلاب نمایش داده می‌شوند.

---

## ۳. درخت واقعی پوشه‌ها و فایل‌های پروژه (`v4.0` — نهایی `۵۶ / ۵۶ ✅`)

*(خارج از پوشه‌های سیستمی/تولیدی `node_modules/`، `.git/`، `dist/`، `.aistudio/`، `.venv/`، `demo-extractor/vendor/` و `demo-extractor/tests/fixtures/raw/`.)*

```text
/
├── AGENTS.md                              # نقطهٔ ورود هوش مصنوعی، خطوط قرمز و گیت تأیید
├── README.md                              # معرفی کوتاه دوزبانه، دستورات اجرا و لینک مستندات
├── STATUS.md                              # نقشهٔ راه v4.0 تکمیل‌شده (۵۶ / ۵۶ ✅)
├── package.json · bun.lock                # وابستگی‌ها و اسکریپت‌های dev / build / lint / i18n:check / demos:fetch
├── eslint.config.mjs                      # تنظیمات ESLint (از جمله firestore.rules)
├── .env.example                           # الگوی متغیرهای محیطی (شامل STEAM_WEB_API_KEY و FACEIT_API_KEY بدون راز)
├── metadata.json · favicon.ico            # متادیتای برنامه و آیکون ریشه
├── firebase-applet-config.json            # تنظیمات کلاینت پروژهٔ Firebase
├── firebase-blueprint.json                # طرحوارهٔ مرجع Firestore
├── firestore.rules                        # قوانین امنیتی Firestore v2 (۶۵۴ خط — شامل /vault/sync)
├── firestore.rules.test.ts                # تست قوانین امنیتی Firestore (۱۰ تست موفق)
├── server.js                              # نقطهٔ ورود نازک Express (۹۸ خط)
│
├── scripts/
│   ├── check-syntax.mjs                   # بررسی سینتکس تمام فایل‌های JS پروژه (۱۱۳ فایل)
│   ├── fetch-test-demos.mjs               # دریافت دموهای خام تست از GitHub Release به fixtures/raw
│   └── validate-i18n.mjs                  # ممیزی تطابق دوزبانه fa/en (کلاینت، HTML، سرور)
│
├── docs/
│   ├── DOCS_INDEX.md                      # فهرست جامع مستندات و قوانین نگهداری
│   ├── PROJECT_MAP.md                     # همین سند
│   ├── CODING_CONVENTIONS.md              # استانداردهای کدنویسی و ۳ دستورالعمل گام‌به‌گام
│   ├── V4_ANALYTICS_AND_REPLAY_SPEC.md    # مشخصات فنی فازهای ۱ تا ۳ (ایم، اشتباهات، Replay)
│   ├── V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md # مشخصات فنی فازهای ۴ تا ۶ (لاین‌آپ، Auto-Sync، بن، هم‌تیمی)
│   ├── guides/                            # راهنماهای عملیاتی فعال
│   │   ├── I18N_CONTRIBUTING.md
│   │   └── OAUTH_PRODUCTION_GUIDE.md
│   └── archive/                           # مستندات تاریخی نسخهٔ v2.0 (بایگانی)
│       ├── BACKEND_MODULE_MAP.md
│       ├── DESIGN_SYSTEM_AND_LAYOUT.md
│       ├── DRIVE_MIGRATION_PLAN.md
│       ├── LANDING_COPY_AND_SEO.md
│       └── VISUAL_ASSET_SPEC.md
│
├── server/
│   ├── config/
│   │   ├── env.js                         # خواندن متغیرهای محیطی سرور
│   │   ├── firebase-config.js             # پیکربندی Firebase سمت سرور
│   │   ├── maps.js                        # نرمال‌سازی یکپارچه اسلاگ/نام مپ (۴۶ خط)
│   │   └── rank-benchmarks.js             # جداول مرجع بنچمارک رنک، نقش و ۴ متریک ایم
│   ├── locales/
│   │   └── registry.js                    # کلیدهای ترجمه سمت سرور (۱۵۷ کلید fa/en — ۵۶۸ خط)
│   ├── middleware/
│   │   ├── auth.js                        # گاردهای احراز هویت و تفکیک نقش (۵۷۱ خط)
│   │   ├── rate-limit.js                  # محدودکننده نرخ درخواست IP/کاربر (۱۴۱ خط)
│   │   └── security-headers.js            # هدرهای امنیتی، ۴۰۴ و مدیریت خطای مرکزی (۴۴ خط)
│   ├── routes/                            # ۱۰ ماژول مسیر Express
│   │   ├── pages.routes.js                # صفحات SSR/HTML، ریدایرکت ۳۰۱ و PWA (۲۰۳ خط)
│   │   ├── public.routes.js               # مسیرهای عمومی، نمونه دمو، Steam و داده کلاب (۲۴۲ خط)
│   │   ├── auth.routes.js                 # ورود گوگل/پلیر، سشن، خروج و تغییر رمز (۲۵۹ خط)
│   │   ├── quota-byok.routes.js           # وضعیت سهمیهٔ UTC و مدیریت کلید BYOK (۲۰۰ خط)
│   │   ├── vault.routes.js                # خواندن/ذخیرهٔ vault رمزنگاری‌شده و حذف حساب (۱۰۶ خط)
│   │   ├── sync.routes.js                 # 🆕 مسیرهای Auto-Sync استیم و FACEIT (۲۵۷ خط)
│   │   ├── lobby.routes.js                # عملیات کلاب ۵v۵، تخته تاکتیک کلاب و مشاورهٔ درفت (۶۸۶ خط)
│   │   ├── demo.routes.js                 # آپلود قطعه‌ای، لینک URL، استخراج و کش دمو (۱٬۱۳۸ خط)
│   │   ├── personal.routes.js             # ریکپ، بنچمارک، مپ‌ادوایس، اهداف و پروفایل (۹۳۶ خط)
│   │   └── ai.routes.js                   # تحلیل هوشمند بازیکن و چت SSE مربی (۱٬۸۷۴ خط)
│   ├── seo/
│   │   ├── meta.js · schemas.js · sitemap.js · ssr-pages.js
│   │   └── landing-slots.js · feature-slots.js · legal-slots.js · sample-slots.js
│   └── services/
│       ├── auto-sync.js                   # 🆕 هماهنگ‌کنندهٔ صف Auto-Sync استیم/FACEIT (۱٬۰۵۶ خط)
│       ├── byok.js                        # رمزنگاری AES-256-GCM + AAD، ماسک و خطایابی (۴۹۹ خط)
│       ├── demo-queue.js                  # صف محدود FIFO دموها (۱۲۱ خط)
│       ├── demo-security.js               # بررسی Magic Header و ضدبمب BZ2 (۳۷۳ خط)
│       ├── faceit.js                      # 🆕 کلاینت SSRF-safe برای FACEIT Open API v4 (۱٬۱۳۹ خط)
│       ├── gemini.js                      # کلاینت Gemini با اولویت BYOK/Site Key (۱۰۶ خط)
│       ├── map-advice.js                  # تحلیل شخصی مپ و پیشنهاد Pick/Ban (۱٬۰۳۹ خط)
│       ├── quota.js                       # موتور سهمیهٔ روزانه UTC و refund (۲۹۱ خط)
│       ├── rank-engine.js                 # ۹ متریک اصلی + ۴ متریک ایم بنچمارک رنک (۶۳۴ خط)
│       ├── steam.js                       # حل‌وفصل SteamID64، پروفایل و GetPlayerBans کش‌شده (۹۲۸ خط)
│       ├── steam-sync.js                  # 🆕 دیکدر Base57 Share Code و دانلودر دمو Valve (۱٬۱۵۲ خط)
│       ├── sync-vault.js                  # 🆕 رمزنگاری AES-256-GCM + AAD در /vault/sync (۶۰۲ خط)
│       ├── user-vault.js                  # ذخیرهٔ ایمن پروفایل/کلیدهای کاربر (۶۲۸ خط)
│       ├── ai-context.js                  # ♻️ Barrel نازک (۲۳ خط)
│       ├── ai-context/
│       │   ├── calibration-policy.js      # کالیبراسیون، radarFocus و سیاست پاسخ (۵۱۵ خط)
│       │   ├── trends-comparison.js       # روند چندمسابقه‌ای و مقایسهٔ دوگانه (۷۴۰ خط)
│       │   └── chat-context.js            # کانتکست چت‌بات، solo_pro و فیلتر نام‌های کلاب (۱٬۴۴۱ خط)
│       ├── demo-insights.js               # ♻️ Barrel نازک (۶۳ خط)
│       ├── demo-insights/
│       │   ├── normalizers.js             # نرمال‌سازی اسلاگ، lookup، تیم و v4 aim/hitgroup (۷۷۵ خط)
│       │   ├── queries.js                 # پرس‌وجوهای dossier و آرشیو خام (۹۳۳ خط)
│       │   ├── coaching.js                # سیگنال مربی‌گری، اشتباهات و radarHotspots (۱٬۸۶۰ خط)
│       │   └── recaps.js                  # ریکپ شخصی، گزارش فوری و تجمیع ایم (۱٬۵۹۹ خط)
│       ├── demo-pipeline.js               # ♻️ Barrel نازک (۳۴ خط)
│       ├── demo-pipeline/
│       │   ├── job-store.js               # مدیریت jobs، TTL و cleanup (۲۹۶ خط)
│       │   ├── preview-builder.js         # تطبیق بازیکن و ساخت preview (۶۰۱ خط)
│       │   ├── runner.js                  # اجرای Node/Python و دانلود URL (۸۳۱ خط)
│       │   └── drive-archiver.js          # آپلود و ثبت آرشیو در Drive (۵۲۲ خط)
│       ├── sheets-store.js                # ♻️ Barrel نازک (۴۶ خط)
│       └── sheets-store/
│           ├── constants.js               # ثابت‌های تب/هدر/تیم/مپ (۱۵۱ خط)
│           ├── medals-goals.js            # مدال‌ها، اهداف و خلاصهٔ فردی (۶۳۹ خط)
│           ├── invites.js                 # لینک دعوت CS2L- و امنیت اکانت (۱۴۱ خط)
│           ├── memory-store.js            # مخزن حافظهٔ موقت و localDemoFiles (۸۵۹ خط)
│           └── google-api.js              # ارتباط HTTP با Sheets/Drive (۲٬۳۵۵ خط)
│
├── public/
│   ├── landing.html · app.html · admin.html · sample.html
│   ├── feature-page.html · about.html · privacy.html
│   ├── manifest.webmanifest · robots.txt · sw.js (v84) · favicon.ico
│   ├── apple-touch-icon.png · pwa-192x192.png · pwa-512x512.png · pwa-maskable-512x512.png
│   ├── firebase-client.js                 # مقداردهی Firebase کلاینت
│   ├── personal-map-advice.js             # منطق کلاینت Pick/Ban مپ‌های شخصی
│   ├── radar-map.js                       # موتور رادار ۲بعدی و 2D Replay ۶۰fps (۵٬۱۸۷ خط — IIFE یکپارچه)
│   ├── sample/mirage-sample.json          # دمو نمونهٔ تعاملی صفحهٔ /sample
│   ├── data/lineups/                      # 🆕 بانک لاین‌آپ دوزبانه (index.json + ۹ مپ رقابتی)
│   ├── i18n/
│   │   ├── i18n.js                        # موتور ترجمه دوزبانه (۶٬۱۹۷ خط — ۲٬۷۹۰ کلید در ۴۷ namespace)
│   │   └── locales/template.js            # الگوی افزودن زبان جدید
│   ├── css/
│   │   ├── tokens.css · base.css · shell.css · landing.css · tour.css
│   │   └── pages/ (admin, coach, dashboard, legal, lineups, lobby, maps, matches, sample, settings, upload).css
│   ├── assets/
│   │   ├── entry-personal-banner.webp · personal-empty.webp
│   │   ├── aistudio/                      # لوگوهای بهاره/فرتنگ، ۱۱ مدال PNG، تصویر cache و فیکسچر Nuke JSON
│   │   ├── maps/                          # ۱۰ تصویر مپ (.webp شامل cache)
│   │   ├── radars/                        # preview/ (۱۲)، svg/ (۶)، hd/ (۶)
│   │   └── seo/                           # ۹ تصویر بهینه‌سازی‌شدهٔ لندینگ و OpenGraph
│   └── js/
│       ├── landing.js                     # تعاملات صفحهٔ فرود
│       ├── admin/admin-app.js             # منطق پنل ادمین
│       ├── core/
│       │   ├── api.js · auth.js · router.js · state.js · ui.js
│       │   ├── maps-meta.js               # helper مشترک مپ‌های فرانت‌اند (۸۹ خط)
│       │   ├── drive.js                   # ♻️ Barrel نازک (۲۸ خط)
│       │   └── drive/
│       │       ├── drive-auth.js          # توکن RAM و تمدید پس‌زمینه (۷۷۵ خط)
│       │       ├── drive-fs.js            # پوشه CS2 Data، Picker و عملیات فایل (۸۹۱ خط)
│       │       └── drive-index.js         # ایندکس مسابقات، lineups.json و strats.json شخصی (۱٬۹۰۸ خط)
│       ├── components/                    # ۱۳ کامپوننت مشترک
│       │   └── auto-sync-bar.js · chat-widget.js · date-picker.js · goal-card.js · header.js · hitbox-svg.js · lobby-health-card.js · onboarding-modal.js · quota-bar.js · strat-board.js · todo-card.js · trend-chart.js · workspace-tour.js
│       ├── lobby/                         # ۹ ماژول کلاب ۵v۵ (ایزوله)
│       │   └── balancer.js · banner.js · draft.js · matches.js · medals.js · players.js · series.js · strats.js · teams.js
│       └── pages/
│           ├── coach.js (۱٬۶۴۳ خط) · dashboard.js (۱٬۱۴۷ خط) · legal.js · lineups.js (۱٬۵۴۸ خط) · maps.js · sample.js · upload.js
│           ├── matches.js                 # کنترلر mount و Barrel (۱٬۵۱۲ خط)
│           ├── matches/
│           │   ├── matches-data.js        # فیلتر، متریک، هم‌تیمی‌های مکرر و ریکپ (۱٬۴۲۹ خط)
│           │   └── matches-views.js       # آرشیو، بن‌ها، هم‌تیمی‌ها و جزئیات بازی (۲٬۰۷۱ خط)
│           ├── settings.js                # کنترلر mount و Barrel (۱٬۳۰۲ خط)
│           └── settings/
│               └── settings-tabs.js       # رندر ۵ تب profile/drive/byok/sync/lobby (۱٬۲۶۴ خط)
│
└── demo-extractor/
    ├── README.md · requirements.txt · schema.json · dossier.schema.json
    ├── setup.bat · run-extractor.bat
    ├── node_pipeline.mjs                  # پایپ‌لاین Node.js استخراج دمو v4.0 (۸٬۰۴۳ خط)
    ├── web_pipeline.py · extractor.py · ai_export_builder.py · dossier_builder.py
    ├── map_callouts.mjs                   # نگاشت calloutهای مپ روی رادار
    ├── fast_bz2.c · fast_bz2.py · fast_bz2_native
    ├── ibzip2_fast.cpp · ibzip2_fast
    ├── Schema for AI/
    │   ├── AI_MASTER_PROMPT.md
    │   ├── cs2-ai-overview.schema.json
    │   └── cs2-ai-deep.schema.json
    └── tests/
        ├── ACCURACY_CHECKLIST_AND_BASELINE.md
        ├── mistakes_unit_test.mjs         # 🆕 تست واحد ۸ دسته اشتباهات راندی
        ├── v4_metrics_harness_test.mjs    # 🆕 تست هارنس مکانیک ایم و اسنپ‌شات‌های Replay
        ├── smoke_contract_test.mjs        # مجموعه تست قراردادی کامل (۱۴۶ بررسی — ۱۵٬۵۲۵ خط)
        └── fixtures/
            ├── inferno_regulation_reference.parsed.json
            ├── mirage_ot_reference.parsed.json
            └── v4_mechanics_replay_reference.parsed.json
```

---

## ۴. راهنمای سریع: هر قابلیت در کدام فایل است؟

برای تغییر یا اشکال‌زدایی هر قابلیت، دقیقاً از ردیف مربوط به آن شروع کنید:

| قابلیت / حوزه | فرانت‌اند (UI / منطق) | استایل (CSS) | بک‌اند (Routes / Services) | داده، امنیت و تست |
| :--- | :--- | :--- | :--- | :--- |
| **ورود، نشست و خروج (Google Sign-In / Player Auth)** | `public/firebase-client.js` · `public/js/core/auth.js` · `public/js/core/api.js` · `public/js/core/router.js` · `public/js/components/header.js` | `public/css/shell.css` | `server/routes/auth.routes.js` · `server/middleware/auth.js` | `firestore.rules` · `POST /api/auth/google` · `GET /api/player/me` · `POST /api/player/logout` |
| **پروفایل کاربر، کالیبراسیون، تنظیمات و Steam** | `public/js/pages/settings.js` · `public/js/pages/settings/settings-tabs.js` · `public/js/components/onboarding-modal.js` · `public/js/pages/dashboard.js` | `public/css/pages/settings.css` · `public/css/pages/dashboard.css` | `server/routes/personal.routes.js` · `server/routes/vault.routes.js` · `server/services/user-vault.js` · `server/services/steam.js` | `/users/{uid}` در `firestore.rules` · `GET /api/steam/resolve` · `POST /api/player/update-profile` |
| **هدف مسابقه بعدی (`Next-Match Goal`)** | `public/js/components/goal-card.js` · `public/js/pages/dashboard.js` · `public/js/pages/coach.js` | `public/css/pages/dashboard.css` | `server/routes/personal.routes.js` · `server/services/sheets-store/medals-goals.js` | `/users/{uid}/goals/{goalId}` در `firestore.rules` · `GET/POST/DELETE /api/player/goal` · `/goal/evaluate` |
| **اتصال Google Drive شخصی (`CS2 Data` — RAM-only)** | `public/js/core/drive.js` *(Barrel)* · `public/js/core/drive/drive-auth.js` · `drive-fs.js` · `drive-index.js` · تب `drive` در `settings-tabs.js` | `public/css/pages/settings.css` | `server/services/demo-pipeline/drive-archiver.js` · `server/routes/demo.routes.js` | `smoke_contract_test.mjs` (بخش ۲۹: عدم ذخیرهٔ توکن در `localStorage` و تمدید با بافر `45s`) |
| **آپلود و استخراج دمو (`.dem` / `.dem.bz2` / URL) و گزارش فوری** | `public/js/pages/upload.js` · `public/js/pages/matches.js` · `public/js/pages/matches/matches-data.js` · `matches-views.js` | `public/css/pages/upload.css` · `public/css/pages/matches.css` | `server/routes/demo.routes.js` · `server/services/demo-pipeline.js` *(Barrel)* · `demo-pipeline/job-store.js`, `runner.js`, `preview-builder.js`, `drive-archiver.js` · `server/services/demo-security.js` · `server/services/demo-queue.js` · `server/services/demo-insights/recaps.js` | `demo-extractor/node_pipeline.mjs` · `web_pipeline.py` · `fast_bz2.*` · `ibzip2_fast*` · `smoke_contract_test.mjs` (بخش‌های ۲۲ و ۲۸) |
| **آرشیو مسابقات شخصی و ریکپ دیسکورد** | `public/js/pages/matches.js` · `public/js/pages/matches/matches-data.js` · `public/js/pages/matches/matches-views.js` · `public/js/core/maps-meta.js` | `public/css/pages/matches.css` | `server/routes/personal.routes.js` (`POST /api/personal/match-recap`) · `server/services/demo-insights/recaps.js` | `/users/{uid}/matches/{matchId}` در `firestore.rules` · `smoke_contract_test.mjs` (بخش ۲۴) |
| **رادار ۲بعدی، هات‌اسپات و یوتیلیتی/یوتیلیتی ناموفق** | `public/radar-map.js` *(IIFE یکپارچه)* · `public/js/pages/matches/matches-views.js` · `public/js/pages/sample.js` · `public/js/pages/maps.js` | `public/css/pages/matches.css` · `public/css/pages/maps.css` · `public/css/pages/sample.css` | `server/services/demo-insights/coaching.js` · `normalizers.js` · `queries.js` · `server/config/maps.js` | `public/assets/radars/{preview,svg,hd}/` · `demo-extractor/map_callouts.mjs` · `smoke_contract_test.mjs` (بخش ۳۰) |
| **تحلیل شخصی مپ و پیشنهاد Pick/Ban** | `public/js/pages/maps.js` · `public/personal-map-advice.js` · `public/js/core/maps-meta.js` | `public/css/pages/maps.css` | `server/services/map-advice.js` · `server/routes/personal.routes.js` (`/personal/map-advice`) | `smoke_contract_test.mjs` (بخش ۲۰) |
| **بنچمارک رنک، مربی هوشمند و چت `solo_pro`** | `public/js/pages/coach.js` · `public/js/components/chat-widget.js` · `public/js/components/workspace-tour.js` | `public/css/pages/coach.css` · `public/css/tour.css` | `server/routes/ai.routes.js` · `server/services/rank-engine.js` · `server/config/rank-benchmarks.js` · `server/services/gemini.js` · `server/services/ai-context.js` *(Barrel)* · `ai-context/calibration-policy.js`, `trends-comparison.js`, `chat-context.js` | `demo-extractor/Schema for AI/AI_MASTER_PROMPT.md` · `smoke_contract_test.mjs` (بخش‌های ۱۹، ۲۱ و ۲۳) |
| **سهمیهٔ روزانهٔ UTC و کلید شخصی Gemini (`BYOK`)** | `public/js/components/quota-bar.js` · تب `byok` در `public/js/pages/settings/settings-tabs.js` · `public/js/pages/settings.js` | `public/css/pages/settings.css` | `server/routes/quota-byok.routes.js` · `server/services/quota.js` · `server/services/byok.js` · `server/routes/vault.routes.js` | `/users/{uid}/system/quota` و `/vault/gemini` در `firestore.rules` · `smoke_contract_test.mjs` (بخش‌های ۲۵، ۲۶ و ۲۷) |
| **کلاب دوستانهٔ ۵v۵ (تب ایزوله و ویترین)** | `public/js/lobby/banner.js` · `public/js/lobby/matches.js` · `public/js/lobby/players.js` · `public/js/lobby/series.js` · تب `lobby` در `settings-tabs.js` | `public/css/pages/lobby.css` | `server/routes/lobby.routes.js` · `server/routes/public.routes.js` (`GET /api/data`) · `server/services/sheets-store.js` *(Barrel)* · `sheets-store/constants.js`, `google-api.js`, `memory-store.js`, `invites.js` | قفل `allowPublicUser: false` در `POST /api/lobby` · `/users/{uid}/system/membership` در `firestore.rules` |
| **تیم‌ساز، بالانسر، درفت وزنی و وتوی BO3/BO5** | `public/js/lobby/teams.js` · `public/js/lobby/balancer.js` · `public/js/lobby/draft.js` · `public/js/lobby/series.js` | `public/css/pages/lobby.css` | `server/routes/lobby.routes.js` (`POST /api/draft/map-advice`, `POST /api/save`) · `server/services/sheets-store/google-api.js` | `public/assets/maps/*.webp` · `public/assets/aistudio/images_6c288211.jpeg` (`map-cache`) |
| **مدال‌ها و رکوردهای کلاب ۵v۵** | `public/js/lobby/medals.js` | `public/css/pages/lobby.css` | `server/services/sheets-store/medals-goals.js` | ۱۱ تصویر مدال PNG در `public/assets/aistudio/` |
| **رنگ‌بندی بهاره / فرتنگ و تم Obsidian & Champagne Gold کلاب** | `public/js/lobby/banner.js` · `public/js/lobby/medals.js` · `public/landing.html` | `public/css/pages/lobby.css` · `public/css/tokens.css` · `public/css/landing.css` | `server/services/sheets-store/constants.js` · `server/services/sheets-store/medals-goals.js` | لوگوهای `Bahare_logo_62e57989.png` و `Fartang_logo_899dda60.png` · `smoke_contract_test.mjs` (بخش ۳۰) |
| **پنل ادمین و مدیریت لینک دعوت `CS2L-`** | `public/admin.html` · `public/js/admin/admin-app.js` | `public/css/pages/admin.css` | `server/routes/lobby.routes.js` (`/api/admin/lobby-links/*`) · `server/services/sheets-store/invites.js` · `server/routes/pages.routes.js` (`/admin`) | `/admins/{uid}` در `firestore.rules` |
| **سئو، صفحات عمومی، لندینگ و دمو نمونه (`/sample`)** | `public/landing.html` · `public/js/landing.js` · `public/feature-page.html` · `public/sample.html` · `public/js/pages/sample.js` · `public/about.html` · `public/privacy.html` · `public/js/pages/legal.js` | `public/css/landing.css` · `public/css/pages/sample.css` · `public/css/pages/legal.css` | `server/routes/pages.routes.js` · `server/seo/meta.js`, `schemas.js`, `sitemap.js`, `ssr-pages.js`, `landing-slots.js`, `feature-slots.js`, `legal-slots.js`, `sample-slots.js` | `public/assets/seo/*` · `public/sample/mirage-sample.json` · `public/robots.txt` |
| **مکانیک ایم و Hitbox SVG (`v4.0` فاز ۱)** | `public/js/components/hitbox-svg.js` · `public/js/pages/matches/matches-views.js` · `public/js/pages/coach.js` | `public/css/shell.css` · `public/css/pages/matches.css` · `public/css/pages/coach.css` | `server/config/rank-benchmarks.js` · `server/services/rank-engine.js` · `server/services/demo-insights/normalizers.js` | `demo-extractor/node_pipeline.mjs` · `v4_metrics_harness_test.mjs` |
| **یابندهٔ اشتباهات، فلش، To-Do و نمودار روند (`v4.0` فاز ۲)** | `public/js/components/todo-card.js` · `public/js/components/trend-chart.js` · `public/js/pages/dashboard.js` · `public/js/pages/matches/matches-views.js` | `public/css/shell.css` · `public/css/pages/dashboard.css` · `public/css/pages/matches.css` | `server/services/demo-insights/coaching.js` · `server/services/demo-insights/recaps.js` | `demo-extractor/tests/mistakes_unit_test.mjs` |
| **پخش متحرک ۲بعدی راند (`2D Replay` — فاز ۳)** | `public/radar-map.js` · `public/js/pages/matches/matches-views.js` | `public/css/pages/matches.css` · `public/css/shell.css` | `demo-extractor/node_pipeline.mjs` | `cs2-ai-deep.schema.json` · `v4_metrics_harness_test.mjs` |
| **بانک لاین‌آپ و تختهٔ تاکتیک ایزوله (`v4.0` فاز ۴)** | `public/js/pages/lineups.js` · `public/js/components/strat-board.js` · `public/js/lobby/strats.js` · `public/js/core/drive/drive-index.js` | `public/css/pages/lineups.css` · `public/css/pages/lobby.css` | `server/routes/lobby.routes.js` (`allowPublicUser: false`) · `server/services/sheets-store/` | `public/data/lineups/*.json` (`index` + ۹ مپ) |
| **همگام‌سازی خودکار Steam & FACEIT (`v4.0` فاز ۵)** | `public/js/components/auto-sync-bar.js` · `public/js/pages/settings/settings-tabs.js` · `public/js/pages/dashboard.js` · `public/js/pages/matches.js` | `public/css/pages/settings.css` · `public/css/shell.css` | `server/routes/sync.routes.js` · `server/services/auto-sync.js` · `steam-sync.js` · `faceit.js` · `sync-vault.js` | `/users/{uid}/vault/sync` در `firestore.rules` · `firestore.rules.test.ts` |
| **ردیاب بن و ماتریس هم‌تیمی‌های مکرر (`v4.0` فاز ۶)** | `public/js/components/lobby-health-card.js` · `public/js/pages/matches/matches-data.js` · `matches-views.js` · `public/js/components/chat-widget.js` | `public/css/shell.css` · `public/css/pages/matches.css` | `server/services/steam.js` (`getPlayerBansBatch`) · `server/services/ai-context/chat-context.js` · `server/routes/ai.routes.js` | `smoke_contract_test.mjs` (بخش‌های `[75]` تا `[78]`) |
| **دوزبانه‌سازی (`i18n` فارسی/انگلیسی)** | `public/i18n/i18n.js` (`۲٬۷۹۰` کلید / `۴۷` فضای نام) · `public/i18n/locales/template.js` | `public/css/base.css` (منطق دوجهته `RTL`/`LTR`) | `server/locales/registry.js` (`۱۵۷` کلید `fa`/`en`) | `scripts/validate-i18n.mjs` (`npm run i18n:check`) · `docs/guides/I18N_CONTRIBUTING.md` |
| **PWA، کش آفلاین و امنیت پایهٔ HTTP** | `public/sw.js` (`v84` / `۷۹` asset — ۱۰۰٪ `/public/js/`) · `public/manifest.webmanifest` · آیکون‌های `pwa-*.png` | — | `server/middleware/security-headers.js` · `server/middleware/rate-limit.js` · `server.js` | `scripts/check-syntax.mjs` (`npm run build` / `npm run lint`) |

### مرجع سریع تست و اعتبارسنجی
- **قرارداد کامل بک‌اند، فرانت‌اند، رادار، `v4.0` و امنیت:** `node demo-extractor/tests/smoke_contract_test.mjs --strict` *(۱۴۶ بررسی)*
- **قوانین امنیتی Firestore (شامل `/vault/gemini` و `/vault/sync`):** `bun test firestore.rules.test.ts` *(۱۰ تست)*
- **هم‌سانی کلیدهای ترجمه (`fa`/`en`، HTML و سرور):** `npm run i18n:check` *(کلاینت `2790` / سرور `157`)*
- **بررسی سینتکس کل فایل‌های JS:** `npm run build` *(اجرای `scripts/check-syntax.mjs` — `113` فایل)*
- **بررسی سینتکس + قوانین Firestore:** `npm run lint` *(همراه با `eslint firestore.rules`)*

