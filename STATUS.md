# ردیاب وضعیت پروژهٔ **`MatchMind CS2`** (`STATUS.md`)

> **وضعیت فعلی پروژه:** 🚧 **زیرسند `v8.1` در حال پیاده‌سازی (`۷ / ۱۶ ✅`)** — نقشهٔ راه **`MatchMind CS2 v8.0`** (**`۴۷ / ۴۷ ✅ — ۱۰۰٪`**) تکمیل و در [`docs/archive/STATUS_V8.md`](./docs/archive/STATUS_V8.md) بایگانی شده است.  
> **اقدام عملی بعدی:** ادامهٔ فاز ۳ زیرسند [`docs/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md`](./docs/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md) (اقدام **`8.1.8`** — گارد سخت **فقط موجودی واقعی** و مسدودکردن ترسیم یوتیلیتی فرضی `template_requires_buy` در `After`).  
> **سرویس‌ورکر فعال:** **`cs2-lobby-pwa-v214`** ([`public/sw.js`](./public/sw.js))  
> **مستر پرامپت مربی و نسخهٔ تحلیل‌گر:** `MASTER_PROMPT_VERSION = '8.0.0'` (هدف `v8.1`: `'8.1.0'`) · `INSIGHTS_ANALYZER_VERSION = '7.0.0'` · `STRAT_SCHEMA_V2_VERSION = '2.0.0'` (`v2.1`)

---

## ۱. خلاصهٔ آخرین دستاوردهای تکمیل‌شده (`v8.0 — ۴۷ / ۴۷ ✅`)

1. **پایه‌گذاری صحنهٔ واقعی و تبدیل مختصات سمت سرور (فاز ۱ — `۱۱ / ۱۱ ✅`):**
   - مختصات `radar_1024` (`[0..1024]`) بدون هیچ مختصات خام در `queries.js`، پیوست `inventory` بدون توهم (`null`)، تفکیک سخت طبقات `upper/lower` در مپ‌های چندطبقه، کاتالوگ ۱۷۱ کال‌آوت در ۹ مپ (`callout-catalog.js`)، و گارد عددی بدون `clampCoord` در `registry.js`.
2. **اعتبارسنج فضایی `Nav-Grid`، مسیریابی `A*` و گارد دارایی (فاز ۲ — `۷ / ۷ ✅`):**
   - اتصال کامل `tactical_nav.mjs` در `spatial-validator.js`، اسنپ هوشمند نقاط نزدیک دیوار با ثبت `snappedItems[]`، مسیریابی `A*` + هموارسازی `RDP` ضدبرش گوشه، پورتال‌های `de_nuke/train/vertigo`، خط دید ضددیوار (`occlusion_walls`) و جلوگیری قطعی از تجویز بی‌صدای نارنجک ناموجود.
3. **اسکیمای `v2.1`، ابزار معنایی و کامپایلر قطعی تخته تاکتیک (فاز ۳ — `۱۰ / ۱۰ ✅`):**
   - تکامل `strat.schema.v2.json` با `coaching_summary`، `grounding_report` و فرادادهٔ گام‌به‌گام (`step_order 1..10`، `reason`، `callout_anchor`)، بازطراحی `draw_strat_diagram` بر پایهٔ `actions[]` بدون مختصات خام، و کامپایلر قطعی `strat-compiler.js` همراه `ownership-guard.js`.
4. **پایپ‌لاین مربی هوشمند، خوداصلاحی و مستر پرامپت `v8.0.0` (فاز ۴ — `۸ / ۸ ✅`):**
   - تشخیص `wantsVisualCoaching`، افزایش پویای سقف ابزارها به ۴ گام و `thinking_level: 'low'` در حالت تصویری، حلقهٔ `Self-Correction` یک‌باره روی خطاهای فضایی/دارایی، مستر پرامپت `v8.0.0` و تزریق فشردهٔ `callout_catalog` بدون نشت کلاب ۵v۵.
5. **رابط کاربری توضیحی، انتقال بدون افت و ممیزی زنده (فاز ۵ — `۱۱ / ۱۱ ✅`):**
   - کارت توضیحی سه‌بخشی روی چت (`coach-actions.js`)، رندر نشان‌های `①..⑩` روی SVG و Canvas 2D همراه فوتر دوزبانهٔ PNG، انتقال بدون افت `v2.1` به تخته تاکتیک با پنل گام‌های `①..⑩` و هایلایت دوطرفه، بنر `grounding_report` و ذخیرهٔ کامل در Drive (`strats.json`)، و ممیزی زنده روی دموهای واقعی `Anubis`، `Nuke`، `Inferno`، `Dust2` و `Mirage`.

---

## ۲. آخرین وضعیت گیت تأیید و سلامت پروژه

- **`npm run i18n:check`:** عبور کامل (`fa=3555 / en=3555` در `57` فضای نام · `541` ارجاع HTML · سرور `217/217` · `0` فارسی در `en`) ✅
- **`npm run build` و `npm run lint`:** عبور کامل (`148` فایل JS بدون خطای سینتکس + `eslint firestore.rules`) ✅
- **`smoke_contract_test.mjs --strict`:** **`254 / 254`** ✅
- **`security_redteam_test.mjs --strict`:** **`43 / 43`** (`0 FINDINGS` در `RT-1..RT-10`) ✅
- **بسته‌های تخصصی `v8.0` و قوانین Firestore:**
  - `v8_scene_grounding_test.mjs` (**`8/8`** ✅) · `v8_spatial_validator_test.mjs` (**`11/11`** ✅) · `v8_strat_compiler_test.mjs` (**`9/9`** ✅)
  - `v8_visual_coach_audit_test.mjs` (**`9/9`** روی دموهای واقعی ✅) · `coach_prompt_golden_test.mjs` (**`11/11`** ✅)
  - `strat_phase5_security_contract_test.mjs` (**`7/7`** ✅) · `strat_schema_v2_test.mjs` (**`7/7`** ✅) · `bun test firestore.rules.test.ts` (**`14/14`**, `257 expect()` ✅)
- **بسته‌های رگرسیون کالیبراسیون و پایپ‌لاین:**
  - `tactical_nav_test.mjs` (**`23/23`** ✅) · `nav_all_maps_test.mjs` (**`11/11`**, `45` مسیر، `55,618 B` ✅) · `v7_verdict_calibration_test.mjs` (**`11/11`** ✅)
  - `v5_schema_contract_test.mjs` (**`13/13`** ✅) · `win_prob_calibration_test.mjs` (**`8/8`** ✅) · `metrics_reconciliation_test.mjs` (**`7/7`** ✅)
  - `utility_model_c_test.mjs` (**`22/22`** ✅) · `critical_moments_test.mjs` (**`12/12`** ✅) · `calibration_audit_test.mjs` (`BASELINE_RECORDED` ✅)

---

## ۳. آرشیو نقشه‌های راه تکمیل‌شده

| نسخه | وضعیت | سند آرشیو | اسناد مشخصات مکمل |
| :---: | :---: | :--- | :--- |
| **`v8.0`** | **`۴۷ / ۴۷ ✅`** | [`docs/archive/STATUS_V8.md`](./docs/archive/STATUS_V8.md) | [`docs/archive/V8_PHASE1..5_*_SPEC.md`](./docs/archive/) · [`v8_visual_coach_audit_test.mjs`](./demo-extractor/tests/v8_visual_coach_audit_test.mjs) |
| **`v7.1`** | **`۱۱ / ۱۱ ✅`** | [`docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md) | `demo-extractor/data/nav_grids/*.json` (`9` مپ، `55,618 B`) · `nav_all_maps_test.mjs` · `tactical_nav_test.mjs` |
| **`v7.0`** | **`۴۲ / ۴۲ ✅`** | [`docs/archive/STATUS_V7.md`](./docs/archive/STATUS_V7.md) | [`docs/archive/V7_PHASE1..5_*_SPEC.md`](./docs/archive/) (مرجع Golden Set: [`docs/AUDIT_NUKE_ANUBIS.md`](./docs/AUDIT_NUKE_ANUBIS.md)) |
| **`v6.0`** | **`۷۲ / ۷۲ ✅`** | [`docs/archive/STATUS_V6.md`](./docs/archive/STATUS_V6.md) | [`docs/archive/V6_PHASE1..6_*_SPEC.md`](./docs/archive/) |
| **`v5.0`** | **`۵۹ / ۵۹ ✅`** | [`docs/archive/STATUS_V5.md`](./docs/archive/STATUS_V5.md) | [`docs/archive/V5_*_SPEC.md`](./docs/archive/) |
| **`v4.0`** | **`۵۶ / ۵۶ ✅`** | [`docs/archive/STATUS_V4.md`](./docs/archive/STATUS_V4.md) | [`docs/archive/V4_*_SPEC.md`](./docs/archive/) |

> **مرجع شروع سریع:** [`/AGENTS.md`](./AGENTS.md) · [`/docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md) · [`/docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
