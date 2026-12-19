# راهنمای کامل تنظیم و خروج OAuth به حالت عمومی (`In Production`) برای **`CS2 Coach`**

> **هدف این سند:** آماده‌سازی کامل پروژهٔ Google Cloud **`cs2-coach-4d3e0`** (شماره پروژه: `863838597350`) برای خروج از حالت **`Testing`** (محدود به Test Users) به حالت **`In Production`** تا هر کاربر غریبه در دنیا بتواند بدون نیاز به افزودن دستی ایمیل، با اکانت گوگل خود وارد شود و پوشهٔ شخصی `CS2 Data` را با اسکوپ محدود `drive.file` متصل کند.

---

## ۱. خلاصهٔ پیکربندی فعلی پروژه

| مورد | مقدار / وضعیت فعلی |
| :--- | :--- |
| **Google Cloud / Firebase Project ID** | `cs2-coach-4d3e0` (`Project Number: 863838597350`) |
| **Firebase Auth Domain** | `cs2-coach-4d3e0.firebaseapp.com` |
| **OAuth Web Client ID** | `863838597350-ll1hei8457v4l4ta0qt5u12rhtfu3ha5.apps.googleusercontent.com` *(یا `GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID` در محیط سرور)* |
| **اسکوپ‌های درخواستی کلاینت** | `openid`, `email`, `profile`, `https://www.googleapis.com/auth/drive.file` |
| **صفحهٔ اصلی برنامه (Home Page)** | آدرس عمومی منتشرشده (در پیش‌نمایش فعلی: `https://ais-pre-p3bqnlwxc26ugzo2hlvion-563193881307.us-east1.run.app/`) |
| **مسیر سیاست حریم خصوصی (Privacy Policy)** | `<PUBLIC_ORIGIN>/privacy` (دوزبانه `fa` + `en`، بدون دیوار لاگین، کد `200 OK`) |
| **مسیر معرفی برنامه (About)** | `<PUBLIC_ORIGIN>/about` |

> ⚠️ **نکتهٔ امنیتی همیشگی:** هرگز `Client Secret` گوگل، کلید سرویس‌اکانت یا کلید Gemini را در کد مرورگر یا فایل `firebase-applet-config.json` قرار ندهید. این برنامه کل جریان ورود و Drive را با توکن کلاینت در **RAM مرورگر** (بدون ذخیره در `localStorage`) و تأیید `Firebase ID Token` روی سرور انجام می‌دهد.

---

## ۲. چک‌لیست تنظیم دامنه‌ها و مبدأهای مجاز (`Authorized Origins & Domains`)

### الف) در **Google Auth Platform → Clients** (کلاینت Web OAuth فعلی)
کلاینت مربوط به `863838597350-ll1hei8457v4l4ta0qt5u12rhtfu3ha5.apps.googleusercontent.com` را باز کنید و موارد زیر را بررسی نمایید:

1. **Authorized JavaScript origins** (برای پنجرهٔ پاپ‌آپ Google Identity Services و GIS silent token):
   - `http://localhost:3000` *(برای توسعه و تست محلی)*
   - `https://ais-dev-p3bqnlwxc26ugzo2hlvion-563193881307.us-east1.run.app` *(محیط Dev فعلی)*
   - `https://ais-pre-p3bqnlwxc26ugzo2hlvion-563193881307.us-east1.run.app` *(لینک Shared / Preview فعلی)*
   - `https://cs2-coach-4d3e0.firebaseapp.com`
   - دامنهٔ نهایی اختصاصی شما (مثلاً `https://cs2coach.example.com`) پس از اتصال دامنه.
2. **Authorized redirect URIs**:
   - `https://cs2-coach-4d3e0.firebaseapp.com/__/auth/handler`
   - *(نکته: برنامه از جریان ریدایرکت سمت سرور برای Drive OAuth استفاده نمی‌کند؛ پس نیازی به افزودن مسیر callback سرور Express نیست.)*

### ب) در **Firebase Console → Authentication → Settings → Authorized domains**
مطمئن شوید تمام دامنه‌هایی که کاربر سایت را روی آن باز می‌کند در لیست مجاز Firebase Auth حضور دارند:
- `localhost`
- `cs2-coach-4d3e0.firebaseapp.com`
- `ais-dev-p3bqnlwxc26ugzo2hlvion-563193881307.us-east1.run.app`
- `ais-pre-p3bqnlwxc26ugzo2hlvion-563193881307.us-east1.run.app`
- دامنهٔ سفارشی اصلی هنگام استقرار نهایی.

---

## ۳. تنظیم صفحهٔ رضایت OAuth (`Branding & Audience`)

در **Google Cloud Console → Google Auth Platform → Branding**:

1. **App name:** `CS2 Coach` *(باید دقیقاً با عنوان داخل `/privacy` و `/about` و هدر سایت هم‌خوان باشد)*.
2. **User support email:** ایمیل پشتیبانی فعال شما (مانند `hesammomeni14@gmail.com` یا `smhb.m74@gmail.com`).
3. **App logo:** لوگوی مربع برنامه (`120x120` یا `512x512` از فایل `/public/pwa-512x512.png`).
4. **App domain / Links:**
   - **Application home page:** `https://<YOUR_PUBLIC_DOMAIN>/`
   - **Application privacy policy link:** `https://<YOUR_PUBLIC_DOMAIN>/privacy`
   - **Application terms of service / about link:** `https://<YOUR_PUBLIC_DOMAIN>/about` *(اختیاری ولی برای شفافیت با داوران گوگل بسیار مفید)*
5. **Authorized domains:**
   - ریشهٔ دامنهٔ خودتان (اگر دامنهٔ اختصاصی دارید، همراه با تأیید مالکیت در **Google Search Console** — توجه داشته باشید گوگل برای تایید OAuth Production معمولاً دامنهٔ تحت مالکیت شما یا دامنهٔ قابل‌تایید در Search Console را به‌عنوان Home/Privacy URL می‌خواهد).
   - `firebaseapp.com` (به‌صورت خودکار برای پروژهٔ Firebase مجاز است).

> 💡 **نکتهٔ مهم برای دامنهٔ `.run.app` در برابر دامنهٔ اختصاصی:** در محیط پیش‌نمایش موقت، دامنه‌های `*.run.app` تحت مالکیت گوگل کلاد هستند و برای تست محدود (`Testing`) کار می‌کنند؛ اما **پیش از ارسال رسمی فرم App Verification گوگل برای عموم**، بهتر است برنامه را روی یک دامنهٔ ثابت (مثلاً دامنهٔ شخصی خودتان متصل به Cloud Run / Firebase Hosting) مستقر کرده، مالکیت دامنه را در Google Search Console تأیید کنید و لینک‌های Home و `/privacy` را با همان دامنه ثبت نمایید.

---

## ۴. اسکوپ‌ها و متن آماده برای تأیید گوگل (`Scope Verification`)

در بخش **Google Auth Platform → Data Access**:

| اسکوپ | دسته‌بندی گوگل | کاربرد دقیق در `CS2 Coach` |
| :--- | :--- | :--- |
| `openid`, `email`, `profile` | Non-sensitive (پایه) | احراز هویت با Firebase Auth، نمایش ایمیل/نام کاربر و ایزوله‌سازی رکوردهای Firestore (`/users/{uid}`). |
| `https://www.googleapis.com/auth/drive.file` | Non-sensitive / File-scoped (`Per-file access`) | ساخت و دسترسی **صرفاً** به پوشهٔ `CS2 Data` و فایل‌های JSON شخصی ساخته‌شده توسط `CS2 Coach` (`matches-index.json`, `overview`, `deep`, `report`). هیچ فایل دیگری در درایو کاربر خوانده یا تغییر داده نمی‌شود. |

### متن آمادهٔ انگلیسی برای فیلد **Scope Justification** (در فرم Verification گوگل)

```text
CS2 Coach requests the narrow per-file scope https://www.googleapis.com/auth/drive.file so players can store and own their personal Counter-Strike 2 match analysis files inside a dedicated "CS2 Data" folder in their own Google Drive.

Specifically, the app uses drive.file solely to:
1. Create or locate the user's app-created "CS2 Data" folder and "matches-index.json" file.
2. Save and read extracted personal CS2 match JSON summaries (overview, deep stats, and coaching reports) created inside that folder during user-initiated demo analysis sessions.
3. Update or delete only the app-created match records inside "CS2 Data" when explicitly confirmed by the user.

The app never requests broad Drive access (such as drive or drive.readonly) and cannot access any unrelated files in the user's Google Drive. The Drive OAuth access token is held strictly in browser volatile memory (never written to localStorage or sessionStorage) and is cleared on sign-out.
```

### چک‌لیست ویدیوی کوتاه دمو (در صورت درخواست تیم Review گوگل)
1. صفحهٔ اول برنامه (`CS2 Coach`) را نشان دهید که لینک `/privacy` در بالای آن مشخص است.
2. روی دکمهٔ **Sign in with Google** کلیک کنید تا پنجرهٔ OAuth Consent Screen باز شود (در ویدیو **نوار آدرس پنجرهٔ OAuth شامل `client_id=...`** باید واضح خوانا باشد و عبارت دسترسی `CS2 Coach` به فایل‌های ساخته‌شده توسط خودش نمایش داده شود).
3. مجوز را تأیید کنید، نشان دهید پوشهٔ شخصی `CS2 Data` به‌صورت خودکار ایجاد یا باز می‌شود و کاربر بدون خطا وارد داشبورد شخصی خود می‌گردد.
4. یک عملیات ساخت/ذخیره یا همگام‌سازی داخل `CS2 Data` و قطع اتصال (Sign out / Disconnect Drive) را نشان دهید.

---

## ۵. انتقال از `Testing` به `In Production` (گام‌به‌گام)

1. وارد **Google Auth Platform → Audience** شوید.
2. زیر بخش **Publishing status** بررسی کنید که `User type` روی **External** تنظیم شده باشد.
3. پیش از زدن دکمهٔ **Publish App**، موارد زیر را قطعی کنید:
   - مسیر `https://<PUBLIC_ORIGIN>/privacy` بدون نیاز به لاگین با کد `200 OK` باز می‌شود و به‌طور شفاف هر دو بخش `drive.file` (`CS2 Data`) و `Cloud Firestore` (`/users/{uid}`) را به انگلیسی و فارسی توضیح می‌دهد.
   - صفحهٔ رضایت OAuth شامل لوگوی برنامه، لینک Home Page و لینک `/privacy` ذخیره شده است.
   - در **Data Access** هیچ اسکوپ غیرضروری (مثل `drive` یا `drive.readonly` یا `spreadsheets` کاربر) اضافه نشده باشد و فقط `openid`, `email`, `profile` و `https://www.googleapis.com/auth/drive.file` وجود داشته باشند.
4. دکمهٔ **Publish App** را بزنید تا وضعیت از `Testing` به `In Production` تغییر کند (و در صورت نمایش پیام «Verification required» فرم تأیید را با متن بخش ۴ ارسال کنید).
5. **تست پس از انتشار:** با یک اکانت گوگل غریبه (که قبلاً در لیست Test Users نبوده) وارد صفحهٔ اول شوید، روی **ورود با گوگل** بزنید، مجوز `drive.file` را بدهید و مطمئن شوید پوشهٔ `CS2 Data` ساخته شده و داده‌های لابی دوستانهٔ ۵v۵ (`db.players`) دست‌نخورده مانده‌اند.

---

## ۶. متغیرهای محیطی پیشنهادی در سرور Production

```bash
PORT=3000
NODE_ENV=production
SESSION_SECRET=<random-strong-secret-min-32-chars>
ADMIN_PIN=<private-admin-pin>
GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID=863838597350-ll1hei8457v4l4ta0qt5u12rhtfu3ha5.apps.googleusercontent.com
FIRESTORE_DATABASE_ID=ai-studio-cs2-066538ab-6b37-47ea-865d-08291baccb68
GEMINI_API_KEY=<server-side-gemini-api-key>
# در صورت اتصال به شیت/درایو مشترک لابی ۵v۵:
GOOGLE_SERVICE_ACCOUNT_JSON=<single-line-service-account-json>
```
