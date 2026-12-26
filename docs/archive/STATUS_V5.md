> 📦 **سند تاریخی / بایگانی‌شده (Archived — v5.0):** این فایل کپی منجمد‌شده از وضعیت نهایی نقشهٔ راه `v5.0` (`۵۹ / ۵۹ ✅`) است. مرجع فعال همچنان [`/STATUS.md`](../../STATUS.md) است.

# نقشهٔ راه جامع توسعهٔ نسل پنجم **`MatchMind CS2`** (`v5.0`)

> **تاریخ تدوین:** ۲۴ دسامبر ۲۰۲۶  
> **پایهٔ معماری:** نسخهٔ تکمیل‌شدهٔ `v4.0` ([`docs/archive/STATUS_V4.md`](./docs/archive/STATUS_V4.md) — `۵۶ / ۵۶ ✅`) + ارتقاهای بعدی کلاب ۵v۵ (`Empirical Bayes` نرمال‌سازی منصفانهٔ جدول/مدال‌ها، هدر چسبان جدول، خروجی JPEG تمام‌صفحه همراه آواتار/مدال طلا، نوار حرارتی مقایسهٔ رو در رو و تفکیک مستقل پول مپ `BO3`/`BO5` — سرویس‌ورکر **`cs2-lobby-pwa-v89`**)  
> **فاز فعلی پروژه:** ✅ **تمام `۱۰` فاز و `۲۰` گام اصلی `v5.0` تکمیل شدند (`۲۰ / ۲۰` گام ✅)** · پیشرفت کل: **`۵۹ / ۵۹ ✅` (`۱۰۰٪`)**  
> **وضعیت اجرایی:** 🎉 **`اقدام ۹.۳.۲`، `گام ۹.۳`، `فاز ۹` و کل نقشهٔ راه `MatchMind CS2 v5.0` رسماً بسته شدند (`۵۹ / ۵۹ ✅`)** — تمام گیت‌های نهایی رگرسیون، ممیزی نفوذ `Red-Team` (`35/35`, `0 Findings`), کالیبراسیون `TTD` (`MAE 0.3 ms`, `0% FP`), اسکیمای دوزمانه (`11/11`), `i18n` (`3,070` کلاینت / `198` سرور), `Firestore Rules` (`11/11`), `bun audit --prod` (`0` آسیب‌پذیری), سئوی `20` صفحهٔ SSR و `compile`/`lint` با `0` شکست عبور کردند · سرویس‌ورکر نهایی: **`cs2-lobby-pwa-v111`**.  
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
| **فاز ۰** | مبنا، اسکیماهای اختیاری و فیکسچرهای `v5.0` | ✅ **تکمیل شده** | ۱ / ۱ | ۳ / ۳ | ثبت خط مبنای `v4.0+SW v89`، توسعهٔ `backward-compatible` اسکیماها و آماده کردن فیکسچر تست |
| **فاز ۱** | **لایهٔ ۱:** کالیبراسیون دقیق بدون `spotted_by` | ✅ **تکمیل شده** | ۲ / ۲ | ۶ / ۶ | ساخت Golden Set، فیلتر اسموک/ارتفاع در نبود `spotted_by`، برچسب اطمینان `TTD` و بازکالیبراسیون `aim_rating` |
| **فاز ۲** | **لایهٔ ۱:** ریتینگ تک‌عددی (`MatchMind Rating`) و `Swing` | ✅ **تکمیل شده** | ۲ / ۲ | ۶ / ۶ | محاسبهٔ شفاف ریتینگ `1.00`-محور، جدول `Win-Prob`، نمودار `Swing` و پرش مستقیم به ریپلی راند |
| **فاز ۳** | **لایهٔ ۲:** ریپلی تطبیقی `64Hz` و فایل `replay.bin.gz` | ✅ **تکمیل شده** | ۲ / ۲ | ۶ / ۶ | دقت `64Hz` در درگیری‌ها + نرخ کم در لحظات آرام، کدک باینری `MMR1`، کوچک‌کردن `deep.json` و سازگاری عقب‌رو |
| **فاز ۴** | **لایهٔ ۲:** آمادگی مقیاس‌پذیری و استقرار خودمیزبان | ✅ **تکمیل شده** | ۲ / ۲ | ۶ / ۶ | رابط صف `Memory/Redis`، `lbzip2` بومی ایمن، قرارداد `match_hash dedupe`، `Dockerfile`/`compose` و راهنما |
| **فاز ۵** | **لایهٔ ۳:** مربی هوشمند عاملی (`Coach Action Engine`) | ✅ **تکمیل شده** | ۲ / ۲ | ۶ / ۶ | لیست سفید Function Calling برای پرش رادار، رسم استراتژی و ساخت هدف/To-Do با تأیید صریح کاربر |
| **فاز ۶** | **لایهٔ ۳:** همگام‌سازی بی‌کلیک و `ProviderAdapter` لیگ‌ها | ✅ **تکمیل شده** | ۲ / ۲ | ۶ / ۶ | صف معلق رمزنگاری‌شده/بی‌کلیک، پشتیبانی `ESEA` از `FACEIT` و ثبت استاندارد `Renown`/`Gamers Club`/`Esportal` |
| **فاز ۷** | **لایهٔ ۳:** کارت‌های JPEG، اسکاوتینگ، تمرین، Ghost Path و Observability | ✅ **تکمیل شده** | ۲ / ۲ | ۶ / ۶ | خروجی JPEG یک‌کلیکی مسابقه/فصل، اسکاوتینگ حریف، برنامهٔ تمرین هفتگی، مسیر شبح و پنل مانیتورینگ ادمین |
| **فاز ۸** | **لایهٔ ۴:** ممیزی امنیتی `Red-Team` و تست نفوذ خودکار | ✅ **تکمیل شده** | ۲ / ۲ | ۶ / ۶ | تست خودکار `RT-1..RT-8` (Prompt Injection، SSRF، IDOR، بمب، XSS، CSP) و بستن همهٔ موارد `Critical/High` |
| **فاز ۹** | **لایهٔ ۴:** بازطراحی لندینگ، `/about`، `/privacy`، تصاویر و سئو | ✅ **تکمیل شده** | ۳ / ۳ | ۸ / ۸ | تولید ۹ دارایی بصری `v5-*.webp`، بازطراحی صفحات عمومی با کپی سئومحور FA/EN و گیت نهایی `v5.0` |
| **مجموع** | **کل برنامهٔ بلوغ جهانی `MatchMind CS2 v5.0`** | ✅ **تکمیل شده** | **۲۰ / ۲۰** | **۵۹ / ۵۹** | تبدیل پلتفرم به محصول آمادهٔ انتشار عمومی، سبک، امن و یکپارچه |

---

### سطح ۲ و ۳: تفکیک کامل گام‌های اصلی و اقدامات عملی

*(قانون طلایی: در هر نوبت کاری فقط روی **۱ اقدام عملی** تمرکز کنید؛ پس از پاس کردن گیت‌های تست، چک‌باکس آن را `[x]` بزنید و خروجی را در بخش ۶ ثبت کنید.)*

---

#### فاز اصلی ۰: خط مبنا، اسکیماهای اختیاری و محیط تست `v5.0` (`✅ تکمیل شده`)

##### گام ۰.۱ — ثبت خط مبنا و آماده‌سازی اسکیماهای سازگار با گذشته (`✅ تکمیل شده`)
*وابستگی: ندارد. مرجع فنی: بخش‌های ۱ تا ۳ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [x] **اقدام ۰.۱.۱:** اجرای بررسی‌های مبنا (`npm run i18n:check`, `npm run build`, `npm run lint`, `node demo-extractor/tests/smoke_contract_test.mjs --strict`, `bun test firestore.rules.test.ts`) و ثبت خروجی دقیق و حجم فایل‌های خروجی `Dust2`/`Inferno` در بخش ۶ به‌عنوان خط پایهٔ رسمی `v5.0`. *تأیید: سبز بودن ۱۰۰٪ همهٔ ۵ گیت.*
- [x] **اقدام ۰.۱.۲:** افزودن فیلدهای اختیاری و `null`-safe به `/demo-extractor/Schema for AI/cs2-ai-overview.schema.json` و `cs2-ai-deep.schema.json` برای `time_to_first_shot_ms`، `ttd_confidence`، `ttd_source_breakdown`، `match_rating`، `round_swing` و `replay_asset`. *تأیید: اعتبارسنجی موفق روی فیکسچرهای قبلی `mirage`/`inferno`/`v4_mechanics`.*
- [x] **اقدام ۰.۱.۳:** ساخت چک‌لیست/فایل تست واحد پایه در `/demo-extractor/tests/v5_schema_contract_test.mjs` جهت راستی‌آزمایی هم‌زمان بازی‌های قدیمی (`v4.0`) و ساختار جدید (`v5.0`). *تأیید: عبور ۱۰۰٪ تست‌ها با صفر شکست.*

---

#### فاز اصلی ۱ (لایهٔ ۱): کالیبراسیون دقیق داده در نبود `spotted_by` (`✅ تکمیل شده`)

##### گام ۱.۱ — Golden Set، فیلتر انسداد و بازکالیبراسیون `TTD` و `aim_rating` (`✅ تکمیل شده`)
*وابستگی: فاز ۰. مرجع فنی: بخش ۱ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [x] **اقدام ۱.۱.۱:** ساخت فیکسچر طلایی `/demo-extractor/tests/fixtures/ttd_golden_duels.json` (`>= 30` دوئل مستند از `Dust2` و `Inferno` شامل باز، پشت اسموک، وال‌بنگ، فلش و چندطبقه) و اسکریپت ممیزی `/demo-extractor/tests/calibration_audit_test.mjs` برای اندازه‌گیری `MAE` خط مبنا. *تأیید: ثبت عدد خط پایهٔ `MAE` و `TTD` پیش از اصلاح.*
- [x] **اقدام ۱.۱.۲:** پیاده‌سازی لایهٔ تشخیص انسداد در نبود `spotted_by` داخل `/demo-extractor/node_pipeline.mjs`: رد خط دید از درون اسموک فعال (`radius ≈ 144`)، رد حالت کورشدن `>= 1.2s`، فیلتر اختلاف طبقهٔ `|Δz| > 130` برای مپ‌های چندطبقه (`Nuke`/`Vertigo`/`Train`)، مخروط زاویهٔ دقیق‌تر (`±18°`/`±12°` در `3` تیک پیوسته) و استخراج `time_to_first_shot_ms`. *تأیید: کاهش حداقل `50%` خطای `MAE` در `calibration_audit_test.mjs`.*
- [x] **اقدام ۱.۱.۳:** پیاده‌سازی برچسب صداقت `ttd_confidence` (`high`/`medium`/`low`/`unavailable`) و `ttd_source_breakdown` + بازنرمال‌سازی وزن‌های `computePlayerAimRating` (وقتی `TTD` برابر `null` است بدون جایگزینی با `0`) و اجرای مجدد روی دموهای خام `Dust2.dem.bz2` و `Inferno.dem.bz2`. *تأیید: ثبت توزیع واقعی `TTD` و `aim_rating` با `0` خطای اسکیما.*

##### گام ۱.۲ — نمایش صادقانهٔ اطمینان داده در UI، مربی AI و گیت فاز ۱ (`✅ تکمیل شده`)
*وابستگی: گام ۱.۱.*
- [x] **اقدام ۱.۲.۱:** نمایش برچسب/تولتیپ دوزبانهٔ سطح اطمینان `TTD` (`بالا / متوسط / کم / ناموجود`) و شاخص `time_to_first_shot_ms` در `/public/js/pages/matches/matches-views.js` و `/public/js/pages/coach.js` (و خواندن ایمن در `demo-insights/normalizers.js`). *تأیید: رندر تمیز روی دموهای جدید و قدیمی (`legacy`).*
- [x] **اقدام ۱.۲.۲:** تزریق `ttd_confidence` به کانتکست مربی `solo_pro` در `/server/services/ai-context/chat-context.js` تا اگر اطمینان `low` یا `unavailable` بود، مربی هرگز ادعای قطعی دربارهٔ سرعت واکنش نکند. *تأیید: صفر نشت کلاب ۵v۵ و عبور تست ضدتوهم.*
- [x] **اقدام ۱.۲.۳:** تکمیل کلیدهای `fa/en` در `/public/i18n/i18n.js` و `/server/locales/registry.js`، ارتقای `CACHE_NAME` در `/public/sw.js` و عبور کامل گیت‌های تأیید + `calibration_audit_test.mjs`. *تأیید: تکمیل کامل فاز ۱ بدون رگرسیون.*

---

#### فاز اصلی ۲ (لایهٔ ۱): ریتینگ تک‌عددی (`MatchMind Rating`) و نمودار `Swing / Win-Prob` (`✅ تکمیل شده`)

##### گام ۲.۱ — موتور `Win-Probability`، محاسبهٔ `Round Swing` و `MatchMind Rating` (`✅ تکمیل شده`)
*وابستگی: فاز ۱. مرجع فنی: بخش ۲ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [x] **اقدام ۲.۱.۱:** ساخت ماژول قطعی و بدون وابستگی `/demo-extractor/win_prob_table.mjs` شامل ماتریس احتمال برد `(aliveCT: 0..5, aliveT: 0..5, bombPlanted: 0|1)` + تعدیل ملایم اقتصادی (`±8%`) و توابع تست‌پذیر محاسبهٔ `ΔP` از دید تیم عمل‌کننده. *تأیید: تست واحد محدودهٔ `[0..100]`، تقارن `5v5`/`1v1` و جهش واقعی پس از پلنت بمب.*
- [x] **اقدام ۲.۱.۲:** پیاده‌سازی محاسبهٔ `round_swing[]`، انتساب سهم به قاتل/اسیستر/بمب‌کار/دیفیوزکننده، و فرمول ۵ستونی `match_rating` (مرکزی `1.00`: `impact`, `damage`, `kast_survival`, `kills`, `support` با بازنرمال‌سازی `null`-safe) داخل `/demo-extractor/node_pipeline.mjs`. *تأیید: صحت اعداد و صفر خطای اسکیما روی `Dust2`/`Inferno` خام.*
- [x] **اقدام ۲.۱.۳:** تجمیع ایمن چندمسابقه‌ای `match_rating` و `swing_avg` در `/server/services/demo-insights/normalizers.js` و `recaps.js` (و re-export در barrel `demo-insights.js`) با حفظ `null` برای دموهای قدیمی. *تأیید: تست واحد روی ترکیب دموهای قدیمی و جدید.*

##### گام ۲.۲ — نمودار `Swing / Win-Prob`، نمایش در UI و گیت فاز ۲ (`✅ تکمیل شده`)
*وابستگی: گام ۲.۱.*
- [x] **اقدام ۲.۲.۱:** ساخت کامپوننت SVG تعاملی `/public/js/components/swing-chart.js` شامل نمودار میله‌ای دوجهتهٔ `Round Swing` (`#c8f36b` / `#ff6269`)، منحنی تغییر احتمال برد درون راند (`0%..100%`)، تولتیپ دقیق و کلیک روی هر راند. *تأیید: رندر روان `RTL/LTR` و لمس موبایل بدون کتابخانهٔ خارجی.*
- [x] **اقدام ۲.۲.۲:** نصب کارت بزرگ `MatchMind Rating` (همراه ۵ ستون + مقایسهٔ `CT/T`) و `swing-chart.js` در `/public/js/pages/matches/matches-views.js` + اتصال کلیک روی هر راند به پرش مستقیم **پخش ۲بعدی همان راند** + افزودن `Match Rating` به سوئیچ نمودار روند `/public/js/components/trend-chart.js` در داشبورد و `/coach`. *تأیید: پرش فوری و دقیق به راند انتخاب‌شده.*
- [x] **اقدام ۲.۲.۳:** تکمیل کلیدهای `fa/en` در `i18n.js` و `server/locales/registry.js`، ثبت `/js/components/swing-chart.js` در `CORE_ASSETS` فایل `/public/sw.js`، ارتقای `CACHE_NAME` و عبور تمام ۵ گیت تأیید. *تأیید: تکمیل کامل فاز ۲.*

---

#### فاز اصلی ۳ (لایهٔ ۲): ریپلی تطبیقی ۶۴ تیک و قالب فشردهٔ `replay.bin.gz` (`✅ تکمیل شده`)

##### گام ۳.۱ — نمونه‌بردار تطبیقی `64Hz` و انکودر باینری `MMR1` (`replay.bin.gz`) (`✅ تکمیل شده`)
*وابستگی: فاز ۲. مرجع فنی: بخش ۳ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [x] **اقدام ۳.۱.۱:** پیاده‌سازی نمونه‌بردار تطبیقی `64Hz` داخل `/demo-extractor/node_pipeline.mjs`: `64Hz` (`1` تیک) در درگیری داغ (`±1.0s` پیرامون شلیک نزدیک/آسیب/کیل/بمب/فلش)، `16–32Hz` برای پرواز نارنجک، `8Hz` در روتیشن آرام و `2Hz` در فریز/پایان راند. *تأیید: ثبت گزارش نسبت فریم‌های `64Hz` به `8Hz` روی `Dust2` خام (و فیکسچرهای مرجع).*
- [x] **اقدام ۳.۱.۲:** ساخت ماژول انکودر/دیکدر `/demo-extractor/replay_codec.mjs` با فرمت باینری **`MMR1`** (هدر ۳۲ بایتی، `metadata` فشرده، `delta_tick` و `zigzag varint` روی `dx_q/dy_q/dz_q/yaw/pitch` و بیت‌مسک تغییرات وضعیت) + فشرده‌سازی `gzip` خروجی به **`replay.bin.gz`** و سبک‌سازی `deep.json` (هدف `< 1.5 MB`). *تأیید: تست رفت‌وبرگشت بی‌خطا (`encode -> gzip -> gunzip -> decode`) با دقت مختصات `<= 0.25 unit`.*
- [x] **اقدام ۳.۱.۳:** ارتقای `/server/services/demo-pipeline/`، `/public/js/pages/upload.js` و `/public/js/core/drive/drive-fs.js` برای آپلود و بازیابی اختیاری `replay.bin.gz` در پوشهٔ `CS2 Data/matches/<id>/` همراه برچسب `replay_asset` در `matches-index.json` و گارد سقف حجم. *تأیید: آپلود و بازخوانی سالم بدون شکستن دموهای قدیمی `v4.0`.*

##### گام ۳.۲ — دیکدر کلاینت در `radar-map.js`، HUD `64Hz` و بنچمارک واقعی (`✅ تکمیل شده`)
*وابستگی: گام ۳.۱.*
- [x] **اقدام ۳.۲.۱:** پیاده‌سازی دیکدر بومی `MMR1` با `DecompressionStream('gzip')` (و fallback شفاف در نبود پشتیبانی) داخل `/public/radar-map.js` با سازگاری ۱۰۰٪ عقب‌رو برای خواندن `snapshots_by_player` از دموهای `v4.0` + کش محدود `LRU` (حداکثر `2` مچ در RAM). *تأیید: تست VM برای هر دو حالت `MMR1` و legacy `deep.json`.*
- [x] **اقدام ۳.۲.۲:** افزودن نشانگر ظریف **`64Hz`** در نوار پخش رادار هنگام عبور تایم‌لاین از بخش‌های درگیری داغ + نمایش خط کوچک احتمال برد راند (از فاز ۲) کنار اسلایدر زمان. *تأیید: حرکت پیوسته و روان روی دسکتاپ و موبایل.*
- [x] **اقدام ۳.۲.۳:** بنچمارک واقعی حجم و زمان پارس روی `Dust2.dem.bz2` و `Inferno.dem.bz2` (مقایسهٔ حجم `deep.json` قبلی `4.9–6.3 MB` با `deep.json + replay.bin.gz` جدید)، تکمیل `i18n` و `sw.js` و عبور تمام ۵ گیت. *تأیید: تکمیل کامل فاز ۳.*

---

#### فاز اصلی ۴ (لایهٔ ۲): آمادگی مقیاس‌پذیری و استقرار خودمیزبان (`5` → `100,000` کاربر) (`✅ تکمیل شده`)

##### گام ۴.۱ — رابط صف `Memory/Redis`، بازگشایی بومی `lbzip2` و `Health/Dedupe` (`✅ تکمیل شده`)
*وابستگی: فاز ۳. مرجع فنی: بخش ۴ از [`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./docs/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md).*
- [x] **اقدام ۴.۱.۱:** ساخت `/server/services/queue-adapter.js` با رابط واحد (`enqueue`, `cancel`, `getStatus`, `getStats`) + انتقال صف درون‌حافظه‌ای `demo-queue.js` به `MemoryQueueAdapter` و اسکلت آمادهٔ `RedisQueueAdapter` فعال با `QUEUE_DRIVER=redis` (صفر نیاز به Redis در توسعهٔ محلی) + پشتیبانی `APP_ROLE=all|web|worker`. *تأیید: حفظ کامل رفتار فعلی در حالت `memory` و عبور تست‌های صف.*
- [x] **اقدام ۴.۱.۲:** ساخت `/server/services/demo-pipeline/decompress.js` برای تشخیص خودکار `lbzip2`/`bzip2` بومی با `spawn(..., { shell: false })` همراه سقف دقیق بایت ضدبمب (`anti-BZ2-bomb`) و بازگشت خودکار به `unbzip2-stream` در صورت نصب‌نبودن ابزار بومی. *تأیید: تست واقعی ضدبمب و مقایسهٔ سرعت بازگشایی `.dem.bz2`.*
- [x] **اقدام ۴.۱.۳:** افزودن اندپوینت سلامت واقعی `GET /api/health` (بدون افشای راز) + پیاده‌سازی قرارداد `match_hash` deduplication ناشناس (`sha256` امضای دمو با TTL `24h` بدون دادهٔ شخصی کاربر) جهت جلوگیری از پارس تکراری یک مسابقهٔ ۱۰نفره. *تأیید: عبور تست واحد `dedupe` و ایزوله‌بودن دادهٔ کاربران.*

##### گام ۴.۲ — پکیج کانتینری `Docker` و راهنمای استقرار روی سرور شخصی (`✅ تکمیل شده`)
*وابستگی: گام ۴.۱.*
- [x] **اقدام ۴.۲.۱:** ایجاد `/deploy/Dockerfile` چندمرحله‌ای (شامل `lbzip2`، کاربر غیر-root و `HEALTHCHECK`)، `/deploy/docker-compose.yml` (سرویس‌های `app`, `worker`, `redis` با profile اختیاری و `caddy` برای HTTPS خودکار) و `/deploy/Caddyfile`. *تأیید: اعتبارسنجی سینتکس و نبود هرگونه راز hardcoded.*
- [x] **اقدام ۴.۲.۲:** به‌روزرسانی `/.env.example` با متغیرهای اختیاری خودمیزبان (`QUEUE_DRIVER`, `REDIS_URL`, `APP_ROLE`, `DEDUPE_CACHE_TTL_SEC`, `ALLOW_NATIVE_BZIP2`) بدون دست‌کاری تنظیمات فعلی محیط AI Studio. *تأیید: صفر کلید حساس واقعی در `.env.example`.*
- [x] **اقدام ۴.۲.۳:** نگارش راهنمای گام‌به‌گام `/docs/guides/SELF_HOSTING_GUIDE.md` (خرید VPS، سایزبندی ۵/۱۰k/۱۰۰k کاربر، تنظیم دامنه/HTTPS، بکاپ، مانیتورینگ و آپدیت بدون قطعی) و عبور کامل گیت‌های تأیید. *تأیید: تکمیل کامل فاز ۴.*

---

#### فاز اصلی ۵ (لایهٔ ۳): مربی هوشمند عاملی (`Coach Action Engine`) (`✅ تکمیل شده`)

##### گام ۵.۱ — رجیستری ابزارهای Allowlistشده و اتصال Function Calling در سرور (`✅ تکمیل شده`)
*وابستگی: فاز ۳ (و آماده بودن فاز ۲). مرجع فنی: بخش ۱ از [`V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md).*
- [x] **اقدام ۵.۱.۱:** ساخت `/server/services/ai-tools/registry.js` شامل تعریف اسکیما و اعتبارسنج سخت‌گیرانه برای ۶ ابزار مجاز (`open_radar_replay`, `highlight_mistake_evidence`, `draw_strat_diagram`, `propose_goal`, `propose_practice_todos`, `compare_two_matches`) و رد قطعی هر ابزار/فیلد ناشناخته. *تأیید: تست واحد رد ابزارهای جعلی و مختصات خارج از `[0..1024]`.*
- [x] **اقدام ۵.۱.۲:** اتصال `ALLOWLISTED_COACH_TOOLS` به `/server/services/gemini.js` و `/server/routes/ai.routes.js` همراه سقف `<= 3` فراخوانی در هر پیام، عبور کامل از `quota.js`/BYOK و بازگرداندن آرایهٔ ساختاریافتهٔ `proposedActions[]` (حالت `proposal` پیش‌فرض بدون نوشتن خودکار در دیتابیس/Drive). *تأیید: صفر نوشتن بدون تأیید کاربر.*
- [x] **اقدام ۵.۱.۳:** پیاده‌سازی گارد اعتبارسنجی مالکیت `matchId`/`roundNumber` و ایزوله‌سازی کامل بین `solo_pro` (فقط `CS2 Data/strats.json`) و `کلاب ۵v۵` (`isLobbyMember` و `allowPublicUser: false`) همراه تست ضدنشت اسامی کلاب. *تأیید: صفر دسترسی کاربر عمومی به کلاب ۵v۵.*

##### گام ۵.۲ — کارت‌های اکشن تعاملی، پیش‌نمایش روی تخته تاکتیک و گیت فاز ۵ (`✅ تکمیل شده`)
*وابستگی: گام ۵.۱.*
- [x] **اقدام ۵.۲.۱:** رندر کارت‌های اکشن خواندنی/ناوبری داخل `/public/js/components/chat-widget.js` و `/public/js/pages/coach.js`: کلیک روی `open_radar_replay` (باز کردن مستقیم رادار روی راند و ثانیه)، `highlight_mistake_evidence` و `compare_two_matches` با پاک‌سازی کامل XSS (`esc()`). *تأیید: پرش واقعی روی رادار از دل پیام مربی.*
- [x] **اقدام ۵.۲.۲:** اتصال ابزار `draw_strat_diagram` به پیش‌نمایش زنده در `/public/js/components/strat-board.js` (دکمهٔ «ذخیره در استراتژی‌ها») و کارت‌های تأیید `Human-in-the-Loop` برای `propose_goal` (ذخیره در `/users/{uid}/goals`) و `propose_practice_todos` (افزودن به `To-Do List` داشبورد). *تأیید: صفر ثبت داده قبل از کلیک صریح کاربر.*
- [x] **اقدام ۵.۲.۳:** تکمیل کلیدهای `fa/en` در `i18n.js` و `server/locales/registry.js`، ارتقای `CACHE_NAME` در `/public/sw.js`، افزودن تست‌های قراردادی ابزارهای AI به `smoke_contract_test.mjs` و عبور تمام ۵ گیت. *تأیید: تکمیل کامل فاز ۵.*

---

#### فاز اصلی ۶ (لایهٔ ۳): همگام‌سازی خودکار بی‌کلیک و `ProviderAdapter` لیگ‌ها (`✅ تکمیل شده`)

##### گام ۶.۱ — همگام‌سازی بی‌کلیک امن و آداپترهای `Steam` / `FACEIT` / `ESEA` (`✅ تکمیل شده`)
*وابستگی: فاز ۴ (زیرساخت صف). مرجع فنی: بخش ۲ از [`V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md).*
- [x] **اقدام ۶.۱.۱:** تأیید نهایی گزینهٔ معماری ذخیرهٔ موقت (**گزینهٔ A پیش‌فرض:** صف معلق رمزنگاری‌شده `pending_imports` با `TTL 7 روز` و انتقال بی‌کلیک به `CS2 Data` هنگام باز کردن برنامه بدون ذخیرهٔ Refresh Token گوگل؛ در برابر گزینهٔ B opt-in) + ایجاد قرارداد `/server/services/providers/contract.js` و تست قوانین `firestore.rules` در صورت نیاز به مسیر `pending_imports`. *تأیید: عبور `bun test firestore.rules.test.ts` و صفر نگهداری توکن Drive در سرور.*
- [x] **اقدام ۶.۱.۲:** انتقال منطق فعلی `/server/services/steam-sync.js` و `/server/services/faceit.js` پشت آداپترهای استاندارد `providers/steam.js` و `providers/faceit.js` + فعال‌سازی **پشتیبانی رسمی از لیگ `ESEA`** از طریق فیلتر رقابت/سازمان‌دهنده در API فِیس‌ایت (`supportTier: 'via_partner'`). *تأیید: حفظ ۱۰۰٪ سازگاری مسیرهای قبلی `/api/sync/*` و گاردهای ضد-SSRF.*
- [x] **اقدام ۶.۱.۳:** پیاده‌سازی زمان‌بند پس‌زمینهٔ کم‌مصرف (polling کنترل‌شده با rate-limit و backoff برای کاربران دارای Auto-Sync فعال) + اندپوینت اختیاری وب‌هوک `POST /api/sync/webhooks/faceit` محافظت‌شده با امضای `HMAC` (`FACEIT_WEBHOOK_SECRET` در `.env.example`). *تأیید: رد وب‌هوک با امضای نامعتبر (`401`) و صفر دانلود تکراری.*

##### گام ۶.۲ — آداپترهای آیندهٔ لیگ‌ها، UI بی‌کلیک و گیت فاز ۶ (`✅ تکمیل شده`)
*وابستگی: گام ۶.۱.*
- [x] **اقدام ۶.۲.۱:** ثبت آداپترهای استاندارد `providers/renown.js`، `providers/gamersclub.js` و `providers/esportal.js` در `providers/registry.js` با برچسب صادقانهٔ `supportTier: 'partner_required' | 'manual_import'`، گارد ضد-SSRF آماده برای دامنه‌های رسمی و برچسب‌گذاری صحیح دموهای آپلودی این لیگ‌ها (صفر scraping شکننده!). *تأیید: تست واحد registry و پیام شفاف نبود کلید شریک.*
- [x] **اقدام ۶.۲.۲:** ارتقای پنل تنظیمات (`/public/js/pages/settings/settings-tabs.js` — حفظ حالت جمع‌شونده/متصل‌شدهٔ فعلی) و نوار `/public/js/components/auto-sync-bar.js` برای نشان دادن انتقال بی‌کلیک مچ‌های `pending_imports` به Drive + فهرست وضعیت لیگ‌ها (`Steam`, `FACEIT`, `ESEA`, `Renown`, `Gamers Club`, `Esportal`). *تأیید: نمایش تمیز، بدون باکس اضافه و دوزبانه.*
- [x] **اقدام ۶.۲.۳:** تکمیل کلیدهای `fa/en`، ارتقای `CACHE_NAME` در `/public/sw.js`، افزودن تست‌های قرارداد `ProviderAdapter` و HMAC به `smoke_contract_test.mjs` و عبور تمام ۵ گیت. *تأیید: تکمیل کامل فاز ۶.*

---

#### فاز اصلی ۷ (لایهٔ ۳): قابلیت‌های رشد، اشتراک‌گذاری و مشاهده‌پذیری ادمین (`✅ تکمیل شده`)

##### گام ۷.۱ — کارت‌های اشتراک‌گذاری JPEG، اسکاوتینگ حریف و تمرین هفتگی (`✅ تکمیل شده`)
*وابستگی: فاز ۲ و فاز ۵. مرجع فنی: بخش ۳ از [`V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./docs/V5_AI_SYNC_AND_SOCIAL_SPEC.md).*
- [x] **اقدام ۷.۱.۱:** ساخت `/public/js/components/share-card-export.js` با استفاده از الگوی ثابت‌شدهٔ Canvas2D (`scale = 2`، حاشیهٔ تنگ `14px`، لود امن تصویر با CORS و فونت دوزبانه) برای دانلود یک‌کلیکی JPEG **کارت نتیجهٔ مسابقه** و **کارت خلاصهٔ فصل/۱۰ بازی** در `/matches` و `/dashboard` (و بازاستفادهٔ مشترک تمیز برای کلاب ۵v۵ با حفظ رنگ‌های `#B4F71E`/`#E52131`). *تأیید: خروجی JPEG تیز و تمام‌صفحه در دو زبان `fa/en`.*
- [x] **اقدام ۷.۱.۲:** پیاده‌سازی ابزار **اسکاوتینگ حریف / ضد‌تاکتیک** کاملاً ایزوله: (۱) در فضای شخصی فقط بر اساس تاریخچهٔ دموهای `CS2 Data` خود کاربر (`>= 3` بازی مشترک/حریف تکراری)؛ (۲) در کلاب ۵v۵ بر اساس `sheets-store` (`allowPublicUser: false`). *تأیید: `null`-safe در `< 3` بازی و صفر نشت بین دو فضا.*
- [x] **اقدام ۷.۱.۳:** پیاده‌سازی تولیدکنندهٔ **برنامهٔ تمرین هفتگی** بر اساس پرتکرارترین ۳ اشتباه راندی (`Mistake Finder`) + ضعیف‌ترین متریک ایم کالیبره‌شده با کارت تأیید برای افزودن یک‌جای تسک‌های ۷روزه به `To-Do List` داشبورد. *تأیید: اتصال واقعی به ذخیره/Undo فعلی `To-Do List`.*

##### گام ۷.۲ — مسیر شبح روی رادار، مشاهده‌پذیری ادمین و گیت فاز ۷ (`✅ تکمیل شده`)
*وابستگی: فاز ۳ و گام ۷.۱.*
- [x] **اقدام ۷.۲.۱:** افزودن قابلیت **مقایسهٔ مسیر شبح (`Ghost Path Overlay`)** در `/public/radar-map.js` (بر پایهٔ `replay.bin.gz`): رسم مسیر بازیکن در یک راند برده به‌صورت خط نقطه‌چین کم‌رنگ هم‌زمان با راند باخته در همان مپ و ساید. *تأیید: عدم افت FPS و عملکرد روان کلید خاموش/روشن در HUD.*
- [x] **اقدام ۷.۲.۲:** افزودن تب/کارت **«سلامت پایپ‌لاین و صف»** فقط داخل `/public/js/admin/admin-app.js` و روت محافظت‌شدهٔ ادمین (تعداد جاب‌های صف، میانگین زمان پارس، نرخ `demo_expired`، حجم میانگین `replay.bin.gz`، نرخ hit کش بن‌ها و وضعیت آداپترها — صفر نمایش در UI کاربران عادی!). *تأیید: رد HTTP `401/403` برای کاربران غیرادمین.*
- [x] **اقدام ۷.۲.۳:** تکمیل کلیدهای `fa/en` در `i18n.js` و `server/locales/registry.js`، ثبت فایل‌های جدید در `CORE_ASSETS` فایل `/public/sw.js`، ارتقای `CACHE_NAME` و عبور تمام ۵ گیت. *تأیید: تکمیل کامل فاز ۷.*

---

#### فاز اصلی ۸ (لایهٔ ۴): ممیزی امنیتی `Red-Team` و تست نفوذ خودکار (`✅ تکمیل شده`)

##### گام ۸.۱ — اسکریپت تست نفوذ `security_redteam_test.mjs` و سخت‌سازی دفاعی (`✅ تکمیل شده`)
*وابستگی: فازهای ۵، ۶ و ۷. مرجع فنی: [`V5_SECURITY_REDTEAM_SPEC.md`](./docs/V5_SECURITY_REDTEAM_SPEC.md).*
- [x] **اقدام ۸.۱.۱:** ساخت `/demo-extractor/tests/security_redteam_test.mjs` (آفلاین و ایمن) شامل تمام بخش‌های `RT-1..RT-8`: ماتریس `15+` payload دورزدن SSRF، تزریق پرامپت و ابزار جعلی AI، IDOR در کل روت‌ها، دست‌کاری AAD، بمب BZ2/GZ، اسکنر XSS/Zero-Secrets، Prototype Pollution و ممیزی redaction خطاها. *تأیید: اجرای مستقل اسکریپت و ثبت شفاف همهٔ یافته‌ها با شدت `Critical/High/Medium/Low`.*
- [x] **اقدام ۸.۱.۲:** رفع تمام آسیب‌پذیری‌های کشف‌شده در SSRF، Prompt Injection، `public_user` → Club ACL، Prototype Pollution (`__proto__`/`constructor`) و `trust proxy` / `rate-limit.js`. *تأیید: صفر شکست در `RT-1`, `RT-2`, `RT-3`, `RT-5` و `RT-7`.*
- [x] **اقدام ۸.۱.۳:** سخت‌سازی `/server/middleware/security-headers.js` (`Content-Security-Policy` بدون `unsafe-eval`، `frame-ancestors 'none'`، `Referrer-Policy`، `X-Content-Type-Options`) + بررسی `Origin`/`SameSite`/`HttpOnly`/`Secure` در درخواست‌های تغییردهندهٔ وضعیت. *تأیید: صفر خطای CSP در اجرای عادی برنامه و عبور تست هدرها.*

##### گام ۸.۲ — ممیزی vaultها، وابستگی‌ها و امضای امنیتی فاز ۸ (`✅ تکمیل شده`)
*وابستگی: گام ۸.۱.*
- [x] **اقدام ۸.۲.۱:** ممیزی کامل `AES-256-GCM + AAD` در `/server/services/byok.js` و `/server/services/sync-vault.js` (تضمین `IV` یکتای ۱۲بایتی و رد cross-`uid` ciphertext) + اجرای اسکنر استاتیک ممنوعیت ذخیرهٔ کلید در `localStorage`/`sessionStorage` روی کل `/public/js/`. *تأیید: صفر تطابق مشکوک در کد مرورگر.*
- [x] **اقدام ۸.۲.۲:** ممیزی کامل `/firestore.rules` (شامل هر مسیر جدید `pending_imports` یا vaultها)، اجرای `bun test firestore.rules.test.ts` و `npm audit --omit=dev` و ثبت نتیجهٔ هر ۴ وابستگی runtime. *تأیید: صفر ریسک `Critical`/`High` باز.*
- [x] **اقدام ۸.۲.۳:** اجرای نهایی `node demo-extractor/tests/security_redteam_test.mjs --strict` همراه تمام ۵ گیت پروژه و ثبت گزارش رسمی ممیزی در بخش ۶. *تأیید: تکمیل کامل فاز ۸ (`0 Critical`, `0 High`).*

---

#### فاز اصلی ۹ (لایهٔ ۴): بازطراحی لندینگ، `/about`، `/privacy`، تصاویر جدید و سئوی حداکثری (`🟡 در حال اجرا`)

##### گام ۹.۱ — تولید و بهینه‌سازی دارایی‌های بصری `v5-*.webp` (`✅ تکمیل شده`)
*وابستگی: فاز ۸ (یا پس از نهایی‌شدن UI فازهای ۲–۷ برای تطابق بصری). مرجع دقیق پرامپت‌ها، سایزها و مسیرها: بخش ۲ از [`V5_LANDING_SEO_AND_ASSETS_SPEC.md`](./docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md).*
- [x] **اقدام ۹.۱.۱:** تولید و ذخیرهٔ ۴ تصویر اصلی محصول به فرمت `.webp` (`کیفیت 78–85`، بدون متن ناخوانا): `v5-hero-stage.webp` (`1280×800`, `<=105KB`)، `v5-rating-swing-preview.webp` (`1200×675`, `<=85KB`)، `v5-replay-64hz-preview.webp` (`1120×840`, `<=95KB`) و `v5-aim-hitbox-preview.webp` (`1040×780`, `<=80KB`) در `/public/assets/seo/`. *تأیید: تطابق ابعاد دقیق، نبود لوگوی کپی‌رایت‌شده و رعایت سقف حجم.*
- [x] **اقدام ۹.۱.۲:** تولید و ذخیرهٔ ۳ تصویر مکمل در `/public/assets/seo/`: `v5-agentic-coach-preview.webp` (`1120×700`, `<=85KB`)، `v5-autosync-security-art.webp` (`720×720`, `<=55KB`) و `v5-about-architecture.webp` (`1200×675`, `<=80KB`). *تأیید: هماهنگی کامل پالت رنگی `#090d11` / `#c8f36b` / `#38bdf8`.*
- [x] **اقدام ۹.۱.۳:** ساخت ۲ کارت اجتماعی `v5-og-en.webp` و `v5-og-fa.webp` (`1200×630`, `<=95KB`, چیدمان `LTR`/`RTL` با تایپوگرافی خوانای `Inter`/`Vazirmatn` روی پس‌زمینهٔ تولیدشده) + حذف هر مرجع شکسته به تصاویر قدیمی. *تأیید: مجموع حجم بالای تا دسکتاپ `<= 140 KB`.*

##### گام ۹.۲ — بازطراحی HTML/CSS و کپی سئومحور صفحات عمومی (`✅ تکمیل شده`)
*وابستگی: گام ۹.۱. مرجع دقیق کپی `EN`/`FA`: بخش‌های ۳ و ۴ از [`V5_LANDING_SEO_AND_ASSETS_SPEC.md`](./docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md).*
- [x] **اقدام ۹.۲.۱:** بازطراحی `/public/landing.html` و `/public/css/landing.css` و به‌روزرسانی `/server/seo/landing-slots.js` با چیدمان `v5.0` (دکمهٔ ثانویهٔ پیش‌نمایش زنده به `/sample`، بخش‌های `Match Rating & Swing`، `Adaptive 64Hz Replay`، `Calibrated Aim & Hitbox`، `Agentic AI Coach`، `Auto-Sync & Security`، ویترین ایزولهٔ `5v5` و `FAQ` هم‌متن با JSON-LD). *تأیید: `loading="eager" fetchpriority="high"` فقط روی `v5-hero-stage.webp` و صفر `CLS`.*
- [x] **اقدام ۹.۲.۲:** بازطراحی و به‌روزرسانی `/public/about.html`، `/public/privacy.html` و `/server/seo/legal-slots.js` با تصویر `v5-about-architecture.webp`، شفاف‌سازی `MatchMind Rating`، برچسب `ttd_confidence`، صف معلق رمزنگاری‌شدهٔ بی‌کلیک و معماری آمادهٔ `Docker`. *تأیید: رندر تمیز دوزبانه (`RTL`/`LTR`) و نبود نام‌های کلاب در بخش فردی.*
- [x] **اقدام ۹.۲.۳:** افزودن ۳ صفحهٔ تخصصی سئوی جدید (`/cs2-2d-replay`, `/cs2-ai-coach`, `/cs2-aim-mechanics` و معادل‌های `/fa/*`) در `/server/seo/feature-slots.js`، `/server/seo/meta.js`، `/server/seo/schemas.js` (`WebApplication`, `SoftwareApplication`, `HowTo`, `FAQPage`, `BreadcrumbList`) و `/server/seo/sitemap.js` با `hreflang` متقابل. *تأیید: عبور تست SSR بدون هیچ `{{PLACEHOLDER}}` باقی‌مانده.*

##### گام ۹.۳ — ممیزی سئوی فنی، همگام‌سازی مستندات و بستن رسمی `v5.0` (`✅ تکمیل شده`)
*وابستگی: گام ۹.۲.*
- [x] **اقدام ۹.۳.۱:** ممیزی کامل سئوی فنی (`robots.txt`, `sitemap.xml`, `canonical`, `hreflang`, صفر فارسی در متن `en`, صفر واژهٔ «لابی» در متن فارسی شخصی، صفر نشت نام تیم‌های کلاب ۵v۵) + بررسی بودجهٔ `LCP < 2.0s` / `CLS = 0` + همگام‌سازی نهایی `/docs/PROJECT_MAP.md`، `/docs/CODING_CONVENTIONS.md`، `/docs/DOCS_INDEX.md` و `/AGENTS.md`. *تأیید: عبور ۱۰۰٪ ممیزی سئو و مستندات.*
- [x] **اقدام ۹.۳.۲:** اجرای کامل تمام گیت‌های رگرسیون نهایی (`npm run i18n:check`, `npm run build`, `npm run lint`, `smoke_contract_test.mjs --strict`, `security_redteam_test.mjs --strict`, `calibration_audit_test.mjs`, `bun test firestore.rules.test.ts`) + ثبت جدول مقایسهٔ نهایی `v4.0 → v5.0` در بخش ۶ و بستن رسمی **`v5.0` (`۵۹ / ۵۹ ✅`)**. *تأیید: تیک‌خوردن تمام ۵۹ اقدام عملی با `0 failed`.*

---

## ۵. قرارداد یادآور اقدام عملی بعدی

> **وضعیت فعلی:** ✅ **`۵۹ / ۵۹` اقدام عملی انجام‌شده — تمام `۱۰` فاز و `۲۰ / ۲۰` گام `MatchMind CS2 v5.0` با موفقیت کامل بسته شدند.**  
> **اقدام عملی بعدی:** **`ندارد (نسخهٔ v5.0 تکمیل‌شده ✅)`** — پلتفرم آمادهٔ عرضهٔ عمومی، خودمیزبانی (`deploy/` + `docs/guides/SELF_HOSTING_GUIDE.md`) یا تعریف نقشهٔ راه بعدی است.  
> **تصمیم معماری تأییدشده برای گام `۶.۱`:** **گزینهٔ A** (صف معلق رمزنگاری‌شده `/users/{uid}/pending_imports/{importId}` با `TTL 7 روز` و صفر نگهداری Refresh Token گوگل درایو در سرور).  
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

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۰.۱.۱`: اجرای تمام ۵ گیت مبنا و ثبت اندازه‌گیری واقعی دموهای خام (`۱ / ۵۹` — فاز ۰: `۱ / ۳` · گام ۰.۱ 🟡):**
  - **فایل تغییریافته:** صرفاً `/STATUS.md` (بدون تغییر در کد اجرایی یا اسکیماها؛ فایل‌های موقت استخراج دمو بلافاصله پس از اندازه‌گیری پاک شدند).
  - **آمار مخزن در خط پایهٔ `v5.0`:** مجموع **`305`** فایل مخزن بدون `node_modules`/`.git`/`tmp`/`raw`/`vendor`/`.aistudio`/`graphify-out` (**`26.30 MB`**)، **`113`** فایل JS، سرویس‌ورکر فعال **`cs2-lobby-pwa-v89`** با **`79`** مسیر در `CORE_ASSETS`.
  - **نتیجهٔ کامل ۵ گیت مبنا (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2790, en=2790` در `47` namespace، HTML `unique=471, missingFa=0, missingEn=0`، سرور `fa=157, en=157`، `missInEn=0, missInFa=0, phMismatch=0, persianInEn=0`).
    2. `npm run build`: **PASSED** (`Syntax check PASSED: 113 JS files verified cleanly.`).
    3. `npm run lint`: **PASSED** (`113` فایل JS + `eslint firestore.rules`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`146 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**, `FIRESTORE RULES STATIC AUDIT PASSED — 12 dirty-dozen invariants checked`).
  - **خط مبنای اندازه‌گیری واقعی `node_pipeline.mjs` روی ۲ دموی خام (`demo-extractor/tests/fixtures/raw/`):**
    1. **`Dust2.dem.bz2` (`102.92 MB`):** زمان پارس **`11.58s`** · `overview.json` = **`208.3 KB`** · `deep.json` = **`4.89 MB`** · `18/18` راند (`65,840` سطر اسنپ‌شات، `143` مسیر نارنجک) · میانگین `TTD` = **`1465.6 ms`** (`min=1156`, `max=1500`) · میانگین `aim_rating` = **`39.5`** · `counter_strafe` = **`56.3%`** · `crosshair_placement` = **`6.0°`**.
    2. **`Inferno.dem.bz2` (`131.90 MB`):** زمان پارس **`15.36s`** · `overview.json` = **`238.0 KB`** · `deep.json` = **`6.32 MB`** · `21/21` راند (`83,180` سطر اسنپ‌شات، `268` مسیر نارنجک) · میانگین `TTD` = **`1468.8 ms`** (`min=1313`, `max=1500`) · میانگین `aim_rating` = **`29.9`** · `counter_strafe` = **`43.2%`** · `crosshair_placement` = **`9.6°`**.
    - *(این اعداد مبنای رسمی مقایسه برای کالیبراسیون `TTD` فاز ۱ و کوچک‌سازی `deep.json` با `replay.bin.gz` در فاز ۳ هستند.)*
  - **اقدام عملی بعدی: اقدام ۰.۱.۲**

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۰.۱.۲`: افزودن تعریف‌های اختیاری و `null`-safe نسخهٔ `v5.0` در اسکیماهای JSON (`۲ / ۵۹` — فاز ۰: `۲ / ۳` · گام ۰.۱ 🟡):**
  - **فایل‌های تغییریافته:** `/demo-extractor/Schema for AI/cs2-ai-overview.schema.json`، `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json` و `/STATUS.md`.
  - **جزئیات تغییرات اسکیما (`backward-compatible` بدون شکستن `contract_version` قبلی):**
    - در **`cs2-ai-overview.schema.json`** (`56 $defs`): افزودن `$defs` جدید (`ttdSourceBreakdown`، `matchRatingComponents`، `matchRating`، `roundSwingEvent`، `roundSwingSummary`، `replayAsset`) و اتصال اختیاری/قابل-`null` آن‌ها به `aimMechanics` (`time_to_first_shot_ms`، `ttd_confidence`، `ttd_source_breakdown`)، `player.match_rating`، `roundOverview.round_swing`، ریشه و `provenance.replay_asset`.
    - در **`cs2-ai-deep.schema.json`** (`34 $defs`): افزودن `$defs` جدید (`winProbPoint`، `roundSwingEvent`، `roundSwingSummary`، `replayAsset`) و اتصال اختیاری/قابل-`null` آن‌ها به ریشه (`replay_asset`)، `roundDetail` (`round_swing`، `win_prob_timeline`) و `playerSnapshots.sampling` (`adaptive_hz`، `combat_interval_ticks`).
  - **نتیجهٔ اعتبارسنجی و گیت‌ها:**
    1. بررسی ساختار JSON و تمام `$ref`ها: **PASSED** (`overview: 56 $defs`, `deep: 34 $defs`, `0` مرجع ناموجود).
    2. اعتبارسنجی روی ۳ فیکسچر (`mirage_ot_reference`، `inferno_regulation_reference`، `v4_mechanics_replay_reference`) در هر ۳ حالت (قدیمی، `null`-safe `v5.0` و مقداردهی‌شده `v5.0`): **PASSED** (`V5_SCHEMA_COMPAT_TEST_OK`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`146 passed, 0 baseline warnings, 0 failed`).
    4. `npm run i18n:check` (`fa=2790/en=2790`, سرور `157/157`) + `npm run build` (`113` فایل JS) + `npm run lint` (`eslint firestore.rules`): **PASSED**.
  - **اقدام عملی بعدی: اقدام ۰.۱.۳**

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۰.۱.۳` و بستن رسمی `گام ۰.۱ / فاز ۰`: تست قراردادی دوگانهٔ اسکیمای `v4.0`/`v5.0` (`۳ / ۵۹` — فاز ۰: `۳ / ۳` ✅ · `۱ / ۲۰` گام ✅):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/demo-extractor/tests/v5_schema_contract_test.mjs` (جدید — اعتبارسنجی یکپارچگی `$ref`، عبور ۳ فیکسچر `mirage_ot_reference`، `inferno_regulation_reference` و `v4_mechanics_replay_reference` در ۳ حالت `legacy v4.0`، `null-safe v5.0` و `populated v5.0` + رد قطعی `10` payload نامعتبر `v5.0`).
    - `/demo-extractor/tests/v4_metrics_harness_test.mjs` (افزودن پشتیبانی از `minLength`، `maxLength` و `pattern` رشته‌ای در `validateAgainstSchema` تا الگوی `sha256` واقعاً راستی‌آزمایی شود).
    - `/demo-extractor/tests/smoke_contract_test.mjs` (افزودن بخش **`[79] v5.0 Action 0.1.3 — Schema Contract & Backward-Compatibility Gate`** با اتصال مستقیم به `runV5SchemaContractTests`).
    - `/STATUS.md` (بستن `اقدام ۰.۱.۳`، `گام ۰.۱` و `فاز ۰` و تنظیم اقدام بعدی روی `۱.۱.۱`).
  - **اصلاح انجام‌شده حین اجرا:** (۱) افزودن اعتبارسنجی `pattern` در `validateAgainstSchema` برای رد `sha256` نامعتبر؛ (۲) ساخت مصنوعی یک بلوک معتبر `playerSnapshots` با فیلدهای `sampling.adaptive_hz` و `sampling.combat_interval_ticks` در تست‌های مثبت و منفی `v5_schema_contract_test.mjs` چون `snapshots_by_player` در فیکسچرهای سبک مرجع خالی بود.
  - **نتیجهٔ کامل تست‌ها و گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (**`11 passed, 0 failed`**, `overview $defs=56`, `deep $defs=34`).
    2. `node demo-extractor/tests/v4_metrics_harness_test.mjs`: **PASSED** (**`RESULT: PASSED`**).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`147 passed, 0 baseline warnings, 0 failed`**).
    4. `npm run i18n:check` + `npm run build` + `npm run lint`: **PASSED** (خروجی `0`).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۱.۱.۱** *(شروع فاز ۱: کالیبراسیون دقیق داده در نبود `spotted_by`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۱.۱.۱`: ساخت فیکسچر طلایی کالیبراسیون `TTD` و ثبت `MAE` خط مبنا (`۴ / ۵۹` — فاز ۱: `۱ / ۶` · گام ۱.۱ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/demo-extractor/tests/fixtures/ttd_golden_duels.json` (جدید — `254 KB` فشرده، **`36` دوئل مستند** شامل `open_duel: 10`، `angle_hold_track: 6`، `spotted_by_official: 5`، `through_smoke: 5`، `wallbang_penetrated: 4`، `flashed_blind: 3`، `multi_floor_vertical: 3`، بر پایهٔ مختصات واقعی `de_dust2`/`de_inferno` و اختلاف ارتفاع چندطبقهٔ `de_nuke`/`de_vertigo`).
    - `/demo-extractor/tests/calibration_audit_test.mjs` (جدید — اجرای واقعی `computePlayerDuelAndSpottedMetrics` روی هر دوئل در ۵ راند ایزوله جهت عبور از `MIN_TTD_DUELS = 5` و محاسبهٔ `MAE` و نرخ `False-Positive` انسداد).
    - `/STATUS.md` (ثبت خط پایه و تنظیم اقدام بعدی روی `۱.۱.۲`).
  - **یافتهٔ کلیدی روی ۲ دموی خام واقعی (`Dust2.dem.bz2` و `Inferno.dem.bz2`):**
    - در خروجی `@laihoe/demoparser2` ویژگی‌های `spotted_by` و `is_spotted` **`0/10` غیر-null** هستند، ولی **`spotted` (boolean)** و **`flash_duration`** **`10/10` موجود**اند و در `player_death` فیلدهای `penetrated`، `thrusmoke` و `attackerblind` ثبت شده‌اند (`Dust2`: `1` wallbang / `2` smoke kill؛ `Inferno`: `6` wallbang / `2` smoke kill / `1` blind kill). همین نبود `spotted_by` + مخروط `±35°` باعث ایستادن میانهٔ `TTD` روی **`1500 ms`** برای اکثریت بازیکنان شده بود.
  - **نتیجهٔ خط مبنای ممیزی (`node demo-extractor/tests/calibration_audit_test.mjs` — `RESULT: BASELINE_RECORDED`):**
    - مجموع: `36` دوئل (`scorable=21`, `excluded=15`, coverage `100%`).
    - میانهٔ `TTD`: مقدار مرجع **`375 ms`** در برابر واقعی **`1500 ms`**.
    - **`MAE` خط پایه (scorable):** **`869.1 ms`** (`open_duel`: `1118.8 ms` · `angle_hold_track`: `1177.2 ms` · `spotted_by_official`: **`0.2 ms`**!).
    - **نرخ `False-Positive` انسداد:** **`15 / 15` (`100%`)** (`through_smoke`: `5/5`، `wallbang_penetrated`: `4/4`، `flashed_blind`: `3/3`، `multi_floor_vertical`: `3/3`).
  - **نتیجهٔ تمام ۵ گیت پروژه:** `npm run i18n:check` + `npm run build` + `npm run lint` + `smoke_contract_test.mjs --strict` (`147 passed`) + `bun test firestore.rules.test.ts` (`10 pass, 0 fail`): همگی **PASSED**.
  - **اقدام عملی بعدی: اقدام ۱.۱.۲** *(کاهش حداقل `50%` خطای `MAE` یعنی `< 434.5 ms` و رساندن FP انسداد به `0%`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۱.۱.۲`: پیاده‌سازی فیلتر انسداد `TTD` در نبود `spotted_by` و استخراج `time_to_first_shot_ms` (`۵ / ۵۹` — فاز ۱: `۲ / ۶` · گام ۱.۱ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/demo-extractor/node_pipeline.mjs`: افزودن توابع `isSegmentBlockedBySphere`، `indexSmokesByRound`، `isTickBlockedBySmoke`، `indexBlindsByRoundSid`، `isPlayerBlindedAtTick`؛ حفظ `penetrated`/`thrusmoke`/`attackerblind` روی رویدادهای `kills` و عبور `smokes`/`blinds` به `computePlayerAimMechanics` و `computePlayerDuelAndSpottedMetrics`؛ اعمال مخروط تنگ `±18°` افقی / `±12°` عمودی در **`3` تیک پیوسته**، فیلتر `|Δz| > 130u`، فیلتر اسموک فعال (`r=144u`، `1.5s..18s`)، فیلتر کورشدن `>= 1.2s`، سقف fallback `1200 ms` و محاسبهٔ `time_to_first_shot_ms` + `ttd_source_breakdown`.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[80] v5.0 Action 1.1.2 — TTD Occlusion Calibration & Time-to-First-Shot Gate`**.
    - `/STATUS.md` (ثبت نتیجه و تنظیم اقدام بعدی روی `۱.۱.۳`).
  - **جهش دقت روی فیکسچر طلایی (`calibration_audit_test.mjs --max-mae=434.5 --max-fp-rate=0`):**
    - **`MAE`:** از **`869.1 ms`** به **`0.3 ms`** رسید (**کاهش `99.97%`** — `open_duel: 0.3 ms`, `angle_hold_track: 0.3 ms`, `spotted_by_official: 0.2 ms`).
    - **میانهٔ `TTD`:** از **`1500 ms`** به **`375 ms`** (تطابق دقیق با مقدار مرجع `375 ms`).
    - **نرخ `False-Positive` انسداد:** از **`15/15 (100%)`** به **`0/15 (0%)`** (`smoke=0`, `wallbang=0`, `blind=0`, `verticality=0`).
  - **تست واقعی روی ۲ دموی خام (`Dust2.dem.bz2` و `Inferno.dem.bz2`):**
    - **`Dust2.dem.bz2`:** میانگین `TTD` از `1465.6 ms` ← **`897.2 ms`** (`min=672`), میانگین `TTFS` = **`722.7 ms`**, میانگین `aim_rating` از `39.5` ← **`46.9`** (`ovErrs=0`, `dpErrs=0`).
    - **`Inferno.dem.bz2`:** میانگین `TTD` از `1468.8 ms` ← **`699.7 ms`** (`min=438`), میانگین `TTFS` = **`555.6 ms`**, میانگین `aim_rating` از `29.9` ← **`37.6`** (`ovErrs=0`, `dpErrs=0`).
  - **نتیجهٔ کامل تست‌ها و گیت‌های تأیید (همگی ۱۰۰٪ سبز):** `calibration_audit_test.mjs` (`PASSED`)، `v4_metrics_harness_test.mjs` (`PASSED`)، `v5_schema_contract_test.mjs` (`11 passed`)، `npm run i18n:check` + `npm run build` + `npm run lint` + `smoke_contract_test.mjs --strict` (`148 passed, 0 failed`) + `bun test firestore.rules.test.ts` (`10 pass, 0 fail`).
  - **اقدام عملی بعدی: اقدام ۱.۱.۳** *(افزودن برچسب `ttd_confidence`، خروجی `ttd_source_breakdown` و بازنرمال‌سازی `aim_rating`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۱.۱.۳` و بستن `گام ۱.۱`: برچسب `ttd_confidence`، تفکیک منابع `TTD` و بازکالیبراسیون `aim_rating` (`۶ / ۵۹` — فاز ۱: `۳ / ۶` · `۲ / ۲۰` گام ✅):**
  - **فایل‌های تغییریافته:**
    - `/demo-extractor/node_pipeline.mjs`: هم‌ترازی نام فیلد `filtered_z_band` با اسکیمای JSON، محاسبه و صدور `ttd_confidence` (`high` برای `>= 60%` `spotted_by` · `medium` برای `>= 8` دوئل معتبر با فیلتر انسداد · `low` برای `5–7` دوئل · `unavailable` برای `< 5` همراه `time_to_damage_ms = null` و `time_to_first_shot_ms = null`)، اتصال مستقیم `ttd_confidence` و `ttd_source_breakdown` به `aim_mechanics`، و بازنرمال‌سازی `computePlayerAimRating` (منحنی `TTD: 200..1100 ms`، `CH: 2..20°`، `SA: 8..55%` و حذف کامل `TTD` در صورت `unavailable` بدون جایگزینی با `0`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[81] v5.0 Action 1.1.3 — ttd_confidence, ttd_source_breakdown & AimRating Null-Safe Gate`**.
    - `/STATUS.md` (بستن `گام ۱.۱` و تنظیم اقدام بعدی روی `۱.۲.۱`).
  - **نتیجهٔ اجرای کامل روی دموهای خام (`Dust2.dem.bz2` و `Inferno.dem.bz2` با `0` خطای اسکیما):**
    - **`Dust2.dem.bz2` (`ovErrs=0`, `dpErrs=0`):** توزیع اطمینان: `medium=3, low=3, unavailable=4` · دوئل‌های فیلترشده توسط انسداد: `z_band=10, blind=8, smoke=2, wallbang=1` (`geometry_fallback=64`) · میانگین `TTD = 897.2 ms`، `TTFS = 722.7 ms`، میانگین `aim_rating` از `39.5` به **`50.3`** ارتقا یافت (بازیکنان با `< 5` دوئل مثل `QW4Y` به‌جای عدد کاذب، `TTD=null` + `unavailable` و `aim_rating=65.9` معتبر دریافت کردند).
    - **`Inferno.dem.bz2` (`ovErrs=0`, `dpErrs=0`):** توزیع اطمینان: `medium=6, low=3, unavailable=1` · دوئل‌های فیلترشده توسط انسداد: `z_band=19, wallbang=6, blind=6, smoke=5` (`geometry_fallback=93`) · میانگین `TTD = 699.7 ms`، `TTFS = 555.6 ms`، میانگین `aim_rating` از `29.9` به **`42.7`** ارتقا یافت.
  - **نتیجهٔ تمام گیت‌های پروژه:** `calibration_audit_test.mjs` (`MAE=0.3ms, FP=0%`), `v4_metrics_harness_test.mjs` (`PASSED`), `v5_schema_contract_test.mjs` (`11 passed`), `npm run i18n:check` + `npm run build` + `npm run lint` + `smoke_contract_test.mjs --strict` (`149 passed, 0 failed`) + `bun test firestore.rules.test.ts` (`10 pass, 0 fail`).
  - **اقدام عملی بعدی: اقدام ۱.۲.۱** *(شروع گام ۱.۲: نمایش صادقانهٔ `ttd_confidence` و `time_to_first_shot_ms` در UI و normalizers)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۱.۲.۱`: نمایش دوزبانهٔ `ttd_confidence` و `time_to_first_shot_ms` در `/matches` و `/coach` با خواندن ایمن سرور/کلاینت (`۷ / ۵۹` — فاز ۱: `۴ / ۶` · گام ۱.۲ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/server/services/demo-insights/normalizers.js`: استخراج و تجمیع ایمن (`null`-safe) فیلدهای `time_to_first_shot_ms`، `ttd_confidence` (`high`/`medium`/`low`/`unavailable`) و `ttd_source_breakdown` در `normalizeAimMechanicsV4` و `aggregateAimMechanicsMultiMatch` با حفظ کامل `null` روی دموهای قدیمی.
    - `/server/services/demo-insights/recaps.js` و `/server/services/rank-engine.js`: انتقال `timeToFirstShotMs`، `ttdConfidence` و `ttdSourceBreakdown` به `benchmarkDemoStats` و شیء معیار `time_to_damage_ms` و خلاصهٔ `aimMechanics` در `computeRankBenchmarkComparison` بدون تغییر قرارداد ۴متریکی Coach.
    - `/public/js/pages/matches/matches-data.js`: استخراج ایمن `time_to_first_shot_ms`، `ttd_confidence` و `ttd_source_breakdown` در `extractPlayerAimMechanics`.
    - `/public/js/pages/matches/matches-views.js` و `/public/css/pages/matches.css`: نمایش نشانگر رنگی/تولتیپ دوزبانهٔ سطح اطمینان `TTD` (`بالا / متوسط / کم / ناموجود` همراه جزئیات `spotted_by` و موارد فیلترشده در تولتیپ) و ردیف ثانویهٔ `time_to_first_shot_ms` روی کارت `TTD` (با عدم نمایش و صفر خطا روی دموهای `legacy`).
    - `/public/js/pages/coach.js` و `/public/css/pages/coach.css`: نمایش برچسب/تولتیپ `ttd_confidence` (حتی در وضعیت صادقانهٔ `unavailable` با مقدار `—`) و شاخص `time_to_first_shot_ms` روی کارت `TTD` بخش `Aim Mechanics Benchmarks` + به‌روزرسانی راهنمای مودال `(i)`.
    - `/public/i18n/i18n.js`: افزودن `16` کلید متقارن `fa/en` زیر `aimMechanics` (`ttdConfidence*`، `timeToFirstShot*`، `ttdLegacyNote`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[82] v5.0 Action 1.2.1 — ttd_confidence badge/tooltip + TTFS in normalizers, rank-engine, matches, and coach UI`**.
    - `/STATUS.md` (ثبت نتیجه و تنظیم اقدام بعدی روی `۱.۲.۲`).
  - **نتیجهٔ تمام گیت‌های پروژه:** `npm run i18n:check` (`PASSED` — `fa=en` متقارن در `aimMechanics`), `npm run build` (`113 JS files`), `npm run lint` (`PASSED`), `node demo-extractor/tests/smoke_contract_test.mjs --strict` (**`150 passed, 0 failed`**), `bun test firestore.rules.test.ts` (`10 pass, 0 fail`).
  - **اقدام عملی بعدی: اقدام ۱.۲.۲** *(تزریق `ttd_confidence` به کانتکست مربی `solo_pro` در `/server/services/ai-context/chat-context.js`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۱.۲.۲`: تزریق `ttd_confidence` و گارد ضدتوهم `ttdConfidenceGuard` به کانتکست مربی `solo_pro` و مسیرهای AI (`۸ / ۵۹` — فاز ۱: `۵ / ۶` · گام ۱.۲ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/server/services/ai-context/chat-context.js`: افزودن `normalizeTtdConfidenceContext`، `normalizeTtdBreakdownContext` و `buildTtdConfidenceGuard`؛ استخراج و قفل `null`-safe مقدارهای `time_to_damage_ms` و `time_to_first_shot_ms` در وضعیت `unavailable` داخل `extractScopedMatchDemoExtras` و `buildChatbotSiteContext`؛ تزریق `ttdConfidence` و `ttdConfidenceGuard` (با دستورالعمل دوزبانهٔ `ai_directive` و فیلد `allow_definitive_reaction_claims`) به `demoSummarySnapshot.aimMechanics` و `personalSteamWorkspace` بدون دست‌زدن به قرارداد `rankBenchmark` و با حفظ کامل ایزوله‌سازی از کلاب ۵v۵.
    - `/server/services/ai-context.js`: افزودن re-export برای `normalizeTtdConfidenceContext`، `normalizeTtdBreakdownContext` و `buildTtdConfidenceGuard` (صفر چرخهٔ import).
    - `/server/services/demo-insights/coaching.js`: ارتقای `buildPlayerCoachingSignals` تا در وضعیت `ttd_confidence === 'low' | 'unavailable'` هرگز `time_to_damage_ms` به‌عنوان نقطهٔ قوت یا ضعف قطعی ثبت نشود و در `excluded_unavailable_or_zero_denom` با دلیل `ttd_confidence_<level>` ثبت گردد.
    - `/server/routes/ai.routes.js`: تزریق `ttdConfidenceGuard` به `personalSteamProfile` در `POST /api/ai/player-analysis` و افزودن قانون سخت‌گیرانهٔ `ttdGuardChatRuleFa/En` به پرامپت سیستم `solo_pro` در `POST /api/ai/coach-chat` برای منع کامل ادعای قطعی دربارهٔ سرعت واکنش در حالت `low`/`unavailable`.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[83] v5.0 Action 1.2.2 — solo_pro ttd_confidence AI context guard, zero club leak & anti-hallucination gate`**.
    - `/STATUS.md` (ثبت نتیجه و تنظیم اقدام بعدی روی `۱.۲.۳`).
  - **نتیجهٔ تمام گیت‌های پروژه:** `npm run i18n:check` (`PASSED`), `npm run build` (`113 JS files`), `npm run lint` (`PASSED`), `node demo-extractor/tests/smoke_contract_test.mjs --strict` (**`151 passed, 0 failed`**), `bun test firestore.rules.test.ts` (**`10 pass, 0 fail`**).
  - **اقدام عملی بعدی: اقدام ۱.۲.۳** *(تکمیل کلیدهای `fa/en` سرور/کلاینت، ارتقای `CACHE_NAME` در `/public/sw.js` و گیت پایانی فاز ۱)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۱.۲.۳` و بستن رسمی `گام ۱.۲ / فاز ۱`: تکمیل دوزبانه‌سازی `fa/en`، ارتقای سرویس‌ورکر `v90` و عبور تمام گیت‌های فاز ۱ (`۹ / ۵۹` — فاز ۱: `۶ / ۶` ✅ · `۳ / ۲۰` گام ✅):**
  - **فایل‌های تغییریافته:**
    - `/public/i18n/i18n.js`، `/public/js/pages/coach.js` و `/public/js/pages/matches/matches-views.js`: افزودن کلید متقارن `aimMechanics.ttdBreakdownDetail` (`fa/en`) و یکپارچه‌سازی جزئیات تولتیپ `spotted_by` / فیلتر هندسی با `i18n.js` (`2,807` کلید `fa/en` در `47` namespace).
    - `/server/locales/registry.js` و `/server/services/ai-context/chat-context.js`: افزودن `11` کلید متقارن `fa/en` برای `TTFS`، برچسب اطمینان و پیام‌های گارد ضدتوهم `ttdGuard*` (`168` کلید سرور `fa/en`) و اتصال مستقیم `buildTtdConfidenceGuard` به `tServer(...)`.
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v89` به **`cs2-lobby-pwa-v90`** با پوشش ۱۰۰٪ فایل‌های `/public/js/`.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[84] v5.0 Action 1.2.3 — Phase 1 Final Gate (i18n client+server, sw v90, calibration audit & zero leak)`**.
    - `/STATUS.md` (بستن `اقدام ۱.۲.۳`، `گام ۱.۲` و `فاز ۱` و تنظیم اقدام بعدی روی `۲.۱.۱`).
  - **نتیجهٔ کامل تمام گیت‌های بستن فاز ۱ (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2807, en=2807` در `47` namespace، HTML `unique=471, missing=0`، سرور `fa=168, en=168`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`113 JS files` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/calibration_audit_test.mjs --max-mae=434.5 --max-fp-rate=0`: **PASSED** (**`MAE = 0.3 ms`**, **`Median = 375 ms`**, **`Occlusion FP = 0/15 (0%)`**, coverage `21/21`).
    4. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (**`11 passed, 0 failed`**).
    5. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`152 passed, 0 baseline warnings, 0 failed`**).
    6. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۲.۱.۱** *(شروع فاز ۲: ساخت ماژول قطعی ماتریس احتمال برد `/demo-extractor/win_prob_table.mjs`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۲.۱.۱`: ساخت ماژول قطعی ماتریس احتمال برد MR12 و `Round Swing` بدون وابستگی (`۱۰ / ۵۹` — فاز ۲: `۱ / ۶` · گام ۲.۱ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/demo-extractor/win_prob_table.mjs` (جدید — `0` import / `0` require: ماتریس‌های ۶×۶ `CT_WIN_PROB_PRE_PLANT` و `CT_WIN_PROB_POST_PLANT` برای `aliveCT: 0..5, aliveT: 0..5` با لنگرهای دقیق `(5,5) pre=53.0% / post=30.0%` و `(1,1) pre=50.0% / post=32.0%` و `(5,4) pre=69.0%` و `(1,0) post=88.0%` + تعدیل ملایم اقتصادی مقیاس‌پذیر و محدودشده به `±8.0%` عبر `computeEconomyAdjustmentPct`، کلمپ وضعیت‌های زنده به `[0.5, 99.5]` و حالت کلی `[0, 100]` همراه جمع دقیق `100.0%`، و توابع `computeWinProbability`، `computeEventDeltaP` و `attributeEventSwing` با تقسیم سهم `75%/25%` برای قاتل و اسیستر/فلش‌اسیستر و انتساب دقیق برای `bomb_planted` و `bomb_defused`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[85] v5.0 Action 2.1.1 — Win-Probability Matrix & Round Swing (/demo-extractor/win_prob_table.mjs)`** (بررسی صفر وابستگی، تمام `72` وضعیت جدول + محدودهٔ اقتصادی، یکنوایی اکید با نفر بیشتر، لنگرهای مشخصات، جهش واقعی پس از پلنت بمب در تمام وضعیت‌های `(ct>=1, t>=1)` و جهش `> 15%` در وضعیت‌های متعادل `k vs k`، محدودیت `±8%` اقتصادی، و تمام سناریوهای `attributeEventSwing`).
    - `/STATUS.md` (ثبت تکمیل `اقدام ۲.۱.۱`، باز کردن `فاز ۲ / گام ۲.۱` و تنظیم اقدام بعدی روی `۲.۱.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید:**
    1. `node --check demo-extractor/win_prob_table.mjs`: **PASSED**.
    2. `npm run i18n:check`: **PASSED** (کلاینت `fa=2807, en=2807`، سرور `fa=168, en=168`).
    3. `npm run build` / `npm run lint`: **PASSED** (`114+` فایل JS + `eslint firestore.rules`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`153 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۲.۱.۲** *(پیاده‌سازی محاسبهٔ `round_swing[]`، انتساب سهم به قاتل/اسیستر/بمب‌کار/دیفیوزکننده، و فرمول ۵ستونی `match_rating` داخل `/demo-extractor/node_pipeline.mjs`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۲.۱.۲`: محاسبهٔ راندبه‌راند `round_swing[]`، تایم‌لاین `win_prob_timeline[]` و فرمول ۵ستونی `match_rating` داخل پایپ‌لاین دمو (`۱۱ / ۵۹` — فاز ۲: `۲ / ۶` · گام ۲.۱ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/demo-extractor/node_pipeline.mjs`: واردکردن `computeWinProbability` و `attributeEventSwing` از `./win_prob_table.mjs`؛ افزودن و export کردن `MATCH_RATING_WEIGHTS` (`impact: 0.28, damage: 0.24, kast_survival: 0.20, kills: 0.18, support: 0.10`) و `computeMatchMindRatingCore` / `computeMatchMindRating` (مرکزی `1.00` با تفکیک `ct_rating`/`t_rating`، سطح اطمینان `high|medium|low|unavailable`، بازنرمال‌سازی خودکار روی ۴ ستون هنگام نبود `support`، و قفل کامل `null` روی `overall`/`ct_rating`/`t_rating`/`components` در وضعیت `unavailable`)؛ محاسبهٔ زمانی `round_swing` و `win_prob_timeline` در راندهای غیر-کنایف (انتساب سهم کیل، اسیت/فلش‌اسیت `75%/25%`، پلنت بمب و دیفیوز + نقطهٔ پایانی `0%/100%`) با صدور نسخهٔ خلاصهٔ سبک برای `overview.json` (`top-1` رویداد کلیدی) جهت حفظ بودجهٔ فشرده و نسخهٔ کامل برای `deep.json`.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[86] v5.0 Action 2.1.2 — Pipeline round_swing[], win_prob_timeline[] & 5-Pillar MatchMind Rating`** (اعتبارسنجی خروجی اسکیمای فیکسچرهای `inferno_regulation_reference` و `v4_mechanics_replay_reference` + تست واحد ریتینگ میانگین `~1.0`، ستاره `>= 1.35`، ضعیف `<= 0.75`، بازنرمال‌سازی `null`-safe، حالت `unavailable` و تک‌ساید).
    - `/STATUS.md` (ثبت تکمیل `اقدام ۲.۱.۲` و تنظیم اقدام بعدی روی `۲.۱.۳`).
  - **تست واقعی روی ۲ دموی خام (`Dust2.dem.bz2` و `Inferno.dem.bz2` با `0` خطای اسکیما):**
    - **`Dust2.dem.bz2` (`18` راند):** `ovErrs=0`, `dpErrs=0` · `overview = 220.8 KB`, `deep = 4.96 MB` · ۱۰ بازیکن با `meanRating = 0.938` (`0.33`–`1.62`, همگی `confidence: high`) · راند ۱: شروع `51% CT` ← پایان `0%` (`7` رویداد swing، `8` نقطه در تایم‌لاین).
    - **`Inferno.dem.bz2` (`21` راند):** `ovErrs=0`, `dpErrs=0` · `overview = 251.7 KB`, `deep = 6.41 MB` · ۱۰ بازیکن با `meanRating = 1.022` (`0.49`–`1.68`, همگی `confidence: high`) · راند ۱: شروع `55.2% CT` ← پایان `100%` (`7` رویداد swing، `8` نقطه در تایم‌لاین).
  - **نتیجهٔ تمام گیت‌های تأیید:**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2807, en=2807`، سرور `fa=168, en=168`).
    2. `npm run build` / `npm run lint`: **PASSED** (`eslint firestore.rules` و کل فایل‌های JS).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (**`11 passed, 0 failed`**).
    4. `node demo-extractor/tests/v4_metrics_harness_test.mjs`: **PASSED** (**`RESULT: PASSED`**, `ovErrs=0, dpErrs=0`).
    5. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`154 passed, 0 baseline warnings, 0 failed`**).
    6. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۲.۱.۳** *(تجمیع ایمن چندمسابقه‌ای `match_rating` و `swing_avg` در `/server/services/demo-insights/normalizers.js` و `recaps.js` و re-export در `demo-insights.js` با حفظ `null` برای دموهای قدیمی)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۲.۱.۳` و بستن رسمی `گام ۲.۱`: تجمیع ایمن چندمسابقه‌ای `MatchMind Rating` و `Swing` با حفظ `null` برای دموهای قدیمی (`۱۲ / ۵۹` — فاز ۲: `۳ / ۶` · `۴ / ۲۰` گام ✅):**
  - **فایل‌های تغییریافته:**
    - `/server/services/demo-insights/normalizers.js`: افزودن `normalizeMatchRatingV5` (حفظ کامل `null` در نبود دادهٔ `v5.0` و قفل `null` روی `ct_rating`/`t_rating`/`components` در وضعیت `unavailable`) و `aggregateMatchRatingMultiMatch` (تجمیع وزن‌دار بر اساس تعداد راند با رد دقیق دموهای `null` بدون رقیق‌شدن، تجمیع جداگانهٔ ستون `support` بدون شکست در دموهای فاقد آن، جمع `win_prob_swing_total`، میانگین وزن‌دار `win_prob_swing_avg`، سطح اطمینان ترکیبی و یادداشت پوشش جزئی در ترکیب قدیم+جدید).
    - `/server/services/demo-insights.js`: افزودن re-export برای `normalizeMatchRatingV5` و `aggregateMatchRatingMultiMatch` روی barrel با صفر چرخه.
    - `/server/services/demo-insights/recaps.js`: اتصال `matchRating` به خروجی ۴ تابع `extractDemoTacticalSummaryForPlayer`، `extractPersonalDemoTacticalSummary` (شامل `matchRating`, `benchmarkDemoStats.{matchRating, ctRating, tRating, winProbSwingAvg, winProbSwingTotal, demosWithMatchRating, matchRatingConfidence}` و فیلدهای روند در `demoTrendRecords`)، `buildPersonalMatchRecap` و `buildInstantDemoCoachReport` با حفظ `null` روی دموهای قدیمی.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[87] v5.0 Action 2.1.3 — Multi-Match MatchMind Rating & Swing Null-Safe Aggregation`** (تست واحد تجمیع قدیم+جدید، تست `null`-only و تست end-to-end روی خلاصهٔ درایو، خلاصهٔ بازی و گزارش مربی آنی).
    - `/STATUS.md` (بستن `گام ۲.۱` و تنظیم اقدام بعدی روی `۲.۲.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید:**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2807, en=2807`، سرور `fa=168, en=168`).
    2. `npm run build` / `npm run lint`: **PASSED** (`113` فایل JS + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs` & `v4_metrics_harness_test.mjs`: **PASSED** (`11/11` و `0` خطای اسکیما).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`155 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۲.۲.۱** *(شروع گام ۲.۲: ساخت کامپوننت SVG تعاملی `/public/js/components/swing-chart.js` شامل نمودار میله‌ای دوجهتهٔ `Round Swing` و منحنی تغییر احتمال برد درون راند)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۲.۲.۱`: ساخت کامپوننت SVG تعاملی `Round Swing` و منحنی `Win-Probability` درون راند بدون کتابخانهٔ خارجی (`۱۳ / ۵۹` — فاز ۲: `۴ / ۶` · گام ۲.۲ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/public/js/components/swing-chart.js` (جدید — صادرات `SWING_COLORS`, `SWING_MODES`, `normalizeWinProbTimeline`, `normalizeSwingRounds`, `renderSwingChartHtml`, `bindSwingChartInteractions`, `mountSwingChart`: پشتیبانی یکپارچه از `overviewDoc + deepDoc` یا آرایهٔ راند، حذف راندهای کنایف، تفکیک `CT/T` و سوئیچر نمای «نوسان تیمی / تأثیر فردی من»، `null`-safe کامل برای دموهای قدیمی با وضعیت خالی صادقانه `data-swing-empty="unavailable"`، نمودار میله‌ای دوجهتهٔ `#c8f36b` / `#ff6269`، منحنی `0%..100%` درون راند با خط میانهٔ `50%` و نشانگرهای لوزی بمب/دایرهٔ رویدادها + fallback خلاصه از `round_swing`، تولتیپ زنده، پرش کیبورد `ArrowLeft`/`ArrowRight`/`Home`/`End`/`Enter`، هدف لمسی بزرگ موبایل و کالبک‌های `onRoundSelect`/`onReplayJump` با پاک‌سازی کامل `esc()` و پشتیبانی `FA RTL / EN LTR`).
    - `/public/css/shell.css`: افزودن استایل کامل `.cs2-swing*` با ۱۰۰٪ ویژگی‌های منطقی (`padding-inline`/`margin-inline-start`/`text-align: start`) مطابق توکن‌های طراحی، ریسپانسیو موبایل (`2x2 KPI` و دکمه‌های `40px`) و صفر نوار کناری ضخیم.
    - `/public/sw.js`: افزودن `/js/components/swing-chart.js` به `CORE_ASSETS` و ارتقای `CACHE_NAME` به **`cs2-lobby-pwa-v91`** (پوشش ۱۰۰٪ فایل‌های `/public/js/`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[88] v5.0 Action 2.2.1 — Interactive SVG Swing & Win-Prob Chart (/public/js/components/swing-chart.js)`** (بررسی عدم وابستگی خارجی، صفر ذخیرهٔ لوکال، صفر نشت کلاب/«لابی»، ۱۰۰٪ CSS منطقی، پوشش SW `v91`، نرمال‌سازی داده‌های مختلط/قدیمی/تیم/فردی/برعکس‌شدن ساید، رندر دوزبانه + ضد-XSS، و شبیه‌سازی تعامل کلیک، `ArrowRight` کیبورد، دکمهٔ پرش ریپلی، تغییر حالت و `mountSwingChart`).
    - `/STATUS.md` (باز کردن `گام ۲.۲`، تیک‌زدن `اقدام ۲.۲.۱` و تنظیم اقدام بعدی روی `۲.۲.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید:**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2807, en=2807` در `47` namespace، سرور `fa=168, en=168`).
    2. `npm run build` / `npm run lint`: **PASSED** (`114 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`156 passed, 0 baseline warnings, 0 failed`**).
    4. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۲.۲.۲** *(نصب کارت بزرگ `MatchMind Rating` همراه ۵ ستون و مقایسهٔ `CT/T` و `swing-chart.js` در `/public/js/pages/matches/matches-views.js` + پرش مستقیم به پخش ۲بعدی همان راند + افزودن `Match Rating` به سوئیچ `/public/js/components/trend-chart.js`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۲.۲.۲`: نصب کارت ۵ستونی `MatchMind Rating` و `swing-chart.js` در جزئیات مسابقه، پرش مستقیم راند به پخش ۲بعدی، و افزودن `Match Rating` به نمودار روند (`/dashboard` و `/coach`) (`۱۴ / ۵۹` — فاز ۲: `۵ / ۶` · گام ۲.۲ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/public/js/pages/matches/matches-data.js`: افزودن و export کردن `extractPlayerMatchRating` (`null`-safe برای دموهای قدیمی و وضعیت `unavailable`، همراه تفکیک `ct_rating`/`t_rating`، ۵ ستون وزن‌دار و `rounds_analyzed`) و تزریق `matchRating`، `focusTeamId` و `focusPlayerId` در `extractMatchDetailMetrics` + ایمن‌سازی `finiteOrNull` در برابر `boolean`.
    - `/public/js/pages/matches/matches-views.js`: واردکردن `renderSwingChartHtml`؛ افزودن و export کردن `renderMatchRatingCardHtml` (نمای بزرگ عدد مرکزی `1.00` با شاخص مقیاس `[0.40..1.60]`، مقایسهٔ `CT` در برابر `T`، ۵ ستون `Impact 28%` / `Damage 24%` / `KAST & Survival 20%` / `Kills 18%` / `Support 10%`، نشانگر اطمینان و حالت‌های صادقانهٔ `loading`/`scoreboard-only`/`drive-disconnected`/`unavailable` بدون صفرسازی کاذب) و نصب هم‌زمان آن به‌همراه `#match-swing-chart-host` داخل تب `overview` از `renderDetailTabBody`.
    - `/public/css/pages/matches.css`: افزودن استایل `.match-rating-*` و `.match-swing-wrap` با ۱۰۰٪ ویژگی‌های منطقی CSS (`padding-inline`/`inset-inline-start`/`text-align: start`)، ارقام `tabular-nums`، صفر pill و صفر نوار کناری ضخیم.
    - `/public/js/pages/matches.js`: واردکردن و re-export `extractPlayerMatchRating`/`renderMatchRatingCardHtml` و اتصال `bindSwingChartInteractions` + استخراج تابع مشترک `openMatchRoundReplay` (پشتیبانی هم‌زمان از کلیک روی میلهٔ هر راند `onRoundSelect`، دکمهٔ پرش راند در نمودار `onReplayJump` و مودال نقاط عطف با بارگذاری خودکار `deepDoc` و اجرای مستقیم `CS2RadarMap.openRadarFullscreen(..., { initialMode: 'replay', initialRoundNumber, initialTick, tickRate })`) و پاک‌سازی `activeSwingBinding` در `render`/`unmount`.
    - `/public/js/components/trend-chart.js`: افزودن پیش‌فرض `TREND_METRIC_PRESETS.matchRating` (`decimals: 2`, `lowerBetter: false`) و ارتقای برچسب‌های محور `Y` برای نمایش دقیق صدمی در گام‌های کوچک.
    - `/public/js/pages/dashboard.js` و `/public/js/pages/coach.js` و `/server/routes/personal.routes.js`: افزودن و export کردن متریک `Match Rating` به `DASHBOARD_TREND_METRICS` و `COACH_TREND_METRICS` و ارسال فیلد اختیاری `matchRating` در `buildPersonalTrendSeries` / `buildGroupTrendSeries` با حفظ کامل ایزوله‌سازی فضای شخصی از کلاب ۵v۵.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[89] v5.0 Action 2.2.2 — MatchMind Rating Card, Swing Chart Round -> 2D Replay & Match Rating in Trend Chart (/dashboard & /coach)`**.
    - `/STATUS.md` (ثبت نتیجه و تنظیم اقدام بعدی روی `۲.۲.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید:**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2807, en=2807`، سرور `fa=168, en=168`).
    2. `npm run build` / `npm run lint`: **PASSED** (`114 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`157 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۲.۲.۳** *(تکمیل کلیدهای `fa/en` در `/public/i18n/i18n.js` و `/server/locales/registry.js`، ارتقای `CACHE_NAME` در `/public/sw.js` و عبور تمام ۵ گیت تأیید برای بستن رسمی فاز ۲)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۲.۲.۳` و بستن رسمی `گام ۲.۲ / فاز ۲`: دوزبانه‌سازی متقارن کلاینت/سرور، سرویس‌ورکر `v92` و عبور تمام ۵ گیت فاز ۲ (`۱۵ / ۵۹` — فاز ۲: `۶ / ۶` ✅ · `۵ / ۲۰` گام ✅):**
  - **فایل‌های تغییریافته:**
    - `/public/i18n/i18n.js`: افزودن `trendChart.metrics.matchRating`، namespace متقارن `matchRating` (`23` کلید `fa/en`) و namespace متقارن `swingChart` (`41` کلید `fa/en` شامل `aliveState` و `aliveStateBomb` بدون نشت کلاب یا «لابی»)؛ ارتقا به **`2,872` کلید `fa/en` در `49` namespace**.
    - `/public/js/components/swing-chart.js`: به‌روزرسانی فراخوانی‌های `copyText` جهت عبور ارقام فارسی‌شده (`toPersianDigits`) برای `n`/`count`/`ct`/`t` و تفکیک `swingChart.aliveState` / `swingChart.aliveStateBomb` با متغیرهای `{ ct, t }` تا هیچ placeholder خامی نشت نکند.
    - `/server/locales/registry.js`: افزودن `8` کلید متقارن `fa/en` فاز ۲ (`matchRatingTitle`, `matchRatingUnavailable`, `matchRatingBaselineNote`, `roundSwingTitle`, `roundSwingUnavailable`, `roundSwingNoMixNote`, `winProbTitle`, `trendMetricMatchRating`)؛ ارتقا به **`176` کلید سرور `fa/en`**.
    - `/public/sw.js`: تأیید پوشش `/js/components/swing-chart.js` و ۱۰۰٪ فایل‌های `/public/js/` در `CORE_ASSETS` و ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v91` به **`cs2-lobby-pwa-v92`**.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[90] v5.0 Action 2.2.3 — Phase 2 Closing Gate`** (بررسی تقارن i18n کلاینت/سرور، صفر نشت کلاب/«لابی» و placeholder خام در رندر زندهٔ `fa`/`en`، پوشش SW `v92`، صفر `window.alert/confirm/open` و `null`-safety دموهای قدیمی).
    - `/STATUS.md` (بستن `اقدام ۲.۲.۳`، `گام ۲.۲` و `فاز ۲` و تنظیم اقدام بعدی روی `۳.۱.۱`).
  - **نتیجهٔ کامل تمام گیت‌های بستن فاز ۲ (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2872, en=2872` در `49` namespace، HTML `unique=471, missingFa=0, missingEn=0`، سرور `fa=176, en=176`, `phMismatch=0, persianInEn=0`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`114 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`, `overview $defs=56, deep $defs=34`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`158 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۳.۱.۱** *(شروع فاز ۳: پیاده‌سازی نمونه‌بردار تطبیقی `64Hz` داخل `/demo-extractor/node_pipeline.mjs`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۳.۱.۱`: پیاده‌سازی نمونه‌بردار تطبیقی `64Hz` چهارسطحی داخل `/demo-extractor/node_pipeline.mjs` (`۱۶ / ۵۹` — فاز ۳: `۱ / ۶` · گام ۳.۱ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/demo-extractor/node_pipeline.mjs`: افزودن و export کردن ثابت‌های تطبیقی (`REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS=1`, `UTILITY=4` قابل تنظیم `2..4` برای `16–32Hz`, `QUIET=8`, `FREEZE=32`, `COMBAT_WINDOW_SEC=1.0`, `UTILITY_WINDOW_SEC=2.0`, `CLOSE_FIRE_RADIUS=1600`, `MAX_ADAPTIVE_REPLAY_TICK_TARGETS=24000`) و توابع `mergeTickIntervals`، `buildCloseFirePositionIndex`، `isWeaponFireNearEnemy` و **`collectAdaptiveReplayTickTargets`** (اولویت‌بندی قطعی `combat > utility > quiet > freeze`، حذف راندهای کنایف، فیلتر شلیک‌های دور از دشمن با fallback روی `±1.5s` پیرامون `damage`/`kill`/`blind`، فیلتر فلش `< 0.45s`، سقف متعادل چهارسطحی که `20%` `quiet` / `10%` `utility` / `5%` `freeze` را پیش از تخصیص باقی‌مانده به `combat` حفظ می‌کند)، delegation اختیاری در `collectReplaySnapshotTickTargets({ adaptiveHz: true })` (با حفظ ۱۰۰٪ رفتار legacy v4.0 پیش‌فرض)، فعال‌سازی `adaptiveReplayHz = true` در `computeDemoDossierAndRaw`، صدور `adaptive_hz`/`combat_interval_ticks` مطابق اسکیمای JSON در `buildRoundSnapshotsByPlayer` و بازنشانی صادقانهٔ `adaptive_hz = false` هنگام فشرده‌سازی بودجه در `enforceDeepJsonSizeBudget`.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[91] v5.0 Action 3.1.1 — Adaptive 64Hz 4-Tier Replay Sampler`** (تست دقیق ۴ سطح فرکانس، فیلتر شلیک نزدیک/دور و فلش `<0.45s`، گزینهٔ `32Hz` نارنجک، سقف متعادل چهارسطحی، انطباق اسکیما و بازنشانی صادقانهٔ متادیتا + اجرای واقعی روی `inferno_regulation_reference.parsed.json`).
    - `/STATUS.md` (باز کردن `فاز ۳ / گام ۳.۱`، تیک‌زدن `اقدام ۳.۱.۱` و تنظیم اقدام بعدی روی `۳.۱.۲`).
  - **گزارش نسبت فریم‌های `64Hz` به `8Hz` (صداقت اندازه‌گیری: فایل خام `Dust2.dem.bz2` در فضای کاری فعلی موجود نبود؛ اندازه‌گیری روی ۳ فیکسچر مرجع واقعی + پروفایل شبیه‌سازی‌شدهٔ ۱۸راندی `de_dust2` انجام شد):**
    - `inferno_regulation_reference.parsed.json` (`20` راند): `total=10,620` (`64Hz=2,580` · `utility=640` · `8Hz=6,860` · `2Hz=540`) · **`ratio 64Hz:8Hz = 0.38`** (`24.3%` combat, `2.64x` vs v4.0 `4,280`).
    - `mirage_ot_reference.parsed.json` (`28` راند): `total=17,063` (`64Hz=5,093` · `utility=1,079` · `8Hz=10,051` · `2Hz=840`) · **`ratio 64Hz:8Hz = 0.51`** (`29.8%` combat, `close_fire=27`, `2.76x` vs v4.0 `6,642`).
    - `v4_mechanics_replay_reference.parsed.json` (`4` راند): `total=3,938` (`64Hz=1,856` · `utility=321` · `8Hz=1,653` · `2Hz=108`) · **`ratio 64Hz:8Hz = 1.12`** (`47.1%` combat, `close_fire=18 / far_skipped=2`, `3.66x` vs v4.0 `1,223`).
    - `synthetic_dust2_18r` (پروفایل ۱۸ راند `de_dust2` @ `64Hz` با سقف متعادل `24,000`): `total=24,000` (`64Hz=16,531` · `utility=2,339` · `8Hz=4,410` · `2Hz=720`) · **`ratio 64Hz:8Hz = 3.75`** (`68.9%` combat, `close_fire=126 / far_skipped=18`, `4.74x` vs v4.0, `capped=true`).
    - *(بنچمارک روی دموی خام `Dust2.dem.bz2` در دسترس و `replay.bin.gz` در `اقدام ۳.۲.۳` تکمیل خواهد شد.)*
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2872, en=2872`، سرور `fa=176, en=176`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`114 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs` & `v4_metrics_harness_test.mjs`: **PASSED** (`11/11` و `0` خطای اسکیما).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`159 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۳.۱.۲** *(ساخت ماژول انکودر/دیکدر `/demo-extractor/replay_codec.mjs` با قالب باینری `MMR1` و خروجی `replay.bin.gz` + سبک‌سازی `deep.json`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۳.۱.۲`: ساخت کدک باینری `MMR1` در `/demo-extractor/replay_codec.mjs`، تولید اتمیک `replay.bin.gz` و سبک‌سازی `deep.json` (`۱۷ / ۵۹` — فاز ۳: `۲ / ۶` · گام ۳.۱ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/demo-extractor/replay_codec.mjs` (جدید — صفر وابستگی خارجی، هستهٔ `encodeMmr1Binary`/`decodeMmr1Binary` کاملاً Pure JS قابل بازاستفاده در `radar-map.js` گام ۳.۲): پیاده‌سازی فرمت باینری **`MMR1`** شامل هدر ۳۲ بایتی Little-Endian (`magic='MMR1'`, `version=1`, `tickrate`, `roundCount`, `playerCount <= 16`, `flags`, `metadataLength`, بایت‌های `20..31` رزرو صفر)، متادیتای JSON (`q`, `playerIds`, `weaponDict`, `rounds` با `byte_offset`/`combat_frames`)، استریم فریم به فریم با `delta_tick`، `alive_bitmask`، `present_bitmask`، بیت‌مسک تغییرات + `null-mask` ده-بیتی (`0` هرگز با `null` قاطی نمی‌شود)، `zigzag varint` روی `dx_q/dy_q/dz_q/yaw_tenths/pitch_tenths`، شمارش دقیق `combat_burst_frames` (از `tickTiers` یا fallback خودکار روی فاصلهٔ `1`-تیک در حالت `adaptiveHz`)، `encodeReplayToGzip` / `decodeReplayFromGzip` با گارد ضدبمب `maxOutputLength` (`64 MB`) و `stripSnapshotsForSlimDeep` (ضمیمه‌کردن `replay_asset` مطابق اسکیمای `cs2-ai-deep`/`cs2-ai-overview`).
    - `/demo-extractor/node_pipeline.mjs`: اتصال `replay_codec.mjs` بدون چرخه (`cycles: 0`)، نوشتن اتمیک `${stem}-${groupKey}.replay.bin.gz` در `runPipeline` و فراخوانی `stripSnapshotsForSlimDeep` قبل از ذخیرهٔ `deep.json`/`overview.json`، ثبت `replay_file`/`replay_bytes`/`replay_uncompressed_bytes`/`replay_compression_ratio`/`replay_asset` در `extraction-report.json` و re-export تمیز توابع کدک (با حفظ سازگاری کامل عقب‌رو در `buildAiPairFromParsed`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[92] v5.0 Action 3.1.2 — MMR1 Binary Replay Codec & Slim deep.json`** (تست رفت‌وبرگشت بی‌خطا روی ۱۰ بازیکن/چندراند با `null`/`0`/مختصات منفی/`alive: true|false|null`/رد راند کنایف، کنترل هدر ۳۲ بایتی، گاردهای خطا و ضدبمب `maxOutputLength`، اعتبارسنجی اسکیمای `replay_asset` و بنچمارک ۱۸راندی تطبیقی).
    - `/STATUS.md` (تیک‌زدن `اقدام ۳.۱.۲` و تنظیم اقدام بعدی روی `۳.۱.۳`).
  - **نتیجهٔ بنچمارک فشرده‌سازی (`۱۸` راند / `۱۰` بازیکن تطبیقی با `9,234` فریم شامل `2,322` فریم درگیری `64Hz` و `92,340` ردیف — یادآوری صادقانه: فایل خام `Dust2.dem.bz2` در فضای کاری فعلی موجود نبود و اعداد مربوط به پروفایل شبیه‌سازی‌شده‌اند؛ روی حرکت واقعی انسان نسبت gzip کمی کمتر خواهد بود و در `۳.۲.۳` روی دموهای خام ثبت می‌شود):**
    - `fullDeepJSON` قبل از تفکیک: **`6,020.2 KB`** (`~5.88 MB`)
    - `MMR1` خام (بدون gzip): **`395.4 KB`**
    - **`replay.bin.gz` (`MMR1` + gzip):** **`6.9 KB`** (نسبت `JSON / gz` در این پروفایل هموار: `873.2x`؛ دقت مختصات رفت‌وبرگشت: **`maxErr = 0.00`**)
    - **`deep.json` سبک‌شده پس از تفکیک:** **`43.3 KB`** (بسیار پایین‌تر از هدف `< 1.5 MB`)
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `node --check demo-extractor/replay_codec.mjs && node --check demo-extractor/node_pipeline.mjs`: **PASSED**.
    2. `npm run i18n:check`: **PASSED** (کلاینت `fa=2872, en=2872`، سرور `fa=176, en=176`).
    3. `compile_applet` / `lint_applet`: **PASSED** (`114 JS files verified cleanly` + `eslint firestore.rules`).
    4. `node demo-extractor/tests/v5_schema_contract_test.mjs` & `v4_metrics_harness_test.mjs`: **PASSED** (`11/11` و `0` خطای اسکیما).
    5. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`160 passed, 0 baseline warnings, 0 failed`**).
    6. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۳.۱.۳** *(ارتقای `/server/services/demo-pipeline/`، `/public/js/pages/upload.js` و `/public/js/core/drive/drive-fs.js` برای آپلود و بازیابی اختیاری `replay.bin.gz` با متادیتای `replay_asset` در `matches-index.json` و گارد سقف حجم)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۳.۱.۳` و بستن رسمی `گام ۳.۱`: آپلود و بازیابی اختیاری `replay.bin.gz`، گارد سقف حجم `16 MB`، برچسب `replay_asset` در `matches-index.json` و سازگاری کامل `v4.0` (`۱۸ / ۵۹` — فاز ۳: `۳ / ۶` · `۶ / ۲۰` گام ✅):**
  - **فایل‌های تغییریافته:**
    - `/server/services/demo-pipeline/job-store.js`: ذخیره و بازیابی اختیاری `replayPath` در `persistDemoJobMeta` و `getOrRestoreDemoJob` همراه گارد `isPathInsideDir` + `fs.existsSync` (پاک‌سازی امن مسیر غایب/نامعتبر بدون شکستن jobهای `ready`).
    - `/server/services/demo-pipeline/personal-drive-stream.js`: افزودن و export کردن `MAX_REPLAY_ASSET_BYTES` (`16 MB`)، `REPLAY_ASSET_MIME_TYPE` (`application/gzip`) و `validateReplayAssetSize` + اصلاح هدر `multipart` تا `; charset=UTF-8` فقط برای محتوای `text/*`/`json`/`xml` درج شود و به فایل باینری `application/gzip` اضافه نشود.
    - `/server/services/demo-pipeline/preview-builder.js`: افزودن `normalizeReplayAssetMeta` و پشتیبانی اختیاری `replayFileSizeBytes`/`replayFileName` در `buildMatchPreviewFromExtraction` جهت تولید `hasReplayFrames`، `replayFrameCount`، `replayAsset` و `reportSummary.replayFileSizeBytes` (بدون افزودن کلید اضافی به دموهای قدیمی `v4.0`).
    - `/server/services/demo-pipeline/runner.js`: شناسایی اختیاری `.replay.bin.gz` / `replay.bin.gz`، اعتبارسنجی سقف `16 MB` با `validateReplayAssetSize` (در صورت عبور از سقف فقط اخطار ثبت و `replayPath` خالی می‌شود) و پاس‌دادن متادیتا به پیش‌نمایش و `job.replayPath`.
    - `/server/services/demo-pipeline.js`: re-export تمیز `normalizeReplayAssetMeta`، `MAX_REPLAY_ASSET_BYTES`، `REPLAY_ASSET_MIME_TYPE` و `validateReplayAssetSize`.
    - `/server/routes/demo.routes.js`: نمایش اختیاری `{ kind: 'replay' }` در `GET /api/demo/files/:jobId`، پذیرش `'replay'` در `GET /api/demo/files/:jobId/:kind` با پاسخ `413` در صورت عبور از سقف `16 MB`، `Content-Type: application/gzip` و غیرفعال‌کردن فشرده‌سازی مجدد (`useGzip = kind !== 'replay'`) + استریم موازی اختیاری `replay.bin.gz` در `POST /api/demo/upload-to-drive` همراه پیگیری `progressByFile.replay` و انتشار `replayFileId`/`replayFileName`/`replayBytes`/`replayAsset` در رویداد NDJSON `done`.
    - `/public/js/core/drive/drive-fs.js` و `/public/js/core/drive.js`: افزودن و re-export کردن `MAX_REPLAY_ASSET_BYTES`، `REPLAY_ASSET_MIME_TYPE`، `normalizeReplayAssetMeta`، `uploadPersonalReplayBinary` و `readPersonalReplayBinary` (با کنترل `Content-Length` و `buf.byteLength <= maxBytes` و خطاهای `REPLAY_ASSET_TOO_LARGE`/`REPLAY_ASSET_EMPTY`/`REPLAY_ASSET_MISSING_ID`) + به‌روزرسانی `hasReplayFramesInDeepDoc` برای شناسایی `replay_asset.format === 'mmr1' && frame_count > 0`.
    - `/public/js/core/drive/drive-index.js`: نگهداری اختیاری `replayFileId`/`replayFileName`/`replayBytes`/`replayAsset` در `normalizeMatchRecord` و `uploadDemoJobFilesToPersonalDrive` و انتقال اختیاری `replayFileId` در `migrateLegacyDriveData` بدون اخلال در مهاجرت JSONهای قدیمی `v4.0`.
    - `/public/js/pages/upload.js`: انتقال اختیاری `hasReplayFrames`/`replayFrameCount`/`replayAsset` از `archive` یا `activeVm.preview` در `archiveWithReplay` هنگام `savePersonalMatch`.
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v92` به **`cs2-lobby-pwa-v93`**.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[93] v5.0 Action 3.1.3 — Optional replay.bin.gz Upload, Retrieval, Size Guard & Legacy v4.0 Compat`** (تست واحد `validateReplayAssetSize` و `normalizeReplayAssetMeta`، رفتار `buildMatchPreviewFromExtraction` در حالت v5.0 و legacy v4.0، تست دیسک `job-store` همراه گارد traversal، بررسی قراردادهای `personal-drive-stream`/`runner`/`demo.routes`/`drive-fs`/`drive.js`/`drive-index`/`upload`/`sw v93` و صفر نشت توکن در storage مرورگر).
    - `/STATUS.md` (تیک‌زدن `اقدام ۳.۱.۳`، بستن `گام ۳.۱` و تنظیم اقدام بعدی روی `۳.۲.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2872, en=2872` در `49` namespace، سرور `fa=176, en=176`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`114 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs` & `v4_metrics_harness_test.mjs`: **PASSED** (`11/11` و `0` خطای اسکیما).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`161 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۳.۲.۱** *(پیاده‌سازی دیکدر بومی `MMR1` با `DecompressionStream('gzip')` و fallback شفاف داخل `/public/radar-map.js` با سازگاری ۱۰۰٪ عقب‌رو برای خواندن `snapshots_by_player` دموهای `v4.0` + کش محدود `LRU` با سقف `2` مچ در RAM)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۳.۲.۱`: دیکدر بومی `MMR1` در `/public/radar-map.js` با `DecompressionStream('gzip')`، fallback شفاف، کش `LRU(2)` و اتصال اختیاری در `matches.js` (`۱۹ / ۵۹` — فاز ۳: `۴ / ۶` · گام ۳.۲ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/public/radar-map.js` (یکپارچه و بدون تفکیک): افزودن و export کردن دیکدر خالص **`decodeMmr1Binary`** (منطبق بایت‌به‌بایت با `replay_codec.mjs`: هدر ۳۲ بایتی Little-Endian، `uvarint`، `zigzag varint`، `null-mask` ده-بیتی، `alive` سه‌حالتی و شمارش `combatBurstFrames`)، **`canDecompressReplayGzip`**، **`decompressReplayGzip`** با استریم بومی `DecompressionStream('gzip')` و گارد ضدبمب `64 MB` (`MMR1_DECOMPRESSED_TOO_LARGE`) + گذر مستقیم استریم خام `MMR1` + fallback تزریق‌پذیر `gunzipFn` و خطای ساختاریافتهٔ `MMR1_DECOMPRESSION_UNAVAILABLE`، **`decodeReplayFromGzip`**، کش محدود **`createReplayLruCache(2)`** (`REPLAY_CACHE_MAX_MATCHES = 2` همراه `getCachedReplayMatch`/`setCachedReplayMatch`/`clearReplayMatchCache`/`getReplayMatchCacheStats`)، **`hasEmbeddedReplaySnapshots`**، هیدراتور غیرمخرب **`hydrateDeepDocWithReplay`** و رابط یکپارچهٔ **`resolveReplaySource`** با fallback شفاف به `snapshots_by_player` دموهای قدیمی `v4.0`.
    - `/public/js/pages/matches.js`: واردکردن `readPersonalReplayBinary` از `../core/drive.js` و افزودن helper `ensureMatchReplayHydrated` متصل به `loadMatchDemoDocs`، `renderRadarIntoHost` و `openMatchRoundReplay` (صفر درخواست اضافه روی دموهای قدیمی فاقد `replayFileId`).
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v93` به **`cs2-lobby-pwa-v94`**.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[94] v5.0 Action 3.2.1 — Native Browser MMR1 Decoder, DecompressionStream Fallback, LRU(2) & Legacy v4.0 VM Test`** (اجرای واقعی `public/radar-map.js` در `vm.runInNewContext` با و بدون `DecompressionStream`، برابری دقیق ردیف‌های ۱۲ستونی در برابر `replay_codec.mjs`، گاردهای ضدبمب/خرابی/خالی/pass-through، fallback شفاف، آزمون دقیق بیرون‌راندن `LRU(2)` روی `m1/m2/m3`، برابری فریم خروجی `createReplayEngine` روی `MMR1` و legacy `v4.0` بدون تغییر `slimDeepDoc`، بررسی اتصال `matches.js`، `SW v94` و صفر نشت در storage مرورگر).
    - `/STATUS.md` (بازکردن `گام ۳.۲`، تیک‌زدن `اقدام ۳.۲.۱` و تنظیم اقدام بعدی روی `۳.۲.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2872, en=2872` در `49` namespace، سرور `fa=176, en=176`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`114 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs` & `v4_metrics_harness_test.mjs`: **PASSED** (`11/11` و `0` خطای اسکیما).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`162 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۳.۲.۲** *(افزودن نشانگر ظریف **`64Hz`** در نوار پخش رادار هنگام عبور تایم‌لاین از بخش‌های درگیری داغ + نمایش خط کوچک احتمال برد راند از فاز ۲ کنار اسلایدر زمان)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۳.۲.۲`: نشانگر ظریف `64Hz` درگیری داغ، نوارهای برجسته روی تایم‌لاین و نمودار کوچک احتمال برد راند کنار اسلایدر زمان (`۲۰ / ۵۹` — فاز ۳: `۵ / ۶` · گام ۳.۲ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/public/radar-map.js` (یکپارچه و بدون تفکیک): افزودن و export کردن توابع خالص **`extractReplayCombatBurstRanges`**، **`isTickInCombatBurst`**، **`extractReplayWinProbSparkline`** و **`interpolateReplayWinProbAtRatio`** (هم‌تراز با `win_prob_timeline[]` و fallback خلاصهٔ `round_swing` فاز ۲) + helperهای `buildWinProbSparklineSvgMarkup` و `formatReplayWinProbBadgeText`. ارتقای `createReplayEngine` برای ارائهٔ `adaptiveHz`/`isCombatBurst`/`sampleHz`/`winProb` در هر فریم. ارتقای `renderReplayControllerBarHtml` برای نمایش نشانگر ظریف **`64Hz`** (`[data-fs-replay-hz]` با کلاس `.is-active` روی درگیری داغ و پنهان‌شدن روی دموهای غیرتطبیقی `v4.0`)، نوارهای شفاف `.cs2-radar-replay-burst-band` روی تایم‌لاین و نمودار خطی کوچک SVG احتمال برد راند همراه برچسب لحظه‌ای (`CT XX%` / `T XX%`) کنار اسلایدر زمان (و حذف کامل روی دموهای قدیمی فاقد دادهٔ احتمال برد). به‌روزرسانی مستقیم DOM در `syncReplayFrameDom` (`[data-fs-replay-hz]`, `[data-fs-replay-winprob]`, `[data-fs-replay-wp-head]`, `[data-fs-replay-wp-dot]`) بدون بازساخت کامل `innerHTML` در هر فریم.
    - `/public/css/base.css`: افزودن استایل‌های منطقی RTL/LTR و ریسپانسیو موبایل/دسکتاپ (`@media (max-width: 640px)`) برای `.cs2-radar-replay-hz(.is-active)`، `.cs2-radar-replay-timeline-row`، `.cs2-radar-replay-burst-band`، `.cs2-radar-replay-winprob-wrap`، `.cs2-radar-replay-winprob-svg`، `.cs2-radar-replay-wp-*` و `.cs2-radar-replay-winprob-val(.is-ct|.is-t)` بدون استفاده از `left:`/`right:` فیزیکی.
    - `/public/js/pages/matches.js`: پاس‌دادن اختیاری `overviewDoc: localState.overviewDoc || null` در `bindRadarInteractions` و `openRadarFullscreen` تا fallback خلاصهٔ `round_swing` همیشه در دسترس باشد.
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v94` به **`cs2-lobby-pwa-v95`**.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[95] v5.0 Action 3.2.2 — Subtle 64Hz Combat Burst Indicator & Mini Win-Prob Sparkline in Replay HUD`** (آزمون تشخیص بازه‌های درگیری `64Hz`، استخراج و درون‌یابی پله‌ای احتمال برد با `fallback` و حالت `null` قدیمی، تله‌متری لحظه‌ای `createReplayEngine`، رندر HTML دوزبانه بدون `undefined`/`NaN`/«لابی»، اتصال به‌روزرسانی مستقیم DOM، بررسی CSS منطقی `inset-block-start`/`padding-inline`/`inset-inline-start` و ریسپانسیو موبایل، اتصال `overviewDoc` در `matches.js` و `SW v95`).
    - `/STATUS.md` (تیک‌زدن `اقدام ۳.۲.۲`، به‌روزرسانی شمارنده‌ها به `۲۰ / ۵۹` و تنظیم اقدام بعدی روی `۳.۲.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2872, en=2872` در `49` namespace، سرور `fa=176, en=176`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`114 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs` & `v4_metrics_harness_test.mjs`: **PASSED** (`11/11` و `0` خطای اسکیما).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`163 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۳.۲.۳** *(بنچمارک واقعی حجم و زمان پارس روی `Dust2.dem.bz2` و `Inferno.dem.bz2`، مقایسهٔ حجم `deep.json` قبلی با `deep.json + replay.bin.gz` جدید، تکمیل `i18n` و `sw.js` و عبور تمام ۵ گیت برای بستن کامل فاز ۳)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۳.۲.۳` و بستن رسمی `گام ۳.۲ / فاز ۳`: بنچمارک واقعی `Dust2`/`Inferno`، رفع باگ `deferSnapshotBudget`، تکمیل `i18n` و `SW v96` و عبور تمام ۵ گیت (`۲۱ / ۵۹` — فاز ۳: `۶ / ۶` ✅ · `۷ / ۲۰` گام ✅):**
  - **یافتهٔ حیاتی و اصلاح در بنچمارک واقعی:**
    - در اولین اجرای واقعی روی `Dust2.dem.bz2` مشخص شد `enforceDeepJsonSizeBudget` داخل `buildAiPairFromParsed` *پیش از* کدگذاری `replay.bin.gz` فعال می‌شد و با `snapshot_stride_24` فریم‌های تطبیقی `24,000`تایی را به `4,052` فریم (`combat_burst_frames: 10`) تقلیل می‌داد!
    - **اصلاح در `/demo-extractor/node_pipeline.mjs`:** افزودن گزینهٔ `deferSnapshotBudget = false` به `buildAiPairFromParsed` و فعال‌سازی آن در `runPipeline` تا `encodeReplayToGzip` ابتدا کل فریم‌های واقعی `64Hz` را در `replay.bin.gz` ذخیره کند و سپس بودجهٔ حجم فقط روی `deep.json` سبک‌شده اجرا شود (`beforeReplayStripBytes` در گزارش حفظ می‌شود).
  - **نتیجهٔ واقعی بنچمارک روی ۲ دموی خام (`Dust2.dem.bz2` و `Inferno.dem.bz2` — سپس پاک‌سازی فایل‌های خام gitignored برای سبک ماندن محیط):**
    - **`Dust2.dem.bz2` (`102.92 MB`, `18` راند):** زمان پارس **`20.38s`** (قبلاً `13.13s`) · `overview.json` = **`221.5 KB`** · `deep.json` = **`1.231 MB`** (قبلاً **`4.89–4.96 MB`** — **`-75%`**!) · `replay.bin.gz` = **`548.4 KB`** (خام `MMR1`: `0.841 MB`، **`25.32x`** کوچک‌تر از JSON `14.79 MB`) · **بستهٔ کل (`ov+deep+gz`) = `1.983 MB`** (قبلاً **`5.10–5.18 MB`** — **`-61%`**!) · `24,000` فریم / `240,000` ردیف (**`3,826` فریم واقعی `64Hz`**، نسبت `64Hz:8Hz = 0.37`) · زمان دیکد `MMR1` = **`412.5 ms`** · **`warnings: []` · `compactionStage: 'none'` · `0` خطای اسکیما**.
    - **`Inferno.dem.bz2` (`131.90 MB`, `21` راند):** زمان پارس **`23.83s`** (قبلاً `15.36–17.14s`) · `overview.json` = **`252.4 KB`** · `deep.json` = **`1.661 MB`** (قبلاً **`6.32–6.41 MB`** — **`-74%`**!) · `replay.bin.gz` = **`587.7 KB`** (خام `MMR1`: `0.866 MB`، **`23.84x`** کوچک‌تر از JSON `15.35 MB`) · **بستهٔ کل (`ov+deep+gz`) = `2.481 MB`** (قبلاً **`6.55–6.66 MB`** — **`-62%`**!) · `24,000` فریم / `240,000` ردیف (**`3,735` فریم واقعی `64Hz`**، نسبت `64Hz:8Hz = 0.46`) · زمان دیکد `MMR1` = **`280.4 ms`** · **`warnings: []` · `compactionStage: 'none'` · `0` خطای اسکیما**.
  - **فایل‌های تغییریافته:**
    - `/demo-extractor/node_pipeline.mjs` (تأخیر `enforceDeepJsonSizeBudget` تا پس از کدگذاری `MMR1`).
    - `/public/i18n/i18n.js` (افزودن ۵ کلید متقارن `fa/en` در `radarReplay`: `adaptiveHzTitle`, `adaptiveHzBadge`, `winProbLiveAria`, `replayBinLabel`, `replayDecodeFallback` — ارتقا به **`2,877`** کلید `fa/en` در `49` namespace).
    - `/server/locales/registry.js` (افزودن ۳ کلید متقارن `fa/en`: `replayAdaptive64HzNote`, `replayBinaryAssetLabel`, `replayAssetTooLarge` — ارتقا به **`179`** کلید سرور `fa/en`).
    - `/public/radar-map.js` (اتصال `hzTitle` و `wpAria` به `CS2I18n` با حفظ fallback دقیق برای VM مستقل).
    - `/public/sw.js` (ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v95` به **`cs2-lobby-pwa-v96`** و تأیید پوشش ۱۰۰٪ ماژول‌های runtime).
    - `/demo-extractor/tests/smoke_contract_test.mjs` (افزودن بخش **`[96] v5.0 Action 3.2.3 — Phase 3 Closing Gate`**).
    - `/STATUS.md` (بستن رسمی `اقدام ۳.۲.۳`، `گام ۳.۲` و `فاز ۳` و تنظیم اقدام بعدی روی `۴.۱.۱`).
  - **نتیجهٔ کامل تمام گیت‌های بستن فاز ۳ (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، HTML `unique=471, missingFa=0, missingEn=0`، سرور `fa=179, en=179`, `phMismatch=0, persianInEn=0`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`114 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs` & `v4_metrics_harness_test.mjs`: **PASSED** (`11/11` و `ovErrs=0, dpErrs=0`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`164 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۴.۱.۱** *(شروع فاز ۴: ساخت `/server/services/queue-adapter.js` با رابط واحد صف `Memory/Redis` و انتقال `demo-queue.js` به `MemoryQueueAdapter` + پشتیبانی `APP_ROLE=all|web|worker`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۴.۱.۱`: رابط واحد صف `Memory/Redis` در `queue-adapter.js`، اتصال `demo-queue.js` و پشتیبانی `APP_ROLE=all|web|worker` (`۲۲ / ۵۹` — فاز ۴: `۱ / ۶` · گام ۴.۱ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/server/config/env.js`: افزودن `normalizeQueueDriver`، `QUEUE_DRIVER` (پیش‌فرض `'memory'`)، `REDIS_URL`، `normalizeAppRole`، `APP_ROLE` (پیش‌فرض `'all'`)، `shouldRunWebServer` و `shouldRunQueueWorker`.
    - `/server/services/queue-adapter.js` (جدید — صفر وابستگی خارجی، صفر چرخه): پیاده‌سازی رابط واحد (`enqueue`, `cancel`, `getStatus`, `getStats`) همراه اعتبارسنج `assertValidQueueAdapter`، پیاده‌سازی **`MemoryQueueAdapter`** (`createMemoryQueueAdapter` با کنترل همزمانی/سقف صف `503 DEMO_QUEUE_FULL`، به‌روزرسانی موقعیت و توقف drain در نقش `web`)، اسکلت آمادهٔ **`RedisQueueAdapter`** (`createRedisQueueAdapter` با `lPush`/`lLen`/`lRange`/`lRem`/`hSet`/`hGet`، خطای شفاف `503 REDIS_QUEUE_UNAVAILABLE` در نبود کلاینت متصل و تابع `sanitizeRedisUrlForLog` برای پنهان‌سازی `user:pass@`) و کارخانهٔ `createQueueAdapter`.
    - `/server/services/demo-queue.js`: اتصال به `createQueueAdapter` در runtime Node با افزودن `getDemoQueueAdapter` و `getDemoQueueStatus` و حفظ ۱۰۰٪ سازگاری عقب‌رو با تمام importهای قبلی و تست VM بخش `28A`.
    - `/server.js`: تفکیک راه‌اندازی سرور HTTP و نقش Worker بر اساس `APP_ROLE=all|web|worker` (رفتار پیش‌فرض `all` کاملاً بدون تغییر).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[97] v5.0 Action 4.1.1 — Unified Queue Adapter (Memory/Redis) & APP_ROLE Support`** (آزمون نرمال‌سازهای محیط/نقش، چرخهٔ کامل `MemoryQueueAdapter` و عدم drain در نقش `web`، عدم افشای رمز `REDIS_URL` و تست کلاینت mock Redis، بررسی اتصال `demo-queue.js` و `server.js`).
    - `/STATUS.md` (بازکردن `فاز ۴ / گام ۴.۱`، تیک‌زدن `اقدام ۴.۱.۱` و تنظیم اقدام بعدی روی `۴.۱.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، سرور `fa=179, en=179`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`115 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`165 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۴.۱.۲** *(ساخت `/server/services/demo-pipeline/decompress.js` برای تشخیص خودکار `lbzip2`/`bzip2` بومی با `spawn(..., { shell: false })` همراه گارد ضدبمب `anti-BZ2-bomb` و بازگشت خودکار به `unbzip2-stream`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۴.۱.۲`: بازگشایی امن `.dem.bz2` با تشخیص خودکار `lbzip2`/`bzip2` (`shell: false`)، گارد ضدبمب بلادرنگ و بازگشت خودکار به `unbzip2-stream` (`۲۳ / ۵۹` — فاز ۴: `۲ / ۶` · گام ۴.۱ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/server/config/env.js`: افزودن `parseBoolEnv` و ثابت `ALLOW_NATIVE_BZIP2` (پیش‌فرض `true`).
    - `/server/services/demo-pipeline/decompress.js` (جدید): تشخیص یک‌باره و کش‌شدهٔ ابزارهای بومی (`lbzip2 > pbzip2 > bzip2 > bunzip2`) روی `PATH` بدون اجرای shell (`detectNativeBzip2Tools` و `resetNativeBzip2Cache`), `selectBz2DecompressEngine`، اجرای بومی با `spawn(..., { shell: false })` (`decompressBz2WithNativeCli`) همراه بررسی بلادرنگ `checkBz2ExpansionRatio` پیش از نوشتن روی دیسک (`SIGKILL` + حذف فایل خروجی و بازنشر فوری `DEMO_BZ2_BOMB_DETECTED` بدون fallback روی خطای امنیتی)، `decompressBz2WithJsStream` بر پایهٔ `unbzip2-stream` همراه گارد ضدبمب و `decompressBz2File` با بازگشت خودکار هنگام نبود/خطای غیربمب ابزار بومی.
    - `/server/services/demo-pipeline.js` و `/server/services/demo-pipeline/runner.js`: re-export کامل ماژول `decompress.js`، افزودن `getDemoDecompressionCapabilities` و ارسال `ALLOW_NATIVE_BZIP2` به محیط اجرای `node_pipeline.mjs`.
    - `/demo-extractor/node_pipeline.mjs`: احترام به `process.env.ALLOW_NATIVE_BZIP2` پیش از فراخوانی `tryFastNativeBz2Decompress`.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[98] v5.0 Action 4.1.2 — Safe Native lbzip2/bzip2 Decompress, Anti-BZ2-Bomb & unbzip2-stream Fallback`** (آزمون اولویت `lbzip2`, `allowNative:false`, بازگشایی واقعی `BZh9 -> PBDEMS2`, رد هدر جعلی، تایید `shell: false`, تست زندهٔ بمب `>4MB` روی آرشیو کوچک با `SIGKILL` و حذف کامل فایل، و fallback خودکار هنگام خطای ابزار بومی).
    - `/STATUS.md` (تیک‌زدن `اقدام ۴.۱.۲` و تنظیم اقدام بعدی روی `۴.۱.۳`).
  - **بنچمارک و تست واقعی روی `Dust2.dem.bz2` (`102.92 MB` -> `155.86 MB`, `ratio: 1.51`, `format: PBDEMS2`):**
    - در کانتینر فعلی (`lbzip2/bzip2` نصب نبود؛ `nativeTools: []`)، `decompressBz2File` به‌صورت خودکار به `unbzip2-stream` بازگشت و فایل را در **`49.57s`** (`49,570 ms`) با اعتبار کامل `PBDEMS2` باز کرد (در مقایسه با پایپ‌لاین کلی Node با بازگشایی موازی `20.38s`؛ نصب `lbzip2` در Dockerfile اقدام `۴.۲.۱` این مرحله را به چند ثانیه کاهش خواهد داد).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، سرور `fa=179, en=179`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`116 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`166 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۴.۱.۳** *(افزودن اندپوینت سلامت واقعی `GET /api/health` بدون افشای راز + پیاده‌سازی قرارداد `match_hash` deduplication ناشناس با TTL `24h` بدون دادهٔ شخصی کاربر)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۴.۱.۳` و بستن رسمی `گام ۴.۱`: اندپوینت سلامت بدون راز `GET /api/health` و deduplication ناشناس `match_hash` با `TTL 24h` و ایزوله‌سازی کامل کاربران (`۲۴ / ۵۹` — فاز ۴: `۳ / ۶` · `۸ / ۲۰` گام ✅):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/server/config/env.js`: افزودن `parseDedupeTtlSec` و ثابت‌های `DEDUPE_CACHE_ROOT` (`/tmp/cs2-match-dedupe`)، `DEDUPE_CACHE_TTL_SEC` (پیش‌فرض `86400` ثانیه = `24h`، `0` برای غیرفعال‌سازی)، `DEDUPE_CACHE_TTL_MS`، `DEDUPE_CACHE_MAX_ENTRIES` (`24`) و `DEDUPE_CACHE_MAX_BYTES` (`180 MB`).
    - `/server/services/demo-pipeline/match-dedupe.js` (جدید — صفر وابستگی خارجی، صفر چرخه): پیاده‌سازی **`computeAnonymousMatchHash`** و **`computeAnonymousMatchHashCandidates`** (هش دامنه-جداشدهٔ `sha256` صرفاً از امضای دمو با چشم‌پوشی کامل از هرگونه `uid`/`ownerKey`/`email`/نام فایل کاربر)، **`sanitizeDedupeMeta`** (حذف صریح تمام کلیدهای PII در `meta.json`)، **`lookupMatchDedupeEntry`** (تطبیق `.dem` و `.dem.bz2` یک مسابقه با گارد `isPathInsideDir` و انقضای خودکار پس از `24h`)، **`storeMatchDedupeEntry`** (نوشتن اتمیک صرفاً خروجی‌های ساختاری `overview.json`/`deep.json`/`extraction-report.json`/`replay.bin.gz` بدون ذخیرهٔ دمو خام یا `preview` شخصی)، **`materializeMatchDedupeToOutDir`**، **`cleanupExpiredMatchDedupeEntries`** و **`getMatchDedupeStats`**.
    - `/server/services/demo-pipeline/runner.js`، `/server/services/demo-pipeline/job-store.js`، `/server/services/demo-pipeline.js` و `/server/routes/demo.routes.js`: اتصال lookup کش پیش از بازکردن/پارس دمو و ذخیره‌سازی پس از تأیید یکپارچگی جفت AI؛ حفظ ۱۰۰٪ ایزوله‌سازی per-user در `job.outDir`، `buildMatchPreviewFromExtraction` و `assertDemoJobAccess`، ثبت `matchHash`/`dedupeHit` و پاک‌سازی دوره‌ای کش منقضی‌شده در `cleanupExpiredDemoJobs` + re-export کامل در barrel و `getDemoDecompressionCapabilities`.
    - `/server/routes/public.routes.js`: افزودن `buildPublicHealthPayload` و اندپوینت عمومی **`GET /api/health`** با `Cache-Control: no-store`، ریت‌لیمیت مناسب (`120/min`)، نمایش وضعیت ایمن `role`، `queue` (بدون `endpoint`/`queueName`)، `decompression` (فقط نام ابزار بومی بدون مسیر دیسک) و آمار انباشتهٔ `dedupe` (صفر نشت راز/کلید/PII).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[99] v5.0 Action 4.1.3 — GET /api/health (Zero Secrets) & Anonymous 24h match_hash Deduplication`** (آزمون حدود `DEDUPE_CACHE_TTL_SEC`، یکسان‌بودن هش دمو برای کاربران مختلف، صفر PII روی دیسک، هم‌خوانی `.dem.bz2` و `.dem` بازشده، انقضای `24h`، گارد traversal، ایزوله‌سازی `assertDemoJobAccess` و تست زندهٔ `GET /api/health` با فیلتر سخت‌گیرانهٔ نشت راز `REDIS_URL`/مسیر باینری).
    - `/STATUS.md` (تیک‌زدن `اقدام ۴.۱.۳`، بستن رسمی `گام ۴.۱`، به‌روزرسانی شمارنده‌ها به `۲۴ / ۵۹` و `۸ / ۲۰` گام ✅، و تنظیم اقدام بعدی روی `۴.۲.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، HTML `unique=471, missingFa=0, missingEn=0`، سرور `fa=179, en=179`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`117 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`167 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۴.۲.۱** *(ایجاد `/deploy/Dockerfile` چندمرحله‌ای همراه `lbzip2` و کاربر غیر-root و `HEALTHCHECK`، `/deploy/docker-compose.yml` و `/deploy/Caddyfile`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۴.۲.۱`: پکیج کانتینری `Dockerfile`، `docker-compose.yml`، `Caddyfile` و `.dockerignore` بدون راز سخت‌کدشده (`۲۵ / ۵۹` — فاز ۴: `۴ / ۶` · گام ۴.۲ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/deploy/Dockerfile` (جدید): ساخت چندمرحله‌ای بر پایهٔ `node:22-bookworm-slim` (`AS deps` با `npm install --omit=dev` ← `AS runtime` همراه `lbzip2`، `bzip2`، `ca-certificates` و `tini`)، کاربر ایزولهٔ غیر-root **`matchmind`** (`UID/GID 10001`) با کد فقط‌خواندنی و دایرکتوری‌های قابل‌نوشتن `/app/.data`، `/tmp/cs2-demo-jobs` و `/tmp/cs2-match-dedupe`، حذف فیکسچرهای `.dem*` و **`HEALTHCHECK`** زنده روی `/api/health`.
    - `/deploy/docker-compose.yml` (جدید): پشتهٔ **`app`** (`127.0.0.1:3000` با `healthcheck` و `no-new-privileges:true`)، **`worker`** (`profiles: ["worker", "scale"]` با `APP_ROLE=worker`)، **`redis`** (`profiles: ["redis", "worker", "scale"]` بدون باز کردن پورت عمومی و با `redis-cli ping`) و **`caddy`** (پورت‌های `80`/`443` با TLS خودکار)، و اشتراک امن ولوم‌های `matchmind_data`/`matchmind_jobs`/`matchmind_dedupe` با صفر راز hardcoded.
    - `/deploy/Caddyfile` (جدید): پیکربندی `{$MATCHMIND_DOMAIN:localhost}`، فشرده‌سازی `zstd gzip`، سقف بدنهٔ `620MB` متناسب با دموهای `.dem`/`.bz2`، تایم‌اوت طولانی پارس دمو (`60m` read / `30m` header)، `flush_interval -1` برای استریم لحظه‌ای NDJSON Drive و هدر امن `Cross-Origin-Opener-Policy "same-origin-allow-popups"` سازگار با پاپ‌آپ Google Sign-In/Drive.
    - `/.dockerignore` (جدید): جلوگیری از ورود `.env`، `.data/`، `node_modules/` و دموهای خام به لایه‌های کانتینر.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[100] v5.0 Action 4.2.1 — Multi-Stage Dockerfile, docker-compose.yml & Caddyfile`** (بررسی ساختار چندمرحله‌ای، `lbzip2`/`tini`/کاربر غیر-root/`HEALTHCHECK`، چهار سرویس Compose و پروفایل‌های اختیاری بدون tab و بدون افشای پورت Redis، توازن `{}` در `Caddyfile` و صفر راز hardcoded).
    - `/STATUS.md` (بازکردن `گام ۴.۲` 🟡، تیک‌زدن `اقدام ۴.۲.۱`، به‌روزرسانی شمارنده‌ها به `۲۵ / ۵۹` و تنظیم اقدام بعدی روی `۴.۲.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، سرور `fa=179, en=179`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`117 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`168 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۴.۲.۲** *(به‌روزرسانی `/.env.example` با متغیرهای اختیاری خودمیزبان بدون دست‌کاری تنظیمات فعلی AI Studio و با صفر کلید حساس واقعی)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۴.۲.۲`: افزودن متغیرهای اختیاری خودمیزبان در `/.env.example` با صفر راز واقعی و تست قراردادی `[۱۰۱]` (`۲۶ / ۵۹` — فاز ۴: `۵ / ۶` · گام ۴.۲ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/.env.example`: افزودن ۹ جای‌نگه‌دار خالی و مرتب‌شده به ترتیب الفبا (`ALLOW_NATIVE_BZIP2=`، `APP_BIND_PORT=`، `APP_ROLE=`، `DEDUPE_CACHE_MAX_BYTES=`، `DEDUPE_CACHE_MAX_ENTRIES=`، `DEDUPE_CACHE_TTL_SEC=`، `MATCHMIND_DOMAIN=`، `QUEUE_DRIVER=`، `REDIS_URL=`) در کنار حفظ کامل تمام ۳۰ متغیر قبلی محیط AI Studio با صفر مقدار/کلید حساس و صفر پیشوند کلاینتی.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[101] v5.0 Action 4.2.2 — .env.example Optional Self-Hosting Vars (Zero Secrets)`** (تأیید خالی بودن تمام `39` جای‌نگه‌دار، ترتیب الفبایی بدون تکرار، نبود `VITE_`/`NEXT_PUBLIC_` و حضور کامل متغیرهای خودمیزبان و AI Studio).
    - `/STATUS.md` (تیک‌زدن `اقدام ۴.۲.۲`، به‌روزرسانی شمارنده‌ها به `۲۶ / ۵۹` و تنظیم اقدام بعدی روی `۴.۲.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، سرور `fa=179, en=179`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`117 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`169 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۴.۲.۳** *(نگارش راهنمای گام‌به‌گام `/docs/guides/SELF_HOSTING_GUIDE.md` و بستن رسمی فاز ۴)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۴.۲.۳` و بستن رسمی `گام ۴.۲ / فاز ۴`: راهنمای گام‌به‌گام استقرار خودمیزبان روی VPS و تست قراردادی `[۱۰۲]` (`۲۷ / ۵۹` — فاز ۴: `۶ / ۶` ✅ · `۹ / ۲۰` گام ✅):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/docs/guides/SELF_HOSTING_GUIDE.md` (جدید): راهنمای کامل عملیاتی در ۸ بخش — (۱) انتخاب و سایزبندی VPS برای مقیاس `۵ – ۵۰۰`، `۵۰۰ – ۱۰,۰۰۰` و `۱۰,۰۰۰ – ۱۰۰,۰۰۰` کاربر + نیاز دیسک برای صف و کش `24h`؛ (۲) آماده‌سازی سیستم‌عامل، بستن پورت‌های داخلی `3000`/`6379` با `UFW` و نصب Docker Compose v2؛ (۳) تنظیم DNS، گواهی HTTPS خودکار `Caddy` (`620MB` سقف آپلود، `flush_interval -1`, `COOP: same-origin-allow-popups`) و ثبت دامنه در Firebase / Google OAuth؛ (۴) ساخت `.env` با `chmod 600` و تولید کلیدهای تصادفی با `openssl rand -hex 32`؛ (۵) اجرای حالت استاندارد vs `--profile scale` (`worker` + `redis`) و راستی‌آزمایی `GET /api/health`؛ (۶) جدول بکاپ/بازیابی `.env` رمزنگاری‌شده و ولوم `matchmind-cs2_matchmind_data`؛ (۷) مانیتورینگ کانتینرها (`docker stats`، لاگ ساختاریافته و پایش بیرونی `/api/health`)؛ (۸) آپدیت بدون قطعی محسوس (`build --pull` پیش از `up -d`) و بازگشت فوری (`Rollback`).
    - `/docs/DOCS_INDEX.md`: ثبت ردیف راهنمای جدید `./guides/SELF_HOSTING_GUIDE.md` در فهرست رسمی مستندات مخزن (۲۴ مستند) و به‌روزرسانی شمارندهٔ پیشرفت نقشهٔ راه `v5.0`.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[102] v5.0 Action 4.2.3 — Self-Hosting Guide & Phase 4 Closing Gate`** (بررسی حضور یکپارچهٔ تمام فایل‌های فاز ۴، پوشش مقیاس‌های ۵/۱۰k/۱۰۰k کاربر، `UFW`/دامنه/HTTPS/`OAuth`/بکاپ/مانیتورینگ/آپدیت/Rollback، اتصال در `DOCS_INDEX.md` و نبود هرگونه راز واقعی).
    - `/STATUS.md` (بستن `اقدام ۴.۲.۳`، `گام ۴.۲` و `فاز ۴` با `۲۷ / ۵۹` و `۹ / ۲۰` گام ✅، و تنظیم اقدام بعدی روی `۵.۱.۱`).
  - **نتیجهٔ تمام گیت‌های پایانی فاز ۴ (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، HTML `unique=471, missingFa=0, missingEn=0`، سرور `fa=179, en=179`, `persianInEn=0`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`117 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (**`11 passed, 0 failed`**, `overview $defs=56`, `deep $defs=34`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`170 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۵.۱.۱** *(شروع فاز ۵ — لایهٔ ۳: ساخت `/server/services/ai-tools/registry.js` شامل تعریف اسکیما و اعتبارسنج سخت‌گیرانه برای ۶ ابزار مجاز `Coach Action Engine` و رد قطعی ابزار/فیلد ناشناخته)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۵.۱.۱`: رجیستری لیست سفید ۶ ابزار مربی هوشمند عاملی و اعتبارسنج سخت‌گیرانه (`۲۸ / ۵۹` — فاز ۵: `۱ / ۶` · گام ۵.۱ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/server/services/ai-tools/registry.js` (جدید — صفر وابستگی چرخه‌ای، صرفاً واردکنندهٔ `MISTAKE_CODES` و `SERVER_MAP_ALIASES`/`normalizeServerMapSlug`):
      - تعریف دقیق `ALLOWLISTED_COACH_TOOLS` برای دقیقاً ۶ ابزار: `open_radar_replay` (`navigation` بدون تأیید)، `highlight_mistake_evidence` (`inspection` بدون تأیید)، `draw_strat_diagram` (`proposal_preview` همراه تأیید کاربر برای ذخیره)، `propose_goal` (`proposal` Human-in-the-Loop)، `propose_practice_todos` (`proposal` Human-in-the-Loop با سقف ۵ مورد)، و `compare_two_matches` (`read` بدون تأیید).
      - تابع `getCoachGeminiFunctionDeclarations` برای صدور مستقیم تعریف‌های `{ type: 'function', name, description, parameters }` با `additionalProperties: false` سازگار با `@google/genai` (`ai.interactions.create`).
      - اعتبارسنج سخت‌گیرانه در `validateCoachToolCall` و `validateCoachToolCallsBatch` (سقف `MAX_COACH_TOOL_CALLS_PER_TURN = 3`): رد قطعی ابزار ناشناخته، رد کلیدهای `Prototype Pollution` (`__proto__`, `constructor`, `prototype`) و هر فیلد اضافی (`UNKNOWN_FIELD`) در ریشه و آرایه‌های تودرتو، رد مختصات `[0..1024]` خارج از بازه در `draw_strat_diagram` (بدون clamp مخفی)، رد مقادیر خارج از بازه (`roundNumber 1..60`, `startSec 0..180`, `timeframeMatches 3|5|10`, درصد `0..100`, `matchIdA === matchIdB`) و پاک‌سازی کاراکترهای کنترلی و `<` / `>` از متن‌های غیرقابل‌اعتماد.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[103] v5.0 Action 5.1.1 — Agentic AI Tool Allowlist Registry & Strict Validator`** (تأیید ۶ ابزار مجاز، پاس‌شدن ورودی‌های معتبر + لبه‌های `0`/`1024` + پاک‌سازی `<script>`, رد ابزارهای جعلی و فیلدهای ناشناخته/Prototype Pollution، رد مختصات خارج از `[0..1024]`, سقف دسته‌ای ۳ فراخوانی و صفر نشت نام‌های کلاب ۵v۵).
    - `/STATUS.md` (بازکردن `فاز ۵` و `گام ۵.۱` 🟡، تیک‌زدن `اقدام ۵.۱.۱`، به‌روزرسانی شمارنده به `۲۸ / ۵۹` و تنظیم اقدام بعدی روی `۵.۱.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، HTML `unique=471, missingFa=0, missingEn=0`، سرور `fa=179, en=179`, `persianInEn=0`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`118 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`171 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۵.۱.۲** *(اتصال `ALLOWLISTED_COACH_TOOLS` به `/server/services/gemini.js` و `/server/routes/ai.routes.js` همراه سقف `<= 3` فراخوانی در هر پیام، عبور از `quota.js`/BYOK و بازگرداندن `proposedActions[]` در حالت `proposal` پیش‌فرض)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۵.۱.۲`: اتصال `ALLOWLISTED_COACH_TOOLS` به `gemini.js` و `/api/ai/chat` با سقف `<= 3`، چرخهٔ کامل `quota.js`/BYOK و آرایهٔ `proposedActions[]` (`۲۹ / ۵۹` — فاز ۵: `۲ / ۶` · گام ۵.۱ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/server/services/gemini.js`: واردکردن و export کردن رجیستری `ALLOWLISTED_COACH_TOOLS` + افزودن `COACH_TOOL_DEFAULTS` (`maxCallsPerTurn: 3, defaultStatus: 'proposal', defaultMode: 'proposal'`)، `buildCoachToolDeclarations` (ادغام ابزارهای دمو و ۶ ابزار اکشن بدون امکان جایگزینی یا سایه‌انداختن روی ابزارهای لیست سفید)، `extractInteractionFunctionCalls`، `buildProposedActionRecord` (`status: 'proposal'`, `autoExecuted: false`, `persisted: false`)، `processCoachToolCallBatch` (تفکیک ابزارهای دمو از اکشن‌های مربی، اعمال سخت‌گیرانهٔ سقف `<= 3` بین هاپ‌ها، رد ابزارهای ناشناخته/نامعتبر) و `buildCoachProposalFunctionResult` (تولید رسید `proposal_queued`/`rejected` با عبور خطاها از `redactApiKeySecrets`).
    - `/server/routes/ai.routes.js`: افزودن `geminiClientFactory` اختیاری برای تست‌پذیری ایمن بدون شبکه، اتصال `buildCoachToolDeclarations` به `POST /api/ai/chat` همراه سقف `maxHops = 3`، ثبت دقیق اکشن‌های تأییدشدهٔ همان تلاش موفق داخل `proposedActions[]` (صفر تکرار روی retry، صفر نوشتن خودکار در Firestore/Google Drive/Sheets)، ارسال رویداد SSE `event: actions` و `proposedActions` در `event: result` / JSON، حفظ کامل `checkAndConsumeUserQuota`/`refundUserQuota` و `resolveUserByokForKey`/`mapGeminiError(..., apiKey)` و افزودن بخش راهنمای ۷ (`fa`/`en`) همراه گارد ضدتزریق دادهٔ غیرقابل‌اعتماد به `systemInstruction`.
    - `/server/locales/registry.js`: افزودن ۲ کلید متقارن `fa/en` (`toolLabelCoachAction` و `chatStagePreparingActions` ← `181` کلید سرور).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[104] v5.0 Action 5.1.2 — Gemini Tool Bridge, <=3 Cap, Quota/BYOK & Proposal Mode`** (تست واحد `gemini.js` + شبیه‌سازی کامل HTTP Handler روی `/api/ai/chat` در ۳ سناریو: (A) سقف `<=3` + رد `delete_account` + مصرف سهمیهٔ سایت + حالت پیش‌فرض `proposal` بدون نوشتن DB/Drive؛ (B) مسیر BYOK رمزنگاری‌شده + استریم SSE `event: actions` / `event: result` بدون افشای کلید؛ (C) بازگشت خودکار سهمیه در خطای بالا‌دستی بدون افشای کلید).
    - `/STATUS.md` (تیک‌زدن `اقدام ۵.۱.۲`، به‌روزرسانی شمارنده‌ها به `۲۹ / ۵۹` و `۲ / ۶` در فاز ۵، و تنظیم اقدام بعدی روی `۵.۱.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، HTML `unique=471, missingFa=0, missingEn=0`، سرور `fa=181, en=181`, `persianInEn=0`).
    2. `compile_applet` / `lint_applet`: **PASSED** (`118 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`172 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۵.۱.۳** *(پیاده‌سازی گارد اعتبارسنجی مالکیت `matchId`/`roundNumber` و ایزوله‌سازی کامل بین `solo_pro` و کلاب ۵v۵ همراه تست ضدنشت اسامی کلاب)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۵.۱.۳` و بستن `گام ۵.۱`: گارد مالکیت `matchId`/`roundNumber`، ایزوله‌سازی کامل `solo_pro` (`CS2 Data/strats.json`) از کلاب ۵v۵ (`allowPublicUser: false`) و ضدنشت خودکار اسامی کلاب (`۳۰ / ۵۹` — فاز ۵: `۳ / ۶` · گام ۵.۱ ✅ · `۱۰ / ۲۰` گام ✅):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/server/services/ai-tools/ownership-guard.js` (جدید — بدون وابستگی به barrel `gemini.js` برای حفظ `cycles: 0`):
      - `extractDynamicClubTerms`, `containsClubNameLeak`, `scrubClubLeakText`, `scrubClubLeaksInValue`: شناسایی و پاک‌سازی ایستا و پویا برای نام‌های کلاب (`بهاره`, `فرتنگ`, نام‌های پویای تیم‌های کلاب ۵v۵ و عبارت کلاب‌محور `/api/lobby/strats` / `کلاب ۵v۵` بدون دست‌زدن به شناسه‌ها و متادیتا).
      - `resolveCoachSpacePolicy`: الزام سخت‌گیرانهٔ `allowPublicUser: false` و `isLobbyMember`؛ قفل اجباری `public_user` روی `coachingMode: 'solo_pro'` و مسیر انحصاری `CS2 Data/strats.json`، و علامت‌گذاری `explicitClubTargetRejected: true` هنگام تلاش مستقیم کاربر عمومی یا خارج از کلاب برای دسترسی به فضای کلاب یا ذخیره در `/api/lobby/strats`.
      - `buildAuthorizedCoachMatchCatalog` و `validateCoachActionOwnershipAndScope`: ساخت کاتالوگ مچ‌های مجاز همراه بازهٔ راندهای واقعی `[minRound..maxRound]`، رد مچ‌های نامتعلق (`MATCH_ACCESS_DENIED`), رد مچ‌های کلاب در `solo_pro` یا برای غیرعضو کلاب (`CLUB_ACCESS_FORBIDDEN`)، رد راند خارج از بازه (`ROUND_OUT_OF_MATCH_RANGE`), ممنوعیت مقایسهٔ ترکیبی مچ شخصی و کلاب در `compare_two_matches` (`CROSS_SPACE_COMPARISON_FORBIDDEN`), و رد هر گونه نشت نام کلاب در آرگومان ابزارهای `solo_pro` (`CLUB_LEAK_BLOCKED`).
    - `/server/services/gemini.js`: export دوبارهٔ توابع `ownership-guard.js`، غنی‌سازی `buildProposedActionRecord` با `allowPublicUser: false` و `stratStorageTarget` (`personal_drive` → `CS2 Data/strats.json` یا `club_lobby` → `/api/lobby/strats` فقط برای `isLobbyMember`) و اجرای `validateCoachActionOwnershipAndScope` داخل `processCoachToolCallBatch` پیش از مصرف سقف `<= 3`.
    - `/server/services/ai-context/chat-context.js` و `/server/services/ai-context/trends-comparison.js`: تزریق `dynamicClubTerms` در پاک‌سازی هم‌تیمی‌های پرتکرار، پاک‌سازی بازگشتی کانتکست پرامپت و آرشیو دمو در `solo_pro` برای حذف هر نشت احتمالی از یادداشت‌ها یا نام‌های کلاب، حذف `scopedMatchDemoCoaching` کلاب در حالت غیرکلابی، و حفظ `roundCount` در `sanitizePersonalMatchesInput`.
    - `/server/routes/ai.routes.js`: بررسی `explicitClubTargetRejected` با خطای `HTTP 403` در `/api/ai/chat` و `/api/ai/player-analysis`، بازگرداندن `HTTP 403` (`matchOwnershipForbidden` + بازگشت خودکار سهمیه) هنگام ارسال `scope.matchId` غیرمالک یا کلابی، قفل کردن `read_match_overview`/`read_match_deep` روی آرشیوهای مجاز همان فضا، و عبور خروجی‌های `solo_pro` (`reply`, `proactiveOpener`, `followUps`, `options`, `goalSuggestions`, `proposedActions`, `analysis`) از `scrubClubLeaksInValue`.
    - `/server/locales/registry.js`: افزودن ۳ کلید متقارن `fa/en` (`matchOwnershipForbidden`, `roundOutOfMatchRange`, `clubLeakBlocked` ← `184` کلید سرور).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: هم‌راستاسازی sandbox `[23]` و افزودن بخش **`[105] v5.0 Action 5.1.3 — Match Ownership, Round Bounds & solo_pro vs 5v5 Club Isolation + Anti-Leak`** (تست سیاست، تست واحد مرز راند/مالکیت/مقایسهٔ بین‌فضایی/ضدنشت، شبیه‌سازی کامل `/api/ai/chat` و `/api/ai/player-analysis` بدون هیچ نشت در پرامپت و خروجی، و تأیید `HTTP 403` کاربر عمومی و `HTTP 401` کاربر مهمان روی `POST /api/lobby` و `GET/POST/DELETE /api/lobby/strats`).
    - `/STATUS.md` (بستن `اقدام ۵.۱.۳` و `گام ۵.۱` ✅، به‌روزرسانی شمارنده‌ها به `۳۰ / ۵۹` و `۱۰ / ۲۰` گام، و تنظیم اقدام بعدی روی `۵.۲.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2877, en=2877` در `49` namespace، HTML `unique=471, missingFa=0, missingEn=0`، سرور `fa=184, en=184`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`119 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`, `overview $defs=56`, `deep $defs=34`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`173 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۵.۲.۱** *(شروع گام ۵.۲: رندر کارت‌های اکشن خواندنی/ناوبری داخل `/public/js/components/chat-widget.js` و `/public/js/pages/coach.js` با پاک‌سازی کامل XSS و پرش مستقیم به رادار)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۵.۲.۱`: رندر کارت‌های اکشن خواندنی/ناوبری مربی در `chat-widget.js` و `coach.js`، پاک‌سازی XSS و پرش مستقیم رادار ۲بعدی روی راند/ثانیه (`۳۱ / ۵۹` — فاز ۵: `۴ / ۶` · گام ۵.۲ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/public/js/components/coach-actions.js` (جدید): پیاده‌سازی لیست سفید `READ_NAV_ACTION_TOOLS` (`open_radar_replay`, `highlight_mistake_evidence`, `compare_two_matches`)، اعتبارسنج/نرمال‌ساز دفاعی کلاینت (`normalizeClientCoachAction` / `normalizeClientCoachActions` / `collectCoachNavActionsFromMessages` با رد ابزار جعلی، شناسه‌های ناامن، مقایسهٔ هم‌نام و هرگونه نشت فضای کلاب برای `public_user`)، جدول مقایسهٔ `null`-safe دو مسابقه (`buildCompareMatchesRows` با حفظ `—` برای متریک‌های فاقد داده)، تولید آدرس ایمن SPA (`buildCoachActionTargetUrl`)، رندر کارت‌های پاک‌سازی‌شده با `esc()` و `cleanUntrustedText` (`renderCoachNavActionCardsHtml`) و اجراگر ناوبری `executeCoachNavAction` / `openCompareMatchById`.
    - `/public/js/components/chat-widget.js`: دریافت و ذخیرهٔ `proposedActions[]` هم از رویداد استریم SSE `event: actions` و هم از payload نهایی پاسخ مربی، رندر کارت‌های اکشن زیر حباب دستیار و اتصال کلیک `[data-coach-nav-action-id]` / `[data-coach-compare-open]` با بستن پنل چت هنگام پرش به رادار یا شواهد اشتباه.
    - `/public/js/pages/coach.js`: افزودن بخش `.coach-actions-deck` در نمای `/coach` (همراه گارد سازگاری VM)، اتصال کلیک کارت‌های اکشن و اشتراک روی تغییرات state `'chat'`.
    - `/public/js/pages/matches.js` و `/public/js/pages/matches/matches-views.js`: پشتیبانی کامل از پارامترهای دیپ‌لینک `?tab=radar&replay=1&round=&sec=&focus=` (بازکردن خودکار رادار ۲بعدی تمام‌صفحه روی راند، ثانیهٔ دقیق و بازیکن هدف پس از لود فایل دمو بدون شکستن تست `[56]`) و `?tab=mistakes&round=&mistake=` (برجسته‌سازی `.match-mistake-card.is-highlighted` همراه نشان دوزبانهٔ «تمرکز مربی / Coach Focus» و اسکرول خودکار روی کارت هدف).
    - `/public/css/shell.css`، `/public/css/pages/coach.css` و `/public/css/pages/matches.css`: استایل‌های واکنش‌گرا و کاملاً منطقی (`RTL/LTR`) برای کارت‌های اکشن، جدول مقایسه و کارت اشتباه برجسته‌شده.
    - `/public/i18n/i18n.js`: افزودن `19` کلید متقارن `fa/en` زیر `chat.action*` و `mistakes.coachHighlightBadge` (`2,896` کلید کلاینت در `49` namespace).
    - `/public/sw.js`: افزودن `/js/components/coach-actions.js` به `CORE_ASSETS` و ارتقای `CACHE_NAME` از `v96` به **`cs2-lobby-pwa-v97`**.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[106] v5.0 Action 5.2.1 — Read/Navigation Coach Action Cards & Direct Radar Jump`** (بررسی allowlist، رد ورودی نامعتبر/کلاب، مقایسهٔ `null`-safe، خنثی‌سازی کامل `<script>` و `onerror=` با `esc()`، رندر `chat-widget.js` / `coach.js` / `matches-views.js`، شبیه‌سازی زندهٔ کلیک روی کارت `open_radar_replay` ← `CS2Router.navigate` ← `matches.mount` ← `openRadarFullscreen` روی راند `7` و ثانیهٔ `38`، و قواعد استاتیک CSS منطقی / `SW v97`).
    - `/STATUS.md` (بازکردن `گام ۵.۲` 🟡، تیک‌زدن `اقدام ۵.۲.۱`، به‌روزرسانی شمارنده‌ها به `۳۱ / ۵۹` و `۴ / ۶` در فاز ۵، و تنظیم اقدام بعدی روی `۵.۲.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2896, en=2896` در `49` namespace، HTML `unique=473, missingFa=0, missingEn=0`، سرور `fa=184, en=184`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`120 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`174 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۵.۲.۲** *(اتصال `draw_strat_diagram` به پیش‌نمایش زنده در `/public/js/components/strat-board.js` و کارت‌های تأیید `Human-in-the-Loop` برای `propose_goal` و `propose_practice_todos` با صفر ثبت قبل از کلیک صریح کاربر)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۵.۲.۲`: پیش‌نمایش زندهٔ `draw_strat_diagram` روی تخته تاکتیک و کارت‌های تأیید `Human-in-the-Loop` برای `propose_goal` و `propose_practice_todos` (`۳۲ / ۵۹` — فاز ۵: `۵ / ۶` · گام ۵.۲ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/public/js/components/strat-board.js`: افزودن `convertCoachStratDiagramToBoardDoc` (تبدیل قطعی المان‌های `arrow`, `smoke`, `flash`, `molotov`, `player/token` با مختصات `[0..1024]` و برچسب‌گذاری امن `T1..T5`/`CT1..CT5` بدون افزودن هیچ import جدید)، انتقال پیش‌نویس درون‌حافظه‌ای RAM (`setPendingStratBoardDraft` / `consumePendingStratBoardDraft` / `clearPendingStratBoardDraft` با صفر استفاده از `localStorage`/`sessionStorage`) و گزینهٔ `opts.clipId` / `opts.preview` در `renderStratBoardSvgMarkup` برای جلوگیری از تداخل `clipPath` در پیش‌نمایش‌های هم‌زمان.
    - `/public/js/components/coach-actions.js`: حفظ `READ_NAV_ACTION_TOOLS` بدون تغییر، و افزودن `PROPOSAL_ACTION_TOOLS`، `normalizeCoachProposalAction(s)`، `collectCoachProposalActionsFromMessages`، `renderCoachProposalCardsHtml` (با حفظ `__msgIdx`/`__uiState` پس از نرمال‌سازی)، `patchChatProposalActionState`، `openCoachStratDiagramOnBoard`، `findProposalActionById` و `executeCoachProposalConfirmation` (صفر نوشتن خودکار؛ ذخیره فقط هنگام کلیک صریح کاربر: `draw_strat_diagram` → `CS2 Data/strats.json` یا `/api/lobby/strats` منحصراً برای اعضای تأییدشدهٔ کلاب؛ `propose_goal` → `rpc('playerSaveGoal')` + `/users/{uid}/goals`؛ `propose_practice_todos` → `addPracticeTodos` و `/users/{uid}/todos`).
    - `/public/js/components/chat-widget.js` و `/public/js/pages/coach.js`: نمایش کارت‌های پیشنهادی `Human-in-the-Loop` در کنار کارت‌های ناوبری، دریافت و نگهداری `actionStates: {}`، و اتصال رویدادهای `[data-coach-proposal-confirm]`، `[data-coach-proposal-open-board]`، `[data-coach-proposal-dismiss]` و `[data-coach-todo-toggle]` با صفر نوشتن در لحظهٔ دریافت یا رندر.
    - `/public/js/pages/lineups.js` و `/public/js/lobby/strats.js`: دریافت و نمایش پیش‌نویس ذخیره‌نشدهٔ RAM از `consumePendingStratBoardDraft('personal' | 'club_lobby')` هنگام باز کردن استراتژی روی تخته تاکتیک (`!isLobbyReadOnly()` برای فضای کلاب).
    - `/public/i18n/i18n.js`: افزودن کلیدهای متقارن `fa/en` زیر `chat.prop*` و `goal.metric_*` تکمیلی (`2,932` کلید کلاینت در `49` namespace).
    - `/public/css/shell.css`: افزودن استایل‌های واکنش‌گرا و کاملاً منطقی (`RTL/LTR`) برای کارت‌های پیشنهادی، پیش‌نمایش `SVG`، مشخصات هدف و چک‌لیست انتخابی تمرین‌ها بدون هیچ ویژگی فیزیکی `left/right`.
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `v97` به **`cs2-lobby-pwa-v98`**.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[107] v5.0 Action 5.2.2 — Human-in-the-Loop Proposal Cards`** (مبدل `draw_strat_diagram`، یکتایی `clipId`، handoff حافظهٔ RAM، رد دسترسی کلاب برای `public_user`، صفر نوشتن قبل از کلیک، انتقال به `/lineups?tab=board`، ذخیرهٔ استراتژی در Drive، ذخیرهٔ هدف در `/api/player/goal` + `/users/{uid}/goals`، تیک‌خوردن انتخابی تمرین در `/users/{uid}/todos`، رد پیشنهاد `dismiss`، امنیت XSS و `SW v98`).
    - `/STATUS.md` (تیک‌زدن `اقدام ۵.۲.۲`، به‌روزرسانی شمارنده‌ها به `۳۲ / ۵۹` و `۵ / ۶` در فاز ۵، و تنظیم اقدام بعدی روی `۵.۲.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2932, en=2932` در `49` namespace، HTML `unique=473, missingFa=0, missingEn=0`، سرور `fa=184, en=184`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`120 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`175 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۵.۲.۳** *(تکمیل کلیدهای `fa/en` در `i18n.js` و `server/locales/registry.js`، بررسی و ارتقای نهایی `CACHE_NAME` در `/public/sw.js`، تست‌های قراردادی تکمیلی ابزارهای AI و بستن کامل فاز ۵)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۵.۲.۳` و بستن رسمی `فاز ۵` (`مربی هوشمند عاملی — Coach Action Engine`) (`۳۳ / ۵۹` — فاز ۵: `۶ / ۶` ✅ · `۱۲ / ۲۰` گام ✅):**
  - **فایل‌های تغییریافته:**
    - `/public/i18n/i18n.js`: افزودن `17` کلید متقارن `fa/en` زیر `chat` برای دسته‌بندی تمرین‌ها (`propTodoCat_*` شامل ۹ دسته)، اولویت‌ها (`propTodoPrio_high/medium/low`)، `propTodosPrioText`، `propGoalEvalNote`، `propErrInvalid`، `propErrSaveFailed` و `propErrUnsupported` (رسیدن به **`2,949` کلید کلاینت** در `49` namespace با صفر اختلاف `fa/en`).
    - `/server/locales/registry.js`: افزودن `4` کلید متقارن `fa/en` (`coachActionProposalOnly`, `coachActionLimitReached`, `coachActionInvalidArgs`, `coachActionConfirmedOnly` — رسیدن به **`188` کلید سرور** با صفر اختلاف `fa/en` و صفر فارسی در متن `en`).
    - `/public/js/components/coach-actions.js`: انتقال تمام برچسب‌های باقی‌ماندهٔ دسته‌بندی/اولویت تمرین، یادداشت بازهٔ ارزیابی هدف و پیام‌های خطا به `trChat(...)`.
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `v98` به **`cs2-lobby-pwa-v99`** (پوشش ۱۰۰٪ تمام `48` فایل runtime داخل `/public/js/`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[108] v5.0 Action 5.2.3 — Phase 5 Closing Gate`** (تطابق ۱۰۰٪ ۶ ابزار allowlist بین سرور و کلاینت، تطابق کامل کلیدهای `fa/en` کلاینت و سرور، پوشش ۱۰۰٪ `SW v99`، صفر چرخهٔ import `cycles: 0` در ۱۱۵ فایل runtime، صفر واژهٔ ممنوعهٔ «لابی»، صفر ذخیره در `localStorage`/`sessionStorage` و صفر نشت کلاب در رندر `public_user`).
    - `/STATUS.md` (تیک‌زدن `اقدام ۵.۲.۳`، بستن `گام ۵.۲` ✅ و `فاز ۵` ✅، به‌روزرسانی شمارنده‌ها به `۳۳ / ۵۹` و `۱۲ / ۲۰` گام، و تنظیم اقدام بعدی روی `۶.۱.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2949, en=2949` در `49` namespace، HTML `unique=473, missingFa=0, missingEn=0`، سرور `fa=188, en=188`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`120 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`176 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`10 pass, 0 fail, 90 expect()`**).
  - **اقدام عملی بعدی: اقدام ۶.۱.۱** *(شروع فاز ۶ با تأیید گزینهٔ A صف معلق رمزنگاری‌شده `pending_imports` + قرارداد `/server/services/providers/contract.js` و تست قوانین امنیت)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۶.۱.۱` (شروع `فاز ۶` / `گام ۶.۱`): تأیید معماری گزینهٔ A (`pending_imports` با `TTL 7 روز` بدون Refresh Token گوگل)، قرارداد `/server/services/providers/contract.js` و قواعد امنیت Firestore (`۳۴ / ۵۹` — فاز ۶: `۱ / ۶` · گام ۶.۱ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/server/services/providers/contract.js` (جدید — بدون هیچ `import` محلی یا خارجی، `cycles: 0`): تعریف `SYNC_STORAGE_ARCHITECTURE` (قفل روی **گزینهٔ A** با `storesDriveRefreshToken: false`، `storesDriveAccessToken: false` و `ttlDays: 7`)، لیست ۶ ارائه‌دهنده (`steam`, `faceit`, `esea`, `renown`, `gamersclub`, `esportal`) و `4` سطح پشتیبانی (`official_api`, `via_partner`, `partner_required`, `manual_import`)، اعتبارسنج `validateProviderAdapter` / `assertValidProviderAdapter`، نرمال‌ساز ضد-SSRF دامنه‌ها (`normalizeProviderHostnameAllowlist`)، آشکارساز کلیدها و الگوهای توکن ممنوعه (`containsForbiddenDriveOrApiSecret` شامل `1//...`, `ya29....`, `AIza...`, `CSGO-...`, auth code)، کنترل انقضای ۷روزه (`buildPendingImportExpiresAt`, `isPendingImportExpired`) و سازنده/اعتبارسنج سخت‌گیرانهٔ `createPendingImportDescriptor` / `validatePendingImportRecord`.
    - `/firebase-blueprint.json`: افزودن موجودیت `PendingImportRecord` و مسیر `/users/{uid}/pending_imports/{importId}` هم‌تراز با `contract.js` و `firestore.rules` (سقف `ct: 32768`, `sourceSha256`, `replaySizeBytes`, `expiresAt` و بدون هرگونه فیلد توکن Drive یا کلید API).
    - `/firestore.rules`: افزودن `isValidPendingImport(data, uid, importId)` و بلوک `match /pending_imports/{importId}` با ایزوله‌سازی کامل مالکیت (`get` مالک/ادمین، `list` مقید به `resource.data.ownerUid == uid`)، الزام `status == 'pending'` و `expiresAt <= request.time + duration.value(7, 'd')` در `create`، قفل تغییرناپذیری `id/ownerUid/provider/externalMatchKey/createdAt/expiresAt` و قفل وضعیت پایانی (`transferred`/`expired`) همراه `affectedKeys().hasOnly(['status', 'errorCode', 'updatedAt'])` برای مالک در `update`.
    - `/firestore.rules.test.ts`: افزودن بررسی `isValidPendingImport(` به ممیزی استاتیک و تست جدید **`Pillar 8c`** (`11 pass, 0 fail, 127 expect()`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[109] v5.0 Action 6.1.1 — ProviderAdapter Contract & Option A Encrypted pending_imports Queue`** (تأیید قفل گزینهٔ A، اعتبارسنجی آداپترهای سالم/ناقص/دارای راز/SSRF، رد توکن Drive و فیلد سایه و TTL بالای ۷ روز، هم‌ترازی blueprint/rules و صفر وابستگی/نشت کلاب).
    - `/STATUS.md` (بازکردن `فاز ۶` 🟡 و `گام ۶.۱` 🟡، تیک‌زدن `اقدام ۶.۱.۱`، به‌روزرسانی شمارنده‌ها به `۳۴ / ۵۹` و تنظیم اقدام بعدی روی `۶.۱.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2949, en=2949` در `49` namespace، HTML `unique=473, missingFa=0, missingEn=0`، سرور `fa=188, en=188`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`121 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`177 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    6. `DeployRules` / `deploy_firebase`: خطای مجوز سمت پلتفرم (`The caller does not have permission`)؛ قوانین به‌صورت محلی با `eslint firestore.rules` و تست‌ها تأیید شده‌اند و هنگام دسترسی مالک پروژه باید منتشر شوند.
  - **اقدام عملی بعدی: اقدام ۶.۱.۲** *(انتقال `steam-sync.js` و `faceit.js` پشت `providers/steam.js` و `providers/faceit.js` + پشتیبانی رسمی `ESEA` از طریق فیلتر سازمان‌دهنده/رقابت API فِیس‌ایت)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۶.۱.۲`: انتقال `Steam` و `FACEIT` پشت آداپترهای استاندارد + فعال‌سازی پشتیبانی رسمی لیگ `ESEA` (`via_partner`) (`۳۵ / ۵۹` — فاز ۶: `۲ / ۶` · گام ۶.۱ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/server/services/providers/steam.js` (جدید): پیاده‌سازی `steamProviderAdapter` / `createSteamProviderAdapter` (`id: 'steam'`, `supportTier: 'official_api'`) منطبق بر `contract.js` با اتصال مستقیم به `steam.js` و `steam-sync.js` (`resolveAccount`, `fetchNewMatches`, `resolveDemoDownload`, `fetchScoreboardFallback -> null`).
    - `/server/services/providers/faceit.js` (جدید): پیاده‌سازی `faceitProviderAdapter` / `createFaceitProviderAdapter` (`id: 'faceit'`, `supportTier: 'official_api'`) منطبق بر `contract.js` با حفظ کامل گارد ضد-SSRF و `toFaceitScoreboardSummary` برای نگهداری خلاصهٔ امتیاز در حالت `demo_expired`.
    - `/server/services/providers/esea.js` (جدید): پیاده‌سازی `eseaProviderAdapter` / `createEseaProviderAdapter` (`id: 'esea'`, `supportTier: 'via_partner'`) روی زیرساخت `FACEIT` با فیلتر `isEseaFaceitMatch` / `filterEseaFaceitMatches` (نام رقابت/سازمان‌دهندهٔ `ESEA` و override اختیاری `FACEIT_ESEA_ORGANIZER_ID`) و برچسب‌گذاری `externalMatchKey: esea:<id>` در کنار `faceitExternalMatchKey: faceit:<id>` برای deduplication بین‌آداپتری.
    - `/server/services/faceit.js`: افزودن فیلدهای اختیاری و سازگار با گذشته (`competitionId`, `organizerId`, `organizerName`) به `normalizeFaceitMatchHistoryItem`.
    - `/server/services/auto-sync.js`: هدایت کشف و رزولوشن `FACEIT` و `ESEA` از مسیر آداپترهای جدید، افزودن `seenFaceitInfraMatchIds` جهت جلوگیری از دانلود تکراری یک مسابقه در همان اجرا، و اعمال `validateFaceitDemoDownloadUrl` روی هر دو `faceit` و `esea` با حفظ ۱۰۰٪ سازگاری مسیرهای قبلی `/api/sync/*`.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[110] v5.0 Action 6.1.2 — Steam, FACEIT & ESEA (via_partner) Provider Adapters`** (تأیید قرارداد ۳ آداپتر، رفتار mock شده بدون شبکه، فیلتر `ESEA` و `FACEIT_ESEA_ORGANIZER_ID`، `scoreboard fallback`، ضد-SSRF، سیم‌کشی `auto-sync.js`، صفر واژهٔ ممنوعه و `cycles: 0`).
    - `/STATUS.md` (تیک‌زدن `اقدام ۶.۱.۲`، به‌روزرسانی شمارنده‌ها به `۳۵ / ۵۹` و `۲ / ۶` در فاز ۶، و تنظیم اقدام بعدی روی `۶.۱.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2949, en=2949` در `49` namespace، HTML `unique=473, missingFa=0, missingEn=0`، سرور `fa=188, en=188`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`124 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`178 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
  - **اقدام عملی بعدی: اقدام ۶.۱.۳** *(زمان‌بند پس‌زمینهٔ کم‌مصرف polling با rate-limit/backoff + وب‌هوک اختیاری `POST /api/sync/webhooks/faceit` با امضای `HMAC`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۶.۱.۳` و بستن رسمی `گام ۶.۱` (`همگام‌سازی بی‌کلیک امن و آداپترهای Steam / FACEIT / ESEA`) (`۳۶ / ۵۹` — فاز ۶: `۳ / ۶` · گام ۶.۱ ✅ · `۱۳ / ۲۰` گام ✅):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/server/services/sync-scheduler.js` (جدید): پیاده‌سازی زمان‌بند پس‌زمینهٔ کم‌مصرف `createSyncPollingScheduler` (`syncPollingScheduler` با `maxUsersPerTick = 5`، `minUserIntervalMs = 10m`، backoff نمایی `2m -> ... -> 6h`، ریست در موفقیت، `.unref()` و `scheduleWebhookTrigger`) + تأیید fail-closed امضای `HMAC-SHA256` (`computeFaceitWebhookHmac` / `verifyFaceitWebhookSignature` با `crypto.timingSafeEqual`، کدهای `503`/`400`/`401` و گارد اختلاف زمان `300s`) + فیلتر رویدادهای تمام‌شدهٔ CS2 و تشخیص `ESEA` (`extractFaceitWebhookEvent` همراه گارد prototype pollution) + کش محدود ۲۴ساعتهٔ `createWebhookDedupeCache` (`maxEntries = 5000`).
    - `/server/routes/sync.routes.js`: ثبت `POST /api/sync/webhooks/faceit` با rate-limit اختصاصی (`60/min` در هر IP)، تأیید `req.rawBody` با HMAC، پاسخ `200 ignored` برای رویدادهای غیرمرتبط، `200 duplicate_skipped` برای تحویل تکراری و فراخوانی `onFaceitWebhookMatch` برای رویداد جدید معتبر.
    - `/server/services/sync-vault.js`: افزودن `listActiveSyncVaultUserUids()` جهت بازگرداندن صرفاً شناسه‌های مبهم (`uid`) کاربران دارای Auto-Sync فعال بدون افشای هیچ رازی.
    - `/server/config/env.js`: افزودن `getFaceitWebhookSecret()`، `SYNC_POLLING_ENABLED` (پیش‌فرض `false`) و `SYNC_POLLING_INTERVAL_MS` (محدود `60_000..86_400_000` با پیش‌فرض `15m`).
    - `/.env.example`: افزودن متغیرهای اختیاری خالی و مرتب‌شدهٔ الفبایی `FACEIT_WEBHOOK_SECRET=`، `SYNC_POLLING_ENABLED=` و `SYNC_POLLING_INTERVAL_MS=` (هم‌نام‌سازی کامل با `server/config/env.js` و `sync-scheduler.js` جهت عبور تست مرتب‌سازی الفبایی `[۱۰۱]` و `[۱۱۱]`).
    - `/server.js`: افزودن قلاب `verify` در `express.json` برای نگهداری `req.rawBody` منحصراً روی `/api/sync/webhooks/*`، راه‌اندازی مشروط `syncPollingScheduler.start()` تنها در `shouldRunQueueWorker(APP_ROLE) && SYNC_POLLING_ENABLED` و توقف تمیز در `SIGINT`/`SIGTERM`.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[111] v5.0 Action 6.1.3 — Background Sync Polling Scheduler & FACEIT HMAC Webhook`** (تست HMAC `503`/`401`/`200`، گارد اختلاف زمان، شبیه‌سازی کامل مسیر HTTP وب‌هوک، تشخیص `esea`، رد تکراری، رد prototype pollution، rate-limit/backoff زمان‌بند، صفر راز در `.env.example`، اتصال `server.js` و صفر واژهٔ ممنوعه/کلاب).
    - `/STATUS.md` (تیک‌زدن `اقدام ۶.۱.۳`، بستن `گام ۶.۱` ✅، به‌روزرسانی شمارنده‌ها به `۳۶ / ۵۹` و `۱۳ / ۲۰` گام، و تنظیم اقدام بعدی روی `۶.۲.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2949, en=2949` در `49` namespace، HTML `unique=473, missingFa=0, missingEn=0`، سرور `fa=188, en=188`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`125 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`179 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
  - **اقدام عملی بعدی: اقدام ۶.۲.۱** *(ثبت آداپترهای استاندارد `providers/renown.js`، `providers/gamersclub.js` و `providers/esportal.js` در `providers/registry.js` با برچسب صادقانهٔ `partner_required | manual_import` و گارد ضد-SSRF)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۶.۲.۱` (شروع `گام ۶.۲`): آداپترهای `Renown`، `Gamers Club` و `Esportal` + رجیستری واحد `providers/registry.js` (`۳۷ / ۵۹` — فاز ۶: `۴ / ۶` · گام ۶.۲ 🟡):**
  - **فایل‌های ساخته‌شده/تغییریافته:**
    - `/server/services/providers/partner-utils.js` (جدید): پیاده‌سازی `isHostnameInProviderAllowlist`، `validateProviderDemoUrlWithAllowlist` (`https:` اجباری، رد credentials/ports/localhost/IP/DNS خصوصی) و کارخانهٔ `createPartnerPendingProviderAdapter` با صفر اسکرپینگ و پاسخ صادقانهٔ `partner_required` / `manual_import_only`.
    - `/server/services/providers/renown.js` (جدید): `id: 'renown'`، `supportTier: 'partner_required'`، دامنه‌های رسمی `renown.gg` و `*.renown.gg`، بررسی کلید اختیاری `RENOWN_API_KEY` و تشخیص برچسب آپلود دستی `renown`.
    - `/server/services/providers/gamersclub.js` (جدید): `id: 'gamersclub'`، `supportTier: 'partner_required'`، دامنه‌های رسمی `gamersclub.com.br` و `*.gamersclub.com.br`، بررسی کلید اختیاری `GAMERSCLUB_API_KEY` و تشخیص برچسب آپلود دستی `gamersclub`.
    - `/server/services/providers/esportal.js` (جدید): `id: 'esportal'`، `supportTier: 'manual_import'`، دامنه‌های رسمی `esportal.com` و `*.esportal.com` و تشخیص برچسب آپلود دستی `esportal`.
    - `/server/services/providers/registry.js` (جدید): ثبت و اعتبارسنجی هر ۶ آداپتر (`steam`, `faceit`, `esea`, `renown`, `gamersclub`, `esportal`)، خروجی بدون راز `listProviderStatuses({ locale })`، تشخیص قطعی مبدا آپلود `detectDemoSourceProvider(...)` و گارد واحد `validateProviderDemoUrl(providerId, rawUrl, opts)`.
    - `/server/routes/demo.routes.js`: اتصال `detectDemoSourceProvider` روی `/upload/init` برای برچسب‌گذاری `job.syncSource` در آپلودهای دستی لیگ‌ها بدون تغییر رفتار فایل‌های عمومی.
    - `/server/locales/registry.js`: افزودن `3` کلید متقارن `fa/en` (`providerPartnerKeyMissing`, `providerManualImportOnly`, `providerSsrfHostBlocked` — رسیدن به **`191` کلید سرور**).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[112] v5.0 Action 6.2.1 — Partner/Manual League Adapters & Provider Registry`** (اعتبارسنجی هر ۶ آداپتر، پیام‌های دوزبانهٔ نبود کلید شریک/آپلود دستی، صفر راز در `listProviderStatuses`، صفر اسکرپینگ، رد SSRF/HTTP/IP/credentials/ports، تشخیص مبدا آپلود، `demo.routes.js` و `cycles: 0`).
    - `/STATUS.md` (بازکردن `گام ۶.۲` 🟡، تیک‌زدن `اقدام ۶.۲.۱`، به‌روزرسانی شمارنده‌ها به `۳۷ / ۵۹` و `۴ / ۶` در فاز ۶، و تنظیم اقدام بعدی روی `۶.۲.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2949, en=2949` در `49` namespace، HTML `unique=473, missingFa=0, missingEn=0`، سرور `fa=191, en=191`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`130 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`180 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
  - **اقدام عملی بعدی: اقدام ۶.۲.۲** *(ارتقای پنل تنظیمات `settings-tabs.js` و نوار `auto-sync-bar.js` برای انتقال بی‌کلیک `pending_imports` به Drive و فهرست وضعیت هر ۶ لیگ)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۶.۲.۲`: نمایش انتقال بی‌کلیک `pending_imports` در نوار همگام‌سازی و فهرست مسطح ۶ لیگ در تنظیمات (`۳۸ / ۵۹` — فاز ۶: `۵ / ۶` · گام ۶.۲ 🟡):**
  - **فایل‌های تغییریافته:**
    - `/server/services/auto-sync.js`: افزودن `providers: listProviderStatuses({ locale })` (بدون افشای هیچ رازی) و خلاصهٔ `pendingImports` (`mode`, `count`, `transferredCount`, `ttlDays: 7`, `storesDriveRefreshToken: false`) به `getUserSyncStatus`.
    - `/public/js/pages/settings.js`: نگهداری و هیدراتاسیون `syncState.providers` و `syncState.pendingImports` از پاسخ `/api/sync/status`.
    - `/public/js/pages/settings/settings-tabs.js`: حفظ کامل کارت‌های جمع‌شوندهٔ `Steam` و `FACEIT`، افزودن یادداشت فشردهٔ وضعیت صف رمزنگاری‌شدهٔ `pending_imports` به نوار امنیتی موجود و افزودن کارت فهرست مسطح بدون باکس اضافهٔ `Supported Leagues & Sync Status` برای هر ۶ لیگ (`Steam`, `FACEIT`, `ESEA`, `Renown`, `Gamers Club`, `Esportal`) همراه برچسب صادقانهٔ وضعیت پشتیبانی و `esc()`.
    - `/public/js/components/auto-sync-bar.js`: پشتیبانی نمایشی از برچسب هر ۶ لیگ (`PROVIDER_DISPLAY_LABELS`) و افزودن ردیف خطی و تمیز `.autosync-pending-handoff` برای نمایش وضعیت انتقال بی‌کلیک بازی‌های آمادهٔ صف `pending_imports` به پوشهٔ `CS2 Data` گوگل درایو.
    - `/public/css/pages/settings.css` و `/public/css/shell.css`: استایل‌های مسطح با خطوط جداکننده و ویژگی‌های کاملاً منطقی `RTL/LTR` (صفر `left/right` فیزیکی).
    - `/public/i18n/i18n.js`: افزودن `20` کلید متقارن `fa/en` زیر namespace جدید `sync` (`fa=2969, en=2969` در `50` namespace).
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `v99` به **`cs2-lobby-pwa-v100`**.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: اصلاح regex سه‌رقمی نسخهٔ SW در تست **`[۳۶]`** (`swVer36 >= 57` برای سازگاری با `v100+`) و افزودن بخش **`[113] v5.0 Action 6.2.2 — Pending Imports Zero-Click UI & 6-League Provider List`**.
    - `/STATUS.md` (تیک‌زدن `اقدام ۶.۲.۲`، به‌روزرسانی شمارنده‌ها به `۳۸ / ۵۹` و `۵ / ۶` در فاز ۶، و تنظیم اقدام بعدی روی `۶.۲.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2969, en=2969` در `50` namespace، HTML `unique=493, missingFa=0, missingEn=0`، سرور `fa=191, en=191`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`130 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`181 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
  - **اقدام عملی بعدی: اقدام ۶.۲.۳** *(گیت پایانی فاز ۶: ممیزی نهایی کلیدهای `fa/en`، ارتقای نهایی `sw.js`، پوشش کامل تست قراردادی `ProviderAdapter`/HMAC و بستن رسمی فاز ۶)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۶.۲.۳` و بستن رسمی `فاز ۶` (`همگام‌سازی خودکار بی‌کلیک و ProviderAdapter لیگ‌ها`) (`۳۹ / ۵۹` — فاز ۶: `۶ / ۶` ✅ · `۱۴ / ۲۰` گام ✅):**
  - **فایل‌های تغییریافته:**
    - `/server/locales/registry.js`: افزودن `3` کلید متقارن `fa/en` برای پاسخ‌های وب‌هوک (`syncWebhookSecretMissing`, `syncWebhookInvalidSig`, `syncWebhookDuplicateSkipped` — رسیدن به **`194` کلید سرور**).
    - `/public/i18n/i18n.js`: افزودن `2` کلید متقارن `fa/en` تکمیلی زیر `sync` (`providerHintOptionA`, `providerTagManual` — رسیدن به **`2,971` کلید کلاینت** در `50` namespace).
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `v100` به **`cs2-lobby-pwa-v101`** (پوشش ۱۰۰٪ تمام **`48/48`** فایل `/public/js/**/*.js`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[114] v5.0 Action 6.2.3 — Phase 6 Closing Gate`** (تطابق ۶ آداپتر `ProviderAdapter` و توزیع `2 official_api / 1 via_partner / 2 partner_required / 1 manual_import`، قفل گزینهٔ A با صفر توکن Drive، اعتبارسنجی fail-closed `HMAC-SHA256` و `timingSafeEqual`، تقارن کلیدهای `fa/en` کلاینت و سرور، پوشش ۱۰۰٪ `SW v101`، **`cycles: 0`** در `125` فایل runtime، صفر واژهٔ ممنوعه/کلاب و صفر ذخیره در `localStorage`/`sessionStorage`).
    - `/STATUS.md` (تیک‌زدن `اقدام ۶.۲.۳`، بستن `گام ۶.۲` ✅ و `فاز ۶` ✅، به‌روزرسانی شمارنده‌ها به `۳۹ / ۵۹` و `۱۴ / ۲۰` گام، و تنظیم اقدام بعدی روی `۷.۱.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=2971, en=2971` در `50` namespace، HTML `unique=493, missingFa=0, missingEn=0`، سرور `fa=194, en=194`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`130 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`182 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
  - **اقدام عملی بعدی: اقدام ۷.۱.۱** *(شروع فاز ۷: ساخت `/public/js/components/share-card-export.js` با الگوی Canvas2D برای دانلود یک‌کلیکی کارت نتیجهٔ مسابقه و خلاصهٔ فصل/۱۰ بازی به‌صورت JPEG)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۷.۱.۱`: ساخت موتور مشترک خروجی JPEG کارت‌های اشتراک‌گذاری (`share-card-export.js`) و اتصال یک‌کلیکی در `/matches` و `/dashboard` (`۴۰ / ۵۹` — فاز ۷: `۱ / ۶` · گام ۷.۱ 🟡):**
  - **فایل‌های جدید و تغییریافته:**
    - `/public/js/components/share-card-export.js` (جدید): موتور مشترک Canvas2D با الگوی ثابت‌شده (`scale = 2`, `outerPad = 14`, `quality = 0.94`, لود امن تصویر با `crossOrigin = 'anonymous'`، پشتیبانی کامل `RTL/LTR` دوزبانه `fa/en` و مدیریت خطای امن مرورگر بدون `localStorage`/`sessionStorage`/`window.alert`/`confirm`/`open`). شامل ۳ سازندهٔ خالص و `null`-safe:
      1. `buildMatchShareCardData` (کارت نتیجهٔ مسابقه شخصی با `MatchMind Rating`, `ADR`, `K/D/A`, `HS%`, `Aim Rating`, `Best Flash`).
      2. `buildSeasonShareCardData` (کارت خلاصهٔ فصل/۱۰ بازی اخیر همراه نمودار `sparkline`، رکورد برد/باخت، قوی‌ترین و ضعیف‌ترین متریک واقعی).
      3. `buildClubComparisonCardData` (قالب کاملاً ایزولهٔ مقایسهٔ کلاب ۵v۵ با حفظ رنگ‌های ثابت `#B4F71E` بهاره و `#E52131` فرتنگ فقط در `workspace: 'club_lobby'`).
    - `/public/js/pages/matches/matches-views.js` و `/public/js/pages/matches.js`: افزودن دکمهٔ یک‌کلیکی `data-matches-action="export-match-jpeg"` کنار `ask-match-coach` در هدر جزئیات مسابقه و اتصال به `exportMatchShareCardJpeg`.
    - `/public/js/pages/dashboard.js`: افزودن دکمهٔ یک‌کلیکی `data-dash-action="export-season-jpeg"` در هدر داشبورد (فقط در صورت وجود مسابقه) و اتصال به `exportSeasonShareCardJpeg`.
    - `/public/i18n/i18n.js`: افزودن `29` کلید متقارن `fa/en` زیر namespace جدید `shareCard` (رسیدن به **`3,000` کلید کلاینت** در `51` namespace).
    - `/public/sw.js`: ثبت `'/js/components/share-card-export.js'` در `CORE_ASSETS` و ارتقای `CACHE_NAME` از `v101` به **`cs2-lobby-pwa-v102`** (پوشش ۱۰۰٪ `49/49` فایل `/public/js/`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[115] v5.0 Action 7.1.1 — Share Card JPEG Export`** (بررسی سازنده‌های داده، `null`-safety، ایزوله‌سازی رنگ‌های `#B4F71E`/`#E52131`، رندر mock Canvas2D با `scale=2`/`pad=14`/`RTL`, اتصال UI، `i18n`, `SW v102` و نبود `لابی`/راز).
    - `/STATUS.md` (تیک‌زدن `اقدام ۷.۱.۱`، باز کردن `فاز ۷` 🟡 و `گام ۷.۱` 🟡، به‌روزرسانی شمارنده به `۴۰ / ۵۹` و `۱ / ۶` در فاز ۷، و تنظیم اقدام بعدی روی `۷.۱.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3000, en=3000` در `51` namespace، HTML `unique=495, missingFa=0, missingEn=0`، سرور `fa=194, en=194`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`131 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`183 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    6. گراف importها: **`runtimeFiles: 126, cycles: 0, publicJs: 49, missingSw: 0`**.
  - **اقدام عملی بعدی: اقدام ۷.۱.۲** *(پیاده‌سازی ابزار اسکاوتینگ حریف / ضد‌تاکتیک کاملاً ایزوله در فضای شخصی `CS2 Data` و کلاب ۵v۵ `sheets-store` با `null`-safe در `< 3` بازی)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۷.۱.۲`: اسکاوتینگ حریف / ضد‌تاکتیک کاملاً ایزوله در فضای شخصی (`CS2 Data`) و کلاب ۵v۵ (`sheets-store`) (`۴۱ / ۵۹` — فاز ۷: `۲ / ۶` · گام ۷.۱ 🟡):**
  - **فایل‌های جدید و تغییریافته:**
    - `/public/js/components/opponent-scouting.js` (جدید — فقط فضای شخصی): تحلیل حریفان تکراری صرفاً از `CS2 Data` خود کاربر (`relation === 'enemy'` با حذف قطعی `self`/`teammate`)، گروه‌بندی با `steamId64` (یا fallback نام)، کاملاً `null`-safe در `< 3` بازی (`status: 'insufficient_sample'`, تمام آمارها `null` و `counter_tactics: []`)، استخراج مپ‌های محبوب، تفکیک CT/T، مناطق پرتکرار کیل/مرگ به‌صورت تفکیک‌شده روی `(map, side, callout)` از `deep.json` و ۱–۲ ضد‌تاکتیک مستند؛ صفر استفاده از `localStorage`/`sessionStorage`، صفر نام تیم‌ها/«لابی» و پاک‌سازی کامل HTML با `esc()`.
    - `/server/services/club-scouting.js` (جدید — فقط کلاب ۵v۵): تحلیل تیم و بازیکن حریف بر پایهٔ `sheets-store` و بازاستفادهٔ `computeLobbyTacticalAnalysis` با `CLUB_MIN_SCOUT_GAMES = 3`، کاملاً `null`-safe در `< 3` بازی، بدون هیچ import یا ارجاع به Drive شخصی.
    - `/server/routes/lobby.routes.js`: افزودن `GET` و `POST /api/lobby/scouting` با قفل `requireAdminOrPlayer(..., { allowPublicUser: false })` (رد `401` برای مهمان و `403` برای کاربر عمومی).
    - `/public/js/lobby/teams.js` و `/public/css/pages/lobby.css`: بخش اسکاوتینگ کلاب با حالت قفل‌شده (`data-club-scout-state="locked"` بدون ارسال درخواست شبکه در حالت `readOnly`)، انتخاب تیم/بازیکن، کلاس `dir-ltr` صرفاً روی `<span>` داخلی (نه `<td>`) و استایل منطقی RTL/LTR با تم Obsidian & Champagne Gold و رنگ‌های ایزولهٔ تیم‌ها داخل `lobby.css`.
    - `/public/js/pages/matches/matches-views.js`، `/public/js/pages/matches.js` و `/public/css/pages/matches.css`: تب سوم `اسکاوتینگ حریف` (`data-archive-view="scouting"` و `?view=scouting`)، جست‌وجو/مرتب‌سازی/اسکن از کش حافظهٔ `DRIVE_JSON_CACHE`، اتصال `ask-coach` شخصی و استایل منطقی بدون `border-radius` قرصی (اصلاح `.scout-badge` به `--r-xs`).
    - `/public/i18n/i18n.js`: افزودن `44` کلید متقارن `fa/en` زیر namespace جدید `opponentScouting` (**`3,044` کلید کلاینت** در `52` namespace).
    - `/server/locales/registry.js`: افزودن `3` کلید متقارن `fa/en` (**`197` کلید سرور**).
    - `/public/sw.js`: ثبت `'/js/components/opponent-scouting.js'` در `CORE_ASSETS` و ارتقای `CACHE_NAME` از `v102` به **`cs2-lobby-pwa-v103`** (پوشش ۱۰۰٪ `50/50` فایل `/public/js/`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[116] v5.0 Action 7.1.2 — Isolated Opponent Scouting & Counter-Tactics`** (آزمون محاسبهٔ شخصی `>= 3` شامل تفکیک `(map, side, callout)` روی Mirage/Inferno، `null`-safe `< 3`، گزارش تیم/بازیکن کلاب، قفل `allowPublicUser: false` روی `GET` و `POST`، نبود `<td dir-ltr>`، ایزوله‌سازی مطلق دو فضا، `i18n` و `SW v103`).
    - `/STATUS.md` (تیک‌زدن `اقدام ۷.۱.۲`، به‌روزرسانی شمارنده‌ها به `۴۱ / ۵۹` و `۲ / ۶` در فاز ۷ و تنظیم اقدام بعدی روی `۷.۱.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3044, en=3044` در `52` namespace، HTML `unique=496, missingFa=0, missingEn=0`، سرور `fa=197, en=197`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`133 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`184 passed, 0 baseline warnings, 0 failed`**).
    4. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    5. گراف importها: **`runtimeFiles: 128, cycles: 0, publicJs: 50, missingSw: 0`**.
    6. `compile_applet` & `lint_applet`: **PASSED**.
  - **اقدام عملی بعدی: اقدام ۷.۱.۳** *(تولیدکنندهٔ برنامهٔ تمرین هفتگی بر اساس ۳ اشتباه پرتکرار `Mistake Finder` + ضعیف‌ترین متریک ایم کالیبره‌شده با کارت تأیید برای افزودن یک‌جای تسک‌های ۷روزه به `To-Do List` داشبورد و اتصال به ذخیره/Undo)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۷.۱.۳` و بستن `گام ۷.۱`: تولیدکنندهٔ برنامهٔ تمرین هفتگی ۷روزه با اتصال واقعی به ذخیره و Undo دسته‌ای `To-Do List` (`۴۲ / ۵۹` — فاز ۷: `۳ / ۶` · `۱۵ / ۲۰` گام ✅):**
  - **فایل‌های جدید و تغییریافته:**
    - `/public/js/components/weekly-practice-plan.js` (جدید — فقط فضای شخصی): محاسبهٔ ۳ اشتباه پرتکرار از ۸ کد `Mistake Finder` + ضعیف‌ترین متریک ایم کالیبره‌شده از ۴ متریک `rank-engine.js` با رعایت سخت‌گیرانهٔ `ttd_confidence` (نادیده‌گرفتن TTD با اطمینان پایین/ناموجود)، ساخت روتین ۷روزه (۱۵–۲۰ دقیقه در روز)، کارت تأیید بازشونده همراه انتخاب روزها (صفر ذخیره پیش از کلیک تأیید)، دکمهٔ اختیاری اسکن حداکثر ۵ دموی اخیر Drive در RAM، حالت خالی صادقانه (`insufficient_data` بدون آمار ساختگی)، نوار Undo ۱۵ثانیه‌ای و صفر ارجاع به کلاب/«لابی»/`localStorage`/`sessionStorage`.
    - `/public/js/components/todo-card.js`: افزودن `removePracticeTodosBatch(todoIds)` و `notifyTodoBulkAdded(addedItems)` تا هنگام افزودن یک‌جای تمرین‌های هفتگی، نوار Undo واقعی ۱۵ثانیه‌ای `To-Do List` هم فعال شود و با یک کلیک همهٔ موارد اضافه‌شده از state، Firestore، کش محلی و Drive حذف شوند (با حفظ کامل Undo تک‌موردی قبلی و سازگاری ۱۰۰٪ با `source: 'ai_report'` در `firestore.rules`).
    - `/public/js/pages/dashboard.js` و `/public/css/pages/dashboard.css`: افزودن بخش `#dash-weekly-plan-mount` زیر ردیف Goal/To-Do، اتصال واکنشی به `matches` و `currentBench`، پاک‌سازی در `unmount` و استایل‌های کاملاً منطقی `RTL/LTR` بدون `--r-pill`.
    - `/public/i18n/i18n.js`: افزودن `21` کلید متقارن `fa/en` زیر namespace جدید `weeklyPlan` (**`3,065` کلید کلاینت** در `53` namespace).
    - `/public/sw.js`: ثبت `'/js/components/weekly-practice-plan.js'` در `CORE_ASSETS` و ارتقای `CACHE_NAME` از `v103` به **`cs2-lobby-pwa-v104`** (پوشش ۱۰۰٪ `51/51` فایل `/public/js/`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن بخش **`[117] v5.0 Action 7.1.3 — Weekly Practice Plan & To-Do List Save/Undo`**.
    - `/STATUS.md` (تیک‌زدن `اقدام ۷.۱.۳`، بستن `گام ۷.۱` ✅، به‌روزرسانی شمارنده‌ها به `۴۲ / ۵۹` و `۱۵ / ۲۰` گام و تنظیم اقدام بعدی روی `۷.۲.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3065, en=3065` در `53` namespace، HTML `unique=496, missingFa=0, missingEn=0`، سرور `fa=197, en=197`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`134 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`185 passed, 0 baseline warnings, 0 failed`**).
    4. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    5. گراف importها: **`runtimeFiles: 129, cycles: 0, publicJs: 51, missingSw: 0`**.
    6. `compile_applet` & `lint_applet`: **PASSED**.
  - **اقدام عملی بعدی: اقدام ۷.۲.۱** *(افزودن قابلیت مقایسهٔ مسیر شبح (`Ghost Path Overlay`) در `/public/radar-map.js` بر پایهٔ `replay.bin.gz` همراه کلید خاموش/روشن در HUD)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۷.۲.۱`: مسیر شبح (`Ghost Path Overlay`) در پخش ۲بعدی رادار (`۴۳ / ۵۹` — فاز ۷: `۴ / ۶` · `گام ۷.۲` 🟡):**
  - **فایل‌های تغییریافته:**
    - `/public/radar-map.js` (حفظ کامل معماری یکپارچهٔ IIFE بدون تفکیک): افزودن توابع خالص `resolveRoundWinnerAndPlayerSide`، `extractGhostPathData(deepDoc, activeRound, options)` و `renderGhostPathOverlaySvg(ghostData, opts)` (و export روی `window.CS2RadarMap`). انتخاب یک راند **برده** در همان مپ و ساید برای مقایسه با راند **باخته** (از روی `replay.bin.gz` هیدراته‌شده با `MMR1` یا `snapshots_by_player` قدیمی `v4.0`)، نمونه‌برداری/کاهش نقاط زنده به حداکثر **`<= 96` نقطه** با یک `pathD` منفرد و کش per-round (`cachedGhostRound` / `cachedGhostData`) داخل `openRadarFullscreen` جهت صفر افت FPS در پخش ۶۰فریم، رفتار کاملاً `null`-safe برای `round_won`/`no_matching_won_round`/`unknown_outcome`/`no_frames`، رندر لایهٔ `cs2-radar-layer-ghost-path` با خط نقطه‌چین کم‌رنگ زیر لایهٔ افکت‌ها/بازیکنان و کلید خاموش/روشن فوری `[data-fs-replay-action="toggle-ghost"]` در HUD بدون ریست پخش.
    - `/public/css/base.css`: افزودن استایل‌های منطقی `RTL/LTR` برای `.cs2-radar-replay-ghost-btn` (`padding-inline` و `var(--r-xs)` بدون `--r-pill`) برای حالت‌های عادی، هاور، فعال و غیرفعال.
    - `/public/i18n/i18n.js`: افزودن `5` کلید متقارن `fa/en` در namespace `radarReplay` (`ghostLabel`, `ghostToggle`, `ghostToggleTitle`, `ghostUnavailableTitle`, `ghostBadge`) — مجموع کلاینت: **`3,070` کلید** در `53` namespace.
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `v104` به **`cs2-lobby-pwa-v105`**.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن و اصلاح تست **`[118] v5.0 Action 7.2.1 — Ghost Path Overlay in radar-map.js`** (تنظیم `ctx118.window` در VM برای خواندن `window.CS2RadarMap`، بررسی انتخاب راند برده هم‌ساید، سقف `<= 96` نقطه، `null`-safe، SVG خط نقطه‌چین، دکمهٔ HUD فعال/غیرفعال، `cachedGhostRound`، CSS منطقی، تقارن `i18n` و `SW v105`).
    - `/STATUS.md` (تیک‌زدن `اقدام ۷.۲.۱`، باز کردن `گام ۷.۲` 🟡، به‌روزرسانی شمارنده‌ها به `۴۳ / ۵۹` و `۴ / ۶` در فاز ۷ و تنظیم اقدام بعدی روی `۷.۲.۲`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=197, en=197`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`134 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`186 passed, 0 baseline warnings, 0 failed`**).
    4. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    5. `compile_applet` & `lint_applet`: **PASSED**.
  - **اقدام عملی بعدی: اقدام ۷.۲.۲** *(افزودن تب/کارت «سلامت پایپ‌لاین و صف» فقط داخل `/public/js/admin/admin-app.js` و روت محافظت‌شدهٔ ادمین با رد HTTP `401/403` برای کاربران غیرادمین)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۷.۲.۲`: تب «سلامت پایپ‌لاین و صف» در کنسول ادمین و روت محافظت‌شدهٔ `/api/admin/pipeline-health` (`۴۴ / ۵۹` — فاز ۷: `۵ / ۶` · `گام ۷.۲` 🟡):**
  - **فایل‌های جدید و تغییریافته:**
    - `/server/services/pipeline-telemetry.js` (جدید — بدون وابستگی و صفر PII/راز): جمع‌کنندهٔ درون‌حافظه‌ای با پنجرهٔ محدود (`<= 200` نمونه) برای میانگین/بیشینهٔ زمان پارس، میانگین حجم `replay.bin.gz`، نرخ `demo_expired`، نرخ hit کش `match_hash`، کدهای خطای اخیر و شمارندهٔ خطای آداپترهای لیگ (`null`-safe وقتی نمونه صفر است).
    - `/server/services/steam.js`: افزودن شمارنده‌های `hits`/`misses` و تابع `getSteamBansCacheStats()` با بازگشت `null`-safe برای `hitRatePct`.
    - `/server/services/demo-pipeline/runner.js`: ثبت زمان پارس، حجم `replay.bin.gz`، `dedupeHit` و خطاهای دانلود/پردازش (شامل `demo_expired` و شناسهٔ آداپتر) در `pipeline-telemetry.js`.
    - `/server/routes/lobby.routes.js`: افزودن `buildAdminPipelineHealthPayload` و روت‌های محافظت‌شدهٔ `GET` و `POST /api/admin/pipeline-health` با `checkAuthRateLimit`، `Cache-Control: no-store`، بررسی زمان‌ثابت PIN ادمین (`401` برای نبود/خطای PIN و `403` برای نشست کاربر عادی بدون PIN ادمین) و صفر افشای رازها (`REDIS_URL`، کلیدهای API یا `ADMIN_PIN`).
    - `/server/locales/registry.js`: افزودن کلید متقارن `fa/en` برای `adminOnlyForbidden` (**`198` کلید سرور**).
    - `/public/js/admin/admin-app.js` و `/public/css/pages/admin.css`: افزودن تب **`health`** («سلامت پایپ‌لاین و صف»)، تابع `renderPipelineHealthTab`، فراخوانی `POST /api/admin/pipeline-health` با نگهداری PIN صرفاً در RAM، پاک‌سازی هنگام خروج، رندر امن با `esc()` و استایل‌های کاملاً منطقی `RTL/LTR` بدون `--r-pill` (صفر نشت به فایل‌های کاربران عادی).
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `v105` به **`cs2-lobby-pwa-v106`**.
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن تست **`[119] v5.0 Action 7.2.2 — Admin-Only Pipeline & Queue Health Tab & Protected Route`** (آزمایش `null`-safe، آمار کش بن‌ها، رد `401/403` برای غیرادمین، خروجی `200` بدون راز، صفر نشت به UI عمومی، CSS منطقی و `SW v106`).
    - `/STATUS.md` (تیک‌زدن `اقدام ۷.۲.۲`، به‌روزرسانی شمارنده‌ها به `۴۴ / ۵۹` و `۵ / ۶` در فاز ۷ و تنظیم اقدام بعدی روی `۷.۲.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`135 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`187 passed, 0 baseline warnings, 0 failed`**).
    4. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    5. `compile_applet` & `lint_applet`: **PASSED**.
  - **اقدام عملی بعدی: اقدام ۷.۲.۳** *(گیت نهایی بستن فاز ۷: بررسی کامل کلیدهای `fa/en`، `CORE_ASSETS` و `SW` و عبور تمام ۵ گیت)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۷.۲.۳` و بستن رسمی `فاز ۷` (`۴۵ / ۵۹` — `۱۶ / ۲۰` گام ✅ · فاز ۷: `۶ / ۶` ✅):**
  - **ممیزی و فایل‌های تغییریافته:**
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `v106` به **`cs2-lobby-pwa-v107`** (تأیید پوشش ۱۰۰٪ **`51/51`** فایل داخل `/public/js/` شامل `share-card-export.js`، `opponent-scouting.js`، `weekly-practice-plan.js` و `admin/admin-app.js`).
    - `/demo-extractor/tests/smoke_contract_test.mjs`: افزودن گیت نهایی **`[120] v5.0 Action 7.2.3 — Phase 7 Closing Gate`** (بررسی `SW v107`، صفر import شکسته، **`cycles: 0`** در `135` فایل runtime، تقارن کلیدهای `fa/en` فاز ۷ در کلاینت و سرور، صفر `window.alert/confirm/open`، صفر نشت «لابی» و `/api/admin/pipeline-health` به فایل‌های فضای کار کاربران و صفر ذخیرهٔ راز در `localStorage`/`sessionStorage`).
    - `/STATUS.md` (بستن `گام ۷.۲` ✅ و `فاز ۷` ✅ `۶ / ۶`، به‌روزرسانی شمارندهٔ کل به `۴۵ / ۵۹` و `۱۶ / ۲۰` گام و تنظیم اقدام بعدی روی `۸.۱.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`, `persianInEn=0`).
    2. `npm run build` / `npm run lint`: **PASSED** (`135 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`188 passed, 0 baseline warnings, 0 failed`**).
    4. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    5. گراف importها: **`runtimeFiles: 135, missingImports: 0, cycles: 0, publicJs: 51, missingSw: 0`**.
    6. `compile_applet` & `lint_applet`: **PASSED**.
  - **اقدام عملی بعدی: اقدام ۸.۱.۱** *(ساخت `/demo-extractor/tests/security_redteam_test.mjs` شامل `RT-1..RT-8` طبق `docs/V5_SECURITY_REDTEAM_SPEC.md`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۸.۱.۱`: ساخت و اجرای مستقل اسکریپت ممیزی امنیتی آفلاین `security_redteam_test.mjs` (`۴۶ / ۵۹` — فاز ۸: `۱ / ۶` · `گام ۸.۱` 🟡):**
  - **فایل‌های جدید و تغییریافته:**
    - `/demo-extractor/tests/security_redteam_test.mjs` (جدید — کاملاً آفلاین، ایمن، بدون تماس شبکه‌ای واقعی و بدون نوشتن روی دیتابیس/Drive؛ پاک‌سازی کامل فایل‌های موقت `os.tmpdir()` در `finally` و ساخت کلیدهای مصنوعی آزمایشی در زمان اجرا): پیاده‌سازی کامل **`RT-1..RT-8`** با **`34` بررسی امنیتی** و پشتیبانی از پرچم‌های `--strict` و `--json`.
    - `/STATUS.md` (باز کردن `فاز ۸` 🟡 و `گام ۸.۱` 🟡، تیک‌زدن `اقدام ۸.۱.۱`، به‌روزرسانی شمارنده به `۴۶ / ۵۹` و ثبت شفاف تمام یافته‌ها + تنظیم اقدام بعدی روی `۸.۱.۲`).
  - **نتیجهٔ اجرای مستقل `security_redteam_test.mjs` (`28/34 PASS | 6 FINDINGS` — `Critical: 0, High: 1, Medium: 3, Low: 2`):**
    - **`RT-1.3` (`High` — هدف رفع: `اقدام ۸.۱.۲`):** تابع `isPrivateOrReservedIp()` در `/server/services/demo-security.js` آدرس‌های IPv4-mapped IPv6 در قالب هگز (`::ffff:7f00:1`, `::ffff:7f00:0001`, `::ffff:a9fe:a9fe`) را به‌اشتباه عمومی (`false`) تشخیص می‌دهد.
    - **`RT-7.6` (`Medium` — هدف رفع: `اقدام ۸.۱.۲`):** تابع `resolveClientIpKey()` در `/server/middleware/rate-limit.js` چپ‌ترین مقدار قابل‌جعل `X-Forwarded-For` (`1.2.3.4`) را به‌جای `req.ip` مورداعتماد Express (`203.0.113.9`) می‌خواند.
    - **`RT-7.3` (`Medium` — هدف رفع: `اقدام ۸.۱.۳`):** نبود هدر `Content-Security-Policy` (بدون `'unsafe-eval'`) در `/server/middleware/security-headers.js`.
    - **`RT-7.4` (`Medium` — هدف رفع: `اقدام ۸.۱.۳`):** نبود محافظ کلیک‌جکینگ (`frame-ancestors 'none'` / `X-Frame-Options: DENY`) در `/server/middleware/security-headers.js`.
    - **`RT-7.5` (`Low` — هدف رفع: `اقدام ۸.۱.۳`):** نبود هدر `Referrer-Policy` در `/server/middleware/security-headers.js`.
    - **`RT-3.3` (`Low` — هدف بررسی: `اقدام ۸.۱.۲`):** روت خواندنی `POST /api/draft/map-advice` بدون احراز هویت پاسخ `200` برمی‌گرداند (بررسی محدودیت نرخ و عدم افشای دادهٔ حساس).
    - *(موارد `RT-1.1` ماتریس `22` payload SSRF، `RT-2` ابزارهای AI و تزریق پرامپت، `RT-3.1/3.2/3.4/3.5` ایزوله‌سازی کلاب ۵v۵ و ownership guard، `RT-4` صندوق‌های `AES-256-GCM + AAD` و `IV` یکتای ۱۲بایتی، `RT-5` بمب‌های `BZ2/GZ` و Magic Header، `RT-6` فرار XSS و صفر راز در `51` فایل JS مرورگر، `RT-7.1/7.7` ضد Prototype Pollution و ویژگی‌های کوکی و `RT-8` redaction خطاها همگی **PASS** شدند.)*
  - **نتیجهٔ گیت‌های تأیید پروژه:**
    1. `node demo-extractor/tests/security_redteam_test.mjs`: **`28/34 PASS | 6 FINDINGS`** (`exit 0` در حالت گزارش؛ `exit 1` در حالت `--strict` به‌دلیل `1` یافتهٔ `High` باز).
    2. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`, `persianInEn=0`).
    3. `npm run build` / `npm run lint`: **PASSED** (`135 JS files verified cleanly` + `eslint firestore.rules`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`188 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    6. `compile_applet` & `lint_applet`: **PASSED**.
  - **اقدام عملی بعدی: اقدام ۸.۱.۲** *(رفع یافته‌های `RT-1.3`، `RT-7.6` و بررسی `RT-3.3` در `demo-security.js` و `rate-limit.js`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۸.۱.۲`: رفع یافته‌های `RT-1.3`، `RT-7.6` و سخت‌سازی نرخ `RT-3.3` (`۴۷ / ۵۹` — فاز ۸: `۲ / ۶` · `گام ۸.۱` 🟡):**
  - **فایل‌های تغییریافته:**
    - `/server/services/demo-security.js`: افزودن `expandIpv6ToGroups` و `ipv6GroupsToIpv4` و سخت‌سازی `isPrivateOrReservedIp()` برای پوشش کامل IPv4-mapped IPv6 هگز (`::ffff:7f00:1`, `::ffff:7f00:0001`, `::ffff:a9fe:a9fe`)، IPv4-compatible (`::7f00:1`)، `0:0:0:0:0:0:0:1`، NAT64 (`64:ff9b::/96`)، 6to4 (`2002::/16`)، Documentation (`2001:db8::/32`)، Discard (`100::/64`) و zone ID (`%eth0`).
    - `/server/middleware/rate-limit.js`: اصلاح `resolveClientIpKey()` برای استفاده از `req.ip` مورداعتماد Express (مطابق `trust proxy: 1`) و `req.socket.remoteAddress` به‌جای چپ‌ترین هدر قابل‌جعل `X-Forwarded-For`.
    - `/server/routes/lobby.routes.js`: افزودن محدودیت نرخ `checkPublicRouteRateLimit` (`45` درخواست در دقیقه در هر IP) و اعتبارسنجی شیء `req.body` روی روت خواندنی `POST /api/draft/map-advice`.
    - `/demo-extractor/tests/security_redteam_test.mjs`: گسترش تست‌های `RT-1.3` (شامل آدرس‌های انتقالی IPv6 و عمومی `2606:4700:4700::1111`) و راستی‌آزمایی محدودیت نرخ `429` و هندل‌کردن ورودی نامعتبر روی `RT-3.3`.
    - `/STATUS.md` (تیک‌زدن `اقدام ۸.۱.۲`، به‌روزرسانی شمارنده به `۴۷ / ۵۹` و `۲ / ۶` در فاز ۸ و تنظیم اقدام بعدی روی `۸.۱.۳`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی سبز):**
    1. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED (`exit 0`)** — **`31/34 PASS | 3 FINDINGS` (`Critical: 0, High: 0, Medium: 2, Low: 1`)** *(سه یافتهٔ باقی‌مانده دقیقاً مربوط به هدرهای `اقدام ۸.۱.۳`: `RT-7.3` CSP، `RT-7.4` `frame-ancestors`/`X-Frame-Options` و `RT-7.5` `Referrer-Policy` هستند).*
    2. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`, `persianInEn=0`).
    3. `npm run build` / `npm run lint`: **PASSED** (`135 JS files verified cleanly` + `eslint firestore.rules`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`188 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    6. `compile_applet` & `lint_applet`: **PASSED**.
  - **اقدام عملی بعدی: اقدام ۸.۱.۳** *(سخت‌سازی هدرهای امنیتی `Content-Security-Policy`، `frame-ancestors` و `Referrer-Policy` در `/server/middleware/security-headers.js` و بررسی کوکی/Origin)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۸.۱.۳` و بستن رسمی `گام ۸.۱` (`۴۸ / ۵۹` — `۱۷ / ۲۰` گام ✅ · فاز ۸: `۳ / ۶`):**
  - **فایل‌های تغییریافته:**
    - `/server/middleware/security-headers.js`: افزودن `resolveSafeFrameAncestors` و `buildContentSecurityPolicy` و فعال‌سازی کامل `Content-Security-Policy` (`script-src 'self'` به‌همراه `gstatic`/`apis.google`/`accounts.google`، بدون `'unsafe-eval'` و بدون `'unsafe-inline'` روی `script-src`؛ `style-src`، `font-src`، `img-src`، `connect-src`، `frame-src` دقیق، `object-src 'none'`، `base-uri 'self'`، `form-action` و `frame-ancestors 'none'` قابل‌تنظیم امن از طریق `CSP_FRAME_ANCESTORS`)، `X-Frame-Options: DENY` (وقتی `frame-ancestors` برابر `'none'` است)، `Referrer-Policy: strict-origin-when-cross-origin`، `Permissions-Policy` و `Cross-Origin-Opener-Policy: same-origin-allow-popups`.
    - `/server/seo/ssr-pages.js`: تبدیل تنها اسکریپت inline اجرایی (`window.__CS2_FIREBASE_CONFIG__=...`) به بلوک دادهٔ غیرقابل‌اجرای JSON (`<script type="application/json" id="cs2-firebase-config">`) برای صفر خطای CSP.
    - `/public/firebase-client.js`: خواندن امن و خودکار `#cs2-firebase-config` در زمان راه‌اندازی و مقداردهی `window.__CS2_FIREBASE_CONFIG__`.
    - `/public/sw.js`: ارتقای `CACHE_NAME` از `v107` به **`cs2-lobby-pwa-v108`**.
    - `/demo-extractor/tests/security_redteam_test.mjs`: تشدید بررسی `RT-7.3` (رد `'unsafe-eval'` و `'unsafe-inline'` در `script-src`) و افزودن تست `RT-7.8` (راستی‌آزمایی `verifyOriginOrAjaxForCookie` برای رد `POST` بین‌دامنه‌ای بدون `X-Requested-With` و نبود اسکریپت inline در SSR).
    - `/STATUS.md` (تیک‌زدن `اقدام ۸.۱.۳`، بستن `گام ۸.۱` ✅، به‌روزرسانی شمارنده‌ها به `۴۸ / ۵۹` و `۱۷ / ۲۰` گام و تنظیم اقدام بعدی روی `۸.۲.۱`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز با صفر یافته):**
    1. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED (`exit 0`)** — **`35/35 PASS | 0 FINDINGS` (`Critical: 0, High: 0, Medium: 0, Low: 0`)**.
    2. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`, `persianInEn=0`).
    3. `npm run build` / `npm run lint`: **PASSED** (`135 JS files verified cleanly` + `eslint firestore.rules`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`188 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    6. `compile_applet` & `lint_applet`: **PASSED**.
  - **اقدام عملی بعدی: اقدام ۸.۲.۱** *(ممیزی کامل `AES-256-GCM + AAD` در `byok.js` و `sync-vault.js` و اسکنر استاتیک کلید در حافظهٔ مرورگر روی `/public/js/`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۸.۲.۱` و `اقدام ۸.۲.۲`: ممیزی صندوق‌های رمزنگاری‌شده، اسکن حافظهٔ مرورگر، قواعد Firestore و وابستگی‌های runtime (`۵۰ / ۵۹` — فاز ۸: `۵ / ۶` · `گام ۸.۲` 🟡):**
  - **ممیزی `اقدام ۸.۲.۱` (Vaultها و اسکن استاتیک `/public/js/`):**
    - `/server/services/byok.js`: تأیید `aes-256-gcm`، `IV` تصادفی ۱۲بایتی (`crypto.randomBytes(12)`)، `AAD = uid`، تگ ۱۶بایتی، بازگشت رشتهٔ خالی در cross-`uid` / دست‌کاری و ماسک‌کردن امن.
    - `/server/services/sync-vault.js`: تأیید `aes-256-gcm`، `IV` تصادفی ۱۲بایتی، `AAD = cs2-sync-vault-v1:<uid>`، تگ ۱۶بایتی، بازگشت `null` در cross-`uid` / دست‌کاری و اعتبارسنجی دقیق envelope.
    - اسکن کامل `localStorage` / `sessionStorage` / `indexedDB` / `document.cookie` در `/public/js/`، `/public/firebase-client.js` و `/public/radar-map.js`: **صفر ذخیرهٔ کلید API، توکن OAuth، PIN، `steamAuthCode` یا کوکی نوشتنی**؛ فقط ترجیحات غیرحساس UI (`locale`، وضعیت بستن کارت‌ها/تور، کلید موقت ریدایرکت، شناسهٔ جاب آپلود و `saveUserHint` صرفاً ایمیل/نام برای تمدید GIS) استفاده می‌شود.
  - **ممیزی `اقدام ۸.۲.۲` (`/firestore.rules` و ۴ وابستگی runtime):**
    - `/firestore.rules`: تأیید `default-deny` سراسری، `list: false` روی `/admins`، `/users`، `/system/*` و `/vault/*`، ایزوله‌سازی کامل مالک در `goals`/`todos`/`matches`، قفل حالت نهایی اهداف، عدم پذیرش متن ساده در `vault/gemini` و `vault/sync` و اعتبارسنجی `pending_imports` (`status == 'pending'`، سقف `TTL <= 7 روز`، صفر توکن گوگل درایو و قفل فیلدهای تغییرناپذیر).
    - ممیزی وابستگی‌ها: مخزن با **`bun.lock`** مدیریت می‌شود (`npm audit` بدون `package-lock.json` خطای `ENOLOCK` می‌دهد)، بنابراین ممیزی معادل و رسمی با **`bun audit --prod`** اجرا شد ← **`No vulnerabilities found (checked 120 packages)`**؛ وضعیت ۴ وابستگی runtime:
      - `@google/genai`: **`3.12.0`** (`0` آسیب‌پذیری)
      - `@laihoe/demoparser2`: **`0.42.3`** (`0` آسیب‌پذیری)
      - `express`: **`4.22.3`** (`0` آسیب‌پذیری)
      - `unbzip2-stream`: **`1.4.3`** (`0` آسیب‌پذیری)
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED (`35/35 PASS | 0 FINDINGS`)**.
    2. `bun test firestore.rules.test.ts`: **PASSED (`11 pass, 0 fail, 127 expect()`)**.
    3. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، سرور `fa=198, en=198`).
    4. `npm run build` / `npm run lint`: **PASSED** (`135 JS files verified cleanly` + `eslint firestore.rules`).
    5. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`188 passed, 0 failed`**).
    6. `compile_applet` & `lint_applet`: **PASSED**.
  - **اقدام عملی بعدی: اقدام ۸.۲.۳** *(گزارش رسمی ممیزی و بستن نهایی `فاز ۸` با `0 Critical` و `0 High`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۸.۲.۳` و بستن رسمی **`فاز ۸` (`۵۱ / ۵۹` — `۱۸ / ۲۰` گام ✅ · فاز ۸: `۶ / ۶` ✅)****:
  - **گزارش رسمی امضای امنیتی `MatchMind CS2 v5.0` (Phase 8 Sign-Off):**

    | محور ممیزی | وضعیت نهایی | جزئیات کلیدی |
    | :--- | :---: | :--- |
    | **`RT-1` SSRF & IPv6 Transition Guards** | ✅ PASS | ماتریس ۲۲گانهٔ SSRF + IPv4/IPv6/hex-mapped (`::ffff:7f00:1`, `::ffff:a9fe:a9fe`, `64:ff9b::`, `2002::`) + سقف ۳ redirect |
    | **`RT-2` Prompt Injection & AI Tool Allowlist** | ✅ PASS | رد ابزارهای غیرمجاز، بازهٔ `[0..1024]` بدون clamp پنهانی، سقف `<= 3` فراخوانی در هر نوبت و فیلتر نام‌های کلاب |
    | **`RT-3` IDOR & `public_user` → Club ACL** | ✅ PASS | رد `401/403` در تمام روت‌های کلاب و ادمین، `allowPublicUser: false`، محدودیت نرخ `POST /api/draft/map-advice` و ownership guard |
    | **`RT-4` Crypto Vaults (`BYOK` / `Sync`)** | ✅ PASS | `AES-256-GCM` با `IV` تصادفی یکتای ۱۲بایتی، `AAD` مقید به `uid` و رد cross-`uid` / ciphertext دست‌کاری‌شده |
    | **`RT-5` BZ2/GZ Bombs & Path Confinement** | ✅ PASS | رد هدرهای جعلی HTML/ELF/PE، توقف فوری بمب‌های GZ/BZ2 همراه پاک‌سازی فایل موقت و اعتبارسنجی `UUID` |
    | **`RT-6` XSS Escaping & Zero Secrets** | ✅ PASS | `esc()` روی ۵ بردار XSS، صفر کلید هاردکد و صفر ذخیرهٔ راز در `localStorage`/`sessionStorage`/`indexedDB`/`document.cookie` |
    | **`RT-7` Prototype Pollution, CSP & CSRF** | ✅ PASS | رد `__proto__`/`constructor`، هدرهای `CSP` سخت (بدون `unsafe-eval` / `unsafe-inline` روی `script-src`)، `frame-ancestors 'none'`، `Referrer-Policy`، اعتماد به `req.ip` و حذف inline JS در SSR |
    | **`RT-8` Secret Redaction** | ✅ PASS | ماسک‌کردن کامل اسرار در `byok.js`، `sync-vault.js`، `faceit.js`، `steam.js` و خطاگیر مرکزی |
    | **`firestore.rules` & Dependencies** | ✅ PASS | `11/11` تست (`127 expect()`)، قفل `pending_imports` (`TTL <= 7d`) و `bun audit --prod` بدون آسیب‌پذیری (`120` پکیج) |

  - **نتیجهٔ تمام گیت‌های پایانی فاز ۸ (همگی ۱۰۰٪ سبز — `0 Critical, 0 High, 0 Medium, 0 Low`):**
    1. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED (`exit 0`, `35/35 PASS | 0 FINDINGS`)**.
    2. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497`، سرور `fa=198, en=198`).
    3. `npm run build` / `npm run lint`: **PASSED** (`135 JS files verified cleanly` + `eslint firestore.rules`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`188 passed, 0 baseline warnings, 0 failed`**).
    5. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    6. `bun audit --prod`: **PASSED** (`No vulnerabilities found`, `120` packages).
    7. `compile_applet` & `lint_applet`: **PASSED**.
    8. سرویس‌ورکر فعال: **`cs2-lobby-pwa-v108`**.
  - **اقدام عملی بعدی: اقدام ۹.۱.۱** *(تولید ۴ تصویر اصلی `v5-hero-stage.webp`، `v5-rating-swing-preview.webp`، `v5-replay-64hz-preview.webp` و `v5-aim-hitbox-preview.webp` طبق `docs/V5_LANDING_SEO_AND_ASSETS_SPEC.md`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۹.۱.۱`: تولید، بهینه‌سازی `.webp` و بازبینی بصری ۴ دارایی اصلی محصول (`۵۲ / ۵۹` — فاز ۹: `۱ / ۸` · `گام ۹.۱` 🟡):**
  - **دارایی‌های ساخته‌شده در `/public/assets/seo/` (تبدیل‌شده با کیفیت `84` و `webp:method=6` همراه با حذف فایل‌های میانی `.jpg`):**
    1. `/public/assets/seo/v5-hero-stage.webp`: **`1280×800` WEBP** · **`36,222 B` (`35.4 KiB`)** *(سقف مشخصات: `<= 105 KB` ✅؛ مجموع بالای تا با `brand-logo-128.webp` [`8,928 B`] برابر `45,150 B` / `44.1 KiB` در برابر بودجهٔ `<= 140 KB` ✅)*
    2. `/public/assets/seo/v5-rating-swing-preview.webp`: **`1200×675` WEBP** · **`26,328 B` (`25.7 KiB`)** *(سقف مشخصات: `<= 85 KB` ✅)*
    3. `/public/assets/seo/v5-replay-64hz-preview.webp`: **`1120×840` WEBP** · **`18,110 B` (`17.7 KiB`)** *(سقف مشخصات: `<= 95 KB` ✅)*
    4. `/public/assets/seo/v5-aim-hitbox-preview.webp`: **`1040×780` WEBP** · **`26,416 B` (`25.8 KiB`)** *(سقف مشخصات: `<= 80 KB` ✅)*
  - **کنترل کیفیت بصری و خط‌قرمزها:** هر ۴ تصویر مستقیماً با ابزار دیداری بررسی شدند؛ فاقد متن ناخوانا یا لوگوی کپی‌رایت‌شدهٔ Valve/CS2/FACEIT/HLTV و بدون هیچ نشت کلاب ۵v۵ هستند و با پالت اصلی (`#090d11`، `#c8f36b`، `#38bdf8`) هم‌خوانی دارند.
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`).
    2. `compile_applet` & `lint_applet`: **PASSED** (`Syntax check PASSED: 135 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`188 passed, 0 baseline warnings, 0 failed`).
    4. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED** (`35/35 PASS | 0 FINDINGS` — `Critical: 0, High: 0, Medium: 0, Low: 0`).
    5. `bun test firestore.rules.test.ts`: **PASSED** (`11 pass, 0 fail, 127 expect()`).
  - **اقدام عملی بعدی: اقدام ۹.۱.۲** *(تولید ۳ تصویر مکمل `v5-agentic-coach-preview.webp`، `v5-autosync-security-art.webp` و `v5-about-architecture.webp` در `/public/assets/seo/`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۹.۱.۲`: تولید، بهینه‌سازی `.webp` و بازبینی بصری ۳ دارایی مکمل محصول (`۵۳ / ۵۹` — فاز ۹: `۲ / ۸` · `گام ۹.۱` 🟡):**
  - **دارایی‌های ساخته‌شده در `/public/assets/seo/` (کیفیت `84` با `webp:method=6` و حذف فایل‌های میانی `.jpg`):**
    1. `/public/assets/seo/v5-agentic-coach-preview.webp`: **`1120×700` WEBP** · **`14,792 B` (`14.4 KiB`)** *(سقف مشخصات: `<= 85 KB` ✅)*
    2. `/public/assets/seo/v5-autosync-security-art.webp`: **`720×720` WEBP** · **`21,960 B` (`21.4 KiB`)** *(سقف مشخصات: `<= 55 KB` ✅)*
    3. `/public/assets/seo/v5-about-architecture.webp`: **`1200×675` WEBP** · **`18,610 B` (`18.2 KiB`)** *(سقف مشخصات: `<= 80 KB` ✅)*
  - **کنترل کیفیت بصری و خط‌قرمزها:** هر ۳ تصویر مستقیماً بازبینی شدند؛ بدون هیچ متن ناخوانا، لوگوی کپی‌رایت‌شده یا نشت کلاب ۵v۵ هستند و کاملاً با پالت `#090d11` / `#c8f36b` / `#38bdf8` هم‌خوانی دارند (مجموع ۷ تصویر تولیدشده تا این لحظه همگی در `/public/assets/seo/` ذخیره شده‌اند).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`).
    2. `compile_applet` & `lint_applet`: **PASSED** (`Syntax check PASSED: 135 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`188 passed, 0 baseline warnings, 0 failed`).
    4. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED** (`35/35 PASS | 0 FINDINGS` — `Critical: 0, High: 0, Medium: 0, Low: 0`).
    5. `bun test firestore.rules.test.ts`: **PASSED** (`11 pass, 0 fail, 127 expect()`).
  - **اقدام عملی بعدی: اقدام ۹.۱.۳** *(ساخت ۲ کارت اجتماعی `v5-og-en.webp` و `v5-og-fa.webp` با چیدمان `LTR`/`RTL`، حذف هر مرجع تصویر شکسته و بستن `گام ۹.۱`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۹.۱.۳` و بستن رسمی **`گام ۹.۱`** (`۵۴ / ۵۹` — `۱۹ / ۲۰` گام ✅ · فاز ۹: `۳ / ۸`):**
  - **دارایی‌های ساخته‌شده و ممیزی‌شده در `/public/assets/seo/` (با کیفیت `84`, `webp:method=6`، و ترکیب پس‌زمینهٔ رادار + تایپوگرافی تمیز PangoCairo و نشان برداری اختصاصی بدون هیچ نام/نشان کلاب ۵v۵):**
    1. `/public/assets/seo/v5-og-en.webp`: **`1200×630` WEBP** · **`49,202 B` (`48.0 KiB`)** *(سقف مشخصات: `<= 95 KB` ✅؛ چیدمان `LTR` چپ‌چین)*
    2. `/public/assets/seo/v5-og-fa.webp`: **`1200×630` WEBP** · **`43,942 B` (`42.9 KiB`)** *(سقف مشخصات: `<= 95 KB` ✅؛ چیدمان آینه‌ای `RTL` راست‌چین با شکل‌دهی کامل فارسی)*
  - **ممیزی کامل بودجه و سلامت مراجع تصاویر (تمام `۹ / ۹` دارایی `v5-*.webp` آماده ✅):**
    - مجموع حجم بالای تا دسکتاپ (`brand-logo-128.webp` [`8,928 B`] + `v5-hero-stage.webp` [`36,222 B`]): **`45,150 B` (`44.1 KiB`) <= `140 KB` ✅**.
    - تمام ۹ تصویر جدید `v5-*.webp` زیر سقف مشخص‌شده قرار دارند (`14.4 KiB` تا `48.0 KiB`) و تا زمان جایگزینی کامل در `گام ۹.۲`، هیچ مرجع شکسته به تصاویر `/assets/seo/` در کد `public/` یا `server/` وجود ندارد (`0` خطای مرجع SEO).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`).
    2. `compile_applet` & `lint_applet`: **PASSED** (`Syntax check PASSED: 135 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`188 passed, 0 baseline warnings, 0 failed`).
    4. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED** (`35/35 PASS | 0 FINDINGS` — `Critical: 0, High: 0, Medium: 0, Low: 0`).
    5. `bun test firestore.rules.test.ts`: **PASSED** (`11 pass, 0 fail, 127 expect()`).
  - **اقدام عملی بعدی: اقدام ۹.۲.۱** *(بازطراحی `/public/landing.html`، `/public/css/landing.css` و `/server/seo/landing-slots.js` با چیدمان و کپی `v5.0`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۹.۲.۱`: بازطراحی لندینگ اصلی `v5.0`، همگام‌سازی JSON-LD/FAQ و اتصال کامل تصاویر `.webp` (`۵۵ / ۵۹` — فاز ۹: `۴ / ۸` · `گام ۹.۲` 🟡):**
  - **فایل‌های دست‌خورده:**
    1. `/public/landing.html`: افزودن preload تصویر Hero (`/assets/seo/v5-hero-stage.webp`)، حفظ دقیق `loading="eager" fetchpriority="high"` **فقط** روی تصویر Hero و `loading="lazy" decoding="async"` روی ۹ تصویر دیگر با ابعاد صریح (`width`/`height`) برای `CLS = 0`؛ افزودن دکمهٔ ثانویهٔ پیش‌نمایش زنده به `/sample` در Hero/منو/CTA پایانی؛ چیدمان بخش‌های `4-item Trust Strip`، Bento (`MatchMind Rating & Swing`، `Calibrated Aim & Hitbox`، `8-Rule Mistake Finder`)، `Adaptive 64Hz Replay`، `Agentic AI Coach`، `Auto-Sync & Zero-Secrets`، ویترین ایزولهٔ `5v5` (با حفظ دقیق لینک قرارداد `<a class="showcase-link" href="/lobby"><span class="showcase-dot"`) و آکاردئون `7`-موردی `FAQ`.
    2. `/public/css/landing.css`: استایل منطقی `RTL/LTR` برای کارت‌ها و splitهای `v5.0`، قفل نسبت تصویر (`16/10`، `16/9`، `4/3`، `1/1`)، حذف نوار تزئینی جانبی `.showcase-band` و `text-wrap: balance` برای تیتر Hero.
    3. `/server/seo/landing-slots.js`: کپی کامل دوزبانهٔ `EN`/`FA` مطابق بخش ۴.B از `V5_LANDING_SEO_AND_ASSETS_SPEC.md` با `۰` توکن جایگزین‌نشده و ایزوله‌سازی مطلق فضای شخصی از کلاب ۵v۵.
    4. `/server/seo/meta.js` و `/server/seo/schemas.js`: به‌روزرسانی `LANDING_FAQ_ITEMS` (هم‌متن ۷/۷ بین HTML و `FAQPage` JSON-LD در `en` و `fa`)، کارت‌های `v5-og-en.webp` / `v5-og-fa.webp` در `SEO_PAGE_DEFS.home` و فهرست قابلیت‌های `v5.0` در `WebApplication` JSON-LD.
    5. `/public/sw.js`: ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v108` به **`cs2-lobby-pwa-v109`**.
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. تست مستقیم رندر SSR روی `renderLandingPageHtml` (`en` و `fa`): `SSR_LANDING_OK` (`10` تصویر با ابعاد صریح، تنها `1` تصویر eager/high-priority روی `v5-hero-stage.webp`، مطابقت `7/7` FAQ با JSON-LD، `0` کاراکتر فارسی در `en` و `0` نشت کلاب/«لابی» در بخش شخصی).
    2. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`).
    3. `compile_applet` & `lint_applet`: **PASSED** (`Syntax check PASSED: 135 JS files verified cleanly` + `eslint firestore.rules`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`188 passed, 0 baseline warnings, 0 failed`).
    5. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED** (`35/35 PASS | 0 FINDINGS` — `Critical: 0, High: 0, Medium: 0, Low: 0`).
    6. `bun test firestore.rules.test.ts`: **PASSED** (`11 pass, 0 fail, 127 expect()`).
  - **اقدام عملی بعدی: اقدام ۹.۲.۲** *(بازطراحی `/public/about.html`، `/public/privacy.html` و `/server/seo/legal-slots.js` با تصویر `v5-about-architecture.webp` و شفاف‌سازی معماری `v5.0`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۹.۲.۲`: بازطراحی صفحات `/about` و `/privacy` با معماری `v5.0`، تصویر `v5-about-architecture.webp` و رندر ایزولهٔ دوزبانه (`۵۶ / ۵۹` — فاز ۹: `۵ / ۸` · `گام ۹.۲` 🟡):**
  - **فایل‌های دست‌خورده:**
    1. `/public/about.html`: چیدمان تک‌زبانه‌شدهٔ منطبق با `LOCALE` (`dir="ltr"`/`dir="rtl"` بدون متن مخلوط)، نمایش تصویر معماری `/assets/seo/v5-about-architecture.webp` (`1200×675`، `loading="lazy"`، `decoding="async"`، `referrerpolicy="no-referrer"`)، شبکهٔ ۴ ستون کلیدی (`MatchMind Rating + Swing`، `Zero-Hallucination & ttd_confidence`، `replay.bin.gz + Agentic Coach`، `Docker + Redis`)، دکمهٔ `/sample` در Hero/فوتر و حفظ دقیق لینک ویترین `<a class="showcase-link" href="/lobby">`.
    2. `/public/privacy.html`: چیدمان پاک‌سازی‌شده با تفکیک کامل `EN` (`/privacy`) و `FA` (`/fa/privacy`) و صفر کاراکتر فارسی در مسیر `en`، بخش `Access Summary` همراه تصویر `/assets/seo/v5-autosync-security-art.webp` (`720×720`، `loading="lazy"`), توضیح جامع اسکوپ `drive.file`، توکن RAM-only (صفر Refresh Token)، صندوق‌های `AES-256-GCM + AAD` (`/vault/gemini`، `/vault/sync`)، صف معلق موقت `Option A` (`/users/{uid}/pending_imports/{importId}` با `TTL 7 روز`)، جدول کامل مسیرهای Firestore و حذف یک‌کلیکی.
    3. `/public/css/pages/legal.css`: اضافه شدن استایل منطقی `RTL/LTR` برای `.legal-visual-card`، `.legal-arch-media` (نسبت `16/9`)، `.legal-pillars` و `.legal-summary-split` + `.legal-security-art` (`1/1`) با `CLS = 0`.
    4. `/server/seo/legal-slots.js` و `/server/seo/meta.js`: کپی نهایی `EN`/`FA` برای `about` و `privacy` بدون توکن جایگزین‌نشده، عنوان‌های سئوی `50–53` کاراکتری، توضیحات `137–152` کاراکتری، کارت‌های `v5-og-en.webp` / `v5-og-fa.webp` و صفر استفاده از «لابی» یا نام‌های تیم کلاب ۵v۵.
    5. `/public/sw.js`: ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v109` به **`cs2-lobby-pwa-v110`**.
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. تست مستقیم رندر SSR روی `renderLegalPageHtml` (`about`/`privacy` × `en`/`fa`): `SSR_LEGAL_OK` (`0` توکن باقی‌مانده، `0` کاراکتر فارسی در `en`، `0` واژهٔ «لابی» یا نام کلاب در بخش شخصی، ابعاد و مسیر `v5-*.webp` و OG کارت `v5-og-*` همگی تأییدشده).
    2. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`).
    3. `compile_applet` & `lint_applet`: **PASSED** (`Syntax check PASSED: 135 JS files verified cleanly` + `eslint firestore.rules`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`188 passed, 0 baseline warnings, 0 failed`).
    5. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED** (`35/35 PASS | 0 FINDINGS` — `Critical: 0, High: 0, Medium: 0, Low: 0`).
    6. `bun test firestore.rules.test.ts`: **PASSED** (`11 pass, 0 fail, 127 expect()`).
  - **اقدام عملی بعدی: اقدام ۹.۲.۳** *(افزودن ۳ صفحهٔ تخصصی `/cs2-2d-replay`، `/cs2-ai-coach` و `/cs2-aim-mechanics` و معادل‌های `/fa/*` با اسکیمای JSON-LD و `sitemap.xml`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۹.۲.۳` و بستن رسمی `گام ۹.۲` (`۵۷ / ۵۹` — `۱۹ / ۲۰` گام ✅ · فاز ۹: `۶ / ۸`):**
  - **فایل‌های دست‌خورده:**
    1. `/server/seo/meta.js`: افزودن تعریف سئوی `cs2-2d-replay`، `cs2-ai-coach` و `cs2-aim-mechanics` (`EN`/`FA`) با طول استاندارد `<title>` و `<meta name="description">` و کارت‌های اجتماعی `v5-og-en.webp` / `v5-og-fa.webp`.
    2. `/server/seo/schemas.js`: افزودن `buildSoftwareApplicationSchema` و `buildHowToSchema` و ارتقای `buildFeaturePageJsonLdGraph` برای تولید کامل `@graph` شامل `WebSite`, `WebPage`, `WebApplication`, `SoftwareApplication`, `HowTo`, `BreadcrumbList` و `FAQPage`.
    3. `/server/seo/feature-slots.js`: افزودن کپی کامل `EN`/`FA`، کارت‌های فنی، جدول مشخصات، `4` FAQ هم‌متن با JSON-LD و راهنمای ۳مرحله‌ای `HowTo` برای هر ۳ صفحهٔ جدید (`/cs2-2d-replay` با `v5-replay-64hz-preview.webp`، `/cs2-ai-coach` با `v5-agentic-coach-preview.webp`، `/cs2-aim-mechanics` با `v5-aim-hitbox-preview.webp`) + جایگزینی تصویر Hero صفحهٔ `/cs2-demo-analyzer` با `v5-rating-swing-preview.webp` و پیوندسازی متقابل بین هر ۶ صفحهٔ سئو و اسلات‌های محلی‌شدهٔ `/about` و `/privacy`.
    4. `/public/feature-page.html` و `/server/seo/ssr-pages.js`: حذف نقطهٔ تزئینی Hero (با حفظ لینک ویترین ۵v۵)، افزودن `referrerpolicy="no-referrer"` و دکمهٔ ثانویهٔ `/sample`، محلی‌سازی لینک‌های فوتر/کشو و تزریق کامل اسکیمای ۷تایی در `renderFeaturePageHtml`.
    5. `/server/routes/pages.routes.js`، `/server/seo/sitemap.js`، `/public/robots.txt`، `/public/i18n/i18n.js` و `/public/sw.js`: ثبت روت‌های `/cs2-2d-replay`, `/cs2-ai-coach`, `/cs2-aim-mechanics` (+ `/fa/*`) با `hreflang` متقابل در `sitemap.xml`، مجوز خزش در `robots.txt` و `PUBLIC_NAV_ROUTES`، تشخیص خودکار زبان `en` و ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v110` به **`cs2-lobby-pwa-v111`**.
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. تست مستقیم رندر SSR روی هر ۶ صفحهٔ تخصصی × `en`/`fa` (`12` صفحه) + لندینگ + `about`/`privacy` + `sample` + `sitemap.xml` + `robots.txt`: **PASSED** (`0` توکن جایگزین‌نشده، اسکیمای ۷تایی `WebSite,WebPage,WebApplication,SoftwareApplication,HowTo,BreadcrumbList,FAQPage` در هر `12` صفحه، هم‌متنی ۱۰۰٪ FAQ، وجود تصاویر preload روی دیسک، `0` فارسی در `en` و `0` نشت کلاب/«لابی»).
    2. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`).
    3. `compile_applet` & `lint_applet`: **PASSED** (`Syntax check PASSED: 135 JS files verified cleanly` + `eslint firestore.rules`).
    4. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`188 passed, 0 baseline warnings, 0 failed`).
    5. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED** (`35/35 PASS | 0 FINDINGS` — `Critical: 0, High: 0, Medium: 0, Low: 0`).
    6. `bun test firestore.rules.test.ts`: **PASSED** (`11 pass, 0 fail, 127 expect()`).
  - **اقدام عملی بعدی: اقدام ۹.۳.۱** *(ممیزی سئوی فنی، بودجهٔ CWV و همگام‌سازی نهایی مستندات `PROJECT_MAP.md`، `CODING_CONVENTIONS.md`، `DOCS_INDEX.md` و `AGENTS.md`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۹.۳.۱`: ممیزی سئوی فنی، بودجهٔ CWV و همگام‌سازی نهایی مستندات هسته‌ای با `v5.0` (`۵۸ / ۵۹` — فاز ۹: `۷ / ۸` · `گام ۹.۳` 🟡):**
  - **فایل‌های دست‌خورده:**
    1. `/server/seo/meta.js`: یکسان‌سازی `ogImages` صفحات قدیمی‌تر (`cs2-demo-analyzer`، `cs2-radar-heatmap`، `cs2-rank-benchmarks`، `sample`) و fallback پیش‌فرض `ogImagePath` روی دارایی‌های نهایی **`/assets/seo/v5-og-en.webp`** و **`/assets/seo/v5-og-fa.webp`**.
    2. `/AGENTS.md`: به‌روزرسانی نمای کلی دو فضای ایزوله (`todos`، `pending_imports`، `replay.bin.gz`)، وضعیت مخزن (`135` فایل JS، کلاینت `3,070` کلید / `53` namespace، سرور `198` کلید، سرویس‌ورکر `cs2-lobby-pwa-v111`)، خط‌قرمزهای `v5.0` (`ai-tools/registry.js`، `queue-adapter.js`، `providers/*`، `ttd_confidence` و جداسازی سئو/شخصی) و دستورات کامل گیت تأیید (`security_redteam_test.mjs`، `v5_schema_contract_test.mjs`، `calibration_audit_test.mjs`، `firestore.rules.test.ts`).
    3. `/docs/DOCS_INDEX.md`: به‌روزرسانی ارجاع‌های `STATUS.md` به `v5.0` (`۱۰` فاز، `۲۰` گام، `۵۹` اقدام عملی)، اصلاح شمارندهٔ اسناد (`25` سند واقعی روی دیسک) و ارتقای وضعیت اسناد `V5_*.md` و راهنمای خودمیزبانی به حالت پیاده‌سازی‌شده و فعال.
    4. `/docs/CODING_CONVENTIONS.md`: به‌روزرسانی سرآیند نسخه (`v5.0` و `SW v111`)، خط‌شمار دقیق فایل‌های هسته‌ای (`server.js` `127` خط، `radar-map.js` `6,558` خط، `i18n.js` `6,784` خط / `3,070` کلید / `53` namespace، `node_pipeline.mjs` `9,792` خط)، استانداردهای ماژول‌های جدید (`ai-tools/registry.js`، `providers/registry.js`، `queue-adapter.js`، CSP/CSRF در `security-headers.js`، TTL `7d` برای `pending_imports` و برچسب `ttd_confidence`) و گیت‌های به‌روز در دستورالعمل افزودن قابلیت.
    5. `/docs/PROJECT_MAP.md`: همگام‌سازی کامل با ساختار نهایی `v5.0` (سرویس‌ورکر `v111` با `84` asset و پوشش `51/51` فایل `/public/js/`، `79` فایل بک‌اند `/server/`، دپلویمنت `deploy/`، درخت واقعی پوشه‌ها و جدول جستجوی سریع و مرجع تست‌ها).
  - **نتیجهٔ ممیزی سئوی فنی، بودجهٔ `CWV` و لینک مستندات:**
    1. **ممیزی `20` صفحهٔ SSR عمومی (`/`، `/fa`، `/about`، `/fa/about`، `/privacy`، `/fa/privacy`، `/sample` (`en`/`fa`) و `6` صفحهٔ تخصصی سئو در `en` و `fa`) + `sitemap.xml` (`20` URL با `hreflang`) + `robots.txt`:** `۰` خطا (`seoIssues: []`)، `۰` توکن جایگزین‌نشده، طول `<title>` بین `48–58` کاراکتر، `<meta description>` بین `130–155` کاراکتر، کارت `v5-og-en.webp`/`v5-og-fa.webp` در تمام `20` رندر، `۰` کاراکتر فارسی در صفحات `en` و `۰` واژهٔ «لابی» یا نام کلاب ۵v۵.
    2. **بودجهٔ `CWV` (`LCP < 2.0s` / `CLS = 0`):** هر تصویر دارای `width` و `height` صریح و فایل معتبر روی دیسک؛ حداکثر `1` تصویر `loading="eager" fetchpriority="high"` در هر صفحه؛ حجم بالای تا (`above-the-fold`) بین **`8.7 KiB` تا `62.2 KiB <= 140 KB`** (`home`: `44.1 KiB`).
    3. **صحت لینک‌های داخلی مستندات (`AGENTS.md`، `DOCS_INDEX.md`، `CODING_CONVENTIONS.md`، `PROJECT_MAP.md`):** تمامی لینک‌های نسبی به فایل‌های واقعی روی دیسک اشاره دارند (`brokenLinks: []`).
  - **نتیجهٔ تمام گیت‌های تأیید (همگی ۱۰۰٪ سبز):**
    1. `npm run i18n:check`: **PASSED** (کلاینت `fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`).
    2. `compile_applet` & `lint_applet`: **PASSED** (`Syntax check PASSED: 135 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`188 passed, 0 baseline warnings, 0 failed`).
    4. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED** (`35/35 PASS | 0 FINDINGS` — `Critical: 0, High: 0, Medium: 0, Low: 0`).
    5. `bun test firestore.rules.test.ts`: **PASSED** (`11 pass, 0 fail, 127 expect()`).
  - **اقدام عملی بعدی: اقدام ۹.۳.۲** *(اجرای گیت رگرسیون پایانی کامل، ثبت جدول مقایسهٔ `v4.0 → v5.0` در بخش ۶ و بستن رسمی `v5.0` — `۵۹ / ۵۹ ✅`)*

- **۲۴ دسامبر ۲۰۲۶ — تکمیل `اقدام ۹.۳.۲` و بستن رسمی **`MatchMind CS2 v5.0` (`۵۹ / ۵۹ ✅` — `۲۰ / ۲۰` گام ✅ · فازهای `۰` تا `۹` ✅)** :**
  - **فایل‌های نهایی به‌روزرسانی‌شده برای بستن رسمی نسخه:** `/STATUS.md`، `/docs/PROJECT_MAP.md` (`۵۹ / ۵۹ ✅`) و `/AGENTS.md`.
  - **جدول مقایسهٔ نهایی تکامل پروژه (`v4.0` → `v5.0`):**

    | محور و شاخص کلیدی | خط مبنا در `v4.0` (آغاز `v5.0`) | وضعیت نهایی در **`v5.0`** (`۵۹ / ۵۹ ✅`) |
    | :--- | :--- | :--- |
    | **دقت کالیبراسیون `TTD` بدون `spotted_by`** | `MAE = 869.1 ms` · میانه `1500 ms` · خطای انسداد `15/15 (100%)` · بدون برچسب اطمینان | **`MAE = 0.3 ms` (`-99.97%`)** · میانه `375 ms` · **`0/15 (0% FP)`** + فیلتر اسموک/فلش/وال‌بنگ/عمودی + `ttd_confidence` و `time_to_first_shot_ms` + گارد ضدتوهم AI |
    | **سیستم ریتینگ و تحلیل نوسان راند** | بدون ریتینگ تک‌عددی استاندارد و بدون احتمال برد راندی | **`MatchMind Rating`** (`1.00`-محور، ۵ ستون + تفکیک `CT/T`، `null`-safe) + جدول قطعی `win_prob_table.mjs`، **`Round Swing`** و نمودار تعاملی `swing-chart.js` + اتصال پرش به راند |
    | **نرخ و قالب پخش ۲بعدی (`2D Replay`)** | نرخ ثابت `4Hz` (`16` تیک) و `snapshots_by_player` حجیم داخل `deep.json` | **نرخ تطبیقی `64Hz` در درگیری‌ها** + کدک باینری **`MMR1` (`replay.bin.gz`)**: کاهش **`deep.json` از `4.89–6.41 MB` به `1.23–1.66 MB` (`-75%`)** و بستهٔ کل **`-61%`** + **`Ghost Path Overlay`** |
    | **مقیاس‌پذیری و خودمیزبانی (`Self-Hosting`)** | صف درون‌حافظه‌ای تک‌پردازشی + پارس بدون کانتینر و deduplication | رابط واحد `queue-adapter.js` (`Memory` / `Redis`) + `APP_ROLE=all\|web\|worker` + `lbzip2` ایمن (`shell:false`) + **`match_hash dedupe` (`24h`)** + `/deploy/` (`Docker`, `Compose`, `Caddy`) + `GET /api/health` |
    | **مربی هوشمند عاملی (`Agentic Coach`)** | چت متنی کنار برنامه بدون اجرای اکشن داخل فضای کار | **`6` ابزار Allowlisted** در `ai-tools/registry.js` (حداکثر `3` فراخوانی/نوبت، پیش‌نمایش و تأیید `HITL` کاربر برای پرش رادار، تخته تاکتیک، اهداف و To-Do) + گارد مالکیت و صفر نشت کلاب |
    | **اتوماسیون همگام‌سازی و لیگ‌ها** | همگام‌سازی دستی/تکی برای Steam و FACEIT | همگام‌سازی بی‌کلیک **`Option A`** (`/pending_imports/*` با `TTL 7d` و صفر Refresh Token درایو) + **`ProviderAdapter`** برای **`6` لیگ** (پشتیبانی کامل **`ESEA` از `FACEIT`** و اسکلت ثبت‌شدهٔ `Renown`/`Gamers Club`/`Esportal`) + اسکاوتینگ حریفان و برنامهٔ تمرین هفتگی + کارت اشتراک JPEG |
    | **سخت‌سازی امنیتی و تست نفوذ `Red-Team`** | قوانین پایه بدون مجموعهٔ تست حملهٔ متمرکز | تست خودکار **`security_redteam_test.mjs` (`RT-1..RT-8` — `35/35 PASS, 0 Findings`)**، CSP سخت بدون `unsafe-eval`/`unsafe-inline`، گارد `Origin/CSRF`، ضد-SSRF IPv4/IPv6 و ۱۰۰٪ رد کلید در مرورگر |
    | **ویترین عمومی، تصویرسازی و سئو** | ۷ تصویر قدیمی و ۳ صفحهٔ تخصصی | **`9` دارایی جدید `v5-*.webp`** (بالای تا `<= 62.2 KiB <= 140 KB` · `CLS = 0`) + بازطراحی `/`, `/fa`, `/about`, `/privacy` و **`6×2` صفحهٔ تخصصی سئو (`20` URL در `sitemap.xml`)** + اسکیمای کامل JSON-LD و صفر نشت کلاب |
    | **پوشش کد، دوزبانه‌سازی و کش آفلاین** | `113` فایل JS · `2,790` / `157` کلید `i18n` · `146` تست قراردادی · `10` تست Firestore · `SW v89` | **`135` فایل JS** · **`3,070` / `198` کلید `i18n`** (`53` namespace) · **`188` تست قراردادی** · **`11` تست Firestore (`127 expect()`)** · **`0` آسیب‌پذیری در `120` پکیج** · **`SW cs2-lobby-pwa-v111` (`84` asset)** |

  - **نتیجهٔ کامل تمام گیت‌های رگرسیون نهایی `v5.0` (همگی ۱۰۰٪ سبز — `0 failed`):**
    1. `npm run i18n:check`: **PASSED** (`fa=3070, en=3070` در `53` namespace، HTML `unique=497, missingFa=0, missingEn=0`، سرور `fa=198, en=198`, `persianInEn=0`).
    2. `compile_applet` & `lint_applet`: **PASSED** (`135 JS files verified cleanly` + `eslint firestore.rules`).
    3. `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (**`188 passed, 0 baseline warnings, 0 failed`**).
    4. `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED** (**`35/35 PASS | 0 FINDINGS`** — `Critical: 0, High: 0, Medium: 0, Low: 0`).
    5. `node demo-extractor/tests/calibration_audit_test.mjs --max-mae=434.5 --max-fp-rate=0`: **PASSED** (**`MAE = 0.3 ms`**, **`Occlusion FP = 0/15 (0%)`**).
    6. `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (**`11 passed, 0 failed`**, `overview $defs=56`, `deep $defs=34`).
    7. `node demo-extractor/tests/v4_metrics_harness_test.mjs` & `mistakes_unit_test.mjs`: **PASSED** (`ovErrs=0, dpErrs=0` و **`9/9 passed`**).
    8. `bun test firestore.rules.test.ts`: **PASSED** (**`11 pass, 0 fail, 127 expect()`**).
    9. `bun audit --prod`: **PASSED** (`No vulnerabilities found`, `120 packages checked`).
  - **اقدام عملی بعدی: ندارد — نقشهٔ راه `MatchMind CS2 v5.0` با `۵۹ / ۵۹ ✅` به‌صورت کامل بسته شد.**
