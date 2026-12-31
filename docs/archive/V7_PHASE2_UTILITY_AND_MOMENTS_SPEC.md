> 📦 **سند تاریخی / بایگانی‌شده (Archived — v7.0):** این سند مشخصات اجرایی فاز تکمیل‌شدهٔ `v7.0` است و پس از بستن کامل نقشهٔ راه (`۴۲ / ۴۲ ✅`) بایگانی شده است. مرجع فعال: [`/STATUS.md`](../../STATUS.md) و [`STATUS_V7.md`](./STATUS_V7.md).

# مشخصات فنی فاز ۲ (`v7.0`): کالیبراسیون `Model C v2` و بازطراحی سهمیه‌بندی `critical_moments`

> **سند بالادستی:** [`/STATUS.md`](../STATUS.md) (`فاز ۲` · گام‌های `۲.۱` تا `۲.۲` · اقدامات `2.1.1` تا `2.2.3`)  
> **پیش‌نیاز:** تکمیل گام `۱.۱` و `۱.۲` (پوشش مکانی ۹ مپ، `occlusion_walls` و `throw_snapshot`).  
> **هدف این سند:** حذف مثبت‌های کاذب در تشخیص «مهار تاکتیکی» (`tactical_denial`) و بازگرداندن تعادل به `critical_moments` به‌طوری که اشتباهات مهم، کلاچ‌ها، نوسان‌های اصلی و کارهای درست کلیدی در کنار هم دیده شوند.

---

## ۱. تشخیص مبنا (چرا سیستم فعلی در `Anubis` و `Nuke` دچار طوفان `tactical_denial` شد؟)

1. در `demo-extractor/tactical_behavior.mjs` و `utility_effectiveness.mjs`:
   - هر اسموک یا مولوتفی که دشمنی در `5–8s` بعد در اطرافش توقف (`speed <= 55` به مدت `1.5s`)، چرخش یا عقب‌نشینی (`netDeltaM >= 3.0m`) داشته باشد، حتی بدون بررسی دیوار واسط، طبقهٔ ارتفاع (`upper` vs `lower`) یا هم‌راستایی مسیر به برچسب `tactical_denial` با امتیاز `75..90` می‌رسد:
     - **در `Anubis` (`۷۷` پرتاب تیمی):** بازیکن با `0` دمیج یوتیلیتی و `0` فلش‌اسیست، **`۷/۱۰` پرتابش** `tactical_denial` شد و **`۲۹/۷۷`** پرتاب به‌خاطر باگ `expire_as_detonate` روی لحظهٔ محوشدن دود قضاوت شدند (`۶` مورد `no_enemy_near_600u`، `۷` مورد `denial_without_reaction`).
     - **در `Nuke` (`۵۱` پرتاب تیمی):** **`۲۸/۵۱` (`۵۴.۹٪`)** کل پرتاب‌های تیم `tactical_denial` شدند در حالی که **`۲۴/۵۱`** دچار `expire_as_detonate` بودند، **`۱۳`** مورد `denial_without_reaction` و **`۸`** مورد `no_enemy_near_600u` داشتند (مثلاً `NC2`/`NU16` در `B Site (lower)` با فاصلهٔ `24.0s` و `0` دشمن نزدیک در لحظهٔ باز شدن دود، یا `NU24/NU26/NU28/NU46` که با `preventive_cover` و `0` دشمن امتیاز `56` گرفتند و `NU3/NU10/NU19/NU42` که با وجود `pushed_through_smoke` باز هم `tactical_denial` با `confidence: 'high'` خوردند!). همچنین بدون قید `same_deck` روی Nuke، دود طبقهٔ بالا (`A Site / Yard`) می‌تواند رفتار بازیکن طبقهٔ پایین (`B Site / Secret`) را به اشتباه به‌حساب آورد.
2. در `demo-extractor/critical_moments.mjs`:
   - فقط سقف کلی `MAX_CRITICAL_MOMENTS = 15` وجود دارد بدون سهمیه‌بندی بین انواع لحظات (`mistake`, `swing`, `utility_fail`, `tactical_denial`, `untraded_death`, `clutch`).
   - چون `tactical_denial` با بونوس `delay_sec >= 5s` امتیاز `87..90` می‌گیرد، کل جایگاه‌ها در هر دو مپ توسط `tactical_denial` بلعیده می‌شود:
     - در **`Anubis` (`۱۱` صحنهٔ نمایش‌داده‌شده):** **`۱۰ از ۱۱` (`۹۰.۹٪`)** صحنه‌ها (و `۱۴/۱۵` با احتساب حریف) فقط `tactical_denial` هستند (`۰` `mistake`، `۰` `good_play`، `۰` `swing`).
     - در **`Nuke` (`۵` صحنهٔ نمایش‌داده‌شده در باخت `۲–۱۳`):** **`۴ از ۵` (`۸۰٪`)** صحنه‌ها `tactical_denial` هستند (`NC1, NC2, NC4, NC5` — شامل `NC2` و `NC5` که روی `expire_as_detonate` بوده‌اند!) و فقط `۱` `swing` (`NC3` R3)، با **`۰` `mistake`، `۰` `good_play` و `۰` `clutch`**.
   - از سوی دیگر، `extractCriticalMoments` در `node_pipeline.mjs` پیش از ساخت `mistakes` صدا زده می‌شد و آرایهٔ `round_mistakes` همیشه خالی بود.

---

## ۲. جزئیات اجرایی گام ۲.۱ — راستی‌آزمایی هندسی/رفتاری و `Model C v2`

### اقدام `2.1.1` — راستی‌آزمایی سه‌گانهٔ `tactical_denial` در `tactical_behavior.mjs`
- **فایل هدف:** `demo-extractor/tactical_behavior.mjs` (توابع `analyzeUtilityBehavior` / `evaluatePostDetonateEnemyBehavior`).
- **قواعد فنی دقیق (برای جلوگیری از مثبت کاذب):**
  1. **گیت انسداد دیوار و تفکیک طبقه (`LOS / Occlusion Wall + Same-Deck Gate`):**
     - پیش از نسبت دادن `halted`، `retreated` یا `rerouted` به یک اسموک/مولوتف برای دشمنِ $E$، هم‌زمان چک شود: (الف) `computeSameDeckDistance` بین دشمن و یوتیلیتی `same_deck === true` باشد (حذف کامل نشت عمودی `upper <-> lower` در **Nuke** بین `A Site/Squeaky/Yard` و `B Site/Control Room/Secret`)؛ (ب) `occlusionWallsBlockSegment(mapKey, enemyPos, utilPos)` دیوار بسته‌ای را قطع نکند.
  2. **گیت هم‌راستایی مسیر (`Directional Approach Gate`):**
     - `retreated` فقط وقتی به یوتیلیتی نسبت داده شود که دشمن پیش از انفجار در حال **نزدیک‌شدن** یا داخل شعاعِ درگیریِ آن گلوگاه بوده باشد (نه اینکه از قبل در حال روتیت به سایت مقابل بوده باشد).
     - `halted` فقط وقتی شمارش شود که دشمن رو‌به‌گلوگاه متوقف شده و هنوز کنترل آن زون را نگرفته باشد؛ **استثنای کمپ‌کردن مدافع:** بازیکنی که از ۳ ثانیه قبل در همان زاویهٔ دفاعی (`hold`) ثابت ایستاده (`preSpeed <= 45`) نباید به‌عنوان `enemy_halted` به نفع اسموک حساب شود!
  3. **گیت حذف نویز پس‌ازپاک‌سازی (`Post-Wipe Noise Suppression`):** اگر `throw_snapshot.is_post_wipe_noise === true` یا تیم پرتاب‌کننده در بازهٔ `[detonateTick, detonateTick + 4s]` کنترل همان ناحیه را با مرگ جمعی از دست داده و تیم مقابل بدون معطلی از روی سایت/گلوگاه عبور کرده (`pushed_through_smoke` مثل `NU3`، `NU10`، `NU19`، `NU42` در Nuke یا `AU43` در Anubis)، هرگز `tactical_denial` بالای `60` و `confidence: 'high'` ثبت نشود (حداکثر `neutral_insufficient` یا `wasted_failed` بسته به شکست مهار).

### اقدام `2.1.2` — کالیبراسیون `Model C v2` (`utility_effectiveness.mjs`) برای تعادل میان ۴ تیِر
- **فایل هدف:** `demo-extractor/utility_effectiveness.mjs` (`UTILITY_MODEL_VERSION` ارتقا به `'model_c_2.0.0'`).
- **مشخصات فنی پیاده‌سازی:**
  1. **`evaluateSmoke`:**
     - `tactical_denial` با `confidence: 'high'` فقط با یکی از این شواهد قطعی در همان طبقه (`same_deck`): (الف) بستن خط دید واقعی (`sightline_blocked`) هم‌زمان با حضور دشمن فعال در سمت مقابل (`nearby_enemies_at_detonate >= 1` یا در `<= 850u` هم‌خط) و بدون دیوار واسط؛ (ب) تأخیر تأییدشدهٔ گلوگاه (`choke_denied`) با رعایت گیت‌های `2.1.1`؛ (پ) `post_plant_cover` واقعی روی ورودی ریتیک وقتی `>= 1` مدافع CT زنده است؛ (ت) **اسموک‌های دیوار بیرون در Nuke (`Outside/Yard Cross Wall`)** وقتی هم‌زمان بخشی از یک زنجیرهٔ `2+` اسموک در `Yard` با حضور یا عبور/توقف دشمن پشت آن‌ها باشد (اما بدون دشمن فعال، مثل `NU24/NU26/NU28/NU46` به `preventive_cover` کم‌اطمینان تنزل یابد).
     - اگر دشمن بدون مکث/دودِ مؤثر از اسموک عبور کرده باشد (`pushed_through_smoke === true` بدون توقف/عقب‌نشینی) ← به‌جای `tactical_denial` با `high` (`NU3/NU10/NU19/NU42`، `AU43`)، حداکثر `neutral_insufficient` یا `wasted_failed` (`smoke_pushed_uncontested`) برگردد.
     - اسموک `preventive_cover` بدون حضور دشمن تأییدشده یا بدون خط دید واقعی ← حداکثر در آستانهٔ `neutral_insufficient` (با امتیاز `null`) یا `tactical_denial` با امتیاز تعدیل‌شده (`54..64`, `confidence: 'low' | 'medium'`) و نه `85..90`!
     - اسموک روی اسموک خودی (`redundant_smoke` درون همپوشانی `< 210u` و هم‌طبقه) یا اسموک بی‌هدف در فضای خالی دور از مسیر فعال و بدون هیچ فشار دشمن ← `wasted_failed` (`15..30`, `confidence: 'high'` یا `medium` بسته به داده).
  2. **`evaluateMolotov`:**
     - دمیج واقعی (`> 0`) ← `direct_impact`.
     - مهار بدون دمیج (`0` دمیج): فقط در صورت حضور دشمن در نزدیکی گلوگاهِ هم‌طبقه و توقف/عقب‌نشینی واقعی (بدون دیوار واسط و بدون کمپ از قبل) ← `tactical_denial` (`60..76`).
     - مولوتفِ منفجرشده در هوا (`midair_pop`) یا انداخته‌شده در زون کاملاً خالی دور از تمام دشمنان زنده در پنجرهٔ ۹ ثانیه (`nearest_enemy_m > 1200u` در تمام مدت سوختن بدون کنترل گلوگاه فعال) ← `wasted_failed` با تگ `empty_zone` (به جای زدن `neutral_insufficient` یا `tactical_denial` کاذب).
  3. **`evaluateFlashbang`:**
     - تفکیک واضح `full_blind >= 1.5s` یا `flash_assist` / `flash_kill_followup` (`direct_impact` مثل `NU8` در Yard با `12.14s` روی ۳ دشمن) از `brief_blind < 0.8s` (`tactical_denial` ملایم یا `neutral_insufficient` مثل `NU13` با `0.47s` در حالی که هیچ دشمنی در `600u` نبود، و `NU50` با `0.59s` دشمن vs `0.62s` هم‌تیمی)، و جریمهٔ جدی برای `team_blind_heavy` (مثل `NU6`).
  4. **`evaluateHeGrenade`:**
     - هماهنگی کامل با `smoke_break_followup`، `nuke_door_break` (منحصراً در `de_nuke` مثل `NU21`/`NU32`/`NU34`/`NU36` روی در `Squeaky` — در این حالت امتیاز سالم و برچسب دقیق ثبت شود اما بی‌دلیل به‌عنوان دمیج جنگی قاطی رتبه‌بندی مپ‌های دیگر نشود)، `coordinated_he_exec` (منحصراً در `de_anubis` روی `Mid/Bridge`) و دمیج واقعی (مثل `NU44` با `49 dmg` در `Yard`)؛ HE با `0` دمیج بدون شکستن اسموک/در و بدون حضور دشمن در نزدیکی شعاع انفجار ← `wasted_failed`.
  5. **کاهش سقف score مهارِ غیرمستقیم:** در `Model C v2`، پرتاب `tactical_denial` بدون دمیج/کیل پیرو نباید امتیاز بالاتر از **`78`** بگیرد تا جایگاه `80..100` منحصراً متعلق به `direct_impact`های واقعی (کیل با نارنجک، دمیج سنگین، فلش‌اسیست منجر به کیل، مهار قطعی با شواهد کامل) بماند.
- **معیار پذیرش (`DoD`):** تست `utility_model_c_test.mjs` با سناریوهای ضد-توهم جدید (دیوار واسط، تفکیک `upper/lower` Nuke، مدافع ثابت از قبل، `pushed_through_smoke`، اسموک پس‌ازمرگِ تیم، مولوتف در ناحیهٔ خالی) عبور کند؛ نسبت `tactical_denial` هم در **`Anubis.prime`** و هم در **`Nuke.prime`** (از `۵۴.۹٪` فعلی) به بازهٔ واقع‌بینانهٔ `~20%–35%` برگردد و `۰` خطای `preventive_cover` با `0` دشمن امتیاز `high` نگیرد.

### اقدام `2.1.3` — اتصال `critical_moments` به پیش‌احکام و تشخیص کارهای درست کلیدی یوتیلیتی
- **فایل هدف:** `demo-extractor/critical_moments.mjs` و `demo-extractor/node_pipeline.mjs`.
- **مشخصات فنی پیاده‌سازی:**
  - تعریف تگ‌های شفاف `good_play_reason` روی `utility_throws` با امتیاز بالا (`>= 75`) مثل `post_plant_retake_smoke`, `flash_assist_entry`, `coordinated_exec_damage`, `smoke_break_kill` تا `critical_moments` بتواند از آن به‌عنوان کار درست کلیدی نیز استفاده کند.

---

## ۳. جزئیات اجرایی گام ۲.۲ — سهمیه‌بندی و تنوع‌بخشی `critical_moments.mjs`

### اقدام `2.2.1` — افزودن دستهٔ `good_play` و اتصال موتور احکام در پایان پایپ‌لاین
- **فایل هدف:** `demo-extractor/critical_moments.mjs` و `demo-extractor/Schema for AI/cs2-ai-deep.schema.json`.
- **مشخصات فنی پیاده‌سازی:**
  1. پشتیبانی از نوع جدید **`'good_play'`** در کنار ۶ نوع قبلی (`'mistake'`, `'swing'`, `'utility_fail'`, `'tactical_denial'`, `'untraded_death'`, `'clutch'`).
  2. اضافه شدن فیلدهای اختیاری `polarity: 'mistake' | 'good_play' | 'neutral_swing'`, `scope: 'player' | 'team'`, `confidence: 'high' | 'medium' | 'low'` به هر آبجکت داخل `critical_moments[]`.
  3. فراخوانی نسخهٔ سبک/قطعیِ تولید احکام (متصل به فاز ۳) درون `node_pipeline.mjs` **پیش از** `extractCriticalMoments`، تا آرایهٔ `round_mistakes` و `round_good_plays` با شواهد واقعی پر شده باشد و به `extractCriticalMoments` تزریق شود.

### اقدام `2.2.2` — الگوریتم انتخاب با سهمیه‌بندی دسته‌ها (`Category-Quota Selection`)
- **فایل هدف:** `demo-extractor/critical_moments.mjs`.
- **مشخصات فنی پیاده‌سازی:**
  - سقف کل `MAX_CRITICAL_MOMENTS = 18` و سقف هر راند `MAX_MOMENTS_PER_ROUND = 3`.
  - **قانون سهمیه‌بندی قطعی (`Quotas`):** به‌جای sort ساده روی کل استخر، انتخاب در ۲ مرحله انجام شود:
    1. **سهمیهٔ تضمینی هر دسته (به ترتیب اولویت):**
       - `swing`: حداکثر **۴** صحنه (بالاترین `|win_prob_delta_pct| >= 15%` — شامل برد و باخت‌های چرخشی مثل راند ۳، راند ۱۴ اکو، راند ۱۶).
       - `clutch`: حداکثر **۳** صحنه (تمام کلاچ‌های برده و کلاچ‌های باخته‌شدهٔ نزدیک `1v1`/`1v2`).
       - `mistake`: حداقل **۳** و حداکثر **۵** صحنه با `confidence === 'high'` (مرگ با یوتیلیتی در دست، باخت برتری `5v4`, مرگ ایزولهٔ سرنوشت‌ساز، فلشِ سنگینِ خودی).
       - `good_play`: حداکثر **۳** صحنه (بهترین اجرای ترید/کیل اولِ سرنوشت‌ساز/اسموک پس‌ازپلنت/پاک‌سازی).
       - `untraded_death` / `utility_fail`: مجموعاً حداکثر **۳** صحنه (فقط با امتیاز بالا و تأثیر مستقیم در باخت راند).
       - `tactical_denial`: **حداکثر ۲ تا ۳ صحنه در کل مچ** (و فقط با `utility_confidence === 'high'` و `utility_score >= 70` — هرگز در راندی که پرتاب‌کننده در ۳ ثانیهٔ بعد تیمش پاک‌سازی شده است).
    2. **پُرکردن باقیمانده تا ۱۸ مورد** با تنوع‌بخشی راندی (هر راند حداکثر ۲–۳ صحنه) و بدون تکرار دو صحنه در فاصلهٔ کمتر از `3` ثانیه در یک راند.

### اقدام `2.2.3` — آزمون کالیبراسیون تنوع `critical_moments` روی فیکسچرهای مرجع
- **فایل هدف:** تست جدید یا گسترش‌یافته در `demo-extractor/tests/` (اجرا در گیت تست).
- **معیار پذیرش (`DoD`):** روی هر دو فیکسچر **`Anubis.prime`** و **`Nuke.prime`**، خروجی `critical_moments` دیگر تک‌بُعدی (`۱۰/۱۱` در Anubis یا `۴/۵` در Nuke فقط `tactical_denial`) نیست؛ حداقل `۳–۵` `mistake`، `۲–۴` `swing`، کلاچ‌ها و `good_play`های کلیدی (مثل `NU8` یا `NU44` در Nuke) در آرایه حضور دارند و تمام آیتم‌ها مختصات، `level` (`upper`/`lower` در Nuke)، `round_number` و `tick` معتبر دارند.
