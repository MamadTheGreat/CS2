# نقشهٔ راه جامع بازطراحی، ماژولارسازی و سئوی بین‌المللی **`CS2 Coach`** (`v2.0`)

> **تاریخ تدوین:** ۱۹ دسامبر ۲۰۲۶  
> **برند و زبان پیش‌فرض:** `CS2 Coach` — تشخیص خودکار زبان مرورگر با **بازگشت پیش‌فرض انگلیسی (`en`, `LTR`)** و پشتیبانی کامل فارسی (`fa`, `RTL`)  
> **فاز فعلی پروژه:** فاز ۰ آمادهٔ شروع (`۰ / ۴۴` | هیچ اقدامی هنوز اجرا نشده)  
> **اقدام عملی بعدی:** **اقدام ۰.۱.۱** (ساخت لایهٔ توکن‌های طراحی، تایپوگرافی بین‌المللی و حذف فونت قدیمی `Digikala` در `/public/css/tokens.css` و `/public/css/base.css` مطابق `DESIGN_SYSTEM_AND_LAYOUT.md`)
>
> ⚠️ **قانون الزامی به‌روزرسانی (Mandatory Tracking Rule):**  
> **پس از انجام هر تغییر و اتمام هر «اقدام عملی» (سطح ۳)، «گام اصلی» (سطح ۲) یا «فاز اصلی» (سطح ۱)، وضعیت آن مورد باید فوراً در همین فایل (`STATUS.md`) به‌روزرسانی شود:**  
> ۱. تیک‌زدن چک‌باکس (`[ ]` ← `[x]`) برای اقدام عملی تمام‌شده؛  
> ۲. به‌روزرسانی برچسب وضعیت گام و فاز (`🟡 در حال اجرا` هنگام شروع، `✅ تکمیل شده` پس از تأیید)؛  
> ۳. همگام‌سازی شمارندهٔ جدول کلان و خط «فاز فعلی پروژه» در بالای سند؛  
> ۴. ثبت جزئیات تغییرات، فایل‌های دست‌خورده و نتیجهٔ تست در بخش ۶ («لاگ اجرا و تغییرات»)؛  
> ۵. **مشخص کردن دقیق «اقدام عملی بعدی»** در بالای سند، بخش ۵ و پایان هر پاسخ. هیچ اقدامی بدون ثبت در این فایل پایان‌یافته محسوب نمی‌شود.

---

## ۱. هدف نهایی و چشم‌انداز بازطراحی (`v2.0`)

در نسخهٔ قبلی تمام قابلیت‌های تحلیلی و امنیتی `CS2 Coach` با موفقیت ساخته شدند، اما به دلیل اضافه‌شدن تدریجی امکانات، اکنون کل فرانت‌اند در یک فایل **`Index.html` `3.9 MB` (`23,114` خط و ۱۴ صفحه)** و کل بک‌اند در یک فایل **`server.js` `892 KB` (`20,603` خط)** متمرکز شده‌اند.

**هدف نهایی این نقشهٔ راه** تبدیل این تک‌صفحهٔ سنگین به یک **پلتفرم بین‌المللی، فوق‌سریع، سئومحور و ماژولار** با کیفیت طراحی سطح جهانی (`Leetify` / `Scope.gg` / `HLTV`) است؛ بدون آنکه حتی یک قابلیت تحلیلی، امنیتی یا ایزوله‌سازی داده از دست برود:

1. **مدل ترکیبی SEO-First + App Shell فوق‌سبک:** صفحات عمومی (`/`, `/fa`, `/cs2-demo-analyzer`, `/cs2-radar-heatmap`, `/cs2-rank-benchmarks`, `/sample`, `/about`, `/privacy`) به‌صورت **HTML مستقل واقعی با SSR سبک** برای رتبهٔ برتر گوگل و سرعت عالی؛ و فضای کاری (`/dashboard`, `/upload`, `/matches*`, `/maps`, `/coach`, `/settings`, `/lobby/*`) درون یک پوستهٔ سبک (`app.html < 18 KB`) با ماژول‌های جداگانهٔ **Lazy-Loaded ES Modules** تا توکن Google Drive در حافظهٔ موقت (RAM)، آپلودر دمو و چت مربی هنگام جابه‌جایی بین تب‌ها زنده بمانند.
2. **لندینگ پیج جهانی و سئوی عمیق:** طراحی، متن دوزبانه (`EN` + `FA`)، تصاویر هماهنگ `.webp`، متاتگ‌ها، `hreflang`، `sitemap.xml`، `robots.txt` و اسکیماهای Schema.org (`WebApplication`, `WebSite`, `FAQPage`, `BreadcrumbList`).
3. **چیدمان تمیز و ویترین متعادل ۵v۵:** هدر خلوت با حداکثر ۵ تب اصلی فضای شخصی؛ نمایش متعادل و کم‌تنش **`5v5 Showcase` (`/lobby`)** پس از یک خط جداکنندهٔ ظریف در هدر (نه پررنگ، نه پرت و دورافتاده) و کارت معرفی شفاف در لندینگ؛ و ایزوله‌سازی کامل `/admin` در `admin.html`.
4. **تفکیک هم‌زمان بک‌اند (`server.js` ← `/server/*`):** شکستن فایل ۲۰ هزار خطی سرور به ماژول‌های تمیز `config/`, `locales/`, `middleware/`, `seo/`, `services/` و `routes/` هم‌گام با فرانت‌اند.
5. **دارایی‌های بصری یکپارچه و رفع نقص‌ها:** تولید ۷ تصویر اختصاصی لندینگ/OG، افزودن **`/public/assets/maps/vertigo.webp`** غایب و بهینه‌سازی تصویر ناحیهٔ آپلود با هارمونی کامل `#090d11` / `#111820` / `#c8f36b` / `#38bdf8`.

---

## ۲. اصول بنیادین و الزامات غیرقابل‌مذاکره

1. **حداکثر سرعت و کارایی (Core Web Vitals):** `LCP < 2.0s`، `INP < 200ms`، `CLS < 0.05`، `Lighthouse Performance >= 95` و `SEO = 100`. حجم `landing.html + landing.css` زیر `35 KB` (gzipped) و مجموع تصاویر اولین لود دسکتاپ لندینگ زیر `130 KB`.
2. **سئو بدون وابستگی به اجرای JS:** تمام متن‌های اصلی، تیتر `<h1>` یکتا، `FAQPage` و لینک‌های داخلی در HTML خالص سمت سرور تحویل داده شوند و بین `EN` (`/`) و `FA` (`/fa`) تگ‌های متقابل `hreflang` برقرار باشد.
3. **زبان پیش‌فرض بین‌المللی:** تشخیص خودکار زبان مرورگر (`navigator.languages`) حفظ شود؛ در صورت تعریف‌نشدن یا پشتیبانی‌نشدن زبان، شروع پیش‌فرض روی **انگلیسی (`en`, `LTR`)** باشد. ویژگی‌های منطقی CSS (`inline-start/end`) در تمام ماژول‌ها اجباری است.
4. **امنیت کامل توکن Drive و ایزوله‌سازی چندمستأجری:** توکن Google Drive همچنان صرفاً در RAM مرورگر باقی بماند، `public_user` (`fb_*`) هیچ نشانی از نام‌ها یا داده‌های لابی دوستانه نبیند، `POST /api/lobby` قفل `allowPublicUser: false` بماند، BYOK رمزنگاری‌شده (`AES-256-GCM + AAD`) و سهمیهٔ UTC دست‌نخورده عمل کنند.
5. **صفر-رگرسیون در هر گام:** استخراج فایل‌ها **لایه‌به‌لایه** انجام می‌شود؛ پس از هر گام باید `npm run i18n:check`، `firestore.rules.test.ts`، `smoke_contract_test.mjs --strict`، `compile_applet` و `lint_applet` سبز بمانند. (تست‌هایی که متن خام `server.js` یا `Index.html` را می‌خوانند هم‌زمان با جابه‌جایی به ماژول‌های جدید به‌روزرسانی شوند.)

---

## ۳. نقشهٔ معماری هدف و اسناد مکمل

### ۳.۱. اسناد مکمل الزامی (Single Source of Truth)
پیش از اجرای هر اقدام، جزئیات دقیق آن باید از سند مکمل مربوطه خوانده و رعایت شود:

| سند مکمل | مرجع چه جزئیاتی است؟ |
| :--- | :--- |
| **[`/DESIGN_SYSTEM_AND_LAYOUT.md`](./DESIGN_SYSTEM_AND_LAYOUT.md)** | توکن‌های رنگ/فونت/فاصله، تایپوگرافی (`Space Grotesk`/`Inter`/`Vazirmatn`/`JetBrains Mono`)، ساختار هدر و نوار موبایل، چیدمان دقیق تک‌تک صفحات (`/` تا `/admin`)، درخت پوشهٔ `/public/css` و `/public/js` و بودجهٔ سرعت. |
| **[`/LANDING_COPY_AND_SEO.md`](./LANDING_COPY_AND_SEO.md)** | متن دقیق و نهایی دوزبانه (`EN`/`FA`) کل ۹ بخش لندینگ و ۷ سوال FAQ، کلمات کلیدی، `<title>`/`meta`/OpenGraph/`hreflang`، مشخصات `robots.txt` و `sitemap.xml` و کدهای JSON-LD. |
| **[`/VISUAL_ASSET_SPEC.md`](./VISUAL_ASSET_SPEC.md)** | ممیزی دارایی‌های فعلی + جدول تولید ۹ تصویر هدف (محل دقیق، مفهوم، پالت رنگی `#090d11`/`#c8f36b`/`#38bdf8`، نسبت ابعاد، سایز، سقف `.webp`، `eager`/`lazy` و متن `alt` سئومحور دوزبانه). |
| **[`/BACKEND_MODULE_MAP.md`](./BACKEND_MODULE_MAP.md)** | نقشهٔ کامل شکستن `server.js` به ماژول‌های `/server/*` (تمام ۶۰+ مسیر HTTP)، معماری SSR سبک سئو و چک‌لیست صفر-رگرسیون تست‌ها. |
| **[`/OAUTH_PRODUCTION_GUIDE.md`](./OAUTH_PRODUCTION_GUIDE.md)** | مراحل نهایی انتشار OAuth روی دامنهٔ واقعی (`Testing` → `In Production`). |
| **[`/I18N_CONTRIBUTING.md`](./I18N_CONTRIBUTING.md)** | راهنمای نگهداری و افزودن زبان سوم در `i18n`. |

### ۳.۲. نمودار معماری جدید

```text
  [خزندهٔ گوگل / بازدیدکننده] ──► [Express SSR سبک: /server/seo/*]
                                     ├── / (EN) & /fa (FA)  ──► landing.html + landing.css (<35 KB gzip) + JSON-LD
                                     ├── /cs2-demo-analyzer | /cs2-radar-heatmap | /cs2-rank-benchmarks (+ /fa/*)
                                     ├── /sample            ──► sample.html (zero-AI live de_mirage)
                                     ├── /about & /privacy  ──► HTML مستقل هم‌سبک
                                     └── /sitemap.xml & /robots.txt

  [کاربر واردشده / مهمان ویترین] ──► [app.html (<18 KB) + router.js (History API + Lazy ES Modules)]
                                     ├── /dashboard         ──► js/pages/dashboard.js (خلاصهٔ ۵ ثانیه‌ای)
                                     ├── /upload            ──► js/pages/upload.js (ویزارد ۵مرحله‌ای دمو)
                                     ├── /matches(/:id)     ──► js/pages/matches.js (۶ زیرتب + رادار)
                                     ├── /maps              ──► js/pages/maps.js (پیک/بن + رادار ۹ مپ)
                                     ├── /coach             ──► js/pages/coach.js (معیار رنک + AI + چت)
                                     ├── /settings          ──► js/pages/settings.js (پروفایل، Drive، سهمیه، BYOK)
                                     └── /lobby/*           ──► js/lobby/*.js (ویترین متعادل ۵v۵، فقط هنگام کلیک لود می‌شود)

  [مدیر] ──────────────────────────► /admin ──► admin.html + js/admin/admin-app.js (صفر بایت برای عموم)

  [بک‌اند ماژولار /server/*] ───────► server.js (<150 خط) → config | locales | middleware | seo | services | routes
```

---

## ۴. نقشهٔ اجرایی سه‌سطحی (فازهای اصلی ← گام‌های اصلی ← اقدامات عملی)

### سطح ۱: جدول کلان پیشرفت فازهای اصلی

| فاز اصلی | عنوان فاز | وضعیت | گام‌های اصلی | اقدامات عملی (انجام‌شده / کل) | خلاصهٔ هدف فاز |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **فاز ۰** | بنیاد سیستم طراحی، زبان پیش‌فرض `EN` و دارایی‌های بصری | ⬜ **شروع‌نشده** | ۲ گام | ۰ / ۶ | ساخت CSS پایه و توکن‌ها، اصلاح fallback به انگلیسی و تولید تمام تصاویر هدف `.webp` |
| **فاز ۱** | هستهٔ ماژولار بک‌اند و زیرساخت SSR سئو | ⬜ **شروع‌نشده** | ۲ گام | ۰ / ۶ | استخراج `config/`، `locales/`، `middleware/` و ساخت موتور SSR متاتگ، JSON-LD، `sitemap.xml` و `robots.txt` |
| **فاز ۲** | لندینگ پیج جهانی، صفحات تخصصی سئو و نمونهٔ زنده | ⬜ **شروع‌نشده** | ۳ گام | ۰ / ۷ | ساخت `/`, `/fa`, ۳ صفحهٔ سئو `/cs2-*`, `/sample` مستقل و هم‌سبک‌سازی `/about` و `/privacy` |
| **فاز ۳** | پوستهٔ سبک فضای کاری (`app.html`) و ماژول‌های شخصی | ⬜ **شروع‌نشده** | ۳ گام | ۰ / ۱۰ | ساخت روتر و `core/*` و انتقال صفحات `dashboard`, `upload`, `matches`, `maps`, `coach`, `settings` به فایل‌های جدا |
| **فاز ۴** | تفکیک ماژولار ویترین `5v5 Showcase` (`/lobby`) و `/admin` | ⬜ **شروع‌نشده** | ۲ گام | ۰ / ۶ | استخراج کامل لابی ۵v۵ به `js/lobby/*` (تب متعادل هدر) و جداسازی کامل `/admin` در `admin.html` |
| **فاز ۵** | تکمیل تفکیک `server.js`، بازنشستگی `Index.html` و ممیزی نهایی | ⬜ **شروع‌نشده** | ۲ گام | ۰ / ۹ | استخراج تمام `services/*` و `routes/*`، حذف کدهای اضافی، ارتقای `sw.js`/تست‌ها و ممیزی سرعت/سئو/E2E |
| **مجموع** | **بازطراحی کامل، ماژولارسازی و سئوی جهانی `CS2 Coach`** | ⬜ **شروع‌نشده** | **۱۴ گام** | **۰ / ۴۴** | فرانت‌اند و بک‌اند ماژولار، لندینگ جهانی `EN/FA` و سرعت/سئو در سطح Top 3 |

---

### سطح ۲ و ۳: تفکیک کامل گام‌های اصلی و اقدامات عملی

---

#### فاز اصلی ۰: بنیاد سیستم طراحی، زبان پیش‌فرض `EN` و دارایی‌های بصری (`⬜ شروع‌نشده`)

##### گام ۰.۱ — توکن‌های طراحی، CSS پایه و پیش‌فرض بین‌المللی زبان (`⬜ شروع‌نشده`)
*وابستگی: ندارد. مرجع: `DESIGN_SYSTEM_AND_LAYOUT.md` (بخش ۲ و ۵).*
- [ ] **اقدام ۰.۱.۱:** ساخت `/public/css/tokens.css` (پالت `#090d11`/`#111820`/`#c8f36b`/`#38bdf8`/`#ff6269`، مقیاس فاصله `4px`، radii، فونت‌های `Space Grotesk`/`Inter`/`Vazirmatn`/`JetBrains Mono` با `tabular-nums`) و `/public/css/base.css` (reset مدرن، کلاس‌های دکمه/کارت/جدول با ویژگی‌های منطقی `RTL/LTR` و حذف ارجاع قدیمی `'Digikala'`). *تأیید: بررسی توازن CSS و عدم وجود ویژگی جهت‌دار ثابت (`left`/`right`).*
- [ ] **اقدام ۰.۱.۲:** ساخت `/public/css/shell.css` شامل استایل هدر چسبان عمومی و فضای کاری (با خط جداکنندهٔ ظریف و برچسب متعادل `5v5 Showcase`)، منوی موبایل/نوار پایین ۵ آیکونی، کشو، مودال، toast و فوتر ۴ ستونه. *تأیید: ریسپانسیو تمیز در `360px` تا `1440px` در هر دو جهت `LTR` و `RTL`.*
- [ ] **اقدام ۰.۱.۳:** به‌روزرسانی منطق تشخیص زبان در `/public/i18n/i18n.js` مطابق اولویت جدید (مسیر URL صریح ← `localStorage` ← `navigator.languages` ← **پیش‌فرض انگلیسی `en` در نبود زبان مشخص**) و همگام‌سازی کلیدهای ناوبری/هدر/لندینگ جدید بدون شکستن `npm run i18n:check`. *تأیید: عبور `npm run i18n:check` (`RESULT: PASSED`) و تست واحد اولویت تشخیص زبان.*

##### گام ۰.۲ — تولید و بهینه‌سازی کامل تصاویر هدف `.webp` (`⬜ شروع‌نشده`)
*وابستگی: ندارد. مرجع: `VISUAL_ASSET_SPEC.md` (بخش ۱ تا ۴).*
- [ ] **اقدام ۰.۲.۱:** تولید ۳ تصویر اصلی لندینگ در `/public/assets/seo/`: `hero-analytics-preview.webp` (`1280×800`, `<= 110 KB`)، `feature-demo-bento.webp` (`1200×675`, `<= 85 KB`) و `feature-radar-preview.webp` (`1120×840`, `<= 95 KB`) دقیقاً مطابق مفهوم، نورپردازی و پالت بخش ۳.۱ سند تصاویر. *تأیید: فرمت `.webp`، ابعاد دقیق و حجم زیر سقف بودجه.*
- [ ] **اقدام ۰.۲.۲:** تولید ۲ تصویر باقی‌ماندهٔ لندینگ (`feature-benchmark-coach.webp` `1040×780` و `feature-showcase-5v5.webp` `1120×630`) به‌همراه ۲ کارت اجتماعی OpenGraph دوزبانه (`og-cs2-coach-en.webp` و `og-cs2-coach-fa.webp` در `1200×630`). *تأیید: خوانایی تیتر کارت‌های OG در پیش‌نمایش و عدم وجود متن ناخوانا روی تصاویر داخلی.*
- [ ] **اقدام ۰.۲.۳:** تولید مپ غایب **`/public/assets/maps/vertigo.webp`** (`960×540`, `<= 45 KB`) برای تکمیل تمام ۹ مپ رقابتی Active Duty و تصویر ظریف `/public/assets/seo/upload-dropzone-art.webp` (`512×512`, `<= 35 KB`). *تأیید: حضور تصویر واقعی برای تمام ۹ مپ (`mirage`, `inferno`, `dust2`, `nuke`, `ancient`, `anubis`, `overpass`, `train`, `vertigo`).*

---

#### فاز اصلی ۱: هستهٔ ماژولار بک‌اند و زیرساخت SSR سئو (`⬜ شروع‌نشده`)

##### گام ۱.۱ — استخراج لایه‌های پایهٔ سرور (`config`, `locales`, `middleware`) (`⬜ شروع‌نشده`)
*وابستگی: ندارد. مرجع: `BACKEND_MODULE_MAP.md` (بخش ۱ و ۳).*
- [ ] **اقدام ۱.۱.۱:** ساخت `/server/config/env.js`، `/server/config/firebase-config.js` و `/server/config/rank-benchmarks.js` و جایگزینی بلوک‌های متناظر در `/server.js` با import تمیز. *تأیید: عبور `node --check`، `smoke_contract_test.mjs --strict` و پاسخ سالم سرور روی پورت `3000`.*
- [ ] **اقدام ۱.۱.۲:** استخراج `/server/locales/registry.js` (`SERVER_LOCALE_REGISTRY` و `resolveRequestLocale` با بازگشت پیش‌فرض انگلیسی در نبود زبان مشخص) و به‌روزرسانی `/scripts/validate-i18n.mjs` برای خواندن از مسیر جدید. *تأیید: عبور `npm run i18n:check` (`RESULT: PASSED`).*
- [ ] **اقدام ۱.۱.۳:** استخراج `/server/middleware/security-headers.js`، `/server/middleware/rate-limit.js` و `/server/middleware/auth.js` (تأیید RS256، سشن `HttpOnly`، `isSyntheticPublicUserId` و `requireAdminOrPlayer`) بدون تغییر رفتار امنیتی. *تأیید: عبور تست‌های احراز هویت `401/403`، `nosniff` و حذف `X-Powered-By`.*

##### گام ۱.۲ — ساخت موتور SSR سئو، `sitemap.xml` و `robots.txt` (`⬜ شروع‌نشده`)
*وابستگی: گام ۱.۱. مرجع: `LANDING_COPY_AND_SEO.md` (بخش ۳، ۵ و ۶) و `BACKEND_MODULE_MAP.md`.*
- [ ] **اقدام ۱.۲.۱:** ساخت `/server/seo/meta.js` (تولید داینامیک `<title>`، `description`، `canonical` بر اساس `process.env.APP_URL`، تگ‌های متقابل `hreflang` بین `en`/`fa`/`x-default` و متاتگ‌های OpenGraph/Twitter Card) و `/server/seo/schemas.js` (JSON-LD برای `WebSite`، `WebApplication`، `FAQPage` و `BreadcrumbList`). *تأیید: خروجی JSON معتبر بدون هیچ خطای نحو در تمام انواع اسکیما.*
- [ ] **اقدام ۱.۲.۲:** ساخت `/server/seo/sitemap.js` و `/public/robots.txt` شامل تمامی مسیرهای قابل ایندکس (`/`, `/fa`, `/sample`, `/cs2-*`, `/fa/cs2-*`, `/lobby`, `/about`, `/privacy`) و `Disallow` مسیرهای خصوصی (`/api/`, `/admin`, `/dashboard`, `/upload`, `/settings`, `/matches`, `/maps`, `/coach`). *تأیید: پاسخ `200 OK` و XML معتبر روی `/sitemap.xml` و متن استاندارد روی `/robots.txt`.*
- [ ] **اقدام ۱.۲.۳:** ساخت `/server/seo/ssr-pages.js` و `/server/routes/pages.routes.js` برای تحویل HTML واقعی و کش‌پذیر صفحات عمومی و هدایت مسیرهای فضای کاری به `app.html` و `/admin` به `admin.html`. *تأیید: پاسخ `200 OK` تمام مسیرها و عدم تداخل با `/api/*`.*

---

#### فاز اصلی ۲: لندینگ پیج جهانی، صفحات تخصصی سئو و نمونهٔ زنده (`⬜ شروع‌نشده`)

##### گام ۲.۱ — طراحی و پیاده‌سازی لندینگ پیج اصلی (`/` و `/fa`) (`⬜ شروع‌نشده`)
*وابستگی: فاز ۰ و فاز ۱. مرجع: `DESIGN_SYSTEM_AND_LAYOUT.md` (بخش ۴.۱)، `LANDING_COPY_AND_SEO.md` (بخش ۴) و `VISUAL_ASSET_SPEC.md` (بخش ۳.۱).*
- [ ] **اقدام ۲.۱.۱:** ساخت `/public/css/landing.css` (بسیار سبک، بدون دانلود CSS فضای کاری، کاملاً منطقی `RTL`/`LTR`) و اسکلت Semantic HTML قالب `/public/landing.html` شامل هدر خلوت + برچسب متعادل `5v5 Showcase`، بخش Hero با `preload` و `fetchpriority="high"` روی `hero-analytics-preview.webp` و نوار ۴تایی Trust Strip. *تأیید: `CLS = 0` در قاب Hero و دقیقا یک `<h1>` در صفحه.*
- [ ] **اقدام ۲.۱.۲:** تکمیل تمام بخش‌های میانی و پایانی لندینگ در `/public/landing.html` با اتصال کامل به SSR دوزبانه (`EN` در `/` و `FA` در `/fa`): Bento Grid تحلیل دمو، رادار ۲بعدی، معیار هم‌رنک و AI، کارت افقی متعادل ویترین ۵v۵، بخش ۳کارتی حریم خصوصی/سهمیه/BYOK، آکاردئون `<details>` برای ۷ سوال FAQ همگام با اسکیمای `FAQPage`، CTA پایانی و فوتر ۴ ستونه (همراه لینک کم‌رنگ `/admin`). *تأیید: صفر متن فارسی در `/`، صفر متن انگلیسی ناخواسته در `/fa` و انطباق ۱۰۰٪ متن FAQ با JSON-LD.*
- [ ] **اقدام ۲.۱.۳:** ساخت اسکریپت بسیار سبک (زیر `3 KB` gzip) برای تعامل منوی موبایل، سوئیچر زبان (`/ ↔ /fa`) و انتقال امن کلیک ورود گوگل به جریان احراز هویت در `/dashboard`. *تأیید: کل حجم `landing.html + landing.css + landing.js` (gzipped) زیر `35 KB` و صفر دانلود `firebase`/`lobby`/`admin`.*

##### گام ۲.۲ — ایجاد ۳ صفحهٔ تخصصی سئو (`/cs2-*` و `/fa/cs2-*`) (`⬜ شروع‌نشده`)
*وابستگی: گام ۲.۱. مرجع: `LANDING_COPY_AND_SEO.md` (بخش ۲ و ۳.۳) و `VISUAL_ASSET_SPEC.md`.*
- [ ] **اقدام ۲.۲.۱:** ساخت قالب واحد سبک `/public/feature-page.html` و پیاده‌سازی محتوای کامل دوزبانه برای **`/cs2-demo-analyzer`** (و `/fa/cs2-demo-analyzer`) با تصویر `feature-demo-bento.webp`، `BreadcrumbList` و FAQ اختصاصی. *تأیید: `<title>`، `canonical`، `hreflang` و JSON-LD معتبر و لینک داخلی به `/` و `/sample`.*
- [ ] **اقدام ۲.۲.۲:** پیاده‌سازی صفحات **`/cs2-radar-heatmap`** (و `/fa/cs2-radar-heatmap` با `feature-radar-preview.webp` و فهرست ۹ مپ/۱۱۱ منطقه) و **`/cs2-rank-benchmarks`** (و `/fa/cs2-rank-benchmarks` با `feature-benchmark-coach.webp` و جدول مرجع ۷ سطحی `Premier/FACEIT`). *تأیید: `200 OK` تمام ۶ آدرس (`EN` و `FA`) و لینک‌سازی داخلی دوطرفه با لندینگ.*

##### گام ۲.۳ — بازطراحی مستقل `/sample` و هم‌سبک‌سازی `/about` و `/privacy` (`⬜ شروع‌نشده`)
*وابستگی: گام ۰.۱ و ۱.۲. مرجع: `DESIGN_SYSTEM_AND_LAYOUT.md` (بخش ۴.۱ ج و د).*
- [ ] **اقدام ۲.۳.۱:** استخراج صفحهٔ نمونهٔ زنده از `Index.html` به فایل‌های مستقل `/public/sample.html`، `/public/css/pages/sample.css` و `/public/js/pages/sample.js` متصل به `/api/sample-match` (۵ تب کامل شامل `CS2RadarMap`، صفر فراخوانی Gemini و نوار دعوت به ورود گوگل). *تأیید: کارکرد کامل هر ۵ تب در `EN` و `FA` با `geminiCallsUsed === 0`.*
- [ ] **اقدام ۲.۳.۲:** هم‌سبک‌سازی `/public/about.html` و `/public/privacy.html` با `tokens.css`، هدر/فوتر یکپارچهٔ عمومی و تزریق متاتگ‌های SSR و `hreflang`. *تأیید: خوانایی کامل دوزبانه، عدم حذف هیچ بند افشای `drive.file`/`CS2 Data`/`Firestore` و کد `200 OK`.*

---

#### فاز اصلی ۳: پوستهٔ سبک فضای کاری (`app.html`) و ماژول‌های شخصی (`⬜ شروع‌نشده`)

##### گام ۳.۱ — ساخت `app.html` سبک، روتر و هستهٔ مشترک `js/core/*` و `js/components/*` (`⬜ شروع‌نشده`)
*وابستگی: فاز ۰ و ۱. مرجع: `DESIGN_SYSTEM_AND_LAYOUT.md` (بخش ۱.۲، ۳.۲ و ۵).*
- [ ] **اقدام ۳.۱.۱:** ساخت `/public/app.html` (`< 18 KB`) و ۳ ماژول پایهٔ هسته در `/public/js/core/`: `router.js` (History API + Lazy `import()` با حفظ state)، `api.js` (هدر `X-CS2-Locale` و عبور متادیتای `quota`/`byokError`/`byokRecovery`) و `ui.js` (`toast`، `confirm`، `skeleton` و فرمت‌کننده‌ها). *تأیید: بررسی نحو فایل‌ها و جابه‌جایی آزمایشی بین مسیرها.*
- [ ] **اقدام ۳.۱.۲:** ساخت ۳ ماژول احراز هویت و وضعیت در `/public/js/core/`: `auth.js` (گوگل/فایربیس/لابی/ادمین)، `drive.js` (مدیریت `CS2 Data` با توکن صرفاً درون RAM و تمدید پس‌زمینه) و `state.js` (استور سبک وضعیت و پاک‌سازی کامل هنگام خروج). *تأیید: بررسی نحو فایل‌ها و صفر ذخیرهٔ کلید/توکن در `localStorage`/`sessionStorage`.*
- [ ] **اقدام ۳.۱.۳:** ساخت کامپوننت‌های سبک ناوبری و خلاصه در `/public/js/components/`: `header.js` (۵ تب اصلی + جداکننده و `5v5 Showcase` + سهمیه + نوار موبایل)، `goal-card.js` و `quota-bar.js`. *تأیید: رندر تمیز هدر دسکتاپ و نوار پایین موبایل در `EN`/`LTR` و `FA`/`RTL`.*
- [ ] **اقدام ۳.۱.۴:** ساخت کامپوننت‌های تعاملی `/public/js/components/onboarding-modal.js` (ویزارد ۳۰ ثانیه‌ای ورود اول) و `/public/js/components/chat-widget.js` (چت مربی + `radarFocus` + کارت بازیابی BYOK). *تأیید: جابه‌جایی روان بین مسیرها بدون قطع شدن چت یا پاک شدن توکن Drive.*

##### گام ۳.۲ — استخراج صفحات `/dashboard`، `/upload` و `/matches` (`⬜ شروع‌نشده`)
*وابستگی: گام ۳.۱. مرجع: `DESIGN_SYSTEM_AND_LAYOUT.md` (بخش ۴.۲ بند ۱، ۲ و ۳).*
- [ ] **اقدام ۳.۲.۱:** ساخت `/public/js/pages/dashboard.js` و `/public/css/pages/dashboard.css`: داشبورد خلوت ۵ثانیه‌ای (Hero Strip فشرده، ۴ کارت KPI، کارت هدف بازی بعدی، خلاصهٔ معیار هم‌رنک، ۵ بازی آخر و کارت بهترین/ضعیف‌ترین مپ + حالت خالی با `personal-empty.webp`). *تأیید: عدم حضور فرم سنگین آپلود یا جدول شلوغ مپ در داشبورد و صفر نشت نام‌های لابی دوستانه.*
- [ ] **اقدام ۳.۲.۲:** ساخت `/public/js/pages/upload.js` و `/public/css/pages/upload.css`: ویزارد ۵مرحله‌ای دمو (`.dem`/`.dem.bz2` + لینک مجاز + تصویر `upload-dropzone-art.webp`)، تشخیص خودکار `SteamID64`، سهمیهٔ `demoParses`، بخش بازشوی OCR/ورود دستی و گزارش فوری پس از پارس. *تأیید: حفظ کامل جریان chunk upload، خطای `429 DAILY_QUOTA_EXCEEDED` و انتقال خودکار به `/matches/:id`.*
- [ ] **اقدام ۳.۲.۳:** ساخت `/public/js/pages/matches.js` و `/public/css/pages/matches.css`: آرشیو قابل فیلتر (`/matches`) و صفحهٔ جزئیات بازی (`/matches/:id`) با ۶ زیرتب منظم (`Overview`، `CT/T`، `2D Radar`، `Economy & Clutches`، `Weapons` و `Match Recap` + کپی دیسکورد دوزبانه). *تأیید: رندر تمیز رادار ۲بعدی و دکمهٔ `Ask Coach About Zone` روی هر مچ.*

##### گام ۳.۳ — استخراج صفحات `/maps`، `/coach` و `/settings` (`⬜ شروع‌نشده`)
*وابستگی: گام ۳.۱. مرجع: `DESIGN_SYSTEM_AND_LAYOUT.md` (بخش ۴.۲ بند ۴، ۵ و ۶).*
- [ ] **اقدام ۳.۳.۱:** ساخت `/public/js/pages/maps.js` و `/public/css/pages/maps.css`: تحلیلگر مپ‌های `Premier`/`FACEIT`/`Competitive` (کارت‌های `First Pick`/`Priority Ban`، بارگذاری دسته‌ای `CT/T` درایو، جدول ۹ مپ همراه `vertigo.webp` و رادار چندمسابقه‌ای `CS2RadarMap`). *تأیید: عدم نمایش هیچ دادهٔ لابی دوستانه و عملکرد روان تغییر مود.*
- [ ] **اقدام ۳.۳.۲:** ساخت `/public/js/pages/coach.js` و `/public/css/pages/coach.css`: صفحهٔ مستقل مربی هوشمند و معیار رنک ۹ شاخصی (دو کارت قوت/شکاف، نوارهای مقایسه با قطبیت صحیح `lower_better`، تحلیل عمیق AI، بازیابی خطای BYOK و چت مربی). *تأیید: صفر نشت لابی برای `public_user` و حفظ سوئیچر اختیاری دوگانه برای `community_member`.*
- [ ] **اقدام ۳.۳.۳:** ساخت `/public/js/pages/settings.js` و `/public/css/pages/settings.css`: صفحهٔ یکپارچهٔ تنظیمات با ۴ تب (پروفایل/SteamID/رنک/نقش/زبان، Google Drive `CS2 Data` و مهاجرت قدیمی، سهمیهٔ روزانه و BYOK رمزنگاری‌شده `AIza••••1234` + تست/حذف فوری/راهنما، و فرم اختیاری کد دعوت `CS2L-`). *تأیید: عدم ذخیرهٔ هیچ راز یا کلیدی در `localStorage` و کارکرد کامل تست/حذف BYOK.*

---

#### فاز اصلی ۴: تفکیک ماژولار ویترین `5v5 Showcase` (`/lobby`) و `/admin` (`⬜ شروع‌نشده`)

##### گام ۴.۱ — استخراج کامل ویترین دوستانه به `/public/js/lobby/*` (`⬜ شروع‌نشده`)
*وابستگی: فاز ۳. مرجع: `DESIGN_SYSTEM_AND_LAYOUT.md` (بخش ۴.۳).*
- [ ] **اقدام ۴.۱.۱:** ساخت `/public/css/pages/lobby.css`، `/public/js/lobby/banner.js` (بنر شفاف `Read-Only Showcase` و زیرناوبری ۵ بخشی)، `/public/js/lobby/matches.js` و `/public/js/lobby/series.js`. *تأیید: لود تنبل (صفر دانلود روی `/dashboard`) و قفل فقط‌خواندنی کامل برای مهمان و `public_user`.*
- [ ] **اقدام ۴.۱.۲:** ساخت `/public/js/lobby/draft.js` (اتاق مپ درفت `BO3/BO5` + مشاور فقط‌خواندنی و قفل کلیک تایل‌ها برای مهمان و `public_user`). *تأیید: رد تغییرات توسط `public_user` در UI و API (`403`).*
- [ ] **اقدام ۴.۱.۳:** ساخت `/public/js/lobby/balancer.js` (تیم‌ساز ۵v۵ با پیش‌نمایش محلی/کپی ترکیب برای غریبه‌ها و ثبت رسمی صرفاً برای عضو/ادمین). *تأیید: قفل دکمه‌های ثبت/لغو ترکیب رسمی برای غریبه‌ها.*
- [ ] **اقدام ۴.۱.۴:** ساخت `/public/js/lobby/players.js` (جدول و پروفایل عضو لابی)، `/public/js/lobby/medals.js` (بارگذاری تنبل تصاویر مدال‌ها) و `/public/js/lobby/teams.js`. *تأیید: عدم لود شدن هیچ PNG مدالی خارج از `/lobby/medals`.*

##### گام ۴.۲ — جداسازی کامل کنسول مدیریت `/admin` (`⬜ شروع‌نشده`)
*وابستگی: فاز ۳. مرجع: `DESIGN_SYSTEM_AND_LAYOUT.md` (بخش ۴.۴).*
- [ ] **اقدام ۴.۲.۱:** ساخت فایل‌های کاملاً مستقل `/public/admin.html`، `/public/css/pages/admin.css` و `/public/js/admin/admin-app.js` شامل ورود با PIN، مدیریت بازی‌ها/تیم‌ها/مپ‌ها/سریز/بازیکنان. *تأیید: صفر دانلود کد ادمین روی صفحات عمومی و فضای کاربری.*
- [ ] **اقدام ۴.۲.۲:** انتقال کامل مدیریت اتصال جیمیل کاربران به عضویت لابی (`status`, `link`, `CS2L- invite`) به `/public/js/admin/admin-app.js`. *تأیید: کارکرد کامل صدور/لینک/ابطال کد دعوت با احراز ادمین.*

---

#### فاز اصلی ۵: تکمیل تفکیک `server.js`، بازنشستگی `Index.html` و ممیزی نهایی (`⬜ شروع‌نشده`)

##### گام ۵.۱ — تکمیل استخراج `server/services/*` و `server/routes/*` (`⬜ شروع‌نشده`)
*وابستگی: فاز ۱ و ۴. مرجع: `BACKEND_MODULE_MAP.md` (بخش ۱، ۲ و ۳).*
- [ ] **اقدام ۵.۱.۱:** استخراج سرویس‌های امن و حساب: `/server/services/steam.js` (ضد SSRF)، `/server/services/quota.js` (سهمیهٔ روزانهٔ UTC) و `/server/services/byok.js` (رمزنگاری `AES-256-GCM + AAD`، ماسک‌سازی و خطاهای ۷گانه). *تأیید: عبور کامل تست‌های SSRF، سهمیه و BYOK.*
- [ ] **اقدام ۵.۱.۲:** استخراج محافظ‌های فایل دمو: `/server/services/demo-security.js` (هدر باینری و ضدبمب `.bz2`) و `/server/services/demo-queue.js` (صف محدود FIFO و لغو کار). *تأیید: عبور تست‌های ضدبمب، هدر جعلی و صف `503`.*
- [ ] **اقدام ۵.۱.۳:** استخراج مخزن دادهٔ لابی: `/server/services/sheets-store.js` (ارتباط Sheets/Drive مشترک، `memoryStore`، `sanitizePlayersWithAccounts` و متادیتای اتصال `CS2L-`). *تأیید: صفر ورود `fb_*` به `db.players` و عدم افشای `linkedEmail`/`inviteTokenHash`.*
- [ ] **اقدام ۵.۱.۴:** استخراج موتور پردازش دمو: `/server/services/demo-pipeline.js` (اجرای `node_pipeline.mjs` و مدیریت `/tmp`) و `/server/services/demo-insights.js` (`extractPersonalDemoTacticalSummary`، `buildInstantDemoCoachReport` و `buildPersonalMatchRecap`). *تأیید: حفظ دقیق قرارداد خروجی گزارش فوری و ریکپ دوزبانه.*
- [ ] **اقدام ۵.۱.۵:** استخراج سرویس‌های تحلیل و هوش مصنوعی: `/server/services/rank-engine.js`، `/server/services/map-advice.js`، `/server/services/gemini.js` و `/server/services/ai-context.js` (`solo_pro` و `radarFocus`). *تأیید: حفظ دقیق خروجی `rankBenchmark`، پیک/بن فردی و کانتکست چت‌بات.*
- [ ] **اقدام ۵.۱.۶:** استخراج دستهٔ اول مسیرها: `/server/routes/public.routes.js`، `/server/routes/quota-byok.routes.js`، `/server/routes/auth.routes.js` و `/server/routes/lobby.routes.js` (شامل قفل `allowPublicUser: false`). *تأیید: کارکرد دقیق تمام مسیرهای عمومی، احراز، سهمیه، BYOK و لابی با همان کدهای HTTP.*
- [ ] **اقدام ۵.۱.۷:** استخراج دستهٔ دوم مسیرها: `/server/routes/demo.routes.js`، `/server/routes/personal.routes.js` و `/server/routes/ai.routes.js` (شامل SSE و `useSiteQuotaOnce`) و تبدیل `/server.js` به نقطهٔ ورود نازک (زیر `150` خط). *تأیید: کارکرد ۱۰۰٪ تمام ۶۰+ مسیر `/api/*` و اجرای تمیز سرور روی پورت `3000`.*

##### گام ۵.۲ — بازنشستگی فایل غول‌پیکر، ارتقای PWA/تست‌ها و ممیزی سرعت/سئو/E2E (`⬜ شروع‌نشده`)
*وابستگی: گام ۵.۱.*
- [ ] **اقدام ۵.۲.۱:** بازنشستگی کامل `/Index.html` `3.9 MB` (حذف یا ریدایرکت تمیز `/Index.html` ← `/` در سرور)، به‌روزرسانی `/public/sw.js` (ارتقای `CACHE_NAME` و precache فایل‌های پوستهٔ جدید) و به‌روزرسانی اسکریپت‌های `build`/`lint` در `/package.json` برای بررسی نحو تمام فایل‌های `server/**/*.js` و `public/js/**/*.js`. *تأیید: عدم باقی ماندن فایل مرده یا کش قدیمی در سرویس‌ورکر.*
- [ ] **اقدام ۵.۲.۲:** همگام‌سازی مسیرهای تست در `/demo-extractor/tests/smoke_contract_test.mjs` و `/firestore.rules.test.ts` با ساختار ماژولار جدید و اجرای کامل ممیزی نهایی: تست E2E تمام سناریوها (`guest`, `public_user EN/FA`, `community_member`, `admin`, آپلود دمو/رادار/معیار رنک، سهمیه/BYOK)، بررسی بودجهٔ حجم لندینگ و `app.html`، اعتبارسنجی متاتگ/JSON-LD/`sitemap.xml`/`robots.txt`، عبور `npm run i18n:check`، `smoke_contract_test.mjs --strict`، `firestore.rules.test.ts`، `compile_applet` و `lint_applet` و بستن نقشهٔ راه `v2.0`. *تأیید: تمام ۴۴ اقدام تیک خورده و تمام فازها روی `✅ تکمیل شده` باشند.*

---

## ۵. قرارداد یادآور اقدام عملی بعدی

> **وضعیت فعلی:** `۰ / ۴۴` اقدام انجام‌شده (نقشهٔ راه بازطراحی و ماژولارسازی `v2.0` با تقسیم‌بندی ریز و ایمن آمادهٔ اجراست).  
> هر بار که کاربر دستور **«برو سراغ اقدام عملی بعدی»** را می‌دهد، دقیقاً اولین اقدام تیک‌نخورده (در حال حاضر: **اقدام ۰.۱.۱**) با مطالعهٔ بخش متناظر در اسناد مکمل اجرا، تست و بلافاصله در بخش ۶ همین فایل ثبت می‌شود و سپس این خط، جدول کلان و هدر بالای فایل روی **اقدام عملی بعدی** به‌روزرسانی می‌گردند.

---

## ۶. لاگ اجرا و تغییرات (Execution & Changelog)

*پس از اتمام هر اقدام یا گام، یک ردیف کوتاه شامل تاریخ، فایل‌های تغییریافته، خلاصهٔ تغییر، نتیجهٔ تست و نام اقدام عملی بعدی اینجا ثبت می‌شود:*

- **۱۹ دسامبر ۲۰۲۶ — تدوین نقشهٔ راه جدید بازطراحی و ماژولارسازی (`CS2 Coach v2.0`):** (`/STATUS.md`, `/DESIGN_SYSTEM_AND_LAYOUT.md`, `/LANDING_COPY_AND_SEO.md`, `/VISUAL_ASSET_SPEC.md`, `/BACKEND_MODULE_MAP.md`) بر اساس جمع‌بندی معماری (مدل ترکیبی SEO-First + App Shell، برچسب متعادل `5v5 Showcase` در هدر، زبان پیش‌فرض انگلیسی در نبود زبان تعریف‌شده و تفکیک هم‌زمان بک‌اند `server.js`)، نقشهٔ راه قبلی جایگزین و ۴ سند مکمل تخصصی تدوین شدند. هنوز هیچ کدی در برنامه تغییر داده نشده است.
- **۱۹ دسامبر ۲۰۲۶ — ریزتر کردن اقدامات سنگین در `STATUS.md` (`۳۶` ← `۴۴` اقدام اتمی):** (`/STATUS.md`) بر اساس بررسی قابلیت اجرای مطمئن تک‌نوبته، اقدامات سنگین در فاز ۳ (`۳.۱.۱` به ۲ اقدام و `۳.۱.۲` کامپوننت‌ها به ۲ اقدام، `۳.۳.۲` به دو اقدام مستقل `/coach` و `/settings`)، فاز ۴ (جدا کردن `draft.js` و `balancer.js`) و فاز ۵ (شکستن `۵.۱.۱`، `۵.۱.۲` و `۵.۱.۳` به ۷ اقدام کوچک و تک‌حوزه) بازآرایی شدند تا تمام **۴۴ اقدام عملی** کوچک، کم‌ریسک و قابل تأیید مستقل باشند. **اقدام عملی بعدی: اقدام ۰.۱.۱**.
