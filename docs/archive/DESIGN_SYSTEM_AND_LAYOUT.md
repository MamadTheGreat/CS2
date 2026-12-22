> **⚠️ سند تاریخی / بایگانی‌شده (Archived — `v2.0`):** این سند مربوط به مراحل طراحی یا اجرای پیشین است و ممکن است با مسیرهای فعلی کد مطابقت کامل نداشته باشد.  
> برای معماری و راهنمای جاری پروژه به [`docs/PROJECT_MAP.md`](../PROJECT_MAP.md) و [`docs/DOCS_INDEX.md`](../DOCS_INDEX.md) مراجعه کنید.

---

# سیستم طراحی، چیدمان تمام صفحات و معماری فرانت‌اند (`DESIGN_SYSTEM_AND_LAYOUT.md`)

> **نسخه:** `2.0.0` (سند مکمل نقشهٔ راه بازطراحی در `/STATUS.md`)  
> **هدف:** تعریف کامل هویت بصری بین‌المللی `CS2 Coach`، توکن‌های طراحی، قواعد دوجهتهٔ `LTR`/`RTL`، معماری ماژولار فایل‌های فرانت‌اند (خروج از `Index.html` `3.9 MB` تک‌صفحه‌ای) و نقشهٔ چیدمان دقیق **تمام صفحات، هدر، فوتر، مودال‌ها و ناوبری موبایل**.  
> **اولویت‌ها:** حداکثر سرعت (`LCP < 2.0s`، `INP < 200ms`، `CLS < 0.05`)، سئو جهانی (HTML واقعی برای صفحات عمومی) و حفظ امنیت توکن Google Drive در حافظهٔ موقت (RAM).

---

## ۱. وضعیت فعلی در برابر معماری هدف

### ۱.۱. تشخیص مشکلات نسخهٔ فعلی
- فایل `/Index.html` حدود **`3.9 MB` (`23,114` خط)** است و **۱۴ صفحهٔ مختلف** (`page-entry`، `page-sample`، `page-personal-dashboard`، `page-personal-log`، `page-personal-matches`، `page-draft`، `page-balancer`، `page-series`، `page-players`، `page-player-profile`، `page-medals`، `page-teams`، `page-matches`، `page-admin`) به‌همراه CSS درون‌خطی و ۴ بلوک `<script>` در یک فایل ادغام شده‌اند.
- در خط `829` فایل `Index.html` یک ارجاع فونت قدیمی `'Digikala'` باقی مانده که باید حذف و با فونت استاندارد بین‌المللی جایگزین شود.
- هر کاربر مهمان یا غریبه کد صفحات `admin` و کل لابی ۵v۵ را هم بدون نیاز دانلود می‌کند.
- نمایش عمومی و صفحات سئو به رندر جاوااسکریپتی متکی‌اند که برای رتبه‌گیری برتر گوگل بهینه نیست.

### ۱.۲. معماری هدف: مدل ترکیبی (Hybrid SEO-First + App Shell)

| لایه | فایل / مسیر | نحوهٔ بارگذاری | دلیل فنی و UX |
| :--- | :--- | :--- | :--- |
| **صفحات عمومی سئو (MPA واقعی + SSR سبک Express)** | `/` (`en`)، `/fa` (`fa`)، `/sample`، `/cs2-demo-analyzer`، `/cs2-radar-heatmap`، `/cs2-rank-benchmarks`، `/about`، `/privacy` | HTML کامل، Semantic و بدون نیاز به اجرای JS برای نمایش محتوای اصلی | بهترین رتبهٔ گوگل، `LCP` زیر `2.0s`، `hreflang` واقعی و پیش‌نمایش غنی شبکهٔ اجتماعی |
| **پنل مدیریت کاملاً مجزا** | `/admin` (`/public/admin.html` + `/public/js/admin/*`) | فایل HTML کاملاً مستقل (صفر بایت برای کاربران عادی) | امنیت بیشتر و کاهش شدید حجم بارگذاری عموم |
| **پوستهٔ فضای کاربری و ویترین (`/dashboard` به بعد)** | `/public/app.html` (`< 18 KB`) + ES Modules تنبل (`import()`) + URL تمیز (`History API`) | دانلود یک‌بارهٔ پوستهٔ سبک + دانلود ماژول اختصاصی هر صفحه فقط هنگام کلیک | **توکن Google Drive در RAM حفظ می‌شود**، آپلود دمو و چت مربی هنگام جابه‌جایی بین تب‌ها قطع نمی‌شوند و کد هر تب در فایل مجزای خود باقی می‌ماند |

---

## ۲. سیستم طراحی بین‌المللی (Design Tokens)

### ۲.۱. پالت رنگ تاکتیکی (`tokens.css`)
تم برند **تاریک، تاکتیکی، تمیز و بدون شلوغی نئونی** (الهام‌گرفته از ابزارهای سطح جهانی تحلیل CS2):

| توکن CSS | مقدار Hex | کاربرد مجاز | نسبت کنتراست هدف |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#090d11` | پس‌زمینهٔ اصلی کل صفحه (Obsidian Slate) | پایه |
| `--bg-surface-1` | `#111820` | کارت‌های اصلی، پنل‌ها و هدر پس‌اسکرول | سطح اول |
| `--bg-surface-2` | `#161f28` | کارت‌های تودرتو، ورودی‌ها و ردیف‌های hover | سطح دوم |
| `--bg-surface-3` | `#1d2834` | حالت فعال تب‌ها و پیش‌نمایش کد/دیتا | سطح سوم |
| `--border-subtle` | `rgba(255, 255, 255, 0.08)` | جداکننده‌های نرم و حاشیهٔ کارت | کم‌تنش |
| `--border-strong` | `#293540` | مرز کنترل‌های فرم و مودال | واضح |
| `--ink-primary` | `#edf2f5` | تیترها و متن اصلی | `> 13:1` روی `#090d11` |
| `--ink-secondary` | `#a4b2be` | توضیحات فرعی و برچسب‌های جدول | `> 7:1` روی `#111820` |
| `--ink-muted` | `#7d8c9a` | متادیتا، تایم‌استمپ و فوتر | `>= 4.6:1` |
| `--accent-primary` | `#c8f36b` | **فقط** CTAهای اصلی، وضعیت فعال، شاخص‌های مثبت و برند (Tactical Acid Lime) | متن روی آن: `#0c1306` |
| `--accent-primary-hover` | `#d8f88f` | حالت hover دکمهٔ اصلی | — |
| `--accent-primary-soft` | `rgba(200, 243, 107, 0.12)` | پس‌زمینهٔ برچسب‌ها و چیپ‌های کلیدی | — |
| `--accent-ct` | `#38bdf8` | طرف **CT**، لینک‌های تحلیلی ثانویه و **نشانگر ظریف `5v5 Showcase`** | ملایم |
| `--accent-t` | `#f59e0b` | طرف **T** و هشدارهای متوسط (اقتصاد، نمونهٔ مقدماتی) | خوانا |
| `--accent-danger` | `#ff6269` | مرگ‌ها (`Death`)، افت رنک، نقاط داغ خطر و دکمهٔ حذف | خوانا |
| `--accent-success` | `#34d399` | هدف محقق‌شده، وضعیت سالم BYOK و تایید `SteamID` | خوانا |

> **قاعدهٔ انضباط بصری:** در هر صفحه یا بخش، حداکثر **یک دکمهٔ توپر `--accent-primary`** مجاز است؛ سایر اکشن‌ها باید `outline` یا `ghost` باشند.

### ۲.۲. تایپوگرافی بین‌المللی (حذف کامل فونت قدیمی `Digikala`)
- **انگلیسی (`lang="en"`, `dir="ltr"`):**
  - تیترها (`--font-display`): `'Space Grotesk', system-ui, -apple-system, sans-serif` (وزن‌های `600`, `700`)
  - متن بدنه (`--font-body`): `'Inter', system-ui, -apple-system, sans-serif` (وزن‌های `400`, `500`, `600`)
- **فارسی (`lang="fa"`, `dir="rtl"`):**
  - تیترها و متن (`--font-display`, `--font-body`): `'Vazirmatn', system-ui, Arial, sans-serif` (وزن‌های `400`, `500`, `600`, `700`, `800`)
- **اعداد و جداول آماری (`K/D`, `ADR`, `HS%`, `ELO`, `SteamID`):**
  - `--font-mono`: `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` با ویژگی **`font-variant-numeric: tabular-nums`** برای هم‌ترازی دقیق ستون‌ها.
- **مقیاس فونت (Fluid Type Scale):**
  - `H1` لندینگ: `clamp(2.15rem, 4.5vw, 3.65rem)` · `line-height: 1.08` · `letter-spacing: -0.03em` (فقط `LTR`)
  - `H2` بخش‌ها: `clamp(1.6rem, 3vw, 2.35rem)` · `line-height: 1.18`
  - `H3` کارت‌ها: `1.125rem – 1.25rem` · `font-weight: 700`
  - متن بدنه: `1rem` (`16px`) · `line-height: 1.65` (در `fa`: `1.78`)
  - برچسب و جدول: `0.8125rem – 0.875rem` (حداقل مطلق: `12px` برای خوانایی)
- **استراتژی بارگذاری فونت (سرعت):** `font-display: swap` + `preconnect` + میزبانی محلی اختیاری فایل‌های زیرمجموعه‌شدهٔ `woff2` (یا Google Fonts فقط با وزن‌های لازم و بدون مسدود کردن رندر).

### ۲.۳. فاصله‌گذاری، عرض کانتینر و Radii
- شبکهٔ فاصله: ضرایب `4px` (`--sp-1: 4px`, `--sp-2: 8px`, `--sp-3: 12px`, `--sp-4: 16px`, `--sp-5: 20px`, `--sp-6: 24px`, `--sp-8: 32px`, `--sp-12: 48px`, `--sp-16: 64px`, `--sp-24: 96px`).
- حداکثر عرض محتوا:
  - لندینگ پیج و صفحات سئو: `max-width: 1240px` با `padding-inline: clamp(16px, 4vw, 32px)`.
  - فضای کاری (`/dashboard`, `/matches`, `/maps`, `/coach`): `max-width: 1400px` با `padding-inline: clamp(14px, 3vw, 28px)`.
  - صفحات متنی (`/about`, `/privacy`): `max-width: 920px`.
- گوشه‌ها: کارت اصلی `--r-lg: 16px`، کارت داخلی `--r-md: 12px`، دکمه/ورودی `--r-sm: 9px`، برچسب‌ها `--r-pill: 999px` (استفادهٔ محدود — نه تبدیل همه‌چیز به قرص!).
- نواحی لمسی موبایل: حداقل `44px × 44px` برای هر دکمه، تب و آیکون تعاملی.

### ۲.۴. قواعد زبان پیش‌فرض و دوجهته‌سازی (`LTR / RTL`)
1. **تشخیص زبان اولیه (`CS2I18n.init()`):**
   - اولویت ۱: مسیر URL صریح (`/fa` یا `/fa/...` ⇒ فارسی، `/` یا `/cs2-*` ⇒ انگلیسی)
   - اولویت ۲: انتخاب ذخیره‌شدهٔ کاربر در `localStorage` (`cs2_locale_v1`)
   - اولویت ۳: تشخیص خودکار `navigator.languages` (اگر `fa` یا `fa-*` اولویت داشت ⇒ `fa`)
   - اولویت ۴ (**قانون جدید بین‌المللی**): اگر زبانی تعریف نشده یا پشتیبانی نشده بود ⇒ **پیش‌فرض انگلیسی (`en`, `LTR`)**.
2. **ویژگی‌های منطقی CSS (اجباری در کل پروژه):**
   - استفادهٔ صرف از `margin-inline`, `padding-inline`, `border-inline-start/end`, `inset-inline-start/end`, `text-align: start/end`.
   - **استثناء:** کانواس رادار ۲بعدی (`viewBox="0 0 1024 1024"`)، اسکوربورد عددی و کدها همیشه `dir="ltr"` می‌مانند تا مختصات جغرافیایی مپ معکوس نشود.
   - `normalizeDigits()` **فقط** زمانی فعال می‌شود که `lang === 'fa'`.

---

## ۳. ساختار ناوبری سراسری (Header, Mobile Bar & Balanced Showcase)

### ۳.۱. هدر صفحات عمومی (`/`, `/fa`, `/sample`, `/cs2-*`, `/about`, `/privacy`)
- ارتفاع: `68px` (چسبان با پس‌زمینهٔ نیمه‌شفاف `rgba(9,13,17,0.88)` + `backdrop-filter: blur(14px)` و `border-bottom`).
- چیدمان افقی (دسکتاپ `>= 1024px`):
  - **شروع (`start`):** لوگوی مربعی + نوشتار `CS2 Coach` (لینک به `/` یا `/fa`).
  - **وسط:** ۳ لینک ساده: `Features` (اسکرول یا منوی صفحات سئو)، `Live Sample` (`/sample`)، `Privacy & BYOK` (`/#data-privacy`).
  - **خط جداکنندهٔ عمودی ظریف (`1px`, `height: 20px`, `--border-strong`)** + لینک ثانویهٔ **متعادل** **`5v5 Showcase`** (`/lobby`) — رنگ متن `--accent-ct` ملایم با حاشیهٔ ظریف `rgba(56,189,248,0.28)`؛ نه آن‌قدر پررنگ که چشم را از محصول اصلی بدزدد، نه گم در فوتر.
  - **انتها (`end`):** سوئیچر جمع‌وجور زبان (`EN | FA`) + دکمهٔ اصلی کوچک `Sign in` (یا آواتار ورود سریع به `/dashboard` در صورت داشتن سشن).
- **موبایل (`< 1024px`):** لوگو | سوئیچر زبان | دکمهٔ منوی همبرگری (داخل منو: لینک‌های بالا + `5v5 Showcase` + دکمهٔ ورود). **هیچ اسکرول افقی و هیچ نشانه‌ای از `/admin`.**

### ۳.۲. هدر و نوار موبایل فضای کاری (`/dashboard`, `/matches`, `/maps`, `/coach`, `/upload`, `/settings`, `/lobby/*`)
- **دسکتاپ (`64px` چسبان):**
  - **شروع:** لوگو (`CS2 Coach` → `/dashboard`).
  - **وسط (حداکثر ۵ تب اصلی فضای شخصی):**
    1. `Dashboard` (`/dashboard`)
    2. `Matches` (`/matches`)
    3. `Maps` (`/maps`)
    4. `AI Coach` (`/coach`)
    5. `Upload` (`/upload` — با استایل کمی مشخص‌ترِ `outline` لیمویی)
  - **جداکنندهٔ ظریف + تب متعادل ویترین:**
    - برای `public_user`: برچسب آرام **`5v5 Showcase`** (`/lobby`)
    - برای `community_member`: برچسب روشن‌تر **`5v5 Lobby`** (`/lobby`) با نشانگر دسترسی تعاملی
  - **انتها:** نشانگر فشردهٔ سهمیه (`AI: 18/25` یا `BYOK ✓`) + سوئیچر زبان (`EN | FA`) + منوی آواتار (`Profile & Settings → /settings`, `Sign out`).
- **موبایل (`< 900px`):**
  - هدر بالا (`56px`): لوگو | نشانگر سهمیه/آواتار | سوئیچر زبان.
  - نوار ثابت پایین (`64px` + `safe-area-inset-bottom`): **۵ آیکون با برچسب کوتاه:** `Home` · `Matches` · `Maps` · `Coach` · `Upload`. (لینک `5v5 Showcase` و `Settings` از منوی آواتار بالا در یک کلیک در دسترس‌اند.)
- **تب‌های ادمین:** لینک `/admin` **صرفاً** با رنگ کم‌رنگ در فوتر عمومی و با ورود مستقیم URL موجود است.

---

## ۴. نقشهٔ چیدمان دقیق تمام صفحات (Page-by-Page Blueprint)

### ۴.۱. صفحات عمومی و سئو (HTML مستقل / SSR سبک)

#### الف) صفحهٔ فرود اصلی (`/` انگلیسی و `/fa` فارسی) — جزئیات کامل متن در `LANDING_COPY_AND_SEO.md` و تصاویر در `VISUAL_ASSET_SPEC.md`
چیدمان ۹ بخشی از بالا به پایین:
1. **Sticky Header** (بند ۳.۱)
2. **Hero Section (دو ستونه `52% / 48%`، ارتفاع حداکثر `min(820px, 92vh)` در دسکتاپ):**
   - ستون `start`: برچسب کوچک دسته (`CS2 Demo Analytics · Premier & FACEIT`)، تیتر `<h1>` قدرتمند، توضیح ۲ خطی ارزش، ردیف CTA (`Analyze Your First Demo` توپر + `Try Live Sample` شفاف)، و یک خط ریز اطمینان (`Free daily AI quota · Your data stays in your Google Drive`).
   - ستون `end`: تصویر اصلی ترکیبی (`hero-analytics-preview.webp`, `fetchpriority="high"`, `loading="eager"`) با نسبت `16:10` و قاب شیشه‌ای تاریک تاکتیکی (`aspect-ratio` قفل‌شده برای `CLS = 0`).
   - در موبایل: تک‌ستونه (تیتر و دکمه‌ها بالا، تصویر بلافاصله زیر آن).
3. **Trust & Capability Strip (نوار ۴تایی افقی کم‌ارتفاع):**
   - `9 Maps · 111 Callouts` | `Zero-Wall Live Sample` | `Own Your Drive Data` | `Optional BYOK Unlimited AI`
4. **بخش ۱ — تحلیل عمیق دمو (Bento Grid `3` کارت نامتقارن):**
   - کارت بزرگ (`2/3` عرض): آنالیز خودکار `.dem / .dem.bz2` با تشخیص خودکار `SteamID64` + تصویر `feature-demo-bento.webp`.
   - کارت کناری بالا: تفکیک `CT vs T` و دورهای کلیدی اکونومی (`Pistol / Eco / Force / Full Buy`).
   - کارت کناری پایین: کلاچ (`1vX`)، موقعیت‌های `5v4 / 4v5`، عملکرد سلاح‌ها و `ADR/KAST`.
5. **بخش ۲ — رادار تاکتیکی ۲بعدی (دو ستونه `45% / 55%` — معکوس بصری):**
   - تصویر `feature-radar-preview.webp` (نمای رادار Mirage/Nuke با نقاط Kill/Death/Plant).
   - متن توضیحی + ۳ ویژگی بولت کوتاه + لینک داخلی سئو به `/cs2-radar-heatmap`.
6. **بخش ۳ — مقایسه با هم‌رنک (`Premier` / `FACEIT`) و مربی هوشمند (دو ستونه `55% / 45%`):**
   - متن توضیحی (۹ شاخص با تعدیل نقش + پیشنهاد پیک/بن + هدف بازی بعدی) + لینک داخلی به `/cs2-rank-benchmarks`.
   - تصویر `feature-benchmark-coach.webp`.
7. **بخش ۴ — ویترین زندهٔ لیگ ۵v۵ (کارت افقی متمایز با نوار کنار `--accent-ct`):**
   - معرفی صمیمی و شفاف («ببینید CS2 Coach چطور یک لیگ واقعی ۵v۵ دوستانه را با درفت BO3/BO5، بالانس تیم و مدال‌ها مدیریت می‌کند»).
   - دکمهٔ `Explore 5v5 Showcase` → `/lobby` + تصویر `feature-showcase-5v5.webp`.
8. **بخش ۵ — حریم خصوصی، مالکیت داده و سهمیهٔ شفاف (`#data-privacy`):**
   - ۳ کارت متقارن ساده: `Private Google Drive (CS2 Data)` (فقط اسکوپ محدود `drive.file`) | `Free Daily Quota` (`25 Chat / 6 Analyses / 4 Demos` در روز) | `Optional Personal Gemini Key (BYOK)` (رمزنگاری‌شده و قابل حذف فوری).
9. **بخش ۶ — سوالات متداول (`FAQ` بازشوندهٔ HTML بومی `<details>/<summary>` همگام با اسکیمای `FAQPage`)** — ۷ سوال و پاسخ دقیق دوزبانه.
10. **CTA پایانی + فوتر ۴ ستونه ساختاریافته:**
    - ستون ۱: برند `CS2 Coach` + توضیح یک‌خطی + سوئیچر زبان.
    - ستون ۲ (`Product`): `Live Sample`, `Demo Analyzer`, `2D Radar Heatmap`, `Rank Benchmarks`.
    - ستون ۳ (`Community & Help`): `5v5 Showcase`, `About`, `Privacy Policy`.
    - ستون ۴ (`Account`): `Sign in with Google`, `Upload Demo`, و در انتها لینک بسیار کم‌رنگ `Admin`.

#### ب) ۳ صفحهٔ تخصصی سئو (الگوی واحد سبک و سریع — HTML مستقل)
1. **`/cs2-demo-analyzer`** (و `/fa/cs2-demo-analyzer`) — تمرکز روی آپلود و پارس `.dem / .bz2`، `SteamID64`، اقتصاد و کلاچ.
2. **`/cs2-radar-heatmap`** (و `/fa/cs2-radar-heatmap`) — تمرکز روی ۹ مپ، ۱۱۱ Callout، طبقات `Nuke/Train/Vertigo` و پرسش از مربی روی نقاط داغ مرگ.
3. **`/cs2-rank-benchmarks`** (و `/fa/cs2-rank-benchmarks`) — تمرکز روی جدول مقایسهٔ `Premier` و `FACEIT Lvl 1–10`، تعدیل ۶ نقش و پیک/بن فردی.
- چیدمان هر صفحه: هدر عمومی → Breadcrumb (`Home › Feature`) → Hero متمرکز + `<h1>` یکتا → ۳ کارت فنی واقعی + تصویر اختصاصی → جدول/مقایسهٔ خلاصه → لینک به `/sample` و شروع با گوگل → FAQ مرتبط (`FAQPage` Schema) → فوتر.

#### ج) صفحهٔ نمونهٔ زنده (`/sample`)
- HTML سبک مستقل متصل به `/api/sample-match` (صفر فراخوانی Gemini).
- هدر عمومی + بنر ظریف بالا (`Interactive Sample — de_mirage 15:13 · Zero AI Calls`).
- ۵ زیرتب منظم: `Overview & Scoreboard` | `CT / T Splits` | `2D Radar` | `Weapons & Economy` | `Sample AI Coach` (۴ پرسش‌وپاسخ ازپیش‌آماده).
- نوار پایین/کناری CTA آرام: `Ready to analyze your own demos? Sign in with Google`.

#### د) صفحات `/about` و `/privacy`
- حفظ محتوای شفاف و دوزبانهٔ فعلی (`/public/about.html` و `/public/privacy.html`) و همگام‌سازی کامل توکن‌های رنگی، هدر و فوتر جدید.

---

### ۴.۲. صفحات فضای کاری کاربر واردشده (`app.html` + Lazy ES Modules)

#### ۱. داشبورد شخصی (`/dashboard`) — `js/pages/dashboard.js`
*هدف: «وضعیت من در ۵ ثانیه» — خلوت، سریع و بدون فرم آپلود حجیم.*
- ردیف اول (Hero Strip فشرده): خوش‌آمدگویی + نشان رنک/نقش + وضعیت `Drive` + دکمهٔ اصلی `Upload Demo` (می‌برد به `/upload`).
- ردیف دوم (`4` کارت KPI): `ADR`، `K/D`، `HS%`، `Win Rate` (با دلتا در برابر معیار رنک فعلی).
- ردیف سوم (دو ستونه `60% / 40%`):
  - `start`: خلاصهٔ **هدف بازی بعدی** (`Next-Match Goal`) + دکمهٔ ویرایش/ارزیابی.
  - `end`: **خلاصهٔ سریع معیار هم‌رنک** (قوی‌ترین شاخص + بیشترین شکاف تا رنک بعدی + لینک `Open AI Coach → /coach`).
- ردیف چهارم: **۵ بازی آخر شخصی** (جدول جمع‌وجور قابل کلیک به `/matches/:id` + لینک `View All Matches → /matches`).
- ردیف پنجم: کارت کوچک **بهترین/ضعیف‌ترین مپ** (لینک `Open Map Analyzer → /maps`).
- *حالت کاربر تازه‌وارد (۰ بازی):* کارت Empty State تمیز با تصویر `personal-empty.webp`، دکمهٔ `Upload Your First .dem` و `Explore Live Sample`.

#### ۲. آپلودر اختصاصی دمو (`/upload`) — `js/pages/upload.js`
*هدف: مسیر مستقیم، کم‌کلیک و شفاف از فایل تا گزارش.*
- نوار سهمیهٔ روزانهٔ دمو (`demoParses`) در بالای کارت.
- منطقهٔ Drag & Drop برای `.dem / .dem.bz2` (یا لینک مجاز دمو).
- نوار پیشرفت **۵ مرحله‌ای** (آپلود ← استخراج و اعتبارسنجی هدر ← ذخیره در `Google Drive: CS2 Data` ← ارزیابی هدف بازی بعدی ← گزارش فوری مربی + رادار ۲بعدی).
- بنر شناسایی خودکار `SteamID64` («این منم ✓») با انتخاب دستی یک‌کلیکی در صورت نبود/مغایرت.
- پس از پایان: نمایش گزارش فوری، هدف پیشنهادی و دکمهٔ `Open Full Match View → /matches/:id`.
- بخش جمع‌شونده (`<details>`) برای ورود دستی/اسکوربورد OCR.

#### ۳. آرشیو بازی‌ها (`/matches`) و جزئیات بازی (`/matches/:id`) — `js/pages/matches.js`
- **`/matches`:** فیلتر مپ، مود (`All / Premier / FACEIT / Competitive`)، جستجو و جدول تمیز بازی‌ها (نتیجه، مپ، اسکور، `K/D/A`, `ADR`, `HS%`, نشان `Demo ✓`).
- **`/matches/:id`:** هدر نتیجه + ۶ زیرتب مرتب و بدون اسکرول طولانی:
  1. `Overview & Scoreboard`
  2. `CT / T Splits`
  3. `2D Radar` (فیلتر `Kill/Death/Plant/Utility`، طبقات `Upper/Lower` و دکمهٔ `Ask Coach About Zone`)
  4. `Economy & Clutches`
  5. `Weapons & Utility`
  6. `Match Recap` (کپی آماده برای دیسکورد دوزبانه + دکمهٔ حذف بازی با تأیید)

#### ۴. تحلیلگر مپ‌ها و رادار چندمسابقه‌ای (`/maps`) — `js/pages/maps.js`
- سوئیچر مود (`All / Premier / FACEIT / Competitive`) + دکمهٔ بارگذاری دسته‌ای `CT/T` دموهای درایو.
- ردیف بالا: دو کارت بزرگ **`First Pick`** و **`Priority Ban`** (مبتنی بر تاریخچهٔ واقعی با سطح اطمینان نمونه).
- جدول رتبه‌بندی مپ‌ها (تصویر تامبنیل مپ `webp`، تعداد بازی، برد، `CT/T%`، وضعیت دمو).
- پایین: **رادار ۲بعدی چندمسابقه‌ای** با انتخاب مپ از میان ۹ مپ رقابتی (همگام با `CS2RadarMap`).

#### ۵. مربی هوشمند و معیار رنک (`/coach`) — `js/pages/coach.js`
- نوار خلاصهٔ کالیبراسیون (`Premier / FACEIT` + نقش + لینک ویرایش `/settings`).
- دو کارت کلیدی کنار هم: **`Strongest vs Rank`** و **`Biggest Gap to Next Tier`**.
- شبکهٔ **۹ شاخص معیار هم‌رنک** (با نوار پیشرفت، دلتا و قطبیت صحیح `lower_better` برای مرگ زودرس و مرگ بدون ترید).
- پنل تحلیل عمیق AI (با دکمهٔ اجرا و مصرف سهمیه یا `BYOK` + کارت بازیابی خطاهای BYOK با دکمهٔ سوئیچ یک‌باره به سهمیهٔ سایت).
- ویجت یکپارچهٔ چت مربی + چیپ‌های پویای سؤال (و پشتیبانی از تمرکز `radarFocus` هنگام ورود از صفحهٔ رادار).
- *(نکتهٔ ایزوله‌سازی: برای `public_user` حتی یک واژه از لابی دوستانه در این صفحه ظاهر نمی‌شود؛ برای `community_member` سوئیچر اختیاری `Personal vs 5v5 Lobby` حفظ می‌شود.)*

#### ۶. تنظیمات یکپارچه و حساب (`/settings`) — `js/pages/settings.js`
- طراحی دو ستونهٔ منظم با تب‌های کناری/بالایی (`Profile`, `Google Drive`, `Quota & BYOK`, `Lobby Link`):
  - **پروفایل و کالیبراسیون:** نمایش نام/ایمیل گوگل، `SteamID64` (با بررسی لینک استیم)، سیستم رنک (`Premier/FACEIT/Unranked`)، نقش اصلی، حداکثر ۹ مپ محبوب و زبان (`EN / FA`).
  - **Google Drive (`CS2 Data`):** وضعیت اتصال، پوشهٔ شخصی، همگام‌سازی، انتقال محدود دادهٔ قدیمی (در صورت پیکربندی کلاینت قدیمی) و خروج.
  - **سهمیهٔ روزانه و `BYOK`:** نوارهای مصرف `UTC` (`aiChats`, `aiAnalyses`, `demoParses`)، ثبت کلید شخصی Gemini (`AIza••••1234`)، دکمهٔ تست، حذف فوری، هشدار سلامت کلید و راهنمای ۳ مرحله‌ای دریافت کلید.
  - **اتصال به لابی دوستانه (اختیاری):** فرم کوتاه کد دعوت `CS2L-` برای دوستان سازنده.

*(تب ویزارد آنبوردینگ ۳۰ ثانیه‌ای برای اولین ورود کاربران جدید همچنان به‌صورت مودال سبک `js/components/onboarding-modal.js` روی `/dashboard` باز می‌شود.)*

---

### ۴.۳. فضای ویترین دوستانه (`/lobby/*`) — `js/lobby/*`
- بالای تمام زیرصفحات، بنر شفاف **«ویترین زندهٔ لیگ ۵v۵ دوستانهٔ سازنده»** با برچسب واضح **`Read-Only Showcase`** برای مهمان و `public_user` نمایش داده می‌شود (برای `community_member` و `admin` امکانات ویرایش/درفت باز است).
- زیرناوبری یکپارچهٔ ۵ بخشی:
  1. `/lobby` (خلاصه + آخرین مسابقات و لینک سریع) و `/lobby/matches`
  2. `/lobby/series` (گالری و جزئیات سریزها)
  3. `/lobby/draft` (اتاق مپ درفت `BO3/BO5` + مشاور مپ)
  4. `/lobby/balancer` (تیم‌ساز ۵v۵ — حالت فقط‌پیش‌نمایش محلی برای غریبه‌ها)
  5. `/lobby/players` و `/lobby/players/:id` (جدول رده‌بندی و پروفایل عضو لابی)
  6. `/lobby/medals` (تالار مدال‌ها و رکوردهای تک‌مسابقه)
  7. `/lobby/teams` (مقایسهٔ دو تیم دوستانه)

### ۴.۴. کنسول مدیریت مخفی (`/admin`) — `public/admin.html` + `js/admin/*`
- HTML کاملاً مستقل و بدون بارگذاری هیچ کدی در صفحات عمومی.
- شامل ورود با PIN، مدیریت بازی‌ها/تیم‌ها/مپ‌ها/بازیکنان و مدیریت اتصال جیمیل اعضای لابی (`CS2L-` invite / link).

---

## ۵. درخت پوشهٔ نهایی فرانت‌اند

```text
/public/
  app.html                    # پوستهٔ بسیار سبک فضای کاری (<18 KB)
  sample.html                 # صفحهٔ عمومی نمونهٔ زنده (SSR سبک SEO)
  admin.html                  # کنسول ادمین کاملاً مجزا
  about.html                  # صفحهٔ معرفی دوزبانه (به‌روزشده با توکن‌های جدید)
  privacy.html                # سیاست حریم خصوصی دوزبانه (به‌روزشده)
  landing.html                # قالب لندینگ پیج (تزریق SSR برای / و /fa و SEO)
  robots.txt                  # قوانین خزندهٔ گوگل
  css/
    tokens.css                # متغیرهای رنگ، فونت، فاصله و RTL/LTR
    base.css                  # reset، تایپوگرافی، دکمه‌ها، کارت‌ها و جداول
    shell.css                 # هدر، نوار موبایل، کشو، مودال و فوتر
    landing.css               # فقط برای لندینگ و صفحات سئو (بسیار سبک)
    pages/
      dashboard.css
      upload.css
      matches.css
      maps.css
      coach.css
      settings.css
      sample.css
      lobby.css
      admin.css
  js/
    core/
      router.js               # روتر History API + lazy module loader
      api.js                  # wrapper استاندارد fetch + X-CS2-Locale + quota/byok meta
      auth.js                 # مدیریت سشن گوگل/فایربیس/ادمین و تشخیص نقش
      drive.js                # عملیات Google Drive (CS2 Data) با توکن صرفاً درون RAM
      state.js                # استور سبک وضعیت و پاک‌سازی کامل هنگام خروج
      ui.js                   # toast، confirm modal، skeleton و formatters
    components/
      header.js               # رندر پویای هدر و سوئیچر متعادل 5v5 Showcase
      chat-widget.js          # ویجت شناور چت مربی + radarFocus + BYOK recovery
      onboarding-modal.js     # ویزارد ۳۰ ثانیه‌ای ورود اول
      goal-card.js            # کارت هدف بازی بعدی
      quota-bar.js            # نشانگر سهمیهٔ روزانه
    pages/
      dashboard.js
      upload.js
      matches.js
      maps.js
      coach.js
      settings.js
      sample.js
    lobby/
      banner.js
      matches.js
      series.js
      draft.js
      balancer.js
      players.js
      medals.js
      teams.js
    admin/
      admin-app.js
  i18n/
    i18n.js                   # به‌روزرسانی پیش‌فرض fallback به 'en'
    locales/template.js
  radar-map.js                # حفظ‌شده (بدون تغییر ساختار)
  personal-map-advice.js      # حفظ‌شده (بدون تغییر ساختار)
  firebase-client.js          # حفظ‌شده (بدون تغییر ساختار)
  sw.js                       # ارتقای CACHE_NAME و precache فایل‌های جدید
  assets/                     # مطابق ممیزی VISUAL_ASSET_SPEC.md
```

---

## ۶. بودجهٔ سرعت و کارایی (Performance Budget)

| معیار | سقف مجاز | راهکار اصلی |
| :--- | :---: | :--- |
| **`landing.html` + `landing.css` (gzipped)** | `<= 35 KB` | صفر JS سنگین، صفر دانلود کد `lobby`/`admin`/`firebase` در لندینگ |
| **`app.html` shell + `core/*` (gzipped)** | `<= 65 KB` | Lazy-load هر صفحه و `radar-map.js` فقط در تب‌های نیازمند |
| **LCP تصویر Hero** | `< 2.0s` | `fetchpriority="high"`، `preload`، فرمت `.webp` زیر `110 KB` و ابعاد صریح `width`/`height` |
| **CLS (پرش چیدمان)** | `< 0.05` | تعریف `aspect-ratio` روی تمام تصاویر، بنرها و قاب رادار |
| **INP (پاسخ‌دهی تعامل)** | `< 200ms` | حذف `MutationObserver` سنگین سراسری روی لندینگ و کوچک‌ماندن DOM هر صفحه |
| **اسکرول افقی موبایل (`360px`)** | `0 px` | `overflow-x: clip` و جداول با ظرف `overflow-x: auto` |
