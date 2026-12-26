> 📦 **سند تاریخی / بایگانی‌شده (Archived — v5.0):** این مشخصات فنی مربوط به نسخهٔ تکمیل‌شدهٔ `v5.0` است و صرفاً برای سابقه نگهداری می‌شود؛ کد واقعی روی دیسک و [`/docs/PROJECT_MAP.md`](../PROJECT_MAP.md) معیار فعلی هستند.

# مشخصات کامل بازطراحی لندینگ پیج، `/about`، `/privacy`، دارایی‌های بصری و سئوی حداکثری `v5.0` (`V5_LANDING_SEO_AND_ASSETS_SPEC.md`)

> **وضعیت سند:** 🔵 مرجع اجرایی دقیق برای **فاز ۹** نقشهٔ راه [`/STATUS.md`](../STATUS.md)  
> **صفحات هدف:** `/` · `/fa` · `/about` · `/fa/about` · `/privacy` · `/fa/privacy` · `/cs2-demo-analyzer` · `/cs2-radar-heatmap` · `/cs2-rank-benchmarks` · `/cs2-2d-replay` 🆕 · `/cs2-ai-coach` 🆕 · `/cs2-aim-mechanics` 🆕 (+ نسخه‌های `/fa/*`)  
> **فایل‌های کد مرتبط:** `/public/landing.html` · `/public/css/landing.css` · `/public/about.html` · `/public/privacy.html` · `/server/seo/landing-slots.js` · `/server/seo/meta.js` · `/server/seo/schemas.js` · `/server/seo/feature-slots.js` · `/server/seo/legal-slots.js` · `/server/seo/sitemap.js`

این سند **جایگاه دقیق، ابعاد، محتوا، پرامپت کامل تولید عکس** برای تک‌تک تصاویر جدید و **متن نهایی سئومحور فارسی (`FA`) و انگلیسی (`EN`)** را برای تمام بخش‌های بازطراحی‌شده آماده نگه می‌دارد تا هوش مصنوعی یا توسعه‌دهنده بدون هیچ ابهامی اجرا کند.

---

## ۱. زبان بصری و کارگردانی هنری یکپارچه (`v5.0 Art Direction`)

- **پالت رنگی رسمی صفحات عمومی (متفاوت از تم داخلی Obsidian/Gold کلاب ۵v۵):**
  - پس‌زمینه و سایه‌ها: `#090d11` (Obsidian) و `#111820` (Deep Tactical Slate) و `#0d141c` (Band Surface)
  - رنگ تأکید اصلی (`Primary Accent`): `#c8f36b` (Acid Lime — حداکثر ۱۵٪ کادر)
  - رنگ تأکید ثانویه (`CT / Replay / Tech`): `#38bdf8` (Tactical Cyan)
  - رنگ هشدار / افت / `T` / `Negative Swing`: `#ff6269` (Coral Red)
  - رنگ بمب / `Amber / Utility`: `#f59e0b` (Amber)
- **قوانین تولید عکس:**
  - فرمت الزامی: **`.webp`** (کیفیت `78–85`)، صفر `PNG/JPEG` حجیم در لندینگ.
  - **صفر متن ناخوانا یا فارسی/انگلیسی هاردکدشده** داخل تصاویر داخلی ویژگی‌ها (به‌جز کارت‌های اجتماعی `og-*`).
  - **صفر لوگوی کپی‌رایت‌شدهٔ Valve / FACEIT / CS2 / HLTV**.
  - همهٔ `<img>`ها دارای `width`، `height` و `alt` دوزبانهٔ واقعی (`CLS = 0`).
  - فقط **۱ تصویر بالای تا (`v5-hero-stage.webp`)** دارای `loading="eager" fetchpriority="high"` و `<link rel="preload" as="image">`. بقیه همه `loading="lazy" decoding="async"`.
  - مجموع حجم بارگذاری بالای تا در دسکتاپ: **`<= 140 KB`**.

---

## ۲. ماتریس کامل تصاویر جدید + پرامپت‌های آمادهٔ تولید (`Visual Asset Prompts`)

> محل ذخیرهٔ تمام تصاویر جدید لندینگ و سئو: **`/public/assets/seo/`** (جایگزینی تدریجی یا حفظ سازگاری با مسیرهای قبلی تا اتمام تست).

### تصویر ۱ — `v5-hero-stage.webp` (جایگزین Hero اصلی)
- **مسیر هدف:** `/public/assets/seo/v5-hero-stage.webp`
- **محل دقیق در صفحه:** `/` و `/fa` — **بخش ۱ (Hero)**، ستون بصری مقابل تیتر (`50%` عرض دسکتاپ، تمام عرض در موبایل زیر CTA).
- **نسبت ابعاد و سایز (`2x`):** `16:10` · **`1280×800 px`** · سقف حجم: **`<= 105 KB`**
- **استراتژی لود:** `loading="eager" fetchpriority="high"` + `<link rel="preload">`
- **محتوایی که باید نشان دهد:** یک صحنهٔ سه‌بعدی ایزومتریک تاریک و شیشه‌ای از داشبورد یکپارچهٔ `MatchMind CS2 v5.0`: در مرکز یک رادار ۲بعدی تمیز با بازیکنان زنده و مخروط دید (`FOV`)، در گوشهٔ بالا یک حلقهٔ نمرهٔ تک‌عددی درخشان بدون متن (حس `Match Rating`)، در گوشهٔ پایین یک نمودار میله‌ای سبز/قرمز (`Win-Prob Swing`) و مسیر پرواز یک اسموک درخشان که با لبهٔ محو به `#090d11` می‌پیوندد.
- **`alt` انگلیسی:** `MatchMind CS2 v5 tactical interface showing 64Hz 2D radar replay, match rating gauge, and win-probability swing bars`
- **`alt` فارسی:** `نمای تاکتیکی MatchMind CS2 شامل ریپلی ۲بعدی ۶۴ تیک رادار، شاخص ریتینگ مسابقه و نمودار نوسان احتمال برد`
- **پرامپت آماده برای تولید عکس:**
  ```text
  Ultra-clean dark esports tactical analytics dashboard UI composition floating at a subtle isometric angle, deep obsidian background #090d11 seamlessly fading to edges, translucent glassmorphism panels in slate #111820, centerpiece high-precision 2D top-down tactical game map radar with glowing acid-lime #c8f36b and tactical-cyan #38bdf8 player dots, soft cone-of-vision FOV beams, one smooth glowing grenade smoke arc, minimalist circular performance gauge floating top-right, sleek diverging green and coral-red #ff6269 win-probability swing bar chart bottom-left, subtle radar grid lines, volumetric soft rim lighting, museum-grade product marketing visual, NO readable text, NO letters, NO numbers, NO watermarks, NO brand logos, sharp crisp geometric minimalism, aspect ratio 16:10.
  ```

### تصویر ۲ — `v5-rating-swing-preview.webp` (کارت Match Rating & Swing)
- **مسیر هدف:** `/public/assets/seo/v5-rating-swing-preview.webp`
- **محل دقیق در صفحه:** `/` و `/fa` — **بخش ۳ (Bento Grid — کارت بزرگ اصلی)** و هدر صفحهٔ `/cs2-demo-analyzer`.
- **نسبت ابعاد و سایز (`2x`):** `16:9` · **`1200×675 px`** · سقف حجم: **`<= 85 KB`**
- **استراتژی لود:** `loading="lazy" decoding="async"`
- **محتوایی که باید نشان دهد:** بصری‌سازی تمیزِ یک موج احتمال برد راندبه‌راند (`0%–100%`) در حال جهش در لحظات کلیدی + ستون‌های مثبت `#c8f36b` و منفی `#ff6269` با یک هستهٔ شفاف که ۵ ستون ریتینگ (تأثیر، دمیج، بقا، کیل، ساپورت) را به‌صورت رادار عنکبوتی نشان می‌دهد.
- **`alt` انگلیسی:** `Match Rating breakdown and diverging round-by-round win-probability swing chart`
- **`alt` فارسی:** `نمودار سهم ۵گانه ریتینگ مسابقه و نوسان احتمال برد در هر راند`
- **پرامپت آماده برای تولید عکس:**
  ```text
  Sleek dark SaaS telemetry visualization on deep slate #111820 background, minimal isometric glowing radar/pentagon spider chart in acid-lime #c8f36b and cyan #38bdf8 paired with a flowing diverging bar chart showing positive lime-green spikes upward and negative coral-red #ff6269 drops downward along a thin horizontal timeline, glowing amber #f59e0b diamond key-moment nodes, ultra-clean frosted dark glass frame, crisp architectural lighting, zero clutter, NO readable text, NO letters, NO numbers, NO logos, aspect ratio 16:9.
  ```

### تصویر ۳ — `v5-replay-64hz-preview.webp` (ریپلی تطبیقی ۶۴ تیک + Ghost Path)
- **مسیر هدف:** `/public/assets/seo/v5-replay-64hz-preview.webp`
- **محل دقیق در صفحه:** `/` و `/fa` — **بخش ۴ (رادار و ریپلی تطبیقی ۶۴Hz)** ستون تصویر (`55%` عرض) و Hero صفحهٔ `/cs2-2d-replay`.
- **نسبت ابعاد و سایز (`2x`):** `4:3` · **`1120×840 px`** · سقف حجم: **`<= 95 KB`**
- **استراتژی لود:** `loading="lazy" decoding="async"`
- **محتوایی که باید نشان دهد:** نمای تخت `top-down` یک مپ رقابتی تمیز با دو لایهٔ مسیر حرکت: مسیر درخشان پیوستهٔ فعلی + رد کم‌رنگ نقطه‌چین (`Ghost Path`)، حباب نیمه‌شفاف اسموک، موج انفجار فلش آبی‌روشن، هالهٔ آتشین کهربایی مولوتف، خطوط شلیک تیز و یک نوار تایم‌لاین باریک در پایین کادر با نقاط داغ درگیری.
- **`alt` انگلیسی:** `Adaptive 64Hz 2D CS2 round replay showing FOV cones, active smokes, molotov zones, ghost path comparison, and combat burst timeline`
- **`alt` فارسی:** `پخش متحرک ۲بعدی ۶۴ تیک راند CS2 همراه مخروط دید، اسموک و مولوتف فعال، مقایسه مسیر شبح و تایم‌لاین درگیری`
- **پرامپت آماده برای تولید عکس:**
  ```text
  Crisp top-down minimalist tactical 2D radar map on deep navy-obsidian #0b1218 canvas, thin slate architectural map walls #243546, five tactical cyan #38bdf8 defenders and five coral-red #ff6269 attackers rendered as glowing precision circles with translucent vision FOV cones, one soft dashed ghost-path trail comparing an alternate route, translucent smoke cloud ring, subtle radial flash pulse, warm amber #f59e0b molotov glow, sleek thin scrub timeline bar across the bottom with tiny highlighted combat-burst segments in lime #c8f36b, high-contrast esports broadcast aesthetic, NO readable text, NO letters, NO numbers, NO logos, aspect ratio 4:3.
  ```

### تصویر ۴ — `v5-aim-hitbox-preview.webp` (مکانیک ایم و Hitbox SVG)
- **مسیر هدف:** `/public/assets/seo/v5-aim-hitbox-preview.webp`
- **محل دقیق در صفحه:** `/` و `/fa` — **بخش ۵ (مکانیک ایم و بنچمارک)** یا کارت کناری ویژگی + Hero صفحهٔ `/cs2-aim-mechanics`.
- **نسبت ابعاد و سایز (`2x`):** `4:3` · **`1040×780 px`** · سقف حجم: **`<= 80 KB`**
- **استراتژی لود:** `loading="lazy" decoding="async"`
- **محتوایی که باید نشان دهد:** سیلوت هولوگرافیک تمیز بدن انسان (نمای جلو) با زون‌های حرارتی سر، سینه، شکم، دست و پا (شدت قرمز/نارنجی روی سر و سینه، خاکستری آبی روی پاها) کنار یک نشانگر زاویهٔ Crosshair Placement و منحنی توقف حرکت Counter-Strafe.
- **`alt` انگلیسی:** `Holographic CS2 aim mechanics visual with body hitbox heat zones, crosshair placement arc, and counter-strafe curve`
- **`alt` فارسی:** `تصویر گرافیکی مکانیک ایم CS2 شامل نقشه حرارتی Hitbox بدن، کمان پیش‌نشانه و نمودار توقف حرکت`
- **پرامپت آماده برای تولید عکس:**
  ```text
  Dark futuristic esports telemetry illustration featuring a clean minimalist glowing wireframe human silhouette centered with five distinct anatomical hitbox heat zones: bright coral-red #ff6269 head, warm amber #f59e0b chest, soft cyan #38bdf8 stomach and arms, muted slate legs, flanked by subtle minimal arc gauge for crosshair alignment and a crisp smooth velocity drop wave in acid-lime #c8f36b, deep obsidian #090d11 background, soft glass reflection, clean vector-like 3D render, NO readable text, NO letters, NO numbers, NO logos, aspect ratio 4:3.
  ```

### تصویر ۵ — `v5-agentic-coach-preview.webp` (مربی هوشمند عاملی + تخته تاکتیک)
- **مسیر هدف:** `/public/assets/seo/v5-agentic-coach-preview.webp`
- **محل دقیق در صفحه:** `/` و `/fa` — **بخش ۶ (مربی هوشمند تعاملی Agentic AI)**، ستون تصویر (`48%` عرض) و Hero صفحهٔ `/cs2-ai-coach`.
- **نسبت ابعاد و سایز (`2x`):** `16:10` · **`1120×700 px`** · سقف حجم: **`<= 85 KB`**
- **استراتژی لود:** `loading="lazy" decoding="async"`
- **محتوایی که باید نشان دهد:** یک پنجرهٔ مدرن چت تاریک که از آن ۳ پرتو نازک نوری به سمت ۳ کارت شناور کشیده شده: (۱) یک دکمهٔ Play رادار ۲بعدی، (۲) یک دیاگرام کوچک رسم‌شدهٔ استراتژی با فلش و آیکون اسموک، و (۳) یک چک‌لیست تأیید هدف تمرینی. حس «مربی واقعی که مستقیم داخل اپ کار انجام می‌دهد» بدون ربات کلیشه‌ای.
- **`alt` انگلیسی:** `Agentic CS2 AI coach interface connecting conversation to radar replay jumps, strat board diagrams, and goal confirmation cards`
- **`alt` فارسی:** `مربی هوشمند تعاملی CS2 متصل به پرش مستقیم روی رادار، رسم استراتژی روی تخته تاکتیک و کارت تأیید هدف`
- **پرامپت آماده برای تولید عکس:**
  ```text
  Modern dark SaaS product visual on deep obsidian #0d141c background, translucent floating command panel at center-left sending three thin glowing acid-lime #c8f36b and cyan #38bdf8 connector lines to three crisp mini floating glass cards: a tiny 2D map radar play preview card, a minimalist strat diagram card with curved tactical arrows and smoke circle, and a clean confirmation checkmark card with three progress bars, minimalist precision geometric aesthetic, no cliché humanoid robot, NO readable text, NO letters, NO numbers, NO logos, soft rim glow, aspect ratio 16:10.
  ```

### تصویر ۶ — `v5-autosync-security-art.webp` (بخش همگام‌سازی بی‌کلیک و امنیت صفر-راز)
- **مسیر هدف:** `/public/assets/seo/v5-autosync-security-art.webp`
- **محل دقیق در صفحه:** `/` و `/fa` — **بخش ۷ (Auto-Sync & Privacy Architecture)** (تصویر تزئینی کنار ۳ کارت امنیتی) و صفحهٔ `/privacy`.
- **نسبت ابعاد و سایز (`2x`):** `1:1` · **`720×720 px`** · سقف حجم: **`<= 55 KB`**
- **استراتژی لود:** `loading="lazy" decoding="async"`
- **محتوایی که باید نشان دهد:** یک سپر شیشه‌ای چندلایه و قفل رمزنگاری مینیمال در مرکز که جریان‌های دادهٔ درخشان (نماد Steam/FACEIT و درایو شخصی) پس از عبور از فیلتر سپر به سمت پوشهٔ ایزولهٔ کاربر می‌روند.
- **`alt` انگلیسی:** `Encrypted auto-sync architecture shield illustrating zero-secret browser storage and private Drive ownership`
- **`alt` فارسی:** `معماری امن همگام‌سازی خودکار و سپر رمزنگاری بدون ذخیره کلید در مرورگر`
- **پرامپت آماده برای تولید عکس:**
  ```text
  Minimalist isometric cybersecurity emblem on pure dark slate #090d11 background, layered translucent obsidian glass shield with crisp acid-lime #c8f36b glowing padlock core, subtle thin cyan #38bdf8 geometric data streams passing cleanly through the shield into a sleek floating vault cube, soft diffused edge lighting, high-trust enterprise SaaS visual, NO readable text, NO letters, NO numbers, NO logos, aspect ratio 1:1.
  ```

### تصویر ۷ — `v5-about-architecture.webp` (صفحهٔ `/about` و `/fa/about`)
- **مسیر هدف:** `/public/assets/seo/v5-about-architecture.webp`
- **محل دقیق در صفحه:** `/about` و `/fa/about` — **بخش دیاگرام معماری و مالکیت داده** (زیر Hero).
- **نسبت ابعاد و سایز (`2x`):** `16:9` · **`1200×675 px`** · سقف حجم: **`<= 80 KB`**
- **استراتژی لود:** `loading="lazy" decoding="async"`
- **محتوایی که باید نشان دهد:** جریان چرخهٔ ۴مرحله‌ای تمیز از چپ به راست: ورودی فایل دمو/لینک ← موتور استخراج دقیق ← پوشهٔ خصوصی ابری کاربر ← تحلیل تعاملی و مربی هوشمند (و شاخهٔ کاملاً جداشدهٔ ویترین ۵v۵ پایین).
- **`alt` انگلیسی:** `MatchMind CS2 architecture showing deterministic parsing, user-owned Drive vault, AI coach, and isolated 5v5 league showcase`
- **`alt` فارسی:** `معماری دو‌فضایی MatchMind CS2 شامل استخراج دقیق دمو، آرشیو شخصی Google Drive، مربی هوشمند و جداسازی کامل کلاب ۵v۵`
- **پرامپت آماده برای تولید عکس:**
  ```text
  Clean architectural system flow illustration on dark #0b1117 background, four horizontally aligned minimalist glassmorphism nodes connected by thin acid-lime #c8f36b luminous pathways representing ingest, deterministic parser engine, private encrypted cloud folder, and tactical analytics radar, with a visibly separated subtle cyan-outlined lower lane showing isolated 5v5 bracket cards, ultra-clean technical elegance, NO readable text, NO letters, NO numbers, NO logos, aspect ratio 16:9.
  ```

### تصویر ۸ و ۹ — `v5-og-en.webp` و `v5-og-fa.webp` (کارت‌های اجتماعی OpenGraph / Twitter)
- **مسیرهای هدف:** `/public/assets/seo/v5-og-en.webp` و `/public/assets/seo/v5-og-fa.webp`
- **محل استفاده:** صرفاً `<meta property="og:image">` و `<meta name="twitter:image">` (در بدنهٔ HTML لود نمی‌شوند).
- **نسبت ابعاد و سایز:** `1.91:1` · **`1200×630 px`** · سقف حجم: **`<= 95 KB`**
- **محتوا:**
  - `EN`: پس‌زمینهٔ `#090d11` + رادار برش‌خورده در راست + لوگوی `MatchMind CS2` + تیتر بزرگ `CS2 Demo Analyzer, 64Hz Replay & AI Coach` + نوار پایین `Match Rating · Swing · Auto-Sync · Private Drive`.
  - `FA`: دقیقاً همان طراحی به صورت **RTL** با فونت خوانای `Vazirmatn` و تیتر `MatchMind CS2 — آنالیز دمو، ریپلی ۶۴ تیک و مربی هوشمند` + نوار پایین `ریتینگ مسابقه · Swing · همگام‌سازی خودکار · Google Drive`.
- **پرامپت پایه برای تولید پس‌زمینه (متن تمیز با Canvas/Figma روی آن قرار بگیرد تا فونت فارسی/انگلیسی بی‌غلط باشد!):**
  ```text
  Dark esports social banner background, deep obsidian #090d11 on the text side fading into a sharp glowing 2D tactical CS2-style radar heatmap with cyan #38bdf8 and acid-lime #c8f36b arcs on the opposite side, subtle thin geometric accent line along the bottom, massive clean negative space for headline typography, NO text, NO letters, NO numbers, NO logos, aspect ratio 1.91:1.
  ```

### تصویر ۱۰ — بازاستفادهٔ هوشمند از دارایی‌های فعلی (صرفه‌جویی در پهنای باند)
- `/public/assets/seo/brand-logo-128.webp` ← **نگه‌داشتن** (هدر، فوتر، preload لوگو)
- `/public/assets/seo/feature-showcase-5v5.webp` ← **نگه‌داشتن** برای کارت ایزولهٔ ویترین ۵v۵ در لندینگ (تا صفر تصویر اضافه بارگذاری شود!)
- `/public/assets/maps/*.webp` و `/public/assets/radars/*` ← **نگه‌داشتن** (در صفحات داخلی و پیش‌نمایش تعاملی لندینگ `/sample`)

---

## ۳. ماتریس کلمات کلیدی سئو (`Keyword Clusters — EN & FA`)

| صفحه | کلمهٔ کلیدی اصلی (`Primary`) | کلمات کلیدی مکمل و Long-Tail |
| :--- | :--- | :--- |
| **`/` (`EN`)** | `CS2 demo analyzer` | `CS2 AI coach`, `CS2 64 tick 2D replay`, `CS2 win probability swing`, `CS2 match rating`, `free CS2 replay analysis Google Drive` |
| **`/fa` (`FA`)** | `تحلیل دمو CS2` | `آنالیز دمو کانتر ۲`, `مربی هوشمند CS2`, `ریپلی ۲بعدی ۶۴ تیک کانتر`, `ریتینگ مسابقه CS2`, `همگام سازی خودکار استیم فیس ایت` |
| **`/cs2-demo-analyzer`** | `free CS2 demo parser` | `analyze .dem.bz2 CS2`, `CS2 match rating formula`, `CS2 round swing win probability`, `CS2 economy clutch analysis` |
| **`/cs2-2d-replay`** 🆕 | `CS2 2D round replay viewer` | `CS2 adaptive 64Hz radar replay`, `CS2 ghost path overlay`, `CS2 watch demo in browser` |
| **`/cs2-ai-coach`** 🆕 | `CS2 AI coach` | `interactive CS2 coaching assistant`, `CS2 mistake finder AI`, `CS2 strat board AI`, `BYOK Gemini CS2 coach` |
| **`/cs2-aim-mechanics`** 🆕 | `CS2 aim rating analyzer` | `CS2 counter strafing percentage`, `CS2 time to damage calibrated`, `CS2 crosshair placement deg`, `CS2 hitbox body map` |
| **`/cs2-radar-heatmap`** | `CS2 2D radar heatmap` | `CS2 kill death heatmap 9 maps`, `CS2 callout zone analysis`, `CS2 upper lower deck radar` |
| **`/cs2-rank-benchmarks`** | `CS2 Premier FACEIT benchmarks` | `CS2 role adjusted stats`, `FACEIT level 1-10 average ADR`, `CS2 map pick ban advice` |
| **`/about`** | `About MatchMind CS2` | `private CS2 analytics architecture`, `user-owned Google Drive CS2 demos` |
| **`/privacy`** | `MatchMind CS2 Privacy Policy` | `drive.file limited scope`, `AES-256-GCM BYOK encryption`, `zero secrets browser storage` |

---

## ۴. متاتگ‌ها و متن نهایی سئومحور آمادهٔ استفاده (`EN` & `FA`)

### الف) تگ‌های `<title>` و `<meta name="description">` (تطابق دقیق با استاندارد طول گوگل)

| مسیر | `<title>` (هدف: `40–58` کاراکتر) | `<meta name="description">` (هدف: `130–155` کاراکتر) |
| :--- | :--- | :--- |
| **`/` (`EN`)** | `MatchMind CS2 \| Demo Analyzer, 64Hz Replay & AI Coach` | `Analyze CS2 .dem replays with Match Rating, Win-Prob Swing, adaptive 64Hz 2D replay, calibrated Aim stats, Auto-Sync, and an interactive AI coach on Drive.` |
| **`/fa` (`FA`)** | `MatchMind CS2 \| آنالیز دمو، ریپلی ۶۴ تیک و مربی هوشمند` | `تحلیل دموهای .dem کانتر ۲ با ریتینگ مسابقه، نمودار Swing، ریپلی تطبیقی ۶۴ تیک، کالیبراسیون دقیق ایم، همگام‌سازی خودکار و مربی تعاملی روی Google Drive شما.` |
| **`/cs2-2d-replay`** | `CS2 2D Round Replay (Adaptive 64Hz) \| MatchMind CS2` | `Watch CS2 rounds in your browser with adaptive 64Hz combat replay, FOV cones, smokes, C4 timer, ghost path comparisons, and Turning Point jumps.` |
| **`/fa/cs2-2d-replay`** | `ریپلی ۲بعدی ۶۴ تیک CS2 در مرورگر \| MatchMind CS2` | `پخش روان راندهای کانتر ۲ در مرورگر با دقت تطبیقی ۶۴ تیک در درگیری‌ها، مخروط دید، مسیر نارنجک، مقایسه مسیر شبح و پرش سریع به نقاط عطف.` |
| **`/cs2-ai-coach`** | `Interactive CS2 AI Coach & Strat Agent \| MatchMind CS2` | `Chat with a zero-hallucination CS2 coach that jumps to exact radar moments, draws strat diagrams, builds weekly drills, and tracks your goals with BYOK.` |
| **`/fa/cs2-ai-coach`** | `مربی هوشمند تعاملی CS2 و تخته تاکتیک \| MatchMind CS2` | `گفت‌وگو با مربی هوشمند ضدتوهم CS2 که روی لحظه دقیق رادار می‌پرد، استراتژی رسم می‌کند، تمرین هفتگی می‌سازد و با کلید شخصی BYOK بدون سقف کار می‌کند.` |
| **`/cs2-aim-mechanics`** | `CS2 Aim Mechanics, TTD & Hitbox Map \| MatchMind CS2` | `Measure calibrated Time to Damage, Counter-Strafing %, Crosshair Placement, Spray Control, First-Shot Accuracy, and body Hitbox heatmaps from real demos.` |
| **`/fa/cs2-aim-mechanics`** | `مکانیک ایم، TTD کالیبره‌شده و Hitbox \| MatchMind CS2` | `اندازه‌گیری دقیق زمان واکنش TTD، توقف حرکت Counter-Strafe، پیش‌نشانه، کنترل رگبار، دقت تیر اول و نقشه حرارتی برخورد گلوله روی بدن از دموهای واقعی.` |
| **`/about`** | `About MatchMind CS2 \| Architecture & Data Ownership` | `Discover how MatchMind CS2 delivers transparent match ratings, deterministic demo parsing, encrypted vaults, and private Google Drive storage.` |
| **`/privacy`** | `Privacy Policy \| MatchMind CS2 (Drive, Sync & BYOK)` | `Learn how MatchMind CS2 protects your Google Drive (drive.file), AES-256-GCM encrypted BYOK and Steam sync keys, and strict zero-secret browser storage.` |

### ب) کپی کامل بخش‌به‌بخش لندینگ پیج جدید (`/` و `/fa`)

#### ۱. بخش Hero (بالای تا + نوار دسترس‌پذیری پیش‌نمایش زنده)
- **Eyebrow**
  - `EN`: `CS2 ANALYTICS ENGINE V5 · PREMIER, FACEIT & ESEA`
  - `FA`: `موتور نسل ۵ تحلیل CS2 · پریمیر، فیس‌ایت و ESEA`
- **H1**
  - `EN`: `Read Every Round Like a Pro. Win With Proof.`
  - `FA`: `هر راند را مثل یک حرفه‌ای بخوانید؛ با دادهٔ واقعی ببرید.`
- **Lead Paragraph**
  - `EN`: `Go beyond raw K/D. MatchMind CS2 turns every .dem replay into a transparent Match Rating, Win-Probability Swing chart, adaptive 64Hz 2D replay, calibrated Aim & Hitbox diagnostics, and an interactive AI coach that works directly inside your workspace — privately backed by your own Google Drive.`
  - `FA`: `فراتر از K/D ساده بروید. MatchMind CS2 هر دموی .dem را به ریتینگ شفاف مسابقه، نمودار نوسان احتمال برد (Swing)، ریپلی ۲بعدی تطبیقی ۶۴ تیک، عیب‌یابی کالیبره‌شدهٔ ایم و Hitbox و یک مربی هوشمند تعاملی تبدیل می‌کند — با مالکیت کامل فایل‌ها روی Google Drive شخصی شما.`
- **CTA اصلی و ثانویه**
  - `EN`: Primary: `Sign in with Google` | Secondary: `Explore Live Sample (No Sign-In)` (`/sample`)
  - `FA`: Primary: `ورود با حساب Google` | Secondary: `مشاهدهٔ نمونهٔ زنده (بدون ورود)` (`/sample`)
- **Trust Line**
  - `EN`: `Free daily quota · Limited drive.file scope · Zero secrets in browser · Optional BYOK Gemini key`
  - `FA`: `سهمیه رایگان روزانه · دسترسی محدود drive.file · صفر کلید محرمانه در مرورگر · پشتیبانی کلید شخصی BYOK`

#### ۲. نوار اعتماد ۴گانه (`Trust Strip`)
1. `EN`: `Adaptive 64Hz Replay` / `Full tickrate in fights, compact storage` — `FA`: `ریپلی تطبیقی ۶۴ تیک` / `دقت کامل در درگیری‌ها، حجم بهینه`
2. `EN`: `Match Rating & Swing` / `Transparent formula + round-by-round impact` — `FA`: `ریتینگ و نمودار Swing` / `فرمول شفاف + سهم واقعی در برد هر راند`
3. `EN`: `User-Owned Drive` / `Matches, lineups & strats stay in CS2 Data` — `FA`: `مالکیت روی Drive شخصی` / `دموها، لاین‌آپ و تاکتیک‌ها در پوشه CS2 Data`
4. `EN`: `Hardened Security` / `AES-256-GCM vaults & Red-Team tested` — `FA`: `امنیت سخت‌سازی‌شده` / `صندوق‌های AES-256-GCM و تست نفوذ Red-Team`

#### ۳. بخش Bento — ریتینگ تک‌عددی، `Swing` و مکانیک ایم کالیبره‌شده
- **H2**
  - `EN`: `One Transparent Rating. Zero Black-Box Metrics.`
  - `FA`: `یک ریتینگ شفاف؛ بدون فرمول‌های پنهان و جعبهٔ سیاه.`
- **Body کارت اصلی (`v5-rating-swing-preview.webp`)**
  - `EN`: `See exactly why you won or lost every round. MatchMind Rating combines Impact, Damage, Survival/KAST, Opening Duels, and Support with a live Win-Probability Swing bar so multi-kills, clutches, and key plants get the credit they deserve.`
  - `FA`: `دقیقاً ببینید چرا هر راند برده یا باخته شد. ریتینگ شفاف MatchMind ترکیب تأثیر، دمیج، بقا/KAST، دوئل‌های آغازین و ساپورت را کنار نمودار نوسان احتمال برد (Swing) نشان می‌دهد تا کلاچ‌ها، مولتی‌کیل‌ها و پلنت‌های سرنوشت‌ساز وزن واقعی بگیرند.`
- **کارت کناری ۱ — کالیبراسیون ایم و Hitbox (`v5-aim-hitbox-preview.webp`)**
  - `EN`: `Calibrated Aim & Hitbox` — `Occlusion-aware Time to Damage with explicit confidence flags, Counter-Strafing %, Crosshair Placement, Spray Control, and an interactive body Hitbox map.`
  - `FA`: `ایم و Hitbox کالیبره‌شده` — `زمان واکنش TTD با فیلتر اسموک/دید و برچسب اطمینان شفاف، توقف حرکت، پیش‌نشانه، کنترل رگبار و نقشه تعاملی برخورد گلوله.`
- **کارت کناری ۲ — یابندهٔ اشتباهات و فلش**
  - `EN`: `8-Rule Mistake Finder & Flash` — `Catch untraded early deaths, fatal team flashes, exposed plants, and wasted utility in seconds — complete with enemy/team/self blind durations.`
  - `FA`: `یابندهٔ ۸دسته اشتباه و فلش` — `شناسایی مرگ زودهنگام بی‌ترید، فلش مرگبار هم‌تیمی، پلنت بی‌پناه و یوتیلیتی هدررفته همراه مدت دقیق کورشدن دشمن و هم‌تیمی.`

#### ۴. بخش ریپلی ۲بعدی تطبیقی ۶۴ تیک و مسیر شبح (`v5-replay-64hz-preview.webp`)
- **H2**
  - `EN`: `Watch Every Fight at 64Hz. Keep Every File Tiny.`
  - `FA`: `هر درگیری را با دقت ۶۴ تیک ببینید؛ با فایل‌هایی سبک و سریع.`
- **Body**
  - `EN`: `Our compressed replay format (replay.bin.gz) captures crisp 64Hz movement during engagements, lower frame rates during quiet rotations, FOV vision cones, grenade arcs, live C4 timers, and Ghost Path overlays comparing your winning rounds against losing ones across 9 competitive maps.`
  - `FA`: `قالب فشردهٔ جدید ما (replay.bin.gz) لحظات درگیری را با نرخ ۶۴ تیک کامل و لحظات آرام را با نرخ بهینه ثبت می‌کند تا مخروط دید، مسیر نارنجک، تایمر بمب و مقایسهٔ مسیر شبح (Ghost Path) روی ۹ مپ رقابتی حتی روی موبایل کاملاً روان اجرا شود.`

#### ۵. بخش مربی هوشمند تعاملی (`v5-agentic-coach-preview.webp`)
- **H2**
  - `EN`: `An AI Coach That Doesn't Just Talk — It Acts.`
  - `FA`: `مربی هوشمندی که فقط حرف نمی‌زند؛ در برنامه برایتان عمل می‌کند.`
- **Bullets**
  - `EN`: `Jump straight to the exact round and second on the 2D radar` / `Preview & save strat diagrams directly on the Strat Board` / `Turn recurring mistakes into confirmed weekly training routines`
  - `FA`: `پرش مستقیم به راند و ثانیهٔ دقیق روی رادار ۲بعدی` / `رسم پیش‌نمایش و ذخیرهٔ استراتژی روی تختهٔ تاکتیک` / `تبدیل اشتباهات تکراری به برنامهٔ تمرین هفتگی با تأیید شما`

#### ۶. بخش همگام‌سازی بی‌کلیک، لیگ‌ها و امنیت (`v5-autosync-security-art.webp`)
- **H2**
  - `EN`: `Less Uploading. Stronger Privacy. Ready for Self-Hosting.`
  - `FA`: `آپلود کمتر، حریم خصوصی قوی‌تر و آمادهٔ اجرای اختصاصی.`
- **Body**
  - `EN`: `Connect Steam Match Sharing Codes, FACEIT, and ESEA leagues once for automated match discovery, backed by AES-256-GCM server vaults, strict SSRF protection, and a lightweight Docker-ready architecture. Personal accounts and the optional 5v5 league showcase remain strictly isolated.`
  - `FA`: `یک‌بار به کد اشتراک‌گذاری استیم، FACEIT و لیگ ESEA متصل شوید تا بازی‌های جدید خودکار کشف شوند — محافظت‌شده با رمزنگاری AES-256-GCM، گارد ضد-SSRF و معماری سبک آمادهٔ استقرار روی سرور شخصی. فضای تحلیل فردی و ویترین اختیاری کلاب ۵v۵ کاملاً ایزوله هستند.`

#### ۷. بخش `/about` و `/privacy` (خلاصهٔ ارتقاها)
- **`/about` و `/fa/about`:** افزودن تصویر معماری `v5-about-architecture.webp`، شفاف‌سازی فرمول `MatchMind Rating`، فلسفهٔ `Zero-Hallucination` و برچسب اطمینان `ttd_confidence`، جداسازی مطلق دو فضای کاربری، و اشارهٔ کوتاه به آمادگی خودمیزبان (`Docker`).
- **`/privacy` و `/fa/privacy`:** به‌روزرسانی دقیق برای توضیح:
  - محدودیت اسکوپ `drive.file` (`CS2 Data`: دموها، `lineups.json`، `strats.json`، `replay.bin.gz`).
  - نگهداری رمزنگاری‌شدهٔ `/vault/gemini` و `/vault/sync` با `AES-256-GCM + AAD`.
  - صف معلق موقت رمزنگاری‌شده (در صورت فعال‌سازی گزینهٔ A همگام‌سازی بی‌کلیک) با حذف خودکار پس از انتقال یا `TTL 7 روز`.
  - عدم فروش/اشتراک داده، صفر ذخیرهٔ کلید در مرورگر و امکان حذف یک‌کلیکی تمام اسرار و حساب.

#### ۸. پرسش‌های متداول جدید (همگام‌سازی کلمه‌به‌کلمه با `FAQPage` JSON-LD)
- `EN` & `FA` (۷ سؤال دقیق):
  1. `Is MatchMind CS2 free?` / `آیا MatchMind CS2 رایگان است؟` (سهمیهٔ روزانه + نامحدود بودن ریپلی ۶۴ تیک، ریتینگ، لاین‌آپ و کارت اشتراک‌گذاری + BYOK)
  2. `How does adaptive 64Hz replay stay fast and small?` / `ریپلی ۶۴ تیک چطور هم دقیق و هم کم‌حجم می‌ماند؟` (`replay.bin.gz` تطبیقی + خواندن با `DecompressionStream`)
  3. `How is MatchMind Rating calculated?` / `ریتینگ شفاف مسابقه چطور محاسبه می‌شود؟` (۵ ستون شفاف با میانگین `1.00` + نمودار `Swing`)
  4. `What can the Agentic AI Coach do inside the app?` / `مربی هوشمند تعاملی چه کارهایی در برنامه انجام می‌دهد؟` (پرش رادار، رسم تاکتیک، ساخت هدف/تمرین فقط با تأیید صریح کاربر)
  5. `Which leagues and Auto-Sync providers are supported?` / `کدام لیگ‌ها و سرویس‌های همگام‌سازی پشتیبانی می‌شوند؟` (`Steam`, `FACEIT`, `ESEA via FACEIT` + آداپتر آمادهٔ آینده برای `Renown`, `Gamers Club`, `Esportal`)
  6. `How are my API keys and Drive files protected?` / `امنیت کلیدهای API و فایل‌های Drive چطور تضمین می‌شود؟` (`drive.file`، `AES-256-GCM + AAD`، صفر راز در مرورگر، تست نفوذ Red-Team)
  7. `Can I host MatchMind CS2 on my own server?` / `آیا می‌توان برنامه را روی سرور شخصی اجرا کرد؟` (بله — معماری سبک با فقط ۴ وابستگی اصلی، `Dockerfile` و `docker-compose.yml` آماده)

---

## ۵. چک‌لیست سئوی فنی و Core Web Vitals پیش از بستن فاز ۹
- `sitemap.xml`: ثبت تمام صفحات جدید (`/cs2-2d-replay`, `/cs2-ai-coach`, `/cs2-aim-mechanics` و معادل‌های `/fa/*`) با تگ‌های `xhtml:link rel="alternate" hreflang` متقابل.
- `robots.txt`: اجازهٔ خزش به همهٔ صفحات عمومی/سئو و بستن مسیرهای خصوصی (`/api/*`, `/dashboard`, `/matches`, `/settings`, `/admin`, `/upload`).
- `Schema.org JSON-LD`: `WebApplication` + `SoftwareApplication` + `FAQPage` (دقیقاً هم‌متن با HTML) + `BreadcrumbList` + `HowTo` روی صفحات آموزشی/تحلیل دمو.
- `Core Web Vitals` هدف: **`LCP < 2.0s`**, **`CLS = 0`**, **`INP < 200ms`**, **حجم بالای تا `<= 140 KB`**, صفر خطای `hreflang`/`canonical` و صفر فارسی در متن انگلیسی.
- **قانون مهم ایزوله‌سازی:** در هیچ صفحهٔ سئو یا لندینگ فردی نباید نام‌های تیم کلاب (`بهاره` / `فرتنگ`) یا عبارت «لابی» در متن فارسی فضای شخصی آورده شود.
