# ردیاب فعال توسعهٔ **`MatchMind CS2`** (`STATUS.md`)

> **وضعیت فعلی:** 🟢 زیرسند **`MatchMind CS2 v7.1`** (**`۱۱ / ۱۱ ✅ — ۱۰۰٪`** — تمام **۹ مپ CS2** کالیبره و در [`docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md) بایگانی شد) · نقشهٔ راه پایهٔ **`v7.0`** (**`۴۲ / ۴۲ ✅ — ۱۰۰٪`**) در [`docs/archive/STATUS_V7.md`](./docs/archive/STATUS_V7.md) بایگانی شده است.
> **سرویس‌ورکر فعال:** **`cs2-lobby-pwa-v209`**
> **اقدام عملی بعدی:** تعیین مرحلهٔ بعدی نقشهٔ راه (تمام فازهای `v4.0`، `v5.0`، `v6.0`، `v7.0` و `v7.1` بسته شده‌اند).

---

## وضعیت فنی مبنای فعلی (`v7.0` + `v7.1` تکمیل‌شده)

| گیت / شاخص | نتیجهٔ تأییدشده |
| :--- | :--- |
| **`npm run i18n:check`** | ✅ PASSED (`fa=3500, en=3500` در `57` namespace · `HTML t() refs=534` · سرور `fa=214, en=214`) |
| **`npm run build` / `npm run lint`** | ✅ PASSED (`144` فایل JS + `eslint firestore.rules`) |
| **`smoke_contract_test.mjs --strict`** | ✅ **`254 / 254`** (شامل رگرسیون `[183]` نسخه‌بندی کش، `[184]` کالیبراسیون زندهٔ `Anubis`/`Nuke` و `[185]` تست سراسری ۹ مپ `nav_all_maps_test.mjs`) |
| **`security_redteam_test.mjs --strict`** | ✅ **`43 / 43`** (`0` یافته در `RT-1..RT-10`) |
| **`tactical_nav_test.mjs`** | ✅ **`21 / 21`** (تمام **۹ مپ CS2**: ۵ مپ SVG + `de_nuke`/`de_overpass`/`de_train`/`de_vertigo` با `pixelMaskFn` و ادغام `tactical_behavior.mjs`) |
| **`nav_all_maps_test.mjs`** | ✅ **`11 / 11`** (`45` ادعای مسیر قطعی در هر ۹ مپ، حجم کل **`55,618 B`**، تک‌مؤلفه‌ای و `null`-safe در طبقات فاقد `z`) |
| **`v7_verdict_calibration_test.mjs`** | ✅ **`11 / 11`** (اجرای زنده روی دموهای خام: `Anubis: 6/6`, `Nuke: 5/5` — `0` نقض `path_blocked_support` در `MISSED_TRADE_OPPORTUNITY`) |
| **`v5_schema_contract_test.mjs`** | ✅ **`13 / 13`** (`overview $defs=62`, `deep $defs=50`) |
| **`utility_model_c_test.mjs`** | ✅ **`22 / 22`** (`Model C v2.0.0`) |
| **`win_prob_calibration_test.mjs`** | ✅ **`8 / 8`** |
| **`metrics_reconciliation_test.mjs`** | ✅ **`7 / 7`** |
| **`coach_prompt_golden_test.mjs`** | ✅ **`9 / 9`** (`Coach Master Prompt v7.0.0`) |
| **`strat_phase5_security_contract_test.mjs`** | ✅ **`6 / 6`** |
| **`critical_moments_test.mjs`** | ✅ **`12 / 12`** |
| **`bun test firestore.rules.test.ts`** | ✅ **`14 / 14`** (**`257 expect()`**) |

---

## آرشیو نقشه‌های راه تکمیل‌شده

| نسخه | وضعیت | سند آرشیو | اسناد مشخصات مکمل |
| :---: | :---: | :--- | :--- |
| **`v7.1`** | **`۱۱ / ۱۱ ✅`** | [`docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md) | `demo-extractor/data/nav_grids/*.json` (`9` مپ، `55,618 B`) · `nav_all_maps_test.mjs` · `tactical_nav_test.mjs` |
| **`v7.0`** | **`۴۲ / ۴۲ ✅`** | [`docs/archive/STATUS_V7.md`](./docs/archive/STATUS_V7.md) | `docs/archive/V7_PHASE1..5_*_SPEC.md` (مرجع Golden Set: [`docs/AUDIT_NUKE_ANUBIS.md`](./docs/AUDIT_NUKE_ANUBIS.md)) |
| **`v6.0`** | **`۷۲ / ۷۲ ✅`** | [`docs/archive/STATUS_V6.md`](./docs/archive/STATUS_V6.md) | `docs/archive/V6_PHASE1..6_*_SPEC.md` |
| **`v5.0`** | **`۵۹ / ۵۹ ✅`** | [`docs/archive/STATUS_V5.md`](./docs/archive/STATUS_V5.md) | `docs/archive/V5_*_SPEC.md` |
| **`v4.0`** | **`۵۶ / ۵۶ ✅`** | [`docs/archive/STATUS_V4.md`](./docs/archive/STATUS_V4.md) | `docs/archive/V4_*_SPEC.md` |

> **مرجع شروع سریع:** [`/AGENTS.md`](./AGENTS.md) · [`/docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md) · [`/docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
