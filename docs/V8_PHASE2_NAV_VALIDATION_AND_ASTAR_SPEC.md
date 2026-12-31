# مشخصات فنی فاز ۲ (`v8.0`): لایهٔ درک فضایی `Nav-Grid`، اسنپ هوشمند و مسیرسازی `A*`

> **سند بالادستی:** [`/STATUS.md`](../STATUS.md) (`فاز ۲` · گام‌های `۲.۱` تا `۲.۲` · اقدامات `2.1.1` تا `2.2.3` — جمع **`۷`** اقدام اتمی)  
> **قانون ثبت پیشرفت (`Test-Before-Log`):** هیچ اقدامی در `/STATUS.md` (نه تیک `[x]` و نه ردیف لاگ) **نباید پیش از پیاده‌سازی کامل و عبور واقعی تست‌های همان اقدام** ثبت شود.  
> **پیش‌نیاز:** تکمیل فاز ۱ (`scene-grounding.js`, `callout-catalog.js`) + دارایی‌های آمادهٔ `v7.1` (`demo-extractor/data/nav_grids/*.json` برای هر ۹ مپ و `demo-extractor/tactical_nav.mjs`).  
> **هدف این سند:** تبدیل `nav_grids` از یک قابلیت فقط-پایپ‌لاینی به **سپر فضایی و موتور رسم واقعی مربی هوشمند** — به‌طوری که هیچ فلشی از داخل دیوار رد نشود، هیچ اسموک یا مهره‌ای بیرون از نقشه/در خلأ قرار نگیرد، و هیچ نارنجکی که در موجودی واقعی بازیکن نبوده بی‌صدا تجویز نشود.

---

## ۱. تشخیص مبنا

1. **جدایی کامل `v7.1` از سرور و تخته تاکتیک:** جست‌وجوی کل مخزن در ممیزی مبنا نشان داد هیچ فایلی در `server/` یا `public/js/` از `tactical_nav.mjs` یا `data/nav_grids/*.json` (`55,618 B` برای کل ۹ مپ) استفاده نمی‌کند.
2. **عبور خط مستقیم از دیوار و حاشیهٔ سیاه:** در وضعیت فعلی، یک حرکت پیشنهادی از `(x1, y1)` به `(x2, y2)` به شکل یک خط راست خام رسم می‌شود؛ در مپ‌های پرپیچ‌وخم مثل `Inferno`، `Nuke` یا `Anubis` این خط عملاً از وسط دیوارها و فضای سیاه بیرون از مپ می‌گذرد.
3. **نبود گارد واقعیت دارایی و زمان:** مربی می‌تواند از بازیکنی که `0` اسموک در جیب دارد بخواهد Mid را اسموک کند، یا حرکت `40` متری را در بازهٔ `3` ثانیه نمایش دهد، یا روی `Nuke` از سقف بتنی بین `A Site` و `B Site` شلیک/پرتاب بکشد.

---

## ۲. جزئیات اجرایی گام ۲.۱ — اتصال `tactical_nav.mjs` و موتور اعتبارسنجی هندسی

### اقدام `2.1.1` — افزودن توابع سبک `isRadarPointWalkable` و `snapRadarPointToWalkable` در `tactical_nav.mjs`
- **فایل هدف:** `demo-extractor/tactical_nav.mjs` (بدون تغییر فرمت `data/nav_grids/*.json` و بدون شکستن `computeWalkablePath` یا `isTradePathFeasible`).
- **مشخصات فنی پیاده‌سازی:**
  1. `isRadarPointWalkable(mapName, radarPt, { level = 'upper' } = {})`:
     - بررسی می‌کند `mapName` دارای `nav_grid` بارگذاری‌شده باشد (در غیر این صورت `{ available: false, walkable: null }`).
     - مختصات `(x, y) ∈ [0..1024]` را به سلول `(gx, gy)` در گرید `256×256` نگاشت و مقدار بایت لایهٔ `level` (`upper` یا `lower`) را برمی‌گرداند.
  2. `snapRadarPointToWalkable(mapName, radarPt, { level = 'upper', maxRadiusPx = 48 } = {})`:
     - اگر نقطه همین حالا قابل‌حرکت بود → `{ ok: true, snapped: false, x, y, level, distPx: 0 }`.
     - در غیر این صورت جست‌وجوی مارپیچ/دایره‌ای بر اساس فاصلهٔ اقلیدسی تا شعاع `maxRadiusPx` روی همان `level`:
       - اگر سلول قابل‌حرکت پیدا شد → بازگشت مرکز پیکسلی آن سلول با `{ ok: true, snapped: true, originalX, originalY, x, y, level, distPx }`.
       - اگر خارج از فضای قابل‌بازی بود (مثل حاشیهٔ سیاه دور نقشه!) → `{ ok: false, reason: 'OUT_OF_WALKABLE_AREA', distPx: null }`.
  3. توجه به پورتال‌های عمودی: برای نقاط بسیار نزدیک به پورتال/رمپ، سطح `level` حفظ می‌شود مگر اینکه تغییر طبقه صریحاً درخواست شده باشد.
- **معیار پذیرش (`DoD`):** هر ۹ مپ CS2 از این دو تابع پشتیبانی می‌کنند؛ زمان اجرا زیر **`0.5 ms`** در هر فراخوانی، و هیچ خطایی در صورت نبود فایل/داده رخ نمی‌دهد (`null`-safe).

### اقدام `2.1.2` — هستهٔ `spatial-validator.js`: اعتبارسنجی `[0..1024]` و اسنپ `token`/`move_player`
- **فایل جدید:** `server/services/ai-tools/spatial-validator.js`.
- **مسئولیت‌ها و قوانین اعتبارسنجی:**
  1. **اعتبارسنجی مختصات پایه:** بازهٔ دقیق `[0..1024]`، غیر-`NaN`، غیر-`Infinity`. خطا: `OUT_OF_MAP_BOUNDS`.
  2. **اعتبارسنجی `token` / `move_player` (مبدأ و مقصد):**
     - فراخوانی `snapRadarPointToWalkable(mapSlug, pt, { level, maxRadiusPx: 52 })`.
     - اگر `ok === false` → رد المان با کد `OFF_MAP_VOID`.
     - اگر `snapped === true` → ثبت رکورد داخل `grounding_report.snappedItems[]` همراه `distPx` (تا UI بتواند شفاف بگوید نقطه اسنپ شده است).
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** سه حالت (نقطهٔ سالم، نقطهٔ کنار دیوار، نقطهٔ در حاشیهٔ سیاه بیرون از مپ) دقیقاً به ترتیب پذیرفته، اسنپ‌شده همراه `distPx` و با `OFF_MAP_VOID` رد شوند؛ **`npm run build`** + آزمون واحد مستقیم عبور کند.

### اقدام `2.1.3` — اعتبارسنجی `utility_vector` (`cross-deck`) و محدودسازی `sightline_cone` در `spatial-validator.js`
- **فایل هدف:** `server/services/ai-tools/spatial-validator.js`.
- **مسئولیت‌ها و قوانین اعتبارسنجی:**
  1. **اعتبارسنجی `utility_vector` (مبدأ پرتاب → محل فرود):**
     - مبدأ (`origin`) باید روی فضای قابل‌حرکت (یا حداکثر اسنپ `<= 52px`) باشد.
     - محل فرود (`landing`): برای `smoke` و `molotov` روی فضای قابل‌حرکت (`maxRadiusPx: 64` برای جبران برخوردهای لبه/جعبه)، برای `flash` مجاز روی فضای قابل‌حرکت یا تا `80px` حاشیه (پاپ‌فلش روی دیوار/بالای سر). اگر بیش از سقف دورتر بود → رد با `UTILITY_OUT_OF_MAP`.
     - **گارد طبقهٔ مپ چندطبقه (`Nuke/Train/Vertigo`):** اگر مبدأ و مقصد در دو طبقهٔ مختلف باشند و هیچ پورتال/رمپ مجازی نزدیک نباشد → هشدار `CROSS_DECK_UTILITY_REVIEW`.
  2. **گارد تغییر زاویه و خط دید (`sightline_cone`):**
     - طول مخروط `length_px` در بازهٔ `[30..360]`.
     - در صورت وجود `occlusion_walls` در `tactical_geometry.mjs`، اگر خط مرکزی مخروط بلافاصله (`< 24px`) به دیوار ضخیم برخورد کند، هشدار `SIGHTLINE_BLOCKED_BY_WALL` ثبت و طول رندر به نقطهٔ برخورد محدود (`clip`) می‌شود.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** اسموک بیرون از نقشه با `UTILITY_OUT_OF_MAP` رد شود، پرتاب دوطبقه هشدار `CROSS_DECK_UTILITY_REVIEW` بگیرد و مخروط دید پشت دیوار `occlusion_walls` دقیقاً clip شود؛ **`npm run build`** + آزمون واحد عبور کند.

### اقدام `2.1.4` — تبدیل حرکت‌های پیشنهادی به مسیر واقعی `A*` با هموارسازی نقاط
- **فایل هدف:** `server/services/ai-tools/spatial-validator.js` (با استفاده از `computeWalkablePath` در `demo-extractor/tactical_nav.mjs`).
- **مشخصات فنی پیاده‌سازی:**
  1. برای هر حرکت `move_player` از نقطهٔ `A` به `B`:
     - فراخوانی `computeWalkablePath(mapSlug, A, B, { levelA, levelB, maxExpansions: 16000 })`.
     - اگر مسیر معتبر پیدا شد (`reachable === true`) و تعداد نقاط `>= 2` بود:
       - هموارسازی نقاط با الگوریتم ساده و قطعی **Ramer-Douglas-Peucker** (`epsilon = 6px`) و سقف **`24` نقطه** برای هر فلش (تا حجم JSON بسیار سبک بماند و منحنی طبیعی کنار دیوارها شکل بگیرد).
       - محاسبه و ثبت `path_m` (متراژ واقعی) و `est_travel_sec = path_m / (225 / 39.3701)` (زمان دویدن واقعی).
     - اگر مسیر غیرممکن بود (`reachable === false` — مثلاً گیر افتادن پشت سقف بتنی بدون راه پله) → خطای `UNREACHABLE_PATH` تا مدل یا آن را اصلاح کند یا با هشدار صریح رد شود.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** در تست روی `de_inferno` (مثلاً `Banana -> CT` یا `Apartments -> A Site`) و `de_nuke` (`Ramp Upper -> B Site`) مسیر `A*` بدون عبور از دیوار، حداکثر در `24` نقطه و زیر `15 ms` تولید شود.

---

## ۳. جزئیات اجرایی گام ۲.۲ — گیت صداقت دارایی و محدودیت‌های فیزیکی (`Feasibility Guards`)

### اقدام `2.2.1` — گارد موجودی واقعی یوتیلیتی (`Inventory Feasibility Guard`)
- **فایل هدف:** `server/services/ai-tools/spatial-validator.js`.
- **مشخصات فنی پیاده‌سازی:**
  - وقتی `groundedBefore.focusInventory` در دسترس و `source === 'snapshot' | 'kill_snapshot'` است:
    - شمارش مجموع نارنجک‌های پیشنهادیِ همان نوع (`smoke`, `flash`, `molotov`, `he`) برای بازیکن تمرکز در لایهٔ `After`.
    - اگر مقدار پیشنهادی > موجودی واقعی بازیکن در آن لحظه باشد:
      - **حالت پیش‌فرض (`strict_current_moment`):** رد اقدام با کد `UTILITY_NOT_IN_INVENTORY` (و ارسال بازخورد واضح به مدل در حلقهٔ خوداصلاحی تا یا اصلاح جایگیری/زاویه بدهد یا به جای اسموک نداشتن، روی استفاده از دارایی واقعی تمرکز کند!).
      - **استثنای کنترل‌شده:** اگر مدل صریحاً `mode: 'next_round_template'` علامت زده باشد (پیشنهاد تاکتیک برای راند بعدی با خرید کامل)، المان پذیرفته می‌شود ولی با برچسب واضح `inventory_check: 'template_requires_buy'` در UI نشان داده می‌شود.
  - اگر `focusInventory === null` (دادهٔ موجودی در دمو نبود): المان رد نمی‌شود ولی `inventory_check: 'unverified'` قید می‌شود تا UI صداقت آماری را حفظ کند.
- **معیار پذیرش (`DoD`):** اگر بازیکن در فریم واقعی `0` اسموک دارد، مربی نمی‌تواند بی‌صدا یک اسموک در `After` آن لحظه تحمیل کند.

### اقدام `2.2.2` — گارد زمان حرکت و قفل فاصلهٔ پرتاب/پیشنهاد
- **فایل هدف:** `server/services/ai-tools/spatial-validator.js`.
- **مشخصات فنی پیاده‌سازی:**
  1. سقف فاصلهٔ منطقی حرکت در یک صحنهٔ اصلاحی کوتاه (`phase_1..phase_3`): اگر `est_travel_sec > 18s` (مثلاً دویدن از سر تا ته مپ به عنوان اصلاح یک دوئل `2` ثانیه‌ای)، هشدار `LONG_ROTATION_DURATION` ثبت شود.
  2. برای `utility_vector`: بررسی فاصلهٔ اقلیدسی `origin → landing` (`> 680px` روی نقشه هشدار `IMPLAUSIBLE_THROW_DISTANCE` می‌دهد — مگر در مپ‌های باز مثل `Dust2`/`Mirage`/`Nuke` برای `smoke` با `jumpthrow` تا `760px`).
  3. بررسی `side`: جلوگیری از ایجاد `throw` برای بازیکن مرده (`hp === 0` در `Before`).
- **معیار پذیرش (`DoD`):** هشدارها به شکل ساختاریافته و بدون کرش در `grounding_report.warnings[]` برمی‌گردند.

### اقدام `2.2.3` — تست قراردادی `demo-extractor/tests/v8_spatial_validator_test.mjs`
- **فایل جدید:** `demo-extractor/tests/v8_spatial_validator_test.mjs`.
- **موارد آزمون حداقل (۹ تست):**
  1. `isRadarPointWalkable` و `snapRadarPointToWalkable` روی تمام ۹ مپ CS2.
  2. رد مختصات در خلأ بیرون از نقشه (`OFF_MAP_VOID`).
  3. اسنپ نقطهٔ کنار دیوار همراه گزارش `distPx`.
  4. هموارسازی مسیر `A*` (`<= 24` نقطه) و عبور نکردن از دیوار در `de_mirage` و `de_inferno`.
  5. تغییر طبقهٔ ایمن از پورتال `Ramp` در `de_nuke` و رد مسیر غیرممکن از وسط سقف بتنی.
  6. محدودسازی طول `sightline_cone` در برخورد با `occlusion_walls`.
  7. رد `UTILITY_NOT_IN_INVENTORY` وقتی بازیکن `0` اسموک دارد.
  8. پذیرش `template_requires_buy` با برچسب شفاف.
  9. `inventory_check: 'unverified'` در نبود دادهٔ موجودی (`null`-safe).
