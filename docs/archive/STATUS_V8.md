> 📦 **سند تاریخی / بایگانی‌شده (Archived — v8.0):** این فایل کپی منجمد‌شده از وضعیت نهایی نقشهٔ راه `v8.0` (`۴۷ / ۴۷ ✅ — ۱۰۰٪`) است. مرجع فعال همچنان [`/STATUS.md`](../../STATUS.md) است.

# ردیاب فعال توسعهٔ **`MatchMind CS2 v8.0`** (`STATUS.md`) — بازطراحی هوشمند تخته تاکتیک و مربی تصویری

> **وضعیت فعلی:** ✅ **تکمیل و بسته‌شده (`v8.0`)** — **`۴۷ / ۴۷` اقدام اتمی (`۱۰۰٪ ✅`)** *(فاز ۱ تا فاز ۵ تماماً تکمیل شدند ✅)*
> **اقدام عملی بعدی:** ندارد — **`MatchMind CS2 v8.0`** رسماً تکمیل و در [`docs/archive/STATUS_V8.md`](./STATUS_V8.md) بایگانی شد.
> **سرویس‌ورکر مبنا:** **`cs2-lobby-pwa-v210`**
> **نسخه‌های بایگانی‌شده:** **`v7.1`** (**`۱۱ / ۱۱ ✅`**) · **`v7.0`** (**`۴۲ / ۴۲ ✅`**) · **`v6.0`** (**`۷۲ / ۷۲ ✅`**) · **`v5.0`** (**`۵۹ / ۵۹ ✅`**) · **`v4.0`** (**`۵۶ / ۵۶ ✅`**)

---

## ۰. قانون غیرقابل‌مذاکرهٔ ترتیب اجرا و ثبت پیشرفت (`Test-Before-Log Rule`)

> ⛔ **ممنوعیت مطلق ثبت پیش از تست (`No Speculative Logging`):**
> هیچ دستیار هوش مصنوعی یا توسعه‌دهنده‌ای حق ندارد تیک `[x]` یک اقدام را بزند، شمارندهٔ پیشرفت را بالا ببرد یا ردیفی به «بخش ۵ — لاگ اجرا» اضافه کند **مگر پس از اتمام کامل چرخهٔ ۴مرحله‌ای زیر**:
> 1. **پیاده‌سازی کامل یک اقدام اتمی** دقیقاً منطبق با `DoD` همان اقدام در سند مشخصات مکمل.
> 2. **اجرای واقعی تست‌های مرتبط** با همان اقدام (`npm run build` و تست واحد/قراردادی/امنیتی مربوطه) و مشاهدهٔ خروج `0` بدون خطا.
> 3. **ثبت پس از تأیید:** تنها **پس از** سبزشدن واقعی تست‌ها، تیک `[ ]` به `[x]` تبدیل و ردیف لاگ (همراه نام تست اجراشده و نتیجهٔ عددی واقعی) ثبت می‌شود.
> 4. **در صورت شکست حتی یک تست:** وضعیت اقدام همچنان `[ ]` می‌ماند، شمارنده تغییر نمی‌کند و خطا باید پیش از رفتن به اقدام بعدی یا ثبت لاگ برطرف شود.

---

## ۱. هدف، تصمیم‌های معماری قفل‌شده و خطوط قرمز `v8.0`

**هدف `v8.0`:** تبدیل قابلیت **تخته تاکتیک (Strat Board)** از یک «بوم نقاشی آزاد با مختصات خام و بی‌توضیح» به یک **موتور تصویری‌سازی اصلاحیِ دقیق، قابل‌اعتبارسنجی و دوزبانه** برای مربی هوشمند؛ به‌گونه‌ای که هرگاه اشتباه فردی یا تیمی در دمو شناسایی می‌شود، مربی هوشمند بتواند **پیش از هرگونه ترسیم**:
1. وضعیت واقعی صحنه (`Before` + `level` + `inventory` واقعی بازیکن) را در فضای راداری `[0..1024]` ببیند.
2. به‌جای حدس‌زدن پیکسل خام، فقط **قصد تاکتیکی ساخت‌یافته (`actions[]` + `callout` + `reason`)** تولید کند.
3. یک **کامپایلر و اعتبارسنج قطعی سمت سرور** (`Nav-Grid + A*`، دیوارهای `occlusion`، موجودی یوتیلیتی، حدود نقشه و طبقهٔ `upper/lower`) طرح را بسازد یا با `needs_correction` رد کند.
4. طرح نهایی را با **خلاصهٔ سه‌بخشی (`مشکل / اصلاح / نتیجهٔ موردانتظار`)، گام‌های شماره‌دار (`①..⑩`) و انتقال بدون افت (`v2.1`)** روی کارت چت، تخته تاکتیک و خروجی PNG نمایش دهد.

### ماتریس پوشش محدودیت‌های ذاتی مدل زبانی (LLM)

| محدودیت ذاتی مدل | راهکار قطعی در `v8.0` | سند مشخصات |
| :--- | :--- | :--- |
| ناتوانی در تخمین دقیق پیکسل `1024×1024` | استفاده از `callout_anchor` (کاتالوگ `171` زون) و شناسه‌های صحنهٔ `Before`؛ حل مختصات با سرور | فاز ۱ و فاز ۳ |
| تناقض مقیاس `world` (`±3000`) و `radar` (`0..1024`) | برچسب‌گذاری صریح `radar_x/y` و `world_x/y/z` + رد `OUT_OF_MAP_BOUNDS` به‌جای `clampCoord` خاموش | فاز ۱ |
| رسم خط مستقیم از وسط دیوار یا بین طبقات | اعتبارسنجی با `nav_grids/*.json` (`v7.1`)، `A*` + RDP smoothing و گارد `cross-deck` | فاز ۲ |
| پیشنهاد یوتیلیتی که بازیکن در آن لحظه نداشته | `Inventory Feasibility Guard` (`UTILITY_NOT_IN_INVENTORY` / `template_requires_buy` / `unverified`) | فاز ۲ |
| خروجی کم‌توضیح یا خطای گام اول | اسکیمای اجباری `problemSummary`/`correctionSummary`/`reason` + حلقهٔ `Self-Correction` یک‌باره (`maxHops = 4`) | فاز ۳ و فاز ۴ |
| دانگرید `v2 → v1` و گم‌شدن `Before` در UI | انتقال مستقیم `compiledBoardDoc` (`v2.1`) از کارت چت به تخته تاکتیک با پنل گام‌به‌گام دوطرفه | فاز ۵ |

### وضعیت فنی مبنای فعلی (پیش از شروع `v8.0`)

| گیت / شاخص | نتیجهٔ تأییدشده |
| :--- | :--- |
| **`npm run i18n:check`** | ✅ PASSED (`fa=3500, en=3500` در `57` namespace · `HTML t() refs=534` · سرور `fa=214, en=214`) |
| **`npm run build` / `npm run lint`** | ✅ PASSED (`144` فایل JS + `eslint firestore.rules`) |
| **`smoke_contract_test.mjs --strict`** | ✅ **`254 / 254`** (شامل رگرسیون `[183]`، `[184]` و `[185]`) |
| **`security_redteam_test.mjs --strict`** | ✅ **`43 / 43`** (`0` یافته در `RT-1..RT-10`) |
| **`tactical_nav_test.mjs`** | ✅ **`21 / 21`** (تمام **۹ مپ CS2**) |
| **`nav_all_maps_test.mjs`** | ✅ **`11 / 11`** (`45` ادعای مسیر قطعی در هر ۹ مپ، حجم کل **`55,618 B`**) |
| **`v7_verdict_calibration_test.mjs`** | ✅ **`11 / 11`** (`Anubis: 6/6`, `Nuke: 5/5`) |
| **`v5_schema_contract_test.mjs`** | ✅ **`13 / 13`** (`overview $defs=62`, `deep $defs=50`) |
| **`utility_model_c_test.mjs`** | ✅ **`22 / 22`** (`Model C v2.0.0`) |
| **`win_prob_calibration_test.mjs`** | ✅ **`8 / 8`** |
| **`metrics_reconciliation_test.mjs`** | ✅ **`7 / 7`** |
| **`coach_prompt_golden_test.mjs`** | ✅ **`9 / 9`** (`Coach Master Prompt v7.0.0`) |
| **`strat_phase5_security_contract_test.mjs`** | ✅ **`6 / 6`** |
| **`critical_moments_test.mjs`** | ✅ **`12 / 12`** |
| **`bun test firestore.rules.test.ts`** | ✅ **`14 / 14`** (**`257 expect()`**) |

### خطوط قرمز غیرقابل‌مذاکره

- **ترتیب الزامی `Test-Before-Log`:** تیک‌زدن و ثبت لاگ صرفاً پس از اتمام پیاده‌سازی و عبور واقعی تست‌های همان اقدام مجاز است.
- **جداسازی کامل `solo_pro` و کلاب ۵v۵:** هیچ نام، کپی یا دادهٔ تیم‌های بهاره/فرتنگ در `CoachSceneContext`، `sceneSnapshot`، `grounding_report`، `problemSummary`/`correctionSummary`/`reason` کاربران عمومی نشت نمی‌کند (`ownership-guard.js` + `scrubClubLeaksInValue`).
- **صداقت آماری (`null`-Safe):** نبود دادهٔ موجودی (`inventory`) یا اسنپ‌شات واقعی به‌شکل صریح `null` / `unverified` باقی می‌ماند و هرگز با `0` یا `false` حدس زده نمی‌شود.
- **Zero Secrets و امنیت HTML:** توکن Google Drive صرفاً در RAM، همهٔ رشته‌های جدید در DOM با `esc()` امن شوند، هیچ `window.alert`/`confirm`/`open` افزوده نشود.
- **دوزبانه‌سازی و RTL/LTR کامل:** تمام کلیدهای متنی جدید هم‌زمان در `fa` و `en` (`public/i18n/i18n.js` و `server/locales/registry.js`) بدون واژگان فارسی داخل `en` و با ویژگی‌های منطقی CSS.
- **همگام‌سازی PWA:** هر فایل جدید داخل `/public/js/` در `CORE_ASSETS` فایل `/public/sw.js` ثبت و `CACHE_NAME` یک نسخه ارتقا یابد.

---

## ۲. اسناد مشخصات مکمل `v8.0`

| فاز | سند مشخصات | گام‌ها | تعداد اقدامات | محور اصلی |
| :---: | :--- | :---: | :---: | :--- |
| **۱** | [`docs/V8_PHASE1_SCENE_AND_COORDS_SPEC.md`](./V8_PHASE1_SCENE_AND_COORDS_SPEC.md) | `1.1` – `1.3` | **`11`** | تبدیل مختصات `world → radar [0..1024]` (`snapshots`/`utility_throws`)، `sceneSnapshot` کلاینت/سرور، کاتالوگ `171` کال‌اوت، رفع `level: 'upper'`، حذف `clampCoord` و گارد عددی `registry.js` |
| **۲** | [`docs/V8_PHASE2_NAV_VALIDATION_AND_ASTAR_SPEC.md`](./V8_PHASE2_NAV_VALIDATION_AND_ASTAR_SPEC.md) | `2.1` – `2.2` | **`7`** | اتصال `tactical_nav.mjs` (`v7.1`)، هسته و لایهٔ `utility/sightline` در `spatial-validator.js`، مسیر واقعی `A*` و `Inventory/Feasibility Guards` |
| **۳** | [`docs/V8_PHASE3_SEMANTIC_TOOL_AND_SCHEMA_SPEC.md`](./V8_PHASE3_SEMANTIC_TOOL_AND_SCHEMA_SPEC.md) | `3.1` – `3.3` | **`10`** | اسکیما و validator `strat.schema.v2` (`v2.1`)، بازطراحی `draw_strat_diagram` (`actions[]`)، کامپایلر دومرحله‌ای `strat-compiler.js` و گارد امنیتی |
| **۴** | [`docs/V8_PHASE4_COACH_PIPELINE_AND_PROMPT_SPEC.md`](./V8_PHASE4_COACH_PIPELINE_AND_PROMPT_SPEC.md) | `4.1` – `4.2` | **`8`** | `wantsVisualCoaching`/`maxHops=4`، حلقهٔ `Self-Correction` یک‌باره، `thinking_level: 'low'` پویا، مستر پرامپت `v8.0.0`، هم‌ترازی `ai.routes.js` و تزریق `callout_catalog` |
| **۵** | [`docs/V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md`](./V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md) | `5.1` – `5.3` | **`11`** | کارت توضیحی چت، لایه‌های `v2` شماره‌دار، انتقال بدون افت، پنل و هایلایت دوطرفه، بنر `grounding`/JSON، فوتر PNG، ممیزی زنده، گیت تست و بایگانی |

---

## ۳. خلاصهٔ پیشرفت `v8.0`

| فاز | عنوان فاز | گام‌ها | انجام‌شده | کل | پیشرفت |
| :---: | :--- | :---: | :---: | :---: | :---: |
| **۱** | بنیاد دادهٔ صحنه، موجودی یوتیلیتی و تبدیل مختصات سمت سرور | `3` | `11` | `11` | `100% ✅` |
| **۲** | اعتبارسنجی فضایی با `Nav-Grid`، مسیریابی `A*` و گارد دارایی | `2` | `7` | `7` | `100% ✅` |
| **۳** | اسکیمای `v2.1`، ابزار معنادار `draw_strat_diagram` و کامپایلر قطعی | `3` | `10` | `10` | `100% ✅` |
| **۴** | پایپ‌لاین مربی هوشمند، حلقهٔ خوداصلاحی و مستر پرامپت `v8.0.0` | `2` | `8` | `8` | `100% ✅` |
| **۵** | تجربهٔ کاربری توضیحی، انتقال بدون افت، ممیزی میدانی و بستن `v8.0` | `3` | `11` | `11` | `100% ✅` |
| **جمع** | **`MatchMind CS2 v8.0`** | **`13`** | **`47`** | **`47`** | **`۱۰۰٪ ✅`** |

---

## ۴. چک‌لیست اجرایی کامل (`47` اقدام اتمی — تیک `[x]` فقط پس از پاس‌شدن تست‌ها!)

### فاز ۱ — بنیاد دادهٔ صحنه، موجودی یوتیلیتی و تبدیل مختصات سمت سرور ([مشخصات](./V8_PHASE1_SCENE_AND_COORDS_SPEC.md))

#### گام `1.1` — تبدیل مختصات و موجودی یوتیلیتی در `queries.js` و `CoachSceneContext`
- [x] **`1.1.1`** — تبدیل `world → radar [0..1024]` و `inventory` (`null`-safe) در `view === 'snapshots'` ✅
- [x] **`1.1.2`** — تبدیل `start_radar`/`end_radar`، کال‌اوت و `utility_impact_tier` در `view === 'utility_throws'` ✅
- [x] **`1.1.3`** — افزودن `sceneSnapshot` فشرده به کلاینت `CoachSceneContext` ✅
- [x] **`1.1.4`** — افزودن sanitizer امن و ضدنشت `sceneSnapshot` در `chat-context.js` ✅
- [x] **`1.1.5`** — تزریق `scene_grounding_summary` به `TACTICAL_FACT_SHEET` و `chat-context.js` ✅

#### گام `1.2` — سرویس مشترک `Scene Grounding` و کاتالوگ `Callout Anchors`
- [x] **`1.2.1`** — ساخت ماژول خالص `server/services/ai-tools/scene-grounding.js` ✅
- [x] **`1.2.2`** — ساخت کاتالوگ فشردهٔ `server/services/ai-tools/callout-catalog.js` ✅
- [x] **`1.2.3`** — تست قراردادی `demo-extractor/tests/v8_scene_grounding_test.mjs` ✅

#### گام `1.3` — رفع باگ `level: 'upper'` و `clampCoord` خاموش در `strat-board.js`
- [x] **`1.3.1`** — پشتیبانی کامل از `level` (`upper`/`lower`) در تبدیل پیش‌نویس مربی ✅
- [x] **`1.3.2`** — حذف کلمپ بی‌صدای `clampCoord` برای مختصات خارج از نقشه در `strat-board.js` ✅
- [x] **`1.3.3`** — افزودن گارد عددی سخت `[0..1024]` در اعتبارسنج `registry.js` ✅

---

### فاز ۲ — اعتبارسنجی فضایی با `Nav-Grid`، مسیریابی `A*` و گارد دارایی ([مشخصات](./V8_PHASE2_NAV_VALIDATION_AND_ASTAR_SPEC.md))

#### گام `2.1` — اتصال `tactical_nav.mjs` و موتور اعتبارسنجی هندسی
- [x] **`2.1.1`** — افزودن توابع سبک `isRadarPointWalkable` و `snapRadarPointToWalkable` در `tactical_nav.mjs` ✅
- [x] **`2.1.2`** — هستهٔ `spatial-validator.js`: اعتبارسنجی `[0..1024]` و اسنپ `token`/`move_player` ✅
- [x] **`2.1.3`** — اعتبارسنجی `utility_vector` (`cross-deck`) و محدودسازی `sightline_cone` در `spatial-validator.js` ✅
- [x] **`2.1.4`** — تبدیل حرکت‌های پیشنهادی به مسیر واقعی `A*` با هموارسازی نقاط ✅

#### گام `2.2` — گیت صداقت دارایی و محدودیت‌های فیزیکی (`Feasibility Guards`)
- [x] **`2.2.1`** — گارد موجودی واقعی یوتیلیتی (`Inventory Feasibility Guard`) ✅
- [x] **`2.2.2`** — گارد زمان حرکت و قفل فاصلهٔ پرتاب/پیشنهاد ✅
- [x] **`2.2.3`** — تست قراردادی `demo-extractor/tests/v8_spatial_validator_test.mjs` ✅

---

### فاز ۳ — اسکیمای `v2.1`، ابزار معنادار `draw_strat_diagram` و کامپایلر قطعی ([مشخصات](./V8_PHASE3_SEMANTIC_TOOL_AND_SCHEMA_SPEC.md))

#### گام `3.1` — ارتقای سازگار با عقب‌روی `strat.schema.v2` (`v2.1`)
- [x] **`3.1.1`** — افزودن فیلدهای `v2.1` به اسکیمای `strat.schema.v2.json` ✅
- [x] **`3.1.2`** — همگام‌سازی validator/sanitizer در `demo-extractor/strat_schema_v2.mjs` ✅
- [x] **`3.1.3`** — همگام‌سازی `strat-board-state.js` بدون دانگرید به `v1` ✅
- [x] **`3.1.4`** — به‌روزرسانی `strat_schema_v2_test.mjs` برای قرارداد `v2.1` ✅

#### گام `3.2` — ابزار معنادار `draw_strat_diagram` و کامپایلر قطعی سرور
- [x] **`3.2.1`** — بازطراحی اسکیمای `draw_strat_diagram` در `server/services/ai-tools/registry.js` ✅
- [x] **`3.2.2`** — ساخت هستهٔ `strat-compiler.js`: تزریق `Before` و تفکیک `actions[]` ✅
- [x] **`3.2.3`** — اتصال `spatial-validator.js` و تولید `compiledBoardDoc` (`v2.1`) در `strat-compiler.js` ✅
- [x] **`3.2.4`** — همگام‌سازی گارد مالکیت و ضدنشت کلاب در `ownership-guard.js` ✅

#### گام `3.3` — تست جامع کامپایلر و قرارداد امنیتی
- [x] **`3.3.1`** — ساخت `demo-extractor/tests/v8_strat_compiler_test.mjs` ✅
- [x] **`3.3.2`** — همگام‌سازی تست‌های امنیتی و XSS روی فیلدهای جدید ✅

---

### فاز ۴ — پایپ‌لاین مربی هوشمند، حلقهٔ خوداصلاحی و مستر پرامپت `v8.0.0` ([مشخصات](./V8_PHASE4_COACH_PIPELINE_AND_PROMPT_SPEC.md))

#### گام `4.1` — اصلاح پایپ‌لاین `/api/ai/chat` و `gemini.js`
- [x] **`4.1.1`** — افزودن `wantsVisualCoaching`، `maxHops = 4` و بودجهٔ `45000ms` در `ai.routes.js` ✅
- [x] **`4.1.2`** — راه‌اندازی حلقهٔ خوداصلاحی ۱-باره (`Self-Correction`) در `gemini.js` و اتصال `strat-compiler.js` ✅
- [x] **`4.1.3`** — بازنگری `wantsDeepDetails` و گیت `allowed_visual_mode` ✅
- [x] **`4.1.4`** — سیاست پویا برای `thinking_level` و انتخاب مدل روی درخواست‌های تصویری ✅

#### گام `4.2` — مستر پرامپت `v8.0.0`، تزریق کال‌اوت‌ها و آزمون طلایی
- [x] **`4.2.1`** — افزودن پروتکل «مربی تاکتیکی تصویری (`Visual Coaching Protocol v8.0`)» در `coach-master-prompt.js` ✅
- [x] **`4.2.2`** — هم‌ترازی دستورالعمل تصویری در `ai.routes.js` (خطوط `1474` و `1551`) ✅
- [x] **`4.2.3`** — تزریق فشردهٔ `callout_catalog` نقشهٔ فعال و پالایش `grounding_report` ✅
- [x] **`4.2.4`** — به‌روزرسانی آزمون طلایی `coach_prompt_golden_test.mjs` (`v8.0.0`) ✅

---

### فاز ۵ — تجربهٔ کاربری توضیحی، انتقال بدون افت، ممیزی میدانی و بستن `v8.0` ([مشخصات](./V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md))

#### گام `5.1` — بازطراحی کارت چت و انتقال بدون افت
- [x] **`5.1.1`** — کارت توضیحی ساخت‌یافته در `public/js/components/coach-actions.js` ✅
- [x] **`5.1.2`** — رندر لایه‌های `v2` و نشان‌های شماره‌دار (`①..⑩`) در `renderStratBoardSvgMarkup` ✅
- [x] **`5.1.3`** — اصلاح کامل `openCoachStratDiagramOnBoard` (حفظ `v2` و ادغام `Before`) ✅

#### گام `5.2` — پنل توضیحی تعاملی و خروجی PNG در تخته تاکتیک
- [x] **`5.2.1`** — افزودن کارت «شرح طرح اصلاحی مربی» و لیست گام‌های `①..⑩` در سایدبار `strat-board.js` ✅
- [x] **`5.2.2`** — اتصال هایلایت دوطرفه (لیست سایدبار ↔ SVG تخته تاکتیک) ✅
- [x] **`5.2.3`** — نمایش بنر `grounding_report` و حفظ `v2.1` در ذخیره/دانلود JSON ✅
- [x] **`5.2.4`** — رسم شماره‌های `①..⑩` و فوتر دوخطی در خروجی PNG (`drawStratStateToCanvas2D`) ✅
- [x] **`5.2.5`** — همگام‌سازی کامل دوزبانه (`fa`/`en`) و `CSS RTL/LTR` ✅

#### گام `5.3` — ممیزی زنده روی دموهای واقعی، تست امنیت، PWA و بایگانی `v8.0`
- [x] **`5.3.1`** — ممیزی میدانی زنده روی دموهای واقعی (`Anubis`, `Nuke`, `Mirage/Inferno/Dust2`) ✅
- [x] **`5.3.2`** — عبور کامل گیت‌های کیفیت، امنیت، `i18n` و قوانین Firestore ✅
- [x] **`5.3.3`** — ارتقای `sw.js`، همگام‌سازی مستندات و بایگانی `v8.0` ✅

---

## ۵. لاگ اجرا و تغییرات *(ثبت هر ردیف **صرفاً پس از** اتمام پیاده‌سازی و عبور واقعی تست‌های همان اقدام مجاز است)*

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.3.3` و بستن رسمی `MatchMind CS2 v8.0` (`۴۷ / ۴۷ ✅`):**
  - سرویس‌ورکر [`public/sw.js`](../../public/sw.js) پس از تأیید پوشش ۱۰۰٪ فایل‌های کلاینت (`54/54` JS و `16/16` CSS در `95` دارایی `CORE_ASSETS`) از `cs2-lobby-pwa-v209` به **`cs2-lobby-pwa-v210`** ارتقا یافت.
  - مستندات مرجع [`/AGENTS.md`](../../AGENTS.md)، [`/docs/PROJECT_MAP.md`](../PROJECT_MAP.md) و [`/docs/DOCS_INDEX.md`](../DOCS_INDEX.md) با معماری `v8.0`، نسخهٔ `v210`، مستر پرامپت `v8.0.0`، ماژول‌های `ai-tools/*`، آمار دقیق تست‌ها و لینک‌های آرشیو همگام‌سازی شدند.
  - نسخهٔ نهایی این نقشهٔ راه در [`/docs/archive/STATUS_V8.md`](./STATUS_V8.md) همراه ۵ سند [`V8_PHASE1..5_SPEC.md`](./) بایگانی و `/STATUS.md` برای چرخهٔ بعدی بازنشانی شد.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` (`148` فایل JS ✅) · `npm run lint` (`eslint firestore.rules` ✅) · `npm run i18n:check` (`3555 / 217 / 541` ✅) · `smoke_contract_test.mjs --strict` (**`254/254`** ✅) · `security_redteam_test.mjs --strict` (**`43/43`** ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.3.2` (عبور کامل گیت‌های کیفیت، امنیت، `i18n` و قوانین Firestore):**
  - تمام گیت‌های اجباری `V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md` و بخش ۵ `AGENTS.md` بدون هیچ تغییر کدی و با خروج `0` عبور کردند:
  - `npm run i18n:check` (`fa=3555 / en=3555` در `57` namespace · `HTML refs=541` · سرور `217/217` · `0` فارسی در `en` ✅) · `npm run build` / `npm run lint` / `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (**`254/254`** ✅) · `security_redteam_test.mjs --strict` (**`43/43`**, `0 FINDINGS` ✅).
  - بسته‌های `v8.0`: `v8_scene_grounding_test.mjs` (**`8/8`** ✅) · `v8_spatial_validator_test.mjs` (**`11/11`** ✅) · `v8_strat_compiler_test.mjs` (**`9/9`** ✅) · `v8_visual_coach_audit_test.mjs` (**`9/9`** ✅) · `coach_prompt_golden_test.mjs` (**`11/11`** ✅) · `strat_phase5_security_contract_test.mjs` (**`7/7`** ✅) · `strat_schema_v2_test.mjs` (**`7/7`** ✅) · `bun test firestore.rules.test.ts` (**`14/14`**, `257 expect()` ✅).
  - بسته‌های رگرسیون `AGENTS.md`: `tactical_nav_test.mjs` (**`23/23`** ✅) · `nav_all_maps_test.mjs` (**`11/11`**, `45` مسیر، `55,618 B` ✅) · `v7_verdict_calibration_test.mjs` (**`11/11`** ✅) · `v5_schema_contract_test.mjs` (**`13/13`** ✅) · `calibration_audit_test.mjs` (`BASELINE_RECORDED` ✅) · `win_prob_calibration_test.mjs` (**`8/8`** ✅) · `metrics_reconciliation_test.mjs` (**`7/7`** ✅) · `utility_model_c_test.mjs` (**`22/22`** ✅) · `critical_moments_test.mjs` (**`12/12`** ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.3.1` (ممیزی میدانی زنده روی دموهای واقعی `Anubis`، `Nuke`، `Mirage/Inferno/Dust2`):**
  - فایل [`demo-extractor/tests/v8_visual_coach_audit_test.mjs`](../../demo-extractor/tests/v8_visual_coach_audit_test.mjs) ساخته و روی ۴ دموی خام واقعی (`Anubis.prime.dem.bz2`، `Nuke.prime.dem.bz2`، `Inferno-prime.dem.bz2`، `Dust2-prime.dem.bz2`) و فیکسچر `mirage_ot_reference.parsed.json` اجرا شد.
  - **رفع ۲ باگ واقعی کشف‌شده در ممیزی `de_nuke`:** در [`server/services/ai-tools/spatial-validator.js`](../../server/services/ai-tools/spatial-validator.js) پشتیبانی از `targetLevel` (`extractMovePlayerEndpoints`) و `landingLevel` (`extractUtilityEndpoints`) افزوده شد و در [`server/services/ai-tools/strat-compiler.js`](../../server/services/ai-tools/strat-compiler.js) اولویت حفظ طبقهٔ واقعی callout (`fromRes.level`) و ارسال هم‌زمان `toLevel` اعمال گردید تا مسیر `A Site → B Site` به‌جای خط مستقیم ۱۳پیکسلی از سقف بتنی، از پورتال `nuke_vents_drop` (`212.5px`، `6` نقطه) عبور کند و پرتاب نارنجک بین‌طبقه هشدار `CROSS_DECK_UTILITY_REVIEW` بگیرد.
  - **تست‌های پاس‌شده پیش از ثبت:** `v8_visual_coach_audit_test.mjs` (**`9/9`** ✅: `0` OOB، `0` نشت طبقه، `0` تجویز بی‌صدای نارنجک ناموجود، `100%` تطابق `①..⑩`) · `v8_scene_grounding_test.mjs` (**`8/8`** ✅) · `v8_spatial_validator_test.mjs` (**`11/11`** ✅) · `v8_strat_compiler_test.mjs` (**`9/9`** ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (**`254/254`** ✅) · `security_redteam_test.mjs --strict` (**`43/43`** ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.2.5` (همگام‌سازی کامل دوزبانه `fa/en` و `CSS RTL/LTR`):**
  - ممیزی ۵۷ ارجاع دوزبانهٔ `v8.0` در کلاینت و CSS انجام شد: `0` کلید نامتقارن یا گم‌شده، `0` فارسی در `en`، `0` نشت اسامی کلاب ۵v۵ در کلیدهای عمومی/شخصی و `0` ویژگی فیزیکی جهت‌دار (`left/right`) در بلوک‌های CSS جدید (`shell.css`، `lineups.css`، `coach.css`).
  - ۱۴ کلید متقارن `stepKind*` و `pngFooter*` در `stratBoard` داخل [`public/i18n/i18n.js`](../../public/i18n/i18n.js) افزوده و `formatBoardStepKindLabel` در [`public/js/components/strat-board.js`](../../public/js/components/strat-board.js) به `trBoard` متصل شد؛ ۳ کلید متقارن پیام کالیبراسیون/موجودی (`coachStratSnappedNotice`، `coachStratBuyRequiredNotice`، `coachStratUnverifiedInventoryNotice`) نیز در [`server/locales/registry.js`](../../server/locales/registry.js) همگام گردید.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run i18n:check` (`fa=3555 / en=3555` در `57` namespace · `HTML refs=541` · سرور `fa=217 / en=217` · `missInEn=0, missInFa=0, phMismatch=0, persianInEn=0` ✅) · ممیزی CSS منطقی (`0` ویژگی فیزیکی ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.2.4` (رسم شماره‌های `①..⑩` و فوتر دوخطی در خروجی PNG):**
  - در [`public/js/components/strat-board.js`](../../public/js/components/strat-board.js)، تابع‌های `drawStepBadge2D`، `truncateCanvasText` و `computeStratPngFooterHeight` افزوده شدند: نشان‌های `①..⑩` با موقعیت ۱به۱ منطبق با SVG روی تمام المان‌های `After` (`arrow`، یوتیلیتی، `token`، `text`، `bomb`، `utility_vector`، `sightline_cone` و `timing_marker`) و بدون رسم روی `Before` ترسیم می‌شوند.
  - ارتفاع فوتر `exportStratBoardToPngBlob` و `drawStratStateToCanvas2D` در اسناد قدیمی دقیقاً `96px` می‌ماند و **صرفاً** در صورت وجود `problem_summary` یا `correction_summary` به‌شکل پویا به `140px` افزایش می‌یابد تا دو خط خلاصه با جهت‌دهی خودکار `RTL` (فارسی راست‌چین) / `LTR` (انگلیسی چپ‌چین) و کوتاه‌سازی امن بدون بریدگی نمایش داده شوند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `5.2.4` (`3 / 3`: حفظ فوتر `96px` قدیمی، رسم کامل `①..⑦` + فوتر دوخطی LTR بدون نشان روی `Before`، و فوتر RTL فارسی با کوتاه‌سازی امن `…` ✅) · `strat_ux_png_legend_test.mjs` (`4 / 4` ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.2.3` (نمایش بنر `grounding_report` و حفظ `v2.1` در ذخیره/دانلود JSON):**
  - در [`public/js/components/strat-board.js`](../../public/js/components/strat-board.js)، بنر غیرمزاحم `renderGroundingReportBannerHtml` (`data-sb-grounding-banner`) برای نمایش آمار `snapped_count`، `astar_routed_count`، `rejected_count` و هشدارهای موجودی/طبقه (`esc()` روی تمام برچسب‌ها و پنهان در اسناد بدون گزارش) به `sb-draft-banner` افزوده شد؛ دکمهٔ `export-json` به `serializeStratV2Json(snap, { layerVisibility: uiState.layerVisibility })` ارتقا یافت و `serializeStratV2Json` نیز `opts.layerVisibility` را اعمال می‌کند.
  - در [`public/js/core/drive/drive-index.js`](../../public/js/core/drive/drive-index.js)، باگ حذف خاموش `coaching_summary` و `grounding_report` داخل `normalizePersonalStratRecord` برطرف شد تا هنگام ذخیره و بارگذاری مجدد در `CS2 Data/strats.json` هیچ فیلد `v2.1` گم نشود.
  - ۱۲ کلید دوزبانهٔ متقارن (`fa/en`) در `stratBoard` داخل [`public/i18n/i18n.js`](../../public/i18n/i18n.js) و استایل منطقی RTL/LTR در [`public/css/pages/lineups.css`](../../public/css/pages/lineups.css) افزوده گردید.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `5.2.3` (`4 / 4`: بنر `fa/en` و standalone، مخفی ماندن گزارش خالی و ضد-XSS، round-trip بدون افت `serializeStratV2Json` و حفظ `v2.1` در `normalizePersonalStratRecord` ✅) · `strat_drive_crud_test.mjs` (`4 / 4` ✅) · `strat_schema_v2_test.mjs` (`7 / 7` ✅) · `npm run i18n:check` (`fa=3541 / en=3541 / server=214` ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.2.2` (اتصال هایلایت دوطرفه: لیست سایدبار ↔ SVG تخته تاکتیک):**
  - در [`public/js/components/strat-board.js`](../../public/js/components/strat-board.js)، هایلایت دوطرفه بدون آلودگی Undo اضافه شد: هاور/فوکوس روی دکمه‌های گام `①..⑩` بلافاصله کلاس `.is-highlighted` را روی المان‌های `After` متناظر روی SVG (بدون هایلایت لایهٔ `Before`) پیش‌نمایش می‌دهد، کلیک روی گام آن را پین/آزاد و المان متناظر را انتخاب می‌کند، و انتخاب هر المان روی بوم (`items`، `utility_vector` یا `sightline_cone`) هم گام متناظر در سایدبار را روشن (`.is-active`) می‌کند و هم `reason` آن را (امن‌شده با `esc()`) در `sb-selected-item-bar` نمایش می‌دهد؛ پاک‌سازی کامل شنونده‌ها در `unmount` نیز انجام می‌شود.
  - در [`public/css/pages/lineups.css`](../../public/css/pages/lineups.css)، استایل منطقی RTL/LTR برای `.cs2-sb-item.is-highlighted`، `.sb-selected-item-bar__reason` و `.sb-selected-item-bar__step` اضافه شد.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `5.2.2` (`4 / 4`: تطابق `step_order=5` مشترک روی `bomb` و `timing_marker` و ایزوله‌ماندن `Before`، نمایش `reason` و دکمهٔ حذف برای `token/utility_vector/sightline_cone`، toggle کلیک در `mountStratBoard` + cleanup در `unmount`، و پیش‌نمایش هاور `pointerover/pointerout` ✅) · `strat_compare_mode_test.mjs` (`4 / 4` ✅) · `strat_sightline_tool_test.mjs` (`4 / 4` ✅) · `strat_utility_timing_test.mjs` (`4 / 4` ✅) · `strat_ux_png_legend_test.mjs` (`4 / 4` ✅) · `npm run i18n:check` (`PASSED` ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.2.1` (کارت «شرح طرح اصلاحی مربی» و لیست گام‌های `①..⑩` در سایدبار `strat-board.js`):**
  - در [`public/js/components/strat-board.js`](../../public/js/components/strat-board.js)، تابع‌های `extractBoardCoachSteps` و `renderCoachSummarySidebarHtml` افزوده شدند؛ در اسناد دارای `coaching_summary` یا المان‌های دارای `step_order`/`reason`، کارت برجستهٔ «شرح طرح اصلاحی مربی» (شامل نشان اعتماد/موجودی، بخش‌های `اشتباه واقعی / پیشنهاد اصلاحی / نتیجهٔ موردانتظار` و لیست کلیک‌پذیر گام‌های `①..⑩` با ادغام IDهای هم‌شماره و ایمن‌سازی کامل با `esc()`) دقیقاً بالای `sb-notes-card` نمایش داده می‌شود و در اسناد عادی/قدیمی هیچ عنصر اضافه‌ای رندر نمی‌گردد.
  - ۱۰ کلید دوزبانهٔ متقارن (`fa/en`) در namespace `stratBoard` داخل [`public/i18n/i18n.js`](../../public/i18n/i18n.js) اضافه شد و استایل‌های منطقی RTL/LTR (بدون `left/right`) در [`public/css/pages/lineups.css`](../../public/css/pages/lineups.css) و هماهنگ‌سازی تم Obsidian-Gold در [`public/css/pages/lobby.css`](../../public/css/pages/lobby.css) افزوده گردید.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `5.2.1` (`4 / 4`: پاک ماندن سایدبار در سند قدیمی، کارت کامل `v2.1` در `fa/en` و ادغام `step_order=5`، سند دارای `reason` بدون `coaching_summary` و خنثی‌سازی XSS ✅) · `strat_ux_png_legend_test.mjs` (`4 / 4` ✅) · `npm run i18n:check` (`fa=3529 / en=3529 / server=214` ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.1.3` (اصلاح کامل `openCoachStratDiagramOnBoard` — حفظ `v2` و ادغام `Before`):**
  - در [`public/js/components/coach-actions.js`](../../public/js/components/coach-actions.js)، `openCoachStratDiagramOnBoard` دیگر اسناد `v8.0` را به `v1` دانگرید نمی‌کند؛ پیش از ارسال به `setPendingStratBoardDraft`، وجود و صحت `compiledBoardDoc` را با `hasForbiddenStratKey`، `validateStratImportPayload` (با بررسی حجم بایتی و مختصات `[0..1024]` روی هر ۵ لایه) و تطابق مپ بررسی کرده و در صورت دستکاری یا عدم تطابق، عملیات را با پیام هشدار مسدود می‌کند. همچنین همهٔ لایه‌های `actual/suggested/utility/sightlines/timing`، `level` (شامل `lower` در `de_nuke`)، `compare_mode`، `source_context` (به‌همراه fallback داخل `normalizeCoachProposalAction`)، `coaching_summary`، `grounding_report`، `is_coach_draft` و جداسازی `personal` در برابر `club_lobby` حفظ می‌شوند و fallback برای کارت‌های قدیمی `v1` بدون تغییر باقی ماند.
  - در [`public/js/components/strat-board.js`](../../public/js/components/strat-board.js)، `normalizeStratDocument` و `cloneStratDocSnapshot` اکنون `coaching_summary` (با `sanitizeCoachingSummaryV2`) و `layer_visibility` (با `normalizeLayerVisibility`) را بدون افت نگه می‌دارند و `sanitizeBoardGroundingReport` به‌همراه `setPendingStratBoardDraft` به گارد `hasForbiddenStratKey` مجهز شدند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `5.1.3` (`6 / 6`: انتقال کامل `Nuke lower v2.1` + `buildStratReplayReturnUrl`، `compareMode` override، مسدودسازی `__proto__` / مختصات خارج از بازه / ناهماهنگی مپ، ایزولاسیون `publicUser` و `club_lobby`، سازگاری عقب‌رو `v1` و round-trip `serializeStratV2Json` ✅) · `coach_strat_before_after_test.mjs` (`7 / 7` ✅) · `strat_open_handoff_test.mjs` (`5 / 5` ✅) · `strat_replay_return_link_test.mjs` (`4 / 4` ✅) · `strat_phase5_security_contract_test.mjs` (`7 / 7` ✅) · `strat_schema_v2_test.mjs` (`7 / 7` ✅) · `coach_action_card_contract_test.mjs` (`7 / 7` ✅) · `npm run i18n:check` (`fa=3519 / en=3519 / server=214` ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.1.2` (رندر لایه‌های `v2` و نشان‌های شماره‌دار `①..⑩` در `renderStratBoardSvgMarkup`):**
  - در [`public/js/components/strat-board.js`](../../public/js/components/strat-board.js)، helper `attachV2StepMeta` برای حفظ `step_order`/`reason`/`callout_anchor` داخل `sanitizeStratItem` افزوده شد و `renderStepBadgeSvg` (`data-sb-step-badge="N"` با موقعیت هوشمند بدون هم‌پوشانی روی `arrow`، یوتیلیتی، `token`، `text`، `bomb`، `utility_vector`، `sightline_cone` و `timing_marker`) صرفاً روی المان‌های `After` پیاده‌سازی گردید؛ همچنین نمایش برچسب طبقهٔ فعال (`Upper`/`Lower`) در پیش‌نمایش مپ‌های چندطبقه و مخفی‌سازی لایه‌های `After` در حالت پیش‌نمایش `before` افزوده شد.
  - در [`public/js/components/coach-actions.js`](../../public/js/components/coach-actions.js)، `compiledBoardDoc` امن‌شده (پس از `hasForbiddenStratKey` و ضدنشت `solo_pro`) مستقیم به `renderStratBoardSvgMarkup` پاس داده می‌شود تا تمام لایه‌های `v2.1` و شماره‌های `①..⑩` روی نقشه دقیقاً با لیست گام‌های کارت چت هم‌شماره شوند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `5.1.2` (`4 / 4`: `Nuke lower` + `deck-badge`، همهٔ لایه‌های `v2` + `bomb`، تطابق ۱به۱ نشان‌های `①..⑤` با لیست کارت، نبود نشان روی `Before` و تفکیک `before` preview ✅) · `strat_compare_mode_test.mjs` (`4 / 4` ✅) · `strat_sightline_tool_test.mjs` (`4 / 4` ✅) · `strat_utility_timing_test.mjs` (`4 / 4` ✅) · `strat_ux_png_legend_test.mjs` (`4 / 4` ✅) · `coach_strat_before_after_test.mjs` (`7 / 7` ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `5.1.1` (کارت توضیحی ساخت‌یافته در `public/js/components/coach-actions.js`):**
  - در [`public/js/components/coach-actions.js`](../../public/js/components/coach-actions.js)، اعتبارسنجی و نرمال‌سازی امن `coaching_summary` و `grounding_report` (با `sanitizeCoachingSummaryV2`، `sanitizeGroundingReportV2` و `hasForbiddenStratKey` از `strat-board-state.js`)، استخراج خودکار `stratSteps` (`①..⑩`) و پشتیبانی از پاسخ‌های `v8.0` دارای `compiledBoardDoc`/`actions[]` (بدون `elements[]` قدیمی) به‌همراه گارد ضدنشت کلاب `solo_pro` پیاده‌سازی شد.
  - در رندر کارت `draw_strat_diagram`، نشان‌های اعتماد شفاف (`demo_snapshot` / `callout_anchored` / `schematic` و هشدارهای شرطی `template_requires_buy` / `unverified`)، جعبهٔ سه‌بخشی فشردهٔ `اشتباه دیده‌شده / اصلاح پیشنهادی / نتیجهٔ موردانتظار` و لیست شماره‌دار گام‌های `①..⑩` (نوع اقدام، زمان `0s/+3s/+6s`، کال‌اوت و `reason`) همگی با `esc()` رندر می‌شوند و سازگاری عقب‌رو با کارت‌های قدیمی (دارای `notes`) حفظ گردید.
  - ۱۹ کلید دوزبانهٔ متقارن `fa`/`en` زیر `chat.propStrat*` در [`public/i18n/i18n.js`](../../public/i18n/i18n.js) و استایل‌های منطقی RTL/LTR در [`public/css/shell.css`](../../public/css/shell.css) افزوده شدند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی مستقیم `5.1.1` (`5 / 5`: `v8.0` بدون `elements[]`، هر ۳ `grounding_mode` و نشان‌های موجودی، سازگاری عقب‌رو، ضد-XSS/prototype-pollution، ضدنشت `solo_pro` و صفر فارسی در `en` ✅) · `coach_action_card_contract_test.mjs` (`7 / 7` ✅) · `coach_strat_before_after_test.mjs` (`7 / 7` ✅) · `coach_replay_jump_test.mjs` (`7 / 7` ✅) · `npm run i18n:check` (`fa=3519 / en=3519 / server=214` ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` شامل `RT-10` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `4.2.4` (به‌روزرسانی آزمون طلایی `coach_prompt_golden_test.mjs` برای `v8.0.0` — اتمام گام `4.2` و فاز ۴):**
  - در [`demo-extractor/tests/coach_prompt_golden_test.mjs`](../../demo-extractor/tests/coach_prompt_golden_test.mjs)، دو آزمون طلایی جدید (`Golden 10` و `Golden 11`) افزوده شدند: بررسی `COACH_MASTER_PROMPT_VERSION === '8.0.0'` و حضور همهٔ کلیدهای `Visual Coaching Protocol v8.0` (`sourceAnchor`، `callout`، `focus_utility_on_hand`، `fix_current_moment`، `next_round_template`، `problemSummary`، `correctionSummary`، `expectedOutcome`، `reason`) در هر دو نسخهٔ `fa`/`en` بدون نشت کلاب ۵v۵ در `solo_pro` و صفر نویسهٔ فارسی در `en`، به‌همراه آزمون واحد `wantsVisualCoaching` از [`server/routes/ai.routes.js`](../../server/routes/ai.routes.js) روی پیام‌های مثبت و منفی فارسی/انگلیسی و فعال‌سازی از `coachSceneContext`.
  - **تست‌های پاس‌شده پیش از ثبت:** `node demo-extractor/tests/coach_prompt_golden_test.mjs` (`11 / 11` ✅) · `node demo-extractor/tests/coach_master_prompt_test.mjs` (`10 / 10` ✅) · `npm run i18n:check` (`fa=3500 / en=3500 / server=214` ✅) · `compile_applet` / `lint_applet` (`148` فایل JS + `eslint firestore.rules` ✅) · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `node demo-extractor/tests/security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `4.2.3` (تزریق فشردهٔ `callout_catalog` نقشهٔ فعال و پالایش `grounding_report` / `coaching_summary` در `ai.routes.js`):**
  - در [`server/routes/ai.routes.js`](../../server/routes/ai.routes.js)، تابع صادراتی **`buildCalloutCatalogPromptInjection`** افزوده و به انتهای `scopeInstruction` متصل شد تا تنها وقتی `wantsVisualCoaching === true` و `allowedVisualMode !== 'text_only'` است و نقشهٔ فعال از `sceneSnapshot` / `coachSceneContext` / `activeScope` / `radarFocus` یا متن پیام مشخص باشد، فهرست فشردهٔ `listMapCalloutsForPrompt(activeMapSlug, activeLevel)` (~`<= 450` کاراکتر، همراه تفکیک دقیق طبقهٔ `upper`/`lower`) تزریق شود؛ هم‌زمان در [`public/js/core/coach-scene-context.js`](../../public/js/core/coach-scene-context.js) حفظ فیلد اختیاری `level` (`upper`/`lower`) در `sanitizeCoachSceneContext` برقرار گردید.
  - در مسیر خروجی `solo_pro` داخل `server/routes/ai.routes.js`، تمام فیلدهای متنی و خلاصه‌های `grounding_report` و `coaching_summary` (چه در ریشهٔ `proposedActions[i]` و چه داخل `compiledBoardDoc`) صریحاً از `scrubClubLeaksInValue` با حفظ enumهای فنی (`schema_version`، `grounding_mode`، `inventory_check`، `confidence`) عبور داده شدند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد و یکپارچهٔ `/api/ai/chat` برای `4.2.2 + 4.2.3` (تزریق کال‌اوت‌های طبقهٔ پایین `de_nuke` بدون نشت `Outside`، صفر نویسهٔ فارسی در پرامپت `en`، و پاک‌سازی کامل نام‌های ایستا و پویای کلاب در `solo_pro` ✅) · `coach_scene_context_test.mjs` (`✅`) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅) · `coach_master_prompt_test.mjs` (`10 / 10` ✅) · `coach_prompt_golden_test.mjs` (`9 / 9` ✅) · `v8_strat_compiler_test.mjs` (`9 / 9` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `4.2.2` (هم‌ترازی دستورالعمل تصویری `draw_strat_diagram` در `server/routes/ai.routes.js`):**
  - دستورالعمل فارسی و انگلیسی `draw_strat_diagram` در پرامپت سیستم چت درون [`server/routes/ai.routes.js`](../../server/routes/ai.routes.js) از قالب قدیمی مختصات خام به پروتکل `Visual Coaching v8.0` (`actions[]` معنادار با کال‌اوت معتبر، `reason` اجباری روی هر اقدام، `sourceAnchor`، `problemSummary`، `correctionSummary` و `expectedOutcome` همراه تزریق `Before`، مسیریابی `A*` و گارد موجودی یوتیلیتی) هم‌تراز شدند؛ نسخهٔ انگلیسی عاری از هر کاراکتر فارسی و نسخهٔ `solo_pro` عاری از هر نشت کلاب ۵v۵ تأیید گردید.
  - **تست‌های پاس‌شده پیش از ثبت:** بررسی متقارن `fa`/`en` + `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅) · `coach_prompt_golden_test.mjs` (`9 / 9` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `4.2.1` (ارتقای مستر پرامپت مربی به `v8.0.0` و تزریق `Visual Coaching Protocol v8.0` در `coach-master-prompt.js`):**
  - در [`server/services/ai-context/coach-master-prompt.js`](../../server/services/ai-context/coach-master-prompt.js)، نسخهٔ `COACH_MASTER_PROMPT_VERSION` به **`8.0.0`** ارتقا یافت و هر ۶ قاعدهٔ متقارن فارسی و انگلیسی «پروتکل مربی تاکتیکی تصویری (`Visual Coaching Protocol v8.0`)» در بخش انضباط ابزارهای چت افزوده شدند: زمان مجاز رسم (`allowed_visual_mode !== 'text_only'`)، الزام `sourceAnchor` و کال‌اوت‌های معتبر به‌جای حدس مختصات، قانون طلایی صداقت موجودی (`focus_utility_on_hand` و منع تجویز نارنجکِ نداشتنی در `fix_current_moment`)، الزام توضیح دوطرفه (`problemSummary`/`correctionSummary`/`expectedOutcome` + `reason` هر اقدام بدون کد داخلی)، سقف تمرکز (`2..6` اقدام) و مرز ایزولهٔ `solo_pro`.
  - در [`demo-extractor/tests/coach_master_prompt_test.mjs`](../../demo-extractor/tests/coach_master_prompt_test.mjs) آزمون دهم برای پروتکل `v8.0.0` و صفر نویسهٔ فارسی در `en` افزوده شد و نسخهٔ مستر پرامپت در [`demo-extractor/tests/coach_prompt_golden_test.mjs`](../../demo-extractor/tests/coach_prompt_golden_test.mjs) به `'8.0.0'` هم‌تراز گردید.
  - **تست‌های پاس‌شده پیش از ثبت:** `coach_master_prompt_test.mjs` (`10 / 10` ✅) · `coach_prompt_golden_test.mjs` (`9 / 9` ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅) · `v8_strat_compiler_test.mjs` (`9 / 9` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `4.1.4` (سیاست پویا برای `thinking_level` و انتخاب مدل روی درخواست‌های تصویری در `ai.routes.js` — اتمام گام `4.1`):**
  - در [`server/routes/ai.routes.js`](../../server/routes/ai.routes.js)، ثابت‌های `DEFAULT_CHAT_MODEL_ATTEMPTS`، `VISUAL_CHAT_MODEL_ATTEMPTS` و تابع صادراتی **`resolveChatModelAttempts({ visualCoaching })`** پیاده‌سازی و در `/api/ai/chat` متصل شدند.
  - در چت‌های عادی و غیرتصویری (`visualCoaching === false`)، زنجیرهٔ سبک و ارزان فعلی (`gemini-helium` با `thinking_level: 'minimal'` ← `gemini-3.5-flash-lite`) بدون تغییر حفظ می‌شود؛ در درخواست‌های تاکتیکی تصویری (`visualCoaching === true`)، تلاش اول روی `gemini-helium` با **`thinking_level: 'low'`** و فالبک‌های **`gemini-4-hydrogen`** (`thinking_level: 'low'`) ← `gemini-3.5-flash-lite` درون همان سقف زمانی ایمن `45000ms` و با حفظ کامل منطق کلید چرخشی و رد ایمن خطاهای `BYOK` در [`server/services/gemini.js`](../../server/services/gemini.js) فعال می‌شوند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد و یکپارچهٔ مستقیم `4.1.4` (`resolveChatModelAttempts`، عدم تغییر مسیر در پرس‌وجوی آماری عادی، فعال‌شدن `thinking_level: 'low'` و فالبک `gemini-helium → gemini-4-hydrogen` در درخواست تصویری، و توقف سریع با پاک‌سازی راز روی خطای `BYOK` ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅) · `coach_prompt_golden_test.mjs` (`9 / 9` ✅) · `v8_strat_compiler_test.mjs` (`9 / 9` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `4.1.3` (بازنگری `wantsDeepDetails`، تفکیک نقشهٔ متن و گیت `allowed_visual_mode` در `ai.routes.js` و `gemini.js`):**
  - در [`server/routes/ai.routes.js`](../../server/routes/ai.routes.js)، توابع صادراتی `extractMentionedMapSlug` (تشخیص ۹ مپ CS2 به فارسی/انگلیسی با مرز واژه تا واژگانی مانند `training` یا `بهترین` به‌اشتباه مپ `train` تشخیص داده نشوند) و **`computeChatDeepAndVisualPolicy`** پیاده‌سازی شدند.
  - شرط پنهان‌کردن ابزارهای دمو بازنگری شد (`activeDemoToolsEnabled = hasChatTools && (!scopedMatchDemoCoaching || wantsDeepDetails || visualCoaching)`) تا پرس‌وجوهای تصویری بدون واژهٔ `tick` (مانند «این اشتباه راند ۴ رو روی تخته نشون بده») همچنان ابزارهای دمو را در اختیار داشته باشند، در حالی که پرس‌وجوی صرفاً آماری با دمو پیش‌بارگذاری‌شده سبک می‌ماند؛ هم‌زمان اگر هیچ نقشه یا صحنهٔ دمو مشخص نباشد (`allowed_visual_mode === 'text_only'`) دستور صریح متنی افزوده و `draw_strat_diagram` غیرفعال می‌شود، و اگر کاربر فایل دمو شخصی بدون توکن Drive متصل داشته باشد اجبار `mode: 'next_round_template'` و برچسب «بر اساس اطلاعات عمومی نقشه — بدون اسنپ‌شات واقعی دمو» اعمال می‌گردد.
  - در [`server/services/gemini.js`](../../server/services/gemini.js)، پارامتر `allowStratDiagram` به `buildCoachToolDeclarations` و گیت‌های `allowedVisualMode === 'text_only'` (`VISUAL_MODE_TEXT_ONLY`) و `requireNextRoundTemplate` (همراه `groundingNotice` و درج ایمن برچسب در `compiledBoardDoc.notes`) به `processCoachToolCallBatch` و `buildProposedActionRecord` افزوده شدند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `4.1.3` (مرزبندی `extractMentionedMapSlug`، فعال‌ماندن ابزارهای دمو در پرس‌وجوی «این اشتباه راند ۴ رو روی تخته نشون بده»، مسدودسازی `VISUAL_MODE_TEXT_ONLY` در نبود نقشه/دمو، و اجبار `next_round_template` + برچسب در درایو متصل‌نشده ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅) · `coach_prompt_golden_test.mjs` (`9 / 9` ✅) · `v8_strat_compiler_test.mjs` (`9 / 9` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `4.1.2` (حلقهٔ خوداصلاحی ۱-باره `Self-Correction` در `gemini.js` و اتصال `strat-compiler.js` در `ai.routes.js`):**
  - در [`server/services/ai-tools/callout-catalog.js`](../../server/services/ai-tools/callout-catalog.js)، تابع خالص `suggestNearestCallouts` افزوده شد تا هنگام رد مختصات یا کال‌اوت نامعتبر، نزدیک‌ترین نام‌های مجاز نقشه در طبقهٔ مرتبط پیشنهاد شوند.
  - در [`server/services/gemini.js`](../../server/services/gemini.js)، پیش از صف‌بندی کارت `draw_strat_diagram`، فراخوانی از [`server/services/ai-tools/strat-compiler.js`](../../server/services/ai-tools/strat-compiler.js) عبور داده می‌شود؛ در خطاهای سخت (`evaluateCompiledStratHardErrors`: رد همهٔ اقدام‌ها، `UTILITY_NOT_IN_INVENTORY`، `OFF_MAP_VOID`، `UNREACHABLE_PATH`، `OUT_OF_MAP_BOUNDS`، `CROSS_DECK_*`، `UNKNOWN_CALLOUT`، `DEAD_PLAYER`، `ZERO_LENGTH_SIGHTLINE`) حداکثر **۱ بار** (`MAX_STRAT_SELF_CORRECTIONS = 1`) نتیجهٔ ابزار با `status: 'needs_correction'`، `rejectedItems[]`، `focusInventory` واقعی، `suggestedCallouts` و `autoExecuted: false` / `persisted: false` به Gemini بازگردانده می‌شود و در شکست دوم با `STRAT_CORRECTION_EXHAUSTED` بسته می‌شود تا از حلقهٔ بی‌نهایت جلوگیری گردد؛ در طرح‌های معتبر، `compiledBoardDoc` (`strat.schema.v2`)، `grounding_report` و `coaching_summary` روی `proposedAction` قرار می‌گیرند.
  - در [`server/routes/ai.routes.js`](../../server/routes/ai.routes.js)، ارجاع‌های `overviewDoc`/`deepDoc` بارگذاری‌شده در چت همراه `coachSceneContext` و شمارندهٔ `attemptStratCorrectionCount` به `processCoachToolCallBatch` پاس داده شدند و خروج زودهنگام روی `inlineText` هنگام درخواست اصلاح غیرفعال شد.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد و یکپارچهٔ مستقیم `4.1.2` + شبیه‌سازی کامل `/api/ai/chat` (`6 / 6`: `suggestNearestCallouts`، سناریوی `UTILITY_NOT_IN_INVENTORY` در `Hop 0` ← `status: 'needs_correction'` با `focusInventory` واقعی، بازیابی با `flash` در `Hop 1` و خروجی `compiledBoardDoc` + `grounding_report` با `autoExecuted: false`، و توقف قطعی با `STRAT_CORRECTION_EXHAUSTED` بدون حلقهٔ بی‌نهایت در شکست دوم ✅) · `v8_strat_compiler_test.mjs` (`9 / 9` ✅) · `coach_prompt_golden_test.mjs` (`9 / 9` ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `4.1.1` (افزودن `wantsVisualCoaching`، `maxHops = 4` و بودجهٔ `45000ms` در `server/routes/ai.routes.js`):**
  - در [`server/routes/ai.routes.js`](../../server/routes/ai.routes.js)، تابع سبک و قابل‌تست `wantsVisualCoaching(rawMessage, coachSceneContext)` به‌همراه ثابت‌های `DEFAULT_CHAT_MAX_HOPS = 3`، `VISUAL_CHAT_MAX_HOPS = 4`، `DEFAULT_CHAT_BUDGET_MS = 40000` و `VISUAL_CHAT_BUDGET_MS = 45000` پیاده‌سازی و export شد.
  - تشخیص بر اساس واژگان فارسی/انگلیسی تاکتیکی و تصویری (تخته/تاکتیک/رسم/نقشه/رادار/جایگیری/پوزیشن/زاویه/اسموک/فلش/مولوتف/اصلاح، `strat/board/draw/diagram/smoke/flash/molotov/position/angle/fix/correct/how to play`) یا حضور `coachSceneContext.mistakeCode`/`criticalMomentId` انجام می‌شود؛ در صورت فعال‌شدن، `maxHops` روی `4` (۳ نوبت ابزار + ۱ نوبت جمع‌بندی متنی) و `TOTAL_CHAT_BUDGET_MS` روی `45000ms` تنظیم می‌شود، در حالی که پرس‌وجوهای عادی با همان بودجهٔ `40000ms` و `maxHops = 3` سبک باقی می‌مانند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `wantsVisualCoaching` (`25 / 25`: نمونه‌های مثبت و منفی فارسی/انگلیسی، فعال‌شدن با `mistakeCode`/`criticalMomentId` و عدم false-positive روی پرس‌وجوهای آماری ✅) · `coach_prompt_golden_test.mjs` (`9 / 9` ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.3.2` (همگام‌سازی تست‌های امنیتی و XSS روی فیلدهای `v8.0` — اتمام گام `3.3` و فاز `۳` با `۱۰ / ۱۰ ✅`):**
  - در [`demo-extractor/tests/strat_phase5_security_contract_test.mjs`](../../demo-extractor/tests/strat_phase5_security_contract_test.mjs)، آزمون **`7`** افزوده شد که پاک‌سازی نویسه‌های `<`/`>` از فیلدهای `title`، `problemSummary`، `correctionSummary`، `expectedOutcome`، `sourceAnchor.callout` و `actions[0].{reason,toCallout}`، رد صریح `NaN`/`Infinity`/`-Infinity`/`-9999`/`9999` بدون کلمپ بی‌صدا (`INVALID_COORDINATE`) و مسدودسازی نشت نام کلاب در `actions[0].reason` (`CLUB_LEAK_BLOCKED`) را پوشش می‌دهد.
  - **تست‌های پاس‌شده پیش از ثبت:** `strat_phase5_security_contract_test.mjs` (`7 / 7` ✅) · `security_redteam_test.mjs --strict` (`43 / 43`, `0` یافته ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.3.1` (ساخت `demo-extractor/tests/v8_strat_compiler_test.mjs`):**
  - فایل تست قراردادی [`demo-extractor/tests/v8_strat_compiler_test.mjs`](../../demo-extractor/tests/v8_strat_compiler_test.mjs) با **۹** آزمون جامع ایجاد شد: کامپایل بدون عدد از `Before` و `callout-catalog`، مسیریابی `A*` با `RDP`/`step_order`/`reason`/`callout_anchor`، تبدیل `throw_utility` به `utility_vector` (`throw_style`/`phase`/`inventory_check: 'verified'`)، محاسبهٔ دقیق `angle_deg` (`162.3°`) در `hold_angle`، تزریق قطعی `Before` برای دو تیم `T`/`CT`، حفظ طبقهٔ `lower` در `de_nuke`، رد ساختاریافتهٔ `OFF_MAP_VOID`/`UTILITY_NOT_IN_INVENTORY`/`UNKNOWN_CALLOUT` به‌همراه `next_round_template` (`TEMPLATE_REQUIRES_BUY`)، مسدودسازی نشت کلاب در `solo_pro` و سازگاری عقب‌رو با `elements[]` قدیمی و `ZERO_LENGTH_SIGHTLINE`.
  - **تست‌های پاس‌شده پیش از ثبت:** `node demo-extractor/tests/v8_strat_compiler_test.mjs` (`9 / 9` ✅) · `strat_phase5_security_contract_test.mjs` (`7 / 7` ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.2.4` (همگام‌سازی گارد مالکیت و ضدنشت کلاب در `server/services/ai-tools/ownership-guard.js` — اتمام گام `3.2`):**
  - در [`server/services/ai-tools/ownership-guard.js`](../../server/services/ai-tools/ownership-guard.js)، اعتبارسنجی مالکیت `sourceAnchor.matchId` و بازهٔ `sourceAnchor.roundNumber` دقیقاً هم‌تراز با `sourceContext` افزوده شد (`CLUB_ACCESS_FORBIDDEN`, `MATCH_ACCESS_DENIED`, `ROUND_OUT_OF_MATCH_RANGE`).
  - در حالت ایزولهٔ `solo_pro`، `fieldsToCheck` به فیلدهای `problemSummary`، `correctionSummary`، `expectedOutcome`، `notes`، `sourceContext.focusPlayerId`، `sourceAnchor.{callout,criticalMomentId,focusPlayerId}` و تمام فیلدهای متنی `actions[i].{reason,actorLabel,label,fromCallout,toCallout,atCallout,aimAtCallout}` گسترش یافت و حفظ `allowPublicUser: false` و جداسازی مطلق `personal_drive` در برابر `club_lobby` تأیید شد.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `3.2.4` (`19 / 19`: ایزوله‌سازی `solo_pro`/`club_lobby`، رد `club_m99`/`other_user_m2`/راند `30` در `sourceAnchor` و مسدودسازی `CLUB_LEAK_BLOCKED` روی هر ۱۴ فیلد جدید با نام‌های ایستا و پویای کلاب ✅) · `coach_strat_before_after_test.mjs` (`7 / 7` ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.2.3` (اتصال `spatial-validator.js` و تولید `compiledBoardDoc` (`v2.1`) در `server/services/ai-tools/strat-compiler.js`):**
  - در [`server/services/ai-tools/strat-compiler.js`](../../server/services/ai-tools/strat-compiler.js) (`v1.1.0`)، خط لولهٔ کامل و قطعی `compileStratDiagramToolCall` پیاده‌سازی شد که صحنهٔ واقعی `Before` را تزریق می‌کند، `actions[]` (و با سازگاری عقب‌رو `elements[]` قدیمی) را حل و از `spatial-validator.js` عبور می‌دهد و خروجی `compiledBoardDoc` (`strat.schema.v2` `v2.1` همراه `layers` پنج‌گانه، `source_context`، `coaching_summary`، `grounding_report`، `is_coach_draft: true` و `notes` اجباری) به‌همراه `rejectedReasons[]` ساختاریافته برای حلقهٔ خوداصلاحی تولید می‌کند.
  - سه باگ واقعی در جریان تست کشف و برطرف شد: (۱) import نشدن `MAX_GROUNDING_WARNINGS` در `strat-compiler.js`، (۲) حذف‌شدن کلید اجباری `notes` در `strat.schema.v2.json` هنگام خالی‌بودن `toolArgs.notes`، و (۳) نبود `focusPlayer.slotLabel`/`displayName` در `resolveFocusIdentityKeys` داخل [`server/services/ai-tools/spatial-validator.js`](../../server/services/ai-tools/spatial-validator.js) (و ارسال `focusSlot`/`isFocus` از `strat-compiler.js`) که گارد موجودی واقعی یوتیلیتی را برای پرتاب‌های بازیکن کانونی دور می‌زد.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `3.2.3` (`7 / 7`: اعتبارسنجی کامل در برابر `strat.schema.v2.json` و `validateStratSemanticInvariants === []` روی `de_mirage` با `live_snapshot` و `A*`، `inventory_check: 'verified'`، رد `UTILITY_NOT_IN_INVENTORY`/`UNKNOWN_CALLOUT`/`OFF_MAP_VOID`/`MISSING_REQUIRED_FIELD`، پذیرش `next_round_template` با هشدار `TEMPLATE_REQUIRES_BUY`، طبقهٔ `lower` در `de_nuke` و سازگاری عقب‌رو با `elements[]` ✅) · `strat_schema_v2_test.mjs` (`7 / 7` ✅) · `strat_phase5_security_contract_test.mjs` (`6 / 6` ✅) · `coach_strat_before_after_test.mjs` (`7 / 7` ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.2.2` (ساخت هستهٔ `server/services/ai-tools/strat-compiler.js` برای تزریق `Before` و تفکیک `actions[]`):**
  - فایل جدید، خالص و بدون چرخهٔ [`server/services/ai-tools/strat-compiler.js`](../../server/services/ai-tools/strat-compiler.js) (`v1.0.0`) با توابع `resolveActorFromBefore`، `resolveActionLocation`، `resolveBeforeSceneForStrat`، `resolveSemanticActionsToRawElements` و `prepareStratCompilationContext` ایجاد شد.
  - اولویت سه‌سطحی مکان (`callout-catalog.js` ← بازیکن منطبق در `Before` بدون جایگزینی هم‌تیمی اشتباه ← مختصات عددی بدون کلمپ بی‌صدا)، تزریق خودکار `Before` از `buildGroundedBeforeScene` و محاسبهٔ دقیق `angle_deg` برای `hold_angle` از طریق `resolveAngleDegBetweenPoints` (همراه رد صریح `UNKNOWN_CALLOUT`، `ZERO_LENGTH_SIGHTLINE` و `MISSING_LOCATION` در `unresolvedActions[]`) پیاده‌سازی گردید.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `3.2.2` (`4 / 4`: کامپایل هر ۴ نوع اقدام بدون عدد مختصات روی `live_snapshot`، تفکیک `de_nuke` طبقهٔ `lower` به `Ramp Lower`، رد `UNKNOWN_CALLOUT`/`ZERO_LENGTH_SIGHTLINE`/`T9` و حفظ مختصات خارج بازه بدون کلمپ ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.2.1` (بازطراحی اسکیمای معنادار `draw_strat_diagram` در `server/services/ai-tools/registry.js`):**
  - در [`server/services/ai-tools/registry.js`](../../server/services/ai-tools/registry.js)، ثابت‌های `v8.0` (`MAX_STRAT_ACTIONS = 10`، `MIN_STRAT_ACTION_REASON_LEN = 10`، `COACH_ALLOWED_STRAT_MODES/LEVELS/PHASES/ACTION_KINDS/GRENADES/THROW_STYLES/MARKER_KINDS` و سقف‌های `v2.1` در `STRAT_DOCUMENT_LIMITS`) به‌همراه توابع `validateDrawStratSourceAnchor`، `validateOptionalCoordPair` و `validateStratSemanticActions` پیاده‌سازی شدند.
  - declaration ارائه‌شده به Gemini در `ALLOWLISTED_COACH_TOOLS.draw_strat_diagram` اکنون به‌صورت `Semantic-First` از `actions[]` (`move_player`/`throw_utility`/`hold_angle`/`place_marker`)، `sourceAnchor`، `problemSummary` و `correctionSummary` با `reason` اجباری (`10..160` کاراکتر) استفاده می‌کند، گارد سخت `[0..1024]` و رد جفت مختصات ناقص/کلیدهای ناشناخته/prototype ممنوع روی تمام فیلدها اعمال شده، `notes` تا `600` کاراکتر همگام شده و سازگاری عقب‌رو با `elements[]` تاریخچهٔ قبلی حفظ گردیده است.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `3.2.1` (`6 / 6`: بررسی declaration جدید Gemini، پذیرش هر ۴ نوع اقدام بدون عدد مختصات، رد نبود `problemSummary`/`correctionSummary`/`reason`/کوتاهی `reason`، رد `>10` اقدام/OOB/جفت ناقص/کلید ناشناخته/`__proto__`، پاک‌سازی XSS و سازگاری عقب‌رو با `elements[]` ✅) · `coach_strat_before_after_test.mjs` (`✅`) · `strat_bounds_parity_test.mjs` (`✅`) · `strat_phase5_security_contract_test.mjs` (`✅`) · `coach_prompt_golden_test.mjs` (`✅`) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.1.4` (به‌روزرسانی `demo-extractor/tests/strat_schema_v2_test.mjs` برای قرارداد `v2.1` — اتمام گام `3.1`):**
  - در [`demo-extractor/tests/strat_schema_v2_test.mjs`](../../demo-extractor/tests/strat_schema_v2_test.mjs)، هم‌ارزی کامل enumها و `STRAT_LIMITS` سرور/کلاینت به تست ۱ افزوده شد و دو آزمون جدید اضافه گردید: آزمون ۶ (سند کامل `v2.1` شامل `coaching_summary`، `grounding_report` و `step_order`/`reason`/`callout_anchor` روی هر ۶ نوع المان به‌همراه round-trip کلاینت و برابری sanitizerها) و آزمون ۷ (**۲۶** رد منفی شامل سقف طول‌ها، `step_order` نامعتبر، enum/کلید ناشناخته و ۳ حملهٔ prototype تو در تو).
  - در حین اجرای واقعی تست، یک ناهماهنگی جزئی در پاک‌سازی `<`/`>` و نویسه‌های `bidi` بین سرور و کلاینت شناسایی و در `stripUnsafeControlChars` فایل [`demo-extractor/strat_schema_v2.mjs`](../../demo-extractor/strat_schema_v2.mjs) هم‌تراز با `cleanText` کلاینت اصلاح شد.
  - **تست‌های پاس‌شده پیش از ثبت:** `node demo-extractor/tests/strat_schema_v2_test.mjs` (`7 / 7` ✅، شامل `24` رد منفی `v2.0.0` + `26` رد منفی `v2.1`) · `strat_bounds_parity_test.mjs` (`✅`) · `strat_v2_state_test.mjs` (`✅`) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`147` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.1.3` (همگام‌سازی `public/js/components/strat-board-state.js` با قرارداد `v2.1` بدون دانگرید به `v1`):**
  - در [`public/js/components/strat-board-state.js`](../../public/js/components/strat-board-state.js)، سقف‌های `v2.1` در `STRAT_LIMITS`، مجموعه‌های مجاز `GROUNDING_MODES_SET`/`INVENTORY_CHECK_SET`/`CONFIDENCE_LEVELS_SET`، helper داخلی `attachV2MetaFields` (`step_order`، `reason`، `callout_anchor`) و دو sanitizer خالص و ضد-prototype **`sanitizeCoachingSummaryV2`** و **`sanitizeGroundingReportV2`** (همراه حذف تکراری و سقف `8` هشدار) افزوده شدند.
  - متادیتای `v2.1` در `sanitizeV2BaseElement` (`arrow`, `token`, `bomb`)، `sanitizeUtilityVectorItem` (همراه `inventory_check`)، `sanitizeSightlineConeItem` و `sanitizeTimingMarkerItem` حفظ شد؛ `convertStratV1ToV2`، `cloneStratV2Snapshot` (deep-clone کامل `warnings[]` برای Undo/Redo) و `applyCoachDraftToSuggestedLayer` (حفظ `actual` و هر ۵ لایه با `schema_version: '2.0.0'`) همگام شدند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `3.1.3` (`8 / 8`: exportها و سقف‌ها، `sanitizeCoachingSummaryV2`/`sanitizeGroundingReportV2` با پالایش XSS و رد `__proto__`/مقادیر خارج بازه، همهٔ ۶ نوع المان، `convertStratV1ToV2`، deep-clone در `cloneStratV2Snapshot`، ادغام بدون افت `applyCoachDraftToSuggestedLayer` و انطباق کامل با `validateStratSemanticInvariants === []` ✅) · `strat_v2_state_test.mjs` (`6 / 6` ✅) · `strat_coach_hitl_test.mjs` (`4 / 4` ✅) · `strat_schema_v2_test.mjs` (`5 / 5` ✅) · `npm run i18n:check` (`✅`) · `npm run build` / `npm run lint` (`✅`) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.1.2` (همگام‌سازی validator/sanitizer `v2.1` در `demo-extractor/strat_schema_v2.mjs`):**
  - در [`demo-extractor/strat_schema_v2.mjs`](../../demo-extractor/strat_schema_v2.mjs)، ثابت‌های `STRAT_GROUNDING_MODES`، `STRAT_INVENTORY_CHECK_VALUES`، `STRAT_CONFIDENCE_LEVELS`، سقف‌های `v2.1` در `STRAT_LIMITS` و دو sanitizer خالص `sanitizeStratCoachingSummary` و `sanitizeStratGroundingReport` افزوده شدند.
  - در `validateStratSemanticInvariants` اعتبارسنجی دقیق `coaching_summary`، `grounding_report` (`<= 8` هشدار)، `step_order` (`1..12` صحیح)، `reason` (`<= 160`)، `callout_anchor` (`<= 48`) و `utility_vector.inventory_check` به‌همراه رد صریح کلیدهای ناشناخته و prototype ممنوع (`__proto__`, `constructor`, `prototype`) اعمال شد.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `3.1.2` (`5 / 5`: پذیرش `v2.1` کامل، رد `step_order` خارج بازه، رد طول/enum نامعتبر، رد کلیدهای ناشناخته/prototype/`>8` هشدار و عملکرد sanitizerها ✅) · `strat_schema_v2_test.mjs` (`5 / 5` ✅) · `strat_bounds_parity_test.mjs` (`5 / 5` ✅) · `npm run i18n:check` (`fa=3500, en=3500`, `HTML=541`, سرور `214/214` ✅) · `npm run build` / `npm run lint` (`147` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `3.1.1` (افزودن فیلدهای اختیاری `v2.1` به `demo-extractor/data/strat_board/strat.schema.v2.json`):**
  - در [`demo-extractor/data/strat_board/strat.schema.v2.json`](../../demo-extractor/data/strat_board/strat.schema.v2.json)، تعاریف قابل‌استفادهٔ مجدد `stepOrder` (`1..12`)، `reasonText` (`<= 160`)، `calloutAnchor` (`<= 48`)، `inventoryCheck` (`verified`/`partial`/`template_requires_buy`/`unverified`)، **`coachingSummary`** (`problem_summary <= 220`، `correction_summary <= 280`، `expected_outcome <= 200`، `grounding_mode`، `inventory_check`، `confidence`) و **`groundingReport`** (`snapped_count`، `rejected_count`، `astar_routed_count`، `warnings[] <= 8`) افزوده شدند.
  - فیلدهای اختیاری `coaching_summary` و `grounding_report` روی `stratDocumentV2` و `step_order`/`reason`/`callout_anchor` روی ۶ المان (`arrow`, `utility_vector`, `sightline_cone`, `token`, `timing_marker`, `bomb` به‌همراه `inventory_check` روی `utility_vector`) اضافه شدند، ضمن حفظ `schema_version: '2.0.0'`، `label <= 40`، `notes <= 600` و `additionalProperties: false`.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون ساختاری و `$ref` اسکیما (`40 $defs`، `119` مرجع `$ref` معتبر ✅) · `strat_schema_v2_test.mjs` (`5 / 5` ✅) · `strat_bounds_parity_test.mjs` (`5 / 5` ✅) · `npm run i18n:check` (`fa=3500, en=3500`, `HTML=541`, سرور `214/214` ✅) · `npm run build` / `npm run lint` (`147` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `2.2.3` (تست قراردادی `demo-extractor/tests/v8_spatial_validator_test.mjs` — اتمام گام `2.2` و فاز ۲):**
  - فایل [`demo-extractor/tests/v8_spatial_validator_test.mjs`](../../demo-extractor/tests/v8_spatial_validator_test.mjs) با **۱۱** آزمون قراردادی فاز ۲ (`runV8SpatialValidatorTests`) ایجاد شد: (۱) `isRadarPointWalkable`/`snapRadarPointToWalkable` روی هر ۹ مپ CS2 (`0.02935 ms/call`)، (۲) رد `OFF_MAP_VOID`/`OUT_OF_MAP_BOUNDS` و کلیدهای prototype ممنوع، (۳) اسنپ نقطهٔ کنار دیوار با ثبت `distPx` (`27.9px`)، (۴) مسیریابی `A*` و هموارسازی `RDP` (`<= 24` نقطه) روی `de_inferno` (`14` نقطه) و `de_mirage` (`11` نقطه)، (۵) عبور دوطبقه از پورتال `nuke_ramp_upper_lower` در `de_nuke` و رد `UNREACHABLE_PATH`، (۶) محدودسازی طول و `clip` مخروط دید روی `occlusion_walls` (`mirage_wall_b_apts_catwalk`)، (۷) رد `UTILITY_NOT_IN_INVENTORY` با شمارش تجمعی، (۸) استثنای `mode: 'next_round_template'` با `template_requires_buy`، (۹) رفتار `null`-safe روی `inventory_check: 'unverified'`، (۱۰) `UTILITY_OUT_OF_MAP`/پاپ‌فلش `80px`/`CROSS_DECK_UTILITY_REVIEW`، و (۱۱) گاردهای `LONG_ROTATION_DURATION` (`22.41s`)، `IMPLAUSIBLE_THROW_DISTANCE` (`699.71px` `jumpthrow`) و `DEAD_PLAYER_CANNOT_THROW`.
  - **تست‌های پاس‌شده پیش از ثبت:** `node demo-extractor/tests/v8_spatial_validator_test.mjs` (`11 / 11` ✅) · `tactical_nav_test.mjs` (`23 / 23`, `0.0424 ms/call` ✅) · `nav_all_maps_test.mjs` (`11 / 11`, `45` ادعای مسیر, `55618 B` ✅) · `v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `npm run i18n:check` (`fa=3500, en=3500`, `HTML=541`, سرور `214/214` ✅) · `npm run build` / `npm run lint` (`147` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `2.2.2` (گارد زمان حرکت، فاصلهٔ پرتاب و انسداد بازیکن مرده در `server/services/ai-tools/spatial-validator.js`):**
  - در [`server/services/ai-tools/spatial-validator.js`](../../server/services/ai-tools/spatial-validator.js) (`v1.4.0`)، ثابت‌های `MAX_ROTATION_DURATION_SEC = 18`، `MAX_UTILITY_THROW_DISTANCE_PX = 680`، `MAX_OPEN_MAP_SMOKE_THROW_DISTANCE_PX = 760` و `OPEN_MAP_SMOKE_JUMPTHROW_MAPS` (`de_dust2`/`de_mirage`/`de_nuke`) به همراه کدهای `LONG_ROTATION_DURATION`، `IMPLAUSIBLE_THROW_DISTANCE` و `DEAD_PLAYER_CANNOT_THROW` پیاده‌سازی شدند.
  - حرکات `move_player` با `est_travel_sec > 18` هشدار `LONG_ROTATION_DURATION` می‌گیرند؛ پرتاب‌های `utility_vector` بیش از `680px` (یا `760px` برای `smoke` با `jumpthrow` روی مپ‌های باز) هشدار `IMPLAUSIBLE_THROW_DISTANCE` می‌گیرند؛ و ایجاد پرتاب برای بازیکن مرده (`hp === 0` / `alive === false` در `Before`) با `DEAD_PLAYER_CANNOT_THROW` رد می‌شود (با محافظت `null`-safe روی `hp: null` و بدون نسبت‌دادن اشتباه پرتاب تیم مقابل وقتی `actorSlot` مشخص نیست).
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `2.2.2` (`LONG_ROTATION_DURATION` روی `de_inferno` با `path_m=128.1` / `est_travel_sec=22.41s` در برابر مسیر `12.88s` · استثنای `smoke jumpthrow` روی `de_mirage` `699.7px`، هشدار بدون `jumpthrow`، هشدار `flash jumpthrow`، هشدار `792.4px > 760px` و هشدار `de_inferno` `712.4px` · رد بازیکن تمرکز و هم‌تیمی مرده، عبور امن تیم مقابل و `hp: null` و هشدارهای ساختاریافته در دسته ✅) · `npm run i18n:check` (`fa=3500, en=3500`, `HTML=541`, سرور `214/214` ✅) · `npm run build` / `npm run lint` (`147` فایل JS + `eslint firestore.rules` ✅) · `tactical_nav_test.mjs` (`23 / 23`, `0.0519 ms/call` ✅) · `v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `2.2.1` (گارد موجودی واقعی یوتیلیتی `Inventory Feasibility Guard` در `server/services/ai-tools/spatial-validator.js`):**
  - در [`server/services/ai-tools/spatial-validator.js`](../../server/services/ai-tools/spatial-validator.js) (`v1.3.0`)، ثابت‌های `UTILITY_NOT_IN_INVENTORY`، `TEMPLATE_REQUIRES_BUY`، `INVENTORY_CHECK_STATES` و `UTILITY_MODES` به همراه تابع خالص و صادراتی **`checkUtilityInventoryFeasibility`** افزوده و به `validateUtilityVectorElement` (پیش از `recordSnap`) و شمارش تجمعی `inventoryUsage` در `validateSpatialElements` متصل شدند.
  - تنها وقتی `focusInventory` از منبع معتبر `snapshot` یا `kill_snapshot` باشد، مصرف تجمعی `smoke`/`flash`/`molotov`/`he` بازیکن تمرکز کنترل می‌شود (بدون کسر اشتباه پرتاب‌های هم‌تیمی‌های دیگر مانند `T2`)؛ در حالت پیش‌فرض `strict_current_moment` کمبود موجودی با `UTILITY_NOT_IN_INVENTORY` رد می‌شود، در استثنای `mode: 'next_round_template'` با برچسب `inventory_check: 'template_requires_buy'` و هشدار `TEMPLATE_REQUIRES_BUY` پذیرفته می‌شود، و در نبود داده یا منابع غیرمعتبر (`null` / `event_death_inventory`) به‌شکل `null`-safe با `inventory_check: 'unverified'` عبور می‌کند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `2.2.1` (`10 / 10`: رد `0` اسموک در `snapshot` و `kill_snapshot` بدون افزایش `snapped_count`، استثنای `next_round_template`، `unverified` روی `null` و `event_death_inventory`، شمارش تجمعی فلش همراه تفکیک هم‌تیمی `T2`، حالت ترکیبی `verified + template_requires_buy`، `decoy` و ضد-prototype و عدم جهش ورودی ✅) · `npm run i18n:check` (`fa=3500, en=3500`, `HTML=541`, سرور `214/214` ✅) · `npm run build` / `npm run lint` (`147` فایل JS + `eslint firestore.rules` ✅) · `tactical_nav_test.mjs` (`23 / 23`, `0.0431 ms/call` ✅) · `v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.4` (تبدیل حرکت‌های پیشنهادی به مسیر واقعی `A*` با هموارسازی `RDP` — اتمام گام `2.1`):**
  - در [`demo-extractor/tactical_nav.mjs`](../../demo-extractor/tactical_nav.mjs)، پشتیبانی از بازنویسی اختیاری `options.levelA`/`options.levelB` و حالت opt-in `options.includePoints === true` (بازگرداندن آرایهٔ `points: [{ x, y, level }]` بدون تغییر خروجی پیش‌فرض) به `computeWalkablePath` افزوده شد.
  - در [`server/services/ai-tools/spatial-validator.js`](../../server/services/ai-tools/spatial-validator.js) (`v1.2.0`)، ثابت‌های `ASTAR_MAX_EXPANSIONS = 16000`، `ASTAR_RDP_EPSILON_PX = 6`، `ASTAR_MAX_ARROW_POINTS = 24`، `COMBAT_RUN_SPEED_M_PER_S` و خطای `UNREACHABLE_PATH` همراه تابع هموارسازی تکرارشونده و حافظ طبقهٔ **`simplifyPolylineRdp`** پیاده‌سازی و به `validateMovePlayerElement` متصل شدند (محاسبهٔ `path_m`، `est_travel_sec`، `cross_deck`، `used_portals`، ثبت `astar_routed_count` و عدم افزایش `snapped_count` در صورت رد `UNREACHABLE_PATH`).
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد و کارایی مستقیم `2.1.4` (`de_inferno Banana→CT`: `14` نقطه، `path_m=73.6`, `est_travel_sec=12.88`, دور زدن دیوار `239.77px → 589.17px`, میانه `5.11 ms` / میانگین `6.08 ms < 15 ms` · `de_nuke Ramp→B`: `7` نقطه، `cross_deck=true`, پورتال `nuke_ramp_upper_lower`, `path_m=46.3`, `est_travel_sec=8.1`, میانه `2.54 ms` / میانگین `2.76 ms < 15 ms` · `de_mirage B Apts→Cat`: `11` نقطه با عبور از کنار دیوار · `simplifyPolylineRdp` از `120 → 20` نقطه با حفظ دوطبقه و ابتدا/انتها · رد `UNREACHABLE_PATH` (`search_budget_exceeded`) بدون افزایش `snapped_count` · `startNode===targetNode` (`0m/0s`) · `routeAStar: false` · رفتار `null`-safe مپ بی‌گرید ✅) · `tactical_nav_test.mjs` (`23 / 23`, `0.0603 ms/call` ✅) · `nav_all_maps_test.mjs` (`11 / 11`, `45` ادعای مسیر, `55618 B` ✅) · `v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `npm run i18n:check` (`fa=3500, en=3500`, `HTML=541`, سرور `214/214` ✅) · `npm run build` / `npm run lint` (`147` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.3` (اعتبارسنجی `utility_vector` / `cross-deck` و محدودسازی `sightline_cone` در `server/services/ai-tools/spatial-validator.js`):**
  - در [`server/services/ai-tools/spatial-validator.js`](../../server/services/ai-tools/spatial-validator.js)، توابع `validateUtilityVectorElement` و `validateSightlineConeElement` (همراه `SPATIAL_WARNING_CODES` و کد خطای `UTILITY_OUT_OF_MAP`) افزوده و به `validateSpatialElements` (`utility_vector`/`throw_utility` و `sightline_cone`/`hold_angle`) متصل شدند.
  - مبدأ پرتاب (`<= 52px`)، فرود `smoke`/`molotov`/`he`/`decoy` (`<= 64px`) و `flash` (`<= 80px`) اعتبارسنجی و در صورت خروج از نقشه با `UTILITY_OUT_OF_MAP` رد می‌شوند؛ پرتاب‌های دوطبقهٔ فاقد پورتال نزدیک در `de_nuke`/`de_train`/`de_vertigo` هشدار `CROSS_DECK_UTILITY_REVIEW` می‌گیرند؛ و مخروط دید در بازهٔ `[30..360]` روی `occlusion_walls` دقیقا `clip` شده و برای برخورد فوری `< 24px` هشدار `SIGHTLINE_BLOCKED_BY_WALL` ثبت می‌کند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `2.1.3` (رد `UTILITY_OUT_OF_MAP` و `OUT_OF_MAP_BOUNDS`، پذیرش پاپ‌فلش `80px`، هشدار `CROSS_DECK_UTILITY_REVIEW` در برابر عبور مجاز از پورتال Ramp `de_nuke`، `clip` دقیق `sightline_cone` روی `mirage_wall_b_apts_catwalk` و هشدار برخورد `< 24px` ✅) · `npm run build` / `npm run lint` (`147` فایل JS + `eslint firestore.rules` ✅) · `npm run i18n:check` (`fa=3500, en=3500`, `HTML=541`, سرور `214/214` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.2` (هستهٔ `server/services/ai-tools/spatial-validator.js` برای اعتبارسنجی `[0..1024]` و اسنپ `token`/`move_player`):**
  - فایل جدید [`server/services/ai-tools/spatial-validator.js`](../../server/services/ai-tools/spatial-validator.js) با توابع `validateRadarBounds`، `validateWalkablePoint`، `validateTokenElement`، `validateMovePlayerElement`، `validateSpatialElements` و `createEmptyGroundingReport` (همراه `DEFAULT_TOKEN_SNAP_RADIUS_PX = 52` و `SPATIAL_ERROR_CODES`) ایجاد شد.
  - مختصات خارج از `[0..1024]`، `NaN`، `Infinity` و کلیدهای prototype ممنوع بدون کلمپ بی‌صدا با کدهای `OUT_OF_MAP_BOUNDS` / `FORBIDDEN_KEY` رد می‌شوند؛ نقاط `token`/`player` و مبدأ/مقصد `move_player` روی `snapRadarPointToWalkable` با شعاع `52px` اسنپ و همراه `distPx` در `grounding_report.snappedItems[]` ثبت می‌شوند؛ نقاط حاشیهٔ سیاه بیرون از مپ با `OFF_MAP_VOID` رد و مپ‌های فاقد `nav_grid` به شکل `null`-safe با هشدار `NAV_GRID_UNAVAILABLE` عبور داده می‌شوند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون واحد مستقیم `spatial-validator.js` (هر ۳ حالت سالم / اسنپ کنار دیوار با `distPx` / رد `OFF_MAP_VOID`، رد `OUT_OF_MAP_BOUNDS` و `FORBIDDEN_KEY`، تفکیک طبقهٔ `de_vertigo`، رفتار `null`-safe مپ بی‌گرید و عدم جهش ورودی ✅) · `npm run build` / `npm run lint` (`147` فایل JS + `eslint firestore.rules` ✅) · `npm run i18n:check` (`fa=3500, en=3500`, `HTML=541`, سرور `214/214` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.1` (توابع سبک `isRadarPointWalkable` و `snapRadarPointToWalkable` در `demo-extractor/tactical_nav.mjs`):**
  - در [`demo-extractor/tactical_nav.mjs`](../../demo-extractor/tactical_nav.mjs)، دو تابع سبک و `null`-safe با اسم‌های `isRadarPointWalkable` و `snapRadarPointToWalkable` (همراه ثابت `DEFAULT_SNAP_RADIUS_PX = 48`) افزوده شدند؛ هر ۹ مپ CS2 بدون تغییر فرمت `data/nav_grids/*.json` و بدون شکستن `computeWalkablePath` یا `isTradePathFeasible` پشتیبانی می‌شوند.
  - پشتیبانی کامل از مختصات `{ x, y }` / `{ radar_x, radar_y }` / `{ radarX, radarY }` در بازهٔ `[0..1024]`، بازگرداندن مقدار بایت لایهٔ `level` (`upper`/`lower`)، جست‌وجوی اقلیدسی دایره‌ای تا `maxRadiusPx` روی همان `level` با احترام به `occlusion_walls` و حفظ صریح `level` کنار پورتال‌های عمودی (`de_nuke`, `de_train`, `de_vertigo`) پیاده‌سازی و در [`demo-extractor/tests/tactical_nav_test.mjs`](../../demo-extractor/tests/tactical_nav_test.mjs) آزموده شد.
  - **تست‌های پاس‌شده پیش از ثبت:** `node demo-extractor/tests/tactical_nav_test.mjs` (`23 / 23` ✅، شامل چک‌پوینت تمام ۹ مپ، مرزهای `[0..1024]`، `OUT_OF_WALKABLE_AREA`، حفظ طبقهٔ پورتال و کارایی `0.0546 ms/call < 0.5 ms`) · `node demo-extractor/tests/nav_all_maps_test.mjs` (`11 / 11` ✅، `45` ادعای مسیر) · `node demo-extractor/tests/v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `npm run build` / `npm run lint` (`146` فایل JS + `eslint firestore.rules` ✅) · `npm run i18n:check` (`fa=3500, en=3500`, `HTML=541`, سرور `214/214` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.3` (گارد عددی سخت `[0..1024]` در `server/services/ai-tools/registry.js` — اتمام گام `1.3` و فاز ۱):**
  - در [`server/services/ai-tools/registry.js`](../../server/services/ai-tools/registry.js)، توابع مشترک و صادراتی `validateStratRadarCoordinate` و `validateStratRadarPoint` برای مسیر فعلی `draw_strat_diagram` و هم‌ترازی مستقیم با `actions[]` فاز ۳ (`3.2.1`) افزوده شدند.
  - تمام مختصات غیرمتناهی (`NaN`/`Infinity`) و خارج از بازهٔ `[0..1024]` (مانند `-1240` و `>1024`) در `elements` و `beforeElements` بدون هیچ کلمپ مخفی با کد `INVALID_COORDINATE`، پیام صریح `OUT_OF_MAP_BOUNDS: ...` و جزئیات `details.boundsCode: 'OUT_OF_MAP_BOUNDS'` رد می‌شوند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون مستقیم `registry.js` روی `-1240`، `1200`، `1500`، `NaN`، `Infinity`، `validateStratRadarCoordinate`/`Point` و ضد-prototype ✅ · `strat_bounds_parity_test.mjs` (`5 / 5` ✅) · `coach_strat_before_after_test.mjs` (`7 / 7` ✅) · `v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `npm run build` / `npm run lint` (`146` فایل JS + `eslint firestore.rules` ✅) · `npm run i18n:check` (`fa=3500, en=3500` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.2` (حذف کلمپ بی‌صدای `clampCoord` روی دادهٔ هوش مصنوعی در `public/js/components/strat-board.js`):**
  - در [`public/js/components/strat-board.js`](../../public/js/components/strat-board.js) (`convertStratElementsToItems` و `convertCoachStratDiagramToBoardDoc`)، اعتبارسنج سخت `parseStrictAiRadarCoord` (`[0..1024]` و غیر-`NaN`/`Infinity`) جایگزین `clampCoord` روی ورودی‌های هوش مصنوعی شد، ضمن حفظ کامل `clampCoord` برای تعامل دستی و درگ کاربر روی بوم.
  - مبدأ و مقصد `arrow` و `utility_vector` (هم در `elements`/`beforeElements` و هم در `utilityItems`) اعتبارسنجی می‌شوند؛ المان‌های خارج از مرز (مانند `x: -1240, y: 450`) به‌جای چسبیدن به `x = 8` رد شده و همراه کد `OUT_OF_MAP_BOUNDS` در `grounding_report.rejected[]` ثبت و در `normalizeStratDocument`/`cloneStratDocSnapshot` حفظ می‌شوند (بدون تغییر اسناد legacy فاقد `grounding_report`).
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `1.3.2` (رد `x=-1240` و `>1024` و `NaN`/`Infinity` در `arrow` و `utility_vector` با `rejected_count=7`، پالایش XSS در `label`، و حفظ `clampCoord` روی بوم دستی ✅) · `node demo-extractor/tests/v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `npm run build` / `npm run lint` (`146` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.1` (پشتیبانی کامل از `level` (`upper`/`lower`) و اولویت `el.side` در `public/js/components/strat-board.js`):**
  - در [`public/js/components/strat-board.js`](../../public/js/components/strat-board.js) (توابع `convertStratElementsToItems` و `convertCoachStratDiagramToBoardDoc`)، تمام مقادیر هاردکدشدهٔ `level: 'upper'` حذف شدند، سلسله‌مراتب `docLevel` (`opts.level` ← `src.level` ← `src.sourceContext?.level` ← اکثریت المان‌ها ← `'upper'`، با قفل `'upper'` برای مپ‌های تک‌طبقه) و تعیین مستقل `elLevel` روی هر المان (`upper`/`lower` در `de_nuke`, `de_train`, `de_vertigo`) پیاده‌سازی گردید.
  - باگ نسبت‌دادن ساید بازیکن برطرف شد تا در صورت وجود `el.side` صریح (`'CT'` یا `'T'`)، اولویت مطلق با `el.side` باشد (نه حدس از روی پیشوند رشتهٔ `label` مانند `T Ramp Anchor`).
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `1.3.1` روی طرح `de_nuke` طبقهٔ پایین با مهره‌های هم‌زمان `CT`/`T` و سناریوی دوقطبی + زنجیرهٔ اولویت و اجبار `upper` روی `mirage` ✅ · `strat_coach_hitl_test.mjs` ✅ · `coach_strat_before_after_test.mjs` ✅ · `strat_phase5_security_contract_test.mjs` ✅ · `replay_critical_pause_card_test.mjs` ✅ · `npm run build` / `npm run lint` (`146` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.3` (تست قراردادی `demo-extractor/tests/v8_scene_grounding_test.mjs` — اتمام گام `1.2`):**
  - فایل [`demo-extractor/tests/v8_scene_grounding_test.mjs`](../../demo-extractor/tests/v8_scene_grounding_test.mjs) با ۸ تست قراردادی فاز ۱ (`runV8SceneGroundingTests`) ایجاد شد: (۱) تبدیل `world → radar [0..1024]` در ۷ مپ مرجع و رد مختصات نامعتبر، (۲) نبود مختصات خام بدون برچسب در خروجی `snapshots` و `utility_throws` در `queries.js`، (۳) `null`-safety فیلد `inventory` و `focusInventory` در نبود تله‌متری نارنجک، (۴) تفکیک اکید طبقهٔ `upper`/`lower` در `de_nuke`، `de_train` و `de_vertigo`، (۵) حفظ قطعی سایدهای `T`/`CT` و ساختار معتبر `strat.schema.v2` در `buildGroundedBeforeScene`، (۶) پوشش کامل `171` زون در `9` مپ، aliasها، خطای تایپی و محاسبهٔ زوایا در `resolveCalloutAnchor`، (۷) بازگشت `allowed_visual_mode: 'text_only'` در نبود نقشه/داده و حفظ `unavailable` در `tactical_fact_sheet.mjs`، و (۸) ضدنشت کلاب ۵v۵، رد کلیدهای prototype (`__proto__`)، پالایش مختصات خارج از بازه/`NaN` و تضمین سقف `3072B` در `sceneSnapshot`.
  - **تست‌های پاس‌شده پیش از ثبت:** `node demo-extractor/tests/v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `npm run build` / `npm run lint` (`146` فایل JS + `eslint firestore.rules` ✅) · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `node demo-extractor/tests/security_redteam_test.mjs --strict` (`43 / 43`, `0` یافته ✅) · `npm run i18n:check` (`fa=3500, en=3500` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.2` (ساخت کاتالوگ فشردهٔ `server/services/ai-tools/callout-catalog.js`):**
  - ماژول خالص و بدون چرخهٔ [`server/services/ai-tools/callout-catalog.js`](../../server/services/ai-tools/callout-catalog.js) بر پایهٔ `MAP_CALLOUT_ZONES` ایجاد شد و مختصات رادار `[0..1024]` و طبقهٔ (`upper`/`lower`) تمام **`171`** زون در **`9`** مپ Active Duty پیش‌محاسبه گردید.
  - توابع `resolveCalloutAnchor` (تطبیق `exact` / `alias` / `fuzzy` با Damerau-Levenshtein و تفکیک دوطبقهٔ بدون نشت با `preferredLevel` در `de_nuke`, `de_train`, `de_vertigo`)، `listMapCalloutsForPrompt` (خروجی متنی بسیار فشرده با سقف `<= 450` کاراکتر بدون جدول مختصات، `mirage=219` و `nuke(lower)=80` کاراکتر) و `resolveAngleDegBetweenPoints` (`[-180..180]`) پیاده‌سازی شدند.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` / `npm run lint` (`145` فایل JS + `eslint firestore.rules` ✅) · آزمون تابعی تمام **`171`** زون در **`9`** مپ، aliasها، خطای تایپی (`Wnidow → Window`)، تفکیک `upper`/`lower` بدون نشت در `Nuke/Train/Vertigo` و محاسبهٔ زوایا ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.1` (ساخت ماژول خالص `server/services/ai-tools/scene-grounding.js`):**
  - ماژول خالص و بدون چرخهٔ [`server/services/ai-tools/scene-grounding.js`](../../server/services/ai-tools/scene-grounding.js) با توابع `buildGroundedBeforeScene`، `resolveSceneMapMeta` و `assignPlayerSlotLabels` ایجاد شد.
  - سلسله‌مراتب ۴سطحی منبع `Before` پیاده‌سازی شد: (۱) `live_snapshot` منطبق با `anchor` از `CoachSceneContext.sceneSnapshot`، (۲) نزدیک‌ترین فریم از `deepDoc.rounds[].snapshots_by_player` (`deep_snapshot`)، (۳) fallback رویدادهای `kill` / `utility_throws` / `bomb` همراه `victim_utility_items` و `support_teammate_ids` (`event_partial`)، و (۴) خروجی صریح `{ available: false, layers: empty, level: null, focusInventory: null, grounding_fidelity: 'none' }` — با تضمین تفکیک قطعی `T1..T5` (`side: 'T'`) و `CT1..CT5` (`side: 'CT'`)، تبدیل `yaw_deg` و طبقهٔ `upper`/`lower`، `null`-safety موجودی و اعتبارسنجی کامل روی `strat_schema_v2`.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` / `npm run lint` (`145` فایل JS + `eslint firestore.rules` ✅) · آزمون تابعی کامل روی `v4_mechanics_replay_reference` (`event_partial`, focus CT/T و bomb)، `mirage_ot_reference`، دمو واقعی `de_nuke`، سناریوی دوقطبی `upper`/`lower` در `de_nuke` (`deep_snapshot`)، حالت `live_snapshot`، حالت `none` و گذر از `validateStratSemanticInvariants` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.5` (تزریق `scene_grounding_summary` به `TACTICAL_FACT_SHEET` و `chat-context.js` — اتمام گام `1.1`):**
  - در [`demo-extractor/tactical_fact_sheet.mjs`](../../demo-extractor/tactical_fact_sheet.mjs) (همراه بازصادرات در [`server/services/demo-insights.js`](../../server/services/demo-insights.js))، توابع `buildSceneGroundingSummary` و `formatSceneGroundingSummaryLine` افزوده شدند: تولید قطعی `allowed_visual_mode` (`full_before_after` | `callout_only` | `text_only`)، حفظ صریح `unavailable` بدون جایگزینی با `0` و رعایت سقف `400` کاراکتر برای خط `SceneGrounding`.
  - در [`server/services/ai-context/chat-context.js`](../../server/services/ai-context/chat-context.js)، پاس‌دادن `sceneSnapshot` و `coachSceneContext` به `buildTacticalFactSheet`، تزریق خط `SceneGrounding` در `buildTacticalContextBlock` و محافظت `solo_pro` روی کلیدهای enum انجام شد.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` / `npm run lint` (`144` فایل JS ✅) · `node demo-extractor/tests/tactical_fact_sheet_test.mjs` (`9 / 9` ✅) · `node demo-extractor/tests/chat_tactical_context_test.mjs` (`9 / 9` ✅) · آزمون تابعی سه حالت `allowed_visual_mode`، `unavailable`-safety، سقف بودجه (`sgLine=144 <= 400`, `prompt=1040 <= 2850`) و ضدنشت `solo_pro` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.4` (sanitizer امن و ضدنشت `sceneSnapshot` در `chat-context.js`):**
  - در [`server/services/ai-context/chat-context.js`](../../server/services/ai-context/chat-context.js) و بارِل [`server/services/ai-context.js`](../../server/services/ai-context.js)، تابع `sanitizeSceneSnapshotInput` پیاده‌سازی و صادر شد: اعتبارسنجی سخت بازه‌های عددی (`radarX/Y ∈ [0..1024]`، `hp ∈ [0..100]`، `yawDeg ∈ [-360..360]`)، رد `NaN`/`Infinity` و کلیدهای prototype ممنوع در عمق درخت، حذف کلیدهای ناشناخته، پذیرش امن `sceneSnapshot: null` و پالایش کامل اسامی ایستا و پویای کلاب ۵v۵ در `solo_pro` و اتصال مستقیم داخل `buildChatbotSiteContext`.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` (`144` فایل JS ✅) · `npm run lint` ✅ · `node demo-extractor/tests/chat_tactical_context_test.mjs` (`9 / 9` ✅) · `node demo-extractor/tests/coach_scene_context_test.mjs` (`7 / 7` ✅) · آزمون تابعی مستقیم `sanitizeSceneSnapshotInput` و `buildChatbotSiteContext` برای ورودی معتبر، مختصات خارج از بازه، `NaN`/`Infinity`، prototype تو در تو و ضدنشت `solo_pro` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.3` (افزودن `sceneSnapshot` فشرده به `CoachSceneContext`):**
  - در [`public/js/core/coach-scene-context.js`](../../public/js/core/coach-scene-context.js)، فیلد اختیاری `sceneSnapshot` (شامل `hasRealSnapshot`، `mapSlug`، `level`، `roundNumber`، `tick`، `sec`، `focusPlayer` همراه `inventory` کاملاً `null`-safe، `players` با سقف `10`، `bomb` و `activeUtility` با سقف `12`) همراه توابع `sanitizeSceneSnapshot` و `buildCompactSceneSnapshot` و بودجهٔ فشرده‌سازی قطعی `<= 3072` بایت افزوده شد.
  - سازگاری کامل عقب‌رو حفظ شد: در سناریوهای غیرریپلی `sceneSnapshot: null` باقی می‌ماند و هر کلید prototype ممنوع یا مختصات خارج از `[0..1024]`/`NaN` رد/پالایش می‌شود.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` (`144` فایل JS ✅) · `node demo-extractor/tests/coach_scene_context_test.mjs` (`7 / 7` ✅) · `node demo-extractor/tests/coach_scene_wiring_test.mjs` (`7 / 7` ✅) · آزمون تابعی سقف بودجه (`3042 <= 3072` بایت) و رفتار `null`-safe ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2` (تبدیل `start_radar`/`end_radar`، کال‌اوت و `utility_impact_tier` در `view === 'utility_throws'`):**
  - در [`server/services/demo-insights/queries.js`](../../server/services/demo-insights/queries.js)، خروجی `view === 'utility_throws'` به فضای `coordinate_space: 'radar_1024'` و `map_name` ارتقا یافت: محاسبهٔ قطعی `start_radar` و `end_radar` (`{ x, y, level } | null` در بازهٔ `[0..1024]` با `worldToRadarPoint` و `resolveDeckLevel` و رد صریح مختصات نامعتبر/خارج از مپ)، افزودن `throw_callout`، `detonate_callout`، `thrower_side` (`'T' | 'CT' | null`) و `utility_impact_tier` (`null`-safe) و تغییر برچسب مختصات خام به `world_start_position` و `world_end_position` (حذف فیلدهای خام بدون پیشوند).
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` (`144` فایل JS ✅) · آزمون تابعی `queryRawArchiveSection(..., { view: 'utility_throws' })` روی `Anubis` (`205` پرتاب)، `Nuke` (`179` پرتاب با تشخیص هر دو طبقهٔ `upper`/`lower`)، `Mirage` (`v4_mechanics_replay_reference`) و سناریوهای لبهٔ `NaN`/خارج از مپ/`null` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.1` (تبدیل `world → radar [0..1024]` و `inventory` در `view === 'snapshots'`):**
  - در [`server/services/demo-insights/queries.js`](../../server/services/demo-insights/queries.js)، خروجی `view === 'snapshots'` به فضای `coordinate_space: 'radar_1024'` ارتقا یافت: افزودن `radar_x`، `radar_y` (`[0..1024]`)، `level` (`'upper' | 'lower' | null` از `resolveDeckLevel`)، `callout` (از `resolveAreaCalloutDetailed`)، برچسب‌گذاری صریح `world_x/world_y/world_z` بدون فیلدهای خام `x/y/z`، و افزودن `inventory` کاملاً `null`-safe (تشخیص دادهٔ فریم `snapshot` یا fallback تیک نزدیک مرگ `<= 0.5s` با `source: 'kill_snapshot'`، و حفظ `null` در نبود شواهد).
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` (`144` فایل JS ✅) · آزمون تابعی `queryRawArchiveSection(..., { view: 'snapshots' })` روی `Mirage`/`Nuke`/`Anubis` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — افتتاح و ریزدانهٔ نقشهٔ راه `MatchMind CS2 v8.0` (فقط مستندات):**
  - ۵ سند مشخصات مکمل در [`docs/V8_PHASE1_SCENE_AND_COORDS_SPEC.md`](./V8_PHASE1_SCENE_AND_COORDS_SPEC.md) تا [`docs/V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md`](./V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md) تدوین و با بازبینی اتمی‌سازی از `36` اقدام به **`47` اقدام کوچک و مستقل** خرد شدند تا هر اقدام در یک چرخهٔ تمیز، قابل‌اجرا و قابل‌تست توسط هوش مصنوعی انجام شود.
  - قانون اجباری **`Test-Before-Log`** (ممنوعیت ثبت تیک `[x]` یا لاگ پیش از اجرای واقعی و پاس‌شدن تست‌ها) در `/STATUS.md` و تمام ۵ سند مشخصات قفل شد.
  - هیچ تغییری در کد اپلیکیشن، `sw.js` یا تست‌ها اعمال نشده است؛ وضعیت آماده برای شروع اقدام **`1.1.1`**.

---

## ۶. آرشیو نقشه‌های راه تکمیل‌شده

| نسخه | وضعیت | سند آرشیو | اسناد مشخصات مکمل |
| :---: | :---: | :--- | :--- |
| **`v7.1`** | **`۱۱ / ۱۱ ✅`** | [`docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./V7_1_SPATIAL_NAV_GRID_SPEC.md) | `demo-extractor/data/nav_grids/*.json` (`9` مپ، `55,618 B`) · `nav_all_maps_test.mjs` · `tactical_nav_test.mjs` |
| **`v7.0`** | **`۴۲ / ۴۲ ✅`** | [`docs/archive/STATUS_V7.md`](./STATUS_V7.md) | `docs/archive/V7_PHASE1..5_*_SPEC.md` (مرجع Golden Set: [`docs/AUDIT_NUKE_ANUBIS.md`](../AUDIT_NUKE_ANUBIS.md)) |
| **`v6.0`** | **`۷۲ / ۷۲ ✅`** | [`docs/archive/STATUS_V6.md`](./STATUS_V6.md) | `docs/archive/V6_PHASE1..6_*_SPEC.md` |
| **`v5.0`** | **`۵۹ / ۵۹ ✅`** | [`docs/archive/STATUS_V5.md`](./STATUS_V5.md) | `docs/archive/V5_*_SPEC.md` |
| **`v4.0`** | **`۵۶ / ۵۶ ✅`** | [`docs/archive/STATUS_V4.md`](./STATUS_V4.md) | `docs/archive/V4_*_SPEC.md` |

> **مرجع شروع سریع:** [`/AGENTS.md`](../../AGENTS.md) · [`/docs/PROJECT_MAP.md`](../PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](../DOCS_INDEX.md) · [`/docs/CODING_CONVENTIONS.md`](../CODING_CONVENTIONS.md)
