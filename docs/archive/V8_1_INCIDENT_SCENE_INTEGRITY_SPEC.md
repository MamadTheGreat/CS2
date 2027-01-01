# زیرسند توسعهٔ `v8.1`: یکپارچگی بازسازی صحنه، انطباق موجودی واقعی و اصلاح تخته تاکتیک (`Incident Scene Integrity & Visual Coach Fix`)

> 📦 **سند تاریخی / بایگانی‌شده (`v8.1 — ۱۶ / ۱۶ ✅ — ۱۰۰٪`):** این زیرسند به‌طور کامل پیاده‌سازی و راستی‌آزمایی شده است؛ مرجع زندهٔ وضعیت پروژه [`/STATUS.md`](../../STATUS.md) و کد واقعی روی دیسک است.  
> **وضعیت سند:** ✅ **بایگانی‌شده (`v8.1` — تکمیل‌شده)** · **پیشرفت کل: `۱۶ / ۱۶ ✅`** (تمام ۵ فاز تکمیل، `v8_1_incident_scene_integrity_test` `7/7`، رگرسیون `[186]`، `smoke 255/255` و `cs2-lobby-pwa-v215`)  
> **سند بالادستی و مراجع:** [`/STATUS.md`](../../STATUS.md) · [`/docs/PROJECT_MAP.md`](../PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](../DOCS_INDEX.md) · [`/docs/CODING_CONVENTIONS.md`](../CODING_CONVENTIONS.md) · [`/docs/archive/STATUS_V8.md`](./STATUS_V8.md)  
> **سند مکمل مرجع (Golden Regression Case):** [`/docs/archive/V8_1_GOLDEN_CASE_NUKE_R6.md`](./V8_1_GOLDEN_CASE_NUKE_R6.md)  
> **مبنای نهایی ثبت‌شده:** `MASTER_PROMPT_VERSION = '8.1.0'` · `INSIGHTS_ANALYZER_VERSION = '7.0.0'` · `STRAT_SCHEMA_V2_VERSION = '2.0.0'` (`v2.1`) · `SPATIAL_VALIDATOR_VERSION = '1.4.0'` · سرویس‌ورکر **`cs2-lobby-pwa-v215`**

---

## ۰. قانون غیرقابل‌مذاکرهٔ ترتیب اجرا و ثبت پیشرفت (`Test-Before-Log Rule`)

> ⛔ **ممنوعیت مطلق ثبت پیش از تست (`No Speculative Logging`):**  
> هیچ دستیار هوش مصنوعی یا توسعه‌دهنده‌ای حق ندارد وضعیت یک اقدام را به `✅` تغییر دهد یا شمارندهٔ پیشرفت را بالا ببرد، **مگر پس از اتمام کامل چرخهٔ ۴مرحله‌ای زیر**:
> 1. پیاده‌سازی کامل یک اقدام اتمی مطابق `DoD` همین سند.
> 2. اجرای واقعی تست‌های مرتبط با همان اقدام و مشاهدهٔ خروج `0` بدون خطا.
> 3. ثبت تیک و خلاصهٔ نتیجه **تنها پس از** سبزشدن واقعی تست‌ها.
> 4. در صورت شکست حتی یک تست، وضعیت اقدام همچنان `⬜` می‌ماند تا مشکل برطرف شود.

---

## ۱. هدف، علت ریشه‌ای و کشف‌های کلیدی خط مبنا

ممیزی میدانی روی دموی واقعی **`de_nuke`** (نتیجهٔ `2:13`، راند ۶، رویداد `r6:e77`، `MISSED_TRADE_OPPORTUNITY` برای `Cpt.Benny14` در `Trophy` — جزئیات کامل در [`V8_1_GOLDEN_CASE_NUKE_R6.md`](./V8_1_GOLDEN_CASE_NUKE_R6.md)) نشان داد مشکل فعلی مربی تصویری صرفاً چند باگ جزئی نیست، بلکه **گسست معماری در زنجیرهٔ `دمو → صحنهٔ Before → کامپایلر After → UI تخته تاکتیک`** است.

### کشف‌های فنی تأییدشده از روی کد فعلی
1. **فریم‌های کامل هر ۱۰ بازیکن همین الان در `replay.bin.gz` وجود دارند:** کدک `MMR1` (`demo-extractor/replay_codec.mjs`) ۱۲ ستون کامل (`tick`, `x_q`, `y_q`, `z_q`, `yaw_tenths`, `pitch_tenths`, `health`, `armor`, `alive`, `active_weapon`, `money`, `equipment_value`) را ذخیره می‌کند. تابع `stripSnapshotsForSlimDeep` آن‌ها را برای سبک شدن از `deep.json` حذف می‌کند؛ پخش‌کنندهٔ رادار مرورگر فایل `replay.bin.gz` را دیکد می‌کند، اما **مسیر مربی هوشمند (`scene-grounding.js`) هیچ فریمی از `replay.bin.gz` دریافت نمی‌کند** و همیشه به `event_partial` سقوط می‌کند.
2. **اینونتوری همهٔ بازیکنان زنده همین الان خوانده می‌شود و دور ریخته می‌شود:** در `demo-extractor/node_pipeline.mjs:5161`، دستور `demoparser2.parseTicks(resolvedDem, ['inventory'], deathTicks)` موجودی **کل بازیکنان** را برمی‌گرداند، اما شرط خط `5166` فقط ردیف **قربانی** را نگه می‌دارد و ۹ بازیکن دیگر (شامل هم‌تیمی نزدیک ترید) را دور می‌ریزد.
3. **نشت یوتیلیتی کل راند:** در `server/services/ai-tools/scene-grounding.js:780-802` (`collectRoundUtilityForMoment`)، وقتی `anchorTick === null` باشد تمام فیلتر زمانی کنار گذاشته شده و **همهٔ ۱۶ پرتاب کل راند** (از جمله فلش `r6:u5` در `Yard` که `~26.6s` پیش از مرگ بوده) روی صحنه ریخته می‌شود. پنجرهٔ `DEFAULT_UTILITY_ACTIVE_SEC = 18` نیز برای نارنجک‌های لحظه‌ای (`flash`/`he`) بیش از حد باز است.
4. **دوگانگی کامپایلر `After`:** تابع `enrichCompiledSuggestedScene()` فقط در `server/services/ai-tools/strat-handoff-compiler.js:441` صدا زده می‌شود و در مسیر چت مربی (`compileStratDiagramToolCall` داخل `server/services/ai-tools/strat-compiler.js:1060`) غایب است؛ نتیجه اینکه `After` مربی **صفر توکن بازیکن** دارد.
5. **نبود قید هدف‌گیری و متن مراحل:** اکشن `hold_angle` در `strat-compiler.js` مستقیم به مرکز استاتیک `callout` (مثل `A Site (590.4, 523.1)`) نشانه می‌رود نه تهدید واقعی، و مقادیر متنی/زمانی مراحل (`2.9m / 3m ≈ 0.5s` و نام `Hut` به‌جای `Trophy`) بدون راستی‌آزمایی سروری از متن آزاد LLM می‌آیند.
6. **آلودگی کلاینت و تداخل UI تمام‌صفحه:**
   - `public/js/components/coach-actions.js` وقتی `rawArgs.beforeElements` غیرخالی باشد، لایهٔ پایه‌گذاری‌شدهٔ سرور (`layers.actual`) را کنار می‌گذارد.
   - `convertStratElementsToItems` در `public/js/components/strat-board.js:728` نبود `side` صریح را به تیم تخته (`T`) تبدیل می‌کند (`CT` دشمن → `T1`).
   - در حالت تمام‌صفحهٔ فارسی (`dir="rtl"`)، `.sb-fs-left-controls` (`inset-inline-start`) و `.sb-stage-compare-badge` (`inset-inline-end`) هر دو به گوشهٔ راست بالا افتاده و با هم تداخل دارند؛ دکمهٔ فلش `.sb-fs-sidebar-edge-tab` نیز تکراری است و آیکون‌های `getStratToolIconSvg` (`strat-board.js:2412`) گویا نیستند.

---

## ۲. تصمیم‌های قفل‌شدهٔ محصول (`Product Decisions`)

این ۳ تصمیم مستقیماً توسط مالک محصول تأیید و در `v8.1` غیرقابل‌تغییر هستند:

1. **محدودهٔ نمایش بازیکنان در `Before` و `After`:** **فقط بازیکنان درگیر در صحنهٔ مورد پرسش** رسم شوند (قربانی/بازیکن منتخب، قاتل، نزدیک‌ترین هم‌تیمی‌های قابل‌ترید، و یاران/دشمنان نزدیک و هم‌طبقهٔ همان صحنه) — بازیکنان دور در آن سوی نقشه حذف می‌شوند تا صحنه شلوغ و ناخوانا نشود.
2. **قانون سخت موجودی واقعی (`Strict Actual-Inventory-Only`):** مربی در `After` **صرفاً بر اساس موجودی واقعی همان لحظه** توصیه و ترسیم می‌کند. اگر بازیکن هدف در آن لحظه `flash` / `smoke` / `molotov` / `he` نداشته باشد (یا در دموهای قدیمی موجودی هم‌تیمی ثبت نشده باشد)، **هیچ پرتاب نارنجکی روی تخته تاکتیک رسم یا به‌عنوان حرکت پیشنهادی آن لحظه تجویز نمی‌شود**.
3. **ادغام اصلاح‌های ظاهری در همین زیرسند:** رفع تداخل RTL دکمه‌ها و بج `Before / After`، حذف دکمهٔ تکراری فلش لبه، نمایش واضح نام/رنگ بازیکن در پنل «مراحل اجرا» و بازطراحی آیکون‌های تخصصی ابزارها **جزو محدودهٔ اجباری `v8.1`** هستند.
4. **سبک نگه داشتن پروژه (`Lightweight-First`):** افزودن فایل‌های حجیم سه‌بعدی (`.tri` / `awpy` BVH) در `v8.1` انجام **نمی‌شود** و به زیرسند اختیاری آینده (`v8.2` — بخش ۷) موکول می‌گردد.

---

## ۳. مرزهای فنی واقع‌بینانه و خطوط قرمز `v8.1`

### چه چیزی در `v8.1` تضمین می‌شود vs محدودیت واقعی
| حوزه | تضمین قطعی در `v8.1` | محدودیت واقعی تا پیش از `v8.2` |
| :--- | :--- | :--- |
| **موقعیت بازیکنان و جهت نگاه** | `x, y, z, yaw, pitch, health, armor, weapon` دقیق از برش `incident_frame` فایل `replay.bin.gz` (با سطح دقت صریح برای دموهای بدون ریپلی) | دموهای بسیار قدیمی فاقد `replay.bin.gz` همچنان به `event_partial` محدود می‌شوند |
| **موجودی نارنجک هم‌تیمی‌ها** | موجودی کامل تمام بازیکنان زنده در لحظهٔ کیل برای دموهای جدید/آپلودمجدد | دموهای قدیمی پیش از `v8.1` (`victim_only`) صادقانه بدون پیشنهاد نارنجک هم‌تیمی مدیریت می‌شوند |
| **مسیر حرکت (`move_player`)** | پیروی قطعی از `nav_grids` + `A*` ضدبرش گوشه و سرعت واقعی CS2 | جعبه‌ها یا نیم‌دیوارهای بسیار ریز خارج از `nav_grids` مدل‌سازی کامل سه‌بعدی ندارند |
| **خط دید و پرتاب یوتیلیتی** | هدف‌گیری `hold_angle` به تهدید/ورودی واقعی (نه مرکز استاتیک سایت) + رد تلاقی با `occlusion_walls` + چک موجودی واقعی | بدون مدل سه‌بعدی BSP/`.tri`، پیشنهاد یوتیلیتی فقط **ناحیه‌ای/تاکتیکی** یا از **لاین‌آپ آماده** است (ممنوعیت ادعای پاپ‌فلش پیکسل‌به‌پیکسل) |
| **اعداد و نام مکان‌ها** | تولید و قفل ۱۰۰٪ سمت سرور از تله‌متری و خروجی `A*` | LLM حق ندارد عدد متر، ثانیه یا نام کال‌آوت خارج از دادهٔ زمینه‌گذاری‌شده بنویسد |

### خطوط قرمز غیرقابل‌مذاکره
- **ایزوله‌سازی کامل `solo_pro` و کلاب ۵v۵:** تمام ورودی‌های جدید (`incident_frame`, `alive_inventories_at_death`, `actor_label`) از `ownership-guard.js` و `input-guard.js` عبور می‌کنند؛ هیچ داده یا واژه‌ای از کلاب به کاربر عمومی نشت نمی‌کند.
- **حفظ حریم خصوصی `Google Drive` و صفر راز:** استخراج `incident_frame` سمت مرورگر از روی `replay.bin.gz` کش‌شده انجام می‌شود؛ هیچ فایل خام دمو یا توکن درایو به سرور ارسال نمی‌شود.
- **صداقت آماری (`null`-Safe):** نبود دادهٔ موجودی هم‌تیمی یا فریم واقعی همیشه با وضعیت صریح (`victim_only` / `unavailable` / `event_partial`) ثبت می‌شود و هرگز حدس زده نمی‌شود.
- **دوزبانه‌سازی و امنیت DOM:** هر متن جدید هم‌زمان در `fa` و `en` (`public/i18n/i18n.js` و `server/locales/registry.js`) با ویژگی‌های منطقی CSS و `esc()`؛ بدون `window.alert/confirm/open`.
- **الگوی Barrel، صفر چرخه و PWA:** حفظ ساختار ماژول‌ها و ارتقای `CACHE_NAME` در `/public/sw.js` (و افزودن هر فایل جدید `/public/js/` به `CORE_ASSETS`).

---

## ۴. نقشهٔ اجرایی ۵ فازه (`۱۶` اقدام اتمی)

---

### فاز ۱ — دادهٔ واقعی دمو و پل سبک `incident_frame` (`8.1.1` – `8.1.3`)

#### اقدام `8.1.1` — نگهداری موجودی تمام بازیکنان زنده و تضمین `support_teammate_ids`
- **فایل‌های هدف:** `/demo-extractor/node_pipeline.mjs` (بخش خطوط `5147–5186` و تکمیل `kEv.data` حوالی `11809`) · `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json` (در صورت افزودن فیلد اختیاری سازگار با عقب).
- **جزئیات پیاده‌سازی:**
  1. در حلقهٔ پردازش خروجی `demoparser2.parseTicks(resolvedDem, ['inventory'], deathTicks)`، به‌جای دور ریختن بازیکنان غیرقربانی، موجودی همهٔ بازیکنان زندهٔ حاضر در `deathTick` به ازای `(round_num, tick, steamid)` ذخیره شود (مثلاً آرایه/مپ سبک `alive_inventories_at_death` یا فیلد اختیاری `teammate_utility_by_id` روی رویداد `kill`).
  2. فیلدهای `support_teammate_ids` و فهرست کوتاه `support_teammate_context` (شامل `player_id`, `distance_m`, `path_m`, `travel_sec`, `level`, `callout`) برای رویدادهای دارای شواهد مکانی قطعی تضمین شود.
  3. خروجی‌های قدیمی همچنان بدون شکست با اسکیما معتبر بمانند (`optional` و `null`-safe).
- **`DoD`:** روی دموی واقعی `Nuke` پس از بازاجرای `node_pipeline.mjs`، رویداد مرگ `Cpt.Benny14` در راند ۶ دارای `alive_inventories` هم‌تیمی‌های زنده و `support_teammate_ids` معتبر باشد و `v5_schema_contract_test.mjs` سبز بماند.

#### اقدام `8.1.2` — استخراج برش سبک `incident_frame` از `replay.bin.gz` در مرورگر
- **فایل‌های هدف:** `/public/js/components/coach-actions.js` · `/public/js/pages/matches.js` (یا هلپر مشترک بدون چرخه) · `/server/middleware/input-guard.js` · `/server/routes/ai.routes.js`.
- **جزئیات پیاده‌سازی:**
  1. هنگام ارسال سوال دربارهٔ یک اشتباه/لحظهٔ حساس (`anchor.round_number`, `anchor.tick`)، کلاینت از روی `replay.bin.gz` دیکدشده در حافظهٔ مرورگر **فقط فریم‌های یک پنجرهٔ کوتاه** (`[tick - 3s .. tick + 1s]`) را با سقف سخت اندازه/تعداد بازیکن (`<= 16` بازیکن، `<= 64 KB`) استخراج و در قالب `incidentFrame` همراه درخواست به سرور ارسال کند.
  2. سرور از طریق `input-guard.js` ساختار عددی (`x, y, z, yaw, pitch, health, armor, alive, side, active_weapon, steamid/player_id`) و محدودهٔ مختصات را اعتبارسنجی کرده و در صورت نبود `replay.bin.gz` به‌آرامی به Priority 2/3 بازگردد.
  3. کل فایل `replay.bin.gz` هرگز برای مربی به سرور آپلود نمی‌شود و در حافظهٔ کش LRU باقی می‌ماند.
- **`DoD`:** ارسال درخواست تحلیل راند ۶ `Nuke` شامل `incidentFrame` معتبر و زیر `64 KB` باشد، و ورودی دستکاری‌شده توسط `input-guard.js` رد شود.

#### اقدام `8.1.3` — پرچم‌های صداقت قابلیت داده (`capability` & `legacy_demo` flags)
- **فایل‌های هدف:** `/server/services/ai-tools/scene-grounding.js` · `/server/services/ai-context/chat-context.js`.
- **جزئیات پیاده‌سازی:**
  1. روی `sceneSnapshot` و `grounding_report` دو فیلد صریح افزوده شود:
     - `frame_source`: `'incident_frame' | 'deep_snapshot' | 'event_partial' | 'none'`
     - `inventory_scope`: `'all_alive' | 'victim_only' | 'unavailable'`
  2. در دموهای قدیمی فاقد موجودی هم‌تیمی (`inventory_scope !== 'all_alive'`)، دلیل شفاف برای لایهٔ مربی و UI صادر شود تا کاربر دقیق بداند چرا نارنجکی برای هم‌تیمی پیشنهاد نشده است.
- **`DoD`:** قرارداد پرچم‌ها در تست واحد `scene-grounding` پوشش داده شود و هیچ `null`/`undefined` به اشتباه به `true` یا `[]` تأییدشده تبدیل نشود.

---

### فاز ۲ — بازسازی دقیق و فیلتر سخت `Before` (`8.1.4` – `8.1.6`)

#### اقدام `8.1.4` — اولویت `incident_frame` و فیلتر **فقط بازیکنان درگیر در صحنه**
- **فایل‌های هدف:** `/server/services/ai-tools/scene-grounding.js`.
- **جزئیات پیاده‌سازی:**
  1. `buildGroundedBeforeScene()` اولویت اول را به `incidentFrame` (نزدیک‌ترین تیک به `anchor.tick`) بدهد، سپس `deep_snapshot`، و تنها در نبود هر دو به `event_partial` برود.
  2. **فیلتر `selectSceneInvolvedPlayers()`** (مطابق تصمیم ۱ محصول):
     - همیشه حاضر: `focus/victim` (مثلاً `Cpt.Benny14`)، `killer` (در رویداد مرگ/درگیری، مثلاً `shurdaslakt`) و نزدیک‌ترین `trade_candidate`ها (`support_teammate_ids` یا نزدیک‌ترین هم‌تیمی هم‌طبقه).
     - بازیکنان کمکی نزدیک: سایر بازیکنان زندهٔ **هم‌طبقه** (یا با ارتباط مستقیم شلیک/آسیب/کورشدن با حادثه در پنجرهٔ `[-3s..+1s]`) که در شعاع تاکتیکی صحنه قرار دارند (مبنا: `<= 22m` مستقیم یا `<= 28m` پیاده‌روی در همان طبقه؛ قابل کالیبراسیون بر اساس اندازهٔ مپ).
     - بازیکنان دور و بی‌ربط در سمت دیگر نقشه در `Before` و `After` نمایش داده **نمی‌شوند**.
  3. در مسیر Fallback (`tryBuildFromRoundEvents` خط `1296`)، فقط بازیکنان درگیر در پنجرهٔ زمانی حادثه جمع‌آوری شوند، نه کل رویدادهای راند.
- **`DoD`:** در صحنهٔ راند ۶ `Nuke`، قربانی (`T`)، قاتل (`CT`) و هم‌تیمی نزدیک ترید (`T`) هر سه با موقعیت دقیق و بدون بازیکنان بی‌ربط آن سوی نقشه در `Before` حاضر باشند.

#### اقدام `8.1.5` — فیلتر زمانی و فضایی سخت یوتیلیتی (حذف `r6:u5` و ممنوعیت دامپ کل راند)
- **فایل‌های هدف:** `/server/services/ai-tools/scene-grounding.js` (`collectRoundUtilityForMoment` خطوط `780–840` و `DEFAULT_UTILITY_ACTIVE_SEC` خط `45`).
- **جزئیات پیاده‌سازی:**
  1. **ممنوعیت مطلق دامپ کل راند:** وقتی `anchorTick === null` باشد، `collectRoundUtilityForMoment` **آرایهٔ خالی** برمی‌گرداند (به‌همراه هشدار `UTILITY_ANCHOR_TICK_MISSING`) — نه همهٔ ۱۶ پرتاب راند!
  2. **پنجرهٔ زمانی تفکیکی بر اساس نوع نارنجک:**
     - `smoke`: فقط اگر در `anchorTick` هنوز منقضی نشده باشد (`throw_tick <= anchorTick <= expire_tick`).
     - `molotov` / `incendiary`: فقط اگر در `anchorTick` فعال باشد (`throw_tick <= anchorTick <= expire_tick`).
     - `flashbang` / `hegrenade` / `decoy`: فقط اگر در پنجرهٔ کوتاه **`[anchorTick - 3.0s .. anchorTick + 0.5s]`** پرتاب یا منفجر شده باشد (و برای `flashbang` یا `he` مرتبط با حادثه، بررسی اثر روی بازیکنان درگیر).
  3. **فیلتر فضایی صحنه:** فقط پرتاب‌هایی حفظ شوند که نقطهٔ شروع یا انفجار/اثرشان با محدودهٔ بازیکنان درگیر (مثلاً شعاع راداری متناسب با منطقهٔ حادثه و همان طبقه `level`) هم‌پوشانی دارد.
- **`DoD`:** در راند ۶ `Nuke` (تیک `43196`)، فلش `r6:u5` (`Yard`, `41388..41492`, `~26.6s` قبل) و `r6:u2` (`HE`, `~29.4s` قبل) **چه با `anchorTick` و چه بدون آن** در `Before` ظاهر نشوند.

#### اقدام `8.1.6` — الصاق اجباری هویت، تیم قطعی (`CT`/`T`) و نقش تاکتیکی به هر توکن
- **فایل‌های هدف:** `/server/services/ai-tools/scene-grounding.js` · `/server/services/ai-tools/strat-compiler.js` · `/demo-extractor/strat_schema_v2.mjs`.
- **جزئیات پیاده‌سازی:**
  1. هر توکن بازیکن تولیدشده در `layers.actual` و `layers.suggested` باید دارای فیلدهای صریح زیر باشد:
     - `side`: `'CT' | 'T'` (اجباری — هرگز خالی نباشد)
     - `actor_id` / `player_id` پایدار (مثلاً `T1`, `T2`, `CT1`)
     - `display_name` (نام واقعی بازیکن در دمو، پاک‌سازی‌شده با `esc()` هنگام رندر)
     - `role_tag`: `'victim' | 'killer' | 'trade_candidate' | 'involved_ally' | 'involved_enemy' | 'focus'`
     - `level`: `'upper' | 'lower' | 'shared'`
     - `inventory`: فهرست واقعی نارنجک‌ها در دست (یا `null` در صورت نامعلوم)
  2. شمارهٔ نقش‌ها با ثبات و خوانا بین `Before` و `After` حفظ شود (مثلاً اگر `shurdaslakt` در `Before` برابر `CT1` است، در `After` نیز همان `CT1` باقی بماند).
- **`DoD`:** هیچ توکنی در خروجی سرور بدون `side` و `role_tag` صادر نشود؛ `shurdaslakt` همیشه `CT` و `Cpt.Benny14` همیشه `T` باشند.

---

### فاز ۳ — کامپایلر واحد `After`، قید موجودی و قفل اعداد (`8.1.7` – `8.1.10`)

#### اقدام `8.1.7` — یکپارچه‌سازی `enrichCompiledSuggestedScene` درون `strat-compiler.js`
- **فایل‌های هدف:** `/server/services/ai-tools/strat-compiler.js` (`compileStratDiagramToolCall` خط `1060`) · `/server/services/ai-tools/strat-handoff-compiler.js` (حذف تکرار منطق / اشتراک از ماژول واحد).
- **جزئیات پیاده‌سازی:**
  1. منطق `enrichCompiledSuggestedScene` (کپی کامل بازیکنان درگیر، بمب و یوتیلیتی فعال لحظه‌ای از `layers.actual` به `layers.suggested`) مستقیماً وارد `compileStratDiagramToolCall` شود تا **مسیر چت مربی و مسیر انتقال مستقیم دقیقاً یک موتور واحد** باشند.
  2. **قرارداد Delta روی `After`:**
     - بازیکنان ثابت بدون تغییر سر جایشان می‌مانند.
     - بازیکنان تغییریافته (مثلاً تریدر `T2`) با موقعیت جدید + نشانگر **خط‌چین `original → suggested`** روی خود صحنه رسم می‌شوند (نه یک فلش معلق در صفحهٔ خالی!).
- **`DoD`:** خروجی `draw_strat_diagram` مربی هوشمند در `layers.suggested` دقیقاً شامل همان تعداد بازیکن درگیر در `Before` (به‌اضافهٔ جابه‌جایی‌های پیشنهادی) باشد — صفر نمودارِ بدون توکن بازیکن.

#### اقدام `8.1.8` — گارد سخت **فقط بر اساس موجودی واقعی (`Strict Actual-Inventory-Only`)**
- **فایل‌های هدف:** `/server/services/ai-tools/spatial-validator.js` · `/server/services/ai-tools/strat-compiler.js` · `/server/services/ai-tools/registry.js`.
- **جزئیات پیاده‌سازی:**
  1. هر اکشن `throw_utility` / `utility_vector` پیشنهادی در `After` باید با موجودی واقعی همان `actor_id` سنجیده شود:
     - اگر `inventory_scope !== 'all_alive'` باشد (دموی قدیمی بدون موجودی هم‌تیمی) **و** بازیگر قربانی دارای موجودی تأییدشده نباشد ← اکشن **رد/حذف** می‌شود (`needs_correction` / `UTILITY_INVENTORY_UNVERIFIED_BLOCKED`).
     - اگر موجودی تأیید شده ولی نارنجک در جیب بازیگر نیست ← اکشن **رد/حذف** می‌شود (`UTILITY_NOT_IN_INVENTORY`).
     - **حالت `template_requires_buy` برای ترسیم در `After` این لحظه غیرفعال است** (مطابق تصمیم ۲ مالک محصول).
  2. هنگام رد شدن اکشن نارنجک ناموجود، یادداشت کوتاه صادقانه در `grounding_report` ثبت می‌شود تا کاربر بداند چرا مربی فقط روی جای‌گیری/زاویه تمرکز کرده است.
- **`DoD`:** در تست واحد، اگر `T2` فاقد `flashbang` باشد (یا دمو `victim_only` باشد)، هیچ `utility_vector` فلشی در `layers.suggested` تولید نشود.

#### اقدام `8.1.9` — اصلاح `hold_angle` تهدیدمحور و مسیر `A*` اجباری
- **فایل‌های هدف:** `/server/services/ai-tools/strat-compiler.js` (خطوط `473–562`) · `/server/services/ai-tools/spatial-validator.js`.
- **جزئیات پیاده‌سازی:**
  1. برای `hold_angle`، فیلد `targetActorId` (شناسهٔ دشمن واقعی صحنه مانند `CT1`) یا `chokePointId` معتبر اجباری شود؛ سرور زاویهٔ `angle_deg` را مستقیماً به سمت مختصات همان تهدید یا دهانهٔ مسیر `A*` بین بازیگر و تهدید محاسبه می‌کند — **هرگز** کورکورانه به مرکز استاتیک `callout` (مثل `A Site (590.4, 523.1)`) قفل نمی‌شود.
  2. بررسی تلاقی خط دید با `occlusion_walls`: اگر مانع اصلی بین `at` و `target` قرار دارد، زاویهٔ دید به **اولین گوشه/دهانهٔ `choke` واقعی** روی مسیر `A*` متمایل یا با `needs_correction` برای اصلاح جایگاه برگردانده می‌شود.
  3. هر `move_player` اجباراً از `computeWalkablePath` (`nav_grids` + `A*` ضدبرش گوشه) عبور کند؛ اگر خط مستقیم از دیوار بگذرد، مسیر هموارشدهٔ `RDP` جایگزین می‌شود.
- **`DoD`:** در راند ۶ `Nuke`، مخروط دید `After` به سمت موقعیت/دهانهٔ تهدید `shurdaslakt` (`Squeaky`) نشانه رود (نه داخل باکس `A Site`) و هیچ فلش حرکتی از دیوار عبور نکند.

#### اقدام `8.1.10` — قفل عددی/مکانی مراحل اجرا و مستر پرامپت `v8.1.0`
- **فایل‌های هدف:** `/server/services/ai-tools/strat-compiler.js` · `/server/services/ai-tools/registry.js` · `/server/services/ai-context/coach-master-prompt.js` · `/server/services/ai-context/chat-context.js`.
- **جزئیات پیاده‌سازی:**
  1. **قفل متن مراحل اجرا سمت سرور:** هر گام داخل `coaching_summary` / `steps[]` اجباراً شامل `actor_id`، `actor_label` و `display_name` است (تا کاملاً مشخص باشد کراس‌هیر یا حرکت دقیقاً برای کدام بازیکن است).
  2. **جایگزینی خودکار اعداد و کال‌آوت‌ها:** مقادیر `distance_m`، `walkable_path_m`، `travel_sec` (محاسبه‌شده با سرعت واقعی CS2: `225 u/s` مرجع درگیری / `215–250 u/s` بازهٔ واقعی) و `callout_anchor` از **تله‌متری حادثه و نتیجهٔ `A*`** تزریق/راستی‌آزمایی می‌شوند؛ اعداد متناقض تولیدی LLM (مثل `3m / 0.5s` یا `Hut` در صحنهٔ `Trophy`) با مقدار واقعی بازنویسی یا به حلقهٔ `Self-Correction` برگردانده می‌شوند.
  3. **به‌روزرسانی قرارداد ابزار `draw_strat_diagram`:** حذف مجوز تولید `beforeElements` آزاد از اسکیمای ابزار LLM؛ LLM فقط `actions[]` معنایی مقید به `actor_id`ها و موجودی واقعی همان صحنه تولید می‌کند.
  4. ارتقای نسخهٔ مستر پرامپت به `MASTER_PROMPT_VERSION = '8.1.0'` با تأکید بر «بازطراحی Delta روی صحنهٔ درگیر، موجودی واقعی و نبود ادعای پاپ‌فلش پیکسل‌به‌پیکسل».
- **`DoD`:** `coach_prompt_golden_test.mjs` و تست‌های `v8_1_incident_scene_integrity_test.mjs` عبور کنند؛ هیچ عدد غیرواقعی (زیر `0.63s` برای `3m`) یا نام کال‌آوت متناقض در مراحل اجرا باقی نماند.

---

### فاز ۴ — یکپارچگی کلاینت، اصلاح UI تمام‌صفحه و آیکون‌های ابزار (`8.1.11` – `8.1.13`)

#### اقدام `8.1.11` — حذف override سمت کلاینت و حذف fallback خطرناک تیم
- **فایل‌های هدف:** `/public/js/components/coach-actions.js` (حوالی `1630–1660`) · `/public/js/components/strat-board.js` (`convertStratElementsToItems` خطوط `728–1015`).
- **جزئیات پیاده‌سازی:**
  1. در `coach-actions.js`، لایهٔ پایه‌گذاری‌شدهٔ سرور (`compiledBoardDoc.layers.actual` و `layers.suggested`) همیشه **مرجع واحد (Source of Truth)** است؛ `rawArgs.beforeElements` یا تبدیل ساده‌سازی‌شدهٔ پیش‌نمایش دیگر حق جایگزینی/حذف توکن‌های سرور را ندارند.
  2. در `convertStratElementsToItems`، fallback خاموش `side = boardSide` برای توکن‌های فاقد `side` حذف شود؛ توکن بدون `side` معتبر با اخطار داخلی علامت‌گذاری می‌شود (و هرگز دشمن `CT` به `T1` تبدیل نمی‌شود).
- **`DoD`:** در آزمون رندر کلاینت، توکن `CT` با `display_name` دشمن حتی بدون پیشوند `CT` در لیبل، دقیقاً با رنگ و تیم `CT` رسم شود و `layers.actual` سرور دست‌نخورده منتقل گردد.

#### اقدام `8.1.12` — تمیزکاری UI تمام‌صفحهٔ تخته تاکتیک (`RTL/LTR` و حذف دکمهٔ تکراری)
- **فایل‌های هدف:** `/public/js/components/strat-board.js` (حوالی `3155–3235`) · `/public/css/pages/lineups.css` (حوالی `2130–2290`) · `/public/i18n/i18n.js` (در صورت نیاز به کلید جدید).
- **جزئیات پیاده‌سازی:**
  1. حذف دکمهٔ تکراری فلش لبهٔ راست (`.sb-fs-sidebar-edge-tab`)؛ در سمت راست فقط **۲ دکمهٔ شفاف و غیرتکراری** باقی بماند:
     - **توضیحات مربی** (`.sb-fs-coach-toggle`)
     - **مراحل اجرا (N)** (`.sb-fs-steps-toggle`)
  2. رفع برخورد فیزیکی `.sb-stage-compare-badge` (`موقعیت واقعی · Before` / `پیشنهاد مربی · After`) با دکمه‌های کنترل و پنل `.sb-fs-steps-panel` در هر دو جهت `dir="rtl"` (`fa`) و `dir="ltr"` (`en`) روی موبایل و دسکتاپ (تفکیک صریح گوشهٔ مخالف کنترل‌ها یا نوار بالایی مجزا بدون هم‌پوشانی `z-index`).
  3. نمایش **بج نقش/نام/رنگ تیم بازیکن** روی هر گام داخل پنل «مراحل اجرا» و اتصال کلیک/هایلایت دوطرفه به همان بازیکن روی نقشه.
- **`DoD`:** بررسی بصری دسکتاپ و موبایل در حالت `fa` (`RTL`) و `en` (`LTR`) بدون کوچک‌ترین هم‌پوشانی بین دکمه‌ها، پنل مراحل اجرا و بج `Before/After`.

#### اقدام `8.1.13` — بازطراحی آیکون‌های تخصصی نوار ابزار سمت چپ
- **فایل‌های هدف:** `/public/js/components/strat-board.js` (`getStratToolIconSvg` خطوط `2412–2444`) · `/public/css/pages/lineups.css` (هماهنگی `viewBox`/اندازه/حالت فعال).
- **جزئیات پیاده‌سازی:**
  1. جایگزینی آیکون‌های مبهم فعلی (خورشید برای فلش، ابر برای اسموک، چهارجهت برای پن، مثلث انتزاعی برای خط دید، دو نقطه با قوس برای بردار یوتیلیتی) با آیکون‌های واضح و تخصصی `SVG` خطی هم‌استایل با طراحی کلی اپ (`18–20px` خوانا روی موبایل):
     - **Pan / جابه‌جایی نقشه:** دستِ باز (Grab Hand)
     - **Select / انتخاب:** پیکان نشانگر تمیز
     - **Player Token / بازیکن:** شبح سر/شانه یا نشان دایره‌ای بازیکن
     - **Move Arrow / مسیر حرکت:** فلش خمیدهٔ تاکتیکی با مبدأ
     - **Sightline / زاویه دید:** مخروط دید واضح با کراس‌هیر در نوک
     - **Smoke:** کپسول نارنجک دودزا با حلقهٔ دود مشخص
     - **Flashbang:** بدنهٔ فلش‌بنگ باریک با جرقه‌های شعاعی کوچک
     - **Molotov / Incendiary:** بطری آتشین/شعلهٔ تمیز
     - **HE Grenade:** بدنهٔ تخم‌مرغی نارنجک انفجاری با خطوط شبکه‌ای
     - **Note / Callout Pin:** پین نقشهٔ تمیز
     - **Eraser / پاک‌کن:** پاک‌کن زاویه‌دار خوانا
  2. تضمین `aria-label` و `title` دوزبانه (`fa`/`en`) برای تک‌تک دکمه‌های ابزار.
- **`DoD`:** تمامی آیکون‌های ابزار در `18px` روی موبایل با یک نگاه قابل تشخیص باشند و `npm run i18n:check` عبور کند.

---

### فاز ۵ — تست رگرسیون طلایی، گیت تأیید و مستندسازی (`8.1.14` – `8.1.16`)

#### اقدام `8.1.14` — ساخت تست رگرسیون `v8_1_incident_scene_integrity_test.mjs`
- **فایل‌های هدف:** `/demo-extractor/tests/v8_1_incident_scene_integrity_test.mjs` (جدید) · `/demo-extractor/tests/smoke_contract_test.mjs` (در صورت نیاز به قفل رگرسیون).
- **جزئیات پیاده‌سازی:**
  - تست قطعی روی صحنهٔ مرجع **Nuke راند ۶** (مطابق [`V8_1_GOLDEN_CASE_NUKE_R6.md`](./V8_1_GOLDEN_CASE_NUKE_R6.md)) + حداقل ۲ صحنهٔ دیگر (`Anubis` و `Mirage`) با راستی‌آزمایی تمام شرایط زیر:
    1. `Before` شامل `Cpt.Benny14` (`T`)، `shurdaslakt` (`CT`) و هم‌تیمی نزدیک ترید است و بازیکنان دورِ آن سوی مپ حذف شده‌اند.
    2. فلش بی‌ربط `r6:u5` (`Yard`) نه با `anchorTick` و نه بدون آن در `Before` ظاهر نمی‌شود.
    3. `After` دارای تمام بازیکنان درگیر صحنه است، مسیر `move_player` با `A*` از دیوار نمی‌گذرد و `hold_angle` به تهدید واقعی می‌نگرد (نه مرکز استاتیک `A Site`).
    4. نبود موجودی در `all_alive` یا دموهای `victim_only` هیچ `utility_vector` فرضی در `After` نمی‌سازد.
    5. مراحل اجرا دارای نام/شناسهٔ بازیکن، نام کال‌آوت درست (`Trophy`) و اعداد زمان/فاصلهٔ سازگار با فیزیک CS2 هستند.
    6. کلاینت `layers.actual` سرور را override نمی‌کند و تیم `CT` هرگز به `T1` تبدیل نمی‌شود.
- **`DoD`:** تمامی ادعاهای `v8_1_incident_scene_integrity_test.mjs` بدون خطا سبز شوند.

#### اقدام `8.1.15` — گیت تأیید کامل و ارتقای سرویس‌ورکر
- اجرای کامل گیت تأیید پروژه (مطابق `AGENTS.md`):
  - `npm run i18n:check`
  - `npm run build` و `npm run lint`
  - `smoke_contract_test.mjs --strict` و `security_redteam_test.mjs --strict`
  - تمام تست‌های `v8*`، `v8_1*`، `nav*`، `tactical_nav_test`، `strat*`، `coach*`، `v7_verdict_calibration_test`، `v5_schema_contract_test` و `bun test firestore.rules.test.ts`
- ارتقای `CACHE_NAME` در `/public/sw.js` (از `cs2-lobby-pwa-v214` به نسخهٔ جدید) و کنترل نبود دارایی ثبت‌نشده در `CORE_ASSETS`.
- **`DoD`:** خروج `0` در تمام دستورات گیت تأیید و راستی‌آزمایی بصری تخته تاکتیک در موبایل و دسکتاپ.

#### اقدام `8.1.16` — همگام‌سازی مستندات و بایگانی `v8.1`
- به‌روزرسانی `/STATUS.md`، `/docs/PROJECT_MAP.md`، `/docs/DOCS_INDEX.md` و `/AGENTS.md` با آمار تست جدید.
- پس از رسیدن به `۱۶ / ۱۶ ✅`، انتقال همین سند و `V8_1_GOLDEN_CASE_NUKE_R6.md` به `docs/archive/` با بنر بایگانی.

---

## ۵. چک‌لیست کلان پیشرفت `v8.1` (`۱۶ / ۱۶ ✅`)

| ردیف | کد | فاز | شرح اقدام | وضعیت |
| :---: | :---: | :---: | :--- | :---: |
| ۱ | `8.1.1` | ۱ | نگهداری موجودی تمام بازیکنان زنده در تیک کیل (`node_pipeline.mjs:5161`) + تضمین `support_teammate_ids` (`death_snapshot_test 10/10`، `v5_schema 13/13`، `smoke 254/254`) | ✅ انجام‌شده |
| ۲ | `8.1.2` | ۱ | استخراج برش سبک `incidentFrame` (`<= 64 KB`) از `replay.bin.gz` در مرورگر + گارد `input-guard.js` (`v8_1_incident_frame_test 7/7`، `coach_scene_wiring 7/7`، `redteam 43/43`، `lint 149 JS`) | ✅ انجام‌شده |
| ۳ | `8.1.3` | ۱ | پرچم‌های صداقت داده (`frame_source`, `inventory_scope`) و رفتار دموهای قدیمی (`v8_scene_grounding 9/9`، `strat_schema_v2 7/7`، `v8_strat_compiler 9/9`، `smoke 254/254`، `redteam 43/43`، `i18n 220/220`، `lint 149 JS`) | ✅ انجام‌شده |
| ۴ | `8.1.4` | ۲ | اولویت `incident_frame` و فیلتر **فقط بازیکنان درگیر در صحنه** (`selectSceneInvolvedPlayers`) (`v8_scene_grounding 10/10`، `v8_strat_compiler 9/9`، `v8_1_incident_frame 7/7`، `smoke 254/254`، `redteam 43/43`، `lint 149 JS`) | ✅ انجام‌شده |
| ۵ | `8.1.5` | ۲ | فیلتر زمانی/فضایی سخت یوتیلیتی و ممنوعیت دامپ کل راند وقتی `anchorTick === null` (`v8_scene_grounding 11/11`، `v8_strat_compiler 9/9`، `v8_1_incident_frame 7/7`، `smoke 254/254`، `redteam 43/43`، `lint 149 JS`) | ✅ انجام‌شده |
| ۶ | `8.1.6` | ۲ | الصاق اجباری `side`, `actor_id`, `display_name`, `role_tag`, `level`, `inventory` به هر توکن (`v8_scene_grounding 12/12`، `strat_schema_v2 7/7`، `v8_strat_compiler 9/9`، `v8_1_incident_frame 7/7`، `smoke 254/254`، `redteam 43/43`، `lint 149 JS`) | ✅ انجام‌شده |
| ۷ | `8.1.7` | ۳ | یکپارچه‌سازی `enrichCompiledSuggestedScene` درون `strat-compiler.js` (مدل Delta روی `Before`) (`v8_strat_compiler 10/10`، `v8_scene_grounding 12/12`، `strat_schema_v2 7/7`، `strat_open_handoff 5/5`، `smoke 254/254`، `redteam 43/43`، `lint 149 JS`) | ✅ انجام‌شده |
| ۸ | `8.1.8` | ۳ | گارد سخت **فقط موجودی واقعی** (`UTILITY_INVENTORY_UNVERIFIED_BLOCKED`/`UTILITY_NOT_IN_INVENTORY`، غیرفعال‌سازی `template_requires_buy` روی لحظهٔ پایه‌گذاری‌شده، ثبت `grounding_report.inventory_note` دوزبانه) (`v8_spatial_validator 12/12`، `v8_strat_compiler 11/11`، `v8_scene_grounding 12/12`، `v8_1_incident_frame 7/7`، `strat_open_handoff 5/5`، `smoke 254/254`، `redteam 43/43`، `coach_prompt_golden 11/11`، `strat_schema_v2 7/7`، `strat_phase5_security 7/7`، `i18n 222/222`، `firestore.rules 14/14`، `lint`) | ✅ انجام‌شده |
| ۹ | `8.1.9` | ۳ | `hold_angle` تهدیدمحور (`targetActorId`/`chokePointId` الزامی در صحنهٔ پایه‌گذاری‌شده، ممنوعیت نشانه روی مرکز استاتیک سایت، تغییر جهت به اولین دهانهٔ `A*` پشت مانع) + گارد ضدبرش دیوار روی `RDP` (`v8_strat_compiler 12/12`، `v8_spatial_validator 13/13`، `v8_scene_grounding 12/12`، `v8_1_incident_frame 7/7`، `strat_open_handoff 5/5`، `smoke 254/254`، `redteam 43/43`، `coach_prompt_golden 11/11`، `strat_schema_v2 7/7`، `strat_phase5_security 7/7`، `tactical_nav 23/23`، `nav_all_maps 11/11`، `firestore.rules 14/14`، `lint`) | ✅ انجام‌شده |
| ۱۰ | `8.1.10` | ۳ | قفل سروری اعداد/کال‌آوت/نام بازیگر در مراحل اجرا (`steps[]` با `actor_id`/`actor_label`/`display_name`، بازنویسی خودکار `3m / 0.5s` و کال‌آوت متناقض با هشدار `STEP_TELEMETRY_LOCKED`، فیزیک `225/250 u/s`) + رد `beforeElements` از ابزار LLM (`BEFORE_ELEMENTS_FORBIDDEN_FOR_LLM`) + مستر پرامپت `v8.1.0` (`coach_master_prompt 10/10`، `coach_prompt_golden 11/11`، `v8_strat_compiler 13/13`، `v8_spatial_validator 13/13`، `strat_schema_v2 7/7`، `strat_phase5_security 7/7`، `coach_strat_before_after 7/7`، `strat_bounds_parity 5/5`، `coach_action_card 7/7`، `smoke 254/254`، `redteam 43/43`، `firestore.rules 14/14`، `i18n:check`، `lint 149 JS`) | ✅ انجام‌شده |
| ۱۱ | `8.1.11` | ۴ | حذف override شدن `layers.actual` و `layers.suggested` در `coach-actions.js` (مرجع واحد سرور + رفع باگ حذف توکن‌های `kind: 'token'` در `derivePreviewElementsFromCompiledLayer`) و حذف fallback خاموش `boardSide` در `strat-board.js` (`MISSING_TOKEN_SIDE` + حفظ `side`/`actor_id`/`display_name` برای توکن `CT` بدون پیشوند) (`coach_strat_before_after 8/8`، `strat_bounds_parity 5/5`، `strat_phase5_security 7/7`، `coach_action_card 7/7`، `strat_schema_v2 7/7`، `strat_open_handoff 5/5`، `v8_strat_compiler 13/13`، `v8_spatial_validator 13/13`، `smoke 254/254`، `redteam 43/43`، `firestore.rules 14/14`، `i18n:check`، `lint 149 JS`) | ✅ انجام‌شده |
| ۱۲ | `8.1.12` | ۴ | حذف دکمهٔ تکراری `.sb-fs-sidebar-edge-tab` در `strat-board.js`/`lineups.css`/`lobby.css`، افزودن نوار غیرمتداخل `.sb-fs-stage-hud` بالای صحنهٔ پن/زوم (صفر برخورد بین دکمه‌های کنترل، بج `Before/After` و پنل مراحل در `fa`/`RTL` و `en`/`LTR` روی دسکتاپ و موبایل)، حفظ `coaching_summary.steps[]` و فرادادهٔ بازیگر در `strat-board-state.js`/`strat-board.js`، نمایش بج رنگی تیم بازیکن (`.sb-step-actor-badge.is-ct`/`.is-t`) و پیوند دوطرفهٔ شناسهٔ توکن در مراحل اجرا (`strat_fullscreen 5/5`، `strat_compare_mode 4/4`، `strat_coach_hitl 4/4`، `strat_ux_png_legend 4/4`، `coach_strat_before_after 8/8`، `strat_phase5_security 7/7`، `strat_schema_v2 7/7`، `strat_bounds_parity 5/5`، `coach_action_card 7/7`، `strat_open_handoff 5/5`، `v8_strat_compiler 13/13`، `v8_spatial_validator 13/13`، `coach_master_prompt 10/10`، `coach_prompt_golden 11/11`، `tactical_nav 23/23`، `nav_all_maps 11/11`، `smoke 254/254`، `redteam 43/43`، `firestore.rules 14/14`، `i18n:check`، `lint 149 JS`) | ✅ انجام‌شده |
| ۱۳ | `8.1.13` | ۴ | بازطراحی ۱۲ آیکون تخصصی خطی `SVG` در `getStratToolIconSvg` (`pan` دست باز، `smoke` کپسول دودزا با حلقه، `flash` بدنهٔ فلش‌بنگ با جرقه، `molotov` بطری آتشین، `he` نارنجک تخم‌مرغی شبکه‌ای، `utility_vector` قوس سهموی پرتاب با حلقهٔ فرود، `sightline` مخروط دید با کراس‌هیر، `token` شبح بازیکن داخل دایره، `arrow` فلش خمیده با مبدأ، `text` پین نقشه، `select` پیکان، `eraser` پاک‌کن زاویه‌دار) + `title`/`aria-label` دوزبانه در حالت عادی و تمام‌صفحه + `.sb-tool-svg` و `:focus-visible` در `lineups.css`/`lobby.css` (`strat_fullscreen 6/6`، `strat_compare_mode 4/4`، `strat_coach_hitl 4/4`، `strat_ux_png_legend 4/4`، `strat_phase5_security 7/7`، `smoke 254/254`، `redteam 43/43`، `firestore.rules 14/14`، `i18n:check`، `lint 149 JS`) | ✅ انجام‌شده |
| ۱۴ | `8.1.14` | ۵ | ساخت تست رگرسیون طلایی `v8_1_incident_scene_integrity_test.mjs` (`Nuke R6` + `Anubis` + `Mirage OT`) همراه رفع ایزوله‌سازی طبقه در `collectRoundUtilityForMoment` و قفل `Regression [186]` در `smoke_contract_test.mjs` (`v8_1_incident_scene_integrity 7/7`، `v8_1_incident_frame 7/7`، `v8_scene_grounding 12/12`، `v8_spatial_validator 13/13`، `v8_strat_compiler 13/13`، `strat_fullscreen 6/6`، `coach_strat_before_after 8/8`، `smoke 255/255`، `redteam 43/43`، `firestore.rules 14/14`، `i18n 3573/222`، `lint 149 JS`) | ✅ انجام‌شده |
| ۱۵ | `8.1.15` | ۵ | ارتقای سرویس‌ورکر به **`cs2-lobby-pwa-v215`** با پوشش ۱۰۰٪ دارایی‌های JS/CSS/JSON (`0` دارایی ثبت‌نشده)، رفع بودجهٔ کاراکتری `v8_handoff_wiring_test.mjs` برای `incidentFrame` و عبور کامل گیت تأیید (`63/63` فایل تست، `smoke 255/255`، `redteam 43/43`، `firestore.rules 14/14`، `i18n 3573/222`، `lint 149 JS`، `compile_applet`، `lint_applet`) | ✅ انجام‌شده |
| ۱۶ | `8.1.16` | ۵ | همگام‌سازی مستندات (`STATUS.md`، `PROJECT_MAP.md`، `DOCS_INDEX.md`، `AGENTS.md`) و بایگانی رسمی `V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md` و `V8_1_GOLDEN_CASE_NUKE_R6.md` در `docs/archive/` (`i18n 3573/222`، `smoke 255/255`، `redteam 43/43`، `firestore.rules 14/14`، `lint 149 JS`) | ✅ انجام‌شده |

---

## ۶. پیوند به آینده (`v8.2` — خارج از محدودهٔ `v8.1`)

برای سبک نگه داشتن پروژه در `v8.1`، **درک سه‌بعدی واقعی (Line-of-Sight با `.tri` / BVH یا `awpy-data`)** فعلاً خارج از این زیرسند نگه داشته می‌شود و می‌تواند در آینده به‌عنوان **`v8.2`** به‌صورت یک ماژول کاملاً اختیاریِ **فقط سمت سرور** (بدون سنگین کردن مرورگر/موبایل کاربر) اضافه شود تا بررسی دقیق برخورد خط دید با جعبه‌ها و نیم‌دیوارها را تکمیل کند.
