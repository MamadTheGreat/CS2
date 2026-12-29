> 📦 **سند تاریخی / بایگانی‌شده (Archived — v6.0):** این مشخصات فنی مربوط به نسخهٔ تکمیل‌شدهٔ `v6.0` است و صرفاً برای سابقه نگهداری می‌شود؛ کد واقعی روی دیسک و [`/docs/PROJECT_MAP.md`](../PROJECT_MAP.md) معیار فعلی هستند.

# مشخصات فنی فاز ۶ `v6.0` — ممیزی نهایی، آزمون یکپارچه و همگام‌سازی مستندات

> **مرتبط با:** [`/docs/archive/STATUS_V6.md`](./STATUS_V6.md) (مرجع فعال: [`/STATUS.md`](../../STATUS.md)) — فاز ۶ (`۲` گام، `۶` اقدام عملی: `6.1.1` تا `6.2.3`)  
> **هدف:** بستن مطمئن و بدون رگرسیون نقشهٔ راه `v6.0` با اجرای تمام گیت‌های کیفیت، امنیت، دقت آماری و عملکرد، و همگام‌سازی کامل تمام مستندات مرجع مخزن با وضعیت واقعی کد.

---

## ۱. گام ۶.۱ — گیت نهایی کیفیت، امنیت، دقت آماری و PWA

- **`6.1.1`:** اجرای یکپارچه و صفر-خطای تمام آزمون‌های خودکار:
  - `npm run i18n:check` (تطابق ۱۰۰٪ `fa`/`en`، HTML و سرور، صفر فارسی داخل `en`)
  - `npm run build` و `npm run lint` (`eslint firestore.rules`)
  - `node demo-extractor/tests/smoke_contract_test.mjs --strict`
  - `node demo-extractor/tests/security_redteam_test.mjs --strict` (شامل `RT-9` و `RT-10`)
  - `node demo-extractor/tests/v5_schema_contract_test.mjs` (و قرارداد اسکیمای `v6`)
  - `node demo-extractor/tests/calibration_audit_test.mjs`
  - `node demo-extractor/tests/win_prob_calibration_test.mjs`
  - `node demo-extractor/tests/metrics_reconciliation_test.mjs`
  - `node demo-extractor/tests/utility_model_c_test.mjs`
  - `node demo-extractor/tests/coach_prompt_golden_test.mjs`
  - `bun test firestore.rules.test.ts`
- **`6.1.2`:** بازبینی نهایی `CORE_ASSETS` و ارتقای نسخهٔ `CACHE_NAME` در `/public/sw.js` تا تمام فایل‌های JS/JSON جدید `v6.0` در PWA کش شوند، به‌همراه کنترل عدم افزودن فایل خام دمو یا راز در `/public/`.
- **`6.1.3`:** اجرای چک یکپارچهٔ `compile_applet` و `lint_applet` و بررسی چرخهٔ importها (`cycles: 0`).

---

## ۲. گام ۶.۲ — همگام‌سازی کامل مستندات و بایگانی `v6.0`

- **`6.2.1`:** به‌روزرسانی [`/AGENTS.md`](../../AGENTS.md) و [`/README.md`](../../README.md) با آخرین نسخهٔ سرویس‌ورکر، تعداد تست‌ها، گارد امنیتی `route-policy`، مدل ترکیبی یوتیلیتی (`Model C`)، مستر پرامپت واحد مربی و جریان جدید تخته تاکتیک.
- **`6.2.2`:** به‌روزرسانی [`/docs/PROJECT_MAP.md`](../PROJECT_MAP.md)، [`/docs/CODING_CONVENTIONS.md`](../CODING_CONVENTIONS.md)، [`/docs/DOCS_INDEX.md`](../DOCS_INDEX.md) و [`/demo-extractor/Schema for AI/AI_MASTER_PROMPT.md`](../../demo-extractor/Schema%20for%20AI/AI_MASTER_PROMPT.md) تا اسناد استخراج JSON و مستر پرامپت زمان اجرا کاملاً هم‌خوان و بدون اطلاعات کهنه باشند.
- **`6.2.3`:** تهیهٔ کپی منجمد‌شده از نسخهٔ نهایی `v6.0` در `/docs/archive/STATUS_V6.md` و بایگانی کردن اسناد `V6_PHASE*_SPEC.md` در `/docs/archive/` پس از رسیدن پیشرفت کل به `۷۲ / ۷۲ ✅` (با حفظ `/STATUS.md` فعال برای نسل بعدی).
