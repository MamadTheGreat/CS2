# CS2 Coach (`CS2 Lobby` Community Showcase + Personal Demo Analytics)

**CS2 Coach** is a bilingual (`fa` / `en`, `RTL` / `LTR`) **Counter-Strike 2 (CS2)** analytics and AI coaching platform with two strictly isolated modes:

1. **Personal Demo Analytics (`CS2 Coach`):** Sign in with Google in one unified flow, store lightweight preferences and Next-Match Goals in user-isolated **Cloud Firestore** (`/users/{uid}`), and keep personal `.dem`/`.dem.bz2` analysis archives (`overview v1.2.0` / `deep v1.1.0`) inside your own Google Drive **`CS2 Data`** folder using the narrow `https://www.googleapis.com/auth/drive.file` scope.
2. **Creator's 5v5 Community Lobby Showcase (`CS2 Lobby`):** Weighted map draft, BO3/BO5 map veto, team balancing, match history, medals, scoreboard OCR, and 5v5 leaderboard backed by admin-managed Google Sheets / shared Drive. Public Google Sign-In users are strictly isolated from the 5v5 friend roster.

## Key Documentation & Routes

- **Privacy Policy (Bilingual `FA` / `EN`):** `GET /privacy` (`/public/privacy.html`)
- **About the App:** `GET /about` (`/public/about.html`)
- **Firestore Security Rules:** [`/firestore.rules`](./firestore.rules)
- **Google OAuth Production & Verification Guide (`Testing` → `In Production`):** [`/OAUTH_PRODUCTION_GUIDE.md`](./OAUTH_PRODUCTION_GUIDE.md)
- **Internationalization Contributor Guide (`i18n`):** [`/I18N_CONTRIBUTING.md`](./I18N_CONTRIBUTING.md)
- **Redesign Roadmap & Execution Log (`v2.0`):** [`/STATUS.md`](./STATUS.md)
  - [`/DESIGN_SYSTEM_AND_LAYOUT.md`](./DESIGN_SYSTEM_AND_LAYOUT.md) — Design tokens, hybrid architecture & page-by-page layout
  - [`/LANDING_COPY_AND_SEO.md`](./LANDING_COPY_AND_SEO.md) — Bilingual landing copy, keywords, meta/hreflang & JSON-LD
  - [`/VISUAL_ASSET_SPEC.md`](./VISUAL_ASSET_SPEC.md) — Asset audit, image concepts, palettes, dimensions & alt text
  - [`/BACKEND_MODULE_MAP.md`](./BACKEND_MODULE_MAP.md) — Modular decomposition plan for `server.js`

## Tech Stack

- **Backend:** Node.js (20+), Express (`server.js`), `@laihoe/demoparser2` (`demo-extractor/`), Google Gemini (`@google/genai`), Google Sheets/Drive Service Account (community showcase), Firebase ID Token RS256 verification.
- **Frontend:** Vanilla ES modules & Web App (`Index.html`, `/public/firebase-client.js`, `/public/i18n/i18n.js`, PWA Service Worker `/public/sw.js`).
- **Auth & Persistence:** Firebase Authentication (Google Sign-In), Cloud Firestore (owner-isolated `/users/{uid}` schema), and Google Identity Services / Drive `drive.file` (`CS2 Data`).

## Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (see `.env.example` — never commit secrets or put `GOOGLE_CLIENT_SECRET` / `GEMINI_API_KEY` into client files):
   - `ADMIN_PIN`: Private admin PIN (required before sharing/deploying).
   - `SESSION_SECRET`: Strong secret for `HttpOnly` session cookies.
   - `GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID`: Optional override for the public OAuth Web Client ID (defaults to `oAuthClientId` in `firebase-applet-config.json`).
   - `GEMINI_API_KEY`: Server-side Gemini key for AI scoreboard OCR and coaching chat.
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: Optional service-account JSON for persistent community 5v5 Google Sheets/Drive storage.
3. Start the server on port `3000`:
   ```bash
   npm run dev
   ```
4. Verify syntax, Firestore rules lint, and demo/contract tests:
   ```bash
   npm run build
   npm run lint
   node demo-extractor/tests/smoke_contract_test.mjs
   node --experimental-strip-types firestore.rules.test.ts
   ```

---

# پلتفرم تحلیل CS2 (`CS2 Coach` و ویترین لابی دوستانهٔ ۵v۵)

**CS2 Coach** یک پلتفرم دوزبانه (`فارسی` و `انگلیسی` با پشتیبانی کامل از `RTL` و `LTR`) برای تحلیل تخصصی دموهای **Counter-Strike 2** و مربی هوشمند است که دو فضای کاملاً تفکیک‌شده دارد:

1. **فضای شخصی بازیکن (`CS2 Coach`):** ورود یکپارچه با اکانت گوگل (Gmail)، نگهداری سبک پروفایل و هدف بازی بعدی در **Cloud Firestore** (ایزوله برای هر `uid`) و ذخیرهٔ تاریخچه و تحلیل دموهای `.dem` / `.bz2` در پوشهٔ شخصی **`CS2 Data`** روی Google Drive خود کاربر با محدودترین مجوز فایل‌محور (`drive.file`).
2. **ویترین لابی دوستانهٔ ۵v۵:** درفت وزنی مپ، وتوی `BO3/BO5`، متعادل‌سازی تیم‌ها، مدال‌ها، OCR اسکوربورد و تاریخچهٔ رقابت‌های دوستانه (ایزوله از کاربران غریبه).

## پیوندهای مهم مستندات و حریم خصوصی

- **صفحهٔ سیاست حریم خصوصی دوزبانه:** مسیر `/privacy` (توضیح شفاف اسکوپ `drive.file`، پوشهٔ `CS2 Data`، ساختار Firestore و قوانین نگهداری/حذف داده)
- **راهنمای خروج OAuth از `Testing` به `In Production`:** [`OAUTH_PRODUCTION_GUIDE.md`](./OAUTH_PRODUCTION_GUIDE.md)
- **راهنمای افزودن زبان جدید (`i18n`):** [`I18N_CONTRIBUTING.md`](./I18N_CONTRIBUTING.md)
- **نقشهٔ راه و وضعیت اجرای گام‌ها:** [`STATUS.md`](./STATUS.md)

## نکات مهم استقرار و امنیت

- هیچ کلید خصوصی، `Client Secret` گوگل، کلید Gemini یا سرویس‌اکانت را در فایل‌های کلاینت یا مخزن عمومی قرار ندهید؛ تنظیمات کلاینت Drive در مرورگر صرفاً از شناسهٔ عمومی (`Client ID`) استفاده می‌کند و توکن دسترسی درایو فقط در حافظهٔ موقت (RAM) مرورگر نگهداری می‌شود.
- برای آماده‌سازی ورود کاربران غریبه در محیط عمومی، چک‌لیست دامنه‌های مجاز، صفحهٔ رضایت OAuth و لینک `/privacy` در فایل [`OAUTH_PRODUCTION_GUIDE.md`](./OAUTH_PRODUCTION_GUIDE.md) شرح داده شده است.
