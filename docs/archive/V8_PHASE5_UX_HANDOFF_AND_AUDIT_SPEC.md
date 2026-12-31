> 📦 **سند تاریخی / بایگانی‌شده (Archived — v8.0):** این فایل مشخصات پیاده‌سازی‌شده و تکمیل‌شدهٔ نقشهٔ راه `MatchMind CS2 v8.0` (`۴۷ / ۴۷ ✅ — ۱۰۰٪`) است. آرشیو ردیاب `v8.0` در [`STATUS_V8.md`](./STATUS_V8.md) و وضعیت فعال پروژه در [`/STATUS.md`](../../STATUS.md) قرار دارد.

# مشخصات فنی فاز ۵ (`v8.0`): رابط کاربری توضیحی (`Explainable Visual UX`)، انتقال بدون افت و ممیزی نهایی

> **سند بالادستی:** [`/STATUS.md`](../../STATUS.md) (`فاز ۵` · گام‌های `۵.۱` تا `۵.۳` · اقدامات `5.1.1` تا `5.3.3` — جمع **`۱۱`** اقدام اتمی)  
> **قانون ثبت پیشرفت (`Test-Before-Log`):** هیچ اقدامی در `/STATUS.md` (نه تیک `[x]` و نه ردیف لاگ) **نباید پیش از پیاده‌سازی کامل و عبور واقعی تست‌های همان اقدام** ثبت شود.  
> **پیش‌نیاز:** تکمیل فازهای ۱ تا ۴.  
> **هدف این سند:** قابل‌فهم کردن کامل طرح مربی روی چت و تخته تاکتیک به‌گونه‌ای که کاربر در یک نگاه ببیند **(۱) مشکل واقعی چه بوده**، **(۲) هر فلش/اسموک/زاویه روی نقشه (`① ② ③`) دقیقاً چه دلیلی دارد**، **(۳) آیا این طرح روی صحنهٔ واقعی دمو و موجودی واقعی بنا شده یا نه**، و **(۴) انتقال از چت به تخته بدون افت کیفیت یا گم‌شدن لایهٔ `Before` انجام شود**.

---

## ۱. تشخیص مبنا (ضعف‌های UX تأییدشده)

1. **کارت پیش‌نمایش چت (`public/js/components/coach-actions.js:1808`):** تمام توضیح مربی یک `<p class="coach-proposal-notes">` کوچک زیر نقشه است (اگر `notes` خالی باشد، صفر توضیح دیده می‌شود).
2. **افت شدید کیفیت در انتقال چت → تخته (`coach-actions.js:2005–2046`):** برعکس `matches.js:541–593`، کلیک روی «باز کردن روی تخته» هیچ لایهٔ `actual` واقعی از دمو نمی‌سازد و فقط پیش‌نویس مسطح `v1` را می‌فرستد.
3. **گسست نقشه و توضیح در تخته تاکتیک (`strat-board.js:1947–1965`):** توضیح مربی صرفاً داخل یک `<textarea>` جانبی است؛ هیچ ارتباط تعاملی (هاور/کلیک) بین گام‌های توضیحی و المان‌های روی نقشه وجود ندارد.
4. **پشتیبانی ناقص PNG و نشان‌های توضیحی:** فوتر PNG راهنمای گام‌های شماره‌دار `① ② ③` را نمایش نمی‌دهد.

---

## ۲. جزئیات اجرایی گام ۵.۱ — بازطراحی کارت چت و انتقال بدون افت

### اقدام `5.1.1` — کارت توضیحی ساخت‌یافته در `public/js/components/coach-actions.js`
- **فایل‌های هدف:** `public/js/components/coach-actions.js` (حوالی خطوط `1683–1831`) و استایل‌های مرتبط در `public/css/pages/coach.css`.
- **مشخصات فنی پیاده‌سازی:**
  1. نمایش نشان‌های اعتماد شفاف بالای کارت (کاملاً بدون شلوغی، فقط `1` برچسب وضعیت استناد + `1` برچسب موجودی در صورت نیاز):
     - `demo_snapshot` (بر مبنای صحنهٔ واقعی دمو) / `callout_anchored` (بر مبنای کال‌اوت نقشه) / `schematic` (طرح شماتیک کلی).
     - اگر `inventory_check === 'template_requires_buy'` → هشدار ملایم: «نیازمند خرید نارنجک (برای راندهای بعدی)».
     - اگر `inventory_check === 'unverified'` → یادداشت کوتاه: «موجودی نارنجک این لحظه در دمو ثبت نشده».
  2. نمایش **جعبهٔ سه‌بخشی فشرده** وقتی `coaching_summary` موجود است:
     - **اشتباه دیده‌شده:** `problem_summary`
     - **اصلاح پیشنهادی:** `correction_summary`
     - **نتیجهٔ موردانتظار:** `expected_outcome`
  3. نمایش **لیست شماره‌دار اقدام‌ها (`① ② ③...`)** زیر یا کنار پیش‌نمایش نقشه: نشان شماره، نوع (`Move` / `Smoke` / `Flash` / `Angle`)، زمان (`0s / +3s / +6s`) و **`reason`** واقعی آن المان.
  4. **امنیت:** تمام متن‌ها با `esc()` رندر می‌شوند؛ سازگاری عقب‌رو با کارت‌های قدیمی (که فقط `notes` دارند) حفظ می‌شود.
- **معیار پذیرش (`DoD`):** هیچ کارت تصویری جدیدی بدون توضیح قابل‌خواندن رندر نمی‌شود و تست `RT-10` (ضد-XSS) سبز می‌ماند.

### اقدام `5.1.2` — رندر لایه‌های `v2` و نشان‌های شماره‌دار (`①..⑩`) در `renderStratBoardSvgMarkup`
- **فایل هدف:** `public/js/components/strat-board.js` (تابع `renderStratBoardSvgMarkup` خطوط `901–1116`).
- **مشخصات فنی پیاده‌سازی:**
  1. پشتیبانی کامل از رسم `utility_vector` (خط پرتاب از مبدأ تا محل فرود)، `sightline_cone` (مخروط دید نیمه‌شفاف)، `timing_marker`, `bomb` و نمایش طبقهٔ فعال (`Upper / Lower`) در پیش‌نمایش چت.
  2. افزودن **دایرهٔ کوچک شماره‌دار (`①..⑩`)** برای هر المان دارای `step_order` (`data-sb-step-badge="N"`) با موقعیت هوشمند (روی شروع مسیر یا کنار نماد نارنجک/مخروط) به‌طوری که روی متن‌ها یا مهره‌ها نیفتد.
  3. حفظ تفکیک بصری واضح: **خط‌چین صورتی = موقعیت واقعی (`Before`)** · **خط پر رنگی + شماره = اقدام اصلاحی مربی (`After`)**.
- **معیار پذیرش (`DoD`):** نشان‌های `①..⑩` دقیقاً با لیست توضیحی کارت چت هم‌شماره‌اند و هیچ المان `v2` در پیش‌نمایش چت حذف نمی‌شود.

### اقدام `5.1.3` — اصلاح کامل `openCoachStratDiagramOnBoard` (حفظ `v2` و ادغام `Before`)
- **فایل‌های هدف:** `public/js/components/coach-actions.js` (خطوط `2005–2046`) و `public/js/components/strat-board.js`.
- **مشخصات فنی پیاده‌سازی:**
  1. به‌جای تبدیل دانگریدکننده به `v1`، اگر `action.compiledBoardDoc` (سند `v2` تولیدشده توسط `strat-compiler.js`) موجود است، **مستقیماً پس از اعتبارسنجی امنیتی** (`validateStratImportPayload` + `hasForbiddenStratKey`) به `setPendingStratBoardDraft` سپرده شود تا تمام لایه‌های `actual`, `suggested`, `utility`, `sightlines`, `timing`, `coaching_summary`, `grounding_report`, `level` و `reason`ها سالم منتقل شوند.
  2. حفظ کامل جداسازی `personal` (`CS2 Data/strats.json`) در برابر `club_lobby` (`/api/lobby/strats`).
  3. سازگاری کامل با دکمهٔ «بازگشت به همان لحظه در بازپخش ۲بعدی» (`buildStratReplayReturnUrl`).
- **معیار پذیرش (`DoD`):** با کلیک روی «باز کردن روی تخته و ویرایش» در چت، کاربر دقیقاً همان نقشهٔ `Before/After` با لایه‌های کامل `v2`، طبقهٔ درست (`lower` در Nuke) و تمام `reason`ها را می‌بیند.

---

## ۳. جزئیات اجرایی گام ۵.۲ — پنل توضیحی تعاملی و خروجی PNG در تخته تاکتیک

### اقدام `5.2.1` — افزودن کارت «شرح طرح اصلاحی مربی» و لیست گام‌های `①..⑩` در سایدبار `strat-board.js`
- **فایل‌های هدف:** `public/js/components/strat-board.js` (حوالی خطوط `1946–2015`) و CSS منطقی مرتبط.
- **مشخصات فنی پیاده‌سازی:**
  1. وقتی سند فعال دارای `coaching_summary` یا المان‌های دارای `reason` است، یک کارت برجسته بالای `textarea` یادداشت در سایدبار نمایش داده شود:
     - بخش جمع‌وجور `اشتباه واقعی` / `پیشنهاد اصلاحی` / `نتیجهٔ موردانتظار`.
     - لیست شماره‌دار و کلیک‌پذیر گام‌های `①..⑩` با تمام متن‌های امن‌شده توسط `esc()`.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** در اسناد دارای `coaching_summary` کارت بدون خطا و بدون XSS نمایش داده می‌شود و در اسناد عادی قدیمی ظاهر سایدبار به‌هم نمی‌ریزد؛ **`npm run build`** + **`strat_ux_png_legend_test.mjs`** عبور کنند.

### اقدام `5.2.2` — اتصال هایلایت دوطرفه (لیست سایدبار ↔ SVG تخته تاکتیک)
- **فایل هدف:** `public/js/components/strat-board.js` (هندلرهای هاور/کلیک و `sb-selected-item-bar`).
- **مشخصات فنی پیاده‌سازی:**
  1. هاور یا کلیک روی گام `N` در سایدبار → المان(های) متناظر با `step_order === N` روی SVG هایلایت می‌شوند (`.is-highlighted`).
  2. کلیک روی یک المان روی SVG در حالت `select` → اگر `reason` دارد، در نوار انتخاب‌شده (`sb-selected-item-bar`) دلیلش مستقیم نمایش داده می‌شود و گام متناظر در سایدبار روشن می‌گردد.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** کاربر با ۱ کلیک روی هر گام متوجه می‌شود دقیقاً کدام فلش/اسموک متعلق به آن توضیح است و انتخاب روی بوم گام درست را روشن می‌کند؛ **`npm run build`** + تست دستی/مرورگر یا قراردادی عبور کند.

### اقدام `5.2.3` — نمایش بنر `grounding_report` و حفظ `v2.1` در ذخیره/دانلود JSON
- **فایل هدف:** `public/js/components/strat-board.js` (بنر وضعیت و مسیر `serializeStratV2Json`).
- **مشخصات فنی پیاده‌سازی:**
  1. نمایش خلاصهٔ غیرمزاحم `grounding_report` در بنر تخته (مثلاً: `«۱ نقطه به نزدیک‌ترین مسیر قابل‌حرکت اسنپ شد»` یا لیست هشدارهای مهم موجودی/طبقه).
  2. حفظ کامل `coaching_summary`، `grounding_report`، `step_order` و `reason`ها هنگام ذخیره در `CS2 Data/strats.json` یا دانلود JSON (`serializeStratV2Json`).
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** پس از ذخیره و بارگذاری مجدد JSON هیچ‌یک از فیلدهای `v2.1` گم نمی‌شوند؛ **`npm run build`** + **`strat_drive_crud_test.mjs`** سبز بمانند.

### اقدام `5.2.4` — رسم شماره‌های `①..⑩` و فوتر دوخطی در خروجی PNG (`drawStratStateToCanvas2D`)
- **فایل هدف:** `public/js/components/strat-board.js` (`drawStratStateToCanvas2D` خطوط `1118–1526`).
- **مشخصات فنی پیاده‌سازی:**
  1. رسم نشان‌های `①..⑩` روی بوم Canvas 2D منطبق با موقعیت SVG.
  2. رسم خلاصهٔ ۲خطی `problem_summary` / `correction_summary` در فوتر خروجی PNG با افزایش ایمن ارتفاع فوتر **فقط** وقتی `coaching_summary` وجود دارد (بدون شکستن خروجی‌های قدیمی!).
  3. پشتیبانی از جهت‌دهی صحیح `RTL` (فارسی) و `LTR` (انگلیسی) روی متن Canvas بدون بریدگی.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** خروجی PNG هم شماره روی نقشه دارد و هم توضیح خوانا زیر نقشه؛ **`npm run build`** + **`strat_ux_png_legend_test.mjs`** عبور کنند.

### اقدام `5.2.5` — همگام‌سازی کامل دوزبانه (`fa`/`en`) و `CSS RTL/LTR`
- **فایل‌های هدف:** `public/i18n/i18n.js`، `server/locales/registry.js` و `public/css/pages/coach.css` / استایل تخته تاکتیک.
- **مشخصات فنی پیاده‌سازی:**
  1. افزودن متقارن تمام کلیدهای جدید (`chat.propStratProblem`, `chat.propStratCorrection`, `chat.propStratOutcome`, `chat.propStratGroundedDemo`, `chat.propStratGroundedCallout`, `chat.propStratGroundedSchematic`, `chat.propStratInvUnverified`, `chat.propStratInvBuyNeeded`, `stratBoard.stepsHeading`, `stratBoard.snappedNotice`, ...).
  2. صفر فارسی داخل کلیدهای `en` و صفر اسم کلاب ۵v۵ در کلیدهای عمومی/شخصی.
  3. استفاده از ویژگی‌های منطقی `padding-inline`, `margin-inline`, `text-align: start`.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** عبور بدون خطای **`npm run i18n:check`**.

---

## ۴. جزئیات اجرایی گام ۵.۳ — ممیزی زنده روی دموهای واقعی، تست امنیت، PWA و بایگانی `v8.0`

### اقدام `5.3.1` — ممیزی میدانی زنده روی دموهای واقعی (`Anubis`, `Nuke`, `Mirage/Inferno/Dust2`)
- **ابزار و فیکسچرها:** اجرای `npm run demos:fetch` (در صورت نبود دموهای خام) و افزودن سناریوهای کالیبراسیون تصویری به `demo-extractor/tests/v8_visual_coach_audit_test.mjs`:
  1. **`de_anubis` (`Anubis.prime`):** بررسی یک اشتباه فردی واقعی + یک صحنهٔ تیمی → `0` المان خارج از مپ، `Before` واقعی منطبق با اسنپ‌شات.
  2. **`de_nuke` (`Nuke.prime` — طبقهٔ پایین و بالا):** بررسی صحنهٔ `B Site (lower)` → `level: 'lower'`، `0` نشت از `upper`، رد هر مسیر از وسط سقف بتنی.
  3. **`de_mirage` / `de_inferno` / `de_dust2`:** بررسی مسیرهای `A*` روی فلش‌های حرکتی و وجود `problemSummary`/`correctionSummary`/`reason` در `100%` خروجی‌ها.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** `0` المان خارج از فضای قابل‌بازی، `0` نشت طبقه، `0` تجویز بی‌صدای نارنجک ناموجود، و `100%` تطابق شماره‌های `①..⑩` در خروجی سبز **`node demo-extractor/tests/v8_visual_coach_audit_test.mjs`**.

### اقدام `5.3.2` — عبور کامل گیت‌های کیفیت، امنیت، `i18n` و قوانین Firestore
- **گیت تأیید اجباری (تماماً باید پیش از ثبت `[x]` و بایگانی سبز شوند):**
  - `npm run i18n:check`
  - `npm run build` و `npm run lint`
  - `node demo-extractor/tests/smoke_contract_test.mjs --strict`
  - `node demo-extractor/tests/security_redteam_test.mjs --strict` (`RT-1..RT-10`)
  - `node demo-extractor/tests/v8_scene_grounding_test.mjs`
  - `node demo-extractor/tests/v8_spatial_validator_test.mjs`
  - `node demo-extractor/tests/v8_strat_compiler_test.mjs`
  - `node demo-extractor/tests/v8_visual_coach_audit_test.mjs`
  - `node demo-extractor/tests/coach_prompt_golden_test.mjs`
  - `node demo-extractor/tests/strat_phase5_security_contract_test.mjs`
  - `node demo-extractor/tests/strat_schema_v2_test.mjs`
  - `bun test firestore.rules.test.ts`
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** خروج `0` تمام دستورات بالا؛ در صورت شکست حتی ۱ تست، هیچ بایگانی یا تیک `[x]` انجام نمی‌شود.

### اقدام `5.3.3` — ارتقای `sw.js`، همگام‌سازی مستندات و بایگانی `v8.0`
- **پیش‌نیاز مطلق:** سبزشدن ۱۰۰٪ اقدام `5.3.2`.
- **اقدامات نهایی:**
  1. افزودن هر فایل جدید زیر `/public/js/` به `CORE_ASSETS` و ارتقای `CACHE_NAME` در `/public/sw.js`.
  2. همگام‌سازی `/docs/PROJECT_MAP.md`، `/docs/DOCS_INDEX.md` و `/AGENTS.md`.
  3. انتقال سند بستهٔ `v8.0` به `/docs/archive/STATUS_V8.md` و `docs/archive/V8_PHASE*_SPEC.md` و بازنشانی `/STATUS.md` به خلاصهٔ تمیز آمادهٔ نسخهٔ بعدی.
- **معیار پذیرش (`DoD`) و تست پیش از ثبت:** اجرای نهایی `npm run build` و `smoke_contract_test.mjs --strict` پس از تغییر `sw.js` و بررسی نبود لینک شکسته در مستندات.
