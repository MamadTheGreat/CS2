# `AGENTS.md` — راهنمای شروع سریع هوش مصنوعی در پروژهٔ `MatchMind CS2`

این فایل نقطهٔ ورود واحد برای هر دستیار هوش مصنوعی (در هر ابزار یا چت جدید) است. **پیش از ایجاد، ویرایش یا حذف هر فایلی، این دستورالعمل را دقیقاً دنبال کنید.**

---

## ۱. معرفی پروژه و معماری دو‌فضایی

**MatchMind CS2** یک پلتفرم دوزبانه (`fa` راست‌به‌چپ / `en` چپ‌به‌راست) تحلیل دموهای Counter-Strike 2 (`.dem` / `.dem.bz2`) و مربی‌گری هوشمند است که از **دو فضای کاملاً ایزوله** تشکیل می‌شود:

1. **تحلیل فردی (`solo_pro` / `public_user` / `fb_*`):** ورود با Google Sign-In ← نشست `HttpOnly` ← تنظیمات، اهداف، تمرین‌ها، صف معلق `pending_imports` و صندوق‌های رمزنگاری‌شده در **Cloud Firestore** (`/users/{uid}`، `goals`، `matches`، `todos`، `pending_imports`، `vault/gemini`، `vault/sync`) + آرشیو JSON دموها، `replay.bin.gz`، `lineups.json` و `strats.json` (`strat.schema.v2`) در پوشهٔ شخصی **`CS2 Data`** روی **Google Drive** خود کاربر (`drive.file`، **توکن صرفاً در RAM**) همراه تخته تاکتیک هوشمند، بافت مشترک مربی (`CoachSceneContext`) و بازپخش ۲بعدی با مکث خودکار روی `critical_moments`.
2. **کلاب دوستانهٔ ۵v۵ (`community_member` / ادمین):** تیم‌ساز بهاره/فرتنگ، درفت وزنی، وتوی BO3/BO5، تختهٔ تاکتیک کلاب (`v2` با ۵ نقش تاکتیکی و الگوهای تاریخچهٔ کلاب)، تاریخچه مسابقات و مدال‌ها (با نرمال‌سازی `Empirical Bayes` و کارت اشتراک‌گذاری JPEG) با ذخیره در **Google Sheets / Drive** ادمین (`sheets-store` و لینک دعوت `CS2L-`).

- **وضعیت فعلی پروژه:** نقشه‌های راه **`v4.0`** (`docs/archive/STATUS_V4.md` — `۵۶ / ۵۶ ✅`)، **`v5.0`** (`docs/archive/STATUS_V5.md` — `۵۹ / ۵۹ ✅`)، **`v6.0`** (`docs/archive/STATUS_V6.md` — `۷۲ / ۷۲ ✅`)، **`v7.0`** (`docs/archive/STATUS_V7.md` — `۴۲ / ۴۲ ✅`)، زیرسند **`v7.1`** (`docs/archive/V7_1_SPATIAL_NAV_GRID_SPEC.md` — `۱۱ / ۱۱ ✅`)، **`v8.0`** (`docs/archive/STATUS_V8.md` — `۴۷ / ۴۷ ✅`)، زیرسند **`v8.1`** (`docs/archive/V8_1_INCIDENT_SCENE_INTEGRITY_SPEC.md` — `۱۶ / ۱۶ ✅`) و زیرسند **`v8.2`** (`docs/archive/V8_2_FROZEN_SCENE_AND_DELTA_PATCH_SPEC.md` — `۲۱ / ۲۱ ✅`) تکمیل و بایگانی شده‌اند؛ فایل `/STATUS.md` برای مرحلهٔ بعدی فعال نگه داشته شده و سرویس‌ورکر فعال **`cs2-lobby-pwa-v216`** است (`cycles: 0`، `missing_imports: 0`، `256/256` تست قراردادی، `43/43` ممیزی نفوذ `Red-Team`، `9/9` `v8_2_e2e_nuke_r6_test`، `10/10` `delta_patch_validator_test`، `7/7` `v8_1_incident_scene_integrity_test`، `23/23` `tactical_nav_test`، `11/11` `nav_all_maps_test` روی ۹ مپ `55,618 B` و `14/14` تست Firestore Rules با `257 expect()`).

---

## ۲. ترتیب اجباری مطالعهٔ مستندات (پیش از کدنویسی)

کل پروژه را بدون هدف اسکن نکنید؛ دقیقاً به این ترتیب سراغ مستندات مرجع بروید:

1. **`/docs/PROJECT_MAP.md`** ← برای فهمیدن جریان داده‌ها، درخت واقعی پوشه‌ها و پیدا کردن فوری فایل هر قابلیت (جدول بخش ۴).
2. **`/docs/CODING_CONVENTIONS.md`** ← پیش از نوشتن هر خط کد، برای رعایت ساختار ماژول، الگوی Barrel، قواعد CSS/RTL، رنگ‌بندی کلاب، `i18n` و ۳ دستورالعمل گام‌به‌گام (صفحهٔ جدید، API جدید، قابلیت کلاب).
3. **`/docs/DOCS_INDEX.md`** ← اگر نیاز به سند تخصصی‌تر داشتید (شامل اسناد بایگانی‌شدهٔ `archive/V6_PHASE*.md` و `archive/V7_PHASE*.md`، مرجع Golden Set در `AUDIT_NUKE_ANUBIS.md`، راهنماهای `OAUTH_PRODUCTION_GUIDE.md`، `I18N_CONTRIBUTING.md` یا مستندات `demo-extractor/`).
4. **`/STATUS.md`** ← ردیاب رسمی توسعه (بسته‌های تکمیل‌شدهٔ `v8.0` در `docs/archive/STATUS_V8.md`، `v7.0` در `docs/archive/STATUS_V7.md` و `v6.0` در `docs/archive/STATUS_V6.md` محفوظ است و `/STATUS.md` برای ادامهٔ کار فعال است).

> ⚠️ **هشدار:** فایل‌های داخل **`/docs/archive/`** صرفاً سابقهٔ تاریخی نسخه‌های بایگانی‌شده (`v2.0`، `v4.0`، `v5.0`، `v6.0`، `v7.0`، `v8.0`، `v8.1`، `v8.2`) هستند. **هرگز** مسیر فایل‌ها یا معماری فعلی را صرفاً از روی آن‌ها پیاده‌سازی نکنید؛ همیشه کد واقعی روی دیسک و `docs/PROJECT_MAP.md` را معیار قرار دهید.

---

## ۳. خطوط قرمز غیرقابل‌مذاکره (Red Lines)

1. **جداسازی کامل `public_user` (`fb_*`) از کلاب ۵v۵ و گارد سیاست‌محور `route-policy`:**
   - تمام مسیرهای حساس (`lobby`, `personal`, `vault`, `sync`, `ai.routes.js`) باید از `definePolicyRoute` در `server/middleware/route-policy.js` (`public_read` / `solo_owner` / `club_member` / `club_admin`) و اعتبارسنجی `server/middleware/input-guard.js` عبور کنند؛ هیچ کاربر عمومی نباید اجازهٔ نوشتن روی کلاب ۵v۵ داشته باشد (`allowPublicUser: false` در مسیرهای `/api/lobby/*`).
   - در مربی هوشمند `solo_pro` (`server/services/ai-context/chat-context.js` و مستر پرامپت واحد `server/services/ai-context/coach-master-prompt.js`)، مرزبندی `<<UNTRUSTED_DATA>>` و ایزوله‌سازی `CoachSceneContext` / `critical_moments` / `Strat Board` باید تضمین کند هیچ نام، داده یا کپی مربوط به تیم‌های بهاره/فرتنگ، درفت یا مدال‌های کلاب به کاربران عمومی نشت نمی‌کند.
2. **صفر راز در مرورگر (`Zero Secrets`):**
   - هیچ API Key سرور (`STEAM_WEB_API_KEY`, `FACEIT_API_KEY`)، کلید شخصی Gemini (`BYOK`)، کد `steamAuthCode` یا توکن Google Drive را در `localStorage` یا `sessionStorage` ذخیره نکنید.
   - توکن Google Drive فقط در حافظهٔ RAM نگهداری می‌شود (`public/js/core/drive/drive-auth.js`).
   - کلید BYOK (`server/services/byok.js` → `/vault/gemini`) و کد همگام‌سازی استیم (`server/services/sync-vault.js` → `/vault/sync`) فقط سمت سرور با `AES-256-GCM + AAD` مقید به `uid` رمزنگاری می‌شوند و در خطاها/لاگ‌ها باید از `redactApiKeySecrets` / `redactSecrets` عبور کنند.
3. **الگوی Barrel Re-export، صداقت آماری (`null`-Safe) و صفر چرخه (`cycles: 0`):**
   - سرویس‌های `demo-insights.js`، `sheets-store.js`، `ai-context.js`، `demo-pipeline.js` و `public/js/core/drive.js` پوسته‌های نازک `re-export` هستند؛ importهای بیرونی و نام exportها را نشکنید.
   - زیرماژول‌های داخلی هرگز نباید فایل Barrel والد را import کنند.
   - متریک‌های فاقد نمونهٔ کافی یا دموهای قدیمی صریحاً `null` می‌مانند (هرگز با `0` پر نشوند)؛ `TTD` بدون `spotted_by` همراه `ttd_confidence` ارائه می‌شود، یوتیلیتی بدون شواهد کافی در **مدل ترکیبی `Model C v2`** (`demo-extractor/utility_effectiveness.mjs` — `model_c_2.0.0`) به شکل `neutral_insufficient` با `score: null` برمی‌گردد، موتور احکام مشترک `demo-extractor/verdict_engine.mjs` (`7.0.0`) برای دموهای قدیمی `v5/v6` فقط بازمحاسبهٔ حداقلی همراه `recommend_reupload` انجام می‌دهد (`INSIGHTS_ANALYZER_VERSION = '7.0.0'`) و احتمال برد `win_prob_table.mjs` (`v6.0`) باید قیدهای `0..100` و `CT+T=100` را حفظ کند.
   - فایل‌های `/public/radar-map.js` (IIFE کلاسیک با پخش تطبیقی `64Hz`، کدک `MMR1`، `Ghost Path`، نشانگرهای `good_play`، سوئیچ خودکار طبقهٔ `upper/lower` و مکث خودکار اختیاری روی `critical_moments`/احکام)، `/public/i18n/i18n.js` و `/demo-extractor/node_pipeline.mjs` را **بدون درخواست صریح تفکیک نکنید**.
4. **امنیت دمو، مربی عاملی، تخته تاکتیک `v2`، ضد-SSRF و Firestore:**
   - فایل‌های دمو (دستی یا Auto-Sync استیم/FACEIT/ESEA) باید از whitelist دامنه، Magic Header، ضدبمب BZ2/GZ (`server/services/demo-security.js`) و صف `Memory/Redis` (`server/services/queue-adapter.js`) عبور کنند؛ ابزارهای مربی هوشمند عاملی از `server/services/ai-tools/registry.js`، `ownership-guard.js`، `scene-grounding.js`، `delta-patch-validator.js` (۴ قفل غیرقابل‌تغییر صحنه)، `direct-scene-coach.js` (`1.0.0` همراه `1x Self-Correction` و `tServer`)، `callout-catalog.js`، `spatial-validator.js` و `strat-compiler.js` (`1.5.0` — حداکثر ۴ گام در حالت مربی تصویری، تأیید کاربر پیش از نوشتن، و مرزبندی مختصات `[0..1024]` در تخته تاکتیک `v2.1`) کنترل می‌شوند.
   - الگوی Master Deny در `/firestore.rules`، ادمین‌محور بودن `/system/membership` و `/system/quota`، قفل `/vault/sync` و سقف TTL `۷` روزهٔ `/pending_imports` بدون ذخیرهٔ Refresh Token گوگل درایو باید حفظ شوند.
   - در HTML رشته‌ای همیشه مقادیر کاربر/API را با `esc()` امن کنید و از `window.alert` / `window.confirm` / `window.open` استفاده نکنید.
5. **دوزبانه‌سازی، سئو و تم بصری:**
   - هیچ متن کاربرپسندی را hardcode نکنید؛ کلیدها را هم‌زمان در `fa` و `en` داخل `/public/i18n/i18n.js` (کلاینت) و `/server/locales/registry.js` (سرور) اضافه کنید؛ در صفحات عمومی هرگز فارسی داخل `en` یا واژهٔ «لابی»/اسامی کلاب در فضای شخصی نیاورید.
   - در CSS از ویژگی‌های منطقی `RTL/LTR` استفاده کنید؛ رنگ‌بندی ثابت تیم‌ها (بهاره `#B4F71E`، فرتنگ `#E52131`) و تم Obsidian & Champagne Gold (`#F3CE74`) فقط متعلق به `/public/css/pages/lobby.css` است.
6. **PWA و تست‌های سورس‌خوان:**
   - پس از افزودن هر فایل جدید به `/public/js/`، مسیر آن را به `CORE_ASSETS` در `/public/sw.js` اضافه کنید و **`CACHE_NAME`** را یک نسخه ارتقا دهید.
   - تست‌های `smoke_contract_test.mjs` و `security_redteam_test.mjs` متن خام ماژول‌ها را بررسی می‌کنند؛ هنگام تغییر ساختار آن‌ها، مسیر خواندن تست را همگام کنید.

---

## ۴. فایل‌های دمو خام برای تست (Raw Fixtures)

- دموهای خام پردازش‌نشده (`.dem` / `.dem.bz2`) در ریلیز عمومی گیت‌هاب نگهداری می‌شوند:
  **`https://github.com/MamadTheGreat/CS2/releases/tag/Test-Demo-Fixture`**
- مسیر محلی آن‌ها **`/demo-extractor/tests/fixtures/raw/`** است (در `.gitignore` نادیده گرفته می‌شود تا مخزن سنگین نشود).
- برای دریافت خودکار همهٔ دموهای خام (شامل هر مپ جدیدی که کاربر به همین Release اضافه کند):
  ```bash
  npm run demos:fetch                                  # دانلود فقط فایل‌های جدید یا ناقص
  node scripts/fetch-test-demos.mjs --only=Dust2       # دانلود یک مپ خاص
  node scripts/fetch-test-demos.mjs --dry-run          # فقط لیست فایل‌های موجود روی Release
  ```
- خروجی‌های سبک JSON مرجع برای تست‌های خودکار سریع در **`/demo-extractor/tests/fixtures/`** نگهداری می‌شوند (`inferno_regulation_reference.parsed.json`، `mirage_ot_reference.parsed.json` و `v4_mechanics_replay_reference.parsed.json`).
- هر زمان کاربر روی استخراجگر/رادار تغییر خواست و تست واقعی دمو لازم بود، ابتدا `npm run demos:fetch` را اجرا کنید، سپس پایپ‌لاین را روی فایل‌های `raw/` تست بگیرید. هیچ فایل دمو خامی را داخل `/public/` قرار ندهید.


---

## ۵. گیت تأیید اجباری پس از هر تغییر کد

پیش از اعلام اتمام هر تسک کدی، تمام این دستورات باید بدون خطا عبور کنند:

```bash
npm run i18n:check                                          # تطابق دوزبانه fa/en، HTML و سرور (3608 / 244؛ 541 HTML refs)
npm run build                                               # بررسی سینتکس تمام فایل‌های JS (151 فایل)
npm run lint                                                # سینتکس + eslint firestore.rules
node demo-extractor/tests/smoke_contract_test.mjs --strict  # تست قراردادی کامل (256 بررسی، شامل رگرسیون [183]..[187])
node demo-extractor/tests/security_redteam_test.mjs --strict # ممیزی نفوذ خودکار Red-Team (43/43، RT-1..RT-10)
node demo-extractor/tests/v8_2_e2e_nuke_r6_test.mjs         # تست واقعی E2E روی slim deep + replay.bin.gz + Anubis/Mirage (9 تست)
node demo-extractor/tests/delta_patch_validator_test.mjs    # تست قرارداد deltaPatch و ۴ قفل غیرقابل‌تغییر v8.2 (10 تست)
node demo-extractor/tests/v8_2_adaptive_window_test.mjs     # تست پنجرهٔ زمانی تطبیقی v8.2 (8 تست)
node demo-extractor/tests/v8_2_replay_gate_test.mjs         # تست گارد هیدراتاسیون replay.bin.gz (5 تست)
node demo-extractor/tests/v8_2_kill_mapping_test.mjs        # تست نگاشت واقعی قاتل/قربانی/تریدر (5 تست)
node demo-extractor/tests/v8_2_utility_filter_test.mjs      # تست فیلتر زمانی/مکانی/طبقه‌ای یوتیلیتی (6 تست)
node demo-extractor/tests/v8_2_delta_compiler_test.mjs      # تست کامپایلر applyDeltaPatchToFrozenScene v1.5.0 (7 تست)
node demo-extractor/tests/v8_2_no_blind_fallback_test.mjs   # تست حذف جهت‌یابی کور مرکز نقشه v1.1.0 (5 تست)
node demo-extractor/tests/v8_2_direct_scene_coach_test.mjs  # تست تحلیل مستقیم AI v1.0.0 روی صحنهٔ فریز‌شده (7 تست)
node demo-extractor/tests/v8_2_mistake_strat_wiring_test.mjs # تست اتصال [data-mistake-strat] به سرور (7 تست)
node demo-extractor/tests/v8_2_coach_ask_alignment_test.mjs # تست هم‌ترازی [data-mistake-ask] و چت مربی (5 تست)
node demo-extractor/tests/v8_2_svg_renderer_identity_test.mjs # تست نام واقعی، نشان نقش و FOV در رندرر SVG (4 تست)
node demo-extractor/tests/v8_2_steps_real_names_test.mjs    # تست نام واقعی مراحل اجرا و راهنمای ۴ قفل (5 تست)
node demo-extractor/tests/v8_1_incident_scene_integrity_test.mjs # تست یکپارچگی صحنهٔ حادثه Nuke R6/Anubis/Mirage (7 تست)
node demo-extractor/tests/v8_1_incident_frame_test.mjs      # تست پل سبک incidentFrame و گارد ورودی v8.1 (7 تست)
node demo-extractor/tests/v8_scene_grounding_test.mjs       # تست پایه‌گذاری صحنه و مختصات [0..1024] v8.2 (13 تست)
node demo-extractor/tests/v8_spatial_validator_test.mjs     # تست اعتبارسنج فضایی Nav-Grid + A* + موجودی واقعی v8.2 (13 تست)
node demo-extractor/tests/v8_strat_compiler_test.mjs        # تست کامپایلر معنایی تخته تاکتیک v1.5.0 (13 تست)
node demo-extractor/tests/v8_handoff_wiring_test.mjs        # تست سیم‌کشی انتقال incidentFrame و تخته تاکتیک (4 تست)
node demo-extractor/tests/strat_fullscreen_test.mjs         # تست حالت تمام‌صفحه، HUD غیرمتداخل RTL/LTR و آیکون‌ها (6 تست)
node demo-extractor/tests/strat_compare_mode_test.mjs       # تست حالت مقایسه Before/After تخته تاکتیک (4 تست)
node demo-extractor/tests/strat_ux_png_legend_test.mjs      # تست هم‌ترازی Canvas 2D / PNG و هویت واقعی v8.2 (5 تست)
node demo-extractor/tests/coach_strat_before_after_test.mjs # تست قرارداد Before/After و ضد-override کلاینت (8 تست)
node demo-extractor/tests/coach_master_prompt_test.mjs      # تست مستر پرامپت واحد مربی v8.2.0 (11 تست)
node demo-extractor/tests/coach_prompt_golden_test.mjs      # آزمون طلایی مستر پرامپت مربی v8.2.0 (11 تست)
node demo-extractor/tests/strat_phase5_security_contract_test.mjs # قرارداد و امنیت تخته تاکتیک v2.1 (7 تست)
node demo-extractor/tests/strat_schema_v2_test.mjs          # قرارداد اسکیما و سه‌بخشی/پاورقی v2.1 (7 تست)
node demo-extractor/tests/v8_visual_coach_audit_test.mjs    # ممیزی میدانی زنده v8.0 روی دموهای raw/ (9 تست، نیازمند demos:fetch)
node demo-extractor/tests/tactical_nav_test.mjs             # تست گراف پیاده‌روی Nav-Grid + A* هر ۹ مپ CS2 (23 تست)
node demo-extractor/tests/nav_all_maps_test.mjs             # تست یکپارچهٔ ۹ فایل nav_grids/*.json و ۴۵ ادعای مسیر (11 تست)
node demo-extractor/tests/v7_verdict_calibration_test.mjs   # کالیبراسیون زندهٔ Anubis و Nuke v7.0 (11 تست)
node demo-extractor/tests/v5_schema_contract_test.mjs       # قرارداد اسکیمای v4/v5/v6/v7 (13 تست)
node demo-extractor/tests/calibration_audit_test.mjs        # ممیزی کالیبراسیون TTD و Golden Set (BASELINE_RECORDED)
node demo-extractor/tests/win_prob_calibration_test.mjs     # کالیبراسیون احتمال برد v6.0 (8 تست)
node demo-extractor/tests/metrics_reconciliation_test.mjs   # تطبیق متقابل آمارهای داشبورد/جزئیات/رادار (7 تست)
node demo-extractor/tests/utility_model_c_test.mjs          # تست مدل ترکیبی یوتیلیتی Model C v2 (22 تست)
node demo-extractor/tests/critical_moments_test.mjs         # قرارداد سهمیه‌بندی و تنوع critical_moments (12 تست)
bun test firestore.rules.test.ts                            # تست قوانین امنیت Firestore (14 تست، 257 expect())
```

---

## ۶. قرارداد گزارش‌دهی کوتاه به کاربر

- خلاصهٔ تغییر، فایل‌های دست‌خورده و نتیجهٔ تست‌ها را کوتاه و شفاف به فارسی گزارش دهید.
- اگر یک تصمیم یا تغییر معماری جدیدی رخ داد، سند مرتبط در `/docs/` را نیز همگام کنید.
