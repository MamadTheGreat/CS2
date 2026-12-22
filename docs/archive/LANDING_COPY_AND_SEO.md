> **⚠️ سند تاریخی / بایگانی‌شده (Archived — `v2.0`):** این سند مربوط به مراحل طراحی یا اجرای پیشین است و ممکن است با مسیرهای فعلی کد مطابقت کامل نداشته باشد.  
> برای معماری و راهنمای جاری پروژه به [`docs/PROJECT_MAP.md`](../PROJECT_MAP.md) و [`docs/DOCS_INDEX.md`](../DOCS_INDEX.md) مراجعه کنید.

---

# محتوای نهایی لندینگ پیج، صفحات سئو و استراتژی رتبهٔ برتر گوگل (`LANDING_COPY_AND_SEO.md`)

> **نسخه:** `2.0.0` (سند مکمل نقشهٔ راه بازطراحی در `/STATUS.md`)  
> **هدف:** تعریف دقیق **متن‌های آمادهٔ استفاده** (انگلیسی `EN` به‌عنوان پیش‌فرض جهانی + فارسی `FA` معادل بومی‌سازی‌شده)، ماتریس کلمات کلیدی، تگ‌های `<title>`/`meta`/OpenGraph/Twitter/`hreflang`، نقشهٔ `sitemap.xml` و `robots.txt` و اسکیماهای ساختاریافتهٔ **Schema.org JSON-LD** برای تمام صفحات عمومی و قابل ایندکس `CS2 Coach`.

---

## ۱. واقع‌گرایی و اصول سئوی بین‌المللی (راهبرد رسیدن به Top 3)

- **بنیاد فنی ۱۰۰٪:** رندر سمت سرور (SSR سبک HTML خالص) برای تمام صفحات عمومی، `hreflang` متقابل میان انگلیسی (`/`) و فارسی (`/fa`)، سرعت بالا (`LCP < 2.0s`, `CLS < 0.05`, `SEO = 100`)، و داده‌های ساختاریافتهٔ `WebApplication` / `FAQPage` / `BreadcrumbList`.
- **استراتژی کلمات کلیدی دومرحله‌ای:** در کنار رقابت روی کلمات پرترافیک (Head)، هدف‌گذاری سریع روی کلمات **Long-Tail** با نیت جستجوی دقیق (مثلاً `free CS2 demo analyzer with Google Drive`, `CS2 Premier FACEIT rank benchmark tool`, `تحلیل رایگان دمو CS2`).
- **واقعیت انتشار واقعی:** کیفیت فنی و محتوایی شما را به سطح رقابتی سایت‌های اول می‌رساند؛ کسب رتبهٔ واقعی ۱ تا ۳ گوگل پس از انتشار نیازمند دامنهٔ اختصاصی، ثبت در Google Search Console، لینک‌سازی ارگانیک در جامعهٔ CS2 (Reddit / Discord / YouTube) و به‌روزرسانی مستمر صفحات راهنما است.
- **قانون URL و Canonical:** در سرور از `process.env.APP_URL` (و در نبود آن مبدأ درخواست) برای ساخت `canonical`، `og:url` و `sitemap.xml` استفاده می‌شود.

---

## ۲. ماتریس کلمات کلیدی (Keyword Clusters — EN & FA)

| صفحه | کلمهٔ کلیدی اصلی (`Primary`) | کلمات کلیدی پشتیبان و Long-Tail |
| :--- | :--- | :--- |
| **`/` (`EN`)** | `CS2 demo analyzer` | `CS2 AI coach`, `free CS2 stats tracker`, `Counter-Strike 2 match analysis`, `Premier FACEIT analytics`, `private Google Drive CS2 demos` |
| **`/fa` (`FA`)** | `تحلیل دمو CS2` | `آنالیز دمو کانتر ۲`, `مربی هوشمند CS2`, `بررسی بازی Premier و FACEIT`, `آپلود دمو cs2 فارسی`, `آمار حرفه‌ای کانتر استرایک ۲` |
| **`/cs2-demo-analyzer`** | `free CS2 demo parser` | `analyze .dem file CS2`, `.dem.bz2 analyzer`, `CS2 economy clutch breakdown`, `automatic SteamID64 demo detection`, `CS2 CT T side split stats` |
| **`/cs2-radar-heatmap`** | `CS2 2D radar heatmap` | `CS2 kill death heatmap`, `CS2 callout zone analysis`, `Mirage Nuke Inferno death hotspots`, `CS2 upper lower deck radar` |
| **`/cs2-rank-benchmarks`** | `CS2 rank benchmark calculator` | `CS2 Premier rating average ADR`, `FACEIT level 5 7 10 stats`, `CS2 role adjusted stats`, `CS2 personal map pick ban` |
| **`/sample`** | `CS2 live match analysis demo` | `interactive CS2 demo sample`, `de_mirage demo breakdown example` |

---

## ۳. مشخصات دقیق `<head>` و متاتگ‌های هر صفحه

> طول عنوان (`<title>`): **۳۰ تا ۶۰ کاراکتر** · طول توضیحات (`meta description`): **۱۲۰ تا ۱۶۰ کاراکتر** (مطابق استاندارد بهینه‌سازی snippet گوگل).

### ۳.۱. صفحهٔ اصلی انگلیسی (`/`)
- **`<title>`:** `CS2 Coach – Free CS2 Demo Analyzer & AI Coach` *(45 chars)*
- **`<meta name="description">`:** `Upload CS2 .dem files for instant 2D radar heatmaps, CT/T splits, Premier & FACEIT rank benchmarks, and AI coaching stored privately in your Google Drive.` *(154 chars)*
- **`canonical`:** `<APP_URL>/`
- **`hreflang`:** `en` → `<APP_URL>/` | `fa` → `<APP_URL>/fa` | `x-default` → `<APP_URL>/`
- **`og:type`:** `website` | **`og:site_name`:** `CS2 Coach` | **`og:locale`:** `en_US` | **`og:locale:alternate`:** `fa_IR`
- **`og:image`:** `<APP_URL>/assets/seo/og-cs2-coach-en.webp` (`1200×630`)
- **`twitter:card`:** `summary_large_image`

### ۳.۲. صفحهٔ اصلی فارسی (`/fa`)
- **`<title>`:** `CS2 Coach – تحلیل رایگان دمو و مربی هوشمند CS2` *(46 chars)*
- **`<meta name="description">`:** `دموهای .dem کانتر ۲ را تحلیل کنید: رادار ۲بعدی نقاط داغ، تفکیک CT/T، مقایسه با رنک Premier و FACEIT و مربی هوش مصنوعی روی Google Drive شخصی شما.` *(146 chars)*
- **`canonical`:** `<APP_URL>/fa`
- **`hreflang`:** `fa` → `<APP_URL>/fa` | `en` → `<APP_URL>/` | `x-default` → `<APP_URL>/`
- **`og:locale`:** `fa_IR` | **`og:image`:** `<APP_URL>/assets/seo/og-cs2-coach-fa.webp` (`1200×630`)

### ۳.۳. صفحات تخصصی سئو و عمومی

| مسیر | `<title>` | `<meta name="description">` |
| :--- | :--- | :--- |
| **`/cs2-demo-analyzer`** | `Free CS2 Demo Parser (.dem & .bz2) – CS2 Coach` | `Parse CS2 .dem and .dem.bz2 replays in minutes with automatic SteamID64 matching, CT/T splits, economy rounds, clutch stats, and weapon accuracy.` |
| **`/cs2-radar-heatmap`** | `CS2 2D Radar Heatmap & Callout Zones – CS2 Coach` | `Visualize kills, deaths, bomb plants, and utility on an interactive 2D radar across 9 competitive CS2 maps with 111 callouts and floor toggles.` |
| **`/cs2-rank-benchmarks`** | `CS2 Premier & FACEIT Rank Benchmarks – CS2 Coach` | `Compare your ADR, K/D, HS%, KAST, and opening duels against role-adjusted Premier and FACEIT Level 1–10 targets and get personal map pick/ban advice.` |
| **`/sample`** | `Live CS2 Match Analysis Sample (Mirage) – CS2 Coach` | `Explore a real interactive Counter-Strike 2 de_mirage demo analysis with 2D radar, CT/T stats, economy breakdown, and AI coach insights. No sign-in.` |
| **`/about`** | `About CS2 Coach – Private CS2 Analytics Platform` | `Learn how CS2 Coach combines deterministic .dem replay parsing, user-owned Google Drive storage, and rank-calibrated AI coaching for solo players.` |
| **`/privacy`** | `Privacy Policy – CS2 Coach (Google Drive & Auth)` | `Read how CS2 Coach handles Google Sign-In, limited drive.file access for your CS2 Data folder, Firestore profile isolation, and optional BYOK keys.` |

*(نسخه‌های `/fa/cs2-demo-analyzer`، `/fa/cs2-radar-heatmap` و `/fa/cs2-rank-benchmarks` نیز با `<title>`، `description` و `hreflang` متناظر فارسی ایجاد می‌شوند.)*

---

## ۴. متن کامل و نهایی لندینگ پیج (`/` و `/fa`)

### بخش ۱ — Hero (بالای تا)
- **Eyebrow**
  - `EN`: `CS2 DEMO ANALYTICS · PREMIER & FACEIT`
  - `FA`: `تحلیل تخصصی دمو CS2 · پریمیر و فیس‌ایت`
- **H1**
  - `EN`: `Turn Every CS2 Demo Into Clear Wins.`
  - `FA`: `هر دموی CS2 را به نقشهٔ دقیق پیروزی تبدیل کنید.`
- **Lead Paragraph**
  - `EN`: `Upload any .dem or .dem.bz2 replay for instant 2D radar heatmaps, CT/T side splits, role-adjusted Premier & FACEIT benchmarks, and an AI coach that explains what to fix next match — while your files stay privately in your own Google Drive.`
  - `FA`: `فایل .dem یا .dem.bz2 خود را آپلود کنید تا رادار ۲بعدی نقاط داغ، تفکیک CT/T، مقایسه با هم‌رنک‌های Premier و FACEIT و توصیهٔ دقیق مربی هوشمند را ببینید — درحالی‌که آرشیو بازی‌ها ۱۰۰٪ در Google Drive شخصی خودتان می‌ماند.`
- **CTAs**
  - Primary: `EN`: `Start Free with Google` | `FA`: `شروع رایگان با گوگل`
  - Secondary: `EN`: `Try Live Sample` | `FA`: `مشاهدهٔ نمونهٔ زنده`
- **Micro Trust Line**
  - `EN`: `No credit card · Zero-wall live sample · Optional personal Gemini key (BYOK)`
  - `FA`: `بدون نیاز به کارت · نمونهٔ زنده بدون لاگین · پشتیبانی از کلید شخصی Gemini (BYOK)`

### بخش ۲ — نوار اعتماد و اعداد واقعی محصول (Trust Strip)
| آیتم | `EN` | `FA` |
| :--- | :--- | :--- |
| ۱ | `9 Maps · 111 Callouts` / `Full 2D radar alignment` | `۹ مپ · ۱۱۱ منطقه` / `هم‌ترازی کامل با رادار ۲بعدی` |
| ۲ | `CT / T & Economy Engine` / `MR12 + OT accurate splits` | `موتور CT/T و اکونومی` / `تفکیک دقیق MR12 و اضافه‌وقت` |
| ۳ | `100% Drive Ownership` / `Limited drive.file scope` | `مالکیت ۱۰۰٪ روی Drive` / `دسترسی محدود فایل‌محور` |
| ۴ | `Daily Free Quota + BYOK` / `Unlimited AI with your key` | `سهمیهٔ رایگان + BYOK` / `AI نامحدود با کلید شخصی` |

### بخش ۳ — تحلیل عمیق دمو (Feature Bento 1)
- **H2**
  - `EN`: `Deterministic Demo Parsing, Zero Guesswork.`
  - `FA`: `استخراج دقیق و عددی دمو، بدون حدس و گمان.`
- **کارت بزرگ (Demo Pipeline):**
  - `EN`: **Auto-Detect Your Player & Parse in Minutes** — `Drop a .dem or .dem.bz2 file from Premier, FACEIT, or Matchmaking. We automatically lock onto your SteamID64, verify real demo headers, and generate a structured tactical report.`
  - `FA`: **شناسایی خودکار شما و تحلیل کامل دمو** — `فایل .dem یا .dem.bz2 از Premier، FACEIT یا Matchmaking را رها کنید. شناسهٔ SteamID64 شما خودکار شناسایی و گزارش تاکتیکی کامل تولید می‌شود.`
- **کارت کوچک ۱ (Side Splits & Economy):**
  - `EN`: **CT vs T & Economy Rounds** — `Track pistol, eco, force-buy, half-buy, and full-buy conversions with knife rounds automatically stripped.`
  - `FA`: **تفکیک CT/T و اکونومی راندها** — `بررسی نرخ برد راندهای پیستول، اکو، فورس و فول‌بای با حذف خودکار راند نایف.`
- **کارت کوچک ۲ (Clutches & Weapons):**
  - `EN`: **Clutches, 5v4 Impact & Weapons** — `See 1vX wins, early deaths, untraded fights, multi-kills (2K–5K), utility damage, and weapon headshot efficiency.`
  - `FA`: **کلاچ، برتری عددی و اسلحه‌ها** — `نمایش نرخ برد ۱vX، مرگ‌های زودرس، مرگ بدون ترید، مولتی‌کیل، دمیج یوتیلیتی و دقت سلاح‌ها.`

### بخش ۴ — رادار تاکتیکی ۲بعدی (Feature Showcase 2)
- **H2**
  - `EN`: `See Where You Win Fights — and Where You Die Too Early.`
  - `FA`: `ببینید کجا می‌برید — و کجا بی‌دلیل کشته می‌شوید.`
- **Body**
  - `EN`: `Explore every kill, death, bomb plant, and utility hotspot on an interactive 2D radar across 9 competitive maps, complete with Upper/Lower floor toggles on Nuke, Train, and Vertigo. Click any hotspot to ask the AI coach how to adjust your positioning.`
  - `FA`: `تمام کیل‌ها، مرگ‌ها، پلنت‌های بمب و نقاط یوتیلیتی را روی رادار تعاملی ۲بعدی ۹ مپ رقابتی (همراه با فیلتر طبقات بالا/پایین در Nuke، Train و Vertigo) ببینید و با کلیک روی هر نقطه مستقیم از مربی بپرسید.`
- **Link CTA:** `EN`: `Explore 2D Radar Heatmap →` (`/cs2-radar-heatmap`) | `FA`: `آشنایی با رادار ۲بعدی ←` (`/fa/cs2-radar-heatmap`)

### بخش ۵ — معیار هم‌رنک و مربی هوشمند (Feature Showcase 3)
- **H2**
  - `EN`: `Calibrated to Your Exact Rank and Role.`
  - `FA`: `مقایسهٔ واقعی با رنک و نقش خودتان.`
- **Body**
  - `EN`: `Stop comparing yourself to random global averages. CS2 Coach maps your Premier rating or FACEIT Level (1–10) across 7 benchmark tiers, adjusts targets for your role (Entry, AWPer, Support, Lurker, IGL, Flex), builds personal map pick/ban advice, and tracks one clear Next-Match Goal.`
  - `FA`: `دیگر خودتان را با میانگین‌های عمومی بی‌ربط مقایسه نکنید. CS2 Coach آمار شما را با سطح رنک Premier یا FACEIT (۱ تا ۱۰) و نقش اصلی‌تان می‌سنجد، پیشنهاد پیک/بن فردی مپ می‌دهد و «هدف بازی بعدی» را پیگیری می‌کند.`
- **Link CTA:** `EN`: `View Rank Benchmarks →` (`/cs2-rank-benchmarks`) | `FA`: `مشاهدهٔ معیارهای رنک ←` (`/fa/cs2-rank-benchmarks`)

### بخش ۶ — ویترین زندهٔ لیگ ۵v۵ (Balanced Community Showcase Band)
- **Eyebrow**
  - `EN`: `LIVE 5V5 SHOWCASE`
  - `FA`: `ویترین زندهٔ ۵v۵`
- **H2**
  - `EN`: `See CS2 Coach Powering a Real 5v5 League.`
  - `FA`: `ببینید CS2 Coach یک لیگ واقعی ۵v۵ را چطور مدیریت می‌کند.`
- **Body**
  - `EN`: `Before launching globally, CS2 Coach ran our own weekly 5v5 matches. Browse the read-only showcase to explore BO3/BO5 map drafts, team balancing, match histories, and medals — your personal data stays completely isolated.`
  - `FA`: `پیش از انتشار عمومی، CS2 Coach برای مدیریت رقابت‌های واقعی ۵v۵ ما ساخته شد. می‌توانید در حالت فقط‌خواندنی، درفت BO3/BO5، بالانس تیم، تاریخچه و مدال‌ها را ببینید؛ اطلاعات شخصی شما کاملاً جدا و محرمانه می‌ماند.`
- **CTA:** `EN`: `Browse 5v5 Showcase` (`/lobby`) | `FA`: `مشاهدهٔ ویترین ۵v۵` (`/lobby`)

### بخش ۷ — حریم خصوصی، مالکیت داده و سهمیهٔ شفاف (`#data-privacy`)
- **H2**
  - `EN`: `Your Replays. Your Google Drive. Your Cost Control.`
  - `FA`: `دموهای شما، درایو شخصی شما، کنترل کامل هزینه.`
- **Card 1 (`Private Google Drive`):**
  - `EN`: `Uses Google's narrow drive.file scope strictly for your "CS2 Data" folder. We never see your other files, and your token lives only in browser memory.`
  - `FA`: `فقط از دسترسی محدود drive.file برای پوشهٔ «CS2 Data» خودتان استفاده می‌شود. هیچ فایل دیگری خوانده نمی‌شود و توکن فقط در حافظهٔ موقت مرورگر می‌ماند.`
- **Card 2 (`Free Daily Quota`):**
  - `EN`: `Every player gets a clear UTC daily allowance: 25 AI Coach chats, 6 deep AI analyses, and 4 server demo parses — plus unlimited free deterministic reports and radars.`
  - `FA`: `سهمیهٔ رایگان روزانه برای هر کاربر: ۲۵ پیام چت AI، ۶ تحلیل عمیق و ۴ پارس دمو — به‌همراه گزارش‌ها و رادار ۲بعدی نامحدود بدون مصرف AI.`
- **Card 3 (`Optional BYOK Key`):**
  - `EN`: `Plug in your own free Gemini API key to unlock unlimited AI coaching. Keys are encrypted with AES-256-GCM, masked immediately, and deletable in one click.`
  - `FA`: `با ثبت کلید شخصی Gemini، سقف مصرف AI برداشته می‌شود. کلید با AES-256-GCM رمزنگاری شده، پوشیده نمایش داده می‌شود و با یک کلیک قابل حذف است.`

### بخش ۸ — سوالات متداول (`FAQPage` Schema — ۷ سوال)
1. **Is CS2 Coach free to use?** / **آیا استفاده از CS2 Coach رایگان است؟**
   - `EN`: `Yes. You get a free daily quota for AI Coach chats, deep analyses, and demo parsing, plus unlimited access to the live sample, 2D radar, and deterministic match reports. You can also connect your own Gemini API key (BYOK) for unlimited AI use.`
   - `FA`: `بله. سهمیهٔ رایگان روزانه برای چت مربی، تحلیل عمیق و آپلود دمو در اختیار دارید و گزارش‌های قطعی، رادار ۲بعدی و نمونهٔ زنده همیشه رایگان‌اند. با کلید شخصی Gemini هم می‌توانید نامحدود از AI استفاده کنید.`
2. **How does Google Drive storage keep my CS2 data private?** / **ذخیره‌سازی در Google Drive چطور حریم خصوصی را حفظ می‌کند؟**
   - `EN`: `CS2 Coach requests only the per-file drive.file scope to create and read analysis files inside your own "CS2 Data" folder. It cannot access unrelated Drive files, and your OAuth token is never saved to localStorage.`
   - `FA`: `برنامه فقط اسکوپ فایل‌محور drive.file را برای پوشهٔ «CS2 Data» می‌خواهد، به سایر فایل‌های شما هیچ دسترسی ندارد و توکن درایو هرگز در localStorage ذخیره نمی‌شود.`
3. **Which CS2 demo formats and matchmaking modes are supported?** / **چه فرمت‌های دمو و مودهایی پشتیبانی می‌شوند؟**
   - `EN`: `CS2 Coach supports standard .dem and compressed .dem.bz2 replays from Premier, FACEIT, and Competitive matchmaking, automatically validating real Source 2 (PBDEMS2) headers.`
   - `FA`: `فایل‌های .dem و .dem.bz2 از Premier، FACEIT و Competitive پشتیبانی می‌شوند و هدر واقعی دمو (PBDEMS2) پیش از پارس بررسی می‌شود.`
4. **How are Premier and FACEIT rank benchmarks calculated?** / **معیارهای رنک Premier و FACEIT چطور محاسبه می‌شوند؟**
   - `EN`: `Every player is mapped to 7 competitive tiers (Premier <5k to 30k+, FACEIT Level 1 to 10+) and adjusted for role (Entry, AWPer, Support, Lurker, IGL, Flex) across 9 deterministic metrics.`
   - `FA`: `رتبهٔ شما روی ۷ سطح رقابتی (Premier زیر ۵k تا ۳۰k+ و FACEIT ۱ تا ۱۰+) نگاشت می‌شود و بر اساس نقش اصلی‌تان در ۹ شاخص کلیدی مقایسه می‌گردد.`
5. **Can I try the analyzer without signing in?** / **آیا بدون ورود با گوگل هم می‌توانم امکانات را امتحان کنم؟**
   - `EN`: `Yes. Open the Live Sample to inspect a real de_mirage overtime replay with scoreboard, CT/T splits, 2D radar, economy stats, and pre-computed AI coaching insights — no login required.`
   - `FA`: `بله. از صفحهٔ نمونهٔ زنده یک بازی واقعی de_mirage را با اسکوربورد، تفکیک CT/T، رادار ۲بعدی، اکونومی و تحلیل آمادهٔ مربی بدون لاگین بررسی کنید.`
6. **What is the 5v5 Showcase tab?** / **تب ویترین ۵v۵ چیست؟**
   - `EN`: `It is a separate, read-only showcase of the creator's community 5v5 league (drafts, balancing, medals, and histories). Public users are completely isolated and never appear in that roster.`
   - `FA`: `یک ویترین مجزا و فقط‌خواندنی از لیگ دوستانهٔ ۵v۵ سازنده (درفت، بالانس تیم، مدال‌ها و تاریخچه) است. کاربران عمومی کاملاً جدا هستند و وارد آن لیست نمی‌شوند.`
7. **Is my personal Gemini API key (BYOK) safe?** / **آیا کلید شخصی Gemini (BYOK) امن است؟**
   - `EN`: `Keys are encrypted server-side using AES-256-GCM bound to your unique account ID, shown only masked (AIza••••1234), never logged or placed in browser storage, and can be deleted instantly.`
   - `FA`: `کلید شما در سرور با AES-256-GCM و اتصال به شناسهٔ یکتای حساب رمزنگاری می‌شود، فقط به‌صورت پوشیده (AIza••••1234) نمایش می‌یابد، در حافظهٔ مرورگر ذخیره نمی‌شود و هر لحظه با یک کلیک حذف می‌شود.`

### بخش ۹ — CTA پایانی
- `EN`: **H2:** `Ready to Fix Your Next Match?` | **Button:** `Start Free with Google` | **Alt:** `Inspect Live Sample`
- `FA`: **H2:** `آمادهٔ ارتقای بازی بعدی هستید؟` | **Button:** `شروع رایگان با گوگل` | **Alt:** `مشاهدهٔ نمونهٔ زنده`

---

## ۵. مشخصات `robots.txt` و `sitemap.xml`

### `/public/robots.txt`
```txt
User-agent: *
Allow: /
Allow: /fa
Allow: /sample
Allow: /cs2-demo-analyzer
Allow: /cs2-radar-heatmap
Allow: /cs2-rank-benchmarks
Allow: /about
Allow: /privacy
Disallow: /api/
Disallow: /admin
Disallow: /dashboard
Disallow: /upload
Disallow: /settings
Disallow: /matches
Disallow: /maps
Disallow: /coach

Sitemap: <APP_URL>/sitemap.xml
```

### `/sitemap.xml` (تولید پویا از مسیر Express با `APP_URL`)
فهرست مسیرهای قابل ایندکس همراه با `xhtml:link rel="alternate" hreflang="..."` و `lastmod`:
- `/` و `/fa` (`priority: 1.0`, `changefreq: weekly`)
- `/sample` (`priority: 0.9`, `changefreq: monthly`)
- `/cs2-demo-analyzer` و `/fa/cs2-demo-analyzer` (`priority: 0.9`, `changefreq: monthly`)
- `/cs2-radar-heatmap` و `/fa/cs2-radar-heatmap` (`priority: 0.9`, `changefreq: monthly`)
- `/cs2-rank-benchmarks` و `/fa/cs2-rank-benchmarks` (`priority: 0.9`, `changefreq: monthly`)
- `/lobby` (`priority: 0.6`, `changefreq: weekly`)
- `/about` و `/privacy` (`priority: 0.5`, `changefreq: quarterly`)

---

## ۶. اسکیماهای ساختاریافتهٔ Schema.org (`JSON-LD`)

### ۶.۱. روی `/` و `/fa` (`WebApplication` + `WebSite` + `FAQPage`)
```json
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "name": "CS2 Coach",
      "url": "<APP_URL>/",
      "inLanguage": ["en", "fa"]
    },
    {
      "@type": "WebApplication",
      "name": "CS2 Coach",
      "url": "<APP_URL>/",
      "applicationCategory": "GameApplication",
      "operatingSystem": "All",
      "browserRequirements": "Requires JavaScript. Modern browser.",
      "inLanguage": ["en", "fa"],
      "description": "Free Counter-Strike 2 demo analyzer with 2D radar heatmaps, CT/T splits, Premier & FACEIT rank benchmarks, private Google Drive storage, and rank-calibrated AI coaching.",
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "USD"
      },
      "featureList": [
        "CS2 .dem and .dem.bz2 replay parsing",
        "Interactive 2D radar heatmap across 9 maps and 111 callouts",
        "Role-adjusted Premier & FACEIT Level 1-10 benchmarks",
        "Personal map pick/ban recommendations",
        "Private Google Drive CS2 Data storage (drive.file scope)",
        "Optional BYOK Gemini API key integration"
      ]
    },
    {
      "@type": "FAQPage",
      "mainEntity": [
        /* 7 exact Q&A pairs matching visible HTML <details> items verbatim */
      ]
    }
  ]
}
```
> **قاعدهٔ طلایی گوگل:** متن پرسش و پاسخ در `FAQPage` باید **دقیقاً** با متن قابل مشاهده درون صفحهٔ HTML یکسان باشد.

### ۶.۲. روی صفحات `/cs2-*` و `/sample`
- اضافه کردن `BreadcrumbList` (`Home › CS2 Demo Analyzer` / `خانه › تحلیلگر دمو CS2`) + `FAQPage` اختصاصی هر صفحه.

---

## ۷. چک‌لیست اهداف Core Web Vitals و سئو فنی پس از اجرا
- **Lighthouse (موبایل و دسکتاپ):** `SEO = 100` | `Accessibility >= 95` | `Best Practices >= 95` | `Performance >= 95`
- **تگ‌های اجباری:** دقیقاً **یک `<h1>`** در هر صفحه، سلسله‌مراتب درست `h1 → h2 → h3`، `alt` توصیفی روی هر `<img>`، `width`/`height` صریح، `canonical` و `hreflang` متقارن بدون زنجیرهٔ ریدایرکت.
- **گام‌های بیرون از کد (پس از استقرار روی دامنهٔ اختصاصی):**
  1. ثبت و تأیید دامنه در **Google Search Console** و ارسال `/sitemap.xml`.
  2. تست پیش‌نمایش کارت‌ها در **Rich Results Test** گوگل و **Discord / X** card validators.
  3. انتشار راهنما و ویدیوی کوتاه در جوامع CS2 و خروج OAuth گوگل به حالت `In Production` (طبق `/OAUTH_PRODUCTION_GUIDE.md`).
