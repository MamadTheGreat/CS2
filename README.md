# MatchMind CS2

**MatchMind CS2** is a bilingual (`fa` / `en`, `RTL` / `LTR`) **Counter-Strike 2** demo analytics and AI coaching platform with two strictly isolated spaces:

1. **Personal Demo Analytics:** Google Sign-In, lightweight user preferences & Next-Match Goals in **Cloud Firestore** (`/users/{uid}`), and personal `.dem`/`.dem.bz2` analysis archives stored in the user's own Google Drive **`CS2 Data`** folder (`drive.file`, RAM-only access token).
2. **5v5 Community Club Showcase:** Team maker, weighted map draft, BO3/BO5 veto, match history, medals, and leaderboard backed by admin-managed Google Sheets/Drive — strictly isolated from public users.

## Documentation

- **Full Documentation Index & Usage Rules:** [`docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md)
- **Active Roadmap & Progress Log (`v4.0`):** [`STATUS.md`](./STATUS.md)
- **V4.0 Technical Specifications:** [`docs/V4_ANALYTICS_AND_REPLAY_SPEC.md`](./docs/V4_ANALYTICS_AND_REPLAY_SPEC.md) · [`docs/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md`](./docs/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md)
- **Operational Guides:** [`docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./docs/guides/OAUTH_PRODUCTION_GUIDE.md) · [`docs/guides/I18N_CONTRIBUTING.md`](./docs/guides/I18N_CONTRIBUTING.md)
- **Architecture & Coding Standards:** [`docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
- **Public Legal Pages:** `/privacy` · `/about` · [`firestore.rules`](./firestore.rules)

## Quick Start

```bash
npm install
npm run dev       # Start Express server on http://localhost:3000
```

Configure environment variables via `.env.example` (never commit secrets or expose server keys to client files).

## Verify

```bash
npm run build                                        # Syntax check
npm run lint                                         # Syntax + Firestore rules lint
npm run i18n:check                                   # FA/EN parity check
node demo-extractor/tests/smoke_contract_test.mjs --strict
```

---

# MatchMind CS2 | آنالیز دمو و مربی هوشمند کانتر استرایک ۲

پلتفرم دوزبانه (`فارسی`/`انگلیسی` با پشتیبانی `RTL`/`LTR`) تحلیل تخصصی دموهای **CS2** با دو فضای کاملاً تفکیک‌شده:

1. **فضای تحلیل فردی:** ورود با گوگل، نگهداری تنظیمات و اهداف در **Cloud Firestore** (`/users/{uid}`) و ذخیرهٔ آرشیو دموها در پوشهٔ شخصی **`CS2 Data`** در Google Drive کاربر (توکن صرفاً در RAM).
2. **کلاب دوستانهٔ ۵v۵:** تیم‌ساز، درفت وزنی مپ، وتوی BO3/BO5، تاریخچه مسابقات، مدال‌ها و رنکینگ (کاملاً ایزوله از کاربران عمومی).

- **فهرست کامل مستندات و نحوهٔ استفاده:** [`docs/DOCS_INDEX.md`](./docs/DOCS_INDEX.md)
- **نقشهٔ راه و پیشرفت زنده (`v4.0`):** [`STATUS.md`](./STATUS.md)
- **مشخصات فنی `v4.0`:** [`docs/V4_ANALYTICS_AND_REPLAY_SPEC.md`](./docs/V4_ANALYTICS_AND_REPLAY_SPEC.md) · [`docs/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md`](./docs/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md)
- **نقشهٔ معماری و استاندارد کدنویسی:** [`docs/PROJECT_MAP.md`](./docs/PROJECT_MAP.md) · [`docs/CODING_CONVENTIONS.md`](./docs/CODING_CONVENTIONS.md)
- **راهنماهای فعال:** [`docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./docs/guides/OAUTH_PRODUCTION_GUIDE.md) · [`docs/guides/I18N_CONTRIBUTING.md`](./docs/guides/I18N_CONTRIBUTING.md)
