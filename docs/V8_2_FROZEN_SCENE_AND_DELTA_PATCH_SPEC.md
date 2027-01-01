# زیرسند توسعهٔ `v8.2`: صحنهٔ واقعی فریز‌شده، هویت واقعی بازیکنان و اصلاح حداقل‌تغییر مربی هوشمند (`Frozen Real Scene & Minimal Delta Patch`)

> **وضعیت سند:** ⬜ **آمادهٔ اجرا (`v8.2` — برنامه‌ریزی‌شده)** · **پیشرفت کل: `۰ / ۲۱ ✅`** (۵ فاز اصلی · ۱۰ گام اصلی · ۲۱ اقدام عملی)  
> **اقدام بعدی:** **`8.2.1`** — طراحی و پیاده‌سازی الگوریتم مشترک پنجرهٔ زمانی تطبیقی (`adaptiveWindow`) و گارد نبود فریم بازپخش در `matches-data.js`  
> **سند بالادستی و مراجع:** [`/STATUS.md`](../STATUS.md) · [`/AGENTS.md`](../AGENTS.md) · [`/docs/PROJECT_MAP.md`](./PROJECT_MAP.md) · [`/docs/DOCS_INDEX.md`](./DOCS_INDEX.md) · [`/docs/CODING_CONVENTIONS.md`](./CODING_CONVENTIONS.md) · [`/docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md`](./archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md)  
> **اسناد مکمل همین نسخه:** [`./V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md`](./V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md) · [`./V8_2_GOLDEN_E2E_NUKE_R6.md`](./V8_2_GOLDEN_E2E_NUKE_R6.md)  
> **مبنای فعلی روی دیسک:** `COACH_MASTER_PROMPT_VERSION = '8.1.0'` (هدف: **`'8.2.0'`**) · `INSIGHTS_ANALYZER_VERSION = '7.0.0'` · `STRAT_SCHEMA_V2_VERSION = '2.0.0'` (`v2.1`) · سرویس‌ورکر **`cs2-lobby-pwa-v215`** (هدف: ارتقا در پایان فاز ۵)

---

## ۰. قانون غیرقابل‌مذاکرهٔ ترتیب اجرا و ثبت پیشرفت (`Test-Before-Log Rule`)

> ⛔ **ممنوعیت مطلق ثبت پیش از تست (`No Speculative Logging`):**  
> هیچ دستیار هوش مصنوعی یا توسعه‌دهنده‌ای حق ندارد وضعیت یک اقدام را به `✅` تغییر دهد یا شمارندهٔ پیشرفت را بالا ببرد، **مگر پس از اتمام کامل چرخهٔ ۴مرحله‌ای زیر**:
> 1. پیاده‌سازی کامل دقیقاً یک اقدام عملی اتمی مطابق فایل‌ها و `DoD` همان اقدام.
> 2. اجرای واقعی تست‌های اطمینان‌بخش ذکرشده برای همان اقدام و مشاهدهٔ خروج `0` بدون خطا.
> 3. ثبت تیک `✅`، خلاصهٔ نتیجه و به‌روزرسانی «اقدام بعدی» در بخش ۵ همین سند **تنها پس از** سبزشدن واقعی تست‌ها.
> 4. در صورت شکست حتی یک تست، وضعیت اقدام همچنان `⬜` می‌ماند تا علت ریشه‌ای برطرف شود.

---

## ۱. مشکلات موجود و ریشه‌یابی فنی (خط مبنای واقعی پس از `v8.1`)

پس از آپلود مجدد دموی مرجع **`de_nuke`** و بررسی صحنهٔ طلایی **راند ۶ (`r6:e77` — `MISSED_TRADE_OPPORTUNITY` در `Trophy`)** روی تخته تاکتیک، ممیزی کامل زنجیرهٔ `دمو → تب اشتباهات → هوش مصنوعی → تخته تاکتیک` نشان داد با وجود سبز بودن تست‌های واحد `v8.1`، **۷ نقص ریشه‌ای واقعی** در محصول باقی مانده است:

1. **عدم هیدراتاسیون اجباری `replay.bin.gz` پیش از اکشن‌های تب اشتباهات:**
   - در `/demo-extractor/node_pipeline.mjs` (تابع `stripSnapshotsForSlimDeep`، خط `13714`) آرایهٔ `snapshots_by_player` برای سبک‌شدن از `deep.json` حذف و به `replay.bin.gz` منتقل می‌شود.
   - در `/public/js/pages/matches.js:1261-1285` (`loadMatchDemoDocs`) هیدراتاسیون فقط به‌صورت مشروط انجام و خطاهایش بی‌صدا بلعیده می‌شود؛ همچنین کلیک روی `[data-mistake-strat]` (`matches.js:2185`) و `[data-mistake-ask]` (`matches.js:2099`) قبل از ساخت صحنه هیچ تضمینی روی هیدراته‌بودن `snapshots_by_player` نمی‌گیرند. در نتیجه `buildIncidentFrameWindow` (`matches-data.js:2753-2754`) فوراً `null` برمی‌گرداند.
2. **خواندن فیلدهای ناموجود رویداد کیل در کلاینت (`Fallback` جعلی ۱نفره):**
   - استخراجگر در رویداد `kill` (تأییدشده روی `r6:e77`) مختصات **قاتل** را در `ev.radar_position`/`ev.position`، مختصات **قربانی** را در `ev.target_radar_position`/`ev.target_position` و هم‌تیمی نزدیک را در `ev.data.support_teammate_ids` ذخیره می‌کند.
   - اما `/public/js/pages/matches/matches-data.js` در `buildMistakeSceneSnapshot` (`2979`) و `buildMistakeStratHandoffDraft` (`3300`) به دنبال فیلد ناموجود `linkedEv?.attacker_radar_position` می‌گردد → `attackerPos` همیشه `null` می‌شود، فقط یک توکن عمومی `T1` بدون `yawDeg`، بدون قاتل و بدون هم‌تیمی تریدر تولید می‌شود و باز هم پرچم `hasRealSnapshot: true` صادر می‌گردد.
3. **کوری کامل مسیر مستقیم تخته تاکتیک (`POST /api/ai/compile-strat-handoff`):**
   - `matches.js:692-703` نه `incidentFrame`، نه `roundEvents` و نه `deepDoc` را به `/api/ai/compile-strat-handoff` می‌فرستد.
   - `/server/routes/ai.routes.js:2731` تابع `synthesizeAndCompileStratHandoff` را با `deepDoc = null` و `incidentFrame = undefined` صدا می‌زند و اصلاً از هوش مصنوعی برای تحلیل آن صحنه استفاده نمی‌کند.
   - سپس `buildGroundedBeforeScene` (`/server/services/ai-tools/scene-grounding.js:2529-2588`) در اولویت ۲ (`tryBuildFromLiveSnapshot` خط `1525`) همان اسنپ‌شات ۱نفرهٔ شکسته را می‌پذیرد و به اولویت‌های بعدی اجازهٔ اجرا نمی‌دهد.
4. **حرکت کور به سمت قاتل و حذف `hold_angle` (`مراحل اجرا (1)`):**
   - در `/server/services/ai-tools/strat-handoff-compiler.js:281-282` وقتی `Before` فقط `[T1]` دارد (`nearestEnemy === null`)، مسیر پیشنهادی با قاعدهٔ کور مرکز نقشه (`x > 512 ? -1 : 1`, `y > 512 ? -0.6 : 0.6`) محاسبه می‌شود؛ برای `Trophy` (`471.8, 504.7`) بردار برابر `(+1, +0.6)` شده و `T1` دقیقاً به سمت قاتل `CT` (`shurdaslakt` روی `526.3, 560.7`) فرستاده می‌شود.
   - هم‌زمان `hold_angle` بدون `targetActorId` توسط `strat-compiler.js:889-897` (`HOLD_ANGLE_TARGET_REQUIRED`) حذف می‌شود و `مراحل اجرا (1)` باقی می‌ماند، در حالی که `enrichCompiledSuggestedScene` (`strat-compiler.js:1644-1691`) یک مخروط دید نارنجی خودکار هم‌جهت با همان مسیر غلط می‌سازد.
5. **نشت ۳ اسموک بی‌ربط/منقضی در `Before` و `After`:**
   - `/public/js/pages/matches/matches-data.js:3117-3156` (و کدهای هم‌ارز در `/public/radar-map.js:4848` و `/public/js/components/strat-board-state.js:1535`) روی `utility_throws` تا ۱۸ ثانیه (`64 * 18`) بدون چک کردن `end_tick` خاموش‌شدن و بدون فیلتر نزدیکی مکانی/طبقه‌ای جمع‌آوری می‌کنند.
   - سپس `tryBuildFromLiveSnapshot` (`scene-grounding.js:1668-1684`) آن‌ها را بدون فیلتر وارد `Before` کرده و `enrichCompiledSuggestedScene` همان‌ها را به `After` هم کپی می‌کند.
6. **نادیده‌گرفتن هویت واقعی، نقش و رنگ تیم در رندرر `Before` و نمایش کدهای مبهم `T1`/`CT1`:**
   - در `/public/js/components/strat-board.js`، توابع `renderSingleItemMarkup` (`1512-1591`) و `drawItems2D` (`1750-2031`) تمام توکن‌های `Before` را یکسان (دایره تیره + خط‌چین صورتی + فقط کد `T1`/`CT1`) رسم می‌کنند و `role_tag`، `display_name`، تفکیک رنگی CT/T و نشان قربانی/قاتل/تریدر را در `Before` نادیده می‌گیرند.
   - در مراحل اجرا و متن راهنما نیز استفاده از کدهای مبهم `T1`/`T2`/`CT1` خوانایی تاکتیکی را کاهش می‌دهد.
7. **تست‌های «سبز کاذب» (`False-Green`) در `v8.1`:**
   - `v8_1_incident_scene_integrity_test.mjs` و `v8_visual_coach_audit_test.mjs` مستقیماً روی `deep` استریپ‌نشده یا فریم دست‌ساز اجرا شدند و `v8_handoff_wiring_test.mjs` از یک `liveSnap` ساختگی ۳نفره استفاده کرد؛ بنابراین هیچ تستی جریان واقعی **`slim deep` + `replay.bin.gz` + `buildMistakeSceneSnapshot` + دکمهٔ مستقیم تخته تاکتیک + رندر نام/نقش** را راستی‌آزمایی نکرد.

---

## ۲. اهداف و تصمیم‌های قفل‌شدهٔ محصول (`v8.2 Product Decisions`)

تمامی تصمیم‌های زیر مستقیماً توسط مالک محصول تأیید شده و در تمام فازهای `v8.2` غیرقابل‌تغییر هستند:

1. **اسامی واقعی بازیکنان به‌جای کدهای مبهم (`Real Names + Role Emblem`):**
   - روی نقشه (`Before`، `After`، مقایسه، PNG)، داخل دایرهٔ هر بازیکن **نشان نقش** (`victim` / `killer` / `trade_candidate` / `ally` / `enemy`) قرار می‌گیرد و **نام واقعی بازیکن** زیر دایره نمایش داده می‌شود.
   - در مخروط‌های دید، راهنمای نقشه و پنل **مراحل اجرا** نیز نام واقعی بازیکن مرجع اصلی است (نه `T1`/`CT1`).
   - تفکیک رنگی **T** (کهربایی) و **CT** (آبی) در **هر دو** حالت `Before` و `After` برقرار است.
2. **ممنوعیت حدس و بازسازی جعلی `Before` (`Strict Frozen Real Scene`):**
   - حالت `Before` صرفاً مثل یک **اسکرین‌شات فریز‌شده از بازپخش واقعی** با مکان دقیق و زاویه دید (`yaw`) واقعی بازیکنان درگیر رسم می‌شود.
   - اگر دموی قدیمی فاقد فایل بازپخش کامل (`snapshots_by_player` / `replay.bin.gz`) باشد، **هیچ صحنهٔ تک‌نفره یا حدسی ساخته نمی‌شود**؛ سیستم خطای صریح نشان داده و کاربر را به **آپلود مجدد دمو** راهنمایی می‌کند.
3. **بازیکنان درگیر + پنجرهٔ زمانی تطبیقی رویدادمحور (`Adaptive Causal Window`):**
   - روی بوم `Before` و `After` همچنان **فقط بازیکنان درگیر صحنه** نمایش داده می‌شوند.
   - به‌جای یک بازهٔ ثابت برای تمام صحنه‌ها، بازهٔ قبل، حین و بعد از حادثه به‌صورت **تطبیقی بر اساس نوع اشتباه و زنجیرهٔ علّی واقعی** محاسبه می‌شود (جزئیات دقیق و فرمول در [`V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md`](./V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md)).
4. **مدل «وصلهٔ حداقل‌تغییر» (`Minimal Delta Patch`) به‌جای بازسازی صحنه:**
   - در حالت `After`، هوش مصنوعی **حق بازسازی صحنه از پایه را ندارد**.
   - هوش مصنوعی با دریافت پنجرهٔ تطبیقی (قبل/حین/بعد) فقط **اصلاحات کلیدی و محدود تیم خودی** (`move_friendly`, `reaim_friendly`, `use_owned_utility`, `hold_timing`) را به‌صورت `Delta Patch` برمی‌گرداند؛ سرور `Before` فریز‌شده را عیناً کپی می‌کند و فقط همین وصله‌های تأییدشده را اعمال می‌کند.
5. **۴ قفل غیرقابل‌تغییر واقعیت صحنه (`Immutable Reality Locks`):**
   - **قفل ۱ — موجودی واقعی (`Locked Inventory`):** هیچ نارنجکی خارج از موجودی واقعی ثبت‌شده در دست/جیب همان بازیکن خودی در آن لحظه قابل تجویز نیست.
   - **قفل ۲ — وضعیت لحظه‌ای زمین (`Locked Active World State`):** اسموک، مولوتف/آتش، بمب و یوتیلیتی واقعاً فعال در تیک صحنه ثابت و غیرقابل‌حذف/تغییر است.
   - **قفل ۳ — بازیکنان تیم حریف (`Locked Opponents`):** جای‌گیری، مسیر حرکت و زاویه دید تیم حریف مطلقاً قابل ویرایش نیست.
   - **قفل ۴ — هندسه و موانع مپ (`Locked Map Geometry`):** دیوارها، باکس‌ها، درها، طبقات و شبکهٔ پیاده‌روی ثابت هستند؛ تمام حرکت‌ها باید کاملاً پیاده‌رو (`A*`) باشند.
6. **راهبرد هوشمند روی `MISSED_TRADE_OPPORTUNITY`:**
   - مربی بر اساس بازهٔ واقعی قبل و پس از مرگ (`-5s .. +5.5s`) یکی از دو اصلاح مجاز **پیشگیری از مرگ قربانی** یا **بهبود حرکت/زاویهٔ هم‌تیمی تریدر** (یا ترکیب محدودِ منطقی هر دو روی تیم خودی) را انتخاب می‌کند.
7. **تحلیل مستقیم هوش مصنوعی روی دکمهٔ تخته تاکتیک:**
   - با کلیک مستقیم روی `[data-mistake-strat]`، **تحلیل مستقیم هوش مصنوعی روی بازهٔ واقعی فریز‌شده** اجرا می‌شود تا `After` مستقیماً از تحلیل همان صحنه تولید گردد.
   - در صورت نبود سهمیه، نبود کلید یا خطای موقت شبکه، **هیچ فلش کور به سمت مرکز نقشه رسم نمی‌شود**؛ صحنهٔ واقعی `Before` باز می‌شود و پیام راهنمای دوزبانه نمایش داده می‌شود.

---

## ۳. خطوط قرمز فنی و امنیتی `v8.2`

- **جداسازی کامل `solo_pro` و کلاب ۵v۵:** تمام مسیرهای جدید/ویرایش‌شده از `definePolicyRoute` (`route-policy.js`)، `input-guard.js` و `ownership-guard.js` عبور می‌کنند؛ هیچ داده یا نامی از کلاب به کاربران عمومی نشت نمی‌کند.
- **حفظ حریم خصوصی `Google Drive` و صفر راز:** کل فایل `replay.bin.gz` هرگز به سرور آپلود نمی‌شود؛ فقط برش تطبیقی کوتاه و کنترل‌شده (`<= 64 KB`, `<= 12s`) از حافظهٔ RAM مرورگر به سرور ارسال می‌شود.
- **سایهٔ کامل دوزبانه‌سازی (`fa`/`en`) و امنیت DOM:** تمام کلیدهای خطا، نقش، برچسب‌های قفل و مراحل اجرا هم‌زمان در `/public/i18n/i18n.js` و `/server/locales/registry.js` اضافه می‌شوند؛ نام‌های واقعی بازیکنان در HTML/SVG همیشه با `esc()` پاک‌سازی می‌شوند و هیچ `window.alert`/`confirm`/`open` افزوده نمی‌شود.
- **الگوی Barrel، صفر چرخه و PWA:** ساختار ماژول‌ها حفظ می‌شود؛ پس از هر تغییر یا افزودن فایل در `/public/js/`، فهرست `CORE_ASSETS` و مقدار `CACHE_NAME` در `/public/sw.js` ارتقا می‌یابد.
- **محدودیت سخت `Zero Speculative Patching`:** هیچ داده‌ای با `0` یا `hasRealSnapshot: true` جعلی پر نمی‌شود؛ فقدان بازپخش، فقدان موجودی یا خطای هوش مصنوعی همیشه صریح و صادقانه گزارش می‌شود.

---

## ۴. نقشهٔ اجرایی دقیق (۵ فاز اصلی · ۱۰ گام اصلی · ۲۱ اقدام عملی)

---

### فاز ۱ — دروازهٔ واقعیت `Before`، پنجرهٔ تطبیقی و حذف آلودگی اسموک (`8.2.1` – `8.2.5`)

#### گام `1.1` — استخراج پنجرهٔ تطبیقی واقعی و اجبار هیدراتاسیون بازپخش
- #### اقدام `8.2.1` — طراحی تابع محاسبهٔ بازهٔ زمانی تطبیقی (`resolveAdaptiveIncidentWindow`) و نمونه‌برداری کلیدفریم‌محور
  - **فایل‌های هدف:** `/public/js/pages/matches/matches-data.js` (حوالی `buildIncidentFrameWindow` خطوط `2728-2841`) · ارجاع قرارداد: [`V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md`](./V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md).
  - **شرح تغییر:**
    1. افزودن تابع خالص `resolveAdaptiveIncidentWindow(mistakeOrMoment, rawRound, anchorTick, rate)` با قواعد نوع‌محور: `MISSED_TRADE_OPPORTUNITY` (`[-5s..+5.5s]`), `FATAL_TEAM_FLASH`/`BAD_UTILITY` (`throw-4s .. detonate+2s`), `ISOLATED_DEATH`/`DRY_PEEK` (`[-5s..+2s]`), `ACTIVE_SMOKE_MOLOTOV` (سقف `-10s..+2s`) و قید سخت `freeze_time <= windowStart`, `windowEnd <= round_end_tick`, طول کل **`<= 12s`**.
    2. ارتقای `buildIncidentFrameWindow` به نمونه‌برداری کلیدفریم‌محور (حفظ اجباری فریم شروع، پرتاب/انفجار یوتیلیتی مرتبط، آسیب/فلش، `anchor-1s`، **فریم فریز دقیق `anchorTick`**، انتهای پنجره و فریم‌های یکنواخت میانی) با حفظ سقف **`<= 64 KB`** و ثبت فیلدهای `window_reason`, `window_before_sec`, `window_after_sec`, `causal_events[]`, `is_frozen_snapshot: true`.
  - **تست اطمینان‌بخش و `DoD`:** توسعهٔ `/demo-extractor/tests/v8_1_incident_frame_test.mjs` (یا تست جدید `v8_2_adaptive_window_test.mjs`)؛ بررسی دقیق بازهٔ `[-5s..+5.5s]` روی `MISSED_TRADE_OPPORTUNITY`، رعایت سقف `12s` و `64 KB`، و وجود فریم دقیق `anchorTick`.

- #### اقدام `8.2.2` — اجبار هیدراتاسیون `replay.bin.gz` و دروازهٔ خطای «آپلود مجدد دمو» در تب اشتباهات
  - **فایل‌های هدف:** `/public/js/pages/matches.js` (توابع `loadMatchDemoDocs` خط `1261`، کلیک `[data-mistake-ask]` خط `2099`، کلیک `[data-mistake-strat]` خط `2185` و `openStratBoardFromMatchHandoff` خط `497`) · `/public/i18n/i18n.js`.
  - **شرح تغییر:**
    1. افزودن هلپر داخلی `ensureReplayReadyForMistake(matchObj)` که چک می‌کند آیا `hasEmbeddedReplaySnapshots(localState.deepDoc)` برقرار است؛ اگر نبود و فایل بازپخش در Drive/کلاب موجود است، `ensureMatchReplayHydrated` را `await` می‌کند.
    2. در صورت نبود `replayFileId`، خطای هیدراتاسیون یا خالی‌ماندن `snapshots_by_player` برای آن راند، عملیات ساخت صحنه متوقف می‌شود و پیام واضح دوزبانه (`replayRequiredForStratBoardTitle` / `replayRequiredForStratBoardBody`) با راهنمای **آپلود مجدد دمو** (درون‌برنامه‌ای، بدون `alert`/`confirm`) نمایش داده می‌شود.
  - **تست اطمینان‌بخش و `DoD`:** تست واحد/قراردادی تأیید می‌کند روی `slim deep` بدون فریم، هیچ درخواست ساخت تخته تاکتیک با صحنهٔ جعلی ارسال نمی‌شود و روی `deep` دارای `replay.bin.gz` ابتدا هیدراتاسیون `await` می‌شود.

#### گام `1.2` — اصلاح نگاشت رویداد کیل، فیلتر سخت یوتیلیتی و سخت‌سازی `live_snapshot`
- #### اقدام `8.2.3` — اصلاح نگاشت فیلدهای واقعی رویداد کیل و نقش‌ها در `matches-data.js`
  - **فایل‌های هدف:** `/public/js/pages/matches/matches-data.js` (`buildMistakeSceneSnapshot` خطوط `2847-3180`، به‌ویژه `2974-3015`؛ و `buildMistakeStratHandoffDraft` خطوط `3181-3595`، به‌ویژه `3295-3375`).
  - **شرح تغییر:**
    1. اصلاح استخراج مختصات: **قاتل** از `linkedEv?.radar_position || linkedEv?.position`، **قربانی** از `linkedEv?.target_radar_position || linkedEv?.target_position || m.radar_position`، و **هم‌تیمی‌های تریدر** از `linkedEv?.data?.support_teammate_ids` و `m.player_ids` (با حذف کامل خواندن فیلد ناموجود `attacker_radar_position`).
    2. حذف کامل تولید صحنهٔ جعلی ۱نفره با `hasRealSnapshot: true`؛ این پرچم فقط زمانی `true` است که فریم واقعی `snapshots_by_player` برای تیک حادثه همراه `yaw` واقعی بازیکنان درگیر وجود داشته باشد.
    3. الصاق صریح `display_name`, `player_id`, `role_tag` (`victim`, `killer`, `trade_candidate`, `involved_ally`, `involved_enemy`), `side` قطعی و `inventory` به هر بازیکن.
  - **تست اطمینان‌بخش و `DoD`:** اجرای `buildMistakeSceneSnapshot` روی دادهٔ واقعی `Nuke R6` (`r6:e77`) → مکان `shurdaslakt` روی `(526.3, 560.7)` (`CT`, `killer`)، مکان `Cpt.Benny14` روی `(471.8, 504.7)` (`T`, `victim`)، و هم‌تیمی نزدیک (`T`, `trade_candidate`)؛ روی `slim deep` بدون فریم → `hasRealSnapshot: false`.

- #### اقدام `8.2.4` — جایگزینی فیلتر یوتیلیتی ۱۸ثانیه‌ای کلاینت با فیلتر واقعی `end_tick` + شعاع صحنه + طبقه
  - **فایل‌های هدف:** `/public/js/pages/matches/matches-data.js` (خطوط `3117-3156`) · `/public/js/components/strat-board-state.js` (خطوط `1535-1595`) · `/public/radar-map.js` (خطوط `4848-4895`).
  - **شرح تغییر:**
    1. خواندن `end_tick` / `expire_tick` واقعی از رویدادهای `smoke`/`fire` داخل `rawRound.events` برای هر `utility_throw` (به‌جای پنجرهٔ کور `dTick + 64 * 18`).
    2. برای `flashbang`/`hegrenade`/`decoy` فقط پنجرهٔ `[anchorTick - 3s .. anchorTick + 0.5s]` و برای `smoke`/`molotov`/`incendiary` فقط بازهٔ `throw_tick <= anchorTick <= end_tick` مجاز باشد.
    3. اعمال فیلتر هم‌طبقه‌ای (`level`) و شعاع فضایی نزدیک بازیکنان درگیر تا اسموک‌های دور و بی‌ربط وارد `activeUtility` نشوند.
  - **تست اطمینان‌بخش و `DoD`:** روی `Nuke R6` در تیک `43196`، هر ۳ اسموک مزاحم و `r6:u5`/`r6:u2` منقضی‌شده در خروجی `matches-data.js`، `strat-board-state.js` و `radar-map.js` حذف می‌شوند.

- #### اقدام `8.2.5` — سخت‌سازی گارد سرور برای رد اسنپ‌شات ناقص و یوتیلیتی تاییدنشده
  - **فایل‌های هدف:** `/server/services/ai-tools/scene-grounding.js` (`tryBuildFromLiveSnapshot` خطوط `1525-1739` و `buildGroundedBeforeScene` خطوط `2529-2588`) · `/server/middleware/input-guard.js`.
  - **شرح تغییر:**
    1. پذیرش فیلدهای جدید پنجرهٔ تطبیقی (`window_reason`, `causal_events[]`, `is_frozen_snapshot`) در `input-guard.js` با اعتبارسنجی سقف طول و نوع داده.
    2. در `buildGroundedBeforeScene`: وقتی `isFrozenStrictMode` فعال است (درخواست‌های `v8.2` از دمو)، اولویت ۱ فقط `incidentFrame` واقعی دارای `yaw` و مختصات کامل بازیکنان درگیر است؛ در نبود آن کد صریح `REPLAY_FRAMES_REQUIRED` برمی‌گردد و هرگز به fallback یک‌نفره یا حدسی سقوط نمی‌کند.
    3. در `tryBuildFromLiveSnapshot`: رد اسنپ‌شات ۱نفره برای خطاهای تیمی/دوئلی (`MISSED_TRADE_OPPORTUNITY`، `UNTADED_*`) و جلوگیری از کپی کور `snap.activeUtility` بدون اعتبارسنجی زمانی (`end_tick`) و فضایی/طبقه‌ای.
  - **تست اطمینان‌بخش و `DoD`:** `v8_scene_grounding_test.mjs` با پوشش سناریوی رد اسنپ‌شات ۱نفره، رد اسموک منقضی، و بازگشت `REPLAY_FRAMES_REQUIRED` در نبود `incidentFrame` سبز شود.

---

### فاز ۲ — قرارداد `Delta Patch` و ۴ قفل غیرقابل‌تغییر (`8.2.6` – `8.2.9`)

#### گام `2.1` — تعریف اسکیمای `Delta Patch` و موتور اعمال وصله روی کپی `Before`
- #### اقدام `8.2.6` — افزودن اسکیما و اعتبارسنجی `deltaPatch` + ساختار ۴ قفل غیرقابل‌تغییر
  - **فایل‌های هدف:** `/server/services/ai-tools/delta-patch-validator.js` (ماژول جدید بدون چرخه با الگوی ESM پروژه) · `/demo-extractor/strat_schema_v2.mjs` (ثبت فیلدهای اختیاری `locked: true` و `patch_source: 'ai_delta'`).
  - **شرح تغییر:**
    1. تعریف دقیق ساختار `deltaPatch` شامل آرایهٔ عملیات محدود روی تیم خودی:
       - `move_friendly` (`player_id`, `display_name`, `from` [محاسبه‌شده از `Before`], `to`, `level`, `reason`)
       - `reaim_friendly` (`player_id`, `display_name`, `target_enemy_id` یا `choke_point_id`, `fov_deg`, `reason`)
       - `use_owned_utility` (`player_id`, `display_name`, `grenade`, `to`, `throw_style`, `reason`)
       - `hold_timing` (`player_id`, `display_name`, `wait_sec`, `reason`)
    2. ساخت تابع `buildImmutableLocksSnapshot(groundedBefore)` که ۴ فهرست قفل‌شده را تولید می‌کند: `lockedOpponents[]`, `lockedInventoriesByPlayerId`, `lockedActiveWorldElements[]`, `mapGeometryMeta`.
  - **تست اطمینان‌بخش و `DoD`:** تست واحد `delta_patch_validator_test.mjs` (جدید) قرارداد ساخت `deltaPatch` و ۴ قفل غیرقابل‌تغییر را تأیید کند.

- #### اقدام `8.2.7` — اعمال قطعی ۴ قفل غیرقابل‌تغییر و رد هر تغییر غیرمجاز (`Lock Enforcement`)
  - **فایل‌های هدف:** `/server/services/ai-tools/delta-patch-validator.js` · `/server/services/ai-tools/spatial-validator.js`.
  - **شرح تغییر:**
    1. رد قطعی هر پچ که `player_id` آن در `lockedOpponents` باشد (`LOCKED_OPPONENT_VIOLATION`).
    2. رد قطعی هر `use_owned_utility` که نارنجکش در `lockedInventoriesByPlayerId[player_id]` وجود نداشته باشد یا موجودی `unverified` باشد (`UTILITY_NOT_IN_INVENTORY` / `UTILITY_INVENTORY_UNVERIFIED_BLOCKED`).
    3. رد قطعی هر پچ که عناصر قفل‌شدهٔ صحنه (اسموک/مولوتف/بمب فعال) را حذف یا جابه‌جا کند (`LOCKED_WORLD_STATE_VIOLATION`).
    4. عبور تمام `move_friendly` از `tactical_nav.mjs` (`A*` + `Nav-Grid`) و رد/مسیریابی مجدد در برخورد با دیوار و موانع؛ و اعتبارسنجی `reaim_friendly` نسبت به `occlusion_walls` و تهدید واقعی (`shurdaslakt` یا دهانهٔ مسیر `A*`).
  - **تست اطمینان‌بخش و `DoD`:** تست واحد تأیید کند پچ مخرب روی `shurdaslakt`، پچ فلش ناموجود، و پچ حذف اسموک فعال همگی با کد خطای صریح رد می‌شوند و صحنهٔ اصلی تغییر نمی‌کند.

#### گام `2.2` — جایگزینی بازسازی `After` با اعمال حداقل‌تغییر روی کپی `Before`
- #### اقدام `8.2.8` — ارتقای `strat-compiler.js` به اعمال مستقیم `Delta Patch` روی کپی دست‌نخوردهٔ `Before`
  - **فایل‌های هدف:** `/server/services/ai-tools/strat-compiler.js` (`compileStratDiagramToolCall` خطوط `1750-2045` و `enrichCompiledSuggestedScene` خط `1539`).
  - **شرح تغییر:**
    1. افزودن تابع `applyDeltaPatchToFrozenScene({ groundedBefore, deltaPatch, mapInfo, effectiveLevel, locale })` که ابتدا **کپی کامل `Before`** (تمام بازیکنان درگیر با نام واقعی، نقش، `side`, `yaw`, و فقط یوتیلیتی واقعاً فعال) را به عنوان پایهٔ `layers.suggested` قرار می‌دهد.
    2. اعمال صرفاً پچ‌های معتبر روی توکن‌های خودی (حفظ خط‌چین مبدأ→مقصد برای بازیکن جابه‌جاشده، قفل‌کردن `locked: true` روی حریفان و یوتیلیتی فعال لحظه‌ای).
    3. تضمین تولید `coaching_summary.steps[]` با **نام واقعی بازیکن (`display_name`)**، **نقش** و **اعداد قفل‌شدهٔ فیزیک CS2** (`UNITS_PER_METER = 39.3701`, `225 u/s`)؛ حذف fallback جهت‌یابی کور مرکز نقشه از این مسیر.
  - **تست اطمینان‌بخش و `DoD`:** خروجی `After` روی `Nuke R6` دارای تمام بازیکنان درگیر `Before` است، موقعیت و `yaw` قاتل (`shurdaslakt`) دقیقاً ثابت مانده و هیچ مخروط دید نارنجی بی‌هدف یا مسیر به سمت قاتل ساخته نمی‌شود.

- #### اقدام `8.2.9` — حذف fallback کور جهت مرکز مپ از `strat-handoff-compiler.js`
  - **فایل‌های هدف:** `/server/services/ai-tools/strat-handoff-compiler.js` (خطوط `262-366`).
  - **شرح تغییر:**
    1. حذف منطق کور `prefDx = snappedStart.x > 512 ? -1 : 1` و `prefDy = snappedStart.y > 512 ? -0.6 : 0.6` برای هر صحنهٔ `grounded`.
    2. پاک‌سازی این ماژول به عنوان **تنها پل تبدیل/کامپایل سازگار به عقب**؛ در مسیر جدید `v8.2`، تولید پیشنهاد صرفاً از `Delta Patch` هوش مصنوعی انجام می‌شود و در صورت نبود `Delta Patch`، خروجی فقط `Before` فریز‌شده همراه وضعیت `ai_patch_unavailable` (بدون پیشنهاد حرکت حدسی) برمی‌گردد.
  - **تست اطمینان‌بخش و `DoD`:** در نبود پاسخ AI یا `nearestEnemy === null`، هیچ فلش حرکتی به سمت `(526, 560)` یا مرکز نقشه رسم نمی‌شود.

---

### فاز ۳ — اتصال مستقیم هوش مصنوعی به دکمهٔ تخته تاکتیک و مستر پرامپت `v8.2.0` (`8.2.10` – `8.2.13`)

#### گام `3.1` — ارتقای مستر پرامپت و ابزار ساختاریافتهٔ مربی به `v8.2.0`
- #### اقدام `8.2.10` — بازنویسی قواعد `v8.2.0` در `coach-master-prompt.js` و ابزار `propose_tactical_delta`
  - **فایل‌های هدف:** `/server/services/ai-context/coach-master-prompt.js` (ارتقا از `'8.1.0'` به **`'8.2.0'`**) · `/server/services/ai-tools/registry.js` · `/server/services/ai-context/chat-context.js`.
  - **شرح تغییر:**
    1. افزودن بخش صریح «قرارداد ۴ قفل غیرقابل‌تغییر و `Delta Patch`» در هر دو نسخهٔ فارسی و انگلیسی مستر پرامپت.
    2. قید ویژه برای `MISSED_TRADE_OPPORTUNITY`: انتخاب هوشمند بین «پیشگیری از مرگ قربانی» یا «بهبود حرکت/زاویهٔ هم‌تیمی تریدر» بر اساس بازهٔ واقعی `[-5s..+5.5s]` و اشاره با **نام واقعی بازیکنان**.
    3. تعریف ابزار ساختاریافتهٔ `propose_tactical_delta` (یا ارتقای سازگار `draw_strat_diagram`) که فقط `deltaPatch[]` و `strategy_choice` (`prevent_victim_death` / `improve_trader_path` / `combined_friendly_fix`) را از مدل می‌پذیرد و **هر گونه بازنویسی `Before` یا تغییر حریف را ممنوع می‌کند**.
  - **تست اطمینان‌بخش و `DoD`:** `coach_master_prompt_test.mjs` و `coach_prompt_golden_test.mjs` به‌روزرسانی و سبز شوند (حفظ صفر نشت نام کلاب به `solo_pro`).

- #### اقدام `8.2.11` — ساخت سرویس سمت سرور تحلیل مستقیم هوش مصنوعی (`runDirectSceneDeltaAnalysis`)
  - **فایل‌های هدف:** `/server/services/ai-tools/direct-scene-coach.js` (ماژول جدید بدون چرخه) · `/server/routes/ai.routes.js` (مسیر `/api/ai/compile-strat-handoff` خط `2693`).
  - **شرح تغییر:**
    1. ارتقای `POST /api/ai/compile-strat-handoff` برای دریافت `incidentFrame` (پنجرهٔ تطبیقی)، `roundEvidence`، `mistakeCode`, `criticalMomentKind` و رعایت کامل سهمیه و BYOK موجود کاربر (همان الگوی `ai.interactions.create` و `mapByokUpstreamError` در `ai.routes.js`).
    2. فراخوانی مستقیم Gemini با `responseFormat`/ابزار `propose_tactical_delta` روی **بازهٔ واقعی فریز‌شده + ۴ قفل غیرقابل‌تغییر**.
    3. اجرای یک حلقهٔ کوتاه **`Self-Correction`** (حداکثر ۱ تلاش مجدد) فقط اگر پچ برگشتی یکی از ۴ قفل را نقض کرد.
    4. در خطای کلید/سهمیه/تایم‌اوت: برگرداندن `ok: true, beforeReady: true, aiPatchStatus: 'unavailable'` همراه `compiledBoardDoc` دارای **فقط `Before` واقعی فریز‌شده** و پیام راهنمای دوزبانه (بدون هیچ حرکت حدسی).
  - **تست اطمینان‌بخش و `DoD`:** تست واحد با mock upstream روی `/api/ai/compile-strat-handoff` بررسی می‌کند: (الف) `Delta Patch` معتبر روی `Before` اعمال می‌شود، (ب) پچ ناقض قفل اصلاح/رد می‌شود، (پ) نبود کلید/سهمیه فقط `Before` واقعی را بدون فلش جعلی برمی‌گرداند.

#### گام `3.2` — همگام‌سازی کامل کلاینت در هر دو مسیر تخته تاکتیک و چت مربی
- #### اقدام `8.2.12` — ارسال `incidentFrame` تطبیقی از `[data-mistake-strat]` و نمایش وضعیت بارگذاری/خطا
  - **فایل‌های هدف:** `/public/js/pages/matches.js` (خطوط `497-780` و `2185-2260`) · `/public/i18n/i18n.js`.
  - **شرح تغییر:**
    1. در `[data-mistake-strat]`: ابتدا `ensureReplayReadyForMistake` → سپس `buildIncidentFrameWindow` (پنجرهٔ تطبیقی) → ارسال همراه `coachSceneContext`, `mistakeCode`, `focusPlayerId`, `victimPlayerId`, `tradeCandidateIds` به `POST /api/ai/compile-strat-handoff`.
    2. نمایش وضعیت خوانای بارگذاری هنگام تحلیل هوش مصنوعی روی بازهٔ واقعی فریز‌شده و نمایش بنر شفاف در صورت `aiPatchStatus === 'unavailable'`.
    3. حذف شرط معیوب مقایسهٔ تعداد توکن `compGroundedTokens >= baseTokens` (`matches.js:711-747`) — سرور همیشه مرجع واحد `Before` و `After` است.
  - **تست اطمینان‌بخش و `DoD`:** بازبینی جریان کلاینت (و تست قرارداد) تأیید می‌کند دکمهٔ مستقیم تخته تاکتیک `incidentFrame` را ارسال می‌کند و خروجی `layers.actual`/`layers.suggested` سرور را بدون دستکاری می‌پذیرد.

- #### اقدام `8.2.13` — هم‌ترازی مسیر چت مربی (`[data-mistake-ask]`) با همان پنجرهٔ تطبیقی و `Delta Patch`
  - **فایل‌های هدف:** `/public/js/pages/matches.js` (خطوط `2099-2183`) · `/public/js/components/coach-actions.js` (حوالی `1600-1700`).
  - **شرح تغییر:**
    1. ارسال همان `incidentFrame` تطبیقی (`resolveAdaptiveIncidentWindow`) پس از اطمینان از هیدراتاسیون بازپخش در `[data-mistake-ask]`.
    2. تضمین اینکه `coach-actions.js` خروجی `Delta Patch` و ویژگی‌های `display_name`, `role_tag`, `locked`, `yaw_deg` سرور را دست‌نخورده به تخته تاکتیک منتقل می‌کند.
  - **تست اطمینان‌بخش و `DoD`:** `coach_scene_wiring_test.mjs` و `coach_strat_before_after_test.mjs` سبز شوند.

---

### فاز ۴ — بازطراحی نمایش نام واقعی بازیکنان، نشان نقش و راهنمای قفل‌ها در UI (`8.2.14` – `8.2.17`)

#### گام `4.1` — رندرر دقیق `Before` و `After` (SVG + Canvas 2D PNG)
- #### اقدام `8.2.14` — نمایش نشان نقش داخل دایره + نام واقعی زیر دایره + رنگ CT/T در `SVG`
  - **فایل‌های هدف:** `/public/js/components/strat-board.js` (`renderSingleItemMarkup` خطوط `1512-1591`) · `/public/css/pages/lineups.css`.
  - **شرح تغییر:**
    1. در **هر دو حالت `isBefore` و `isAfter`**:
       - حفظ تفکیک رنگی واضح تیم (`T` کهربایی، `CT` آبی) روی بدنهٔ توکن (با تمایز لطیف خط‌چین برای `Before` در حالت مقایسه، نه سیاه‌کردن یکسان همهٔ توکن‌ها!).
       - **داخل دایره:** نشان نقش کوتاه و واضح: `✕` برای `victim`، نشانگر هدف/خطر برای `killer`، `TR` برای `trade_candidate`، و نشان کوتاه بازیکن درگیر برای بقیه.
       - **زیر دایره:** **نام واقعی بازیکن** (`display_name` کوتاه‌شده در صورت طول زیاد با `esc()` و هالهٔ خوانای تیره برای کنتراست روی نقشهٔ رادار) بدون نمایش `T1`/`CT1` به‌عنوان برچسب اصلی.
    2. رسم نشانگر ظریف قفل (`🔒` کوچک یا حاشیهٔ استاندارد ثابت) در حالت `After` برای بازیکنان حریف و یوتیلیتی فعال لحظه‌ای.
    3. رسم دقیق مخروط‌های `FOV` واقعی (`yaw_deg`) در `Before` برای قربانی، قاتل و تریدر با رنگ تیم هر بازیکن.
  - **تست اطمینان‌بخش و `DoD`:** تست رندر/قرارداد DOM تأیید می‌کند توکن `Cpt.Benny14` (`T`, `victim`)، `shurdaslakt` (`CT`, `killer`) و هم‌تیمی (`T`, `trade_candidate`) هر کدام با نشان نقش متمایز، نام واقعی زیر دایره، رنگ صحیح تیم و خط دید واقعی در `Before` رندر می‌شوند.

- #### اقدام `8.2.15` — هم‌ترازی خروجی تصویر `PNG` (`drawItems2D`) با همان هویت واقعی و نشان نقش
  - **فایل‌های هدف:** `/public/js/components/strat-board.js` (`drawItems2D` خطوط `1750-2031`).
  - **شرح تغییر:**
    1. اعمال دقیق همان منطق رنگ CT/T، نشان نقش داخل دایره، نام واقعی زیر دایره و `FOV` واقعی در `Before` و `After` هنگام رندر `Canvas 2D` برای دانلود/اشتراک PNG.
  - **تست اطمینان‌بخش و `DoD`:** `strat_ux_png_legend_test.mjs` با پوشش `display_name` و `role_tag` در `drawItems2D` سبز شود.

#### گام `4.2` — مراحل اجرا، راهنمای قفل‌ها و کامل‌سازی دوزبانه‌سازی
- #### اقدام `8.2.16` — جایگزینی کدهای `T1`/`CT1` با نام واقعی بازیکنان در پنل مراحل اجرا و نشانگر عناصر قفل‌شده
  - **فایل‌های هدف:** `/public/js/components/strat-board.js` (بخش رندر پنل مراحل اجرا و HUD مقایسه) · `/public/js/components/strat-board-state.js` · `/public/css/pages/lineups.css`.
  - **شرح تغییر:**
    1. در پنل «مراحل اجرا» و متن توضیح مربی: نمایش **نام واقعی بازیکن** + **بج رنگی CT/T** + **نقش فارسی/انگلیسی** روی هر گام (به‌جای `T1` / `CT1`).
    2. افزودن یک راهنمای کوتاه و خوانا در «توضیحات مربی» برای نمایش شفاف ۴ قفل غیرقابل‌تغییر (موجودی واقعی، یوتیلیتی فعال لحظه، جای‌گیری حریف، موانع نقشه) و نمایش وضعیت `aiPatchStatus === 'unavailable'` در صورت نبود موقت AI.
    3. اطمینان از عدم تداخل بصری روی موبایل در `RTL` (`fa`) و `LTR` (`en`) بین نام‌های زیر توکن‌ها، HUD و پنل مراحل اجرا.
  - **تست اطمینان‌بخش و `DoD`:** `strat_fullscreen_test.mjs` و `strat_compare_mode_test.mjs` بدون خطا و بدون هم‌پوشانی عبور کنند.

- #### اقدام `8.2.17` — تکمیل کلیدهای ترجمهٔ `fa`/`en` در کلاینت و سرور
  - **فایل‌های هدف:** `/public/i18n/i18n.js` · `/server/locales/registry.js`.
  - **شرح تغییر:**
    1. افزودن تمام کلیدهای جدید `v8.2` هم‌زمان در `fa` و `en`: خطای نبود بازپخش و درخواست آپلود مجدد، وضعیت تحلیل هوش مصنوعی، برچسب‌های نقش (`victim`, `killer`, `trade_candidate`)، توضیح ۴ قفل غیرقابل‌تغییر، و پیام‌های `aiPatchStatus: 'unavailable'`.
    2. اطمینان از صفر کاراکتر فارسی در `en` و صفر واژهٔ کلاب در فضای شخصی.
  - **تست اطمینان‌بخش و `DoD`:** `npm run i18n:check` با خروج `0` عبور کند.

---

### فاز ۵ — تست واقعی End-to-End، گیت تأیید و مستندسازی (`8.2.18` – `8.2.21`)

#### گام `5.1` — تست‌های واقعی بدون سبز کاذب (روی `slim deep` + `replay.bin.gz`)
- #### اقدام `8.2.18` — ساخت تست رگرسیون واقعی `v8_2_e2e_nuke_r6_test.mjs`
  - **فایل‌های هدف:** `/demo-extractor/tests/v8_2_e2e_nuke_r6_test.mjs` (جدید) · مرجع شروط: [`V8_2_GOLDEN_E2E_NUKE_R6.md`](./V8_2_GOLDEN_E2E_NUKE_R6.md).
  - **شرح تغییر:**
    1. شروع دقیقاً از **`slim deep` واقعی `Nuke`** (که `r6.snapshots_by_player` آن خالی `[]` است!) + شبیه‌سازی هیدراتاسیون `replay.bin.gz` + فراخوانی واقعی `buildMistakeSceneSnapshot` و `buildIncidentFrameWindow` + اجرای مسیر سرور `Delta Patch` + بررسی خروجی رندر نام/نقش.
    2. پوشش حداقل ۲ سناریوی تکمیلی (`Anubis` + `Mirage OT`) برای راستی‌آزمایی **بازهٔ تطبیقی** و **قفل ۴گانه**.
    3. پوشش سناریوی منفی دموی قدیمی فاقد `replay.bin.gz` → اطمینان از عدم تولید `Before` ۱نفره و صدور `REPLAY_FRAMES_REQUIRED`.
  - **تست اطمینان‌بخش و `DoD`:** تمام Assertionهای مثبت و منفی سند مکمل `V8_2_GOLDEN_E2E_NUKE_R6.md` بدون خطا سبز شوند.

- #### اقدام `8.2.19` — افزودن قفل رگرسیون `v8.2` در `smoke_contract_test.mjs` و همگام‌سازی تست‌های `v8.1`
  - **فایل‌های هدف:** `/demo-extractor/tests/smoke_contract_test.mjs` · تست‌های `v8_handoff_wiring_test.mjs` و `v8_1_incident_scene_integrity_test.mjs`.
  - **شرح تغییر:**
    1. افزودن قفل رگرسیون قراردادهای جدید `v8.2` (رد `attacker_radar_position`، اجبار `display_name`/`role_tag` در `Before`، نبود جهت‌یابی کور `x > 512` در صحنهٔ `grounded`، و حفظ ۴ قفل غیرقابل‌تغییر).
  - **تست اطمینان‌بخش و `DoD`:** `smoke_contract_test.mjs --strict` و `security_redteam_test.mjs --strict` بدون خطا عبور کنند.

#### گام `5.2` — ارتقای PWA، اجرای گیت کامل و همگام‌سازی مستندات
- #### اقدام `8.2.20` — ارتقای سرویس‌ورکر و اجرای کامل گیت تأیید پروژه
  - **فایل‌های هدف:** `/public/sw.js` (افزودن هر فایل جدید در `CORE_ASSETS` و ارتقای `CACHE_NAME` از `cs2-lobby-pwa-v215` به نسخهٔ جدید).
  - **تست اطمینان‌بخش و `DoD`:** عبور کامل با خروج `0` از: `npm run i18n:check`، `npm run build`، `npm run lint`، `smoke_contract_test.mjs --strict`، `security_redteam_test.mjs --strict`، تمام تست‌های `v8_2*`, `v8_1*`, `v8*`, `strat*`, `coach*`, `tactical_nav_test`, `nav_all_maps_test`, `v7_verdict_calibration_test`, `v5_schema_contract_test`, `bun test firestore.rules.test.ts` و راستی‌آزمایی بصری واقعی روی دمو `Nuke R6` در موبایل و دسکتاپ.

- #### اقدام `8.2.21` — ثبت نهایی در مستندات و بایگانی `v8.2`
  - **فایل‌های هدف:** `/STATUS.md` · `/docs/PROJECT_MAP.md` · `/docs/DOCS_INDEX.md` · `/AGENTS.md`.
  - **شرح تغییر:**
    1. ثبت آمار واقعی جدید تست‌ها، نسخهٔ مستر پرامپت **`8.2.0`** و سرویس‌ورکر جدید، و پس از رسیدن به `۲۱ / ۲۱ ✅`، انتقال این سند و ۲ سند مکمل به `docs/archive/` همراه بنر بایگانی.

---

## ۵. چک‌لیست کلان پیشرفت `v8.2` (`۰ / ۲۱ ✅`)

| ردیف | کد | فاز | گام | شرح اقدام عملی | وضعیت |
| :---: | :---: | :-: | :-: | :--- | :---: |
| ۱ | `8.2.1` | ۱ | `1.1` | تابع بازهٔ تطبیقی رویدادمحور + نمونه‌برداری کلیدفریم‌محور در `matches-data.js` | ⬜ در انتظار |
| ۲ | `8.2.2` | ۱ | `1.1` | اجبار هیدراتاسیون `replay.bin.gz` + خطای آپلود مجدد دمو در `matches.js` | ⬜ در انتظار |
| ۳ | `8.2.3` | ۱ | `1.2` | اصلاح نگاشت `radar_position` / `target_radar_position` / `support_teammate_ids` و حذف `hasRealSnapshot` جعلی | ⬜ در انتظار |
| ۴ | `8.2.4` | ۱ | `1.2` | فیلتر سخت `end_tick` + شعاع + طبقهٔ یوتیلیتی در `matches-data.js`, `strat-board-state.js`, `radar-map.js` | ⬜ در انتظار |
| ۵ | `8.2.5` | ۱ | `1.2` | گارد `input-guard.js` + رد اسنپ‌شات ناقص/اسموک منقضی و بازگشت `REPLAY_FRAMES_REQUIRED` در `scene-grounding.js` | ⬜ در انتظار |
| ۶ | `8.2.6` | ۲ | `2.1` | تعریف اسکیمای `deltaPatch` و سازندهٔ ۴ قفل غیرقابل‌تغییر (`delta-patch-validator.js`) | ⬜ در انتظار |
| ۷ | `8.2.7` | ۲ | `2.1` | اعمال قطعی ۴ قفل (حریف، موجودی، یوتیلیتی فعال، هندسه/`A*`) و کدهای خطای صریح | ⬜ در انتظار |
| ۸ | `8.2.8` | ۲ | `2.2` | `applyDeltaPatchToFrozenScene` در `strat-compiler.js` (کپی دست‌نخوردهٔ `Before` + نام واقعی در مراحل) | ⬜ در انتظار |
| ۹ | `8.2.9` | ۲ | `2.2` | حذف جهت‌یابی کور مرکز نقشه (`x > 512`) از `strat-handoff-compiler.js` | ⬜ در انتظار |
| ۱۰ | `8.2.10` | ۳ | `3.1` | مستر پرامپت **`v8.2.0`** + ابزار ساختاریافتهٔ `propose_tactical_delta` و راهبرد هوشمند ترید | ⬜ در انتظار |
| ۱۱ | `8.2.11` | ۳ | `3.1` | سرویس تحلیل مستقیم هوش مصنوعی (`direct-scene-coach.js`) روی `/api/ai/compile-strat-handoff` + `Self-Correction` | ⬜ در انتظار |
| ۱۲ | `8.2.12` | ۳ | `3.2` | ارسال `incidentFrame` تطبیقی از `[data-mistake-strat]` + نمایش وضعیت بارگذاری/عدم دسترسی AI + حذف ادغام معیوب کلاینت | ⬜ در انتظار |
| ۱۳ | `8.2.13` | ۳ | `3.2` | هم‌ترازی مسیر چت مربی (`[data-mistake-ask]` و `coach-actions.js`) با همان پنجره و `Delta Patch` | ⬜ در انتظار |
| ۱۴ | `8.2.14` | ۴ | `4.1` | رندرر `SVG`: نشان نقش داخل دایره، نام واقعی زیر دایره، رنگ CT/T و `FOV` واقعی در `Before`/`After` + نشان قفل | ⬜ در انتظار |
| ۱۵ | `8.2.15` | ۴ | `4.1` | هم‌ترازی رندرر `Canvas 2D` (`drawItems2D`) برای خروجی PNG | ⬜ در انتظار |
| ۱۶ | `8.2.16` | ۴ | `4.2` | نام واقعی بازیکنان در پنل مراحل اجرا + راهنمای ۴ قفل غیرقابل‌تغییر + بررسی `RTL/LTR` موبایل | ⬜ در انتظار |
| ۱۷ | `8.2.17` | ۴ | `4.2` | تکمیل کلیدهای دوزبانهٔ `fa`/`en` در `i18n.js` و `server/locales/registry.js` | ⬜ در انتظار |
| ۱۸ | `8.2.18` | ۵ | `5.1` | تست واقعی End-to-End **`v8_2_e2e_nuke_r6_test.mjs`** روی `slim deep` + `replay.bin.gz` + `Anubis`/`Mirage` | ⬜ در انتظار |
| ۱۹ | `8.2.19` | ۵ | `5.1` | افزودن قفل رگرسیون `v8.2` در `smoke_contract_test.mjs` و همگام‌سازی تست‌های `v8.1` | ⬜ در انتظار |
| ۲۰ | `8.2.20` | ۵ | `5.2` | ارتقای سرویس‌ورکر (`public/sw.js`) و عبور کامل گیت تأیید + بررسی بصری واقعی روی موبایل/دسکتاپ | ⬜ در انتظار |
| ۲۱ | `8.2.21` | ۵ | `5.2` | همگام‌سازی `STATUS.md`, `PROJECT_MAP.md`, `DOCS_INDEX.md`, `AGENTS.md` و بایگانی `v8.2` | ⬜ در انتظار |

---

## ۶. لاگ اجرای اقدامات (ثبت پس از تست)

- هنوز هیچ اقدامی اجرا نشده است (`۰ / ۲۱ ✅`).
- **اقدام بعدی برای شروع:** **`8.2.1`** در `/public/js/pages/matches/matches-data.js` مطابق قرارداد [`V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md`](./V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md).
