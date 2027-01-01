# نقشهٔ جامع معماری پروژهٔ `MatchMind CS2` (`PROJECT_MAP.md`)

> **وضعیت سند:** 🟢 فعال — همگام با معماری تکمیل‌شدهٔ **`v8.2`** (**`۲۱ / ۲۱ ✅`**) + **`v8.1`** (**`۱۶ / ۱۶ ✅`**) + **`v8.0`** (**`۴۷ / ۴۷ ✅`**) + **`v7.1`** (**`۱۱ / ۱۱ ✅`**) + **`v7.0`** (**`۴۲ / ۴۲ ✅`**)  
> **زبان محصول:** دوزبانه (`fa` راست‌به‌چپ / `en` چپ‌به‌راست)  
> **سرویس‌ورکر فعال:** `cs2-lobby-pwa-v216` (`/public/sw.js`)  
> **مستندات مکمل:** [`/docs/DOCS_INDEX.md`](./DOCS_INDEX.md) · [`/STATUS.md`](../STATUS.md) · [`/docs/archive/V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md`](./archive/V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md) · [`/docs/archive/V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md`](./archive/V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md) · [`/docs/archive/V8_2_GOLDEN_E2E_NUKE_R6.md`](./archive/V8_2_GOLDEN_E2E_NUKE_R6.md) · [`/docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md`](./archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md) · [`/docs/archive/STATUS_V8.md`](./archive/STATUS_V8.md) · [`/docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./archive/V7_1_SPATIAL_NAV_GRID_SPEC.md) · [`/docs/archive/STATUS_V7.md`](./archive/STATUS_V7.md) · [`/docs/archive/STATUS_V6.md`](./archive/STATUS_V6.md) · [`/docs/archive/STATUS_V5.md`](./archive/STATUS_V5.md) · [`/docs/AUDIT_NUKE_ANUBIS.md`](./AUDIT_NUKE_ANUBIS.md) · [`/docs/guides/SELF_HOSTING_GUIDE.md`](./guides/SELF_HOSTING_GUIDE.md) · [`/docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./guides/OAUTH_PRODUCTION_GUIDE.md) · [`/docs/guides/I18N_CONTRIBUTING.md`](./guides/I18N_CONTRIBUTING.md)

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
│  - i18n (fa RTL / en LTR — 3608/57ns) + SW (cs2-lobby-pwa-v216)            │
│  - Radar & 64Hz MMR1 Replay + incident_frame_v2 (<=12s,<=64KB)             │
│  - CoachSceneContext, Verdicts UI, Audit & Strat Board v2.1 (SVG/2D/Locks) │
└───────────────┬───────────────────────────────────┬────────────────────────┘
                │ ID Token / HttpOnly Session       │ Direct Drive API
                │ JSON / SSE / Multipart Upload     │ (Bearer RAM Token)
                ▼                                   ▼
┌───────────────────────────────────┐   ┌────────────────────────────────────┐
│  سرور Express (server.js — 141 خط)│   │  Google Drive شخصی کاربر            │
│  ├─ Strict CSP, CSRF & Rate-Limit │   │  پوشه: "CS2 Data"                  │
│  ├─ route-policy (4 Access Levels)│   │  ├─ ایندکس مسابقات (analyzer 7.0.0) │
│  ├─ input-guard + SSR / SEO Pages │   │  ├─ خروجی JSON (overview / deep)   │
│  └─ 11 Route Modules (/api/*)     │   │  ├─ replay.bin.gz (MMR1 @ 64Hz)   │
│                                   │   │  └─ lineups.json · strats.json v2  │
└───────┬─────────────┬─────────────┼──────────┬─────────────────┬───────────┘
        │             │             │          │                 │
        ▼             ▼             ▼          ▼                 ▼
┌──────────────┐ ┌──────────────┐ ┌────────┐ ┌──────────────┐ ┌──────────────┐
│ Cloud        │ │ Demo, Tacti- │ │ Quota  │ │ Unified AI   │ │ Google       │
│ Firestore    │ │ cal & Sync   │ │ & BYOK │ │ Coach & Tools│ │ Sheets/Drive │
│ (rules v2)   │ │ Pipeline v8.2│ │ Engine │ │ (Master 8.2) │ │ (کلاب ۵v۵)   │
├──────────────┤ ├──────────────┤ ├────────┤ ├──────────────┤ ├──────────────┤
│ /users/{uid} │ │ Model C v2   │ │ UTC    │ │ Allowlisted  │ │ tabs, roster │
│ /goals/*     │ │ verdict_eng  │ │ daily  │ │ 6 Tools      │ │ teams, veto  │
│ /todos/*     │ │ 171 zones /  │ │ buckets│ │ (<=4 hops +  │ │ matches,     │
│ /matches/*   │ │  94 walls    │ │ Refund │ │  HITL +      │ │ medals,      │
│ /pending_    │ │ critical_    │ │ on err │ │  actual-inv  │ │ strats v2    │
│   imports/*  │ │   moments[]  │ │        │ │  verdicts +  │ │ + Insights,  │
│ /vault/gemini│ │ queue-adapter│ │ BYOK / │ │  <<UNTRUSTED │ │ invites      │
│ /vault/sync  │ │ providers/*  │ │ Site   │ │    _DATA>>)  │ │ (CS2L-)      │
│ /system/*    │ │ match_hash   │ │ Key    │ │ Zero-Leak    │ │ No Public Wr │
└──────────────┘ └──────────────┘ └────────┘ └──────────────┘ └──────────────┘
```

### خلاصهٔ ۶ مسیر اصلی داده
1. **ورود، نشست و گارد سیاست‌محور HTTP (`Auth -> route-policy -> input-guard`):** کاربر با Google Sign-In در Firebase احراز هویت می‌شود ← توکن به `POST /api/auth/google` ارسال می‌شود ← نشست `HttpOnly` ایجاد و تمام routeهای حساس از طریق `server/middleware/route-policy.js` (`public_read` / `solo_owner` / `club_member` / `club_admin`) و `input-guard.js` (رد فیلد ناشناس، ضد Prototype Pollution) کنترل می‌شوند؛ هدرهای CSP بدون `unsafe-inline` و CSRF نیز از `security-headers.js` اعمال می‌شوند.
2. **پروفایل، اهداف، تمرین‌ها و صندوق‌های رمزنگاری‌شده (`Firestore`):** اسناد `/users/{uid}`، `goals`، `todos`، `matches`، `pending_imports` (با سقف TTL ۷ روز)، `vault/gemini` و `vault/sync` تحت قوانین `firestore.rules` (الگوی Master Deny — `14/14` تست و `257 expect()`) نگهداری می‌شوند؛ `/system/membership` و `/system/quota` صرفاً توسط سرور/ادمین قابل نوشتن هستند.
3. **آرشیو دموها، `replay.bin.gz` و تخته تاکتیک `v2` (`Google Drive`):** فایل‌های `overview.json`، `deep.json`، `replay.bin.gz` (دیکد بومی `MMR1 @ 64Hz` + `critical_moments[]` پیش‌محاسبه‌شده با `good_play` و سوئیچ خودکار طبقهٔ `upper/lower` در `radar-map.js`)، `lineups.json` و `strats.json` (`strat.schema.v2`) مستقیماً توسط `public/js/core/drive/` (با توکن RAM-only و کنترل نسخهٔ کش `INSIGHTS_ANALYZER_VERSION = '7.0.0'`) در پوشهٔ `CS2 Data` گوگل درایو کاربر مدیریت می‌شوند.
4. **استخراج `v7.0`، درک تاکتیکی، `Model C v2` و موتور احکام (`Demo Pipeline & Play Verdict Engine`):** دموهای دستی یا Auto-Sync از `providers/registry.js` (`Steam`, `FACEIT/ESEA`, `Renown`, `Gamers Club`, `Esportal`) از فیلتر SSRF، `demo-security.js`، `decompress.js`، `queue-adapter.js` و `match-dedupe.js` عبور کرده و در `node_pipeline.mjs` علاوه بر کالیبراسیون `TTD`، ریتینگ ۵ستونی، `win_prob_table v6.0`، اسنپ‌شات سبک مرگ/پرتاب (`victim_active_weapon` و `throw_snapshot`) و حذف کامل `expire_as_detonate` (`10.5s`/`12s`)، با کمک `map_tactics/` (`9` مپ، `94` دیوار انسداد با `height_band`)، `map_callouts.mjs` (`171` زون با `nearest_callout <= 180u`)، `tactical_geometry.mjs`، `tactical_behavior.mjs`، **`Model C v2.0.0`** (`utility_effectiveness.mjs`)، `verdict_engine.mjs` (`7.0.0` با ۲۲ کد اشتباه/کار درست فردی و تیمی) و `critical_moments.mjs` (سهمیه‌بندی‌شده) تحلیل می‌شوند.
5. **بافت مشترک، مستر پرامپت واحد مربی `v8.2.0` و صحنهٔ واقعی فریز‌شده (`Frozen Scene & Minimal Delta Patch v8.2`):** هر سؤال یا کلیک مستقیم روی `[data-mistake-strat]`/`[data-mistake-ask]` ابتدا هیدراتاسیون `replay.bin.gz` را اجبار می‌کند (در نبود آن `422 REPLAY_FRAMES_REQUIRED` بدون صحنهٔ جعلی ۱نفره)، یک پنجرهٔ تطبیقی `incident_frame_v2` (`<= 12s`, `<= 64 KB`) با نمونه‌برداری کلیدفریم‌محور می‌سازد و آن را به مستر پرامپت `coach-master-prompt.js` (`8.2.0` با مرزبندی `<<UNTRUSTED_DATA>>` و ایزوله‌سازی `solo_pro`) و ابزار `propose_tactical_delta` می‌فرستد. `scene-grounding.js` (`isFrozenStrictMode`) و `delta-patch-validator.js` ۴ قفل غیرقابل‌تغییر (حریفان، موجودی واقعی، یوتیلیتی/بمب فعال، هندسه/`A*`) را اعمال می‌کنند؛ `direct-scene-coach.js` (`1.0.0`) و `strat-compiler.js` (`1.5.0`) بدون هیچ بازنویسی صحنه یا fallback کور `x > 512` (`strat-handoff-compiler.js` `1.1.0`) فقط وصله‌های تأییدشدهٔ تیم خودی را روی کپی `Before` فریز‌شده می‌نشانند و کلاینت (`strat-board.js` در `SVG` و `Canvas 2D`) نام واقعی بازیکن، نشان نقش، رنگ‌های `CT`/`T`، مخروط `FOV` واقعی، نشان قفل و راهنمای ۴ قفل را رندر می‌کند.
6. **کلاب دوستانهٔ ۵v۵ (`Google Sheets`):** تمام داده‌های تیم‌های بهاره/فرتنگ، درفت، وتو، تخته تاکتیک ۵نقشه و الگوهای پرتکرار کلاب (`buildClubStratInsights`)، مدال‌ها، کارت JPEG و لینک‌های دعوت `CS2L-` از طریق `server/services/sheets-store/` مدیریت می‌شوند و با قفل `allowPublicUser: false` از فضای شخصی ایزوله هستند.

---

## ۳. درخت واقعی پوشه‌ها و فایل‌های پروژه (`v8.2` — `۲۱ / ۲۱ ✅`)

*(خارج از پوشه‌های سیستمی/تولیدی `node_modules/`، `.git/`، `dist/`، `.aistudio/`، `.venv/`، `demo-extractor/vendor/` و `demo-extractor/tests/fixtures/raw/`.)*

```text
/
├── AGENTS.md                              # نقطهٔ ورود هوش مصنوعی، خطوط قرمز و گیت تأیید
├── README.md                              # معرفی دوزبانه، معماری و دستورات اجرا/تست
├── STATUS.md                              # ردیاب تمیز پس از بستن v8.0، v8.1 و v8.2 (آرشیو در docs/archive/)
├── package.json                           # وابستگی‌ها و اسکریپت‌های dev / build / lint / i18n:check / demos:fetch
├── eslint.config.mjs                      # تنظیمات ESLint (از جمله firestore.rules)
├── .env.example                           # الگوی متغیرهای محیطی (بدون راز)
├── metadata.json · favicon.ico            # متادیتای برنامه و آیکون ریشه
├── firebase-applet-config.json            # تنظیمات کلاینت پروژهٔ Firebase
├── firebase-blueprint.json                # طرحوارهٔ مرجع Firestore (شامل todos و pending_imports)
├── firestore.rules                        # قوانین امنیتی Firestore v2 (۷۸۳ خط — Master Deny + vault + TTL 7d)
├── firestore.rules.test.ts                # تست قوانین امنیتی Firestore (۱۴ تست / ۲۵۷ expect() موفق)
├── server.js                              # نقطهٔ ورود نازک Express + سلامت /api/health (۱۴۱ خط)
│
├── deploy/                                # پکیج استقرار خودمیزبان
│   ├── Dockerfile                         # تصویر چندمرحله‌ای غیر-root همراه lbzip2 و HEALTHCHECK
│   ├── docker-compose.yml                 # سرویس‌های app، worker، redis (اختیاری) و caddy
│   └── Caddyfile                          # پراکسی معکوس HTTPS خودکار
│
├── scripts/
│   ├── build-nav-grid.mjs                 # کامپایلر گرید پیاده‌روی 256×256 RLE از SVG/PNG رادارها (v7.1)
│   ├── check-syntax.mjs                   # بررسی سینتکس تمام فایل‌های JS پروژه (۱۵۱ فایل)
│   ├── fetch-test-demos.mjs               # دریافت دموهای خام تست از GitHub Release به fixtures/raw
│   └── validate-i18n.mjs                  # ممیزی تطابق دوزبانه fa/en (کلاینت، HTML، سرور، صفر فارسی در EN)
│
├── docs/
│   ├── DOCS_INDEX.md                      # فهرست جامع مستندات و قوانین نگهداری
│   ├── PROJECT_MAP.md                     # همین سند
│   ├── CODING_CONVENTIONS.md              # استانداردهای کدنویسی، route-policy و ۳ دستورالعمل گام‌به‌گام
│   ├── AUDIT_NUKE_ANUBIS.md               # ممیزی میدانی Nuke و Anubis (Golden Set کالیبراسیون v7.0)
│   ├── guides/                            # راهنماهای عملیاتی فعال
│   │   ├── I18N_CONTRIBUTING.md
│   │   ├── OAUTH_PRODUCTION_GUIDE.md
│   │   └── SELF_HOSTING_GUIDE.md
│   └── archive/                           # مستندات تاریخی بایگانی‌شده (v1..v8.2 — V8_2_*، V8_1_*، STATUS_V8 و V7_1)
│
├── server/                                # ۹۱ فایل JS بک‌اند
│   ├── config/
│   │   ├── env.js · firebase-config.js · maps.js · rank-benchmarks.js
│   ├── locales/
│   │   └── registry.js                    # کلیدهای ترجمه سمت سرور (۲۴۴ کلید fa/en — ۷۴۲ خط)
│   ├── middleware/
│   │   ├── auth.js                        # گاردهای احراز هویت و تفکیک نقش
│   │   ├── input-guard.js                 # اعتبارسنجی قطعی ورودی و ضد Prototype Pollution
│   │   ├── rate-limit.js                  # محدودکننده نرخ درخواست IP/کاربر
│   │   ├── route-policy.js                # گارد سیاست‌محور روی تمام مسیرهای حساس + listRegisteredRoutes
│   │   └── security-headers.js            # CSP سخت بدون unsafe-inline، CSRF و مدیریت خطای مرکزی + redactSecrets
│   ├── routes/                            # ۱۱ ماژول مسیر Express (پوشش کامل route-policy روی مسیرهای حساس)
│   │   ├── pages.routes.js · public.routes.js · auth.routes.js · quota-byok.routes.js
│   │   ├── vault.routes.js · sync.routes.js · lobby.routes.js · demo.routes.js
│   │   └── personal.routes.js · ai.routes.js · audit.routes.js (🆕 تب بازرسی رویدادها v7.0)
│   ├── seo/                               # ۸ ماژول رندر SSR و اسکیمای JSON-LD
│   │   ├── meta.js · schemas.js · sitemap.js · ssr-pages.js
│   │   └── landing-slots.js · feature-slots.js · legal-slots.js · sample-slots.js
│   └── services/
│       ├── auto-sync.js · byok.js · club-scouting.js (شامل buildClubStratInsights) · demo-queue.js
│       ├── demo-security.js · faceit.js · gemini.js · map-advice.js · pipeline-telemetry.js
│       ├── queue-adapter.js · quota.js · rank-engine.js · steam.js · steam-sync.js
│       ├── sync-scheduler.js · sync-vault.js · user-vault.js
│       ├── ai-context.js                  # ♻️ Barrel نازک
│       ├── ai-context/
│       │   ├── calibration-policy.js · trends-comparison.js · chat-context.js
│       │   └── coach-master-prompt.js     # مستر پرامپت واحد زمان اجرا v8.2.0 + <<UNTRUSTED_DATA>>
│       ├── ai-tools/
│       │   ├── callout-catalog.js         # کاتالوگ ۱۷۱ زون در ۹ مپ + فهرست فشرده برای پرامپت و زاویه‌یابی
│       │   ├── delta-patch-validator.js   # 🆕 (v8.2) اسکیمای deltaPatch و ۴ قفل غیرقابل‌تغییر صحنه
│       │   ├── direct-scene-coach.js      # 🆕 (v8.2) تحلیل مستقیم AI روی صحنهٔ فریز‌شده (v1.0.0 + 1x retry + tServer)
│       │   ├── ownership-guard.js         # گارد مالکیت matchId/roundNumber و ضدنشت کلاب (۵v۵)
│       │   ├── registry.js                # ۶ ابزار چت + propose_tactical_delta بدون beforeElements آزاد LLM
│       │   ├── scene-grounding.js         # بازسازی صحنهٔ Before فریز‌شده + فیلتر درگیر/یوتیلیتی/طبقه و رد 422
│       │   ├── spatial-validator.js       # اعتبارسنجی فضایی با Nav-Grid، A*، occlusion_walls و گارد سخت موجودی واقعی
│       │   ├── strat-compiler.js          # کامپایلر واحد Delta v1.5.0 (applyDeltaPatchToFrozenScene) و قفل فیزیک مراحل
│       │   └── strat-handoff-compiler.js  # انتقال هم‌تراز v1.1.0 (بدون جهت‌یابی کور مرکز نقشه x > 512)
│       ├── demo-insights.js               # ♻️ Barrel نازک
│       ├── demo-insights/
│       │   └── coaching.js · mistakes.js (متصل به verdict_engine 7.0.0 و round_outcome_reason) · normalizers.js · queries.js · recaps.js
│       ├── demo-pipeline.js               # ♻️ Barrel نازک
│       ├── demo-pipeline/
│       │   ├── club-steam-map.js · decompress.js · drive-archiver.js · job-store.js
│       │   └── match-dedupe.js · personal-drive-stream.js · preview-builder.js · runner.js
│       ├── providers/                     # قرارداد یکپارچهٔ لیگ‌ها
│       │   ├── contract.js · registry.js · partner-utils.js
│       │   └── steam.js · faceit.js · esea.js · renown.js · gamersclub.js · esportal.js
│       ├── sheets-store.js                # ♻️ Barrel نازک
│       └── sheets-store/
│           └── constants.js · google-api.js · invites.js · medals-goals.js · memory-store.js · strats.js (پشتیبانی v2)
│
├── public/                                # کلاینت، PWA و دارایی‌های استاتیک
│   ├── landing.html · app.html · admin.html · sample.html · feature-page.html · about.html · privacy.html
│   ├── manifest.webmanifest · robots.txt · sw.js (v216 — CORE_ASSETS کامل، 95 دارایی) · favicon.ico
│   ├── apple-touch-icon.png · pwa-192x192.png · pwa-512x512.png · pwa-maskable-512x512.png
│   ├── firebase-client.js · personal-map-advice.js
│   ├── radar-map.js                       # موتور رادار ۲بعدی، MMR1 (64Hz)، good_play، سوئیچ طبقه و مکث احکام (IIFE)
│   ├── sample/mirage-sample.json · data/lineups/ (index.json + ۹ مپ)
│   ├── i18n/ (i18n.js — ۷٬۹۶۸ خط، ۳٬۶۰۸ کلید در ۵۷ namespace · locales/template.js)
│   ├── css/ (tokens · base · shell · landing · tour · pages/*.css)
│   ├── assets/ (aistudio · maps · radars · seo)
│   └── js/                                # ۵۴ فایل JS (پوشش ۱۰۰٪ در sw.js)
│       ├── landing.js · admin/admin-app.js
│       ├── core/
│       │   ├── api.js · auth.js · coach-scene-context.js · maps-meta.js · router.js · state.js · ui.js
│       │   ├── drive.js                   # ♻️ Barrel نازک
│       │   └── drive/ (drive-auth.js · drive-fs.js · drive-index.js — INSIGHTS_ANALYZER_VERSION 7.0.0)
│       ├── components/                    # ۱۹ کامپوننت مشترک
│       │   ├── auto-sync-bar.js · chat-widget.js · coach-actions.js · date-picker.js · goal-card.js
│       │   ├── header.js · hitbox-svg.js · lobby-health-card.js · onboarding-modal.js · opponent-scouting.js
│       │   ├── quota-bar.js · share-card-export.js · strat-board.js · strat-board-state.js
│       │   └── swing-chart.js · todo-card.js · trend-chart.js · weekly-practice-plan.js · workspace-tour.js
│       ├── lobby/                         # ۹ ماژول کلاب ۵v۵ (ایزوله)
│       │   └── balancer.js · banner.js · draft.js · matches.js · medals.js · players.js · series.js · strats.js · teams.js
│       └── pages/                         # ۱۳ فایل صفحه و زیرماژول
│           ├── coach.js · dashboard.js · legal.js · lineups.js · maps.js · sample.js · upload.js
│           ├── matches.js · matches/ (matches-audit.js 🆕 · matches-data.js · matches-views.js)
│           └── settings.js · settings/ (settings-tabs.js)
│
└── demo-extractor/
    ├── README.md · requirements.txt · schema.json · dossier.schema.json · setup.bat · run-extractor.bat
    ├── node_pipeline.mjs                  # پایپ‌لاین Node.js استخراج دمو v7.0 (۱۳٬۷۳۳ خط)
    ├── verdict_engine.mjs                 # 🆕 (v7.0) موتور خالص احکام بازی (7.0.0 — ۲۲ کد فردی/تیمی/good_play + v5/v6 compat)
    ├── win_prob_table.mjs                 # موتور احتمال برد v6.0 (زمان/C4/HP/کیت/اقتصاد/مپ)
    ├── replay_codec.mjs                   # انکودر/دیکدر باینری MMR1 برای replay.bin.gz
    ├── tactical_geometry.mjs              # هندسهٔ فضایی مپ، گارد بتن بین طبقات و height_band
    ├── tactical_nav.mjs                   # 🆕 (v7.1) موتور گراف پیاده‌روی 256×256 و مسیریابی A* ضدبرش گوشه + پورتال ارتفاع
    ├── tactical_behavior.mjs              # تحلیل پنجرهٔ رفتاری 5–8s، سرعت ریتیک، support_teammate_ids و مسیر واقعی ترید
    ├── utility_effectiveness.mjs          # مدل ترکیبی Model C v2.0.0 (سقف tactical_denial + good_play_reason)
    ├── critical_moments.mjs               # استخراج سهمیه‌بندی‌شدهٔ لحظات حساس (شامل good_play و verdicts)
    ├── tactical_fact_sheet.mjs            # برگهٔ حقایق تاکتیکی فشرده همراه verified_verdicts برای مربی هوشمند
    ├── strat_schema_v2.mjs                # تبدیل v1->v2، اعتبارسنجی مختصات و Auto-Seeding
    ├── map_callouts.mjs                   # ۱۷۱ زون در ۹ مپ + nearest_callout هم‌طبقه (<=180u) و z_required
    ├── web_pipeline.py · extractor.py · fast_bz2.py · ai_export_builder.py · dossier_builder.py
    ├── data/
    │   ├── map_tactics/                   # ۹ فایل کالیبرهٔ دانش فضایی (۹۴ دیوار انسداد) + map_tactics.schema.json
    │   ├── nav_grids/                     # 🆕 ۹ فایل گرید پیاده‌روی 256×256 کالیبره‌شده (تمامی ۹ مپ CS2 فعال در v7.1)
    │   └── strat_board/strat.schema.v2.json
    ├── Schema for AI/
    │   ├── AI_MASTER_PROMPT.md · cs2-ai-overview.schema.json · cs2-ai-deep.schema.json
    └── tests/                             # ۷۹ فایل آزمون .mjs + fixtures/
        ├── smoke_contract_test.mjs (۲۵۶ بررسی، شامل [186] و [187]) · security_redteam_test.mjs (۴۳ بررسی RT-1..RT-10)
        ├── v8_2_e2e_nuke_r6_test.mjs (۹) · delta_patch_validator_test.mjs (۱۰) · v8_2_* (۱۱ آزمون دیگر)
        ├── v8_1_incident_scene_integrity_test.mjs (۷) · v8_1_incident_frame_test.mjs (۷) · v8_handoff_wiring_test.mjs (۴)
        ├── v8_scene_grounding_test.mjs (۱۳) · v8_spatial_validator_test.mjs (۱۳) · v8_strat_compiler_test.mjs (۱۳) · v8_visual_coach_audit_test.mjs (۹)
        ├── tactical_nav_test.mjs (۲۳/۲۳ تست گراف پیاده‌روی هر ۹ مپ CS2) · nav_all_maps_test.mjs (۱۱/۱۱ تست، ۴۵ ادعای مسیر و ۵۵٬۶۱۸ B) · v7_verdict_calibration_test.mjs (۱۱/۱۱)
        ├── win_prob_calibration_test.mjs · metrics_reconciliation_test.mjs · utility_model_c_test.mjs (۲۲)
        ├── coach_master_prompt_test.mjs (۱۱) · coach_prompt_golden_test.mjs (۱۱) · strat_fullscreen_test.mjs (۶) · strat_ux_png_legend_test.mjs (۵) · coach_strat_before_after_test.mjs (۸)
        └── strat_phase5_security_contract_test.mjs (۷) · strat_schema_v2_test.mjs (۷) · v5_schema_contract_test.mjs (۱۳) · critical_moments_test.mjs (۱۲) · calibration_audit_test.mjs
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
| **ریتینگ ۵ستونی `MatchMind Rating`، `Win-Prob v6.0` و `Swing`** | `public/js/components/swing-chart.js` · `trend-chart.js` · `matches-views.js` | `public/css/shell.css` · `public/css/pages/matches.css` | `server/services/demo-insights/normalizers.js` · `recaps.js` · `demo-insights.js` *(Barrel)* | `demo-extractor/win_prob_table.mjs` · `win_prob_calibration_test.mjs` · `metrics_reconciliation_test.mjs` |
| **هوش تاکتیکی ۹ مپ، رفتار `5–8s` و `Model C v2` یوتیلیتی** | `public/radar-map.js` · `public/js/pages/matches/matches-views.js` | `public/css/pages/matches.css` | `server/services/demo-insights/mistakes.js` (`round_outcome_reason`) · `coaching.js` | `map_callouts.mjs` (`171`) · `tactical_geometry.mjs` · `tactical_behavior.mjs` · `utility_effectiveness.mjs` (`2.0.0`) · `utility_model_c_test.mjs` |
| **موتور احکام بازی (`Play Verdict Engine v7.0`) و بازرسی رویدادها** | `matches-views.js` (فیلتر `high/med/low` و بنر `v5/v6`) · `matches-audit.js` · `matches-data.js` | `public/css/pages/matches.css` | `server/routes/audit.routes.js` · `mistakes.js` · `coaching.js` · `recaps.js` · `normalizers.js` | `demo-extractor/verdict_engine.mjs` (`7.0.0`) · `v7_verdict_calibration_test.mjs` (`Anubis` + `Nuke`) · `verdict_*_test.mjs` |
| **ریپلی `64Hz`، `critical_moments` و مکث خودکار** | `public/radar-map.js` · `public/js/pages/matches/matches-views.js` · `sample.js` | `public/css/pages/matches.css` · `public/css/pages/sample.css` | `server/services/demo-pipeline/drive-archiver.js` · `personal-drive-stream.js` | `critical_moments.mjs` · `replay_codec.mjs` · `critical_moments_test.mjs` · `replay_critical_*_test.mjs` |
| **مستر پرامپت واحد مربی (`v8.2.0`)، پل `incident_frame_v2` و تحلیل مستقیم** | `matches.js` (`ensureReplayReadyForMistake`, `buildIncidentFrameWindow`) · `coach-scene-context.js` · `coach-actions.js` · `chat-widget.js` · `coach.js` | `public/css/pages/coach.css` · `public/css/shell.css` | `ai.routes.js` · `input-guard.js` · `coach-master-prompt.js` (`8.2.0`) · `tactical_fact_sheet.mjs` · `ai-tools/` (`direct-scene-coach`, `delta-patch-validator`, `scene-grounding`, `spatial-validator`, `strat-compiler`, `strat-handoff-compiler`, `callout-catalog`, `registry`, `ownership-guard`) | `v8_2_e2e_nuke_r6_test.mjs` (`9/9`) · `delta_patch_validator_test.mjs` (`10/10`) · `v8_2_direct_scene_coach_test.mjs` (`7/7`) · `v8_1_incident_scene_integrity_test.mjs` (`7/7`) · `coach_prompt_golden_test.mjs` (`11/11`) · `v8_scene_grounding_test.mjs` (`13/13`) · `security_redteam_test.mjs` (`RT-2`) |
| **تخته تاکتیک `v2.1` (نام واقعی، نقش، `FOV`، ۴ قفل و کلاب ۵v۵)** | `strat-board.js` (`SVG`/`Canvas 2D`/راهنمای ۴ قفل) · `strat-board-state.js` · `coach-actions.js` · `lineups.js` · `public/js/lobby/strats.js` | `public/css/pages/lineups.css` · `public/css/pages/lobby.css` | `sheets-store/strats.js` · `club-scouting.js` (`buildClubStratInsights`) · `lobby.routes.js` | `strat_schema_v2.mjs` · `strat.schema.v2.json` · `v8_2_svg_renderer_identity_test.mjs` (`4/4`) · `v8_2_steps_real_names_test.mjs` (`5/5`) · `strat_ux_png_legend_test.mjs` (`5/5`) · `strat_fullscreen_test.mjs` (`6/6`) · `coach_strat_before_after_test.mjs` (`8/8`) · `strat_phase5_security_contract_test.mjs` (`7/7`) |
| **همگام‌سازی بی‌کلیک، `pending_imports` و `ProviderAdapter` (`ESEA`)** | `public/js/components/auto-sync-bar.js` · `public/js/pages/settings/settings-tabs.js` · `public/js/pages/dashboard.js` | `public/css/pages/settings.css` · `public/css/shell.css` | `server/routes/sync.routes.js` · `auto-sync.js` · `sync-scheduler.js` · `sync-vault.js` · `providers/*` | `/vault/sync` و `/pending_imports/*` در `firestore.rules` · `firestore.rules.test.ts` |
| **اسکاوتینگ حریفان و ردیاب بن (`Lobby Health` / `Opponent Scouting`)** | `public/js/components/opponent-scouting.js` · `lobby-health-card.js` · `public/js/pages/matches/*` | `public/css/shell.css` · `public/css/pages/matches.css` | `server/services/club-scouting.js` · `server/services/steam.js` (`getPlayerBansBatch`) · `server/routes/lobby.routes.js` | `allowPublicUser: false` · کش ۱۲ ساعته بن · `smoke_contract_test.mjs` |
| **کارت اشتراک‌گذاری JPEG (شخصی و کلاب)** | `public/js/components/share-card-export.js` · `public/js/pages/matches/matches-views.js` · `public/js/lobby/matches.js` | `public/css/shell.css` · `public/css/pages/lobby.css` | — *(تولید سمت کلاینت روی Canvas بدون نشت کلاب در فضای شخصی)* | `smoke_contract_test.mjs` |
| **رادار ۲بعدی، هات‌اسپات، ایم SVG، اشتباهات و لاین‌آپ** | `public/radar-map.js` · `hitbox-svg.js` · `todo-card.js` · `public/js/pages/lineups.js` | `public/css/pages/lineups.css` · `public/css/pages/matches.css` | `server/services/demo-insights/coaching.js`, `mistakes.js`, `queries.js` · `server/config/maps.js` | `public/data/lineups/*.json` · `public/assets/radars/*` · `mistakes_unit_test.mjs` |
| **سهمیهٔ روزانهٔ UTC و کلید شخصی Gemini (`BYOK`)** | `public/js/components/quota-bar.js` · تب `byok` در `settings-tabs.js` · `public/js/pages/settings.js` | `public/css/pages/settings.css` | `server/routes/quota-byok.routes.js` · `server/services/quota.js` · `server/services/byok.js` · `server/routes/vault.routes.js` | `/users/{uid}/system/quota` و `/vault/gemini` در `firestore.rules` · `security_redteam_test.mjs` (`RT-4`) |
| **کلاب دوستانهٔ ۵v۵ (تب ایزوله، درفت، وتو و مدال‌ها)** | `public/js/lobby/*` (`balancer`, `banner`, `draft`, `matches`, `medals`, `players`, `series`, `strats`, `teams`) | `public/css/pages/lobby.css` · `public/css/tokens.css` | `server/routes/lobby.routes.js` · `public.routes.js` · `server/services/sheets-store.js` *(Barrel)* · `sheets-store/*` | قفل `allowPublicUser: false` · `public/assets/aistudio/*` · لوگوهای بهاره/فرتنگ |
| **پنل ادمین، لینک دعوت `CS2L-` و Observability پایپ‌لاین** | `public/admin.html` · `public/js/admin/admin-app.js` | `public/css/pages/admin.css` | `server/routes/lobby.routes.js` (`/api/admin/lobby-links/*`, telemetry) · `server/services/pipeline-telemetry.js` | `/admins/{uid}` در `firestore.rules` · `GET /api/health` |
| **سئو، صفحات عمومی، لندینگ، `/sample` و ۶×۲ صفحهٔ تخصصی** | `public/landing.html` · `public/feature-page.html` · `public/sample.html` · `public/about.html` · `public/privacy.html` · `landing.js`, `sample.js`, `legal.js` | `public/css/landing.css` · `public/css/pages/sample.css` · `public/css/pages/legal.css` | `server/routes/pages.routes.js` · `server/seo/*` | `public/assets/seo/v5-*.webp` · `public/robots.txt` · `sitemap.xml` (`hreflang`) · بودجه CWV `<= 140 KB` |
| **استقرار خودمیزبان (`Docker`, `Redis`, `Caddy`)** | — | — | `server/services/queue-adapter.js` · `server/services/demo-pipeline/decompress.js` · `server/config/env.js` | `deploy/Dockerfile`, `docker-compose.yml`, `Caddyfile` · `.env.example` · `docs/guides/SELF_HOSTING_GUIDE.md` |
| **دوزبانه‌سازی (`i18n` فارسی/انگلیسی)** | `public/i18n/i18n.js` (`۳٬۶۰۸` کلید / `۵۷` فضای نام) · `public/i18n/locales/template.js` | `public/css/base.css` (منطق دوجهته `RTL`/`LTR`) | `server/locales/registry.js` (`۲۴۴` کلید `fa`/`en`) | `scripts/validate-i18n.mjs` (`npm run i18n:check`) · `docs/guides/I18N_CONTRIBUTING.md` |
| **PWA، گارد سیاست‌محور و هدرهای امنیتی / تست نفوذ** | `public/sw.js` (`v216` — `95` دارایی، ۱۰۰٪ `/public/js/` و CSS کاربری) · `public/manifest.webmanifest` | — | `route-policy.js` · `input-guard.js` · `security-headers.js` · `rate-limit.js` · `server.js` | `security_redteam_test.mjs --strict` (`43/43`, `RT-1..RT-10`) · `npm run build` / `npm run lint` |

### مرجع سریع تست و اعتبارسنجی
- **قرارداد کامل بک‌اند، فرانت‌اند، رادار، `v4`–`v8.2` و PWA:** `node demo-extractor/tests/smoke_contract_test.mjs --strict` *(۲۵۶ بررسی، شامل رگرسیون `[183]`..`[187]`)*
- **تست نفوذ خودکار Red-Team (`RT-1..RT-10`):** `node demo-extractor/tests/security_redteam_test.mjs --strict` *(۴۳ بررسی — صفر یافته)*
- **صحنهٔ فریز‌شده، `Delta Patch` و هویت واقعی `v8.2` (`۱۳` آزمون):** `v8_2_e2e_nuke_r6_test.mjs` (`9/9`) · `delta_patch_validator_test.mjs` (`10/10`) · `v8_2_adaptive_window_test.mjs` (`8/8`) · `v8_2_delta_compiler_test.mjs` (`7/7`) · `v8_2_direct_scene_coach_test.mjs` (`7/7`) · `v8_2_mistake_strat_wiring_test.mjs` (`7/7`) · `v8_2_utility_filter_test.mjs` (`6/6`) · `v8_2_replay_gate_test.mjs` (`5/5`) · `v8_2_kill_mapping_test.mjs` (`5/5`) · `v8_2_no_blind_fallback_test.mjs` (`5/5`) · `v8_2_coach_ask_alignment_test.mjs` (`5/5`) · `v8_2_steps_real_names_test.mjs` (`5/5`) · `v8_2_svg_renderer_identity_test.mjs` (`4/4`)
- **یکپارچگی صحنه، موجودی واقعی و UI تمام‌صفحه `v8.1` + `v8.0`:** `v8_1_incident_scene_integrity_test.mjs` (`7/7`) · `v8_1_incident_frame_test.mjs` (`7/7`) · `v8_handoff_wiring_test.mjs` (`4/4`) · `v8_scene_grounding_test.mjs` (`13/13`) · `v8_spatial_validator_test.mjs` (`13/13`) · `v8_strat_compiler_test.mjs` (`13/13`) · `strat_fullscreen_test.mjs` (`6/6`) · `strat_compare_mode_test.mjs` (`4/4`) · `strat_ux_png_legend_test.mjs` (`5/5`) · `coach_strat_before_after_test.mjs` (`8/8`) · `coach_master_prompt_test.mjs` (`11/11`) · `coach_prompt_golden_test.mjs` (`11/11`) · `strat_phase5_security_contract_test.mjs` (`7/7`) · `strat_schema_v2_test.mjs` (`7/7`)
- **کالیبراسیون زندهٔ `v7.0` (`Anubis` + `Nuke`):** `node demo-extractor/tests/v7_verdict_calibration_test.mjs` *(۱۱/۱۱ هنگام حضور دموهای خام `fixtures/raw/`؛ بدون آن `SKIPPED`)*
- **کالیبراسیون، دقت آماری و مدل ترکیبی:** `win_prob_calibration_test.mjs` (`8/8`) · `metrics_reconciliation_test.mjs` (`7/7`) · `utility_model_c_test.mjs` (`22/22`) · `calibration_audit_test.mjs` (`BASELINE_RECORDED`) · `v5_schema_contract_test.mjs` (`13/13`) · `critical_moments_test.mjs` (`12/12`) *(در مجموع ۷۹ فایل `.mjs` در `demo-extractor/tests/`)*
- **قوانین امنیتی Firestore (شامل `/vault/*`، حذف داده و TTL `pending_imports`):** `bun test firestore.rules.test.ts` *(۱۴ تست / ۲۵۷ expect)*
- **هم‌سانی کلیدهای ترجمه (`fa`/`en`، HTML و سرور):** `npm run i18n:check` *(کلاینت `3608` در `57` namespace / `HTML=541` / سرور `244`)*
- **بررسی سینتکس کل فایل‌های JS، ESLint و گراف وابستگی:** `npm run build` و `npm run lint` *(`151` فایل JS + `eslint firestore.rules`؛ `cycles: 0`)*
