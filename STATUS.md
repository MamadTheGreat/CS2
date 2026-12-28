# نقشهٔ راه جامع توسعهٔ نسل ششم **`MatchMind CS2`** (`v6.0`)

> **تاریخ تدوین:** ۲۸ دسامبر ۲۰۲۶  
> **پایهٔ معماری:** نسخهٔ تکمیل‌شدهٔ `v5.0` ([`docs/archive/STATUS_V5.md`](./docs/archive/STATUS_V5.md) — `۵۹ / ۵۹ ✅`) + ارتقاهای پس از آن (نوار/دکمهٔ واضح قطع اتصال Google Drive، بلور لودینگ صفحه، Tooltip فازهای اسموک در رادار، فعال‌سازی Ghost در تمام راندها، هماهنگ‌سازی شمارندهٔ یوتیلیتی رادار، منوی پشتهٔ اسکرول‌دار رویدادهای هم‌پوشان و پاک‌سازی ریشهٔ پروژه — سرویس‌ورکر **`cs2-lobby-pwa-v138`**)  
> **فاز فعلی پروژه:** 🟡 **فاز ۱ تکمیل شد (`۹ / ۹ ✅`) · فاز ۲ در حال اجرا (`۱۲ / ۱۵ ✅` · گام‌های `۲.۱`، `۲.۲`، `۲.۳` و `۲.۴` تکمیل و گام `۲.۵` فعال)** · پیشرفت کل: **`۲۱ / ۷۲ ✅` (`۲۹٪`)**  
> **وضعیت اجرایی:** ✅ **اقدام `۲.۴.۳` (تکمیل گام `۲.۴` `۳ / ۳ ✅` — به‌روزرسانی `public/js/components/swing-chart.js`، tooltipهای `fa`/`en`، اسکیمای `winProbFactors` و `node_pipeline.mjs` برای نمایش شفاف عوامل مؤثر هر نقطهٔ احتمال برد همراه توضیح مشارکت تیمی پلنت/دیفیوز) با موفقیت تکمیل شد** (سرویس‌ورکر **`cs2-lobby-pwa-v150`**)؛ **اقدام عملی بعدی: `۲.۵.۱`** — ساخت `/demo-extractor/tests/metrics_reconciliation_test.mjs` برای چک خودکار قوانین جمع‌شوندگی و تطبیق متقابل آمارها.  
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
| **۲** | حسابرسی عمیق آمارها و بازطراحی احتمال برد / نوسان راند | ۵ | ۱۵ | ۱۲ / ۱۵ | 🟡 در حال اجرا |
| **۳** | موتور درک عمیق تاکتیکی CS2 | ۵ | ۱۴ | ۰ / ۱۴ | ⚪ در انتظار |
| **۴** | مستر پرامپت واحد مربی، بافت مشترک و بازپخش ۲بعدی | ۴ | ۱۲ | ۰ / ۱۲ | ⚪ در انتظار |
| **۵** | بلوغ کامل تخته تاکتیک (`فردی → گروهی`) | ۶ | ۱۶ | ۰ / ۱۶ | ⚪ در انتظار |
| **۶** | ممیزی نهایی، آزمون یکپارچه و همگام‌سازی مستندات | ۲ | ۶ | ۰ / ۶ | ⚪ در انتظار |
| **جمع** | **کل نقشهٔ راه `MatchMind CS2 v6.0`** | **۲۵** | **۷۲** | **۲۱ / ۷۲** | **۲۹٪** |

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

### فاز ۲ — حسابرسی عمیق آمارها و بازطراحی احتمال برد / نوسان راند · `۱۲ / ۱۵` 🟡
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

#### گام ۲.۵ — تطبیق متقابل و ممیزی مرجع (`Golden Match Audit`) · `۰ / ۳` ⚪
- [ ] **`2.5.1`** ساخت `demo-extractor/tests/metrics_reconciliation_test.mjs` برای چک خودکار جمع‌شوندگی (کیل تیم، یوتیلیتی، Hitbox و تطبیق داشبورد ↔ جزئیات ↔ رادار).
- [ ] **`2.5.2`** اجرای ممیزی کامل روی فیکسچرهای مرجع و ۶ دموی واقعی `Test-Demo-Fixture` (به‌ویژه **`Nuke.prime.dem.bz2`** دوطبقه، **`Anubis.prime.dem.bz2`**، `Dust2-prime`، `Inferno-prime` و دو دموی کلاب) و ثبت/رفع هر تناقض کشف‌شده.
- [ ] **`2.5.3`** تکمیل تست‌های `null`-safe روی دموهای قدیمی/ناقص (`scoreboard-only` و `overview-only`).

---

### فاز ۳ — موتور درک عمیق تاکتیکی CS2 · `۰ / ۱۴` ⚪
*سند مرجع:* [`/docs/V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md`](./docs/V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md)

#### گام ۳.۱ — لایهٔ دانش فضایی ۹ مپ اصلی (`Spatial Map Knowledge`) · `۰ / ۳` ⚪
- [ ] **`3.1.1`** تعریف اسکیمای `/demo-extractor/data/map_tactics/<map>.json` (`choke_points`, `bombsite_entrances`, `common_holds`, `key_sightlines`, `retake_lanes`, برچسب طبقه).
- [ ] **`3.1.2`** تولید فایل‌های کالیبره‌شدهٔ اولیهٔ دانش فضایی برای هر ۹ مپ اصلی هم‌تراز با مختصات `[0..1024]` رادار.
- [ ] **`3.1.3`** ساخت هلپر خالص `demo-extractor/tactical_geometry.mjs` (تشخیص گلوگاه، خط دید مسدود با اسموک و فاصلهٔ هم‌تیمی در یک طبقه).

#### گام ۳.۲ — تشخیص‌گر رفتار زمانی حریف و هم‌تیمی (`5–8s Window`) · `۰ / ۳` ⚪
- [ ] **`3.2.1`** ساخت تحلیل‌گر پنجرهٔ زمانی `5–8s` پس از فرود `Smoke` و `Molotov/Inc` (`enemy_halted`, `enemy_retreated`, `enemy_rerouted`, `push_delayed_sec`, `pushed_through_smoke`).
- [ ] **`3.2.2`** محاسبهٔ زمینهٔ پشتیبانی هم‌تیمی هنگام هر مرگ (`teammate_nearest_m`, `tradeable_window`, `crossfire_support`).
- [ ] **`3.2.3`** محاسبهٔ سرعت چرخش (`rotation_lag_sec`) و تایمینگ ریتیک در برابر تایمر C4.

#### گام ۳.۳ — موتور ترکیبی ارزیابی یوتیلیتی (`Model C — Hybrid`) · `۰ / ۳` ⚪
- [ ] **`3.3.1`** ساخت `demo-extractor/utility_effectiveness.mjs` برای هر ۵ نوع نارنجک (ردهٔ ۴سطحی + تگ دلیل + امتیاز شرطی `0..100` `null`-safe + `confidence`).
- [ ] **`3.3.2`** اتصال `utility_effectiveness.mjs` به `node_pipeline.mjs` و افزودن فیلدهای اختیاری جدید به اسکیمای `overview` و `deep`.
- [ ] **`3.3.3`** ساخت تست واحد `demo-extractor/tests/utility_model_c_test.mjs` با تمام سناریوهای کلاسیک CS2 (از جمله مولی ضدراش با `0` دمیج و دمو بدون اسنپ‌شات → `score: null`).

#### گام ۳.۴ — تحلیل زمینهٔ راند و علت برد/باخت · `۰ / ۳` ⚪
- [ ] **`3.4.1`** ارتقای `server/services/demo-insights/mistakes.js` با بافت کامل راند (`buy_tier`, `man_diff`, `phase`, `time_left_sec`, `tradeable_window`).
- [ ] **`3.4.2`** افزودن برچسب قطعی `round_outcome_reason` برای علت تاکتیکی برد/باخت هر راند و نمایش آن در نمای کلی مسابقه.
- [ ] **`3.4.3`** همگام‌سازی فیلترها، رنگ‌بندی و tooltip دلایل `Model C` در `public/radar-map.js` و صفحهٔ جزئیات بازی (`fa`/`en`).

#### گام ۳.۵ — استخراج یک‌بارهٔ `critical_moments` و برگهٔ حقایق تاکتیکی · `۰ / ۲` ⚪
- [ ] **`3.5.1`** استخراج و ذخیرهٔ آرایهٔ فشردهٔ `critical_moments[]` درون `deep.json` هنگام پردازش دمو (۰ مصرف توکن AI حین پخش).
- [ ] **`3.5.2`** ساخت تولیدکنندهٔ `Tactical Fact Sheet` فشرده و دارای `confidence` برای تغذیهٔ مستقیم فاز ۴.

---

### فاز ۴ — مستر پرامپت واحد مربی، بافت مشترک و بازپخش ۲بعدی · `۰ / ۱۲` ⚪
*سند مرجع:* [`/docs/V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md`](./docs/V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md)

#### گام ۴.۱ — بافت مشترک واحد (`Unified Coach Context`) · `۰ / ۳` ⚪
- [ ] **`4.1.1`** تعریف قرارداد `CoachSceneContext` مشترک بین داشبورد، جزئیات بازی، خطاهای راندی، رادار، بازپخش و تخته تاکتیک.
- [ ] **`4.1.2`** به‌روزرسانی `server/services/ai-context/chat-context.js` برای تزریق `Tactical Fact Sheet`، نتایج `Model C` و `round_outcome_reason` با ایزوله‌سازی کامل `solo_pro`.
- [ ] **`4.1.3`** اتصال تمام دکمه‌های «پرسش از مربی» در `matches`, `dashboard`, `radar-map.js` و `coach.js` به ارسال `CoachSceneContext` واقعی.

#### گام ۴.۲ — مستر پرامپت واحد مربی هوشمند (`Coach Master Prompt`) · `۰ / ۳` ⚪
- [ ] **`4.2.1`** ساخت ماژول واحد `server/services/ai-context/coach-master-prompt.js` (دوزبانه `fa`/`en`، قالب ۵بخشی، ضدتوهم، احترام به `null`/`neutral_insufficient` و انضباط ابزارها) و اتصال تمام مسیرهای `ai.routes.js` به آن.
- [ ] **`4.2.2`** افزودن مرزبندی صریح `<<UNTRUSTED_DATA>>` ضد Prompt Injection روی نام‌ها/یادداشت‌ها و بررسی عدم نشت کلاب در `solo_pro`.
- [ ] **`4.2.3`** ساخت تست رگرسیون `demo-extractor/tests/coach_prompt_golden_test.mjs` (`Golden Q&A` ضدتوهم، تشخیص `tactical_denial` و پیشنهاد تخته تاکتیک).

#### گام ۴.۳ — مکث خودکار روی لحظات حساس در بازپخش ۲بعدی · `۰ / ۳` ⚪
- [ ] **`4.3.1`** نمایش نشانگرهای رنگی `critical_moments` روی تایم‌لاین بازپخش در `public/radar-map.js` (با fallback ایمن برای دموهای قدیمی).
- [ ] **`4.3.2`** افزودن کلید **`مکث خودکار روی لحظات حساس` (`ON/OFF`)**، دکمهٔ لحظهٔ قبلی/بعدی و ذخیرهٔ ترجیح در `localStorage` (۰ مصرف توکن AI).
- [ ] **`4.3.3`** نمایش کارت توضیح کوتاه قطعی در لحظهٔ مکث با دکمه‌های «ادامه پخش»، «تحلیل عمیق مربی» و «نمایش اصلاح روی تخته تاکتیک».

#### گام ۴.۴ — اتصال پاسخ‌های مربی به اقدامات تصویری زنده · `۰ / ۳` ⚪
- [ ] **`4.4.1`** استانداردسازی و اعتبارسنجی کلاینت‌ساید `CoachActionCard` برای `jump_to_replay`، `open_strat_board_draft`، `create_practice_todo` و `set_next_goal`.
- [ ] **`4.4.2`** تکمیل جریان پرش از چت `/coach` و ویجت شناور به دقیقاً همان راند/`tick` و بازیکن در بازپخش ۲بعدی.
- [ ] **`4.4.3`** پیاده‌سازی انتقال پیش‌نمایش سناریوی اصلاح پیشنهادی مربی (`Before/After`) به تخته تاکتیک.

---

### فاز ۵ — بلوغ کامل تخته تاکتیک (`فردی → گروهی`) · `۰ / ۱۶` ⚪
*سند مرجع:* [`/docs/V6_PHASE5_STRAT_BOARD_SPEC.md`](./docs/V6_PHASE5_STRAT_BOARD_SPEC.md)

#### گام ۵.۱ — اسکیمای نسخه‌دار و معماری لایه‌های جدید · `۰ / ۳` ⚪
- [ ] **`5.1.1`** تعریف `strat.schema.v2` (`schema_version`, `scope: solo|club`, `source_context`, لایه‌های `actual`/`suggested`/`utility`/`sightlines`/`timing`) با سازگاری عقب‌رو با طرح‌های `v1`.
- [ ] **`5.1.2`** همگام‌سازی اعتبارسنجی مختصات `[0..1024]` و سقف عناصر بین `server/services/ai-tools/registry.js` و `strat-board.js`.
- [ ] **`5.1.3`** ساخت تبدیل‌گر `v1 → v2`، کنترل نمایش مستقل هر لایه و پشتیبانی کامل `Undo/Redo` روی عناصر جدید.

#### گام ۵.۲ — ابزارهای تعلیمی جدید روی بوم (`Before/After` و هندسه) · `۰ / ۳` ⚪
- [ ] **`5.2.1`** افزودن حالت مقایسهٔ **`Before` / `After` / `Overlay`** روی بوم تخته تاکتیک.
- [ ] **`5.2.2`** افزودن ابزار مخروط خط دید / زاویهٔ هولد (`FOV / Hold Angle Cone`) با کنترل زاویه و طول.
- [ ] **`5.2.3`** افزودن بردار کامل پرتاب یوتیلیتی (`Origin → Landing` + شعاع اثر) و برچسب فاز زمانی (`0s / +3s / +6s`).

#### گام ۵.۳ — ورود مستقیم سناریو از دمو و بازپخش (`Auto-Seeding`) · `۰ / ۳` ⚪
- [ ] **`5.3.1`** ساخت تابع خالص `buildStratSceneFromReplayMoment` برای قرار دادن موقعیت واقعی بازیکنان، طبقه، بمب و یوتیلیتی فعال روی لایهٔ `actual`.
- [ ] **`5.3.2`** افزودن دکمهٔ «باز کردن روی تخته تاکتیک» در کارت مکث بازپخش، پنل رویداد رادار و کارت خطاهای راندی.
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
