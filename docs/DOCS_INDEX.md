# فهرست و راهنمای مرجع مستندات `MatchMind CS2` (`DOCS_INDEX.md`)

> **هدف این سند:** یک نقطهٔ شروع واحد برای اینکه هر توسعه‌دهنده یا همکار جدید دقیقاً بداند هر فایل `.md` در این پروژه چیست، هنوز معتبر است یا بایگانی شده، چه زمانی باید سراغش برود و سندهای جدید را کجا قرار دهد.

---

## ۱. قانون سریع استفاده از مستندات

1. **برای آشنایی اولیه با کل پروژه و اجرای سریع:** از [`/README.md`](../README.md) شروع کنید.
2. **برای درک جریان داده‌ها و پیدا کردن سریع فایل هر قابلیت:** به [`/docs/PROJECT_MAP.md`](./PROJECT_MAP.md) مراجعه کنید.
3. **پیش از افزودن هر صفحه، مسیر API یا قابلیت کلاب جدید:** [`/docs/CODING_CONVENTIONS.md`](./CODING_CONVENTIONS.md) را مطالعه کنید.
4. **برای پیگیری نقشهٔ راه و ادامهٔ کار:** به [`/STATUS.md`](../STATUS.md) مراجعه کنید (نسخه‌های منجمد‌شدهٔ [`v7.0`](./archive/STATUS_V7.md)، [`v6.0`](./archive/STATUS_V6.md)، [`v5.0`](./archive/STATUS_V5.md) و [`v4.0`](./archive/STATUS_V4.md) بایگانی شده‌اند).
5. **برای مشخصات فنی و آرشیو توسعهٔ `v5.0`، `v6.0` و `v7.0`:** مستندات فنی پس از اتمام کامل به `docs/archive/` منتقل شده‌اند (`V5_*_SPEC.md`، `V6_PHASE*_SPEC.md` و `V7_PHASE*_SPEC.md`).
6. **برای عملیات اجرایی (استقرار خودمیزبان روی VPS، OAuth عمومی یا افزودن زبان جدید):** فقط به پوشهٔ `docs/guides/` بروید.
7. **برای کار روی استخراج دمو (`.dem` / `.bz2`) و قرارداد JSON خروجی:** به مستندات کنار کد در `demo-extractor/` مراجعه کنید.
8. **برای اسناد قدیمی داخل `docs/archive/`:** این فایل‌ها **فقط سابقهٔ تاریخی** (`v2.0`، `v4.0`، `v5.0`، `v6.0` و `v7.0`) هستند؛ هرگز مسیر فایل‌ها یا طراحی نهایی را صرفاً بر اساس آن‌ها پیاده‌سازی نکنید و همیشه کد واقعی روی دیسک را معیار قرار دهید.

---

## ۲. جدول جامع تمام مستندات مخزن

| مسیر فایل | وضعیت | توضیح کوتاه | مخاطب هدف | چه زمانی و چطور استفاده شود؟ |
| :--- | :---: | :--- | :--- | :--- |
| [`/AGENTS.md`](../AGENTS.md) | 🟢 **مرجع** | راهنمای شروع سریع و مسترپرامپت هوش مصنوعی (ترتیب مطالعه، خطوط قرمز `v7.0` و گیت تست) | ابزارهای هوش مصنوعی / توسعه‌دهنده | ابتدای هر چت یا ابزار AI جدید به‌عنوان مرجع اصلی خوانده شود |
| [`/README.md`](../README.md) | 🟢 **فعال** | معرفی دوزبانهٔ پروژه، معماری، دو فضای ایزوله، دستورات اجرا/Verify و لینک‌های اصلی | همه | اولین فایل برای اجرای محلی پروژه و یافتن لینک‌های مرجع |
| [`/STATUS.md`](../STATUS.md) | 🟢 **فعال** | ردیاب فعال وضعیت پروژه (بسته‌شدن `v7.0` و زیرسند **`v7.1` (`۱۱ / ۱۱ ✅`)**) — آرشیو `v7.0` در `STATUS_V7.md` و `v7.1` در `V7_1_SPATIAL_NAV_GRID_SPEC.md` | توسعه‌دهنده / هوش مصنوعی / مدیر فنی | مرجع زندهٔ وضعیت مبنا و پیگیری نقشهٔ راه فعال |
| [`/docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md`](./archive/V7_1_SPATIAL_NAV_GRID_SPEC.md) | 📦 **بایگانی (`v7.1`)** | زیرسند تکمیل‌شدهٔ درک فضایی (`Nav-Grid + A*` — **`۱۱ / ۱۱ ✅`** برای هر ۹ مپ CS2، `55,618 B` و `nav_all_maps_test.mjs`) | فقط برای سابقه | مرور جزئیات کالیبراسیون، پورتال‌ها و ممیزی زندهٔ هر ۹ مپ در `v7.1` |
| [`/docs/AUDIT_NUKE_ANUBIS.md`](./AUDIT_NUKE_ANUBIS.md) | 🟢 **مرجع (`v7.0`)** | ممیزی میدانی کامل خروجی دموهای واقعی **`Nuke`** (`۲–۱۳`) و **`Anubis`** (`۶–۱۳`) — Golden Set مرجع کالیبراسیون | توسعه‌دهنده پایپ‌لاین / QA | مبنای عینی بررسی خطاهای `Model C v2`، `expire_as_detonate`، کال‌آوت و احکام `v7.0` |
| [`/docs/DOCS_INDEX.md`](./DOCS_INDEX.md) | 🟢 **مرجع** | همین فایل — فهرست کامل تمام مستندات مخزن و قوانین نگهداری آن‌ها | همه | هر زمان دنبال سند درستی هستید یا می‌خواهید سند جدیدی اضافه کنید |
| [`/docs/PROJECT_MAP.md`](./PROJECT_MAP.md) | 🟢 **مرجع** | نقشهٔ کامل اهداف، جریان داده، درخت واقعی پوشه‌ها (`v7.0`) و جدول «هر قابلیت در کدام فایل است؟» | توسعه‌دهنده جدید | مرجع اصلی درک معماری و پیدا کردن فوری فایل هر قابلیت |
| [`/docs/CODING_CONVENTIONS.md`](./CODING_CONVENTIONS.md) | 🟢 **مرجع** | استانداردهای کدنویسی، الگوی Barrel، CSS/RTL، `i18n`، امنیت (`route-policy`/`input-guard`/`vault/*`) و ۳ دستورالعمل توسعه | تمام توسعه‌دهندگان | پیش از افزودن هر صفحه، API جدید یا قابلیت کلاب ۵v۵ مطالعه شود |
| [`/docs/archive/STATUS_V7.md`](./archive/STATUS_V7.md) | 📦 **بایگانی (`v7.0`)** | کپی بایگانی‌شده از نقشهٔ راه تکمیل‌شدهٔ **`v7.0` (`۴۲ / ۴۲ ✅ — ۱۰۰٪`)** — فایل اصلی `/STATUS.md` برای ادامهٔ کار فعال است | فقط برای سابقه | مرور جزئیات فازهای بسته شدهٔ `v7.0` |
| [`/docs/archive/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md`](./archive/V7_PHASE1_SPATIAL_AND_SNAPSHOTS_SPEC.md) | 📦 **بایگانی (`v7.0`)** | مشخصات فاز ۱ `v7.0` — پوشش مکانی ۹ مپ (`171` زون)، `occlusion_walls` (`94` دیوار)، اسنپ‌شات مرگ/پرتاب و علت ریشهٔ راند | فقط برای سابقه | مرور طراحی پایهٔ مکانی، اسنپ‌شات و `classifyRoundOutcomeReason` در `v7.0` |
| [`/docs/archive/V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md`](./archive/V7_PHASE2_UTILITY_AND_MOMENTS_SPEC.md) | 📦 **بایگانی (`v7.0`)** | مشخصات فاز ۲ `v7.0` — راستی‌آزمایی `tactical_denial`، `Model C v2.0.0` و سهمیه‌بندی `critical_moments` | فقط برای سابقه | مرور کالیبراسیون یوتیلیتی و سهمیه‌بندی صحنه‌های کلیدی |
| [`/docs/archive/V7_PHASE3_VERDICT_ENGINE_SPEC.md`](./archive/V7_PHASE3_VERDICT_ENGINE_SPEC.md) | 📦 **بایگانی (`v7.0`)** | مشخصات فاز ۳ `v7.0` — موتور یکپارچهٔ احکام (`verdict_engine.mjs` + `mistakes.js`، فردی/تیمی، کارهای درست و `v5/v6`) | فقط برای سابقه | مرور قوانین ۲۲گانهٔ اشتباهات/کارهای درست و بازمحاسبهٔ `v5/v6` |
| [`/docs/archive/V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md`](./archive/V7_PHASE4_AI_REPLAY_AND_CACHE_SPEC.md) | 📦 **بایگانی (`v7.0`)** | مشخصات فاز ۴ `v7.0` — هم‌ترازی مربی هوشمند (`v7.0.0`)، مکث رادار و ابطال کش قدیمی Drive | فقط برای سابقه | مرور اتصال `verified_verdicts`، رادار `good_play` و `INSIGHTS_ANALYZER_VERSION` |
| [`/docs/archive/V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md`](./archive/V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md) | 📦 **بایگانی (`v7.0`)** | مشخصات فاز ۵ `v7.0` — UI فیلتر اطمینان، بنر `v5/v6`، رفع باگ `matches-audit.js`، `i18n` و کالیبراسیون زندهٔ `Anubis`/`Nuke` | فقط برای سابقه | مرور چک‌لیست بستن نهایی نقشهٔ راه `v7.0` و تست `v7_verdict_calibration_test.mjs` |
| [`/docs/archive/STATUS_V6.md`](./archive/STATUS_V6.md) | 📦 **بایگانی (`v6.0`)** | کپی بایگانی‌شده از نقشهٔ راه تکمیل‌شدهٔ **`v6.0` (`۷۲ / ۷۲ ✅`)** — فایل اصلی `/STATUS.md` برای ادامهٔ کار فعال است | فقط برای سابقه | مرور جزئیات فازهای بسته شدهٔ `v6.0` |
| [`/docs/archive/V6_PHASE1_SECURITY_SPEC.md`](./archive/V6_PHASE1_SECURITY_SPEC.md) | 📦 **بایگانی (`v6.0`)** | مشخصات فاز ۱ `v6.0` — گارد سیاست‌محور `route-policy`، اعتبارسنجی ورودی، حذف داده و تست‌های `RT-9`/`RT-10` | فقط برای سابقه | مرور طراحی امنیتی یکپارچه و پوشش route-policy در `v6.0` |
| [`/docs/archive/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md`](./archive/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md) | 📦 **بایگانی (`v6.0`)** | مشخصات فاز ۲ `v6.0` — ممیزی ۵بخشی کل آمارها، بازطراحی `win_prob_table.mjs` و تست‌های `Reconciliation` | فقط برای سابقه | مرور فرمول‌های آماری، کالیبراسیون احتمال برد و آزمون تطبیق |
| [`/docs/archive/V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md`](./archive/V6_PHASE3_TACTICAL_INTELLIGENCE_SPEC.md) | 📦 **بایگانی (`v6.0`)** | مشخصات فاز ۳ `v6.0` — دانش فضایی ۹ مپ، پنجرهٔ رفتاری `5–8s`، مدل ترکیبی `Model C` یوتیلیتی و `critical_moments` | فقط برای سابقه | مرور معماری هندسهٔ تاکتیکی، Model C و لحظات حساس |
| [`/docs/archive/V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md`](./archive/V6_PHASE4_AI_MASTER_PROMPT_AND_REPLAY_SPEC.md) | 📦 **بایگانی (`v6.0`)** | مشخصات فاز ۴ `v6.0` — `CoachSceneContext`، مستر پرامپت واحد مربی، مکث خودکار بازپخش و اکشن‌های تصویری | فقط برای سابقه | مرور یکپارچه‌سازی مربی هوشمند و مکث خودکار بازپخش |
| [`/docs/archive/V6_PHASE5_STRAT_BOARD_SPEC.md`](./archive/V6_PHASE5_STRAT_BOARD_SPEC.md) | 📦 **بایگانی (`v6.0`)** | مشخصات فاز ۵ `v6.0` — اسکیمای `v2` تخته تاکتیک، `Before/After`، `Auto-Seeding`، جریان فردی و تعمیم به کلاب ۵v۵ | فقط برای سابقه | مرور جزئیات تخته تاکتیک `v2` در فضای فردی و کلاب |
| [`/docs/archive/V6_PHASE6_AUDIT_AND_DOCS_SPEC.md`](./archive/V6_PHASE6_AUDIT_AND_DOCS_SPEC.md) | 📦 **بایگانی (`v6.0`)** | مشخصات فاز ۶ `v6.0` — گیت نهایی کیفیت/امنیت/PWA و همگام‌سازی کامل مستندات + بایگانی `v6.0` | فقط برای سابقه | مرور چک‌لیست بستن نهایی نقشهٔ راه `v6.0` |
| [`/docs/archive/STATUS_V5.md`](./archive/STATUS_V5.md) | 📦 **بایگانی (`v5.0`)** | کپی بایگانی‌شده از نقشهٔ راه تکمیل‌شدهٔ `v5.0` (`۵۹ / ۵۹ ✅`) — فایل اصلی `/STATUS.md` همچنان برای مرحلهٔ بعدی فعال است | فقط برای سابقه | مرور جزئیات فازهای بسته شدهٔ `v5.0` |
| [`/docs/archive/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md`](./archive/V5_ANALYTICS_REPLAY_AND_INFRA_SPEC.md) | 📦 **بایگانی (`v5.0`)** | مشخصات فنی فازهای ۱ تا ۴ (کالیبراسیون `TTD`، `MatchMind Rating` + `Swing`، ریپلی تطبیقی `64Hz` و `replay.bin.gz`، خودمیزبانی `Docker/Redis/lbzip2`) | فقط برای سابقه | مرجع تاریخی فرمول‌های `v5.0`، کدک `MMR1` و زیرساخت صف |
| [`/docs/archive/V5_AI_SYNC_AND_SOCIAL_SPEC.md`](./archive/V5_AI_SYNC_AND_SOCIAL_SPEC.md) | 📦 **بایگانی (`v5.0`)** | مشخصات فنی فازهای ۵ تا ۷ (مربی عاملی Allowlistشده، همگام‌سازی بی‌کلیک گزینهٔ A/B، `ProviderAdapter` لیگ‌ها، کارت JPEG، اسکاوتینگ و Observability) | فقط برای سابقه | مرجع تاریخی ابزارهای مربی، رجیستری لیگ‌ها و اشتراک‌گذاری |
| [`/docs/archive/V5_SECURITY_REDTEAM_SPEC.md`](./archive/V5_SECURITY_REDTEAM_SPEC.md) | 📦 **بایگانی (`v5.0`)** | مشخصات فاز ۸ (ماتریس ۶گانهٔ حمله `Red-Team` و اسکریپت تست نفوذ خودکار `RT-1..RT-8`) | فقط برای سابقه | پیش از انتشار عمومی و هنگام تغییر قوانین امنیت/SSRF/CSP |
| [`/docs/archive/V5_LANDING_SEO_AND_ASSETS_SPEC.md`](./archive/V5_LANDING_SEO_AND_ASSETS_SPEC.md) | 📦 **بایگانی (`v5.0`)** | مشخصات فاز ۹ (جایگاه، سایز، سقف حجم ۹ تصویر `v5-*.webp` + متن سئومحور FA/EN لندینگ، `/about`، `/privacy` و ۶ صفحهٔ سئو) | فقط برای سابقه | مرجع تاریخی دارایی‌های بصری، بودجه CWV و متون سئو |
| [`/docs/guides/SELF_HOSTING_GUIDE.md`](./guides/SELF_HOSTING_GUIDE.md) | 🟢 **فعال** | راهنمای گام‌به‌گام استقرار خودمیزبان روی VPS (`5` تا `100,000` کاربر)، HTTPS خودکار، بکاپ، مانیتورینگ و آپدیت | مدیر سرور / DevOps | هنگام راه‌اندازی سرور شخصی با Docker، Caddy، `lbzip2` و صف اختیاری Redis |
| [`/docs/guides/OAUTH_PRODUCTION_GUIDE.md`](./guides/OAUTH_PRODUCTION_GUIDE.md) | 🟢 **فعال** | چک‌لیست خروج Google OAuth از حالت `Testing` به `In Production` | مدیر محصول / DevOps | هنگام انتشار عمومی، ثبت دامنه، صفحهٔ رضایت گوگل و سیاست حریم خصوصی |
| [`/docs/guides/I18N_CONTRIBUTING.md`](./guides/I18N_CONTRIBUTING.md) | 🟢 **فعال** | راهنمای گام‌به‌گام افزودن یا ویرایش کلیدهای ترجمه و زبان جدید | توسعه‌دهنده فرانت‌اند / مترجم | هر زمان کلید متنی جدید اضافه می‌کنید یا زبان جدیدی می‌سازید (همراه `npm run i18n:check`) |
| [`/demo-extractor/README.md`](../demo-extractor/README.md) | 🔵 **فنی پایپ‌لاین** | نحوهٔ اجرای استخراجگر محلی پایتون و توضیح فایل‌های خروجی | توسعه‌دهنده پایپ‌لاین / کاربر فنی | هنگام اجرای دستی `extractor.py` یا بررسی قرارداد خروجی `overview` / `deep` |
| [`/demo-extractor/Schema for AI/AI_MASTER_PROMPT.md`](../demo-extractor/Schema%20for%20AI/AI_MASTER_PROMPT.md) | 🔵 **فنی پایپ‌لاین** | قواعد دقیق استفاده از JSONهای `overview` و `deep` در تحلیل AI | توسعه‌دهنده AI / مربی هوشمند | هنگام تغییر پرامپت‌های مربی هوشمند، کنترل ضدتوهم یا خواندن اسکیما |
| [`/demo-extractor/tests/ACCURACY_CHECKLIST_AND_BASELINE.md`](../demo-extractor/tests/ACCURACY_CHECKLIST_AND_BASELINE.md) | 🔵 **فنی پایپ‌لاین** | چک‌لیست تست دقت `CHK-01` تا `CHK-07` و عکس لحظه‌ای خط مبنای قبلی | توسعه‌دهنده QA / پایپ‌لاین | بخش ۱ معیار فعال تست است؛ بخش ۳ صرفاً سابقهٔ خط مبنای پیش از فاز ۱ `v4.0` است |
| [`/docs/archive/STATUS_V4.md`](./archive/STATUS_V4.md) | 📦 **بایگانی (`v4.0`)** | آرشیو کامل نقشهٔ راه تکمیل‌شدهٔ `v4.0` (`۵۶ / ۵۶ ✅`) و لاگ اجرای آن | فقط برای سابقه | برای مرور جزئیات فنی پیاده‌سازی‌های تکمیل‌شدهٔ `v4.0` |
| [`/docs/archive/V4_ANALYTICS_AND_REPLAY_SPEC.md`](./archive/V4_ANALYTICS_AND_REPLAY_SPEC.md) | 📦 **بایگانی (`v4.0`)** | مشخصات فنی فازهای ۱ تا ۳ نسخهٔ `v4.0` (پیاده‌سازی‌شده) | فقط برای سابقه | برای مقایسهٔ فرمول‌های قبلی `v4.0` با بهبودهای بعدی |
| [`/docs/archive/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md`](./archive/V4_LINEUPS_SYNC_AND_SOCIAL_SPEC.md) | 📦 **بایگانی (`v4.0`)** | مشخصات فنی فازهای ۴ تا ۶ نسخهٔ `v4.0` (پیاده‌سازی‌شده) | فقط برای سابقه | برای مقایسهٔ معماری قبلی Sync/بن/لاین‌آپ با `v5.0` |
| [`/docs/archive/BACKEND_MODULE_MAP.md`](./archive/BACKEND_MODULE_MAP.md) | 📦 **بایگانی (`v2.0`)** | طرح اولیهٔ ماژولارسازی `server.js` در نسخهٔ `v2.0` | فقط برای سابقه | اگر می‌خواهید بدانید `server.js` قبلاً چطور تفکیک شده است (کد فعلی را مرجع بگیرید) |
| [`/docs/archive/DESIGN_SYSTEM_AND_LAYOUT.md`](./archive/DESIGN_SYSTEM_AND_LAYOUT.md) | 📦 **بایگانی (`v2.0`)** | طرح سیستم طراحی، چیدمان صفحات و توکن‌های اولیه (`v2.0`) | فقط برای سابقه | برای بررسی چرایی تصمیمات اولیهٔ طراحی و کامپوننت‌ها |
| [`/docs/archive/LANDING_COPY_AND_SEO.md`](./archive/LANDING_COPY_AND_SEO.md) | 📦 **بایگانی (`v2.0`)** | متن اولیهٔ لندینگ پیج، کلیدواژه‌ها و استراتژی سئوی دوزبانه | فقط برای سابقه | برای سابقهٔ لندینگ قبلی (نسخهٔ جدید در `docs/archive/V5_LANDING_SEO_AND_ASSETS_SPEC.md`) |
| [`/docs/archive/VISUAL_ASSET_SPEC.md`](./archive/VISUAL_ASSET_SPEC.md) | 📦 **بایگانی (`v2.0`)** | ممیزی و مشخصات تصاویر تولیدشده در نسخهٔ `v2.0` | فقط برای سابقه | فقط برای تاریخچهٔ دارایی‌های بصری قبلی |
| [`/docs/archive/DRIVE_MIGRATION_PLAN.md`](./archive/DRIVE_MIGRATION_PLAN.md) | 📦 **بایگانی (`v2.0`)** | طرح مهاجرت و نگهداری آرشیو دمو در Google Drive (`CS2 Data`) | فقط برای سابقه | برای مرور فلسفهٔ اولیهٔ طراحی پوشهٔ `CS2 Data` و ذخیرهٔ توکن در RAM |
| [`/docs/archive/ARCHITECTURE_PUBLIC.md`](./archive/ARCHITECTURE_PUBLIC.md) | 📦 **بایگانی (`v1.0`)** | مشخصات اولیهٔ معماری نسخهٔ عمومی و ماتریس نقش‌ها (ارجاع‌دهنده به `Index.html` قدیمی) | فقط برای سابقه | مرور تاریخچهٔ جداسازی فضای شخصی و کلاب ۵v۵ (معیار فعال: `docs/PROJECT_MAP.md`) |
| [`/docs/archive/USER_PROFILE_AND_RANK_CONTRACT.md`](./archive/USER_PROFILE_AND_RANK_CONTRACT.md) | 📦 **بایگانی (`v1.0`)** | قرارداد اولیهٔ پروفایل عمومی `PublicUserProfile` و جداول معیار رنک (`Premier` / `FACEIT`) | فقط برای سابقه | مرور طراحی اولیهٔ اسناد کاربر و بازه‌های رنک (معیار فعال: `firebase-blueprint.json` و کد) |
| [`/docs/archive/security_spec.md`](./archive/security_spec.md) | 📦 **بایگانی (`Phase 0`)** | مشخصات اولیهٔ قوانین امنیت Firestore و ماتریس `Dirty Dozen` | فقط برای سابقه | مرور تاریخچهٔ قوانین امنیت (معیار فعال: `/firestore.rules` و `firestore.rules.test.ts`) |

---

## ۳. قانون افزودن یا بایگانی‌کردن مستند جدید

- **راهنمای عملیاتی جدید (مثلاً استقرار، مانیتورینگ یا امنیت):** داخل `docs/guides/` ساخته شود.
- **مستند مرجع کل پروژه (معماری، قراردادها، نقشه):** در ریشهٔ `docs/` قرار گیرد.
- **مستند مرتبط با استخراج دمو و اسکیما:** کنار کد خودش در `demo-extractor/` بماند.
- **سند تاریخی یا برنامهٔ تمام‌شده:** به `docs/archive/` منتقل شود و بنر ۲خطی «سند تاریخی / بایگانی‌شده» در ابتدای آن قرار بگیرد.
- **در هر چهار حالت:** یک ردیف جدید به جدول بخش ۲ همین فایل (`docs/DOCS_INDEX.md`) اضافه کنید تا هیچ سندی بی‌نام‌ونشان در مخزن رها نشود.
