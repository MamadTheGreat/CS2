# سند مکمل `v8.2`: قرارداد پنجرهٔ زمانی تطبیقی و وصلهٔ حداقل‌تغییر (`Adaptive Window & Delta Patch Contract`)

> 📦 **سند تاریخی / بایگانی‌شده (`v8.2 — ۲۱ / ۲۱ ✅ — ۱۰۰٪`):** این قرارداد به‌طور کامل پیاده‌سازی و راستی‌آزمایی شده است؛ مرجع زندهٔ وضعیت پروژه [`/STATUS.md`](../../STATUS.md) و کد واقعی روی دیسک است.  
> **وضعیت:** ✅ **بایگانی‌شده (`v8.2`) — مرجع نهایی اقدامات `8.2.1`, `8.2.5`, `8.2.6`, `8.2.7`, `8.2.8`, `8.2.10`, `8.2.11`**  
> **سند اصلی:** [`./V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md`](./V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md)  
> **هدف این سند:** حذف هرگونه ابهام در (۱) نحوهٔ محاسبهٔ بازهٔ زمانی ارسالی برای هر نوع صحنه، (۲) ساختار دقیق JSON قرارداد `deltaPatch`، (۳) ماتریس قطعی ۴ قفل غیرقابل‌تغییر و کدهای خطا/هشدار سرور، و (۴) رفتار شفاف در نبود بازپخش یا هوش مصنوعی.

---

## ۱. الگوریتم پنجرهٔ زمانی تطبیقی رویدادمحور (`resolveAdaptiveIncidentWindow`)

یک بازهٔ ثابت (مانند `[-3s .. +1s]`) برای برخی صحنه‌ها بیش از حد کوتاه و برای برخی دیگر بی‌فایده است؛ مثلاً در CS2 پنجرهٔ استاندارد ترید `5s` است، پس در `MISSED_TRADE_OPPORTUNITY` اگر فقط `+1s` پس از مرگ ارسال شود، هوش مصنوعی اصلاً نمی‌بیند هم‌تیمی در `4s` بعدی چه کرده است.

### ۱.۱ جدول بازهٔ پیش‌فرض بر اساس نوع اشتباه / حادثه

> مبنا: `tickrate` واقعی دمو (پیش‌فرض `64`). تمام اعداد بر حسب ثانیه نسبت به `anchorTick` (یا `throwTick` / `detonateTick` در یوتیلیتی) محاسبه می‌شوند.

| دستهٔ اشتباه / حادثه (`mistakeCode` / `criticalMomentKind`) | شروع بازه (`windowStart`) | پایان بازه (`windowEnd`) | علت تاکتیکی |
| :--- | :---: | :---: | :--- |
| **`MISSED_TRADE_OPPORTUNITY`** / `untraded_death` | `anchorTick - 5.0s` (یا شروع اولین آسیب در `[-6s..0]`) | **`anchorTick + 5.5s`** | پوشش کامل چیدمان قبل مرگ + کل پنجرهٔ ۵ثانیه‌ای ترید CS2 |
| **`FATAL_TEAM_FLASH`** / `BAD_UTILITY` / `SELF_FLASH` | `min(throwTick - 4.0s, anchorTick - 5.0s)` | `max(detonateTick + 2.0s, anchorTick + 1.5s)` | دیدن حرکت پرتاب‌کننده، خطا، و اثر واقعی پس از انفجار |
| **`ISOLATED_DEATH`** / `DRY_PEEK` / `WHIFF` / `EARLY_DEATH` | `anchorTick - 5.0s` (در صورت آسیب قبلی در `6s` اخیر تا `-6.0s`) | `anchorTick + 2.0s` | دیدن تصمیم ورود به دوئل، وضعیت حرکت/کاور و واکنش کوتاه |
| **`ACTIVE_SMOKE_MOLOTOV`** / درگیری حول یوتیلیتی فعال | شروع اثر نزدیک‌ترین اسموک/مولی مرتبط (سقف **`-10.0s`**) | `anchorTick + 2.0s` | دیدن شرایط ایجادشده روی زمین (بدون ارسال `18s` فریم اضافه) |
| **`POST_PLANT` / `CLUTCH` / پیش‌فرض عمومی** | `anchorTick - 4.5s` | `anchorTick + 2.5s` | تعادل میان پیش‌زمینه و پیامد تصمیم |

### ۱.۲ قیدهای سخت ایمنی (`Safety Clamps`)
1. `windowStart >= round_freeze_end_tick` (هرگز وارد فاز فریز خرید نشود).
2. `windowEnd <= round_end_tick` (هرگز وارد راند بعدی نشود).
3. **سقف طول کل پنجره:** `windowEnd - windowStart <= 12.0s` (`<= 768` تیک در `64Hz`). اگر پس از بسط علّی طول بیش از `12s` شد، ابتدا سمتِ دورتر از `anchorTick` کوتاه می‌شود تا `anchorTick` همیشه در ناحیهٔ امن باقی بماند.
4. **سقف حجم بسته:** کل شیء `incidentFrame` باید **`<= 64 KB`** (UTF-8) بماند.

### ۱.۳ نمونه‌برداری کلیدفریم‌محور (`Keyframe-Priority Sampling`)
به‌جای ارسال یکنواخت صدها فریم تکراری، فریم‌ها به این ترتیب اولویت‌بندی می‌شوند تا هنگام فشرده‌سازی تحت سقف `64 KB` **فریم‌های علّی هرگز حذف نشوند**:
1. **`anchorTick`** (اجباری — دقیقاً تیک فریز‌شده برای `Before`).
2. `utility_throw_tick` و `utility_detonate_tick` یوتیلیتی‌های واقعاً مرتبط با حادثه.
3. اولین تیک `damage` / `flash_blind` روی بازیکنان درگیر داخل بازه.
4. `anchorTick - 1.0s` (مسیر لحظهٔ قبل از درگیری).
5. `windowStart` و `windowEnd` (برای `MISSED_TRADE_OPPORTUNITY` انتهای پنجرهٔ ترید).
6. پرکردن ظرفیت باقی‌مانده با فریم‌های یکنواخت میانی (`ladder`: مثلاً حداکثر `12 → 8 → 5 → 3` فریم اضافه به ازای هر بازیکن درگیر).

### ۱.۴ ساختار خروجی `incidentFrame` (`v8.2`)
```json
{
  "schema_version": "incident_frame_v2",
  "matchId": "match_...",
  "mapName": "de_nuke",
  "roundNumber": 6,
  "anchorTick": 43196,
  "tickrate": 64,
  "windowStartTick": 42876,
  "windowEndTick": 43548,
  "window_reason": "missed_trade_5s_window",
  "window_before_sec": 5.0,
  "window_after_sec": 5.5,
  "is_frozen_snapshot": true,
  "causal_events": [
    { "tick": 43196, "type": "kill", "actor_id": "steam:...", "target_id": "steam:..." }
  ],
  "active_world_utility": [
    { "id": "u1", "kind": "smoke", "side": "T", "throw_tick": 42500, "end_tick": 43600, "radar_x": 510.2, "radar_y": 540.0, "level": "upper" }
  ],
  "players": [
    {
      "player_id": "steam:76561199571071007",
      "display_name": "Cpt.Benny14",
      "side": "T",
      "role_tag": "victim",
      "inventory": ["smoke", "flash"],
      "frames": [
        { "tick": 43196, "radar_x": 471.8, "radar_y": 504.7, "yaw": -42.3, "pitch": 1.2, "health": 0, "armor": 100, "alive": true, "active_weapon": "ak47", "level": "upper" }
      ]
    }
  ]
}
```
> نکتهٔ صداقت داده: اگر `yaw` واقعی بازیکن در `anchorTick` وجود نداشته باشد یا `players` فاقد بازیکنان درگیر واقعی حادثه باشد، `is_frozen_snapshot` برابر `false` است و مسیر سخت `v8.2` درخواست را با **`REPLAY_FRAMES_REQUIRED`** رد می‌کند.

---

## ۲. قرارداد وصلهٔ حداقل‌تغییر (`Minimal Delta Patch Contract`)

هوش مصنوعی **حق بازسازی صحنه یا تولید `beforeElements` ندارد**. فقط شیء زیر را برمی‌گرداند:

```json
{
  "strategy_choice": "improve_trader_path",
  "summary_reason": "به جای ورود مستقیم، هم‌تیمی نزدیک باید با مسیر کوتاه ایمن به زاویهٔ ترید روی موقعیت قفل‌شدهٔ قاتل برسد.",
  "patches": [
    {
      "op": "move_friendly",
      "player_id": "steam:...",
      "display_name": "PlayerName",
      "to_x": 488.0,
      "to_y": 528.4,
      "level": "upper",
      "reason": "جابه‌جایی کوتاه در Trophy برای پوشش و گرفتن ترید بدون بازکردن زاویه به صورت انفرادی"
    },
    {
      "op": "reaim_friendly",
      "player_id": "steam:...",
      "display_name": "PlayerName",
      "target_enemy_id": "steam:76561199026709796",
      "fov_deg": 40,
      "reason": "قفل کراس‌هیر روی موقعیت واقعی قاتل در دهانهٔ Squeaky"
    }
  ]
}
```

### ۲.۱ عملیات مجاز (`op`)
| عملیات | فیلدهای اجباری | توضیح |
| :--- | :--- | :--- |
| **`move_friendly`** | `player_id`, `to_x`, `to_y`, `level`, `reason` | مبدأ همیشه توسط سرور از روی `Before` قفل‌شده برداشته می‌شود و مسیر از `A*` عبور می‌کند |
| **`reaim_friendly`** | `player_id`, (`target_enemy_id` یا `choke_point_id`), `reason` | زاویهٔ `angle_deg` سمت سرور نسبت به مختصات واقعی تهدید/دهانهٔ `A*` محاسبه می‌شود |
| **`use_owned_utility`** | `player_id`, `grenade`, `to_x`, `to_y`, `level`, `reason` | فقط اگر `grenade` واقعاً در موجودی ثبت‌شدهٔ `player_id` در `anchorTick` باشد |
| **`hold_timing`** | `player_id`, `wait_sec`, `reason` | توصیهٔ صبر/هماهنگی زمان‌بندی (بازهٔ مجاز `0.3s..4.0s`) بدون تغییر غیرمجاز مختصات |

### ۲.۲ مقادیر مجاز `strategy_choice`
- `prevent_victim_death` (اصلاح جای‌گیری/زاویه/یوتیلیتی قربانی پیش از مرگ)
- `improve_trader_path` (اصلاح حرکت/زاویه/یوتیلیتی هم‌تیمی تریدر در پنجرهٔ `5s`)
- `combined_friendly_fix` (ترکیب حداقلی هر دو روی تیم خودی)
- `general_friendly_fix` (سایر خطاهای غیرتریدی)

---

## ۳. ماتریس قطعی ۴ قفل غیرقابل‌تغییر (`Immutable Reality Locks`)

| قفل | دادهٔ مبنای قفل در سرور | شرایط نقض | کد خطای سرور | رفتار سرور |
| :--- | :--- | :--- | :--- | :--- |
| **۱. موجودی واقعی** | `lockedInventoriesByPlayerId` | پرتاب نارنجک ناموجود یا موجودی ثبت‌نشده (`victim_only`/`unavailable`) | `UTILITY_NOT_IN_INVENTORY` / `UTILITY_INVENTORY_UNVERIFIED_BLOCKED` | رد کامل آن پچ + یادداشت صادقانه |
| **۲. وضعیت لحظه‌ای زمین** | `lockedActiveWorldElements` | حذف/جابه‌جایی/اضافهٔ جعلی اسموک، مولی یا بمب فعال در تیکِ صحنه | `LOCKED_WORLD_STATE_VIOLATION` | حفظ نسخهٔ اصلی `Before` + رد پچ |
| **۳. تیم حریف** | `lockedOpponents` | هر `op` که `player_id` آن متعلق به تیم مقابل باشد | `LOCKED_OPPONENT_VIOLATION` | رد کامل آن پچ + قفل `locked: true` |
| **۴. هندسه و موانع مپ** | `nav_grids` + `occlusion_walls` | مسیر از دیوار یا خط دید مسدود بدون دهانهٔ `A*` | `PATH_BLOCKED_BY_WALL` / `HOLD_ANGLE_BLOCKED_BY_WALL` | مسیریابی مجدد `A*` یا رد/اصلاح یک‌باره |

> **قانون حلقهٔ `Self-Correction`:** اگر هر پچ برگشتی از هوش مصنوعی توسط یکی از کدهای بالا رد شد، سرور **دقیقاً یک بار** همان دلایل رد را به مدل برمی‌گرداند تا پچ اصلاح‌شدهٔ سازگار با ۴ قفل بدهد. اگر در تلاش دوم نیز رد شد، فقط پچ‌های معتبر نگه داشته می‌شوند و ردها با متن شفاف در `grounding_report` ثبت می‌گردند.

---

## ۴. رفتار شفاف در حالت‌های خطا و کمبود داده

| وضعیت | کد پاسخ | نمایش به کاربر (`fa` / `en`) | آیا فلش یا صحنهٔ جعلی رسم می‌شود؟ |
| :--- | :--- | :--- | :---: |
| دموی قدیمی فاقد فایل بازپخش یا فریم‌های `snapshots_by_player` | `REPLAY_FRAMES_REQUIRED` (`422`) | نمایش خطا و راهنمای شفاف **آپلود مجدد دمو** | **خیر — مطلقاً** |
| خطای شبکه، تایم‌اوت، نبود کلید یا اتمام سهمیهٔ AI | `aiPatchStatus: 'unavailable'` (`200` همراه `Before` واقعی) | بازکردن `Before` واقعی فریز‌شده + پیام راهنمای تلاش مجدد یا رسم دستی | **خیر — مطلقاً** |
| اسنپ‌شات کلاینت ۱نفره روی اشتباه تیمی/دوئلی | `INCOMPLETE_SCENE_SNAPSHOT` (`422`) | درخواست هیدراتاسیون کامل یا آپلود مجدد دمو | **خیر — مطلقاً** |
