# ردیاب فعال توسعهٔ **`MatchMind CS2 v8.0`** (`STATUS.md`) — بازطراحی هوشمند تخته تاکتیک و مربی تصویری

> **وضعیت فعلی:** 🟡 **در حال اجرا** — **`۱۱ / ۴۷` اقدام اتمی (`۲۳٪`)** *(فاز ۱ تکمیل شد ✅)*
> **اقدام عملی بعدی:** **`2.1.1`** — افزودن توابع سبک `isRadarPointWalkable` و `snapRadarPointToWalkable` در `tactical_nav.mjs` ([`docs/V8_PHASE2_NAV_VALIDATION_AND_ASTAR_SPEC.md`](./docs/V8_PHASE2_NAV_VALIDATION_AND_ASTAR_SPEC.md))
> **سرویس‌ورکر مبنا:** **`cs2-lobby-pwa-v209`**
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
| **۱** | [`docs/V8_PHASE1_SCENE_AND_COORDS_SPEC.md`](./docs/V8_PHASE1_SCENE_AND_COORDS_SPEC.md) | `1.1` – `1.3` | **`11`** | تبدیل مختصات `world → radar [0..1024]` (`snapshots`/`utility_throws`)، `sceneSnapshot` کلاینت/سرور، کاتالوگ `171` کال‌اوت، رفع `level: 'upper'`، حذف `clampCoord` و گارد عددی `registry.js` |
| **۲** | [`docs/V8_PHASE2_NAV_VALIDATION_AND_ASTAR_SPEC.md`](./docs/V8_PHASE2_NAV_VALIDATION_AND_ASTAR_SPEC.md) | `2.1` – `2.2` | **`7`** | اتصال `tactical_nav.mjs` (`v7.1`)، هسته و لایهٔ `utility/sightline` در `spatial-validator.js`، مسیر واقعی `A*` و `Inventory/Feasibility Guards` |
| **۳** | [`docs/V8_PHASE3_SEMANTIC_TOOL_AND_SCHEMA_SPEC.md`](./docs/V8_PHASE3_SEMANTIC_TOOL_AND_SCHEMA_SPEC.md) | `3.1` – `3.3` | **`10`** | اسکیما و validator `strat.schema.v2` (`v2.1`)، بازطراحی `draw_strat_diagram` (`actions[]`)، کامپایلر دومرحله‌ای `strat-compiler.js` و گارد امنیتی |
| **۴** | [`docs/V8_PHASE4_COACH_PIPELINE_AND_PROMPT_SPEC.md`](./docs/V8_PHASE4_COACH_PIPELINE_AND_PROMPT_SPEC.md) | `4.1` – `4.2` | **`8`** | `wantsVisualCoaching`/`maxHops=4`، حلقهٔ `Self-Correction` یک‌باره، `thinking_level: 'low'` پویا، مستر پرامپت `v8.0.0`، هم‌ترازی `ai.routes.js` و تزریق `callout_catalog` |
| **۵** | [`docs/V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md`](./docs/V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md) | `5.1` – `5.3` | **`11`** | کارت توضیحی چت، لایه‌های `v2` شماره‌دار، انتقال بدون افت، پنل و هایلایت دوطرفه، بنر `grounding`/JSON، فوتر PNG، ممیزی زنده، گیت تست و بایگانی |

---

## ۳. خلاصهٔ پیشرفت `v8.0`

| فاز | عنوان فاز | گام‌ها | انجام‌شده | کل | پیشرفت |
| :---: | :--- | :---: | :---: | :---: | :---: |
| **۱** | بنیاد دادهٔ صحنه، موجودی یوتیلیتی و تبدیل مختصات سمت سرور | `3` | `11` | `11` | `100% ✅` |
| **۲** | اعتبارسنجی فضایی با `Nav-Grid`، مسیریابی `A*` و گارد دارایی | `2` | `0` | `7` | `0%` |
| **۳** | اسکیمای `v2.1`، ابزار معنادار `draw_strat_diagram` و کامپایلر قطعی | `3` | `0` | `10` | `0%` |
| **۴** | پایپ‌لاین مربی هوشمند، حلقهٔ خوداصلاحی و مستر پرامپت `v8.0.0` | `2` | `0` | `8` | `0%` |
| **۵** | تجربهٔ کاربری توضیحی، انتقال بدون افت، ممیزی میدانی و بستن `v8.0` | `3` | `0` | `11` | `0%` |
| **جمع** | **`MatchMind CS2 v8.0`** | **`13`** | **`11`** | **`47`** | **`۲۳٪`** |

---

## ۴. چک‌لیست اجرایی کامل (`47` اقدام اتمی — تیک `[x]` فقط پس از پاس‌شدن تست‌ها!)

### فاز ۱ — بنیاد دادهٔ صحنه، موجودی یوتیلیتی و تبدیل مختصات سمت سرور ([مشخصات](./docs/V8_PHASE1_SCENE_AND_COORDS_SPEC.md))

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

### فاز ۲ — اعتبارسنجی فضایی با `Nav-Grid`، مسیریابی `A*` و گارد دارایی ([مشخصات](./docs/V8_PHASE2_NAV_VALIDATION_AND_ASTAR_SPEC.md))

#### گام `2.1` — اتصال `tactical_nav.mjs` و موتور اعتبارسنجی هندسی
- [ ] **`2.1.1`** — افزودن توابع سبک `isRadarPointWalkable` و `snapRadarPointToWalkable` در `tactical_nav.mjs`
- [ ] **`2.1.2`** — هستهٔ `spatial-validator.js`: اعتبارسنجی `[0..1024]` و اسنپ `token`/`move_player`
- [ ] **`2.1.3`** — اعتبارسنجی `utility_vector` (`cross-deck`) و محدودسازی `sightline_cone` در `spatial-validator.js`
- [ ] **`2.1.4`** — تبدیل حرکت‌های پیشنهادی به مسیر واقعی `A*` با هموارسازی نقاط

#### گام `2.2` — گیت صداقت دارایی و محدودیت‌های فیزیکی (`Feasibility Guards`)
- [ ] **`2.2.1`** — گارد موجودی واقعی یوتیلیتی (`Inventory Feasibility Guard`)
- [ ] **`2.2.2`** — گارد زمان حرکت و قفل فاصلهٔ پرتاب/پیشنهاد
- [ ] **`2.2.3`** — تست قراردادی `demo-extractor/tests/v8_spatial_validator_test.mjs`

---

### فاز ۳ — اسکیمای `v2.1`، ابزار معنادار `draw_strat_diagram` و کامپایلر قطعی ([مشخصات](./docs/V8_PHASE3_SEMANTIC_TOOL_AND_SCHEMA_SPEC.md))

#### گام `3.1` — ارتقای سازگار با عقب‌روی `strat.schema.v2` (`v2.1`)
- [ ] **`3.1.1`** — افزودن فیلدهای `v2.1` به اسکیمای `strat.schema.v2.json`
- [ ] **`3.1.2`** — همگام‌سازی validator/sanitizer در `demo-extractor/strat_schema_v2.mjs`
- [ ] **`3.1.3`** — همگام‌سازی `strat-board-state.js` بدون دانگرید به `v1`
- [ ] **`3.1.4`** — به‌روزرسانی `strat_schema_v2_test.mjs` برای قرارداد `v2.1`

#### گام `3.2` — ابزار معنادار `draw_strat_diagram` و کامپایلر قطعی سرور
- [ ] **`3.2.1`** — بازطراحی اسکیمای `draw_strat_diagram` در `server/services/ai-tools/registry.js`
- [ ] **`3.2.2`** — ساخت هستهٔ `strat-compiler.js`: تزریق `Before` و تفکیک `actions[]`
- [ ] **`3.2.3`** — اتصال `spatial-validator.js` و تولید `compiledBoardDoc` (`v2.1`) در `strat-compiler.js`
- [ ] **`3.2.4`** — همگام‌سازی گارد مالکیت و ضدنشت کلاب در `ownership-guard.js`

#### گام `3.3` — تست جامع کامپایلر و قرارداد امنیتی
- [ ] **`3.3.1`** — ساخت `demo-extractor/tests/v8_strat_compiler_test.mjs`
- [ ] **`3.3.2`** — همگام‌سازی تست‌های امنیتی و XSS روی فیلدهای جدید

---

### فاز ۴ — پایپ‌لاین مربی هوشمند، حلقهٔ خوداصلاحی و مستر پرامپت `v8.0.0` ([مشخصات](./docs/V8_PHASE4_COACH_PIPELINE_AND_PROMPT_SPEC.md))

#### گام `4.1` — اصلاح پایپ‌لاین `/api/ai/chat` و `gemini.js`
- [ ] **`4.1.1`** — افزودن `wantsVisualCoaching`، `maxHops = 4` و بودجهٔ `45000ms` در `ai.routes.js`
- [ ] **`4.1.2`** — راه‌اندازی حلقهٔ خوداصلاحی ۱-باره (`Self-Correction`) در `gemini.js` و اتصال `strat-compiler.js`
- [ ] **`4.1.3`** — بازنگری `wantsDeepDetails` و گیت `allowed_visual_mode`
- [ ] **`4.1.4`** — سیاست پویا برای `thinking_level` و انتخاب مدل روی درخواست‌های تصویری

#### گام `4.2` — مستر پرامپت `v8.0.0`، تزریق کال‌اوت‌ها و آزمون طلایی
- [ ] **`4.2.1`** — افزودن پروتکل «مربی تاکتیکی تصویری (`Visual Coaching Protocol v8.0`)» در `coach-master-prompt.js`
- [ ] **`4.2.2`** — هم‌ترازی دستورالعمل تصویری در `ai.routes.js` (خطوط `1474` و `1551`)
- [ ] **`4.2.3`** — تزریق فشردهٔ `callout_catalog` نقشهٔ فعال و پالایش `grounding_report`
- [ ] **`4.2.4`** — به‌روزرسانی آزمون طلایی `coach_prompt_golden_test.mjs` (`v8.0.0`)

---

### فاز ۵ — تجربهٔ کاربری توضیحی، انتقال بدون افت، ممیزی میدانی و بستن `v8.0` ([مشخصات](./docs/V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md))

#### گام `5.1` — بازطراحی کارت چت و انتقال بدون افت
- [ ] **`5.1.1`** — کارت توضیحی ساخت‌یافته در `public/js/components/coach-actions.js`
- [ ] **`5.1.2`** — رندر لایه‌های `v2` و نشان‌های شماره‌دار (`①..⑩`) در `renderStratBoardSvgMarkup`
- [ ] **`5.1.3`** — اصلاح کامل `openCoachStratDiagramOnBoard` (حفظ `v2` و ادغام `Before`)

#### گام `5.2` — پنل توضیحی تعاملی و خروجی PNG در تخته تاکتیک
- [ ] **`5.2.1`** — افزودن کارت «شرح طرح اصلاحی مربی» و لیست گام‌های `①..⑩` در سایدبار `strat-board.js`
- [ ] **`5.2.2`** — اتصال هایلایت دوطرفه (لیست سایدبار ↔ SVG تخته تاکتیک)
- [ ] **`5.2.3`** — نمایش بنر `grounding_report` و حفظ `v2.1` در ذخیره/دانلود JSON
- [ ] **`5.2.4`** — رسم شماره‌های `①..⑩` و فوتر دوخطی در خروجی PNG (`drawStratStateToCanvas2D`)
- [ ] **`5.2.5`** — همگام‌سازی کامل دوزبانه (`fa`/`en`) و `CSS RTL/LTR`

#### گام `5.3` — ممیزی زنده روی دموهای واقعی، تست امنیت، PWA و بایگانی `v8.0`
- [ ] **`5.3.1`** — ممیزی میدانی زنده روی دموهای واقعی (`Anubis`, `Nuke`, `Mirage/Inferno/Dust2`)
- [ ] **`5.3.2`** — عبور کامل گیت‌های کیفیت، امنیت، `i18n` و قوانین Firestore
- [ ] **`5.3.3`** — ارتقای `sw.js`، همگام‌سازی مستندات و بایگانی `v8.0`

---

## ۵. لاگ اجرا و تغییرات *(ثبت هر ردیف **صرفاً پس از** اتمام پیاده‌سازی و عبور واقعی تست‌های همان اقدام مجاز است)*

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.3` (گارد عددی سخت `[0..1024]` در `server/services/ai-tools/registry.js` — اتمام گام `1.3` و فاز ۱):**
  - در [`server/services/ai-tools/registry.js`](./server/services/ai-tools/registry.js)، توابع مشترک و صادراتی `validateStratRadarCoordinate` و `validateStratRadarPoint` برای مسیر فعلی `draw_strat_diagram` و هم‌ترازی مستقیم با `actions[]` فاز ۳ (`3.2.1`) افزوده شدند.
  - تمام مختصات غیرمتناهی (`NaN`/`Infinity`) و خارج از بازهٔ `[0..1024]` (مانند `-1240` و `>1024`) در `elements` و `beforeElements` بدون هیچ کلمپ مخفی با کد `INVALID_COORDINATE`، پیام صریح `OUT_OF_MAP_BOUNDS: ...` و جزئیات `details.boundsCode: 'OUT_OF_MAP_BOUNDS'` رد می‌شوند.
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون مستقیم `registry.js` روی `-1240`، `1200`، `1500`، `NaN`، `Infinity`، `validateStratRadarCoordinate`/`Point` و ضد-prototype ✅ · `strat_bounds_parity_test.mjs` (`5 / 5` ✅) · `coach_strat_before_after_test.mjs` (`7 / 7` ✅) · `v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `npm run build` / `npm run lint` (`146` فایل JS + `eslint firestore.rules` ✅) · `npm run i18n:check` (`fa=3500, en=3500` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.2` (حذف کلمپ بی‌صدای `clampCoord` روی دادهٔ هوش مصنوعی در `public/js/components/strat-board.js`):**
  - در [`public/js/components/strat-board.js`](./public/js/components/strat-board.js) (`convertStratElementsToItems` و `convertCoachStratDiagramToBoardDoc`)، اعتبارسنج سخت `parseStrictAiRadarCoord` (`[0..1024]` و غیر-`NaN`/`Infinity`) جایگزین `clampCoord` روی ورودی‌های هوش مصنوعی شد، ضمن حفظ کامل `clampCoord` برای تعامل دستی و درگ کاربر روی بوم.
  - مبدأ و مقصد `arrow` و `utility_vector` (هم در `elements`/`beforeElements` و هم در `utilityItems`) اعتبارسنجی می‌شوند؛ المان‌های خارج از مرز (مانند `x: -1240, y: 450`) به‌جای چسبیدن به `x = 8` رد شده و همراه کد `OUT_OF_MAP_BOUNDS` در `grounding_report.rejected[]` ثبت و در `normalizeStratDocument`/`cloneStratDocSnapshot` حفظ می‌شوند (بدون تغییر اسناد legacy فاقد `grounding_report`).
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `1.3.2` (رد `x=-1240` و `>1024` و `NaN`/`Infinity` در `arrow` و `utility_vector` با `rejected_count=7`، پالایش XSS در `label`، و حفظ `clampCoord` روی بوم دستی ✅) · `node demo-extractor/tests/v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `npm run build` / `npm run lint` (`146` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.1` (پشتیبانی کامل از `level` (`upper`/`lower`) و اولویت `el.side` در `public/js/components/strat-board.js`):**
  - در [`public/js/components/strat-board.js`](./public/js/components/strat-board.js) (توابع `convertStratElementsToItems` و `convertCoachStratDiagramToBoardDoc`)، تمام مقادیر هاردکدشدهٔ `level: 'upper'` حذف شدند، سلسله‌مراتب `docLevel` (`opts.level` ← `src.level` ← `src.sourceContext?.level` ← اکثریت المان‌ها ← `'upper'`، با قفل `'upper'` برای مپ‌های تک‌طبقه) و تعیین مستقل `elLevel` روی هر المان (`upper`/`lower` در `de_nuke`, `de_train`, `de_vertigo`) پیاده‌سازی گردید.
  - باگ نسبت‌دادن ساید بازیکن برطرف شد تا در صورت وجود `el.side` صریح (`'CT'` یا `'T'`)، اولویت مطلق با `el.side` باشد (نه حدس از روی پیشوند رشتهٔ `label` مانند `T Ramp Anchor`).
  - **تست‌های پاس‌شده پیش از ثبت:** آزمون تابعی `1.3.1` روی طرح `de_nuke` طبقهٔ پایین با مهره‌های هم‌زمان `CT`/`T` و سناریوی دوقطبی + زنجیرهٔ اولویت و اجبار `upper` روی `mirage` ✅ · `strat_coach_hitl_test.mjs` ✅ · `coach_strat_before_after_test.mjs` ✅ · `strat_phase5_security_contract_test.mjs` ✅ · `replay_critical_pause_card_test.mjs` ✅ · `npm run build` / `npm run lint` (`146` فایل JS + `eslint firestore.rules` ✅) · `smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `security_redteam_test.mjs --strict` (`43 / 43` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.3` (تست قراردادی `demo-extractor/tests/v8_scene_grounding_test.mjs` — اتمام گام `1.2`):**
  - فایل [`demo-extractor/tests/v8_scene_grounding_test.mjs`](./demo-extractor/tests/v8_scene_grounding_test.mjs) با ۸ تست قراردادی فاز ۱ (`runV8SceneGroundingTests`) ایجاد شد: (۱) تبدیل `world → radar [0..1024]` در ۷ مپ مرجع و رد مختصات نامعتبر، (۲) نبود مختصات خام بدون برچسب در خروجی `snapshots` و `utility_throws` در `queries.js`، (۳) `null`-safety فیلد `inventory` و `focusInventory` در نبود تله‌متری نارنجک، (۴) تفکیک اکید طبقهٔ `upper`/`lower` در `de_nuke`، `de_train` و `de_vertigo`، (۵) حفظ قطعی سایدهای `T`/`CT` و ساختار معتبر `strat.schema.v2` در `buildGroundedBeforeScene`، (۶) پوشش کامل `171` زون در `9` مپ، aliasها، خطای تایپی و محاسبهٔ زوایا در `resolveCalloutAnchor`، (۷) بازگشت `allowed_visual_mode: 'text_only'` در نبود نقشه/داده و حفظ `unavailable` در `tactical_fact_sheet.mjs`، و (۸) ضدنشت کلاب ۵v۵، رد کلیدهای prototype (`__proto__`)، پالایش مختصات خارج از بازه/`NaN` و تضمین سقف `3072B` در `sceneSnapshot`.
  - **تست‌های پاس‌شده پیش از ثبت:** `node demo-extractor/tests/v8_scene_grounding_test.mjs` (`8 / 8` ✅) · `npm run build` / `npm run lint` (`146` فایل JS + `eslint firestore.rules` ✅) · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅) · `node demo-extractor/tests/security_redteam_test.mjs --strict` (`43 / 43`, `0` یافته ✅) · `npm run i18n:check` (`fa=3500, en=3500` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.2` (ساخت کاتالوگ فشردهٔ `server/services/ai-tools/callout-catalog.js`):**
  - ماژول خالص و بدون چرخهٔ [`server/services/ai-tools/callout-catalog.js`](./server/services/ai-tools/callout-catalog.js) بر پایهٔ `MAP_CALLOUT_ZONES` ایجاد شد و مختصات رادار `[0..1024]` و طبقهٔ (`upper`/`lower`) تمام **`171`** زون در **`9`** مپ Active Duty پیش‌محاسبه گردید.
  - توابع `resolveCalloutAnchor` (تطبیق `exact` / `alias` / `fuzzy` با Damerau-Levenshtein و تفکیک دوطبقهٔ بدون نشت با `preferredLevel` در `de_nuke`, `de_train`, `de_vertigo`)، `listMapCalloutsForPrompt` (خروجی متنی بسیار فشرده با سقف `<= 450` کاراکتر بدون جدول مختصات، `mirage=219` و `nuke(lower)=80` کاراکتر) و `resolveAngleDegBetweenPoints` (`[-180..180]`) پیاده‌سازی شدند.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` / `npm run lint` (`145` فایل JS + `eslint firestore.rules` ✅) · آزمون تابعی تمام **`171`** زون در **`9`** مپ، aliasها، خطای تایپی (`Wnidow → Window`)، تفکیک `upper`/`lower` بدون نشت در `Nuke/Train/Vertigo` و محاسبهٔ زوایا ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.1` (ساخت ماژول خالص `server/services/ai-tools/scene-grounding.js`):**
  - ماژول خالص و بدون چرخهٔ [`server/services/ai-tools/scene-grounding.js`](./server/services/ai-tools/scene-grounding.js) با توابع `buildGroundedBeforeScene`، `resolveSceneMapMeta` و `assignPlayerSlotLabels` ایجاد شد.
  - سلسله‌مراتب ۴سطحی منبع `Before` پیاده‌سازی شد: (۱) `live_snapshot` منطبق با `anchor` از `CoachSceneContext.sceneSnapshot`، (۲) نزدیک‌ترین فریم از `deepDoc.rounds[].snapshots_by_player` (`deep_snapshot`)، (۳) fallback رویدادهای `kill` / `utility_throws` / `bomb` همراه `victim_utility_items` و `support_teammate_ids` (`event_partial`)، و (۴) خروجی صریح `{ available: false, layers: empty, level: null, focusInventory: null, grounding_fidelity: 'none' }` — با تضمین تفکیک قطعی `T1..T5` (`side: 'T'`) و `CT1..CT5` (`side: 'CT'`)، تبدیل `yaw_deg` و طبقهٔ `upper`/`lower`، `null`-safety موجودی و اعتبارسنجی کامل روی `strat_schema_v2`.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` / `npm run lint` (`145` فایل JS + `eslint firestore.rules` ✅) · آزمون تابعی کامل روی `v4_mechanics_replay_reference` (`event_partial`, focus CT/T و bomb)، `mirage_ot_reference`، دمو واقعی `de_nuke`، سناریوی دوقطبی `upper`/`lower` در `de_nuke` (`deep_snapshot`)، حالت `live_snapshot`، حالت `none` و گذر از `validateStratSemanticInvariants` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).

- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.5` (تزریق `scene_grounding_summary` به `TACTICAL_FACT_SHEET` و `chat-context.js` — اتمام گام `1.1`):**
  - در [`demo-extractor/tactical_fact_sheet.mjs`](./demo-extractor/tactical_fact_sheet.mjs) (همراه بازصادرات در [`server/services/demo-insights.js`](./server/services/demo-insights.js))، توابع `buildSceneGroundingSummary` و `formatSceneGroundingSummaryLine` افزوده شدند: تولید قطعی `allowed_visual_mode` (`full_before_after` | `callout_only` | `text_only`)، حفظ صریح `unavailable` بدون جایگزینی با `0` و رعایت سقف `400` کاراکتر برای خط `SceneGrounding`.
  - در [`server/services/ai-context/chat-context.js`](./server/services/ai-context/chat-context.js)، پاس‌دادن `sceneSnapshot` و `coachSceneContext` به `buildTacticalFactSheet`، تزریق خط `SceneGrounding` در `buildTacticalContextBlock` و محافظت `solo_pro` روی کلیدهای enum انجام شد.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` / `npm run lint` (`144` فایل JS ✅) · `node demo-extractor/tests/tactical_fact_sheet_test.mjs` (`9 / 9` ✅) · `node demo-extractor/tests/chat_tactical_context_test.mjs` (`9 / 9` ✅) · آزمون تابعی سه حالت `allowed_visual_mode`، `unavailable`-safety، سقف بودجه (`sgLine=144 <= 400`, `prompt=1040 <= 2850`) و ضدنشت `solo_pro` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.4` (sanitizer امن و ضدنشت `sceneSnapshot` در `chat-context.js`):**
  - در [`server/services/ai-context/chat-context.js`](./server/services/ai-context/chat-context.js) و بارِل [`server/services/ai-context.js`](./server/services/ai-context.js)، تابع `sanitizeSceneSnapshotInput` پیاده‌سازی و صادر شد: اعتبارسنجی سخت بازه‌های عددی (`radarX/Y ∈ [0..1024]`، `hp ∈ [0..100]`، `yawDeg ∈ [-360..360]`)، رد `NaN`/`Infinity` و کلیدهای prototype ممنوع در عمق درخت، حذف کلیدهای ناشناخته، پذیرش امن `sceneSnapshot: null` و پالایش کامل اسامی ایستا و پویای کلاب ۵v۵ در `solo_pro` و اتصال مستقیم داخل `buildChatbotSiteContext`.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` (`144` فایل JS ✅) · `npm run lint` ✅ · `node demo-extractor/tests/chat_tactical_context_test.mjs` (`9 / 9` ✅) · `node demo-extractor/tests/coach_scene_context_test.mjs` (`7 / 7` ✅) · آزمون تابعی مستقیم `sanitizeSceneSnapshotInput` و `buildChatbotSiteContext` برای ورودی معتبر، مختصات خارج از بازه، `NaN`/`Infinity`، prototype تو در تو و ضدنشت `solo_pro` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.3` (افزودن `sceneSnapshot` فشرده به `CoachSceneContext`):**
  - در [`public/js/core/coach-scene-context.js`](./public/js/core/coach-scene-context.js)، فیلد اختیاری `sceneSnapshot` (شامل `hasRealSnapshot`، `mapSlug`، `level`، `roundNumber`، `tick`، `sec`، `focusPlayer` همراه `inventory` کاملاً `null`-safe، `players` با سقف `10`، `bomb` و `activeUtility` با سقف `12`) همراه توابع `sanitizeSceneSnapshot` و `buildCompactSceneSnapshot` و بودجهٔ فشرده‌سازی قطعی `<= 3072` بایت افزوده شد.
  - سازگاری کامل عقب‌رو حفظ شد: در سناریوهای غیرریپلی `sceneSnapshot: null` باقی می‌ماند و هر کلید prototype ممنوع یا مختصات خارج از `[0..1024]`/`NaN` رد/پالایش می‌شود.
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` (`144` فایل JS ✅) · `node demo-extractor/tests/coach_scene_context_test.mjs` (`7 / 7` ✅) · `node demo-extractor/tests/coach_scene_wiring_test.mjs` (`7 / 7` ✅) · آزمون تابعی سقف بودجه (`3042 <= 3072` بایت) و رفتار `null`-safe ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2` (تبدیل `start_radar`/`end_radar`، کال‌اوت و `utility_impact_tier` در `view === 'utility_throws'`):**
  - در [`server/services/demo-insights/queries.js`](./server/services/demo-insights/queries.js)، خروجی `view === 'utility_throws'` به فضای `coordinate_space: 'radar_1024'` و `map_name` ارتقا یافت: محاسبهٔ قطعی `start_radar` و `end_radar` (`{ x, y, level } | null` در بازهٔ `[0..1024]` با `worldToRadarPoint` و `resolveDeckLevel` و رد صریح مختصات نامعتبر/خارج از مپ)، افزودن `throw_callout`، `detonate_callout`، `thrower_side` (`'T' | 'CT' | null`) و `utility_impact_tier` (`null`-safe) و تغییر برچسب مختصات خام به `world_start_position` و `world_end_position` (حذف فیلدهای خام بدون پیشوند).
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` (`144` فایل JS ✅) · آزمون تابعی `queryRawArchiveSection(..., { view: 'utility_throws' })` روی `Anubis` (`205` پرتاب)، `Nuke` (`179` پرتاب با تشخیص هر دو طبقهٔ `upper`/`lower`)، `Mirage` (`v4_mechanics_replay_reference`) و سناریوهای لبهٔ `NaN`/خارج از مپ/`null` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.1` (تبدیل `world → radar [0..1024]` و `inventory` در `view === 'snapshots'`):**
  - در [`server/services/demo-insights/queries.js`](./server/services/demo-insights/queries.js)، خروجی `view === 'snapshots'` به فضای `coordinate_space: 'radar_1024'` ارتقا یافت: افزودن `radar_x`، `radar_y` (`[0..1024]`)، `level` (`'upper' | 'lower' | null` از `resolveDeckLevel`)، `callout` (از `resolveAreaCalloutDetailed`)، برچسب‌گذاری صریح `world_x/world_y/world_z` بدون فیلدهای خام `x/y/z`، و افزودن `inventory` کاملاً `null`-safe (تشخیص دادهٔ فریم `snapshot` یا fallback تیک نزدیک مرگ `<= 0.5s` با `source: 'kill_snapshot'`، و حفظ `null` در نبود شواهد).
  - **تست‌های پاس‌شده پیش از ثبت:** `npm run build` (`144` فایل JS ✅) · آزمون تابعی `queryRawArchiveSection(..., { view: 'snapshots' })` روی `Mirage`/`Nuke`/`Anubis` ✅ · `node demo-extractor/tests/smoke_contract_test.mjs --strict` (`254 / 254` ✅).
- **۳۱ دسامبر ۲۰۲۶ — افتتاح و ریزدانهٔ نقشهٔ راه `MatchMind CS2 v8.0` (فقط مستندات):**
  - ۵ سند مشخصات مکمل در [`docs/V8_PHASE1_SCENE_AND_COORDS_SPEC.md`](./docs/V8_PHASE1_SCENE_AND_COORDS_SPEC.md) تا [`docs/V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md`](./docs/V8_PHASE5_UX_HANDOFF_AND_AUDIT_SPEC.md) تدوین و با بازبینی اتمی‌سازی از `36` اقدام به **`47` اقدام کوچک و مستقل** خرد شدند تا هر اقدام در یک چرخهٔ تمیز، قابل‌اجرا و قابل‌تست توسط هوش مصنوعی انجام شود.
  - قانون اجباری **`Test-Before-Log`** (ممنوعیت ثبت تیک `[x]` یا لاگ پیش از اجرای واقعی و پاس‌شدن تست‌ها) در `/STATUS.md` و تمام ۵ سند مشخصات قفل شد.
  - هیچ تغییری در کد اپلیکیشن، `sw.js` یا تست‌ها اعمال نشده است؛ وضعیت آماده برای شروع اقدام **`1.1.1`**.

---

## ۶. آرشیو نقشه‌های راه تکمیل‌شده

| نسخه | وضعیت | سند آرشیو | اسناد مشخصات مکمل |
| :---: | :---: | :--- | :--- |
| **`v7.1`** | **`۱۱ / ۱۱ ✅`** | [`docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md) | `demo-extractor/data/nav_grids/*.json` (`9` مپ، `55,618 B`) · `nav_all_maps_test.mjs` · `tactical_nav_test.mjs` |
| **`v7.0`** | **`۴۲ / ۴۲ ✅`** | [`docs/archive/STATUS_V7.md`](./docs/archive/STATUS_V7.md) | `docs/archive/V7_PHASE1..5_*_SPEC.md` (مرجع Golden Set: [`docs/AUDIT_NUKE_ANUBIS.md`](./docs/AUDIT_NUKE_ANUBIS.md)) |
| **`v6.0`** | **`۷۲ / ۷۲ ✅`** | [`docs/archive/STATUS_V6.md`](./docs/archive/STATUS_V6.md) | `docs/archive/V6_PHASE1..6_*_SPEC.md` |
| **`v5.0`** | **`۵۹ / ۵۹ ✅`** | [`docs/archive/STATUS_V5.md`](./docs/archive/STATUS_V5.md) | `docs/archive/V5_*_SPEC.md` |
| **`v4.0`** | **`۵۶ / ۵۶ ✅`** | [`docs/archive/STATUS_V4.md`](./docs/archive/STATUS_V4.md) | `docs/archive/V4_*_SPEC.md` |

> **مرجع شروع سریع:** [`/AGENTS.md`](./AGENTS.md) · [`/docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md) · [`/docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
