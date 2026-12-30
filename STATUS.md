# نقشهٔ راه و ردیاب انسجام توسعهٔ نسل هفتم **`MatchMind CS2`** (`v7.0`)

> **تاریخ تدوین:** ۳۰ دسامبر ۲۰۲۶  
> **پایهٔ معماری:** نسخهٔ تکمیل‌شدهٔ `v6.0` ([`docs/archive/STATUS_V6.md`](./docs/archive/STATUS_V6.md) — `۷۲ / ۷۲ ✅`) + تب بازرسی رویدادها (`matches-audit.js`) — سرویس‌ورکر فعلی **`cs2-lobby-pwa-v187`**  
> **فاز فعلی پروژه:** 🟡 **فاز ۱ در حال اجرا (`گام ۱.۱`) — `۰ / ۵` فاز · `۰ / ۱۳` گام · پیشرفت کل: `۵ / ۴۲` (`۱۲٪`)**  
> **اقدام عملی بعدی:** **`1.1.2e`** — تکمیل پوشش مناطق **`de_overpass`** (با بازهٔ `z`) و هم‌ترازی با `radar-map.js` ([`V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md`](./docs/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md))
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
| **۱** | بنیاد مکانی، اسنپ‌شات لحظه‌ای و علت ریشهٔ راند | ۳ | ۱۶ | ۵ / ۱۶ | 🟡 در حال اجرا |
| **۲** | کالیبراسیون `Model C v2` و سهمیه‌بندی `critical_moments` | ۲ | ۶ | ۰ / ۶ | ⏳ در انتظار شروع |
| **۳** | موتور یکپارچهٔ احکام بازی (`Play Verdict Engine`) | ۳ | ۷ | ۰ / ۷ | ⏳ در انتظار شروع |
| **۴** | هم‌ترازی مربی هوشمند، رادار ۲بعدی و نسخه‌دار کردن کش | ۲ | ۵ | ۰ / ۵ | ⏳ در انتظار شروع |
| **۵** | رابط کاربری، تب بازرسی، دوزبانه‌سازی و ممیزی رگرسیون | ۳ | ۸ | ۰ / ۸ | ⏳ در انتظار شروع |
| **جمع** | **کل نقشهٔ راه `MatchMind CS2 v7.0`** | **۱۳** | **۴۲** | **۵ / ۴۲** | **۱۲٪** |

---

## ۴. چک‌باکس هماهنگی فازها، گام‌ها و اقدامات عملی

### فاز ۱ — بنیاد مکانی، اسنپ‌شات لحظه‌ای و علت ریشهٔ راند · `۵ / ۱۶` 🟡
*مرجع جزئیات اجرایی:* [`V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md`](./docs/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md)

#### گام ۱.۱ — پوشش مکانی ۹ مپ و هندسهٔ انسداد (`۵ / ۱۰`)
- [x] **`1.1.1`** پیاده‌سازی موتور `nearest_callout` هم‌طبقه (`<= 180u`) و تکمیل پوشش AABB برای `de_anubis` و `de_nuke` سه‌بعدی (`§۲` — اقدام `1.1.1`).
- [x] **`1.1.2a`** تکمیل پوشش مناطق **`de_dust2`** و هم‌ترازی با `radar-map.js` + نرخ `null <= 5%` روی `Dust2-prime` (`§۲` — اقدام `1.1.2a`).
- [x] **`1.1.2b`** تکمیل پوشش مناطق **`de_inferno`** و هم‌ترازی با `radar-map.js` + نرخ `null <= 5%` روی `Inferno-prime` (`§۲` — اقدام `1.1.2b`).
- [x] **`1.1.2c`** تکمیل پوشش مناطق **`de_mirage`** و هم‌ترازی با `radar-map.js` + بنچمارک `mirage_ot_reference` (`§۲` — اقدام `1.1.2c`).
- [x] **`1.1.2d`** تکمیل پوشش مناطق **`de_ancient`** و هم‌ترازی با `radar-map.js` + تطابق `ancient.json` (`§۲` — اقدام `1.1.2d`).
- [ ] **`1.1.2e`** تکمیل پوشش مناطق **`de_overpass`** (با بازهٔ `z`) و هم‌ترازی با `radar-map.js` (`§۲` — اقدام `1.1.2e`).
- [ ] **`1.1.2f`** تکمیل پوشش مناطق سه‌بعدی **`de_train`** (`z_required: true`, `z_threshold: -50`) و هم‌ترازی با `radar-map.js` (`§۲` — اقدام `1.1.2f`).
- [ ] **`1.1.2g`** تکمیل پوشش مناطق سه‌بعدی **`de_vertigo`** (`z_required: true`, `z_threshold: 11700`)، هم‌ترازی `radar-map.js` و قفل `۹` مپ (`§۲` — اقدام `1.1.2g`).
- [ ] **`1.1.3`** افزودن گارد بتن بین طبقات در `tactical_geometry.mjs` و تکمیل `occlusion_walls` / `map_specific_rules` در `de_anubis.json` و `de_nuke.json` (`§۲` — اقدام `1.1.3`).
- [ ] **`1.1.4`** هم‌ترازی `occlusion_walls`, `height_band` و جداسازی `map_key` قوانین اختصاصی در `۷` مپ باقی‌مانده (`§۲` — اقدام `1.1.4`).

#### گام ۱.۲ — اسنپ‌شات سبک مرگ و پرتاب داخل `deep.json` (`۰ / ۴`)
- [ ] **`1.2.1`** ثبت اسنپ‌شات سبک مرگ (`victim_active_weapon`, `victim_utility_*`, `trade_window_status`, `support_teammate_ids`) روی `kill` در `node_pipeline.mjs` (`§۳` — اقدام `1.2.1`).
- [ ] **`1.2.2`** ریشه‌کنی کامل باگ `expire_as_detonate` در ثبت زمان انفجار یوتیلیتی (`10.5s` پرواز و قفل روی `detonate`) در `node_pipeline.mjs` (`§۳` — اقدام `1.2.2`).
- [ ] **`1.2.3`** افزودن `throw_snapshot` (شامل `is_post_wipe_noise`) روی `utility_throws` و رفع تناقض `ut.failed` / `failedThrowsByP` با `Model C` (`§۳` — اقدام `1.2.3`).
- [ ] **`1.2.4`** ترازسازی `unused_utility_on_death` در سطح هر راند و خلاصهٔ بازیکن/تیم (`§۳` — اقدام `1.2.4`).

#### گام ۱.۳ — قرارداد اسکیما و منطق `classifyRoundOutcomeReason` (`۰ / ۲`)
- [ ] **`1.3.1`** به‌روزرسانی سازگار با عقب‌رو در `cs2-ai-deep.schema.json` و `cs2-ai-overview.schema.json` (`§۴` — اقدام `1.3.1`).
- [ ] **`1.3.2`** بازنویسی سلسله‌مراتب `classifyRoundOutcomeReason` (اولویت `eco_upset`/`clutch`/`advantage_thrown`/`fast_collapse` و پالایش TK/پایان راند) (`§۴` — اقدام `1.3.2`).

---

### فاز ۲ — کالیبراسیون `Model C v2` و سهمیه‌بندی `critical_moments` · `۰ / ۶` ⏳
*مرجع جزئیات اجرایی:* [`V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md`](./docs/V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md)

#### گام ۲.۱ — راستی‌آزمایی هندسی/رفتاری و `Model C v2` (`۰ / ۳`)
- [ ] **`2.1.1`** اعمال گیت دیوار واسط، هم‌راستایی مسیر و حذف کمپ‌کردن/پاک‌سازی در `tactical_behavior.mjs` (`§۲.۱.۱`).
- [ ] **`2.1.2`** کالیبراسیون `utility_effectiveness.mjs` (`model_c_2.0.0`): کنترل سقف امتیاز `tactical_denial` و تفکیک ناحیهٔ خالی/اسموک تکراری (`§۲.۱.۲`).
- [ ] **`2.1.3`** ثبت `good_play_reason` روی پرتاب‌های مؤثر برای اتصال به احکام مثبت و `critical_moments` (`§۲.۱.۳`).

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
