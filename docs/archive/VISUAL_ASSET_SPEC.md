> **⚠️ سند تاریخی / بایگانی‌شده (Archived — `v2.0`):** این سند مربوط به مراحل طراحی یا اجرای پیشین است و ممکن است با مسیرهای فعلی کد مطابقت کامل نداشته باشد.  
> برای معماری و راهنمای جاری پروژه به [`docs/PROJECT_MAP.md`](../PROJECT_MAP.md) و [`docs/DOCS_INDEX.md`](../DOCS_INDEX.md) مراجعه کنید.

---

# مشخصات کامل دارایی‌های بصری و تصاویر (`VISUAL_ASSET_SPEC.md`)

> **نسخه:** `2.0.0` (سند مکمل نقشهٔ راه بازطراحی در `/STATUS.md`)  
> **هدف:** تعیین دقیق تکلیف تمام تصاویر موجود، و **کارگردانی هنری کامل تمام تصاویر جدید موردنیاز در کل صفحات** — شامل محل دقیق قرارگیری در صفحه، مفهوم، ترکیب‌بندی، نورپردازی و پالت رنگی، نسبت ابعاد، سایز و سقف حجم `.webp`، استراتژی بارگذاری (`LCP`/`lazy`) و متن `alt` سئومحور دوزبانه (`EN`/`FA`).

---

## ۱. زبان بصری و کارگردانی هنری یکپارچه (Global Art Direction)

تمام تصاویر تازهٔ `CS2 Coach` باید حس **یک محصول واحد سطح جهانی (eSports Tactical Telemetry)** داشته باشند — نه ترکیب تصاویر کارتونی یا استوک نامرتبط:

- **پالت رنگی الزامی:**
  - پس‌زمینه و سایه‌های اصلی: `#090d11` (Obsidian) و `#111820` (Deep Tactical Slate)
  - نور تأکید اولیه (Primary Rim / Highlight): `#c8f36b` (Acid Lime — ظریف، کنترل‌شده، حداکثر ۱۵٪ کادر)
  - نور ثانویه (CT / Radar / Showcase): `#38bdf8` (Tactical Cyan)
  - نقاط هشدار / مرگ (T / Death Hotspots): `#ff6269` (Coral Red) و `#f59e0b` (Amber ملایم)
- **سبک بصری:**
  - برای تصاویر توضیحی محصول: رندر تاریک مدرن `UI-inspired / isometric tactical glassmorphism` بدون متن‌های ریز ناخوانا یا غلط املایی.
  - برای بنرهای فضایی و مپ‌ها: عکاسی/رندر سینمایی با کنتراست بالا، نویز بسیار کم، نورپردازی لبه‌ای ملایم و فضای خالی مناسب در سمت متن (`safe zone` برای تیتر).
- **ممنوعیت‌های بصری:**
  - هیچ متن فارسی/انگلیسی هاردکدشده روی تصاویر داخلی ویژگی‌ها (به‌جز کارت‌های اجتماعی `og-cs2-coach-en/fa.webp`).
  - هیچ لوگوی کپی‌رایت‌شدهٔ Valve/FACEIT/Premier به‌صورت خام.
  - هیچ فایل `PNG`/`JPEG` حجیم در لندینگ — همه‌چیز **`.webp`** با کیفیت `78–85`.

---

## ۲. ممیزی دارایی‌های فعلی در `/public/assets/`

| مسیر فعلی | اندازه | تصمیم | دلیل / اقدام |
| :--- | :---: | :---: | :--- |
| `/public/assets/aistudio/web_logo_3d148028.webp` | سبک | **نگه‌داشتن** | لوگوی اصلی `CS2 Coach` در هدر، فوتر، favicon و preload |
| `/public/pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`, `apple-touch-icon.png`, `favicon.ico` | بهینه | **نگه‌داشتن** | آیکون‌های PWA و manifest |
| `/public/assets/maps/mirage.webp` | `54 KB` | **نگه‌داشتن** | کارت و پس‌زمینهٔ Mirage در `/maps` و `/sample` |
| `/public/assets/maps/inferno.webp` | `38 KB` | **نگه‌داشتن** | مپ Inferno |
| `/public/assets/maps/dust2.webp` | `43 KB` | **نگه‌داشتن** | مپ Dust II |
| `/public/assets/maps/nuke.webp` | `37 KB` | **نگه‌داشتن** | مپ Nuke |
| `/public/assets/maps/ancient.webp` | `40 KB` | **نگه‌داشتن** | مپ Ancient |
| `/public/assets/maps/anubis.webp` | `34 KB` | **نگه‌داشتن** | مپ Anubis |
| `/public/assets/maps/overpass.webp` | `44 KB` | **نگه‌داشتن** | مپ Overpass |
| `/public/assets/maps/train.webp` | `26 KB` | **نگه‌داشتن** | مپ Train |
| `/public/assets/maps/cache.webp` | `38 KB` | **نگه‌داشتن (آرشیوی)** | برای بازی‌های قدیمی لابی استفاده شود |
| **`/public/assets/maps/vertigo.webp`** | **موجود نیست!** | **تولید الزامی** | در لیست ۹ مپ فعال (`firestore.rules` و `map_callouts.mjs`) وجود دارد اما فایل تصویری آن غایب است! |
| `/public/assets/entry-bg.webp` | `57 KB` | **جایگزین در لندینگ** | با تصویر سینمایی و تاریک‌تر `hero-analytics-preview.webp` برای Hero جدید جایگزین شود |
| `/public/assets/entry-lobby-banner.webp` | `65 KB` | **بازاستفاده یا ارتقا** | در صفحهٔ `/lobby` استفاده می‌شود؛ در لندینگ با `feature-showcase-5v5.webp` مدرن‌تر جایگزین شود |
| `/public/assets/entry-personal-banner.webp` | `24 KB` | **بازاستفاده** | بنر ظریف هدر داخلی `/dashboard` (یا پس‌زمینهٔ کارت خوش‌آمدگویی) |
| `/public/assets/personal-empty.webp` | `9.1 KB` | **نگه‌داشتن** | حالت خالی (۰ بازی) در `/dashboard` و `/matches` |
| `/public/assets/profile-hero-bg.webp` | `9.7 KB` | **نگه‌داشتن** | پس‌زمینهٔ کارت پروفایل در `/settings` و `/lobby/players/:id` |
| `/public/assets/default-avatar.webp` | `9.0 KB` | **نگه‌داشتن** | آواتار پیش‌فرض بازیکنان بدون تصویر گوگل |
| `/public/assets/aistudio/*.png` (مدال‌های لابی ۵v۵) | متغیر | **نگه‌داشتن فقط در `/lobby/medals`** | نباید در لندینگ یا فضای شخصی بارگذاری شوند؛ با `loading="lazy"` صرفاً در `/lobby/medals` لود شوند |

---

## ۳. جدول مشخصات کامل تصاویر جدید (Visual Production Matrix)

### ۳.۱. تصاویر لندینگ پیج (`/` و `/fa`) و اشتراک‌گذاری اجتماعی (SEO)

| # | مسیر فایل هدف | صفحه و جایگاه دقیق | مفهوم و ترکیب‌بندی | تم رنگی و نورپردازی | نسبت ابعاد / سایز (`2x`) | سقف حجم | استراتژی لود | متن `alt` (`EN` / `FA`) |
| :-: | :--- | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **1** | `/public/assets/seo/hero-analytics-preview.webp` | `/` و `/fa` — **بخش Hero**، ستون مقابل تیتر (`48%` عرض) | ترکیب شیشه‌ای سه‌بعدی با زاویهٔ ملایم از داشبورد تاکتیکی CS2: رادار ۲بعدی تمیز یک مپ رقابتی، نقاط نورانی Kill/Death، و کارت‌های گرافیکی انتزاعی نوار راند و مقایسهٔ رنک (بدون متن ریز ناخوانا). لبهٔ پایین و کناری به `#090d11` محو شود. | `#090d11` پایه، خطوط شبکه `#1c2a35`، نقاط برجسته `#c8f36b` و `#38bdf8` با ذرات بسیار کم `#ff6269` | `16:10` · `1280×800` | `<= 110 KB` | `loading="eager"` `fetchpriority="high"` + `<link rel="preload">` | `EN`: `CS2 Coach tactical analytics interface showing 2D radar heatmap and rank benchmark charts` · `FA`: `نمای تاکتیکی CS2 Coach شامل رادار ۲بعدی نقاط داغ و نمودارهای مقایسه با رنک` |
| **2** | `/public/assets/seo/feature-demo-bento.webp` | `/` و `/fa` — **بخش ۱ (Bento Grid)**، داخل کارت بزرگ `2/3` عرض + هدر صفحهٔ `/cs2-demo-analyzer` | نمایش بصری تبدیل فایل `.dem.bz2` به گراف ساختاریافته: یک بلوک مرکزی رمزگشایی داده که به خطوط اکونومی (`Buy/Eco`)، اسلحه و تایم‌لاین راندها متصل می‌شود. فضای تاریک آرام بدون شلوغی. | `#111820` پس‌زمینه، درخشش لیمویی `#c8f36b` روی هستهٔ تجزیه، خطوط آبی `#38bdf8` و کهربایی `#f59e0b` | `16:9` · `1200×675` | `<= 85 KB` | `loading="lazy"` `decoding="async"` | `EN`: `CS2 .dem and .dem.bz2 replay parsing pipeline showing round economy and CT/T split telemetry` · `FA`: `فرآیند استخراج فایل دمو CS2 و تبدیل آن به آمار راندها، اکونومی و تفکیک CT/T` |
| **3** | `/public/assets/seo/feature-radar-preview.webp` | `/` و `/fa` — **بخش ۲ (رادار ۲بعدی)**، ستون تصویر (`55%` عرض) + Hero صفحهٔ `/cs2-radar-heatmap` | نمای تخت تاکتیکی `top-down` یک نقشهٔ رقابتی مدرن با خطوط کانتور تمیز، نقاط حرارتی Kill (`#c8f36b`)، خوشه‌های مرگ (`#ff6269`)، نشانگر پلنت بمب (`#f59e0b`) و دایرهٔ اسکن رادار ظریف. | `#0b1218` بوم، ساختار مپ `#233342`، هاله‌های گرمایی ملایم `#c8f36b` / `#ff6269` / `#38bdf8` | `4:3` · `1120×840` | `<= 95 KB` | `loading="lazy"` `decoding="async"` | `EN`: `Interactive CS2 2D radar heatmap highlighting kill zones, death hotspots, and bomb plants` · `FA`: `رادار ۲بعدی تعاملی CS2 با نمایش نقاط داغ کیل، مرگ و پلنت بمب روی مپ` |
| **4** | `/public/assets/seo/feature-benchmark-coach.webp` | `/` و `/fa` — **بخش ۳ (معیار هم‌رنک و AI)**، ستون تصویر (`45%` عرض) + Hero صفحهٔ `/cs2-rank-benchmarks` | تجسم گرافیکی صعود رنک: نوارهای مقایسه‌ای لایه‌به‌لایهٔ ۷ سطحی (`Tier 1..7`) با نمودار راداری/عنکبوتی انتزاعی نقش (`Entry/AWPer/Support`) و نشانگر هوش مصنوعی تمیز بدون ربات کلیشه‌ای. | `#0f1720` سطح، ستون‌های هدف `#293a49`، خط پیشرفت `#c8f36b` و هالهٔ `#38bdf8` | `4:3` · `1040×780` | `<= 80 KB` | `loading="lazy"` `decoding="async"` | `EN`: `Role-adjusted CS2 Premier and FACEIT rank benchmark comparison charts and coaching progress` · `FA`: `نمودار مقایسهٔ شاخص‌های بازیکن با معیار هم‌رنک در Premier و FACEIT بر اساس نقش` |
| **5** | `/public/assets/seo/feature-showcase-5v5.webp` | `/` و `/fa` — **بخش ۴ (ویترین ۵v۵)**، سمت انتها درون کارت افقی Showcase | صحنهٔ گرافیکی آرام رقابت ۵v۵ تاکتیکی: دو سمت آبی و کهربایی (`5v5`) با چیدمان کارت‌های مپ‌وتو (`Map Draft`) و کاپ/مدال فلزی تاریک روی زمین شیشه‌ای بدون نام تیم خاص. | `#0d151d` پایه، کنتراست ملایم `#38bdf8` (CT) در برابر `#f59e0b` (T) با رگهٔ باریک `#c8f36b` | `16:9` · `1120×630` | `<= 85 KB` | `loading="lazy"` `decoding="async"` | `EN`: `CS2 Coach 5v5 community showcase featuring map veto draft cards and match standings` · `FA`: `ویترین رقابت ۵v۵ دوستانه با نمایش کارت‌های درفت مپ و جدول نتایج` |
| **6** | `/public/assets/seo/og-cs2-coach-en.webp` | تگ `og:image` / `twitter:image` برای `/` و `/cs2-*` (در HTML دیده نمی‌شود، برای شبکه‌های اجتماعی) | کارت اشتراک‌گذاری حرفه‌ای: پس‌زمینهٔ تاریک تاکتیکی + تصویر برش‌خوردهٔ رادار در سمت راست + لوگوی `CS2 Coach` و تیتر تمیز انگلیسی `Free CS2 Demo Analyzer & AI Coach` + نوار پایینی `2D Radar · Rank Benchmarks · Google Drive`. | `#090d11` پس‌زمینه، تیتر `#edf2f5`، تأکید `#c8f36b`، خط افقی `#38bdf8` | `1.91:1` · `1200×630` | `<= 95 KB` | فقط متا تگ شبکهٔ اجتماعی | *(ندارد — OpenGraph meta)* |
| **7** | `/public/assets/seo/og-cs2-coach-fa.webp` | تگ `og:image` / `twitter:image` برای `/fa` و `/fa/cs2-*` | همان ترکیب کارت انگلیسی با چیدمان **`RTL`**، فونت خوانای `Vazirmatn` و تیتر کوتاه فارسی `CS2 Coach — تحلیل دمو و مربی هوشمند CS2`. | همان پالت دقیق کارت انگلیسی | `1.91:1` · `1200×630` | `<= 95 KB` | فقط متا تگ شبکهٔ اجتماعی | *(ندارد — OpenGraph meta)* |

### ۳.۲. دارایی‌های فضای کاری داخلی و مپ‌ها

| # | مسیر فایل هدف | صفحه و جایگاه دقیق | مفهوم و ترکیب‌بندی | تم رنگی | نسبت ابعاد / سایز | سقف حجم | استراتژی لود | متن `alt` (`EN` / `FA`) |
| :-: | :--- | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **8** | `/public/assets/maps/vertigo.webp` | `/maps`، `/matches` و کارت مپ‌های محبوب `/settings` | نمای معماری دراماتیک آسمان‌خراش نیمه‌ساخته در ارتفاع بالا (`CS2 Vertigo` vibes بدون لوگوی رسمی)، نور غروب سرد با تیرآهن‌ها و رمپ بتن. هماهنگ با سایر `public/assets/maps/*.webp`. | خاکستری فولادی `#16202a` با آسمان سرد `#25374a` و جزئیات کهربایی ضعیف `#d89038` | `16:9` · `960×540` | `<= 45 KB` | `loading="lazy"` | `EN`: `Vertigo competitive CS2 map tactical view` · `FA`: `نمای تاکتیکی مپ رقابتی Vertigo در CS2` |
| **9** | `/public/assets/seo/upload-dropzone-art.webp` | `/upload` — داخل ناحیهٔ Drag & Drop در حالت خالی (اختیاری/ظریف) | آیکون سه‌بعدی مینیمال شیشه‌ای یک فایل دمو `.dem` معلق بالای مدار راداری ظریف با فلش آپلود لیمویی نرم. بدون شلوغی و با شفافیت ملایم (`opacity: 0.9`). | پس‌زمینهٔ `#111820` ادغام‌شده، لبه‌های `#c8f36b` و `#38bdf8` | `1:1` · `512×512` | `<= 35 KB` | `loading="lazy"` | `EN`: `Upload CS2 .dem or .dem.bz2 replay file` · `FA`: `آپلود فایل دموی CS2 با فرمت .dem یا .dem.bz2` |

### ۳.۳. تصاویر تزئینی با CSS/SVG بومی (بدون نیاز به فایل تصویری)
برای حداکثر سرعت و صفر دانلود اضافی، این موارد با **CSS/SVG سبک درون‌خطی** ساخته می‌شوند:
- **پس‌زمینهٔ گرید تاکتیکی (`radial-gradient` + `linear-gradient` ظریف)** در Hero و کارت‌های بخش `#data-privacy`.
- **آیکون‌های رابط کاربری** (آپلود، رادار، درایو، قفل، کلید BYOK، مپ، زبان، مدال‌های ساده و تب‌های موبایل) با SVG `stroke="currentColor"` (`width <= 24px`).
- **تمام رادارهای زنده** با ماژول موجود `CS2RadarMap` (`viewBox="0 0 1024 1024"`).

---

## ۴. چک‌لیست عملکرد و دسترس‌پذیری تصاویر
1. **تمام `<img>`ها** باید ویژگی‌های `width`، `height` و `alt` (غیرخالی برای محتوایی، `alt=""` برای تزئینی) داشته باشند تا `CLS = 0` بماند.
2. **صرفاً ۱ تصویر در کل لندینگ (`hero-analytics-preview.webp`)** دارای `loading="eager" fetchpriority="high"` و `<link rel="preload" as="image">` باشد؛ همهٔ تصاویر پایین‌تر باید `loading="lazy" decoding="async"` باشند.
3. **هیچ تصویر لابی ۵v۵ یا مدال PNG** نباید روی صفحات عمومی `/`, `/fa`, `/sample` یا `/dashboard` درخواست شبکه ایجاد کند.
4. **مجموع حجم تمام تصاویر قابل مشاهده در اولین لود دسکتاپ لندینگ:** حداکثر **`<= 130 KB`** (Hero + لوگو).
