> 📦 **سند تاریخی / بایگانی‌شده (Archived — v8.0):** این فایل مشخصات پیاده‌سازی‌شده و تکمیل‌شدهٔ نقشهٔ راه `MatchMind CS2 v8.0` (`۴۷ / ۴۷ ✅ — ۱۰۰٪`) است. آرشیو ردیاب `v8.0` در [`STATUS_V8.md`](./STATUS_V8.md) و وضعیت فعال پروژه در [`/STATUS.md`](../../STATUS.md) قرار دارد.

# مشخصات فنی فاز ۱ (`v8.0`): بنیاد دادهٔ صحنه، موجودی یوتیلیتی و تبدیل مختصات سمت سرور

> **سند بالادستی:** [`/STATUS.md`](../../STATUS.md) (`فاز ۱` · گام‌های `۱.۱` تا `۱.۳` · اقدامات `1.1.1` تا `1.3.3` — جمع **`۱۱`** اقدام اتمی)  
> **قانون ثبت پیشرفت (`Test-Before-Log`):** هیچ اقدامی در `/STATUS.md` (نه تیک `[x]` و نه ردیف لاگ) **نباید پیش از پیاده‌سازی کامل و عبور واقعی تست‌های همان اقدام** ثبت شود.  
> **هدف این سند:** حذف کامل «کوری فضایی»، تناقض مقیاس مختصات (`world` در برابر `radar [0..1024]`)، نبود موجودی نارنجک/بمب در لحظهٔ صحنه، و باگ هاردکد `level: 'upper'` / کلمپ بی‌صدای `clampCoord` — به‌طوری که پیش از هرگونه فراخوانی مدل زبانی، یک تصویر دقیق، `null`-safe و قطعی از واقعیت صحنه در دسترس باشد.

---

## ۱. تشخیص مبنا (شکاف‌های اثبات‌شده در کد فعلی)

1. **مسمومیت مقیاس مختصات در `read_match_deep` (`server/services/demo-insights/queries.js:743–744, 777–805`):**
   - `view='snapshots'` مختصات دنیای واقعی CS2 (`x * quant, y * quant, z * quant` در بازهٔ تقریبی `[-3000..+3000]`) را برمی‌گرداند و `view='utility_throws'` نیز `start_position` و `end_position` خام برمی‌گرداند.
   - هیچ فیلد تبدیل‌شدهٔ راداری (`radar_x, radar_y ∈ [0..1024]`) یا `level` (`upper`/`lower`) یا `callout` در خروجی وجود ندارد.
2. **نبود موجودی نارنجک و دارایی بازیکن در لحظهٔ صحنه:**
   - `queries.js:788–804` (`snapshots`) فیلدهای `inventory` (`smoke/flash/molotov/he`), `has_defuser` و `is_bomb_carrier` را برنمی‌گرداند.
   - `CoachSceneContext` (`public/js/core/coach-scene-context.js`) فقط شناسه‌های اسکالر دارد (`matchId, roundNumber, tick, sec, mistakeCode, callout, nearbyEvents`).
   - `TACTICAL_FACT_SHEET` (`demo-extractor/tactical_fact_sheet.mjs:329–407, 796–899`) هیچ مختصات یا موجودی نارنجک در دسترس را به پرامپت منتقل نمی‌کند.
3. **باگ هاردکد `level: 'upper'` و کلمپ خاموش لبه در `public/js/components/strat-board.js`:**
   - خطوط `612, 623, 635, 646, 672, 682, 725`: تابع `convertCoachStratDiagramToBoardDoc` تمام المان‌ها و سند خروجی را روی `level: 'upper'` قفل می‌کند (خرابی کامل روی `de_nuke` / `de_train` / `de_vertigo` طبقهٔ پایین).
   - خطوط `335–339`: تابع `clampCoord` اعداد خارج از بازه (مثل مختصات منفی دنیای CS2) را بی‌صدا به `[8, 1016]` می‌چسباند و فلش/اسموک را روی حاشیهٔ سیاه بیرون از نقشه می‌اندازد.

---

## ۲. جزئیات اجرایی گام ۱.۱ — تبدیل مختصات و موجودی یوتیلیتی در `queries.js` و `CoachSceneContext`

### اقدام `1.1.1` — تبدیل `world → radar [0..1024]` و `inventory` (`null`-safe) در `view === 'snapshots'`
- **فایل هدف:** `server/services/demo-insights/queries.js` (بخش `view === 'snapshots'` خطوط `777–811`).
- **مشخصات فنی پیاده‌سازی:**
  1. استفاده از توابع `worldToRadarPoint` و `resolveAreaCalloutDetailed` در `demo-extractor/map_callouts.mjs` و `resolveDeckLevel` در `demo-extractor/tactical_geometry.mjs`.
  2. افزودن `radar_x`, `radar_y` (`0..1024`, دقت ۱ رقم اعشار یا `null` در صورت خارج‌بودن یا فقدان مختصات)، `level` (`'upper' | 'lower' | null` — الزامی برای `de_nuke`, `de_train`, `de_vertigo`) و `callout`.
  3. افزودن فیلد `inventory` به شکل `null`-safe:
     ```json
     {
       "has_smoke": true,
       "has_flash": 2,
       "has_molotov": false,
       "has_he": true,
       "has_defuser": true,
       "is_bomb_carrier": false,
       "grenade_count": 4,
       "source": "snapshot"
     }
     ```
     اگر دمو دادهٔ موجودی در فریم نداشته باشد، کل شیء `inventory: null` برمی‌گردد (هرگز با `false` یا `0` پر نمی‌شود). در صورت وجود `death_inventory` روی رویداد `kill` همان راند (`v7.0`) در فاصلهٔ زمانی `<= 0.5s`، با `source: "kill_snapshot"` درج می‌شود.
  4. افزودن `coordinate_space: 'radar_1024'` و برچسب‌گذاری صریح مختصات خام (`world_x`, `world_y`, `world_z`) تا مدل هرگز `world` و `radar` را اشتباه نگیرد.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** در خروجی `snapshots` فیکسچرهای مرجع `Anubis`/`Nuke`، مختصات `radar_x/y ∈ [0..1024]`، `level` صحیح و `inventory` کاملاً `null`-safe است و هیچ عدد خام `[-3000..+3000]` بدون پیشوند `world_` برنمی‌گردد؛ **`npm run build`** + اسکریپت/تست بررسی `queries.js` سبز شوند.

### اقدام `1.1.2` — تبدیل `start_radar`/`end_radar`، کال‌اوت و `utility_impact_tier` در `view === 'utility_throws'`
- **فایل هدف:** `server/services/demo-insights/queries.js` (بخش `view === 'utility_throws'` خطوط `727–752`).
- **مشخصات فنی پیاده‌سازی:**
  1. افزودن `start_radar: { x, y, level } | null` و `end_radar: { x, y, level } | null` با همان توابع `worldToRadarPoint` و `resolveDeckLevel`.
  2. افزودن `throw_callout`، `detonate_callout`، `thrower_side` (`'T' | 'CT' | null`) و `utility_impact_tier` (`Model C v2`).
  3. حفظ برچسب صریح روی مختصات خام (`world_start_*` / `world_end_*`) در صورت نگه‌داشتن آن‌ها.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** تمام نقاط پرتاب و فرود معتبر در بازهٔ `[0..1024]` و مقادیر نامعتبر صریحاً `null` باشند؛ **`npm run build`** + بررسی مستقیم خروجی `utility_throws` روی فیکسچر مرجع عبور کند.

### اقدام `1.1.3` — افزودن `sceneSnapshot` فشرده به کلاینت `CoachSceneContext`
- **فایل هدف:** `public/js/core/coach-scene-context.js`.
- **مشخصات فنی پیاده‌سازی:**
  1. افزودن فیلد اختیاری `sceneSnapshot` (حداکثر ~`3KB` فشرده):
     - `hasRealSnapshot: boolean`
     - `mapSlug`, `level` (`'upper' | 'lower'`), `roundNumber`, `tick`, `sec`
     - `focusPlayer`: `{ playerId, side, radarX, radarY, yawDeg, hp, activeWeapon, callout, inventory: { ... } | null } | null`
     - `players[]` (حداکثر ۱۰ بازیکن زنده): `{ slotLabel, playerId?, side, radarX, radarY, level, yawDeg, hp, isBombCarrier, activeWeapon, callout }`
     - `bomb`: `{ state: 'carried' | 'dropped' | 'planted', radarX, radarY, level, callout } | null`
     - `activeUtility[]` (حداکثر ۱۲ اسموک/مولوتف فعال): `{ kind, radarX, radarY, level, radiusPx }`
  2. سازگاری عقب‌رو کامل: وقتی کاربر از ریپلی وارد چت نشده باشد، `sceneSnapshot: null` باقی می‌ماند.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** سینتکس بدون خطا (`npm run build`)، سقف اندازه و رفتار `null` در نبود ریپلی تأیید شود.

### اقدام `1.1.4` — افزودن sanitizer امن و ضدنشت `sceneSnapshot` در `chat-context.js`
- **فایل هدف:** `server/services/ai-context/chat-context.js`.
- **مشخصات فنی پیاده‌سازی:**
  1. اعتبارسنجی سخت بازه‌های عددی (`radarX/Y ∈ [0..1024]`، `hp ∈ [0..100]`، `yawDeg ∈ [-360..360]`) و رد `NaN`/`Infinity`.
  2. حذف هر کلید ناشناخته / prototype ممنوع (`__proto__`, `constructor`, `prototype`) و پالایش نام‌های کلاب ۵v۵ در حالت `solo_pro`.
  3. پذیرش امن `sceneSnapshot: null` بدون تغییر در جریان پیام‌های فعلی.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** تست مستقیم sanitizer با ورودی معتبر، مختصات خارج از بازه، `NaN` و اسم کلاب در `solo_pro` سبز شود.

### اقدام `1.1.5` — تزریق `scene_grounding_summary` به `TACTICAL_FACT_SHEET` و `chat-context.js`
- **فایل‌های هدف:** `demo-extractor/tactical_fact_sheet.mjs`، `server/services/ai-context/chat-context.js`.
- **مشخصات فنی پیاده‌سازی:**
  1. افزودن بلاک فشردهٔ `scene_grounding_summary` (حداکثر `400` کاراکتر در `formatTacticalFactSheetForPrompt`) شامل:
     - `has_real_snapshot`: `true | false`
     - `level`: `'upper' | 'lower' | null`
     - `focus_callout`, `focus_side`
     - `focus_utility_on_hand`: رشتهٔ کوتاه مثل `smoke=1,flash=2,molo=0,he=1` یا `unavailable`
     - `alive_counts`: `CT=3,T=4` یا `unavailable`
     - `bomb_state`: `carried | dropped | planted | unavailable`
     - `allowed_visual_mode`: `'full_before_after' | 'callout_only' | 'text_only'`
  2. قانون قطعی `allowed_visual_mode`:
     - اگر `has_real_snapshot === true` → `'full_before_after'`.
     - اگر اسنپ‌شات نیست ولی نقشه معلوم و `map_callouts` فعال است → `'callout_only'`.
     - اگر نقشه نامعتبر یا داده ناکافی است → `'text_only'` (مدل نباید تصویر بسازد).
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** عبور `tactical_fact_sheet` از محدودیت کاراکتر (`<= DEFAULT_MAX_PROMPT_CHARS + 450`) و عدم جایگزینی `unavailable` با `0` با آزمون اجرایی تأیید شود.

---

## ۳. جزئیات اجرایی گام ۱.۲ — سرویس مشترک `Scene Grounding` و کاتالوگ `Callout Anchors`

### اقدام `1.2.1` — ساخت ماژول خالص `server/services/ai-tools/scene-grounding.js`
- **فایل جدید:** `server/services/ai-tools/scene-grounding.js` (استفادهٔ مشترک بین `ai.routes.js` و `strat-compiler.js` فاز ۳).
- **ورودی/خروجی:**
  - `buildGroundedBeforeScene({ mapSlug, deepDoc, overviewDoc, coachSceneContext, anchor })`
  - اولویت منابع داده برای `Before`:
    1. فریم دقیق `coachSceneContext.sceneSnapshot` (اگر `matchId/roundNumber/tick` با `anchor` تطابق دارد).
    2. نزدیک‌ترین فریم از `deepDoc.rounds[r].snapshots_by_player` (اگر در `deepDoc` موجود است).
    3. fallback سبک از روی رویدادهای `kill` / `utility_throws` همان راند (شامل `victim_utility_items`, `support_teammate_ids`, مختصات رویداد) با برچسب `grounding_fidelity: 'event_partial'`.
    4. در نبود تمام موارد بالا: بازگرداندن `{ available: false, layers: { actual: [], utility: [], sightlines: [] }, level: null, focusInventory: null, grounding_fidelity: 'none' }`.
  - **تضمین مهم:** اگر بازیکن `focusPlayerId` در `side === 'T'` است، همهٔ Tها `side: 'T'` (`T1..T5`) و همهٔ CTها `side: 'CT'` (`CT1..CT5`) با برچسب صحیح می‌گیرند — **هیچ‌گاه حریف با رنگ/مهرهٔ خودی اشتباه نمی‌شود.**
- **معیار پذیرش (`DoD`):** روی فیکسچرهای `mirage_ot_reference` و `v4_mechanics_replay_reference` (و دادهٔ ساختگی `de_nuke` دوطبقه)، خروجی `actual` دارای مختصات رادار دقیق `[0..1024]`، `yaw_deg`، `level`، `bomb` و `focusInventory` است.

### اقدام `1.2.2` — ساخت کاتالوگ فشردهٔ `server/services/ai-tools/callout-catalog.js`
- **فایل جدید:** `server/services/ai-tools/callout-catalog.js` (بر پایهٔ `MAP_CALLOUT_ZONES` در `demo-extractor/map_callouts.mjs`).
- **مشخصات فنی پیاده‌سازی:**
  1. پیش‌محاسبهٔ مرکز رادار `[centerX, centerY]` و `level` (`upper`/`lower`) و نام نرمال‌شده (به همراه نام‌های مستعار رایج مثل `A Ramp` / `Ramp`، `B Apps` / `Apartments`، `Window` / `Mid Window`) برای تمام **`171`** زون ۹ مپ CS2.
  2. ارائهٔ توابع:
     - `resolveCalloutAnchor(mapSlug, calloutQuery, preferredLevel = null)` → `{ name, radarX, radarY, level, matchType: 'exact' | 'alias' | 'fuzzy' } | null`
     - `listMapCalloutsForPrompt(mapSlug, level = null)` → خروجی متنی بسیار فشرده (حداکثر ~`450` کاراکتر، فقط نام کال‌اوت‌ها و طبقه — بدون ارسال جدول مختصات بزرگ به پرامپت!).
     - `resolveAngleDegBetweenPoints(fromPt, toPt)` → محاسبهٔ دقیق `angle_deg` (`[-180..180]`) برای مخروط دید (`sightline_cone`).
- **معیار پذیرش (`DoD`):** تمام **`9`** مپ Active Duty پوشش داده می‌شوند؛ در `de_nuke`, `de_train`, `de_vertigo` اگر `preferredLevel` داده شود، هم‌نام‌های دو طبقه بدون نشت از هم تفکیک می‌شوند.

### اقدام `1.2.3` — تست قراردادی `demo-extractor/tests/v8_scene_grounding_test.mjs`
- **فایل جدید:** `demo-extractor/tests/v8_scene_grounding_test.mjs`.
- **موارد آزمون حداقل (۸ تست):**
  1. تبدیل `world → radar` روی نقاط مرجع چند مپ و تضمین بازهٔ `[0..1024]`.
  2. نبود مختصات `world` بدون برچسب در خروجی `queries.js`.
  3. `null`-safety فیلد `inventory` وقتی دادهٔ نارنجک در دمو وجود ندارد.
  4. تفکیک کامل `upper`/`lower` در `de_nuke`, `de_train`, `de_vertigo`.
  5. تفکیک دقیق `side: 'T'` و `side: 'CT'` در `buildGroundedBeforeScene`.
  6. عملکرد `resolveCalloutAnchor` روی نام‌های دقیق و aliasها در هر ۹ مپ.
  7. بازگشت `allowed_visual_mode: 'text_only'` در نبود نقشه/داده.
  8. ضدنشت نام‌های کلاب ۵v۵ در sanitizer `sceneSnapshot`.

---

## ۴. جزئیات اجرایی گام ۱.۳ — رفع باگ `level: 'upper'` و `clampCoord` خاموش در `strat-board.js`

### اقدام `1.3.1` — پشتیبانی کامل از `level` (`upper`/`lower`) در تبدیل پیش‌نویس مربی
- **فایل هدف:** `public/js/components/strat-board.js` (توابع `convertStratElementsToItems` خطوط `559–689` و `convertCoachStratDiagramToBoardDoc` خطوط `696–733`).
- **مشخصات فنی پیاده‌سازی:**
  1. حذف همهٔ `level: 'upper'` های هاردکدشده در خطوط `612, 623, 635, 646, 672, 682, 725`.
  2. تعیین `docLevel` با اولویت: `opts.level` ← `src.level` ← `src.sourceContext?.level` ← طبقهٔ اکثریت المان‌ها ← `'upper'` (برای مپ‌های تک‌طبقه همیشه `'upper'`).
  3. تعیین `elLevel` برای هر المان به‌صورت مستقل (تا در `Nuke/Train/Vertigo` حتی سناریوی دوقطبی یا جابه‌جایی از `upper` به `lower` هم درست رندر شود).
  4. رفع باگ نسبت‌دادن اشتباه ساید بازیکن در خطوط `661–662`: اگر `el.side` صریحاً `'CT'` یا `'T'` بود، اولویت مطلق با `el.side` باشد (نه حدس از روی شروع رشتهٔ `label`!).
- **معیار پذیرش (`DoD`):** تبدیل یک طرح `de_nuke` طبقهٔ پایین با مهره‌های هم‌زمان CT و T، دقیقاً `level: 'lower'` و `side` صحیح هر مهره را حفظ کند.

### اقدام `1.3.2` — حذف کلمپ بی‌صدای `clampCoord` برای مختصات خارج از نقشه در `strat-board.js`
- **فایل هدف:** `public/js/components/strat-board.js` (`convertStratElementsToItems` و `convertCoachStratDiagramToBoardDoc`).
- **مشخصات فنی پیاده‌سازی:**
  1. `clampCoord` همچنان برای تعامل درگ‌کردن دستی کاربر روی بوم باقی بماند (با حفظ رفتار فعلی ویرایشگر).
  2. برای **دادهٔ ورودی هوش مصنوعی** (`convertStratElementsToItems`): مختصات خارج از `[0..1024]` (یا `NaN`/`Infinity`) به‌هیچ‌وجه روی `[8, 1016]` کلمپ نمی‌شوند؛ آن المان رد (`dropped`) و با کد خطای `OUT_OF_MAP_BOUNDS` در `grounding_report.rejected[]` ثبت می‌شود.
  3. برای `arrow` و `utility_vector`: هم مبدأ و هم مقصد اعتبارسنجی می‌شوند.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** ارسال `x: -1240, y: 450` در تست شبیه‌ساز خطای LLM، باعث چسبیدن فلش روی لبهٔ `x = 8` نمی‌شود و با `OUT_OF_MAP_BOUNDS` رد می‌شود؛ **`npm run build`** + آزمون واحد عبور کند.

### اقدام `1.3.3` — افزودن گارد عددی سخت `[0..1024]` در اعتبارسنج `registry.js`
- **فایل هدف:** `server/services/ai-tools/registry.js` (بخش اعتبارسنجی مختصات `draw_strat_diagram`).
- **مشخصات فنی پیاده‌سازی:**
  1. رد صریح هر مختصات غیرمتناهی (`NaN`/`Infinity`) یا خارج از بازهٔ `[0..1024]` با پیام خطای `OUT_OF_MAP_BOUNDS` به‌جای کلمپ مخفی سمت سرور.
  2. آماده‌سازی مسیر مشترک تا در فاز ۳ (`3.2.1`) با قرارداد معنادار `actions[]` همگام شود.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** تست مستقیم اعتبارسنج `registry.js` روی مختصات منفی (`-1240`) و بزرگ‌تر از `1024` خطای صریح `OUT_OF_MAP_BOUNDS` برگرداند و **`smoke_contract_test.mjs --strict`** سبز بماند.
