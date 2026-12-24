# نقشهٔ راه جامع توسعهٔ نسل پنجم **`MatchMind CS2`** (`v5.0`)

> **تاریخ تدوین:** ۲۴ دسامبر ۲۰۲۶  
> **پایهٔ معماری:** نسخهٔ تکمیل‌شدهٔ `v4.0` ([`docs/archive/STATUS_V4.md`](./docs/archive/STATUS_V4.md) — `۵۶ / ۵۶ ✅`) + ارتقاهای بعدی کلاب ۵v۵ (`Empirical Bayes` نرمال‌سازی منصفانهٔ جدول/مدال‌ها، هدر چسبان جدول، خروجی JPEG تمام‌صفحه همراه آواتار/مدال طلا، نوار حرارتی مقایسهٔ رو در رو و تفکیک مستقل پول مپ `BO3`/`BO5` — سرویس‌ورکر **`cs2-lobby-pwa-v89`**)  
> **فاز فعلی پروژه:** 🟡 **مرحلهٔ برنامه‌ریزی تأییدشده — آمادهٔ شروع `فاز ۰` پس از دستور کاربر (`۰ / ۲۰` گام)** · پیشرفت کل: **`۰ / ۵۹`** اقدام عملی  
> **وضعیت اجرایی:** **هیچ کد اجرایی در این نوبت تغییر نکرده است**؛ نقشهٔ راه `v5.0` آماده است تا با انتخاب کاربر، اقدام‌به‌اقدام اجرا و ثبت شود.  
> **مستندات فنی مکمل `v5.0`:** [`/docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md) · [`/docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md) · [`/docs/V5_SECURITY_REDTEAM_SPEC.md`](./docs/V5_SECURITY_REDTEAM_SPEC.md) · [`/docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md`](./docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md) · [`/docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`/docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
>
> ⚠️ **قانون الزامی به‌روزرسانی (Mandatory Tracking Rule):**  
> **پس از انجام هر تغییر و اتمام هر «اقدام عملی» (سطح ۳)، «گام اصلی» (سطح ۲) یا «فاز اصلی» (سطح ۱)، وضعیت آن مورد باید فوراً در همین فایل (`STATUS.md`) به‌روزرسانی شود:**  
> ۱. تیک‌زدن چک‌باکس (`[ ]` ← `[x]`) برای اقدام عملی تمام‌شده؛  
> ۲. به‌روزرسانی برچسب وضعیت گام و فاز (`🟡 در حال اجرا` هنگام شروع، `✅ تکمیل شده` پس از تأیید)؛  
> ۳. همگام‌سازی شمارندهٔ جدول کلان و خط «فاز فعلی پروژه» در بالای سند؛  
> ۴. ثبت صریح جزئیات تغییرات، فایل‌های دست‌خورده/ساخته‌شده و نتیجهٔ تست‌ها در بخش ۶ («لاگ اجرا و تغییرات»)؛  
> ۵. **مشخص کردن دقیق «اقدام عملی بعدی»** در بالای سند، بخش ۵ و پایان هر پاسخ — تا حتی یک همکار کاملاً جدید با باز کردن همین فایل فوراً بداند چه کارهایی انجام شده و دقیقاً قدم بعدی چیست.

---

## ۱. هدف نهایی، وضعیت مبنا و اولویت‌بندی `۱۰` فاز `v5.0`

**هدف نهایی `v5.0`:** رساندن **MatchMind CS2** از یک پلتفرم کامل تحلیل دمو (`v4.0`) به یک **محصول آمادهٔ عرضهٔ عمومی در مقیاس جهانی** که هم‌زمان:
1. دقت آماری و کالیبراسیون داده‌ها (`TTD` بدون `spotted_by`، `Match Rating` شفاف و `Win-Prob Swing`) را به سطح استاندارد حرفه‌ای می‌رساند؛
2. پخش ۲بعدی را با **نرخ تطبیقی `64Hz` در درگیری‌ها** و قالب باینری فوق‌سبک **`replay.bin.gz`** ارتقا می‌دهد؛
3. معماری سرور را برای **استقرار خودمیزبان ارزان و مقیاس‌پذیر (`5` ← `100,000` کاربر)** آماده می‌سازد؛
4. هوش مصنوعی را از یک چت کنار برنامه به یک **مربی عاملی تعاملی (`Agentic Coach Action Engine`)** متصل به رادار، تختهٔ تاکتیک و اهداف تبدیل می‌کند؛
5. تجربهٔ کاربری را با **همگام‌سازی بی‌کلیک**، معماری یکپارچهٔ لیگ‌ها (**`ESEA` از طریق `FACEIT`** + آداپتر آمادهٔ آینده برای `Renown`/`Gamers Club`/`Esportal`) و **کارت‌های اشتراک‌گذاری JPEG** به اوج می‌رساند؛
6. پیش از انتشار عمومی روی سرور شخصی، برنامه را از فیلتر **تست نفوذ `Red-Team`** عبور می‌دهد و ویترین عمومی (`/`, `/fa`, `/about`, `/privacy` و صفحات تخصصی سئو) را به‌طور کامل بازطراحی می‌کند.

### وضعیت فنی مبنا (تأییدشده در لحظهٔ آغاز `v5.0`)
- **گیت‌های سبز فعلی:**
  - `npm run i18n:check`: **PASSED** (کلاینت `fa=2790, en=2790` در `47` namespace؛ سرور `fa=157, en=157`)
  - `npm run build` / `lint`: **PASSED** (`113` فایل JS + `eslint firestore.rules`)
  - `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`146 passed, 0 failed`)
  - `bun test firestore.rules.test.ts`: **PASSED** (`10 pass, 0 fail, 90 expect()`)
- **سرویس‌ورکر فعال:** **`cs2-lobby-pwa-v89`** (پوشش ۱۰۰٪ `/public/js/`)
- **وابستگی‌های runtime فعلی (`package.json`):** فقط **`4`** پکیج (`@google/genai`, `@laihoe/demoparser2`, `express`, `unbzip2-stream`) — بسیار سبک برای خودمیزبانی!
- **نکات کلیدی کشف‌شده برای `v5.0`:**
  - `demo-extractor/node_pipeline.mjs`: `REPLAY_BASE_INTERVAL_TICKS = 16` (خط `479`)، `DEEP_JSON_BUDGET_BYTES = 8 MB` (خط `483`)، و بررسی `spotted_by` در خطوط `2255` و `2312` که در دموهای خام `Dust2`/`Inferno` باعث تورم `TTD` (`~1466–1469 ms`) شده بود.
  - `server/services/demo-queue.js`: صف FIFO فعلاً صرفاً **درون‌حافظه‌ای** است و باید پشت یک رابط صف (`Memory` / `Redis`) قرار گیرد تا برای مقیاس‌پذیری چندسروری آماده شود.

### ترتیب اولویت اجرای ۴ لایه (`۱۰` فاز اصلی)

| لایه | فاز | محور قابلیت | دلیل اولویت‌بندی |
| :---: | :---: | :--- | :--- |
| **مبنا** | **فاز ۰** | خط مبنا، اسکیماهای اختیاری و فیکسچرهای `v5.0` | تضمین سازگاری عقب‌رو (`backward-compatible`) پیش از تغییر کد |
| **لایهٔ ۱ (دقت داده)** | **فاز ۱** | کالیبراسیون دقیق بدون `spotted_by` + برچسب اطمینان | رفع تورم `TTD` و پایهٔ صحیح برای ریتینگ و مربی هوشمند |
| **لایهٔ ۱ (دقت داده)** | **فاز ۲** | ریتینگ تک‌عددی (`MatchMind Rating`) + `Swing / Win-Prob` | مهم‌ترین شاخص مقایسه‌ای قابل‌فهم برای کاربر در هر مسابقه |
| **لایهٔ ۲ (موتور و مقیاس)** | **فاز ۳** | ریپلی تطبیقی `64Hz` + قالب فشردهٔ `replay.bin.gz` | ۱۶× دقت بیشتر در درگیری‌ها + سبک‌تر شدن `deep.json` برای Drive و موبایل |
| **لایهٔ ۲ (موتور و مقیاس)** | **فاز ۴** | آمادگی استقرار خودمیزبان (`Docker`, `lbzip2`, `Redis`, Dedupe) | آماده شدن برنامه برای اجرا روی VPS شخصی از ۵ تا ۱۰۰هزار کاربر |
| **لایهٔ ۳ (هوش و اتوماسیون)** | **فاز ۵** | مربی هوشمند عاملی (`Coach Action Engine`) | اتصال واقعی AI به رادار، تختهٔ تاکتیک، اهداف و To-Do با تأیید کاربر |
| **لایهٔ ۳ (هوش و اتوماسیون)** | **فاز ۶** | همگام‌سازی بی‌کلیک + `ProviderAdapter` (`ESEA` و لیگ‌ها) | کاهش آپلود دستی با حفظ اصل Zero-Secrets و افزودن استاندارد لیگ‌ها |
| **لایهٔ ۳ (هوش و مقیاس رشد)** | **فاز ۷** | کارت‌های اشتراک‌گذاری JPEG، اسکاوتینگ، تمرین هفتگی، Ghost Path و Observability | افزایش ارزش روزمره، اشتراک‌گذاری ارگانیک و کنترل عملیاتی ادمین |
| **لایهٔ ۴ (عرضهٔ عمومی)** | **فاز ۸** | ممیزی امنیتی `Red-Team` و تست نفوذ خودکار | صفر آسیب‌پذیری `Critical`/`High` پیش از باز کردن سرور عمومی |
| **لایهٔ ۴ (عرضهٔ عمومی)** | **فاز ۹** | بازطراحی لندینگ، `/about`، `/privacy`، تصاویر و سئوی حداکثری | تبدیل محصول آماده به ویترین حرفه‌ای دوزبانه با حداکثر نرخ جذب |

---

## ۲. اصول بنیادین و خط‌قرمزهای غیرقابل‌مذاکره (`v5.0`)

1. **ایزوله‌سازی مطلق `public_user` (`fb_*`) از کلاب ۵v۵:** هیچ قابلیت جدیدی (`Agentic AI`, `Share Cards`, `Scouting`, `ProviderAdapter`, لندینگ یا صفحات سئو) نباید نام تیم‌ها (`بهاره` / `فرتنگ`)، درفت یا مدال‌های کلاب را به کاربران عمومی نشت دهد. مسیرهای نوشتن کلاب همیشه دارای `allowPublicUser: false` هستند و در متن فارسی فضای شخصی هرگز از واژهٔ «لابی» استفاده نمی‌شود (`zeroLabiCopyOk`).
2. **قانون صفر راز در مرورگر (`Zero Secrets`):** کلیدهای سرور (`STEAM_WEB_API_KEY`, `FACEIT_API_KEY`, `FACEIT_WEBHOOK_SECRET`)، کلید `BYOK`، کد `steamAuthCode` و توکن Google Drive هرگز در `localStorage` یا `sessionStorage` ذخیره نمی‌شوند. تمام اسرار کاربر فقط سمت سرور با `AES-256-GCM + AAD` مقید به `uid` رمزنگاری می‌شوند و خطاها از `redactApiKeySecrets` عبور می‌کنند.
3. **قانون `null`-Safe و صداقت آماری (`Zero-Hallucination`):** متریک‌های بدون داده/نمونهٔ کافی یا دموهای قدیمی صریحاً `null` می‌مانند (هرگز با `0` پر نمی‌شوند). در `TTD` سطح اطمینان (`high/medium/low/unavailable`) شفاف نمایش داده می‌شود.
4. **معماری Barrel Re-export، صفر چرخه (`cycles: 0`) و فایل‌های یکپارچه:** سرویس‌های Barrel (`demo-insights.js`, `sheets-store.js`, `ai-context.js`, `demo-pipeline.js`, `drive.js`) نباید چرخه ایجاد کنند. سه فایل `/public/radar-map.js`، `/public/i18n/i18n.js` و `/demo-extractor/node_pipeline.mjs` بدون درخواست صریح تفکیک نمی‌شوند.
5. **امنیت کامل در تمام ورودی‌های بیرونی:** هر دانلود/وب‌هوک/ابزار AI باید از `ALLOWLISTED_COACH_TOOLS`، `demo-security.js` (`SSRF`, `Magic Header`, `BZ2/GZ Bomb Guard`) و `esc()` عبور کند. صفر `window.alert` / `confirm` / `open`. در جدول‌های کلاب کلاس `dir-ltr` فقط روی `<span>` داخلی قرار می‌گیرد نه روی `<td>`.
6. **دوزبانه‌سازی متقارن و PWA:** تمام کلیدهای متنی جدید هم‌زمان در `fa` و `en` ثبت می‌شوند. با افزودن هر فایل جدید در `/public/js/`، مسیر آن به `CORE_ASSETS` در `/public/sw.js` اضافه و `CACHE_NAME` یک نسخه ارتقا می‌یابد.
7. **گیت تأیید اجباری پس از هر اقدام عملی:**
   - `npm run i18n:check`
   - `npm run build` و `npm run lint` (شامل `eslint firestore.rules`)
   - `node demo-extractor/tests/smoke_contract_test.mjs --strict`
   - `bun test firestore.rules.test.ts` (در تغییرات قواعد/vaultها)
   - *(پس از فاز ۸)*: `node demo-extractor/tests/security_redteam_test.mjs --strict`

---

## ۳. نقشهٔ مستندات فنی مکمل و فایل‌های جدید پیش‌بینی‌شده

- **[`/docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md):** مرجع دقیق **فازهای ۱ تا ۴** (کالیبراسیون `TTD` بدون `spotted_by`، فرمول `MatchMind Rating` و `Swing`، قالب باینری `MMR1` در `replay.bin.gz` با نرخ تطبیقی `64Hz` و نقشهٔ خودمیزبانی `Docker/Redis/lbzip2`).
- **[`/docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md):** مرجع دقیق **فازهای ۵ تا ۷** (ابزارهای Allowlistشدهٔ `Agentic AI`، گزینهٔ A/B همگام‌سازی بی‌کلیک، قرارداد `ProviderAdapter` برای `Steam/FACEIT/ESEA/Renown/Gamers Club/Esportal` و قابلیت‌های رشد/Observability).
- **[`/docs/V5_SECURITY_REDTEAM_SPEC.md`](./docs/V5_SECURITY_REDTEAM_SPEC.md):** مرجع دقیق **فاز ۸** (ماتریس ۶دستهٔ حملهٔ `Red-Team` و اسکریپت `security_redteam_test.mjs`).
- **[`/docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md`](./docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md):** مرجع دقیق **فاز ۹** (جایگاه، ابعاد، سقف حجم، `alt` و پرامپت کامل تولید تک‌تک تصاویر جدید + کپی نهایی سئومحور فارسی/انگلیسی لندینگ، `/about`، `/privacy` و ۳ صفحهٔ سئوی جدید).

```text
/
├── STATUS.md                                         # 🆕 نقشهٔ راه فعال v5.0 (۱۰ فاز، ۲۰ گام، ۵۹ اقدام)
├── deploy/                                           # 🆕 (فاز ۴) Dockerfile، docker-compose.yml، Caddyfile
├── docs/
│   ├── V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md         # 🆕 مشخصات فازهای ۱ تا ۴
│   ├── V5_AI_SYNC_AND_SOCIAL_SPEC.md                 # 🆕 مشخصات فازهای ۵ تا ۷
│   ├── V5_SECURITY_REDTEAM_SPEC.md                   # 🆕 مشخصات فاز ۸ (Red-Team)
│   ├── V5_LANDING_SEO_AND_ASSETS_SPEC.md             # 🆕 مشخصات فاز ۹ (لندینگ، تصاویر، سئو)
│   ├── guides/SELF_HOSTING_GUIDE.md                  # 🆕 (فاز ۴) راهنمای اجرای روی سرور شخصی
│   └── archive/ (STATUS_V4, V4_*_SPEC).md            # 📦 بایگانی کامل v4.0
├── demo-extractor/
│   ├── win_prob_table.mjs                            # 🆕 (فاز ۲) جدول قطعی احتمال برد و Swing
│   ├── replay_codec.mjs                              # 🆕 (فاز ۳) انکودر باینری MMR1 برای replay.bin.gz
│   └── tests/
│       ├── fixtures/ttd_golden_duels.json            # 🆕 (فاز ۱) مجموعهٔ طلایی کالیبراسیون TTD
│       ├── calibration_audit_test.mjs                # 🆕 (فاز ۱) سنجش MAE کالیبراسیون
│       └── security_redteam_test.mjs                 # 🆕 (فاز ۸) تست نفوذ خودکار RT-1..RT-8
├── server/
│   ├── services/
│   │   ├── queue-adapter.js                          # 🆕 (فاز ۴) رابط صف Memory / Redis
│   │   ├── ai-tools/registry.js                      # 🆕 (فاز ۵) لیست سفید ابزارهای Agentic AI
│   │   ├── providers/ (contract, steam, faceit, ...) # 🆕 (فاز ۶) آداپتر واحد لیگ‌ها (شامل ESEA)
│   │   └── demo-pipeline/decompress.js               # 🆕 (فاز ۴) lbzip2/bzip2 بومی با fallback ایمن
│   └── seo/ (landing-slots, meta, schemas, feature-slots, legal-slots, sitemap).js
└── public/
    ├── assets/seo/v5-*.webp                          # 🆕 (فاز ۹) ۹ تصویر بهینه + کارت‌های OG جدید
    ├── cs2-2d-replay / cs2-ai-coach / cs2-aim-mechanics (+ /fa/*)
    ├── radar-map.js                                  # ارتقا: دیکدر replay.bin.gz (64Hz) + Ghost Path
    └── js/components/
        ├── swing-chart.js                            # 🆕 (فاز ۲) نمودار Swing / Win-Probability
        └── share-card-export.js                      # 🆕 (فاز ۷) کارت اشتراک‌گذاری JPEG (شخصی/کلاب)
```

---

## ۴. نقشهٔ اجرایی سه‌سطحی (فازهای اصلی ← گام‌های اصلی ← اقدامات عملی)

### سطح ۱: جدول کلان پیشرفت فازهای اصلی `v5.0`

| فاز اصلی | محور و لایه | وضعیت | گام‌های اصلی | اقدامات عملی (انجام‌شده / کل) | خلاصهٔ هدف فاز |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **فاز ۰** | مبنا، اسکیماهای اختیاری و فیکسچرهای `v5.0` | ⬜ **شروع‌نشده** | ۰ / ۱ | ۰ / ۳ | ثبت خط مبنای `v4.0+SW v89`، توسعهٔ `backward-compatible` اسکیماها و آماده کردن فیکسچر تست |
| **فاز ۱** | **لایهٔ ۱:** کالیبراسیون دقیق بدون `spotted_by` | ⬜ **شروع‌نشده** | ۰ / ۲ | ۰ / ۶ | ساخت Golden Set، فیلتر اسموک/ارتفاع در نبود `spotted_by`، برچسب اطمینان `TTD` و بازکالیبراسیون `aim_rating` |
| **فاز ۲** | **لایهٔ ۱:** ریتینگ تک‌عددی (`MatchMind Rating`) و `Swing` | ⬜ **شروع‌نشده** | ۰ / ۲ | ۰ / ۶ | محاسبهٔ شفاف ریتینگ `1.00`-محور، جدول `Win-Prob`، نمودار `Swing` و پرش مستقیم به ریپلی راند |
| **فاز ۳** | **لایهٔ ۲:** ریپلی تطبیقی `64Hz` و فایل `replay.bin.gz` | ⬜ **شروع‌نشده** | ۰ / ۲ | ۰ / ۶ | دقت `64Hz` در درگیری‌ها + نرخ کم در لحظات آرام، کدک باینری `MMR1`، کوچک‌کردن `deep.json` و سازگاری عقب‌رو |
| **فاز ۴** | **لایهٔ ۲:** آمادگی مقیاس‌پذیری و استقرار خودمیزبان | ⬜ **شروع‌نشده** | ۰ / ۲ | ۰ / ۶ | رابط صف `Memory/Redis`، `lbzip2` بومی ایمن، قرارداد `match_hash dedupe`، `Dockerfile`/`compose` و راهنما |
| **فاز ۵** | **لایهٔ ۳:** مربی هوشمند عاملی (`Coach Action Engine`) | ⬜ **شروع‌نشده** | ۰ / ۲ | ۰ / ۶ | لیست سفید Function Calling برای پرش رادار، رسم استراتژی و ساخت هدف/To-Do با تأیید صریح کاربر |
| **فاز ۶** | **لایهٔ ۳:** همگام‌سازی بی‌کلیک و `ProviderAdapter` لیگ‌ها | ⬜ **شروع‌نشده** | ۰ / ۲ | ۰ / ۶ | صف معلق رمزنگاری‌شده/بی‌کلیک، پشتیبانی `ESEA` از `FACEIT` و ثبت استاندارد `Renown`/`Gamers Club`/`Esportal` |
| **فاز ۷** | **لایهٔ ۳:** کارت‌های JPEG، اسکاوتینگ، تمرین، Ghost Path و Observability | ⬜ **شروع‌نشده** | ۰ / ۲ | ۰ / ۶ | خروجی JPEG یک‌کلیکی مسابقه/فصل، اسکاوتینگ حریف، برنامهٔ تمرین هفتگی، مسیر شبح و پنل مانیتورینگ ادمین |
| **فاز ۸** | **لایهٔ ۴:** ممیزی امنیتی `Red-Team` و تست نفوذ خودکار | ⬜ **شروع‌نشده** | ۰ / ۲ | ۰ / ۶ | تست خودکار `RT-1..RT-8` (Prompt Injection، SSRF، IDOR، بمب، XSS، CSP) و بستن همهٔ موارد `Critical/High` |
| **فاز ۹** | **لایهٔ ۴:** بازطراحی لندینگ، `/about`، `/privacy`، تصاویر و سئو | ⬜ **شروع‌نشده** | ۰ / ۳ | ۰ / ۸ | تولید ۹ دارایی بصری `v5-*.webp`، بازطراحی صفحات عمومی با کپی سئومحور FA/EN و گیت نهایی `v5.0` |
| **مجموع** | **کل برنامهٔ بلوغ جهانی `MatchMind CS2 v5.0`** | ⬜ **شروع‌نشده** | **۰ / ۲۰** | **۰ / ۵۹** | تبدیل پلتفرم به محصول آمادهٔ انتشار عمومی، سبک، امن و یکپارچه |

---

### سطح ۲ و ۳: تفکیک کامل گام‌های اصلی و اقدامات عملی

*(قانون طلایی: در هر نوبت کاری فقط روی **۱ اقدام عملی** تمرکز کنید؛ پس از پاس کردن گیت‌های تست، چک‌باکس آن را `[x]` بزنید و خروجی را در بخش ۶ ثبت کنید.)*

---

#### فاز اصلی ۰: خط مبنا، اسکیماهای اختیاری و محیط تست `v5.0` (`⬜ شروع‌نشده`)

##### گام ۰.۱ — ثبت خط مبنا و آماده‌سازی اسکیماهای سازگار با گذشته (`⬜ شروع‌نشده`)
*وابستگی: ندارد. مرجع فنی: بخش‌های ۱ تا ۳ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [ ] **اقدام ۰.۱.۱:** اجرای بررسی‌های مبنا (`npm run i18n:check`, `npm run build`, `npm run lint`, `node demo-extractor/tests/smoke_contract_test.mjs --strict`, `bun test firestore.rules.test.ts`) و ثبت خروجی دقیق و حجم فایل‌های خروجی `Dust2`/`Inferno` در بخش ۶ به‌عنوان خط پایهٔ رسمی `v5.0`. *تأیید: سبز بودن ۱۰۰٪ همهٔ ۵ گیت.*
- [ ] **اقدام ۰.۱.۲:** افزودن فیلدهای اختیاری و `null`-safe به `/demo-extractor/Schema for AI/cs2-ai-overview.schema.json` و `cs2-ai-deep.schema.json` برای `time_to_first_shot_ms`، `ttd_confidence`، `ttd_source_breakdown`، `match_rating`، `round_swing` و `replay_asset`. *تأیید: اعتبارسنجی موفق روی فیکسچرهای قبلی `mirage`/`inferno`/`v4_mechanics`.*
- [ ] **اقدام ۰.۱.۳:** ساخت چک‌لیست/فایل تست واحد پایه در `/demo-extractor/tests/v5_schema_contract_test.mjs` جهت راستی‌آزمایی هم‌زمان بازی‌های قدیمی (`v4.0`) و ساختار جدید (`v5.0`). *تأیید: عبور ۱۰۰٪ تست‌ها با صفر شکست.*

---

#### فاز اصلی ۱ (لایهٔ ۱): کالیبراسیون دقیق داده در نبود `spotted_by` (`⬜ شروع‌نشده`)

##### گام ۱.۱ — Golden Set، فیلتر انسداد و بازکالیبراسیون `TTD` و `aim_rating` (`⬜ شروع‌نشده`)
*وابستگی: فاز ۰. مرجع فنی: بخش ۱ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [ ] **اقدام ۱.۱.۱:** ساخت فیکسچر طلایی `/demo-extractor/tests/fixtures/ttd_golden_duels.json` (`>= 30` دوئل مستند از `Dust2` و `Inferno` شامل باز، پشت اسموک، وال‌بنگ، فلش و چندطبقه) و اسکریپت ممیزی `/demo-extractor/tests/calibration_audit_test.mjs` برای اندازه‌گیری `MAE` خط مبنا. *تأیید: ثبت عدد خط پایهٔ `MAE` و `TTD` پیش از اصلاح.*
- [ ] **اقدام ۱.۱.۲:** پیاده‌سازی لایهٔ تشخیص انسداد در نبود `spotted_by` داخل `/demo-extractor/node_pipeline.mjs`: رد خط دید از درون اسموک فعال (`radius ≈ 144`)، رد حالت کورشدن `>= 1.2s`، فیلتر اختلاف طبقهٔ `|Δz| > 130` برای مپ‌های چندطبقه (`Nuke`/`Vertigo`/`Train`)، مخروط زاویهٔ دقیق‌تر (`±18°`/`±12°` در `3` تیک پیوسته) و استخراج `time_to_first_shot_ms`. *تأیید: کاهش حداقل `50%` خطای `MAE` در `calibration_audit_test.mjs`.*
- [ ] **اقدام ۱.۱.۳:** پیاده‌سازی برچسب صداقت `ttd_confidence` (`high`/`medium`/`low`/`unavailable`) و `ttd_source_breakdown` + بازنرمال‌سازی وزن‌های `computePlayerAimRating` (وقتی `TTD` برابر `null` است بدون جایگزینی با `0`) و اجرای مجدد روی دموهای خام `Dust2.dem.bz2` و `Inferno.dem.bz2`. *تأیید: ثبت توزیع واقعی `TTD` و `aim_rating` با `0` خطای اسکیما.*

##### گام ۱.۲ — نمایش صادقانهٔ اطمینان داده در UI، مربی AI و گیت فاز ۱ (`⬜ شروع‌نشده`)
*وابستگی: گام ۱.۱.*
- [ ] **اقدام ۱.۲.۱:** نمایش برچسب/تولتیپ دوزبانهٔ سطح اطمینان `TTD` (`بالا / متوسط / کم / ناموجود`) و شاخص `time_to_first_shot_ms` در `/public/js/pages/matches/matches-views.js` و `/public/js/pages/coach.js` (و خواندن ایمن در `demo-insights/normalizers.js`). *تأیید: رندر تمیز روی دموهای جدید و قدیمی (`legacy`).*
- [ ] **اقدام ۱.۲.۲:** تزریق `ttd_confidence` به کانتکست مربی `solo_pro` در `/server/services/ai-context/chat-context.js` تا اگر اطمینان `low` یا `unavailable` بود، مربی هرگز ادعای قطعی دربارهٔ سرعت واکنش نکند. *تأیید: صفر نشت کلاب ۵v۵ و عبور تست ضدتوهم.*
- [ ] **اقدام ۱.۲.۳:** تکمیل کلیدهای `fa/en` در `/public/i18n/i18n.js` و `/server/locales/registry.js`، ارتقای `CACHE_NAME` در `/public/sw.js` و عبور کامل گیت‌های تأیید + `calibration_audit_test.mjs`. *تأیید: تکمیل کامل فاز ۱ بدون رگرسیون.*

---

#### فاز اصلی ۲ (لایهٔ ۱): ریتینگ تک‌عددی (`MatchMind Rating`) و نمودار `Swing / Win-Prob` (`⬜ شروع‌نشده`)

##### گام ۲.۱ — موتور `Win-Probability`، محاسبهٔ `Round Swing` و `MatchMind Rating` (`⬜ شروع‌نشده`)
*وابستگی: فاز ۱. مرجع فنی: بخش ۲ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [ ] **اقدام ۲.۱.۱:** ساخت ماژول قطعی و بدون وابستگی `/demo-extractor/win_prob_table.mjs` شامل ماتریس احتمال برد `(aliveCT: 0..5, aliveT: 0..5, bombPlanted: 0|1)` + تعدیل ملایم اقتصادی (`±8%`) و توابع تست‌پذیر محاسبهٔ `ΔP` از دید تیم عمل‌کننده. *تأیید: تست واحد محدودهٔ `[0..100]`، تقارن `5v5`/`1v1` و جهش واقعی پس از پلنت بمب.*
- [ ] **اقدام ۲.۱.۲:** پیاده‌سازی محاسبهٔ `round_swing[]`، انتساب سهم به قاتل/اسیستر/بمب‌کار/دیفیوزکننده، و فرمول ۵ستونی `match_rating` (مرکزی `1.00`: `impact`, `damage`, `kast_survival`, `kills`, `support` با بازنرمال‌سازی `null`-safe) داخل `/demo-extractor/node_pipeline.mjs`. *تأیید: صحت اعداد و صفر خطای اسکیما روی `Dust2`/`Inferno` خام.*
- [ ] **اقدام ۲.۱.۳:** تجمیع ایمن چندمسابقه‌ای `match_rating` و `swing_avg` در `/server/services/demo-insights/normalizers.js` و `recaps.js` (و re-export در barrel `demo-insights.js`) با حفظ `null` برای دموهای قدیمی. *تأیید: تست واحد روی ترکیب دموهای قدیمی و جدید.*

##### گام ۲.۲ — نمودار `Swing / Win-Prob`، نمایش در UI و گیت فاز ۲ (`⬜ شروع‌نشده`)
*وابستگی: گام ۲.۱.*
- [ ] **اقدام ۲.۲.۱:** ساخت کامپوننت SVG تعاملی `/public/js/components/swing-chart.js` شامل نمودار میله‌ای دوجهتهٔ `Round Swing` (`#c8f36b` / `#ff6269`)، منحنی تغییر احتمال برد درون راند (`0%..100%`)، تولتیپ دقیق و کلیک روی هر راند. *تأیید: رندر روان `RTL/LTR` و لمس موبایل بدون کتابخانهٔ خارجی.*
- [ ] **اقدام ۲.۲.۲:** نصب کارت بزرگ `MatchMind Rating` (همراه ۵ ستون + مقایسهٔ `CT/T`) و `swing-chart.js` در `/public/js/pages/matches/matches-views.js` + اتصال کلیک روی هر راند به پرش مستقیم **پخش ۲بعدی همان راند** + افزودن `Match Rating` به سوئیچ نمودار روند `/public/js/components/trend-chart.js` در داشبورد و `/coach`. *تأیید: پرش فوری و دقیق به راند انتخاب‌شده.*
- [ ] **اقدام ۲.۲.۳:** تکمیل کلیدهای `fa/en` در `i18n.js` و `server/locales/registry.js`، ثبت `/js/components/swing-chart.js` در `CORE_ASSETS` فایل `/public/sw.js`، ارتقای `CACHE_NAME` و عبور تمام ۵ گیت تأیید. *تأیید: تکمیل کامل فاز ۲.*

---

#### فاز اصلی ۳ (لایهٔ ۲): ریپلی تطبیقی ۶۴ تیک و قالب فشردهٔ `replay.bin.gz` (`⬜ شروع‌نشده`)

##### گام ۳.۱ — نمونه‌بردار تطبیقی `64Hz` و انکودر باینری `MMR1` (`replay.bin.gz`) (`⬜ شروع‌نشده`)
*وابستگی: فاز ۲. مرجع فنی: بخش ۳ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [ ] **اقدام ۳.۱.۱:** پیاده‌سازی نمونه‌بردار تطبیقی `64Hz` داخل `/demo-extractor/node_pipeline.mjs`: `64Hz` (`1` تیک) در درگیری داغ (`±1.0s` پیرامون شلیک نزدیک/آسیب/کیل/بمب/فلش)، `16–32Hz` برای پرواز نارنجک، `8Hz` در روتیشن آرام و `2Hz` در فریز/پایان راند. *تأیید: ثبت گزارش نسبت فریم‌های `64Hz` به `8Hz` روی `Dust2` خام.*
- [ ] **اقدام ۳.۱.۲:** ساخت ماژول انکودر/دیکدر `/demo-extractor/replay_codec.mjs` با فرمت باینری **`MMR1`** (هدر ۳۲ بایتی، `metadata` فشرده، `delta_tick` و `zigzag varint` روی `dx_q/dy_q/dz_q/yaw/pitch` و بیت‌مسک تغییرات وضعیت) + فشرده‌سازی `gzip` خروجی به **`replay.bin.gz`** و سبک‌سازی `deep.json` (هدف `< 1.5 MB`). *تأیید: تست رفت‌وبرگشت بی‌خطا (`encode -> gzip -> gunzip -> decode`) با دقت مختصات `<= 0.25 unit`.*
- [ ] **اقدام ۳.۱.۳:** ارتقای `/server/services/demo-pipeline/`، `/public/js/pages/upload.js` و `/public/js/core/drive/drive-fs.js` برای آپلود و بازیابی اختیاری `replay.bin.gz` در پوشهٔ `CS2 Data/matches/<id>/` همراه برچسب `replay_asset` در `matches-index.json` و گارد سقف حجم. *تأیید: آپلود و بازخوانی سالم بدون شکستن دموهای قدیمی `v4.0`.*

##### گام ۳.۲ — دیکدر کلاینت در `radar-map.js`، HUD `64Hz` و بنچمارک واقعی (`⬜ شروع‌نشده`)
*وابستگی: گام ۳.۱.*
- [ ] **اقدام ۳.۲.۱:** پیاده‌سازی دیکدر بومی `MMR1` با `DecompressionStream('gzip')` (و fallback شفاف در نبود پشتیبانی) داخل `/public/radar-map.js` با سازگاری ۱۰۰٪ عقب‌رو برای خواندن `snapshots_by_player` از دموهای `v4.0` + کش محدود `LRU` (حداکثر `2` مچ در RAM). *تأیید: تست VM برای هر دو حالت `MMR1` و legacy `deep.json`.*
- [ ] **اقدام ۳.۲.۲:** افزودن نشانگر ظریف **`64Hz`** در نوار پخش رادار هنگام عبور تایم‌لاین از بخش‌های درگیری داغ + نمایش خط کوچک احتمال برد راند (از فاز ۲) کنار اسلایدر زمان. *تأیید: حرکت پیوسته و روان روی دسکتاپ و موبایل.*
- [ ] **اقدام ۳.۲.۳:** بنچمارک واقعی حجم و زمان پارس روی `Dust2.dem.bz2` و `Inferno.dem.bz2` (مقایسهٔ حجم `deep.json` قبلی `4.9–6.3 MB` با `deep.json + replay.bin.gz` جدید)، تکمیل `i18n` و `sw.js` و عبور تمام ۵ گیت. *تأیید: تکمیل کامل فاز ۳.*

---

#### فاز اصلی ۴ (لایهٔ ۲): آمادگی مقیاس‌پذیری و استقرار خودمیزبان (`5` → `100,000` کاربر) (`⬜ شروع‌نشده`)

##### گام ۴.۱ — رابط صف `Memory/Redis`، بازگشایی بومی `lbzip2` و `Health/Dedupe` (`⬜ شروع‌نشده`)
*وابستگی: فاز ۳. مرجع فنی: بخش ۴ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [ ] **اقدام ۴.۱.۱:** ساخت `/server/services/queue-adapter.js` با رابط واحد (`enqueue`, `cancel`, `getStatus`, `getStats`) + انتقال صف درون‌حافظه‌ای `demo-queue.js` به `MemoryQueueAdapter` و اسکلت آمادهٔ `RedisQueueAdapter` فعال با `QUEUE_DRIVER=redis` (صفر نیاز به Redis در توسعهٔ محلی) + پشتیبانی `APP_ROLE=all|web|worker`. *تأیید: حفظ کامل رفتار فعلی در حالت `memory` و عبور تست‌های صف.*
- [ ] **اقدام ۴.۱.۲:** ساخت `/server/services/demo-pipeline/decompress.js` برای تشخیص خودکار `lbzip2`/`bzip2` بومی با `spawn(..., { shell: false })` همراه سقف دقیق بایت ضدبمب (`anti-BZ2-bomb`) و بازگشت خودکار به `unbzip2-stream` در صورت نصب‌نبودن ابزار بومی. *تأیید: تست واقعی ضدبمب و مقایسهٔ سرعت بازگشایی `.dem.bz2`.*
- [ ] **اقدام ۴.۱.۳:** افزودن اندپوینت سلامت واقعی `GET /api/health` (بدون افشای راز) + پیاده‌سازی قرارداد `match_hash` deduplication ناشناس (`sha256` امضای دمو با TTL `24h` بدون دادهٔ شخصی کاربر) جهت جلوگیری از پارس تکراری یک مسابقهٔ ۱۰نفره. *تأیید: عبور تست واحد `dedupe` و ایزوله‌بودن دادهٔ کاربران.*

##### گام ۴.۲ — پکیج کانتینری `Docker` و راهنمای استقرار روی سرور شخصی (`⬜ شروع‌نشده`)
*وابستگی: گام ۴.۱.*
- [ ] **اقدام ۴.۲.۱:** ایجاد `/deploy/Dockerfile` چندمرحله‌ای (شامل `lbzip2`، کاربر غیر-root و `HEALTHCHECK`)، `/deploy/docker-compose.yml` (سرویس‌های `app`, `worker`, `redis` با profile اختیاری و `caddy` برای HTTPS خودکار) و `/deploy/Caddyfile`. *تأیید: اعتبارسنجی سینتکس و نبود هرگونه راز hardcoded.*
- [ ] **اقدام ۴.۲.۲:** به‌روزرسانی `/.env.example` با متغیرهای اختیاری خودمیزبان (`QUEUE_DRIVER`, `REDIS_URL`, `APP_ROLE`, `DEDUPE_CACHE_TTL_SEC`, `ALLOW_NATIVE_BZIP2`) بدون دست‌کاری تنظیمات فعلی محیط AI Studio. *تأیید: صفر کلید حساس واقعی در `.env.example`.*
- [ ] **اقدام ۴.۲.۳:** نگارش راهنمای گام‌به‌گام `/docs/guides/SELF_HOSTING_GUIDE.md` (خرید VPS، سایزبندی ۵/۱۰k/۱۰۰k کاربر، تنظیم دامنه/HTTPS، بکاپ، مانیتورینگ و آپدیت بدون قطعی) و عبور کامل گیت‌های تأیید. *تأیید: تکمیل کامل فاز ۴.*

---

#### فاز اصلی ۵ (لایهٔ ۳): مربی هوشمند عاملی (`Coach Action Engine`) (`⬜ شروع‌نشده`)

##### گام ۵.۱ — رجیستری ابزارهای Allowlistشده و اتصال Function Calling در سرور (`⬜ شروع‌نشده`)
*وابستگی: فاز ۳ (و آماده بودن فاز ۲). مرجع فنی: بخش ۱ از [`V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md).*
- [ ] **اقدام ۵.۱.۱:** ساخت `/server/services/ai-tools/registry.js` شامل تعریف اسکیما و اعتبارسنج سخت‌گیرانه برای ۶ ابزار مجاز (`open_radar_replay`, `highlight_mistake_evidence`, `draw_strat_diagram`, `propose_goal`, `propose_practice_todos`, `compare_two_matches`) و رد قطعی هر ابزار/فیلد ناشناخته. *تأیید: تست واحد رد ابزارهای جعلی و مختصات خارج از `[0..1024]`.*
- [ ] **اقدام ۵.۱.۲:** اتصال `ALLOWLISTED_COACH_TOOLS` به `/server/services/gemini.js` و `/server/routes/ai.routes.js` همراه سقف `<= 3` فراخوانی در هر پیام، عبور کامل از `quota.js`/BYOK و بازگرداندن آرایهٔ ساختاریافتهٔ `proposedActions[]` (حالت `proposal` پیش‌فرض بدون نوشتن خودکار در دیتابیس/Drive). *تأیید: صفر نوشتن بدون تأیید کاربر.*
- [ ] **اقدام ۵.۱.۳:** پیاده‌سازی گارد اعتبارسنجی مالکیت `matchId`/`roundNumber` و ایزوله‌سازی کامل بین `solo_pro` (فقط `CS2 Data/strats.json`) و `کلاب ۵v۵` (`isLobbyMember` و `allowPublicUser: false`) همراه تست ضدنشت اسامی کلاب. *تأیید: صفر دسترسی کاربر عمومی به کلاب ۵v۵.*

##### گام ۵.۲ — کارت‌های اکشن تعاملی، پیش‌نمایش روی تخته تاکتیک و گیت فاز ۵ (`⬜ شروع‌نشده`)
*وابستگی: گام ۵.۱.*
- [ ] **اقدام ۵.۲.۱:** رندر کارت‌های اکشن خواندنی/ناوبری داخل `/public/js/components/chat-widget.js` و `/public/js/pages/coach.js`: کلیک روی `open_radar_replay` (باز کردن مستقیم رادار روی راند و ثانیه)، `highlight_mistake_evidence` و `compare_two_matches` با پاک‌سازی کامل XSS (`esc()`). *تأیید: پرش واقعی روی رادار از دل پیام مربی.*
- [ ] **اقدام ۵.۲.۲:** اتصال ابزار `draw_strat_diagram` به پیش‌نمایش زنده در `/public/js/components/strat-board.js` (دکمهٔ «ذخیره در استراتژی‌ها») و کارت‌های تأیید `Human-in-the-Loop` برای `propose_goal` (ذخیره در `/users/{uid}/goals`) و `propose_practice_todos` (افزودن به `To-Do List` داشبورد). *تأیید: صفر ثبت داده قبل از کلیک صریح کاربر.*
- [ ] **اقدام ۵.۲.۳:** تکمیل کلیدهای `fa/en` در `i18n.js` و `server/locales/registry.js`، ارتقای `CACHE_NAME` در `/public/sw.js`، افزودن تست‌های قراردادی ابزارهای AI به `smoke_contract_test.mjs` و عبور تمام ۵ گیت. *تأیید: تکمیل کامل فاز ۵.*

---

#### فاز اصلی ۶ (لایهٔ ۳): همگام‌سازی خودکار بی‌کلیک و `ProviderAdapter` لیگ‌ها (`⬜ شروع‌نشده`)

##### گام ۶.۱ — همگام‌سازی بی‌کلیک امن و آداپترهای `Steam` / `FACEIT` / `ESEA` (`⬜ شروع‌نشده`)
*وابستگی: فاز ۴ (زیرساخت صف). مرجع فنی: بخش ۲ از [`V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md).*
- [ ] **اقدام ۶.۱.۱:** تأیید نهایی گزینهٔ معماری ذخیرهٔ موقت (**گزینهٔ A پیش‌فرض:** صف معلق رمزنگاری‌شده `pending_imports` با `TTL 7 روز` و انتقال بی‌کلیک به `CS2 Data` هنگام باز کردن برنامه بدون ذخیرهٔ Refresh Token گوگل؛ در برابر گزینهٔ B opt-in) + ایجاد قرارداد `/server/services/providers/contract.js` و تست قوانین `firestore.rules` در صورت نیاز به مسیر `pending_imports`. *تأیید: عبور `bun test firestore.rules.test.ts` و صفر نگهداری توکن Drive در سرور.*
- [ ] **اقدام ۶.۱.۲:** انتقال منطق فعلی `/server/services/steam-sync.js` و `/server/services/faceit.js` پشت آداپترهای استاندارد `providers/steam.js` و `providers/faceit.js` + فعال‌سازی **پشتیبانی رسمی از لیگ `ESEA`** از طریق فیلتر رقابت/سازمان‌دهنده در API فِیس‌ایت (`supportTier: 'via_partner'`). *تأیید: حفظ ۱۰۰٪ سازگاری مسیرهای قبلی `/api/sync/*` و گاردهای ضد-SSRF.*
- [ ] **اقدام ۶.۱.۳:** پیاده‌سازی زمان‌بند پس‌زمینهٔ کم‌مصرف (polling کنترل‌شده با rate-limit و backoff برای کاربران دارای Auto-Sync فعال) + اندپوینت اختیاری وب‌هوک `POST /api/sync/webhooks/faceit` محافظت‌شده با امضای `HMAC` (`FACEIT_WEBHOOK_SECRET` در `.env.example`). *تأیید: رد وب‌هوک با امضای نامعتبر (`401`) و صفر دانلود تکراری.*

##### گام ۶.۲ — آداپترهای آیندهٔ لیگ‌ها، UI بی‌کلیک و گیت فاز ۶ (`⬜ شروع‌نشده`)
*وابستگی: گام ۶.۱.*
- [ ] **اقدام ۶.۲.۱:** ثبت آداپترهای استاندارد `providers/renown.js`، `providers/gamersclub.js` و `providers/esportal.js` در `providers/registry.js` با برچسب صادقانهٔ `supportTier: 'partner_required' | 'manual_import'`، گارد ضد-SSRF آماده برای دامنه‌های رسمی و برچسب‌گذاری صحیح دموهای آپلودی این لیگ‌ها (صفر scraping شکننده!). *تأیید: تست واحد registry و پیام شفاف نبود کلید شریک.*
- [ ] **اقدام ۶.۲.۲:** ارتقای پنل تنظیمات (`/public/js/pages/settings/settings-tabs.js` — حفظ حالت جمع‌شونده/متصل‌شدهٔ فعلی) و نوار `/public/js/components/auto-sync-bar.js` برای نشان دادن انتقال بی‌کلیک مچ‌های `pending_imports` به Drive + فهرست وضعیت لیگ‌ها (`Steam`, `FACEIT`, `ESEA`, `Renown`, `Gamers Club`, `Esportal`). *تأیید: نمایش تمیز، بدون باکس اضافه و دوزبانه.*
- [ ] **اقدام ۶.۲.۳:** تکمیل کلیدهای `fa/en`، ارتقای `CACHE_NAME` در `/public/sw.js`، افزودن تست‌های قرارداد `ProviderAdapter` و HMAC به `smoke_contract_test.mjs` و عبور تمام ۵ گیت. *تأیید: تکمیل کامل فاز ۶.*

---

#### فاز اصلی ۷ (لایهٔ ۳): قابلیت‌های رشد، اشتراک‌گذاری و مشاهده‌پذیری ادمین (`⬜ شروع‌نشده`)

##### گام ۷.۱ — کارت‌های اشتراک‌گذاری JPEG، اسکاوتینگ حریف و تمرین هفتگی (`⬜ شروع‌نشده`)
*وابستگی: فاز ۲ و فاز ۵. مرجع فنی: بخش ۳ از [`V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md).*
- [ ] **اقدام ۷.۱.۱:** ساخت `/public/js/components/share-card-export.js` با استفاده از الگوی ثابت‌شدهٔ Canvas2D (`scale = 2`، حاشیهٔ تنگ `14px`، لود امن تصویر با CORS و فونت دوزبانه) برای دانلود یک‌کلیکی JPEG **کارت نتیجهٔ مسابقه** و **کارت خلاصهٔ فصل/۱۰ بازی** در `/matches` و `/dashboard` (و بازاستفادهٔ مشترک تمیز برای کلاب ۵v۵ با حفظ رنگ‌های `#B4F71E`/`#E52131`). *تأیید: خروجی JPEG تیز و تمام‌صفحه در دو زبان `fa/en`.*
- [ ] **اقدام ۷.۱.۲:** پیاده‌سازی ابزار **اسکاوتینگ حریف / ضد‌تاکتیک** کاملاً ایزوله: (۱) در فضای شخصی فقط بر اساس تاریخچهٔ دموهای `CS2 Data` خود کاربر (`>= 3` بازی مشترک/حریف تکراری)؛ (۲) در کلاب ۵v۵ بر اساس `sheets-store` (`allowPublicUser: false`). *تأیید: `null`-safe در `< 3` بازی و صفر نشت بین دو فضا.*
- [ ] **اقدام ۷.۱.۳:** پیاده‌سازی تولیدکنندهٔ **برنامهٔ تمرین هفتگی** بر اساس پرتکرارترین ۳ اشتباه راندی (`Mistake Finder`) + ضعیف‌ترین متریک ایم کالیبره‌شده با کارت تأیید برای افزودن یک‌جای تسک‌های ۷روزه به `To-Do List` داشبورد. *تأیید: اتصال واقعی به ذخیره/Undo فعلی `To-Do List`.*

##### گام ۷.۲ — مسیر شبح روی رادار، مشاهده‌پذیری ادمین و گیت فاز ۷ (`⬜ شروع‌نشده`)
*وابستگی: فاز ۳ و گام ۷.۱.*
- [ ] **اقدام ۷.۲.۱:** افزودن قابلیت **مقایسهٔ مسیر شبح (`Ghost Path Overlay`)** در `/public/radar-map.js` (بر پایهٔ `replay.bin.gz`): رسم مسیر بازیکن در یک راند برده به‌صورت خط نقطه‌چین کم‌رنگ هم‌زمان با راند باخته در همان مپ و ساید. *تأیید: عدم افت FPS و عملکرد روان کلید خاموش/روشن در HUD.*
- [ ] **اقدام ۷.۲.۲:** افزودن تب/کارت **«سلامت پایپ‌لاین و صف»** فقط داخل `/public/js/admin/admin-app.js` و روت محافظت‌شدهٔ ادمین (تعداد جاب‌های صف، میانگین زمان پارس، نرخ `demo_expired`، حجم میانگین `replay.bin.gz`، نرخ hit کش بن‌ها و وضعیت آداپترها — صفر نمایش در UI کاربران عادی!). *تأیید: رد HTTP `401/403` برای کاربران غیرادمین.*
- [ ] **اقدام ۷.۲.۳:** تکمیل کلیدهای `fa/en` در `i18n.js` و `server/locales/registry.js`، ثبت فایل‌های جدید در `CORE_ASSETS` فایل `/public/sw.js`، ارتقای `CACHE_NAME` و عبور تمام ۵ گیت. *تأیید: تکمیل کامل فاز ۷.*

---

#### فاز اصلی ۸ (لایهٔ ۴): ممیزی امنیتی `Red-Team` و تست نفوذ خودکار (`⬜ شروع‌نشده`)

##### گام ۸.۱ — اسکریپت تست نفوذ `security_redteam_test.mjs` و سخت‌سازی دفاعی (`⬜ شروع‌نشده`)
*وابستگی: فازهای ۵، ۶ و ۷. مرجع فنی: [`V5_SECURITY_REDTEAM_SPEC.md`](./docs/V5_SECURITY_REDTEAM_SPEC.md).*
- [ ] **اقدام ۸.۱.۱:** ساخت `/demo-extractor/tests/security_redteam_test.mjs` (آفلاین و ایمن) شامل تمام بخش‌های `RT-1..RT-8`: ماتریس `15+` payload دورزدن SSRF، تزریق پرامپت و ابزار جعلی AI، IDOR در کل روت‌ها، دست‌کاری AAD، بمب BZ2/GZ، اسکنر XSS/Zero-Secrets، Prototype Pollution و ممیزی redaction خطاها. *تأیید: اجرای مستقل اسکریپت و ثبت شفاف همهٔ یافته‌ها با شدت `Critical/High/Medium/Low`.*
- [ ] **اقدام ۸.۱.۲:** رفع تمام آسیب‌پذیری‌های کشف‌شده در SSRF، Prompt Injection، `public_user` → Club ACL، Prototype Pollution (`__proto__`/`constructor`) و `trust proxy` / `rate-limit.js`. *تأیید: صفر شکست در `RT-1`, `RT-2`, `RT-3`, `RT-5` و `RT-7`.*
- [ ] **اقدام ۸.۱.۳:** سخت‌سازی `/server/middleware/security-headers.js` (`Content-Security-Policy` بدون `unsafe-eval`، `frame-ancestors 'none'`، `Referrer-Policy`، `X-Content-Type-Options`) + بررسی `Origin`/`SameSite`/`HttpOnly`/`Secure` در درخواست‌های تغییردهندهٔ وضعیت. *تأیید: صفر خطای CSP در اجرای عادی برنامه و عبور تست هدرها.*

##### گام ۸.۲ — ممیزی vaultها، وابستگی‌ها و امضای امنیتی فاز ۸ (`⬜ شروع‌نشده`)
*وابستگی: گام ۸.۱.*
- [ ] **اقدام ۸.۲.۱:** ممیزی کامل `AES-256-GCM + AAD` در `/server/services/byok.js` و `/server/services/sync-vault.js` (تضمین `IV` یکتای ۱۲بایتی و رد cross-`uid` ciphertext) + اجرای اسکنر استاتیک ممنوعیت ذخیرهٔ کلید در `localStorage`/`sessionStorage` روی کل `/public/js/`. *تأیید: صفر تطابق مشکوک در کد مرورگر.*
- [ ] **اقدام ۸.۲.۲:** ممیزی کامل `/firestore.rules` (شامل هر مسیر جدید `pending_imports` یا vaultها)، اجرای `bun test firestore.rules.test.ts` و `npm audit --omit=dev` و ثبت نتیجهٔ هر ۴ وابستگی runtime. *تأیید: صفر ریسک `Critical`/`High` باز.*
- [ ] **اقدام ۸.۲.۳:** اجرای نهایی `node demo-extractor/tests/security_redteam_test.mjs --strict` همراه تمام ۵ گیت پروژه و ثبت گزارش رسمی ممیزی در بخش ۶. *تأیید: تکمیل کامل فاز ۸ (`0 Critical`, `0 High`).*

---

#### فاز اصلی ۹ (لایهٔ ۴): بازطراحی لندینگ، `/about`، `/privacy`، تصاویر جدید و سئوی حداکثری (`⬜ شروع‌نشده`)

##### گام ۹.۱ — تولید و بهینه‌سازی دارایی‌های بصری `v5-*.webp` (`⬜ شروع‌نشده`)
*وابستگی: فاز ۸ (یا پس از نهایی‌شدن UI فازهای ۲–۷ برای تطابق بصری). مرجع دقیق پرامپت‌ها، سایزها و مسیرها: بخش ۲ از [`V5_LANDING_SEO_AND_ASSETS_SPEC.md`](./docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md).*
- [ ] **اقدام ۹.۱.۱:** تولید و ذخیرهٔ ۴ تصویر اصلی محصول به فرمت `.webp` (`کیفیت 78–85`، بدون متن ناخوانا): `v5-hero-stage.webp` (`1280×800`, `<=105KB`)، `v5-rating-swing-preview.webp` (`1200×675`, `<=85KB`)، `v5-replay-64hz-preview.webp` (`1120×840`, `<=95KB`) و `v5-aim-hitbox-preview.webp` (`1040×780`, `<=80KB`) در `/public/assets/seo/`. *تأیید: تطابق ابعاد دقیق، نبود لوگوی کپی‌رایت‌شده و رعایت سقف حجم.*
- [ ] **اقدام ۹.۱.۲:** تولید و ذخیرهٔ ۳ تصویر مکمل در `/public/assets/seo/`: `v5-agentic-coach-preview.webp` (`1120×700`, `<=85KB`)، `v5-autosync-security-art.webp` (`720×720`, `<=55KB`) و `v5-about-architecture.webp` (`1200×675`, `<=80KB`). *تأیید: هماهنگی کامل پالت رنگی `#090d11` / `#c8f36b` / `#38bdf8`.*
- [ ] **اقدام ۹.۱.۳:** ساخت ۲ کارت اجتماعی `v5-og-en.webp` و `v5-og-fa.webp` (`1200×630`, `<=95KB`, چیدمان `LTR`/`RTL` با تایپوگرافی خوانای `Inter`/`Vazirmatn` روی پس‌زمینهٔ تولیدشده) + حذف هر مرجع شکسته به تصاویر قدیمی. *تأیید: مجموع حجم بالای تا دسکتاپ `<= 140 KB`.*

##### گام ۹.۲ — بازطراحی HTML/CSS و کپی سئومحور صفحات عمومی (`⬜ شروع‌نشده`)
*وابستگی: گام ۹.۱. مرجع دقیق کپی `EN`/`FA`: بخش‌های ۳ و ۴ از [`V5_LANDING_SEO_AND_ASSETS_SPEC.md`](./docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md).*
- [ ] **اقدام ۹.۲.۱:** بازطراحی `/public/landing.html` و `/public/css/landing.css` و به‌روزرسانی `/server/seo/landing-slots.js` با چیدمان `v5.0` (دکمهٔ ثانویهٔ پیش‌نمایش زنده به `/sample`، بخش‌های `Match Rating & Swing`، `Adaptive 64Hz Replay`، `Calibrated Aim & Hitbox`، `Agentic AI Coach`، `Auto-Sync & Security`، ویترین ایزولهٔ `5v5` و `FAQ` هم‌متن با JSON-LD). *تأیید: `loading="eager" fetchpriority="high"` فقط روی `v5-hero-stage.webp` و صفر `CLS`.*
- [ ] **اقدام ۹.۲.۲:** بازطراحی و به‌روزرسانی `/public/about.html`، `/public/privacy.html` و `/server/seo/legal-slots.js` با تصویر `v5-about-architecture.webp`، شفاف‌سازی `MatchMind Rating`، برچسب `ttd_confidence`، صف معلق رمزنگاری‌شدهٔ بی‌کلیک و معماری آمادهٔ `Docker`. *تأیید: رندر تمیز دوزبانه (`RTL`/`LTR`) و نبود نام‌های کلاب در بخش فردی.*
- [ ] **اقدام ۹.۲.۳:** افزودن ۳ صفحهٔ تخصصی سئوی جدید (`/cs2-2d-replay`, `/cs2-ai-coach`, `/cs2-aim-mechanics` و معادل‌های `/fa/*`) در `/server/seo/feature-slots.js`، `/server/seo/meta.js`، `/server/seo/schemas.js` (`WebApplication`, `SoftwareApplication`, `HowTo`, `FAQPage`, `BreadcrumbList`) و `/server/seo/sitemap.js` با `hreflang` متقابل. *تأیید: عبور تست SSR بدون هیچ `{{PLACEHOLDER}}` باقی‌مانده.*

##### گام ۹.۳ — ممیزی سئوی فنی، همگام‌سازی مستندات و بستن رسمی `v5.0` (`⬜ شروع‌نشده`)
*وابستگی: گام ۹.۲.*
- [ ] **اقدام ۹.۳.۱:** ممیزی کامل سئوی فنی (`robots.txt`, `sitemap.xml`, `canonical`, `hreflang`, صفر فارسی در متن `en`, صفر واژهٔ «لابی» در متن فارسی شخصی، صفر نشت نام تیم‌های کلاب ۵v۵) + بررسی بودجهٔ `LCP < 2.0s` / `CLS = 0` + همگام‌سازی نهایی `/docs/PROJECT_MAP.md`، `/docs/CODING_CONVENTIONS.md`، `/docs/DOCS_INDEX.md` و `/AGENTS.md`. *تأیید: عبور ۱۰۰٪ ممیزی سئو و مستندات.*
- [ ] **اقدام ۹.۳.۲:** اجرای کامل تمام گیت‌های رگرسیون نهایی (`npm run i18n:check`, `npm run build`, `npm run lint`, `smoke_contract_test.mjs --strict`, `security_redteam_test.mjs --strict`, `calibration_audit_test.mjs`, `bun test firestore.rules.test.ts`) + ثبت جدول مقایسهٔ نهایی `v4.0 → v5.0` در بخش ۶ و بستن رسمی **`v5.0` (`۵۹ / ۵۹ ✅`)**. *تأیید: تیک‌خوردن تمام ۵۹ اقدام عملی با `0 failed`.*

---

## ۵. قرارداد یادآور اقدام عملی بعدی

> **وضعیت فعلی:** **`۰ / ۵۹` اقدام عملی انجام‌شده — فازهای `۰` تا `۹` همگی در وضعیت `⬜ شروع‌نشده` (`۰ / ۲۰` گام)**  
> **اقدام عملی بعدی:** **`اقدام ۰.۱.۱`** — اجرای گیت‌های مبنا و ثبت دقیق آمار و حجم دموهای `Dust2`/`Inferno` پیش از شروع کالیبراسیون `v5.0`. *(منتظر دستور صریح کاربر برای شروع کدنویسی!)*  
> **تصمیم کلیدی پیش از گام `۶.۱`:** تأیید پیش‌فرض **گزینهٔ A** (صف معلق رمزنگاری‌شده با `TTL 7 روز` و صفر ذخیرهٔ Refresh Token گوگل درایو) یا درخواست صریح گزینهٔ B (`opt-in`).  
> **مستندات پیش‌نیاز:** پیش از شروع هر فاز، سند مکمل متناظر (`V5_*.md`) در `/docs/` را باز کنید.

---

## ۶. لاگ اجرا و تغییرات (Execution & Changelog)

*پس از اتمام هر اقدام عملی، یک ردیف دقیق شامل تاریخ، فایل‌های تغییریافته/اضافه‌شده، خلاصهٔ تغییر، نتیجهٔ تست‌ها و نام اقدام عملی بعدی اینجا ثبت می‌شود:*

- **۲۴ دسامبر ۲۰۲۶ — بایگانی رسمی `v4.0` و تدوین نقشهٔ راه جامع **`MatchMind CS2 v5.0`** (`۰ / ۵۹` — صرفاً برنامه‌ریزی، صفر تغییر کد):**
  - **فایل‌های بایگانی‌شده در `/docs/archive/` (با بنر استاندارد تاریخی):**
    - `/STATUS.md` (`v4.0` — `۵۶ / ۵۶ ✅`) ← `/docs/archive/STATUS_V4.md`
    - `/docs/V4_ANALYTICS_AND_REPLAY_SPEC.md` ← `/docs/archive/V4_ANALYTICS_AND_REPLAY_SPEC.md` (نسخهٔ قبلی از `/docs/` پاک شد)
    - `/docs/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md` ← `/docs/archive/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md` (نسخهٔ قبلی از `/docs/` پاک شد)
  - **اسناد جدید تدوین‌شده برای `v5.0`:**
    - `/STATUS.md` (همین فایل — **`۱۰` فاز، `۲۰` گام، `۵۹` اقدام عملی** خردشده و قابل‌اجرا توسط AI)
    - `/docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md` (فازهای ۱ تا ۴: کالیبراسیون بدون `spotted_by`، `MatchMind Rating` + `Swing`، ریپلی تطبیقی `64Hz` با `replay.bin.gz` و مقیاس‌پذیری خودمیزبان `5` ← `100,000` کاربر)
    - `/docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md` (فازهای ۵ تا ۷: مربی هوشمند عاملی `Coach Action Engine`، همگام‌سازی بی‌کلیک گزینهٔ A/B + `ProviderAdapter` شامل `ESEA`، کارت‌های JPEG، اسکاوتینگ، تمرین هفتگی، Ghost Path و Observability ادمین)
    - `/docs/V5_SECURITY_REDTEAM_SPEC.md` (فاز ۸: ماتریس ۶گانهٔ حمله و اسکریپت تست نفوذ خودکار `RT-1..RT-8`)
    - `/docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md` (فاز ۹: جایگاه دقیق، ابعاد، سقف حجم، `alt` و پرامپت کامل تولید ۹ دارایی بصری `v5-*.webp` + متن نهایی سئومحور فارسی/انگلیسی لندینگ، `/about`، `/privacy` و ۳ صفحهٔ تخصصی سئو)
  - **آخرین وضعیت تأییدشدهٔ کد پیش از آغاز `v5.0` (شامل ارتقاهای کلاب ۵v۵ پس از `v4.0`):**
    - سرویس‌ورکر فعال: **`cs2-lobby-pwa-v89`** (نرمال‌سازی `Empirical Bayes` جدول/مدال‌ها، هدر فریز جدول، خروجی JPEG تمام‌صفحه همراه آواتار/مدال طلا، نوار حرارتی قرمز/سبز فسفری `H2H` و تیک مستقل پول مپ `BO3`/`BO5`).
    - `npm run i18n:check`: **PASSED** (`fa=2790, en=2790` کلاینت در `47` namespace، سرور `fa=157, en=157`).
    - `compile_applet` / `lint_applet`: **PASSED** (`113` فایل JS + `eslint firestore.rules`).
    - `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`146 passed, 0 failed`).
    - `bun test firestore.rules.test.ts`: **PASSED** (`10 pass, 0 fail, 90 expect()`).
  - **اقدام عملی بعدی: اقدام ۰.۱.۱** *(پس از تأیید کاربر برای شروع اجرا)*
