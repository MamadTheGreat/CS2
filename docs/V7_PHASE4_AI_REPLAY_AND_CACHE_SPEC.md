# مشخصات فنی فاز ۴ (`v7.0`): هم‌ترازی مربی هوشمند، پیش‌محاسبهٔ رادار و نسخه‌دار کردن کش

> **سند بالادستی:** [`/STATUS.md`](../STATUS.md) (`فاز ۴` · گام‌های `۴.۱` تا `۴.۲` · اقدامات `4.1.1` تا `4.2.2`)  
> **پیش‌نیاز:** تکمیل فاز `۳` (`verdict_engine.mjs` و خروجی یکپارچهٔ `mistakes.js`).  
> **هدف این سند:** تضمین اینکه خروجی مربی هوشمند AI، خلاصهٔ مسابقه (`recaps.js`)، سیگنال‌های سطح مچ (`coaching.js`)، بازپخش رادار ۲بعدی (`radar-map.js`) و کش ذخیره شده روی Google Drive (`match-insights-cache.json`) همگی دقیقاً از **همان احکام واحد نسل هفتم** تغذیه شوند و کش‌های قدیمی مانع نمایش اصلاحات جدید نشوند.

---

## ۱. تشخیص مبنا (انفصال فعلی بین موتور تحلیل، مربی و کش)

1. در حال حاضر `coaching.js` سیگنال‌های عددی کل مچ (مثل `unused_utility_per_death >= 1.5` یا `untraded_death_pct`) را جداگانه می‌سازد، بدون اتصال به راند و لحظهٔ مشخص در `mistakes.js`.
2. `tactical_fact_sheet.mjs` و `chat-context.js` عمدتاً لیست `mistakes` قدیمی و `Model C` سطحی را می‌بینند و از کارهای درست کلیدی (`good_plays`)، تفکیک اشتباه فردی vs تیمی و سطح اطمینان (`confidence`) بی‌خبرند.
3. در `public/js/pages/matches.js` (خط `1332`) و `public/js/pages/upload.js` (خط `949`), خروجی `/api/personal/match-mistakes` در فایل `match-insights-cache.json` روی Google Drive کش می‌شود **بدون بررسی نسخهٔ موتور تحلیلگر (`analyzerVersion`)**. یعنی اگر کاربری قبلاً کش داشته، حتی بعد از آپدیت سرور همیشه همان پاسخ خالیِ قدیمی از Drive خوانده می‌شود!

---

## ۲. جزئیات اجرایی گام ۴.۱ — هم‌ترازی مربی هوشمند، Fact Sheet و خلاصهٔ مسابقه

### اقدام `4.1.1` — اتصال `coaching.js` و `recaps.js` به خروجی موتور احکام `v7.0`
- **فایل‌های هدف:**
  - `server/services/demo-insights/coaching.js`
  - `server/services/demo-insights/recaps.js`
  - `server/services/demo-insights/normalizers.js` (`normalizeMistakesContextSummary`)
- **مشخصات فنی پیاده‌سازی:**
  1. در `coaching.js` (`buildPlayerCoachingSignals` و `computeDossierCoachingInsights`): پیوند هر ضعف یا قوت کلان مچ (مثلاً «مرگ بی‌تِرید بالا» یا «مرگ با یوتیلیتی خرج‌نشده») به حداکثر ۲ مثال مشخصِ راندی (`evidence_verdict_ids` با راند، زمان و منطقه) از موتور احکام، تا نقاط ضعف/قوت کلی با راندهای واقعی پشتیبانی شوند.
  2. در `normalizers.js`: گسترش `normalizeMistakesContextSummary` تا علاوه بر `by_code`، خلاصهٔ `by_scope` (`player` vs `team`)، `by_confidence` (`high`, `medium`, `low`) و `topGoodPlays` (برترین کارهای درست کلیدی) را با حفظ سازگاری عقب‌رو عبور دهد.
  3. در `recaps.js`: تولید بخش «نکات کلیدی راندها» بر اساس احکام `confidence === 'high'` (تفکیک شفاف: **۱ تا ۳ اشتباه فردی/تیمی اصلی** + **۱ تا ۲ حرکت درست کلیدی** که باید تکرار شوند) — با حفظ مرزبندی کامل `solo_pro` و صفر نشت واژگان کلاب.

### اقدام `4.1.2` — ارتقای `tactical_fact_sheet.mjs`، `chat-context.js` و `coach-master-prompt.js`
- **فایل‌های هدف:**
  - `demo-extractor/tactical_fact_sheet.mjs`
  - `server/services/ai-context/chat-context.js`
  - `server/services/ai-context/coach-master-prompt.js`
- **مشخصات فنی پیاده‌سازی:**
  1. اضافه کردن بخش **`verified_verdicts`** به `buildTacticalFactSheet`: شامل حداکثر `6` اشتباه با `confidence === 'high'` (فردی + تیمی) و `4` کار درست کلیدی (`good_plays`) همراه با راند، ثانیه، `tick`، `callout` و دادهٔ پشتیبان (`victim_active_weapon`, `man_state`, `teammate_nearest_m`).
  2. اضافه کردن صریح قانون ضدتوهم در `allowed_claims` / `forbidden_claims` و `coach-master-prompt.js` (`COACH_MASTER_PROMPT_VERSION` ارتقا به `'7.0.0'`):
     - مربی موظف است در تحلیل هر راند باخته بین **خطای فردی بازیکن**، **فروپاشی/خطای تیمی** و **باخت بدون خطای واضح (مثلاً برتری مهارتی/اقتصادی حریف)** تفاوت بگذارد و الگوهای ویژهٔ یک مپ (مثل در A نوک یا کنترل کانال/مید آنوبیس) را به مپ دیگری تعمیم ندهد.
     - مربی هرگز نباید حکم `confidence: 'low'` یا `neutral_insufficient` را به‌عنوان اشتباه قطعی بیان کند.
     - در حالت `solo_pro` تمام فیلدهای `verdicts` نیز از فیلتر `scrubClubLeaksInValue` عبور می‌کنند.

---

## ۳. جزئیات اجرایی گام ۴.۲ — رادار ۲بعدی و نسخه‌دار کردن کش (`match-insights-cache.json`)

### اقدام `4.2.1` — هم‌ترازی پیش‌محاسبهٔ `critical_moments` در `node_pipeline.mjs` و نمایش در `radar-map.js`
- **فایل‌های هدف:**
  - `demo-extractor/node_pipeline.mjs` (انتهای ساخت `deep.json` / `overview.json`)
  - `public/radar-map.js` (بخش `REPLAY_CRITICAL_KIND_META` و مکث خودکار)
- **مشخصات فنی پیاده‌سازی:**
  1. در `node_pipeline.mjs`: اجرای موتور خالص `verdict_engine.mjs` قبل از `extractCriticalMoments`، ثبت `round_verdicts` و تغذیهٔ مستقیم آن به `critical_moments.mjs` تا لحظات `mistake` و `good_play` مستقیماً درون `deep.critical_moments` با `tick` دقیق تولید شوند.
  2. در `radar-map.js`:
     - افزودن متادیتای نوع جدید **`good_play`** به `REPLAY_CRITICAL_KIND_META` (رنگ متمایز سبز/فیروزه‌ای، آیکون و کلید ترجمهٔ `criticalMoments.kindGoodPlay`).
     - به‌روزرسانی فیلتر مکث خودکار در ریپلی (`autoPause`) تا علاوه بر توقف روی اشتباهات و نوسان‌ها، در صورت فعال بودن گزینهٔ «کل لحظات بحرانی» یا پرش از کارت `good_play` در تب ارزیابی، دقیقاً روی همان راند/تیک مکث کند و کانتکست حکم (`verdict`) را نمایش دهد.
     - نگهداری کامل ساختار تک‌فایل `radar-map.js` (ممنوعیت تفکیک فایل).

### اقدام `4.2.2` — نسخه‌دار کردن `match-insights-cache.json` و ابطال خودکار کش‌های منسوخ
- **فایل‌های هدف:**
  - `server/routes/personal.routes.js` (`POST /api/personal/match-mistakes`)
  - `public/js/pages/matches.js` (`loadMistakes`, `loadRecap`, `persistMatchInsightsPatch`)
  - `public/js/pages/upload.js` (پیش‌گرمایش کش بعد از آپلود)
- **مشخصات فنی پیاده‌سازی:**
  1. تعریف ثابت رسمی **`INSIGHTS_ANALYZER_VERSION = '7.0.0'`** در سرور و کلاینت (یا هم‌خوانی مستقیم با فیلد `verdict_engine_version` در پاسخ سرور).
  2. در `matches.js` هنگام خواندن `cachedMistakes` از `match-insights-cache.json` روی Google Drive:
     - بررسی `cachedMistakes?.verdict_engine_version === '7.0.0'` (هم‌چنین در `loadRecap` بررسی نسخهٔ متناظر).
     - اگر نسخه موجود نباشد یا قدیمی‌تر از `'7.0.0'` باشد، **کش به‌عنوان stale نادیده گرفته می‌شود** و درخواست مستقیم به `POST /api/personal/match-mistakes` ارسال و نسخهٔ جدید فوراً جایگزین آن در Drive ذخیره می‌شود.
  3. در `personal.routes.js`: حفظ کامل گارد `definePolicyRoute` (`solo_owner`) و `input-guard.js` بدون تغییر منفی در سقف payload یا مسیرهای کلاب (`allowPublicUser: false`).
- **معیار پذیرش (`DoD`):** باز کردن یک دمو که قبلاً در Drive کش داشته باید خودکار با `v7.0.0` بازمحاسبه شود؛ باز کردن مربی هوشمند در صحنهٔ یک اشتباه یا `good_play` باید دقیقاً همان راند/تیک/دلیل را در `CoachSceneContext` و `tacticalFactSheet` دریافت کند.
