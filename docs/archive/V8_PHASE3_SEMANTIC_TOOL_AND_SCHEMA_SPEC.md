> 📦 **سند تاریخی / بایگانی‌شده (Archived — v8.0):** این فایل مشخصات پیاده‌سازی‌شده و تکمیل‌شدهٔ نقشهٔ راه `MatchMind CS2 v8.0` (`۴۷ / ۴۷ ✅ — ۱۰۰٪`) است. آرشیو ردیاب `v8.0` در [`STATUS_V8.md`](./STATUS_V8.md) و وضعیت فعال پروژه در [`/STATUS.md`](../../STATUS.md) قرار دارد.

# مشخصات فنی فاز ۳ (`v8.0`): بازطراحی قرارداد ابزار `draw_strat_diagram` (`v2.1`) و دورزدن محدودیت‌های LLM

> **سند بالادستی:** [`/STATUS.md`](../../STATUS.md) (`فاز ۳` · گام‌های `۳.۱` تا `۳.۳` · اقدامات `3.1.1` تا `3.3.2` — جمع **`۱۰`** اقدام اتمی)  
> **قانون ثبت پیشرفت (`Test-Before-Log`):** هیچ اقدامی در `/STATUS.md` (نه تیک `[x]` و نه ردیف لاگ) **نباید پیش از پیاده‌سازی کامل و عبور واقعی تست‌های همان اقدام** ثبت شود.  
> **پیش‌نیاز:** تکمیل فازهای ۱ و ۲ (`scene-grounding.js`, `callout-catalog.js`, `spatial-validator.js`).  
> **هدف این سند:** پایان دادن به مدل ناکارآمد «حدس پیکسل خام» و ساخت یک قرارداد **معنادار و توضیح‌محور (`Semantic-First`)** تا مدل زبانی صرفاً بگوید *چه کسی، با کدام دارایی، از کدام کال‌اوت به کجا و **دقیقاً به چه علتی** تغییر کند* — و کامپایلر قطعی سرور بقیهٔ کار (تزریق `Before` واقعی، مختصات، `A*`، `angle_deg` و `utility_vector`) را انجام دهد.

---

## ۱. اصل طراحی برای پوشش محدودیت‌های هوش مصنوعی

مدل‌های زبانی (`LLM`ها، به‌ویژه مدل‌های سبک‌تر با `thinking_level` کم) در ۳ کار ذاتاً ضعیف‌اند:
1. تخمین مختصات پیکسلی دقیق `(x, y)` روی یک بوم ۲بعدی.
2. به‌خاطر سپردن مرز دیوارها و طبقات `upper/lower`.
3. حفظ کامل تمام موجودی‌ها و مختصات `Before` در حافظهٔ خروجی.

بنابراین در **`v8.0`** تقسیم وظایف معکوس می‌شود:
| وظیفه | چه کسی انجام می‌دهد؟ |
| :--- | :--- |
| ساخت لایهٔ `Before` (موقعیت واقعی همهٔ بازیکنان، `yaw_deg`، بمب، یوتیلیتی فعال و موجودی) | **۱۰۰٪ کد قطعی سرور (`scene-grounding.js`)** |
| تبدیل نام `callout` به مختصات دقیق رادار و طبقه | **۱۰۰٪ کد قطعی سرور (`callout-catalog.js`)** |
| چک فضای قابل‌حرکت، اسنپ و رسم مسیر غیرخطی بدون برخورد به دیوار | **۱۰۰٪ کد قطعی سرور (`spatial-validator.js` + `A*`)** |
| محاسبهٔ `angle_deg` مخروط دید از `at → aimAt` | **۱۰۰٪ کد قطعی سرور** |
| چک اینکه بازیکن واقعاً اسموک/فلش را در دست داشته یا نه | **۱۰۰٪ کد قطعی سرور** |
| تشخیص تاکتیکی اشتباه، پیشنهاد اصلاح، اولویت‌بندی مراحل (`1..10`) و توضیح چرایی هر المان | **هوش مصنوعی (مربی هوشمند)** |

---

## ۲. جزئیات اجرایی گام ۳.۱ — ارتقای سازگار با عقب‌روی `strat.schema.v2` (`v2.1`)

### اقدام `3.1.1` — افزودن فیلدهای `v2.1` به اسکیمای `strat.schema.v2.json`
- **فایل هدف:** `demo-extractor/data/strat_board/strat.schema.v2.json`.
- **مشخصات فنی پیاده‌سازی (کاملاً اختیاری و سازگار با اسناد قدیمی `v1` و `v2.0.0`):**
  1. افزودن شیء اختیاری **`coaching_summary`** در ریشهٔ `stratDocumentV2`:
     ```json
     {
       "problem_summary": "ورود تنها به Mid بدون اسموک Window و بدون پوشش هم‌تیمی",
       "correction_summary": "۱) صبر ۳ ثانیه برای هم‌تیمی، ۲) اسموک Window از Top Mid، ۳) پیک با فلش پاپ",
       "expected_outcome": "کاهش احتمال مرگ بدون ترید و بستن زاویهٔ AWP مدافع",
       "grounding_mode": "demo_snapshot | callout_anchored | schematic",
       "inventory_check": "verified | partial | template_requires_buy | unverified",
       "confidence": "high | medium | low"
     }
     ```
     سقف طول: `problem_summary <= 220`، `correction_summary <= 280`، `expected_outcome <= 200`.
  2. افزودن شیء اختیاری **`grounding_report`** در ریشهٔ `stratDocumentV2`:
     - `snapped_count`, `rejected_count`, `astar_routed_count`, `warnings[]` (حداکثر ۸ آیتم کوتاه مثل `UTILITY_NOT_IN_INVENTORY`, `SIGHTLINE_BLOCKED_BY_WALL`, `CROSS_DECK_UTILITY_REVIEW`).
  3. افزودن فیلدهای اختیاری روی تمام المان‌های `arrow`, `utility_vector`, `sightline_cone`, `token`, `timing_marker`, `bomb`:
     - `step_order`: عدد صحیح `1..12` (برای شماره‌گذاری `① ② ③` متصل به لیست توضیحی).
     - `reason`: رشته تا `160` کاراکتر (توضیح دلیل دقیق وجود این فلش/اسموک/زاویه).
     - `callout_anchor`: نام کال‌اوت مرجع (تا `48` کاراکتر).
  4. هماهنگ‌سازی سقف `label <= 40` و `notes <= 600` و حفظ `additionalProperties: false` و سقف `150 KB`.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** پارس JSON معتبر است و اسناد قدیمی `v1`/`v2.0.0` بدون خطا اعتبارسنجی می‌شوند.

### اقدام `3.1.2` — همگام‌سازی validator/sanitizer در `demo-extractor/strat_schema_v2.mjs`
- **فایل هدف:** `demo-extractor/strat_schema_v2.mjs`.
- **مشخصات فنی پیاده‌سازی:**
  1. پذیرش و اعتبارسنجی فیلدهای `coaching_summary`، `grounding_report`، `step_order` (`1..12`)، `reason` (`<= 160`) و `callout_anchor` (`<= 48`).
  2. رد صریح کلیدهای prototype ممنوع (`__proto__`, `constructor`, `prototype`)، طول بیش از سقف و `step_order` خارج از بازه.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** **`npm run build`** + اجرای `strat_schema_v2_test.mjs` سبز بماند.

### اقدام `3.1.3` — همگام‌سازی `strat-board-state.js` بدون دانگرید به `v1`
- **فایل هدف:** `public/js/components/strat-board-state.js` (`sanitizeV2BaseElement`, `sanitizeUtilityVectorItem`, `sanitizeSightlineConeItem`, `sanitizeTimingMarkerItem`, `convertStratV1ToV2`, `applyCoachDraftToSuggestedLayer`).
- **مشخصات فنی پیاده‌سازی:**
  1. حفظ فیلدهای `coaching_summary`، `grounding_report`، `step_order`، `reason`، و `callout_anchor` در تمام مسیرهای clone / sanitize / Undo-Redo.
  2. در `convertStratV1ToV2` و `applyCoachDraftToSuggestedLayer`: حفظ صریح `schema_version: '2.0.0'` و عدم حذف لایه‌های `utility`, `sightlines`, `timing` هنگام ادغام پیش‌نویس مربی روی صحنهٔ واقعی ریپلی.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** یک سند دارای `coaching_summary` و `utility_vector` دارای `reason` پس از عبور از Undo/Redo و `applyCoachDraftToSuggestedLayer` هیچ فیلدی از دست نمی‌دهد؛ **`strat_v2_state_test.mjs`** سبز شود.

### اقدام `3.1.4` — به‌روزرسانی `strat_schema_v2_test.mjs` برای قرارداد `v2.1`
- **فایل هدف:** `demo-extractor/tests/strat_schema_v2_test.mjs`.
- **موارد آزمون:** پذیرش اسناد `v1` و `v2.0.0` و `v2` دارای `coaching_summary`/`grounding_report`/`reason`، رد کلیدهای prototype ممنوع (`__proto__`)، رد طول بیش از سقف و رد `step_order` نامعتبر.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** اجرای `node demo-extractor/tests/strat_schema_v2_test.mjs` با خروج `0`.

---

## ۳. جزئیات اجرایی گام ۳.۲ — ابزار معنادار `draw_strat_diagram` و کامپایلر قطعی سرور

### اقدام `3.2.1` — بازطراحی اسکیمای `draw_strat_diagram` در `server/services/ai-tools/registry.js`
- **فایل هدف:** `server/services/ai-tools/registry.js` (حوالی خطوط `563–628` و `875–942`).
- **مشخصات فنی پیاده‌سازی (Semantic-First + سازگار با عقب‌رو):**
  1. **فیلدهای سطح بالا:**
     - `mapSlug` (الزامی)
     - `side` (`'T' | 'CT'`، الزامی)
     - `level` (`'upper' | 'lower'`، اختیاری — در مپ‌های چندطبقه خودکار از `sourceAnchor` یا کال‌اوت استنتاج می‌شود)
     - `title` (الزامی، تا `80` کاراکتر)
     - `mode` (`'fix_current_moment' | 'next_round_template'`، پیش‌فرض `'fix_current_moment'`)
     - **`problemSummary`** (الزامی تا `220` کاراکتر)
     - **`correctionSummary`** (الزامی تا `280` کاراکتر)
     - **`expectedOutcome`** (اختیاری تا `200` کاراکتر)
     - `notes` (اختیاری تا `600` کاراکتر)
     - **`sourceAnchor`**: `{ matchId, roundNumber, tick?, sec?, criticalMomentId?, callout?, level?, focusPlayerId? }` (برای تزریق ۱۰۰٪ خودکار `Before` سمت سرور!)
  2. **آرایهٔ معنادار `actions[]` (سقف `10` اقدام در هر طرح — اولویت اصلی در `v8.0`):**
     - `kind: 'move_player'` → `{ step, side, actorLabel, fromCallout?, toCallout?, fromX?, fromY?, toX?, toY?, level?, phase?, reason }`
     - `kind: 'throw_utility'` → `{ step, side, grenade: 'smoke'|'flash'|'molotov'|'he', fromCallout?, toCallout?, fromX?, fromY?, toX?, toY?, throwStyle?, level?, phase?, reason }`
     - `kind: 'hold_angle'` → `{ step, side, actorLabel, atCallout?, aimAtCallout?, atX?, atY?, aimAtX?, aimAtY?, fovDeg?, level?, phase?, reason }`
     - `kind: 'place_marker'` → `{ step, markerKind: 'bomb'|'text'|'timing_marker', atCallout?, x?, y?, label, level?, phase?, reason }`
     - **قاعدهٔ حیاتی:** `reason` (`10..160` کاراکتر) برای **تمام** آیتم‌های `actions[]` **اجباری** است تا دیگر هیچ اسموک یا فلش «بی‌علت» تولید نشود!
  3. **سازگاری عقب‌رو با `elements[]` قدیمی:** برای پیام‌های تاریخچهٔ چت که قبلاً ذخیره شده‌اند، validator فرانت‌اند همچنان شکل قدیمی `elements[]` را می‌پذیرد (اما declaration ارائه‌شده به Gemini در `v8.0` از `actions[]` استفاده می‌کند).
- **معیار پذیرش (`DoD`):** هر فراخوانی جدید `draw_strat_diagram` بدون `problemSummary`، `correctionSummary` یا `reason` روی `actions[]` در `registry.js` رد و بازخورد شفاف به مدل برگردانده می‌شود.

### اقدام `3.2.2` — ساخت هستهٔ `strat-compiler.js`: تزریق `Before` و تفکیک `actions[]`
- **فایل جدید:** `server/services/ai-tools/strat-compiler.js`.
- **جریان اجرا (مرحلهٔ تفکیک معنایی به المان‌های خام):**
  1. **گام اول (`Before`):** اگر `sourceAnchor` معتبر (یا `coachSceneContext.sceneSnapshot` منطبق) موجود است → فراخوانی `buildGroundedBeforeScene()` برای ساخت لایهٔ `layers.actual` + `focusInventory`.
  2. **گام دوم (تفکیک مکان هر action):** برای هر اقدام در `actions[]`:
     - اولویت مکان: `atCallout / fromCallout / toCallout / aimAtCallout` ← مختصات از `callout-catalog.js`؛
     - در غیر این صورت: اگر `actorLabel` با بازیکنی در `groundedBefore.players` تطابق دارد، **`from` به‌طور خودکار از موقعیت واقعی آن بازیکن در `Before` پر می‌شود.**
     - فقط در آخرین اولویت: استفاده از مختصات عددی `x/y` (آماده برای عبور از `spatial-validator.js`).
  3. محاسبهٔ خودکار `angle_deg` برای `hold_angle` از `at → aimAt` با `resolveAngleDegBetweenPoints`.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** تبدیل یک `move_player` و `hold_angle` بدون هیچ عدد مختصاتی از روی `Before` و `callout-catalog` به المان خام با `angle_deg` دقیق در **`npm run build`** + تست واحد عبور کند.

### اقدام `3.2.3` — اتصال `spatial-validator.js` و تولید `compiledBoardDoc` (`v2.1`) در `strat-compiler.js`
- **فایل هدف:** `server/services/ai-tools/strat-compiler.js`.
- **جریان اجرا (مرحلهٔ اعتبارسنجی و بسته‌بندی نهایی):**
  1. عبور کل المان‌های خام از `spatial-validator.js` (`snap`, مسیر `A*` با RDP، قفل طبقه، clipping زاویهٔ دید، گارد موجودی نارنجک و زمان حرکت).
  2. تولید شیء کامل `compiledBoardDoc` منطبق بر `strat.schema.v2` (همراه `layers.{actual, suggested, utility, sightlines, timing}`, `coaching_summary`, `grounding_report`, `source_context`, `is_coach_draft: true`).
  3. بازگرداندن `rejectedReasons[]` ساختاریافته برای حلقهٔ خوداصلاحی LLM در فاز ۴.
  4. حفظ سازگاری عقب‌رو با ورودی `elements[]` قدیمی.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** یک اقدام کامل بدون عدد به `compiledBoardDoc` معتبر با مسیر `A*`، `grounding_report` و `coaching_summary` تبدیل می‌شود و المان ناموجود در موجودی داخل `rejectedReasons[]` برمی‌گردد؛ **`npm run build`** + تست واحد عبور کند.

### اقدام `3.2.4` — همگام‌سازی گارد مالکیت و ضدنشت کلاب در `ownership-guard.js`
- **فایل هدف:** `server/services/ai-tools/ownership-guard.js` (بخش `draw_strat_diagram` خطوط `520–577`).
- **مشخصات فنی پیاده‌سازی:**
  1. بررسی مالکیت `sourceAnchor.matchId` و بازهٔ `sourceAnchor.roundNumber` (دقیقاً مشابه `sourceContext`).
  2. گسترش `fieldsToCheck` در حالت `solo_pro` به: `problemSummary`, `correctionSummary`, `expectedOutcome`, `notes`, `actions[i].reason`, `actions[i].actorLabel`, `actions[i].label`, `actions[i].fromCallout`, `actions[i].toCallout`, `actions[i].atCallout`.
  3. تضمین حفظ `allowPublicUser: false` و جداسازی مطلق `personal_drive` در برابر `club_lobby`.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** هرگونه ارجاع به نام‌های کلاب ۵v۵ در `reason` یا `problemSummary` در فضای `solo_pro` با `CLUB_LEAK_BLOCKED` مسدود می‌شود و تست مستقیم + **`smoke_contract_test.mjs --strict`** سبز می‌مانند.

---

## ۴. جزئیات اجرایی گام ۳.۳ — تست جامع کامپایلر و قرارداد امنیتی

### اقدام `3.3.1` — ساخت `demo-extractor/tests/v8_strat_compiler_test.mjs`
- **فایل جدید:** `demo-extractor/tests/v8_strat_compiler_test.mjs`.
- **موارد آزمون حداقل (۹ تست):**
  1. کامپایل `actions[]` بدون هیچ مختصات عددی (صرفاً `from` از `Before` + `toCallout`).
  2. تولید مسیر `A*` برای `move_player` و ثبت `step_order` و `reason`.
  3. تولید `utility_vector` برای `throw_utility` و ثبت `throw_style` / `phase`.
  4. محاسبهٔ دقیق `angle_deg` برای `hold_angle` از `atCallout -> aimAtCallout`.
  5. تزریق قطعی `Before` واقعی از `sourceAnchor` و حفظ `side: 'T'` و `side: 'CT'`.
  6. عملکرد روی مپ چندطبقهٔ `de_nuke` (طبقهٔ `lower`) بدون هاردکد `upper`.
  7. برگرداندن `rejectedReasons[]` برای مختصات `OFF_MAP_VOID` و `UTILITY_NOT_IN_INVENTORY`.
  8. مسدودسازی نشت کلاب در `solo_pro`.
  9. سازگاری عقب‌رو با فرمت `elements[]` قدیمی.

### اقدام `3.3.2` — همگام‌سازی تست‌های امنیتی و XSS روی فیلدهای جدید
- **فایل هدف:** `demo-extractor/tests/strat_phase5_security_contract_test.mjs` (و در صورت کشف شکاف جدید، `security_redteam_test.mjs`).
- **موارد آزمون:** تزریق `<script>`/`<img onerror>` داخل `problemSummary`, `correctionSummary`, `reason`, `toCallout` و اطمینان از sanitize شدن در `registry.js` و `esc()` در فرانت‌اند؛ تزریق `NaN`/`Infinity`/`-9999` و اطمینان از رد صریح بدون `clamp` مخفی.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** اجرای **`node demo-extractor/tests/strat_phase5_security_contract_test.mjs`** و **`node demo-extractor/tests/security_redteam_test.mjs --strict`** با `0` یافته.
