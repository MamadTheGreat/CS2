# نقشهٔ راه پاکسازی، تفکیک ماژول‌های سنگین، ساماندهی مستندات و تدوین نقشهٔ مرجع **`MatchMind CS2`** (`v3.0`)

> **تاریخ تدوین:** ۲۲ دسامبر ۲۰۲۶  
> **پایهٔ معماری:** معماری ماژولار پس از تکمیل نقشهٔ راه قبلی (`v2.0` — ۴۴/۴۴ اقدام)  
> **فاز فعلی پروژه:** ✅ **تمام فازها تکمیل شده‌اند (نقشهٔ راه `v3.0` بسته شد) — `۳۴ / ۳۴` اقدام عملی تکمیل شده**  
> **اقدام عملی بعدی:** **`ندارد — نقشهٔ راه `v3.0` با موفقیت کامل به پایان رسید ✅`** *(برای توسعهٔ قابلیت‌های بعدی از `/docs/PROJECT_MAP.md` و `/docs/CODING_CONVENTIONS.md` استفاده کنید.)*  
>
> ⚠️ **قانون الزامی به‌روزرسانی (Mandatory Tracking Rule):**  
> **پس از انجام هر تغییر و اتمام هر «اقدام عملی» (سطح ۳)، «گام اصلی» (سطح ۲) یا «فاز اصلی» (سطح ۱)، وضعیت آن مورد باید فوراً در همین فایل (`STATUS.md`) به‌روزرسانی شود:**  
> ۱. تیک‌زدن چک‌باکس (`[ ]` ← `[x]`) برای اقدام عملی تمام‌شده؛  
> ۲. به‌روزرسانی برچسب وضعیت گام و فاز (`🟡 در حال اجرا` هنگام شروع، `✅ تکمیل شده` پس از تأیید)؛  
> ۳. همگام‌سازی شمارندهٔ جدول کلان و خط «فاز فعلی پروژه» در بالای سند؛  
> ۴. ثبت صریح جزئیات تغییرات، فایل‌های دست‌خورده/حذف‌شده و نتیجهٔ تست‌ها در بخش ۶ («لاگ اجرا و تغییرات»)؛  
> ۵. **مشخص کردن دقیق «اقدام عملی بعدی»** در بالای سند، بخش ۵ و پایان هر پاسخ. هیچ اقدامی بدون ثبت در این فایل پایان‌یافته محسوب نمی‌شود.

---

## ۱. هدف نهایی و دامنهٔ برنامه (`v3.0`)

بر اساس ممیزی کامل مخزن (**۳۹۳ فایل** خارج از `node_modules`، `.git`، `dist` و `demo-extractor/vendor`)، ساختار کلان فعلی (`server.js` ۹۱ خطی + ماژول‌های `/server/*` و `/public/js/*`) **سالم و استاندارد** است. هدف این نقشهٔ راه چهار اقدام دقیق و کنترل‌شده برای افزایش خوانایی، کاهش ریسک خطا، حذف انباشت فایل‌های قدیمی و آماده‌سازی پروژه برای همکاری تیمی/توسعه‌دهندهٔ جدید است:

1. **پاکسازی ایمن فایل‌های بلااستفاده (~۱۸۵ فایل / ~۲۰ مگابایت):** حذف قطعی فایل‌های منسوخ و بی‌ارجاع (`Index.html`، `graphify-out/`، `src/assets/images/`، تصاویر خام و قدیمی رادار `*_radar_psd.png`، ۱۰ تصویر بلااستفادهٔ `public/assets/aistudio/`، ۴ تصویر بی‌استفادهٔ ریشهٔ `public/assets/` و `dossier_builder.py`/`dossier.schema.json`) **صرفاً پس از راستی‌آزمایی مجدد صفر-ارجاع بودن هر فایل**.
2. **تفکیک هدفمند ماژول‌های سنگین و حذف تکرار کوچک:** شکستن سرویس‌ها و صفحات بسیار بزرگ (`demo-insights.js` ۴٬۵۵۹ خط، `sheets-store.js` ۳٬۸۰۹ خط، `drive.js` ۲٬۶۴۴ خط، `ai-context.js` ۲٬۳۶۸ خط، `demo-pipeline.js` ۲٬۱۵۵ خط، `matches.js` ۱٬۹۸۳ خط، `settings.js` ۱٬۸۲۴ خط) به زیرماژول‌های تک‌مسئولیتی با **الگوی Barrel Re-export** + یکپارچه‌سازی helper تکراری اسلاگ/برچسب مپ‌ها — بدون دست‌زدن به ماژول‌هایی که هم‌اکنون اندازهٔ مناسب دارند (`server/routes/*`، `server/config/*`، `server/middleware/*`، `server/seo/*`، `public/js/lobby/*`).
3. **ساماندهی مستندات در پوشهٔ مستقل `docs/`:** انتقال مستندات تاریخی و راهنماهای فعال به `docs/archive/` و `docs/guides/` همراه با ساخت **`docs/DOCS_INDEX.md`** به‌عنوان فایل مرجع نحوهٔ استفاده از هر مستند.
4. **تدوین نقشهٔ جامع معماری و استاندارد نگارش کد (`docs/PROJECT_MAP.md` و `docs/CODING_CONVENTIONS.md`):** ایجاد مرجع کامل اهداف پروژه، جریان داده‌ها، نقشهٔ محل دقیق هر قابلیت و قواعد دقیق افزودن یا به‌روزرسانی کد در آینده تا هر توسعه‌دهندهٔ تازه‌وارد بدون به‌هم‌زدن یکپارچگی پروژه بتواند روی آن کار کند.

---

## ۲. اصول بنیادین و الزامات غیرقابل‌مذاکره (Safety & Zero-Regression)

1. **راستی‌آزمایی پیش از حذف (Verify-Before-Delete):** هیچ فایلی بدون اجرای جست‌وجوی کامل ارجاعات در `public/`، `server/`، `scripts/`، `demo-extractor/`، `demo-extractor/tests/` و بررسی مسیرهای پویا (مثل `/assets/maps/${slug}.webp` یا `/assets/radars/...`) حذف نمی‌شود.
2. **لیست حفاظت‌شده (هرگز حذف نشوند):**
   - `public/assets/aistudio/Nuke-9f2460c96e.match_670e16c9.json` (فیکسچر `smoke_contract_test.mjs`)
   - `public/assets/aistudio/images_6c288211.jpeg` (تصویر مپ `map-cache` در `sheets-store.js`)
   - لوگوهای `Bahare_logo_62e57989.png`، `Fartang_logo_899dda60.png` و ۱۱ تصویر مدال PNG در `public/assets/aistudio/`
   - `public/assets/maps/cache.webp` (مادامی که مپ `cache` در `dashboard.js` و `matches.js` تعریف شده)
   - `demo-extractor/node_pipeline.mjs`، `web_pipeline.py`، `ai_export_builder.py`، `fast_bz2.*`، `ibzip2_fast*`، `extractor.py`، `*.bat`، `map_callouts.mjs` و `schema.json`
   - `public/i18n/locales/template.js`، `eslint.config.mjs`، `firestore.rules.test.ts` و پوشهٔ `.aistudio/`
3. **الگوی Barrel Re-export در تفکیک ماژول‌ها:** هنگام شکستن هر فایل سنگین، فایل اصلی به‌عنوان پوستهٔ نازک `re-export` باقی می‌ماند تا **هیچ import بیرونی یا قرارداد API/سشن/داده نشکند**.
4. **ثبات کامل قراردادهای امنیتی و کاربردی:** تمام مسیرهای `/api/*`، قوانین `firestore.rules`، ذخیرهٔ توکن Drive صرفاً در RAM، جداسازی کامل `public_user` (`fb_*`) از کلاب ۵v۵، قفل `allowPublicUser: false` در `POST /api/lobby`، رمزنگاری BYOK (`AES-256-GCM + AAD`) و سهمیهٔ روزانهٔ UTC باید **۱۰۰٪ بدون تغییر رفتاری** باقی بمانند.
5. **به‌روزرسانی هم‌زمان تست‌ها و سرویس‌ورکر:**
   - تست `demo-extractor/tests/smoke_contract_test.mjs` متن خام چند ماژول را می‌خواند (`demo-insights.js` ×9، `sheets-store.js` ×4، `ai-context.js` ×7، `demo-pipeline.js` ×6، `drive.js` ×1، `radar-map.js` ×10، `matches.js` ×6، `settings.js` ×3)؛ پس از هر تفکیک باید مسیر خواندن سورس در تست همگام شود.
   - پس از هر تغییر در فایل‌های فرانت‌اند، `CACHE_NAME` در `/public/sw.js` ارتقا یابد و ماژول‌های هستهٔ جدید به `CORE_ASSETS` اضافه شوند.
6. **گیت تأیید اجباری پس از هر گام/اقدام کدی:**
   - `node demo-extractor/tests/smoke_contract_test.mjs --strict`
   - `npm run i18n:check`
   - `compile_applet` و `lint_applet` (هم‌زمان در پایان بررسی هر نوبت)

---

## ۳. ساختار پوشه‌های هدف (پس از اتمام `v3.0`)

```text
/
├── README.md                            # معرفی کوتاه + لینک به docs/DOCS_INDEX.md و docs/PROJECT_MAP.md
├── STATUS.md                            # همین نقشهٔ راه (و گزارش پیشرفت زنده)
├── server.js                            # نقطهٔ ورود نازک Express (~91 خط)
├── docs/                                # 🆕 پوشهٔ مستقل مستندات
│   ├── DOCS_INDEX.md                    # 🆕 راهنمای مرجع نحوهٔ استفاده از تمام مستندات
│   ├── PROJECT_MAP.md                   # 🆕 نقشهٔ جامع اهداف، جریان داده و محل دقیق هر کد
│   ├── CODING_CONVENTIONS.md            # 🆕 استاندارد نگارش کد و افزودن قابلیت‌های آینده
│   ├── guides/                          # راهنماهای عملیاتی همچنان فعال
│   │   ├── OAUTH_PRODUCTION_GUIDE.md
│   │   └── I18N_CONTRIBUTING.md
│   └── archive/                         # اسناد تاریخی/تکمیل‌شدهٔ v2.0 (فقط برای سابقه)
│       ├── BACKEND_MODULE_MAP.md
│       ├── DESIGN_SYSTEM_AND_LAYOUT.md
│       ├── LANDING_COPY_AND_SEO.md
│       ├── VISUAL_ASSET_SPEC.md
│       └── DRIVE_MIGRATION_PLAN.md
├── server/
│   ├── config/
│   │   ├── env.js · firebase-config.js · rank-benchmarks.js
│   │   └── maps.js                      # 🆕 نرمال‌سازی یکپارچه اسلاگ/نام مپ سمت سرور
│   ├── locales/ · middleware/ · seo/ · routes/   # بدون تغییر ساختاری (اندازهٔ مناسب)
│   └── services/
│       ├── demo-insights.js             # ♻️ Barrel re-export نازک
│       ├── demo-insights/               # 🆕 normalizers.js · queries.js · coaching.js
│       ├── sheets-store.js              # ♻️ Barrel re-export نازک
│       ├── sheets-store/                # 🆕 constants.js · medals-goals.js · invites.js · google-api.js · memory-store.js
│       ├── ai-context.js                # ♻️ Barrel re-export نازک
│       ├── ai-context/                  # 🆕 calibration-policy.js · trends-comparison.js · chat-context.js
│       ├── demo-pipeline.js             # ♻️ Barrel re-export نازک
│       ├── demo-pipeline/               # 🆕 job-store.js · runner.js · preview-builder.js · drive-archiver.js
│       └── (byok, demo-queue, demo-security, gemini, map-advice, quota, rank-engine, steam, user-vault)
├── public/
│   ├── assets/                          # پاکسازی‌شده (فقط تصاویر فعال و تست‌محور)
│   ├── css/ · i18n/ · radar-map.js · personal-map-advice.js · firebase-client.js · sw.js
│   └── js/
│       ├── admin/ · components/ · lobby/ # بدون تغییر ساختاری
│       ├── core/
│       │   ├── maps-meta.js             # 🆕 helper مشترک اسلاگ/برچسب/تصویر مپ‌ها
│       │   ├── drive.js                 # ♻️ Barrel re-export نازک
│       │   ├── drive/                   # 🆕 drive-auth.js · drive-fs.js · drive-index.js
│       │   └── (api, auth, router, state, ui)
│       └── pages/
│           ├── matches.js               # ♻️ نقطهٔ ورود نازک + کنترلر
│           ├── matches/                 # 🆕 matches-data.js · matches-views.js
│           ├── settings.js              # ♻️ نقطهٔ ورود نازک + کنترلر
│           ├── settings/                # 🆕 settings-tabs.js
│           └── (coach, dashboard, legal, maps, sample, upload)
└── demo-extractor/                      # بدون dossier_builder.py و dossier.schema.json (بقیه حفظ می‌شوند)
```

*(یادداشت آگاهانه: فایل‌های `demo-extractor/node_pipeline.mjs` و `public/i18n/i18n.js` به دلیل ماهیت یکپارچه و وابستگی شدید تست/اسکریپت تفکیک نمی‌شوند؛ **`public/radar-map.js` (`۲٬۵۷۷` خط) نیز طبق تصمیم فنی نهایی اقدام `۳.۴.۳` یکپارچه حفظ می‌شود** — اسکریپت کلاسیک IIFE/UMD، state و canvas متمرکز و ۱۰ ارجاع `vm.runInNewContext` در تست.)*

---

## ۴. نقشهٔ اجرایی سه‌سطحی (فازهای اصلی ← گام‌های اصلی ← اقدامات عملی)

### سطح ۱: جدول کلان پیشرفت فازهای اصلی

| فاز اصلی | عنوان فاز | وضعیت | گام‌های اصلی | اقدامات عملی (انجام‌شده / کل) | خلاصهٔ هدف فاز |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **فاز ۰** | خط مبنا، ابزار راستی‌آزمایی و ایجاد ساختار `docs/` | ✅ **تکمیل شده** | ۱ گام | ۳ / ۳ | ثبت آمار و وضعیت تست مبنا، ساخت چک‌لیست ایمنی حذف و آماده‌سازی پوشه‌های `docs/` |
| **فاز ۱** | پاکسازی ایمن فایل‌های بلااستفاده | ✅ **تکمیل شده** | ۳ گام | ۹ / ۹ | حذف ایمن ۱۸۰ فایل بلااستفاده (`-20.24 MB` / `-50.8%`) با حفظ کامل موارد فعال |
| **فاز ۲** | ساماندهی مستندات و ساخت `DOCS_INDEX.md` | ✅ **تکمیل شده** | ۲ گام | ۵ / ۵ | انتقال مستندات به `docs/guides/` و `docs/archive/`، نگارش `DOCS_INDEX.md` و بازنویسی `README.md` |
| **فاز ۳** | رفع تکرارهای کوچک و تفکیک ماژول‌های سنگین | ✅ **تکمیل شده** | ۴ گام | ۱۲ / ۱۲ | یکپارچه‌سازی helper مپ و تفکیک ۷ فایل سنگین بک‌اند و فرانت‌اند با الگوی Barrel |
| **فاز ۴** | تدوین نقشهٔ جامع پروژه، استاندارد کدنویسی و ممیزی نهایی | ✅ **تکمیل شده** | ۲ گام | ۵ / ۵ | نگارش `PROJECT_MAP.md` و `CODING_CONVENTIONS.md` و تأیید نهایی کل زنجیرهٔ تست |
| **مجموع** | **پاکسازی، بهینه‌سازی ساختار و مستندسازی مرجع `v3.0`** | ✅ **تکمیل شده** | **۱۲ گام** | **۳۴ / ۳۴** | مخزن سبک، ماژول‌های خوش‌ساخت، مستندات منظم و نقشهٔ راه کامل برای توسعه‌دهندگان آینده |

---

### سطح ۲ و ۳: تفکیک کامل گام‌های اصلی و اقدامات عملی

---

#### فاز اصلی ۰: خط مبنا، ابزار راستی‌آزمایی و ایجاد ساختار `docs/` (`✅ تکمیل شده`)

##### گام ۰.۱ — ثبت خط مبنای فعلی و آماده‌سازی پوشه‌های مستندات (`✅ تکمیل شده`)
*وابستگی: ندارد. هدف: اطمینان از اینکه تمام پاکسازی‌ها و تفکیک‌ها روی مبنای قابل مقایسه و ایمن انجام می‌شوند.*
- [x] **اقدام ۰.۱.۱:** اجرای تست‌های مبنا (`smoke_contract_test.mjs --strict`، `npm run i18n:check`، `compile_applet`، `lint_applet`) و ثبت آمار اولیه (تعداد کل فایل‌ها، حجم کل، خطوط بزرگ‌ترین فایل‌ها و تعداد تست‌های PASS) در بخش ۶ همین فایل. *تأیید: ثبت دقیق اعداد مبنا بدون هیچ خطایی.*
- [x] **اقدام ۰.۱.۲:** اجرای یک اسکریپت خواندنی ممیزی ارجاع برای کل لیست کاندیداهای حذف فاز ۱ (جست‌وجوی نام ساده، نام URL-encoded و الگوهای مسیر پویا در `public/`، `server/`، `scripts/`، `demo-extractor/` و تست‌ها) و تأیید کتبی صفر-ارجاع بودن هر فایل. *تأیید: نبود هیچ ارجاع پنهان در کد یا `sw.js` یا تست.*
- [x] **اقدام ۰.۱.۳:** ایجاد ساختار پوشه‌های `docs/`، `docs/guides/` و `docs/archive/` (بدون جابه‌جایی یا حذف فایل‌های فعلی). *تأیید: وجود پوشه‌ها و دست‌نخورده ماندن سایر فایل‌ها.*

---

#### فاز اصلی ۱: پاکسازی ایمن فایل‌های بلااستفاده (`✅ تکمیل شده`)

##### گام ۱.۱ — حذف فایل‌های منسوخ ریشه و تصاویر خام تکراری (`✅ تکمیل شده`)
*وابستگی: فاز ۰. صرفه‌جویی واقعی: ~۱۷.۹۳ MB و ۱۵۲ فایل.*
- [x] **اقدام ۱.۱.۱:** راستی‌آزمایی نهایی و حذف `/Index.html` (~۳.۵ MB، ۱۵٬۲۰۹ خط) پس از اطمینان از برقراری ریدایرکت ۳۰۱ مسیرهای `/Index.html` و `/index.html` به `/` در `/server/routes/pages.routes.js`. *تأیید: `smoke_contract_test.mjs --strict` سبز و ریدایرکت سالم.*
- [x] **اقدام ۱.۱.۲:** راستی‌آزمایی نهایی و حذف کل پوشهٔ `/graphify-out/` (۱۳۶ فایل، ~۷.۰ MB). بررسی عدم وجود اشارهٔ اجباری در اسکریپت‌های بیلد یا تست. *تأیید: بیلد/لینت سبز و نبود فایل گراف قدیمی.*
- [x] **اقدام ۱.۱.۳:** تطبیق ۱۵ فایل `.jpg` داخل `/src/assets/images/` (~۷.۶ MB) با معادل `.webp` آن‌ها در `/public/assets/` و حذف پوشهٔ `/src/assets/images/` پس از تأیید صفر-ارجاع بودن. *تأیید: لود کامل تصاویر در صفحات و صفر ارجاع به `/src/assets/`.*

##### گام ۱.۲ — پاکسازی تصاویر بلااستفاده در `public/assets/` (`✅ تکمیل شده`)
*وابستگی: گام ۱.۱. صرفه‌جویی واقعی: ~۲.۲۸ MB و ۲۶ فایل.*
- [x] **اقدام ۱.۲.۱:** راستی‌آزمایی تک‌به‌تک و حذف ۱۰ فایل بلااستفادهٔ `/public/assets/aistudio/` (`Category_Gallary.png_500726e0.jpeg`، `History_of_the_Competitions.png_9819fa0f.jpeg`، `IMG-20261211-WA0004_b483df86.jpg`، `IMG-20261211-WA0005_1e6c9388.jpg`، `Map_draft.png_7dff13d3.jpeg`، `Player_Statistics.png_b4f0820d.jpeg`، `medal.png_0f7d563a.jpeg`، `team_maker.png_ecbc4ecf.jpeg`، `team_table.png_327b3f65.jpeg`، `web_logo_3d148028.webp`) با **حفاظت کامل** از لوگوهای بهاره/فرتنگ، ۱۱ مدال PNG، `images_6c288211.jpeg` و `Nuke-9f2460c96e.match_670e16c9.json`. *تأیید: سالم ماندن تب تیم‌ها، مدال‌ها و تست `smoke_contract_test.mjs`.*
- [x] **اقدام ۱.۲.۲:** راستی‌آزمایی و حذف ۴ تصویر بلااستفاده در ریشهٔ `/public/assets/` (`default-avatar.webp`، `entry-bg.webp`، `entry-lobby-banner.webp`، `profile-hero-bg.webp`) و حفظ `entry-personal-banner.webp` و `personal-empty.webp`. *تأیید: صفر ارجاع شکست‌خورده در CSS/JS/HTML.*
- [x] **اقدام ۱.۲.۳:** راستی‌آزمایی استفادهٔ انحصاری `/public/radar-map.js` از پوشه‌های `preview/`، `svg/` و `hd/` و حذف ۱۲ فایل قدیمی `/public/assets/radars/*_radar_psd.png` (~۱.۴ MB). *تأیید: بارگذاری صحیح رادار در همهٔ ۹ مپ و طبقات بالا/پایین.*

##### گام ۱.۳ — پاکسازی فایل‌های متروکهٔ `demo-extractor/` و ممیزی پس از پاکسازی (`✅ تکمیل شده`)
*وابستگی: گام ۱.۲.*
- [x] **اقدام ۱.۳.۱:** راستی‌آزمایی صفر-ارجاع و حذف `/demo-extractor/dossier_builder.py` (۲۸.۸ KB) و `/demo-extractor/dossier.schema.json` (۱.۹ KB). *(حفظ کامل `node_pipeline.mjs`، `web_pipeline.py`، `ai_export_builder.py`، `fast_bz2.*`، `ibzip2_fast*`، `extractor.py` و `*.bat`.)* *تأیید: سبز ماندن تست‌های پایپ‌لاین.*
- [x] **اقدام ۱.۳.۲:** بررسی کاربرد واقعی `public/assets/maps/cache.webp` و `public/assets/aistudio/images_6c288211.jpeg` (مرتبط با `map-cache` در `sheets-store.js`، `dashboard.js`، `matches.js`) و ثبت تصمیم شفاف (حفظ تا زمانی که این مپ در دادهٔ پیش‌فرض تعریف است). *تأیید: ثبت تصمیم در لاگ.*
- [x] **اقدام ۱.۳.۳:** اجرای کامل گیت تأیید (`smoke_contract_test.mjs --strict`، `npm run i18n:check`، `compile_applet`، `lint_applet`) و ثبت گزارش مقایسهٔ «تعداد فایل و حجم قبل vs بعد» در بخش ۶. *تأیید: `0 failed` در همهٔ بررسی‌ها.*

---

#### فاز اصلی ۲: ساماندهی مستندات و ساخت فایل مرجع مستندات (`✅ تکمیل شده`)

##### گام ۲.۱ — انتقال مستندات به `docs/` (`✅ تکمیل شده`)
*وابستگی: فاز ۱.*
- [x] **اقدام ۲.۱.۱:** انتقال ۵ سند تاریخی/تکمیل‌شده (`BACKEND_MODULE_MAP.md`، `DESIGN_SYSTEM_AND_LAYOUT.md`، `LANDING_COPY_AND_SEO.md`، `VISUAL_ASSET_SPEC.md`، `DRIVE_MIGRATION_PLAN.md`) به `/docs/archive/` و افزودن یک بنر ۲خطی «سند تاریخی / بایگانی‌شده» در ابتدای هرکدام تا با معماری فعلی اشتباه گرفته نشوند. *(فایل `STATUS.md` تا پایان فاز ۴ در ریشه باقی می‌ماند.)* *تأیید: صفر لینک شکسته و تمیز شدن ریشهٔ مخزن.*
- [x] **اقدام ۲.۱.۲:** انتقال راهنماهای عملیاتی فعال (`OAUTH_PRODUCTION_GUIDE.md` و `I18N_CONTRIBUTING.md`) به `/docs/guides/` و به‌روزرسانی مسیرهای اشاره‌شده به آن‌ها در فایل‌های دیگر در صورت وجود. *تأیید: جست‌وجوی ارجاعات نام قدیمی در کل پروژه.*
- [x] **اقدام ۲.۱.۳:** بررسی صحت ۳ سند فنی داخلی `demo-extractor/` (`demo-extractor/README.md`، `demo-extractor/Schema for AI/AI_MASTER_PROMPT.md`، `demo-extractor/tests/ACCURACY_CHECKLIST_AND_BASELINE.md`) و باقی‌گذاشتن آن‌ها کنار کد خودشان (با لینک‌دهی از `docs/DOCS_INDEX.md`). *تأیید: حفظ هم‌مکانی اسناد پایپ‌لاین با کد استخراج.*

##### گام ۲.۲ — ایجاد فایل مرجع استفاده از مستندات و پاکسازی `README.md` (`✅ تکمیل شده`)
*وابستگی: گام ۲.۱.*
- [x] **اقدام ۲.۲.۱:** نگارش `/docs/DOCS_INDEX.md` شامل جدول جامع تمام مستندات پروژه (وضعیت: فعال / مرجع / دمو / بایگانی)، توضیح یک‌خطی، مخاطب هدف و قانون «چه زمانی و چطور باید از این سند استفاده شود؟» + یادآور مسیر افزودن سند جدید. *تأیید: پوشش ۱۰۰٪ تمام فایل‌های `.md` باقی‌مانده در مخزن.*
- [x] **اقدام ۲.۲.۲:** بازنویسی مختصر و شفاف `/README.md` ریشه تا فقط شامل معرفی کوتاه پروژه، دستورات اجرای سریع و لینک‌های مستقیم به `docs/PROJECT_MAP.md`، `docs/CODING_CONVENTIONS.md`، `docs/DOCS_INDEX.md` و `STATUS.md` باشد. *تأیید: خوانایی سریع در کمتر از ۱ دقیقه.*

---

#### فاز اصلی ۳: رفع تکرارهای کوچک و تفکیک ماژول‌های سنگین (`✅ تکمیل شده`)

##### گام ۳.۱ — یکپارچه‌سازی helperهای تکراری مپ‌ها (`✅ تکمیل شده`)
*وابستگی: فاز ۲. هدف: حذف تکرار `normalizeMapSlug`، `VALID_MAP_FILES` و برچسب مپ‌ها بین چند فایل.*
- [x] **اقدام ۳.۱.۱:** ساخت `/public/js/core/maps-meta.js` برای متمرکز کردن لیست مپ‌های معتبر، `normalizeMapSlug`، `formatMapLabel` و `getMapThumbnailUrl`؛ جایگزینی کپی‌های تکراری در `dashboard.js`، `matches.js`، `maps.js` و `lobby/banner.js` و افزودن آن به `CORE_ASSETS` در `/public/sw.js` (همراه ارتقای `CACHE_NAME`). *تأیید: سبز ماندن تست‌ها و لود درست تصویر همهٔ مپ‌ها.*
- [x] **اقدام ۳.۱.۲:** ساخت `/server/config/maps.js` برای متمرکز کردن نگاشت و نرمال‌سازی نام مپ‌ها سمت سرور و استفاده در `demo-pipeline.js` و `demo.routes.js`. *تأیید: عبور تست‌های استخراج و نام‌گذاری مپ.*

##### گام ۳.۲ — تفکیک دو سرویس سنگین بک‌اند (`demo-insights.js` و `sheets-store.js`) (`✅ تکمیل شده`)
*وابستگی: گام ۳.۱. الگو: Barrel Re-export با صفر شکست در importها.*
- [x] **اقدام ۳.۲.۱:** تفکیک بخش اول `/server/services/demo-insights.js` (۴٬۵۵۹ خط): انتقال توابع lookup و نرمال‌سازی (`buildDossierPlayerLookup`, `matchDossierPlayer`, `normalizeReasonLabel`, `cleanWeaponSlug`, `classifyUtilityWeapon`, `normalize*V2`, `resolveDossierTeamRoster`) به `/server/services/demo-insights/normalizers.js` و انتقال پرس‌وجوهای `queryMatchDossierSection` و `queryRawArchiveSection` به `/server/services/demo-insights/queries.js`. *تأیید: re-export از `demo-insights.js` و عبور `smoke_contract_test.mjs --strict`.*
- [x] **اقدام ۳.۲.۲:** تکمیل تفکیک `demo-insights.js`: انتقال `buildPlayerCoachingSignals`، `computeDossierCoachingInsights`، `extractPersonalDemoTacticalSummary`، `buildPersonalMatchRecap` و `buildInstantDemoCoachReport` (و توابع `radarHotspots`) به `/server/services/demo-insights/coaching.js` (و در صورت نیاز `recaps.js`)، تبدیل `demo-insights.js` به پوستهٔ re-export نازک و همگام‌سازی خطوط خواندن سورس در `smoke_contract_test.mjs`. *تأیید: کاهش `demo-insights.js` به زیر ۶۰ خط و عبور کامل تست‌ها.*
- [x] **اقدام ۳.۲.۳:** تفکیک بخش اول `/server/services/sheets-store.js` (۳٬۸۰۹ خط): انتقال ثابت‌ها (`SHEET_TABS`, `SHEET_HEADERS`, `DEFAULT_TEAMS`, `DEFAULT_MAPS`, `BO3_MAP_NAMES`) و helperهای ساده به `/server/services/sheets-store/constants.js` و انتقال محاسبات مدال‌ها و کاتالوگ/ارزیابی هدف‌ها (`compute*MedalRecords`, `GOAL_METRICS_CATALOG`, `evaluateSingleGoalAgainstMatch`, `sanitizePersonalSummaryPayload`) به `/server/services/sheets-store/medals-goals.js`. *تأیید: عبور کامل تست‌های مدال و هدف.*
- [x] **اقدام ۳.۲.۴:** تکمیل تفکیک `sheets-store.js`: انتقال لینک دعوت `CS2L-` و امنیت اکانت به `/server/services/sheets-store/invites.js`، ارتباط HTTP با Google Sheets/Drive به `/server/services/sheets-store/google-api.js` و مخزن موقت به `/server/services/sheets-store/memory-store.js`؛ تبدیل `sheets-store.js` به re-export نازک و همگام‌سازی `smoke_contract_test.mjs`. *تأیید: کاهش `sheets-store.js` به زیر ۱۰۰ خط و صفر تغییر در رفتار احراز/داده.*

##### گام ۳.۳ — تفکیک `ai-context.js` و `demo-pipeline.js` (`✅ تکمیل شده`)
*وابستگی: گام ۳.۲.*
- [x] **اقدام ۳.۳.۱:** تفکیک `/server/services/ai-context.js` (۲٬۳۶۸ خط) به ۳ فایل در `/server/services/ai-context/`: `calibration-policy.js` (کالیبراسیون، `radarFocus` و سیاست پاسخ)، `trends-comparison.js` (روند چندمسابقه‌ای و مقایسهٔ دوگانه) و `chat-context.js` (`buildChatbotSiteContext` و پروفایل تاکتیکی)؛ تبدیل `ai-context.js` به re-export نازک و همگام‌سازی `smoke_contract_test.mjs`. *تأیید: عبور کامل تست‌های `solo_pro` و `radarFocus`.*
- [x] **اقدام ۳.۳.۲:** تفکیک `/server/services/demo-pipeline.js` (۲٬۱۵۵ خط) به ۴ فایل در `/server/services/demo-pipeline/`: `job-store.js` (مدیریت jobs/TTL/cleanup)، `runner.js` (اجرای Node/Python و دانلود URL)، `preview-builder.js` (تطبیق بازیکن و ساخت preview) و `drive-archiver.js` (آپلود/ثبت آرشیو در Drive)؛ تبدیل `demo-pipeline.js` به re-export نازک و همگام‌سازی `smoke_contract_test.mjs`. *تأیید: عبور کامل تست‌های آپلود، صف و ضدبمب.*
- [x] **اقدام ۳.۳.۳:** اجرای گیت یکپارچگی کل بک‌اند پس از تفکیک‌ها (`smoke_contract_test.mjs --strict`، `npm run i18n:check`، `compile_applet`، `lint_applet`) و ثبت تعداد خطوط جدید هر ماژول در بخش ۶. *تأیید: `0 failed` و صفر هشدار import دایره‌ای.*

##### گام ۳.۴ — تفکیک هدفمند ماژول‌های سنگین فرانت‌اند (`drive.js`، `matches.js`، `settings.js`) (`✅ تکمیل شده`)
*وابستگی: گام ۳.۳. یادآور: پس از هر اقدام این گام، `CACHE_NAME` در `/public/sw.js` ارتقا یابد.*
- [x] **اقدام ۳.۴.۱:** تفکیک `/public/js/core/drive.js` (۲٬۶۴۴ خط) به ۳ فایل در `/public/js/core/drive/`: `drive-auth.js` (توکن RAM و تمدید پس‌زمینه)، `drive-fs.js` (پوشه `CS2 Data`، Picker و عملیات فایل) و `drive-index.js` (نرمال‌سازی/ذخیره/بارگذاری ایندکس مسابقات و امتیاز)؛ حفظ `drive.js` به‌عنوان re-export نازک و ثبت فایل‌های جدید در `CORE_ASSETS` فایل `sw.js`. *تأیید: عبور تست چرخهٔ حیات توکن Drive و عدم ذخیرهٔ توکن در `localStorage`.*
- [x] **اقدام ۳.۴.۲:** تفکیک `/public/js/pages/matches.js` (۱٬۹۸۳ خط) به `/public/js/pages/matches/matches-data.js` (فیلتر، مرتب‌سازی، متریک‌ها و ریکپ محلی) و `/public/js/pages/matches/matches-views.js` (رندر آرشیو، کارت‌های ساید و تب‌های جزئیات)؛ نگه‌داشتن کنترلر `mount` در `matches.js` و همگام‌سازی `smoke_contract_test.mjs` و `sw.js`. *تأیید: عملکرد درست آرشیو و همهٔ زیرتب‌های جزئیات بازی.*
- [x] **اقدام ۳.۴.۳:** تفکیک `/public/js/pages/settings.js` (۱٬۸۲۴ خط) به `/public/js/pages/settings/settings-tabs.js` (رندر ۴ تب پروفایل، Drive، BYOK و عضویت کلاب) و نگه‌داشتن منطق/رویدادها در `settings.js`؛ همچنین ثبت تصمیم فنی دربارهٔ نگه‌داشتن `public/radar-map.js` یکپارچه (به‌دلیل ماهیت canvas/state متمرکز و ۱۰ تست متصل). همگام‌سازی `smoke_contract_test.mjs` و `sw.js`. *تأیید: عبور تست‌های BYOK، تنظیمات و کلاب.*

---

#### فاز اصلی ۴: تدوین نقشهٔ جامع پروژه، استاندارد کدنویسی و ممیزی نهایی (`✅ تکمیل شده`)

##### گام ۴.۱ — نگارش `docs/PROJECT_MAP.md` و `docs/CODING_CONVENTIONS.md` (`✅ تکمیل شده`)
*وابستگی: فاز ۳ (تا نام‌ها، مسیرها و تعداد خطوط نهایی و واقعی باشند).*
- [x] **اقدام ۴.۱.۱:** تدوین بخش اول `/docs/PROJECT_MAP.md`: معرفی شفاف اهداف `MatchMind CS2` (دو فضای کاملاً ایزوله: تحلیل فردی vs کلاب ۵v۵)، دیاگرام متنی جریان داده‌ها (`Firebase Auth` ← `Session HttpOnly` ← `Firestore /users/{uid}`، `Google Drive RAM-only CS2 Data`، `Google Sheets`، `Demo Extractor Node/Python`، `Quota/BYOK/Gemini`) و درخت واقعی پوشه‌ها پس از فاز ۳. *تأیید: تطابق ۱۰۰٪ با فایل‌های واقعی روی دیسک.*
- [x] **اقدام ۴.۱.۲:** تدوین بخش دوم `/docs/PROJECT_MAP.md`: جدول مرجع سریع **«هر قابلیت در کدام فایل است؟»** (ورود، پروفایل/هدف، آپلود دمو، رادار ۲بعدی و یوتیلیتی، مربی هوشمند و `solo_pro`، سهمیه و BYOK، کلاب ۵v۵، تیم‌ساز/درفت، مدال‌ها، رنگ‌بندی بهاره/فرتنگ، پنل ادمین و سئو) تا فرد تازه‌وارد فوراً فایل هدف را پیدا کند. *تأیید: پوشش کامل تمام قابلیت‌های کاربر و ادمین.*
- [x] **اقدام ۴.۱.۳:** تدوین `/docs/CODING_CONVENTIONS.md` به‌عنوان راهنمای عملی توسعهٔ آینده: قواعد ساختار ماژول و اندازهٔ هدف فایل‌ها، الگوی Barrel Re-export، استانداردهای CSS (توکن‌ها، منطق دوجهته `RTL/LTR`، تم اختصاصی Obsidian & Champagne Gold کلاب و رنگ‌بندی تیم‌ها)، قوانین `i18n` دوزبانه (`fa`/`en`)، قوانین امنیتی اجباری، و ۳ دستورالعمل گام‌به‌گام («چطور یک صفحهٔ جدید، یک مسیر API جدید، یا یک قابلیت کلاب ۵v۵ اضافه کنیم؟»). *تأیید: عملی، روشن و بدون تعارض با ساختار فعلی.*

##### گام ۴.۲ — ممیزی پایانی و بستن نقشهٔ راه `v3.0` (`✅ تکمیل شده`)
*وابستگی: گام ۴.۱.*
- [x] **اقدام ۴.۲.۱:** تأیید پوشش ۱۰۰٪ فایل‌های JS جدید در `scripts/check-syntax.mjs`، `public/sw.js` و `scripts/validate-i18n.mjs` و اجرای کامل گیت نهایی: `node demo-extractor/tests/smoke_contract_test.mjs --strict`، `npm run i18n:check`، `compile_applet` و `lint_applet`. *تأیید: صفر خطا و صفر هشدار شکست.*
- [x] **اقدام ۴.۲.۲:** به‌روزرسانی نهایی `/docs/DOCS_INDEX.md` با لینک `PROJECT_MAP.md` و `CODING_CONVENTIONS.md`، ثبت جدول مقایسهٔ «قبل vs بعد» (تعداد فایل‌ها، حجم کل مخزن، سقف خطوط بزرگ‌ترین ماژول‌ها و نتیجهٔ تست‌ها) در بخش ۶ همین فایل و بستن نقشهٔ راه `v3.0` روی **`۳۴ / ۳۴ ✅`**. *تأیید: تمام چک‌باکس‌ها تیک خورده و تمام فازها تکمیل شده باشند.*

---

## ۵. قرارداد یادآور اقدام عملی بعدی

> **وضعیت فعلی:** **`۳۴ / ۳۴` اقدام عملی تکمیل شده — تمام ۵ فاز و ۱۲ گام نقشهٔ راه `v3.0` با موفقیت بسته شدند ✅**  
> **اقدام عملی بعدی:** ندارد *(مستندات مرجع فعال: `/docs/DOCS_INDEX.md`، `/docs/PROJECT_MAP.md` و `/docs/CODING_CONVENTIONS.md`).*

---

## ۶. لاگ اجرا و تغییرات (Execution & Changelog)

*پس از اتمام هر اقدام یا گام، یک ردیف دقیق شامل تاریخ، فایل‌های تغییریافته/حذف‌شده، خلاصهٔ تغییر، نتیجهٔ تست‌ها و نام اقدام عملی بعدی اینجا ثبت می‌شود:*

- **۲۲ دسامبر ۲۰۲۶ — تدوین نقشهٔ راه جدید (`v3.0`):** (`/STATUS.md`) محتوای قبلی (نقشهٔ راه تکمیل‌شدهٔ `v2.0` با ۴۴/۴۴ اقدام) با برنامهٔ جامع `v3.0` در ۴ محور (پاکسازی ایمن، تفکیک هدفمند ماژول‌های سنگین با الگوی Barrel، ساماندهی مستندات در `docs/` با `DOCS_INDEX.md`، و تدوین `PROJECT_MAP.md` + `CODING_CONVENTIONS.md`) شامل **۵ فاز، ۱۲ گام و ۳۴ اقدام عملی اتمی** جایگزین شد. هنوز هیچ فایل دیگری تغییر داده نشده یا حذف نشده است. **اقدام عملی بعدی: اقدام ۰.۱.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۰.۱.۱ (ثبت خط مبنا):** (`/STATUS.md`) بدون هیچ تغییر در کد پروژه، خط مبنای دقیق ثبت شد: **۳۹۳ فایل** و حجم کل **۳۹.۸۴ مگابایت** (`41,776,281` بایت، خارج از `node_modules`، `.git`، `dist` و `demo-extractor/vendor`). بزرگ‌ترین فایل‌های کدی/متنی بر اساس خطوط: `Index.html` (`15,210` خط / `3.47 MB`)، `smoke_contract_test.mjs` (`5,945`)، `mirage-sample.json` (`5,924`)، `node_pipeline.mjs` (`5,376`)، `i18n.js` (`5,025`)، `demo-insights.js` (`4,559`)، `graphify-out/CS2-callflow.html` (`4,331`)، `sheets-store.js` (`3,809`)، `drive.js` (`2,644`)، `radar-map.js` (`2,578`)، `ai-context.js` (`2,368`)، `demo-pipeline.js` (`2,155`)، `matches.js` (`1,983`)، `settings.js` (`1,824`). نتایج تست مبنا: `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `npm run i18n:check` (**fa=2254/en=2254 در 36 namespace، HTML t()=431، server=112 — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 73 JS files + eslint firestore.rules**). **اقدام عملی بعدی: اقدام ۰.۱.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۰.۱.۲ (ممیزی خواندنی ارجاعات فاز ۱):** (بدون هیچ تغییر یا حذف فایلی) تمام کاندیداهای حذف فاز ۱ (۱۸۰ فایل / ~`20.25 MB`) از نظر نام ساده، نام URL-encoded، هش و مسیرهای پویا در کل مخزن بررسی شدند: (۱) `Index.html` (`3.47 MB`): صفر ارجاع اجرایی (فقط کامنت در ۳ فایل و ریدایرکت ۳۰۱ در `server/routes/pages.routes.js:196`)؛ (۲) `graphify-out/` (`136` فایل / `6.88 MB`): صفر ارجاع اجرایی (فقط `ignores` در `eslint.config.mjs:9`)؛ (۳) `src/assets/images/` (`15` فایل / `7.58 MB`): صفر ارجاع؛ (۴) ۱۰ فایل `public/assets/aistudio/` (`829.3 KB`): ۹ فایل صفر ارجاع مطلق و `web_logo_3d148028.webp` صرفاً در `Index.html:6` منسوخ؛ (۵) ۴ فایل ریشهٔ `public/assets/` (`139.7 KB`: `default-avatar.webp`، `entry-bg.webp`، `entry-lobby-banner.webp`، `profile-hero-bg.webp`): هر ۴ فایل صرفاً در `Index.html` منسوخ؛ (۶) ۱۲ فایل `public/assets/radars/*_radar_psd.png` (`1.34 MB`): صفر ارجاع و تأیید استفادهٔ انحصاری `public/radar-map.js` از `preview/`، `svg/` و `hd/`؛ (۷) `demo-extractor/dossier_builder.py` و `dossier.schema.json` (`30.7 KB`): صفر ارجاع (تطابق `demo-insights.js:2200` مربوط به ویژگی `dossier.schema_version` است)؛ (۸) تأیید حفاظت از `public/assets/aistudio/images_6c288211.jpeg` (`sheets-store.js:110`) و `public/assets/maps/cache.webp` (مسیر پویای مپ‌ها). **اقدام عملی بعدی: اقدام ۰.۱.۳**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۰.۱.۳ (تکمیل فاز ۰ ✅):** پوشه‌های خالی `/docs/`، `/docs/guides/` و `/docs/archive/` ایجاد شدند. هیچ فایلی جابه‌جا، ویرایش یا حذف نشد. **گام ۰.۱ و فاز ۰ تکمیل شدند (`۳ / ۳۴`). اقدام عملی بعدی: اقدام ۱.۱.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۱.۱.۱ (حذف `/Index.html`):** پس از تأیید برقراری ریدایرکت ۳۰۱ مسیرهای `/Index.html` و `/index.html` به `/` در `/server/routes/pages.routes.js:196-199`، فایل منسوخ `/Index.html` (`3.47 MB` / `15,210` خط) حذف شد. تست‌ها: `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**) و تست مستقیم ریدایرکت (`301 -> /` — **PASS**). **اقدام عملی بعدی: اقدام ۱.۱.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۱.۱.۲ (حذف `/graphify-out/`):** پس از تأیید نبود هیچ ارجاع اجرایی در `package.json` یا اسکریپت‌های بیلد/تست، کل پوشهٔ `/graphify-out/` (`136` فایل، `6.88 MB`) حذف شد و خط قدیمی `'graphify-out/**/*'` نیز از `ignores` فایل `/eslint.config.mjs` پاکسازی شد. تست‌ها: `compile_applet` (**Build succeeded**) و `lint_applet` (**PASSED — 73 JS files + eslint firestore.rules**). **اقدام عملی بعدی: اقدام ۱.۱.۳**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۱.۱.۳ (تکمیل گام ۱.۱ ✅):** تطبیق کامل ۱۵ به ۱۵ بین ۱۵ فایل `.jpg` داخل `/src/assets/images/` (`7.58 MB`) و معادل‌های `.webp` آن‌ها در `/public/assets/` (۶ فایل در ریشه، `vertigo.webp` در `maps/`، ۸ فایل در `seo/`) تأیید شد. پس از تأیید صفر ارجاع به `src/assets` در کل مخزن، `/src/assets/images/` و پوشه‌های خالی والد (`/src/assets` و `/src`) حذف شدند. تست‌ها: `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**). **گام ۱.۱ تکمیل شد (`۶ / ۳۴`). اقدام عملی بعدی: اقدام ۱.۲.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۱.۲.۱ (پاکسازی ۱۰ فایل `/public/assets/aistudio/`):** پس از تأیید صفر ارجاع کدی/تستی/HTML/CSS/JSON (فقط یک اشارهٔ تاریخی توصیفی به `web_logo_3d148028.webp` در `VISUAL_ASSET_SPEC.md`)، هر ۱۰ فایل بلااستفاده حذف شدند (**`829.4 KB`** آزاد شد). تمام ۱۵ فایل حفاظت‌شده (لوگوهای بهاره و فرتنگ، ۱۱ مدال PNG، `images_6c288211.jpeg` و `Nuke-9f2460c96e.match_670e16c9.json`) سالم باقی ماندند. تست‌ها: `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**). **اقدام عملی بعدی: اقدام ۱.۲.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۱.۲.۲ (پاکسازی ۴ تصویر ریشهٔ `/public/assets/`):** پس از تأیید صفر ارجاع در کل کد/CSS/JS/HTML/JSON/SVG، فایل‌های `default-avatar.webp`، `entry-bg.webp`، `entry-lobby-banner.webp` و `profile-hero-bg.webp` حذف شدند (**`139.7 KB`** آزاد شد) و فایل‌های فعال `entry-personal-banner.webp` و `personal-empty.webp` حفظ شدند. تست‌ها: `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**). **اقدام عملی بعدی: اقدام ۱.۲.۳**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۱.۲.۳ (تکمیل گام ۱.۲ ✅):** تمام ۲۴ مسیر تصویر رادار در `public/radar-map.js` (همهٔ ۹ مپ + طبقات بالا/پایین) پیش و پس از حذف روی دیسک تأیید شدند (`preview/`، `svg/`، `hd/`). پس از تأیید صفر ارجاع به `radar_psd`، ۱۲ فایل قدیمی `/public/assets/radars/*_radar_psd.png` حذف شدند (**`1,369.4 KB` / `~1.34 MB`** آزاد شد). تست‌ها: `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**). **گام ۱.۲ تکمیل شد (`۹ / ۳۴`). اقدام عملی بعدی: اقدام ۱.۳.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۱.۳.۱ (پاکسازی ۲ فایل متروکهٔ `demo-extractor/`):** پس از تأیید صفر ارجاع در کل مخزن، فایل‌های `/demo-extractor/dossier_builder.py` (`28.8 KB`) و `/demo-extractor/dossier.schema.json` (`1.9 KB`) حذف شدند (**`30.7 KB`** آزاد شد) و تمام فایل‌های اصلی پایپ‌لاین (`node_pipeline.mjs`، `web_pipeline.py`، `ai_export_builder.py`، `fast_bz2.*`، `ibzip2_fast*`، `extractor.py`، `map_callouts.mjs` و `schema.json`) حفظ شدند. تست‌ها: `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**). **اقدام عملی بعدی: اقدام ۱.۳.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۱.۳.۲ (بررسی و تصمیم نگهداری مپ `cache`):** هیچ فایلی حذف نشد. بررسی دقیق ارجاعات نشان داد: (۱) `public/assets/aistudio/images_6c288211.jpeg` (`31 KB`) مستقیماً در `server/services/sheets-store.js:110` برای مپ پیش‌فرض `map-cache` (خط `105`) استفاده می‌شود؛ (۲) `public/assets/maps/cache.webp` (`38 KB`) از طریق نگاشت پویای مپ‌ها در `public/js/pages/dashboard.js` (خطوط `61، 62، 87`) و `public/js/pages/matches.js` (خطوط `64، 65، 78`) قابل دسترس است. **تصمیم:** حفظ هر دو فایل تا زمانی که `map-cache` در دادهٔ پیش‌فرض پروژه تعریف است (و حفظ پشتیبانی `cache` هنگام یکپارچه‌سازی `maps-meta.js` در اقدام `۳.۱.۱`). **اقدام عملی بعدی: اقدام ۱.۳.۳**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۱.۳.۳ (تکمیل فاز ۱ ✅ و ممیزی پس از پاکسازی):** مقایسهٔ کامل مخزن قبل vs بعد از فاز ۱ (خارج از `node_modules`، `.git`، `dist` و `demo-extractor/vendor`): **تعداد فایل‌ها:** `393` ← **`213`** (**`-180` فایل / `-45.8%`**)؛ **حجم کل:** `39.84 MB` (`41,776,281` بایت) ← **`19.61 MB`** (`20,557,453` بایت) (**`-20.24 MB` / `-50.8%`**). تمام بررسی‌های گیت تأیید سبز شدند: `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `npm run i18n:check` (**fa=2254/en=2254، HTML t()=431، server=112 — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 73 JS files + eslint firestore.rules**). **گام ۱.۳ و کل فاز ۱ تکمیل شدند (`۱۲ / ۳۴`). اقدام عملی بعدی: اقدام ۲.۱.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۲.۱.۱ (بایگانی ۵ سند تاریخی در `/docs/archive/`):** فایل‌های `BACKEND_MODULE_MAP.md`، `DESIGN_SYSTEM_AND_LAYOUT.md`، `LANDING_COPY_AND_SEO.md`، `VISUAL_ASSET_SPEC.md` و `DRIVE_MIGRATION_PLAN.md` به همراه بنر ۲خطی «سند تاریخی / بایگانی‌شده» به `/docs/archive/` منتقل شدند و لینک‌های آن‌ها در `/README.md` به‌روزرسانی شد. `STATUS.md` در ریشه حفظ شد. **اقدام عملی بعدی: اقدام ۲.۱.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۲.۱.۲ (انتقال ۲ راهنمای فعال به `/docs/guides/`):** فایل‌های `OAUTH_PRODUCTION_GUIDE.md` و `I18N_CONTRIBUTING.md` به `/docs/guides/` منتقل شدند و تمام ۵ لینک فعال آن‌ها در `/README.md` به‌روزرسانی شد (هیچ ارجاع کدی/تستی قدیمی وجود نداشت). **اقدام عملی بعدی: اقدام ۲.۱.۳**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۲.۱.۳ (تکمیل گام ۲.۱ ✅):** صحت هر ۳ سند فنی `demo-extractor/` (`README.md` ۲۷ خط، `Schema for AI/AI_MASTER_PROMPT.md` ۱۴۹ خط، `tests/ACCURACY_CHECKLIST_AND_BASELINE.md` ۴۳ خط) بررسی شد؛ هیچ ارجاع مرده‌ای به `dossier_builder.py` / `dossier.schema.json` نداشتند و هم‌مکان با کد استخراج حفظ شدند. اکنون کل مخزن دقیقاً ۱۲ فایل `.md` منظم دارد (فقط `README.md` و `STATUS.md` در ریشه). **گام ۲.۱ تکمیل شد (`۱۵ / ۳۴`). اقدام عملی بعدی: اقدام ۲.۲.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۲.۲.۱ (نگارش `/docs/DOCS_INDEX.md`):** فایل مرجع `/docs/DOCS_INDEX.md` با پوشش ۱۰۰٪ تمام ۱۳ فایل `.md` فعلی مخزن (همراه با برچسب وضعیت فعال / مرجع / فنی پایپ‌لاین / بایگانی / برنامه‌ریزی‌شده، مخاطب، زمان استفاده و قانون افزودن یا بایگانی سند جدید) ایجاد شد. **اقدام عملی بعدی: اقدام ۲.۲.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۲.۲.۲ (تکمیل فاز ۲ ✅):** `/README.md` ریشه به‌صورت کوتاه، دوزبانه و بدون ارجاعات منسوخ (مثل `Index.html`) بازنویسی شد و مستقیماً به `docs/DOCS_INDEX.md`، `STATUS.md` و `docs/guides/*` (همراه اشاره به دو سند فاز ۴) لینک می‌دهد. **گام ۲.۲ و کل فاز ۲ تکمیل شدند (`۱۷ / ۳۴` — دقیقاً نیمهٔ راه!). اقدام عملی بعدی: اقدام ۳.۱.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۱.۱ (یکپارچه‌سازی helper مپ فرانت‌اند):** ماژول مشترک `/public/js/core/maps-meta.js` ساخته شد (شامل `ACTIVE_DUTY_MAPS`، `MAP_LABELS`، `MAP_SLUG_ALIASES`، `VALID_MAP_FILES` با حفظ `cache`، `normalizeMapSlug`، `getMapThumbnailUrl` و `formatMapLabel`). کپی‌های تکراری از `dashboard.js`، `matches.js`، `maps.js` و `lobby/banner.js` حذف و با import/re-export جایگزین شدند؛ `/js/core/maps-meta.js` به `CORE_ASSETS` در `/public/sw.js` اضافه شد و `CACHE_NAME` به `cs2-lobby-pwa-v47` ارتقا یافت. تست‌ها: تست واحد `maps-meta` (**OK**)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed**)، `npm run i18n:check` (**PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 74 JS files**). **اقدام عملی بعدی: اقدام ۳.۱.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۱.۲ (تکمیل گام ۳.۱ ✅):** ماژول `/server/config/maps.js` (`SERVER_MAP_ALIASES`، `normalizeServerMapName`، `normalizeServerMapSlug`) ساخته شد و کپی‌های تکراری در `server/services/demo-pipeline.js` (`normalizeDemoMapName`) و `server/routes/demo.routes.js` (`resolvedMapName`) با آن یکپارچه شدند؛ هر دو VM sandbox در `smoke_contract_test.mjs` نیز همگام شدند. تست‌ها: تست واحد `server/config/maps.js` (**OK**)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 75 JS files**). **گام ۳.۱ تکمیل شد (`۱۹ / ۳۴`). اقدام عملی بعدی: اقدام ۳.۲.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۲.۱ (تفکیک بخش اول `demo-insights.js`):** ماژول‌های `/server/services/demo-insights/normalizers.js` (`437` خط) و `/server/services/demo-insights/queries.js` (`933` خط) استخراج و از `server/services/demo-insights.js` (کاهش از `4,559` به `3,256` خط) با الگوی Barrel re-export شدند. دو VM sandbox در `smoke_contract_test.mjs` همگام شدند. تست‌ها: بررسی ۲۷ export زنده (**OK**)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 77 JS files**). **اقدام عملی بعدی: اقدام ۳.۲.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۲.۲ (تکمیل تفکیک `demo-insights.js` ✅):** بخش‌های باقی‌مانده به `/server/services/demo-insights/coaching.js` (`1,794` خط) و `/server/services/demo-insights/recaps.js` (`1,436` خط) منتقل شدند، import داخلی `queries.js` برای حذف وابستگی دایره‌ای مستقیماً به `./coaching.js` تغییر یافت، و `/server/services/demo-insights.js` به پوستهٔ Barrel نازک **۴۶ خطی** (زیر سقف ۶۰ خط؛ کاهش از `4,559` خط) تبدیل شد. هر ۴ محل خواندن سورس در `demo-extractor/tests/smoke_contract_test.mjs` به `coaching.js` و `recaps.js` همگام شدند. تست‌ها: بررسی **۳۴ export زنده** (**OK**)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 79 JS files + eslint firestore.rules**). **اقدام عملی بعدی: اقدام ۳.۲.۳**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۲.۳ (تفکیک بخش اول `sheets-store.js`):** ثابت‌ها و helperهای پایه به `/server/services/sheets-store/constants.js` (`138` خط) و محاسبات مدال‌ها، خلاصهٔ فردی و کاتالوگ/ارزیابی هدف‌ها به `/server/services/sheets-store/medals-goals.js` (`638` خط) منتقل و از `/server/services/sheets-store.js` (کاهش از `3,809` به `3,104` خط) با الگوی Barrel re-export شدند. دو محل خواندن سورس در `smoke_contract_test.mjs` به `sheets-store/constants.js` همگام شدند. تست‌ها: بررسی **۸۹ export زنده**، تست واحد هدف/مدال/خلاصه (`GOAL_OK: achieved 92`، `MEDALS_OK: 2`، `PERSONAL_SUMMARY_OK: 10/6/3/60`)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 81 JS files + eslint firestore.rules**). **اقدام عملی بعدی: اقدام ۳.۲.۴**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۲.۴ (تکمیل گام ۳.۲ ✅):** بخش‌های باقی‌ماندهٔ `sheets-store.js` به `/server/services/sheets-store/invites.js` (`140` خط)، `/server/services/sheets-store/google-api.js` (`2,245` خط) و `/server/services/sheets-store/memory-store.js` (`720` خط) با گراف کاملاً غیرحلقه‌ای (اشتراک نمونهٔ یکتای `localDemoFiles`) منتقل شدند و `/server/services/sheets-store.js` به پوستهٔ Barrel نازک **۳۸ خطی** (زیر سقف ۱۰۰ خط؛ کاهش از `3,809` خط) تبدیل شد. تست‌ها: بررسی **۹۰ export زنده**، یکسانی `localDemoFiles === memoryStore.localDemoFiles`، تست هش لینک دعوت `CS2L-` و ایزوله‌سازی `fb_*`/مخفی‌سازی `linkedEmail`/`inviteTokenHash` (**OK**)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 84 JS files + eslint firestore.rules**). **گام ۳.۲ تکمیل شد (`۲۳ / ۳۴`). اقدام عملی بعدی: اقدام ۳.۳.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۳.۱ (تفکیک `ai-context.js`):** ماژول‌های `/server/services/ai-context/calibration-policy.js` (`494` خط)، `/server/services/ai-context/trends-comparison.js` (`739` خط) و `/server/services/ai-context/chat-context.js` (`1,124` خط) با گراف کاملاً غیرحلقه‌ای ساخته شدند و `/server/services/ai-context.js` به پوستهٔ Barrel نازک **۲۱ خطی** (کاهش از `2,368` خط) تبدیل شد. هر ۵ محل خواندن سورس در `smoke_contract_test.mjs` همگام شدند. تست‌ها: بررسی **۲۷ export زنده** و تست واحد `radarFocus`/`policy` (**OK**)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 87 JS files + eslint firestore.rules**). **اقدام عملی بعدی: اقدام ۳.۳.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۳.۲ (تفکیک `demo-pipeline.js`):** ماژول‌های `/server/services/demo-pipeline/job-store.js` (`289` خط)، `preview-builder.js` (`600` خط)، `runner.js` (`755` خط، شامل `demoVenvSetupPromise`) و `drive-archiver.js` (`521` خط) با گراف کاملاً غیرحلقه‌ای ساخته شدند و `/server/services/demo-pipeline.js` به پوستهٔ Barrel نازک **۲۷ خطی** (کاهش از `2,155` خط) تبدیل شد. هر ۳ محل خواندن سورس در `smoke_contract_test.mjs` همگام شدند. تست‌ها: بررسی **۴۰ export زنده** و تست واحد `normalizeDemoMapName`/`computeDemoOverallPct` (**OK**)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 91 JS files + eslint firestore.rules**). **اقدام عملی بعدی: اقدام ۳.۳.۳**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۳.۳ (گیت یکپارچگی کل بک‌اند و تکمیل گام ۳.۳ ✅):** ممیزی گراف وابستگی روی تمام **۵۴ فایل `server/**/*.js`**: **`MISSING_IMPORTS: 0`** و **`CYCLES: 0`** (صفر import دایره‌ای). آمار خطوط نهایی بک‌اند پس از تفکیک: `server/config/maps.js` (`45`) · `demo-insights.js` (`46`؛ کاهش از `4,559`) ← `normalizers.js` (`436`)، `queries.js` (`932`)، `coaching.js` (`1,794`)، `recaps.js` (`1,436`) · `sheets-store.js` (`38`؛ کاهش از `3,809`) ← `constants.js` (`138`)، `medals-goals.js` (`638`)، `invites.js` (`140`)، `google-api.js` (`2,245`)، `memory-store.js` (`720`) · `ai-context.js` (`21`؛ کاهش از `2,368`) ← `calibration-policy.js` (`494`)، `trends-comparison.js` (`739`)، `chat-context.js` (`1,124`) · `demo-pipeline.js` (`27`؛ کاهش از `2,155`) ← `job-store.js` (`289`)، `runner.js` (`755`)، `preview-builder.js` (`600`)، `drive-archiver.js` (`521`). تمام ۴ گیت تأیید سبز شدند: `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `npm run i18n:check` (**fa=2254/en=2254، 36 ns، HTML t()=431، server=112 — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 91 JS files + eslint firestore.rules**). **گام ۳.۳ تکمیل شد (`۲۶ / ۳۴`). اقدام عملی بعدی: اقدام ۳.۴.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۴.۱ (تفکیک `/public/js/core/drive.js`):** ماژول‌های `/public/js/core/drive/drive-auth.js` (`739` خط)، `drive-fs.js` (`858` خط) و `drive-index.js` (`1,141` خط) با الگوی `driveRuntimeHooks` و گراف کاملاً غیرحلقه‌ای (`DRIVE_CYCLES: 0`) ساخته شدند و `/public/js/core/drive.js` به پوستهٔ Barrel نازک **۲۳ خطی** (کاهش از `2,644` خط) تبدیل شد. `public/sw.js` به **`cs2-lobby-pwa-v48`** ارتقا یافت و هر ۳ فایل جدید به `CORE_ASSETS` اضافه شدند. تست زندهٔ ESM نیز ۳ export فراموش‌شده (`PROACTIVE_RENEW_BEFORE_MS`، `loadGisScript`، `ensureDriveConfigSync`) و import `registerDriveAuthBridge` در `drive-index.js` را شکار و فوراً برطرف کرد. تست‌ها: بررسی زندهٔ **۳۷ export**، ثبت ۵/۵ hook، **`0` نوشتن در `localStorage`/`sessionStorage`**، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 94 JS files + eslint firestore.rules**). **اقدام عملی بعدی: اقدام ۳.۴.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۴.۲ (تفکیک `/public/js/pages/matches.js`):** ماژول‌های `/public/js/pages/matches/matches-data.js` (`366` خط — فیلتر، مرتب‌سازی، متریک‌ها، اسکوربورد و ریکپ محلی) و `/public/js/pages/matches/matches-views.js` (`777` خط — رندر آرشیو، کارت‌های ساید و ۶ زیرتب جزئیات) با گراف کاملاً غیرحلقه‌ای (`cycles: 0`) ساخته شدند و `/public/js/pages/matches.js` به کنترلر `mount` و پوستهٔ Barrel (**`837` خط**؛ کاهش از `1,920` خط) تبدیل شد و importهای بلااستفاده (`createNewDriveRootFolder`، `linkExistingDriveFolderWithPicker`، `ds`) پاکسازی شدند. بخش ۲۴ تست `demo-extractor/tests/smoke_contract_test.mjs` برای خواندن تجمیعی `matches.js` + `matches-data.js` + `matches-views.js` همگام شد، `public/sw.js` به **`cs2-lobby-pwa-v49`** ارتقا یافت و هر دو ماژول جدید به `CORE_ASSETS` اضافه شدند. تست‌ها: تست زندهٔ ESM روی **۱۳ export** و رندر آرشیو + هر **۶ زیرتب** در دو زبان `en`/`fa` (**OK، `cycles: 0`**)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `npm run i18n:check` (**fa=2254/en=2254، HTML t()=431، server=112 — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 96 JS files + eslint firestore.rules**). **اقدام عملی بعدی: اقدام ۳.۴.۳**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۳.۴.۳ (تفکیک `/public/js/pages/settings.js`، تصمیم `radar-map.js` و تکمیل فاز ۳ ✅):** ماژول `/public/js/pages/settings/settings-tabs.js` (**`848` خط** — رندر خالص ۴ تب `profile`، `drive`، `byok` و `lobby`، نرمال‌سازی تب و ساخت `profileDraft`) استخراج شد و `/public/js/pages/settings.js` به کنترلر `mount` و پوستهٔ Barrel (**`1,006` خط**؛ کاهش از `1,824` خط، حذف importهای بلااستفاده) با گراف کاملاً غیرحلقه‌ای (`cycles: 0`) تبدیل شد. هر ۳ نقطهٔ خواندن سورس در `demo-extractor/tests/smoke_contract_test.mjs` (`settingsJs412`، `settingsJs413`، `settingsSrc430`) همگام شدند، `public/sw.js` به **`cs2-lobby-pwa-v50`** ارتقا یافت و `/js/pages/settings/settings-tabs.js` به `CORE_ASSETS` اضافه شد. **تصمیم فنی `/public/radar-map.js` (`2,577` خط):** **حفظ به‌صورت یکپارچه** (عدم تفکیک) به دلیل ماهیت اسکریپت کلاسیک IIFE/UMD (بارگذاری با `<script src="/radar-map.js">` نه ESM)، وابستگی متمرکز canvas/zoom/utility/multi-level state و **۱۰ ارجاع مستقیم** در تست‌های `vm.runInNewContext` فایل `smoke_contract_test.mjs`. تست‌ها: تست زندهٔ ESM روی **۵ export**، تمام aliasهای تب، وضعیت مهمان، هر **۴ تب** برای `public_user` (عدم نشت `verified-club-badge` و `st-summary-toggle`) و `community_member` در دو زبان `en`/`fa` (**OK، `cycles: 0`**)، `smoke_contract_test.mjs --strict` (**98 passed, 0 warnings, 0 failed — PASSED**)، `npm run i18n:check` (**fa=2254/en=2254 در 36 ns، HTML t()=431، server=112 — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 97 JS files + eslint firestore.rules**). **گام ۳.۴ و کل فاز ۳ تکمیل شدند (`۲۹ / ۳۴`). اقدام عملی بعدی: اقدام ۴.۱.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۴.۱.۱ (تدوین بخش اول `/docs/PROJECT_MAP.md`):** فایل `/docs/PROJECT_MAP.md` ایجاد شد و شامل معرفی شفاف اهداف `MatchMind CS2` و دو فضای کاملاً ایزوله (تحلیل فردی `solo_pro` vs کلاب دوستانهٔ ۵v۵)، اصول غیرقابل‌مذاکرهٔ معماری، دیاگرام متنی جریان داده‌ها (`Firebase Auth` ← `Session HttpOnly` ← `Firestore /users/{uid}`، `Google Drive RAM-only CS2 Data`، `Demo Extractor Node/Python`، `Quota/BYOK/Gemini`، `Google Sheets`) و درخت واقعی پوشه‌ها و تعداد خطوط ماژول‌ها پس از فاز ۳ است. تمام **۱۶۴ مسیر** فهرست‌شده مستقیماً روی دیسک راستی‌آزمایی شدند (**`MISSING=0`**). *(یادداشت مشاهده‌شده در بررسی دیسک: پوشه‌های خالی باقی‌ماندهٔ `graphify-out/` و `src/assets/` صفر فایل دارند و در درخت فعال مستند نشدند.)* **اقدام عملی بعدی: اقدام ۴.۱.۲**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۴.۱.۲ (تدوین بخش دوم `/docs/PROJECT_MAP.md`):** جدول جامع مرجع سریع **«هر قابلیت در کدام فایل است؟»** در بخش ۴ فایل `/docs/PROJECT_MAP.md` تکمیل شد (۱۸ حوزه شامل ورود/نشست، پروفایل/Steam، هدف مسابقه بعدی، Google Drive RAM-only، آپلود/استخراج دمو، آرشیو/ریکپ دیسکورد، رادار ۲بعدی و یوتیلیتی ناموفق، مپ‌ادوایس Pick/Ban، بنچمارک رنک/مربی هوشمند/`solo_pro`، سهمیهٔ UTC و BYOK، کلاب ۵v۵، تیم‌ساز/درفت/وتو، مدال‌ها، رنگ‌بندی بهاره/فرتنگ و تم Champagne Gold، پنل ادمین و `CS2L-`، سئو/لندینگ/`/sample`، `i18n`، PWA و امنیت HTTP) همراه با زیربخش مرجع سریع دستورات تست و اعتبارسنجی. **اقدام عملی بعدی: اقدام ۴.۱.۳**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۴.۱.۳ (تدوین `/docs/CODING_CONVENTIONS.md` و تکمیل گام ۴.۱ ✅):** فایل `/docs/CODING_CONVENTIONS.md` شامل قواعد ساختار ماژول و سقف اندازهٔ هدف، استثناهای یکپارچه (`radar-map.js`، `i18n.js`، `node_pipeline.mjs`)، الگوی Barrel Re-export غیرحلقه‌ای، استانداردهای CSS و توکن‌های واقعی `tokens.css` (همراه تم Obsidian & Champagne Gold کلاب و رنگ‌بندی ثابت `#B4F71E` بهاره و `#E52131` فرتنگ)، قواعد منطق دوجهته `RTL`/`LTR`، قوانین `i18n` دوزبانه، ۶ الزام امنیتی اجباری و **۳ دستورالعمل گام‌به‌گام** (صفحهٔ جدید SPA، مسیر API جدید، قابلیت کلاب ۵v۵) تدوین شد. **گام ۴.۱ تکمیل شد (`۳۲ / ۳۴`). اقدام عملی بعدی: اقدام ۴.۲.۱**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۴.۲.۱ (ممیزی پوشش و اجرای کامل گیت نهایی ✅):** پوشش **۱۰۰٪** تمام **۲۴ ماژول JS جدید** فاز ۳ (`17` سرور + `7` کلاینت) تأیید شد: `missingDisk: []`، `missingSw: []` (همه در `CORE_ASSETS` نسخهٔ `cs2-lobby-pwa-v50`)، اسکن بازگشتی در `scripts/check-syntax.mjs` و `scripts/validate-i18n.mjs`. ممیزی کل گراف وابستگی: **`server`: `54` فایل (`0` missing, `0` cycles)** و **`public/js`: `38` فایل (`0` missing, `0` cycles)**. تمام ۴ گیت نهایی سبز شدند: `smoke_contract_test.mjs --strict` (**98 passed, 0 baseline warnings, 0 failed — PASSED**)، `npm run i18n:check` (**fa=2254/en=2254 در 36 ns، HTML t()=431، server=112 — PASSED**)، `compile_applet` (**Build succeeded**)، `lint_applet` (**PASSED — 97 JS files + eslint firestore.rules**). **اقدام عملی بعدی: اقدام ۴.۲.۲ (آخرین اقدام نقشهٔ راه `v3.0`)**.
- **۲۲ دسامبر ۲۰۲۶ — اقدام ۴.۲.۲ (بستن نهایی نقشهٔ راه `v3.0` روی `۳۴ / ۳۴ ✅`):** فایل‌های `/docs/DOCS_INDEX.md` و `/README.md` با لینک‌های فعال و وضعیت «مرجع» برای `PROJECT_MAP.md` و `CODING_CONVENTIONS.md` به‌روزرسانی شدند (پوشش **۱۵ از ۱۵** فایل `.md` مخزن). **گام ۴.۲، فاز ۴ و کل نقشهٔ راه `v3.0` تکمیل شدند (`۳۴ / ۳۴` — ۱۲/۱۲ گام، ۵/۵ فاز ✅).**

### جدول مقایسهٔ نهایی «قبل vs بعد» (`v3.0`)

| شاخص | خط مبنا (پیش از فاز ۰) | وضعیت نهایی (پس از اقدام ۴.۲.۲) | تغییر |
| :--- | :---: | :---: | :---: |
| **تعداد کل فایل‌های مخزن** *(خارج از `node_modules`/`.git`/`dist`/`vendor`/`.aistudio`/`.venv`)* | `393` فایل | **`236` فایل** *(با احتساب ۲۴ ماژول و مستندات جدید)* | **`-157` فایل (`-39.9%`)** |
| **حجم کل مخزن** | `39.84 MB` | **`16.13 MB`** (`16,909,788` بایت) | **`-23.71 MB` (`-59.5%`)** |
| **مستندات (`.md`)** | پراکنده در ریشه | **`15` فایل منظم** (`README` + `STATUS` در ریشه، مابقی در `docs/` و `demo-extractor/`) | **۱۰۰٪ فهرست‌شده در `DOCS_INDEX.md`** |
| **نقطهٔ ورود سرور (`server.js`)** | `91` خط | **`90` خط** | نازک و بدون منطق تجاری |
| **`server/services/demo-insights.js`** | `4,559` خط | **`46` خط** *(Barrel + ۴ زیرماژول)* | **`-99.0%` در فایل ورودی** |
| **`server/services/sheets-store.js`** | `3,809` خط | **`38` خط** *(Barrel + ۵ زیرماژول)* | **`-99.0%` در فایل ورودی** |
| **`server/services/ai-context.js`** | `2,368` خط | **`21` خط** *(Barrel + ۳ زیرماژول)* | **`-99.1%` در فایل ورودی** |
| **`server/services/demo-pipeline.js`** | `2,155` خط | **`27` خط** *(Barrel + ۴ زیرماژول)* | **`-98.7%` در فایل ورودی** |
| **`public/js/core/drive.js`** | `2,644` خط | **`23` خط** *(Barrel + ۳ زیرماژول)* | **`-99.1%` در فایل ورودی** |
| **`public/js/pages/matches.js`** | `1,983` خط | **`836` خط** *(کنترلر + ۲ زیرماژول)* | **`-57.8%` در فایل ورودی** |
| **`public/js/pages/settings.js`** | `1,824` خط | **`1,006` خط** *(کنترلر + `settings-tabs.js`)* | **`-44.8%` در فایل ورودی** |
| **فایل‌های استثنای یکپارچه (آگاهانه)** | `radar-map.js` · `i18n.js` · `node_pipeline.mjs` | حفظ بدون تغییر (`2,577` · `5,024` · `5,375` خط) | مستندسازی‌شده در `PROJECT_MAP` و `CODING_CONVENTIONS` |
| **فایل‌های JS بررسی‌شده در `lint` / `check-syntax`** | `73` فایل | **`97` فایل JS** | **`+24` ماژول تفکیک‌شده (`0` error, `0` cycle)** |
| **سرویس‌ورکر (`public/sw.js`)** | `v46` | **`cs2-lobby-pwa-v50`** | همهٔ ماژول‌های هسته جدید precache شدند |
| **تست قراردادی (`smoke_contract_test.mjs --strict`)** | `98 passed, 0 failed` | **`98 passed, 0 warnings, 0 failed`** | **صفر رگرسیون ✅** |
| **اعتبارسنجی دوزبانه (`npm run i18n:check`)** | `fa=2254 / en=2254` · `server=112` | **`fa=2254 / en=2254` · `HTML t()=431` · `server=112`** | **PASSED ✅** |
| **بیلد و لینت (`compile_applet` + `lint_applet`)** | سبز | **هر دو سبز (`eslint firestore.rules` OK)** | **PASSED ✅** |







