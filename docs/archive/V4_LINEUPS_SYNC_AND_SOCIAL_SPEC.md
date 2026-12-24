> **⚠️ سند تاریخی / بایگانی‌شده (Archived — `v4.0`):** این سند مربوط به نسخهٔ تکمیل‌شدهٔ قبلی است و تمام اقدامات آن با موفقیت بسته شده‌اند.
> برای نقشهٔ راه فعال `v5.0` به [`/STATUS.md`](../../STATUS.md) و برای فهرست مستندات به [`docs/DOCS_INDEX.md`](../DOCS_INDEX.md) مراجعه کنید.

---

# مشخصات فنی `v4.0` — لاین‌آپ نارنجک، تختهٔ تاکتیک، همگام‌سازی خودکار و ردیاب بن/هم‌تیمی‌ها (`V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md`)

> **وضعیت سند:** 🔵 مرجع فنی برنامه‌ریزی‌شده برای **فازهای ۴، ۵ و ۶** نقشهٔ راه [`/STATUS.md`](../STATUS.md)  
> **اسناد امنیتی و معماری مرتبط:** [`/docs/CODING_CONVENTIONS.md`](./CODING_CONVENTIONS.md) · [`/docs/PROJECT_MAP.md`](./PROJECT_MAP.md) · [`/docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./guides/OAUTH_PRODUCTION_GUIDE.md) · [`/firestore.rules`](../firestore.rules)

این سند معماری داده، قواعد امنیت (ضد-SSRF، رمزنگاری `AES-256-GCM + AAD` و جداسازی مطلق `public_user`) و قراردادهای API را برای سه محور دوم نقشهٔ راه `v4.0` تعریف می‌کند.

---

## ۱. فاز ۴ — بانک لاین‌آپ نارنجک و تختهٔ تاکتیک تیمی (`Lineups & Strat Board`)

### الف) بانک لاین‌آپ نارنجک (`Grenade Lineup Vault`)
دو لایهٔ مکمل ولی جدا از هم طراحی می‌شوند:
1. **لاین‌آپ‌های مرجع مپ‌ها (Curated Library — قابل دسترس برای همهٔ کاربران):**
   - فایل استاتیک دوزبانه در `/public/data/lineups/<mapSlug>.json` (پشتیبان‌گیری و precache اختیاری یا لود تنبل روی تقاضا).
   - هر آیتم شامل:
     - `id`, `map`, `side` (`T` | `CT`), `utility_type` (`smoke` | `flash` | `molotov` | `he`)
     - `title_fa`, `title_en`, `from_callout`, `to_callout`
     - `stand_radar_pos: { radar_x, radar_y, level }`, `land_radar_pos: { radar_x, radar_y, level }`
     - `throw_type` (`jumpthrow` | `standing` | `running` | `w_jumpthrow` | `crouch`)
     - `tickrate_note`, `practice_cmd` (دستور آمادهٔ کنسول مثل `setpos X Y Z; setang P Y 0;`)
     - `aim_cue_fa`, `aim_cue_en`
2. **لاین‌آپ‌های شخصی کاربر (ذخیره‌شده از دموهای خودش در `CS2 Data/lineups.json`):**
   - در جزئیات بازی و روی رادار ۲بعدی (هنگام کلیک روی یک نارنجک موفق با `origin_x/y` و `enemies_blinded > 0` یا `damage > 20`)، دکمهٔ **«ذخیره به‌عنوان لاین‌آپ شخصی»** وجود دارد که مشخصات پرتاب را با نام دلخواه در `CS2 Data/lineups.json` روی Google Drive کاربر ذخیره می‌کند.

### ب) تختهٔ تاکتیک تیمی (`Tactical Strat Board`)
**خط قرمز ایزوله‌سازی:**
- **فضای تحلیل فردی (`solo_pro` / `public_user`):** استراتژی‌ها فقط در فایل شخصی **`CS2 Data/strats.json`** روی Google Drive خود کاربر ذخیره می‌شوند و هیچ داده یا دکمهٔ مربوط به کلاب ۵v۵ نمایش داده نمی‌شود.
- **فضای کلاب ۵v۵ (`community_member`):** استراتژی‌های مشترک تیمی (برای مپ‌های وتو/درفت کلاب) از طریق مسیر محافظت‌شده با گارد `allowPublicUser: false` در `server/routes/lobby.routes.js` و شیت اختصاصی `LobbyStrats` در `sheets-store` ذخیره می‌شوند تا هم‌تیمی‌های کلاب به آن دسترسی داشته باشند.

**ابزارهای بوم تختهٔ تاکتیک:**
- انتخاب مپ (+ طبقهٔ بالا/پایین)
- ابزارهای رسم برداری: `مسیر حرکت (Arrow)`, `اسموک (Smoke Radius)`, `مولوتف (Molotov)`, `فلش (Flash)`, `بازیکن T1..T5 / CT1..CT5`, `متن/برچسب کوتاه`, `پاک‌کن`, `Undo / Redo`
- ذخیره به فرمت JSON سبک (`layers[]`, `items[]`, `notes`) + خروجی تصویر PNG (از `canvas.toDataURL` یا رستر SVG).

---

## ۲. فاز ۵ — همگام‌سازی خودکار مسابقات (`Auto-Sync: Steam & FACEIT`)

### الف) جریان اتصال Steam Match Sharing Code (Premier / Competitive)
برای دانلود خودکار دموهای رسمی Valve **نیازی به پسورد استیم کاربر نیست**. کاربر از صفحهٔ رسمی راهنمای Steam یا بخش تنظیمات خودش ۲ مقدار استاندارد می‌گیرد:
1. **Authentication Code** (کد دسترسی تاریخچهٔ بازی، شبیه `XXXX-XXXXX-XXXX`)
2. **Latest Match Sharing Code** (کد آخرین مچ بازی‌شده، شبیه `CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx`)

**امنیت نگهداری و رمزنگاری:**
- `Authentication Code` مانند کلید BYOK کاربر یک راز حساس شخصی است و **هرگز** نباید در `localStorage` یا متن ساده در Firestore ذخیره شود!
- سمت سرور با همان مکانیزم `AES-256-GCM + AAD` مقید به `uid` (ماژول `server/services/byok.js` یا سرویس جدید `server/services/sync-vault.js`) در مسیر جدید Firestore زیر `/users/{uid}/vault/sync` ذخیره می‌شود.
- **قانون `firestore.rules`:** مانند `/vault/gemini` دسترسی مستقیم کلاینت به `/vault/sync` بسته یا قفل‌شده با کلیدهای سروری بماند و تمام خواندن/نوشتن‌ها از مسیر احراز هویت‌شدهٔ سرور عبور کنند (و در `firestore.rules.test.ts` تست شود).

**گام‌های کار موتور Sync استیم:**
1. فراخوانی HTTPS صریح به میزبان مجاز `api.steampowered.com`:
   `GET /ICSGOPlayers_730/GetNextMatchSharingCode/v1?key=...&steamid=...&steamidkey=...&knowncode=...`
2. پیمایش تا رسیدن به `202` / `n/a` (آخرین بازی) برای جمع‌آوری کدهای جدید (`<= 10` مچ در هر همگام‌سازی برای کنترل نرخ).
3. رمزگشایی `Match Sharing Code` (فرمت Base57 معروف `CSGO-...`) به `{ matchId, outcomeId, tokenId }` برای ساخت متادیتای یکتا (`match_share_code`) و جلوگیری از تکرار.
4. دریافت لینک فایل `.dem.bz2` در دسترس (با پشتیبانی از استراتژی بازیابی لینک رسمی Valve Replay Cluster در بازهٔ نگهداری سرورهای Valve و بازگشت پیام شفاف وقتی دمو منقضی شده باشد).
5. ارسال ایمن فایل به صف محدود `demo-queue.js` با عبور کامل از گاردهای `demo-security.js` (`Magic Header` + `BZ2 Bomb Guard`) و مصرف/کنترل سهمیهٔ `demoParses` در `quota.js`.

### ب) جریان اتصال FACEIT Open API v4
- **احراز هویت و تنظیمات:** کلید سرور `FACEIT_API_KEY` در متغیر محیطی سرور (`process.env.FACEIT_API_KEY` در `.env.example`؛ **صفر قرارگیری در کلاینت**).
- **اتصال کاربر:** تشخیص بازیکن از طریق SteamID64 لینک‌شده (`GET /players?game=cs2&game_player_id={steamId64}`) یا جست‌وجوی نام کاربری FACEIT با تأیید مالکیت.
- **دریافت تاریخچه:** `GET /players/{player_id}/history?game=cs2&limit=20` ← استخراج آمار رنک FACEIT ELO، مپ، نتیجه و `match_id`.
- **دریافت دمو:** بررسی `demo_url` در جزئیات مچ FACEIT (`GET /matches/{match_id}`):
  - گارد **ضد-SSRF اجباری** در `server/services/demo-pipeline/runner.js`: فقط میزبان‌های معتبر HTTPS دامنهٔ دمو (`demos-*.faceit-cdn.net` / `*.backblazeb2.com` / میزبان‌های مجاز مشخص‌شده) و بدون امکان ریدایرکت به IPهای داخلی (`127.0.0.1`, `169.254.*`, `10.*`).
  - در صورت منقضی شدن لینک دمو، ثبت خلاصهٔ امتیازی مچ (`scoreboard`) به‌صورت صادقانه با برچسب `Demo Expired` بدون توهم آمار دمو!

### ج) ضدتکرار و همگام‌سازی خودکار پس‌زمینه (Deduplication)
- کلید یکتا در `matches-index.json` و `/users/{uid}/matches`: `externalMatchKey` (مثل `steam_share:<matchId>` یا `faceit:<matchId>`) و `sourceSha256`.
- قبل از شروع دانلود یا پردازش دمو، کلید یکتا با ایندکس Drive کاربر تطبیق داده می‌شود تا سهمیهٔ کاربر هدر نرود.

---

## ۳. فاز ۶ — ردیاب بن/چیت و ماتریس هم‌تیمی‌های مکرر (`Ban Tracker & Queue Synergy`)

### الف) ردیاب بن و چیت (`Ban / VAC / Game Ban Tracker`)
- **منبع رسمی:** Steam Web API endpoint `ISteamUser/GetPlayerBans/v1` (امکان بررسی دسته‌ای تا `100` شناسهٔ SteamID64 در هر درخواست HTTPS به `api.steampowered.com`!).
- **معماری و بهینه‌سازی نرخ (Rate-Limit + Cache):**
  - کش سمت سرور برای هر SteamID64 (مثلاً `TTL = 12 ساعت`, سقف کلیدهای کش `5,000`) تا با بازکردن مکرر صفحات توسط کاربران، محدودیت Steam API پر نشود.
  - افزودن متد در `server/services/steam.js` (با استفاده از `isAllowedSteamHostname` و تایم‌اوت مشخص) و روت `POST /api/steam/player-bans` با `requirePlayerAuth` و rate-limit دقیق.
- **تجربهٔ کاربری:**
  - **در اسکوربورد جزئیات بازی (`/matches`):** نمایش نشانگر صریح `VAC Ban` یا `Game Ban (X روز قبل)` کنار نام بازیکنانی که بن شده‌اند، با تفکیک رنگی ملایم بین هم‌تیمی و حریف.
  - **در آرشیو و داشبورد:** کارت خلاصهٔ **«سلامت لابی‌ها»** (مثلاً `۳ بازی از ۲۴ بازی دارای حداقل ۱ بازیکن بن‌شده` + تفکیک هم‌تیمی/حریف و فیلتر «فقط بازی‌های دارای بن»).

### ب) ماتریس هم‌تیمی‌های مکرر (`Frequent Teammates & Synergy Matrix`)
**ایزوله‌سازی کامل بین دو فضای برنامه:**
1. **در فضای شخصی (`CS2 Data` / `/matches` و تب جدید «هم‌تیمی‌ها»):**
   - محاسبهٔ سمت کلاینت (یا سرویس سبک بدون نشت سرور) روی فایل `matches-index.json` + خلاصهٔ `scoreboard` دموهای خود کاربر.
   - استخراج بازیکنانی که حداقل `۲` یا `۳` بازی همراه شما (در یک تیم در اسکوربورد دمو) بوده‌اند؛ حذف خود بازیکن.
   - ستون‌های آماری برای هر هم‌تیمی:
     - `games_together`, `win_rate_together_pct`, `solo_win_rate_delta` (مقایسهٔ نرخ برد با او در برابر نرخ برد کلی شما)
     - `avg_adr_together`, `avg_kd_together`
     - `trades_for_you` / `trades_by_you` و `teammate_flashes_against_you` (از دل خروجی دموهای `deep/overview`!).
2. **در فضای کلاب ۵v۵ (`community_member` فقط در تب کلاب):**
   - اتصال به داده‌های کلاب (`sheets-store`) و نمایش هم‌تیمی‌های بهاره/فرتنگ صرفاً در نمای کلاب با حفظ قفل `allowPublicUser: false`.
3. **قانون `AI Coach`:** اگر کاربر عمومی (`public_user`) با مربی دربارهٔ هم‌تیمی‌هایش سؤال بپرسد، فقط داده‌های ماتریس شخصی `CS2 Data` در کانتکست `solo_pro` تزریق می‌شود و **هیچ** اسمی از اعضای کلاب ۵v۵ نشت نمی‌کند.
