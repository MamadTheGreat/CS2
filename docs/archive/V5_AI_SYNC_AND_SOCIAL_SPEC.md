> 📦 **سند تاریخی / بایگانی‌شده (Archived — v5.0):** این مشخصات فنی مربوط به نسخهٔ تکمیل‌شدهٔ `v5.0` است و صرفاً برای سابقه نگهداری می‌شود؛ کد واقعی روی دیسک و [`/docs/PROJECT_MAP.md`](../PROJECT_MAP.md) معیار فعلی هستند.

# مشخصات فنی `v5.0` — مربی هوشمند عاملی (Agentic AI)، همگام‌سازی بی‌کلیک، لیگ‌ها و قابلیت‌های رشد (`V5_AI_SYNC_AND_SOCIAL_SPEC.md`)

> **وضعیت سند:** 🔵 مرجع فنی برنامه‌ریزی‌شده برای **فازهای ۵، ۶ و ۷** نقشهٔ راه [`/STATUS.md`](../STATUS.md)  
> **ماژول‌های مرتبط:** `/server/routes/ai.routes.js` · `/server/services/ai-context/chat-context.js` · `/server/services/gemini.js` · `/server/services/auto-sync.js` · `/server/services/steam-sync.js` · `/server/services/faceit.js` · `/public/js/components/strat-board.js` · `/public/js/lobby/players.js`  
> **مستندات پیشین (بایگانی):** [`/docs/archive/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md`](./archive/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md) · [`/docs/V5_SECURITY_REDTEAM_SPEC.md`](./V5_SECURITY_REDTEAM_SPEC.md)

این سند معماری یکپارچه‌سازی عمیق هوش مصنوعی با کل قابلیت‌های برنامه، جریان بی‌کلیک همگام‌سازی خودکار (همراه `ProviderAdapter` برای لیگ‌های جدید) و قابلیت‌های ارزش‌آفرین جانبی را تعریف می‌کند.

---

## ۱. فاز ۵ — مربی هوشمند عاملی (`Coach Action Engine`)

### الف) هدف
در `v4.0` هوش مصنوعی فقط متن تولید می‌کرد و کنار امکانات چسبانده شده بود. در `v5.0`، مربی هوشمند می‌تواند از طریق **Function Calling کنترل‌شده و Allowlistشده** مستقیماً با بخش‌های واقعی برنامه تعامل کند:
- پرش کاربر به لحظهٔ دقیق روی رادار ۲بعدی (`64Hz`)
- رسم شماتیک تاکتیک/لاین‌آپ روی تختهٔ تاکتیک (`Strat Board`)
- ساخت هدف بازی بعدی (`Next-Match Goal`) یا تسک تمرینی (`To-Do List`) با تأیید کاربر
- مقایسهٔ ساختاریافتهٔ دو مسابقه یا توضیح یک اشتباه راندی خاص

### ب) لیست سفید ابزارهای مجاز (`ALLOWLISTED_COACH_TOOLS`)
هر ابزار دارای اسکیمای سخت‌گیرانهٔ JSON در `/server/services/ai-tools/registry.js` و اعتبارسنجی مجدد سمت سرور **و** کلاینت است:

| نام ابزار | پارامترهای اصلی (اعتبارسنجی‌شده) | نیاز به تأیید کاربر؟ | اثر در UI / داده |
| :--- | :--- | :---: | :--- |
| **`open_radar_replay`** | `{ matchId, roundNumber: 1..60, startSec: 0..180, focusPlayerId? }` | خیر (فقط ناوبری) | دکمه/اکشن مستقیم برای باز کردن رادار روی راند و ثانیهٔ دقیق |
| **`highlight_mistake_evidence`** | `{ matchId, roundNumber, mistakeCode }` | خیر (فقط نمایش) | باز کردن جزئیات اشتباه با هایلایت رویدادهای مستند |
| **`draw_strat_diagram`** | `{ mapSlug, side: "T"\|"CT", title, notes?, elements: [{ type: "arrow"\|"smoke"\|"flash"\|"molotov"\|"player", x: 0..1024, y: 0..1024, x2?, y2?, label? }] }` | بله برای ذخیره (پیش‌نمایش فوری بدون ذخیره) | پیش‌نمایش زنده روی `strat-board.js`؛ با کلیک «ذخیره» در `CS2 Data/strats.json` (یا شیت کلاب در حالت کلاب) ثبت می‌شود |
| **`propose_goal`** | `{ title, metricKey, targetValue, timeframeMatches: 3\|5\|10 }` | **بله (Human-in-the-Loop)** | نمایش کارت تأیید در چت؛ فقط با کلیک کاربر در `/users/{uid}/goals` ثبت می‌شود |
| **`propose_practice_todos`** | `{ items: [{ title, category, mapSlug?, priority: "high"\|"med"\|"low" }] }` (سقف `5` مورد) | **بله (Human-in-the-Loop)** | کارت تأیید برای افزودن مستقیم به `To-Do List` داشبورد |
| **`compare_two_matches`** | `{ matchIdA, matchIdB, focusMetrics[] }` | خیر (فقط خواندن) | رندر کارت مقایسهٔ ساختاریافتهٔ دو مسابقه بر اساس آمار واقعی |

### ج) خطوط قرمز امنیتی و ایزوله‌سازی Agentic AI
1. **ممنوعیت مطلق اجرای خودکار عملیات ماندگار/مخرب:** هیچ نوشتن در Firestore، Google Drive یا Google Sheets بدون کلیک تأیید صریح کاربر روی کارت اکشن انجام نمی‌شود (`dryRun / proposal` پیش‌فرض).
2. **صفر تزریق غیرمستقیم (`Prompt Injection`):** نام بازیکنان، نام فایل دمو، یادداشت استراتژی و متن چت از لایهٔ sanitizer می‌گذرند و به عنوان دادهٔ غیرقابل‌اعتماد علامت‌گذاری می‌شوند. اگر مدل ابزاری خارج از لیست یا با آرگومان نامعتبر برگرداند، **رد و لاگ بدون افشای راز** می‌شود (جزئیات تست حمله در `V5_SECURITY_REDTEAM_SPEC.md`).
3. **جداسازی کامل دو فضا (`solo_pro` vs `کلاب ۵v۵`):**
   - در فضای `solo_pro` / `public_user`: `draw_strat_diagram` فقط اجازهٔ پیش‌نمایش/ذخیره در `CS2 Data/strats.json` شخصی را دارد و هرگز به کلاب ۵v۵ متصل نمی‌شود.
   - در `club` mode برای کاربران رسمی کلاب (`isLobbyMember`) و فقط با قفل `allowPublicUser: false`.
4. **قانون `Zero-Hallucination` در `matchId` / `roundNumber`:** سرور بررسی می‌کند که `matchId` در ایندکس مجاز خود کاربر وجود داشته باشد و `roundNumber` در بازهٔ راندهای همان مسابقه باشد.
5. **پشتیبانی BYOK و سهمیه:** اکشن‌های هوشمند در همان چرخهٔ سهمیهٔ `quota.js` (یا کلید شخصی رمزنگاری‌شدهٔ `/vault/gemini`) اجرا می‌شوند.

---

## ۲. فاز ۶ — همگام‌سازی خودکار بی‌کلیک و معماری `ProviderAdapter` برای لیگ‌ها

### الف) تصمیم معماری برای همگام‌سازی بی‌کلیک در کنار Google Drive
> **نکتهٔ مهم (تضمین سادگی کاربری + حداکثر امنیت):** هم‌اکنون توکن `drive.file` گوگل درایو صرفاً در RAM نگهداری می‌شود (`Zero Secrets`). بنابراین اگر کاربر مرورگر را ببندد، سرور به‌طور مستقیم به Drive او دسترسی ندارد. دو گزینهٔ استاندارد وجود دارد که **پیش از شروع گام `۶.۱`** باید طبق اولویت کاربر تأیید شود:

- **گزینهٔ A (پیش‌فرض پیشنهادی — حداکثر امنیت، بدون ذخیرهٔ Refresh Token گوگل):**
  - یک **Cron / Worker سبک سمت سرور** مچ‌های جدید استیم/فیس‌ایت کاربرانی که Auto-Sync را فعال کرده‌اند (با `steamAuthCode` رمزنگاری‌شده در `/vault/sync`) شناسایی کرده، دمو را دانلود/پارس می‌کند و خروجی سبک (`overview`, `deep`, `replay.bin.gz`) را موقتاً در **صف معلق رمزنگاری‌شده (`pending_imports` با TTL `7` روز)** نگه می‌دارد (یا لینک/هش آن را علامت‌گذاری می‌کند).
  - به‌محض بازکردن برنامه توسط کاربر (یا silent auth در RAM)، کلاینت **بدون هیچ کلیکی** مچ‌های آماده را مستقیم به `CS2 Data` گوگل درایو کاربر منتقل و از صف موقت پاک می‌کند!
  - **مزیت:** توکن Google Drive **هرگز** سمت سرور ذخیره نمی‌شود (مطابق اصل طلایی امنیت فعلی پروژه) + UX برای کاربر کاملاً **بی‌کلیک و فوری** است!
- **گزینهٔ B (اختیاری `Opt-In` برای آینده):** ذخیرهٔ `Google Drive Refresh Token` محدود (`drive.file`) با رمزنگاری `AES-256-GCM + AAD` مقید به `uid` در `/vault/drive_sync` تا حتی هنگام آفلاین‌بودن طولانی هم فایل‌ها مستقیم در Drive کاربر بنشینند (نیازمند ممیزی ویژهٔ Google OAuth Verification و دکمهٔ قطع آنی در تنظیمات).

### ب) معماری یکپارچهٔ `ProviderAdapter` (`/server/services/providers/`)
برای جلوگیری از کدنویسی تکراری هنگام افزودن لیگ‌های جدید، یک قرارداد مشترک تعریف می‌شود:

```js
// قرارداد مشترک هر سرویس مسابقه در /server/services/providers/contract.js
{
  id: 'steam' | 'faceit' | 'esea' | 'renown' | 'gamersclub' | 'esportal',
  supportTier: 'official_api' | 'via_partner' | 'partner_required' | 'manual_import',
  isConfigured: () => boolean,
  resolveAccount: async ({ steamId64, handle, authCtx }) => AccountRef | null,
  fetchNewMatches: async ({ account, cursor, limit }) => MatchDescriptor[],
  resolveDemoDownload: async ({ matchRef }) => { url, expiresAt, format, hostnameAllowlist } | { expired: true },
  fetchScoreboardFallback: async ({ matchRef }) => ScoreboardSummary | null,
}
```

### ج) وضعیت واقعی و صادقانهٔ هر سرویس (بدون ادعای جعلی یا Scraping شکننده)
| سرویس | `supportTier` | استراتژی دقیق در `v5.0` |
| :--- | :---: | :--- |
| **Steam (Premier / Competitive)** | `official_api` | ارتقای `steam-sync.js` به حالت **Background Polling** + صف معلق بی‌کلیک + کش `lastShareCode` + مدیریت `demo_expired`. |
| **FACEIT (CS2)** | `official_api` | ارتقای `faceit.js` به **Polling + Webhook اختیاری** (`FACEIT_WEBHOOK_SECRET` با امضای HMAC) + ELO history خودکار. |
| **ESEA (League)** | `via_partner` | از آنجا که **ESEA League روی زیرساخت FACEIT اجرا می‌شود**، از همان کلاینت `faceit.js` با فیلتر `competition_type / organizer = ESEA` پشتیبانی کامل و رسمی می‌گیرد! |
| **Renown** | `partner_required` / `manual_import` | ثبت آداپتر استاندارد در رجیستری + بررسی وجود API رسمی عمومی/کلید شریک پیش از فعال‌سازی؛ تا زمان اخذ کلید رسمی، پشتیبانی از **آپلود هوشمند + برچسب لیگ `Renown`** با تشخیص متادیتای دمو. |
| **Gamers Club** | `partner_required` / `manual_import` | همان الگوی `ProviderAdapter`؛ گارد ضد-SSRF آماده برای دامنهٔ رسمی در صورت دسترسی API + وارد کردن دستی بدون باگ. |
| **Esportal** | `partner_required` / `manual_import` | همان الگوی `ProviderAdapter`؛ پشتیبانی صادقانه تا دریافت مستندات/کلید API رسمی (صفر scraping شکننده که با تغییر HTML بشکند یا قوانین سایت را نقض کند!). |

> **اصل امنیت و اعتماد:** تمام دانلودهای دمو از هر `ProviderAdapter` **اجباری** از `server/services/demo-security.js` (`SSRF Allowlist`, `Magic Header PBDEMS2`, `BZ2 Bomb Guard`) و `queue-adapter.js` عبور می‌کنند.

---

## ۳. فاز ۷ — قابلیت‌های رشد و ارزش‌آفرین جانبی (`Bonus Growth Pillars`)

این قابلیت‌ها روی دستاوردهای `v4.0` و `v5.0` سوار می‌شوند و با حداقل پیچیدگی بیشترین ارزش روزمره و ویروسی (اشتراک‌گذاری) را می‌آفرینند:

1. **کارت‌های اشتراک‌گذاری JPEG یک‌کلیکی (`/public/js/components/share-card-export.js`):**
   - بر پایهٔ موتور Canvas2D ثابت‌شده در خروجی JPEG جدول کلاب ۵v۵ (`exportLeaderboardJpeg` با `scale = 2`، حاشیهٔ تنگ `14px`، لود امن تصویر و فونت دوزبانه).
   - ۳ قالب آماده:
     - **کارت نتیجهٔ مسابقه شخصی** (`MatchMind Rating`, `ADR/K/D/HS%`, `Aim Rating`, `Best Flash`, مپ و نتیجه).
     - **کارت خلاصهٔ فصل / ۱۰ بازی اخیر** (روند صعودی + قوی‌ترین/ضعیف‌ترین متریک).
     - **کارت مقایسهٔ کلاب ۵v۵** (حالت جداگانه با رنگ‌های ثابت بهاره `#B4F71E` و فرتنگ `#E52131` صرفاً داخل `/lobby`).
2. **اسکاوتینگ حریف / ضد‌تاکتیک (`Opponent Scouting`):**
   - ورودی: SteamID64 یا لیست مسابقات قبلی مشترک در آرشیو خود کاربر (بدون اسکرپینگ غیرمجاز) + در کلاب ۵v۵ بر پایهٔ تاریخچهٔ رسمی `sheets-store` (کاملاً ایزوله).
   - خروجی: مپ‌های محبوب، نقاط تکراری حمله/دفاع و ۱–۲ پیشنهاد تاکتیکی مبتنی بر آمار واقعی (`null`-safe در نمونهٔ `< 3` بازی).
3. **برنامهٔ تمرین هفتگی خودکار (`Weekly Training Routine`):**
   - تبدیل خودکار **پرتکرارترین ۳ اشتباه راندی** (`Mistake Finder`) + **ضعیف‌ترین متریک ایم** (`Aim Mechanics`) به یک برنامهٔ ۷روزهٔ ۱۵–۲۰ دقیقه‌ای که با تأیید کاربر به `To-Do List` داشبورد اضافه می‌شود.
4. **مقایسهٔ مسیر شبح (`Ghost Path Overlay`) روی رادار ۲بعدی:**
   - روی همان موتور `replay.bin.gz` فاز ۳، امکان نمایش مسیر حرکت بازیکن در **راند موفق (برده)** به‌صورت خط نقطه‌چین کم‌رنگ هم‌زمان با **راند ناموفق (باخته)** در همان مپ و ساید!
5. **مانیتورینگ سبک پایپ‌لاین برای ادمین (`Admin Pipeline Observability`):**
   - صرفاً در `/admin` (محافظت‌شده با احراز هویت ادمین): تعداد جاب‌های فعال/در صف، میانگین زمان پارس `.dem`/`.bz2`، نسبت `demo_expired`، نرخ hit کش بن‌ها، حجم میانگین `replay.bin.gz` و آمار خطای آداپترها (بدون هیچ لاگ یا telemetry در UI عمومی کاربران!).
