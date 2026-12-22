# `AGENTS.md` — راهنمای شروع سریع هوش مصنوعی در پروژهٔ `MatchMind CS2`

این فایل نقطهٔ ورود واحد برای هر دستیار هوش مصنوعی (در هر ابزار یا چت جدید) است. **پیش از ایجاد، ویرایش یا حذف هر فایلی، این دستورالعمل را دقیقاً دنبال کنید.**

---

## ۱. معرفی پروژه و معماری دو‌فضایی

**MatchMind CS2** یک پلتفرم دوزبانه (`fa` راست‌به‌چپ / `en` چپ‌به‌راست) تحلیل دموهای Counter-Strike 2 (`.dem` / `.dem.bz2`) و مربی‌گری هوشمند است که از **دو فضای کاملاً ایزوله** تشکیل می‌شود:

1. **تحلیل فردی (`solo_pro` / `public_user` / `fb_*`):** ورود با Google Sign-In ← نشست `HttpOnly` ← تنظیمات و اهداف در **Cloud Firestore** (`/users/{uid}`، `goals`، `matches`، `vault/gemini`) + آرشیو JSON دموها در پوشهٔ شخصی **`CS2 Data`** روی **Google Drive** خود کاربر (`drive.file`، **توکن صرفاً در RAM**).
2. **کلاب دوستانهٔ ۵v۵ (`community_member` / ادمین):** تیم‌ساز بهاره/فرتنگ، درفت وزنی، وتوی BO3/BO5، تاریخچه مسابقات و مدال‌ها با ذخیره در **Google Sheets / Drive** ادمین (`sheets-store` و لینک دعوت `CS2L-`).

- **وضعیت فعلی پروژه:** نقشهٔ راه بازسازی `v3.0` کامل شده است (`۳۴ / ۳۴` ✅ — `16.13 MB`، `236` فایل، سرویس‌ورکر `cs2-lobby-pwa-v50`).

---

## ۲. ترتیب اجباری مطالعهٔ مستندات (پیش از کدنویسی)

کل پروژه را بدون هدف اسکن نکنید؛ دقیقاً به این ترتیب سراغ مستندات مرجع بروید:

1. **`/docs/PROJECT_MAP.md`** ← برای فهمیدن جریان داده‌ها، درخت واقعی پوشه‌ها و پیدا کردن فوری فایل هر قابلیت (جدول بخش ۴).
2. **`/docs/CODING_CONVENTIONS.md`** ← پیش از نوشتن هر خط کد، برای رعایت ساختار ماژول، الگوی Barrel، قواعد CSS/RTL، رنگ‌بندی کلاب، `i18n` و ۳ دستورالعمل گام‌به‌گام (صفحهٔ جدید، API جدید، قابلیت کلاب).
3. **`/docs/DOCS_INDEX.md`** ← اگر نیاز به سند تخصصی‌تر داشتید (مثل `OAUTH_PRODUCTION_GUIDE.md`، `I18N_CONTRIBUTING.md` یا مستندات `demo-extractor/`).
4. **`/STATUS.md`** ← فقط برای مرور تاریخچهٔ تغییرات و تصمیمات فنی انجام‌شده.

> ⚠️ **هشدار:** فایل‌های داخل **`/docs/archive/`** صرفاً سابقهٔ تاریخی نسخهٔ `v2.0` هستند. **هرگز** مسیر فایل‌ها یا معماری فعلی را از روی آن‌ها پیاده‌سازی نکنید؛ همیشه کد واقعی روی دیسک و `docs/PROJECT_MAP.md` را معیار قرار دهید.

---

## ۳. خطوط قرمز غیرقابل‌مذاکره (Red Lines)

1. **جداسازی کامل `public_user` (`fb_*`) از کلاب ۵v۵:**
   - هیچ کاربر عمومی نباید اجازهٔ نوشتن روی کلاب ۵v۵ داشته باشد (`allowPublicUser: false` در `POST /api/lobby`).
   - در مربی هوشمند `solo_pro` (`server/services/ai-context/chat-context.js`)، هیچ نام، داده یا کپی مربوط به تیم‌های بهاره/فرتنگ، درفت یا مدال‌های کلاب نباید نشت کند.
2. **صفر راز در مرورگر (`Zero Secrets`):**
   - هیچ API Key سرور، کلید شخصی Gemini (`BYOK`) یا توکن Google Drive را در `localStorage` یا `sessionStorage` ذخیره نکنید.
   - توکن Google Drive فقط در حافظهٔ RAM نگهداری می‌شود (`public/js/core/drive/drive-auth.js`).
   - کلید BYOK فقط سمت سرور با `AES-256-GCM + AAD` مقید به `uid` رمزنگاری می‌شود (`server/services/byok.js`) و در خطاها/لاگ‌ها باید از `redactApiKeySecrets` عبور کند.
3. **الگوی Barrel Re-export و صفر چرخه (`cycles: 0`):**
   - سرویس‌های `demo-insights.js`، `sheets-store.js`، `ai-context.js`، `demo-pipeline.js` و `public/js/core/drive.js` پوسته‌های نازک `re-export` هستند؛ importهای بیرونی و نام exportها را نشکنید.
   - زیرماژول‌های داخلی هرگز نباید فایل Barrel والد را import کنند.
   - فایل‌های `/public/radar-map.js` (IIFE کلاسیک با ۱۰ تست VM)، `/public/i18n/i18n.js` و `/demo-extractor/node_pipeline.mjs` را **بدون درخواست صریح تفکیک نکنید**.
4. **امنیت دمو و Firestore:**
   - فایل‌های دمو باید از Magic Header و ضدبمب BZ2 (`server/services/demo-security.js`) و صف محدود FIFO (`server/services/demo-queue.js`) عبور کنند.
   - الگوی Master Deny در `/firestore.rules` و ادمین‌محور بودن `/system/membership` و `/system/quota` باید حفظ شود.
   - در HTML رشته‌ای همیشه مقادیر کاربر/API را با `esc()` امن کنید و از `window.alert` / `window.confirm` / `window.open` استفاده نکنید.
5. **دوزبانه‌سازی و تم بصری:**
   - هیچ متن کاربرپسندی را hardcode نکنید؛ کلیدها را هم‌زمان در `fa` و `en` داخل `/public/i18n/i18n.js` (کلاینت) و `/server/locales/registry.js` (سرور) اضافه کنید.
   - در CSS از ویژگی‌های منطقی `RTL/LTR` استفاده کنید؛ رنگ‌بندی ثابت تیم‌ها (بهاره `#B4F71E`، فرتنگ `#E52131`) و تم Obsidian & Champagne Gold (`#F3CE74`) فقط متعلق به `/public/css/pages/lobby.css` است.
6. **PWA و تست‌های سورس‌خوان:**
   - پس از افزودن هر فایل جدید به `/public/js/`، مسیر آن را به `CORE_ASSETS` در `/public/sw.js` اضافه کنید و **`CACHE_NAME`** را یک نسخه ارتقا دهید.
   - تست `demo-extractor/tests/smoke_contract_test.mjs` متن خام چند ماژول تفکیک‌شده را می‌خواند؛ هنگام تغییر ساختار آن‌ها، مسیر خواندن تست را همگام کنید.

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
- خروجی‌های سبک JSON مرجع برای تست‌های خودکار سریع در **`/demo-extractor/tests/fixtures/`** نگهداری می‌شوند (`inferno_regulation_reference.parsed.json` و `mirage_ot_reference.parsed.json`).
- هر زمان کاربر روی استخراجگر/رادار تغییر خواست و تست واقعی دمو لازم بود، ابتدا `npm run demos:fetch` را اجرا کنید، سپس پایپ‌لاین را روی فایل‌های `raw/` تست بگیرید. هیچ فایل دمو خامی را داخل `/public/` قرار ندهید.


---

## ۵. گیت تأیید اجباری پس از هر تغییر کد

پیش از اعلام اتمام هر تسک کدی، تمام این دستورات باید بدون خطا عبور کنند:

```bash
npm run i18n:check                                          # تطابق دوزبانه fa/en، HTML و سرور
npm run build                                               # بررسی سینتکس تمام فایل‌های JS
npm run lint                                                # سینتکس + eslint firestore.rules
node demo-extractor/tests/smoke_contract_test.mjs --strict  # تست قراردادی کامل (۹۸ بررسی)
```

---

## ۶. قرارداد گزارش‌دهی کوتاه به کاربر

- خلاصهٔ تغییر، فایل‌های دست‌خورده و نتیجهٔ تست‌ها را کوتاه و شفاف به فارسی گزارش دهید.
- اگر یک تصمیم یا تغییر معماری جدیدی رخ داد، سند مرتبط در `/docs/` را نیز همگام کنید.
