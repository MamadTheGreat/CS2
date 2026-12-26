> 📦 **سند تاریخی / بایگانی‌شده (Archived — v5.0):** این مشخصات فنی مربوط به نسخهٔ تکمیل‌شدهٔ `v5.0` است و صرفاً برای سابقه نگهداری می‌شود؛ کد واقعی روی دیسک و [`/docs/PROJECT_MAP.md`](../PROJECT_MAP.md) معیار فعلی هستند.

# مشخصات فنی `v5.0` — کالیبراسیون داده، Match Rating & Swing، ریپلی تطبیقی ۶۴ تیک و زیرساخت خودمیزبان (`V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`)

> **وضعیت سند:** 🔵 مرجع فنی برنامه‌ریزی‌شده برای **فازهای ۱، ۲، ۳ و ۴** نقشهٔ راه [`/STATUS.md`](../STATUS.md)  
> **اسکیماهای مرجع:** `/demo-extractor/Schema for AI/cs2-ai-overview.schema.json` · `/demo-extractor/Schema for AI/cs2-ai-deep.schema.json` · `/demo-extractor/node_pipeline.mjs`  
> **مستندات پیشین (بایگانی):** [`/docs/archive/V4_ANALYTICS_AND_REPLAY_SPEC.md`](./archive/V4_ANALYTICS_AND_REPLAY_SPEC.md) · [`/docs/PROJECT_MAP.md`](./PROJECT_MAP.md) · [`/docs/CODING_CONVENTIONS.md`](./CODING_CONVENTIONS.md)

این سند فرمول‌های دقیق ریاضی، ساختار فایل باینری `replay.bin.gz`، معماری ریپلی تطبیقی ۶۴Hz و نقشهٔ راه مقیاس‌پذیری خودمیزبان (`5` ← `100,000` کاربر) را برای اجرای بی‌ابهام فازهای ۱ تا ۴ مشخص می‌کند.

---

## ۱. فاز ۱ — کالیبراسیون دقیق داده‌ها در نبود `spotted_by`

### الف) ریشه‌یابی مشکل مشاهده‌شده در `v4.0`
در تست واقعی دموهای خام `Dust2.dem.bz2` و `Inferno.dem.bz2` (گام `۷.۲.۱` در `STATUS_V4.md`):
- در `demo-extractor/node_pipeline.mjs` خطوط `2255` و `2312`، بررسی خط دید واقعی به آرایهٔ `spotted_by` وابسته است.
- در ردیف‌های fallback خروجی `@laihoe/demoparser2` که `spotted_by` غایب است، محاسبه‌گر `time_to_damage_ms` از مخروط دید `±35°` **بدون بررسی مانع/اسموک/فاصله** استفاده می‌کند؛ این باعث می‌شود لحظهٔ شروع درگیری از ابتدای پنجرهٔ `1.5s` ثبت شود و:
  - میانگین `TTD` روی `~1466–1469 ms` (تورم غیرواقعی) بایستد؛
  - و میانگین `aim_rating` به `29.9–39.5` کشیده شود.

### ب) استراتژی ۳لایهٔ کالیبراسیون (`Calibration v5.0`)
1. **مجموعهٔ دادهٔ طلایی (`Golden Calibration Set`):**
   - فایل مرجع سبک در `/demo-extractor/tests/fixtures/ttd_golden_duels.json` شامل حداقل `30` دوئل دستی/تأییدشده از دموهای `Dust2` و `Inferno` (باز و بدون مانع، پشت اسموک، پشت دیوار/وال‌بنگ، پشت فلش، و تعقیب زاویه).
   - اسکریپت ممیزی `/demo-extractor/tests/calibration_audit_test.mjs` برای محاسبهٔ `MAE` (میانگین خطای مطلق) و مقایسهٔ قبل/بعد از تغییر هر آستانه.
2. **تشخیص هندسی خط دید و انسداد در نبود `spotted_by` (`Occlusion Fallback`):**
   - **لایهٔ ۱ (رسمی):** اگر `Array.isArray(spotted_by)` در دسترس بود → `exposure_source = "spotted_by"` (`confidence: "high"`).
   - **لایهٔ ۲ (انسداد اسموک و دیوار/ارتفاع):** در نبود `spotted_by`:
     - حذف تیک‌هایی که پرتو ۲بعدی/۳بعدی بین چشم مهاجم و هدف از مرکز **اسموک فعال** (`radius ≈ 144 units`، عمر `1.5s..18s` پس از pop) عبور می‌کند.
     - حذف تیک‌هایی که بازیکن مهاجم یا هدف در حالت `blind_duration` مؤثر (`>= 1.2s`) بوده است.
     - محدودسازی زاویهٔ پیش‌نشانه به مخروط واقعی‌تر `±18°` افقی / `±12°` عمودی (و بررسی حرکت تجمعی هدف: اگر در `3` تیک پیوسته در همین مخروط و اختلاف ارتفاع `|Δz| <= 120` باشد، `exposure_tick` شروع می‌شود).
     - استفاده از بازهٔ جست‌وجوی تطبیقی `[0.08s .. 1.2s]` و تشخیص **اولین شلیک پاسخ (`first_shot_tick`)** به‌عنوان شاخص جایگزین `time_to_first_shot_ms` تا دوئل‌هایی که تیر اول خطا رفته از دوئل‌هایی که بازیکن دیر واکنش نشان داده تفکیک شوند.
     - برای بررسی دیوار/ساختار در مپ‌های دارای دادهٔ ناوبری/کال‌آوت: افزودن لایهٔ اختیاری سبک `occlusion_grid` یا `z_band` (برای مپ‌های چندطبقه مثل `Nuke` / `Vertigo` / `Train` جهت رد کامل دید بین طبقهٔ بالا و پایین با `|Δz| > 130`).
   - **لایهٔ ۳ (برچسب صداقت `Confidence` و قانون `null`-Safe):**
     - `aim_mechanics.ttd_confidence`: یکی از مقادیر `"high"` (`>= 60%` دوئل‌ها با `spotted_by`) | `"medium"` (فیلتر اسموک/زاویهٔ تنگ + `>= 8` دوئل معتبر) | `"low"` (`5–7` دوئل بدون `spotted_by`) | `"unavailable"`.
     - اگر هیچ دوئل تمیزی با `exposure_source` معتبر پیدا نشد یا `ttd_confidence === "unavailable"` → `time_to_damage_ms = null` و حذف امن از وزن `aim_rating` (بازنرمال‌سازی وزن‌های باقی‌مانده؛ **هرگز** با عدد ساختگی یا `0` جایگزین نشود!).
3. **بازتنظیم وزن‌ها و منحنی نرمال‌سازی `aim_rating` (`0–100`):**
   - پس از رفع تورم `TTD` روی دموهای خام `Dust2` و `Inferno`، هدف واقعی توزیع میانهٔ `TTD` بازیکنان متوسط: `~350–650 ms` (به‌جای `~1466 ms`) و توزیع `aim_rating`: میانگین `~48–62` (نه `29.9`).
   - مستندسازی فیلدهای اختیاری جدید در `cs2-ai-overview.schema.json`:
     - `time_to_first_shot_ms` (`number | null`)
     - `ttd_confidence` (`"high" | "medium" | "low" | "unavailable"`)
     - `ttd_source_breakdown` (`{ spotted_by, geometry_fallback, filtered_smoke, filtered_wallbang }`)

### ج) معیار تأیید کالیبراسیون
- میانگین خطای `TTD` روی فیکسچر `ttd_golden_duels.json` باید حداقل `50%` نسبت به خط پایهٔ `v4.0` کاهش یابد.
- در مپ‌های چندطبقه (`Nuke`, `Vertigo`) هیچ دوئل بین طبقهٔ بالا و پایین نباید `exposure` کاذب بسازد.
- روی دموهای خام `Dust2` و `Inferno`، همهٔ آمارها با `0` خطای اسکیما و برچسب دقیق `ttd_confidence` ثبت شوند.

---

## ۲. فاز ۲ — ریتینگ تک‌عددی استاندارد (`MatchMind Rating`) و نمودار `Swing / Win-Prob`

### الف) فرمول شفاف و بازتولیدپذیر `MatchMind Rating` (مقیاس مرکزی `1.00`)
هدف: ارائهٔ یک عدد استاندارد و فوری برای ارزیابی عملکرد هر بازیکن در یک راند و کل مسابقه (مشابه فلسفهٔ `HLTV Rating` / `Leetify Rating` اما کاملاً شفاف، بدون جعبهٔ سیاه و مستقل از برند ثالث):

- **مقیاس:** میانگین یک بازیکن هم‌تراز = **`1.00`** · بازی خوب = **`1.15+`** · عالی = **`1.35+`** · ضعیف = **`< 0.85`**.
- **۵ ستون اصلی (`null`-safe، بدون نیاز اجباری به `deep.json` برای حالت پایه):**
  1. **Impact (`I` — وزن `0.28`):** مولتی‌کیل‌ها (`2K..5K`)، کیل‌های آغازین (`Entry Kills` / `First Deaths`)، کلاچ‌های برنده (`1vX`) و **دلتای احتمال برد راند (`Round Swing`)** وقتی موجود باشد.
  2. **Damage (`D` — وزن `0.24`):** `ADR / 80` (با تعدیل ملایم بر اساس اقتصاد/ساید؛ در راندهای اکوی کامل ضریب منصفانه).
  3. **Survival & KAST (`K` — وزن `0.20`):** ترکیب `KAST%` و نرخ بقا (`1 - DPR`).
  4. **Kills per Round (`KR` — وزن `0.18`):** `KPR / 0.72` همراه وزن بیشتر برای کیل‌های تریدشده و بازکننده.
  5. **Support / Utility (`S` — وزن `0.10`):** `flash_assists`، دمیج یوتیلیتی و تریدهای موفق به ازای هر راند (اگر `deep` موجود نبود یا `null` بود، وزن روی ۴ ستون دیگر بازنرمال می‌شود).
- **خروجی اجباری برای هر بازیکن (`match_rating` در `overview.json`):**
  ```json
  "match_rating": {
    "version": "1.0",
    "overall": 1.18,
    "ct_rating": 1.24,
    "t_rating": 1.11,
    "win_prob_swing_avg": 2.4,
    "win_prob_swing_total": 48.0,
    "components": {
      "impact": 1.26,
      "damage": 1.15,
      "kast_survival": 1.09,
      "kills": 1.22,
      "support": 1.05
    },
    "confidence": "high"
  }
  ```

### ب) مدل قطعی `Win-Probability` و سهم `Round Swing`
در هر راند زنده، وضعیت بازی در هر رویداد تغییرکننده (`player_death`, `bomb_planted`, `bomb_defused`) به‌صورت `(aliveCT, aliveT, bombPlanted, timeBucket, eqTierDiff)` تعریف می‌شود:
1. **جدول احتمال برد سبک و قطعی (`/demo-extractor/win_prob_table.mjs`):**
   - ماتریس `(aliveCT: 0..5, aliveT: 0..5, bombPlanted: 0|1)` کالیبره‌شده بر پایهٔ تئوری استاندارد CS2 MR12 (مثلاً `5v5` بدون بمب: `CT ≈ 53%`, `5v5` پس از پلنت: `T ≈ 70%`, `1v1` بدون بمب: `50%`, `1v1` پس از پلنت: `T ≈ 68%`, `5v4` بدون بمب: `CT ≈ 69%`) به‌همراه تعدیل ملایم اقتصادی (حداکثر `±8%` بر اساس تفاوت ارزش تجهیزات در شروع راند).
   - بازهٔ خروجی همیشه در `[0.0, 100.0]` محدود (`clamped`) و مستقل از نتیجهٔ نهایی راند است.
2. **انتساب `Swing` به بازیکن:**
   - هر تغییر احتمال برد $\Delta P = P_{\text{after}} - P_{\text{before}}$ (از دید تیمِ عمل‌کننده):
     - کیل/مرگ: سهم مثبت به قاتل (و `~25%` سهم کمکی به `assister` یا `flash_assister` در صورت ثبت)، و سهم منفی متناظر به مقتول.
     - پلنت بمب: سهم مثبت به بمب‌کار (`+ΔP`).
     - دیفیوز بمب: سهم مثبت به دیفیوزکننده (`+ΔP`).
   - نتیجه: `round_swing[]` (راندبه‌راند) + `swing_total` و `swing_avg_per_round` (درصد تغییر احتمال برد ایجادشده توسط بازیکن).
3. **بصری‌سازی در UI (`/public/js/components/swing-chart.js`):**
   - نمودار ستونی/میله‌ای دوجهتهٔ SVG (سبز لیمویی `#c8f36b` برای `+Swing`، قرمز مرجانی `#ff6269` برای `-Swing`) در تب جدید یا بالای تب خلاصهٔ جزئیات مسابقه (`/matches`) با قابلیت کلیک روی هر راند برای پرش مستقیم به **پخش ۲بعدی همان راند**.
   - نمایش نمودار خطی **تغییر احتمال برد درون راند** (`0% → 100%`) در کنار تایم‌لاین ریپلی رادار.

---

## ۳. فاز ۳ — ریپلی تطبیقی ۶۴ تیک و قالب فشردهٔ `replay.bin.gz`

### الف) نرخ نمونه‌برداری تطبیقی ۶۴Hz (`Adaptive 64Hz`)
مطابق تصمیم نهایی کاربر: **دقت حداکثری در لحظات حساس و حجم کم در لحظات آرام.**

| وضعیت راند / لحظه | نرخ نمونه‌برداری | فاصلهٔ تیک (`tickrate = 64`) | توضیح |
| :--- | :---: | :---: | :--- |
| **درگیری داغ (`Combat Burst`):** `[t-1.0s .. t+1.0s]` پیرامون `weapon_fire` با فاصلهٔ هدف نزدیک، `player_hurt`, `player_death`, `bomb_planted`, `bomb_defused`, `player_blind` | **`64 Hz`** | **`1` تیک** | حرکت کاملاً پیوستهٔ پیک‌کردن، اسپری، ترید و فلیك‌ها روی رادار |
| **انتقال/پخش یوتیلیتی (`Utility / Duel Setup`):** حرکت نارنجک در هوا یا `±2.0s` پیرامون مرگ/پلنت | **`16–32 Hz`** | **`2–4` تیک** | پرواز نرم نارنجک و موقعیت‌یابی تیمی |
| **حرکت عادی / روتیشن آرام (`Quiet Live`):** بدون رویداد حساس | **`8 Hz`** | **`8` تیک** | صرفه‌جویی ~۸۷٪ در حجم بدون از دست دادن مسیر حرکت |
| **زمان فریز (`Freeze Time`) و پایان راند (`Post-Round`)** | **`2 Hz`** | **`32` تیک** | فقط نمایش خرید و جابه‌جایی آغازین |

> نکته: اگر نرخ پایهٔ `deep.json` در `v4.0` برابر `REPLAY_BASE_INTERVAL_TICKS = 16` (`4 Hz`) بود، با این الگوی تطبیقی، لحظات درگیری **`16×` دقیق‌تر** (`64 Hz`) می‌شوند!

### ب) جداسازی و طراحی قالب باینری `replay.bin.gz`
برای آنکه `deep.json` بسیار سبک بماند (`هدف: < 1.5 MB` به‌جای `4.9–6.3 MB` فعلی) و در عین حال ریپلی ۶۴Hz به‌راحتی در Google Drive و مرورگر موبایل لود شود:

1. **جداسازی فایل در پوشهٔ مسابقه (`CS2 Data/matches/<id>/`):**
   - `overview.json` (`~150–250 KB` — بدون تغییر نقش)
   - `deep.json` (`< 1.5 MB` — فقط رویدادهای ساختاری، `mistakes`، `utility_throws`، خلاصهٔ راندها، `swing` و نشانگر `replay_asset: { file: "replay.bin.gz", format: "mmr1", adaptive_hz: true }`)
   - `replay.bin.gz` (`هدف: ~0.8–2.5 MB` فشرده‌شده با `gzip` — شامل تمام فریم‌های تطبیقی ۶۴Hz!)
2. **ساختار باینری `MMR1` (`Little-Endian`، قبل از `gzip`):**
   - **Header (`32` بایت):**
     - `magic`: `4` بایت ASCII `"MMR1"`
     - `version`: `uint16` (`1`)
     - `tickrate`: `uint16` (`64`)
     - `roundCount`: `uint16`
     - `playerCount`: `uint16` (`10`)
     - `flags`: `uint32` (بیت `0`: `adaptive_hz`, بیت `1`: `has_weapon_id`, بیت `2`: `has_economy`)
     - `metadataLength`: `uint32` (طول JSON کوچک جدول `playerIds`, `weaponDict`, `roundTickOffsets`)
     - `reserved`: `12` بایت صفر
   - **Metadata Block:** رشتهٔ UTF-8 سبک (`playerId[]`, `weaponDict[]`, `rounds[].{ round_number, start_tick, end_tick, frame_count, byte_offset }`).
   - **Frame Blocks (Delta-Encoded + Varint / Quantized):**
     - برای هر فریم: `delta_tick` (`varint`), `alive_bitmask` (`uint16` — ۱۰ بیت برای ۱۰ بازیکن).
     - برای هر بازیکن **زنده** در فریم (با کدگذاری دلتای `prev` برای فشردگی عالی با `gzip`):
       - `dx_q`, `dy_q`, `dz_q` (کوانتیزه‌شده به `0.25 unit` با `zigzag varint`)
       - `dyaw_t`, `dpitch_t` (`0.1 deg`)
       - `flags_delta`: بیت‌هایی برای تغییر `health`, `armor`, `weapon_idx`, `money_q`, `equip_q`, `scoped`, `ducked`, `has_c4` — فیلدهای بدون تغییر هیچ بایتی مصرف نمی‌کنند!
3. **دیکدر کلاینت (`/public/radar-map.js` + `drive-fs.js`):**
   - استفاده از API بومی مرورگر **`DecompressionStream('gzip')`** (بدون نیاز به هیچ کتابخانهٔ خارجی؛ با fallback واضح در صورت عدم پشتیبانی).
   - حفظ **۱۰۰٪ سازگاری عقب‌رو (`Backward Compatibility`)**: اگر `replay.bin.gz` نبود (دموهای `v4.0`)، رادار به‌صورت خودکار از `deep.json -> snapshots_by_player` می‌خواند.
   - اضافه شدن **حالت کیفیت/نشانگر `64Hz` روی HUD رادار** در لحظات درگیری (`combat burst`) و کنترل حافظه با کش محدود `LRU` (حداکثر `2` مچ باز در RAM).
4. **به‌صرفه‌سازی و مدیریت حجم روی Google Drive:**
   - یک دمو رگولیشن پس از فشرده‌سازی: `overview` (~200 KB) + `deep` (~1 MB) + `replay.bin.gz` (~1.5–2.5 MB) ≈ **`3–4 MB`** (کمتر از حجم تک‌فایل `deep.json` فعلی **`4.9–6.3 MB`** با **۱۶ برابر دقت بیشتر در درگیری‌ها!**).

---

## ۴. فاز ۴ — آمادگی مقیاس‌پذیری و استقرار خودمیزبان (`5` → `100,000` کاربر)

### الف) تنگناهای کشف‌شده در کد فعلی (`package.json` و `server/`)
1. **صف درون‌حافظه‌ای (`server/services/demo-queue.js`):** با ری‌استارت سرور، تمام جاب‌های صف پاک می‌شوند و امکان اجرای چند Worker موازی وجود ندارد.
2. **بازکردن `.dem.bz2` در JS (`unbzip2-stream`):** کندتر و پرمصرف‌تر از `lbzip2`/`bzip2` بومی لینوکس در ترافیک بالا.
3. **پردازش تکراری دموهای مشترک:** اگر ۱۰ بازیکنِ یک مسابقه (Premier یا FACEIT) همه بازی را آپلود/سینک کنند، بدون `deduplication` سراسری، دمو `۱۰ بار` پارس می‌شود!
4. **نبود بسته‌بندی کانتینری:** برای اجرای آسان روی VPS شخصی کاربر نیاز به `Dockerfile`، `docker-compose.yml`، `healthcheck` واقعی و اسکریپت backup/env هست.

### ب) معماری رابط صف و استقرار مرحله‌ای
| مقیاس کاربر | چیدمان پیشنهادی سرور | هزینهٔ سخت‌افزاری تقریبی | تغییر لازم در کد |
| :---: | :--- | :--- | :--- |
| **`5 – 500` کاربر** | ۱ VPS کوچک (`2 vCPU / 4 GB RAM`) + Docker Compose (`web+worker` یکجا) + Caddy HTTPS | بسیار اقتصادی | حالت `QUEUE_DRIVER=memory` + `lbzip2` بومی با fallback |
| **`500 – 10,000` کاربر** | ۱ سرور Web/API سبک + ۱ Worker مجزا برای دمو (`4–8 vCPU / 8–16 GB RAM`) + Redis + Cloudflare CDN | متوسط و قابل پیش‌بینی | حالت `QUEUE_DRIVER=redis` + تفکیک `APP_ROLE=web\|worker` |
| **`10,000 – 100,000` کاربر** | ۱–۲ Web/API + ۲–۴ Demo Worker + Redis + CDN + کش هش مسابقات مشترک | هزینهٔ غالب: سهمیهٔ Firestore/Gemini/APIها نه VPS | فعال‌سازی `match_hash` deduplication (کش موقت/رمزنگاری‌شده بدون نشت دادهٔ خصوصی) |

### ج) طراحی رابط‌های کلیدی (بدون تحمیل وابستگی سنگین در `v5.0`)
1. **`server/services/queue-adapter.js`:**
   - رابط مشترک `enqueue(job)`، `cancel(jobId)`، `getStatus(jobId)`، `getStats()`.
   - پیاده‌سازی پیش‌فرض `MemoryQueueAdapter` (بدون تغییر رفتار فعلی) + طراحی آماده و مستند `RedisQueueAdapter` (فعال با `QUEUE_DRIVER=redis` و `REDIS_URL` اختیاری، بدون نیاز به Redis در توسعهٔ محلی).
2. **`native bzip2` با fallback امن:**
   - در `/server/services/demo-pipeline/decompress.js`: تشخیص یک‌بارهٔ وجود `lbzip2` یا `bzip2` در سیستم‌عامل (از طریق `spawn` بدون shell — `shell: false`!) همراه محدودیت سخت‌گیرانهٔ سقف بایت خروجی (`anti-BZ2-bomb`) و بازگشت خودکار به `unbzip2-stream` اگر ابزار بومی نصب نبود.
3. **Deduplication سراسری با حفظ حریم خصوصی:**
   - کلید ناشناس: `sha256(dem_header + match_signature)` (یا `faceit:<matchId>` / `steam_share:<matchId>`) **بدون ذخیرهٔ اسم یا ایمیل کاربر در کلید**.
   - فقط اگر کاربر موافقت/حالت کش را فعال کند، خروجی پایهٔ `parsed` (بدون اطلاعات شخصی/BYOK/توکن) در یک کش موقت TTL-دار (`۲۴h`) استفاده می‌شود تا از پارس تکراری یک دموی ۳۰۰MB توسط چند بازیکن جلوگیری شود.
4. **پکیج استقرار خودمیزبان (`/deploy/`):**
   - `Dockerfile` چندمرحله‌ای (شامل `lbzip2`، کاربر غیر-root، `HEALTHCHECK`)
   - `docker-compose.yml` (سرویس `app`، سرویس اختیاری `worker`، سرویس اختیاری `redis` با profile، و `caddy` برای SSL خودکار)
   - `/docs/guides/SELF_HOSTING_GUIDE.md` (راهنمای گام‌به‌گام فارسی/انگلیسی از خرید VPS تا HTTPS، تنظیم `.env`، بکاپ، مانیتورینگ و ارتقا).
   - Endpoint سلامت واقعی `GET /api/health` (بدون افشای راز، فقط وضعیت فرآیند/صف/نسخه).
