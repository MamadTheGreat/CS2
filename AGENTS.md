# `AGENTS.md` — راهنمای شروع سریع هوش مصنوعی در پروژهٔ `MatchMind CS2`

این فایل نقطهٔ ورود واحد برای هر دستیار هوش مصنوعی (در هر ابزار یا چت جدید) است. **پیش از ایجاد، ویرایش یا حذف هر فایلی، این دستورالعمل را دقیقاً دنبال کنید.**

---

## ۱. معرفی پروژه و معماری دو‌فضایی

**MatchMind CS2** یک پلتفرم دوزبانه (`fa` راست‌به‌چپ / `en` چپ‌به‌راست) تحلیل دموهای Counter-Strike 2 (`.dem` / `.dem.bz2`) و مربی‌گری هوشمند است که از **دو فضای کاملاً ایزوله** تشکیل می‌شود:

1. **تحلیل فردی (`solo_pro` / `public_user` / `fb_*`):** ورود با Google Sign-In ← نشست `HttpOnly` ← تنظیمات، اهداف، تمرین‌ها، صف معلق `pending_imports` و صندوق‌های رمزنگاری‌شده در **Cloud Firestore** (`/users/{uid}`، `goals`، `matches`، `todos`، `pending_imports`، `vault/gemini`، `vault/sync`) + آرشیو JSON دموها، `replay.bin.gz`، `lineups.json` و `strats.json` در پوشهٔ شخصی **`CS2 Data`** روی **Google Drive** خود کاربر (`drive.file`، **توکن صرفاً در RAM**).
2. **کلاب دوستانهٔ ۵v۵ (`community_member` / ادمین):** تیم‌ساز بهاره/فرتنگ، درفت وزنی، وتوی BO3/BO5، تختهٔ تاکتیک کلاب، تاریخچه مسابقات و مدال‌ها (با نرمال‌سازی `Empirical Bayes` و کارت اشتراک‌گذاری JPEG) با ذخیره در **Google Sheets / Drive** ادمین (`sheets-store` و لینک دعوت `CS2L-`).

- **وضعیت فعلی پروژه:** نقشهٔ راه **`v4.0`** بایگانی شده (`docs/archive/STATUS_V4.md` — `۵۶ / ۵۶ ✅`) و نقشهٔ راه **`v5.0`** (`۱۰` فاز، `۲۰` گام، `۵۹` اقدام عملی) در **`/STATUS.md`** به‌صورت کامل بسته شد (**`۵۹ / ۵۹ ✅`**) با سرویس‌ورکر فعال **`cs2-lobby-pwa-v111`** (`135` فایل JS، `cycles: 0`، `missing_imports: 0`، کلاینت `i18n`: `3,070` کلید در `53` namespace، سرور `i18n`: `198` کلید، `188` تست قراردادی، `35/35` ممیزی نفوذ `Red-Team` و `11/11` تست Firestore).

---

## ۲. ترتیب اجباری مطالعهٔ مستندات (پیش از کدنویسی)

کل پروژه را بدون هدف اسکن نکنید؛ دقیقاً به این ترتیب سراغ مستندات مرجع بروید:

1. **`/docs/PROJECT_MAP.md`** ← برای فهمیدن جریان داده‌ها، درخت واقعی پوشه‌ها و پیدا کردن فوری فایل هر قابلیت (جدول بخش ۴).
2. **`/docs/CODING_CONVENTIONS.md`** ← پیش از نوشتن هر خط کد، برای رعایت ساختار ماژول، الگوی Barrel، قواعد CSS/RTL، رنگ‌بندی کلاب، `i18n` و ۳ دستورالعمل گام‌به‌گام (صفحهٔ جدید، API جدید، قابلیت کلاب).
3. **`/docs/DOCS_INDEX.md`** ← اگر نیاز به سند تخصصی‌تر داشتید (شامل اسناد مکمل `V5_*.md`، `OAUTH_PRODUCTION_GUIDE.md`، `I18N_CONTRIBUTING.md` یا مستندات `demo-extractor/`).
4. **`/STATUS.md`** ← نقشهٔ راه فعال **`v5.0`** (`۱۰` فاز، `۲۰` گام، `۵۹` اقدام عملی) و تعیین‌کنندهٔ «اقدام عملی بعدی».

> ⚠️ **هشدار:** فایل‌های داخل **`/docs/archive/`** صرفاً سابقهٔ تاریخی نسخه‌های `v2.0` و `v4.0` هستند. **هرگز** مسیر فایل‌ها یا معماری فعلی را از روی آن‌ها پیاده‌سازی نکنید؛ همیشه کد واقعی روی دیسک و `docs/PROJECT_MAP.md` را معیار قرار دهید.

---

## ۳. خطوط قرمز غیرقابل‌مذاکره (Red Lines)

1. **جداسازی کامل `public_user` (`fb_*`) از کلاب ۵v۵:**
   - هیچ کاربر عمومی نباید اجازهٔ نوشتن روی کلاب ۵v۵ داشته باشد (`allowPublicUser: false` در `POST /api/lobby`).
   - در مربی هوشمند `solo_pro` (`server/services/ai-context/chat-context.js`)، هیچ نام، داده یا کپی مربوط به تیم‌های بهاره/فرتنگ، درفت یا مدال‌های کلاب نباید نشت کند.
2. **صفر راز در مرورگر (`Zero Secrets`):**
   - هیچ API Key سرور (`STEAM_WEB_API_KEY`, `FACEIT_API_KEY`)، کلید شخصی Gemini (`BYOK`)، کد `steamAuthCode` یا توکن Google Drive را در `localStorage` یا `sessionStorage` ذخیره نکنید.
   - توکن Google Drive فقط در حافظهٔ RAM نگهداری می‌شود (`public/js/core/drive/drive-auth.js`).
   - کلید BYOK (`server/services/byok.js` → `/vault/gemini`) و کد همگام‌سازی استیم (`server/services/sync-vault.js` → `/vault/sync`) فقط سمت سرور با `AES-256-GCM + AAD` مقید به `uid` رمزنگاری می‌شوند و در خطاها/لاگ‌ها باید از `redactApiKeySecrets` عبور کنند.
3. **الگوی Barrel Re-export، `null`-Safe و صفر چرخه (`cycles: 0`):**
   - سرویس‌های `demo-insights.js`، `sheets-store.js`، `ai-context.js`، `demo-pipeline.js` و `public/js/core/drive.js` پوسته‌های نازک `re-export` هستند؛ importهای بیرونی و نام exportها را نشکنید.
   - زیرماژول‌های داخلی هرگز نباید فایل Barrel والد را import کنند.
   - متریک‌های فاقد نمونهٔ کافی یا دموهای قدیمی صریحاً `null` می‌مانند (هرگز با `0` پر نشوند) و `TTD` بدون `spotted_by` همراه برچسب اطمینان `ttd_confidence` ارائه می‌شود.
   - فایل‌های `/public/radar-map.js` (IIFE کلاسیک با پخش تطبیقی `64Hz`، کدک `MMR1` و `Ghost Path`)، `/public/i18n/i18n.js` و `/demo-extractor/node_pipeline.mjs` را **بدون درخواست صریح تفکیک نکنید**.
4. **امنیت دمو، مربی عاملی، ضد-SSRF و Firestore:**
   - فایل‌های دمو (دستی یا Auto-Sync استیم/FACEIT/ESEA) باید از whitelist دامنه، Magic Header، ضدبمب BZ2/GZ (`server/services/demo-security.js`) و صف `Memory/Redis` (`server/services/queue-adapter.js`) عبور کنند؛ ابزارهای مربی هوشمند عاملی از `server/services/ai-tools/registry.js` (حداکثر ۳ فراخوانی و تأیید کاربر پیش از نوشتن) کنترل می‌شوند.
   - الگوی Master Deny در `/firestore.rules`، ادمین‌محور بودن `/system/membership` و `/system/quota`، قفل `/vault/sync` و سقف TTL `۷` روزهٔ `/pending_imports` بدون ذخیرهٔ Refresh Token گوگل درایو باید حفظ شوند.
   - در HTML رشته‌ای همیشه مقادیر کاربر/API را با `esc()` امن کنید و از `window.alert` / `window.confirm` / `window.open` استفاده نکنید.
5. **دوزبانه‌سازی، سئو و تم بصری:**
   - هیچ متن کاربرپسندی را hardcode نکنید؛ کلیدها را هم‌زمان در `fa` و `en` داخل `/public/i18n/i18n.js` (کلاینت) و `/server/locales/registry.js` (سرور) اضافه کنید؛ در صفحات عمومی هرگز فارسی داخل `en` یا واژهٔ «لابی»/اسامی کلاب در فضای شخصی نیاورید.
   - در CSS از ویژگی‌های منطقی `RTL/LTR` استفاده کنید؛ رنگ‌بندی ثابت تیم‌ها (بهاره `#B4F71E`، فرتنگ `#E52131`) و تم Obsidian & Champagne Gold (`#F3CE74`) فقط متعلق به `/public/css/pages/lobby.css` است.
6. **PWA و تست‌های سورس‌خوان:**
   - پس از افزودن هر فایل جدید به `/public/js/`، مسیر آن را به `CORE_ASSETS` در `/public/sw.js` اضافه کنید و **`CACHE_NAME`** را یک نسخه ارتقا دهید.
   - تست‌های `smoke_contract_test.mjs` و `security_redteam_test.mjs` متن خام ماژول‌ها را بررسی می‌کنند؛ هنگام تغییر ساختار آن‌ها، مسیر خواندن تست را همگام کنید.

---

## ۴. فایل‌های دمو خام برای تست (Raw Fixtures)

- دموهای خام پردازش‌نشده (`.dem` / `.dem.bz2`) در ریلیز عمومی گیت‌هاب نگهداری می‌شوند:
  **`https://github.com/MamadTheGreat/CS2/releases/tag/Test-Demo-Fixture`**
- مسیر محلی آن‌ها **`/demo-extractor/tests/fixtures/raw/`** است (در `.gitignore` نادیده گرفته می‌شود تا مخزن سنگین نشود).
- برای دریافت خودکار همهٔ دموهای خام (شامل هر مپ جدیدی که کاربر به همین Release اضافه کند):
  ```bash
  npm run demos:fetch                                  # دانلود فقط فایل‌های جدید یا ناقص
  node scripts/fetch-test-demos.mjs --only=Dust2       # دانلود یک مپ خاص
  node scripts/fetch-test-demos.mjs --dry-run          # فقط لیست فایل‌های موجود روی Release
  ```
- خروجی‌های سبک JSON مرجع برای تست‌های خودکار سریع در **`/demo-extractor/tests/fixtures/`** نگهداری می‌شوند (`inferno_regulation_reference.parsed.json`، `mirage_ot_reference.parsed.json` و `v4_mechanics_replay_reference.parsed.json`).
- هر زمان کاربر روی استخراجگر/رادار تغییر خواست و تست واقعی دمو لازم بود، ابتدا `npm run demos:fetch` را اجرا کنید، سپس پایپ‌لاین را روی فایل‌های `raw/` تست بگیرید. هیچ فایل دمو خامی را داخل `/public/` قرار ندهید.


---

## ۵. گیت تأیید اجباری پس از هر تغییر کد

پیش از اعلام اتمام هر تسک کدی، تمام این دستورات باید بدون خطا عبور کنند:

```bash
npm run i18n:check                                          # تطابق دوزبانه fa/en، HTML و سرور (3070 / 198)
npm run build                                               # بررسی سینتکس تمام فایل‌های JS (135 فایل)
npm run lint                                                # سینتکس + eslint firestore.rules
node demo-extractor/tests/smoke_contract_test.mjs --strict  # تست قراردادی کامل (188 بررسی)
node demo-extractor/tests/security_redteam_test.mjs --strict # ممیزی نفوذ خودکار Red-Team (35/35)
node demo-extractor/tests/v5_schema_contract_test.mjs       # قرارداد اسکیمای v4/v5 (11 تست)
node demo-extractor/tests/calibration_audit_test.mjs        # ممیزی کالیبراسیون TTD و Golden Set
bun test firestore.rules.test.ts                            # تست قوانین امنیت Firestore (11 تست)
```

---

## ۶. قرارداد گزارش‌دهی کوتاه به کاربر

- خلاصهٔ تغییر، فایل‌های دست‌خورده و نتیجهٔ تست‌ها را کوتاه و شفاف به فارسی گزارش دهید.
- اگر یک تصمیم یا تغییر معماری جدیدی رخ داد، سند مرتبط در `/docs/` را نیز همگام کنید.
