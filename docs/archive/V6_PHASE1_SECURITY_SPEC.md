> 📦 **سند تاریخی / بایگانی‌شده (Archived — v6.0):** این مشخصات فنی مربوط به نسخهٔ تکمیل‌شدهٔ `v6.0` است و صرفاً برای سابقه نگهداری می‌شود؛ کد واقعی روی دیسک و [`/docs/PROJECT_MAP.md`](../PROJECT_MAP.md) معیار فعلی هستند.

# مشخصات فنی فاز ۱ `v6.0` — معماری امنیتی یکپارچه (`Security-by-Default`)

> **مرتبط با:** [`/docs/archive/STATUS_V6.md`](./STATUS_V6.md) (مرجع فعال: [`/STATUS.md`](../../STATUS.md)) — فاز ۱ (`۳` گام، `۹` اقدام عملی: `1.1.1` تا `1.3.3`)  
> **هدف:** تبدیل امنیت از مجموعهٔ بررسی‌های دستی و پراکنده به یک **چارچوب پیش‌فرض و شکست‌ناپذیر** که نه‌تنها تمام `10` فایل مسیر سرور فعلی را یکدست پوشش دهد، بلکه با افزودن هر قابلیت یا route جدید در آینده نیز بدون آسیب‌پذیری کار کند.

---

## ۱. دامنهٔ واقعی روی دیسک

- مسیرهای سرور: `/server/routes/{ai,auth,demo,lobby,pages,personal,public,quota-byok,sync,vault}.routes.js`
- میان‌افزارها: `/server/middleware/{auth,rate-limit,security-headers}.js`
- سرویس‌های امنیتی کلیدی: `/server/services/demo-security.js`، `/server/services/byok.js`، `/server/services/sync-vault.js`، `/server/services/ai-tools/ownership-guard.js`
- قوانین داده و تست‌ها: `/firestore.rules`، `/firebase-blueprint.json`، `/firestore.rules.test.ts`، `/demo-extractor/tests/security_redteam_test.mjs`

---

## ۲. گام ۱.۱ — گارد مرکزی سیاست‌محور روی مسیرهای سرور

### ماتریس سیاست دسترسی واحد (`ROUTE_ACCESS_POLICIES`)
| سطح سیاست | احراز هویت | اجازهٔ `public_user` | مالکیت منبع | Rate-Limit پیش‌فرض | نمونهٔ مسیر |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`public_read`** | خیر | بله | — | عمومی (`public`) | صفحات SSR، سلامت عمومی، دادهٔ نمونه |
| **`solo_owner`** | بله (`HttpOnly` / Verified Token) | بله | `uid === ownerUid` | کاربری (`user`) | `/api/personal/*`، `/api/vault/*`، `/api/sync/*` |
| **`club_member`** | بله (عضو تأییدشده کلاب) | **خیر (`allowPublicUser: false`)** | عضویت فعال | کاربری (`user`) | خواندن/رأی/تعامل کلاب ۵v۵ |
| **`club_admin`** | بله (ادمین تأییدشده) | **خیر** | `admin` | سخت‌گیرانه (`admin`) | نوشتن کلاب ۵v۵، لینک دعوت `CS2L-`، سلامت سیستم |

### جزئیات اقدامات
- **`1.1.1`:** ساخت `server/middleware/route-policy.js` که هر handler را داخل `definePolicyRoute(app, method, path, policy, handler)` ثبت می‌کند و در نبود فیلد `policy` معتبر (سطح دسترسی، `allowPublicUser`، سقف بدنه و `rateLimitProfile`) در لحظهٔ boot سرور خطا پرتاب می‌کند.
- **`1.1.2`:** مهاجرت مسیرهای نوشتاری حساس در `lobby.routes.js`، `personal.routes.js`، `vault.routes.js`، `sync.routes.js` و `ai.routes.js` به رجیستری سیاست‌محور بدون تغییر قرارداد پاسخ‌ها.
- **`1.1.3`:** ثبت ممیزی فهرست تمام routeهای Express در یک تابع خالص (`listRegisteredRoutes`) جهت استفاده در تست خودکار (رد کردن خودکار هر route ثبت‌شده خارج از سیاست).

---

## ۳. گام ۱.۲ — اعتبارسنجی یکپارچه، پاک‌سازی خطا و چرخهٔ کامل حذف داده

- **`1.2.1`:** ساخت کتابخانهٔ کوچک و صفر-وابستگی `server/middleware/input-guard.js` برای اعتبارسنجی قطعی `body`/`query`/`params` (رد فیلدهای ناشناس، رد `__proto__`/`constructor`/`prototype`، محدودیت طول/نوع/دامنه، و نرمال‌سازی `matchId`/`roundNumber`).
- **`1.2.2`:** یکپارچه‌سازی `redactSecrets` و ساختار خطای استاندارد (شامل `code`، `message_key` دوزبانه و بدون stack trace یا کلید/توکن خام) در تمام پاسخ‌های خطای سرور و هندلر مرکزی خطاها.
- **`1.2.3`:** طراحی و تست قرارداد **پاک‌سازی کامل چرخهٔ حیات داده (Deletion Hygiene)** هنگام حذف یک مسابقه یا درخواست حذف حساب: حذف اسناد زیر `/users/{uid}` (`matches`, `goals`, `todos`, `pending_imports`, `vault/*`) و پاک کردن هرگونه ردپای موقت در کش/صف سرور، با شفافیت در مورد فایل‌هایی که داخل Google Drive شخصی کاربر باقی می‌مانند.

---

## ۴. گام ۱.۳ — تبدیل قوانین امنیتی به گیت خودکار مقاوم در برابر توسعهٔ آینده

- **`1.3.1`:** افزودن تست‌های `RT-9` (پوشش ۱۰۰٪ routeها در `route-policy` و عدم وجود مسیر نوشتاری کلاب با `allowPublicUser: true`) و `RT-10` (بررسی استفاده از `esc()` در الگوهای رشته‌ای HTML فرانت‌اند و نبود `innerHTML` خام روی دادهٔ کاربر/API) به `security_redteam_test.mjs`.
- **`1.3.2`:** تکمیل بررسی‌های `firestore.rules.test.ts` برای سناریوهای پاک‌سازی داده، سقف اندازهٔ payload، و فیلدهای جدید فازهای ۳ تا ۵ (مثل `critical_moments` و `strats` در صورت ذخیرهٔ متادیتا).
- **`1.3.3`:** ثبت چک‌لیست کوتاه `Secure Route Checklist` (۵ خطی) درون `/docs/CODING_CONVENTIONS.md` و افزودن گام `security_redteam_test.mjs --strict` به گیت اجباری `AGENTS.md` (در صورت همگام‌سازی نهایی).

---

## ۵. معیار پذیرش فاز ۱
1. ۱۰۰٪ مسیرهای Express (به جز `express.static` و ریدایرکت‌های ثابت) دارای سیاست صریح در `route-policy` باشند.
2. `security_redteam_test.mjs --strict` با `0` یافتهٔ `Critical/High/Medium/Low` عبور کند.
3. `firestore.rules.test.ts` بدون شکست عبور کند و هیچ راز/توکن جدیدی وارد مرورگر نشود.
