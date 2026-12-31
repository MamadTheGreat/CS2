> 📦 **سند تاریخی / بایگانی‌شده (Archived — v7.0):** این سند مشخصات اجرایی فاز تکمیل‌شدهٔ `v7.0` است و پس از بستن کامل نقشهٔ راه (`۴۲ / ۴۲ ✅`) بایگانی شده است. مرجع فعال: [`/STATUS.md`](../../STATUS.md) و [`STATUS_V7.md`](./STATUS_V7.md).

# مشخصات فنی فاز ۱ (`v7.0`): بنیاد مکانی، اسنپ‌شات سبک لحظه‌ای، قرارداد داده و علت ریشهٔ راند

> **سند بالادستی:** [`/STATUS.md`](../STATUS.md) (`فاز ۱` · گام‌های `۱.۱` تا `۱.۳` · اقدامات `1.1.1`, `1.1.2a`..`1.1.2g`, `1.1.3`..`1.3.2` — جمع `۱۶` اقدام اتمی)  
> **هدف این سند:** مرجع اجرایی دقیق برای رفع شکاف‌های بنیادین لایهٔ استخراج (`demo-extractor/`) پیش از بازنویسی تحلیل‌ها؛ به‌گونه‌ای که مختصات بدون کال‌آوت (`null`)، نبود سلاح/یوتیلیتی در لحظهٔ مرگ و برچسب‌گذاری ساده‌انگارانهٔ علت راند ریشه‌کن شوند.

---

## ۱. تشخیص مبنا (مشکلات اثبات‌شده در داده‌های واقعی `Anubis` و `Nuke`)

1. **نقص پوشش `map_callouts.mjs` در هر دو مپ مرجع:**
   - در **`de_anubis`** فقط `۱۲` باکس مستطیلی (AABB) تعریف شده که باعث می‌شود **۴۵ از ۱۳۹ کیل (`۳۲.۴٪`)** و در ممیزی `AUDIT_NUKE_ANUBIS.md` حدود **`۴۵.۵٪` مبدأ پرتاب (`۳۵/۷۷`)** و **`۴۶.۸٪` مقصد پرتاب (`۳۶/۷۷`)** مقدار `area_callout: null` بگیرند.
   - در **`de_nuke`** فقط `۱۳` زون تعریف شده که باعث می‌شود نقاط پرتردد مثل `Mini / Main`، `Hell / Catwalk`، `Radio`، `Trophy`، `Vents`، `Decon`، `Dark / Toxic`، `Silo / T Roof` و `Garage / Red` بدون نام بمانند (**`۱۱/۵۱` مبدأ = `۲۱.۶٪`** و **`۸/۵۱` فرود = `۱۵.۷٪`** پرتاب‌ها به صورت مختصات خام در `AUDIT_NUKE_ANUBIS.md` مثل `(-986,-1054)`، `(346,-1369)`، `(-541,-776)` و `(239,-65)` نمایش داده می‌شوند). همچنین در مپ چندطبقهٔ Nuke، روی هم افتادن `A Site (upper)` و `B Site (lower)` بدون گارد ارتفاع دقیق در fallback باعث نشت طبقه می‌شود.
2. **کمبود `occlusion_walls`، فقدان دیوارهای طبقهٔ پایین Nuke و قوانین اختصاصی مپ در `data/map_tactics/*.json`:**
   - در **`de_anubis.json`** فقط `۳` دیوار انسداد (`occlusion_walls`) ثبت شده؛ به همین دلیل الگوریتم‌های دید و پشتیبانی هم‌تیمی پشت دیوارهای واقعی مثل `Mid / Connector`، `Canal / Bridge` و `B Site Pillar` خط دید کاذب می‌سازند.
   - در **`de_nuke.json`** نیز فقط `۳` دیوار (همگی در طبقهٔ `upper`) ثبت شده و طبقهٔ **`lower` عملاً `۰` دیوار انسداد دارد** (`B Site`، `Control Room`، `Decon`، `Secret`، `Dark`، `Ramp Lower`)؛ افزون بر این در `tactical_geometry.mjs` (`isSegmentBlockedByWall`) وقتی دو نقطه در دو طبقهٔ متفاوت (`upper` و `lower`) روی هم قرار می‌گیرند، بتنِ بین دو طبقه به‌عنوان مانع صلب لحاظ نمی‌شود.
3. **تهی‌شدن `snapshots_by_player` بدون جایگزین سبک روی رویدادها:** تابع `enforceDeepJsonSizeBudget` در `demo-extractor/node_pipeline.mjs` فریم‌های موقعیتی را به `replay.bin.gz` می‌فرستد و `snapshots_by_player` را در `deep.json` خالی می‌گذارد (`[]`). روی رویداد `kill` نیز `victim_active_weapon` و `victim_utility_count` ثبت نمی‌شود (در هر دو دموی `Anubis` و `Nuke` میزان `CAUGHT_WITH_UTILITY = 0`). از آنجا که مسیر سرور `/api/personal/match-mistakes` فایل `replay.bin.gz` را نمی‌خواند، تشخیص‌های وابسته به لحظهٔ مرگ عملاً `unavailable` هستند.
4. **باگ `expire_as_detonate` در ثبت زمان انفجار دود (`node_pipeline.mjs`):** در ممیزی `AUDIT_NUKE_ANUBIS.md`، حدود **`۴۷.۱٪` پرتاب‌های Nuke (`۲۴/۵۱`)** و **`۳۷.۷٪` پرتاب‌های Anubis (`۲۹/۷۷`)** مقدار `detonate_tick` را **۲۳ تا ۳۱ ثانیه پس از پرتاب** (لحظهٔ محوشدن `smokegrenade_expired` به‌جای باز شدن دود) ثبت کرده‌اند (مثلاً اسموک‌های بلند `T Spawn -> Yard` در Nuke مثل `NU11` با `Δ=30.8s` و `NU28` با `Δ=31.0s` که به‌خاطر طولانی‌بودن پرواز یا خطای تطبیق `matchedDet` از پنجرهٔ `6.5s` بیرون می‌افتند). این باگ باعث می‌شود کل ارزیابی `Model C` و `critical_moments` روی ثانیهٔ پایان دود انجام شود.
5. **منطق سلسله‌مراتبی خطای `classifyRoundOutcomeReason` در `node_pipeline.mjs`:**
   - ترتیب شرط‌ها باعث می‌شود برد راند اکو یا راندی با یک اسپری‌داون ۲.۶ ثانیه‌ای به خاطر داشتن ۲ یوتیلیتی سبز `Model C` یا ۲ پرتاب wasted حریف، برچسب `utility_gap` بگیرد.
   - یک Teamkill تصادفی با زئوس در ثانیهٔ آخر یک راندِ برده می‌تواند راند را به اسم `untraded_isolation` برچسب بزند.
   - باخت‌های `5v4` مقابل خرید ضعیف‌تر یا فروپاشی‌های سریع (`fast_collapse` — مثل باخت `۲–۱۳` Nuke و `۶–۱۳` Anubis) برچسب دقیق نمی‌گیرند (`null` یا اشتباهاً `utility_gap`).

---

## ۲. جزئیات اجرایی گام ۱.۱ — پوشش کامل مکانی ۹ مپ و هندسهٔ انسداد

### اقدام `1.1.1` — موتور `nearest_callout` هم‌طبقه و تکمیل مناطق `de_anubis` و `de_nuke`
- **فایل‌های هدف:** `demo-extractor/map_callouts.mjs` و تست‌های مکانی مرتبط.
- **مشخصات فنی پیاده‌سازی:**
  1. **بازنگری کامل `de_anubis`:** گسترش باکس‌های AABB از `۱۲` زون به پوشش کامل فضای قابل‌بازی (`A Lobby / Boat`، `Fountain / Bridge`، `Upper/Lower Canal`، `Connector / Alley`، `Mid Doors / Pillar`، `Ruin / Back B`، `Heaven / Plateau / CT`، `A Main / Walkway`).
  2. **بازنگری کامل و سه‌بعدی `de_nuke` (`z_threshold: -495`):** گسترش باکس‌ها از `۱۳` زون به پوشش دو طبقه و محوطهٔ بیرون با افزودن **`Mini / Main`**، **`Hell / Catwalk`**، **`Radio`**، **`Trophy`**، **`T Roof / Silo`**، **`Garage / Red Box`**، **`Vents`**، **`Decon`**، **`Dark / Toxic`** و **`Ramp Lower`** و قید صریح `z: [zMin, zMax]` + `z_required: true` روی همهٔ زون‌های هم‌پوشان.
  3. **افزودن fallback هوشمندِ لبه (`nearest_callout` با سقف فاصله و قفل طبقه):**
     - اگر نقطه داخل هیچ باکس دقیقی نبود (`exactZone === null`)، نزدیک‌ترین باکسِ **هم‌طبقه** (شرط اجباری تطابق `level`/`z` در مپ‌های چندطبقه) با فاصلهٔ اقلیدسی `2D <= 180 game units` انتخاب شود و فیلدهای اختیاری `area_callout` + `callout_precision: 'exact' | 'nearest'` برگردانده شوند؛ در فاصلهٔ بیشتر از `180u` همچنان `null` بماند (`null`-safe).
- **معیار پذیرش (`DoD`):** نرخ `area_callout === null` روی دموهای مرجع **`Anubis.prime`** (از `۳۲٪–۴۷٪`) و **`Nuke.prime`** (از `۱۶٪–۲۲٪` پرتاب‌ها و مرگ‌ها) به **`<= 5%`** برسد؛ `0` نشت طبقهٔ `upper/lower` در `Nuke`.

### اقدام‌های `1.1.2a` تا `1.1.2g` — تکمیل پوشش `۷` مپ دیگر و هم‌ترازی جدول مناطق در `radar-map.js` (تفکیک‌شده به ازای هر مپ)
- **فایل‌های هدف مشترک:** `demo-extractor/map_callouts.mjs`، `public/radar-map.js` (حفظ ساختار تک‌فایل کلاسیک `radar-map.js`)، `public/sw.js` و `demo-extractor/tests/smoke_contract_test.mjs`.
- **قاعدهٔ مشترک هر اقدام اتمی:** در پایان هر اقدام، فقط جدول همان یک مپ به پوشش کامل کریدورها/لبه‌ها برسد، `MAP_CALLOUT_ZONES` در `radar-map.js` با `map_callouts.mjs` هم‌تراز شود، لاین‌آپ‌های همان مپ در `/public/data/lineups/<map>.json` (`from_callout`) ۱۰۰٪ تطابق داشته باشد، `inferMapNameFromWorldCoords` تداخل میان‌مپ ندهد و شمارندهٔ کل زون‌ها + `sw.js` بدون شکست از `smoke_contract_test.mjs --strict` عبور کند:
  1. **`1.1.2a` — `de_dust2`:** تکمیل لبه‌ها و کریدورهای انتقال (`Tunnels`، `Long/Doors`، `Short/Catwalk`، `CT Mid/B Doors`، `T Ramp`) + بنچمارک نرخ `null <= 5%` روی فیکسچر مرجع `Dust2-prime` + تطابق `dust2.json`.
  2. **`1.1.2b` — `de_inferno`:** تکمیل لبه‌ها و زون‌های انتقالی (`Boiler/Short`، `Balcony/Pit`، `Banana/T Ramp`، `CT/Arch/Library`، `Graveyard`) + بنچمارک نرخ `null <= 5%` روی `Inferno-prime` و `inferno_regulation_reference` + تطابق `inferno.json`.
  3. **`1.1.2c` — `de_mirage`:** تکمیل لبه‌ها و زون‌های انتقالی (`Tetris/Stairs/Sandwich`، `Connector/Jungle`، `Underpass/Short`، `Bench/Van/Market`، `Ramp/Palace`) + بنچمارک نرخ `null <= 5%` روی `mirage_ot_reference` + تطابق `mirage.json`.
  4. **`1.1.2d` — `de_ancient`:** تکمیل کریدورهای انتقال (`Lane/Donut`، `Elbow/Alley`، `Cave/B Long`، `Main/Temple`) + تطابق کامل لاین‌آپ‌های `ancient.json` و مرکز زون‌ها داخل `1024x1024`.
  5. **`1.1.2e` — `de_overpass`:** تکمیل لبه‌ها و بازه‌های ارتفاعی `z` (`Fountain/Party/Playground`، `Toilets/Connector`، `Heaven/Graffiti/ABC`، `Water/Short`) + تطابق `overpass.json`.
  6. **`1.1.2f` — `de_train` (`z_threshold: -50`):** بازبینی سه‌بعدی با قفل `z_required: true` روی طبقات روی‌هم (`B Upper` vs `B Lower` و تونل‌ها/پاپ‌داگ/ایوی/الکتریک) + `0` نشت طبقه + تطابق `train.json`.
  7. **`1.1.2g` — `de_vertigo` (`z_threshold: 11700`):** بازبینی سه‌بعدی با قفل `z_required: true` روی هر دو طبقه (`A Ramp/Crane/Headshot`، `Mid/Elevator`، `Lower Mid/Stairs/B Main`) + `0` نشت طبقه + تطابق `vertigo.json` و قفل نهایی `smoke_contract_test.mjs` برای کل ۹ مپ.

### اقدام `1.1.3` — گارد بتن بین طبقات در `tactical_geometry.mjs` و دیوارهای انسداد `Anubis` و `Nuke`
- **فایل‌های هدف:** `demo-extractor/tactical_geometry.mjs`، `demo-extractor/data/map_tactics/de_anubis.json` و `demo-extractor/data/map_tactics/de_nuke.json`.
- **مشخصات فنی پیاده‌سازی:**
  1. **گارد صلب سقف/کف بین طبقات در `tactical_geometry.mjs`:** افزودن پشتیبانی اختیاری `height_band` / `z_range` روی `occlusion_walls` و اصلاح `isSegmentBlockedByWall` / `computeSameDeckDistance`: اگر دو نقطه در مپ چندطبقه روی دو طبقهٔ مختلف (`upper` vs `lower`) باشند و نزدیک شیب اتصال نباشند (`|dz| > SAME_DECK_MAX_DZ_U`)، سقف بتنی به‌عنوان مانع قطعی خط دید و یوتیلیتی حساب شود (`blocked = true`, `same_deck = false`).
  2. **تکمیل `occlusion_walls` در `de_anubis.json`:** افزایش از `۳` به `۱۲–۱۶` دیوار/ستون (`Mid/Connector`، `Canal/Bridge`، ستون‌های `A Site` و `B Site Pillar`، `B Main/Ruins`، `A Main/Alley`).
  3. **تکمیل `occlusion_walls` در `de_nuke.json`:** افزودن `۸–۱۰` دیوار برای طبقهٔ **`lower`** (که اکنون `۰` دیوار دارد: `B Site/Control Room`، `Control Room/Decon/Dark`، `Ramp Lower/B Site`، `Secret`، `Vents`) + تکمیل دیوارهای `upper` (`Garage`، `Mini/Main`، `Hell`، `Trophy/Radio`، `Hut`) و حصر صریح قوانین `nuke_door_break` در `de_nuke` و `coordinated_he_exec` در `de_anubis` (`map_key` اجباری).
- **معیار پذیرش (`DoD`):** عدم خط دید مصنوعی پشت دیوارهای اصلی `Anubis` و صفر نشت بین `A Site (upper)` و `B Site (lower)` یا پشت دیوارهای `B Site` در `Nuke`.

### اقدام `1.1.4` — هم‌ترازی `occlusion_walls` و جداسازی قوانین اختصاصی `۷` مپ باقی‌مانده
- **فایل‌های هدف:** ۷ فایل JSON در `demo-extractor/data/map_tactics/` (`de_dust2`, `de_inferno`, `de_mirage`, `de_ancient`, `de_overpass`, `de_train`, `de_vertigo`).
- **مشخصات فنی پیاده‌سازی:**
  1. بازبینی و تکمیل `occlusion_walls` و `height_band` در هر ۷ مپ (به‌خصوص `de_train` و `de_vertigo` به‌عنوان مپ‌های چندطبقه).
  2. اطمینان از فیلد `map_key` روی تمام `map_specific_rules` و جلوگیری از نشت قوانین ویژه یک مپ به مپ دیگر.
- **معیار پذیرش (`DoD`):** عبور تست جامع هندسهٔ ۹ مپ روی `tactical_geometry.mjs` بدون خطا یا warning.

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

### اقدام `1.2.2` — ریشه‌کنی کامل باگ `expire_as_detonate` در ثبت زمان انفجار یوتیلیتی (`node_pipeline.mjs`)
- **فایل هدف:** `demo-extractor/node_pipeline.mjs` (بخش ساخت `smokes`/`detonateRowsForRecovery` و تطبیق `realDetonateTick` حوالی خطوط `7693–7844`).
- **مشخصات فنی پیاده‌سازی:**
  1. برای اسموک‌ها (از جمله اسموک‌های با پرواز طولانی مثل `T Spawn -> Yard` در **Nuke** با زمان پرواز `4.5s–8.5s` در `NU7/NU11/NU24/NU26/NU28` یا پرتاب‌های بین‌سایتی در **Anubis**)، پنجرهٔ تطبیق `matchedDet` از `6.5s` به **`10.5s`** با تطبیق مکانی (`<= 120u`) به‌همراه `entity_id` / `thrower_steamid` گسترش یابد و منبع تطبیق منحصراً رویداد واقعی انفجار (`smokegrenade_detonate` / `inferno_startburn`) باشد و **هرگز** از `smokegrenade_expired` یا `trajEndTick > throw_tick + 10.5s` به‌عنوان `detonate_tick` استفاده نشود.
  2. افزودن گارد کیفیت در `node_pipeline.mjs` که ناهنجاری `(detonate_tick - throw_tick) > 12s` را رصد و مسدود کند.
- **معیار پذیرش (`DoD`):** روی هر دو فیکسچر `Nuke.prime` و `Anubis.prime` تعداد پرتاب‌های دچار `expire_as_detonate` دقیقاً **`۰`** شود (کاهش از `24/51` در Nuke و `29/77` در Anubis به `0`).

### اقدام `1.2.3` — افزودن `throw_snapshot` روی `utility_throws` و رفع تناقض `failed` با `Model C`
- **فایل هدف:** `demo-extractor/node_pipeline.mjs` (حوالی خطوط `10512–10898`).
- **مشخصات فنی پیاده‌سازی:**
  1. افزودن اسنپ‌شات سبک روی هر آیتم در `round.utility_throws`:
     - `throw_snapshot`: شیء کوچک `{ thrower_alive_teammates, enemy_alive_count, round_elapsed_sec, man_state, had_post_plant, nearest_enemy_at_detonate_m, los_blocked_by_wall, is_post_wipe_noise }`.
     - تعریف **`is_post_wipe_noise`**: اگر در لحظهٔ پرتاب یا کمتر از `1.5s` پس از آن، تیم پرتاب‌کننده فقط `<= 1` یار زنده داشته باشد در حالی که دشمن `>= 3` بازیکن زنده و سایت را تصاحب کرده یا راند عملاً تمام شده باشد (`detonate_tick > roundOfficialEndTick`)، `true` می‌شود.
  2. **حذف تناقض `failed` قدیمی با `Model C`:**
     - پس از اجرای `evaluateRoundUtilityEffectiveness` (`Model C`) در خط `10860`، فیلد legacy `ut.failed` و `ut.effective` باید همگام با `ut.utility_impact_tier` به‌روز شود (`wasted_failed -> failed=true`, `direct_impact/tactical_denial -> failed=false`, `neutral_insufficient -> failed=null, effective=null`) همراه با بازشماری `failedThrowsByP`.

### اقدام `1.2.4` — ترازسازی `unused_utility_on_death` در سطح هر مرگ و خلاصهٔ تیمی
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
  5. **اولویت ۴ — `advantage_thrown`:** تیم بازنده در راند به برتری واضح عددی (`5v3` یا `5v4` پایدار پس از کیل اول یا برتری `2+` نفر در میانهٔ راند بدون کمبود شدید اقتصاد) رسیده اما آن را باخته است (مثل راند ۳ Anubis یا راندهای ازدست‌رفتهٔ Nuke).
  6. **اولویت ۵ — `fast_collapse`:** تیم بازنده `>= 3` بازیکن را در یک پنجرهٔ `<= 5.0` ثانیه در یک منطقهٔ نزدیک (`same_deck` در Nuke) یا بدون هیچ ترید متقابلی از دست داده است (جلوگیری از برچسب اشتباه `utility_gap` روی اسپری‌داون چندنفره مثل راند ۱۶ Anubis و فروپاشی‌های ساید T/CT در باخت `۲–۱۳` Nuke).
  7. **اولویت ۶ — `retake_success` / `retake_denied`:** بمب پلنت شده؛ اگر CT دیفیوز موفق کرده `retake_success`، اگر T از سایت دفاع کرده/بمب منفجر شده یا برتری واضح پس‌ازپلنت داشته `retake_denied`.
  8. **اولویت ۷ — `site_execute_success`:** بمب در سایت پلنت شده و راند T با گرفتن کنترل سریع با حداقل یک اسموک/فلش تیمی و تلفات محدود برده شده است.
  9. **اولویت ۸ — `utility_gap`:** فقط وقتی هیچ‌یک از علل صریح بالا رخ نداده و اختلاف یوتیلیتی واقعی معنادار است: برنده `utility_damage >= 55` (حداقل `35+` اختلاف با بازنده) یا `>= 2` فلش‌اسیست/کورشدن مؤثر `>= 1.5s` داشته **و** اختلاف امتیاز مؤثر `Model C` معنی‌دار باشد. (هرگز صرف `0` دمیج + ۲ `tactical_denial` غیرمرتبط یا ۲ `wasted` بازنده نباید `utility_gap` بزند).
  10. **اولویت ۹ — `opening_advantage` vs `untraded_isolation`:** اگر برنده کیل اول معتبر را گرفته و راند را بسته (`opening_advantage`)؛ و اگر بازنده مرگ‌های بی‌تِرید زیاد داشته (`loserUntraded >= 3` و بیش از `60%` مرگ‌های معتبر بازنده بی‌تِرید بوده و TK نبوده) ← `untraded_isolation`.
- **معیار پذیرش (`DoD`):** بازاجرا روی **`Anubis.prime`** و **`Nuke.prime`**؛ عدم ثبت `utility_gap` روی راندهای اکو یا اسپری‌داون سریع (`R15/R16` Anubis و راندهای مشابه Nuke)، عدم ثبت `untraded_isolation` روی برد تیم خودی به‌خاطر TK (`R9` Anubis)، و پوشش دقیق باخت‌های برتری عددی و فروپاشی سریع در هر دو مپ.
