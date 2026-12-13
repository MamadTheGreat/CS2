# CS2 Lobby

A private match hub for organizing friendly **Counter-Strike 2 (CS2) 5v5** games. It helps two teams prepare a match, choose maps fairly, balance rosters, and keep a record of match and player performance.

## What it does

- **Weighted map draft:** Each team secretly ranks five maps. The app uses weighted random selection, giving higher-ranked picks a better chance of being selected.
- **BO3 map veto:** Teams take turns banning maps from the selected pool. The remaining maps determine the match series.
- **Team balancing:** Build teams from the available players and compare roster strength.
- **Scoreboard OCR:** Extract scoreboard information from an uploaded screenshot to help enter match statistics.
- **Match records:** Save match results, rounds, maps, and player statistics.
- **Player and team stats:** Review individual performance, team results, and map-by-map history.
- **Admin tools:** Manage players, teams, and match data.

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
   
3. Create a .env.local file in the project root for local environment variables, if needed. Use the variable names referenced by the application, such as the Google Sheets/Drive settings and Gemini API key. Keep private keys out of Git and never commit .env.local.

4. Start the development server:
   npm run dev
   
5. Open the local URL printed by Vite in your browser.
Build
To create a production build:
npm run build

To preview the production build locally:
npm run preview


# Google Sheets and Drive
The app can be configured to use Google services for shared data and file storage. Set the required IDs and credentials in the environment variables expected by the project. A Google Apps Script deployment may also be used as a backend, depending on the configured project setup.

Do not publish private keys, API keys, or service credentials in the repository. Configure access and sharing permissions in your own Google account.

# Data and configuration notes
If Google Sheets or Drive is not configured, the app may use its local or in-memory fallback. Such data may not be shared and may not persist after a restart.
The default admin PIN, if enabled in the current configuration, is intended only for local testing. Change it before sharing the app.
Vite does not automatically load a plain .env file in every mode; use the environment-file name and variable prefix required by the project configuration.

# Tech stack
React
TypeScript
Vite
Google Sheets/Drive integration (when configured)
Gemini API integration for scoreboard OCR (when configured)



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
