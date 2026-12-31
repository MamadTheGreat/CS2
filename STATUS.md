# ردیاب فعال توسعهٔ **`MatchMind CS2`** (`STATUS.md`)

> **وضعیت فعلی:** 🟡 زیرسند فعال **`MatchMind CS2 v7.1`** (**`۴ / ۱۱ ✅`** — پیش‌نیاز کامپایلر + `de_nuke` + `de_mirage` + `de_inferno` تکمیل‌شده در [`docs/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./docs/V7_1_SPATIAL_NAV_GRID_SPEC.md)) · نقشهٔ راه پایهٔ **`v7.0`** (**`۴۲ / ۴۲ ✅ — ۱۰۰٪`**) در [`docs/archive/STATUS_V7.md`](./docs/archive/STATUS_V7.md) بایگانی شده است.  
> **سرویس‌ورکر فعال:** **`cs2-lobby-pwa-v209`**  
> **اقدام عملی بعدی:** **`7.1.3 — de_dust2`** (۷ دیوار fill درهای Mid/B، پرش یک‌طرفه Short→CT و Tunnels) و سپس بقیهٔ مپ‌های فاز ۱ و ۲ طبق [`docs/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./docs/V7_1_SPATIAL_NAV_GRID_SPEC.md).

---

## وضعیت فنی مبنای فعلی (`v7.0` + `v7.1` گام `۴/۱۱`)

| گیت / شاخص | نتیجهٔ تأییدشده |
| :--- | :--- |
| **`npm run i18n:check`** | ✅ PASSED (`fa=3500, en=3500` در `57` namespace · `HTML t() refs=534` · سرور `fa=214, en=214`) |
| **`npm run build` / `npm run lint`** | ✅ PASSED (`144` فایل JS + `eslint firestore.rules`) |
| **`smoke_contract_test.mjs --strict`** | ✅ **`253 / 253`** (شامل رگرسیون `[183]` نسخه‌بندی کش و رگرسیون `[184]` کالیبراسیون واقعی `Anubis` و `Nuke`) |
| **`security_redteam_test.mjs --strict`** | ✅ **`43 / 43`** (`0` یافته در `RT-1..RT-10`) |
| **`tactical_nav_test.mjs`** | ✅ **`9 / 9`** (`de_nuke` ۲طبقه + `de_mirage` ۱طبقه + `de_inferno` ۱طبقه، دیوارهای جامد، سقوط یک‌طرفه بالکن و ادغام `tactical_behavior.mjs`) |
| **`v7_verdict_calibration_test.mjs`** | ✅ **`11 / 11`** (`Anubis: 6/6`, `Nuke: 5/5`) |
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
| **`v7.0`** | **`۴۲ / ۴۲ ✅`** | [`docs/archive/STATUS_V7.md`](./docs/archive/STATUS_V7.md) | `docs/archive/V7_PHASE1..5_*_SPEC.md` (مرجع Golden Set: [`docs/AUDIT_NUKE_ANUBIS.md`](./docs/AUDIT_NUKE_ANUBIS.md)) |
| **`v6.0`** | **`۷۲ / ۷۲ ✅`** | [`docs/archive/STATUS_V6.md`](./docs/archive/STATUS_V6.md) | `docs/archive/V6_PHASE1..6_*_SPEC.md` |
| **`v5.0`** | **`۵۹ / ۵۹ ✅`** | [`docs/archive/STATUS_V5.md`](./docs/archive/STATUS_V5.md) | `docs/archive/V5_*_SPEC.md` |
| **`v4.0`** | **`۵۶ / ۵۶ ✅`** | [`docs/archive/STATUS_V4.md`](./docs/archive/STATUS_V4.md) | `docs/archive/V4_*_SPEC.md` |

> **مرجع شروع سریع:** [`/AGENTS.md`](./AGENTS.md) · [`/docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md) · [`/docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
