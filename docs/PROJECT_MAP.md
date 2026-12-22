# نقشهٔ جامع معماری پروژهٔ `MatchMind CS2` (`PROJECT_MAP.md`)

> **وضعیت سند:** 🟢 فعال — همگام با ساختار واقعی مخزن پس از تکمیل فاز ۳ نقشهٔ راه `v3.0`  
> **زبان محصول:** دوزبانه (`fa` راست‌به‌چپ / `en` چپ‌به‌راست)  
> **سرویس‌ورکر فعال:** `cs2-lobby-pwa-v50` (`/public/sw.js`)  
> **مستندات مکمل:** [`/docs/DOCS_INDEX.md`](./DOCS_INDEX.md) · [`/STATUS.md`](../STATUS.md) · [`/docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./guides/OAUTH_PRODUCTION_GUIDE.md) · [`/docs/guides/I18N_CONTRIBUTING.md`](./guides/I18N_CONTRIBUTING.md)

---

## ۱. اهداف محصول و دو فضای کاملاً ایزوله

**MatchMind CS2** یک پلتفرم حرفه‌ای تحلیل دمو (`.dem` / `.dem.bz2`) و مربی‌گری هوشمند **Counter-Strike 2** است که به‌صورت آگاهانه دو فضای کاملاً جداگانه را بدون نشت داده بین آن‌ها ارائه می‌دهد:

| فضا | مخاطب و احراز هویت | محل نگهداری داده‌ها | اصول جداسازی و محدودیت‌ها |
| :--- | :--- | :--- | :--- |
| **۱. فضای تحلیل فردی (`Personal Demo Analytics` / `solo_pro`)** | هر بازیکن CS2 از طریق **Google Sign-In** (شناسهٔ `fb_*` / `public_user`) | **Cloud Firestore** (`/users/{uid}`، `goals`، `matches`، `vault/gemini`) + پوشهٔ شخصی **`CS2 Data`** در **Google Drive** خود کاربر (`drive.file`، توکن صرفاً در RAM) | هیچ دسترسی به داده‌ها یا کپی کلاب ۵v۵ ندارد؛ `POST /api/lobby` با قفل `allowPublicUser: false` برای کاربران عمومی بسته است و کانتکست مربی هوشمند در حالت `solo_pro` کاملاً از اصطلاحات کلاب ۵v۵ پاکسازی می‌شود. |
| **۲. کلاب دوستانهٔ ۵v۵ (`5v5 Community Club Showcase`)** | اعضای دعوت‌شده/تأییدشدهٔ کلاب (شناسهٔ تیم‌ها: بهاره و فرتنگ) و مدیران سیستم | **Google Sheets / Drive** تحت مدیریت ادمین (سرویس `sheets-store` با لینک دعوت `CS2L-`) | صرفاً توسط اعضای رسمی (`isLobbyMember`) و ادمین قابل نوشتن است؛ نمای عمومی فقط به‌شکل ویترین خواندنی/نمایشی ارائه می‌شود و توکن یا اطلاعات شخصی کاربران عمومی هرگز وارد آن نمی‌شود. |

### اصول غیرقابل‌مذاکرهٔ معماری
- **Zero Secrets in Browser:** هیچ کلید سرور، API Key عمومی یا کلید شخصی Gemini (BYOK) در `localStorage` یا `sessionStorage` ذخیره نمی‌شود.
- **RAM-Only Google Drive Token:** توکن دسترسی `drive.file` صرفاً در حافظهٔ رم مرورگر نگه داشته می‌شود (`45s` بافر انقضا، تمدید خودکار پس‌زمینه، پاکسازی کامل در خروج و لغو پاسخ اگر کاربر حین تمدید عوض شود).
- **Zero-Hallucination Coaching:** مربی هوشمند و بنچمارک رنک در صورت نبود دادهٔ کافی (۰ مسابقه، ۱ دمو برای الگوی عمیق یا کمتر از ۴ کلاچ) حدس نمی‌زنند و صادقانه کمبود نمونه را اعلام می‌کنند.
- **Strict Tenant Isolation:** رمزنگاری کلیدهای BYOK با `AES-256-GCM + AAD` مقید به `uid` کاربر است؛ قوانین `firestore.rules` از الگوی Master Deny تبعیت می‌کنند.

---

## ۲. دیاگرام متنی جریان داده‌ها (Architecture & Data Flow)

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        مرورگر کاربر (Browser / PWA)                        │
│  landing.html · sample.html · app.html (SPA) · admin.html · feature/legal  │
│  - Firebase Web SDK (Google Sign-In / email_verified)                      │
│  - Google Identity Services (GIS) -> drive.file token [RAM ONLY]           │
│  - i18n (fa RTL / en LTR) + Service Worker (cs2-lobby-pwa-v50)             │
│  - Radar Canvas Engine (/public/radar-map.js — IIFE/UMD)                   │
└───────────────┬───────────────────────────────────┬────────────────────────┘
                │ ID Token / HttpOnly Session       │ Direct Drive API
                │ JSON / SSE / Multipart Upload     │ (Bearer RAM Token)
                ▼                                   ▼
┌───────────────────────────────────┐   ┌────────────────────────────────────┐
│  سرور Express (server.js — 90 خط)  │   │  Google Drive شخصی کاربر            │
│  ├─ Security Headers & Global RL  │   │  پوشه: "CS2 Data"                  │
│  ├─ Auth Guards (requirePlayer /  │   │  ├─ ایندکس مسابقات و امتیاز        │
│  │   requireAdminOrPlayer)        │   │  └─ خروجی JSON دموها (overview/deep)│
│  ├─ SSR & SEO (/server/seo/*)     │   └────────────────────────────────────┘
│  └─ 9 Route Modules (/api/*)      │
└───────┬─────────────┬─────────────┼──────────┬─────────────────┬───────────┘
        │             │             │          │                 │
        ▼             ▼             ▼          ▼                 ▼
┌──────────────┐ ┌──────────────┐ ┌────────┐ ┌──────────────┐ ┌──────────────┐
│ Cloud        │ │ Demo         │ │ Quota  │ │ Gemini AI    │ │ Google       │
│ Firestore    │ │ Extractor    │ │ & BYOK │ │ API          │ │ Sheets/Drive │
│ (rules v2)   │ │ Node/Python  │ │ Engine │ │ (SSE + JSON) │ │ (کلاب ۵v۵)   │
├──────────────┤ ├──────────────┤ ├────────┤ ├──────────────┤ ├──────────────┤
│ /users/{uid} │ │ Magic Bytes  │ │ UTC    │ │ Key priority:│ │ tabs, roster │
│ /goals/*     │ │ & BZ2 Bomb   │ │ daily  │ │ 1) User BYOK │ │ teams, veto  │
│ /matches/*   │ │ Guards       │ │ buckets│ │    (AES-GCM  │ │ matches,     │
│ /system/*    │ │ Bounded FIFO │ │ Refund │ │    + AAD)    │ │ medals,      │
│  (membership,│ │ Queue        │ │ on err │ │ 2) Site Key  │ │ invites      │
│   quota)     │ │ node_pipeline│ │        │ │    (quota)   │ │ (CS2L-)      │
│ /vault/gemini│ │ web_pipeline │ │        │ │              │ │              │
│ /admins/{uid}│ │ -> JSON      │ │        │ │ Zero-Leak    │ │ Isolated     │
└──────────────┘ └──────────────┘ └────────┘ │ err handler  │ │ from public  │
                                             └──────────────┘ └──────────────┘
```

### خلاصهٔ ۶ مسیر اصلی داده
1. **ورود و نشست (`Auth -> Session`):** کاربر با Google Sign-In در Firebase احراز هویت می‌شود ← توکن به `POST /api/auth/google` ارسال می‌شود ← نشست `HttpOnly` ایجاد و در هر درخواست از طریق `server/middleware/auth.js` بررسی می‌شود.
2. **پروفایل، اهداف و خلاصهٔ مسابقات فردی (`Firestore`):** اسناد `/users/{uid}`، `/users/{uid}/goals/{goalId}` و `/users/{uid}/matches/{matchId}` تحت قوانین `firestore.rules` (ایزوله‌سازی کامل مالک) نگهداری می‌شوند؛ `/system/membership` و `/system/quota` صرفاً توسط سرور/ادمین قابل نوشتن هستند.
3. **آرشیو دموهای شخصی (`Google Drive`):** فایل‌های JSON دمو و ایندکس مسابقات توسط `public/js/core/drive/` (زیرماژول‌های `drive-auth.js`، `drive-fs.js`، `drive-index.js`) مستقیماً در پوشهٔ `CS2 Data` گوگل درایو کاربر خوانده/نوشته می‌شوند.
4. **استخراج و تحلیل دمو (`Demo Pipeline`):** فایل `.dem`/`.dem.bz2` (آپلود قطعه‌ای یا لینک URL) از گاردهای امنیتی `demo-security.js` (Magic Header و ضدبمب BZ2) و صف محدود FIFO (`demo-queue.js`) عبور کرده و توسط `demo-pipeline/` (موتور `node_pipeline.mjs` یا `web_pipeline.py`) به JSONهای `overview` و `deep` و گزارش فوری (`buildInstantDemoCoachReport`) تبدیل می‌شود.
5. **سهمیهٔ روزانه و BYOK (`Quota/BYOK -> Gemini`):** درخواست‌های هوش مصنوعی (`ai.routes.js`) ابتدا کلید رمزنگاری‌شدهٔ BYOK کاربر (`vault/gemini` با `AES-256-GCM + AAD`) را بررسی می‌کنند؛ در صورت نبود یا فعال‌نبودن، سهمیهٔ روزانهٔ UTC (`quota.js`) کنترل و در صورت خطای بالادستی برگشت (`refund`) داده می‌شود.
6. **کلاب دوستانهٔ ۵v۵ (`Google Sheets`):** تمام داده‌های تیم‌های بهاره/فرتنگ، درفت، وتو، مدال‌ها و لینک‌های دعوت `CS2L-` از طریق `server/services/sheets-store/` مدیریت می‌شوند و در تب جداگانهٔ کلاب نمایش داده می‌شوند.

---

## ۳. درخت واقعی پوشه‌ها و فایل‌های پروژه (پس از فاز ۳)

*(خارج از پوشه‌های سیستمی/تولیدی `node_modules/`، `.git/`، `dist/`، `.aistudio/`، `.venv/` و `demo-extractor/vendor/`.)*

```text
/
├── README.md                              # معرفی کوتاه دوزبانه، دستورات اجرا و لینک مستندات
├── STATUS.md                              # نقشهٔ راه v3.0 و لاگ زندهٔ پیشرفت (۲۹/۳۴ تا پایان فاز ۳)
├── package.json · bun.lock                # وابستگی‌ها و اسکریپت‌های dev / build / lint / i18n:check
├── eslint.config.mjs                      # تنظیمات ESLint (از جمله firestore.rules)
├── .env.example                           # الگوی متغیرهای محیطی (بدون کلید واقعی)
├── metadata.json · favicon.ico            # متادیتای برنامه و آیکون ریشه
├── firebase-applet-config.json            # تنظیمات کلاینت پروژهٔ Firebase
├── firebase-blueprint.json                # طرحوارهٔ مرجع Firestore
├── firestore.rules                        # قوانین امنیتی Firestore v2 (۴۸۴ خط)
├── firestore.rules.test.ts                # تست قوانین امنیتی Firestore
├── server.js                              # نقطهٔ ورود نازک Express (۹۰ خط)
│
├── scripts/
│   ├── check-syntax.mjs                   # بررسی سینتکس تمام فایل‌های JS پروژه (۹۷ فایل)
│   └── validate-i18n.mjs                  # ممیزی تطابق دوزبانه fa/en (کلاینت، HTML، سرور)
│
├── docs/
│   ├── DOCS_INDEX.md                      # فهرست جامع مستندات و قوانین نگهداری
│   ├── PROJECT_MAP.md                     # همین سند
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
│   │   ├── maps.js                        # نرمال‌سازی یکپارچه اسلاگ/نام مپ (۴۵ خط)
│   │   └── rank-benchmarks.js             # جداول مرجع بنچمارک رنک و نقش
│   ├── locales/
│   │   └── registry.js                    # کلیدهای ترجمه سمت سرور (۱۱۲ کلید fa/en — ۴۷۶ خط)
│   ├── middleware/
│   │   ├── auth.js                        # گاردهای احراز هویت و تفکیک نقش (۵۷۰ خط)
│   │   ├── rate-limit.js                  # محدودکننده نرخ درخواست IP/کاربر (۱۴۰ خط)
│   │   └── security-headers.js            # هدرهای امنیتی، ۴۰۴ و مدیریت خطای مرکزی (۴۳ خط)
│   ├── routes/
│   │   ├── pages.routes.js                # صفحات SSR/HTML، ریدایرکت ۳۰۱ و PWA (۲۰۲ خط)
│   │   ├── public.routes.js               # مسیرهای عمومی، نمونه دمو، Steam و داده کلاب (۲۰۵ خط)
│   │   ├── auth.routes.js                 # ورود گوگل/پلیر، سشن، خروج و تغییر رمز (۲۵۸ خط)
│   │   ├── quota-byok.routes.js           # وضعیت سهمیهٔ UTC و مدیریت کلید BYOK (۱۹۹ خط)
│   │   ├── vault.routes.js                # خواندن/ذخیرهٔ vault رمزنگاری‌شده و حذف حساب (۱۰۵ خط)
│   │   ├── lobby.routes.js                # عملیات کلاب ۵v۵ و مشاورهٔ درفت (۶۲۸ خط)
│   │   ├── demo.routes.js                 # آپلود قطعه‌ای، لینک URL، استخراج و کش دمو (۱٬۲۳۹ خط)
│   │   ├── personal.routes.js             # ریکپ، بنچمارک رنک، مپ‌ادوایس، اهداف و پروفایل (۵۷۷ خط)
│   │   └── ai.routes.js                   # تحلیل هوشمند بازیکن و چت SSE مربی (۱٬۶۱۸ خط)
│   ├── seo/
│   │   ├── meta.js · schemas.js · sitemap.js · ssr-pages.js
│   │   └── landing-slots.js · feature-slots.js · legal-slots.js · sample-slots.js
│   └── services/
│       ├── byok.js                        # رمزنگاری AES-256-GCM + AAD، ماسک و خطایابی (۴۹۸ خط)
│       ├── demo-queue.js                  # صف محدود FIFO دموها (۱۲۰ خط)
│       ├── demo-security.js               # بررسی Magic Header و ضدبمب BZ2 (۲۷۸ خط)
│       ├── gemini.js                      # کلاینت Gemini با اولویت BYOK/Site Key (۱۰۵ خط)
│       ├── map-advice.js                  # تحلیل شخصی مپ و پیشنهاد Pick/Ban (۱٬۰۳۸ خط)
│       ├── quota.js                       # موتور سهمیهٔ روزانه UTC و refund (۲۹۰ خط)
│       ├── rank-engine.js                 # محاسبهٔ ۹ متریک بنچمارک رنک (۴۸۷ خط)
│       ├── steam.js                       # حل‌وفصل SteamID64 و پروفایل Steam (۶۲۰ خط)
│       ├── user-vault.js                  # ذخیرهٔ ایمن پروفایل/کلیدهای کاربر (۶۲۷ خط)
│       ├── ai-context.js                  # ♻️ Barrel نازک (۲۱ خط)
│       ├── ai-context/
│       │   ├── calibration-policy.js      # کالیبراسیون، radarFocus و سیاست پاسخ (۴۹۴ خط)
│       │   ├── trends-comparison.js       # روند چندمسابقه‌ای و مقایسهٔ دوگانه (۷۳۹ خط)
│       │   └── chat-context.js            # کانتکست چت‌بات و حالت solo_pro (۱٬۱۲۴ خط)
│       ├── demo-insights.js               # ♻️ Barrel نازک (۴۶ خط)
│       ├── demo-insights/
│       │   ├── normalizers.js             # نرمال‌سازی اسلاگ، lookup و تیم‌ها (۴۳۶ خط)
│       │   ├── queries.js                 # پرس‌وجوهای dossier و آرشیو خام (۹۳۲ خط)
│       │   ├── coaching.js                # سیگنال مربی‌گری و radarHotspots (۱٬۷۹۴ خط)
│       │   └── recaps.js                  # ریکپ شخصی و گزارش فوری دمو (۱٬۴۳۶ خط)
│       ├── demo-pipeline.js               # ♻️ Barrel نازک (۲۷ خط)
│       ├── demo-pipeline/
│       │   ├── job-store.js               # مدیریت jobs، TTL و cleanup (۲۸۹ خط)
│       │   ├── preview-builder.js         # تطبیق بازیکن و ساخت preview (۶۰۰ خط)
│       │   ├── runner.js                  # اجرای Node/Python و دانلود URL (۷۵۵ خط)
│       │   └── drive-archiver.js          # آپلود و ثبت آرشیو در Drive (۵۲۱ خط)
│       ├── sheets-store.js                # ♻️ Barrel نازک (۳۸ خط)
│       └── sheets-store/
│           ├── constants.js               # ثابت‌های تب/هدر/تیم/مپ (۱۳۸ خط)
│           ├── medals-goals.js            # مدال‌ها، اهداف و خلاصهٔ فردی (۶۳۸ خط)
│           ├── invites.js                 # لینک دعوت CS2L- و امنیت اکانت (۱۴۰ خط)
│           ├── memory-store.js            # مخزن حافظهٔ موقت و localDemoFiles (۷۲۰ خط)
│           └── google-api.js              # ارتباط HTTP با Sheets/Drive (۲٬۲۴۵ خط)
│
├── public/
│   ├── landing.html · app.html · admin.html · sample.html
│   ├── feature-page.html · about.html · privacy.html
│   ├── manifest.webmanifest · robots.txt · sw.js (v50) · favicon.ico
│   ├── apple-touch-icon.png · pwa-192x192.png · pwa-512x512.png · pwa-maskable-512x512.png
│   ├── firebase-client.js                 # مقداردهی Firebase کلاینت
│   ├── personal-map-advice.js             # منطق کلاینت Pick/Ban مپ‌های شخصی
│   ├── radar-map.js                       # موتور رادار ۲بعدی (۲٬۵۷۷ خط — IIFE یکپارچه)
│   ├── sample/mirage-sample.json          # دمو نمونهٔ تعاملی صفحهٔ /sample
│   ├── i18n/
│   │   ├── i18n.js                        # موتور ترجمه دوزبانه (۵٬۰۲۴ خط — ۲٬۲۵۴ کلید در ۳۶ namespace)
│   │   └── locales/template.js            # الگوی افزودن زبان جدید
│   ├── css/
│   │   ├── tokens.css · base.css · shell.css · landing.css · tour.css
│   │   └── pages/ (admin, coach, dashboard, legal, lobby, maps, matches, sample, settings, upload).css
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
│       │   ├── maps-meta.js               # helper مشترک مپ‌های فرانت‌اند (۸۸ خط)
│       │   ├── drive.js                   # ♻️ Barrel نازک (۲۳ خط)
│       │   └── drive/
│       │       ├── drive-auth.js          # توکن RAM و تمدید پس‌زمینه (۷۳۹ خط)
│       │       ├── drive-fs.js            # پوشه CS2 Data، Picker و عملیات فایل (۸۵۸ خط)
│       │       └── drive-index.js         # ایندکس مسابقات و امتیاز (۱٬۱۴۱ خط)
│       ├── components/
│       │   └── chat-widget.js · date-picker.js · goal-card.js · header.js · onboarding-modal.js · quota-bar.js · workspace-tour.js
│       ├── lobby/
│       │   └── balancer.js · banner.js · draft.js · matches.js · medals.js · players.js · series.js · teams.js
│       └── pages/
│           ├── coach.js · dashboard.js · legal.js · maps.js · sample.js · upload.js
│           ├── matches.js                 # کنترلر mount و Barrel (۸۳۶ خط)
│           ├── matches/
│           │   ├── matches-data.js        # فیلتر، مرتب‌سازی، متریک و ریکپ محلی (۳۶۵ خط)
│           │   └── matches-views.js       # آرشیو، کارت‌های ساید و ۶ زیرتب جزئیات (۷۷۶ خط)
│           ├── settings.js                # کنترلر mount و Barrel (۱٬۰۰۶ خط)
│           └── settings/
│               └── settings-tabs.js       # رندر خالص ۴ تب profile/drive/byok/lobby (۸۴۸ خط)
│
└── demo-extractor/
    ├── README.md · requirements.txt · schema.json
    ├── setup.bat · run-extractor.bat
    ├── node_pipeline.mjs                  # پایپ‌لاین Node.js استخراج دمو (۵٬۳۷۵ خط)
    ├── web_pipeline.py · extractor.py · ai_export_builder.py
    ├── map_callouts.mjs                   # نگاشت calloutهای مپ روی رادار
    ├── fast_bz2.c · fast_bz2.py · fast_bz2_native
    ├── ibzip2_fast.cpp · ibzip2_fast
    ├── Schema for AI/
    │   ├── AI_MASTER_PROMPT.md
    │   ├── cs2-ai-overview.schema.json
    │   └── cs2-ai-deep.schema.json
    └── tests/
        ├── ACCURACY_CHECKLIST_AND_BASELINE.md
        ├── smoke_contract_test.mjs        # مجموعه تست قراردادی (۹۸ بررسی)
        └── fixtures/
            ├── inferno_regulation_reference.parsed.json
            └── mirage_ot_reference.parsed.json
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
| **دوزبانه‌سازی (`i18n` فارسی/انگلیسی)** | `public/i18n/i18n.js` · `public/i18n/locales/template.js` | `public/css/base.css` (منطق دوجهته `RTL`/`LTR`) | `server/locales/registry.js` | `scripts/validate-i18n.mjs` (`npm run i18n:check`) · `docs/guides/I18N_CONTRIBUTING.md` |
| **PWA، کش آفلاین و امنیت پایهٔ HTTP** | `public/sw.js` (`v50`) · `public/manifest.webmanifest` · آیکون‌های `pwa-*.png` | — | `server/middleware/security-headers.js` · `server/middleware/rate-limit.js` · `server.js` | `scripts/check-syntax.mjs` (`npm run build` / `npm run lint`) |

### مرجع سریع تست و اعتبارسنجی
- **قرارداد کامل بک‌اند، فرانت‌اند، رادار، BYOK و امنیت:** `node demo-extractor/tests/smoke_contract_test.mjs --strict` *(۹۸ بررسی)*
- **هم‌سانی کلیدهای ترجمه (`fa`/`en`، HTML و سرور):** `npm run i18n:check`
- **بررسی سینتکس کل فایل‌های JS:** `npm run build` *(اجرای `scripts/check-syntax.mjs`)*
- **بررسی سینتکس + قوانین Firestore:** `npm run lint` *(همراه با `eslint firestore.rules`)*

