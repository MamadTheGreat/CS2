# MatchMind CS2

**MatchMind CS2** is a bilingual (`fa` / `en`, `RTL` / `LTR`) **Counter-Strike 2** demo analytics and AI coaching platform with two strictly isolated spaces:

1. **Personal Demo Analytics (`solo_pro`):** Google Sign-In, lightweight user preferences, practice to-dos, goals, and encrypted vaults (`/users/{uid}`) in **Cloud Firestore**, plus personal `.dem`/`.dem.bz2` analysis archives & `strat.schema.v2` boards stored in the user's own Google Drive **`CS2 Data`** folder (`drive.file`, RAM-only access token). Powered by `win_prob_table v6.0`, **Model C** hybrid utility scoring, `critical_moments` 2D auto-pause replay, and a unified **`Coach Master Prompt`** with `CoachSceneContext` visual actions.
2. **5v5 Community Club Showcase:** Team maker, weighted map draft, BO3/BO5 veto, 5-role Club Strat Board (`v2` + recurring team pattern insights), match history, medals, and leaderboard backed by admin-managed Google Sheets/Drive — protected by policy-based **`route-policy`** (`allowPublicUser: false`) and strictly isolated from public users.

## Architecture & Key Capabilities (`v6.0`)

- **Security-by-Default (`route-policy` & `input-guard`):** Explicit policy enforcement (`public_read`, `solo_owner`, `club_member`, `club_admin`) on all Express routes, anti-prototype-pollution input guards, redacted structured errors, and full `43/43` Red-Team (`RT-1..RT-10`) & `14/14` Firestore rules verification.
- **Tactical Intelligence & Model C Utility:** Calibrated spatial geometry across 9 CS2 maps (`de_*`), `5–8s` behavioral windows (`enemy_halted`, `enemy_retreated`, `enemy_rerouted`), conditional **`Model C`** utility grading (`null`-safe `neutral_insufficient` when evidence is absent), and zero-token precomputed `critical_moments`.
- **Unified AI Coach & 2D Replay Integration:** Single runtime `coach-master-prompt.js` fed by `CoachSceneContext` and `Tactical Fact Sheet`, `<<UNTRUSTED_DATA>>` injection fences, optional auto-pause on `critical_moments`, and live `jump_to_replay` / `open_strat_board_draft` / `create_practice_todo` action cards.
- **Strat Board `v2` (`Solo → Club`):** 5 layered vectors (`actual`, `suggested`, `utility`, `sightlines`, `timing`), `Before/After/Overlay` compare mode, FOV hold cones, timed `0s/+3s/+6s` utility vectors, `Auto-Seeding` from 2D replay moments, and PWA offline caching (**`cs2-lobby-pwa-v178`**).

## Documentation

- **Full Documentation Index & Usage Rules:** [`docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md)
- **Active Roadmap & Progress Log:** [`STATUS.md`](./STATUS.md) (archived: [`v6.0`](./docs/archive/STATUS_V6.md), [`v5.0`](./docs/archive/STATUS_V5.md), [`v4.0`](./docs/archive/STATUS_V4.md))
- **Operational Guides:** [`docs/guides/SELF_HOSTING_GUIDE.md`](./docs/guides/SELF_HOSTING_GUIDE.md) · [`docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./docs/guides/OAUTH_PRODUCTION_GUIDE.md) · [`docs/guides/I18N_CONTRIBUTING.md`](./docs/guides/I18N_CONTRIBUTING.md)
- **Architecture & Coding Standards:** [`docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
- **Public Legal Pages:** `/privacy` · `/about` · [`firestore.rules`](./firestore.rules)

## Quick Start

```bash
npm install
npm run dev       # Start Express server on http://localhost:3000
```

Configure environment variables via `.env.example` (never commit secrets or expose server keys to client files).

## Verify (`v6.0` Gate — 42 `.mjs` Suites + Firestore Audit)

```bash
npm run i18n:check                                              # FA/EN parity (3362 client / 208 server keys)
npm run build                                                   # Syntax check (141 JS files)
npm run lint                                                    # Syntax + eslint firestore.rules
node demo-extractor/tests/smoke_contract_test.mjs --strict      # Contract suite (250 checks)
node demo-extractor/tests/security_redteam_test.mjs --strict    # Red-Team audit (43/43, RT-1..RT-10)
node demo-extractor/tests/v5_schema_contract_test.mjs           # Schema contract (11 checks)
node demo-extractor/tests/calibration_audit_test.mjs            # TTD calibration audit
node demo-extractor/tests/win_prob_calibration_test.mjs         # Win-probability v6.0 calibration
node demo-extractor/tests/metrics_reconciliation_test.mjs       # Cross-surface metrics reconciliation
node demo-extractor/tests/utility_model_c_test.mjs              # Utility Model C suite
node demo-extractor/tests/coach_prompt_golden_test.mjs          # Coach Master Prompt golden suite
bun test firestore.rules.test.ts                                # Firestore rules & tenant isolation (14 tests)
```

---

# MatchMind CS2 | آنالیز دمو و مربی هوشمند کانتر استرایک ۲

پلتفرم دوزبانه (`فارسی`/`انگلیسی` با پشتیبانی `RTL`/`LTR`) تحلیل تخصصی دموهای **CS2** با دو فضای کاملاً تفکیک‌شده:

1. **فضای تحلیل فردی (`solo_pro`):** ورود با گوگل، نگهداری تنظیمات، تمرین‌ها و اهداف در **Cloud Firestore** (`/users/{uid}`) و ذخیرهٔ آرشیو دموها و طرح‌های `strat.schema.v2` در پوشهٔ شخصی **`CS2 Data`** در Google Drive کاربر (توکن صرفاً در RAM) — مجهز به موتور احتمال برد `v6.0`، مدل ترکیبی ارزیابی یوتیلیتی **`Model C`**، مکث خودکار اختیاری روی `critical_moments` در بازپخش ۲بعدی، مستر پرامپت واحد مربی و `CoachSceneContext`.
2. **کلاب دوستانهٔ ۵v۵:** تیم‌ساز، درفت وزنی مپ، وتوی BO3/BO5، تخته تاکتیک ۵نقشهٔ کلاب همراه الگوهای تاریخچه، تاریخچه مسابقات، مدال‌ها و رنکینگ — محافظت‌شده با گارد سیاست‌محور **`route-policy`** و کاملاً ایزوله از کاربران عمومی (`SW: cs2-lobby-pwa-v178`).

- **فهرست کامل مستندات و نحوهٔ استفاده:** [`docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md)
- **نقشهٔ راه و پیشرفت زنده:** [`STATUS.md`](./STATUS.md) (بایگانی: [`v6.0`](./docs/archive/STATUS_V6.md) · [`v5.0`](./docs/archive/STATUS_V5.md) · [`v4.0`](./docs/archive/STATUS_V4.md))
- **نقشهٔ معماری و استاندارد کدنویسی:** [`docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
- **راهنماهای فعال:** [`docs/guides/SELF_HOSTING_GUIDE.md`](./docs/guides/SELF_HOSTING_GUIDE.md) · [`docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./docs/guides/OAUTH_PRODUCTION_GUIDE.md) · [`docs/guides/I18N_CONTRIBUTING.md`](./docs/guides/I18N_CONTRIBUTING.md)
