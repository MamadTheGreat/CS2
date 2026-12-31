> 📦 **سند تاریخی / بایگانی‌شده (Archived — v8.0):** این فایل مشخصات پیاده‌سازی‌شده و تکمیل‌شدهٔ نقشهٔ راه `MatchMind CS2 v8.0` (`۴۷ / ۴۷ ✅ — ۱۰۰٪`) است. آرشیو ردیاب `v8.0` در [`STATUS_V8.md`](./STATUS_V8.md) و وضعیت فعال پروژه در [`/STATUS.md`](../../STATUS.md) قرار دارد.

# مشخصات فنی فاز ۴ (`v8.0`): بازمهندسی پایپ‌لاین مربی هوشمند، حلقهٔ خوداصلاحی و مستر پرامپت `v8.0`

> **سند بالادستی:** [`/STATUS.md`](../../STATUS.md) (`فاز ۴` · گام‌های `۴.۱` تا `۴.۲` · اقدامات `4.1.1` تا `4.2.4` — جمع **`۸`** اقدام اتمی)  
> **قانون ثبت پیشرفت (`Test-Before-Log`):** هیچ اقدامی در `/STATUS.md` (نه تیک `[x]` و نه ردیف لاگ) **نباید پیش از پیاده‌سازی کامل و عبور واقعی تست‌های همان اقدام** ثبت شود.  
> **پیش‌نیاز:** تکمیل فازهای ۱، ۲ و ۳ (`scene-grounding.js`, `callout-catalog.js`, `spatial-validator.js`, `strat-compiler.js`).  
> **هدف این سند:** رفع گلوگاه‌های اجرایی در `/api/ai/chat` (`maxHops`, شرط `wantsDeepDetails`, مدل سبک `thinking_level: 'minimal'`)، راه‌اندازی **حلقهٔ خوداصلاحی ۱-باره (Self-Correction Loop)** وقتی کامپایلر سرور المان نامعتبر یا نارنجکِ نداشتنی را رد می‌کند، و تدوین پروتکل شفاف مربی‌گری تصویری در `coach-master-prompt.js` (`v8.0.0`).

---

## ۱. تشخیص مبنا (گلوگاه‌های تأییدشده در `ai.routes.js` و `coach-master-prompt.js`)

1. **خفه‌شدن `maxHops` (`server/routes/ai.routes.js:1970, 2002`):** `maxHops = 3` با `hop < maxHops - 1` یعنی مدل در کل فقط **۲ نوبت** حق فراخوانی ابزار دارد. بعد از `read_match_overview` و `read_match_deep`، ابزار `draw_strat_diagram` عملاً از دسترس خارج می‌شود.
2. **مخفی‌شدن ابزارهای دمو در خط `1964`:** اگر `scopedMatchDemoCoaching` لود باشد و پیام کاربر با regex محدود `wantsDeepDetails` تطابق نداشته باشد، `activeDemoTools` خالی (`[]`) می‌شود!
3. **محدودیت استدلال هندسی با `thinking_level: 'minimal'` (`ai.routes.js:1974–1977`):** درخواست‌های تاکتیکی تصویری روی همان مدل سبک و تنظیم `minimal` چت‌های روزمره اجرا می‌شوند.
4. **سکوت مستر پرامپت (`coach-master-prompt.js:114, 129, 184, 199`):** فقط نام `draw_strat_diagram` ذکر شده و هیچ قانونی برای *زمان مجاز رسم*، *چک موجودی*، *اتصال `Before` واقعی* و *الزام به توضیح دلیل هر المان* وجود ندارد.

---

## ۲. جزئیات اجرایی گام ۴.۱ — اصلاح پایپ‌لاین `/api/ai/chat` و `gemini.js`

### اقدام `4.1.1` — افزودن `wantsVisualCoaching`، `maxHops = 4` و بودجهٔ `45000ms` در `ai.routes.js`
- **فایل هدف:** `server/routes/ai.routes.js` (حوالی خطوط `1963–2010`).
- **مشخصات فنی پیاده‌سازی:**
  1. تعریف تشخیص‌دهندهٔ سبک و قابل‌تست `wantsVisualCoaching(rawMessage, coachSceneContext)` (شامل واژه‌های فارسی/انگلیسی: `تخته`, `تاکتیک`, `بکش`, `رسم`, `نقشه`, `رادار`, `جایگیری`, `پوزیشن`, `زاویه`, `اسموک`, `فلش`, `مولوتف`, `چطور اصلاح`, `strat`, `board`, `draw`, `diagram`, `smoke`, `flash`, `position`, `angle`, `fix`, `correct`, `how to play`, یا حضور `coachSceneContext.mistakeCode / criticalMomentId`).
  2. وقتی `wantsVisualCoaching === true`: `maxHops = 4` (۳ نوبت مجاز ابزار + ۱ نوبت جمع‌بندی نهایی متنی) و سقف زمانی ایمن `TOTAL_CHAT_BUDGET_MS` روی `45000ms` (در برابر `40000ms` فعلی).
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** تست واحد `wantsVisualCoaching` روی نمونه‌های مثبت/منفی فارسی و انگلیسی + **`npm run build`** عبور کنند.

### اقدام `4.1.2` — راه‌اندازی حلقهٔ خوداصلاحی ۱-باره (`Self-Correction`) در `gemini.js` و اتصال `strat-compiler.js`
- **فایل‌های هدف:** `server/services/gemini.js` (`processCoachToolCallBatch` و `buildCoachProposalFunctionResult`) و نقطهٔ اتصال در `server/routes/ai.routes.js`.
- **مشخصات فنی پیاده‌سازی:**
  1. هنگام فراخوانی `draw_strat_diagram`: سرور **پیش از صف‌بندی کارت `proposal`**، خروجی `registry.js` و `ownership-guard.js` را از `strat-compiler.js` عبور می‌دهد.
  2. اگر **خطای سخت** وجود داشت (همهٔ اقدام‌ها رد شدند، یا `UTILITY_NOT_IN_INVENTORY`، یا `OFF_MAP_VOID`، یا `UNREACHABLE_PATH`):
     - خروجی `buildCoachProposalFunctionResult` با `status: 'needs_correction'`، لیست صریح `rejectedItems[]` (شامل دلیل، کال‌اوت نزدیک‌تر پیشنهادی، و `focusInventory` واقعی) به Gemini برگردانده می‌شود تا حداکثر **۱ بار** طرح را اصلاح کند (برای جلوگیری از حلقهٔ بی‌نهایت!).
  3. اگر طرح معتبر بود (یا پس از اصلاح حداکثر چند warning غیرسخت داشت)، `compiledBoardDoc` آماده همراه `grounding_report` روی `proposedAction` قرار می‌گیرد (بدون هیچ نوشتن خودکار در دیتابیس/درایو پیش از کلیک کاربر).
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** شبیه‌سازی پاسخ ابزار نامعتبر (اسموکِ ناموجود / مختصات خارج از مپ) دقیقاً `status: 'needs_correction'` همراه `rejectedItems[]` برمی‌گرداند و حداکثر ۱ بار retry می‌شود؛ **`npm run build`** + آزمون واحد عبور کند.

### اقدام `4.1.3` — بازنگری `wantsDeepDetails` و گیت `allowed_visual_mode`
- **فایل هدف:** `server/routes/ai.routes.js` (خطوط `1963–1969`).
- **مشخصات فنی پیاده‌سازی:**
  1. `activeDemoTools` فعال می‌ماند هرگاه `!scopedMatchDemoCoaching || wantsDeepDetails || wantsVisualCoaching` باشد.
  2. اگر `allowed_visual_mode === 'text_only'` است (مثلاً هیچ نقشه یا دمو مشخص نیست)، به مدل دستور صریح داده می‌شود فقط توضیح متنی بدهد و از `draw_strat_diagram` برای ساخت تصویر خیالی خودداری کند.
  3. اگر کاربر فایل دمو شخصی دارد اما توکن Drive متصل نیست (`!personalDriveToken`)، در صورت درخواست رسم، `mode: 'next_round_template'` و برچسب صریح «بر اساس اطلاعات عمومی نقشه — بدون اسنپ‌شات واقعی دمو» استفاده می‌شود.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** وقتی کاربر بدون ذکر کلمهٔ «tick» بپرسد «این اشتباه راند ۴ رو روی تخته نشون بده»، ابزارهای دمو فعال‌اند و در حالت `text_only` رسم غیرمجاز بسته می‌شود؛ **`npm run build`** + آزمون واحد عبور کند.

### اقدام `4.1.4` — سیاست پویا برای `thinking_level` و انتخاب مدل روی درخواست‌های تصویری
- **فایل هدف:** `server/routes/ai.routes.js` (خطوط `1974–1977`).
- **مشخصات فنی پیاده‌سازی:**
  1. چت‌های عادی/سریع (`wantsVisualCoaching === false`): همان زنجیرهٔ سبک و ارزان فعلی (`gemini-helium` با `minimal` ← `gemini-3.5-flash-lite`).
  2. درخواست‌های تصویری و اصلاح تاکتیک (`wantsVisualCoaching === true`):
     - تلاش اول: `gemini-helium` با **`thinking_level: 'low'`** (برای بهبود استدلال چندمرحله‌ای `Before → Error → Fix → Inventory Check`).
     - فالبک: `gemini-4-hydrogen` (`thinking_level: 'low'`) یا `gemini-3.5-flash-lite` با timeout مناسب، بدون آسیب به سهمیه یا بودجهٔ زمانی کل (`45s`).
  3. حفظ کامل منطق کلید چرخشی و خطاهای `BYOK` در `server/services/gemini.js`.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** عدم تغییر مسیر روی چت‌های سادهٔ غیرتصویری و فعال‌شدن `thinking_level: 'low'` فقط وقتی `wantsVisualCoaching === true` است؛ **`npm run build`** + بررسی واحد عبور کند.

---

## ۳. جزئیات اجرایی گام ۴.۲ — مستر پرامپت `v8.0.0`، تزریق کال‌اوت‌ها و آزمون طلایی

### اقدام `4.2.1` — افزودن پروتکل «مربی تاکتیکی تصویری (`Visual Coaching Protocol v8.0`)» در `coach-master-prompt.js`
- **فایل هدف:** `server/services/ai-context/coach-master-prompt.js` (ارتقای `COACH_MASTER_PROMPT_VERSION` به `'8.0.0'`).
- **قواعد اجباری تزریق‌شده در مستر پرامپت `v8.0.0` (`fa` و `en` متقارن):**
  1. **زمان مجاز رسم:** فقط وقتی `allowed_visual_mode !== 'text_only'` است و تصویر واقعاً به درک اشتباه/اصلاح کمک می‌کند.
  2. **استفادهٔ اجباری از `sourceAnchor` و `callout`:** همیشه `sourceAnchor` (`matchId`, `roundNumber`, `tick`, `criticalMomentId`, `level`) را برای پرشدن واقعی `Before` ارسال کن و تا جای ممکن از نام کال‌اوت‌های معتبر نقشه استفاده کن (نه حدس مختصات عددی).
  3. **قانون طلایی صداقت موجودی:** پیش از افزودن `throw_utility` به `actions[]`، `focus_utility_on_hand` را بررسی کن؛ اگر بازیکن آن نارنجک را نداشته (`0`/`false`)، **هرگز** در `mode: 'fix_current_moment'` تجویزش نکن (یا بدون آن نارنجک اصلاح بده، یا صریحاً `mode: 'next_round_template'` بگذار).
  4. **الزام توضیح دوطرفه:** `problemSummary`، `correctionSummary`، `expectedOutcome` و `reason` اختصاصی برای تک‌تک `actions[]` به زبان روان و بدون کد داخلی (کدها فقط در `[TECH_DETAILS]`).
  5. **محدودیت تعداد و وضوح:** بین `2` تا `6` اقدام مؤثر و متمرکز.
  6. **مرز `solo_pro`:** هرگز از نام تیم‌ها، بازیکنان یا تاکتیک‌های کلاب ۵v۵ یاد نکن.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** هر دو نسخهٔ `fa` و `en` کامل و متقارن‌اند و بدون هیچ کاراکتر فارسی داخل `en` از **`npm run build`** عبور می‌کنند.

### اقدام `4.2.2` — هم‌ترازی دستورالعمل تصویری در `ai.routes.js` (خطوط `1474` و `1551`)
- **فایل هدف:** `server/routes/ai.routes.js` (خطوط `1474` و `1551`).
- **مشخصات فنی پیاده‌سازی:**
  1. هم‌ترازی دستورالعمل فارسی و انگلیسی `draw_strat_diagram` در مسیر چت با پروتکل `Visual Coaching v8.0` (اشاره به `actions[]`، `sourceAnchor` و اجباری‌بودن `reason`).
  2. صفر فارسی داخل نسخهٔ `en` و صفر نشت کلاب ۵v۵ در حالت `solo_pro`.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** **`npm run build`** + **`smoke_contract_test.mjs --strict`** بدون خطا عبور کنند.

### اقدام `4.2.3` — تزریق فشردهٔ `callout_catalog` نقشهٔ فعال و پالایش `grounding_report`
- **فایل هدف:** `server/routes/ai.routes.js`.
- **مشخصات فنی پیاده‌سازی:**
  1. هرگاه `wantsVisualCoaching === true` و نقشهٔ فعال (`scope.mode === 'match'`, `radarFocus`, `coachSceneContext.mapName` یا نام مپ ذکرشده در `rawMessage`) مشخص باشد، فهرست فشردهٔ `listMapCalloutsForPrompt(mapSlug, activeLevel)` (~`350–450` کاراکتر) به انتهای `scopeInstruction` اضافه می‌شود.
  2. پالایش `grounding_report` و `coaching_summary` با `scrubClubLeaksInValue` در حالت `solo_pro` پیش از ارسال پاسخ به کلاینت.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** تزریق دقیق لیست کال‌اوت طبقهٔ درست و پالایش کامل نام کلاب در تست واحد تأیید شود.

### اقدام `4.2.4` — به‌روزرسانی آزمون طلایی `coach_prompt_golden_test.mjs` (`v8.0.0`)
- **فایل هدف:** `demo-extractor/tests/coach_prompt_golden_test.mjs`.
- **موارد آزمون جدید:**
  1. تأیید `COACH_MASTER_PROMPT_VERSION === '8.0.0'`.
  2. حضور قواعد کلیدی `Visual Coaching Protocol` (`sourceAnchor`, `callout`, `focus_utility_on_hand`, `fix_current_moment` / `next_round_template`, `problemSummary`, `reason`).
  3. عدم نشت واژگان کلاب ۵v۵ در حالت `solo_pro` (`fa` و `en`).
  4. عدم حضور کاراکتر فارسی در خروجی پرامپت `en`.
  5. آزمون واحد تابع `wantsVisualCoaching` برای پیام‌های فارسی و انگلیسی (مثبت و منفی).
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** اجرای **`node demo-extractor/tests/coach_prompt_golden_test.mjs`** با خروج `0`.
