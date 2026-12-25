# نقشهٔ جامع معماری پروژهٔ `MatchMind CS2` (`PROJECT_MAP.md`)

> **وضعیت سند:** 🟢 فعال — همگام با معماری نهایی نسخهٔ `v5.0` (**`۵۹ / ۵۹ ✅` — تکمیل‌شده و آمادهٔ انتشار عمومی و خودمیزبانی**)  
> **زبان محصول:** دوزبانه (`fa` راست‌به‌چپ / `en` چپ‌به‌راست)  
> **سرویس‌ورکر فعال:** `cs2-lobby-pwa-v111` (`/public/sw.js` — `84` مسیر در `CORE_ASSETS`، پوشش ۱۰۰٪ `/public/js/` یعنی `51/51` فایل)  
> **مستندات مکمل:** [`/docs/DOCS_INDEX.md`](./DOCS_INDEX.md) · [`/STATUS.md`](../STATUS.md) · [`/docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md) · [`/docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./V5_AI_SYNC_AND_SOCIAL_SPEC.md) · [`/docs/V5_SECURITY_REDTEAM_SPEC.md`](./V5_SECURITY_REDTEAM_SPEC.md) · [`/docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md`](./V5_LANDING_SEO_AND_ASSETS_SPEC.md) · [`/docs/guides/SELF_HOSTING_GUIDE.md`](./guides/SELF_HOSTING_GUIDE.md) · [`/docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./guides/OAUTH_PRODUCTION_GUIDE.md) · [`/docs/guides/I18N_CONTRIBUTING.md`](./guides/I18N_CONTRIBUTING.md)

---

## ۱. اهداف محصول و دو فضای کاملاً ایزوله

**MatchMind CS2** یک پلتفرم حرفه‌ای تحلیل دمو (`.dem` / `.dem.bz2`) و مربی‌گری هوشمند **Counter-Strike 2** است که به‌صورت آگاهانه دو فضای کاملاً جداگانه را بدون هیچ‌گونه نشت داده یا واژگان بین آن‌ها ارائه می‌دهد:

| فضا | مخاطب و احراز هویت | محل نگهداری داده‌ها | اصول جداسازی و محدودیت‌ها |
| :--- | :--- | :--- | :--- |
| **۱. فضای تحلیل فردی (`Personal Demo Analytics` / `solo_pro`)** | هر بازیکن CS2 از طریق **Google Sign-In** (شناسهٔ `fb_*` / `public_user`) | **Cloud Firestore** (`/users/{uid}`، `goals`، `matches`، `todos`، `pending_imports` با TTL `7d`، `vault/gemini`، `vault/sync`) + پوشهٔ شخصی **`CS2 Data`** در **Google Drive** خود کاربر (دموها، `replay.bin.gz`، `lineups.json` و `strats.json` با `drive.file` و توکن صرفاً در RAM) | هیچ دسترسی به داده‌ها یا کپی کلاب ۵v۵ ندارد؛ `POST /api/lobby` با قفل `allowPublicUser: false` بسته است و کانتکست مربی هوشمند، ابزارهای Agentic، کارت‌های Share، لندینگ و صفحات سئو در فضای شخصی کاملاً از نام تیم‌های کلاب و واژهٔ «لابی» پاکسازی شده‌اند. |
| **۲. کلاب دوستانهٔ ۵v۵ (`5v5 Community Club Showcase`)** | اعضای دعوت‌شده/تأییدشدهٔ کلاب (شناسهٔ تیم‌ها: بهاره و فرتنگ) و مدیران سیستم | **Google Sheets / Drive** تحت مدیریت ادمین (سرویس `sheets-store` با لینک دعوت `CS2L-` و تختهٔ تاکتیک ایزولهٔ کلاب) | صرفاً توسط اعضای رسمی (`isLobbyMember`) و ادمین قابل نوشتن است؛ نمای عمومی فقط به‌شکل ویترین خواندنی/نمایشی ارائه می‌شود و توکن یا اطلاعات شخصی کاربران عمومی هرگز وارد آن نمی‌شود. |

### اصول غیرقابل‌مذاکرهٔ معماری
- **Zero Secrets in Browser:** هیچ کلید سرور (`STEAM_WEB_API_KEY`, `FACEIT_API_KEY`, `FACEIT_WEBHOOK_SECRET`)، کلید BYOK، کد `steamAuthCode` یا توکن Drive در `localStorage` یا `sessionStorage` ذخیره نمی‌شود.
- **RAM-Only Google Drive Token & Zero-Click Option A:** توکن دسترسی `drive.file` صرفاً در حافظهٔ رم مرورگر نگه داشته می‌شود (`45s` بافر انقضا، تمدید خودکار پس‌زمینه، پاکسازی کامل در خروج). اگر کاربر هنگام Sync در صفحه نباشد، خلاصه‌های سبک دمو در صف موقت `/users/{uid}/pending_imports/{importId}` (با TTL خودکار `7 روز`) نگه داشته شده و پس از بازگشت با یک تایید به Drive منتقل می‌شوند.
- **Zero-Hallucination & `null`-Safe Coaching:** مربی هوشمند، بنچمارک رنک، `TTD` (`high`/`medium`/`low`/`unavailable`)، `time_to_first_shot_ms`، `MatchMind Rating` و `Round Swing` در نبود نمونهٔ کافی یا دموهای قدیمی هرگز با `0` پر نمی‌شوند و صادقانه مقدار `null` یا کمبود نمونه اعلام می‌کنند.
- **Strict Tenant Isolation & Red-Team Hardening:** رمزنگاری کلیدهای BYOK (`vault/gemini`) و کد همگام‌سازی استیم (`vault/sync`) با `AES-256-GCM + AAD` مقید به `uid` است؛ درخواست‌های URL و لینک‌های لیگ از ماتریس SSRF + ریدایرکت محدود عبور می‌کنند؛ و پاسخ‌های SSR با CSP سخت بدون `unsafe-eval`/`unsafe-inline` سرو می‌شوند.

---

## ۲. دیاگرام متنی جریان داده‌ها (Architecture & Data Flow)

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        مرورگر کاربر (Browser / PWA)                        │
│  landing.html · sample.html · app.html (SPA) · admin.html · feature/legal  │
│  - Firebase Web SDK (Google Sign-In / email_verified)                      │
│  - Google Identity Services (GIS) -> drive.file token [RAM ONLY]           │
│  - i18n (fa RTL / en LTR · 3,070 keys / 53 ns) + SW (cs2-lobby-pwa-v111)   │
│  - Radar & 64Hz MMR1 Replay + Ghost Path (/public/radar-map.js — IIFE)     │
│  - Swing Chart, Rating, Agentic Coach UI, Scouting, Practice Plan, JPEG    │
└───────────────┬───────────────────────────────────┬────────────────────────┘
                │ ID Token / HttpOnly Session       │ Direct Drive API
                │ JSON / SSE / Multipart Upload     │ (Bearer RAM Token)
                ▼                                   ▼
┌───────────────────────────────────┐   ┌────────────────────────────────────┐
│  سرور Express (server.js — 127 خط)│   │  Google Drive شخصی کاربر            │
│  ├─ Strict CSP, CSRF & Rate-Limit │   │  پوشه: "CS2 Data"                  │
│  ├─ Auth Guards (requirePlayer /  │   │  ├─ ایندکس مسابقات و امتیاز        │
│  │   requireAdminOrPlayer)        │   │  ├─ خروجی JSON (overview / deep)   │
│  ├─ SSR & 6x2 SEO Pages           │   │  ├─ replay.bin.gz (MMR1 @ 64Hz)   │
│  └─ 10 Route Modules (/api/*)     │   │  └─ lineups.json · strats.json     │
└───────┬─────────────┬─────────────┼──────────┬─────────────────┬───────────┘
        │             │             │          │                 │
        ▼             ▼             ▼          ▼                 ▼
┌──────────────┐ ┌──────────────┐ ┌────────┐ ┌──────────────┐ ┌──────────────┐
│ Cloud        │ │ Demo, Sync   │ │ Quota  │ │ Agentic AI   │ │ Google       │
│ Firestore    │ │ & Self-Host  │ │ & BYOK │ │ Coach & Tools│ │ Sheets/Drive │
│ (rules v2)   │ │ Pipeline     │ │ Engine │ │ (SSE + JSON) │ │ (کلاب ۵v۵)   │
├──────────────┤ ├──────────────┤ ├────────┤ ├──────────────┤ ├──────────────┤
│ /users/{uid} │ │ queue-adapter│ │ UTC    │ │ Allowlisted  │ │ tabs, roster │
│ /goals/*     │ │ (Mem/Redis)  │ │ daily  │ │ 6 Tools      │ │ teams, veto  │
│ /todos/*     │ │ lbzip2 +     │ │ buckets│ │ (<=3/turn +  │ │ matches,     │
│ /matches/*   │ │ Bomb/SSRF    │ │ Refund │ │  HITL Confirm│ │ medals,      │
│ /pending_    │ │ providers/*  │ │ on err │ │  + Ownership │ │ strats,      │
│   imports/*  │ │ (Steam,FACEIT│ │        │ │    Guard)    │ │ invites      │
│ /vault/gemini│ │  ESEA,..)    │ │ BYOK / │ │              │ │ (CS2L-)      │
│ /vault/sync  │ │ match_hash   │ │ Site   │ │ Zero-Leak    │ │ Isolated     │
│ /system/*    │ │ dedupe (24h) │ │ Key    │ │ TTD Guard    │ │ from public  │
└──────────────┘ └──────────────┘ └────────┘ └──────────────┘ └──────────────┘
```

### خلاصهٔ ۶ مسیر اصلی داده
1. **ورود، نشست و امنیت HTTP (`Auth -> Session -> CSP/CSRF`):** کاربر با Google Sign-In در Firebase احراز هویت می‌شود ← توکن به `POST /api/auth/google` ارسال می‌شود ← نشست `HttpOnly` ایجاد و در هر درخواست از طریق `server/middleware/auth.js` بررسی می‌شود؛ هدرهای CSP بدون `unsafe-inline` و بررسی Origin/CSRF توسط `security-headers.js` اعمال می‌شوند.
2. **پروفایل، اهداف، برنامهٔ تمرین و صندوق‌های رمزنگاری‌شده (`Firestore`):** اسناد `/users/{uid}`، `goals`، `todos`، `matches`، `pending_imports` (با سقف TTL ۷ روز)، `vault/gemini` و `vault/sync` تحت قوانین `firestore.rules` (الگوی Master Deny — `11/11` تست پاس‌شده) نگهداری می‌شوند؛ `/system/membership` و `/system/quota` صرفاً توسط سرور/ادمین قابل نوشتن هستند.
3. **آرشیو دموها، فایل باینری `MMR1` و تنظیمات شخصی (`Google Drive`):** فایل‌های `overview.json`، `deep.json`، `replay.bin.gz` (دیکد بومی با `DecompressionStream` و LRU تا ۲ مچ در `radar-map.js`)، `lineups.json` و `strats.json` مستقیماً توسط `public/js/core/drive/` (با توکن RAM-only) در پوشهٔ `CS2 Data` گوگل درایو کاربر مدیریت می‌شوند.
4. **استخراج `v5.0`، Auto-Sync، `ProviderAdapter` و مقیاس خودمیزبان (`Demo Pipeline & Queue`):** دموهای دستی یا همگام‌سازی‌شده از طریق `providers/registry.js` (`Steam`, `FACEIT/ESEA`, `Renown`, `Gamers Club`, `Esportal`) و `sync-scheduler.js` از فیلتر SSRF (`IPv4/IPv6`), `demo-security.js`, بازگشایی ایمن `decompress.js` (`lbzip2`/`bzip2`/`unbzip2-stream`), صف دوگانه `queue-adapter.js` (`Memory` / `Redis`) و `match-dedupe.js` (`sha256` با TTL ۲۴ ساعته) عبور کرده و توسط `node_pipeline.mjs` (با کالیبراسیون `TTD` بدون `spotted_by`، ریتینگ ۵ستونی، `Round Swing` و نمونه‌برداری تطبیقی `64Hz` + `replay_codec.mjs`) تحلیل می‌شوند.
5. **سهمیهٔ روزانه، BYOK، مربی عاملی و Steam Bans (`Agentic AI & Scouting`):** درخواست‌های هوش مصنوعی (`ai.routes.js`) با اولویت کلید رمزنگاری‌شدهٔ `vault/gemini` یا سهمیهٔ روزانهٔ UTC (`quota.js`) و با تزریق `ttdConfidenceGuard` پردازش می‌شوند. مربی می‌تواند حداکثر `3` ابزار مجاز از `ai-tools/registry.js` پیشنهاد دهد که پس از تأیید `Human-in-the-Loop` کاربر اجرا می‌شوند؛ همچنین `club-scouting.js`، اسکاوتینگ حریفان و بن‌چک دسته‌ای `steam.js` روی داده‌های مسابقه عمل می‌کنند.
6. **کلاب دوستانهٔ ۵v۵ (`Google Sheets`):** تمام داده‌های تیم‌های بهاره/فرتنگ، درفت، وتو، استراتژی‌های کلاب، مدال‌ها، کارت JPEG و لینک‌های دعوت `CS2L-` از طریق `server/services/sheets-store/` مدیریت می‌شوند و از دسترسی یا نشت به فضای شخصی ایزوله هستند.

---

## ۳. درخت واقعی پوشه‌ها و فایل‌های پروژه (`v5.0` — `۵۹ / ۵۹ ✅`)

*(خارج از پوشه‌های سیستمی/تولیدی `node_modules/`، `.git/`، `dist/`، `.aistudio/`، `.venv/`، `demo-extractor/vendor/` و `demo-extractor/tests/fixtures/raw/`.)*

```text
/
├── AGENTS.md                              # نقطهٔ ورود هوش مصنوعی، خطوط قرمز v5.0 و گیت تأیید
├── README.md                              # معرفی دوزبانه، دستورات اجرا و لینک مستندات
├── STATUS.md                              # نقشهٔ راه فعال v5.0 (۱۰ فاز، ۲۰ گام، ۵۹ اقدام)
├── package.json · bun.lock                # وابستگی‌ها و اسکریپت‌های dev / build / lint / i18n:check / demos:fetch
├── eslint.config.mjs                      # تنظیمات ESLint (از جمله firestore.rules)
├── .env.example                           # الگوی متغیرهای محیطی (شامل متغیرهای خودمیزبانی Redis/Worker/lbzip2 بدون راز)
├── metadata.json · favicon.ico            # متادیتای برنامه و آیکون ریشه
├── firebase-applet-config.json            # تنظیمات کلاینت پروژهٔ Firebase
├── firebase-blueprint.json                # طرحوارهٔ مرجع Firestore (شامل todos و pending_imports)
├── firestore.rules                        # قوانین امنیتی Firestore v2 (۷۸۴ خط — قوانین vault و TTL ۷روزه)
├── firestore.rules.test.ts                # تست قوانین امنیتی Firestore (۱۱ تست / ۱۲۷ assertion موفق)
├── server.js                              # نقطهٔ ورود نازک Express + سلامت /api/health (۱۲۷ خط)
│
├── deploy/                                # 🆕 (فاز ۴) پکیج استقرار خودمیزبان
│   ├── Dockerfile                         # تصویر چندمرحله‌ای غیر-root همراه lbzip2 و HEALTHCHECK
│   ├── docker-compose.yml                 # سرویس‌های app، worker، redis (اختیاری) و caddy
│   └── Caddyfile                          # پراکسی معکوس HTTPS خودکار
│
├── scripts/
│   ├── check-syntax.mjs                   # بررسی سینتکس تمام فایل‌های JS پروژه (۱۳۵ فایل)
│   ├── fetch-test-demos.mjs               # دریافت دموهای خام تست از GitHub Release به fixtures/raw
│   └── validate-i18n.mjs                  # ممیزی تطابق دوزبانه fa/en (کلاینت، HTML، سرور، صفر فارسی در EN)
│
├── docs/
│   ├── DOCS_INDEX.md                      # فهرست جامع مستندات (۲۵ سند) و قوانین نگهداری
│   ├── PROJECT_MAP.md                     # همین سند
│   ├── CODING_CONVENTIONS.md              # استانداردهای کدنویسی، قوانین v5.0 و ۳ دستورالعمل گام‌به‌گام
│   ├── V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md  # مشخصات فنی فازهای ۱ تا ۴ (TTD، Rating، 64Hz MMR1، خودمیزبانی)
│   ├── V5_AI_SYNC_AND_SOCIAL_SPEC.md      # مشخصات فنی فازهای ۵ تا ۷ (Agentic AI، Sync، ProviderAdapter، Share)
│   ├── V5_SECURITY_REDTEAM_SPEC.md        # مشخصات فنی فاز ۸ (ماتریس تست نفوذ RT-1..RT-8)
│   ├── V5_LANDING_SEO_AND_ASSETS_SPEC.md  # مشخصات فنی فاز ۹ (لندینگ، تصاویر WebP، صفحات سئو، بودجه CWV)
│   ├── guides/                            # راهنماهای عملیاتی فعال
│   │   ├── I18N_CONTRIBUTING.md
│   │   ├── OAUTH_PRODUCTION_GUIDE.md
│   │   └── SELF_HOSTING_GUIDE.md          # 🆕 راهنمای کامل نصب و مقیاس‌دهی روی سرور شخصی
│   └── archive/                           # مستندات تاریخی نسخه‌های v2.0 و v4.0 (بایگانی)
│       ├── BACKEND_MODULE_MAP.md · DESIGN_SYSTEM_AND_LAYOUT.md · DRIVE_MIGRATION_PLAN.md
│       ├── LANDING_COPY_AND_SEO.md · VISUAL_ASSET_SPEC.md
│       └── STATUS_V4.md · V4_ANALYTICS_AND_REPLAY_SPEC.md · V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md
│
├── server/                                # ۷۹ فایل JS بک‌اند
│   ├── config/
│   │   ├── env.js                         # خواندن متغیرهای محیطی سرور (شامل APP_ROLE و QUEUE_DRIVER)
│   │   ├── firebase-config.js             # پیکربندی Firebase سمت سرور
│   │   ├── maps.js                        # نرمال‌سازی یکپارچه اسلاگ/نام مپ
│   │   └── rank-benchmarks.js             # جداول مرجع بنچمارک رنک، نقش و متریک‌های ایم
│   ├── locales/
│   │   └── registry.js                    # کلیدهای ترجمه سمت سرور (۱۹۸ کلید fa/en — ۶۵۰ خط)
│   ├── middleware/
│   │   ├── auth.js                        # گاردهای احراز هویت و تفکیک نقش
│   │   ├── rate-limit.js                  # محدودکننده نرخ درخواست IP/کاربر (شامل /api/draft/map-advice)
│   │   └── security-headers.js            # CSP سخت بدون unsafe-inline، CSRF و مدیریت خطای مرکزی
│   ├── routes/                            # ۱۰ ماژول مسیر Express
│   │   ├── pages.routes.js                # صفحات SSR/HTML (شامل ۶×۲ صفحه سئو)، sitemap/robots و PWA
│   │   ├── public.routes.js               # مسیرهای عمومی، نمونه دمو، Steam و ویترین کلاب
│   │   ├── auth.routes.js                 # ورود گوگل/پلیر، سشن، خروج و تغییر رمز
│   │   ├── quota-byok.routes.js           # وضعیت سهمیهٔ UTC و مدیریت کلید BYOK
│   │   ├── vault.routes.js                # خواندن/ذخیرهٔ vault رمزنگاری‌شده و حذف حساب
│   │   ├── sync.routes.js                 # مسیرهای Auto-Sync، وب‌هوک FACEIT و صف pending_imports
│   │   ├── lobby.routes.js                # عملیات کلاب ۵v۵، تخته تاکتیک کلاب، اسکاوتینگ و مشاورهٔ درفت
│   │   ├── demo.routes.js                 # آپلود قطعه‌ای، لینک URL، استخراج، dedupe و کش دمو
│   │   ├── personal.routes.js             # ریکپ، بنچمارک، مپ‌ادوایس، اهداف، برنامه تمرین هفتگی و پروفایل
│   │   └── ai.routes.js                   # تحلیل هوشمند، چت SSE مربی و ابزارهای Allowlisted Agentic AI
│   ├── seo/                               # ۸ ماژول رندر SSR و اسکیمای JSON-LD
│   │   ├── meta.js · schemas.js · sitemap.js · ssr-pages.js
│   │   └── landing-slots.js · feature-slots.js · legal-slots.js · sample-slots.js
│   └── services/
│       ├── auto-sync.js                   # هماهنگ‌کنندهٔ صف Auto-Sync استیم/FACEIT و pending_imports
│       ├── byok.js                        # رمزنگاری AES-256-GCM + AAD، ماسک اسرار و خطایابی
│       ├── club-scouting.js               # 🆕 تحلیل نقاط ضعف/قوت حریفان و مپ در کلاب و فضای شخصی
│       ├── demo-queue.js                  # پوستهٔ صف روی queue-adapter
│       ├── demo-security.js               # SSRF-guard (IPv4/IPv6)، Magic Header و ضدبمب BZ2/GZ
│       ├── faceit.js                      # کلاینت SSRF-safe برای FACEIT Open API v4 (شامل ESEA)
│       ├── gemini.js                      # کلاینت Gemini با اولویت BYOK/Site Key و Function Calling
│       ├── map-advice.js                  # تحلیل شخصی مپ و پیشنهاد Pick/Ban
│       ├── pipeline-telemetry.js          # 🆕 متریک‌های p95 زمان پارس، نرخ dedupe و سلامت صف برای ادمین
│       ├── queue-adapter.js               # 🆕 رابط یکپارچه صف (MemoryQueueAdapter / RedisQueueAdapter)
│       ├── quota.js                       # موتور سهمیهٔ روزانه UTC و refund
│       ├── rank-engine.js                 # ۹ متریک اصلی + ۴ متریک ایم + `ttd_confidence` + `match_rating`
│       ├── steam.js                       # حل‌وفصل SteamID64، پروفایل و GetPlayerBans کش‌شده
│       ├── steam-sync.js                  # دیکدر Base57 Share Code و دانلودر دمو Valve
│       ├── sync-scheduler.js              # 🆕 زمان‌بند یک‌پارچهٔ همگام‌سازی پس‌زمینه (Zero-Click)
│       ├── sync-vault.js                  # رمزنگاری AES-256-GCM + AAD در /vault/sync
│       ├── user-vault.js                  # ذخیرهٔ ایمن پروفایل/کلیدها و برنامهٔ تمرین هفتگی
│       ├── ai-context.js                  # ♻️ Barrel نازک
│       ├── ai-context/
│       │   ├── calibration-policy.js · trends-comparison.js · chat-context.js (شامل ttdConfidenceGuard)
│       ├── ai-tools/                      # 🆕 لایهٔ مربی عاملی (فاز ۵)
│       │   ├── registry.js                # ۶ ابزار Allowlisted + اعتبارسنج سخت‌گیرانهٔ آرگومان
│       │   └── ownership-guard.js         # گارد مالکیت matchId/roundNumber و ایزوله‌سازی کلاب/شخصی
│       ├── demo-insights.js               # ♻️ Barrel نازک
│       ├── demo-insights/
│       │   ├── coaching.js · mistakes.js · normalizers.js · queries.js · recaps.js
│       ├── demo-pipeline.js               # ♻️ Barrel نازک
│       ├── demo-pipeline/
│       │   ├── decompress.js              # 🆕 بازگشایی بومی lbzip2/bzip2 با fallback ایمن و ضدبمب
│       │   ├── drive-archiver.js · job-store.js · preview-builder.js · runner.js
│       │   ├── match-dedupe.js            # 🆕 قرارداد sha256 match_hash (TTL 24h، بدون دادهٔ شخصی)
│       │   └── personal-drive-stream.js   # 🆕 جریان مستقیم خروجی/replay.bin.gz به پوشهٔ شخصی
│       ├── providers/                     # 🆕 (فاز ۶) قرارداد یکپارچهٔ لیگ‌ها
│       │   ├── contract.js · registry.js · partner-utils.js
│       │   └── steam.js · faceit.js · esea.js · renown.js · gamersclub.js · esportal.js
│       ├── sheets-store.js                # ♻️ Barrel نازک
│       └── sheets-store/
│           └── constants.js · google-api.js · invites.js · medals-goals.js · memory-store.js · strats.js
│
├── public/                                # کلاینت، PWA و دارایی‌های استاتیک
│   ├── landing.html · app.html · admin.html · sample.html
│   ├── feature-page.html · about.html · privacy.html
│   ├── manifest.webmanifest · robots.txt · sw.js (v111 — ۸۴ asset) · favicon.ico
│   ├── apple-touch-icon.png · pwa-192x192.png · pwa-512x512.png · pwa-maskable-512x512.png
│   ├── firebase-client.js · personal-map-advice.js
│   ├── radar-map.js                       # موتور رادار ۲بعدی، دیکدر MMR1 (64Hz) و Ghost Path (۶٬۵۵۸ خط — IIFE)
│   ├── sample/mirage-sample.json          # دمو نمونهٔ تعاملی صفحهٔ /sample
│   ├── data/lineups/                      # بانک لاین‌آپ دوزبانه (index.json + ۹ مپ رقابتی)
│   ├── i18n/
│   │   ├── i18n.js                        # موتور ترجمه دوزبانه (۶٬۷۸۴ خط — ۳٬۰۷۰ کلید در ۵۳ namespace)
│   │   └── locales/template.js            # الگوی افزودن زبان جدید
│   ├── css/
│   │   ├── tokens.css · base.css · shell.css · landing.css · tour.css
│   │   └── pages/ (admin, coach, dashboard, legal, lineups, lobby, maps, matches, sample, settings, upload).css
│   ├── assets/
│   │   ├── entry-personal-banner.webp · personal-empty.webp
│   │   ├── aistudio/                      # لوگوهای بهاره/فرتنگ، ۱۱ مدال PNG، تصویر cache و فیکسچر Nuke JSON
│   │   ├── maps/                          # ۱۰ تصویر مپ (.webp)
│   │   ├── radars/                        # preview/ (۱۲)، svg/ (۶)، hd/ (۶)
│   │   └── seo/                           # ۱۸ تصویر WebP (شامل ۹ دارایی جدید v5-*.webp و v5-og-en/fa.webp)
│   └── js/                                # ۵۱ فایل JS (پوشش ۱۰۰٪ در sw.js)
│       ├── landing.js · admin/admin-app.js
│       ├── core/
│       │   ├── api.js · auth.js · maps-meta.js · router.js · state.js · ui.js
│       │   ├── drive.js                   # ♻️ Barrel نازک
│       │   └── drive/ (drive-auth.js · drive-fs.js · drive-index.js)
│       ├── components/                    # ۱۸ کامپوننت مشترک
│       │   ├── auto-sync-bar.js · chat-widget.js · coach-actions.js · date-picker.js · goal-card.js
│       │   ├── header.js · hitbox-svg.js · lobby-health-card.js · onboarding-modal.js · opponent-scouting.js
│       │   ├── quota-bar.js · share-card-export.js · strat-board.js · swing-chart.js
│       │   └── todo-card.js · trend-chart.js · weekly-practice-plan.js · workspace-tour.js
│       ├── lobby/                         # ۹ ماژول کلاب ۵v۵ (ایزوله)
│       │   └── balancer.js · banner.js · draft.js · matches.js · medals.js · players.js · series.js · strats.js · teams.js
│       └── pages/                         # ۱۴ فایل صفحه و زیرماژول
│           ├── coach.js · dashboard.js · legal.js · lineups.js · maps.js · sample.js · upload.js
│           ├── matches.js · matches/ (matches-data.js · matches-views.js)
│           └── settings.js · settings/ (settings-tabs.js)
│
└── demo-extractor/
    ├── README.md · requirements.txt · schema.json · dossier.schema.json
    ├── setup.bat · run-extractor.bat
    ├── node_pipeline.mjs                  # پایپ‌لاین Node.js استخراج دمو v5.0 (۹٬۷۹۲ خط)
    ├── win_prob_table.mjs                 # 🆕 (فاز ۲) ماتریس قطعی احتمال برد و Round Swing
    ├── replay_codec.mjs                   # 🆕 (فاز ۳) انکودر/دیکدر باینری MMR1 برای replay.bin.gz
    ├── web_pipeline.py · extractor.py · ai_export_builder.py · dossier_builder.py
    ├── map_callouts.mjs
    ├── fast_bz2.c · fast_bz2.py · fast_bz2_native · ibzip2_fast.cpp · ibzip2_fast
    ├── Schema for AI/
    │   ├── AI_MASTER_PROMPT.md
    │   ├── cs2-ai-overview.schema.json
    │   └── cs2-ai-deep.schema.json
    └── tests/
        ├── ACCURACY_CHECKLIST_AND_BASELINE.md
        ├── calibration_audit_test.mjs     # 🆕 تست ممیزی کالیبراسیون TTD و MAE
        ├── mistakes_unit_test.mjs         # تست واحد ۸ دسته اشتباهات راندی
        ├── security_redteam_test.mjs      # 🆕 تست نفوذ خودکار Red-Team (RT-1..RT-8 — ۳۵ بررسی)
        ├── smoke_contract_test.mjs        # مجموعه تست قراردادی کامل (۱۸۸ بررسی — ۲۴٬۰۱۲ خط)
        ├── v4_metrics_harness_test.mjs    # تست هارنس مکانیک ایم و اسنپ‌شات‌های Replay
        ├── v5_schema_contract_test.mjs    # 🆕 تست قرارداد دوگانهٔ اسکیماهای v4.0/v5.0
        └── fixtures/
            ├── inferno_regulation_reference.parsed.json
            ├── mirage_ot_reference.parsed.json
            ├── v4_mechanics_replay_reference.parsed.json
            └── ttd_golden_duels.json      # 🆕 مجموعهٔ طلایی ۳۶ دوئل کالیبراسیون TTD
```

---

## ۴. راهنمای سریع: هر قابلیت در کدام فایل است؟

برای تغییر یا اشکال‌زدایی هر قابلیت، دقیقاً از ردیف مربوط به آن شروع کنید:

| قابلیت / حوزه | فرانت‌اند (UI / منطق) | استایل (CSS) | بک‌اند (Routes / Services) | داده، امنیت و تست |
| :--- | :--- | :--- | :--- | :--- |
| **ورود، نشست و خروج (Google Sign-In / Player Auth)** | `public/firebase-client.js` · `public/js/core/auth.js` · `public/js/core/api.js` · `public/js/core/router.js` · `public/js/components/header.js` | `public/css/shell.css` | `server/routes/auth.routes.js` · `server/middleware/auth.js` | `firestore.rules` · `POST /api/auth/google` · `GET /api/player/me` · `POST /api/player/logout` |
| **پروفایل کاربر، کالیبراسیون، تنظیمات و Steam** | `public/js/pages/settings.js` · `public/js/pages/settings/settings-tabs.js` · `public/js/components/onboarding-modal.js` · `public/js/pages/dashboard.js` | `public/css/pages/settings.css` · `public/css/pages/dashboard.css` | `server/routes/personal.routes.js` · `server/routes/vault.routes.js` · `server/services/user-vault.js` · `server/services/steam.js` | `/users/{uid}` در `firestore.rules` · `GET /api/steam/resolve` · `POST /api/player/update-profile` |
| **هدف مسابقه بعدی (`Next-Match Goal`) و برنامهٔ تمرین هفتگی** | `public/js/components/goal-card.js` · `public/js/components/weekly-practice-plan.js` · `public/js/pages/dashboard.js` · `public/js/pages/coach.js` | `public/css/pages/dashboard.css` · `public/css/pages/coach.css` | `server/routes/personal.routes.js` · `server/services/user-vault.js` · `server/services/sheets-store/medals-goals.js` | `/users/{uid}/goals/*` و `/users/{uid}/todos/*` در `firestore.rules` · `smoke_contract_test.mjs` |
| **اتصال Google Drive شخصی (`CS2 Data` — RAM-only)** | `public/js/core/drive.js` *(Barrel)* · `public/js/core/drive/drive-auth.js` · `drive-fs.js` · `drive-index.js` · تب `drive` در `settings-tabs.js` | `public/css/pages/settings.css` | `server/services/demo-pipeline/drive-archiver.js` · `personal-drive-stream.js` · `server/routes/demo.routes.js` | عدم ذخیرهٔ توکن در `localStorage` و تمدید با بافر `45s` · `smoke_contract_test.mjs` |
| **آپلود، `match_hash` ددوپ، `lbzip2` و استخراج دمو (`v5.0`)** | `public/js/pages/upload.js` · `public/js/pages/matches.js` · `matches-data.js` · `matches-views.js` | `public/css/pages/upload.css` · `public/css/pages/matches.css` | `server/routes/demo.routes.js` · `demo-pipeline/` (`decompress.js`, `match-dedupe.js`, `runner.js`) · `queue-adapter.js` · `demo-security.js` | `demo-extractor/node_pipeline.mjs` · `security_redteam_test.mjs` · `smoke_contract_test.mjs` |
| **کالیبراسیون `TTD` بدون `spotted_by` و `ttd_confidence`** | `public/js/pages/matches/matches-views.js` · `public/js/pages/coach.js` · `public/js/pages/matches/matches-data.js` | `public/css/pages/matches.css` · `public/css/pages/coach.css` | `server/services/demo-insights/normalizers.js` · `rank-engine.js` · `ai-context/chat-context.js` · `coaching.js` | `demo-extractor/node_pipeline.mjs` · `calibration_audit_test.mjs` · `ttd_golden_duels.json` |
| **ریتینگ ۵ستونی `MatchMind Rating`، `Win-Prob` و نمودار `Swing`** | `public/js/components/swing-chart.js` · `public/js/components/trend-chart.js` · `public/js/pages/matches/matches-views.js` | `public/css/shell.css` · `public/css/pages/matches.css` | `server/services/demo-insights/normalizers.js` · `recaps.js` · `demo-insights.js` *(Barrel)* | `demo-extractor/win_prob_table.mjs` · `node_pipeline.mjs` · `v5_schema_contract_test.mjs` |
| **ریپلی `64Hz`، قالب باینری `MMR1` (`replay.bin.gz`) و Ghost Path** | `public/radar-map.js` *(IIFE یکپارچه)* · `public/js/pages/matches/matches-views.js` · `public/js/pages/sample.js` | `public/css/pages/matches.css` · `public/css/pages/sample.css` | `server/services/demo-pipeline/drive-archiver.js` · `personal-drive-stream.js` | `demo-extractor/replay_codec.mjs` · `node_pipeline.mjs` · `v4_metrics_harness_test.mjs` |
| **مربی هوشمند عاملی (`Agentic AI Coach` — ۶ ابزار Allowlisted)** | `public/js/components/coach-actions.js` · `public/js/components/chat-widget.js` · `public/js/pages/coach.js` · `strat-board.js` | `public/css/pages/coach.css` · `public/css/shell.css` | `server/routes/ai.routes.js` · `server/services/gemini.js` · `ai-tools/registry.js` · `ownership-guard.js` · `ai-context/` | `security_redteam_test.mjs` (`RT-2`) · `smoke_contract_test.mjs` · تست ضدنشت کلاب |
| **همگام‌سازی بی‌کلیک، `pending_imports` و `ProviderAdapter` (`ESEA`)** | `public/js/components/auto-sync-bar.js` · `public/js/pages/settings/settings-tabs.js` · `public/js/pages/dashboard.js` | `public/css/pages/settings.css` · `public/css/shell.css` | `server/routes/sync.routes.js` · `auto-sync.js` · `sync-scheduler.js` · `sync-vault.js` · `providers/*` | `/vault/sync` و `/pending_imports/*` در `firestore.rules` · `firestore.rules.test.ts` |
| **اسکاوتینگ حریفان و ردیاب بن (`Lobby Health` / `Opponent Scouting`)** | `public/js/components/opponent-scouting.js` · `lobby-health-card.js` · `public/js/pages/matches/*` | `public/css/shell.css` · `public/css/pages/matches.css` | `server/services/club-scouting.js` · `server/services/steam.js` (`getPlayerBansBatch`) · `server/routes/lobby.routes.js` | `allowPublicUser: false` · کش ۱۲ ساعته بن · `smoke_contract_test.mjs` |
| **کارت اشتراک‌گذاری JPEG (شخصی و کلاب)** | `public/js/components/share-card-export.js` · `public/js/pages/matches/matches-views.js` · `public/js/lobby/matches.js` | `public/css/shell.css` · `public/css/pages/lobby.css` | — *(تولید سمت کلاینت روی Canvas بدون نشت کلاب در فضای شخصی)* | `smoke_contract_test.mjs` |
| **رادار ۲بعدی، هات‌اسپات، یوتیلیتی، ایم SVG، اشتباهات و لاین‌آپ** | `public/radar-map.js` · `hitbox-svg.js` · `todo-card.js` · `public/js/pages/lineups.js` · `strat-board.js` | `public/css/pages/lineups.css` · `public/css/pages/matches.css` | `server/services/demo-insights/coaching.js`, `mistakes.js`, `queries.js` · `server/config/maps.js` | `public/data/lineups/*.json` · `public/assets/radars/*` · `mistakes_unit_test.mjs` |
| **سهمیهٔ روزانهٔ UTC و کلید شخصی Gemini (`BYOK`)** | `public/js/components/quota-bar.js` · تب `byok` در `settings-tabs.js` · `public/js/pages/settings.js` | `public/css/pages/settings.css` | `server/routes/quota-byok.routes.js` · `server/services/quota.js` · `server/services/byok.js` · `server/routes/vault.routes.js` | `/users/{uid}/system/quota` و `/vault/gemini` در `firestore.rules` · `security_redteam_test.mjs` (`RT-4`) |
| **کلاب دوستانهٔ ۵v۵ (تب ایزوله، درفت، وتو و مدال‌ها)** | `public/js/lobby/*` (`balancer`, `banner`, `draft`, `matches`, `medals`, `players`, `series`, `strats`, `teams`) | `public/css/pages/lobby.css` · `public/css/tokens.css` | `server/routes/lobby.routes.js` · `public.routes.js` · `server/services/sheets-store.js` *(Barrel)* · `sheets-store/*` | قفل `allowPublicUser: false` · `public/assets/aistudio/*` · لوگوهای بهاره/فرتنگ |
| **پنل ادمین، لینک دعوت `CS2L-` و Observability پایپ‌لاین** | `public/admin.html` · `public/js/admin/admin-app.js` | `public/css/pages/admin.css` | `server/routes/lobby.routes.js` (`/api/admin/lobby-links/*`, telemetry) · `server/services/pipeline-telemetry.js` | `/admins/{uid}` در `firestore.rules` · `GET /api/health` |
| **سئو، صفحات عمومی، لندینگ `v5.0`، `/sample` و ۶×۲ صفحهٔ تخصصی** | `public/landing.html` · `public/feature-page.html` · `public/sample.html` · `public/about.html` · `public/privacy.html` · `public/js/landing.js`, `sample.js`, `legal.js` | `public/css/landing.css` · `public/css/pages/sample.css` · `public/css/pages/legal.css` | `server/routes/pages.routes.js` · `server/seo/*` (`meta`, `schemas`, `sitemap`, `ssr-pages`, `landing-slots`, `feature-slots`, `legal-slots`, `sample-slots`) | `public/assets/seo/v5-*.webp` · `public/robots.txt` · `sitemap.xml` (`hreflang`) · بودجه CWV `<= 140 KB` |
| **استقرار خودمیزبان (`Docker`, `Redis`, `Caddy`)** | — | — | `server/services/queue-adapter.js` · `server/services/demo-pipeline/decompress.js` · `server/config/env.js` | `deploy/Dockerfile`, `docker-compose.yml`, `Caddyfile` · `.env.example` · `docs/guides/SELF_HOSTING_GUIDE.md` |
| **دوزبانه‌سازی (`i18n` فارسی/انگلیسی)** | `public/i18n/i18n.js` (`۳٬۰۷۰` کلید / `۵۳` فضای نام) · `public/i18n/locales/template.js` | `public/css/base.css` (منطق دوجهته `RTL`/`LTR`) | `server/locales/registry.js` (`۱۹۸` کلید `fa`/`en`) | `scripts/validate-i18n.mjs` (`npm run i18n:check`) · `docs/guides/I18N_CONTRIBUTING.md` |
| **PWA، کش آفلاین و هدرهای امنیتی / تست نفوذ** | `public/sw.js` (`v111` / `۸۴` asset — ۱۰۰٪ `/public/js/`) · `public/manifest.webmanifest` | — | `server/middleware/security-headers.js` · `server/middleware/rate-limit.js` · `server.js` | `security_redteam_test.mjs --strict` (`35/35`) · `npm run build` / `npm run lint` |

### مرجع سریع تست و اعتبارسنجی
- **قرارداد کامل بک‌اند، فرانت‌اند، رادار، `v4.0`/`v5.0` و امنیت:** `node demo-extractor/tests/smoke_contract_test.mjs --strict` *(۱۸۸ بررسی)*
- **تست نفوذ خودکار Red-Team (`RT-1..RT-8`):** `node demo-extractor/tests/security_redteam_test.mjs --strict` *(۳۵ بررسی — صفر یافته)*
- **کالیبراسیون `TTD` و قرارداد دوگانهٔ اسکیمای `v4.0`/`v5.0`:** `node demo-extractor/tests/calibration_audit_test.mjs --max-mae=434.5 --max-fp-rate=0` و `node demo-extractor/tests/v5_schema_contract_test.mjs`
- **قوانین امنیتی Firestore (شامل `/vault/*` و TTL `pending_imports`):** `bun test firestore.rules.test.ts` *(۱۱ تست / ۱۲۷ assertion)*
- **هم‌سانی کلیدهای ترجمه (`fa`/`en`، HTML و سرور):** `npm run i18n:check` *(کلاینت `3070` / سرور `198`)*
- **بررسی سینتکس کل فایل‌های JS و قوانین ESLint:** `npm run build` و `npm run lint` *(همراه با `eslint firestore.rules` — `135` فایل JS)*
