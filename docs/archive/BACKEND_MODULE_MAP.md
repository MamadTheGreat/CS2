> **⚠️ سند تاریخی / بایگانی‌شده (Archived — `v2.0`):** این سند مربوط به مراحل طراحی یا اجرای پیشین است و ممکن است با مسیرهای فعلی کد مطابقت کامل نداشته باشد.  
> برای معماری و راهنمای جاری پروژه به [`docs/PROJECT_MAP.md`](../PROJECT_MAP.md) و [`docs/DOCS_INDEX.md`](../DOCS_INDEX.md) مراجعه کنید.

---

# نقشهٔ ماژولارسازی بک‌اند (`BACKEND_MODULE_MAP.md`)

> **نسخه:** `2.0.0` (سند مکمل نقشهٔ راه بازطراحی در `/STATUS.md`)  
> **هدف:** تفکیک ایمن و مرحله‌به‌مرحلهٔ فایل **`server.js` (`892 KB`, `20,603` خط)** به ماژول‌های تمیز ES Module در پوشهٔ `/server/` هم‌گام با تفکیک فرانت‌اند — **بدون هیچ تغییری در قراردادهای API، قوانین امنیتی یا پاس شدن تست‌ها**.

---

## ۱. ساختار پوشهٔ هدف (`/server/`)

```text
/server.js                    # نقطهٔ ورود نازک (< 150 خط): ساخت Express، اتصال middleware، routes و listen(3000, '0.0.0.0')
/server/
  config/
    env.js                    # PORT، ADMIN_PIN، SESSION_SECRET، DEMO_*، QUOTA_*، SPREADSHEET_ID، DRIVE_*
    firebase-config.js        # خواندن firebase-applet-config.json و تنظیمات عمومی کلاینت
    rank-benchmarks.js        # CS2_RANK_BENCHMARKS و CS2_RANK_ROLE_MODIFIERS
  locales/
    registry.js               # SERVER_LOCALE_REGISTRY، registerServerLocale، resolveRequestLocale و helperهای ترجمه
  middleware/
    security-headers.js       # disable('x-powered-by')، nosniff و هندلر خطای مرکزی Express (همراه Retry-After)
    rate-limit.js             # checkPublicRouteRateLimit، checkAuthRateLimit و pruneRateBucketMap
    auth.js                   # verifyFirebaseIdToken، session tokens، isSyntheticPublicUserId، requireAdminOrPlayer
  seo/
    meta.js                   # ساخت دینامیک <title>، description، canonical، hreflang، OG/Twitter و APP_URL
    schemas.js                # JSON-LD سازندهٔ WebSite، WebApplication، FAQPage و BreadcrumbList
    ssr-pages.js              # رندر HTML مستقل برای /، /fa، /cs2-*، /sample، /about، /privacy، /admin و app.html
    sitemap.js                # تولید پویای /sitemap.xml و ارائهٔ /robots.txt
  services/
    sheets-store.js           # ارتباط Google Sheets/Drive لابی، memoryStore، sanitizePlayersWithAccounts و لینک دعوت CS2L-
    demo-security.js          # inspectDemoMagicHeader، validateDemoFileHeaderOnDisk و checkBz2ExpansionRatio
    demo-queue.js             # صف محدود FIFO (`enqueueDemoProcessingJob`, `removeJobFromDemoQueue`)
    demo-pipeline.js          # اجرای node_pipeline.mjs (و fallback پایتون در صورت نصب)، مدیریت /tmp و job cache
    demo-insights.js          # extractPersonalDemoTacticalSummary، buildInstantDemoCoachReport و buildPersonalMatchRecap
    rank-engine.js            # resolveRankBenchmarkTierInfo و computeRankBenchmarkComparison
    map-advice.js             # wrapper سرور روی public/personal-map-advice.js + advice درفت لابی
    quota.js                  # getQuotaLimits، getUserQuotaSnapshot، checkAndConsumeUserQuota و refundUserQuota
    byok.js                   # AES-256-GCM+AAD store، masking، redaction، mapByokUpstreamError و record/clear error
    gemini.js                 # getGeminiClient، تست زندهٔ کلید BYOK و helperهای interactions
    ai-context.js             # sanitizePlayerCalibrationContext، sanitizeRadarFocusInput و buildChatbotSiteContext
    steam.js                  # resolve ضد SSRF برای SteamID64 / steamcommunity.com
  routes/
    pages.routes.js           # /، /fa، /cs2-*، /sample، /about، /privacy، /privacy-policy، /admin، app shell، /sitemap.xml، /robots.txt
    public.routes.js          # /api/firebase-config، /api/sample-match، /api/steam/resolve، /api/data، /api/matches/:matchId/recap
    auth.routes.js            # /api/auth/google، /api/verify، /api/player/login، /api/player/me، /api/player/logout، /api/player/change-password
    lobby.routes.js           # /api/save، /api/delete، /api/lobby، /api/draft/map-advice و /api/admin/lobby-links/* + invite/unlink
    demo.routes.js            # /api/parse-scoreboard و کل مسیرهای /api/demo/*
    personal.routes.js        # /api/personal/*، /api/player/personal-summary، /goal*، /update-profile، /rank-benchmark، /map-advice
    quota-byok.routes.js      # /api/player/quota و GET/POST/DELETE /api/player/byok*
    ai.routes.js              # /api/ai/player-analysis و /api/ai/chat (همراه SSE و BYOK recovery)
```

---

## ۲. نگاشت کامل تمام مسیرهای فعلی `server.js` به ماژول مقصد

| مسیر HTTP فعلی (و خط تقریبی در `server.js`) | ماژول مقصد | دسترسی (`Guard`) | نکتهٔ تغییرناپذیر |
| :--- | :--- | :--- | :--- |
| `GET /manifest.webmanifest`, `/sw.js` (`12282–12286`) | `routes/pages.routes.js` | عمومی | عدم تغییر رفتار PWA و هدر `no-cache` روی `sw.js` |
| `GET /privacy`, `/privacy-policy`, `/about` (`12291–12295`) | `routes/pages.routes.js` + `seo/ssr-pages.js` | عمومی | تزریق متا/OG/canonical دوزبانه |
| `GET /`, `/fa`, `/cs2-*`, `/fa/cs2-*`, `/sample`, `/admin`, `/dashboard`, `/upload`, `/matches*`, `/maps`, `/coach`, `/settings`, `/lobby*` | `routes/pages.routes.js` + `seo/ssr-pages.js` | عمومی / shell | `/` و `/fa` و `/cs2-*` HTML مستقل SEO؛ مسیرهای فضای کاری → `app.html`؛ `/admin` → `admin.html` |
| `GET /sitemap.xml`, `/robots.txt` *(جدید)* | `routes/pages.routes.js` + `seo/sitemap.js` | عمومی | بر اساس `process.env.APP_URL` |
| `GET /api/sample-match` (`12322`) | `routes/public.routes.js` | عمومی + Rate Limit | هدر `X-CS2-Sample-Mode: static-zero-ai` و `geminiCallsUsed: 0` |
| `GET /api/firebase-config` (`12337`) | `routes/public.routes.js` | عمومی + Rate Limit | صفر کلید محرمانه |
| `GET /api/steam/resolve` (`13020`) | `routes/public.routes.js` + `services/steam.js` | عمومی + Rate Limit | حفاظ ضد SSRF و سقف `64 KB` |
| `GET /api/data` (`13089`) | `routes/public.routes.js` | عمومی + Rate Limit | حذف `fb_*`، `linkedEmail`، `inviteTokenHash` و هرگونه دادهٔ BYOK |
| `GET /api/matches/:matchId/recap` (`13105`) | `routes/public.routes.js` | عمومی + Rate Limit | دوزبانه با `resolveRequestLocale` |
| `POST /api/draft/map-advice` (`13499`) | `routes/lobby.routes.js` | فقط‌خواندنی عمومی | بدون تغییر وضعیت لابی |
| `POST /api/verify` (`13549`) | `routes/auth.routes.js` | Rate Limit سخت ادمین | پین مدیر |
| `POST /api/save`, `/api/delete` (`13554`, `13671`) | `routes/lobby.routes.js` | صرفاً `admin` | جلوگیری کامل از دست‌کاری عمومی |
| `POST /api/lobby` (`13725`) | `routes/lobby.routes.js` | `community_member` / `admin` | **`{ allowPublicUser: false }`** |
| `POST /api/admin/lobby-links/*` (`16815–16903`) | `routes/lobby.routes.js` | صرفاً `admin` | کد دعوت `CS2L-` با SHA-256 |
| `POST /api/player/link-lobby-invite`, `/unlink-lobby-google` (`16966`, `17051`) | `routes/lobby.routes.js` | کاربر گوگل | `timingSafeEqual` و حفظ ورود پشتیبان |
| `POST /api/auth/google`, `/player/login`, `/logout`, `/change-password`, `GET /player/me` (`16773–17727`) | `routes/auth.routes.js` | مطابق سطح احراز | سشن `HttpOnly` + تأیید RS256 Firebase ID Token |
| `POST /api/parse-scoreboard`, `/api/demo/*` (`13765–15230`) | `routes/demo.routes.js` | `public_user` / `member` / `admin` | بررسی هدر باینری + ضدبمب BZ2 + صف FIFO + مالکیت `ownerUid` |
| `GET/POST /api/player/personal-summary`, `/goal*`, `POST /player/update-profile`, `/personal/match-recap`, `/personal/rank-benchmark`, `/player/rank-benchmark`, `/personal/map-advice`, `/player/map-advice` | `routes/personal.routes.js` | کاربر احرازهویت‌شده روی `uid` خود | ایزوله از لابی ۵v۵ برای `fb_*` |
| `GET /api/player/quota`, `GET/POST/DELETE /api/player/byok*` (`17222–17329`) | `routes/quota-byok.routes.js` | کاربر احرازهویت‌شده | AES-256-GCM+AAD، ماسک‌سازی، عدم افشای خطای خام |
| `POST /api/ai/player-analysis`, `/api/ai/chat` (`18244`, `19602`) | `routes/ai.routes.js` | کاربر احرازهویت‌شده + Quota/BYOK | `coachingMode: 'solo_pro'` برای غریبه‌ها + `useSiteQuotaOnce` |

---

## ۳. قراردادهای غیرقابل‌شکست (Zero-Regression Checklist)

در طول تمام مراحل استخراج `server.js` موارد زیر **باید ۱۰۰٪ ثابت بمانند**:
1. **تمام ۶۰+ مسیر `/api/*`** با همان URL، HTTP Method، ساختار JSON و کد خطا (`400`, `401`, `403`, `404`, `429`, `503`) کار کنند.
2. **امنیت سرور:** `app.disable('x-powered-by')`، `X-Content-Type-Options: nosniff`، `Retry-After` روی `429`/`503`، عدم ذخیرهٔ رازها در کد کلاینت و `listen(PORT, '0.0.0.0')`.
3. **چک‌لیست تست‌های خودکار در هر گام استخراج:**
   - `npm run build` (`node --check server.js` و تمام ماژول‌های `server/**/*.js`)
   - `npm run lint` (`node --check server.js && npx eslint firestore.rules`)
   - `npm run i18n:check` (به‌روزرسانی مسیر خواندن `SERVER_LOCALE_REGISTRY` در `scripts/validate-i18n.mjs` از `server.js` به `server/locales/registry.js`)
   - `node demo-extractor/tests/smoke_contract_test.mjs --strict` (به‌روزرسانی مسیرهای خواندن سورس در تست‌ها هنگام جابه‌جایی توابع از `server.js` و `Index.html` به ماژول‌های جدید)
   - `node --experimental-strip-types firestore.rules.test.ts` و `bun test firestore.rules.test.ts`
   - تست زندهٔ `curl`/`fetch` روی پورت `3000`.
4. **ترتیب ایمن استخراج (کم‌ریسک‌ترین ← پرتکرارترین):**
   - `config/` + `locales/` + `middleware/` ← `seo/` (برای راه‌اندازی لندینگ و سئو) ← `services/steam.js`, `quota.js`, `byok.js`, `demo-security.js`, `demo-queue.js` ← `services/sheets-store.js`, `demo-pipeline.js`, `demo-insights.js`, `rank-engine.js`, `gemini.js`, `ai-context.js` ← `routes/*`.
   - تا پیش از انتقال کامل، `server.js` می‌تواند به‌صورت پل تدریجی از ماژول‌های استخراج‌شده import کند و در انتها به یک فایل تمیز زیر `150` خط تبدیل شود.
5. **به‌روزرسانی `package.json`:** اسکریپت `build` و `lint` در پایان برای بررسی نحو تمامی فایل‌های `server/**/*.js` و `public/js/**/*.js` به‌روزرسانی شوند.
