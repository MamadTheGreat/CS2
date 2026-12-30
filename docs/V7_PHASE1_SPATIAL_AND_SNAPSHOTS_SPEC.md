# مشخصات فنی فاز ۱ (`v7.0`): بنیاد مکانی، اسنپ‌شات سبک لحظه‌ای، قرارداد داده و علت ریشهٔ راند

> **سند بالادستی:** [`/STATUS.md`](../STATUS.md) (`فاز ۱` · گام‌های `۱.۱` تا `۱.۳` · اقدامات `1.1.1` تا `1.3.2`)  
> **هدف این سند:** مرجع اجرایی دقیق برای رفع شکاف‌های بنیادین لایهٔ استخراج (`demo-extractor/`) پیش از بازنویسی تحلیل‌ها؛ به‌گونه‌ای که مختصات بدون کال‌آوت (`null`)، نبود سلاح/یوتیلیتی در لحظهٔ مرگ و برچسب‌گذاری ساده‌انگارانهٔ علت راند ریشه‌کن شوند.

---

## ۱. تشخیص مبنا (مشکلات اثبات‌شده در داده‌های واقعی)

1. **نقص پوشش `map_callouts.mjs`:** در `de_anubis` فقط ۱۲ باکس مستطیلی (AABB) تعریف شده که باعث می‌شود **۴۵ از ۱۳۹ کیل (`۳۲.۴٪`)** و **۸۹ از ۲۰۵ پرتاب (`۴۳.۴٪`)** مقدار `area_callout: null` بگیرند. در سایر مپ‌ها نیز کریدورهای انتقالی (بین Mid/Site/Main) یا لبه‌های زون‌ها بیرون از باکس می‌افتند.
2. **کمبود `occlusion_walls` و قوانین اختصاصی مپ در `data/map_tactics/*.json`:** برای نمونه در `de_anubis.json` فقط `۳` دیوار انسداد (`occlusion_walls`) ثبت شده؛ به همین دلیل الگوریتم‌های دید و پشتیبانی هم‌تیمی (`wall_blocked_support` و `tactical_denial`) پشت دیوارهای واقعی مثل E-Box/Mid/Pillar/Temple خط دید کاذب تشخیص می‌دهند.
3. **تهی‌شدن `snapshots_by_player` بدون جایگزین سبک روی رویدادها:** تابع `enforceDeepJsonSizeBudget` در `demo-extractor/node_pipeline.mjs` فریم‌های موقعیتی را به `replay.bin.gz` می‌فرستد و `snapshots_by_player` را در `deep.json` خالی می‌گذارد (`[]`). روی رویداد `kill` نیز `victim_active_weapon` و `victim_utility_count` ثبت نمی‌شود (`0/139`). از آنجا که مسیر سرور `/api/personal/match-mistakes` فایل `replay.bin.gz` را نمی‌خواند، تشخیص‌هایی مثل `CAUGHT_WITH_UTILITY` عملاً همیشه `unavailable` هستند.
4. **منطق سلسله‌مراتبی خطای `classifyRoundOutcomeReason` در `node_pipeline.mjs`:**
   - ترتیب شرط‌ها باعث می‌شود برد راند اکو یا راندی با یک اسپری‌داون ۲.۶ ثانیه‌ای به خاطر داشتن ۲ یوتیلیتی سبز `Model C` یا ۲ پرتاب wasted حریف، برچسب `utility_gap` بگیرد.
   - یک Teamkill تصادفی با زئوس در ثانیهٔ آخر یک راندِ برده می‌تواند راند را به اسم `untraded_isolation` برچسب بزند.
   - باخت‌های `5v4` مقابل خرید ضعیف‌تر یا چرخش برتری عددی، برچسب مشخصی نمی‌گیرند (`null`).

---

## ۲. جزئیات اجرایی گام ۱.۱ — پوشش کامل مکانی ۹ مپ و هندسهٔ انسداد

### اقدام `1.1.1` — تکمیل مناطق `map_callouts.mjs` و هم‌ترازی با `radar-map.js`
- **فایل‌های هدف:** `demo-extractor/map_callouts.mjs` و `public/radar-map.js` (حفظ هم‌ترازی دو جدول با `MAP_CALLOUT_ZONES`؛ توجه به قانون منع تفکیک `radar-map.js`).
- **مشخصات فنی پیاده‌سازی:**
  1. **بازنگری ۹ مپ (`de_anubis` با اولویت اول):** گسترش باکس‌های AABB در `de_anubis` از ۱۲ زون به پوشش کامل کل فضای قابل‌بازی (از جمله انتقال‌های `A Lobby / Boat`، `Fountain / Bridge`، `Upper Canal / Lower Canal`، `Connector / Alley`، `Mid Doors / Pillar`، `Ruin / Back B`، `Heaven / Plateau / CT`، `A Main / Walkway`). هم‌زمان تکمیل لبه‌های مپ‌های `de_dust2`، `de_inferno`، `de_mirage`، `de_ancient`، `de_overpass`، `de_nuke`، `de_train`، `de_vertigo`.
  2. **پشتیبانی سه‌بعدی در مپ‌های چندطبقه:** تمام زون‌های هم‌پوشان در `de_nuke`، `de_vertigo` و `de_train` باید بازهٔ `z: [zMin, zMax]` و `z_required: true` دقیق داشته باشند تا کیل/اسموک طبقهٔ بالا به اشتباه روی زون پایین ثبت نشود.
  3. **افزودن fallback هوشمندِ لبه (`nearest_callout` با سقف فاصله):**
     - اگر نقطه داخل هیچ باکس دقیقی نبود (`exactZone === null`)، نزدیک‌ترین باکسِ هم‌طبقه (شرط تطابق `z` در مپ‌های چندطبقه) با فاصلهٔ اقلیدسی `2D <= 180 game units` انتخاب شود و فیلدهای اختیاری `area_callout` (پرشده) + `callout_precision: 'exact' | 'nearest'` برگردانده شوند؛ در فاصلهٔ بیشتر از `180u` همچنان `null` بماند (`null`-safe).
- **معیار پذیرش (`DoD`):** نرخ `area_callout === null` روی دموهای مرجع `Anubis.prime` و `Nuke.prime` از `۳۲٪–۴۳٪` به **`<= 5%`** برسد؛ `0` نشت طبقهٔ `upper/lower` در `Nuke`.

### اقدام `1.1.2` — تکمیل `occlusion_walls`، گلوگاه‌ها و قوانین اختصاصی مپ‌ها در `data/map_tactics/*.json`
- **فایل‌های هدف:** `demo-extractor/data/map_tactics/de_anubis.json` (اولویت اول) و بازبینی `de_nuke.json`، `de_dust2.json`، `de_inferno.json`، `de_mirage.json`، `de_ancient.json`، `de_overpass.json`، `de_train.json`، `de_vertigo.json` + بررسی پوشش در `demo-extractor/tactical_geometry.mjs`.
- **مشخصات فنی پیاده‌سازی:**
  1. تکمیل `occlusion_walls` در `de_anubis.json` (از `۳` دیوار به حداقل `۱۲–۱۶` دیوار/ستون کلیدی: دیوار جداکنندهٔ `Mid` و `Connector`، دیوار `Canal` به `Bridge`، دیوارهای `A Site` ستون/باکس، دیوارهای `B Site Pillar`، دیوار جداکنندهٔ `B Main` به `Ruins`، دیوار `A Main` به `Alley`).
  2. اضافه کردن فیلد اختیاری `height_band` / `z_range` روی `occlusion_walls` برای مپ‌های چندطبقه (`de_nuke`, `de_vertigo`, `de_train`) تا دیوار طبقهٔ پایین جلوی خط دید طبقهٔ بالا را نگیرد و برعکس.
  3. **تفکیک صریح قوانین ویژهٔ مپ vs اصول عمومی:** در ساختار `map_specific_rules` هر فایل JSON، فقط رفتارهای خاص همان مپ (مثل شکستن در `Squeaky` در Nuke یا نبرد یوتیلیتی `Mid/Bridge` در Anubis) تعریف شوند و هیچ قانونی به مپ دیگری نشت نکند (`map_key` اجباری).
- **معیار پذیرش (`DoD`):** عبور تست هندسه روی `tactical_geometry.mjs` بدون شکست روی هیچ‌یک از ۹ مپ؛ عدم تطابق خط دید مصنوعی پشت دیوارهای اصلی `Anubis` و `Nuke`.

---

## ۳. جزئیات اجرایی گام ۱.۲ — اسنپ‌شات سبک مرگ و پرتاب داخل JSON اصلی

> **تصمیم قطعی کاربر (قفل‌شده):** به‌جای رمزگشایی `replay.bin.gz` در هر درخواست API، باید یک **اسنپ‌شات سبک لحظهٔ مرگ و پرتاب** مستقیم داخل `deep.json` ذخیره شود تا موتور احکام بدون نیاز به فایل ریپلی باینری، سلاحِ دستِ قربانی، یوتیلیتی جیب و فاصلهٔ هم‌تیمی/حریف را دقیق بداند.

### اقدام `1.2.1` — افزودن اسنپ‌شات سبک لحظهٔ مرگ (`kill` snapshot) در `node_pipeline.mjs`
- **فایل هدف:** `demo-extractor/node_pipeline.mjs` (در مرحلهٔ ساخت رویدادهای `kill` و تابع `analyzeRoundDeathContexts` حوالی خطوط `10900–10982`).
- **مشخصات فنی پیاده‌سازی:**
  1. برای هر رویداد `kill` معتبر (غیر از `warmup`/`knife`/`disconnect`)، از آرایهٔ `replayRowsByRound` نزدیک‌ترین فریمِ همان بازیکن (`victim`) در بازهٔ `|tick - killTick| <= Math.round(tickRate * 0.25)` (با اولویت فریمِ دقیقاً قبل یا هم‌زمان `<= killTick`) استخراج و فیلدهای سبک زیر روی `ev.data` ذخیره شوند:
     - `victim_active_weapon`: نام استاندارد سلاح در دست قربانی در لحظهٔ مرگ (مثلاً `'smokegrenade'`, `'flashbang'`, `'hegrenade'`, `'molotov'`, `'incgrenade'`, `'knife'`, `'c4'`, `'ak47'` یا `null` اگر دادهٔ `active_weapon` در دمو نباشد).
     - `victim_active_weapon_category`: `'utility' | 'rifle' | 'smg' | 'pistol' | 'sniper' | 'shotgun' | 'melee' | 'c4' | null`.
     - `victim_utility_items`: آرایهٔ سبک رشته‌ای (حداکثر ۶ آیتم) از یوتیلیتی موجود در اینونتوری قربانی هنگام مرگ (در صورت موجودبودن در اسنپ‌شات/جدول تجهیزات، در غیر این صورت استفاده از شمارندهٔ قبلی `unused_utility_on_death` یا `null`).
     - `victim_utility_count`: عدد صحیح تعداد نارنجک‌های باقی‌مانده در لحظهٔ مرگ (یا `null`).
     - `victim_utility_value`: ارزش دلاری یوتیلیتی باقی‌مانده (یا `null`).
     - `victim_speed_2d`: سرعت افقی `Math.hypot(vx, vy)` (یا `null`).
     - `victim_blinded`: boolean/sec اگر در بازهٔ انفجار فلش و کورشدگی بوده است.
  2. تکمیل فیلد وضعیت ترید روی `ev.data`:
     - `trade_window_status`: یکی از `'traded' | 'missed_close_teammate' | 'blocked_by_smoke' | 'blocked_by_wall' | 'isolated_no_teammate' | 'round_end_or_save'`.
     - قانون نگاشت قطعی:
       - اگر `is_trade === true`: `'traded'`.
       - اگر قربانی پس از اتمام راند یا در `save` کشته شده یا هیچ یار زنده‌ای نداشته (`alive_teammates_count === 0`): `'round_end_or_save'` / `'isolated_no_teammate'`.
       - اگر `tradeable_window === true`: `'missed_close_teammate'`.
       - اگر `smoke_blocked_support === true`: `'blocked_by_smoke'`.
       - اگر `wall_blocked_support === true`: `'blocked_by_wall'`.
       - در غیر این صورت: `'isolated_no_teammate'`.
     - `support_teammate_ids`: لیست حداکثر ۴ `player_id` از هم‌تیمی‌های زنده در شعاع `<= 25m` (`~1312u`) در لحظهٔ مرگ + `teammate_nearest_m`.
  3. **حفظ سقف بودجهٔ حجم `deep.json`:** کل افزودهٔ هر `kill` حدود ~۲۰۰ بایت (~۲۵–۳۰ KB در یک مچ کامل) است که به‌راحتی در سقف `enforceDeepJsonSizeBudget` می‌گنجد و هیچ فریم تیک‌محور حجیمی (`snapshots_by_player`) به `deep.json` برگردانده نمی‌شود.

### اقدام `1.2.2` — افزودن اسنپ‌شات سبک لحظهٔ پرتاب (`utility_throws` snapshot) و رفع تناقض `failed`
- **فایل هدف:** `demo-extractor/node_pipeline.mjs` (حوالی خطوط `10512–10898`).
- **مشخصات فنی پیاده‌سازی:**
  1. افزودن اسنپ‌شات سبک روی هر آیتم در `round.utility_throws`:
     - `throw_snapshot`: شیء کوچک `{ thrower_alive_teammates, enemy_alive_count, round_elapsed_sec, man_state, had_post_plant, nearest_enemy_at_detonate_m, los_blocked_by_wall, is_post_wipe_noise }`.
     - تعریف **`is_post_wipe_noise`**: اگر در لحظهٔ پرتاب یا کمتر از `1.5s` پس از آن، تیم پرتاب‌کننده فقط `<= 1` یار زنده داشته باشد در حالی که دشمن `>= 3` بازیکن زنده و سایت را تصاحب کرده یا راند عملاً تمام شده باشد (`detonate_tick > roundOfficialEndTick`)، `true` می‌شود تا پرتاب‌های ناامیدانهٔ آخر راند به اشتباه به‌عنوان مهار تاکتیکی امتیاز نگیرند.
  2. **حذف تناقض `failed` قدیمی با `Model C`:**
     - پس از اجرای `evaluateRoundUtilityEffectiveness` (`Model C`) در خط `10860`، فیلد legacy `ut.failed` و `ut.effective` باید **همگام** با `ut.utility_impact_tier` به‌روز شود:
       - اگر `utility_impact_tier === 'wasted_failed'` ← `ut.failed = true, ut.effective = false`.
       - اگر `utility_impact_tier === 'direct_impact' || utility_impact_tier === 'tactical_denial'` ← `ut.failed = false, ut.effective = true`.
       - اگر `utility_impact_tier === 'neutral_insufficient'` ← `ut.failed = null, ut.effective = null` (یا نگهداری وضعیت خام دمیج در فیلد مجزا مثل `zero_direct_damage: true` بدون زدن برچسب `failed: true` روی یک اسموک/مولوتف `tactical_denial`).
     - بازشماری `failedThrowsByP` بر اساس همین خروجی هماهنگ‌شده تا شمارندهٔ `utility_summary` و `Model C` یکسان باشند.

### اقدام `1.2.3` — ثبت `unused_utility_on_death` در سطح هر مرگ و خلاصهٔ تیمی
- **فایل هدف:** `demo-extractor/node_pipeline.mjs`.
- **مشخصات فنی پیاده‌سازی:**
  - اطمینان از اینکه روی **هر راند** در `deep.json`، مجموع ارزش و تعداد یوتیلیتی استفاده‌نشدهٔ بازیکنانِ کشته‌شده در همان راند (`round.unused_utility_on_death_by_player` یا اتصال مستقیم `victim_utility_count` و `victim_utility_items` روی رویداد `kill`) در دسترس است؛ و جمع آن‌ها دقیقاً با `player.utility_summary.unused_utility_on_death` در `overview.json` و `deep.json` تراز (`reconcile`) است.

---

## ۴. جزئیات اجرایی گام ۱.۳ — قرارداد اسکیما و بازنویسی `classifyRoundOutcomeReason`

### اقدام `1.3.1` — به‌روزرسانی اسکیماهای JSON (`cs2-ai-deep.schema.json` و `cs2-ai-overview.schema.json`)
- **فایل‌های هدف:**
  - `demo-extractor/Schema for AI/cs2-ai-deep.schema.json`
  - `demo-extractor/Schema for AI/cs2-ai-overview.schema.json`
- **مشخصات فنی پیاده‌سازی:**
  - چون اسکیماها `additionalProperties: false` دارند، تمام فیلدهای جدید باید صریحاً و به‌صورت **اختیاری و سازگار با عقب‌رو (`v1..v6` legacy safe)** تعریف شوند:
    1. روی `event.data` در `deep.schema.json`:
       - `victim_active_weapon`, `victim_active_weapon_category`, `victim_utility_items`, `victim_utility_count`, `victim_utility_value`, `victim_speed_2d`, `victim_blinded`, `trade_window_status`, `support_teammate_ids`.
    2. روی `utility_throws[]` در `deep.schema.json`:
       - `throw_snapshot` (شیء با `additionalProperties: false` و فیلدهای بالا) و اجازهٔ `null` برای `failed` / `effective` در حالت `neutral_insufficient`.
    3. روی `roundOutcomeReason` enum در هر دو اسکیما:
       - افزودن مقادیر دقیق‌تر نسل هفتم در کنار مقادیر قبلی (حفظ سازگاری با دموهای قبلی):
         `'time_expired'`, `'eco_upset'`, `'clutch_win'`, `'advantage_thrown'`, `'fast_collapse'`, `'retake_success'`, `'retake_denied'`, `'site_execute_success'`, `'utility_gap'`, `'opening_advantage'`, `'untraded_isolation'`.
    4. تعریف بلوک استاندارد اختیاری `verdicts` (احکام پیش‌محاسبه‌شده در سطح راند و مچ با `polarity`, `scope`, `confidence`, `code`, `evidence`) در `deep.schema.json` و `verdict_engine_version` در `provenance` / `summary`.
- **معیار پذیرش (`DoD`):** عبور `node demo-extractor/tests/v5_schema_contract_test.mjs` با افزودن تست‌های مثبت و منفی برای فیلدهای جدید.

### اقدام `1.3.2` — بازنویسی سلسله‌مراتب منطقی `classifyRoundOutcomeReason`
- **فایل‌های هدف:** `demo-extractor/node_pipeline.mjs` (خط `~9115`) + نگاشت i18n در `public/js/pages/matches/matches-data.js` (`ROUND_OUTCOME_REASONS`) و `public/i18n/i18n.js`.
- **مشخصات فنی پیاده‌سازی (ترتیب جدید تصمیم‌گیری — از علت قوی و عینی به علت زمینه‌ای):**
  1. **پالایش رویدادها:** حذف کامل کیل‌های بعد از پایان رسمی راند (`post_round_end`)، خودکشی‌های نامرتبط و تیم‌کیل‌های تصادفی از شمارش `untraded` و `opening`.
  2. **اولویت ۱ — `time_expired`:** برنده `CT` با پایان تایمر (`reason === 12` / `target_saved`) و بدون بمب منفجرشده.
  3. **اولویت ۲ — `eco_upset`:** تیم برنده در tier اقتصادی ضعیف‌تر (`eco`/`pistol` vs `full_buy` یا اختلاف تجهیزات میانگین `>= 1800$` به ضرر برنده) راند را برده است (جلوگیری از برچسب اشتباه `utility_gap` روی بردهای اکو!).
  4. **اولویت ۳ — `clutch_win`:** راند مستقیماً با برد کلاچ `1vX` برنده تمام شده باشد (`winnerWonClutch`).
  5. **اولویت ۴ — `advantage_thrown`:** تیم بازنده در راند به برتری واضح عددی (`5v3` یا `5v4` پایدار پس از کیل اول یا برتری `2+` نفر در میانهٔ راند بدون کمبود شدید اقتصاد) رسیده اما آن را باخته است (مثل راند ۳ Anubis).
  6. **اولویت ۵ — `fast_collapse`:** تیم بازنده `>= 3` بازیکن را در یک پنجرهٔ `<= 5.0` ثانیه در یک منطقهٔ نزدیک یا بدون هیچ ترید متقابلی از دست داده است (جلوگیری از برچسب اشتباه `utility_gap` روی اسپری‌داون چندنفره مثل راند ۱۶ Anubis).
  7. **اولویت ۶ — `retake_success` / `retake_denied`:** بمب پلنت شده؛ اگر CT دیفیوز موفق کرده `retake_success`، اگر T از سایت دفاع کرده/بمب منفجر شده یا برتری واضح پس‌ازپلنت داشته `retake_denied`.
  8. **اولویت ۷ — `site_execute_success`:** بمب در سایت پلنت شده و راند T با گرفتن کنترل سریع با حداقل یک اسموک/فلش تیمی و تلفات محدود برده شده است.
  9. **اولویت ۸ — `utility_gap`:** فقط وقتی هیچ‌یک از علل صریح بالا رخ نداده و اختلاف یوتیلیتی واقعی معنادار است: برنده `utility_damage >= 55` (حداقل `35+` اختلاف با بازنده) یا `>= 2` فلش‌اسیست/کورشدن مؤثر `>= 1.5s` داشته **و** اختلاف امتیاز مؤثر `Model C` معنی‌دار باشد. (هرگز صرف `0` دمیج + ۲ `tactical_denial` غیرمرتبط یا ۲ `wasted` بازنده نباید `utility_gap` بزند).
  10. **اولویت ۹ — `opening_advantage` vs `untraded_isolation`:** اگر برنده کیل اول معتبر را گرفته و راند را بسته (`opening_advantage`)؛ و اگر بازنده مرگ‌های بی‌تِرید زیاد داشته (`loserUntraded >= 3` و بیش از `60%` مرگ‌های معتبر بازنده بی‌تِرید بوده و TK نبوده) ← `untraded_isolation`.
- **معیار پذیرش (`DoD`):** بازاجرا روی `Anubis.prime`؛ عدم ثبت `utility_gap` روی راندهای اکو یا اسپری‌داون سریع (R15/R16)، عدم ثبت `untraded_isolation` روی برد تیم خودی به‌خاطر TK (R9)، و پوشش دقیق باخت‌های برتری عددی (R3).
