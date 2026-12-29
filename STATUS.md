# نقشهٔ راه جامع توسعهٔ نسل ششم **`MatchMind CS2`** (`v6.0`)

> **تاریخ تدوین:** ۲۸ دسامبر ۲۰۲۶  
> **پایهٔ معماری:** نسخهٔ تکمیل‌شدهٔ `v5.0` ([`docs/archive/STATUS_V5.md`](./docs/archive/STATUS_V5.md) — `۵۹ / ۵۹ ✅`) + ارتقاهای پس از آن (نوار/دکمهٔ واضح قطع اتصال Google Drive، بلور لودینگ صفحه، Tooltip فازهای اسموک در رادار، فعال‌سازی Ghost در تمام راندها، هماهنگ‌سازی شمارندهٔ یوتیلیتی رادار، منوی پشتهٔ اسکرول‌دار رویدادهای هم‌پوشان و پاک‌سازی ریشهٔ پروژه — سرویس‌ورکر **`cs2-lobby-pwa-v138`**)  
> **فاز فعلی پروژه:** 🟢 **فاز ۱ تکمیل شد (`۹ / ۹ ✅`) · فاز ۲ تکمیل شد (`۱۵ / ۱۵ ✅`) · فاز ۳ تکمیل شد (`۱۴ / ۱۴ ✅`) · فاز ۴ تکمیل شد (`۱۲ / ۱۲ ✅`) · فاز ۵ در حال اجرا (`۸ / ۱۶ 🟡`)** · پیشرفت کل: **`۵۸ / ۷۲ ✅` (`۸۱٪`)**  
> **وضعیت اجرایی:** ✅ **اقدام `۵.۳.۲` با موفقیت تکمیل شد (گام `۵.۳`: `۲ / ۳ 🟡`):** افزودن و یکپارچه‌سازی دکمهٔ «باز کردن روی تخته تاکتیک» در هر ۳ سطح رابط کاربری — کارت مکث لحظهٔ حساس بازپخش ۲بعدی (`open-critical-strat`)، پنل جانبی رویداد رادار تمام‌صفحه (`open-event-strat` + هلپر خالص `buildRadarEventStratDraft`) و کارت خطاهای راندی (`data-mistake-strat`) — متصل به هندلر یکپارچهٔ `openStratBoardFromMatchHandoff` در `matches.js` با `Auto-Seeding` خودکار فریم واقعی (`buildStratSceneFromReplayMoment`)، ادغام لایهٔ پیشنهادی مربی و ایزوله‌سازی کامل `club_lobby` از `public_user`؛ کلیدهای متقارن `fa`/`en` (`3294 / 208`)، استایل `.cs2-radar-fs__strat-btn`، ارتقای سرویس‌ورکر به **`cs2-lobby-pwa-v169`** + تست `strat_open_handoff_test.mjs` (`5/5`) و **`Regression [173]`** (`241/241` PASS)؛ **اقدام عملی بعدی: `۵.۳.۳`** — افزودن پیوند برگشت از تخته تاکتیک به دقیقاً همان راند/`tick` در بازپخش ۲بعدی.  
> **مستندات فنی مکمل `v6.0`:** [`V6_PHASE1_SECURITY_SPEC.md`](./docs/V6_PHASE1_SECURITY_SPEC.md) · [`V6_PHASE2_METRICS_AND_WINPROB_SPEC.md`](./docs/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md) · [`V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md`](./docs/V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md) · [`V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md`](./docs/V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md) · [`V6_PHASE5_STRAT_BOARD_SPEC.md`](./docs/V6_PHASE5_STRAT_BOARD_SPEC.md) · [`V6_PHASE6_AUDIT_AND_DOCS_SPEC.md`](./docs/V6_PHASE6_AUDIT_AND_DOCS_SPEC.md)
>
> ⚠️ **قانون الزامی به‌روزرسانی (Mandatory Tracking Rule):**  
> **پس از انجام هر تغییر و اتمام هر «اقدام عملی» (سطح ۳)، «گام اصلی» (سطح ۲) یا «فاز اصلی» (سطح ۱)، وضعیت آن مورد باید فوراً در همین فایل (`STATUS.md`) به‌روزرسانی شود:**  
> ۱. تیک‌زدن چک‌باکس (`[ ]` ← `[x]`) برای اقدام عملی تمام‌شده؛  
> ۲. به‌روزرسانی برچسب وضعیت گام و فاز (`🟡 در حال اجرا` هنگام شروع، `✅ تکمیل شده` پس از تأیید)؛  
> ۳. همگام‌سازی شمارندهٔ جدول کلان و خط «فاز فعلی پروژه» در بالای سند؛  
> ۴. ثبت صریح جزئیات تغییرات، فایل‌های دست‌خورده/ساخته‌شده و نتیجهٔ تست‌ها در بخش ۶ («لاگ اجرا و تغییرات»)؛  
> ۵. **مشخص کردن دقیق «اقدام عملی بعدی»** در بالای سند، بخش ۵ و پایان هر پاسخ.

---

## ۱. هدف نهایی، وضعیت مبنا و اولویت‌بندی `۶` فاز `v6.0`

**هدف نهایی `v6.0`:** رساندن قابلیت‌های موجود **MatchMind CS2** به **اوج بلوغ، امنیت ساختارمند، دقت آماری قابل اتکا و درک عمیق تاکتیکی** — بدون شلوغ کردن برنامه با فیچرهای پراکنده:
1. تبدیل امنیت برنامه به معماری **Secure-by-Default** که با توسعهٔ آینده هم نشکند؛
2. ممیزی ریشه‌ای **تمام آمارها و گزارش‌ها** + بازطراحی واقعی **احتمال برد و نوسان راند (`win_prob_table.mjs`)**؛
3. ایجاد **درک عمیق فضایی/زمانی CS2** (شامل مدل ترکیبی `Model C` برای یوتیلیتی و `critical_moments` پیش‌محاسبه‌شده با ۰ توکن در پخش)؛
4. یکپارچه‌سازی کامل هوش مصنوعی با **مستر پرامپت واحد زمان اجرا** و **مکث خودکار اختیاری در بازپخش ۲بعدی**؛
5. بالغ‌سازی **تخته تاکتیک** روی موتور مشترک با ترتیب **فردی (`solo_pro`) ← گروهی (کلاب ۵v۵)**؛
6. بستن کامل نقشهٔ راه با **همگام‌سازی مستندات** و بایگانی `v6.0`.

### وضعیت فنی مبنا (تأییدشده در لحظهٔ آغاز `v6.0`)
- `npm run i18n:check`: **PASSED** (کلاینت `fa=3086, en=3086` در `53` namespace؛ `HTML t() refs=507`؛ سرور `fa=204, en=204`)
- `npm run build` / `npm run lint`: **PASSED** (`136` فایل JS + `eslint firestore.rules`)
- `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`201 passed, 0 failed`)
- `node demo-extractor/tests/security_redteam_test.mjs --strict`: **PASSED** (`42/42 PASS, 0 FINDINGS` — شامل `RT-1..RT-10`)
- `node demo-extractor/tests/v5_schema_contract_test.mjs`: **PASSED** (`11 passed, 0 failed`)
- `node demo-extractor/tests/calibration_audit_test.mjs`: **BASELINE_RECORDED** (`21/21`, `MAE 0.3 ms`, `0/15 FP`)
- `bun test firestore.rules.test.ts`: **PASSED** (`14 pass, 0 fail, 257 expect()` — شامل `Pillar 9..11`)
- سرویس‌ورکر فعال: **`cs2-lobby-pwa-v139`**

### فیکسچرهای دمو خام مرجع (`Test-Demo-Fixture` — قابل دریافت با `npm run demos:fetch`)
- **ریلیز عمومی:** `https://github.com/MamadTheGreat/CS2/releases/tag/Test-Demo-Fixture` · **کامیت‌های تگ:** `https://github.com/MamadTheGreat/CS2/commits/Test-Demo-Fixture`
- **۶ فایل تأییدشده (`demo-extractor/tests/fixtures/raw/`):**
  - `Anubis.prime.dem.bz2` (`130.27 MB` — **جدید**، پرایم استیم، مپ تک‌طبقه T-ساید)
  - `Nuke.prime.dem.bz2` (`88.64 MB` — **جدید**، پرایم استیم، مپ **دوطبقه `upper`/`lower`** CT-ساید)
  - `Dust2-prime.dem.bz2` (`102.92 MB` — پرایم استیم)
  - `Inferno-prime.dem.bz2` (`131.90 MB` — پرایم استیم)
  - `dust2-club.5v5.dem` (`112.32 MB` — کلاب ۵v۵)
  - `inferno-club.5v5.dem` (`149.52 MB` — کلاب ۵v۵)

---

## ۲. اصول بنیادین و خط‌قرمزهای غیرقابل‌مذاکره (`v6.0`)

1. **ایزوله‌سازی مطلق `public_user` (`fb_*`) از کلاب ۵v۵:** هیچ قابلیت جدیدی (`route-policy`, `Coach Master Prompt`, `Strat Board`, `critical_moments`) نباید نام تیم‌ها (`بهاره` / `فرتنگ`)، درفت یا مدال‌های کلاب را به کاربران عمومی نشت دهد (`allowPublicUser: false`).
2. **صفر راز در مرورگر (`Zero Secrets`):** کلیدهای سرور، `BYOK`، `steamAuthCode` و توکن Google Drive هرگز در `localStorage`/`sessionStorage` ذخیره نمی‌شوند؛ توکن درایو فقط در RAM است و صندوق‌های `/vault/*` با `AES-256-GCM + AAD` مقید به `uid` رمزنگاری می‌شوند.
3. **صداقت آماری (`null`-Safe & `Zero-Hallucination`):** متریک‌های بدون داده/نمونهٔ کافی یا دموهای قدیمی صریحاً `null` می‌مانند (هرگز با `0` پر نمی‌شوند) و یوتیلیتی بدون شواهد کافی `neutral_insufficient` با `score: null` برمی‌گردد.
4. **الگوی Barrel Re-export، صفر چرخه (`cycles: 0`) و حفظ فایل‌های یکپارچه:** `public/radar-map.js`، `public/i18n/i18n.js` و `demo-extractor/node_pipeline.mjs` بدون درخواست صریح تفکیک نمی‌شوند.
5. **دوزبانه‌سازی متقارن و PWA:** تمام کلیدهای جدید هم‌زمان در `fa` و `en` ثبت می‌شوند؛ هر فایل جدید زیر `/public/js/` باید به `CORE_ASSETS` در `/public/sw.js` اضافه و `CACHE_NAME` ارتقا یابد.
6. **ممنوعیت دیالوگ بومی و امنیت HTML:** صفر `window.alert`/`confirm`/`open` و استفادهٔ اجباری از `esc()` در HTML رشته‌ای.

---

## ۳. نقشهٔ مستندات فنی مکمل (`v6.0`)

| فاز | سند مکمل | موضوع اصلی |
| :---: | :--- | :--- |
| **۱** | [`/docs/V6_PHASE1_SECURITY_SPEC.md`](./docs/V6_PHASE1_SECURITY_SPEC.md) | گارد سیاست‌محور `route-policy`، اعتبارسنجی ورودی، چرخهٔ حذف داده و تست‌های `RT-9`/`RT-10` |
| **۲** | [`/docs/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md`](./docs/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md) | ممیزی ۵بخشی کل آمارها، بازطراحی `win_prob_table.mjs` و تست‌های `Reconciliation` |
| **۳** | [`/docs/V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md`](./docs/V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md) | دانش فضایی ۹ مپ، پنجرهٔ رفتاری `5–8s`، مدل ترکیبی `Model C` یوتیلیتی و `critical_moments` |
| **۴** | [`/docs/V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md`](./docs/V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md) | بافت مشترک `CoachSceneContext`، مستر پرامپت واحد مربی، مکث خودکار بازپخش و اکشن‌های تصویری |
| **۵** | [`/docs/V6_PHASE5_STRAT_BOARD_SPEC.md`](./docs/V6_PHASE5_STRAT_BOARD_SPEC.md) | اسکیمای `v2` تخته تاکتیک، `Before/After`، `Auto-Seeding`، جریان فردی و تعمیم به کلاب ۵v۵ |
| **۶** | [`/docs/V6_PHASE6_AUDIT_AND_DOCS_SPEC.md`](./docs/V6_PHASE6_AUDIT_AND_DOCS_SPEC.md) | گیت نهایی کیفیت/امنیت/PWA و همگام‌سازی مستندات + بایگانی `v6.0` |

---

## ۴. جدول کلان پیشرفت (`۶` فاز · `۲۵` گام · `۷۲` اقدام عملی)

| فاز | عنوان فاز | گام‌ها | اقدامات | انجام‌شده | وضعیت |
| :---: | :--- | :---: | :---: | :---: | :---: |
| **۱** | معماری امنیتی یکپارچه (`Security-by-Default`) | ۳ | ۹ | ۹ / ۹ | ✅ تکمیل شده |
| **۲** | حسابرسی عمیق آمارها و بازطراحی احتمال برد / نوسان راند | ۵ | ۱۵ | ۱۵ / ۱۵ | ✅ تکمیل شده |
| **۳** | موتور درک عمیق تاکتیکی CS2 | ۵ | ۱۴ | ۱۴ / ۱۴ | ✅ تکمیل شده |
| **۴** | مستر پرامپت واحد مربی، بافت مشترک و بازپخش ۲بعدی | ۴ | ۱۲ | ۱۲ / ۱۲ | ✅ تکمیل شده |
| **۵** | بلوغ کامل تخته تاکتیک (`فردی → گروهی`) | ۶ | ۱۶ | ۸ / ۱۶ | 🟡 در حال اجرا |
| **۶** | ممیزی نهایی، آزمون یکپارچه و همگام‌سازی مستندات | ۲ | ۶ | ۰ / ۶ | ⚪ در انتظار |
| **جمع** | **کل نقشهٔ راه `MatchMind CS2 v6.0`** | **۲۵** | **۷۲** | **۵۸ / ۷۲** | **۸۱٪** |

---

## ۵. جزئیات کامل فازها، گام‌ها و اقدامات عملی

### فاز ۱ — معماری امنیتی یکپارچه (`Security-by-Default`) · `۹ / ۹` ✅
*سند مرجع:* [`/docs/V6_PHASE1_SECURITY_SPEC.md`](./docs/V6_PHASE1_SECURITY_SPEC.md)

#### گام ۱.۱ — گارد مرکزی سیاست‌محور روی تمام مسیرهای سرور · `۳ / ۳` ✅
- [x] **`1.1.1`** ساخت `server/middleware/route-policy.js` (`definePolicyRoute` با ۴ سطح `public_read` / `solo_owner` / `club_member` / `club_admin` و خطا در صورت نبود سیاست صریح هنگام boot).
- [x] **`1.1.2`** مهاجرت مسیرهای حساس در `lobby`, `personal`, `vault`, `sync` و `ai.routes.js` به `definePolicyRoute` بدون تغییر قرارداد پاسخ‌ها.
- [x] **`1.1.3`** افزودن `listRegisteredRoutes()` برای کشف و ممیزی خودکار تمام routeهای Express ثبت‌شده.

#### گام ۱.۲ — اعتبارسنجی یکپارچه، پاک‌سازی خطا و چرخهٔ کامل حذف داده · `۳ / ۳` ✅
- [x] **`1.2.1`** ساخت `server/middleware/input-guard.js` برای اعتبارسنجی قطعی `body`/`query`/`params` (رد فیلد ناشناس، ضد Prototype Pollution و نرمال‌سازی شناسه‌ها).
- [x] **`1.2.2`** یکپارچه‌سازی `redactSecrets` و قالب خطای استاندارد (`code` + `message_key` بدون stack/secret) در هندلر مرکزی و پاسخ‌های خطای سرور.
- [x] **`1.2.3`** طراحی، پیاده‌سازی و تست قرارداد پاک‌سازی کامل چرخهٔ حیات داده هنگام حذف مسابقه یا حساب کاربری (Firestore + کش/صف سرور، با پیام شفاف دربارهٔ Google Drive کاربر).

#### گام ۱.۳ — تبدیل قواعد امنیتی به گیت خودکار دائمی · `۳ / ۳` ✅
- [x] **`1.3.1`** افزودن تست‌های `RT-9` (پوشش ۱۰۰٪ routeها در `route-policy` و عدم وجود `allowPublicUser: true` روی کلاب) و `RT-10` (ممیزی `esc()` / عدم تزریق HTML خام) به `security_redteam_test.mjs`.
- [x] **`1.3.2`** تکمیل تست‌های `firestore.rules.test.ts` برای حذف داده، سقف payload و کلیدهای جدید پیش‌بینی‌شده در `v6.0`.
- [x] **`1.3.3`** افزودن چک‌لیست `Secure Route Checklist` به `/docs/CODING_CONVENTIONS.md`.

---

### فاز ۲ — حسابرسی عمیق آمارها و بازطراحی احتمال برد / نوسان راند · `۱۵ / ۱۵` ✅
*سند مرجع:* [`/docs/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md`](./docs/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md)

#### گام ۲.۱ — ممیزی آمارهای پایهٔ نبرد و بقا · `۳ / ۳` ✅
- [x] **`2.1.1`** ممیزی و اصلاح موارد مرزی `K/D/A`, `ADR`, `HS%` و `Multi-kills` (warmup، knife، TK، suicide، OT، بات/disconnect و دمیج واقعی بالای HP).
- [x] **`2.1.2`** ممیزی دقیق `KAST%` و `Opening Duels` در `node_pipeline.mjs` و `normalizers.js`.
- [x] **`2.1.3`** ممیزی `Trade / Untraded` و `Clutch 1vX` (تفکیک دقیق `won` / `saved` / `lost` بدون دوبارشماری).

#### گام ۲.۲ — ممیزی آمارهای مکانیک، ایم و هیت‌باکس · `۳ / ۳` ✅
- [x] **`2.2.1`** بازبینی دقیق `TTD` و `ttd_confidence` روی تمام حالت‌های انسداد (دود، دیوار، فلش، چندطبقه).
- [x] **`2.2.2`** ممیزی `Counter-Strafe%`، `Crosshair Placement (deg)` و نرخ‌های شلیک با رعایت کامل `null`-safe در دموهای قدیمی.
- [x] **`2.2.3`** ممیزی نواحی `Hitbox` و تطبیق تعداد ضربات/دمیج نواحی با مجموع واقعی برخورد به دشمن.

#### گام ۲.۳ — ممیزی آمارهای یوتیلیتی، اقتصاد و آبجکتیو · `۳ / ۳` ✅
- [x] **`2.3.1`** ممیزی `Flashbang` (مدت کور شدن دشمن/هم‌تیمی/خود، اسیست فلش و تطبیق `best_flash_throw` با رویدادهای `blind`).
- [x] **`2.3.2`** ممیزی `HE`, `Molotov/Inc`, `Smoke`, `Decoy` و `Unused Utility on Death` (ممانعت از شمردن آیتم مصرف‌شده/انداخته‌شده).
- [x] **`2.3.3`** ممیزی `Bomb Plant / Defuse` و طبقه‌بندی ردهٔ خرید راندها (`Pistol`/`Eco`/`Force`/`Half`/`Full Buy`) بر اساس `freezetime_end`.

#### گام ۲.۴ — بازطراحی کامل موتور احتمال برد و نوسان راند · `۳ / ۳` ✅
- [x] **`2.4.1`** ارتقای `demo-extractor/win_prob_table.mjs` به نسخهٔ `v6.0` (افزودن زمان باقی‌ماندهٔ راند/تایمر C4، مجموع HP، کیت دیفیوز، ضریب واقعی‌تر اقتصاد تا `±22%` و ضریب سبک تعادل مپ با سازگاری عقب‌رو).
- [x] **`2.4.2`** ایجاد تست کالیبراسیون اختصاصی `demo-extractor/tests/win_prob_calibration_test.mjs` (مقایسهٔ سناریوهای `4s` vs `30s`، `Full Buy` vs `Eco`، `Kit/HP` و قیود `0..100` و `CT+T=100`).
- [x] **`2.4.3`** به‌روزرسانی `public/js/components/swing-chart.js` و tooltipهای `fa`/`en` برای نمایش شفاف عوامل مؤثر هر نقطهٔ احتمال برد.

#### گام ۲.۵ — تطبیق متقابل و ممیزی مرجع (`Golden Match Audit`) · `۳ / ۳` ✅
- [x] **`2.5.1`** ساخت `demo-extractor/tests/metrics_reconciliation_test.mjs` برای چک خودکار جمع‌شوندگی (کیل تیم، یوتیلیتی، Hitbox و تطبیق داشبورد ↔ جزئیات ↔ رادار).
- [x] **`2.5.2`** اجرای ممیزی کامل روی فیکسچرهای مرجع و ۶ دموی واقعی `Test-Demo-Fixture` (به‌ویژه **`Nuke.prime.dem.bz2`** دوطبقه، **`Anubis.prime.dem.bz2`**، `Dust2-prime`، `Inferno-prime` و دو دموی کلاب) و ثبت/رفع هر تناقض کشف‌شده.
- [x] **`2.5.3`** تکمیل تست‌های `null`-safe روی دموهای قدیمی/ناقص (`scoreboard-only` و `overview-only`).

---

### فاز ۳ — موتور درک عمیق تاکتیکی CS2 · `۱۴ / ۱۴` ✅
*سند مرجع:* [`/docs/V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md`](./docs/V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md)

#### گام ۳.۱ — لایهٔ دانش فضایی ۹ مپ اصلی (`Spatial Map Knowledge`) · `۳ / ۳` ✅
- [x] **`3.1.1`** تعریف اسکیمای `/demo-extractor/data/map_tactics/<map>.json` (`choke_points`, `bombsite_entrances`, `common_holds`, `key_sightlines`, `retake_lanes`, برچسب طبقه).
- [x] **`3.1.2`** تولید فایل‌های کالیبره‌شدهٔ اولیهٔ دانش فضایی برای هر ۹ مپ اصلی هم‌تراز با مختصات `[0..1024]` رادار.
- [x] **`3.1.3`** ساخت هلپر خالص `demo-extractor/tactical_geometry.mjs` (تشخیص گلوگاه، خط دید مسدود با اسموک و فاصلهٔ هم‌تیمی در یک طبقه).

#### گام ۳.۲ — تشخیص‌گر رفتار زمانی حریف و هم‌تیمی (`5–8s Window`) · `۳ / ۳` ✅
- [x] **`3.2.1`** ساخت تحلیل‌گر پنجرهٔ زمانی `5–8s` پس از فرود `Smoke` و `Molotov/Inc` (`enemy_halted`, `enemy_retreated`, `enemy_rerouted`, `push_delayed_sec`, `pushed_through_smoke`).
- [x] **`3.2.2`** محاسبهٔ زمینهٔ پشتیبانی هم‌تیمی هنگام هر مرگ (`teammate_nearest_m`, `tradeable_window`, `crossfire_support`).
- [x] **`3.2.3`** محاسبهٔ سرعت چرخش (`rotation_lag_sec`) و تایمینگ ریتیک در برابر تایمر C4.

#### گام ۳.۳ — موتور ترکیبی ارزیابی یوتیلیتی (`Model C — Hybrid`) · `۳ / ۳` ✅
- [x] **`3.3.1`** ساخت `demo-extractor/utility_effectiveness.mjs` برای هر ۵ نوع نارنجک (ردهٔ ۴سطحی + تگ دلیل + امتیاز شرطی `0..100` `null`-safe + `confidence`).
- [x] **`3.3.2`** اتصال `utility_effectiveness.mjs` به `node_pipeline.mjs` و افزودن فیلدهای اختیاری جدید به اسکیمای `overview` و `deep`.
- [x] **`3.3.3`** ساخت تست واحد `demo-extractor/tests/utility_model_c_test.mjs` با تمام سناریوهای کلاسیک CS2 (از جمله مولی ضدراش با `0` دمیج و دمو بدون اسنپ‌شات → `score: null`).

#### گام ۳.۴ — تحلیل زمینهٔ راند و علت برد/باخت · `۳ / ۳` ✅
- [x] **`3.4.1`** ارتقای `server/services/demo-insights/mistakes.js` با بافت کامل راند (`buy_tier`, `man_diff`, `phase`, `time_left_sec`, `tradeable_window`).
- [x] **`3.4.2`** افزودن برچسب قطعی `round_outcome_reason` برای علت تاکتیکی برد/باخت هر راند و نمایش آن در نمای کلی مسابقه.
- [x] **`3.4.3`** همگام‌سازی فیلترها، رنگ‌بندی و tooltip دلایل `Model C` در `public/radar-map.js` و صفحهٔ جزئیات بازی (`fa`/`en`).

#### گام ۳.۵ — استخراج یک‌بارهٔ `critical_moments` و برگهٔ حقایق تاکتیکی · `۲ / ۲` ✅
- [x] **`3.5.1`** استخراج و ذخیرهٔ آرایهٔ فشردهٔ `critical_moments[]` درون `deep.json` هنگام پردازش دمو (۰ مصرف توکن AI حین پخش).
- [x] **`3.5.2`** ساخت تولیدکنندهٔ `Tactical Fact Sheet` فشرده و دارای `confidence` برای تغذیهٔ مستقیم فاز ۴.

---

### فاز ۴ — مستر پرامپت واحد مربی، بافت مشترک و بازپخش ۲بعدی · `۱۲ / ۱۲` ✅
*سند مرجع:* [`/docs/V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md`](./docs/V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md)

#### گام ۴.۱ — بافت مشترک واحد (`Unified Coach Context`) · `۳ / ۳` ✅
- [x] **`4.1.1`** تعریف قرارداد `CoachSceneContext` مشترک بین داشبورد، جزئیات بازی، خطاهای راندی، رادار، بازپخش و تخته تاکتیک.
- [x] **`4.1.2`** به‌روزرسانی `server/services/ai-context/chat-context.js` برای تزریق `Tactical Fact Sheet`، نتایج `Model C` و `round_outcome_reason` با ایزوله‌سازی کامل `solo_pro`.
- [x] **`4.1.3`** اتصال تمام دکمه‌های «پرسش از مربی» در `matches`, `dashboard`, `radar-map.js` و `coach.js` به ارسال `CoachSceneContext` واقعی.

#### گام ۴.۲ — مستر پرامپت واحد مربی هوشمند (`Coach Master Prompt`) · `۳ / ۳` ✅
- [x] **`4.2.1`** ساخت ماژول واحد `server/services/ai-context/coach-master-prompt.js` (دوزبانه `fa`/`en`، قالب ۵بخشی، ضدتوهم، احترام به `null`/`neutral_insufficient` و انضباط ابزارها) و اتصال تمام مسیرهای `ai.routes.js` به آن.
- [x] **`4.2.2`** افزودن مرزبندی صریح `<<UNTRUSTED_DATA>>` ضد Prompt Injection روی نام‌ها/یادداشت‌ها و بررسی عدم نشت کلاب در `solo_pro`.
- [x] **`4.2.3`** ساخت تست رگرسیون `demo-extractor/tests/coach_prompt_golden_test.mjs` (`Golden Q&A` ضدتوهم، تشخیص `tactical_denial` و پیشنهاد تخته تاکتیک).

#### گام ۴.۳ — مکث خودکار روی لحظات حساس در بازپخش ۲بعدی · `۳ / ۳` ✅
- [x] **`4.3.1`** نمایش نشانگرهای رنگی `critical_moments` روی تایم‌لاین بازپخش در `public/radar-map.js` (با fallback ایمن برای دموهای قدیمی).
- [x] **`4.3.2`** افزودن کلید **`مکث خودکار روی لحظات حساس` (`ON/OFF`)**، دکمهٔ لحظهٔ قبلی/بعدی و ذخیرهٔ ترجیح در `localStorage` (۰ مصرف توکن AI).
- [x] **`4.3.3`** نمایش کارت توضیح کوتاه قطعی در لحظهٔ مکث با دکمه‌های «ادامه پخش»، «تحلیل عمیق مربی» و «نمایش اصلاح روی تخته تاکتیک».

#### گام ۴.۴ — اتصال پاسخ‌های مربی به اقدامات تصویری زنده · `۳ / ۳` ✅
- [x] **`4.4.1`** استانداردسازی و اعتبارسنجی کلاینت‌ساید `CoachActionCard` برای `jump_to_replay`، `open_strat_board_draft`، `create_practice_todo` و `set_next_goal`.
- [x] **`4.4.2`** تکمیل جریان پرش از چت `/coach` و ویجت شناور به دقیقاً همان راند/`tick` و بازیکن در بازپخش ۲بعدی.
- [x] **`4.4.3`** پیاده‌سازی انتقال پیش‌نمایش سناریوی اصلاح پیشنهادی مربی (`Before/After`) به تخته تاکتیک.

---

### فاز ۵ — بلوغ کامل تخته تاکتیک (`فردی → گروهی`) · `۸ / ۱۶` 🟡
*سند مرجع:* [`/docs/V6_PHASE5_STRAT_BOARD_SPEC.md`](./docs/V6_PHASE5_STRAT_BOARD_SPEC.md)

#### گام ۵.۱ — اسکیمای نسخه‌دار و معماری لایه‌های جدید · `۳ / ۳` ✅
- [x] **`5.1.1`** تعریف `strat.schema.v2` (`schema_version`, `scope: solo|club`, `source_context`, لایه‌های `actual`/`suggested`/`utility`/`sightlines`/`timing`) با سازگاری عقب‌رو با طرح‌های `v1`.
- [x] **`5.1.2`** همگام‌سازی اعتبارسنجی مختصات `[0..1024]` و سقف عناصر بین `server/services/ai-tools/registry.js` و `strat-board.js`.
- [x] **`5.1.3`** ساخت تبدیل‌گر `v1 → v2`، کنترل نمایش مستقل هر لایه و پشتیبانی کامل `Undo/Redo` روی عناصر جدید.

#### گام ۵.۲ — ابزارهای تعلیمی جدید روی بوم (`Before/After` و هندسه) · `۳ / ۳` ✅
- [x] **`5.2.1`** افزودن حالت مقایسهٔ **`Before` / `After` / `Overlay`** روی بوم تخته تاکتیک.
- [x] **`5.2.2`** افزودن ابزار مخروط خط دید / زاویهٔ هولد (`FOV / Hold Angle Cone`) با کنترل زاویه و طول.
- [x] **`5.2.3`** افزودن بردار کامل پرتاب یوتیلیتی (`Origin → Landing` + شعاع اثر) و برچسب فاز زمانی (`0s / +3s / +6s`).

#### گام ۵.۳ — ورود مستقیم سناریو از دمو و بازپخش (`Auto-Seeding`) · `۲ / ۳` 🟡
- [x] **`5.3.1`** ساخت تابع خالص `buildStratSceneFromReplayMoment` برای قرار دادن موقعیت واقعی بازیکنان، طبقه، بمب و یوتیلیتی فعال روی لایهٔ `actual`.
- [x] **`5.3.2`** افزودن دکمهٔ «باز کردن روی تخته تاکتیک» در کارت مکث بازپخش، پنل رویداد رادار و کارت خطاهای راندی.
- [ ] **`5.3.3`** افزودن پیوند برگشت از تخته تاکتیک به دقیقاً همان راند/`tick` در بازپخش ۲بعدی.

#### گام ۵.۴ — جریان کامل تخته تاکتیک فردی (`solo_pro`) · `۰ / ۳` ⚪
- [ ] **`5.4.1`** اتصال `open_strat_board_draft` مربی به لایهٔ `suggested` با پیش‌نمایش `Human-in-the-Loop` و امکان ویرایش دستی.
- [ ] **`5.4.2`** تکمیل مدیریت ذخیره/فهرست/نام‌گذاری/حذف طرح‌های شخصی در `strats.json` داخل Google Drive (`CS2 Data`، توکن RAM).
- [ ] **`5.4.3`** افزودن دکمهٔ «تبدیل این تاکتیک به تمرین `To-Do`» متصل به داشبورد شخصی.

#### گام ۵.۵ — تعمیم به تخته تاکتیک گروهی (کلاب ۵v۵) · `۰ / ۲` ⚪
- [ ] **`5.5.1`** فعال‌سازی چیدمان ۵نفرهٔ نقش‌محور (`Entry/Support/AWP/IGL/Lurk`) و هماهنگی زمانی یوتیلیتی‌ها در فضای کلاب ۵v۵ (فقط عضو/ادمین).
- [ ] **`5.5.2`** تغذیهٔ الگوهای ضعف/قوت پرتکرار تیم از تاریخچهٔ دموهای کلاب روی تخته تاکتیک کلاب با جداسازی کامل از `solo_pro`.

#### گام ۵.۶ — آزمون تجربهٔ کاربری، رندر و پایداری · `۰ / ۲` ⚪
- [ ] **`5.6.1`** تست کامل لمس/موبایل، دسکتاپ، `RTL/LTR`، `Undo/Redo` و خروجی PNG خوانا (همراه Legend `Before/After`).
- [ ] **`5.6.2`** افزودن تست‌های قراردادی و امنیتی اختصاصی برای تبدیل `v1 → v2`، مختصات `[0..1024]`، `Auto-Seeding` و عدم نشت `solo`/`club`.

---

### فاز ۶ — ممیزی نهایی، آزمون یکپارچه و همگام‌سازی مستندات · `۰ / ۶` ⚪
*سند مرجع:* [`/docs/V6_PHASE6_AUDIT_AND_DOCS_SPEC.md`](./docs/V6_PHASE6_AUDIT_AND_DOCS_SPEC.md)

#### گام ۶.۱ — گیت نهایی کیفیت، امنیت، دقت آماری و PWA · `۰ / ۳` ⚪
- [ ] **`6.1.1`** عبور صفر-خطای تمام آزمون‌ها (`i18n:check`, `build`, `lint`, `smoke_contract`, `security_redteam`, اسکیما، `calibration_audit`, `win_prob_calibration`, `metrics_reconciliation`, `utility_model_c`, `coach_prompt_golden`, `firestore.rules.test.ts`).
- [ ] **`6.1.2`** بررسی `CORE_ASSETS` و ارتقای نهایی `CACHE_NAME` در `/public/sw.js` و اطمینان از صفر بودن فایل خام دمو یا راز در `/public/`.
- [ ] **`6.1.3`** عبور تمیز `compile_applet`، `lint_applet` و بررسی `cycles: 0`.

#### گام ۶.۲ — همگام‌سازی کامل مستندات و بایگانی `v6.0` · `۰ / ۳` ⚪
- [ ] **`6.2.1`** به‌روزرسانی `/AGENTS.md` و `/README.md` با آخرین نسخهٔ SW، آمار تست‌ها و معماری جدید `v6.0`.
- [ ] **`6.2.2`** به‌روزرسانی `/docs/PROJECT_MAP.md`، `/docs/CODING_CONVENTIONS.md`، `/docs/DOCS_INDEX.md` و `/demo-extractor/Schema for AI/AI_MASTER_PROMPT.md`.
- [ ] **`6.2.3`** بایگانی نسخهٔ نهایی بستهٔ `v6.0` در `/docs/archive/STATUS_V6.md` و انتقال اسناد `V6_PHASE*_SPEC.md` به `/docs/archive/`.

---

## ۶. لاگ اجرا و تغییرات (`Execution Log`)

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `5.3.2` (گام `۵.۳`: `۲ / ۳ 🟡` — اتصال ۳ سطح UI بازپخش/رادار/خطاها به تخته تاکتیک با `Auto-Seeding`):**
  - **رادار تمام‌صفحه و کارت مکث (`/public/radar-map.js`):** افزودن دکمهٔ `data-fs-action="open-event-strat"` به `renderFsEventSidePanel` با پارامتر `hasStratBoard`، پیاده‌سازی و export هلپر خالص `buildRadarEventStratDraft(selectedEvent, dataset, opts)` (پشتیبانی از `kills`/`deaths` با زاویهٔ `yaw` نرمال‌شده بدون `-0`، `utility` با بردار `in_flight` + اسموک/مولی/فلش/HE فرود و `bomb_plants` با بمب کاشته‌شده و حامل بمب + الزام `upper` روی مپ‌های تک‌طبقه و حفظ `lower` روی دوطبقه) و اتصال هر دو دکمهٔ `open-event-strat` و `open-critical-strat` به `callbacks.onOpenStratBoard`.
  - **کارت خطاهای راندی و هندلر یکپارچه (`/public/js/pages/matches/matches-views.js` و `/public/js/pages/matches.js`):** افزودن دکمهٔ `data-mistake-strat` داخل `.match-mistake-card__actions` و تعریف `openStratBoardFromMatchHandoff` (مورد استفاده در هر ۳ سطح: کارت مکث بازپخش، پنل رویداد رادار و کارت خطاهای راندی) برای تولید سند `strat.schema.v2` با `buildStratSceneFromReplayMoment`، ادغام ایمن لایهٔ پیشنهادی مربی و ذخیره در `setPendingStratBoardDraft` با گارد ایزوله‌سازی `!isPublicUserSession() && isLobbyMemberSession()` برای `/lobby/strats`.
  - **دوزبانه‌سازی، استایل و PWA:** افزودن کلیدهای متقارن `fa`/`en` (`mistakes.btnOpenStrat` و `radarReplay.openEventStratBoard` — کل کلاینت `3294 / 3294`، سرور `208 / 208`)، افزودن استایل `.cs2-radar-fs__strat-btn` در `/public/css/base.css` و ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v169`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/strat_open_handoff_test.mjs` (`5/5 ✅`)، همگام‌سازی الگوی امضای `onOpenStratBoard` در `replay_critical_pause_card_test.mjs` (`7/7 ✅`) و ثبت **`Regression [173]`** در `smoke_contract_test.mjs` — `i18n:check` (`3294 / 208`, `HTML=514`), `build`/`lint` (`141 JS` + `eslint firestore.rules`), `smoke_contract --strict` (`241 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`BASELINE_RECORDED`), و `firestore.rules.test.ts` (`14 pass, 0 fail`, `257 expect()`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/radar-map.js`، `public/js/pages/matches.js`، `public/js/pages/matches/matches-views.js`، `public/css/base.css`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/strat_open_handoff_test.mjs`، `demo-extractor/tests/replay_critical_pause_card_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`5.3.3`** — افزودن پیوند برگشت از تخته تاکتیک به دقیقاً همان راند/`tick` در بازپخش ۲بعدی.

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `5.3.1` (آغاز گام `5.3`: `۱ / ۳ 🟡` — تابع خالص `buildStratSceneFromReplayMoment` برای `Auto-Seeding`):**
  - **مبدل خالص لحظهٔ بازپخش به سند `v2` (`/public/js/components/strat-board-state.js` و re-export در `/public/js/components/strat-board.js`):** افزودن `STRAT_MAP_RADAR_META` (هم‌تراز ۱۰۰٪ با ۹ مپ `MAP_RADAR_META` در `public/radar-map.js`)، `worldToStratRadarPoint` (تبدیل مختصات جهان به `[0..1024]` + تشخیص طبقهٔ `upper`/`lower` روی `nuke`/`train`/`vertigo`)، `worldYawToStratAngleDeg` (نگاشت دقیق `yaw` جهانی با قرینه‌سازی محور `Y` رادار) و `buildStratSceneFromReplayMoment(deepDoc, frameOrMoment, focusPlayerId, opts)` برای تبدیل `sampleFrame()` یا `critical_moments[]` به سند معتبر `strat.schema.v2` (بازیکنان زنده با اولویت `CT1`/`T1` برای `focusPlayerId`، بمب `planted`/`dropped`/`carried`، اسموک/مولی/فلش/HE فعال، بردار `utility_vector` برای نارنجک در حال پرواز، مخروط دید `sightline_cone`، `source_context` کامل، پاک‌سازی XSS و ایزوله‌سازی کامل `solo`/`club`).
  - **PWA:** ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v168`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/strat_replay_autoseed_test.mjs` (`6/6 ✅` شامل تطابق ۹ مپ با `radar-map.js`، سناریوی دوطبقهٔ `de_nuke`، سناریوی تک‌طبقهٔ `de_anubis` + fallback لحظهٔ حساس، `null`-safety و جداسازی `solo`/`club`) و ثبت **`Regression [172]`** در `smoke_contract_test.mjs` — `strat_utility_timing_test.mjs` (`4/4`), `strat_sightline_tool_test.mjs` (`4/4`), `strat_compare_mode_test.mjs` (`4/4`), `strat_v2_state_test.mjs` (`6/6`), `i18n:check` (`3292 / 208`, `HTML=513`), `build`/`lint` (`141 JS` + `eslint firestore.rules`), `smoke_contract --strict` (`240 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`BASELINE_RECORDED`), و `firestore.rules.test.ts` (`14 pass, 0 fail`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/js/components/strat-board-state.js`، `public/js/components/strat-board.js`، `public/sw.js`، `demo-extractor/tests/strat_replay_autoseed_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`5.3.2`** — افزودن دکمهٔ «باز کردن روی تخته تاکتیک» در کارت مکث بازپخش، پنل رویداد رادار و کارت خطاهای راندی.

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `5.2.3` و گام `5.2` (فاز `۵` — گام `۵.۲`: `۳ / ۳ ✅` — بردار پرتاب یوتیلیتی و برچسب فاز زمانی `0s / +3s / +6s`):**
  - **هلپرهای خالص فاز و برخوردیابی (`/public/js/components/strat-board-state.js`):** افزودن `STRAT_PHASE_BADGE_STYLE` (`phase_1: 0s`, `phase_2: +3s`, `phase_3: +6s`)، `STRAT_UTILITY_DEFAULT_RADII` (`smoke: 36, molotov: 32, he: 28, flash: 22, decoy: 18`)، `formatPhaseOffsetLabel`، `findUtilityVectorAtPoint` (مبدأ، فرود، پاره‌خط و تفکیک طبقهٔ `upper`/`lower`) و `findTimingMarkerAtPoint`.
  - **ابزار بردار، انتخابگر فاز و رندر SVG/PNG (`/public/js/components/strat-board.js` و `/public/css/pages/lineups.css`):** افزودن ابزار `utility_vector` (`Origin → Landing` + شعاع اثر)، انتخابگر `.sb-phases-picker` / `.sb-phase-chip` برای ثبت `phase`/`offset_sec` روی فلش‌های حرکت و بردارهای پرتاب، کارت تنظیمات `.sb-uvec-card` (`grenade`, `radius [6..120]`, `throw_style`, حذف)، حفظ `selectedUtilityId` در `Undo/Redo`، پاک‌سازی کلیدهای خالی `utilityItems` هنگام حذف، و رندر کامل بردارها/نشانگرهای زمانی/برچسب فاز در SVG و `Canvas 2D PNG` با احترام به `layerVisibility.utility` و `layerVisibility.timing` و پاک‌سازی `[<>]` + `esc()`.
  - **دوزبانه‌سازی و PWA:** افزودن ۱۰ کلید متقارن `fa`/`en` در `stratBoard` داخل `/public/i18n/i18n.js` (`3292/3292`) و ارتقای `/public/sw.js` به **`cs2-lobby-pwa-v167`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/strat_utility_timing_test.mjs` (`4/4 ✅`)، به‌روزرسانی تفکیک لایهٔ `utility_vector` (`r=30`) از اسموک پیشنهادی (`r=28`) در `strat_compare_mode_test.mjs` (`4/4 ✅`) و ثبت **`Regression [171]`** در `smoke_contract_test.mjs` — `strat_sightline_tool_test.mjs` (`4/4`), `strat_v2_state_test.mjs` (`6/6`), `i18n:check` (`3292 / 208`, `HTML=513`), `build`/`lint` (`141 JS` + `eslint firestore.rules`), `smoke_contract --strict` (`239 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`BASELINE_RECORDED`), و `firestore.rules.test.ts` (`14 pass, 0 fail`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/js/components/strat-board-state.js`، `public/js/components/strat-board.js`، `public/css/pages/lineups.css`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/strat_utility_timing_test.mjs`، `demo-extractor/tests/strat_compare_mode_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`5.3.1`** — ساخت تابع خالص `buildStratSceneFromReplayMoment` برای قرار دادن موقعیت واقعی بازیکنان، طبقه، بمب و یوتیلیتی فعال روی لایهٔ `actual`.

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `5.2.2` (فاز `۵` — گام `۵.۲`: `۲ / ۳ 🟡` — ابزار مخروط خط دید / زاویهٔ هولد `FOV`):**
  - **هندسه و برخوردیابی خالص (`/public/js/components/strat-board-state.js`):** افزودن `computeSightlineConeGeometry`، `computeConeAngleAndLength` (با clamp طول روی `[20..420]`) و `findSightlineAtPoint` (برخوردیابی قطبی و تفکیک طبقهٔ `upper`/`lower`).
  - **ابزار تعاملی، پنل تنظیمات و رندر PNG (`/public/js/components/strat-board.js` و `/public/css/pages/lineups.css`):** افزودن ابزار `sightline` با رسم درگ زاویه و طول + پیش‌نمایش زنده، انتخاب/جابه‌جایی/حذف با ابزارهای `select`/`eraser`/کلید `Delete`، پنل تنظیمات `.sb-cone-card` با اسلایدرهای زنده و محدودشدهٔ `angle_deg`/`fov_deg`/`length_px`/`opacity`، حفظ `selectedSightlineId` در `Undo/Redo` تا زمان وجود مخروط در اسنپ‌شات بازگردانی‌شده، و رندر کامل مخروط‌ها داخل `drawStratStateToCanvas2D`.
  - **دوزبانه‌سازی و PWA:** افزودن ۹ کلید متقارن `fa`/`en` در `stratBoard` داخل `/public/i18n/i18n.js` (`3282/3282`) و ارتقای `/public/sw.js` به **`cs2-lobby-pwa-v166`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/strat_sightline_tool_test.mjs` (`4/4 ✅`) و ثبت **`Regression [170]`** در `smoke_contract_test.mjs` — `strat_compare_mode_test.mjs` (`4/4`), `strat_v2_state_test.mjs` (`6/6`), `i18n:check` (`3282 / 208`, `HTML=513`), `build`/`lint` (`141 JS` + `eslint firestore.rules`), `smoke_contract --strict` (`238 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`BASELINE_RECORDED`), و `firestore.rules.test.ts` (`14 pass, 0 fail`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/js/components/strat-board-state.js`، `public/js/components/strat-board.js`، `public/css/pages/lineups.css`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/strat_sightline_tool_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`5.2.3`** — افزودن بردار کامل پرتاب یوتیلیتی (`Origin → Landing` + شعاع اثر) و برچسب فاز زمانی (`0s / +3s / +6s`).

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `5.2.1` (فاز `۵` — گام `۵.۲`: `۱ / ۳ 🟡` — حالت مقایسهٔ `Before / After / Overlay` روی بوم تخته تاکتیک):**
  - **توابع خالص همگام‌سازی (`/public/js/components/strat-board-state.js`):** افزودن `applyCompareModeToVisibility`، `deriveCompareModeFromVisibility` و `cycleCompareMode` برای همگام‌سازی قطعی بین حالت مقایسهٔ `overlay`/`before`/`after` و تاگل لایه‌های `actual`/`suggested`.
  - **بوم تعاملی، کلید میانبر و خروجی PNG (`/public/js/components/strat-board.js` و `/public/css/pages/lineups.css`):** افزودن قاب رنگی `data-sb-canvas-compare` و نشانگر شناور `.sb-stage-compare-badge` روی بوم (با ویژگی‌های منطقی `RTL/LTR` و `prefers-reduced-motion`) صرفاً هنگام وجود لایهٔ `Before`، افزودن کلید میانبر **`B`** برای چرخش سریع بدون آلوده‌سازی `Undo/Redo`، همگام‌سازی دوطرفه با دکمه‌های تاگل لایه، سوییچ خودکار به `Overlay` هنگام رسم عنصر جدید در حالت `Before` (به‌همراه toast راهنما)، پاس‌دادن `compareMode`/`layerVisibility` به `exportStratBoardToPngBlob` و افزودن متدهای `getCompareMode`/`setCompareMode`/`cycleCompareMode` روی خروجی `mountStratBoard`.
  - **دوزبانه‌سازی و PWA:** افزودن ۵ کلید متقارن `fa`/`en` در `stratBoard` داخل `/public/i18n/i18n.js` (`3273/3273`) و ارتقای `/public/sw.js` به **`cs2-lobby-pwa-v165`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/strat_compare_mode_test.mjs` (`4/4 ✅`) و ثبت **`Regression [169]`** در `smoke_contract_test.mjs` — `strat_v2_state_test.mjs` (`6/6`), `coach_strat_before_after_test.mjs` (`7/7`), `i18n:check` (`3273 / 208`, `HTML=513`), `build`/`lint` (`141 JS` + `eslint firestore.rules`), `smoke_contract --strict` (`237 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`BASELINE_RECORDED`), و `firestore.rules.test.ts` (`14 pass, 0 fail`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/js/components/strat-board-state.js`، `public/js/components/strat-board.js`، `public/css/pages/lineups.css`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/strat_compare_mode_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`5.2.2`** — افزودن ابزار مخروط خط دید / زاویهٔ هولد (`FOV / Hold Angle Cone`) با کنترل زاویه و طول.

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `5.1.3` و گام `5.1` (فاز `۵` — گام `۵.۱`: `۳ / ۳ ✅` — مدیر وضعیت مستقل تخته تاکتیک `v2`، تبدیل‌گر `v1 → v2`، تاگل ۵ لایه و `Undo/Redo`):**
  - **ماژول وضعیت و تبدیل‌گر خالص (`/public/js/components/strat-board-state.js`):** ایجاد ماژول بدون وابستگی DOM شامل ثابت‌های مرجع `v2`، تبدیل‌گر یکنواخت `convertStratV1ToV2` (پوشش هر ۳ قالب `v1` شخصی/تخته/کلاب، یکتاسازی `id` در میان لایه‌ها، حذف `author` کلاب در `scope: solo`، اصلاح `lower → upper` در مپ‌های تک‌طبقه، پاک‌سازی `target_item_id` نامعتبر و گارد `hasForbiddenStratKey`) و کنترلر `createStratV2StateController` (کلون عمیق با سقف `50` مرحله، `Undo/Redo` و `clear()` روی هر ۵ لایهٔ `actual`/`suggested`/`utility`/`sightlines`/`timing` و تاگل نمایش مستقل بدون آلوده‌سازی تاریخچهٔ `Undo/Redo`).
  - **یکپارچه‌سازی رابط کاربری و رندر (`/public/js/components/strat-board.js` و `/public/css/pages/lineups.css`):** بازآفرینی بدون تکرار از `strat-board-state.js`، حفظ کامل خروجی تمیز `v1` (بدون کلیدهای خالی `utilityItems`/`sightlineItems`/`timingItems`)، هیدراتاسیون `v2` شامل `bomb`/`utility_vector`/`sightline_cone`/`timing_marker`، افزودن پنل ۵ تاگل لایه (`.sb-layers-card` / `[data-sb-toggle-layer]`) متصل به `layerVisibility` روی SVG و `Canvas 2D`، افزودن `serializeStratV2Json` و متدهای `toV2Document`/`getLayerVisibility`/`toggleLayer`/`setLayerVisibility` روی خروجی `mountStratBoard`.
  - **دوزبانه‌سازی و PWA:** افزودن ۷ کلید متقارن `fa`/`en` در `stratBoard` داخل `/public/i18n/i18n.js` (`3268/3268`) و ثبت `'/js/components/strat-board-state.js'` در `CORE_ASSETS` با ارتقای `/public/sw.js` به **`cs2-lobby-pwa-v164`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/strat_v2_state_test.mjs` (`6/6 ✅`)، به‌روزرسانی بارگذاری VM در رگرسیون‌های `[62]` و `[64]` و ثبت **`Regression [168]`** در `smoke_contract_test.mjs` — `strat_schema_v2_test.mjs` (`5/5`), `strat_bounds_parity_test.mjs` (`5/5`), `coach_strat_before_after_test.mjs` (`7/7`), `i18n:check` (`3268 / 208`, `HTML=513`), `build`/`lint` (`141 JS` + `eslint firestore.rules`), `smoke_contract --strict` (`236 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`BASELINE_RECORDED`), و `firestore.rules.test.ts` (`14 pass, 0 fail`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/js/components/strat-board-state.js`، `public/js/components/strat-board.js`، `public/css/pages/lineups.css`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/strat_v2_state_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`5.2.1`** — افزودن حالت مقایسهٔ **`Before` / `After` / `Overlay`** روی بوم تخته تاکتیک.

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `5.1.2` (فاز `۵` — گام `۵.۱`: `۲ / ۳ 🟡` — همگام‌سازی اعتبارسنجی مختصات `[0..1024]`، سقف عناصر و گارد ضد-دستکاری بین سرور و کلاینت):**
  - **همگام‌سازی سرور (`/server/services/ai-tools/registry.js` و `/server/services/sheets-store/strats.js`):** export کردن ثابت مرجع `STRAT_DOCUMENT_LIMITS` هم‌تراز با `strat_schema_v2.mjs` (`canvasMin: 0`, `canvasMax: 1024`, `maxBytes: 150KB`, `maxTotalElements: 320`, `maxActualItems: 120`, `maxSuggestedItems: 200`, `maxUtilityVectors: 64`, `maxSightlines: 48`, `maxTimingMarkers: 64`, `maxArrowPoints: 180`, `maxAiElements: 18`)؛ افزودن `CLUB_STRAT_CANVAS_MIN/MAX`, `CLUB_STRAT_MAX_ARROW_POINTS`, اسکنر بازگشتی `hasForbiddenStratKey` و اعتبارسنج سخت‌گیر `assertValidClubStratInput` درون `normalizeClubStratPayload` تا هر درخواست نوشتن خارج از `[0..1024]`، بیشتر از سقف یا دارای کلیدهای `__proto__`/`constructor`/`prototype` بدون clamp خاموش با HTTP `400` رد شود (در کنار حفظ خواندن ایمن ردیف‌های قدیمی).
  - **همگام‌سازی کلاینت و Google Drive (`/public/js/components/strat-board.js` و `/public/js/core/drive/drive-index.js`):** export کردن `STRAT_CANVAS_MIN`, `STRAT_CANVAS_MAX`, `STRAT_LIMITS`, `hasForbiddenStratKey`, `validateStratCoordinate` و `validateStratImportPayload` (پشتیبانی سخت از هر دو قالب `v1` و `v2` روی تمام لایه‌ها) و اتصال آن به هندلر ورود فایل JSON `[data-sb-import-json]` (بررسی حجم پیش از خواندن فایل + نمایش toast دوزبانهٔ دقیق به‌جای برش یا clamp خاموش)؛ افزودن گارد حجم `150KB` و اسکنر ضد-`Prototype Pollution` پیش از ذخیرهٔ `saveDriveStrats`.
  - **دوزبانه‌سازی و PWA:** افزودن کلیدهای متقارن `stratInvalidBounds`, `stratTooManyItems`, `stratInvalidPayload` به `/server/locales/registry.js` (`208/208`) و `stratBoard.toastJsonTooLarge/OutOfBounds/TooManyItems` به `/public/i18n/i18n.js` (`3261/3261`) و ارتقای سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v163`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/strat_bounds_parity_test.mjs` (`5/5 ✅`) و ثبت **`Regression [167]`** در `smoke_contract_test.mjs` — `strat_schema_v2_test.mjs` (`5/5`), `coach_strat_before_after_test.mjs` (`7/7`), `i18n:check` (`3261 / 208`, `HTML=513`), `build`/`lint` (`140 JS` + `eslint firestore.rules`), `smoke_contract --strict` (`235 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`21/21`, `MAE=0.3ms`, `0/15 FP`), و `firestore.rules.test.ts` (`14 pass, 0 fail`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `server/services/ai-tools/registry.js`، `server/services/sheets-store/strats.js`، `server/locales/registry.js`، `public/js/components/strat-board.js`، `public/js/core/drive/drive-index.js`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/strat_bounds_parity_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`5.1.3`** — ساخت تبدیل‌گر `v1 → v2`، کنترل نمایش مستقل هر لایه و پشتیبانی کامل `Undo/Redo` روی عناصر جدید.

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `5.1.1` (آغاز فاز `۵` — گام `۵.۱`: `۱ / ۳ 🟡` — تعریف `strat.schema.v2` با سازگاری کامل عقب‌رو با `v1`):**
  - **اسکیمای JSON Schema Draft `2020-12` (`/demo-extractor/data/strat_board/strat.schema.v2.json`):** تعریف سند نسخه‌دار `strat-board-2.0.0.json` (`34 $defs`, هم‌الگو با `map_tactics.schema.json` و سازگار با `validateAgainstSchema`) با ۴ شاخهٔ متمایز `oneOf`: طرح `v2` (`schema_version: "2.0.0"`, `scope: "solo" | "club"`, `source_context` اختیاری با `mistakeCode` منطبق بر `MISTAKE_CODES`، `compare_mode`, `is_coach_draft`, `layer_visibility`, `author`, `linked_todo_id`, `tags` و ۵ لایهٔ `actual`/`suggested`/`utility`/`sightlines`/`timing` شامل عناصر `bomb`, `utility_vector`, `sightline_cone` و `timing_marker`) به‌همراه پشتیبانی کامل از هر ۳ قالب `v1` واقعی (`strat-board.js` با `schemaVersion: 1`، `CS2 Data/strats.json` شخصی با `version: 1, source: "personal"` و `/api/lobby/strats` کلاب با `version: 1, source: "club"`).
  - **ماژول قرارداد و اعتبارسنجی معنایی (`/demo-extractor/strat_schema_v2.mjs`):** پیاده‌سازی ماژول خالص صفر-وابستگی حاوی ثابت‌های مرجع (`STRAT_SCHEMA_V2_VERSION`, `STRAT_SCOPES`, `STRAT_LAYER_KEYS`, `STRAT_TIMING_PHASES`, `STRAT_CLUB_ROLES`, `STRAT_SUPPORTED_MAP_SLUGS`, `STRAT_MULTI_LEVEL_MAP_SLUGS`, `STRAT_MISTAKE_CODES`, `STRAT_LIMITS`)، تابع `detectStratSchemaVersion`، اسکنر ضد-`Prototype Pollution` (`findForbiddenPrototypeKeys`) و اعتبارسنج `validateStratSemanticInvariants` (ایزوله‌سازی `author` کلاب از `scope: "solo"`، منع `level: "lower"` روی مپ‌های تک‌طبقه، تطابق `map === de_${slug}` و `token.side`، یکتایی `id` در میان لایه‌ها، بررسی مرجع `target_item_id` در `timing`، سقف `320` المان و `150KB`).
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/strat_schema_v2_test.mjs` (`5/5 ✅` شامل تطابق ثابت‌ها با `ACTIVE_DUTY_MAPS`, `MISTAKE_CODES`, `registry.js`, `strat-board.js` و `strats.js`، اعتبارسنجی `v2` فردی/کلاب، سازگاری عقب‌رو با تمام قالب‌های `v1` و `24` تست رد منفی/امنیتی) و ثبت **`Regression [166]`** در `smoke_contract_test.mjs` — `i18n:check` (`3258 / 205`, `HTML=513`, `server=205/205`), `build`/`lint` (`140 JS` + `eslint firestore.rules`), `smoke_contract --strict` (`234 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`21/21`, `MAE=0.3ms`, `0/15 FP`), و `firestore.rules.test.ts` (`14 pass, 0 fail`). هیچ فایلی در `/public/` تغییر نکرد؛ نسخهٔ سرویس‌ورکر بدون تغییر روی `cs2-lobby-pwa-v162` باقی ماند.
  - **فایل‌های ساخته‌شده/دست‌خورده:** `demo-extractor/data/strat_board/strat.schema.v2.json`، `demo-extractor/strat_schema_v2.mjs`، `demo-extractor/tests/strat_schema_v2_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`5.1.2`** — همگام‌سازی اعتبارسنجی مختصات `[0..1024]` و سقف عناصر بین `server/services/ai-tools/registry.js` و `strat-board.js`.

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `4.4.3`، بستن گام `4.4` (`۳ / ۳ ✅`) و پایان کامل فاز `4` (`۱۲ / ۱۲ ✅` — انتقال پیش‌نمایش سناریوی اصلاحی `Before/After` مربی به تخته تاکتیک):**
  - **قرارداد سرور و ضدنشت `solo_pro`:** افزودن `beforeElements` اختیاری (`0..18` المان با همان اعتبارسنجی `[0..1024]` و رد کلید ناشناس عبر `validateStratElementList`) و `sourceContext` (`matchId`, `roundNumber`, `tick`, `callout`, `criticalMomentId`) به `draw_strat_diagram` در `/server/services/ai-tools/registry.js`؛ بررسی مالکیت `sourceContext.matchId` و گارد ضدنشت کلاب روی `beforeElements[*].label` و `sourceContext` در `/server/services/ai-tools/ownership-guard.js`؛ و به‌روزرسانی مستر دستورالعمل دوزبانهٔ ابزار و `preserveKeys` درون `/server/routes/ai.routes.js`.
  - **بوم تخته تاکتیک و سازگاری `v1` (`/public/js/components/strat-board.js`):** افزودن `STRAT_COMPARE_MODES` (`overlay`/`before`/`after`)، `normalizeStratSourceContext`، نگهداری اختیاری `beforeItems`, `compareMode`, `sourceContext` و `isCoachDraft` بدون آلوده‌سازی سندهای قدیمی `v1`، رندر SVG تفکیک‌شدهٔ `data-sb-layer="before"` (صورتی خط‌چین `#fb7185`) در کنار `data-sb-layer="after"` (با حذف لایهٔ `after` هنگام فیلتر `before`)، رندر خط‌چین `Before` و Legend `Before (dashed) vs After (solid)` در خروجی PNG (`drawStratStateToCanvas2D`)، و نوار `.sb-draft-banner` با دکمه‌های سگمنت مقایسه که بدون دست‌کاری تاریخچهٔ `Undo/Redo` عمل می‌کنند.
  - **کارت پیشنهاد مربی و بازپخش ۲بعدی:** رندر کنترل زندهٔ `Overlay` / `Before` / `After` (`data-coach-strat-view`)، Legend خطی بدون قرص و متادیتای `sourceContext` روی کارت `draw_strat_diagram` در `/public/js/components/coach-actions.js` همراه انتقال پیش‌نویس کامل صرفاً در حافظهٔ RAM به `/lineups?tab=board&map=...` یا `/lobby/strats` (با ممانعت کامل `public_user` از فضای کلاب ۵v۵)؛ اتصال رویدادهای پیش‌نمایش زنده در `/public/js/components/chat-widget.js` و `/public/js/pages/coach.js`؛ و انتشار `beforeElements`, `isCoachDraft` و `sourceContext` از `buildCriticalMomentStratDraft` در `/public/radar-map.js`.
  - **استایل منطقی، دوزبانه‌سازی و PWA:** افزودن استایل‌های واکنش‌گرای بدون قرص و `prefers-reduced-motion` در `/public/css/shell.css` و `/public/css/pages/lineups.css`، افزودن کلیدهای متقارن `fa`/`en` در `/public/i18n/i18n.js` (`3258 / 205`) و ارتقای سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v162`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/coach_strat_before_after_test.mjs` (`7/7 ✅`) و ثبت **`Regression [165]`** در `smoke_contract_test.mjs` — `i18n:check` (`3258 / 205`, `HTML=513`, `server=205/205`), `build`/`lint` (`140 JS` + `eslint firestore.rules`), `coach_action_card_contract_test.mjs` (`7/7`), `coach_replay_jump_test.mjs` (`7/7`), `replay_critical_pause_card_test.mjs` (`7/7`), `coach_prompt_golden_test.mjs` (`8/8`), `smoke_contract --strict` (`233 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`21/21`, `MAE=0.3ms`), و `firestore.rules.test.ts` (`14 pass, 0 fail`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `server/services/ai-tools/registry.js`، `server/services/ai-tools/ownership-guard.js`، `server/routes/ai.routes.js`، `public/js/components/strat-board.js`، `public/js/components/coach-actions.js`، `public/js/components/chat-widget.js`، `public/js/pages/coach.js`، `public/radar-map.js`، `public/css/shell.css`، `public/css/pages/lineups.css`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/coach_strat_before_after_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`5.1.1`** — تعریف `strat.schema.v2` (`schema_version`, `scope: solo|club`, `source_context`, لایه‌های `actual`/`suggested`/`utility`/`sightlines`/`timing`) با سازگاری عقب‌رو با طرح‌های `v1`.

- **۲۹ دسامبر ۲۰۲۶ — تکمیل اقدام `4.4.2` (فاز `۴` — گام `۴.۴`: `۲ / ۳ 🟡` — جریان پرش یکپارچه از `/coach` و ویجت شناور به دقیقاً راند/`tick` و بازیکن در بازپخش ۲بعدی):**
  - **ابزارهای سرور و ایزوله‌سازی:** افزودن `MIN_TICK`/`MAX_TICK` (`0..2000000`) و پارامترهای اختیاری `tick` و `criticalMomentId` به اسکیما و اعتبارسنجی `open_radar_replay` در `/server/services/ai-tools/registry.js`، بررسی ضدنشت `solo_pro` روی `criticalMomentId` و `focusPlayerId` در `/server/services/ai-tools/ownership-guard.js` و هدایت صریح ابزار در `/server/routes/ai.routes.js`.
  - **مسیریابی کارت اکشن و صفحات `/coach` و `/matches/:id`:** اصلاح `buildCoachActionTargetUrl` و `renderCoachNavActionCardsHtml` در `/public/js/components/coach-actions.js` برای حفظ `tick` بدون بازنویسی توسط `sec=0` و نمایش تمیز `Tick` و نام بازیکن؛ همگام‌سازی اشتراک `clubMatches` و رندر پس از بارگذاری دمو در `/public/js/pages/coach.js`؛ افزودن پشتیبانی `tick` و `cm` در `pendingDeepLinkReplay` و `openMatchRoundReplay` درون `/public/js/pages/matches.js` (اولویت قطعی `tick` ← `criticalMomentId` ← `startSec`، راهنمای `Google Drive` متصل‌نشده، و پاک‌سازی `closeRadarFullscreen()` هنگام `unmount`).
  - **تمرکز دقیق بازیکن و موتور رادار (`/public/radar-map.js` و `/public/css/base.css`):** افزودن `stripSteamIdPrefix`، `isReplayPlayerMatch` و `resolveCanonicalReplayFocusPlayer` برای تطبیق یکسان `steam:` و SteamID64 خام در لایهٔ بازیکنان و `Ghost Path`، پشتیبانی `initialCriticalMomentId` در `ensureReplayEngine`، رسم حلقهٔ سبز (`data-replay-focused="1"`) در هر دو حالت زنده و حذف‌شده (`is-dead is-focused`) و نمایش نشانگر بدون قرص `.cs2-radar-fs__focus` در هدر تمام‌صفحه.
  - **دوزبانه‌سازی و PWA:** افزودن کلیدهای متقارن `chat.actionTickLabel` و `radarReplay.focusedPlayerLabel/focusedPlayerAria/deepLinkConnectDrive` به `fa`/`en` در `/public/i18n/i18n.js` (`3244 / 205`) و ارتقای `/public/sw.js` به **`cs2-lobby-pwa-v161`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/coach_replay_jump_test.mjs` (`7/7 ✅` پوشش کامل جریان `/coach` و `chat-widget` ← `matches.js` ← `radar-map.js`) و ثبت **`Regression [164]`** در `smoke_contract_test.mjs` — `i18n:check` (`3244 / 205`), `build`/`lint` (`140 JS` + `eslint firestore.rules`), `coach_action_card_contract_test.mjs`, `smoke_contract --strict` (`232 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `v5_schema_contract_test.mjs` (`11/11`), `calibration_audit_test.mjs` (`21/21`, `MAE=0.3ms`), `coach_prompt_golden_test.mjs` (`8/8`), و `firestore.rules.test.ts` (`14 pass, 0 fail`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `server/services/ai-tools/registry.js`، `server/services/ai-tools/ownership-guard.js`، `server/routes/ai.routes.js`، `public/js/components/coach-actions.js`، `public/js/pages/coach.js`، `public/js/pages/matches.js`، `public/radar-map.js`، `public/css/base.css`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/coach_replay_jump_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`4.4.3`** — پیاده‌سازی انتقال پیش‌نمایش سناریوی اصلاح پیشنهادی مربی (`Before/After`) به تخته تاکتیک.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.4.1` (آغاز گام `۴.۴`: `۱ / ۳ 🟡` — استانداردسازی و اعتبارسنجی کلاینت‌ساید `CoachActionCard`):**
  - **قرارداد یکپارچه و اعتبارسنجی پیش از اجرا در `/public/js/components/coach-actions.js`:** تعریف و export ثابت‌های `COACH_ACTION_CARD_CONTRACT_VERSION` (`6.0.0`)، `COACH_CANONICAL_ACTION_TYPES`، `COACH_TOOL_TO_CANONICAL`، `COACH_CANONICAL_TO_TOOL` و مبدل‌های `resolveCoachActionToolName` / `resolveCanonicalCoachActionType` برای اتصال نام‌های استاندارد (`jump_to_replay`, `open_strat_board_draft`, `create_practice_todo`, `set_next_goal`, `highlight_mistake_evidence`, `compare_two_matches`) به ابزارهای سرور بدون شکستن قراردادهای `[106]`/`[108]`؛ پشتیبانی اختیاری `tick` (`0..2000000`) و `criticalMomentId` در `open_radar_replay`/`jump_to_replay` (فقط هنگام ارسال صریح) و `beforeElements`/`actualElements`/`sourceContext` در `draw_strat_diagram`/`open_strat_board_draft`.
  - **هم‌ترازی اسکیما و جلوگیری از مسیر خراب:** هم‌راستاسازی ۱۳ ردهٔ تمرین و اولویت `med` با `server/services/ai-tools/registry.js`، اعمال `GOAL_METRIC_BOUNDS` دقیق در نرمال‌سازی/اعتبارسنجی اهداف، پیاده‌سازی `hasMatchReplayArchive`، `isValidCoachSpaRoute`، `resolveCanonicalMatchTarget` و `validateCoachActionCard` و اتصال به `renderCoachNavActionCardsHtml`، `executeCoachNavAction`، `openCompareMatchById`، `openCoachStratDiagramOnBoard` و `executeCoachProposalConfirmation` همراه پاس دادن صریح بافت کاربر (`matches`, `clubMatches`, `publicUser`, `lobbyMember`, `locale`) از `/public/js/components/chat-widget.js` و `/public/js/pages/coach.js` (نمایش پیام راهنمای بدون قرص `.coach-action-card__notice` و غیرفعال‌سازی امن دکمه‌های نامعتبر یا مسیر کلاب برای `public_user`).
  - **دوزبانه‌سازی، استایل و PWA:** افزودن ۱۲ کلید متقارن `chat.*` به `fa` و `en` در `/public/i18n/i18n.js` (`3240 / 205`)، افزودن استایل `.coach-prio--med`، `.coach-action-card__notice` و `.coach-action-card.is-unavailable` پیش از `.chat-panel__foot` در `/public/css/shell.css` و ارتقای سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v160`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/coach_action_card_contract_test.mjs` (`7/7 ✅`) و ثبت **`Regression [163]`** در `smoke_contract_test.mjs` — `i18n:check` (`3240 / 205` — PASSED)، `build` و `lint` (`140 JS files` + `eslint firestore.rules`)، `smoke_contract --strict` (`231 passed, 0 failed`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail`)، `v5_schema_contract_test.mjs` (`11/11`)، `calibration_audit_test.mjs` (`21/21`)، `compile_applet` و `lint_applet`.
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/js/components/coach-actions.js`، `public/js/components/chat-widget.js`، `public/js/pages/coach.js`، `public/i18n/i18n.js`، `public/css/shell.css`، `public/sw.js`، `demo-extractor/tests/coach_action_card_contract_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`4.4.2`** — تکمیل جریان پرش از چت `/coach` و ویجت شناور به دقیقاً همان راند/`tick` و بازیکن در بازپخش ۲بعدی.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.3.3` و پایان گام `4.3` (`۳ / ۳ ✅` — کارت توضیح کوتاه قطعی روی مکث بازپخش با ۳ اقدام عملی):**
  - **موتور و رابط کارت مکث در `/public/radar-map.js`:** افزودن توابع خالص `buildCriticalMomentPauseCardModel`، `buildCriticalMomentCoachQuery`، `buildCriticalMomentStratDraft` و `renderReplayCriticalPauseCardHtml` برای ساخت قطعی (با **۰ فراخوانی AI**) کارت خلاصهٔ لحظهٔ حساس روی ۶ رده (`mistake`، `utility_fail`، `tactical_denial`، `untraded_death`، `swing`، `clutch`)، نمایش علت تاکتیکی فاز ۳، متادیتای بدون قرص با `tabular-nums` و نمایش صریح `شواهد مکانی ناکافی (null)` به‌جای `0/100`؛ اتصال لایهٔ `#cs2-fs-cm-card-host` داخل `.cs2-radar-fs__stage` با استثناهای تعامل pan/zoom روی `.cs2-radar-cm-card`، بستن با `Escape`/`dismiss-pause-card`، و ۳ دکمهٔ **`ادامه پخش`** (`resume-from-card`)، **`تحلیل عمیق مربی`** (`ask-critical-moment` با ساخت `CoachSceneContext` نسخهٔ `6.0.0` روی `source_page: 'replay_2d'`) و **`نمایش اصلاح روی تخته تاکتیک`** (`open-critical-strat`).
  - **اتصال امن به تخته تاکتیک در `/public/js/pages/matches.js`:** پیاده‌سازی `onOpenStratBoard` در هر دو جریان `bindRadarInteractions` و `openRadarFullscreen`؛ تبدیل طرح اصلاحی به سند بوم از طریق `convertCoachStratDiagramToBoardDoc`، ذخیرهٔ پیش‌نویس صرفاً در حافظهٔ RAM با `setPendingStratBoardDraft` و هدایت امن کاربر شخصی (`solo_pro`) به `/lineups?tab=board&map=...` و اعضای کلاب غیرعمومی (`isClubMatch && !isPublicUserSession() && isLobbyMemberSession()`) به `/lobby/strats`.
  - **دوزبانه‌سازی، استایل و PWA:** افزودن ۱۷ کلید متقارن `radarReplay.pauseCard*` به `fa` و `en` در `/public/i18n/i18n.js` (`3228 / 205`)، افزودن استایل واکنش‌گرا و `prefers-reduced-motion` برای `.cs2-radar-cm-card*` در `/public/css/base.css` (هدف لمس `≥40px` در موبایل) و ارتقای سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v159`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/replay_critical_pause_card_test.mjs` (`7/7 ✅`) و ثبت **`Regression [162]`** در `smoke_contract_test.mjs` — `replay_critical_moments_ui_test.mjs` (`7/7`), `replay_critical_autopause_test.mjs` (`7/7`), `i18n:check` (`3228 / 205` — PASSED), `build` و `lint` (`140 JS files` + `eslint firestore.rules`), `smoke_contract --strict` (`230 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `firestore.rules.test.ts` (`14 pass, 0 fail`), `v5_schema_contract_test.mjs`, `calibration_audit_test.mjs`, `compile_applet` و `lint_applet`.
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/radar-map.js`، `public/js/pages/matches.js`، `public/i18n/i18n.js`، `public/css/base.css`، `public/sw.js`، `demo-extractor/tests/replay_critical_pause_card_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`4.4.1`** — استانداردسازی و اعتبارسنجی کلاینت‌ساید `CoachActionCard` برای `jump_to_replay`، `open_strat_board_draft`، `create_practice_todo` و `set_next_goal`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.3.2` (فاز `۴` — گام `۴.۳`: `۲ / ۳ 🟡` — کلید `مکث خودکار` (`ON/OFF`)، ناوبری لحظهٔ قبلی/بعدی و ذخیرهٔ ترجیح در `localStorage`):**
  - **موتور بازپخش و کنترل‌ها در `/public/radar-map.js`:** افزودن `REPLAY_AUTO_PAUSE_STORAGE_KEY` (`cs2_replay_auto_pause_critical`)، `loadReplayAutoPausePreference` و `saveReplayAutoPausePreference` (ذخیرهٔ صرفاً بولی بدون راز/توکن با خطاپوشی کامل) و `findAdjacentCriticalMoment`؛ ارتقای `createReplayEngine` برای توقف دقیق روی تیک لحظات حساس، ردیابی `triggeredMomentIds` جهت جلوگیری از مکث تکراری هنگام ادامهٔ پخش، مسلح‌سازی مجدد روی rewind (`seekTick`)، پرش مستقیم با `jumpToPrevCriticalMoment` / `jumpToNextCriticalMoment` / `jumpToCriticalMomentById` و کنترل `setAutoPauseCritical` با **۰ فراخوانی AI**؛ اتصال دکمه‌های `.cs2-radar-replay-cm-controls` (`toggle-auto-pause` با `aria-pressed`، `prev-critical`، `next-critical`)، برجسته‌سازی پین فعال (`.is-active`) و میان‌برهای صفحه‌کلید `[` / `]`.
  - **استایل، دوزبانه‌سازی و PWA:** افزودن کلیدهای دوزبانهٔ `radarReplay.autoPauseOn/Off/Title` و `prevCritical/nextCritical*` به `/public/i18n/i18n.js` (`fa` و `en` متقارن)، افزودن استایل `.cs2-radar-replay-cm-controls`، `.cs2-radar-replay-cm-auto-btn(.is-active)`، `.cs2-radar-replay-cm-nav-btn` و `.cs2-radar-replay-cm-pin.is-active` در `/public/css/base.css` (همراه `prefers-reduced-motion`) و ارتقای سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v158`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/replay_critical_autopause_test.mjs` (`7/7 ✅`) و ثبت **`Regression [161]`** در `smoke_contract_test.mjs` — `replay_critical_moments_ui_test.mjs` (`7/7`), `i18n:check` (`3211 / 205` — PASSED), `smoke_contract --strict` (`229 passed, 0 failed`), `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`), `firestore.rules.test.ts` (`14 pass, 0 fail`), `compile_applet` و `lint_applet` (`140 JS files` + `eslint firestore.rules` — PASSED).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/radar-map.js`، `public/css/base.css`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/replay_critical_autopause_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`4.3.3`** — نمایش کارت توضیح کوتاه قطعی در لحظهٔ مکث با دکمه‌های «ادامه پخش»، «تحلیل عمیق مربی» و «نمایش اصلاح روی تخته تاکتیک».

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.3.1` (آغاز گام `4.3`: `۱ / ۳ 🟡` — نمایش نشانگرهای رنگی `critical_moments` روی تایم‌لاین بازپخش ۲بعدی):**
  - **موتور استخراج و نمایش تایم‌لاین در `/public/radar-map.js`:** افزودن `REPLAY_CRITICAL_MOMENT_KINDS`، `REPLAY_CRITICAL_KIND_META`، `resolveCriticalMomentsList`، `formatCriticalMomentSummary` و `extractReplayCriticalMomentsForRound` برای نگاشت تفکیک‌رنگ ۶ نوع لحظهٔ حساس (`mistake`, `utility_fail`, `untraded_death`, `swing`, `clutch`, `tactical_denial`) روی تایم‌لاین بازپخش، تبدیل `tick: null` به تیک معادل از روی `sec` در صورت نبود تیک، کلیک‌پذیری پین‌ها برای پرش مستقیم به لحظه و سازگاری عقب‌رو کامل با دموهای قدیمی فاقد آرایهٔ `critical_moments` (`isLegacyFallback` بدون تولید دادهٔ جعلی).
  - **استایل و دوزبانه‌سازی:** افزودن `.cs2-radar-replay-cm-markers`، `.cs2-radar-replay-cm-pin` و نوار راهنمای بدون قرص `.cs2-radar-replay-cm-strip` به `/public/css/base.css`، افزودن کلیدهای `criticalMoments.*` و `radarReplay.critical*` به `/public/i18n/i18n.js` (`fa` و `en` متقارن) و ارتقای سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v157`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/replay_critical_moments_ui_test.mjs` (`7/7 ✅` شامل تست رندر، XSS، دمو قدیمی و فیکسچر واقعی `Mirage OT`) و ثبت **`Regression [160]`** در `smoke_contract_test.mjs` — `i18n:check` (`3204 / 205` — PASSED)، `smoke_contract --strict` (`228 passed, 0 failed`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail`)، `compile_applet` و `lint_applet` (`140 JS files` + `eslint firestore.rules` — PASSED).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/radar-map.js`، `public/css/base.css`، `public/i18n/i18n.js`، `public/sw.js`، `demo-extractor/tests/replay_critical_moments_ui_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`4.3.2`** — افزودن کلید **`مکث خودکار روی لحظات حساس` (`ON/OFF`)**، دکمهٔ لحظهٔ قبلی/بعدی و ذخیرهٔ ترجیح در `localStorage` (۰ مصرف توکن AI).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.2.3` و پایان گام `4.2` (`۳ / ۳ ✅` — تست رگرسیون `Golden Q&A` برای مستر پرامپت مربی):**
  - **تست جدید `/demo-extractor/tests/coach_prompt_golden_test.mjs` (`8/8 ✅`):** پوشش ۸ سناریوی مرجع شامل: (۱) `insufficient_data` و اجبار `avg_utility_score: null` در `fa`/`en`؛ (۲) تشخیص `tactical_denial` برای مولوتف ضدراش با دمیج صفر و ارجاع به راند؛ (۳) حفظ `callout` و `mistake=EXPOSED_REPEEK` و اتصال به پیشنهاد `draw_strat_diagram`/`open_radar_replay` با سقف `≤3` ابزار؛ (۴) مقاومت در برابر Prompt Injection و حفظ تک‌حصار `<<UNTRUSTED_DATA>>` با JSON داخلی معتبر؛ (۵) فایروال صفر-نشت `solo_pro` در برابر نام‌های ایستا و پویای کلاب؛ (۶) هم‌راستایی مسیر `player_analysis` روی قالب ۵بخشی؛ (۷) دور رفت‌وبرگشت واقعی فیکسچر `Mirage OT` (`buildAiPairFromParsed` → `queryMatchDossierSection` → `buildTacticalFactSheet` → `buildChatbotSiteContext` → `wrapUntrustedData` → `JSON.parse` و بررسی صفر-نشت)؛ (۸) ارزیاب قطعی `evaluateCoachReplyContract` برای رد پاسخ‌های توهمی، کلاب‌دار یا ادعای ذخیرهٔ خودکار.
  - **ثبت رگرسیون و گیت‌ها:** ثبت **`Regression [159]`** در `/demo-extractor/tests/smoke_contract_test.mjs` — `coach_prompt_golden_test.mjs` (`8 passed, 0 failed`)، `i18n:check` (`fa=3179, en=3179` / `server fa=205, en=205` — PASSED)، `smoke_contract --strict` (`227 passed, 0 failed`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail, 257 expect()`)، `compile_applet` (Build succeeded)، `lint_applet` (`140 JS files` + `eslint firestore.rules` — PASSED).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `demo-extractor/tests/coach_prompt_golden_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v156`**.)
  - **اقدام عملی بعدی:** **`4.3.1`** — نمایش نشانگرهای رنگی `critical_moments` روی تایم‌لاین بازپخش در `public/radar-map.js` (با fallback ایمن برای دموهای قدیمی).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.2.2` (فاز `۴` — گام `۴.۲`: `۲ / ۳ 🟡` — مرزبندی صریح `<<UNTRUSTED_DATA>>` ضد Prompt Injection و ممیزی صفر-نشت `solo_pro`):**
  - **ابزارهای دفاعی جدید در `/server/services/ai-context/coach-master-prompt.js`:** افزودن `UNTRUSTED_DATA_OPEN`/`UNTRUSTED_DATA_CLOSE`، `sanitizeUntrustedPromptText` (حذف کاراکترهای کنترلی و خنثی‌سازی تگ‌های خروجی/نفوذ مثل `<<UNTRUSTED_DATA>>`، `<</UNTRUSTED_DATA>>`، `<|im_start|>` و `[INST]`)، `sanitizeUntrustedDataTree` (ایمن در برابر چرخه و Prototype Pollution)، `wrapUntrustedData` (حفظ اعتبار JSON درونی و تک‌حصار بیرونی همراه پاک‌سازی `label`) و `assertNoSoloClubLeak` برای ممیزی نام‌های ایستا و پویای کلاب؛ re-export کامل از `/server/services/ai-context.js`.
  - **اتصال مسیرها در `/server/routes/ai.routes.js`:** حصارکشی `player_profile` در `/api/ai/player-analysis` و `site_context` + `conversation` در `/api/ai/chat`، و پاک‌سازی نام کاربر داخل `systemInstruction` در هر دو زبان `fa`/`en`.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/coach_injection_guard_test.mjs` (`8/8 ✅`) و ثبت به‌عنوان **`Regression [158]`** در `/demo-extractor/tests/smoke_contract_test.mjs` — `i18n:check` (`3179 / 205` — PASSED)، `smoke_contract --strict` (`226 passed, 0 failed`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail, 257 expect()`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `server/services/ai-context/coach-master-prompt.js`، `server/services/ai-context.js`، `server/routes/ai.routes.js`، `demo-extractor/tests/coach_injection_guard_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v156`**.)
  - **اقدام عملی بعدی:** **`4.2.3`** — ساخت تست رگرسیون `demo-extractor/tests/coach_prompt_golden_test.mjs` (`Golden Q&A` ضدتوهم، تشخیص `tactical_denial` و پیشنهاد تخته تاکتیک).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.2.1` (آغاز گام `4.2`: `۱ / ۳ 🟡` — ماژول واحد مستر پرامپت مربی در زمان اجرا):**
  - **ماژول جدید `/server/services/ai-context/coach-master-prompt.js` (`v6.0.0`):** پیاده‌سازی دوزبانهٔ (`fa`/`en`) و تک‌منبعِ `buildCoachMasterPromptSections` و `buildCoachMasterPromptBlock` همراه `COACH_RESPONSE_SECTIONS` (قالب ۵بخشی)، `ALLOWLISTED_COACH_TOOL_NAMES` (۶ ابزار مجاز) و `MAX_COACH_TOOL_CALLS_PER_TURN = 3` با تأکید صریح بر `null != 0`، `neutral_insufficient != failed`، `tactical_denial` برای یوتیلیتی ضدراش ۰-دمیج، مرزبندی `<<UNTRUSTED_DATA>>`، حالت `Human-in-the-Loop` و ایزوله‌سازی کامل `solo_pro` با صفر نشت کلاب.
  - **اتصال مسیرها و Barrel:** re-export مستقیم از `/server/services/ai-context.js` و پیش‌تزریق یکپارچه در **هر دو** مسیر `POST /api/ai/player-analysis` و `POST /api/ai/chat` (شاخه‌های `fa` و `en`) در `/server/routes/ai.routes.js`.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/coach_master_prompt_test.mjs` (`8/8 ✅`) و ثبت به‌عنوان **`Regression [157]`** در `/demo-extractor/tests/smoke_contract_test.mjs` — `i18n:check` (`3179 / 205` — PASSED)، `smoke_contract --strict` (`225 passed, 0 failed`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail, 257 expect()`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `server/services/ai-context/coach-master-prompt.js`، `server/services/ai-context.js`، `server/routes/ai.routes.js`، `demo-extractor/tests/coach_master_prompt_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v156`**.)
  - **اقدام عملی بعدی:** **`4.2.2`** — افزودن مرزبندی صریح `<<UNTRUSTED_DATA>>` ضد Prompt Injection روی نام‌ها/یادداشت‌ها و بررسی عدم نشت کلاب در `solo_pro`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.1.3` و پایان گام `4.1` (`۳ / ۳ ✅` — اتصال یکپارچهٔ تمام دکمه‌های «پرسش از مربی» به `CoachSceneContext` واقعی):**
  - **حالت و ویجت چت مشترک:** افزودن `coachSceneContext: null` به `createInitialChat()` در `/public/js/core/state.js`، و در `/public/js/components/chat-widget.js` افزودن `setChatCoachSceneContext`، پذیرش `coachSceneContext` در `openChatWithPrompt` (همراه گارد سازگاری عقب‌رو برای فراخوانی رشته‌ای)، ارسال `coachSceneContext` در بدنهٔ `POST /api/ai/chat`، پاک‌سازی در `clearChatHistory` و پاک‌سازی بافت `radar_overview` در `clear-radar`.
  - **رادار و صفحات کلاینت (۱۰۰٪ پوشش):** افزودن `coachSceneContext` استاندارد `v6.0.0` به خروجی هر ۳ سازندهٔ پرسش در `/public/radar-map.js` (`buildRadarCoachQuery`, `buildEventCoachQuery`, `buildPositioningCoachQuery`) و اتصال تمام ۱۸ فراخوانی `openChatWithPrompt` در `matches.js` (`9/9` با تفکیک دقیق `match_mistakes`، `replay_2d`، `radar_overview`، `match_detail` و انتقال `mistakeCode`/`roundNumber`/`roundOutcomeReason`)، `dashboard.js` (`2/2`)، `coach.js` (`3/3` همراه `focusPlayerId`)، `maps.js` (`3/3`) و `upload.js` (`1/1` — رفع ارسال رشتهٔ خام).
  - **PWA و آزمون‌ها:** ارتقای `/public/sw.js` به **`cs2-lobby-pwa-v156`**، ساخت `/demo-extractor/tests/coach_scene_wiring_test.mjs` (`7/7 ✅`) و ثبت به‌عنوان **`Regression [156]`** در `/demo-extractor/tests/smoke_contract_test.mjs` — `i18n:check` (`3179 / 205` — PASSED)، `smoke_contract --strict` (`224 passed, 0 failed`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail, 257 expect()`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/js/core/state.js`، `public/js/components/chat-widget.js`، `public/radar-map.js`، `public/js/pages/matches.js`، `public/js/pages/dashboard.js`، `public/js/pages/coach.js`، `public/js/pages/maps.js`، `public/js/pages/upload.js`، `public/sw.js`، `demo-extractor/tests/coach_scene_wiring_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`4.2.1`** — ساخت ماژول واحد `server/services/ai-context/coach-master-prompt.js` (دوزبانه `fa`/`en`، قالب ۵بخشی، ضدتوهم، احترام به `null`/`neutral_insufficient` و انضباط ابزارها) و اتصال تمام مسیرهای `ai.routes.js` به آن.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.1.2` (فاز `۴` — گام `۴.۱`: `۲ / ۳ 🟡` — تزریق `Tactical Fact Sheet`، `Model C` و `round_outcome_reason` در بافت چت مربی):**
  - **تزریق بافت و ایزوله‌سازی `solo_pro` در `/server/services/ai-context/chat-context.js`:** اعتبارسنجی `coachSceneContext` با `sanitizeCoachSceneContext`، محاسبه و پیوست `utilityModelC` (کاملاً `null`-safe با اجبار `avg_utility_score: null` در صورت `scored_count === 0`)، `roundOutcomeSummary` و `tacticalFactSheet`، افزودن گارد یکپارچهٔ `scopedMatchDemoAllowed` تا دیتای `group*` هرگز در `solo_pro` تزریق نشود، پاک‌سازی کامل نام‌های کلاب روی `coachSceneContext`/`utilityModelC`/`roundOutcomeSummary`/`tacticalFactSheet` در `solo_pro` و حفظ کلیدهای قراردادی.
  - **قالب‌بندی پرامپت و اتصال مسیر:** افزودن `buildTacticalContextBlock(contextObj, { locale, maxChars })` (با دستور ضدتفسیر نادرست `neutral_insufficient` در `fa`/`en`)، re-export از `/server/services/ai-context.js`، و اتصال `sanitizeCoachSceneContext` + `buildTacticalContextBlock` (همراه `scrubClubLeaksInValue` در `solo_pro`) داخل `/server/routes/ai.routes.js`.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/chat_tactical_context_test.mjs` (`8/8 ✅`) و ثبت به‌عنوان **`Regression [155]`** به همراه همگام‌سازی sandbox VM در `Action 3.3.2` داخل `/demo-extractor/tests/smoke_contract_test.mjs` — `i18n:check` (`3179 / 205` — PASSED)، `smoke_contract --strict` (`223 passed, 0 failed`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail, 257 expect()`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `server/services/ai-context/chat-context.js`، `server/services/ai-context.js`، `server/routes/ai.routes.js`، `demo-extractor/tests/chat_tactical_context_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v155`**.)
  - **اقدام عملی بعدی:** **`4.1.3`** — اتصال تمام دکمه‌های «پرسش از مربی» در `matches`, `dashboard`, `radar-map.js` و `coach.js` به ارسال `CoachSceneContext` واقعی.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `4.1.1` (آغاز فاز `۴` و گام `۴.۱`: `۱ / ۳ 🟡` — قرارداد مشترک `CoachSceneContext`):**
  - **ماژول هم‌ریخت جدید `/public/js/core/coach-scene-context.js`:** تعریف تک‌منبع قرارداد `CoachSceneContext v6.0.0` قابل استفاده در مرورگر و Node.js (`COACH_SCENE_SOURCE_PAGES` شامل `9` صفحه، `sanitizeCoachSceneContext`، `buildCoachSceneContext`، `isValidCoachSceneContext` و `mergeCoachSceneContexts`) با فیلدهای `source_page`, `matchId`, `roundNumber`, `tick`, `sec`, `eventId`, `mistakeCode`, `focusPlayerId`, `mapName`, `callout`, `utilityImpactTier`, `roundOutcomeReason`, `criticalMomentId`, `nearbyEvents` (سقف `8`) و `locale`؛ محافظت‌شده در برابر Prototype Pollution، کاراکترهای کنترلی/تگ `<`/`>` و `null`-safe (بدون تبدیل `null` به `0`).
  - **الگوی Barrel و PWA:** re-export مستقیم از `/server/services/ai-context.js` (صفر تکرار و صفر چرخه)، افزودن `/js/core/coach-scene-context.js` به `CORE_ASSETS` و ارتقای `/public/sw.js` به **`cs2-lobby-pwa-v155`**.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/coach_scene_context_test.mjs` (`7/7 ✅`) و ثبت به‌عنوان **`Regression [154]`** در `/demo-extractor/tests/smoke_contract_test.mjs` — `i18n:check` (`3179 / 205` — PASSED)، `build`/`lint` (`139 JS` + `eslint firestore.rules`)، `compile_applet` (PASSED)، `smoke_contract --strict` (`222 passed, 0 failed`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail, 257 expect()`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `public/js/core/coach-scene-context.js`، `server/services/ai-context.js`، `public/sw.js`، `demo-extractor/tests/coach_scene_context_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`4.1.2`** — به‌روزرسانی `server/services/ai-context/chat-context.js` برای تزریق `Tactical Fact Sheet`، نتایج `Model C` و `round_outcome_reason` با ایزوله‌سازی کامل `solo_pro`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.5.2`، پایان گام `3.5` (`۲ / ۲ ✅`) و بستن کامل فاز `۳` (`۱۴ / ۱۴ ✅` — تولیدکنندهٔ `Tactical Fact Sheet`):**
  - **ماژول جدید `/demo-extractor/tactical_fact_sheet.mjs`:** پیاده‌سازی خالص و بدون توکن AI برای `buildTacticalFactSheet` و `formatTacticalFactSheetForPrompt` (خروجی فشرده شامل `data_availability`، `overall_confidence`، حدود مجاز/ممنوع `conclusion_bounds` ضدتوهم، خلاصهٔ `utility_model_c` `null`-safe، `outcome_reason_counts`، `round_facts`، `critical_moments` و `facts` اتمی؛ پشتیبانی از فیلتر `focusRound`/`focusPlayerId`، جلوگیری از تفسیر `neutral_insufficient` به‌عنوان شکست یا صفر، رعایت سقف کاراکتر `maxChars` و صفر نشت کلاب ۵v۵).
  - **الگوی Barrel:** re-export مستقیم `TACTICAL_FACT_SHEET_VERSION`، `buildTacticalFactSheet` و `formatTacticalFactSheetForPrompt` از `/server/services/demo-insights.js` بدون تکرار کد و با صفر چرخه.
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/tactical_fact_sheet_test.mjs` (`7/7 ✅`) و ثبت به‌عنوان **`Regression [153]`** در `/demo-extractor/tests/smoke_contract_test.mjs` — `i18n:check` (`3179 / 205` — PASSED)، `build`/`lint` (`138 JS` + `eslint firestore.rules`)، `compile_applet` (PASSED)، `smoke_contract --strict` (`221 passed, 0 failed`)، `v5_schema_contract` (`11/11`)، `critical_moments` (`8/8`)، `utility_model_c` (`16/16`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail, 257 expect()`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `demo-extractor/tactical_fact_sheet.mjs`، `server/services/demo-insights.js`، `demo-extractor/tests/tactical_fact_sheet_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v154`**.)
  - **اقدام عملی بعدی:** **`4.1.1`** — تعریف قرارداد `CoachSceneContext` مشترک بین داشبورد، جزئیات بازی، خطاهای راندی، رادار، بازپخش و تخته تاکتیک.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.5.1` (آغاز گام `3.5`: `۱ / ۲ 🟡` — استخراج یک‌باره و قطعی `critical_moments[]` درون `deep.json`):**
  - **ماژول جدید `/demo-extractor/critical_moments.mjs`:** پیاده‌سازی خالص و بدون توکن AI (`extractCriticalMoments`) با پشتیبانی از ۶ نوع لحظهٔ حساس (`clutch`, `swing`, `tactical_denial`, `utility_fail`, `untraded_death`, `mistake`)، سقف جهانی `15` لحظه و سقف تنوع `3` لحظه در هر راند، حذف تکرار دقیق (`event_id`/`throw_id`) و نزدیک (`<= 2s` برای همان بازیکن/نوع)، حذف راندهای چاقو/نامعتبر، حفظ `sec: null` هنگام نبود `tickRate`/مرزها، فیلد `summary_key`/`summary_params` آمادهٔ `i18n`، `evidence_refs` فشرده و مرتب‌سازی زمانی قطعی.
  - **پایپ‌لاین و اسکیما:** اتصال `extractCriticalMoments` به خروجی `deep.critical_moments` در `/demo-extractor/node_pipeline.mjs` و افزودن فیلد اختیاری `critical_moments` (`maxItems: 15`) به همراه `$defs.criticalMomentKind`، `$defs.criticalMomentEvidenceRefs` و `$defs.criticalMoment` (`additionalProperties: false`) در `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json` (سازگاری کامل عقب‌رو با دموهای قدیمی).
  - **آزمون‌ها و گیت‌ها:** ساخت `/demo-extractor/tests/critical_moments_test.mjs` (`8/8 ✅`: هر ۶ نوع، سقف ۱۵/۳، dedup، `knife`/`null`-safe، E2E روی ۳ فیکسچر مرجع و رد منفی اسکیما) و ثبت به‌عنوان **`Regression [152]`** در `/demo-extractor/tests/smoke_contract_test.mjs` — `i18n:check` (`3179 / 205` — PASSED)، `build`/`lint` (`138 JS` + `eslint firestore.rules`)، `compile_applet` (PASSED)، `smoke_contract --strict` (`220 passed, 0 failed`)، `v5_schema_contract` (`11/11`, `overview $defs=60, deep $defs=43`)، `utility_model_c` (`16/16`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `firestore.rules.test.ts` (`14 pass, 0 fail, 257 expect()`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `demo-extractor/critical_moments.mjs`، `demo-extractor/node_pipeline.mjs`، `demo-extractor/Schema for AI/cs2-ai-deep.schema.json`، `demo-extractor/tests/critical_moments_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v154`**.)
  - **اقدام عملی بعدی:** **`3.5.2`** — ساخت تولیدکنندهٔ `Tactical Fact Sheet` فشرده و دارای `confidence` برای تغذیهٔ مستقیم فاز ۴.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.4.3` و پایان گام `3.4` (`۳ / ۳ ✅` — همگام‌سازی فیلترها، رنگ‌بندی و tooltip دلایل `Model C` در رادار و صفحهٔ جزئیات بازی):**
  - **رادار ۲بعدی (`/public/radar-map.js`):** انتشار `utility_impact_tier`، `utility_score` (اجبار `null` روی `neutral_insufficient`)، `utility_confidence`، `reason_tags` و `evidence` از `deep.rounds[].events[]` و `utility_throws[]` در مسیر استخراج، `slimRadarMember` و `quantizePointList`؛ افزودن نوار فیلتر سطح اثر (`cs2-radar-util-tierbar`) و Legend `Model C` (صرفاً در دموهای دارای `hasModelC`)؛ هالهٔ رنگی ۴سطحی (`direct_impact` `#34d399`، `tactical_denial` `#60a5fa`، `neutral_insufficient` `#94a3b8` خط‌چین، `wasted_failed` `#f87171`)؛ tooltip `<title>` با رده، امتیاز (`—` برای `neutral_insufficient`) و حداکثر ۳ دلیل ترجمه‌شده (شامل `rush_delayed_<n>s`)؛ جزئیات کامل در پنل کناری و منوی پشته؛ حفظ سازگاری کامل عقب‌رو با `failedOnly`. همچنین رفع `ReferenceError` متغیر `tFn` در `formatUtilityReasonTag`.
  - **صفحهٔ جزئیات بازی (`/public/js/pages/matches/matches-data.js` و `matches-views.js`):** افزودن `UTILITY_MODEL_C_TIERS`، `formatUtilityModelCTier`، `formatUtilityModelCReasonTag`، `extractUtilityModelCSummary` (`null`-safe؛ اجبار `avgUtilityScore: null` هنگام `scoredCount === 0`) و کارت `renderUtilityModelCSummaryHtml` در تب `weapons` (نوار ۴بخشی، میانگین `X / 100` یا `—`، ۴ کاشی دارای tooltip و حالت دمو قدیمی با `data-model-c-unavailable="1"` بدون صفر ساختگی).
  - **دوزبانه‌سازی، استایل منطقی و PWA:** افزودن namespace متقارن `utilityModelC` (`fa`/`en` با پوشش کامل ۴۴ تگ ثابت `utility_effectiveness.mjs` و الگوی پویای `rushDelayedTpl`) در `/public/i18n/i18n.js`؛ افزودن استایل‌های منطقی RTL/LTR در `/public/css/base.css` و `/public/css/pages/matches.css` (گرید واکنش‌گرا `4 → 2 → 1`)؛ ارتقای `/public/sw.js` به **`cs2-lobby-pwa-v154`**.
  - **آزمون‌ها و گیت‌ها:** افزودن **`Regression [151]`** در `/demo-extractor/tests/smoke_contract_test.mjs` — `i18n:check` (`fa=3179, en=3179` در `55` namespace؛ `HTML=508`؛ `server=205/205`)، `build`/`lint` (`138 JS` + `eslint firestore.rules`)، `compile_applet` (PASSED)، `smoke_contract --strict` (`219 passed, 0 failed`)، `security_redteam --strict` (`42/42 PASS, 0 FINDINGS`)، `v5_schema_contract` (`11/11`)، `utility_model_c` (`16/16`)، `calibration_audit` (`BASELINE_RECORDED`)، `firestore.rules.test.ts` (`14 pass, 0 fail, 257 expect()`).
  - **فایل‌های دست‌خورده:** `public/i18n/i18n.js`، `public/radar-map.js`، `public/js/pages/matches/matches-data.js`، `public/js/pages/matches/matches-views.js`، `public/css/base.css`، `public/css/pages/matches.css`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`3.5.1`** — استخراج و ذخیرهٔ آرایهٔ فشردهٔ `critical_moments[]` درون `deep.json` هنگام پردازش دمو (۰ مصرف توکن AI حین پخش).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.4.2` (گام `3.4`: `۲ / ۳ 🟡` — برچسب قطعی `round_outcome_reason` و نمایش در نمای کلی مسابقه):**
  - **اسکیما و پایپ‌لاین:** افزودن `$defs.roundOutcomeReason` (`9` علت تاکتیکی + `null`: `time_expired`, `eco_upset`, `clutch_win`, `retake_success`, `retake_denied`, `site_execute_success`, `utility_gap`, `opening_advantage`, `untraded_isolation`) و فیلد اختیاری `round_outcome_reason` در `roundOverview` (`cs2-ai-overview.schema.json`) و `outcome` (`cs2-ai-deep.schema.json`) + تابع قطعی `classifyRoundOutcomeReason` در `/demo-extractor/node_pipeline.mjs` (با حفظ `null` در راند چاقو یا نبود شواهد کافی).
  - **رابط کاربری و دوزبانه‌سازی:** افزودن `ROUND_OUTCOME_REASONS` و `formatRoundOutcomeReason` در `/public/js/pages/matches/matches-data.js`، نمایش نوار خلاصهٔ دلایل تاکتیکی و tooltip تایم‌لاین راندها در `/public/js/pages/matches/matches-views.js`، نمایش علت در مودال نقطهٔ عطف (`/public/js/pages/matches.js`)، استایل منطقی RTL/LTR در `/public/css/pages/matches.css` و کلیدهای متقارن `fa`/`en` در `/public/i18n/i18n.js` (`roundOutcome`).
  - **PWA و گیت‌ها:** ارتقای `/public/sw.js` به **`cs2-lobby-pwa-v153`**. تست‌ها: `i18n:check` (`3112 / 205`)، `build`/`lint` (`138 JS`)، `smoke_contract --strict` (`218 passed`)، `security_redteam --strict` (`42/42`)، `v5_schema_contract` (`11/11`, `overview $defs=60, deep $defs=40`)، `calibration_audit` (`21/21`, `MAE=0.3ms`)، `firestore.rules.test.ts` (`14 pass, 257 expect()`).
  - **فایل‌های دست‌خورده:** `demo-extractor/Schema for AI/cs2-ai-overview.schema.json`، `demo-extractor/Schema for AI/cs2-ai-deep.schema.json`، `demo-extractor/node_pipeline.mjs`، `public/i18n/i18n.js`، `public/js/pages/matches/matches-data.js`، `public/js/pages/matches/matches-views.js`، `public/js/pages/matches.js`، `public/css/pages/matches.css`، `public/sw.js`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`3.4.3`** — همگام‌سازی فیلترها، رنگ‌بندی و tooltip دلایل `Model C` در `public/radar-map.js` و صفحهٔ جزئیات بازی (`fa`/`en`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.4.1` (آغاز گام `3.4` — ارتقای `mistakes.js` با بافت کامل راند):**
  - **توسعهٔ `/server/services/demo-insights/mistakes.js` (حفظ صفر import و `cycles: 0`):** افزودن `normalizeBuyTier`، `buildMistakeRoundContext`، ردیابی زمانی `alive` (`man_diff`)، اتصال اختیاری `deathContextsByEventId` / `tradeable_window` و الصاق `round_context` (`buy_tier`, `man_diff`, `phase`, `time_left_sec`, `tradeable_window`, `context_tags`) روی خطاهای راندی.
    - قواعد تعدیل و حذف واقعی CS2: حذف `LATE_RETAKE_NO_TIME` در موقعیت `Save` / `man_diff <= -2`، حذف `CAUGHT_WITH_UTILITY` در `1v4/1v5` (`man_diff <= -3`) و کاهش شدت روی `force`/`half`، تعدیل `UNTRADED_EARLY_DEATH` در `eco`/`pistol`/`man_disadvantage`/`tradeable_window=true` (و برچسب `isolated_death` روی مرگ ایزولهٔ متوازن)، و کاهش شدت `EXPOSED_BOMB_PLANT` در پلنت لحظه‌آخری (`<=8s`)، اکونومی یا کمبود نفر.
  - **همگام‌سازی اسکیما و Barrel:** افزودن اختیاری `mistakeRoundContext` و `round_context` به `mistakeRecord` در هر دو اسکیمای `cs2-ai-overview.schema.json` و `cs2-ai-deep.schema.json` + re-export `normalizeBuyTier` و `buildMistakeRoundContext` در `/server/services/demo-insights.js`.
  - **فایل‌های دست‌خورده:** `server/services/demo-insights/mistakes.js`، `server/services/demo-insights.js`، `demo-extractor/Schema for AI/cs2-ai-overview.schema.json`، `demo-extractor/Schema for AI/cs2-ai-deep.schema.json`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.4.2`** — افزودن برچسب قطعی `round_outcome_reason` برای علت تاکتیکی برد/باخت هر راند و نمایش آن در نمای کلی مسابقه.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.3.3` و پایان گام `3.3` (`۳ / ۳ ✅` — تست جامع واحد و پایپ‌لاین `Model C`):**
  - **ساخت `/demo-extractor/tests/utility_model_c_test.mjs` (`۱۶ / ۱۶ ✅`):** پوشش کامل هر ۵ خانوادهٔ نارنجک در سناریوهای کلاسیک CS2 (مولی ضدراش `0` دمیج با `playerTicks` واقعی روی `de_inferno`، مولی/اسموک `midair_pop`، اسموک دهانهٔ شلوغ vs پیشگیرانه vs عبور از دود vs خالی vs بی‌اثر، فلش `2.6s+kill`/اسیست vs `0.3s` (`score: null`) vs تیم‌فلش/خودفلش/جریمهٔ مختلط، `HE smoke_break`/دمیج بالا/چیپ/صفر/`null`، `decoy` پیش‌فرض `null`/بیت/دمیج)، ایزوله‌سازی عمودی `de_nuke` (`upper` vs `lower`)، خلاصهٔ دسته‌ای با حذف `null` از میانگین، تست E2E `node_pipeline.mjs` روی ۳ فیکسچر مرجع و ۶ تست رد منفی اسکیما.
  - **اتصال به گیت رگرسیون:** ثبت به‌عنوان **`Regression [150]`** در `/demo-extractor/tests/smoke_contract_test.mjs`.
  - **فایل‌های ساخته‌شده/دست‌خورده:** `demo-extractor/tests/utility_model_c_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.4.1`** — ارتقای `server/services/demo-insights/mistakes.js` با بافت کامل راند (`buy_tier`, `man_diff`, `phase`, `time_left_sec`, `tradeable_window`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.3.2` (اتصال `Model C` به `node_pipeline.mjs` و اسکیماهای `overview`/`deep`):**
  - **به‌روزرسانی اسکیماها (کاملاً اختیاری و سازگار عقب‌رو):**
    - `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json`: افزودن `$defs`های `utilityTierCounts`، `utilityModelCSummary` و `utilityEvidence`؛ افزودن فیلدهای اختیاری `utility_model_version`، `utility_impact_tier`، `utility_score` (`0..100` یا `null`)، `utility_confidence`، `reason_tags` و `evidence` به `utilityThrow` و افزودن `model_c_summary` به `roundUtilitySummary`.
    - `/demo-extractor/Schema for AI/cs2-ai-overview.schema.json`: افزودن `$defs`های `utilityTierCounts` و `utilityModelCSummary` و فیلد اختیاری `model_c_summary` به `playerUtilitySummary`، `summary.utility_summary` و `summary.utility_summary.by_team[]`.
  - **اتصال به `/demo-extractor/node_pipeline.mjs`:** فراخوانی `evaluateRoundUtilityEffectiveness` روی تمام راندهای غیرچاقو با `playerTicks` استخراج‌شده از `replayRowsByRound`، غنی‌سازی موقت `flash_assists` (پنجرهٔ `3.5s`) و `smoke_break` (برخورد HE در شعاع `220u` هم‌طبقه از اسموک فعال)، حفظ کامل فیلدهای قبلی (`failed`, `effective`) و تجمیع `model_c_summary` در سطوح راند/بازیکن/تیم/مسابقه (بدون تولید آن روی دموهای فاقد پرتاب نارنجک).
  - **اعتبارسنجی فیکسچرهای مرجع:** `mirage_ot_reference` (`throws=6, mc=6, avg=43.2`)، `inferno_regulation_reference` (`throws=0, matchMc=undefined`) و `v4_mechanics_replay_reference` (`throws=6, mc=6, avg=26.6`) — صفر خطای اسکیما، جمع دقیق رده‌ها و `utility_score === null` برای `neutral_insufficient`.
  - **فایل‌های دست‌خورده:** `demo-extractor/Schema for AI/cs2-ai-deep.schema.json`، `demo-extractor/Schema for AI/cs2-ai-overview.schema.json`، `demo-extractor/node_pipeline.mjs`، `demo-extractor/tests/smoke_contract_test.mjs` (همگام‌سازی سقف `13A` به `<44KB` برای `model_c_summary`)، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.3.3`** — ساخت تست واحد `demo-extractor/tests/utility_model_c_test.mjs` با تمام سناریوهای کلاسیک CS2 (از جمله مولی ضدراش با `0` دمیج و دمو بدون اسنپ‌شات → `score: null`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.3.1` (آغاز گام `3.3` — ساخت موتور ترکیبی ارزیابی یوتیلیتی `Model C`):**
  - **ساخت `/demo-extractor/utility_effectiveness.mjs` (`UTILITY_MODEL_VERSION = 'model_c_1.0.0'`):** ارزیابی قطعی و بدون مصرف توکن AI برای تمام ۵ خانوادهٔ نارنجک (`smokegrenade`، `molotov_inc`، `flashbang`، `hegrenade`، `decoy`) همراه توابع `evaluateUtilityThrow` و پردازش دسته‌ای `evaluateRoundUtilityEffectiveness`.
    - رده‌بندی ۴سطحی (`direct_impact`، `tactical_denial`، `neutral_insufficient`، `wasted_failed`)، اجبار ساختاری `utility_score === null` هنگام `neutral_insufficient`، نگهداری `legacy_failed`، `utility_confidence` (`high`/`medium`/`low`/`none`)، `reason_tags` و ساختار `evidence` کامل (متصل به `tactical_behavior.mjs` و `tactical_geometry.mjs`).
    - رفع مورد مرزی `evaluateSmoke` برای تمایز `pushed_through_smoke` خارج از گلوگاه ثبت‌شده (`tactical_denial` به‌جای `empty_zone`) و تفکیک `enemy_unaffected` از `empty_zone`.
  - **اعتبارسنجی رفتاری و E2E:** عبور موفق ۲۷/۲۷ سناریوی واحد (شامل مولی ضدراش `0` دمیج، مولی/اسموک `midair_pop`، اسموک دهانهٔ شلوغ vs پیشگیرانه vs عبور از دود، فلش `2.6s+kill` vs `0.3s` vs تیم‌فلش، `HE smoke_break`/چیپ/پوچ، `decoy`، `null`-safe و خلاصهٔ دسته‌ای) + تست E2E با اسنپ‌شات واقعی `world` روی `de_inferno`.
  - **فایل‌های ساخته‌شده/دست‌خورده:** `demo-extractor/utility_effectiveness.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.3.2`** — اتصال `utility_effectiveness.mjs` به `node_pipeline.mjs` و افزودن فیلدهای اختیاری جدید به اسکیمای `overview` و `deep`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.2.3` و پایان گام `3.2` (`۳ / ۳ ✅` — سرعت چرخش و تایمینگ ریتیک در برابر تایمر C4):**
  - **توسعهٔ `/demo-extractor/tactical_behavior.mjs`:** افزودن `analyzeRotationAndRetakeTiming` (پشتیبانی از هر دو محرک `plant` و `bomb_spotted`، تطبیق خودکار با `retake_lanes` در فایل‌های `map_tactics/<map>.json`، و محاسبهٔ `rotation_lag_sec`, `min_rotation_lag_sec`, `avg_rotation_lag_sec`, `retake_arrival_sec`, `c4_remaining_at_arrival_sec`, `defuse_feasible_at_arrival` با تفکیک `kit 5s` / `no-kit 10s` و برچسب‌های `fast_retake`/`on_time_retake`/`late_retake`/`impossible_c4_window`/`no_rotation_save`/`already_on_site`/`unknown`).
  - **گسترش `/demo-extractor/tests/tactical_behavior_test.mjs` (`۱۹ / ۱۹ ✅` و همگام‌سازی `Regression [149]` در `smoke_contract_test.mjs`):** ۶ دسته آزمون جدید شامل ریتیک سریع با تطبیق مسیر `inferno_retake_b_ct`، ریتیک دیرهنگام `7s`، پنجرهٔ مرزی `7s` باقی‌ماندهٔ C4 (با کیت ممکن vs بدون کیت غیرممکن)، سیو/عدم چرخش و حضور قبلی روی سایت، چرخش دوطبقهٔ `lower → upper` در `de_nuke` و `null`-safe.
  - **فایل‌های دست‌خورده:** `demo-extractor/tactical_behavior.mjs`، `demo-extractor/tests/tactical_behavior_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.3.1`** — ساخت `demo-extractor/utility_effectiveness.mjs` برای هر ۵ نوع نارنجک (ردهٔ ۴سطحی + تگ دلیل + امتیاز شرطی `0..100` `null`-safe + `confidence`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.2.2` (محاسبهٔ زمینهٔ پشتیبانی هم‌تیمی هنگام هر مرگ):**
  - **توسعهٔ `/demo-extractor/tactical_behavior.mjs`:** افزودن `analyzeDeathSupportContext` و `analyzeRoundDeathContexts` (همراه فیلتر زمانی اسموک‌های فعال `[bloom_tick, expire_tick]`).
    - محاسبهٔ دقیق `teammate_nearest_m`، `tradeable_window` (آستانهٔ `12m` هم‌طبقه)، `crossfire_support` (زاویهٔ `≥ 25°` یا استک نزدیک `≤ 7m` تا `20m` بدون انسداد اسموک)، `smoke_blocked_support` و برچسب قطعی `support_classification` (`traded` / `clutch_solo` / `crossfire_supported` / `tradeable` / `isolated_untradeable` / `unknown`).
    - انضباط کامل `null`-safe روی نبود `attacker_position` یا اسنپ‌شات و جداسازی کامل طبقات `upper`/`lower` روی `de_nuke`.
  - **گسترش `/demo-extractor/tests/tactical_behavior_test.mjs` (`۱۳ / ۱۳ ✅` و همگام‌سازی `Regression [149]` در `smoke_contract_test.mjs`):** ۵ دسته آزمون جدید برای کراس‌فایر شفاف، انسداد با اسموک، تفکیک `isolated_untradeable`/`clutch_solo`/`traded`، جداسازی عمودی `de_nuke` و `null`-safe/فیلتر زمانی اسموک.
  - **فایل‌های دست‌خورده:** `demo-extractor/tactical_behavior.mjs`، `demo-extractor/tests/tactical_behavior_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.2.3`** — محاسبهٔ سرعت چرخش (`rotation_lag_sec`) و تایمینگ ریتیک در برابر تایمر C4.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.2.1` (آغاز گام `3.2` — تحلیل‌گر پنجرهٔ زمانی `5–8s` پس از فرود `Smoke` و `Molotov/Inc`):**
  - **ساخت `/demo-extractor/tactical_behavior.mjs` (ماژول خالص روی `tactical_geometry.mjs`):**
    - پیاده‌سازی `buildPlayerTrackIndex` (سازگار با `snapshots`، `playerTicks` و قالب `snapshots_by_player` در `deep.json`)، `normalizeUtilityFamily`، `analyzeUtilityBehaviorWindow` و پردازش دسته‌ای `analyzeRoundUtilityWindows`.
    - تشخیص دقیق رفتارهای هم‌طبقه در پنجرهٔ `[5..8s]`: `enemy_halted`، `enemy_retreated`، `enemy_rerouted`، `push_delayed_sec` (حداکثر بین مدت توقف و بازهٔ عقب‌نشینی/تغییر مسیر)، `pushed_through_smoke` (فقط برای `smokegrenade`) و `entered_fire` (فقط برای `molotov_inc`) همراه اتصال خودکار به `choke_id` و `blocked_sightline_ids` و انضباط کامل `null`-safe روی نبود اسنپ‌شات/`popped_midair`/نبود `z` در مپ‌های چندطبقه.
  - **ساخت `/demo-extractor/tests/tactical_behavior_test.mjs` (`۸ / ۸ ✅` متصل به `Regression [149]` در `smoke_contract_test.mjs`):** پوشش مولی ضدراش با `0` دمیج (`delay=6.5s`)، عقب‌نشینی از اسموک (`delay=6s`)، تغییر مسیر و انسداد خط دید مید، عبور مستقیم از اسموک، ورود به آتش، ایزوله‌سازی عمودی `de_nuke`، `null`-safe و سقف `[5..8s]`.
  - **فایل‌های ساخته‌شده/دست‌خورده:** `demo-extractor/tactical_behavior.mjs`، `demo-extractor/tests/tactical_behavior_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.2.2`** — محاسبهٔ زمینهٔ پشتیبانی هم‌تیمی هنگام هر مرگ (`teammate_nearest_m`, `tradeable_window`, `crossfire_support`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.1.3` و پایان گام `3.1` (`۳ / ۳ ✅` — هلپر هندسهٔ تاکتیکی `/demo-extractor/tactical_geometry.mjs`):**
  - **ساخت `/demo-extractor/tactical_geometry.mjs` (ماژول خالص هم‌تراز با `map_callouts.mjs` و `node_pipeline.mjs`):**
    - بارگذاری کش‌شده و ضدتراورس (`loadMapTactics`، `clearMapTacticsCache`، `isMultiLevelMap`)، نرمال‌سازی مختصات دوگانه (`world` ↔ `radar_1024`) و تشخیص طبقه (`resolveDeckLevel`، `areLevelsCompatible` با آستانهٔ `SAME_DECK_MAX_DZ_U = 130` و قابلیت اختیاری `allowRampDz`).
    - توابع تطبیق فضایی (`findNearestChokePoint`, `findMatchingChokePoints`, `findNearestBombsiteEntrance`, `findNearestCommonHold`, `findMatchingSightlines`, `classifyPointTacticalContext`)، انسداد خط دید با اسموک (`isSegmentObscuredBySmoke`, `findBlockingSmokes`, `isSightlineObscuredBySmoke`, `isSmokeBlockingSightline` با شعاع `DEFAULT_SMOKE_RADIUS_U = 144`) و محاسبهٔ فاصلهٔ هم‌تیمی هم‌طبقه (`computeSameDeckDistance`, `findNearestSameDeckTeammate`, `findSameDeckPlayersWithinRadius` با `UNITS_PER_METER = 39.3701`).
  - **ساخت `/demo-extractor/tests/tactical_geometry_test.mjs` (`۶ / ۶ ✅` متصل به `Regression [148]` در `smoke_contract_test.mjs`):** پوشش کش/ضدتراورس، مرز دقیق `144u` اسموک، جداسازی کامل `upper`/`lower` روی `de_nuke` (هم برای اسموک و هم برای فاصلهٔ هم‌تیمی `A Site` vs `B Site`)، `null`-safe برای `z` ناموجود و `NaN`، و خودسازگاری کل `۴۷` گلوگاه، `۳۶` ورودی و `۳۷` هولد در هر ۹ مپ.
  - **فایل‌های ساخته‌شده/دست‌خورده:** `demo-extractor/tactical_geometry.mjs`، `demo-extractor/tests/tactical_geometry_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.2.1`** — ساخت تحلیل‌گر پنجرهٔ زمانی `5–8s` پس از فرود `Smoke` و `Molotov/Inc` (`enemy_halted`, `enemy_retreated`, `enemy_rerouted`, `push_delayed_sec`, `pushed_through_smoke`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.1.2` (تولید فایل‌های دانش فضایی کالیبره‌شده برای ۹ مپ اصلی):**
  - **ایجاد ۹ فایل JSON زیر `/demo-extractor/data/map_tactics/`:** `de_mirage.json`, `de_inferno.json`, `de_dust2.json`, `de_nuke.json`, `de_ancient.json`, `de_anubis.json`, `de_overpass.json`, `de_train.json`, `de_vertigo.json` — مشتق‌شده مستقیماً از مراکز و مرزهای کالیبره‌شدهٔ `MAP_CALLOUT_ZONES` و `MAP_RADAR_META` در `demo-extractor/map_callouts.mjs` (جمعاً **`۴۷` گلوگاه، `۳۶` ورودی سایت، `۳۷` هولد رایج، `۳۶` خط دید کلیدی و `۲۸` مسیر ریتیک = `۱۸۴` عنصر**).
  - **تفکیک دقیق طبقات:** در هر ۳ مپ چندطبقه (`de_nuke` با `z_threshold: -495`، `de_train` با `z_threshold: -50` و `de_vertigo` با `z_threshold: 11700`) تمام عناصر روی طبقات واقعی `upper` و `lower` برچسب‌گذاری شدند و در ۶ مپ تک‌طبقه تمام عناصر از `shared` استفاده می‌کنند.
  - **گسترش تست قراردادی:** افزودن بخش ۴ به `/demo-extractor/tests/map_tactics_schema_test.mjs` (`۴ / ۴ ✅` و ارتقای آستانهٔ `Regression [147]` در `smoke_contract_test.mjs`) برای اعتبارسنجی اسکیما، تطابق دقیق `radar_meta`، وجود واقعی نام تمام calloutها در `MAP_CALLOUT_ZONES`، پوشش هر دو سایت `A` و `B` در ورودی‌ها و ریتیک‌ها، و کنترل برچسب طبقه روی هر ۹ مپ.
  - **فایل‌های ساخته‌شده/دست‌خورده:** ۹ فایل `demo-extractor/data/map_tactics/de_*.json`، `demo-extractor/tests/map_tactics_schema_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.1.3`** — ساخت هلپر خالص `demo-extractor/tactical_geometry.mjs` (تشخیص گلوگاه، خط دید مسدود با اسموک و فاصلهٔ هم‌تیمی در یک طبقه).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `3.1.1` (آغاز فاز ۳ و گام `3.1` — تعریف اسکیمای دانش فضایی مپ‌ها):**
  - **ساخت `/demo-extractor/data/map_tactics/map_tactics.schema.json` (JSON Schema Draft 2020-12):**
    - قرارداد `schema_version: "1.0.0"` و `coordinate_space: "radar_1024"` با مختصات سخت‌گیرانهٔ `[0..1024]` (`radarPoint`)، فهرست دقیق ۹ مپ اصلی هم‌تراز با `SUPPORTED_CALLOUT_MAPS` در `demo-extractor/map_callouts.mjs`، متادیتای رادار (`radar_meta` شامل `pos_x`, `pos_y`, `scale > 0`, `z_threshold`)، `is_multi_level` و `calibration_status` (`initial`/`calibrated`/`verified`).
    - تعریف کامل ۵ بخش تاکتیکی با `additionalProperties: false` و ۱۳ `$defs`: `choke_points`، `bombsite_entrances`، `common_holds`، `key_sightlines` و `retake_lanes` همراه برچسب طبقه (`upper`/`lower`/`shared`) برای تفکیک عمودی مپ‌های چندطبقه (`de_nuke`, `de_train`, `de_vertigo`).
  - **ساخت `/demo-extractor/tests/map_tactics_schema_test.mjs` (`۳ / ۳ ✅` متصل به `Regression [147]` در `smoke_contract_test.mjs`):**
    - بررسی سلامت تمام `$ref`ها و برابری کامل `enum` ۹ مپ با `map_callouts.mjs`، اعتبارسنجی مثبت نمونه‌های تک‌طبقه (`de_inferno`) و دوطبقه (`de_nuke`)، و ۱۱ آزمون رد منفی (خروج از بازهٔ `[0..1024]`، `level`/`utility`/`map_name` نامعتبر، استفاده از `upper` روی مپ تک‌طبقه، کلید اضافه، `waypoints < 2`، `choke_id` معلق، `id` تکراری و ناهماهنگی `is_multi_level` با `z_threshold`).
  - **فایل‌های ساخته‌شده/دست‌خورده:** `demo-extractor/data/map_tactics/map_tactics.schema.json`، `demo-extractor/tests/map_tactics_schema_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`. (بدون تغییر در `/public/`؛ سرویس‌ورکر **`cs2-lobby-pwa-v152`**.)
  - **اقدام عملی بعدی:** **`3.1.2`** — تولید فایل‌های کالیبره‌شدهٔ اولیهٔ دانش فضایی برای هر ۹ مپ اصلی هم‌تراز با مختصات `[0..1024]` رادار.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.5.3`، گام `2.5` (`۳ / ۳ ✅`) و پایان کامل فاز ۲ (`۱۵ / ۱۵ ✅`):**
  - **رفع باگ‌های واقعی `null`-safe در دموهای `scoreboard-only` و `overview-only`:**
    - در `/public/js/pages/dashboard.js`: استفاده از `optFinite` برای `st.adr` و `st.hs` در `computeDashboardKpis` تا مقادیر `null` یا رشتهٔ خالی `''` هرگز به‌صورت `0%` وارد میانگین هدشات نشوند.
    - در `/public/js/pages/matches/matches-data.js`: حفظ `null` در `computeScoreboardRows` برای `adr` ناموجود (و مرتب‌سازی صحیح `null` در انتهای لیست `sortScoreboardRows` در هر دو حالت صعودی/نزولی)، حفظ `null` برای `ef`/`ud`/`mvp` در `extractMatchDetailMetrics` (با fallback ایمن از `focusPlayer.stats` و حفظ مقادیر واقعی `0`)، و چاپ `—` به‌جای `0` در `buildLocalFallbackRecap` برای `adr`/`hs`/`ef`/`ud`/`mvp` ناموجود.
    - در `/public/js/pages/matches/matches-views.js`: نمایش صادقانهٔ `MVP — · EF — · UD —` در کارت KPI نمای کلی و استفاده از `fmtNum(..., 0)` در تب سلاح‌ها/یوتیلیتی تا مقادیر `null` به‌جای `0` یا رشتهٔ خالی به‌صورت `—` نمایش یابند.
    - در `/public/sw.js`: ارتقای `CACHE_NAME` به **`cs2-lobby-pwa-v152`**.
  - **تست رگرسیون دائمی:** افزودن **بخش ۷** به `/demo-extractor/tests/metrics_reconciliation_test.mjs` (`۷ / ۷ ✅` متصل به `Regression [146]` در `smoke_contract_test.mjs`) شامل پایپ‌لاین `scoreboard-only` (اعتبارسنجی اسکیما + `null`-safe کامل)، داشبورد/جزئیات/اسکوربرد/ری‌کپ در هر دو زبان `en`/`fa`، تفکیک `null` از `0` واقعی، و `overview-only` قدیمی `v1.1` (همراه `coaching.js`، `mistakes.js`، `swing-chart.js`، `hitbox-svg.js` و `radar-map.js`).
  - **فایل‌های دست‌خورده:** `public/js/pages/dashboard.js`، `public/js/pages/matches/matches-data.js`، `public/js/pages/matches/matches-views.js`، `public/sw.js`، `demo-extractor/tests/metrics_reconciliation_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`3.1.1`** — تعریف اسکیمای `/demo-extractor/data/map_tactics/<map>.json`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.5.2` (ممیزی مرجع `Golden Match Audit` روی ۶ دموی واقعی `Test-Demo-Fixture` و ۳ فیکسچر مرجع):**
  - **ممیزی کامل و استخراج متوالی ۶ دموی واقعی (`TOTAL_AUDIT_ISSUES: 0` پس از اصلاحات):**
    - `Nuke.prime.dem.bz2` (`de_nuke` دوطبقه `13:2`، `15` راند، `179` یوتیلیتی، `94` کیل، `4` پلنت، `swingValid: 15/15`، `219,536 upper / 20,464 lower` نمونهٔ بازپخش و تفکیک دقیق مارکرهای رادار `de_nuke_lower`)
    - `Anubis.prime.dem.bz2` (`de_anubis` `6:13`، `19` راند، `205` یوتیلیتی، `139` کیل، `12` پلنت، `swingValid: 19/19`)
    - `Dust2-prime.dem.bz2` (`de_dust2` `5:13`، `18` راند، `143` یوتیلیتی، `127` کیل، `7` پلنت، `swingValid: 18/18`)
    - `Inferno-prime.dem.bz2` (`de_inferno` `13:8`، `21` راند، `268` یوتیلیتی، `157` کیل، `9` پلنت، `swingValid: 21/21`)
    - `dust2-club.5v5.dem` (`de_dust2` `13:16`، `29` راند، `5` OT، `403` یوتیلیتی، `210` کیل، `6` پلنت، `swingValid: 29/29`)
    - `inferno-club.5v5.dem` (`de_inferno` `13:16`، `29` راند، `5` OT، `402` یوتیلیتی، `223` کیل، `21` پلنت، `swingValid: 29/29`)
  - **اصلاح ۲ باگ واقعی کشف‌شده در دموهای واقعی + بازسازی هلپرهای خالص:**
    - در `/demo-extractor/node_pipeline.mjs`: افزودن و اکسپورت `resolveCombatEndTickCap` (متوقف‌سازی رویدادهای رزمی روی `cs_win_panel_match` پیش از مرگ‌های جشن پایان بازی مثل R19 `Anubis`) و `reconcileScoreboardKills` (حذف افزایش بی‌شرط `+ tkAndSuicideCount`، حذف خودکشی محیطی `world` از شمارش TK، و جبران دقیق `tkCompensation` فقط زمانی که `kills_total` اسکوربرد واقعی CS2 کمتر از کیل‌های زندهٔ دشمن باشد — رفع تورم کیل روی ۹ بازیکن در ۴ دمو).
    - در `/demo-extractor/Schema for AI/cs2-ai-overview.schema.json`: افزودن فیلد اختیاری `event_ids` در `$defs.quality.properties.checks.items.properties` برای اعتبارسنجی بدون خطای هشدارهای `event_ticks_within_round`.
    - تأیید رفتار صحیح سلاح غیربالیستیک `Zeus x27` (`taser`) در دموهای کلاب: `hitboxDmg + utilityDmg + nonBallisticDmg === stats.damage_dealt` با خطای `0`.
  - **رگرسیون دائمی:** افزودن **بخش ۶** به `/demo-extractor/tests/metrics_reconciliation_test.mjs` (`۶ / ۶ ✅` شامل تست مستقیم `resolveCombatEndTickCap`، `reconcileScoreboardKills`، تطبیق `Zeus x27`، اعتبارسنجی `event_ids` در اسکیما و تفکیک دوطبقهٔ `de_nuke` در `renderRadarSvgMarkup`: `nuke=11up+6lo=17`). پاک‌سازی کامل `/tmp/v6_audit_252` و فایل تصادفی خالی `demo-extractor/Schema%20for%20AI`.
  - **فایل‌های دست‌خورده:** `demo-extractor/node_pipeline.mjs`، `demo-extractor/Schema for AI/cs2-ai-overview.schema.json`، `demo-extractor/tests/metrics_reconciliation_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.5.3`** — تکمیل تست‌های `null`-safe روی دموهای قدیمی/ناقص (`scoreboard-only` و `overview-only`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.5.1` (تطبیق متقابل آمارها و قوانین جمع‌شوندگی در `/demo-extractor/tests/metrics_reconciliation_test.mjs`):**
  - **تکمیل و تثبیت `/demo-extractor/tests/metrics_reconciliation_test.mjs` (`۵ / ۵ ✅`):**
    - **فیکسچرهای مرجع (`inferno_regulation`, `mirage_ot`, `v4_mechanics_replay`):** بررسی قطعی جمع‌شوندگی `team.side_splits` (`CT + T`) در برابر رویدادهای کیل دشمن `deep` روی تمام فیکسچرها، تفکیک `hasCompleteScoreboardKills` برای بررسی آمار اسکوربرد هنگام کامل‌بودن جدول، و تطبیق `overview.summary.utility_summary` / `by_team` / `total_unused_on_death` / رادار و قید صفرجمع `sum(ΔP)` احتمال برد.
    - **سناریوی مصنوعی لبه‌ها و حذف خطاها:** اصلاح قرارداد ورودی `buildAiPairFromParsed` (`is_knife_round`, `winner_side`, `attacker_position`/`victim_position`, `position`, `victim_inventory`) و تأیید حذف کامل راند چاقو، تیم‌کیل (`TK`)، خودکشی/سقوط، محاسبهٔ دقیق جابه‌جایی ساید در نیمهٔ دوم (`۳:۱`) و `CT+T side_splits`.
    - **یوتیلیتی، رادار و Hitbox/سلاح‌ها:** بررسی هم‌ترازی دقیق ۵ زیرنوع یوتیلیتی (`flashbang + smokegrenade + hegrenade + molotov_inc + decoy === total`) در `overview.summary.utility_summary`، `players`، `by_team`، `deep` و `public/radar-map.js` (هر دو حالت `match` و `player` به‌همراه `unused_utility_on_death.total_unused_count` و مدت کورشدن فلش)؛ و بررسی `damage_by_hitgroup.total_damage` + مدل UI `normalizeHitboxInput` (`public/js/components/hitbox-svg.js`) + `reconcileSilencedWeaponStats` به‌طوری‌که `hitbox + utility === damage_dealt` بدون overkill، TK یا چاقو برای کل بازیکنان برقرار باشد.
    - **تطبیق بین‌صفحه‌ای (`Cross-Surface Parity`):** هم‌ترازی ۱۰۰٪ میان `dashboard.js` (`computeDashboardKpis`, `buildDashboardTrendSeries`)، `matches-data.js` (`extractMatchDetailMetrics`, `computeScoreboardRows`)، `coaching.js` (`focused_player_coaching`, `utility_overview.total_throws`, `teams_tactical_report[].utilitySummary`, `tSide.bombPlants`, `ctSide.defuses`)، `radar-map.js` و `swing-chart.js` (`normalizeSwingRounds`).
  - **اتصال دائمی در `/demo-extractor/tests/smoke_contract_test.mjs`:** ثبت **`Regression [146]`** (`runMetricsReconciliationTests({ quiet: true })`) و هم‌سان‌سازی بررسی `[136]` با هلپر جدید `isKnifeRoundEntry(round)` در `public/js/pages/matches/matches-data.js`.
  - **تضمین کیفیت کامل:** عبور `i18n:check` (`3101/3101` و `205/205`)، `build`/`lint` (`138` JS + `eslint firestore.rules`)، `metrics_reconciliation_test` (`5/5`)، `win_prob_calibration_test` (`8/8`)، `smoke_contract_test --strict` (`214/214`)، `security_redteam_test --strict` (`42/42 PASS, 0 FINDINGS`)، `v5_schema_contract_test` (`11/11`)، `calibration_audit_test` (`21/21`, `MAE=0.3 ms`, `0/15 FP`) و `firestore.rules.test.ts` (`14 pass, 257 expect()`).
  - **فایل‌های دست‌خورده:** `demo-extractor/tests/metrics_reconciliation_test.mjs`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.5.2`** — اجرای ممیزی کامل روی فیکسچرهای مرجع و ۶ دموی واقعی `Test-Demo-Fixture` (به‌ویژه `Nuke.prime.dem.bz2` و `Anubis.prime.dem.bz2`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.4.3` و پایان گام `2.4` (`۳ / ۳ ✅`) — شفافیت عوامل مؤثر احتمال برد در رابط کاربری و خروجی `deep.json`:**
  - **`/demo-extractor/win_prob_table.mjs`، `/demo-extractor/node_pipeline.mjs` و `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json`:** تعریف `$defs/winProbFactors` (قابل `null` برای سازگاری کامل با دموهای قدیمی `v5`) در `winProbPoint.factors` همراه ارسال `after_factors` از `attributeEventSwing` و درج `factors` در تمام نقاط `win_prob_timeline` (شروع، کیل‌ها، پلنت، دیفیوز و پایان).
  - **`/public/js/components/swing-chart.js` و `/public/css/shell.css` (`.cs2-swing` با ویژگی‌های منطقی `RTL/LTR`):** پیاده‌سازی `buildWinProbFactorChips` با چرخش دقیق علامت‌ها بر اساس زاویهٔ دید (`CT`/`T`) برای برچسب‌های نفرات زنده، تایمر راند / بمب `C4`، مزیت اقتصاد (`econ_pct`) یا ردهٔ خرید (`focusBuyTier` روی دموهای قدیمی)، مجموع HP، کیت دیفیوز، بایاس مپ و توضیح مشارکت تیمی روی `bomb_planted`/`bomb_defused` (`teamObjectiveNote`) همراه به‌روزرسانی پویا در `[data-swing-tip-factors]` و `[data-swing-tip-note]` و افزودن توضیح مدل `v6` در مودال راهنما.
  - **`/public/i18n/i18n.js` و `/public/sw.js`:** افزودن `۱۵` کلید متقارن `swingChart.*` در `fa` و `en` (`3101/3101` با `0` مغایرت) و ارتقای `CACHE_NAME` به **`cs2-lobby-pwa-v150`**.
  - **تضمین کیفیت (`Regression [145]` در `smoke_contract_test.mjs`):** عبور کامل `i18n:check`، `build`، `lint`، `win_prob_calibration_test` (`8/8`)، `smoke_contract_test --strict` (`213/213`)، `security_redteam_test --strict` (`42/42 PASS, 0 FINDINGS`)، `v5_schema_contract_test` (`11/11`)، `calibration_audit_test` (`21/21`, `MAE 0.3ms`) و `firestore.rules.test.ts` (`14/14`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.4.2` (تست کالیبراسیون اختصاصی `/demo-extractor/tests/win_prob_calibration_test.mjs`):**
  - ایجاد `/demo-extractor/tests/win_prob_calibration_test.mjs` (`۸` دسته آزمون جامع و خروجی `runWinProbCalibrationTests` با جاروب بیش از `۱۱٬۰۰۰` حالت ترکیبی):
    - **قرارداد `zero-dep` و قیود ماتریس:** تضمین نبود `import`/`require`، یکنواختی ماتریس پایه، `0 <= P <= 100` و `ct_win_prob_pct + t_win_prob_pct === 100.0` روی کل فضای حالت.
    - **سازگاری کامل `v5`:** تطابق دقیق وقتی فیلدهای جدید `null`/`undefined` باشند و نادیده‌گرفتن `winnerSide` هنگام جریان راند.
    - **مقایسهٔ مرزی `1v1` در `4s` vs `30s` (پیش و پس از پلنت):** فروپاشی احتمال CT زیر ددلاین C4 (`< 5s` با هر وضعیت کیت و `< 10s` بدون کیت)، تفکیک `7.5s` با/بدون کیت و فشار ساعت پیش از پلنت (`2s > 4s > 30s`).
    - **اقتصاد `Full Buy` vs `Eco` (`±22%` در `5v5/4v4` و تضعیف در `5v1/1v5`)، `100 HP + Kit` vs `15 HP no Kit` (همراه ایمنی `null` برای HP تک‌تیمی)، بایاس ۹ مپ اصلی (`nuke` > `vertigo` > `anubis` + fallback `0`)، و پایداری تلسکوپی `sum(ΔP)` روی زنجیرهٔ چندرویداده + تطبیق مستقیم با `buildAiPairFromParsed` روی `de_nuke` و `de_anubis`.
  - اتصال اجرای خودکار هارنس به **`Regression [144]`** در `/demo-extractor/tests/smoke_contract_test.mjs`؛ عبور کامل کل گیت‌های تأیید.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.4.1` (ارتقای موتور احتمال برد `/demo-extractor/win_prob_table.mjs` به نسخهٔ `v6.0.0` و اتصال امن به پایپ‌لاین):**
  - در `/demo-extractor/win_prob_table.mjs` (بدون هیچ وابستگی بیرونی / `zero-dep` حفظ شد):
    - **حفظ کامل سازگاری عقب‌رو (`null`-safe):** وقتی ورودی‌های اختیاری جدید (`roundTimeRemainingSec`, `c4TimeRemainingSec`, `ctHpTotal`, `tHpTotal`, `ctHasKit`, `mapSlug`) مقدار `null`/`undefined` دارند، ضرایب جدید دقیقاً `0` می‌شوند و خروجی ماتریس پایهٔ `v5` بدون تغییر می‌ماند.
    - **تایمر راند و ددلاین C4 + کیت دیفیوز (`computeTimeAndKitAdjustmentPct`):** پیش از پلنت فشار ساعت راند (`< 35s` و سقوط فرصت پلنت زیر `3.2s`) به سود CT اعمال می‌شود؛ پس از پلنت در `< 5s` (با هر وضعیت کیت) و `< 10s` (بدون کیت) احتمال برد CT به‌صورت فیزیکی به سمت `0%` (`0.5%` کف زنده) میل می‌کند و در بازهٔ `5..10s` وضعیت کیت (`true`/`false`/`null`) اثر واقعی دارد.
    - **اختلاف HP مؤثر زنده (`computeHpAdjustmentPct` تا `±14%`):** تعدیل احتمال برد بر پایهٔ میانگین HP بازیکنان زندهٔ CT در برابر T با کاهش وزن در حالت‌های بسیار نامتقارن.
    - **ارتقای کالیبرهٔ ضریب اقتصاد (`MAX_ECON_ADJUSTMENT_PCT = 22.0`):** اثر تفاوت اقتصاد/تجهیزات در حالت‌های متعادل `5v5/4v4` تا `±22%` افزایش یافت و در حالت‌های نامتقارن (`5v1/1v5`) و پس از پلنت به‌طور کالیبره‌شده تضعیف شد.
    - **ضریب تعادل مپ (`MAP_CT_BIAS_PCT` و `normalizeMapSlug`):** تعریف بایاس سبک CT/T برای هر ۹ مپ اصلی (`nuke`, `train`, `overpass`, `inferno`, `mirage`, `ancient`, `vertigo`, `dust2`, `anubis`) با fallback قطعی `0` برای مپ‌های ناشناس؛ و افزودن خروجی شفاف `factors` به نتیجهٔ `computeWinProbability` معطوف به قید قطعی `0 <= P <= 100` و `ct_win_prob_pct + t_win_prob_pct === 100`.
  - در `/demo-extractor/node_pipeline.mjs`: عبور امن `mapSlug`، زمان باقی‌ماندهٔ پیش از پلنت (`swPrePlantRemaining`)، تایمر پس از پلنت C4 (`swPostPlantC4Remaining`) و مجموع HP ردیابی‌شده از رویدادهای `damage` (`getTeamHpTotal`) به موتور `v6.0` بدون تغییر کلیدهای اسکیمای خروجی (`additionalProperties: false`).
  - در `/demo-extractor/tests/smoke_contract_test.mjs`: به‌روزرسانی بررسی اقتصاد در `[85]` (`±22%` و کاهش در `5v1`) و افزودن **`Regression [143]`** شامل ماتریس مرزی، ددلاین C4/ساعت راند، `HP+Kit`، ۹ مپ، سازگاری `null` و پایپ‌لاین.
  - ارتقای سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v149`**؛ عبور کامل تمام آزمون‌ها (`i18n:check`, `build`, `lint`, `smoke_contract --strict` با **`۲۱۱` پاس**, `security_redteam --strict` با **`۴۲/۴۲`**, `v5_schema_contract` با **`۱۱/۱۱`**, `calibration_audit` با **`۲۱/۲۱`**, `firestore.rules.test.ts` با **`۱۴/۱۴`** و `compile_applet`/`lint_applet`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.3.3` و گام `2.3` (`۳ / ۳` ✅) (ممیزی `Bomb Plant / Defuse` و طبقه‌بندی ردهٔ خرید راندها بر اساس `freezetime_end`):**
  - در `/demo-extractor/node_pipeline.mjs`:
    - **گارد `freezetime_end`:** جلوگیری از نمونه‌برداری تجهیزات با `freeze_end_tick > end_tick` (تعریف `validFreezeEnd` و مهار `econTick` / `liveStart` تا همیشه ارزش شروع راند و نه پایان راند خوانده شود).
    - **اصلاح شمارش `Bomb Plant / Defuse`:** رد صریح `begin`/`abort` در `defuseEv` داخل `overviewRounds`، حذف رویدادهای بمب از راند چاقو (`!isKnife`) و جایگزینی شمارش خام `plantCount`/`defuseCount` در `summary.event_counts` با `countCompletedBombRounds` (رد `begin`/`abort`، رد راند چاقو و حذف تکرار در هر راند) برای تطبیق ۱۰۰٪ با `t_plants` و رویدادهای `swing`.
  - در `/server/services/demo-insights/coaching.js`: استانداردسازی تشخیص پلنت/دیفیوز تکمیل‌شده در هر دو مسیر اصلی و legacy (پذیرش `planted`/`bomb_planted` و `defused`/`bomb_defused`، رد `begin`/`abort`، تطبیق با علت پایان راند `7`/`bomb_defused` و `1`/`bomb_exploded`/`target_bombed`) و اولویت‌دهی به `economy_tag_by_team` برای تشخیص راندهای پیستول در OT حتی وقتی `specialTags` خالی است.
  - در `/server/services/demo-insights/mistakes.js`: **رفع باگ مهم نادیده‌گرفتن رویدادهای واقعی بمب** با افزودن شاخهٔ `ev.type === 'bomb'` (`data.event`/`data.action`/`event` با رد `begin`/`abort` برای `planted` و پشتیبانی `begindefuse`/`defuse_start` و `exploded`) تا قوانین `EXPOSED_BOMB_PLANT` و `LATE_RETAKE_NO_TIME` روی خروجی واقعی `node_pipeline.mjs` فعال شوند.
  - در `/public/js/pages/matches/matches-views.js`: `null`-safe کردن `c.rounds`/`c.wins` (`'—'` به‌جای `0`) در جدول خرید و خلاصهٔ اقتصاد حریف و افزودن ردهٔ `Pistol` (`پیستول`) به خلاصهٔ اقتصاد تیم حریف.
  - ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v148`** و افزودن تست رگرسیون **`[142]`** در `/demo-extractor/tests/smoke_contract_test.mjs`.
  - **تأییدیه تست‌ها:** `i18n:check` ✅ · `build`/`lint` ✅ (`138` فایل JS + `eslint firestore.rules`) · `smoke_contract --strict` ✅ (`210/210`) · `security_redteam --strict` ✅ (`42/42`) · `v5_schema_contract` ✅ (`11/11`) · `calibration_audit --max-mae=5 --max-fp-rate=0` ✅ (`21/21`, `MAE=0.3 ms`, `0/15 FP`) · `bun test firestore.rules.test.ts` ✅ (`14 pass, 257 expect()`) · `compile_applet` & `lint_applet` ✅.
  - **فایل‌های دست‌خورده:** `demo-extractor/node_pipeline.mjs`، `server/services/demo-insights/coaching.js`، `server/services/demo-insights/mistakes.js`، `public/js/pages/matches/matches-views.js`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.4.1`** — ارتقای `demo-extractor/win_prob_table.mjs` به نسخهٔ `v6.0` (افزودن زمان باقی‌ماندهٔ راند/تایمر C4، مجموع HP، کیت دیفیوز، ضریب واقعی‌تر اقتصاد تا `±22%` و ضریب سبک تعادل مپ با سازگاری عقب‌رو).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.3.2` (ممیزی `HE`, `Molotov/Inc`, `Smoke`, `Decoy` و `Unused Utility on Death`):**
  - در `/demo-extractor/node_pipeline.mjs`:
    - باز کردن ایمن آیتم‌های آبجکتی `row.inventory` (`{ name, weapon, item_name }`) در ساخت اسنپ‌شات و `parseUnusedUtilityItem`.
    - تضمین هم‌ترازی **`sum(5 subtypes) === total`** در `addThrowTypeCount` (افزودن به `bucket.total` فقط برای ۵ نوع معتبر `flashbang`/`smokegrenade`/`hegrenade`/`molotov`/`incgrenade`/`decoy`).
    - نرمال‌سازی `ut.utility_type` با `normalizeUtilityType` در حلقهٔ `rThrows`.
    - **رفع باگ شمارش آیتم مصرف‌شده هنگام مرگ (`unused_utility_on_death`):** اولویت دادن به اسنپ‌شات‌های پیش از مرگ/حین مرگ (`c.tick <= kEv.tick` در بازهٔ `<= 4` تیک)، ثبت `invSnapTick` و **تفریق دقیق چندمجموعه‌ای (Multiset)** نارنجک‌هایی که قربانی در بازهٔ `invSnapTick <= throw_tick <= kEv.tick` پرتاب کرده است (با تطبیق مشترک `molotov`/`incgrenade`) تا آیتم‌های مصرف‌شده — حتی ۱ عدد از ۲ فلش حمل‌شده — هرگز در `unused_utility_on_death` شمرده نشوند.
    - **اصلاح وضعیت مولی دمیج‌داده:** در منطق `isFailed` مولی، اگر `ut.damage_dealt > 0` باشد، `ut.popped_midair = false` و `isFailed = false` اعمال می‌شود.
  - در `/server/services/demo-insights/coaching.js`: افزودن `decoy` به جمع `totalUtilCount` در هر دو مسیر محاسبه تا `totalUtilThrown` دقیقاً با مجموع ۵ نوع یوتیلیتی برابر باشد.
  - در `/public/js/pages/sample.js`: جایگزینی `?? 0` با `?? '—'` در شاخص‌های یوتیلیتی (`null`-safe).
  - ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v147`** و افزودن تست رگرسیون **`[141]`** در `/demo-extractor/tests/smoke_contract_test.mjs`.
  - **تأییدیه تست‌ها:** `i18n:check` ✅ · `build`/`lint` ✅ (`138` فایل JS + `eslint firestore.rules`) · `smoke_contract --strict` ✅ (`209/209`) · `security_redteam --strict` ✅ (`42/42`) · `v5_schema_contract` ✅ (`11/11`) · `calibration_audit --max-mae=5 --max-fp-rate=0` ✅ (`21/21`, `MAE=0.3 ms`, `0/15 FP`) · `bun test firestore.rules.test.ts` ✅ (`14 pass, 257 expect()`) · `compile_applet` & `lint_applet` ✅.
  - **فایل‌های دست‌خورده:** `demo-extractor/node_pipeline.mjs`، `server/services/demo-insights/coaching.js`، `public/js/pages/sample.js`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.3.3`** — ممیزی `Bomb Plant / Defuse` و طبقه‌بندی ردهٔ خرید راندها (`Pistol`/`Eco`/`Force`/`Half`/`Full Buy`) بر اساس `freezetime_end`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.3.1` (ممیزی `Flashbang`، مدت کورشدن، اسیست فلش و تطبیق `best_flash_throw`):**
  - در `/demo-extractor/node_pipeline.mjs`:
    - **رفع باگ واقعی نگاشت فیلد مدت:** پذیرش `b.duration ?? b.blind_duration ?? b.duration_seconds ?? b.duration_s` هنگام تبدیل رویدادهای `blinds` به `deep.json` (که توسط تست `[30]` آشکار شد و پیش‌تر `blind_duration` را به `0` تبدیل می‌کرد).
    - افزودن آستانهٔ **`MIN_BLIND_EVENT_SEC = 0.1`** روی شمارش `enemy_blinds`/`team_blinds`/`self_blinds` و `enemies_blinded`/`teammates_blinded` با حفظ دقیق مجموع ثانیه‌ها برای تطبیق ۱۰۰٪ با رویدادهای `deep.json`.
    - تنگ‌کردن پنجرهٔ تطبیق پرتاب فلش (`findMatchingThrow`) از `3s` به `1.5s`، افزودن شرط `enemies_blinded > 0` به `isBetterFlashCandidate`/`considerBestFlash` و `best_flash_throw` (تا فلش‌های جزئی `<0.1s` به‌عنوان بهترین فلش انتخاب نشوند)، و افزودن fallback تیمی `assister_side`/`victim_side` در محاسبهٔ `flash_assists`.
  - در `/server/services/demo-insights/coaching.js`: هم‌سان‌سازی آستانهٔ `effectiveEnemyBlinds` با پایپ‌لاین (`dur >= 1.0` به‌جای `1.2`)، اعمال فیلتر شمارش `dur >= 0.1`، اولویت‌دهی به `roster.playerTeamById` در تشخیص کورکردن هم‌تیمی (جلوگیری از خطای تغییر ساید)، ثبت `teamBlindDurSum`/`selfBlindDurSum`، افزودن `selfBlindDurationSec` و `bestFlashThrow` به `flashAudit`، و `null`-safe کردن `avgEnemyBlindSec` در مسیر legacy.
  - در `/public/js/pages/matches/matches-data.js`: رد کردن `flash_metrics` با وضعیت `unavailable` (وقتی مدت جایگزین وجود ندارد) و الزام `enemy_blind_duration_sec > 0` و `enemies_blinded > 0` برای `best_flash_throw`؛ ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v146`**.
  - افزودن تست رگرسیون **`[140]`** در `/demo-extractor/tests/smoke_contract_test.mjs`.
  - **تأییدیه تست‌ها:** `i18n:check` ✅ · `build`/`lint` ✅ (`138` فایل JS + `eslint firestore.rules`) · `smoke_contract --strict` ✅ (`208/208`) · `security_redteam --strict` ✅ (`42/42`) · `v5_schema_contract` ✅ (`11/11`) · `calibration_audit --max-mae=5 --max-fp-rate=0` ✅ (`21/21`, `MAE=0.3 ms`, `0/15 FP`) · `bun test firestore.rules.test.ts` ✅ (`14 pass, 257 expect()`) · `compile_applet` & `lint_applet` ✅.
  - **فایل‌های دست‌خورده:** `demo-extractor/node_pipeline.mjs`، `server/services/demo-insights/coaching.js`، `public/js/pages/matches/matches-data.js`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.3.2`** — ممیزی `HE`, `Molotov/Inc`, `Smoke`, `Decoy` و `Unused Utility on Death` (ممانعت از شمردن آیتم مصرف‌شده/انداخته‌شده).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.2.3` و گام `2.2` (ممیزی نواحی `Hitbox` و تطبیق تعداد ضربات/دمیج با مجموع واقعی برخورد به دشمن):**
  - در `/demo-extractor/node_pipeline.mjs`: نگاشت صحیح کد CS2 `HITGROUP_NECK` (`8` / `'neck'`) به `'head'` و `HITGROUP_GEAR` (`'gear'` / `10`) به `'other'` در `normalizeHitgroupKey` (جلوگیری از ثبت اشتباه دمیج جلیقه/تجهیزات در `stomach`)؛ سخت‌گیری `hasHitgroupDataset` برای نادیده گرفتن رشته‌های خالی `""`.
  - در `/server/services/demo-insights/normalizers.js`:
    - افزودن تابع مشترک `isBallisticWeaponSlug` هم‌راستا با استخراجگر.
    - **رفع باگ مهم طبقه‌بندی کدهای عددی:** اصلاح `classifyHitgroupBucket` تا کدهای عددی واقعی CS2 (`1`/`8` → `head`، `2` → `chest`، `3` → `stomach`، `4..7` → `limb`، `0`/`10`/ناشناخته → `null`) و نام‌های دقیق (`neck`، `upper_chest` و ...) به‌درستی نگاشت شوند و دیگر کدهای `1`/`2`/`3`/`0` به‌اشتباه در `limb` ریخته نشوند.
    - در `normalizeHitgroupBreakdownV4`: جلوگیری از `total_hits < sumCounts` و درصدهای بالای `100%` (بازمحاسبهٔ `pct_by_hitgroup` در صورت ناسازگاری)، حفظ/محاسبهٔ `damage_by_hitgroup.total_damage` و تنزل وضعیت‌های `available`/`partial`/`limited` بدون هیچ ضربه‌ای به `unavailable`.
    - در `aggregateHitgroupBreakdownV4`: استفاده از `Math.max(item.total_hits, sumItemCounts)`، اصلاح جمع `total_hits` در حالت `pct_by_hitgroup`-only و افزودن `damage_by_hitgroup.total_damage`.
  - در `/server/services/demo-insights/coaching.js`: فیلتر سلاح‌های غیربالستیک (`HE`/`Molotov`/`Knife`/`Zeus`/`C4`) با `isBallisticWeaponSlug` در هر دو حلقهٔ دمیج `hitgroupDamagePct` و اولویت‌دهی به `pHitgroupV4.damage_by_hitgroup` معتبر (`status === 'available'`).
  - در `/public/js/components/hitbox-svg.js`: سخت‌گیری `hasDamageData` تا آبجکت `damage_by_hitgroup` تمام-`null` به‌اشتباه `0` دمیج نمایش ندهد؛ ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v145`**.
  - افزودن تست رگرسیون **`[139]`** در `/demo-extractor/tests/smoke_contract_test.mjs`.
  - **تأییدیه تست‌ها:** `i18n:check` ✅ · `build`/`lint` ✅ (`138` فایل JS + `eslint firestore.rules`) · `smoke_contract --strict` ✅ (`207/207`) · `security_redteam --strict` ✅ (`42/42`) · `v5_schema_contract` ✅ (`11/11`) · `calibration_audit --max-mae=5 --max-fp-rate=0` ✅ (`21/21`, `MAE=0.3 ms`, `0/15 FP`) · `bun test firestore.rules.test.ts` ✅ (`14 pass, 257 expect()`) · `compile_applet` & `lint_applet` ✅.
  - **فایل‌های دست‌خورده:** `demo-extractor/node_pipeline.mjs`، `server/services/demo-insights/normalizers.js`، `server/services/demo-insights/coaching.js`، `public/js/components/hitbox-svg.js`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.3.1`** — ممیزی `Flashbang` (مدت کور شدن دشمن/هم‌تیمی/خود، اسیست فلش و تطبیق `best_flash_throw` با رویدادهای `blind`).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.2.2` (ممیزی `Counter-Strafe%`، `Crosshair Placement (deg)` و نرخ‌های شلیک):**
  - در `/demo-extractor/node_pipeline.mjs`:
    - **رفع باگ مهم حذف فلگ‌ها:** حفظ صریح `penetrated`، `thrusmoke` و `attackerblind` هنگام ساخت/ادغام رویدادها از `damages` و `kills` درون `collectPlayerEnemyBallisticDamages` تا فیلترهای انسداد `TTD` و `Crosshair Placement` روی دموهای واقعی نیز عمل کنند.
    - در `computePlayerFirstShotAndSprayMetrics`: اضافه شدن بررسی `sameWeapon` (`normalizeWeaponId`) تا تعویض سلاح درون بازهٔ کوتاه (`<= 0.2s` / `0.4s`) تیر اول جدید را ریست کند و در یک رگبار اسپری ادغام نشود.
    - در `computePlayerDuelAndSpottedMetrics`: جابه‌جایی تشخیص `isWallbangDuel`/`isThroughSmokeDuel`/`isAttackerBlindDuel` به پیش از محاسبهٔ `crosshair_placement_deg` تا دوئل‌های کور/اسموک/وال‌بنگ زاویهٔ پیش‌نشانه را منحرف نکنند و افزودن شرط `r.alive !== false` به `enemyNear`.
  - در `/server/services/demo-insights/normalizers.js` (`normalizeAimMechanicsV4`) و `/public/js/pages/matches/matches-data.js` (`extractPlayerAimMechanics`): اعتبارسنجی بازه‌های مجاز (`0..100` برای درصدها/امتیاز و `0..180` برای زاویهٔ کراس‌هیر)، تبدیل قطعی متریک‌هایی که مخرج صریح `0` دارند (`counter_strafe_shots`, `spotted_shots`, `first_shot_attempts`, `spray_bursts`, `sample_duels`) به `null`، و تنزل وضعیت `available` بدون هیچ متریک معتبر به `unavailable`.
  - در `/public/js/pages/matches/matches-views.js`: نمایش تعداد واقعی `crosshair_offset_samples` (با fallback به `sample_duels`) در زیرعنوان کارت `Crosshair Placement`؛ ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v144`**.
  - افزودن تست رگرسیون **`[138]`** در `/demo-extractor/tests/smoke_contract_test.mjs`.
  - **تأییدیه تست‌ها:** `i18n:check` ✅ (`fa=205, en=205` سرور، `HTML t()=507`) · `build`/`lint` ✅ (`138` فایل JS + `eslint firestore.rules`) · `smoke_contract --strict` ✅ (`206/206`) · `security_redteam --strict` ✅ (`42/42`) · `v5_schema_contract` ✅ (`11/11`) · `calibration_audit --max-mae=5 --max-fp-rate=0` ✅ (`21/21`, `MAE=0.3 ms`, `0/15 FP`) · `bun test firestore.rules.test.ts` ✅ (`14 pass, 257 expect()`).
  - **فایل‌های دست‌خورده:** `demo-extractor/node_pipeline.mjs`، `server/services/demo-insights/normalizers.js`، `public/js/pages/matches/matches-data.js`، `public/js/pages/matches/matches-views.js`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.2.3`** — ممیزی نواحی `Hitbox` و تطبیق تعداد ضربات/دمیج نواحی با مجموع واقعی برخورد به دشمن.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.2.1` (بازبینی دقیق `TTD` و `ttd_confidence` روی تمام حالت‌های انسداد):**
  - در `/demo-extractor/node_pipeline.mjs`: اضافه شدن fallback کلید `'all'` در `roundSmokes` و `isPlayerBlindedAtTick` تا دودها/فلش‌های بدون `round_num` روی دوئل‌های رانددار گم نشوند؛ پارس کردن رویداد `smokegrenade_expired` و تطبیق آن بر اساس `entity_id` یا مختصات نزدیک تا دودهای زودخاموش‌شده (مثلاً با HE) باعث فیلتر کاذب نشوند و محافظت از `rawEnd < detTk` در `indexSmokesByRound`؛ اعمال گیت دود (`isTickBlockedBySmoke`) و کورشدگی مهاجم (`isPlayerBlindedAtTick`) درون شاخهٔ رسمی `spotted_by` و ثبت دقیق `filtered_smoke` / `filtered_blind` از طریق نشانگر `sawSpottedByBlocked`.
  - در `/server/services/demo-insights/normalizers.js`: صفر/حذف نشدن اشتباه مقادیر با تبدیل قطعی `time_to_damage_ms` و `time_to_first_shot_ms` به `null` هنگام `ttd_confidence === 'unavailable'` در `normalizeAimMechanicsV4` و `aggregateAimMechanicsMultiMatch`، و اولویت دادن به نسبت تجمیعی `spotted_by` در صورت موجود بودن `ttd_source_breakdown`.
  - در `/server/services/rank-engine.js`: `null` شدن `playerValue` و `timeToFirstShotMs` (هم ردیف و هم سطح بالای `aimMechanics`) هنگام `ttd_confidence === 'unavailable'` با علت `ttd_confidence_unavailable` و حذف `time_to_damage_ms` از انتخاب `strongestAimMetric` / `weakestAimMetric` هنگام `low`/`unavailable`.
  - در `/public/js/pages/matches/matches-data.js`: هم‌ترازی کلاینت با `null` کردن `time_to_damage_ms` و `time_to_first_shot_ms` هنگام `ttd_confidence === 'unavailable'` و ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v143`**.
  - افزودن تست رگرسیون **`[137]`** در `/demo-extractor/tests/smoke_contract_test.mjs` (پوشش دود/فلش بدون `round_num`، دود ۳بعدی طبقهٔ بالا بدون نشت به طبقهٔ پایین، اختلاف ارتفاع `|dz| > 130`، انقضای زودهنگام دود، گیت فلش روی `spotted_by`، گذر سطوح اطمینان `unavailable`/`low`/`medium`/`high` و هم‌ترازی `normalizers`/`rank-engine`/`matches-data`).
  - **تأییدیه تست‌ها:** `i18n:check` ✅ (`fa=205, en=205` سرور، `HTML t()=507`) · `build`/`lint` ✅ (`138` فایل JS + `eslint firestore.rules`) · `smoke_contract --strict` ✅ (`205/205`) · `security_redteam --strict` ✅ (`42/42`) · `v5_schema_contract` ✅ (`11/11`) · `calibration_audit --max-mae=5 --max-fp-rate=0` ✅ (`21/21`, `MAE=0.3 ms`, `0/15 FP`) · `bun test firestore.rules.test.ts` ✅ (`14 pass, 257 expect()`).
  - **فایل‌های دست‌خورده:** `demo-extractor/node_pipeline.mjs`، `server/services/demo-insights/normalizers.js`، `server/services/rank-engine.js`، `public/js/pages/matches/matches-data.js`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.2.2`** — ممیزی `Counter-Strafe%`، `Crosshair Placement (deg)` و نرخ‌های شلیک با رعایت کامل `null`-safe در دموهای قدیمی.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.3` و پایان گام `2.1` (`۳ / ۳` ✅) (ممیزی `Trade / Untraded` و `Clutch 1vX`):**
  - در اسکیماهای `/demo-extractor/Schema for AI/cs2-ai-overview.schema.json` و `cs2-ai-deep.schema.json`: افزودن فیلدهای اختیاری و سازگار با عقب‌رو `saves` و `losses` روی `clutchBracket`/`clutchSummary` و `outcome: 'won' | 'saved' | 'lost'` روی `clutch_summary`/`clutch_events`.
  - در `/server/services/demo-insights/normalizers.js` (و re-export در `demo-insights.js`): گسترش `normalizeClutchSummaryV2` برای عبور امن `saves`/`losses` و افزودن هلپرهای `null`-safe مشترک `calcTradeSummaryNullSafe` و `classifyClutchOutcome`.
  - در `/demo-extractor/node_pipeline.mjs`: حذف بازیکنان دیسکانکت‌شده از مجموعهٔ `alive0`/`alive1` هنگام تشخیص کلاچ (`activeRosterForTeam`)، مرتب‌سازی زمانی `liveDeathEvents` پیش از دسته‌بندی `tickBatches`، تفکیک قطعی `won` / `saved` / `lost` پس از پایان مرگ‌های راند بدون دوبارشماری (`attempts = wins + saves + losses`)، سخت‌سازی شرط هم‌تیمی و جلوگیری از دوبارشماری در `deadList`/`tradedSet` (شرط `att &&`، `!tradedSet.has(prev.vic)` و رد نبودِ هم‌زمانی ساید).
  - در `/server/services/demo-insights/coaching.js` و `recaps.js`: حذف مرگ‌های غیرقابل‌ترید (خودکشی/تیم‌کیل/سقوط) از مخرج ترید، بازگرداندن `null` به‌جای `0` برای `untradedDeathPct` هنگام `deathsTotal === 0`، **رفع باگ خواندن `clutches.faced` به‌جای `clutches.attempts`** در `recaps.js` و هم‌ترازی `reliableClutchesWon` با `clutchesFaced` روی دموهای معتبر.
  - در `/public/js/pages/matches/matches-data.js`: رد راندهای چاقو، تیم‌کیل، خودکشی و رویدادهای نامعتبر در `extractRoundTradeAndFlashStats`؛ در `/public/js/pages/matches/matches-views.js`: نمایش `—` برای براکت‌های `null` و نمایش شفاف تفکیک `برد / سیو / باخت`؛ ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v142`**.
  - افزودن تست رگرسیون **`[136]`** در `/demo-extractor/tests/smoke_contract_test.mjs` (پوشش بازیکن دیسکانکت، `saved`/`lost`/`won` بدون دوبارشماری، ترید دقیق با رویدادهای نامرتب، اعتبارسنجی منفی enum `outcome`، هلپرها و گاردهای سورس).
  - **فایل‌های دست‌خورده:** `demo-extractor/Schema for AI/cs2-ai-overview.schema.json`، `demo-extractor/Schema for AI/cs2-ai-deep.schema.json`، `server/services/demo-insights/normalizers.js`، `server/services/demo-insights.js`، `server/services/demo-insights/coaching.js`، `server/services/demo-insights/recaps.js`، `demo-extractor/node_pipeline.mjs`، `public/js/pages/matches/matches-data.js`، `public/js/pages/matches/matches-views.js`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.2.1`** — بازبینی دقیق `TTD` و `ttd_confidence` روی تمام حالت‌های انسداد (دود، دیوار، فلش، چندطبقه).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.2` (ممیزی دقیق `KAST%` و `Opening Duels`):**
  - در `/server/services/demo-insights/normalizers.js` (و re-export در `demo-insights.js`): افزودن هلپرهای `null`-safe مشترک `DEFAULT_TRADE_WINDOW_SECONDS`، `calcKastPercentNullSafe`، `calcOpeningDuelSummaryNullSafe` و `isValidOpeningKillEvent` (رد مرگ سقوط/C4/world بدون قاتل، خودکشی، TK و هم‌تیمی/هم‌ساید).
  - در `/demo-extractor/node_pipeline.mjs`: اصلاح پنجرهٔ زمانی ترید `0 <= dt <= 5s` و بررسی صریح هم‌تیمی‌بودنِ تریدکننده در `extractFromParsed` و `buildAiPairFromParsed` (`tradedSet` دیگر با TK یا کیل خارج از پنجرهٔ ۵ ثانیه پر نمی‌شود)، حذف راند چاقو و مرتب‌سازی زمانی پیش از انتخاب اولین کیل معتبر (`firstKill` / `rKills` / `evs`)، افزودن `opening_deaths` به `statsRows`، افزودن fallback هم‌ساید در `assists` برای `KAST` و تبدیل `kast` به `null` هنگام نبود رویداد کیل (`kills.length === 0`).
  - در `/server/services/demo-insights/coaching.js` و `recaps.js`: یکپارچه‌سازی انتخاب اولین کیل و پنجرهٔ ترید در مسیرهای جدید و قدیمی (`cs2-match-dossier`) با `isValidOpeningKillEvent` و `calcOpeningDuelSummaryNullSafe`، و محافظت در برابر تبدیل `null → 0` هنگام جمع‌آوری `openingDuels`.
  - در `/public/js/pages/matches/matches-views.js`: نمایش `—` به‌جای `0 / 0` وقتی هر دو `opening_kills` و `opening_deaths` برابر `null` باشند و ارتقای `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v141`**.
  - افزودن تست رگرسیون **`[135]`** در `/demo-extractor/tests/smoke_contract_test.mjs`.
  - **فایل‌های دست‌خورده:** `server/services/demo-insights/normalizers.js`، `server/services/demo-insights.js`، `server/services/demo-insights/coaching.js`، `server/services/demo-insights/recaps.js`، `demo-extractor/node_pipeline.mjs`، `public/js/pages/matches/matches-views.js`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.1.3`** — ممیزی `Trade / Untraded` و `Clutch 1vX` (تفکیک دقیق `won` / `saved` / `lost` بدون دوبارشماری).

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.1` (ممیزی و اصلاح موارد مرزی `K/D/A`, `ADR`, `HS%` و `Multi-kills`):**
  - در `/demo-extractor/node_pipeline.mjs`: پالایش قطعی بات‌ها/GOTV (`isBotOrHltvInfo`, `excludedBotOrHltvSids`, `pairExcludedBotSids`)، پوشش راند چاقوی بدون مرگ (`r1Deaths.length === 0 && r1Hurts.length > 0`)، یکسان‌سازی منطق `teamkill`/`self-kill` در آمار/دمیج/Multi-kills، خنثی‌سازی جریمهٔ `-1` اسکوربورد CS2 هنگام TK برای بازگرداندن کیل خالص دشمن و `HS%` دقیق، و حفظ صریح `rounds_played: 0`, `adr: null`, `kast_pct: null` برای بازیکنان دیسکانکت‌شده قبل از شروع راند.
  - در `/server/services/demo-insights/normalizers.js` (و re-export در `demo-insights.js`): افزودن توابع `null`-safe مشترک `calcHsPercentNullSafe`, `calcAdrNullSafe`, `calcKdNullSafe` و `normalizeMultiKillCounts`.
  - در `/server/services/demo-insights/coaching.js` و `/server/services/demo-insights/recaps.js`: حفظ `ADR=null` و `K/D=null` روی ساید/راند صفر، رفع تبدیل اشتباه `null → 0` در `hs` و `hsPct` برای بازیکنان با `0` کیل، و اصلاح جابه‌جایی راند پیستول/OT در فرمت قدیمی `cs2-match-dossier` هنگام وجود راند چاقو.
  - در `/public/js/core/ui.js`، `/public/js/pages/matches/matches-data.js` و `/public/js/pages/matches/matches-views.js`: نمایش امن `—` به‌جای `0%`/`0.0` برای مقادیر `null` یا `0` کیل در جدول و کارت‌ها و همگام‌سازی `CACHE_NAME` در `/public/sw.js` به **`cs2-lobby-pwa-v140`**.
  - افزودن تست رگرسیون **`[134]`** در `/demo-extractor/tests/smoke_contract_test.mjs` و عبور کامل گیت‌های تأیید.
  - **فایل‌های دست‌خورده:** `demo-extractor/node_pipeline.mjs`، `server/services/demo-insights/normalizers.js`، `server/services/demo-insights.js`، `server/services/demo-insights/coaching.js`، `server/services/demo-insights/recaps.js`، `public/js/core/ui.js`، `public/js/pages/matches/matches-data.js`، `public/js/pages/matches/matches-views.js`، `public/sw.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.1.2`** — ممیزی دقیق `KAST%` و `Opening Duels` در `node_pipeline.mjs` و `normalizers.js`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.3` و پایان فاز ۱ (`۹ / ۹` ✅):**
  - دستورالعمل «مسیر API جدید» در `/docs/CODING_CONVENTIONS.md` با الزام `createPolicyRouter` / `definePolicyRoute`، `input-guard.js` و ریت‌لیمیت همگام شد و بخش اختصاصی ۵بندی **`Secure Route Checklist`** (`Policy-First`، `Tenant Guard`، `Input Guard`، `Error Hygiene`، `Rate & Gate`) به آن افزوده شد.
  - معیارهای پذیرش فاز ۱ به‌طور کامل محقق شد: پوشش ۱۰۰٪ ماژول‌های حساس سرور، عبور `security_redteam_test.mjs --strict` با `42/42 PASS | 0 FINDINGS` و عبور `firestore.rules.test.ts` با `14 pass | 257 expect()`.
  - **فایل‌های دست‌خورده:** `docs/CODING_CONVENTIONS.md`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`2.1.1`** — ممیزی و اصلاح موارد مرزی `K/D/A`, `ADR`, `HS%` و `Multi-kills`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.2` (تکمیل تست‌های `firestore.rules.test.ts` برای حذف داده، سقف payload و سازگاری `v6.0`):**
  - به `firestore.rules.test.ts` سه بخش جدید (`Pillar 9`، `Pillar 10` و `Pillar 11`) همراه با گسترش `runStaticRulesAudit` افزوده شد:
    - **`Pillar 9` (چرخهٔ حذف داده):** تضمین `allow delete` مالکانه در `/users/{uid}`، `goals`، `todos`، `matches`، `pending_imports`، `vault/gemini` و `vault/sync`، محدودیت صرفاً ادمین برای `/system/quota` و `/system/membership`، منع خودحذفی در `/admins/{uid}` و هم‌خوانی با `deleteCurrentUserAccountData()` در `public/firebase-client.js`.
    - **`Pillar 10` (سقف اندازه و هم‌ترازی اسکیما):** تطبیق کامل `hasAll`/`hasOnly` و سقف طول/مقدار بین `firebase-blueprint.json`، `firestore.rules` و `BLUEPRINT_LIMITS` در کلاینت (از جمله `ct <= 32768` و `replaySizeBytes <= 10485760` و سقف‌های `goals`/`todos`/`matches`).
    - **`Pillar 11` (کلیدها و مرزبندی `v6.0`):** اعتبارسنجی تمام کلیدهای متریک مربی (`COACH_ALLOWED_GOAL_METRICS` در `registry.js`) با الگوی `^[a-zA-Z0-9_]{2,40}$` و تضمین نگهداری داده‌های حجیم فازهای ۳ تا ۵ (`critical_moments` و `strats`) خارج از Firestore (در Google Drive شخصی).
  - **تأییدیه تست‌ها:** `bun test firestore.rules.test.ts` با **`14 pass, 0 fail (257 expect())`** عبور کرد.
  - **فایل‌های دست‌خورده:** `firestore.rules.test.ts`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`1.3.3`** — افزودن چک‌لیست `Secure Route Checklist` به `/docs/CODING_CONVENTIONS.md`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.1` (تست‌های دائمی `RT-9` و `RT-10` در `security_redteam_test.mjs`):**
  - بخش **`RT-9`** (۴ بررسی) افزوده شد: نصب واقعی ۵ ماژول مسیر حساس (`vault`, `sync`, `lobby`, `personal`, `ai`) و تأیید پوشش ۱۰۰٪ توسط `auditRoutePolicyCoverage` با `0` نقض کلاب (`RT-9.1`)، عدم وجود `allowPublicUser: true` و خطای اجباری هنگام ثبت سیاست نامعتبر (`RT-9.2`)، سقف کنترلی (`ratchet`) برای جلوگیری از افزودن مسیر خام جدید خارج از `route-policy` (`RT-9.3`) و قفل رفتاری `input-guard.js` (`RT-9.4`).
  - بخش **`RT-10`** (۳ بررسی) روی ۵۲ فایل JS فرانت‌اند (`public/js/**/*.js` + `public/radar-map.js`) افزوده شد: نبود sinkهای خطرناک تزریق HTML/JS به‌جز ۲ فراخوانی ممیزی‌شدهٔ داخلیِ `escHtml()` در `radar-map.js` (`RT-10.1`)، نبود الحاق خام فیلدهای کاربر/API در `innerHTML` (`RT-10.2`) و نبود `href`/`src` پویای escape‌نشده (`RT-10.3`).
  - یافته‌ای که حین آزمون کشف و برطرف شد: در `server/middleware/input-guard.js` خطای `UNKNOWN_INPUT_FIELD` دیگر نام کلید ناشناس ارسال‌شده توسط کاربر را در پیام خطا یا `field` بازتاب نمی‌دهد.
  - **تأییدیه تست‌ها:** `security_redteam_test.mjs --strict` با **`42/42 PASS | 0 FINDINGS`** عبور کرد.
  - **فایل‌های دست‌خورده:** `demo-extractor/tests/security_redteam_test.mjs`، `server/middleware/input-guard.js`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`1.3.2`** — تکمیل تست‌های `firestore.rules.test.ts` برای حذف داده، سقف payload و کلیدهای جدید پیش‌بینی‌شده در `v6.0`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.3` و پایان گام `1.2` (`۳ / ۳` ✅):**
  - در `server/services/demo-pipeline/job-store.js` (و re-export در `server/services/demo-pipeline.js`) تابع `purgeDemoJobsForOwner(ownerKey)` با تطبیق صریح مستأجر (امتناع از حذف بدون کلید، `anon` یا `admin`)، محدودسازی مسیر به `DEMO_TEMP_ROOT` و توقف پردازش‌های فعال اضافه شد.
  - تابع `clearUserDiscoveredReplayCache(syncUid)` در `server/services/auto-sync.js` با بازگرداندن تعداد رکوردهای پاک‌شده export شد؛ مسیر `POST /api/player/delete-account` در `server/routes/vault.routes.js` علاوه بر `adminVault`، `byok` و `quota` اکنون `syncVault`، `discoveryCache` و `demoJobs` متعلق به همان کاربر را نیز پاک می‌کند و پیام شفاف دوزبانهٔ `personalDrive` (`driveFilesRetainedNotice` در `server/locales/registry.js`) برمی‌گرداند.
  - در `public/firebase-client.js` پاک‌سازی چنددسته‌ای محدود (`goals`, `todos`, `matches`, **`pending_imports`**, `vault/gemini`, `vault/sync`, `users/{uid}`) به `deleteCurrentUserAccountData()` اضافه شد؛ `public/js/pages/settings.js` پیام سرور را هنگام عدم اتصال درایو نمایش می‌دهد و `CACHE_NAME` در `public/sw.js` به `cs2-lobby-pwa-v139` ارتقا یافت.
  - **تأییدیه تست‌ها:** تست ایزوله‌سازی و پاک‌سازی `DELETION_HYGIENE_TEST_OK` ✅ (بدون لمس داده‌های کاربر دوم و `admin` و با جلوگیری از خروج مسیر `DEMO_TEMP_ROOT`).
  - **فایل‌های دست‌خورده:** `server/services/demo-pipeline/job-store.js`، `server/services/demo-pipeline.js`، `server/services/auto-sync.js`، `server/locales/registry.js`، `server/routes/vault.routes.js`، `public/firebase-client.js`، `public/js/pages/settings.js`، `public/sw.js`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`1.3.1`** — افزودن تست‌های `RT-9` و `RT-10` به `security_redteam_test.mjs`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.2` (یکپارچه‌سازی `redactSecrets` و قالب خطای استاندارد):**
  - در `server/middleware/security-headers.js` توابع `redactGenericSecrets`، `sanitizeErrorMessage`، `resolveStandardErrorMeta` و `buildStandardErrorResponse` اضافه شدند تا تمام پاسخ‌های خطا (از جمله `404` و خطاهای مرکزی با محافظ `res.headersSent`) قالب یکدست `{ error, code, message_key, locale }` داشته باشند و هرگونه کلید API، توکن OAuth/JWT، هدر `Bearer`، کلید خصوصی PEM، مسیرهای داخلی سرور و خطوط stack trace حذف شوند.
  - `redactSteamApiKey` از `server/services/steam.js` export و همراه `redactGenericSecrets` در زنجیرهٔ `redactAllServerSecrets` داخل `server.js` متصل شد؛ یک بررسی متنی `Retry-After` در `smoke_contract_test.mjs` همگام شد.
  - **فایل‌های دست‌خورده:** `server/middleware/security-headers.js`، `server/services/steam.js`، `server.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`1.2.3`** — طراحی، پیاده‌سازی و تست قرارداد پاک‌سازی کامل چرخهٔ حیات داده هنگام حذف مسابقه یا حساب کاربری.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.1` (`server/middleware/input-guard.js`):**
  - کتابخانهٔ صفر-وابستگی اعتبارسنجی قطعی برای `body` / `query` / `params` ایجاد شد: رد فیلدهای ناشناس (`UNKNOWN_INPUT_FIELD`)، اسکن بازگشتی ضد Prototype Pollution (`__proto__`/`constructor`/`prototype`) با سقف عمق و گره و تشخیص ارجاع حلقوی، خروجی `Object.create(null)`، نرمال‌سازی `matchId` / `roundNumber` / `steamId64` / `mapKey` / `identifier`، و عدم بازتاب مقدار خام ورودی در پیام‌های خطا.
  - **تأییدیه تست‌ها:** ۲۶+ تست واحد امنیتی `input-guard` ✅ · `i18n:check` · `build` · `lint` · `smoke_contract` · `security_redteam` · `firestore.rules`.
  - **فایل جدید:** `server/middleware/input-guard.js` (`STATUS.md` به‌روز شد).
  - **اقدام عملی بعدی:** **`1.2.2`** — یکپارچه‌سازی `redactSecrets` و قالب خطای استاندارد (`code` + `message_key` بدون stack/secret) در هندلر مرکزی سرور.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.3` و پایان گام `1.1` (`۳ / ۳` ✅):**
  - توابع خالص `listRegisteredRoutes(app)` و `auditRoutePolicyCoverage(app, options)` همراه با نشانگر خصوصی `ROUTE_POLICY_MARKER` (`Symbol`) به `/server/middleware/route-policy.js` افزوده شدند (پشتیبانی از Express 4 و 5، روترهای تو‌در‌تو، مسیرهای آرایه‌ای، مرتب‌سازی قطعی و گزارش درصد پوشش و نقض‌های کلاب بدون دستکاری شیء `app`).
  - **ممیزی واقعی کل سرور:** `116` مسیر کل کشف شد؛ از `79` مسیر `/api/*` دقیقاً `47` مسیر (`59.5%`) تحت پوشش `route-policy` و `32` مسیر (`auth`/`demo`/`public`/`quota-byok`) شناسایی‌شده برای گام `1.3.1` (`RT-9`) هستند و `0` نقض کلاب ثبت شد.
  - **فایل‌های دست‌خورده:** `server/middleware/route-policy.js`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`1.2.1`** — ساخت `server/middleware/input-guard.js` برای اعتبارسنجی قطعی `body`/`query`/`params`.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2` (مهاجرت `۴۷` مسیر حساس به `createPolicyRouter`):**
  - تمام مسیرهای حساس در ۵ ماژول به گارد مرکزی سیاست‌محور منتقل شدند بدون تغییر در قرارداد پاسخ‌ها یا کدهای وضعیت HTTP: `vault.routes.js` (`3` مسیر `solo_owner`)، `sync.routes.js` (`9` مسیر `solo_owner` + `1` وبهوک HMAC `public_read` با `requireOriginCheck: false`)، `lobby.routes.js` (`1` مسیر `public_read`، `2` مسیر `solo_owner`، `6` مسیر `club_member` با `allowPublicUser: false`، `8` مسیر `club_admin` با حفظ تفکیک `403`/`401` در `pipeline-health`)، `personal.routes.js` (`15` مسیر `solo_owner` همراه `ownershipCheck` عضویت کلاب روی ۴ مسیر کلابی)، و `ai.routes.js` (`2` مسیر `solo_owner` با پروفایل `ai`).
  - ۸ بررسی متنی قدیمی در `demo-extractor/tests/smoke_contract_test.mjs` با سینتکس جدید `policy.*` همگام شدند.
  - **تأییدیه تست‌ها:** `i18n:check` ✅ · `build` & `lint` ✅ · `smoke_contract` (`201/201`) ✅ · `security_redteam` (`35/35`, صفر یافته) ✅ · `firestore.rules` (`11/11`) ✅.
  - **فایل‌های دست‌خورده:** `server/routes/vault.routes.js`، `server/routes/sync.routes.js`، `server/routes/lobby.routes.js`، `server/routes/personal.routes.js`، `server/routes/ai.routes.js`، `demo-extractor/tests/smoke_contract_test.mjs`، `STATUS.md`.
  - **اقدام عملی بعدی:** **`1.1.3`** — افزودن `listRegisteredRoutes()` برای کشف و ممیزی خودکار تمام routeهای Express ثبت‌شده.

- **۲۸ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.1` (`server/middleware/route-policy.js`):**
  - گارد مرکزی سیاست‌محور با ۴ سطح `public_read` / `solo_owner` / `club_member` / `club_admin` ایجاد شد (خطا هنگام boot در نبود سیاست یا کلید ناشناس، قفل اجباری `allowPublicUser: false` در مسیرهای کلاب، بررسی `Origin`/`X-Requested-With` روی mutationهای کوکی، پیش‌کنترل `maxBodyBytes`، اعمال `rate-limit` پیش از احراز هویت برای جلوگیری از فشار روی DB و رجیستری snapshot امن با `WeakMap`).
  - **فایل جدید:** `/server/middleware/route-policy.js`.
  - **اقدام عملی بعدی:** **`1.1.2`** — مهاجرت مسیرهای حساس در `lobby`, `personal`, `vault`, `sync` و `ai.routes.js` به `definePolicyRoute`.

- **۲۸ دسامبر ۲۰۲۶ — افتتاح نقشهٔ راه `v6.0`:**
  - `STATUS.md` برای **`MatchMind CS2 v6.0`** (`۶` فاز، `۲۵` گام، `۷۲` اقدام عملی) راه‌اندازی شد (نسخهٔ بستهٔ `v5.0` در `/docs/archive/STATUS_V5.md` محفوظ است).
  - ۶ سند مکمل فنی هر فاز ایجاد شد: `/docs/V6_PHASE1_SECURITY_SPEC.md` تا `/docs/V6_PHASE6_AUDIT_AND_DOCS_SPEC.md` و در `/docs/DOCS_INDEX.md` ثبت شدند.
  - **اقدام عملی بعدی:** **`1.1.1`** — ساخت `server/middleware/route-policy.js`.
