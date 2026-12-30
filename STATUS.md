# نقشهٔ راه و ردیاب انسجام توسعهٔ نسل هفتم **`MatchMind CS2`** (`v7.0`)

> **تاریخ تدوین:** ۳۰ دسامبر ۲۰۲۶  
> **پایهٔ معماری:** نسخهٔ تکمیل‌شدهٔ `v6.0` ([`docs/archive/STATUS_V6.md`](./docs/archive/STATUS_V6.md) — `۷۲ / ۷۲ ✅`) + تب بازرسی رویدادها (`matches-audit.js`) — سرویس‌ورکر فعلی **`cs2-lobby-pwa-v194`**  
> **فاز فعلی پروژه:** 🟡 **فاز ۲ در حال اجرا (`گام ۲.۲`) — `۱ / ۵` فاز · `۴ / ۱۳` گام · پیشرفت کل: `۱۹ / ۴۲` (`۴۵٪`)**  
> **اقدام عملی بعدی:** **`2.2.1`** — افزودن نوع `good_play` و فیلدهای `polarity`/`scope`/`confidence` در `critical_moments.mjs` ([`V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md`](./docs/V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md))
>
> ⚠️ **نقش این سند و اسناد مکمل `V7_PHASE*_SPEC.md`:**  
> - تمام **جزئیات فنی، فرمول‌ها، اسکیماها، آستانه‌ها، فایل‌های هدف و معیارهای پذیرش (`DoD`)** در ۵ فایل مکمل [`/docs/V7_PHASE*_SPEC.md`](./docs/) نگهداری می‌شوند و مبنای دقیق پیاده‌سازی هستند.  
> - فایل **`STATUS.md`** نقش **ستون فقرات هماهنگی و ردیاب وضعیت** کل `v7.0` را دارد و پس از اتمام هر اقدام عملی، گام یا فاز باید بلافاصله چک‌باکس، جدول کلان، خط «اقدام عملی بعدی» و بخش ۵ («لاگ اجرا و تغییرات») در آن به‌روز شود.

---

## ۱. هدف نهایی، وضعیت مبنا و تصمیم‌های قفل‌شدهٔ `v7.0`

**هدف کلان `v7.0`:** یکدست‌سازی، کالیبراسیون و عمق‌بخشی کل زنجیرهٔ تحلیل و تشخیص بازی CS2 (از استخراج `.dem` تا موتور احکام، `critical_moments`، رادار، تب بازرسی و مربی هوشمند) به‌طوری که علت واقعی برد/باخت راندها، اشتباهات فردی و تیمی و کارهای درست کلیدی با دقت بالا و بدون تناقض تشخیص داده شوند.

### ۴ تصمیم قفل‌شدهٔ معماری (`v7.0`)
1. **محدودهٔ تشخیص:** پوشش هم‌زمان **اشتباهات فردی و تیمی** به همراه **کارهای درست کلیدی** (`polarity: 'mistake' | 'good_play'`, `scope: 'player' | 'team'`).
2. **تأمین دادهٔ لحظه‌ای:** ذخیرهٔ **اسنپ‌شات سبک مرگ و پرتاب مستقیم داخل JSON اصلی (`deep.json`)** بدون نیاز به بازکردن `replay.bin.gz` در درخواست‌های API.
3. **تعادل دقت و پوشش:** برچسب `confidence: 'high' | 'medium' | 'low'` روی تمام احکام؛ **نمایش پیش‌فرض موارد مطمئن (`high`)** همراه **فیلتر اختیاری اطمینان متوسط/پایین** در UI.
4. **سازگاری دموهای قبلی (`v5/v6`):** اجرای **بازمحاسبهٔ حداقلی قطعی** از داده‌های موجود + **پیشنهاد آپلود/پردازش مجدد** در UI برای دریافت سیگنال‌های کامل نسل هفتم.

### وضعیت فنی مبنا (تأییدشده پیش از آغاز `v7.0`)
- `npm run i18n:check`: **PASSED** (کلاینت `fa=3388, en=3388` در `57` namespace · `HTML t() refs=533` · سرور `fa=208, en=208`)
- `npm run build` / `npm run lint`: **PASSED** (`143` فایل JS + `eslint firestore.rules`)
- `node demo-extractor/tests/smoke_contract_test.mjs --strict`: **PASSED** (`250 passed, 0 failed`)
- سرویس‌ورکر مبنا: **`cs2-lobby-pwa-v182`**
- فیکسچرهای مرجع آزمایش (`npm run demos:fetch` + دیتاست ممیزی [`AUDIT_NUKE_ANUBIS.md`](./docs/AUDIT_NUKE_ANUBIS.md)): `Anubis.prime.dem.bz2` (باخت ۶–۱۳)، `Nuke.prime.dem.bz2` (باخت ۲–۱۳)، `Dust2-prime.dem.bz2`، `Inferno-prime.dem.bz2`، `dust2-club.5v5.dem`، `inferno-club.5v5.dem`

### خط‌قرمزهای غیرقابل‌مذاکره (`v7.0`)
- حفظ کامل ایزوله‌سازی `solo_pro` از کلاب ۵v۵ (`route-policy.js`, `allowPublicUser: false`, `ownership-guard.js`).
- صفر راز در مرورگر (`Zero Secrets`) و حفظ الگوی `esc()` (تست `RT-10`) و ممنوعیت `window.alert`/`confirm`/`open`.
- صداقت آماری (`null`-Safe): دادهٔ مفقود یا نمونهٔ ناکافی هرگز `0` یا اشتباه قطعی فرض نمی‌شود.
- حفظ فایل‌های یکپارچهٔ `node_pipeline.mjs`، `public/radar-map.js` و `public/i18n/i18n.js`، الگوی Barrel و صفر چرخه (`cycles: 0`).
- دوزبانه‌سازی متقارن (`fa`/`en`) و ارتقای `CACHE_NAME` در `/public/sw.js` با هر تغییر کلاینت.

---

## ۲. نقشهٔ اسناد مکمل اجرایی (`v7.0` — مرجع پیاده‌سازی)

| فاز | سند مکمل اجرایی | تمرکز فنی و مسئولیت سند |
| :---: | :--- | :--- |
| **۱** | [`/docs/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md`](./docs/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md) | پوشش مکانی ۹ مپ، `occlusion_walls`، اسنپ‌شات سبک مرگ و پرتاب در `deep.json`، اسکیما و منطق ریشهٔ `classifyRoundOutcomeReason` |
| **۲** | [`/docs/V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md`](./docs/V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md) | راستی‌آزمایی `tactical_denial`، کالیبراسیون `Model C v2` و سهمیه‌بندی دسته‌ها در `critical_moments.mjs` |
| **۳** | [`/docs/V7_PHASE3_VERDICT_ENGINE_SPEC.md`](./docs/V7_PHASE3_VERDICT_ENGINE_SPEC.md) | موتور یکپارچهٔ `verdict_engine.mjs` + `mistakes.js` (اشتباهات فردی/تیمی، کارهای درست کلیدی، سطوح `confidence` و بازمحاسبهٔ `v5/v6`) |
| **۴** | [`/docs/V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md`](./docs/V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md) | اتصال `coaching`/`recaps`/`tactical_fact_sheet`/`Coach Master Prompt v7`، رادار `good_play` و ابطال کش قدیمی Drive (`analyzerVersion`) |
| **۵** | [`/docs/V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md`](./docs/V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md) | UI تب ارزیابی با فیلتر اطمینان و بنر بازمحاسبه، رفع باگ `matches-audit.js`، دوزبانه‌سازی و کالیبراسیون روی دموهای واقعی |

---

## ۳. جدول کلان پیشرفت (`۵` فاز · `۱۳` گام · `۴۲` اقدام عملی اتمی)

| فاز | عنوان فاز | گام‌ها | اقدامات | انجام‌شده | وضعیت |
| :---: | :--- | :---: | :---: | :---: | :---: |
| **۱** | بنیاد مکانی، اسنپ‌شات لحظه‌ای و علت ریشهٔ راند | ۳ | ۱۶ | ۱۶ / ۱۶ | ✅ تکمیل‌شده |
| **۲** | کالیبراسیون `Model C v2` و سهمیه‌بندی `critical_moments` | ۲ | ۶ | ۳ / ۶ | 🟡 در حال اجرا |
| **۳** | موتور یکپارچهٔ احکام بازی (`Play Verdict Engine`) | ۳ | ۷ | ۰ / ۷ | ⏳ در انتظار شروع |
| **۴** | هم‌ترازی مربی هوشمند، رادار ۲بعدی و نسخه‌دار کردن کش | ۲ | ۵ | ۰ / ۵ | ⏳ در انتظار شروع |
| **۵** | رابط کاربری، تب بازرسی، دوزبانه‌سازی و ممیزی رگرسیون | ۳ | ۸ | ۰ / ۸ | ⏳ در انتظار شروع |
| **جمع** | **کل نقشهٔ راه `MatchMind CS2 v7.0`** | **۱۳** | **۴۲** | **۱۹ / ۴۲** | **۴۵٪** |

---

## ۴. چک‌باکس هماهنگی فازها، گام‌ها و اقدامات عملی

### فاز ۱ — بنیاد مکانی، اسنپ‌شات لحظه‌ای و علت ریشهٔ راند · `۱۶ / ۱۶` ✅
*مرجع جزئیات اجرایی:* [`V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md`](./docs/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md)

#### گام ۱.۱ — پوشش مکانی ۹ مپ و هندسهٔ انسداد (`۱۰ / ۱۰` ✅)
- [x] **`1.1.1`** پیاده‌سازی موتور `nearest_callout` هم‌طبقه (`<= 180u`) و تکمیل پوشش AABB برای `de_anubis` و `de_nuke` سه‌بعدی (`§۲` — اقدام `1.1.1`).
- [x] **`1.1.2a`** تکمیل پوشش مناطق **`de_dust2`** و هم‌ترازی با `radar-map.js` + نرخ `null <= 5%` روی `Dust2-prime` (`§۲` — اقدام `1.1.2a`).
- [x] **`1.1.2b`** تکمیل پوشش مناطق **`de_inferno`** و هم‌ترازی با `radar-map.js` + نرخ `null <= 5%` روی `Inferno-prime` (`§۲` — اقدام `1.1.2b`).
- [x] **`1.1.2c`** تکمیل پوشش مناطق **`de_mirage`** و هم‌ترازی با `radar-map.js` + بنچمارک `mirage_ot_reference` (`§۲` — اقدام `1.1.2c`).
- [x] **`1.1.2d`** تکمیل پوشش مناطق **`de_ancient`** و هم‌ترازی با `radar-map.js` + تطابق `ancient.json` (`§۲` — اقدام `1.1.2d`).
- [x] **`1.1.2e`** تکمیل پوشش مناطق **`de_overpass`** (با بازهٔ `z`) و هم‌ترازی با `radar-map.js` (`§۲` — اقدام `1.1.2e`).
- [x] **`1.1.2f`** تکمیل پوشش مناطق سه‌بعدی **`de_train`** (`z_required: true`, `z_threshold: -50`) و هم‌ترازی با `radar-map.js` (`§۲` — اقدام `1.1.2f`).
- [x] **`1.1.2g`** تکمیل پوشش مناطق سه‌بعدی **`de_vertigo`** (`z_required: true`, `z_threshold: 11700`)، هم‌ترازی `radar-map.js` و قفل `۹` مپ (`§۲` — اقدام `1.1.2g`).
- [x] **`1.1.3`** افزودن گارد بتن بین طبقات در `tactical_geometry.mjs` و تکمیل `occlusion_walls` / `map_specific_rules` در `de_anubis.json` و `de_nuke.json` (`§۲` — اقدام `1.1.3`).
- [x] **`1.1.4`** هم‌ترازی `occlusion_walls`, `height_band` و جداسازی `map_key` قوانین اختصاصی در `۷` مپ باقی‌مانده (`§۲` — اقدام `1.1.4`).

#### گام ۱.۲ — اسنپ‌شات سبک مرگ و پرتاب داخل `deep.json` (`۴ / ۴` ✅)
- [x] **`1.2.1`** ثبت اسنپ‌شات سبک مرگ (`victim_active_weapon`, `victim_utility_*`, `trade_window_status`, `support_teammate_ids`) روی `kill` در `node_pipeline.mjs` (`§۳` — اقدام `1.2.1`).
- [x] **`1.2.2`** ریشه‌کنی کامل باگ `expire_as_detonate` در ثبت زمان انفجار یوتیلیتی (`10.5s` پرواز و قفل روی `detonate`) در `node_pipeline.mjs` (`§۳` — اقدام `1.2.2`).
- [x] **`1.2.3`** افزودن `throw_snapshot` (شامل `is_post_wipe_noise`) روی `utility_throws` و رفع تناقض `ut.failed` / `failedThrowsByP` با `Model C` (`§۳` — اقدام `1.2.3`).
- [x] **`1.2.4`** ترازسازی `unused_utility_on_death` در سطح هر راند و خلاصهٔ بازیکن/تیم (`§۳` — اقدام `1.2.4`).

#### گام ۱.۳ — قرارداد اسکیما و منطق `classifyRoundOutcomeReason` (`۲ / ۲` ✅)
- [x] **`1.3.1`** به‌روزرسانی سازگار با عقب‌رو در `cs2-ai-deep.schema.json` و `cs2-ai-overview.schema.json` (`§۴` — اقدام `1.3.1`).
- [x] **`1.3.2`** بازنویسی سلسله‌مراتب `classifyRoundOutcomeReason` (اولویت `eco_upset`/`clutch`/`advantage_thrown`/`fast_collapse` و پالایش TK/پایان راند) (`§۴` — اقدام `1.3.2`).

---

## فاز ۲ — کالیبراسیون `Model C v2` و سهمیه‌بندی `critical_moments` · `۳ / ۶` 🟡
*مرجع جزئیات اجرایی:* [`V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md`](./docs/V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md)

#### گام ۲.۱ — راستی‌آزمایی هندسی/رفتاری و `Model C v2` (`۳ / ۳` ✅)
- [x] **`2.1.1`** اعمال گیت دیوار واسط، هم‌راستایی مسیر و حذف کمپ‌کردن/پاک‌سازی در `tactical_behavior.mjs` (`§۲.۱.۱`).
- [x] **`2.1.2`** کالیبراسیون `utility_effectiveness.mjs` (`model_c_2.0.0`): کنترل سقف امتیاز `tactical_denial` و تفکیک ناحیهٔ خالی/اسموک تکراری (`§۲.۱.۲`).
- [x] **`2.1.3`** ثبت `good_play_reason` روی پرتاب‌های مؤثر برای اتصال به احکام مثبت و `critical_moments` (`§۲.۱.۳`).

#### گام ۲.۲ — سهمیه‌بندی و تنوع‌بخشی `critical_moments` (`۰ / ۳`)
- [ ] **`2.2.1`** افزودن نوع `good_play` و فیلدهای `polarity`/`scope`/`confidence` در `critical_moments.mjs` (`§۳.۲.۱`).
- [ ] **`2.2.2`** پیاده‌سازی انتخاب سهمیه‌بندی‌شده (`swing`, `clutch`, `mistake`, `good_play`, سقف محدود `tactical_denial`) (`§۳.۲.۲`).
- [ ] **`2.2.3`** افزودن و عبور تست کالیبراسیون تنوع `critical_moments` روی فیکسچرهای مرجع (`§۳.۲.۳`).

---

### فاز ۳ — موتور یکپارچهٔ احکام بازی (`Play Verdict Engine`) · `۰ / ۷` ⏳
*مرجع جزئیات اجرایی:* [`V7_PHASE3_VERDICT_ENGINE_SPEC.md`](./docs/V7_PHASE3_VERDICT_ENGINE_SPEC.md)

#### گام ۳.۱ — ساختار خروجی یکپارچه و ماژول خالص مشترک (`۰ / ۲`)
- [ ] **`3.1.1`** گسترش قرارداد `mistakes.js` به ساختار واحد `verdicts` (`mistakes` + `good_plays`, `scope`, `confidence`) بدون شکستن importها (`§۲.۱.۱`).
- [ ] **`3.1.2`** پیاده‌سازی هستهٔ خالص `demo-extractor/verdict_engine.mjs` قابل‌استفاده هم‌زمان در پایپ‌لاین و سرور (`§۲.۱.۲`).

#### گام ۳.۲ — قواعد کامل اشتباهات فردی و تیمی (`۰ / ۳`)
- [ ] **`3.2.1`** قواعد فردی مرگ، ترید و موقعیت‌گیری: `UNTRADED_ISOLATED_DEATH` (بدون سقف `20s`)، `MISSED_TRADE_OPPORTUNITY` (هم‌طبقه در Nuke)، `REPEATED_ZONE_DEATH` و `POST_PLANT_OVERPEEK` (`§۳` — اقدام `3.2.1`).
- [ ] **`3.2.2`** قواعد فردی سلاح در دست و یوتیلیتی: `CAUGHT_WITH_UTILITY`، `DIED_WITH_UNUSED_UTILITY`، `WASTED_UTILITY_CLUSTER` (`Model C v2`) و `TEAM_FLASH_COSTED_DEATH` (`§۳` — اقدام `3.2.2`).
- [ ] **`3.2.3`** قواعد اشتباهات تیمی (`MAN_ADVANTAGE_THROWN`, `ANTI_ECO_UPSET_COLLAPSE`, `MULTI_DEATH_CLUSTER`, `STALLED_LATE_EXECUTE`) (`§۳` — اقدام `3.2.3`).

#### گام ۳.۳ — کارهای درست کلیدی و بازمحاسبهٔ `v5/v6` (`۰ / ۲`)
- [ ] **`3.3.1`** پیاده‌سازی کارهای درست کلیدی فردی و تیمی (`KEY_OPENING_IMPACT`, `CLEAN_TRADE_EXECUTION`, `CLUTCH_CONVERSION`, `HIGH_IMPACT_UTILITY_PLAY`, `DISCIPLINED_TEAM_CONVERSION`) (`§۴` — اقدام `3.3.1`).
- [ ] **`3.3.2`** پیاده‌سازی بازمحاسبهٔ حداقلی `null`-safe برای دموهای `v5/v6` همراه پرچم `recommend_reupload` (`§۴` — اقدام `3.3.2`).

---

### فاز ۴ — هم‌ترازی مربی هوشمند، رادار ۲بعدی و نسخه‌دار کردن کش · `۰ / ۵` ⏳
*مرجع جزئیات اجرایی:* [`V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md`](./docs/V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md)

#### گام ۴.۱ — هم‌ترازی مربی AI، `coaching.js` و `recaps.js` (`۰ / ۲`)
- [ ] **`4.1.1`** اتصال `coaching.js`, `recaps.js` و `normalizers.js` به احکام `v7.0` با حفظ مرزبندی `solo_pro` (`§۲` — اقدام `4.1.1`).
- [ ] **`4.1.2`** تزریق `verified_verdicts` به `tactical_fact_sheet.mjs`, `chat-context.js` و مستر پرامپت `coach-master-prompt.js` (`v7.0.0`) (`§۲` — اقدام `4.1.2`).

#### گام ۴.۲ — پیش‌محاسبهٔ رادار و ابطال کش قدیمی Drive (`۰ / ۳`)
- [ ] **`4.2.1`** پیش‌محاسبهٔ `verdicts` با `verdict_engine.mjs` و تزریق مستقیم به `extractCriticalMoments` در `node_pipeline.mjs` (`§۳` — اقدام `4.2.1`).
- [ ] **`4.2.2`** افزودن پشتیبانی `good_play`، مکث خودکار روی احکام و سوئیچ خودکار طبقهٔ `upper/lower` در `public/radar-map.js` (`§۳` — اقدام `4.2.2`).
- [ ] **`4.2.3`** افزودن کنترل `verdict_engine_version === '7.0.0'` به `match-insights-cache.json` در `matches.js`، `upload.js` و `personal.routes.js` (`§۳` — اقدام `4.2.3`).

---

### فاز ۵ — رابط کاربری، تب بازرسی، دوزبانه‌سازی و ممیزی رگرسیون · `۰ / ۸` ⏳
*مرجع جزئیات اجرایی:* [`V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md`](./docs/V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md)

#### گام ۵.۱ — بازطراحی تب ارزیابی بازی در `matches-views.js` (`۰ / ۲`)
- [ ] **`5.1.1`** نمایش پیش‌فرض احکام `high` + فیلتر اختیاری `medium/low`، تفکیک اشتباه/کار درست و فردی/تیمی با رعایت `esc()` (`§۲` — اقدام `5.1.1`).
- [ ] **`5.1.2`** افزودن بنر پیشنهاد آپلود مجدد برای دموهای `v5/v6` با توضیح سیگنال‌های بازمحاسبه‌شده (`§۲` — اقدام `5.1.2`).

#### گام ۵.۲ — رفع باگ تب بازرسی و همگام‌سازی دوزبانه (`۰ / ۲`)
- [ ] **`5.2.1`** اصلاح `matches-audit.js` برای خواندن `deepDoc.critical_moments` از ریشه و افزودن احکام `v7.0` به بازرسی رویدادها (`§۳` — اقدام `5.2.1`).
- [ ] **`5.2.2`** تکمیل متقارن کلیدهای `i18n.js`, `server/locales/registry.js` و `matches-data.js` (`fa`/`en`) (`§۳` — اقدام `5.2.2`).

#### گام ۵.۳ — کالیبراسیون واقعی، PWA و بستن `v7.0` (`۰ / ۴`)
- [ ] **`5.3.1`** ساخت `v7_verdict_calibration_test.mjs` و تأیید عملی روی دموی `Anubis.prime.dem.bz2` (باخت `۶–۱۳`) (`§۴` — اقدام `5.3.1`).
- [ ] **`5.3.2`** تأیید عملی و قفل سه‌بعدی `upper/lower` روی دموی `Nuke.prime.dem.bz2` (باخت `۲–۱۳`) + ثبت در `smoke_contract_test.mjs` (`§۴` — اقدام `5.3.2`).
- [ ] **`5.3.3`** ارتقای `public/sw.js` و عبور ۱۰۰٪ تمام گیت‌های کیفیت، امنیت (`RT-1..RT-10`) و قوانین Firestore (`§۴` — اقدام `5.3.3`).
- [ ] **`5.3.4`** همگام‌سازی `PROJECT_MAP.md`، `DOCS_INDEX.md`، `AGENTS.md` و بایگانی سند بستهٔ `v7.0` در `docs/archive/STATUS_V7.md` (`§۴` — اقدام `5.3.4`).

---

## ۵. لاگ اجرا و تغییرات

- **۳۰ دسامبر ۲۰۲۶ — افتتاح نقشهٔ راه و اسناد فنی نسل هفتم (`v7.0`) با ممیزی توأمان `Anubis` و `Nuke`:**
  - پس از ممیزی ریشه‌ای خروجی دموهای واقعی روی **`Anubis`** (باخت `۶–۱۳`، `۰` خطای بازیکن اصلی، `۳۲–۴۷٪` کال‌آوت `null`، `۱۰/۱۱` صحنهٔ رادار `tactical_denial`، `۲۹/۷۷` باگ `expire_as_detonate`) و **`Nuke`** (باخت `۲–۱۳`، محدودشدن به `۴` خطای پیش‌از۲۰ثانیه در `mistakes.js`، `۱۶–۲۲٪` کال‌آوت `null`، `۰` دیوار انسداد در طبقهٔ `lower`، `۴/۵` صحنهٔ رادار `tactical_denial`، `۲۴/۵۱` باگ `expire_as_detonate` و `۸` مورد `no_enemy_near_600u`) در کنار باگ خواندن `r.critical_moments` در `matches-audit.js`، نبود قوانین تیمی و کارهای درست کلیدی، نقشهٔ راه **`MatchMind CS2 v7.0`** تدوین و با داده‌های هر دو مپ همگام‌سازی شد (نسخهٔ تکمیل‌شدهٔ `v6.0` در `/docs/archive/STATUS_V6.md` محفوظ است).
  - ۵ سند مکمل اجرایی با جزئیات کامل پیاده‌سازی، فرمول‌ها و معیار پذیرش (`Anubis` + `Nuke`) ایجاد و به‌روزرسانی شدند:
    - `/docs/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md` (`۱۰` اقدام اتمی)
    - `/docs/V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md` (`۶` اقدام اتمی)
    - `/docs/V7_PHASE3_VERDICT_ENGINE_SPEC.md` (`۷` اقدام اتمی)
    - `/docs/V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md` (`۵` اقدام اتمی)
    - `/docs/V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md` (`۸` اقدام اتمی)
  - **ممیزی اتمی‌سازی پیش از شروع اجرا:** تمام اقدامات نقشهٔ راه بررسی و ۶ اقدام سنگین یا چندمنظوره (`1.1.1`، `1.1.2`، `1.2.2` قدیمی، `3.2.1`، `4.2.1`، `5.3.1`) به اقدامات اتمی کوچک‌تر و قابل‌اجرا در یک گامِ مستقل توسط AI شکسته شدند تا مجموع پروژه از `۳۰` به **`۳۶` اقدام عملی اتمی** برسد.
  - فهرست مستندات در `/docs/DOCS_INDEX.md` همگام‌سازی شد.
  - **اقدام عملی بعدی:** **`1.1.2a`** — تکمیل پوشش مناطق `de_dust2` و هم‌ترازی با `radar-map.js`.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.1` (`nearest_callout` هم‌طبقه و تکمیل مناطق `de_anubis` و `de_nuke`):**
  - جدول مناطق `de_anubis` (`۱۲ -> ۲۰` زون) و `de_nuke` سه‌بعدی (`۱۳ -> ۲۳` زون با قفل `z_required: true` حول `z_threshold: -495`) در `/demo-extractor/map_callouts.mjs` و `/public/radar-map.js` گسترش و هم‌تراز شدند (`۱۲۹` زون در ۹ مپ؛ سرویس‌ورکر به `cs2-lobby-pwa-v183` ارتقا یافت).
  - موتور fallback هم‌طبقه `nearest_callout` (`<= 180u`, `resolveAreaCalloutDetailed` / `resolveCalloutFromEventDetailed`) با قید سخت ایمنی در `inferMapNameFromWorldCoords` (`exact`-only در `node_pipeline.mjs`) اضافه شد تا نشت میان‌مپ (`Dust2`/`Inferno`) یا نشت بین طبقات `upper/lower` در `Nuke` رخ ندهد.
  - نتیجه روی داده‌های واقعی دموهای مرجع: نرخ `area_callout === null` در `Anubis.prime` از `45.4%` (`359/790`) به **`0.63%`** (`5/790`، نقاط خارج از نقشه) و در `Nuke.prime` از `32.3%` (`205/635`) به **`0.31%`** (`2/635`، پرتاب‌های آسمانی `>180u`) کاهش یافت، با **`۰`** نشت `upper/lower` و **`۰`** مغایرت در لاین‌آپ‌های `anubis.json` و `nuke.json`.
  - تست‌ها: `smoke_contract_test.mjs --strict` (`251/251 ✅` شامل `12D`)، `i18n:check ✅`، `build/lint ✅`، `redteam ✅`، `bun test firestore.rules ✅`.
- **۳۰ دسامبر ۲۰۲۶ — خردسازی اقدام `1.1.2` به ۷ اقدام تک‌مپی (`1.1.2a` تا `1.1.2g`):**
  - برای جلوگیری از تراکم بالا و خطای تداخل بین ۷ مپ هم‌زمان، اقدام `1.1.2` به **`۷` اقدام تک‌مپی مجزا** (`de_dust2`, `de_inferno`, `de_mirage`, `de_ancient`, `de_overpass`, `de_train`, `de_vertigo`) شکسته شد و کل نقشهٔ راه `v7.0` از `۳۶` به **`۴۲` اقدام اتمی** به‌روزرسانی گردید (`پیشنهاد اجرای مرحله‌ای هر مپ به صورت مستقل و تک‌دمایی`).
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2a` (تکمیل و کالیبراسیون مناطق `de_dust2`):**
  - جدول مناطق `de_dust2` در `/demo-extractor/map_callouts.mjs` و `/public/radar-map.js` از `۱۳` به **`۱۸`** زون گسترش و هم‌تراز شد (افزودن **`Pit`**، **`Long Doors`**، **`CT Mid`**، **`Outside Tunnels`**، **`Top Mid`** و اصلاح مرزبندی `Upper Tunnels`، `Catwalk`، `A Site`، `B Site`، `Outside Long`؛ مجموع زون‌های ۹ مپ **`۱۳۴`** و سرویس‌ورکر به `cs2-lobby-pwa-v184` ارتقا یافت).
  - نتیجه روی داده‌های واقعی دموهای مرجع Dust II: در **`dust2-club.5v5.dem`** (`۱۲۲۰` نقطه) نرخ `null` به **`0.00%`** (`exact: 1202, nearest: 18`) و در **`Dust2-prime`** (`۴۰۴` نقطه) به **`0.00%`** (`exact: 390, nearest: 14`) رسید، با **`۶/۶`** تطابق کامل لاین‌آپ‌های `dust2.json` و عبور تمام تست‌های قراردادی و امنیت.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2b` (تکمیل و کالیبراسیون مناطق `de_inferno`):**
  - جدول مناطق `de_inferno` در `/demo-extractor/map_callouts.mjs` و `/public/radar-map.js` از `۱۴` به **`۱۹`** زون گسترش و هم‌تراز شد (افزودن **`Church`**، **`Graveyard`**، **`Short A`**، **`Boiler`**، **`Bottom Banana`** و تکمیل لبه‌های `Pit`، `Apartments`، `Second Mid`، `Coffins`، `B Site`؛ مجموع زون‌های ۹ مپ **`۱۳۹`** و سرویس‌ورکر به `cs2-lobby-pwa-v185` ارتقا یافت).
  - نتیجه روی داده‌های واقعی دموهای مرجع Inferno: در **`inferno-club.5v5.dem`** (`۱۲۸۳` نقطه) نرخ `null` به **`0.00%`** (`exact: 1278, nearest: 5`) و در **`Inferno-prime`** (`۵۸۲` نقطه — پیش‌تر `۴.۹۸٪` + ۱۰۷ nearest) به **`0.00%`** (`exact: 579, nearest: 3`) رسید، با **`۶/۶`** تطابق کامل لاین‌آپ‌های `inferno.json` و حفظ ایزوله‌سازی `inferMapNameFromWorldCoords` مقابل `de_dust2`.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2c` (تکمیل و کالیبراسیون مناطق `de_mirage`):**
  - جدول مناطق `de_mirage` در `/demo-extractor/map_callouts.mjs` و `/public/radar-map.js` از `۱۷` به **`۲۱`** زون گسترش و هم‌تراز شد (افزودن **`Stairs`**، **`Ladder Room`**، **`TV Room`**، **`Back Alley`**، رفع تداخل `Palace`/`A Site`، و بستن شکاف‌های `Connector -> A Site` و `B Apartments -> B Site`؛ مجموع زون‌های ۹ مپ **`۱۴۳`** و سرویس‌ورکر به `cs2-lobby-pwa-v186` ارتقا یافت).
  - نتیجه روی داده‌ها و هندسهٔ مرجع Mirage: پوشش دقیق پیکسل‌های قابل‌بازی رادار `de_mirage.png` از `60.3%` به **`94.3%`** (`99.9%` با `nearest`) ارتقا یافت، تمام نقاط `mirage_ot_reference` (`25/25`)، `v4_mechanics_replay_reference` (`36/36`)، لاین‌آپ‌های `mirage.json` (`6/6`) و نقاط تاکتیکی `de_mirage.json` با **`0.00%`** خطای `null`/`nearest` دقیق شد.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2d` (تکمیل و کالیبراسیون مناطق `de_ancient`):**
  - جدول مناطق `de_ancient` در `/demo-extractor/map_callouts.mjs` و `/public/radar-map.js` از `۱۲` به **`۱۷`** زون گسترش و هم‌تراز شد (افزودن **`Lane`**، **`B Alley`**، **`A Long`**، **`Ruins`**، **`Water`** و بازتنظیم `Temple`، `A Site`، `Donut`، `House`، `Mid`، `Elbow` و `T Spawn`؛ مجموع زون‌های ۹ مپ **`۱۴۸`** و سرویس‌ورکر به `cs2-lobby-pwa-v187` ارتقا یافت).
  - نتیجه روی هندسهٔ مرجع Ancient: پوشش دقیق پیکسل‌های قابل‌بازی رادار `de_ancient.png` از `32.3%` به **`93.4%`** (`99.4%` با `nearest`) جهش یافت، تمام لاین‌آپ‌های `ancient.json` (`6/6`) و کلیهٔ نقاط تاکتیکی `de_ancient.json` (`chokes`/`entrances`/`holds`/`sightlines`/`retakes`) با **`۰`** خطای `null`/`nearest` دقیق شدند.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2e` (تکمیل و کالیبراسیون مناطق `de_overpass` با بازهٔ `z`):**
  - جدول مناطق `de_overpass` در `/demo-extractor/map_callouts.mjs` و `/public/radar-map.js` از `۱۲` به **`۲۰`** زون با بازهٔ ارتفاعی `z` گسترش و هم‌تراز شد (افزودن **`Heaven`**، **`ABC`**، **`Graffiti`**، **`Short`**، **`Construction`**، **`Party`**، **`Park`**، **`T Tunnels`** و بازتنظیم `A Site`، `B Site`، `Bathrooms`، `Bank`، `CT Spawn`، `Connector`، `Monster`، `Water`، `Fountain`، `Playground`، `Long A` و `T Spawn`؛ مجموع زون‌های ۹ مپ **`۱۵۶`** و سرویس‌ورکر به `cs2-lobby-pwa-v188` ارتقا یافت).
  - نتیجه روی هندسهٔ مرجع Overpass: پوشش دقیق پیکسل‌های قابل‌بازی رادار `hd/de_overpass.png` از `42.6%` (`46.4%` با `nearest`) به **`98.28%`** (`22042/22428`، **`99.87%`** با `nearest`) ارتقا یافت؛ تمام لاین‌آپ‌های `overpass.json` (`6/6` مبدأ و مقصد)، تمام نقاط تاکتیکی `de_overpass.json` (شامل رفع `null` در ۳ ورودی `overpass_ent_a_long`، `overpass_ent_b_monster` و `overpass_ent_b_short`) با **`۰`** خطا دقیق شدند و `inferMapNameFromWorldCoords` بدون تداخل میان‌مپ (`520 vs 182`) عبور کرد.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2f` (تکمیل و کالیبراسیون مناطق سه‌بعدی `de_train`):**
  - جدول مناطق `de_train` در `/demo-extractor/map_callouts.mjs` و `/public/radar-map.js` از `۱۰` به **`۱۸`** زون سه‌بعدی حول `z_threshold: -50` گسترش و هم‌تراز شد (افزودن **`Brown Halls Upper`** و **`Brown Halls Lower`** با قفل `z_required: true`، **`T Alley`**، **`T Main`**، **`Electric`**، **`CT Connector`**، **`Back B`**، **`B Ramp`** و بازتنظیم `B Upper`/`B Lower`، `A Site`، `B Site`، `Ivy`، `A Main`، `Popdog`، `Connector`، `CT Spawn` و `T Spawn`؛ مجموع زون‌های ۹ مپ **`۱۶۴`** و سرویس‌ورکر به `cs2-lobby-pwa-v189` ارتقا یافت).
  - نتیجه روی هندسهٔ مرجع Train (`hd/de_train.png` + `hd/de_train_lower.png`): پوشش دقیق پیکسل‌های قابل‌بازی از `43.30%` (`66.11%–72.04%` با `nearest`) به **`99.83%`** (`26633/26678`، **`100.00%`** با `nearest`، **`0` پیکسل گمشده**) روی هر دو طبقه رسید؛ **`۶/۶`** لاین‌آپ `train.json`، کلیهٔ نقاط تاکتیکی `de_train.json` (شامل اصلاح ۴ ورودی سایت از `nearest`/`Ivy` به **`exact`**)، **`۰`** نشت طبقهٔ `upper/lower` (و `null` دقیق در نبود `z`) و جداسازی کامل `inferMapNameFromWorldCoords` (`520 vs 120`, نسبت `4.33×`) تأیید شدند.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.2g` (تکمیل و کالیبراسیون مناطق سه‌بعدی `de_vertigo` و قفل نهایی ۹ مپ):**
  - جدول مناطق `de_vertigo` در `/demo-extractor/map_callouts.mjs` و `/public/radar-map.js` از `۸` به **`۱۵`** زون سه‌بعدی با قفل کامل `z_required: true` حول `z_threshold: 11700` گسترش و هم‌تراز شد (افزودن **`Elevator`**، **`Headshot`**، **`Crane`**، **`B Stairs`**، **`B Lobby`**، **`B Main`**، **`Lower A Ramp`** و بازتنظیم `A Site`، `B Site`، `CT Spawn`، `Mid`، `Lower Mid`، `Lower B Stairs`، `T Spawn` و `A Ramp`؛ مجموع کل زون‌های ۹ مپ **`۱۷۱`** و سرویس‌ورکر به `cs2-lobby-pwa-v190` ارتقا یافت).
  - نتیجه روی هندسهٔ مرجع Vertigo: طبقهٔ بالا (`hd/de_vertigo.png`, `z=11850`) به **`98.85%`** دقیق (**`100.00%`** با `nearest`, `0` گمشده) و طبقهٔ پایین (`hd/de_vertigo_lower.png`, `z=11520`) به **`97.45%`** دقیق (**`99.79%`** با `nearest`) رسید؛ **`۶/۶`** لاین‌آپ `vertigo.json`، تمام نقاط تاکتیکی `de_vertigo.json` (شامل رفع `nearest`/نام اشتباه در ۳ ورودی سایت)، **`۰`** نشت طبقهٔ `upper/lower` و جداسازی `inferMapNameFromWorldCoords` (`520 vs 320`, نسبت `1.63×`) تأیید شدند.
  - **قفل نهایی ۹ مپ در `smoke_contract_test.mjs`:** همگام‌سازی **`171`** زون بین سرور و `radar-map.js`، تطابق **`54/54`** مبدأ لاین‌آپ‌های ۹ مپ (`exact`) و جداسازی ۳ مپ چندطبقه (`de_nuke`, `de_train`, `de_vertigo`) قفل شدند.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.3` (گارد بتن بین طبقات، `height_band`/`z_range` و دیوارهای انسداد `de_anubis` و `de_nuke`):**
  - گارد صلب سقف/کف بتنی بین طبقات (`upper` vs `lower` برای `sight` و `utility` با پشتیبانی `allowRampDz` صرفاً وقتی `|dz| <= SAME_DECK_MAX_DZ_U`) و پشتیبانی اختیاری `height_band` / `z_range` به `isSegmentBlockedByWall` در `/demo-extractor/tactical_geometry.mjs` اضافه شد.
  - اسکیمای `/demo-extractor/data/map_tactics/map_tactics.schema.json` با `height_band`/`z_range` روی `occlusionWall` و `map_key` روی `mapSpecificRule` گسترش یافت و قید انطباق `map_key` در `/demo-extractor/tests/map_tactics_schema_test.mjs` و `/demo-extractor/node_pipeline.mjs` (با `normalizeMapName`) قفل شد تا قوانین ویژهٔ یک مپ هرگز به مپ دیگر نشت نکنند.
  - دیوارهای انسداد **`de_anubis.json`** از `3` به **`16`** دیوار/ستون (`Mid/Connector`، `Canal/Bridge`، `A Site`/`B Site Pillar`، `B Main`/`Back B`، `Dark/Palace`، `A Main/Boat`) افزایش یافت و **`de_nuke.json`** به **`17`** دیوار دارای `height_band` (`8` در `upper` و **`9`** در `lower`: `B Site/Control Room`، `Decon`، `Dark`، `Ramp Lower`، `Secret`، `Vents`) ارتقا داده شد همراه قفل `map_key` روی `anubis_t_mid_he_exec` و `nuke_squeaky_door_break` (با حفظ بازبودن `100%` خطوط دید کلیدی هر دو مپ و مسیر `CT Spawn -> Heaven` در Nuke).
  - تست‌های جامع بخش `7` در `/demo-extractor/tests/tactical_geometry_test.mjs` افزوده شدند (بدون تغییر فایل تحت `/public/`، بنابراین `sw.js` روی `cs2-lobby-pwa-v190` ثابت ماند).
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.1.4` و اتمام گام `1.1` (هم‌ترازی `occlusion_walls`، `height_band` و جداسازی `map_key` در کل ۹ مپ):**
  - دیوارهای انسداد هم‌تراز با رادار برای `۷` مپ باقی‌مانده افزوده و کالیبره شدند (`de_dust2`: `8`، `de_inferno`: `8`، `de_mirage`: `9`، `de_ancient`: `8`، `de_overpass`: `8` همراه `height_band`، **`de_train`**: `10` [`6 upper + 4 lower` همراه `height_band` حول `-50`]، **`de_vertigo`**: `10` [`6 upper + 4 lower` همراه `height_band` حول `11700`]). مجموع کل دیوارهای ۹ مپ به **`94`** رسید با **`۰`** انسداد اشتباه روی تمام **`36`** خط دید کلیدی (`key_sightlines`) و **`۰`** برخورد غیرمنتظره روی `retake_lanes` هفت مپ جدید.
  - الزام `rule.map_key === doc.map_name` در `/demo-extractor/tests/map_tactics_schema_test.mjs` (همراه ۲ تست منفی جدید) و بخش `8` تست جامع ۹ مپ در `/demo-extractor/tests/tactical_geometry_test.mjs` قفل شد؛ هیچ قانون ویژه‌ای (`door_break_he` / `coordinated_he_exec`) به مپ دیگر نشت نمی‌کند.
  - گام **`1.1`** کامل شد (**`۱۰ / ۱۰ ✅`**) و اقدام عملی بعدی به **`1.2.1`** (اسنپ‌شات سبک مرگ در `node_pipeline.mjs`) منتقل گردید.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.1` (اسنپ‌شات سبک مرگ روی `kill` در `node_pipeline.mjs`):**
  - به `analyzeDeathSupportContext` در `/demo-extractor/tactical_behavior.mjs` خروجی `nearby_teammate_ids` (هم‌تیمی‌های زنده و هم‌طبقه تا شعاع `25m`، مرتب‌شده بر اساس فاصله، حداکثر `4` شناسه) اضافه شد.
  - در `/demo-extractor/node_pipeline.mjs` (بدون دست‌کاری ساختار `replay.bin.gz` یا بازگرداندن `snapshots_by_player` به `deep.json`) روی هر رویداد `kill` معتبر فیلدهای سبک `victim_active_weapon`، `victim_active_weapon_category`، `victim_utility_items` (حداکثر ۶ آیتم خالص با کسر نارنجک‌های پرتاب‌شده نزدیک مرگ)، `victim_utility_count`، `victim_utility_value`، `victim_speed_2d`، `victim_blinded` / `victim_blinded_sec`، `support_teammate_ids` و `trade_window_status` (`traded` | `missed_close_teammate` | `blocked_by_smoke` | `blocked_by_wall` | `isolated_no_teammate` | `round_end_or_save`) ثبت شدند؛ برای `player_ticks` نیز fallback فقط‌خواندنی در نبود `replay_snapshots`، استفاده از `roundLiveEndByRn` برای تشخیص دقیق مرگ پس از پایان راند و خواندن `se.data.end_tick` برای دودهای فعال اصلاح شدند (`null`-safe کامل).
  - مجموعه تست جامع `/demo-extractor/tests/death_snapshot_test.mjs` (`8 passed, 0 failed`, میانگین سربار `298 bytes/kill`) اضافه و در `tactical_behavior_test.mjs` (`19 passed`) تأیید شد. بدون تغییر در `/public/`، بنابراین سرویس‌ورکر روی `cs2-lobby-pwa-v190` ثابت ماند.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.2` (ریشه‌کنی باگ `expire_as_detonate` در ثبت زمان انفجار یوتیلیتی):**
  - در `/demo-extractor/node_pipeline.mjs` پنجرهٔ تطبیق `matchedDet` از `6.5s` به **`10.5s`** با تطبیق اولویت‌بندی‌شدهٔ ۴سطحی (`entity_id` با سقف فاصلهٔ `320u`، سپس `thrower_steamid` با قید مکانی **`<= 120u`**، سپس `thrower` بدون مختصات و نهایتاً تطبیق مکانی `<= 120u`) گسترش یافت و **`fires` (`inferno_startburn`)** نیز در `detonateRowsForMatching` برای تطبیق دقیق `molotov`/`incgrenade` (بدون افزایش مصنوعی شمار بازیابی‌ها) اضافه شد.
  - منبع تطبیق منحصراً رویدادهای واقعی انفجار است (`smokegrenade_expired`/`fade` صریحاً فیلتر می‌شوند)؛ سقف زمانی **`10.5s`** روی **همهٔ** تطبیق‌ها از جمله `entity_id` اعمال شد تا بازیافت `entity_id` در همان راند یا `trajEndTick`های `20–31s` هرگز جای `detonate_tick` ننشینند. پنجرهٔ `findThrownOriginWithTick` نیز از `14s` به `10.5s` محدود شد.
  - گارد کیفیت سخت **`<= 12.0s`** و چک `utility_detonation_window` در `deep.quality.checks` افزوده شد؛ تست جدید `/demo-extractor/tests/utility_detonation_window_test.mjs` (`5 passed, 0 failed`) سناریوی اسموک بلند Nuke (`8.72s` بدون `entity_id` و با `trajEndTick=30.77s`)، بازیافت `entity_id` (`22s`)، `inferno_startburn` برای `molotov`/`incgrenade`، کلمپ `decoy` `24s` و `0` ناهنجاری روی فیکسچرهای مرجع را تأیید کرد. (توجه: فیکسچرهای خام `raw/Nuke.prime.dem.bz2` و `Anubis.prime.dem.bz2` روی این ماشین موجود نبودند؛ در تحلیل JSONهای موجود `public/assets/aistudio/` نیز دقیقاً علت `decoy`های `16.86–24.02s` و `trajEndTick`های `29.8–30.95s` شناسایی و پوشش داده شد.)
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.3` (افزودن `throw_snapshot` روی `utility_throws` و ترازسازی کامل `failed`/`effective`/`failedThrowsByP` با `Model C`):**
  - در `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json` فیلد اختیاری و `nullable` **`throw_snapshot`** روی `$defs.utilityThrow` و تعریف `$defs.utilityThrowSnapshot` (`additionalProperties: false`) شامل `thrower_alive_teammates`، `enemy_alive_count`، `round_elapsed_sec`، `man_state`، `had_post_plant`، `nearest_enemy_at_detonate_m`، `los_blocked_by_wall` و `is_post_wipe_noise` افزوده شد.
  - در `/demo-extractor/node_pipeline.mjs` محاسبهٔ `ut.throw_snapshot` با بهره‌گیری از `playerTicksByRoundForDeaths` (fallback فقط‌خواندنی)، `computeSameDeckDistance`، `isSegmentBlockedByWall`، تشخیص **`is_post_wipe_noise`** (وایب `<=1v3+` در لحظهٔ پرتاب یا `<=1.5s` پس از آن همراه `had_post_plant`/`isPostLiveEnd` یا انفجار پس از `roundOfficialEndTick`) و fallback مبتنی بر `kill` برای `man_state` در دموهای قدیمی پیاده‌سازی شد.
  - شمارش زودهنگام `failedThrowsByP` / `radarUtilByP` / `matchRadarUtil` پیش از `Model C` حذف و پس از هم‌ترازی سخت‌گیرانهٔ `ut.failed` / `ut.effective` با `utility_impact_tier` (`wasted_failed -> true/false`، `direct_impact|tactical_denial -> false/true`، `neutral_insufficient -> null/null`) منتقل شد تا هیچ تناقضی بین `Model C` و شمارش پرتاب‌های ناموفق باقی نماند.
  - در `public/radar-map.js` (`inferUtilityFailed`) اولویت قطعی به `utility_impact_tier` داده شد تا پرتاب‌های `neutral_insufficient` (`failed: null`) با fallback قدیمی `dmg === 0` اشتباه `failed` نشان داده نشوند و شمار رادار تک‌مچ/چندمچ با `overview.utility_summary.failed_throws` دقیقاً تراز شود؛ سرویس‌ورکر به **`cs2-lobby-pwa-v191`** ارتقا یافت.
  - تست جامع `/demo-extractor/tests/utility_throw_snapshot_test.mjs` (`4 passed, 0 failed`: صحت `throw_snapshot` و حذف تناقض `Model C`، تشخیص `is_post_wipe_noise`، انسداد دیوار در Mirage و جداسازی طبقات `upper/lower` در Nuke، و `null`-safe بودن دموهای فاقد `replay_snapshots`) اضافه و تست‌های `30A`/`30B`/`Regression [140]` در `smoke_contract_test.mjs` با قرارداد جدید `Model C` همگام شدند.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.2.4` و اتمام گام `1.2` (`۴ / ۴` ✅ — ترازسازی `unused_utility_on_death` در ۵ سطح):**
  - باگ اتصال ناقص `victim_utility_*` صرفاً روی `roundKillEvents` برطرف و پوشش کامل روی تمام رویدادهای `rAllKills` (شامل `teamkill`، مرگ ناشی از `world`/انفجار C4 و `self_elimination`) در `/demo-extractor/node_pipeline.mjs` برقرار شد.
  - ترازسازی ۵سطحی `unused_utility_on_death` شامل `dr.unused_utility_on_death_by_player` و `dr.utility_summary.unused_utility_on_death` (همراه `by_type` و `by_team`) در `deep.json`، خلاصهٔ بازیکن (`overview.players[].utility_summary.unused_utility_on_death`)، خلاصهٔ تیم (`by_team[].total_unused_on_death` / `total_unused_value_on_death` / `unused_utility_on_death`) و خلاصهٔ کل مچ (`overview.summary.utility_summary.unused_utility_on_death`) همراه چک تراز قطعی `utility_unused_reconciliation` در `deep.quality.checks` پیاده‌سازی شد (با حفظ سازگاری عقب‌رو و بودجهٔ `< 40KB` در دموهای فاقد `death_inventories`).
  - اسکیماهای `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json` و `/demo-extractor/Schema for AI/cs2-ai-overview.schema.json` (با `additionalProperties: false`) و تست جامع `/demo-extractor/tests/unused_utility_reconciliation_test.mjs` (`4 passed, 0 failed`) اضافه شدند و گام **`1.2`** با **`۴ / ۴ ✅`** به پایان رسید؛ اقدام عملی بعدی به **`1.3.1`** منتقل گردید.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.1` (به‌روزرسانی سازگار با عقب‌رو اسکیماهای JSON نسل هفتم):**
  - در `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json` فیلدهای سبک مرگ روی `event.data` (`victim_active_weapon`، `victim_active_weapon_category`، `victim_utility_items`، `victim_utility_count`، `victim_utility_value`، `victim_speed_2d`، `victim_blinded`/`victim_blinded_sec`، `trade_window_status`، `support_teammate_ids`، `teammate_nearest_m`، `tradeable_window`، `crossfire_support`، `smoke_blocked_support`، `wall_blocked_support`، `alive_teammates_count`) و ساختارهای اختیاری/nullable احکام (`verdictRecord`، `verdictsSummary`، `verdictsCollection`، `verdict_engine_version` در ریشه/`provenance` و `verdicts` روی راند/خلاصهٔ تاکتیکی/`deep`) افزوده شدند و سقف `critical_moments.maxItems` تا پیش از فاز ۲ روی `15` حفظ گردید.
  - در هر دو اسکیمای `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json` و `/demo-extractor/Schema for AI/cs2-ai-overview.schema.json`، مقادیر `advantage_thrown` و `fast_collapse` به `roundOutcomeReason.enum` و فیلدهای اختیاری `verdict_engine_version` / `verdicts_summary` در `overview` اضافه شدند (با حفظ سازگاری کامل با دموهای `v1..v6`).
  - تست‌های مثبت و ۱۰ سناریوی منفی نسل هفتم در `/demo-extractor/tests/v5_schema_contract_test.mjs` (`13 passed, 0 failed`، `overview $defs=62`, `deep $defs=50`) اضافه و تمام گیت‌های قراردادی و امنیتی عبور کردند (بدون تغییر در `/public/`، سرویس‌ورکر روی `cs2-lobby-pwa-v191` ثابت ماند)؛ اقدام عملی بعدی به **`1.3.2`** منتقل گردید.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `1.3.2` و اتمام کامل فاز ۱ (`۱۶ / ۱۶ ✅` — بازنویسی سلسله‌مراتب `classifyRoundOutcomeReason`):**
  - تابع `classifyRoundOutcomeReason` در `/demo-extractor/node_pipeline.mjs` (خط `~9254` همراه تزریق `roundClutchEvents`، `roundEndLimit`، `tickRate`، `mapName` و تعداد بازیکنان فعال) با پالایش دقیق کیل‌های پس از پایان راند، خودکشی‌های `freeze-time`/جهان و `teamkill` از زنجیرهٔ بازنگری بازنویسی شد تا سلسله‌مراتب واقعی ۹سطحی (`time_expired` ← `eco_upset` ← `clutch_win` ← `advantage_thrown` ← `fast_collapse` ← `retake_success`/`retake_denied` ← `site_execute_success` ← `utility_gap` ← `opening_advantage`/`untraded_isolation`) اجرا شود.
  - گاردهای کلیدی روی داده‌های واقعی Anubis/Nuke اعمال شدند: خواندن مستقیم `team_buy_categories` و اختلاف تجهیزات میانگین `>= 1800$` برای `eco_upset` (با محافظ `isPistolBoth`)، گارد `loserSevereEconDeficit` روی `advantage_thrown` و `utility_gap`، تشخیص `advantage_thrown` روی برتری `2+` نفره یا `5v4` پایدار `>= 4.0s` پس از کیل اول، تشخیص `fast_collapse` برای `>= 3` مرگ در `<= 5.0s` داخل محدودهٔ هم‌طبقه `<= 1100u` (یا بدون ترید متقابل با تفکیک طبقات Nuke)، و شرط‌های `winDmg >= 55`/`>= 2` فلش مؤثر + اختلاف امتیاز `Model C` روی `utility_gap` به همراه گارد `loserTeamkillCount === 0` روی `untraded_isolation`.
  - نگاشت کامل `advantage_thrown` و `fast_collapse` در `/public/js/pages/matches/matches-data.js` (`ROUND_OUTCOME_REASONS` + `ROUND_OUTCOME_REASON_FALLBACKS`)، `/public/i18n/i18n.js` (`fa.roundOutcome` / `en.roundOutcome`) و استایل چیپ در `/public/css/pages/matches.css` اضافه شد و سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v192`** ارتقا یافت.
  - تست جامع `/demo-extractor/tests/round_outcome_reason_test.mjs` (`9 passed, 0 failed`: پوشش هر ۱۱ علت ریشه، تمام اولویت‌ها و گاردهای `Anubis`/`Nuke` + تراز `fa`/`en`) اضافه شد؛ گام `1.3` (`۲ / ۲ ✅`) و **فاز ۱ (`۱۶ / ۱۶ ✅`)** کامل شدند و اقدام عملی بعدی به **`2.1.1`** در فاز ۲ منتقل گردید.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.1` (راستی‌آزمایی سه‌گانهٔ `tactical_denial` در `tactical_behavior.mjs` و هم‌ترازی جریان `throw_snapshot`):**
  - در `/demo-extractor/tactical_behavior.mjs` سه گیت ضدمثبت‌کاذب پیاده‌سازی شد: (۱) **گیت دیوار واسط و تفکیک طبقه** همراه export تابع `occlusionWallsBlockSegment`، حفظ دقیق `z`/`radar_x`/`radar_y`/`level` در نمونهٔ ردیابی و بررسی صریح `space: 'radar'` روی `isSegmentBlockedByWall` تا دشمنان پشت دیوارهای `de_anubis`/`de_nuke` یا طبقهٔ دیگر حذف و سگمنت‌های پشت دیوار از `haltedDuration` کنار گذاشته شوند؛ (۲) **گیت هم‌راستایی مسیر و استثنای کمپ‌کردن** در پنجرهٔ `[-3.5s..+0.05s]` (`was_pre_camping` برای مدافعان ثابت `<= 45 u/s` به مدت `>= 2.0s` یا `<= 30 u/s` بدون نزدیک‌شدن، و حذف `retreated`/`rerouted` وقتی دشمن از پیش در حال چرخش به سایت مقابل بوده است)؛ (۳) **گیت حذف نویز پس‌ازپاک‌سازی (`post_wipe_noise`)** بر مبنای `throw_snapshot.is_post_wipe_noise === true` یا وایب/ازدست‌دادن زون با عبور تیم حریف درون `[detonateTick - 0.5s, detonateTick + 4s]` (`is_post_wipe_noise: true`, `suppression_reason: 'post_wipe_noise'`, صفرشدن `halted`/`retreated`/`rerouted`/`delay_sec` و سقف `confidence: 'low'`).
  - در `/demo-extractor/node_pipeline.mjs` محاسبهٔ `ut.throw_snapshot` (شامل `is_post_wipe_noise`) به پیش از ساخت `evalThrows` و فراخوانی `evaluateRoundUtilityEffectiveness` منتقل شد تا گیت `post_wipe_noise` در اجرای کامل پایپ‌لاین مستقیماً به `tactical_behavior.mjs` برسد.
  - ۵ تست جدید (`20..24`) در `/demo-extractor/tests/tactical_behavior_test.mjs` (`24 passed, 0 failed`) و تمام گیت‌های قراردادی، امنیت `Red-Team`، `i18n` و قوانین Firestore عبور کردند (بدون تغییر در `/public/`، سرویس‌ورکر روی `cs2-lobby-pwa-v192` ثابت ماند) و اقدام عملی بعدی به **`2.1.2`** منتقل شد.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.2` (کالیبراسیون `Model C v2` — `model_c_2.0.0` در `utility_effectiveness.mjs`):**
  - نسخهٔ مدل به **`model_c_2.0.0`** ارتقا و سقف قطعی **`TACTICAL_DENIAL_SCORE_CAP = 78`** درون `makeResult` برای تمام خانواده‌های نارنجک قفل شد تا بازهٔ `80..100` منحصراً متعلق به `direct_impact` بماند.
  - منطق `evaluateSmoke` و `evaluateRoundUtilityEffectiveness` کالیبره شد: تشخیص زنجیرهٔ ۲+ اسموک یارد Nuke (`nuke_yard_chain` / `yard_wall_chain` با حضور دشمن واقعی)، حذف `tactical_denial`های کاذب روی `pushed_through_smoke` بی‌مکث (`smoke_pushed_uncontested` ← `wasted_failed`)، کنترل `post_wipe_noise` و `post_plant_cover` (`>= 1` مدافع زنده)، تنزل `preventive_cover` بدون دشمن به `low` (`<= 58`) و تبدیل اسموک گلوگاه بدون خط دید/دشمن به `neutral_insufficient`.
  - منطق `evaluateMolotov` (کالیبراسیون `60..76` روی مهار بدون دمیج، رد مولوتف پس‌ازوایب و طبقه‌بندی مولوتف در زون خالی با `nearest_enemy_at_detonate_m > 1200u` به `wasted_failed` با `empty_zone`)، `evaluateFlashbang` (آستانهٔ `full_blind >= 1.5s`، تنزل `brief_blind < 0.8s` به `neutral_insufficient`/`team_flash` و جریمهٔ سنگین `team_blind_heavy`) و `evaluateHeGrenade` (`nuke_door_break`، `coordinated_he_exec` و رد `area_pressure` بدون مجاورت `<= 8.5m` یا دمیج) کالیبره شدند.
  - ۱۰ کلید متناظر `reason_*` در `fa.utilityModelC` و `en.utilityModelC` داخل `/public/i18n/i18n.js` افزوده و سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v193`** ارتقا یافت؛ ۵ تست جدید (`17..21`) در `/demo-extractor/tests/utility_model_c_test.mjs` (`21 passed, 0 failed`) و تمام گیت‌های قراردادی، امنیت، اسکیما و قوانین Firestore عبور کردند و اقدام عملی بعدی به **`2.1.3`** منتقل شد.
- **۳۰ دسامبر ۲۰۲۶ — تکمیل اقدام `2.1.3` و اتمام گام `2.1` (`۳ / ۳` ✅ — ثبت `good_play_reason` روی پرتاب‌های مؤثر `>= 75`):**
  - در `/demo-extractor/utility_effectiveness.mjs` تابع `makeResult` برای محاسبهٔ خودکار `good_play_reason` (به‌شرط `finalScore >= 75`، لایهٔ `direct_impact` یا `tactical_denial` و اطمینان بالاتر از `low`) به‌روزرسانی شد و اختصاص تگ‌های مثبت در ۵ خانواده نارنجک پیاده‌سازی گردید: `molotov_elimination` / `molotov_heavy_burn` / `anti_rush_choke_halt` در مولوتف، `post_plant_retake_smoke` / `yard_wall_chain_smoke` / `multi_enemy_sightline_block` / `deep_choke_denial` / `effective_tactical_smoke` در اسموک، `flash_assist_entry` / `flash_kill_followup` / `multi_enemy_full_blind` / `deep_entry_flash` در فلش‌بنگ، `smoke_break_kill` / `smoke_break_followup` / `coordinated_exec_damage` / `he_elimination` / `he_heavy_damage` در نارنجک جنگی و `decoy_impact_damage` در دکوی؛ همچنین در دموهای خطای پوچ/دمیج ناچیز/وایب صریحاً مقدار `null` حفظ شد.
  - در `/demo-extractor/node_pipeline.mjs` خط ۱۱۵۳۶ فیلد `ut.good_play_reason = mcRes.good_play_reason ?? null;` روی تمام راندهای `deep.json` تزریق و در `/demo-extractor/critical_moments.mjs` به `summary_params` و `evidence_refs` نامزدهای `tactical_denial` متصل گردید.
  - در اسکیماهای `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json` فیلد اختیاری `good_play_reason` روی `$defs.utilityThrow` و `$defs.criticalMomentEvidenceRefs` افزوده شد.
  - ۱۷ کلید متقارن `reason_*` در دیکشنری‌های `fa.utilityModelC` و `en.utilityModelC` در `/public/i18n/i18n.js` اضافه و سرویس‌ورکر `/public/sw.js` به **`cs2-lobby-pwa-v194`** ارتقا یافت.
  - تست ۲۲ در `/demo-extractor/tests/utility_model_c_test.mjs` (`22 passed, 0 failed`) و تست‌های مثبت/منفی اسکیما در `/demo-extractor/tests/v5_schema_contract_test.mjs` اضافه و تمام تست‌های قراردادی، سه‌گانه مپ مرجع، ردمیرج و ممیزی ۴۳گانهٔ Red-Team با موفقیت پاس شدند؛ گام **`2.1`** با **`۳ / ۳ ✅`** به پایان رسید و اقدام عملی بعدی به **`2.2.1`** منتقل گردید.
