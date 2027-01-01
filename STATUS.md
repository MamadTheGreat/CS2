# ردیاب وضعیت پروژهٔ **`MatchMind CS2`** (`STATUS.md`)

> **وضعیت فعلی پروژه:** 🟢 **تمامی نقشه‌های راه تا `v8.2` (`۲۱ / ۲۱ ✅`) تکمیل و بایگانی شده‌اند** — این فایل برای تعریف مرحلهٔ بعدی توسعه تمیز نگه داشته شده است.  
> **زیرسندهای تکمیل‌شدهٔ اخیر (`docs/archive/`):** [`V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md`](./docs/archive/V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md) (**`۲۱ / ۲۱ ✅`**) · [`V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md`](./docs/archive/V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md) · [`V8_2_GOLDEN_E2E_NUKE_R6.md`](./docs/archive/V8_2_GOLDEN_E2E_NUKE_R6.md) · [`V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md`](./docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md) (**`۱۶ / ۱۶ ✅`**)  
> **سرویس‌ورکر فعال:** **`cs2-lobby-pwa-v216`** ([`public/sw.js`](./public/sw.js) — `95` دارایی)  
> **مستر پرامپت مربی و نسخه‌های فعال:** `COACH_MASTER_PROMPT_VERSION = '8.2.0'` · `DIRECT_SCENE_COACH_VERSION = '1.0.0'` · `INSIGHTS_ANALYZER_VERSION = '7.0.0'` · `STRAT_SCHEMA_V2_VERSION = '2.0.0'` (`v2.1`) · `STRAT_COMPILER_VERSION = '1.5.0'` · `STRAT_HANDOFF_COMPILER_VERSION = '1.1.0'`

---

## ۱. خلاصهٔ آخرین دستاوردهای تکمیل‌شده (`v8.2 — ۲۱ / ۲۱ ✅`، `v8.1 — ۱۶ / ۱۶ ✅` و `v8.0 — ۴۷ / ۴۷ ✅`)

### دستاوردهای زیرسند `v8.2` (`۲۱ / ۲۱ ✅` — صحنهٔ واقعی فریز‌شده، هویت واقعی بازیکنان و اصلاح حداقل‌تغییر)
1. **پنجرهٔ تطبیقی، هیدراتاسیون اجباری و پاک‌سازی `Before` (فاز ۱ — `۵ / ۵ ✅`):**
   - پیاده‌سازی `resolveAdaptiveIncidentWindow` + نمونه‌برداری کلیدفریم‌محور (`incident_frame_v2`, `<= 12s`, `<= 64 KB`) در `matches-data.js` و `input-guard.js`؛ دروازهٔ اجباری هیدراتاسیون `replay.bin.gz` در `matches.js` (رد `422 REPLAY_FRAMES_REQUIRED` بدون صحنهٔ ۱نفرهٔ جعلی)، اصلاح نگاشت `radar_position` / `target_radar_position` / `support_teammate_ids` (حذف کامل `attacker_radar_position`)، و جایگزینی پنجرهٔ کور `18s` با فیلتر واقعی `end_tick` + شعاع `28m` + طبقه در `matches-data.js`، `strat-board-state.js` و `radar-map.js`.
2. **قرارداد `Delta Patch` و ۴ قفل غیرقابل‌تغییر (فاز ۲ — `۴ / ۴ ✅`):**
   - ساخت `server/services/ai-tools/delta-patch-validator.js` (حریفان، موجودی واقعی، یوتیلیتی/بمب فعال، هندسه و مسیر `A*`)، افزودن `applyDeltaPatchToFrozenScene` در `strat-compiler.js` (`v1.5.0`) و حذف کامل جهت‌یابی کور مرکز نقشه (`x > 512`) از `strat-handoff-compiler.js` (`v1.1.0`).
3. **مستر پرامپت `v8.2.0` و تحلیل مستقیم هوشمند روی دکمهٔ تخته تاکتیک (فاز ۳ — `۴ / ۴ ✅`):**
   - ارتقای `coach-master-prompt.js` به `8.2.0`، افزودن ابزار `propose_tactical_delta` در `registry.js`، ساخت `server/services/ai-tools/direct-scene-coach.js` (`1.0.0` با `1x Self-Correction` و برگشت امن `Before` فریز‌شده در نبود AI/کلید/سهمیه)، و هم‌ترازی کامل `[data-mistake-strat]` و `[data-mistake-ask]` همراه حفظ `compiledBoardDoc` سروری در `coach-actions.js`.
4. **هویت واقعی در `SVG`، `Canvas 2D`، مراحل اجرا و `i18n` (فاز ۴ — `۴ / ۴ ✅`):**
   - نمایش نام واقعی (`display_name`)، نشان نقش (`victim`/`killer`/`trade_candidate`)، رنگ‌های متمایز `CT`/`T` و مخروط `FOV` واقعی در هر دو رندرر `SVG` و `Canvas 2D` (`PNG`) و نشان قفل در `After`، جایگزینی اسلات‌های `T1`/`CT1` در مراحل اجرا و راهنمای ۴ قفل غیرقابل‌تغییر، و تکمیل کلیدهای دوزبانه (`fa/en`: `3608/3608` کلاینت و `244/244` سرور با اتصال `tServer` در `direct-scene-coach.js`).
5. **تست واقعی End-to-End، گیت کامل و بایگانی (فاز ۵ — `۴ / ۴ ✅`):**
   - ساخت تست واقعی `v8_2_e2e_nuke_r6_test.mjs` (`9/9` از `slim deep` واقعی + `replay.bin.gz` + `Anubis`/`Mirage`)، افزودن `Regression [187]` در `smoke_contract_test.mjs` (`256/256`)، ارتقای سرویس‌ورکر به **`cs2-lobby-pwa-v216`**، عبور کامل گیت و بایگانی اسناد `v8.2` در `docs/archive/`.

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

- **`npm run i18n:check`:** عبور کامل (`fa=3608 / en=3608` در `57` فضای نام · `541` ارجاع HTML · سرور `244/244` · `0` فارسی در `en`) ✅
- **`npm run build` و `npm run lint`:** عبور کامل (`151` فایل JS بدون خطای سینتکس + `eslint firestore.rules`) ✅
- **`smoke_contract_test.mjs --strict`:** **`256 / 256`** (شامل رگرسیون `[186]` برای `v8.1` و `[187]` برای `v8.2`) ✅
- **`security_redteam_test.mjs --strict`:** **`43 / 43`** (`0 FINDINGS` در `RT-1..RT-10`) ✅
- **بسته‌های تخصصی `v8.2` (`۱۳` آزمون — تماماً ✅):**
  - `v8_2_e2e_nuke_r6_test.mjs` (**`9/9`** ✅) · `delta_patch_validator_test.mjs` (**`10/10`** ✅) · `v8_2_adaptive_window_test.mjs` (**`8/8`** ✅) · `v8_2_delta_compiler_test.mjs` (**`7/7`** ✅)
  - `v8_2_direct_scene_coach_test.mjs` (**`7/7`** ✅) · `v8_2_mistake_strat_wiring_test.mjs` (**`7/7`** ✅) · `v8_2_utility_filter_test.mjs` (**`6/6`** ✅)
  - `v8_2_replay_gate_test.mjs` (**`5/5`** ✅) · `v8_2_kill_mapping_test.mjs` (**`5/5`** ✅) · `v8_2_no_blind_fallback_test.mjs` (**`5/5`** ✅) · `v8_2_coach_ask_alignment_test.mjs` (**`5/5`** ✅) · `v8_2_steps_real_names_test.mjs` (**`5/5`** ✅) · `v8_2_svg_renderer_identity_test.mjs` (**`4/4`** ✅)
- **بسته‌های تخصصی `v8.1`، `v8.0` و قوانین Firestore:**
  - `v8_1_incident_scene_integrity_test.mjs` (**`7/7`** ✅) · `v8_1_incident_frame_test.mjs` (**`7/7`** ✅)
  - `v8_scene_grounding_test.mjs` (**`13/13`** ✅) · `v8_spatial_validator_test.mjs` (**`13/13`** ✅) · `v8_strat_compiler_test.mjs` (**`13/13`** ✅)
  - `v8_handoff_wiring_test.mjs` (**`4/4`** ✅) · `strat_fullscreen_test.mjs` (**`6/6`** ✅) · `strat_compare_mode_test.mjs` (**`4/4`** ✅) · `strat_ux_png_legend_test.mjs` (**`5/5`** ✅) · `coach_strat_before_after_test.mjs` (**`8/8`** ✅)
  - `coach_master_prompt_test.mjs` (**`11/11`** ✅) · `coach_prompt_golden_test.mjs` (**`11/11`** ✅) · `v8_visual_coach_audit_test.mjs` (`9/9` هنگام حضور `fixtures/raw/`)
  - `strat_phase5_security_contract_test.mjs` (**`7/7`** ✅) · `strat_schema_v2_test.mjs` (**`7/7`** ✅) · `bun test firestore.rules.test.ts` (**`14/14`**, `257 expect()` ✅)
- **بسته‌های رگرسیون کالیبراسیون و پایپ‌لاین:**
  - `tactical_nav_test.mjs` (**`23/23`** ✅) · `nav_all_maps_test.mjs` (**`11/11`**, `45` مسیر، `55,618 B` ✅) · `v7_verdict_calibration_test.mjs` (`SKIPPED` بدون دمو خام در `fixtures/raw/`؛ `11/11` هنگام حضور فایل‌ها)
  - `v5_schema_contract_test.mjs` (**`13/13`** ✅) · `win_prob_calibration_test.mjs` (**`8/8`** ✅) · `metrics_reconciliation_test.mjs` (**`7/7`** ✅)
  - `utility_model_c_test.mjs` (**`22/22`** ✅) · `critical_moments_test.mjs` (**`12/12`** ✅) · `calibration_audit_test.mjs` (`BASELINE_RECORDED` ✅)

---

## ۳. آرشیو نقشه‌های راه تکمیل‌شده

| نسخه | وضعیت | سند آرشیو | اسناد مشخصات مکمل |
| :---: | :---: | :--- | :--- |
| **`v8.2`** | **`۲۱ / ۲۱ ✅`** | [`docs/archive/V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md`](./docs/archive/V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md) | [`docs/archive/V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md`](./docs/archive/V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md) · [`docs/archive/V8_2_GOLDEN_E2E_NUKE_R6.md`](./docs/archive/V8_2_GOLDEN_E2E_NUKE_R6.md) · `v8_2_e2e_nuke_r6_test.mjs` |
| **`v8.1`** | **`۱۶ / ۱۶ ✅`** | [`docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md`](./docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md) | [`docs/archive/V8_1_GOLDEN_CASE_NUKE_R6.md`](./docs/archive/V8_1_GOLDEN_CASE_NUKE_R6.md) · `v8_1_incident_scene_integrity_test.mjs` · `v8_1_incident_frame_test.mjs` |
| **`v8.0`** | **`۴۷ / ۴۷ ✅`** | [`docs/archive/STATUS_V8.md`](./docs/archive/STATUS_V8.md) | [`docs/archive/V8_PHASE1..5_*_SPEC.md`](./docs/archive/) · [`v8_visual_coach_audit_test.mjs`](./demo-extractor/tests/v8_visual_coach_audit_test.mjs) |
| **`v7.1`** | **`۱۱ / ۱۱ ✅`** | [`docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md) | `demo-extractor/data/nav_grids/*.json` (`9` مپ، `55,618 B`) · `nav_all_maps_test.mjs` · `tactical_nav_test.mjs` |
| **`v7.0`** | **`۴۲ / ۴۲ ✅`** | [`docs/archive/STATUS_V7.md`](./docs/archive/STATUS_V7.md) | [`docs/archive/V7_PHASE1..5_*_SPEC.md`](./docs/archive/) (مرجع Golden Set: [`docs/AUDIT_NUKE_ANUBIS.md`](./docs/AUDIT_NUKE_ANUBIS.md)) |
| **`v6.0`** | **`۷۲ / ۷۲ ✅`** | [`docs/archive/STATUS_V6.md`](./docs/archive/STATUS_V6.md) | [`docs/archive/V6_PHASE1..6_*_SPEC.md`](./docs/archive/) |
| **`v5.0`** | **`۵۹ / ۵۹ ✅`** | [`docs/archive/STATUS_V5.md`](./docs/archive/STATUS_V5.md) | [`docs/archive/V5_*_SPEC.md`](./docs/archive/) |
| **`v4.0`** | **`۵۶ / ۵۶ ✅`** | [`docs/archive/STATUS_V4.md`](./docs/archive/STATUS_V4.md) | [`docs/archive/V4_*_SPEC.md`](./docs/archive/) |

> **مرجع شروع سریع:** [`/AGENTS.md`](./AGENTS.md) · [`/docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md) · [`/docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
