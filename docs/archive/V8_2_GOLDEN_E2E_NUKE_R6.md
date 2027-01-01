# سند مکمل `v8.2`: پروندهٔ طلایی رگرسیون End-to-End واقعی (**`Nuke` راند ۶ روی `slim deep`**)

> 📦 **سند تاریخی / بایگانی‌شده (`v8.2 — ۲۱ / ۲۱ ✅ — ۱۰۰٪`):** این پروندهٔ طلایی با تست واقعی `v8_2_e2e_nuke_r6_test.mjs` (`9/9`) و رگرسیون `[187]` در `smoke_contract_test.mjs` (`256/256`) قفل شده است؛ مرجع زندهٔ پروژه [`/STATUS.md`](../../STATUS.md) است.  
> **وضعیت:** ✅ **بایگانی‌شده — تأییدشده با `v8_2_e2e_nuke_r6_test.mjs` (`9/9 PASS`) — مرجع اقدامات `8.2.3`, `8.2.4`, `8.2.14`, `8.2.18`**  
> **سند اصلی:** [`./V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md`](./V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md) · **قرارداد فنی:** [`./V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md`](./V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md)  
> **سابقهٔ قبلی:** مکمل مستقیم [`./V8_1_GOLDEN_CASE_NUKE_R6.md`](./V8_1_GOLDEN_CASE_NUKE_R6.md) (اصلاح شکاف تست مصنوعی `v8.1`)

---

## ۱. چرا تست `v8.1` سبز شد ولی خروجی واقعی کاربر شکست خورد؟

تست `v8_1_incident_scene_integrity_test.mjs` در نسخهٔ قبلی با **دادهٔ فریمِ از پیش تعبیه‌شده** اجرا شد و ۴ مرحلهٔ واقعی مسیر کاربر را دور زد:
1. فایل واقعی `deep.json` ذخیره‌شده پس از آپلود **`slim deep`** است (`r6.snapshots_by_player: []`).
2. کلاینت در کلیک `[data-mistake-strat]` بدون اجبار هیدراتاسیون `replay.bin.gz`، وارد `buildMistakeSceneSnapshot` شد و به خاطر خواندن فیلد ناموجود `attacker_radar_position` یک صحنهٔ ۱نفرهٔ شکسته تولید کرد.
3. دکمهٔ مستقیم تخته تاکتیک (`POST /api/ai/compile-strat-handoff`) هیچ `incidentFrame` نمی‌فرستاد و سرور با `x > 512` حرکت را مستقیم روی سر قاتل می‌کشید.
4. رندرر `strat-board.js` در `Before` فیلدهای `role_tag` و `display_name` و رنگ CT/T را نادیده می‌گرفت و ۳ اسموک بی‌ربط را در هر دو حالت رسم می‌کرد.

---

## ۲. مشخصات واقعی صحنهٔ طلایی (ثبت‌شده روی فایل دمو مرجع `de_nuke`)

- **رویداد:** راند **`6`**، شناسهٔ کیل **`r6:e77`**، تیک **`43196`** (`MISSED_TRADE_OPPORTUNITY`، تیمی، شدت متوسط)
- **متن واقعی پیام اشتباه:**
  > `Cpt.Benny14 died; teammate was 5.1m away (~11m walkable path, 1.9s run) on the same level, yet death went untraded within 5s.` · مکان نزدیک: `Trophy`

| نقش واقعی | نام واقعی بازیکن | تیم | مختصات واقعی (`upper`) | فیلد واقعی منبع در `r6:e77` |
| :--- | :--- | :---: | :---: | :--- |
| **`victim`** (قربانی) | `Cpt.Benny14` | **`T`** | `(471.8, 504.7)` (`Trophy`) | `ev.target_radar_position` / `ev.target_position` + فریم `anchorTick` |
| **`killer`** (قاتل) | `shurdaslakt` | **`CT`** | `(526.3, 560.7)` (`Squeaky`) | `ev.radar_position` / `ev.position` + فریم `anchorTick` |
| **`trade_candidate`** (هم‌تیمی تریدر) | نام واقعی از `player_index` | **`T`** | `~5.12m` مستقیم / `~11m` پیاده‌روی در `Trophy` | `ev.data.support_teammate_ids` + فریم `anchorTick` |

- **بازهٔ تطبیقی مورد انتظار برای این صحنه:**
  - `window_reason`: `'missed_trade_5s_window'`
  - `window_before_sec`: `5.0` (یا تا `-6.0` در صورت آسیب قبلی)
  - `window_after_sec`: `5.5`
  - حضور قطعی تیک **`43196`** به عنوان فریم فریز‌شدهٔ `Before`.
- **یوتیلیتی‌هایی که نباید در صحنه ظاهر شوند:**
  - ۳ اسموک بی‌ربط/منقضی‌شده در `utility_throws` راند ۶ (از جمله `r6:u1` منقضی‌شده `~7.2s` قبل از مرگ)
  - فلش `r6:u5` در `Yard` (`~26.6s` پیش از مرگ)
  - نارنجک `r6:u2` (`HE`, `~29.4s` پیش از مرگ)

---

## ۳. نگاشت خطاهای دیده‌شده در اسکرین‌شات کاربر به اقدامات اصلاحی `v8.2`

| # | خطای گزارش‌شده / دیده‌شده در اسکرین‌شات | علت ریشه‌ای دقیق | اقدام اصلاحی در `v8.2` |
| :-: | :--- | :--- | :---: |
| ۱ | قاتل `CT` (`shurdaslakt`) در `Before` غایب است | نبود هیدراتاسیون `replay.bin.gz` + خواندن فیلد ناموجود `attacker_radar_position` + `deepDoc = null` در `compile-strat-handoff` | `8.2.2`, `8.2.3`, `8.2.5`, `8.2.12` |
| ۲ | زاویه دید (`FOV`) بازیکنان در `Before` رسم نشده | Fallback ۱نفرهٔ بدون `yawDeg` در `matches-data.js` | `8.2.1`, `8.2.2`, `8.2.3`, `8.2.14` |
| ۳ | قربانی (`Cpt.Benny14`) و هم‌تیمی تریدر نامشخص‌اند | تک‌توکن عمومی `T1` + نادیده‌گرفتن `role_tag` و `display_name` در `strat-board.js` | `8.2.3`, `8.2.14`, `8.2.15`, `8.2.16` |
| ۴ | مسیر پیشنهادی `After` مستقیم روی سر قاتل می‌رود | جهت‌یابی کور `x > 512 ? -1 : 1` در `strat-handoff-compiler.js:281-282` | `8.2.8`, `8.2.9`, `8.2.11` |
| ۵ | `۳` اسموک `S` مزاحم در هر دو حالت `Before` و `After` | پنجرهٔ باز `18s` بدون چک `end_tick` و فیلتر نزدیکی در `matches-data.js`/`radar-map.js`/`strat-board-state.js` | `8.2.4`, `8.2.5` |
| ۶ | `مراحل اجرا (1)` + مخروط نارنجی اشتباه در `After` | حذف `hold_angle` به دلیل نبود `targetActorId` + ساخت مخروط دید خودکار روی بردار غلط | `8.2.8`, `8.2.10`, `8.2.11` |
| ۷ | کدهای مبهم `T1`/`CT1` به‌جای نام واقعی بازیکنان | طراحی قدیمی نمایش توکن و مراحل اجرا | `8.2.14`, `8.2.15`, `8.2.16` |

---

## ۴. چک‌لیست شروط قبولی تست واقعی `v8_2_e2e_nuke_r6_test.mjs`

### الف) شروط مسیر اصلی (`slim deep` + هیدراتاسیون `replay.bin.gz`)
- [x] ورودی تست ابتدا یک **`slim deep`** واقعی است که `rounds[r6].snapshots_by_player` آن خالی (`[]`) است.
- [x] پس از هیدراتاسیون، `buildIncidentFrameWindow` پنجرهٔ تطبیقی با `window_before_sec >= 5`, `window_after_sec >= 5.5`, طول `<= 12s`, حجم `<= 64 KB` و حضور فریم دقیق `43196` تولید می‌کند.
- [x] در `layers.actual` (`Before`)، هر ۳ بازیگر درگیر با **`display_name` واقعی**، **`side` صحیح** (`CT` برای `shurdaslakt`، `T` برای `Cpt.Benny14` و تریدر)، **`role_tag` مجزا** (`victim`, `killer`, `trade_candidate`) و **`yaw_deg` واقعی** حاضر هستند.
- [x] در خروجی رندر `SVG` و `Canvas 2D` حالت `Before`، هر توکن دارای **نشان نقش داخل دایره**، **نام واقعی زیر دایره**، رنگ متمایز **CT/T** و مخروط `FOV` واقعی است (نه فقط کد `T1`/`CT1` با ظاهر یکسان).
- [x] در `layers.suggested` (`After`):
  - مختصات و `yaw_deg` قاتل (`shurdaslakt`) نسبت به `Before` **دقیقاً ثابت** مانده (`locked: true`).
  - هیچ نارنجک ناموجود در `lockedInventoriesByPlayerId` تجویز نشده است.
  - مسیر حرکت اصلاحی هیچ بازیکنی را به سمت داخل موقعیت قاتل نمی‌فرستد و از `A*` ضدبرش دیوار عبور می‌کند.
  - مراحل اجرا دارای **نام واقعی بازیکن** و اعداد سازگار با فیزیک `UNITS_PER_METER = 39.3701` است.

### ب) شروط منفی (تضمین عدم بازگشت باگ‌ها)
- [x] نبود هیچ‌یک از ۳ اسموک مزاحم/منقضی‌شده، `r6:u5` (`Yard`) و `r6:u2` (`HE`) در `Before` و `After`.
- [x] روی دموی قدیمی بدون `replay.bin.gz`: **صفر صحنهٔ جعلی ۱نفره** و صدور صریح `REPLAY_FRAMES_REQUIRED`.
- [x] روی ارسال عمدی پچ مخرب برای تغییر موقعیت `shurdaslakt`: رد قطعی با `LOCKED_OPPONENT_VIOLATION`.
- [x] روی ارسال عمدی پچ حذف اسموک فعال: رد قطعی با `LOCKED_WORLD_STATE_VIOLATION`.
- [x] روی عدم دسترسی AI (`aiPatchStatus: 'unavailable'`): بازشدن فقط `Before` واقعی بدون هیچ فلش حرکت به سمت مرکز نقشه.

### پ) سناریوهای تکمیلی (پوشش تنوع پنجرهٔ تطبیقی)
- [x] **`Anubis`** (یک رویداد `FATAL_TEAM_FLASH` یا `BAD_UTILITY`): بررسی تنظیم خودکار بازه حول `throwTick` و `detonateTick` (نه بازهٔ ثابت `5.5s` ترید).
- [x] **`Mirage OT`** (یک رویداد `ISOLATED_DEATH` / `DRY_PEEK`): بررسی بازهٔ `[-5s..+2s]` و ثبات `Delta Patch` با ۴ قفل غیرقابل‌تغییر.
