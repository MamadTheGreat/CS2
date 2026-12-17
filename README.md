# CS2 Lobby

A two-mode **Counter-Strike 2 (CS2)** web app: a shared 5v5 community lobby for match setup and records, plus a player workspace for privately recording individual matches in that player's Google Drive.

## What it does

- **Weighted map draft:** Each team secretly ranks five maps. The app uses weighted random selection, giving higher-ranked picks a better chance of being selected.
- **BO3 map veto:** Teams take turns banning maps from the selected pool. The remaining maps determine the match series.
- **Team balancing:** Build teams from the available players and compare roster strength.
- **Scoreboard OCR:** Extract scoreboard information from an uploaded screenshot to help enter match statistics.
- **Match records:** Save match results, rounds, maps, and player statistics.
- **Player and team stats:** Review individual performance, team results, and map-by-map history.
- **Admin tools:** Manage players, teams, and match data.
- **Personal workspace:** Sign in to the player account, connect a personal Google Drive, and manage private individual match records separately from community match data.

## Run locally

### Requirements

- Node.js 20 or later
- npm

### Setup

1. Clone the repository and open its folder:
   git clone https://github.com/MamadTheGreat/CS2.git
   cd CS2
   
2. Install dependencies:
   npm install
   
3. Configure server environment variables from `.env.example` in your hosting environment. The Node server does not automatically load `.env`, `.env.local`, or `.env.example`; set variables in the shell or hosting dashboard before starting it. For local PowerShell, for example:

   ```powershell
   $env:GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID = "your-web-oauth-client-id.apps.googleusercontent.com"
   $env:ADMIN_PIN = "choose-a-private-pin"
   npm run dev
   ```

   The personal Drive client ID is public browser configuration, but its client secret must never be added to the app. Keep service-account credentials and API keys out of Git.

4. Start the development server:
   npm run dev
   
5. Open `http://localhost:3000` in your browser. This project runs the Express server directly; it does not use Vite's dev or preview server.

To run the configured server in production, set the same required environment variables in the hosting provider and run `npm start`. `npm run build` currently performs a syntax check of `server.js`; there is no separate frontend build or `npm run preview` command.


# Google Sheets and Drive

Shared/admin data uses the server's Google service account and configured spreadsheet/Drive folders. Set `GOOGLE_SERVICE_ACCOUNT_JSON` to the service-account JSON (as a single-line JSON value) for persistent shared storage. Without it, the app falls back to in-memory data, which is lost when the server restarts. The spreadsheet and shared Drive folder IDs have code defaults but can be overridden with `GOOGLE_SPREADSHEET_ID`, `GOOGLE_DRIVE_FOLDER_ID`, and `GOOGLE_DRIVE_DEMO_FOLDER_ID`.

Player-owned match data uses a separate Google OAuth web client configured through `GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID` and the `drive.file` scope. Configure the web client with the app's JavaScript origins (for local testing, `http://localhost:3000`; add the deployed site origin for production) and enable the Google Drive API in that Google Cloud project. The OAuth client ID is public configuration; never place its client secret in browser code. Previous files created through the Firebase OAuth client require a one-time, account-matched copy migration; see `DRIVE_MIGRATION_PLAN.md`.

Do not publish private keys, API keys, or service credentials in the repository. Configure access and sharing permissions in your own Google account.

# Data and configuration notes
Set `ADMIN_PIN` before sharing or deploying the app; the server otherwise uses the weak default `1234`. Set `GEMINI_API_KEY` if you need the server-side Gemini features. Do not add secrets to client-side config or commit local environment files.

# Tech stack
Node.js, Express, browser JavaScript, Google Sheets/Drive, Google Identity Services, and optional Gemini API integration.



لابی CS2
یک مرکز مدیریت مسابقه برای برگزاری بازی‌های دوستانه‌ی Counter-Strike 2 (CS2) به‌صورت 5v5 است. این برنامه به دو تیم کمک می‌کند پیش از شروع مسابقه مپ‌ها را انتخاب کنند، ترکیب تیم‌ها را تنظیم کنند و نتایج و آمار بازی‌ها را نگه دارند.

امکانات
انتخاب وزنی مپ: هر تیم به‌صورت مخفیانه پنج مپ را اولویت‌بندی می‌کند. برنامه با قرعه‌کشی وزنی، شانس بیشتری به انتخاب‌های اول می‌دهد.
بن مپ برای BO3: تیم‌ها به نوبت از میان مپ‌های منتخب، مپ حذف می‌کنند تا مپ‌های مسابقه مشخص شوند.
متعادل‌سازی تیم‌ها: بازیکنان را بین دو تیم تقسیم کنید و قدرت ترکیب‌ها را مقایسه کنید.
خواندن اسکوربورد با OCR: اطلاعات اسکوربورد را از تصویر استخراج کنید تا ثبت آمار مسابقه آسان‌تر شود.
ثبت مسابقه‌ها: نتیجه، راندها، مپ‌ها و آمار بازیکنان را ذخیره کنید.
آمار بازیکن و تیم: عملکرد فردی، نتایج تیم‌ها و سابقه‌ی هر مپ را ببینید.
ابزارهای ادمین: بازیکنان، تیم‌ها و اطلاعات مسابقه را مدیریت کنید.
اجرای محلی
پیش‌نیازها
Node.js نسخه‌ی 20 یا جدیدتر
npm
راه‌اندازی
مخزن را دریافت کنید و وارد پوشه‌ی آن شوید:
git clone https://github.com/MamadTheGreat/CS2.git
   cd CS2
   
وابستگی‌ها را نصب کنید:
   npm install
   
در صورت نیاز، در ریشه‌ی پروژه فایلی به نام .env.local برای متغیرهای محیطی بسازید. نام متغیرها را مطابق نیاز برنامه تنظیم کنید؛ برای نمونه تنظیمات Google Sheets/Drive و کلید API جمینای. کلیدهای خصوصی را در Git قرار ندهید و فایل .env.local را commit نکنید.

سرور توسعه را اجرا کنید:

   npm run dev
   
آدرس محلی‌ای را که Vite نمایش می‌دهد، در مرورگر باز کنید.
ساخت نسخه‌ی نهایی
برای ساخت نسخه‌ی production:

npm run build
برای اجرای پیش‌نمایش نسخه‌ی ساخته‌شده در محیط محلی:


npm run preview


Google Sheets و Drive
برنامه را می‌توان برای استفاده از سرویس‌های گوگل جهت ذخیره‌ی داده‌های مشترک و فایل‌ها پیکربندی کرد. شناسه‌ها و اطلاعات دسترسی موردنیاز را در متغیرهای محیطی‌ای قرار دهید که پروژه انتظار دارد. بسته به تنظیمات پروژه، می‌توان از Google Apps Script نیز به‌عنوان backend استفاده کرد.

کلیدهای خصوصی، API keyها و اطلاعات دسترسی سرویس را در مخزن عمومی منتشر نکنید. دسترسی‌ها و مجوزهای اشتراک‌گذاری را در حساب گوگل خودتان تنظیم کنید.

نکات داده و تنظیمات
اگر Google Sheets یا Drive پیکربندی نشده باشد، برنامه ممکن است از ذخیره‌سازی محلی یا موقت در حافظه استفاده کند. در این حالت داده‌ها لزوماً بین کاربران مشترک نیستند و ممکن است پس از راه‌اندازی دوباره باقی نمانند.
اگر در تنظیمات فعلی PIN پیش‌فرض ادمین فعال است، آن را فقط برای آزمایش محلی در نظر بگیرید و پیش از اشتراک‌گذاری برنامه تغییر دهید.
Vite در همه‌ی حالت‌ها فایل .env ساده را به‌صورت خودکار بارگذاری نمی‌کند؛ نام فایل و پیشوند متغیرها باید با تنظیمات پروژه هماهنگ باشد.
فناوری‌ها
React
TypeScript
Vite
اتصال به Google Sheets/Drive (در صورت پیکربندی)
اتصال به Gemini API برای OCR اسکوربورد (در صورت پیکربندی)
