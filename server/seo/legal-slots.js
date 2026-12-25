const SHARED_SHELL_COPY = {
  en: {
    locale: 'en',
    dir: 'ltr',
    homeHref: '/',
    featuresHref: '/#features',
    privacyAnchorHref: '/#data-privacy',
    demoAnalyzerHref: '/cs2-demo-analyzer',
    radarHref: '/cs2-radar-heatmap',
    benchHref: '/cs2-rank-benchmarks',
    aboutHref: '/about',
    aboutEnHref: '/about',
    aboutFaHref: '/fa/about',
    privacyHref: '/privacy',
    privacyEnHref: '/privacy',
    privacyFaHref: '/fa/privacy',
    skipLink: 'Skip to main content',
    navAria: 'Primary navigation',
    langSwitchAria: 'Language switcher',
    drawerAria: 'Mobile navigation',
    breadcrumbAria: 'Breadcrumb',
    homeLabel: 'Home',
    navFeatures: 'Features',
    navSample: 'Live Sample',
    navPrivacy: 'Privacy & BYOK',
    navShowcase: '5v5 Showcase',
    navSignIn: 'Sign in',
    menuOpen: 'Open menu',
    menuClose: 'Close menu',
    ctaPrimary: 'Sign in with Google',
    footerTagline: 'Transparent CS2 Match Rating, adaptive 64Hz 2D replay, calibrated Aim stats & AI coaching on private Drive.',
    footerColProduct: 'Product',
    footerSample: 'Live Sample',
    footerDemoAnalyzer: 'Demo Analyzer',
    footerRadar: '2D Radar Heatmap',
    footerBench: 'Rank Benchmarks',
    footerColCommunity: 'Architecture & Privacy',
    footerShowcase: '5v5 Showcase',
    footerAbout: 'About',
    footerPrivacy: 'Privacy Policy',
    footerColAccount: 'Account',
    footerSignIn: 'Sign in with Google',
    footerUpload: 'Upload Demo',
    footerAdmin: 'Admin',
    footerBottomNote: 'Google Drive drive.file scope · AES-256-GCM server vaults',
  },
  fa: {
    locale: 'fa',
    dir: 'rtl',
    homeHref: '/fa',
    featuresHref: '/fa#features',
    privacyAnchorHref: '/fa#data-privacy',
    demoAnalyzerHref: '/fa/cs2-demo-analyzer',
    radarHref: '/fa/cs2-radar-heatmap',
    benchHref: '/fa/cs2-rank-benchmarks',
    aboutHref: '/fa/about',
    aboutEnHref: '/about',
    aboutFaHref: '/fa/about',
    privacyHref: '/fa/privacy',
    privacyEnHref: '/privacy',
    privacyFaHref: '/fa/privacy',
    skipLink: 'رفتن به محتوای اصلی',
    navAria: 'ناوبری اصلی',
    langSwitchAria: 'تغییر زبان',
    drawerAria: 'منوی موبایل',
    breadcrumbAria: 'مسیر صفحه',
    homeLabel: 'خانه',
    navFeatures: 'امکانات',
    navSample: 'نمونهٔ زنده',
    navPrivacy: 'حریم خصوصی و BYOK',
    navShowcase: 'ویترین ۵v۵',
    navSignIn: 'ورود',
    menuOpen: 'باز کردن منو',
    menuClose: 'بستن منو',
    ctaPrimary: 'ورود با حساب Google',
    footerTagline: 'ریتینگ شفاف CS2، ریپلی ۲بعدی تطبیقی ۶۴ تیک، عیب‌یابی کالیبره‌شدهٔ ایم و مربی هوشمند روی Google Drive شخصی.',
    footerColProduct: 'محصول',
    footerSample: 'نمونهٔ زنده',
    footerDemoAnalyzer: 'تحلیلگر دمو',
    footerRadar: 'رادار ۲بعدی',
    footerBench: 'معیارهای رنک',
    footerColCommunity: 'معماری و حریم خصوصی',
    footerShowcase: 'ویترین ۵v۵',
    footerAbout: 'درباره ما',
    footerPrivacy: 'حریم خصوصی',
    footerColAccount: 'حساب کاربری',
    footerSignIn: 'ورود با گوگل',
    footerUpload: 'آپلود دمو',
    footerAdmin: 'مدیریت',
    footerBottomNote: 'اسکوپ محدود drive.file · صندوق‌های رمزنگاری‌شدهٔ AES-256-GCM',
  },
};

const PRIVACY_BODY_HTML = {
  en: `
    <h2 class="legal-doc__heading">Complete Privacy &amp; Security Policy</h2>

    <h3>1. Scope &amp; Application Identity</h3>
    <p><strong>MatchMind CS2</strong> is a Counter-Strike 2 personal demo analysis, adaptive 2D replay, and AI coaching platform paired with a strictly separated read-only/member 5v5 league showcase. Public users authenticate with Google to manage their own private workspace and are never added to any external or 5v5 club roster.</p>

    <h3>2. Google Sign-In &amp; Firebase Authentication</h3>
    <p>When you click <strong>Sign in with Google</strong>, the app authenticates via Firebase Authentication using standard identity scopes (<code>openid</code>, <code>email</code>, <code>profile</code>) and processes:</p>
    <ul>
      <li>Your unique user identifier (<code>uid</code>) and verified Google email address (<code>email_verified</code>);</li>
      <li>Your Google display name and optional profile avatar URL to display your signed-in account.</li>
    </ul>
    <p>Firebase ID Tokens are verified server-side against Google RS256 certificates to issue a strict <code>HttpOnly</code> session cookie with CSRF/Origin checks. Legacy showcase club credentials remain isolated and salted (never plaintext).</p>

    <h3>3. Limited Google Drive Access (<code>drive.file</code> Scope Only)</h3>
    <p>When linking storage, MatchMind CS2 requests only the narrowest per-file Google Drive scope: <code>https://www.googleapis.com/auth/drive.file</code>:</p>
    <ul>
      <li><strong>Strict Folder Isolation:</strong> The app can only create, read, update, or (at your explicit action) delete your personal <code>CS2 Data</code> folder and files generated or opened by MatchMind CS2 (<code>matches-index.json</code>, extracted match JSON reports, compact binary replays <code>replay.bin.gz</code>, <code>lineups.json</code>, and <code>strats.json</code>).</li>
      <li><strong>No Broad Drive Browsing:</strong> MatchMind CS2 has zero visibility into unrelated folders, documents, photos, or spreadsheets on your Google Drive.</li>
      <li><strong>In-Memory OAuth Token (Zero Refresh Tokens Stored):</strong> Your Google Drive OAuth access token stays strictly in volatile browser RAM — never saved in <code>localStorage</code> or <code>sessionStorage</code>, never mirrored as a Drive refresh token on our servers, and cleared immediately on sign-out.</li>
    </ul>

    <h3>4. Server-Encrypted Vaults (<code>AES-256-GCM + AAD</code>) &amp; Zero-Secret Browser Policy</h3>
    <p>Optional personal integrations never store API keys or sync codes in browser storage:</p>
    <ul>
      <li><strong>BYOK Gemini Vault (<code>/users/{uid}/vault/gemini</code>):</strong> Your optional Gemini API key is encrypted server-side with <code>AES-256-GCM</code> and Authenticated Additional Data (AAD) bound strictly to your <code>uid</code>, and error/log handlers automatically redact key patterns.</li>
      <li><strong>Steam &amp; League Sync Vault (<code>/users/{uid}/vault/sync</code>):</strong> Steam Match Sharing Codes and authentication codes are encrypted server-side with per-<code>uid</code> AAD. FACEIT and ESEA (via FACEIT) imports use verified public league endpoints with strict SSRF domain allowlists and optional HMAC-signed webhooks.</li>
    </ul>

    <h3>5. Option A Clickless Auto-Sync Pending Queue (7-Day Encrypted TTL)</h3>
    <p>Because MatchMind CS2 never retains your Google Drive refresh token on the server, background Auto-Sync uses <strong>Option A</strong>: newly discovered match exports are held temporarily in an encrypted queue at <code>/users/{uid}/pending_imports/{importId}</code> protected by per-user security rules. Once you open the workspace, client-side sync transfers them cleanly into your <code>CS2 Data</code> folder and removes or expires pending entries automatically after at most <strong>7 days</strong>.</p>

    <h3>6. Cloud Firestore Data Partitioning</h3>
    <p>All persistent preferences and encrypted vaults in Cloud Firestore are isolated by <code>uid</code> under strict security rules:</p>
    <div class="legal-table-wrap">
      <table class="legal-table">
        <thead>
          <tr>
            <th>Firestore Path</th>
            <th>Stored Fields</th>
            <th>Access Rules &amp; Retention</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><code>/users/{uid}</code></td>
            <td><code>uid</code>, verified <code>email</code>, <code>displayName</code>, <code>driveFolderLinked</code>, <code>preferredLocale</code>, and optional player profile settings (<code>steamId64</code>, <code>rankSystem</code>, <code>rankTierId</code>, <code>mainRole</code>, <code>preferredMaps</code>).</td>
            <td>Owner-only read/write (<code>request.auth.uid == uid</code> &amp; verified email). Collection listing and cross-user reads are completely blocked.</td>
          </tr>
          <tr>
            <td><code>/users/{uid}/system/membership</code> &amp; <code>quota</code></td>
            <td>Optional showcase access link flag and daily server quota counters (<code>aiChats</code>, <code>aiAnalyses</code>, <code>demoParses</code>, masked BYOK status).</td>
            <td>Owner/admin read-only; writes strictly enforced server-side so quotas and permissions cannot be escalated from the browser.</td>
          </tr>
          <tr>
            <td><code>/users/{uid}/goals</code>, <code>todos</code> &amp; <code>matches</code></td>
            <td>Next-Match Goals, confirmed weekly practice To-Dos, and lightweight personal match summaries for dashboard charts.</td>
            <td>Scoped strictly to <code>ownerUid == uid</code> with explicit field allowlists and immutable timestamps.</td>
          </tr>
          <tr>
            <td><code>/users/{uid}/vault/gemini</code> &amp; <code>vault/sync</code></td>
            <td>Versioned <code>AES-256-GCM</code> ciphertext envelopes (<code>iv</code>, <code>tag</code>, <code>ct</code>) and masked display suffixes.</td>
            <td>Server-encrypted only with per-<code>uid</code> AAD binding; deleted immediately on one-click key removal.</td>
          </tr>
          <tr>
            <td><code>/users/{uid}/pending_imports/{importId}</code></td>
            <td>Encrypted temporary clickless Auto-Sync match payload metadata awaiting transfer to <code>CS2 Data</code>.</td>
            <td>Strictly bounded by a mandatory <code>expiresAt</code> ceiling of <strong>7 days</strong> and owner-only transfer/deletion rules.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <h3>7. Demo Processing, Adaptive 64Hz Replay &amp; Agentic AI Coaching</h3>
    <ul>
      <li><strong>Raw Demo Lifecycle:</strong> Uploaded or Auto-Synced <code>.dem</code> / <code>.dem.bz2</code> files are validated against SSRF, magic headers, and decompression-bomb limits, parsed deterministically into JSON + <code>replay.bin.gz</code>, and deleted from temporary worker disk immediately upon completion or failure. Anonymous SHA-256 match deduplication keys contain zero personal identifiers and expire on a short cache TTL (~24 hours).</li>
      <li><strong>Zero-Hallucination &amp; Human-in-the-Loop AI:</strong> Scoreboard OCR screenshots and coaching prompts send only the requested query and relevant telemetry snapshot via the server proxy to Gemini. Agentic Coach actions (radar replay jumps, Strat Board diagrams, goals, weekly practice tasks) are strictly allowlisted and never saved without your explicit confirmation click.</li>
    </ul>

    <h3>8. Google API Services User Data Policy (Limited Use) &amp; Deletion</h3>
    <p><strong>MatchMind CS2</strong> complies strictly with the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>, including all <strong>Limited Use</strong> requirements:</p>
    <ul>
      <li>We never sell, rent, broker, or use Google user data or personal demo files for behavioral advertising or third-party ad profiling;</li>
      <li>Your archives inside <code>CS2 Data</code> remain 100% under your ownership in Google Drive and can be deleted anytime directly from Drive;</li>
      <li>You can revoke MatchMind CS2 access to your Google account and <code>drive.file</code> scope anytime at <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">Google Account Third-Party Permissions</a>;</li>
      <li>You can delete BYOK/Sync vaults in one click inside Settings, or request full Firestore profile deletion by emailing support at <code>hesammomeni14@gmail.com</code> or <code>smhb.m74@gmail.com</code>.</li>
    </ul>

    <p class="legal-notice">
      By signing in with Google, you grant basic identity verification plus narrow <code>drive.file</code> access scoped exclusively to your personal <code>CS2 Data</code> folder. Unrelated Drive files remain inaccessible, and all credentials or vaults can be removed at any time.
    </p>
  `,
  fa: `
    <h2 class="legal-doc__heading">سیاست جامع حریم خصوصی و امنیت داده‌ها</h2>

    <h3>۱. دامنهٔ شمول و هویت برنامه</h3>
    <p><strong>MatchMind CS2</strong> یک پلتفرم تحلیل شخصی دموهای Counter-Strike 2، ریپلی ۲بعدی تطبیقی و مربی هوشمند است که در کنار آن یک ویترین کاملاً جداگانه برای کلاب دوستانهٔ ۵v۵ ارائه می‌شود. کاربران عمومی با حساب گوگل وارد فضای کاری شخصی خود می‌شوند و هیچ‌گاه وارد فهرست اعضای کلاب ۵v۵ نمی‌گردند.</p>

    <h3>۲. احراز هویت با Google و Firebase Authentication</h3>
    <p>هنگام استفاده از دکمهٔ «ورود با حساب Google»، برنامه از طریق Firebase Authentication صرفاً مجوزهای پایهٔ هویتی (<code>openid</code>، <code>email</code>، <code>profile</code>) را دریافت می‌کند:</p>
    <ul>
      <li>شناسهٔ یکتای کاربر (<code>uid</code>) و نشانی ایمیل تأییدشدهٔ گوگل (<code>email_verified</code>)؛</li>
      <li>نام نمایشی و تصویر پروفایل (در صورت وجود) برای نمایش حساب کاربری شما.</li>
    </ul>
    <p>توکن احراز هویت (ID Token) سمت سرور با گواهی‌های رسمی گوگل اعتبارسنجی شده و نشست امن (کوکی <code>HttpOnly</code> همراه کنترل‌های <code>Origin</code>/CSRF) صادر می‌شود.</p>

    <h3>۳. دسترسی محدود به Google Drive شخصی (اسکوپ <code>drive.file</code>)</h3>
    <p>در زمان اتصال فضای ذخیره، MatchMind CS2 فقط محدودترین مجوز فایل‌محور گوگل درایو یعنی <code>https://www.googleapis.com/auth/drive.file</code> را درخواست می‌کند:</p>
    <ul>
      <li><strong>محدودهٔ انحصاری پوشه:</strong> برنامه فقط می‌تواند پوشهٔ شخصی <code>CS2 Data</code> و فایل‌های ساخته‌شده یا بازشده توسط خودش (<code>matches-index.json</code>، گزارش‌های JSON تحلیل دمو، فایل فشردهٔ ریپلی <code>replay.bin.gz</code>، <code>lineups.json</code> و <code>strats.json</code>) را بسازد، بخواند، به‌روزرسانی کند یا با دستور شما حذف نماید.</li>
      <li><strong>عدم دسترسی به سایر فایل‌های درایو:</strong> با اسکوپ <code>drive.file</code>، برنامه هیچ دسترسی‌ای به سایر پوشه‌ها، اسناد، عکس‌ها یا فایل‌های دیگر Google Drive شما ندارد.</li>
      <li><strong>توکن صرفاً درون حافظهٔ موقت (RAM):</strong> توکن دسترسی Drive فقط در حافظهٔ فرّار مرورگر نگهداری می‌شود، هیچ‌وقت در <code>localStorage</code> یا <code>sessionStorage</code> یا به‌صورت Refresh Token روی سرور ذخیره نمی‌گردد و با خروج از حساب بلافاصله پاک می‌شود.</li>
    </ul>

    <h3>۴. صندوق‌های رمزنگاری‌شده (<code>AES-256-GCM + AAD</code>) و سیاست صفر-راز در مرورگر</h3>
    <p>اتصال سرویس‌های اختیاری هرگز هیچ کلید محرمانه‌ای را در مرورگر ذخیره نمی‌کند:</p>
    <ul>
      <li><strong>صندوق کلید شخصی Gemini (<code>/users/{uid}/vault/gemini</code>):</strong> کلید اختیاری BYOK شما سمت سرور با الگوریتم <code>AES-256-GCM</code> و کد احراز اصالت (AAD) مقید به <code>uid</code> رمزنگاری می‌شود و الگوهای کلید از خطاها و لاگ‌ها سانسور می‌گردند.</li>
      <li><strong>صندوق همگام‌سازی استیم و لیگ‌ها (<code>/users/{uid}/vault/sync</code>):</strong> کدهای اشتراک‌گذاری مسابقه و کد احراز استیم سمت سرور با AAD اختصاصی شما رمزنگاری می‌شوند. دریافت بازی‌های FACEIT و ESEA (از مسیر FACEIT) فقط از طریق دامنه‌های مجاز ضد-SSRF و وب‌هوک‌های امضاشده با HMAC انجام می‌گیرد.</li>
    </ul>

    <h3>۵. صف معلق موقت رمزنگاری‌شده (گزینهٔ A بی‌کلیک با <code>TTL 7 روز</code>)</h3>
    <p>از آنجا که MatchMind CS2 هیچ Refresh Tokenای برای Google Drive شما ذخیره نمی‌کند، همگام‌سازی خودکار پس‌زمینه از <strong>گزینهٔ A</strong> استفاده می‌کند: مچ‌های تازه کشف‌شده به‌طور موقت و رمزنگاری‌شده در مسیر <code>/users/{uid}/pending_imports/{importId}</code> زیر قوانین مالکیت خود شما قرار می‌گیرند. به‌محض باز کردن برنامه، فایل‌ها به‌صورت بی‌کلیک به پوشهٔ <code>CS2 Data</code> منتقل و از صف پاک می‌شوند و در صورت عدم مراجعه، پس از حداکثر <strong>۷ روز</strong> به‌طور خودکار منقضی می‌گردند.</p>

    <h3>۶. جدول ساختار و جداسازی داده‌ها در Cloud Firestore</h3>
    <p>تمامی داده‌های سبک پروفایل و صندوق‌های رمزنگاری‌شده در Cloud Firestore به‌صورت ایزوله بر اساس <code>uid</code> تفکیک شده‌اند:</p>
    <div class="legal-table-wrap">
      <table class="legal-table">
        <thead>
          <tr>
            <th>مسیر Firestore</th>
            <th>داده‌های ذخیره‌شده</th>
            <th>قوانین دسترسی و نگهداری</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><code>/users/{uid}</code></td>
            <td><code>uid</code>، ایمیل تأییدشده، نام نمایشی، وضعیت <code>driveFolderLinked</code>، زبان ترجیحی و تنظیمات اختیاری بازیکن (<code>steamId64</code>، سیستم رنک، نقش و مپ‌های ترجیحی).</td>
            <td>خواندن و ویرایش منحصراً توسط مالک با ایمیل تأییدشده (<code>request.auth.uid == uid</code>)؛ لیست‌کردن کاربران دیگر کاملاً مسدود است.</td>
          </tr>
          <tr>
            <td><code>/users/{uid}/system/membership</code> و <code>quota</code></td>
            <td>وضعیت دسترسی اختیاری به کلاب ۵v۵ و شمارنده‌های سهمیهٔ روزانه (چت مربی، تحلیل عمیق، پارس دمو و وضعیت BYOK).</td>
            <td>خواندنی برای مالک/ادمین؛ نوشتن صرفاً توسط سرور و ادمین برای جلوگیری از دست‌کاری سهمیه یا سطح دسترسی.</td>
          </tr>
          <tr>
            <td><code>/users/{uid}/goals</code>، <code>todos</code> و <code>matches</code></td>
            <td>اهداف بازی بعدی، تسک‌های تأییدشدهٔ تمرین هفتگی و خلاصه‌های سبک مسابقه‌ها برای نمودار روند.</td>
            <td>محدود به مالک (<code>ownerUid == uid</code>) با لیست سفید فیلدها و برچسب زمان سرور.</td>
          </tr>
          <tr>
            <td><code>/users/{uid}/vault/gemini</code> و <code>vault/sync</code></td>
            <td>بسته‌های رمزنگاری‌شدهٔ <code>AES-256-GCM</code> (شامل <code>iv</code>، <code>tag</code>، <code>ct</code>) و پسوند نمایشی سانسور‌شده.</td>
            <td>رمزنگاری منحصراً سمت سرور با قید AAD برای هر کاربر؛ قابلیت حذف یک‌کلیکی آنی در تنظیمات.</td>
          </tr>
          <tr>
            <td><code>/users/{uid}/pending_imports/{importId}</code></td>
            <td>صف معلق موقت و رمزنگاری‌شدهٔ مچ‌های کشف‌شده در همگام‌سازی بی‌کلیک پیش از انتقال به <code>CS2 Data</code>.</td>
            <td>دارای سقف اجباری انقضای <strong>۷روزه</strong> (<code>expiresAt</code>) و محدود به مالک حساب.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <h3>۷. پردازش دموهای CS2، ریپلی ۶۴ تیک و مربی هوشمند عاملی</h3>
    <ul>
      <li><strong>چرخهٔ عمر فایل دمو:</strong> فایل‌های <code>.dem</code> و <code>.dem.bz2</code> پیش از پارس از فیلتر ضد-SSRF، بررسی Magic Header و گارد ضدبمب عبور کرده، به گزارش JSON و <code>replay.bin.gz</code> تبدیل می‌شوند و فایل خام دمو بلافاصله پس از اتمام یا شکست پارس از دیسک موقت سرور حذف می‌گردد. امضای SHA-256 جلوگیری از پارس تکراری فاقد هرگونه دادهٔ شخصی است و پس از حدود ۲۴ ساعت پاک می‌شود.</li>
      <li><strong>مربی هوشمند با تأیید صریح کاربر:</strong> در OCR اسکوربورد یا چت مربی، تنها تصویر یا پرسش و متریک‌های مرتبط از طریق پروکسی سرور به Gemini ارسال می‌شود. ابزارهای عاملی مربی (پرش رادار، رسم روی تخته تاکتیک، ثبت هدف و تمرین هفتگی) فهرست سفید دارند و بدون کلیک تأیید صریح شما هیچ تغییری را ذخیره نمی‌کنند.</li>
    </ul>

    <h3>۸. پایبندی به سیاست Google API (Limited Use)، نگهداری و حذف داده</h3>
    <p>استفاده و انتقال داده‌های دریافتی از APIهای گوگل توسط <strong>MatchMind CS2</strong> کاملاً تابع <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">سیاست داده‌های کاربر سرویس‌های Google API</a> (از جمله الزامات <strong>Limited Use</strong>) است:</p>
    <ul>
      <li>ما اطلاعات کاربران گوگل را نمی‌فروشیم، اجاره نمی‌دهیم و برای تبلیغات هدفمند استفاده نمی‌کنیم؛</li>
      <li>آرشیوهای شخصی داخل <code>CS2 Data</code> به‌طور کامل در مالکیت خود شما در Google Drive هستند و هر زمان می‌توانید آن‌ها را حذف کنید؛</li>
      <li>هر لحظه می‌توانید مجوز <code>MatchMind CS2</code> و اسکوپ <code>drive.file</code> را از بخش <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">مجوزهای حساب Google</a> لغو نمایید؛</li>
      <li>برای حذف یک‌کلیکی کلیدها از بخش تنظیمات اقدام کنید یا برای حذف کامل پروفایل Firestore با پشتیبانی (<code>hesammomeni14@gmail.com</code> یا <code>smhb.m74@gmail.com</code>) مکاتبه نمایید.</li>
    </ul>

    <p class="legal-notice">
      با ورود از طریق حساب Google، شما صرفاً احراز هویت پایه و دسترسی محدود <code>drive.file</code> برای پوشهٔ شخصی <code>CS2 Data</code> را اعطا می‌کنید. سایر فایل‌های درایو شما غیرقابل دسترس هستند و هر زمان می‌توانید تمام مجوزها و صندوق‌های رمزنگاری‌شده را پاک کنید.
    </p>
  `,
};

const PAGE_SPECIFIC_SLOTS = {
  about: {
    en: {
      crumbCurrent: 'About MatchMind CS2',
      kicker: 'MatchMind CS2 · v5 Architecture & Data Ownership',
      h1: 'About MatchMind CS2 — Transparent CS2 Demo Analytics',
      lead: 'Counter-Strike 2 deterministic demo analytics, 1.00-centered MatchMind Rating, adaptive 64Hz replay, occlusion-aware Aim diagnostics, Agentic AI coaching, and private user-owned Google Drive storage.',
      ctaOpen: 'Open MatchMind CS2',
      ctaSample: 'Explore Live Sample',
      ctaPrivacy: 'Privacy Policy',
      archTitle: 'End-to-End Platform Architecture',
      archMeta: 'Deterministic parser · User-owned Drive · Isolated 5v5 showcase',
      archImgAlt: 'MatchMind CS2 architecture showing deterministic parsing, user-owned Drive vault, AI coach, and isolated 5v5 league showcase',
      archCaption: 'Matches ingested via manual upload or clickless Auto-Sync flow through hardened server parsing into compact JSON + replay.bin.gz stored directly inside your own Google Drive CS2 Data folder — completely separate from the 5v5 league showcase.',
      pillar1Num: '01 · Rating & Swing',
      pillar1Title: '1.00 MatchMind Rating + Win-Prob Swing',
      pillar1Desc: 'Combines Impact, Damage, KAST/Survival, Opening Duels, and Support alongside deterministic round-by-round Win-Probability Swing charts with instant jump-to-round 2D replay.',
      pillar2Num: '02 · Calibrated Integrity',
      pillar2Title: 'Zero-Hallucination & ttd_confidence',
      pillar2Desc: 'Occlusion-aware Time to Damage filters smoke obstruction, flashblind states, and multi-floor elevation gaps, attaching honest high/medium/low/unavailable confidence labels and preserving null instead of guessing 0.',
      pillar3Num: '03 · 64Hz Replay & Coach',
      pillar3Title: 'replay.bin.gz & Agentic AI Coach',
      pillar3Desc: 'Adaptive 64Hz combat capture compresses cleanly into replay.bin.gz decoded natively via browser DecompressionStream with Ghost Path overlays and Human-in-the-Loop AI coach tools.',
      pillar4Num: '04 · Self-Hosting Ready',
      pillar4Title: '4-Dependency Docker & Redis Footprint',
      pillar4Desc: 'Built on just 4 core runtime dependencies with optional Redis queue adapters, native lbzip2 bomb-safe decompression, SHA-256 deduplication, and ready-to-deploy Dockerfile & docker-compose setups.',
      docHeading: 'How MatchMind CS2 Works Under the Hood',
      docTagline: 'Built for competitive players who demand statistical honesty, full replay clarity, and strict ownership of their match data.',
      docIntro: 'MatchMind CS2 parses raw Counter-Strike 2 .dem and .dem.bz2 files from Premier, FACEIT, and ESEA competitions — outputting calibrated diagnostics, compact tactical replays, and grounded AI coaching without opaque black-box scores.',
      sec1H3: '1. Transparent MatchMind Rating & Deterministic Round Swing',
      sec1P: 'Rather than hiding weights behind an unexplained number, MatchMind Rating centers around 1.00 across five inspectable pillars (Impact, Damage, Survival/KAST, Opening Duels, and Support) with null-safe weight normalization on legacy demos. Every round pairs a deterministic CT/T win-probability curve with a round-by-round Swing breakdown so multi-kills, clutches, and key bomb plants reflect real round impact.',
      sec2H3: '2. Calibrated Aim Mechanics & Explicit ttd_confidence',
      sec2P: 'Because CS2 demo streams can lack reliable spotted_by flags, naive reaction timers often inflate Time to Damage through smokes or multi-story geometry. MatchMind CS2 runs an occlusion filter across active smoke radii, severe flash duration, floor elevation |Δz| thresholds, and continuous aim-cone locks, reporting both time_to_first_shot_ms and an explicit ttd_confidence flag that prevents the AI coach from making ungrounded reaction claims.',
      sec3H3: '3. Clickless Auto-Sync, User-Owned CS2 Data & AES-256-GCM Vaults',
      sec3P: 'Personal match reports, adaptive 64Hz binary replays (replay.bin.gz), bilingual grenade lineups (setpos/setang), and Strat Board plans stay in your CS2 Data folder on Google Drive via limited drive.file permissions. Optional BYOK Gemini keys and Steam/FACEIT/ESEA sync credentials are encrypted server-side using AES-256-GCM with per-UID AAD binding — zero secrets ever reside in browser storage, and background clickless sync queues purge automatically within 7 days.',
      sec4H3: '4. Portable Self-Hosting & Complete 5v5 Showcase Isolation',
      sec4P: 'MatchMind CS2 runs cleanly inside minimal Docker containers with Caddy HTTPS, optional Redis workers, native lbzip2 extraction, and Red-Team tested CSP/SSRF safeguards. Alongside the personal workspace, an optional read-only/member 5v5 community showcase runs on cleanly separated storage — public users are never added to club rosters and personal Drive archives never mix with club tables.',
    },
    fa: {
      crumbCurrent: 'دربارهٔ MatchMind CS2',
      kicker: 'MatchMind CS2 · معماری نسل ۵ و مالکیت داده‌ها',
      h1: 'دربارهٔ MatchMind CS2 — تحلیل شفاف و دقیق دموهای CS2',
      lead: 'پلتفرم تحلیل قطعی دموهای کانتر ۲ با ریتینگ تک‌عددی MatchMind، نمودار Swing، ریپلی ۲بعدی تطبیقی ۶۴ تیک، عیب‌یابی کالیبره‌شدهٔ ایم، مربی هوشمند تعاملی و مالکیت کامل فایل‌ها در Google Drive شخصی شما.',
      ctaOpen: 'ورود به MatchMind CS2',
      ctaSample: 'مشاهدهٔ نمونهٔ زنده',
      ctaPrivacy: 'سیاست حریم خصوصی',
      archTitle: 'معماری یکپارچهٔ پردازش و مالکیت داده',
      archMeta: 'استخراج قطعی · Google Drive شخصی · ویترین ایزولهٔ ۵v۵',
      archImgAlt: 'معماری دو‌فضایی MatchMind CS2 شامل استخراج دقیق دمو، آرشیو شخصی Google Drive، مربی هوشمند و جداسازی کامل کلاب ۵v۵',
      archCaption: 'دموهای آپلودی یا دریافت‌شده از همگام‌سازی بی‌کلیک، پس از عبور از فیلتر امنیتی و موتور استخراج دقیق، به فایل‌های سبک JSON و replay.bin.gz تبدیل شده و مستقیم در پوشهٔ CS2 Data روی Google Drive خود کاربر ذخیره می‌شوند — کاملاً مجزا از ویترین کلاب ۵v۵.',
      pillar1Num: '۰۱ · ریتینگ و Swing',
      pillar1Title: 'ریتینگ ۱.۰۰ MatchMind و نوسان احتمال برد',
      pillar1Desc: 'ترکیب شفاف ۵ ستون تأثیر، دمیج، بقا/KAST، دوئل‌های آغازین و ساپورت در کنار نمودار قطعی Swing راندبه‌راند و پرش مستقیم به پخش ۲بعدی همان راند.',
      pillar2Num: '۰۲ · صداقت آماری',
      pillar2Title: 'اصل ضدتوهم و برچسب اطمینان ttd_confidence',
      pillar2Desc: 'فیلتر هوشمند انسداد در نبود spotted_by (اسموک فعال، کورشدن شدید، اختلاف طبقه |Δz| و مخروط نشانه) همراه برچسب صریح high/medium/low/unavailable و حفظ null به‌جای جایگزینی با ۰.',
      pillar3Num: '۰۳ · ریپلی ۶۴ تیک و مربی',
      pillar3Title: 'فرمت replay.bin.gz و مربی هوشمند عاملی',
      pillar3Desc: 'ثبت نرخ تطبیقی ۶۴ تیک در لحظات درگیری با حجم فوق‌سبک، دیکد مستقیم با DecompressionStream مرورگر، مقایسهٔ مسیر شبح و اجرای ابزارهای مجاز مربی هوشمند با تأیید شما.',
      pillar4Num: '۰۴ · آمادهٔ خودمیزبانی',
      pillar4Title: 'معماری سبک Docker و Redis با ۴ وابستگی',
      pillar4Desc: 'طراحی‌شده تنها بر ۴ پکیج اصلی Node همراه رابط صف Redis، بازگشایی بومی lbzip2، حذف پارس تکراری با sha256 و فایل‌های آمادهٔ Dockerfile و docker-compose.yml.',
      docHeading: 'نگاه فنی به نحوهٔ عملکرد MatchMind CS2',
      docTagline: 'ساخته‌شده برای بازیکنانی که دقت آماری مستند، ریپلی سریع ۶۴ تیک و مالکیت مطلق بر تاریخچهٔ بازی‌های خود را می‌خواهند.',
      docIntro: 'MatchMind CS2 فایل‌های .dem و .dem.bz2 مسابقه‌های Premier، FACEIT و ESEA را به‌صورت قطعی پردازش می‌کند و به‌جای نمره‌های مبهم، متریک‌های کالیبره‌شده، ریپلی ۲بعدی سبک و تحلیل مربی‌گری متکی بر دادهٔ واقعی ارائه می‌دهد.',
      sec1H3: '۱. ریتینگ شفاف MatchMind و سهم برد راندبه‌راند (Swing)',
      sec1P: 'برخلاف سیستم‌های جعبهٔ سیاه، ریتینگ MatchMind روی محور میانگین 1.00 و پنج ستون قابل‌بررسی (تأثیر، دمیج، بقا/KAST، دوئل‌های آغازین و ساپورت) ساخته شده و در دموهای قدیمی وزن‌ها را به‌صورت null-safe بازنرمال‌سازی می‌کند. در کنار آن، منحنی احتمال برد درون راند و نمودار دوجهتهٔ Swing ارزش واقعی کلاچ‌ها، مولتی‌کیل‌ها و پلنت‌های سرنوشت‌ساز را با پرش فوری روی رادار نشان می‌دهد.',
      sec2H3: '۲. کالیبراسیون مکانیک ایم و برچسب شفاف ttd_confidence',
      sec2P: 'در دموهای جدید CS2 نبود فیلد spotted_by می‌تواند زمان واکنش (TTD) را پشت اسموک یا در مپ‌های چندطبقه به‌شدت منحرف کند. پایپ‌لاین نسل ۵ با اعمال فیلتر شعاع اسموک فعال، حالت فلش، اختلاف ارتفاع |Δz| و زاویهٔ نشانهٔ پیوسته، هم time_to_first_shot_ms و هم برچسب اطمینان ttd_confidence را گزارش می‌کند تا مربی هوشمند هرگز ادعای غیرمستند دربارهٔ سرعت واکنش شما نکند.',
      sec3H3: '۳. همگام‌سازی بی‌کلیک، مالکیت در CS2 Data و صندوق‌های AES-256-GCM',
      sec3P: 'تمام گزارش‌های تحلیل، فایل‌های فشردهٔ replay.bin.gz، بانک لاین‌آپ دوزبانه با دستور setpos/setang و استراتژی‌های شما با محدودترین مجوز drive.file در پوشهٔ شخصی CS2 Data روی Google Drive خودتان نگهداری می‌شود. کلید شخصی Gemini (BYOK) و کد همگام‌سازی استیم سمت سرور با AES-256-GCM مقید به uid رمزنگاری می‌شوند و صف معلق موقت گزینهٔ A نیز حداکثر طی ۷ روز خودکار پاک‌سازی می‌گردد.',
      sec4H3: '۴. استقرار اختصاصی (Docker) و جداسازی مطلق از کلاب ۵v۵',
      sec4P: 'معماری سبک سرور با ۴ وابستگی اصلی، پشتیبانی اختیاری صف Redis، ابزار بومی lbzip2 و فایل‌های Docker/Caddy آمادهٔ اجرا روی سرور شخصی است و تمام مسیرها از ممیزی امنیتی Red-Team عبور کرده‌اند. در کنار فضای کار فردی، ویترین کلاب دوستانهٔ ۵v۵ کاملاً ایزوله نگهداری می‌شود؛ کاربران عمومی هرگز وارد فهرست کلاب نمی‌شوند و داده‌های شخصی درایو هیچ کاربری با جدول‌های ویترین ترکیب نمی‌گردد.',
    },
  },
  privacy: {
    en: {
      crumbCurrent: 'Privacy Policy',
      kicker: 'MatchMind CS2 · Privacy, Zero-Secrets & Google API Compliance',
      h1: 'Privacy Policy — MatchMind CS2',
      lead: 'Transparent disclosure of how MatchMind CS2 handles Google Sign-In, limited drive.file permissions in your personal CS2 Data folder, AES-256-GCM encrypted server vaults, 7-day temporary clickless sync queues, demo processing, and AI coaching.',
      effectiveDate: 'Updated / Effective Date: December 24, 2026',
      appIdentity: 'Official App: MatchMind CS2',
      ctaHome: 'Back to MatchMind CS2',
      ctaAbout: 'About Architecture',
      altLocaleHref: '/fa/privacy',
      altLocaleLabel: 'Persian Version (FA)',
      summaryTitle: 'Privacy & Ownership at a Glance',
      sum1Title: 'Google Sign-In & HttpOnly Auth',
      sum1Desc: 'Uses verified Google identity scopes (openid, email, profile) to isolate your private workspace via strict HttpOnly cookies.',
      sum2Title: 'drive.file Only (CS2 Data)',
      sum2Desc: 'Accesses only your CS2 Data folder and files created by MatchMind CS2. OAuth tokens remain in RAM — zero stored Drive refresh tokens.',
      sum3Title: 'AES-256-GCM Vaults & 7d Queue',
      sum3Desc: 'Optional BYOK and Steam sync codes stay encrypted server-side with per-UID AAD. Temporary clickless imports expire within 7 days.',
      sum4Title: 'Limited Use & Zero Sale',
      sum4Desc: 'Data is never sold, rented, or used for ads. Delete keys in one click inside Settings or revoke Google permissions anytime.',
      artAlt: 'Encrypted auto-sync architecture shield illustrating zero-secret browser storage and private Drive ownership',
      bodyHtml: PRIVACY_BODY_HTML.en,
    },
    fa: {
      crumbCurrent: 'سیاست حریم خصوصی',
      kicker: 'MatchMind CS2 · حریم خصوصی، صفر-راز و انطباق Google API',
      h1: 'سیاست حریم خصوصی — MatchMind CS2',
      lead: 'توضیح شفاف دربارهٔ نحوهٔ کار MatchMind CS2 با ورود گوگل، دسترسی محدود drive.file روی پوشهٔ شخصی CS2 Data، صندوق‌های رمزنگاری‌شدهٔ AES-256-GCM، صف معلق ۷روزهٔ همگام‌سازی بی‌کلیک، پردازش دمو و مربی هوشمند.',
      effectiveDate: 'تاریخ به‌روزرسانی و اجرا: ۲۴ دسامبر ۲۰۲۶',
      appIdentity: 'نام رسمی برنامه: MatchMind CS2',
      ctaHome: 'بازگشت به صفحهٔ اصلی',
      ctaAbout: 'معماری و دربارهٔ برنامه',
      altLocaleHref: '/privacy',
      altLocaleLabel: 'English Version (EN)',
      summaryTitle: 'خلاصهٔ دسترسی‌ها و مالکیت داده در یک نگاه',
      sum1Title: 'ورود گوگل و نشست امن HttpOnly',
      sum1Desc: 'تنها شناسه و ایمیل تأییدشدهٔ گوگل (openid, email, profile) برای احراز هویت و ایزوله‌سازی فضای شخصی شما خوانده می‌شود.',
      sum2Title: 'فقط اسکوپ محدود drive.file',
      sum2Desc: 'دسترسی انحصاری به پوشهٔ شخصی CS2 Data و فایل‌های برنامه؛ توکن درایو فقط در RAM می‌ماند و هیچ Refresh Tokenای روی سرور ذخیره نمی‌شود.',
      sum3Title: 'صندوق AES-256-GCM و صف ۷روزه',
      sum3Desc: 'کلید BYOK و کد استیم سمت سرور با AAD اختصاصی شما رمزنگاری می‌شوند و صف معلق بی‌کلیک حداکثر طی ۷ روز خودکار پاک می‌گردد.',
      sum4Title: 'سیاست Limited Use و صفر فروش',
      sum4Desc: 'هیچ داده‌ای فروخته یا برای تبلیغات استفاده نمی‌شود. کلیدها با یک کلیک در تنظیمات و مجوز Drive هر زمان از حساب گوگل قابل لغو هستند.',
      artAlt: 'معماری امن همگام‌سازی خودکار و سپر رمزنگاری بدون ذخیره کلید در مرورگر',
      bodyHtml: PRIVACY_BODY_HTML.fa,
    },
  },
};

const DUAL_FONTS_HTML =
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500;600;700&family=Space+Grotesk:wght@600;700&family=Vazirmatn:wght@400;500;600;700;800&display=swap">';

export function buildLegalSlots(pageKey = 'about', locale = 'en') {
  const key = pageKey === 'privacy' ? 'privacy' : 'about';
  const loc = locale === 'fa' ? 'fa' : 'en';
  const c = SHARED_SHELL_COPY[loc];
  const p = PAGE_SPECIFIC_SLOTS[key][loc];
  const isFa = loc === 'fa';

  const langEnHref = key === 'privacy' ? c.privacyEnHref : c.aboutEnHref;
  const langFaHref = key === 'privacy' ? c.privacyFaHref : c.aboutFaHref;

  const baseSlots = {
    '{{LOCALE}}': c.locale,
    '{{DIR}}': c.dir,
    '{{SSR_FONTS}}': DUAL_FONTS_HTML,
    '{{SKIP_LINK}}': c.skipLink,
    '{{HOME_HREF}}': c.homeHref,
    '{{NAV_ARIA}}': c.navAria,
    '{{NAV_FEATURES}}': c.navFeatures,
    '{{FEATURES_HREF}}': c.featuresHref,
    '{{NAV_SAMPLE}}': c.navSample,
    '{{NAV_PRIVACY}}': c.navPrivacy,
    '{{PRIVACY_ANCHOR_HREF}}': c.privacyAnchorHref,
    '{{NAV_SHOWCASE}}': c.navShowcase,
    '{{LANG_SWITCH_ARIA}}': c.langSwitchAria,
    '{{LANG_EN_HREF}}': langEnHref,
    '{{LANG_FA_HREF}}': langFaHref,
    '{{EN_ACTIVE_CLASS}}': isFa ? '' : ' is-active',
    '{{FA_ACTIVE_CLASS}}': isFa ? ' is-active' : '',
    '{{EN_CURRENT_ATTR}}': isFa ? '' : ' aria-current="page"',
    '{{FA_CURRENT_ATTR}}': isFa ? ' aria-current="page"' : '',
    '{{NAV_SIGN_IN}}': c.navSignIn,
    '{{MENU_OPEN}}': c.menuOpen,
    '{{MENU_CLOSE}}': c.menuClose,
    '{{DRAWER_ARIA}}': c.drawerAria,
    '{{HOME_LABEL}}': c.homeLabel,
    '{{DEMO_ANALYZER_HREF}}': c.demoAnalyzerHref,
    '{{RADAR_HREF}}': c.radarHref,
    '{{BENCH_HREF}}': c.benchHref,
    '{{ABOUT_HREF}}': c.aboutHref,
    '{{PRIVACY_HREF}}': c.privacyHref,
    '{{HERO_CTA_PRIMARY}}': c.ctaPrimary,
    '{{BREADCRUMB_ARIA}}': c.breadcrumbAria,
    '{{CRUMB_CURRENT}}': p.crumbCurrent,
    '{{FOOTER_TAGLINE}}': c.footerTagline,
    '{{FOOTER_COL_PRODUCT}}': c.footerColProduct,
    '{{FOOTER_SAMPLE}}': c.footerSample,
    '{{FOOTER_DEMO_ANALYZER}}': c.footerDemoAnalyzer,
    '{{FOOTER_RADAR}}': c.footerRadar,
    '{{FOOTER_BENCH}}': c.footerBench,
    '{{FOOTER_COL_COMMUNITY}}': c.footerColCommunity,
    '{{FOOTER_SHOWCASE}}': c.footerShowcase,
    '{{FOOTER_ABOUT}}': c.footerAbout,
    '{{FOOTER_PRIVACY}}': c.footerPrivacy,
    '{{FOOTER_COL_ACCOUNT}}': c.footerColAccount,
    '{{FOOTER_SIGN_IN}}': c.footerSignIn,
    '{{FOOTER_UPLOAD}}': c.footerUpload,
    '{{FOOTER_ADMIN}}': c.footerAdmin,
    '{{FOOTER_BOTTOM_NOTE}}': c.footerBottomNote,
    '{{LEGAL_KICKER}}': p.kicker,
    '{{LEGAL_H1}}': p.h1,
  };

  if (key === 'about') {
    return {
      ...baseSlots,
      '{{ABOUT_LEAD}}': p.lead,
      '{{ABOUT_CTA_OPEN}}': p.ctaOpen,
      '{{ABOUT_CTA_SAMPLE}}': p.ctaSample,
      '{{ABOUT_CTA_PRIVACY}}': p.ctaPrivacy,
      '{{ABOUT_ARCH_TITLE}}': p.archTitle,
      '{{ABOUT_ARCH_META}}': p.archMeta,
      '{{ABOUT_ARCH_IMG_ALT}}': p.archImgAlt,
      '{{ABOUT_ARCH_CAPTION}}': p.archCaption,
      '{{ABOUT_PILLAR_1_NUM}}': p.pillar1Num,
      '{{ABOUT_PILLAR_1_TITLE}}': p.pillar1Title,
      '{{ABOUT_PILLAR_1_DESC}}': p.pillar1Desc,
      '{{ABOUT_PILLAR_2_NUM}}': p.pillar2Num,
      '{{ABOUT_PILLAR_2_TITLE}}': p.pillar2Title,
      '{{ABOUT_PILLAR_2_DESC}}': p.pillar2Desc,
      '{{ABOUT_PILLAR_3_NUM}}': p.pillar3Num,
      '{{ABOUT_PILLAR_3_TITLE}}': p.pillar3Title,
      '{{ABOUT_PILLAR_3_DESC}}': p.pillar3Desc,
      '{{ABOUT_PILLAR_4_NUM}}': p.pillar4Num,
      '{{ABOUT_PILLAR_4_TITLE}}': p.pillar4Title,
      '{{ABOUT_PILLAR_4_DESC}}': p.pillar4Desc,
      '{{ABOUT_DOC_HEADING}}': p.docHeading,
      '{{ABOUT_DOC_TAGLINE}}': p.docTagline,
      '{{ABOUT_DOC_INTRO}}': p.docIntro,
      '{{ABOUT_SEC1_H3}}': p.sec1H3,
      '{{ABOUT_SEC1_P}}': p.sec1P,
      '{{ABOUT_SEC2_H3}}': p.sec2H3,
      '{{ABOUT_SEC2_P}}': p.sec2P,
      '{{ABOUT_SEC3_H3}}': p.sec3H3,
      '{{ABOUT_SEC3_P}}': p.sec3P,
      '{{ABOUT_SEC4_H3}}': p.sec4H3,
      '{{ABOUT_SEC4_P}}': p.sec4P,
    };
  }

  return {
    ...baseSlots,
    '{{PRIVACY_LEAD}}': p.lead,
    '{{PRIVACY_EFFECTIVE_DATE}}': p.effectiveDate,
    '{{PRIVACY_APP_IDENTITY}}': p.appIdentity,
    '{{PRIVACY_CTA_HOME}}': p.ctaHome,
    '{{PRIVACY_CTA_ABOUT}}': p.ctaAbout,
    '{{PRIVACY_ALT_LOCALE_HREF}}': p.altLocaleHref,
    '{{PRIVACY_ALT_LOCALE_LABEL}}': p.altLocaleLabel,
    '{{PRIVACY_SUMMARY_TITLE}}': p.summaryTitle,
    '{{PRIVACY_SUM_1_TITLE}}': p.sum1Title,
    '{{PRIVACY_SUM_1_DESC}}': p.sum1Desc,
    '{{PRIVACY_SUM_2_TITLE}}': p.sum2Title,
    '{{PRIVACY_SUM_2_DESC}}': p.sum2Desc,
    '{{PRIVACY_SUM_3_TITLE}}': p.sum3Title,
    '{{PRIVACY_SUM_3_DESC}}': p.sum3Desc,
    '{{PRIVACY_SUM_4_TITLE}}': p.sum4Title,
    '{{PRIVACY_SUM_4_DESC}}': p.sum4Desc,
    '{{PRIVACY_ART_ALT}}': p.artAlt,
    '{{PRIVACY_BODY_HTML}}': p.bodyHtml,
  };
}
