> 📦 **سند تاریخی / بایگانی‌شده (Archived):** این سند مشخصات اولیهٔ پروژه بوده و اکنون به بایگانی منتقل شده است. معیار فعال، کد واقعی مخزن، `firestore.rules` و `docs/PROJECT_MAP.md` است.

# قرارداد پروفایل عمومی کاربر (`PublicUserProfile`) و معیارهای رنک CS2 (`Premier` & `FACEIT`)

> **نسخه:** `1.0.0` (مرتبط با **اقدام ۰.۱.۲** در `STATUS.md`)  
> **پیش‌نیاز معماری:** `/ARCHITECTURE_PUBLIC.md`  
> **هدف:** تعریف دقیق، ایزوله و سازگار با قوانین سخت‌گیرانهٔ Firestore برای ساختار داده‌های کاربر عمومی (`PublicUserProfile` و زیرداده‌های محافظت‌شده)، محدودیت‌های حجم و اعتبارسنجی هر فیلد، و جدول قطعی معیارهای رنک CS2 (`Premier` و `FACEIT Lvl 1–10`) جهت جایگزینی مقایسهٔ لابی دوستان در تحلیل‌های فردی.

---

## ۱. ساختار کلکسیون‌های Firestore و تفکیک امنیتی (Split-Record Design)

مطابق اصول **تفکیک داده‌های PII و محافظت در برابر دست‌کاری سمت کلاینت** (Firestore Hardened Rules):
- هیچ فیلد حساس سیستمی (`isLobbyMember`, `linkedLobbyPlayerId`, `dailyUsage`, وضعیت `BYOK`) نباید در سندی قرار بگیرد که خود کاربر اجازهٔ ویرایش مستقیم آن را دارد.
- هیچ دادهٔ با رشتهٔ `JSON.stringify` ذخیره نمی‌شود؛ تمام ساختارها **Map و Array بومی Firestore** با سقف طول قطعی هستند.
- هر سند زیر **`16 KiB`** (با فاصلهٔ ایمن از سقف `1 MiB` Firestore و بهینه برای سهمیهٔ خواندن) نگه داشته می‌شود.

### ۱.۱. نقشهٔ مسیرهای Firestore کاربر
| مسیر سند (`Firestore Path`) | کلید/شناسه | دسترسی خواندن | دسترسی نوشتن | هدف |
| :--- | :--- | :--- | :--- | :--- |
| `/users/{uid}` | `uid` (تطبیق با `request.auth.uid`) | صرفاً مالک (`uid`) یا `admin` | ایجاد و ویرایش صرفاً فیلدهای تنظیماتی مجاز توسط مالک (با قفل فیلدهای سیستمی) | پروفایل اصلی `PublicUserProfile` (هویت پایه، SteamID، رنک، نقش، مپ‌ها، زبان) |
| `/users/{uid}/system/membership` | ثابت `membership` | صرفاً مالک (`uid`) یا `admin` | **صرفاً سرور / `admin`** (کاربر هرگز حق ارتقای خود به عضو لابی را ندارد) | عضویت اختیاری در لابی دوستانه (`isLobbyMember`, `linkedLobbyPlayerId`, `linkedAt`) |
| `/users/{uid}/system/quota` | ثابت `quota` | صرفاً مالک (`uid`) یا `admin` | **صرفاً سرور / `admin`** (ضد دورزدن سقف روزانه) | مصرف روزانهٔ `dailyUsage` (`dateUtc`, `aiChats`, `aiAnalyses`, `demoParses`) و متادیتای ایمن BYOK |
| `/users/{uid}/goals/{goalId}` | شناسهٔ هدف (`^[a-zA-Z0-9_-]{4,64}$`) | صرفاً مالک (`uid`) یا `admin` | مالک (فیلدهای هدف) و سرور (نتیجهٔ ارزیابی خودکار) | ذخیرهٔ «هدف بازی بعدی» (`nextMatchGoal`) |
| `/users/{uid}/matches/{matchId}` | شناسهٔ مچ (`^[a-zA-Z0-9_:-]{4,80}$`) | صرفاً مالک (`uid`) یا `admin` | مالک یا سرور پس از پارس دمو | متادیتای سبک و KPIهای خلاصهٔ مچ‌های شخصی (فایل داسیر کامل در `Google Drive: CS2 Data` می‌ماند) |

> **نکتهٔ مهم امنیت PII:** هیچ قانونی در `firestore.rules` اجازهٔ `allow list` یا `allow read` عمومی روی `/users` برای بقیهٔ کاربران نخواهد داشت؛ هر کاربر فقط به اسناد زیر `uid` خودش دسترسی دارد.

---

## ۲. مشخصات دقیق فیلدهای `PublicUserProfile` و محدودیت‌های حجم

### ۲.۱. سند اصلی `/users/{uid}` (پروفایل قابل تنظیم توسط کاربر)
| نام فیلد | نوع (`Type`) | الزامی؟ | محدودیت دقیق حجم / الگو (`Pattern` / `Range`) | مقدار پیش‌فرض / مثال |
| :--- | :--- | :---: | :--- | :--- |
| **`uid`** | `string` | بله (تغییرناپذیر) | `minLength: 6`, `maxLength: 128`, `pattern: ^[a-zA-Z0-9_:-]+$`، مساوی `request.auth.uid` | `"k9xP2m..."` |
| **`email`** | `string` | بله (تغییرناپذیر توسط فرم) | `minLength: 5`, `maxLength: 254`, `pattern: ^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$` | `"player@gmail.com"` |
| **`displayName`** | `string` | بله | `minLength: 2`, `maxLength: 40` (تریم‌شده، بدون کاراکتر کنترلی/HTML) | `"Ali_AWP"` |
| **`avatarUrl`** | `string \| null` | خیر | در صورت رشته: `maxLength: 512`, `pattern: ^https://` | `null` |
| **`steamId64`** | `string \| null` | خیر | در صورت رشته: دقیقاً ۱۷ رقم (`minLength: 17`, `maxLength: 17`, `pattern: ^7656119[0-9]{10}$`) | `"76561198012345678"` یا `null` |
| **`rankSystem`** | `string` | بله | `enum: ["premier", "faceit", "unranked"]` | `"unranked"` |
| **`rankLabel`** | `string \| null` | خیر | در صورت انتخاب رنک: `maxLength: 32`، عضو مقادیر مجاز جدول بخش ۳ (`"15000"` یا `"lvl_7"` یا بازهٔ استاندارد) | `"premier_15k"` / `"faceit_7"` / `null` |
| **`rankTierId`** | `string` | بله | مشتق قطعی از `(rankSystem, rankLabel)`، `enum: ["tier_1".."tier_7", "unranked"]` | `"tier_4"` |
| **`mainRole`** | `string` | بله | `enum: ["entry", "awper", "support", "lurker", "igl", "flex"]` | `"flex"` |
| **`preferredMaps`** | `array<string>` | بله | آرایهٔ یکتا با `minItems: 0`, `maxItems: 9`؛ هر عضو عضو فهرست مجاز `["mirage","inferno","dust2","nuke","ancient","anubis","overpass","train","vertigo"]` | `["mirage", "ancient", "nuke"]` |
| **`preferredLocale`** | `string` | بله | `enum: ["fa", "en"]` (قابل توسعه با زبان‌های جدید در `i18n`: `tr`, `ru`, ...) | `"fa"` |
| **`onboardingCompleted`** | `boolean` | بله | `boolean` | `false` ← پس از ویزارد: `true` |
| **`driveFolderLinked`** | `boolean` | بله | `boolean` (نشانگر وضعیت اتصال اختیاری پوشهٔ `CS2 Data` در درایو کاربر) | `false` |
| **`createdAt`** | `timestamp` | بله (تغییرناپذیر) | در ایجاد: `request.time` (ISO/Timestamp سرور) | Timestamp |
| **`updatedAt`** | `timestamp` | بله | در هر ویرایش: `request.time` | Timestamp |

### ۲.۲. زیراسند محافظت‌شدهٔ `/users/{uid}/system/membership` (عضویت لابی دوستانه)
*کاربر عادی فقط حق خواندن دارد؛ تغییر صرفاً توسط ادمین یا لینک دعوت تأییدشده سمت سرور.*

| نام فیلد | نوع | محدودیت / الگو | توضیح |
| :--- | :--- | :--- | :--- |
| **`isLobbyMember`** | `boolean` | پیش‌فرض `false` | فقط وقتی `true` باشد تب `لابی دوستانه` به حالت تعاملی باز می‌شود و گزینهٔ مقایسهٔ لابی ۵v۵ ظاهر می‌گردد. |
| **`linkedLobbyPlayerId`** | `string \| null` | `maxLength: 64`, `pattern: ^[a-zA-Z0-9_-]+$` یا `null` | شناسهٔ متناظر در فهرست اعضای قدیمی لابی (`db.players`)؛ برای غریبه‌ها همیشه `null`. |
| **`linkedByAdminAt`** | `timestamp \| null` | Timestamp سرور یا `null` | زمان تأیید اتصال ایمیل به عضو لابی |

### ۲.۳. زیراسند محافظت‌شدهٔ `/users/{uid}/system/quota` (`dailyUsage` و متادیتای ایمن `BYOK`)
*کاربر حق نوشتن مستقیم در این سند را ندارد؛ بروزرسانی اتمی در سرور هنگام مصرف یا ثبت/حذف کلید شخصی انجام می‌شود.*

| نام فیلد | نوع | محدودیت دقیق | توضیح |
| :--- | :--- | :--- | :--- |
| **`dailyUsage.dateUtc`** | `string` | `pattern: ^[0-9]{4}-[0-9]{2}-[0-9]{2}$` (`maxLength: 10`) | تاریخ روز جاری به وقت `UTC` برای ریست خودکار سهمیه |
| **`dailyUsage.aiChats`** | `integer` | `minimum: 0`, `maximum: 10000` | تعداد پیام‌های چت AI مصرف‌شده از سهمیهٔ عمومی امروز |
| **`dailyUsage.aiAnalyses`** | `integer` | `minimum: 0`, `maximum: 1000` | تعداد تحلیل‌های عمیق مربی مصرف‌شده از سهمیهٔ عمومی امروز |
| **`dailyUsage.demoParses`** | `integer` | `minimum: 0`, `maximum: 500` | تعداد دموهای پارس‌شده امروز روی سرور (ضدسوءاستفادهٔ CPU) |
| **`byok.enabled`** | `boolean` | `boolean` (پیش‌فرض `false`) | آیا کاربر کلید شخصی Gemini فعال دارد؟ |
| **`byok.maskedLast4`** | `string \| null` | `maxLength: 12` (مثلاً `"AIza••••1234"`) | **صرفاً** برچسب نمایشی پوشیده؛ کلید خام هرگز در سند خواندنی کاربر قرار نمی‌گیرد. |
| **`byok.updatedAt`** | `timestamp \| null` | Timestamp سرور یا `null` | آخرین زمان ثبت یا حذف کلید شخصی |

### ۲.۴. بودجهٔ حجم و سازگاری با `firebase-blueprint.json`
- **سقف حجم هر سند پروفایل (`/users/{uid}`):** حداکثر ~`1.5 KiB` (کمتر از ۰٫۲٪ سقف `1 MiB` Firestore).
- **سقف حجم کل `users/{uid}/system/*`:** حداکثر ~`1 KiB`.
- **سقف حجم هر سند `/users/{uid}/matches/{matchId}`:** حداکثر ~`12 KiB` (صرفاً خلاصهٔ KPIها، مپ، نتیجه، خلاصهٔ `CT/T` و نقاط داغ رادار؛ فایل‌های `overview.json` و `deep.json` کامل در `Google Drive: CS2 Data` ذخیره می‌شوند).
- **مجموع لیست‌های پروفایل در یک سند:** `preferredMaps` محدود به `<= 9` عضو ثابت؛ هیچ آرایهٔ روبه‌رشدی (مثل لیست نامحدود مچ‌ها یا پیام‌ها) داخل `/users/{uid}` قرار نمی‌گیرد تا مشکل `Denial of Wallet` یا رد شدن سقف `1 MiB` رخ ندهد.

---

## ۳. قرارداد رسمی معیارهای رنک CS2 (`Premier` و `FACEIT Lvl 1–10`)

برای اینکه بازیکنان غریبه بدون نیاز به مقایسه با جمع دوستان، ارزیابی دقیق و انگیزه‌بخش دریافت کنند، تمام رنک‌های Premier و FACEIT روی یک جدول **۷ سطحی یکسان (`tier_1` تا `tier_7`)** نگاشت می‌شوند.

### ۳.۱. جدول نگاشت رنک‌های ورودی به `rankTierId`
| `rankTierId` | معادل **Premier CS Rating** | معادل **FACEIT Level** | برچسب کوتاه فارسی / انگلیسی |
| :--- | :--- | :--- | :--- |
| **`tier_1`** | `1,000 – 4,999` (`< 5k`) | `Level 1 – 2` | `پریمیر زیر ۵k / فیس‌ایت ۱–۲` · `Premier <5k / FACEIT 1–2` |
| **`tier_2`** | `5,000 – 9,999` (`5k–10k`) | `Level 3 – 4` | `پریمیر ۵k–۱۰k / فیس‌ایت ۳–۴` · `Premier 5k–10k / FACEIT 3–4` |
| **`tier_3`** | `10,000 – 14,999` (`10k–15k`) | `Level 5 – 6` | `پریمیر ۱۰k–۱۵k / فیس‌ایت ۵–۶` · `Premier 10k–15k / FACEIT 5–6` |
| **`tier_4`** | `15,000 – 19,999` (`15k–20k`) | `Level 7 – 8` | `پریمیر ۱۵k–۲۰k / فیس‌ایت ۷–۸` · `Premier 15k–20k / FACEIT 7–8` |
| **`tier_5`** | `20,000 – 24,999` (`20k–25k`) | `Level 9` | `پریمیر ۲۰k–۲۵k / فیس‌ایت ۹` · `Premier 20k–25k / FACEIT 9` |
| **`tier_6`** | `25,000 – 29,999` (`25k–30k`) | `Level 10 (2000–2499 ELO)` | `پریمیر ۲۵k–۳۰k / فیس‌ایت ۱۰` · `Premier 25k–30k / FACEIT 10` |
| **`tier_7`** | `30,000+` (`30k+`) | `Level 10+ (2500+ ELO)` | `پریمیر ۳۰k+ / فیس‌ایت ۱۰+ نخبه` · `Premier 30k+ / High ELO` |
| **`unranked`** | بدون رنک انتخاب‌شده | بدون رنک | مقایسهٔ پیش‌فرض با سطح پایهٔ **`tier_3` (میانهٔ رقابتی)** با ذکر صریح در گزارش |

### ۳.۲. جدول اعداد مرجع قطعی به تفکیک سطح رنک (`CS2_RANK_BENCHMARKS`)
*تمامی مقادیر بر اساس شاخص‌هایی هستند که پایپ‌لاین `node_pipeline.mjs` و آمار ثبت‌شدهٔ اسکوربورد واقعاً محاسبه می‌کنند:*

| `rankTierId` | `adr` | `kd_ratio` | `headshot_pct` | `kast_pct` *(دمو)* | `opening_duel_win_pct` | `utility_dmg_per_game` *(۲۲ راند معادل)* | `early_death_pct` *(دمو، کمتر بهتر)* | `untraded_death_pct` *(دمو، کمتر بهتر)* | `clutch_win_pct` *(دمو، ۱vX)* |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`tier_1`** | `64` | `0.88` | `32%` | `64%` | `44%` | `75` | `18%` | `68%` | `14%` |
| **`tier_2`** | `71` | `0.95` | `37%` | `68%` | `47%` | `105` | `15%` | `63%` | `17%` |
| **`tier_3`** | `76` | `1.02` | `42%` | `71%` | `49%` | `135` | `13%` | `58%` | `20%` |
| **`tier_4`** | `81` | `1.08` | `46%` | `73.5%` | `51%` | `165` | `11%` | `54%` | `22%` |
| **`tier_5`** | `85` | `1.14` | `49%` | `75.5%` | `52.5%` | `190` | `9.5%` | `50%` | `25%` |
| **`tier_6`** | `89` | `1.20` | `52%` | `77.5%` | `54%` | `215` | `8%` | `46%` | `27%` |
| **`tier_7`** | `94` | `1.26` | `55%` | `79.5%` | `56%` | `240` | `7%` | `43%` | `30%` |

### ۳.۳. ضرایب تعدیل بر اساس نقش اصلی بازیکن (`mainRole` Modifiers)
برای اینکه یک بازیکن **Support** به‌خاطر K/D کمی پایین‌تر یا یک **AWPer** به‌خاطر هدشات پایین‌تر اشتباهاً ضعیف قضاوت نشود، معیار پایهٔ سطح رنک با ضرایب زیر تعدیل می‌شود:

| `mainRole` | تعدیل `adr` | تعدیل `kd_ratio` | تعدیل `headshot_pct` | تعدیل `utility_dmg` | تعدیل `early_death_pct` | توضیح مربی‌گری |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`entry`** | `+3` | `-0.03` | `+2%` | `-15` | `+3.5%` (تحمل بیشتر) | درگیری اول و شکستن خط دفاع مهم‌تر از آمار امن است. |
| **`awper`** | `+1` | `+0.10` | **`-14%`** | `-25` | `-2.0%` | اسنایپر بادی‌شات می‌زند و بقای بالاتری انتظار می‌رود. |
| **`support`** | `-4` | `-0.05` | `0%` | **`+45`** | `-1.5%` | یوتیلیتی، فلش اسیست و زنده ماندن برای ترید اولویت دارد. |
| **`lurker`** | `+2` | `+0.05` | `+1%` | `-10` | `-2.5%` | مرگ زودهنگام روی لارک پرهزینه است؛ نرخ کلاچ اهمیت دارد. |
| **`igl`** | `-3` | `-0.04` | `0%` | `+25` | `-1.0%` | ترید‌پذیری، یوتیلیتی و تصمیم‌گیری راند مهم‌تر از کیل خام است. |
| **`flex`** | `0` | `0` | `0%` | `0` | `0%` | بدون تعدیل؛ معیار استاندارد کامل رنک اعمال می‌شود. |

*(تمامی مقادیر تعدیل‌شده با سقف/کف منطقی محافظت می‌شوند، مثلاً `early_death_pct >= 4%` و `headshot_pct >= 15%`.)*

---

## ۴. قوانین قضاوت، کفایت داده و خروجی استاندارد `rankBenchmark`

برای رعایت اصل **عدم توهم عددی (Zero-Hallucination Rule)**:
1. **حداقل نمونهٔ آماری:**
   - شاخص‌های مبتنی بر اسکوربورد (`adr`, `kd_ratio`, `headshot_pct`, `utility_dmg_per_game`): حداقل **`>= 3` بازی** برای برچسب `high/medium` (با `1–2` بازی صرفاً با نشانگر صریح `preliminary_sample`).
   - شاخص‌های انحصاری دمو (`kast_pct`, `opening_duel_win_pct`, `early_death_pct`, `untraded_death_pct`, `clutch_win_pct`): صرفاً وقتی **`>= 2` دموی معتبر** موجود باشد (`clutch_win_pct` نیاز به حداقل `>= 4` تلاش کلاچ دارد؛ در غیر این صورت `status: "insufficient_data"` و `targetDelta: null`).
2. **جهت‌دار بودن مقایسه (Polarity):**
   - شاخص‌های مثبت (`adr`, `kd_ratio`, `headshot_pct`, `kast_pct`, `opening_duel_win_pct`, `utility_dmg_per_game`, `clutch_win_pct`): مقدار بالاتر = وضعیت بهتر (`above_tier` وقتی `>= benchmark + tolerance`).
   - شاخص‌های منفی (`early_death_pct`, `untraded_death_pct`): مقدار پایین‌تر = وضعیت بهتر (`above_tier` وقتی `<= benchmark - tolerance`).
3. **بازه‌های تلورانس (`at_tier`) و هدف پلهٔ بعدی (`nextTier`):**
   - هر شاخص هم با **رنک فعلی کاربر (`currentTier`)** و هم با **یک رنک بالاتر (`nextTier = min(tier + 1, tier_7)`)** مقایسه می‌شود.
   - برچسب وضعیت هر ردیف: `above_next_tier` | `above_tier` | `at_tier` | `below_tier` | `insufficient_data`.

### ۴.۱. قرارداد JSON خروجی برای موتور سرور (`server.js`) و UI
```json
{
  "contract": "cs2-coach-rank-benchmark",
  "version": "1.0.0",
  "rankSystem": "faceit",
  "rankLabel": "faceit_6",
  "currentTierId": "tier_3",
  "nextTierId": "tier_4",
  "roleApplied": "entry",
  "isDefaultFallbackTier": false,
  "sample": {
    "totalMatches": 12,
    "validDemoMatches": 7,
    "confidence": "high"
  },
  "summary": {
    "overallPace": "ready_for_next_tier",
    "metricsAboveCurrent": 5,
    "metricsBelowCurrent": 2,
    "strongestVsRank": "opening_duel_win_pct",
    "biggestGapToNextTier": "untraded_death_pct"
  },
  "metrics": [
    {
      "key": "adr",
      "unit": "num",
      "polarity": "higher_better",
      "source": "scoreboard",
      "playerValue": 82.4,
      "currentTierTarget": 79.0,
      "nextTierTarget": 84.0,
      "deltaCurrent": 3.4,
      "deltaNext": -1.6,
      "status": "above_tier"
    }
  ]
}
```

---

## ۵. پیش‌نویس JSON Schema سازگار با `firebase-blueprint.json`

این ساختار پایه در **فاز ۱ (اقدام ۱.۱.۱)** مستقیماً در `/firebase-blueprint.json` و `firestore.rules` بارگذاری خواهد شد:

```json
{
  "entities": {
    "PublicUserProfile": {
      "title": "PublicUserProfile",
      "description": "User-configurable CS2 Coach profile isolated by Firebase Auth UID.",
      "type": "object",
      "required": [
        "uid",
        "email",
        "displayName",
        "rankSystem",
        "rankTierId",
        "mainRole",
        "preferredMaps",
        "preferredLocale",
        "onboardingCompleted",
        "driveFolderLinked",
        "createdAt",
        "updatedAt"
      ],
      "properties": {
        "uid": { "type": "string", "minLength": 6, "maxLength": 128, "pattern": "^[a-zA-Z0-9_:-]+$" },
        "email": { "type": "string", "format": "email", "minLength": 5, "maxLength": 254 },
        "displayName": { "type": "string", "minLength": 2, "maxLength": 40 },
        "avatarUrl": { "type": ["string", "null"], "maxLength": 512, "pattern": "^https://" },
        "steamId64": { "type": ["string", "null"], "minLength": 17, "maxLength": 17, "pattern": "^7656119[0-9]{10}$" },
        "rankSystem": { "type": "string", "enum": ["premier", "faceit", "unranked"] },
        "rankLabel": { "type": ["string", "null"], "maxLength": 32 },
        "rankTierId": { "type": "string", "enum": ["tier_1", "tier_2", "tier_3", "tier_4", "tier_5", "tier_6", "tier_7", "unranked"] },
        "mainRole": { "type": "string", "enum": ["entry", "awper", "support", "lurker", "igl", "flex"] },
        "preferredMaps": {
          "type": "array",
          "maxItems": 9,
          "items": {
            "type": "string",
            "enum": ["mirage", "inferno", "dust2", "nuke", "ancient", "anubis", "overpass", "train", "vertigo"]
          }
        },
        "preferredLocale": { "type": "string", "enum": ["fa", "en"] },
        "onboardingCompleted": { "type": "boolean" },
        "driveFolderLinked": { "type": "boolean" },
        "createdAt": { "type": "string", "format": "date-time" },
        "updatedAt": { "type": "string", "format": "date-time" }
      }
    },
    "UserMembershipState": {
      "title": "UserMembershipState",
      "description": "Server/admin-controlled optional binding to the creator's 5v5 community lobby.",
      "type": "object",
      "required": ["isLobbyMember", "linkedLobbyPlayerId"],
      "properties": {
        "isLobbyMember": { "type": "boolean" },
        "linkedLobbyPlayerId": { "type": ["string", "null"], "maxLength": 64, "pattern": "^[a-zA-Z0-9_-]+$" },
        "linkedByAdminAt": { "type": ["string", "null"], "format": "date-time" }
      }
    },
    "UserDailyUsage": {
      "title": "UserDailyUsage",
      "description": "Server-maintained daily quota counters and masked BYOK status (zero plaintext secrets).",
      "type": "object",
      "required": ["dateUtc", "aiChats", "aiAnalyses", "demoParses", "byokEnabled"],
      "properties": {
        "dateUtc": { "type": "string", "minLength": 10, "maxLength": 10, "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
        "aiChats": { "type": "integer", "minimum": 0, "maximum": 10000 },
        "aiAnalyses": { "type": "integer", "minimum": 0, "maximum": 1000 },
        "demoParses": { "type": "integer", "minimum": 0, "maximum": 500 },
        "byokEnabled": { "type": "boolean" },
        "byokMaskedLast4": { "type": ["string", "null"], "maxLength": 12 },
        "byokUpdatedAt": { "type": ["string", "null"], "format": "date-time" }
      }
    }
  }
}
```
