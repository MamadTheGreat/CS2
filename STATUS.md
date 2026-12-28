# نقشهٔ راه جامع توسعهٔ نسل ششم **`MatchMind CS2`** (`v6.0`)

> **تاریخ تدوین:** ۲۸ دسامبر ۲۰۲۶  
> **پایهٔ معماری:** نسخهٔ تکمیل‌شدهٔ `v5.0` ([`docs/archive/STATUS_V5.md`](./docs/archive/STATUS_V5.md) — `۵۹ / ۵۹ ✅`) + ارتقاهای پس از آن (نوار/دکمهٔ واضح قطع اتصال Google Drive، بلور لودینگ صفحه، Tooltip فازهای اسموک در رادار، فعال‌سازی Ghost در تمام راندها، هماهنگ‌سازی شمارندهٔ یوتیلیتی رادار، منوی پشتهٔ اسکرول‌دار رویدادهای هم‌پوشان و پاک‌سازی ریشهٔ پروژه — سرویس‌ورکر **`cs2-lobby-pwa-v138`**)  
> **فاز فعلی پروژه:** 🟡 **فاز ۱ تکمیل شد (`۹ / ۹ ✅`) · در آستانهٔ فاز ۲ (`۳ / ۲۵` گام ✅)** · پیشرفت کل: **`۹ / ۷۲ ✅` (`۱۳٪`)**  
> **وضعیت اجرایی:** ✅ **فاز ۱ (`Security-by-Default`) با تکمیل اقدام `۱.۳.۳` و گام `۱.۳` (`۳ / ۳` ✅) بسته شد** (`Secure Route Checklist` و قوانین ثبت سیاست در `/docs/CODING_CONVENTIONS.md` درج شد)؛ **اقدام عملی بعدی: `۲.۱.۱`** — ممیزی و اصلاح موارد مرزی `K/D/A`, `ADR`, `HS%` و `Multi-kills`.  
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
| **۲** | حسابرسی عمیق آمارها و بازطراحی احتمال برد / نوسان راند | ۵ | ۱۵ | ۰ / ۱۵ | ⚪ در انتظار |
| **۳** | موتور درک عمیق تاکتیکی CS2 | ۵ | ۱۴ | ۰ / ۱۴ | ⚪ در انتظار |
| **۴** | مستر پرامپت واحد مربی، بافت مشترک و بازپخش ۲بعدی | ۴ | ۱۲ | ۰ / ۱۲ | ⚪ در انتظار |
| **۵** | بلوغ کامل تخته تاکتیک (`فردی → گروهی`) | ۶ | ۱۶ | ۰ / ۱۶ | ⚪ در انتظار |
| **۶** | ممیزی نهایی، آزمون یکپارچه و همگام‌سازی مستندات | ۲ | ۶ | ۰ / ۶ | ⚪ در انتظار |
| **جمع** | **کل نقشهٔ راه `MatchMind CS2 v6.0`** | **۲۵** | **۷۲** | **۹ / ۷۲** | **۱۳٪** |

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

### فاز ۲ — حسابرسی عمیق آمارها و بازطراحی احتمال برد / نوسان راند · `۰ / ۱۵` ⚪
*سند مرجع:* [`/docs/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md`](./docs/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md)

#### گام ۲.۱ — ممیزی آمارهای پایهٔ نبرد و بقا · `۰ / ۳` ⚪
- [ ] **`2.1.1`** ممیزی و اصلاح موارد مرزی `K/D/A`, `ADR`, `HS%` و `Multi-kills` (warmup، knife، TK، suicide، OT، بات/disconnect و دمیج واقعی بالای HP).
- [ ] **`2.1.2`** ممیزی دقیق `KAST%` و `Opening Duels` در `node_pipeline.mjs` و `normalizers.js`.
- [ ] **`2.1.3`** ممیزی `Trade / Untraded` و `Clutch 1vX` (تفکیک دقیق `won` / `saved` / `lost` بدون دوبارشماری).

#### گام ۲.۲ — ممیزی آمارهای مکانیک، ایم و هیت‌باکس · `۰ / ۳` ⚪
- [ ] **`2.2.1`** بازبینی دقیق `TTD` و `ttd_confidence` روی تمام حالت‌های انسداد (دود، دیوار، فلش، چندطبقه).
- [ ] **`2.2.2`** ممیزی `Counter-Strafe%`، `Crosshair Placement (deg)` و نرخ‌های شلیک با رعایت کامل `null`-safe در دموهای قدیمی.
- [ ] **`2.2.3`** ممیزی نواحی `Hitbox` و تطبیق تعداد ضربات/دمیج نواحی با مجموع واقعی برخورد به دشمن.

#### گام ۲.۳ — ممیزی آمارهای یوتیلیتی، اقتصاد و آبجکتیو · `۰ / ۳` ⚪
- [ ] **`2.3.1`** ممیزی `Flashbang` (مدت کور شدن دشمن/هم‌تیمی/خود، اسیست فلش و تطبیق `best_flash_throw` با رویدادهای `blind`).
- [ ] **`2.3.2`** ممیزی `HE`, `Molotov/Inc`, `Smoke`, `Decoy` و `Unused Utility on Death` (ممانعت از شمردن آیتم مصرف‌شده/انداخته‌شده).
- [ ] **`2.3.3`** ممیزی `Bomb Plant / Defuse` و طبقه‌بندی ردهٔ خرید راندها (`Pistol`/`Eco`/`Force`/`Half`/`Full Buy`) بر اساس `freezetime_end`.

#### گام ۲.۴ — بازطراحی کامل موتور احتمال برد و نوسان راند · `۰ / ۳` ⚪
- [ ] **`2.4.1`** ارتقای `demo-extractor/win_prob_table.mjs` به نسخهٔ `v6.0` (افزودن زمان باقی‌ماندهٔ راند/تایمر C4، مجموع HP، کیت دیفیوز، ضریب واقعی‌تر اقتصاد تا `±22%` و ضریب سبک تعادل مپ با سازگاری عقب‌رو).
- [ ] **`2.4.2`** ایجاد تست کالیبراسیون اختصاصی `demo-extractor/tests/win_prob_calibration_test.mjs` (مقایسهٔ سناریوهای `4s` vs `30s`، `Full Buy` vs `Eco`، `Kit/HP` و قیود `0..100` و `CT+T=100`).
- [ ] **`2.4.3`** به‌روزرسانی `public/js/components/swing-chart.js` و tooltipهای `fa`/`en` برای نمایش شفاف عوامل مؤثر هر نقطهٔ احتمال برد.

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
