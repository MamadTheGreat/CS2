# نقشهٔ راه و ردیاب انسجام توسعهٔ نسل هفتم **`MatchMind CS2`** (`v7.0`)

> **تاریخ تدوین:** ۳۰ دسامبر ۲۰۲۶  
> **پایهٔ معماری:** نسخهٔ تکمیل‌شدهٔ `v6.0` ([`docs/archive/STATUS_V6.md`](./docs/archive/STATUS_V6.md) — `۷۲ / ۷۲ ✅`) + تب بازرسی رویدادها (`matches-audit.js`) — سرویس‌ورکر فعلی **`cs2-lobby-pwa-v182`**  
> **فاز فعلی پروژه:** 🟡 **افتتاح نقشهٔ راه `v7.0` — `۰ / ۵` فاز · `۰ / ۱۳` گام · پیشرفت کل: `۰ / ۳۰` (`۰٪`)**  
> **اقدام عملی بعدی:** **`1.1.1`** — تکمیل مناطق `map_callouts.mjs` برای ۹ مپ (اولویت اول `de_anubis`) و هم‌ترازی با `radar-map.js` ([`V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md`](./docs/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md))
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
- فیکسچرهای مرجع آزمایش (`npm run demos:fetch`): `Anubis.prime.dem.bz2`، `Nuke.prime.dem.bz2`، `Dust2-prime.dem.bz2`، `Inferno-prime.dem.bz2`، `dust2-club.5v5.dem`، `inferno-club.5v5.dem`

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

## ۳. جدول کلان پیشرفت (`۵` فاز · `۱۳` گام · `۳۰` اقدام عملی)

| فاز | عنوان فاز | گام‌ها | اقدامات | انجام‌شده | وضعیت |
| :---: | :--- | :---: | :---: | :---: | :---: |
| **۱** | بنیاد مکانی، اسنپ‌شات لحظه‌ای و علت ریشهٔ راند | ۳ | ۷ | ۰ / ۷ | ⏳ در انتظار شروع |
| **۲** | کالیبراسیون `Model C v2` و سهمیه‌بندی `critical_moments` | ۲ | ۶ | ۰ / ۶ | ⏳ در انتظار شروع |
| **۳** | موتور یکپارچهٔ احکام بازی (`Play Verdict Engine`) | ۳ | ۶ | ۰ / ۶ | ⏳ در انتظار شروع |
| **۴** | هم‌ترازی مربی هوشمند، رادار ۲بعدی و نسخه‌دار کردن کش | ۲ | ۴ | ۰ / ۴ | ⏳ در انتظار شروع |
| **۵** | رابط کاربری، تب بازرسی، دوزبانه‌سازی و ممیزی رگرسیون | ۳ | ۷ | ۰ / ۷ | ⏳ در انتظار شروع |
| **جمع** | **کل نقشهٔ راه `MatchMind CS2 v7.0`** | **۱۳** | **۳۰** | **۰ / ۳۰** | **۰٪** |

---

## ۴. چک‌باکس هماهنگی فازها، گام‌ها و اقدامات عملی

### فاز ۱ — بنیاد مکانی، اسنپ‌شات لحظه‌ای و علت ریشهٔ راند · `۰ / ۷` ⏳
*مرجع جزئیات اجرایی:* [`V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md`](./docs/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md)

#### گام ۱.۱ — پوشش مکانی ۹ مپ و هندسهٔ انسداد (`۰ / ۲`)
- [ ] **`1.1.1`** تکمیل پوشش AABB ۹ مپ (اولویت `de_anubis`) + افزودن `nearest_callout` کنترل‌شده و هم‌ترازی با `radar-map.js` (`§۲.۱.۱`).
- [ ] **`1.1.2`** تکمیل `occlusion_walls` (به‌خصوص `de_anubis.json`) و بازهٔ ارتفاع مپ‌های چندطبقه با جداسازی قوانین اختصاصی مپ‌ها (`§۲.۱.۲`).

#### گام ۱.۲ — اسنپ‌شات سبک مرگ و پرتاب داخل `deep.json` (`۰ / ۳`)
- [ ] **`1.2.1`** ثبت اسنپ‌شات سبک مرگ (`victim_active_weapon`, `victim_utility_*`, `trade_window_status`, `support_teammate_ids`) روی `kill` در `node_pipeline.mjs` (`§۳.۲.۱`).
- [ ] **`1.2.2`** ثبت `throw_snapshot` روی `utility_throws`، تشخیص `is_post_wipe_noise` و رفع تناقض `ut.failed` با `Model C` (`§۳.۲.۲`).
- [ ] **`1.2.3`** ترازسازی `unused_utility_on_death` در سطح هر راند و خلاصهٔ بازیکن/تیم (`§۳.۲.۳`).

#### گام ۱.۳ — قرارداد اسکیما و منطق `classifyRoundOutcomeReason` (`۰ / ۲`)
- [ ] **`1.3.1`** به‌روزرسانی سازگار با عقب‌رو در `cs2-ai-deep.schema.json` و `cs2-ai-overview.schema.json` (`§۴.۳.۱`).
- [ ] **`1.3.2`** بازنویسی سلسله‌مراتب `classifyRoundOutcomeReason` (اولویت `eco_upset`/`clutch`/`advantage_thrown`/`fast_collapse` و پالایش TK/پایان راند) (`§۴.۳.۲`).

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

### فاز ۳ — موتور یکپارچهٔ احکام بازی (`Play Verdict Engine`) · `۰ / ۶` ⏳
*مرجع جزئیات اجرایی:* [`V7_PHASE3_VERDICT_ENGINE_SPEC.md`](./docs/V7_PHASE3_VERDICT_ENGINE_SPEC.md)

#### گام ۳.۱ — ساختار خروجی یکپارچه و ماژول خالص مشترک (`۰ / ۲`)
- [ ] **`3.1.1`** گسترش قرارداد `mistakes.js` به ساختار واحد `verdicts` (`mistakes` + `good_plays`, `scope`, `confidence`) بدون شکستن importها (`§۲.۱.۱`).
- [ ] **`3.1.2`** پیاده‌سازی هستهٔ خالص `demo-extractor/verdict_engine.mjs` قابل‌استفاده هم‌زمان در پایپ‌لاین و سرور (`§۲.۱.۲`).

#### گام ۳.۲ — قواعد کامل اشتباهات فردی و تیمی (`۰ / ۲`)
- [ ] **`3.2.1`** اصلاح قواعد فردی (حذف سقف `20s` ترید، `CAUGHT_WITH_UTILITY`، `DIED_WITH_UNUSED_UTILITY`، `WASTED_UTILITY_MODEL_C`، `TEAM_FLASH_COSTED_DEATH`، `REPEATED_ZONE_DEATH`، `POST_PLANT_OVERPEEK`) (`§۳.۲.۱`).
- [ ] **`3.2.2`** افزودن قواعد تیمی (`MAN_ADVANTAGE_THROWN`, `ANTI_ECO_UPSET_COLLAPSE`, `MULTI_DEATH_CLUSTER`, `STALLED_LATE_EXECUTE`) (`§۳.۲.۲`).

#### گام ۳.۳ — کارهای درست کلیدی و بازمحاسبهٔ `v5/v6` (`۰ / ۲`)
- [ ] **`3.3.1`** پیاده‌سازی کارهای درست کلیدی فردی و تیمی (`KEY_OPENING_IMPACT`, `CLEAN_TRADE_EXECUTION`, `CLUTCH_CONVERSION`, `HIGH_IMPACT_UTILITY_PLAY`, `DISCIPLINED_TEAM_CONVERSION`) (`§۴.۳.۱`).
- [ ] **`3.3.2`** پیاده‌سازی بازمحاسبهٔ حداقلی `null`-safe برای دموهای `v5/v6` همراه پرچم `recommend_reupload` (`§۴.۳.۲`).

---

### فاز ۴ — هم‌ترازی مربی هوشمند، رادار ۲بعدی و نسخه‌دار کردن کش · `۰ / ۴` ⏳
*مرجع جزئیات اجرایی:* [`V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md`](./docs/V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md)

#### گام ۴.۱ — هم‌ترازی مربی AI، `coaching.js` و `recaps.js` (`۰ / ۲`)
- [ ] **`4.1.1`** اتصال `coaching.js`, `recaps.js` و `normalizers.js` به احکام `v7.0` با حفظ مرزبندی `solo_pro` (`§۲.۱.۱`).
- [ ] **`4.1.2`** تزریق `verified_verdicts` به `tactical_fact_sheet.mjs`, `chat-context.js` و مستر پرامپت `coach-master-prompt.js` (`v7.0.0`) (`§۲.۱.۲`).

#### گام ۴.۲ — پیش‌محاسبهٔ رادار و ابطال کش قدیمی Drive (`۰ / ۲`)
- [ ] **`4.2.1`** اتصال `verdict_engine.mjs` به `extractCriticalMoments` در `node_pipeline.mjs` و پشتیبانی مکث/رنگ `good_play` در `radar-map.js` (`§۳.۲.۱`).
- [ ] **`4.2.2`** افزودن کنترل `verdict_engine_version === '7.0.0'` به `match-insights-cache.json` در `matches.js`، `upload.js` و `personal.routes.js` (`§۳.۲.۲`).

---

### فاز ۵ — رابط کاربری، تب بازرسی، دوزبانه‌سازی و ممیزی رگرسیون · `۰ / ۷` ⏳
*مرجع جزئیات اجرایی:* [`V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md`](./docs/V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md)

#### گام ۵.۱ — بازطراحی تب ارزیابی بازی در `matches-views.js` (`۰ / ۲`)
- [ ] **`5.1.1`** نمایش پیش‌فرض احکام `high` + فیلتر اختیاری `medium/low`، تفکیک اشتباه/کار درست و فردی/تیمی با رعایت `esc()` (`§۲.۱.۱`).
- [ ] **`5.1.2`** افزودن بنر پیشنهاد آپلود مجدد برای دموهای `v5/v6` با توضیح سیگنال‌های بازمحاسبه‌شده (`§۲.۱.۲`).

#### گام ۵.۲ — رفع باگ تب بازرسی و همگام‌سازی دوزبانه (`۰ / ۲`)
- [ ] **`5.2.1`** اصلاح `matches-audit.js` برای خواندن `deepDoc.critical_moments` از ریشه و افزودن احکام `v7.0` به بازرسی رویدادها (`§۳.۲.۱`).
- [ ] **`5.2.2`** تکمیل متقارن کلیدهای `i18n.js`, `server/locales/registry.js` و `matches-data.js` (`fa`/`en`) (`§۳.۲.۲`).

#### گام ۵.۳ — کالیبراسیون واقعی، PWA و بستن `v7.0` (`۰ / ۳`)
- [ ] **`5.3.1`** ساخت `v7_verdict_calibration_test.mjs` و تأیید عملی روی `Anubis.prime` و `Nuke.prime` بدون مثبت/منفی کاذب (`§۴.۳.۱`).
- [ ] **`5.3.2`** ارتقای `public/sw.js` و عبور ۱۰۰٪ تمام گیت‌های کیفیت، امنیت (`RT-1..RT-10`) و قوانین Firestore (`§۴.۳.۲`).
- [ ] **`5.3.3`** همگام‌سازی `PROJECT_MAP.md`، `DOCS_INDEX.md`، `AGENTS.md` و بایگانی سند بستهٔ `v7.0` در `docs/archive/STATUS_V7.md` (`§۴.۳.۳`).

---

## ۵. لاگ اجرا و تغییرات

- **۳۰ دسامبر ۲۰۲۶ — افتتاح نقشهٔ راه و اسناد فنی نسل هفتم (`v7.0`):**
  - پس از ممیزی ریشه‌ای خروجی دموهای واقعی (از جمله شکاف ۳۲–۴۳٪ کال‌آوت Anubis، `snapshots_by_player: []`، سقف ۲۰ ثانیه در `mistakes.js`، طغیان ۱۴/۱۵ `tactical_denial` در `critical_moments`، تناقض `ut.failed` با `Model C`، باگ خواندن `r.critical_moments` در `matches-audit.js` و نبود قوانین تیمی و کارهای درست کلیدی)، نقشهٔ راه **`MatchMind CS2 v7.0`** (`۵` فاز · `۱۳` گام · `۳۰` اقدام عملی) در `/STATUS.md` تدوین شد (نسخهٔ تکمیل‌شدهٔ `v6.0` در `/docs/archive/STATUS_V6.md` محفوظ است).
  - ۵ سند مکمل اجرایی با جزئیات کامل پیاده‌سازی، فرمول‌ها و معیار پذیرش ایجاد شدند:
    - `/docs/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md`
    - `/docs/V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md`
    - `/docs/V7_PHASE3_VERDICT_ENGINE_SPEC.md`
    - `/docs/V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md`
    - `/docs/V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md`
  - فهرست مستندات در `/docs/DOCS_INDEX.md` همگام‌سازی شد.
  - **اقدام عملی بعدی:** **`1.1.1`** — تکمیل مناطق `map_callouts.mjs` برای ۹ مپ (اولویت `de_anubis`) و هم‌ترازی با `radar-map.js`.
