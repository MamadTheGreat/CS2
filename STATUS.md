# ردیاب وضعیت پروژهٔ **`MatchMind CS2`** (`STATUS.md`)

> **وضعیت فعلی پروژه:** 🟡 **زیرسند فعال: `v8.2` (`۱۶ / ۲۱ ✅`) — در حال اجرا (فاز ۱ تا ۳ ✅ · فاز ۴ در حال اجرا · اقدام بعدی: `8.2.17`)** · زیرسند `v8.1` (`۱۶ / ۱۶ ✅`) و نقشهٔ راه `v8.0` (`۴۷ / ۴۷ ✅`) در [`docs/archive/`](./docs/archive/) بایگانی شده‌اند.  
> **زیرسند فعال و اسناد مکمل `v8.2`:** [`docs/V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md`](./docs/V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md) · [`docs/V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md`](./docs/V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md) · [`docs/V8_2_GOLDEN_E2E_NUKE_R6.md`](./docs/V8_2_GOLDEN_E2E_NUKE_R6.md)  
> **زیرسندهای تکمیل‌شدهٔ اخیر:** [`docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md`](./docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md) (**`۱۶ / ۱۶ ✅`**) · [`docs/archive/V8_1_GOLDEN_CASE_NUKE_R6.md`](./docs/archive/V8_1_GOLDEN_CASE_NUKE_R6.md)  
> **سرویس‌ورکر فعال:** **`cs2-lobby-pwa-v215`** ([`public/sw.js`](./public/sw.js))  
> **مستر پرامپت مربی و نسخهٔ تحلیل‌گر:** `MASTER_PROMPT_VERSION = '8.2.0'` · `DIRECT_SCENE_COACH_VERSION = '1.0.0'` · `INSIGHTS_ANALYZER_VERSION = '7.0.0'` · `STRAT_SCHEMA_V2_VERSION = '2.0.0'` (`v2.1`) · `STRAT_COMPILER_VERSION = '1.5.0'` · `STRAT_HANDOFF_COMPILER_VERSION = '1.1.0'`

---

## ۱. خلاصهٔ آخرین دستاوردهای تکمیل‌شده (`v8.1 — ۱۶ / ۱۶ ✅` و `v8.0 — ۴۷ / ۴۷ ✅`)

### دستاوردهای زیرسند `v8.1` (`۱۶ / ۱۶ ✅` — یکپارچگی بازسازی صحنه، موجودی واقعی و اصلاح تخته تاکتیک)
1. **دادهٔ واقعی دمو و پل سبک `incident_frame` (فاز ۱ — `۳ / ۳ ✅`):**
   - نگهداری موجودی تمام بازیکنان زنده در تیک مرگ (`alive_inventories_at_death` و `support_teammate_ids` در `node_pipeline.mjs`)، استخراج برش سبک `incidentFrame` (`[tick-3s..tick+1s]`, `<= 16` بازیکن، `<= 64 KB`) از `replay.bin.gz` در مرورگر (`matches.js` + `input-guard.js`)، و افزودن پرچم‌های صداقت داده (`frame_source`, `inventory_scope`).
2. **بازسازی دقیق و فیلتر سخت `Before` (فاز ۲ — `۳ / ۳ ✅`):**
   - اولویت اول `incident_frame` و فیلتر `selectSceneInvolvedPlayers()` (فقط بازیکنان درگیر و هم‌طبقه بدون بازیکنان دورِ آن سوی مپ)، فیلتر زمانی/فضایی و طبقه‌ای سخت یوتیلیتی (ممنوعیت مطلق دامپ کل راند وقتی `anchorTick === null`، حذف فلش/HE منقضی‌شده و جداسازی طبقات `upper/lower`) و الصاق اجباری `side`, `actor_id`, `display_name`, `role_tag`, `level`, `inventory`.
3. **کامپایلر واحد `After`، قید موجودی و قفل اعداد (فاز ۳ — `۴ / ۴ ✅`):**
   - یکپارچه‌سازی `enrichCompiledSuggestedScene` درون `strat-compiler.js` (مدل Delta روی `Before`)، گارد سخت **`Strict Actual-Inventory-Only`** بدون `template_requires_buy` در صحنهٔ پایه‌گذاری‌شده، `hold_angle` تهدیدمحور + مسیر اجباری `A*`، قفل سروری نام بازیکن/کال‌آوت/فیزیک (`225/250 u/s`) در مراحل اجرا، حذف `beforeElements` آزاد LLM و ارتقای مستر پرامپت به **`8.1.0`**.
4. **یکپارچگی کلاینت، UI تمام‌صفحه `RTL/LTR` و آیکون‌های تخصصی (فاز ۴ — `۳ / ۳ ✅`):**
   - مرجع واحد قرارداد سرور در `coach-actions.js` و حذف fallback خطرناک تیم در `strat-board.js` (`MISSING_TOKEN_SIDE`)، حذف دکمهٔ تکراری لبه، نوار غیرمتداخل `.sb-fs-stage-hud` در `fa/RTL` و `en/LTR` و بج رنگی/لینک دوطرفهٔ بازیگر در مراحل اجرا، و بازطراحی ۱۲ آیکون تخصصی `SVG` نوار ابزار.
5. **رگرسیون طلایی `Nuke R6`، گیت کامل و بایگانی (فاز ۵ — `۳ / ۳ ✅`):**
   - ساخت تست یکپارچهٔ `v8_1_incident_scene_integrity_test.mjs` (`Nuke R6`, `Anubis`, `Mirage OT`) همراه قفل `Regression [186]` در `smoke_contract_test.mjs`، ارتقای سرویس‌ورکر به **`cs2-lobby-pwa-v215`** (`95` دارایی، پوشش ۱۰۰٪)، عبور کامل گیت و بایگانی اسناد `v8.1`.

### دستاوردهای مبنای `v8.0` (`۴۷ / ۴۷ ✅` — آرشیو در `docs/archive/STATUS_V8.md`)
- پایه‌گذاری مختصات رادار `radar_1024` (`[0..1024]`) و کاتالوگ `171` زون، اتصال `Nav-Grid + A*` (`tactical_nav.mjs`) با `occlusion_walls` و گارد دارایی، اسکیمای `strat.schema.v2` (`v2.1`) و کامپایلر `actions[]`، حلقهٔ `Self-Correction` مربی تصویری و انتقال بدون افت روی کارت چت، تخته تاکتیک و PNG.

---

## ۲. آخرین وضعیت گیت تأیید و سلامت پروژه

- **`npm run i18n:check`:** عبور کامل (`fa=3573 / en=3573` در `57` فضای نام · `541` ارجاع HTML · سرور `222/222` · `0` فارسی در `en`) ✅
- **`npm run build` و `npm run lint`:** عبور کامل (`149` فایل JS بدون خطای سینتکس + `eslint firestore.rules`) ✅
- **`smoke_contract_test.mjs --strict`:** **`255 / 255`** (شامل رگرسیون `[186]` برای `v8.1`) ✅
- **`security_redteam_test.mjs --strict`:** **`43 / 43`** (`0 FINDINGS` در `RT-1..RT-10`) ✅
- **بسته‌های تخصصی `v8.1`، `v8.0` و قوانین Firestore:**
  - `v8_1_incident_scene_integrity_test.mjs` (**`7/7`** ✅) · `v8_1_incident_frame_test.mjs` (**`7/7`** ✅)
  - `v8_scene_grounding_test.mjs` (**`12/12`** ✅) · `v8_spatial_validator_test.mjs` (**`13/13`** ✅) · `v8_strat_compiler_test.mjs` (**`13/13`** ✅)
  - `v8_handoff_wiring_test.mjs` (**`6/6`** ✅) · `strat_fullscreen_test.mjs` (**`6/6`** ✅) · `coach_strat_before_after_test.mjs` (**`8/8`** ✅)
  - `coach_master_prompt_test.mjs` (**`11/11`** ✅) · `coach_prompt_golden_test.mjs` (**`11/11`** ✅) · `v8_visual_coach_audit_test.mjs` (`9/9` هنگام حضور `fixtures/raw/`)
  - `strat_phase5_security_contract_test.mjs` (**`7/7`** ✅) · `strat_schema_v2_test.mjs` (**`7/7`** ✅) · `bun test firestore.rules.test.ts` (**`14/14`**, `257 expect()` ✅)
- **بسته‌های رگرسیون کالیبراسیون و پایپ‌لاین:**
  - `tactical_nav_test.mjs` (**`23/23`** ✅) · `nav_all_maps_test.mjs` (**`11/11`**, `45` مسیر، `55,618 B` ✅) · `v7_verdict_calibration_test.mjs` (**`11/11`** ✅)
  - `v5_schema_contract_test.mjs` (**`13/13`** ✅) · `win_prob_calibration_test.mjs` (**`8/8`** ✅) · `metrics_reconciliation_test.mjs` (**`7/7`** ✅)
  - `utility_model_c_test.mjs` (**`22/22`** ✅) · `critical_moments_test.mjs` (**`12/12`** ✅) · `calibration_audit_test.mjs` (`BASELINE_RECORDED` ✅)

---

## ۳. آرشیو نقشه‌های راه تکمیل‌شده

| نسخه | وضعیت | سند آرشیو | اسناد مشخصات مکمل |
| :---: | :---: | :--- | :--- |
| **`v8.1`** | **`۱۶ / ۱۶ ✅`** | [`docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md`](./docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md) | [`docs/archive/V8_1_GOLDEN_CASE_NUKE_R6.md`](./docs/archive/V8_1_GOLDEN_CASE_NUKE_R6.md) · `v8_1_incident_scene_integrity_test.mjs` · `v8_1_incident_frame_test.mjs` |
| **`v8.0`** | **`۴۷ / ۴۷ ✅`** | [`docs/archive/STATUS_V8.md`](./docs/archive/STATUS_V8.md) | [`docs/archive/V8_PHASE1..5_*_SPEC.md`](./docs/archive/) · [`v8_visual_coach_audit_test.mjs`](./demo-extractor/tests/v8_visual_coach_audit_test.mjs) |
| **`v7.1`** | **`۱۱ / ۱۱ ✅`** | [`docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md) | `demo-extractor/data/nav_grids/*.json` (`9` مپ، `55,618 B`) · `nav_all_maps_test.mjs` · `tactical_nav_test.mjs` |
| **`v7.0`** | **`۴۲ / ۴۲ ✅`** | [`docs/archive/STATUS_V7.md`](./docs/archive/STATUS_V7.md) | [`docs/archive/V7_PHASE1..5_*_SPEC.md`](./docs/archive/) (مرجع Golden Set: [`docs/AUDIT_NUKE_ANUBIS.md`](./docs/AUDIT_NUKE_ANUBIS.md)) |
| **`v6.0`** | **`۷۲ / ۷۲ ✅`** | [`docs/archive/STATUS_V6.md`](./docs/archive/STATUS_V6.md) | [`docs/archive/V6_PHASE1..6_*_SPEC.md`](./docs/archive/) |
| **`v5.0`** | **`۵۹ / ۵۹ ✅`** | [`docs/archive/STATUS_V5.md`](./docs/archive/STATUS_V5.md) | [`docs/archive/V5_*_SPEC.md`](./docs/archive/) |
| **`v4.0`** | **`۵۶ / ۵۶ ✅`** | [`docs/archive/STATUS_V4.md`](./docs/archive/STATUS_V4.md) | [`docs/archive/V4_*_SPEC.md`](./docs/archive/) |

> **مرجع شروع سریع:** [`/AGENTS.md`](./AGENTS.md) · [`/docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md) · [`/docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
