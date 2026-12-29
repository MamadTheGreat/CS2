# استانداردهای نگارش کد و توسعهٔ آینده (`CODING_CONVENTIONS.md`)

> **وضعیت سند:** 🟢 فعال — مرجع عملی توسعهٔ `MatchMind CS2` همگام با معماری **`v6.0`** (سرویس‌ورکر **`cs2-lobby-pwa-v178`**)  
> **مستندات مکمل:** [`/docs/PROJECT_MAP.md`](./PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](./DOCS_INDEX.md) · [`/docs/archive/STATUS_V6.md`](./archive/STATUS_V6.md) · [`/docs/archive/STATUS_V5.md`](./archive/STATUS_V5.md) · [`/docs/guides/I18N_CONTRIBUTING.md`](./guides/I18N_CONTRIBUTING.md) · [`/STATUS.md`](../STATUS.md)

این سند قواعد عملی و غیرمذاکرهٔ افزودن یا تغییر کد در پروژه را تعریف می‌کند تا هیچ قابلیت جدیدی یکپارچگی معماری، امنیت، `i18n`، کش آفلاین یا تست‌های قراردادی را نشکند.

---

## ۱. ساختار ماژول‌ها، سقف اندازه و الگوی Barrel Re-export

### قواعد اندازهٔ هدف فایل‌ها
- **نقطهٔ ورود سرور (`/server.js`):** همیشه نازک بماند (فعلاً `140` خط) و فقط middlewareها، wire کردن سرویس‌ها (`queue-adapter`, `sync-scheduler`) و ثبت ماژول‌های `server/routes/*` (`10` ماژول) را انجام دهد.
- **مسیرهای API (`/server/routes/*.routes.js`):** منطق تجاری سنگین را مستقیماً در route ننویسید؛ به `server/services/*` بسپارید.
- **اندازهٔ هدف ماژول جدید:** ترجیحاً زیر **۶۰۰ تا ۹۰۰ خط** و **تک‌مسئولیتی** (data/normalizer، view/renderer، controller/API، یا store).
- **زمان تفکیک:** اگر یک فایل ESM از ~۱٬۵۰۰ خط عبور کرد و چند مسئولیت مستقل داشت، آن را به پوشهٔ هم‌نام تفکیک کنید.
- **استثناهای آگاهانه (یکپارچه بمانند):**
  - `/public/radar-map.js` (`8,783` خط — اسکریپت کلاسیک IIFE/UMD با state متمرکز، پخش تطبیقی `64Hz` با دیکدر `MMR1`، مکث خودکار روی `critical_moments`، `Auto-Seeding` و ارجاعات `vm.runInNewContext` در تست)
  - `/public/i18n/i18n.js` (`7,380` خط — موتور ترجمه و دیکشنری مرکزی با `3,362` کلید در `56` namespace)
  - `/demo-extractor/node_pipeline.mjs` (`12,424` خط — پایپ‌لاین استخراج دمو `v6.0` با `MatchMind Rating`، `win_prob_table v6.0`، مدل ترکیبی `Model C`، `critical_moments` و `replay.bin.gz`)

### الگوی اجباری Barrel Re-export
هر زمان فایل بزرگی تفکیک می‌شود، فایل اصلی باید به‌عنوان پوستهٔ نازک `re-export` حفظ شود تا **هیچ import بیرونی نشکند**:

```js
// server/services/example.js (Barrel نازک — بدون منطق تجاری)
export { normalizeFoo, mapBar } from './example/normalizers.js';
export { buildBazReport } from './example/reports.js';
```

- **صفر وابستگی دایره‌ای (`cycles: 0`):** زیرماژول‌های داخلی (`./example/a.js` و `./example/b.js`) هرگز نباید فایل Barrel والد (`../example.js`) را import کنند؛ اگر بین دو زیرماژول اشتراک لازم است، جهت وابستگی را یک‌طرفه نگه دارید یا از hook/callback ران‌تایم (مانند `driveRuntimeHooks` در `public/js/core/drive/`) استفاده کنید.
- **حفظ سازگاری تست و PWA:**
  - اگر تست `demo-extractor/tests/smoke_contract_test.mjs` سورس خام فایل را می‌خواند، مسیر خواندن در تست را به مجموعهٔ فایل Barrel + زیرماژول‌ها همگام کنید.
  - اگر فایل جدیدی به `/public/js/` اضافه می‌کنید، آن را به `CORE_ASSETS` در `/public/sw.js` بیفزایید و **`CACHE_NAME`** را یک نسخه ارتقا دهید.

---

## ۲. استانداردهای CSS، توکن‌ها، دوجهته بودن (`RTL/LTR`) و تم‌های بصری

### توکن‌های اصلی (`/public/css/tokens.css`)
- **فضای اصلی تحلیل فردی (Obsidian Slate + Tactical Acid Lime + CT Cyan):**
  - بوم و سطوح: `--bg-canvas` (`#090d11`), `--bg-surface-1` (`#111820`), `--bg-surface-2` (`#161f28`), `--bg-surface-3` (`#1d2834`)
  - خطوط جداکننده: `--border-subtle`, `--border-muted`, `--border-strong` (`#293540`)
  - متن‌ها: `--ink-primary` (`#edf2f5`), `--ink-secondary` (`#a4b2be`), `--ink-muted` (`#7d8c9a`)
  - رنگ‌های تأکیدی و معنایی: `--accent-primary` (`#c8f36b`), `--accent-ct` (`#38bdf8`), `--accent-t` (`#f59e0b`), `--accent-danger` (`#ff6269`), `--accent-success` (`#34d399`)
- **فضای اختصاصی کلاب ۵v۵ (`/public/css/pages/lobby.css` — Obsidian & Champagne Gold):**
  - سطوح عمیق: `#0B0E11`, `#11161B`, `#171F27`
  - طلایی شامپاین کلاب: `#F3CE74` (روشن), `#997B28` (مات), `rgba(212, 175, 55, 0.11)` (گرادیان/هایلایت)
  - رنگ‌بندی ثابت تیم‌ها (با حاشیهٔ سیاه خوانایی `-webkit-text-stroke: 2px #000000`):
    - **تیم بهاره** (`.lobby-team-name--bahare`): `#B4F71E`
    - **تیم فرتنگ** (`.lobby-team-name--fartang`): `#E52131`
- هرگز رنگ تیم‌ها یا تم طلایی کلاب را به صفحات تحلیل فردی (`coach`, `upload`, `matches`, `maps`) نشت ندهید و برعکس.

### قواعد دوجهته (`RTL` / `LTR`) و CSS تمیز
- از **ویژگی‌های منطقی CSS** به‌جای جهت‌های ثابت فیزیکی استفاده کنید: `margin-inline-start` / `padding-inline-end` / `inset-inline-start` / `border-inline-start` / `text-align: start`.
- هر صفحهٔ جدید فقط یک فایل استایل در `/public/css/pages/<page>.css` داشته باشد.
- از نوشتن `style="..."` داخل HTML/JS پرهیز کنید؛ مگر برای مقادیر کاملاً پویا (مثل درصد عرض نوار پیشرفت یا مختصات رادار).
- اندازهٔ فونت هیچ متنی نباید از کف خوانایی (`--fs-2xs: 0.75rem` / `12px`) کمتر شود.

---

## ۳. قوانین دوزبانه‌سازی (`i18n` فارسی و انگلیسی)

- هیچ متن کاربرپسندی نباید به‌صورت hardcode در HTML یا JS یا پاسخ خطای سرور نوشته شود.
- **سمت کلاینت:** کلیدهای جدید را در `/public/i18n/i18n.js` به‌صورت هم‌زمان در **هر دو زبان `fa` و `en`** اضافه کنید (با نام‌گذاری namespace محور مثل `settings.byokTitle`).
- **سمت سرور:** پیام‌های خطا و پاسخ‌های API را در `/server/locales/registry.js` به‌صورت هم‌زمان در `fa` و `en` ثبت کنید.
- **نبود فارسی در دیکشنری `en`:** اسکریپت ممیزی وجود حروف فارسی در کلیدهای انگلیسی و عدم تطابق placeholderها (`{count}`, `{name}`, ...) را رد می‌کند.
- **الزام اجرا پس از هر تغییر متنی:**
  ```bash
  npm run i18n:check
  ```
- برای جزئیات افزودن زبان جدید از [`/docs/guides/I18N_CONTRIBUTING.md`](./guides/I18N_CONTRIBUTING.md) استفاده کنید.

---

## ۴. قوانین امنیتی و ایزوله‌سازی اجباری

1. **جداسازی کامل `public_user` (`fb_*`) از کلاب ۵v۵:**
   - تمام مسیرهای نوشتن کلاب ۵v۵ باید از `route-policy.js` (`club_member` / `club_admin`) با گارد اجباری `allowPublicUser: false` محافظت شوند (`lobby.routes.js`).
   - در مربی هوشمند (`ai-context/chat-context.js` و `coach-master-prompt.js`) و تخته تاکتیک (`strat-board.js` / `lineups.js`)، کاربران `solo_pro` نباید هیچ ارجاع، نقش یا دادهٔ مربوط به تیم‌های بهاره/فرتنگ، درفت یا مدال‌های کلاب را دریافت کنند.
2. **صفر راز در مرورگر (`Zero Secrets`):**
   - هیچ کلید API سرور (`STEAM_WEB_API_KEY`, `FACEIT_API_KEY`)، کلید BYOK، کد `steamAuthCode` یا توکن Google Drive را در `localStorage` یا `sessionStorage` ذخیره نکنید.
   - توکن Google Drive (`drive.file`) **صرفاً در RAM** نگهداری می‌شود (`public/js/core/drive/drive-auth.js`).
3. **BYOK، Sync Vault و سهمیهٔ UTC:**
   - کلید شخصی Gemini (`/users/{uid}/vault/gemini` از طریق `byok.js`) و کدهای همگام‌سازی استیم (`/users/{uid}/vault/sync` از طریق `sync-vault.js`) صرفاً سمت سرور با `AES-256-GCM + AAD` مقید به `uid` رمزنگاری می‌شوند و هرگز به صورت متن ساده به مرورگر برنمی‌گردند.
   - در خطاها و لاگ‌ها همیشه خروجی را از `redactApiKeySecrets` / `redactSecrets` عبور دهید تا هیچ بخشی از کلید نشت نکند.
   - پیش از مصرف سهمیهٔ کاربر در عملیات سنگین دمو/AI/Auto-Sync بررسی پیش‌نیاز انجام دهید و در خطای بالادستی سهمیه را `refund` کنید (`server/services/quota.js`).
4. **امنیت دمو، مربی واحد، تخته تاکتیک `v2` و ضد-SSRF:**
   - هر فایل `.dem`/`.dem.bz2` ورودی (دستی یا Auto-Sync از رجیستری `server/services/providers/registry.js`) باید از بررسی whitelist دامنه، Magic Header، ضدبمب BZ2/GZ (`server/services/demo-security.js`)، ریدایرکت‌گارد و صف `Memory/Redis` (`server/services/queue-adapter.js`) عبور کند.
   - تمام پرامپت‌های زمان اجرای هوش مصنوعی باید از `coach-master-prompt.js` با مرزبندی صریح `<<UNTRUSTED_DATA>>` عبور کنند؛ فراخوانی‌های `Function Calling` منحصراً به ۶ ابزار inside `ai-tools/registry.js` (`max 3/turn` + گارد مالکیت `ownership-guard.js` + اعتبارسنجی مختصات `[0..1024]`) محدودند و هر نوشتن داده منوط به کلیک تأیید کاربر (`HITL`) است.
   - هدرهای امنیتی `CSP` (بدون `unsafe-eval`/`unsafe-inline` اسکریپت)، `frame-ancestors 'none'` و گارد `Origin`/CSRF در `server/middleware/security-headers.js` و `auth.js` باید حفظ شوند.
5. **قوانین Firestore (`/firestore.rules`) و تست:**
   - الگوی پیش‌فرض Master Deny (`allow read, write: if false;`) باید حفظ شود.
   - کلکسیون‌های `/system/membership` و `/system/quota` صرفاً توسط ادمین/سرور قابل نوشتن هستند و `/pending_imports` به سقف عمر `۷` روز و صفر نگهداری توکن Drive مقید است.
   - هر تغییر در `firestore.rules` باید با `npm run lint` و `bun test firestore.rules.test.ts` (`14/14`) بررسی شود.
6. **ممنوعیت Injection، XSS و سیاست `null`-Safe (`Model C` / `TTD` / `Strat v2`):**
   - هنگام تولید HTML رشته‌ای در فرانت‌اند، تمام مقادیر کاربر/API را از `esc()` عبور دهید و در اسناد تخته تاکتیک `strat.schema.v2` پاک‌سازی کاراکترهای کنترل/`[<>]` و بررسی بازهٔ `[0..1024]` را در کلاینت و سرور هم‌تراز نگه دارید.
   - متریک‌های فاقد نمونهٔ کافی در دموهای قدیمی صریحاً `null` می‌مانند (هرگز با `0` پر نشوند)؛ `TTD` برچسب `ttd_confidence` را شفاف گزارش می‌دهد و `Model C` در نبود شواهد کافی مقدار `neutral_insufficient` با `score: null` برمی‌گرداند.
   - از `window.alert` / `window.confirm` / `window.open` استفاده نکنید؛ دیالوگ داخلی بسازید.

---

## ۵. سه دستورالعمل گام‌به‌گام (Recipes)

### دستورالعمل ۱: چطور یک صفحهٔ جدید (SPA) اضافه کنیم؟
1. فایل منطق صفحه را در `/public/js/pages/<name>.js` بسازید و تابع `export function mount(container, { router })` را پیاده‌سازی کنید.
2. استایل صفحه را در `/public/css/pages/<name>.css` (فقط با توکن‌های `tokens.css` و ویژگی‌های منطقی `RTL/LTR`) ایجاد کنید.
3. مسیر جدید را در `/public/js/core/router.js` (و در صورت نیاز منوی `/public/js/components/header.js`) ثبت کنید و در `/public/app.html` لینک CSS صفحه را بیفزایید.
4. تمام کلیدهای متنی جدید را در `fa` و `en` داخل `/public/i18n/i18n.js` اضافه کنید.
5. فایل‌های JS/CSS جدید را به `CORE_ASSETS` در `/public/sw.js` بیفزایید و `CACHE_NAME` را ارتقا دهید.
6. اگر صفحه عمومی/سئومحور است، روت SSR و اسلات‌های متا را در `/server/routes/pages.routes.js` و `/server/seo/` ثبت کنید (به‌همراه `sitemap.js`، `robots.txt` و `PUBLIC_NAV_ROUTES`).
7. گیت تأیید را اجرا کنید: `npm run i18n:check && npm run build && npm run lint && node demo-extractor/tests/smoke_contract_test.mjs --strict && node demo-extractor/tests/security_redteam_test.mjs --strict`.

### دستورالعمل ۲: چطور یک مسیر API جدید اضافه کنیم؟
1. منطق تجاری را در یک سرویس مشخص داخل `/server/services/` بنویسید (و اگر سرویس Barrel دارد، تابع را از آن `re-export` کنید).
2. مسیر Express را در ماژول مرتبط داخل `/server/routes/*.routes.js` **صرفاً از طریق `createPolicyRouter(app, ...)` / `definePolicyRoute(...)`** ثبت کنید (`server/middleware/route-policy.js`) و سطح دسترسی دقیق آن (`public_read`، `solo_owner`، `club_member` یا `club_admin`) را صریح بدهید.
3. برای مسیرهای کلاب ۵v۵ (`club_member` / `club_admin`) حتماً `allowPublicUser: false` و جداسازی کامل از `solo_pro` را حفظ کنید (`route-policy` در زمان boot خطا می‌اندازد اگر نقض شود).
4. ورودی‌ها (`body`/`query`/`params`) را با `/server/middleware/input-guard.js` اعتبارسنجی قطعی کنید، خطاها را با کلید دوزبانهٔ `/server/locales/registry.js` به `next(err)` بفرستید و برای مسیرهای مصرف‌کنندهٔ AI/دمو از `quota.js` (با `refund` در خطا) و `rateLimitProfile` استفاده کنید.
5. یک تست قراردادی مرتبط به `demo-extractor/tests/smoke_contract_test.mjs` اضافه کنید و گیت کامل را همراه با `security_redteam_test.mjs --strict` اجرا کنید (`RT-9` هر route خام خارج از سیاست را رد می‌کند).

#### `Secure Route Checklist` (چک‌لیست اجباری ۵بندی پیش از commit مسیر جدید)
1. **سیاست و نقش (`Policy-First`):** آیا مسیر با `policy.<method>()` و یکی از ۴ سطح `public_read | solo_owner | club_member | club_admin` ثبت شده و روی مسیرهای کلاب `allowPublicUser: false` برقرار است؟
2. **مالکیت و ایزوله‌سازی (`Tenant Guard`):** آیا مالکیت منبع بر اساس `uid`/`ownerKey` بررسی شده و دادهٔ کاربر عمومی (`fb_*`) یا `solo_pro` هیچ تماسی با داده‌های کلاب ۵v۵ ندارد؟
3. **ورودی و ضدتزریق (`Input Guard`):** آیا `body`/`query`/`params` بدون فیلد ناشناس، بدون کلیدهای Prototype Pollution (`__proto__`)، با سقف `maxBodyBytes` و نرمال‌سازی `input-guard.js` بررسی شده‌اند؟
4. **پاک‌سازی خطا و راز (`Error Hygiene`):** آیا خطا از طریق `createError(..., { code, messageKey })` و `next(err)` عبور می‌کند تا `redactAllServerSecrets` بدون افشای `stack` یا توکن خروجی دهد؟
5. **سهمیه، ریت‌لیمیت و آزمون (`Rate & Gate`):** آیا `rateLimitProfile`/`rateLimitBucket` متناسب تنظیم شده، در عملیات حذف تمامی کش‌ها/صف‌ها پاک می‌شوند، و دستور `node demo-extractor/tests/security_redteam_test.mjs --strict` با `0 FINDINGS` عبور می‌کند؟

### دستورالعمل ۳: چطور یک قابلیت کلاب ۵v۵ اضافه کنیم؟
1. **سمت سرور:** منطق محاسباتی یا ذخیره در Sheets را در زیرماژول مناسب `/server/services/sheets-store/` (مثل `medals-goals.js` یا `google-api.js`) اضافه کنید و در `sheets-store.js` re-export کنید.
2. **مسیر API:** روت را در `/server/routes/lobby.routes.js` ثبت کنید و حتماً اطمینان حاصل کنید که کاربر عمومی (`public_user` / `fb_*`) امکان نوشتن ندارد (`allowPublicUser: false`).
3. **فرانت‌اند:** کد UI را در `/public/js/lobby/<feature>.js` قرار دهید و فقط استایل‌های `/public/css/pages/lobby.css` (تم Obsidian & Champagne Gold و رنگ‌بندی `#B4F71E` بهاره / `#E52131` فرتنگ) را به‌روز کنید.
4. **ایزوله‌سازی:** هیچ کلاس، متن یا دادهٔ کلاب را در صفحات فردی (`dashboard`, `matches`, `coach`, `maps`, `upload`) یا پرامپت `solo_pro` وارد نکنید؛ برای اعضاء رسمی در تنظیمات از فلگ `isMember` در `settings-tabs.js` استفاده کنید.
5. **ثبت در `sw.js` و `i18n`:** فایل جدید را به `CORE_ASSETS` در `/public/sw.js` بیفزایید، `CACHE_NAME` را بالا ببرید و کلیدهای دوزبانه را در `i18n.js` اضافه کنید.
6. **راستی‌آزمایی نهایی:** `npm run i18n:check`، `npm run build`، `npm run lint` و `node demo-extractor/tests/smoke_contract_test.mjs --strict`.
