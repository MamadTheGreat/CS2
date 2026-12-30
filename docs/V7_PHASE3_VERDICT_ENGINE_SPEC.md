# مشخصات فنی فاز ۳ (`v7.0`): موتور یکپارچهٔ احکام بازی (`Play Verdict Engine`)

> **سند بالادستی:** [`/STATUS.md`](../STATUS.md) (`فاز ۳` · گام‌های `۳.۱` تا `۳.۳` · اقدامات `3.1.1` تا `3.3.2`)  
> **پیش‌نیاز:** تکمیل فازهای `۱` و `۲` (اسنپ‌شات سبک مرگ/پرتاب، کال‌آوت دقیق و `Model C v2`).  
> **هدف این سند:** تبدیل `server/services/demo-insights/mistakes.js` به یک موتور یکپارچه و قطعی که **اشتباهات فردی، اشتباهات تیمی و کارهای درست کلیدی** را با ۳ سطح اطمینان (`high` / `medium` / `low`) و پشتیبانی از بازمحاسبهٔ حداقلی برای دموهای نسل ۵ و ۶ تشخیص دهد.

---

## ۱. تصمیم‌های معماری قفل‌شده از کاربر (الزامی در طراحی)

1. **محدودهٔ تشخیص:** اشتباهات **فردی و تیمی** به‌همراه **کارهای درست کلیدی** (`good_play`).
2. **منبع دادهٔ لحظه‌ای:** اسنپ‌شات سبک مرگ و پرتاب داخل `deep.json` (تولیدشده در فاز ۱) — بدون بازکردن `replay.bin.gz` سمت API.
3. **تعادل دقت و پوشش:** برچسب `confidence: 'high' | 'medium' | 'low'` برای تک‌تک احکام؛ **نمایش پیش‌فرض فقط `high`** در UI همراه با **فیلتر اختیاری برای نمایش `medium` و `low`**.
4. **دموهای قبلی (نسل ۵ و ۶):** اجرای **بازمحاسبهٔ حداقلی قطعی** از روی فیلدهای موجود در `deep/overview` قدیمی + ثبت `is_legacy_partial: true` تا UI پیشنهاد **آپلود/پردازش مجدد** را نشان دهد.

---

## ۲. جزئیات اجرایی گام ۳.۱ — ساختار خروجی و قرارداد سازگار موتور احکام

### اقدام `3.1.1` — تعریف قرارداد استاندارد حکم (`Verdict` / `Mistake` + `GoodPlay`)
- **فایل هدف:** `server/services/demo-insights/mistakes.js` (و re-export در `server/services/demo-insights.js` بدون شکستن `detectMatchMistakes`, `detectPlayerMistakes`, `MISTAKE_DEFINITIONS`).
- **مشخصات فنی پیاده‌سازی:**
  1. حفظ آرایهٔ `mistakes` در پاسخ `/api/personal/match-mistakes` برای سازگاری با کدها و تست‌های قدیمی، و افزودن آرایه‌های کامل و منظم در کنار آن:
     - `verdict_engine_version`: `'7.0.0'`
     - `is_legacy_demo`: boolean (اگر فاقد `victim_active_weapon` یا `Model C v2` یا `throw_snapshot` باشد).
     - `mistakes`: فقط احکام با `polarity === 'mistake'` (دارای فیلدهای جدید `scope`, `polarity`, `confidence`, `impact_score`).
     - `good_plays`: احکام با `polarity === 'good_play'`.
     - `verdicts`: لیست ادغام‌شده و مرتب بر اساس `round_number` و `tick` با ساختار یکپارچه:
       ```js
       {
         id: 'r6_m_caught_util_steam123_12450',
         code: 'CAUGHT_WITH_UTILITY', // یا کد تیمی / good_play
         polarity: 'mistake' | 'good_play',
         scope: 'player' | 'team',
         confidence: 'high' | 'medium' | 'low',
         severity: 'high' | 'medium' | 'low', // برای good_play معادل impact_tier
         category: 'trade' | 'utility' | 'positioning' | 'economy' | 'teamplay' | 'mechanics' | 'clutch',
         round_number: 6,
         tick: 12450,
         round_elapsed_sec: 34.2,
         player_id: 'steam:...' | null,       // null یا سرگروه برای احکام تیمی
         player_ids: ['steam:...'],           // تمام بازیکنان درگیر (مهم برای احکام تیمی)
         player_name: '...' | null,
         team_id: 'team1',
         side: 'CT' | 'T',
         area_callout: 'B Site' | null,
         summary_fa: '...',
         summary_en: '...',
         evidence: { /* داده‌های عددی/تیکی دقیق جهت نمایش، رادار و ضدتوهم AI */ },
         drill_hint_fa: '...',
         drill_hint_en: '...',
       }
       ```
     - `summary`: گسترش به تفکیک `total_mistakes`, `by_confidence: { high, medium, low }`, `by_scope: { player, team }`, `good_plays_total`, `by_code`, `data_availability` (با حفظ فیلدهای `total`, `high`, `medium`, `low`, `status` برای سازگاری عقب‌رو).

### اقدام `3.1.2` — اشتراک‌گذاری هستهٔ خالص بین پایپ‌لاین و سرور (`shared-verdicts` یا تابع خالص مشترک)
- **فایل هدف:** ماژول خالص جدید (مثلاً `demo-extractor/verdict_rules.mjs`) یا واردکردنی از هر دو سمت `node_pipeline.mjs` و `server/services/demo-insights/mistakes.js` (مشابه الگوی `critical_moments.mjs` و `tactical_fact_sheet.mjs` — با **صفر چرخهٔ import** و **تطابق با Barrel**).
- **توجه به قانون پروژه:** در صورت ساخت ماژول جدید در `demo-extractor/`، مسیر آن باید به `scripts/check-syntax.mjs` (به‌صورت خودکار چک می‌شود) و فایل‌های قرارداد تست اضافه شود؛ یا قوانین هسته در `mistakes.js` بنشیند و `node_pipeline.mjs` نسخه‌ای بدون وابستگی سرور از `verdict_rules.mjs` صدا بزند. **انتخاب بهینه:** قرار گرفتن هستهٔ خالص (`zero Express/Sheets dependency`) در **`demo-extractor/verdict_engine.mjs`** و re-export / تکمیل نام بازیکنان و دوزبانه‌سازی در `server/services/demo-insights/mistakes.js`. این معماری باعث می‌شود `node_pipeline.mjs` در همان لحظهٔ استخراج، `verdicts` و `critical_moments` کاملاً هم‌تراز بسازد.

---

## ۳. جزئیات اجرایی گام ۳.۲ — قوانین دقیق اشتباهات فردی و تیمی

### اقدام `3.2.1` — اصلاح و تعمیم قواعد فردیِ موجود (رفع نقاط کور Anubis)
1. **`UNTRADED_OPENING_DEATH` و `MISSED_TRADE_OPPORTUNITY` (حذف سقف مصنوعی `20s`):**
   - **قاعدهٔ A — مرگِ بازکننده یا کلیدیِ ایزوله (`UNTRADED_ISOLATED_DEATH`):**
     - شرط: مرگ معتبر (غیر چاقو، غیر TK، غیر خودکشی، قبل از اتمام راند، و نه در حالت `1vX` یا `save` آخر راند که تِرید ناممکن است) با `is_trade !== true` در یکی از دو حالت:
       - فاز اولیه/میانی راند (`elapsed <= 45s`) روی پیک هجومی یا دفاع جلو بدون هم‌تیمی در شعاع پشتیبانی (`trade_window_status === 'isolated_no_teammate'` و `alive_teammates_count >= 2`).
       - `confidence: 'high'` اگر `opening_death` باشد یا هنگام برتری/برابری عددی رخ داده باشد (`5v5` / `5v4` / `4v4`)؛ `confidence: 'medium'` در `3v4` یا راندهای `eco` تیم خودی.
   - **قاعدهٔ B — مرگِ قابل‌تِریدِ ازدست‌رفته (`MISSED_TRADE_OPPORTUNITY`):**
     - شرط: `trade_window_status === 'missed_close_teammate'` (`tradeable_window === true` و `teammate_nearest_m <= 14m`) و `is_trade !== true` در حالی که هم‌تیمی در دسترس زنده مانده یا بدون واکنش عقب نشسته/کشته شده است.
     - `scope: 'team'` (یا مرتبط با هر دو بازیکن: فردِ پیش‌رو + هم‌تیمی پشتیبانی با ثبت `support_teammate_ids` در `evidence`)، `confidence: 'high'`.
   - *نتیجه روی Anubis:* به جای دیدن فقط ۱ مرگ زیر `20s`، تمام ~۱۶–۱۸ مرگ بی‌تِرید واقعی در لحظات کلیدی راندها (چه در `23s` و چه در `65s`) به‌دقت تفکیک و شکار می‌شوند.

2. **`CAUGHT_WITH_UTILITY` و `DIED_WITH_UNUSED_UTILITY`:**
   - **`CAUGHT_WITH_UTILITY` (فردی، `confidence: 'high'`):**
     - از `ev.data.victim_active_weapon` می‌خواند (دیگر نیازی به `snapshots_by_player` نیست). اگر قربانی هنگام کشته‌شدن توسط دشمن `smoke/flash/he/molotov/incgrenade` یا `c4` در دست داشته و `elapsed >= 3s` (یا خارج از اسموک/اسپاون امن) باشد ← ثبت قطعی با نام دقیق نارنجک در دست.
   - **`DIED_WITH_UNUSED_UTILITY` (فردی، `confidence: 'medium' | 'high'`):**
     - استفاده از `victim_utility_count` و `victim_utility_value` در `kill.data`:
     - اگر بازیکن در زمان `elapsed >= 25s` راند (زمانی که زمان کافی برای مصرف بوده) با **`>= 3` یوتیلیتی باقی‌مانده** یا **`>= 2` یوتیلیتی کلیدی با ارزش `>= 700$` بدون هیچ مصرفی** در دفاع سایت یا اجرای حمله بمیرد (به جز راندهایی که در ۳ ثانیهٔ اول با راش حریف درگير شده یا `eco` بوده) ← `DIED_WITH_UNUSED_UTILITY` با `confidence: 'high'` (برای `>= 3` آیتم یا `$900+`) و `medium` (برای `2` آیتم).

3. **`WASTED_UTILITY_MODEL_C` و `SELF_OR_TEAM_FLASH_BLUNDER` (حذف تکیه به `ut.failed`):**
   - **قاعده:** دیگر `ut.failed === true` را معیار قرار ندهید؛ مستقیماً `ut.utility_impact_tier === 'wasted_failed'` را از `Model C v2` بخوانید:
     - اگر بازیکن در یک راند **`>= 2` پرتاب `wasted_failed`** داشته باشد (یا یک پرتاب بسیار پرهزینه روی خودی) ← ثبت `WASTED_UTILITY_CLUSTER` با `confidence` هم‌تراز با `ut.utility_confidence`.
     - اگر یک فلش **هم‌تیمی زنده را `>= 1.5s` کور کند** (`team_blind_duration_sec >= 1.5`) و در `3.5s` بعد همان هم‌تیمی کشته شود ← **`TEAM_FLASH_COSTED_DEATH`** (`scope: 'player'`, `confidence: 'high'`).

4. **`REPEATED_ZONE_DEATH` (احیا با کال‌آوت دقیق):**
   - با کاهش `null` به `< 5%` در فاز ۱، شمارش مرگ‌های تکراری در یک `area_callout` مشخص (به‌خصوص مرگ `>= 3` بار در یک زون ثابت بدون کیل گرفتن یا در ۳ راند متوالی در همان زاویه/زون ساید مشخص `CT` یا `T`) با `confidence: 'high'` در صورت `0` کیل در آن مرگ‌ها و `medium` در غیر این صورت.

5. **`POST_PLANT_OVERPEEK` و `FORCE_UNSUPPORTED_LONE_PEEK`:**
   - **پیک بی‌دلیل پس‌ازپلنت (`POST_PLANT_OVERPEEK`):** تیم T بمب را پلنت کرده، برتری یا برابری عددی دارد (`T >= CT`)، و یکی از بازیکنان T دور از دفاع سایت بدون نیاز تایمری (`bombTimeRemaining > 12s`) با یک پیک تهاجمی می‌میرد و راند برمی‌گردد ← `confidence: 'high'` (اگر برتری عددی `>= 0` و تیم در نهایت راند را ببازد).

### اقدام `3.2.2` — قواعد جدید اشتباهات تیمی (`scope: 'team'`)
1. **`MAN_ADVANTAGE_THROWN` (از دست دادن برتری `5v4` یا `5v3`):**
   - شرط: تیم در راند به `5v4` (با اختلاف اقتصاد به نفع یا برابر، نه اکو) یا `5v3` می‌رسد اما راند را می‌بازد و پس از کسب برتری حداقل ۲ مرگ بی‌تِرید پی‌درپی می‌دهید (مثل راند ۳ Anubis).
   - `confidence: 'high'` برای باخت `5v3` یا `5v4` با خرید قوی‌تر/برابر؛ `'medium'` برای `4v3` اواخر راند.
2. **`ANTI_ECO_UPSET_COLLAPSE` (باخت راند ضد-اکو / برتری تجهیزاتی):**
   - شرط: تیم در راند مقابل `eco` یا `pistol` حریف (اختلاف میانگین خرید `>= 1800$`) راند را می‌بازد، همراه با ثبت مکان مرگ‌های اول و اسلحه‌های ازدست‌رفته.
   - `confidence: 'high'`.
3. **`MULTI_DEATH_CLUSTER` (فروپاشی چندنفرهٔ سریع روی یک لاین/فاصلهٔ نزدیک):**
   - شرط: `>= 3` بازیکن از یک تیم در بازهٔ `<= 5.0` ثانیه در فاصلهٔ نزدیک (`<= 750u`) یا یک زون بدون تِرید مقابل کشته شوند (نشان‌دهندهٔ عدم فاصله‌گذاری، چک‌نکردن زاویه یا گیر افتادن جمعی در یک اسپری/فلش — مثل راند ۱۶ Anubis).
   - `confidence: 'high'`.
4. **`STALLED_LATE_EXECUTE` (تأخیر در حملهٔ تیم T بدون پلنت در وقت مقرر):**
   - شرط: در ساید T، بدون کشته شدنِ جمعی در اوایل راند، هنوز تا `round_elapsed >= 85s` (`< 30s` باقی‌مانده) هیچ پلنت یا ورود قطعی به سایت انجام نشده و تیم روی اتمام زمان یا ریتیکِ اجباری می‌بازد.
   - `confidence: 'medium'` (در صورت وجود داده‌های مسیر/زمان کامل ← `'high'`).

---

## ۴. جزئیات اجرایی گام ۳.۳ — کارهای درست کلیدی (`good_play`) و سازگاری با دموهای `v5/v6`

### اقدام `3.3.1` — پیاده‌سازی قواعد کارهای درست کلیدی (`polarity: 'good_play'`)
1. **`KEY_OPENING_IMPACT` (فردی، `high`):** کیل اول معتبر راند (`opening_kill`) در شرایط برابری خرید یا کمتر، که نرخ برد راند را `+15%` به بالا افزایش دهد و تیم همان راند را ببرد.
2. **`CLEAN_TRADE_EXECUTION` (فردی/تیمی، `high`):** تِرید سریع (`<= 3.0s`) پس از مرگ هم‌تیمی (`is_trade === true`) که تعادل یا برتری عددی تیم را برگرداند.
3. **`CLUTCH_CONVERSION` (فردی، `high`):** پیروزی واقعی در کلاچ `1v1` / `1v2` / `1v3+` (`outcome === 'won'`).
4. **`HIGH_IMPACT_UTILITY_PLAY` (فردی، `high`):** پرتاب با `Model C v2` `utility_score >= 78` (`direct_impact` مثل فلش‌اسیست منجر به کیل، دمیج سنگین `>= 45` با HE/مولوتف، یا اسموک پس‌ازپلنت در ریتیکِ برده).
5. **`DISCIPLINED_TEAM_CONVERSION` (تیمی، `high`):** بردن راند پس‌ازپلنت با `<= 1` تلفات اضافی پس از پلنت، یا ریتیک هماهنگ تیمی CT در برتری/برابری عددی با دیفیوز موفق، یا برد اکو (`eco_upset`).

### اقدام `3.3.2` — بازمحاسبهٔ حداقلی قطعی روی دموهای قدیمی (`v5` و `v6`) + علامت‌گذاری آپلود مجدد
- **فایل هدف:** `demo-extractor/verdict_engine.mjs` و `server/services/demo-insights/mistakes.js`.
- **مشخصات فنی پیاده‌سازی:**
  - تابع تشخیص نسخهٔ دمو: `detectDemoCapabilities(deepDoc, overviewDoc)` بررسی می‌کند آیا `hasDeathSnapshots`, `hasThrowSnapshots`, `hasModelCV2`, `hasV7Callouts` موجودند یا خیر.
  - برای دموهای قدیمی (`v5/v6`) که فاقد `victim_active_weapon` و `throw_snapshot` هستند:
    - قواعد **وابسته به دادهٔ لحظه‌ای مفقود** (`CAUGHT_WITH_UTILITY`, `DIED_WITH_UNUSED_UTILITY` سطح راند اگر فیلد راندی نباشد) به‌صراحت `available: false` (`reason: 'legacy_demo_missing_snapshots'`) گزارش می‌شوند و هرگز با حدس پر نمی‌شوند (`null`-safe).
    - اما قواعدی که **داده‌شان در `v5/v6` هست** حتماً بازمحاسبه می‌شوند:
      - `UNTRADED_ISOLATED_DEATH` / `MISSED_TRADE_OPPORTUNITY` (از روی `is_trade`, `tradeable_window`, `teammate_nearest_m` با حذف سقف `20s`)؛
      - `MAN_ADVANTAGE_THROWN`، `ANTI_ECO_UPSET_COLLAPSE`، `MULTI_DEATH_CLUSTER`؛
      - `REPEATED_ZONE_DEATH` (روی رویدادهای دارای `area_callout`)؛
      - `KEY_OPENING_IMPACT`، `CLEAN_TRADE_EXECUTION`، `CLUTCH_CONVERSION`، `DISCIPLINED_TEAM_CONVERSION`.
    - قواعدی که روی داده‌های `Model C v1` قدیمی اتکا دارند (`tactical_denial` قبلی بدون دیوار و مسیر) با برچسب `confidence: 'medium'` (نه `high`) صادر می‌شوند تا با فیلتر پیش‌فرض `high` موجب مثبتِ کاذب نشوند.
    - پرچم `recommend_reupload: true` و `reupload_reason_code: 'legacy_v5_v6_partial_signals'` در پاسخ برگردانده می‌شود.
- **معیار پذیرش (`DoD`):** تست روی خروجی واقعی قدیمی و خروجی جدید Anubis؛ در خروجی جدید، تمام احکام کلیدی فردی و تیمی به علاوهٔ کارهای درست کلیدی با `confidence: 'high'` استخراج می‌شوند و هیچ تناقضی بین `Model C` و احکام نیست.
