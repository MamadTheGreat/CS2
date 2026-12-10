# نسخه Google Apps Script

این پوشه خروجی انتقال رابط فعلی لوکال به Google Apps Script است. رابط از `local-app.js` ساخته می‌شود؛ پوسته‌ی قدیمی جاوااسکریپت در خروجی حذف شده تا به‌جای دو نسخه‌ی هم‌زمان، فقط رابط جدید اجرا شود. `Code.gs` آداپتور ذخیره‌سازی همین قابلیت‌ها روی Google Sheets و Drive است.

## فایل‌ها

- `Code.gs`: توابع وب‌اپ، نگهداری داده در Sheets/Drive، ثبت مسابقه و فرایند درفت.
- `Index.html`: صفحه‌ی کامل با لوگوها، هدر و تصاویر ۹ مپ به‌صورت جاسازی‌شده.
- `appsscript.json`: تنظیمات زمان اجرا.

## ساخت دوباره‌ی صفحه از سورس لوکال

از ریشه‌ی پروژه در PowerShell اجرا کنید:

```powershell
.\build-google-apps-script.ps1
```

این دستور فقط `GoogleAppsScript/Index.html` را از پوسته، تصاویر و `local-app.js` می‌سازد. تنظیمات داخل `GoogleAppsScript/Code.gs` را دست نمی‌زند.

## راه‌اندازی در Apps Script

1. در پروژه‌ی Apps Script، محتوای `GoogleAppsScript/Code.gs` را در `Code.gs` و محتوای `GoogleAppsScript/Index.html` را در فایل HTML با نام `Index` قرار دهید.
2. در ابتدای `Code.gs`، مقدارهای `SPREADSHEET_ID`، `DRIVE_FOLDER_ID` و `ADMIN_PIN` را وارد کنید.
3. تابع `setup()` را یک‌بار اجرا و مجوزهای Sheets و Drive را تأیید کنید.
4. از **Deploy → Manage deployments → Edit → New version → Deploy** یک نسخه‌ی تازه منتشر کنید.

لوگوهای فرتنگ و بهاره، تصویر هدر و تصاویر مپ‌ها داخل `Index.html` قرار دارند؛ نیازی به آپلود جداگانه‌ی آن‌ها نیست. عکس بازیکن‌هایی که از پنل ادمین اضافه می‌شوند در پوشه‌ی Drive تنظیم‌شده ذخیره می‌شوند.

این بسته برای اجرای Apps Script از آداپتور Google استفاده می‌کند؛ `server.js` فقط برای اجرای محلی است و نباید در پروژه‌ی Apps Script کپی شود.
