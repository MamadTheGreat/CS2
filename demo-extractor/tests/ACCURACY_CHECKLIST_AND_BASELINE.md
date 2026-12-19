# چک‌لیست استاندارد تست دقت و خط مبنای فعلی (فاز ۰ — گام ۰.۲)

> **تاریخ ثبت خط مبنا:** ۱۸ دسامبر ۲۰۲۶  
> **نسخهٔ مبنای پایپ‌لاین:** `node_pipeline.mjs` (`overview v1.1.0` / `deep v1.0.0`، `TOOL_VERSION = 0.3.0-node`)  
> **هدف:** تعریف معیارهای قطعی و قابل تکرار برای سنجش صحت خروجی دمو و تحلیل AI روی مپ‌ها و سناریوهای مختلف، و ثبت وضعیت خط مبنا پیش از اجرای فاز ۱ و ۲.

---

## ۱. چک‌لیست استاندارد تست دقت (Deterministic Accuracy Checklist)

| کد | حوزهٔ آزمون | معیار قبولی قطعی (Pass Criteria) | نحوهٔ راستی‌آزمایی |
| :--- | :--- | :--- | :--- |
| **CHK-01** | **امتیاز نهایی و برنده** | `match.team_score`, `teams[].score` و `match.winner_team_id` دقیقاً با امتیاز واقعی غیرنایف مطابقت داشته باشند؛ راند نایف در امتیاز شمرده نشود. | مقایسه با `expected.score` و مجموع برندگان راندهای غیرنایف |
| **CHK-02** | **تفکیک CT/T پس از نیمه و اضافه‌وقت (OT)** | `teams[].side_by_half`, `rounds[].side_by_team` و `players[].side_splits` تعویض نیمه (راند ۱۳ در MR12) و تعویض‌های MR3 در اضافه‌وقت را بدون جابه‌جایی شاخص راند نایف ثبت کنند؛ `CT + T = Total`. | بررسی `side_by_half`, مجموع `CT + T` در `side_splits` و برندگان نیمه |
| **CHK-03** | **شمارش یکتای نارنجک و یوتیلیتی** | ردیف‌های مسیر (`grenades`) به‌ازای هر پرتاب منطقی یکتاسازی شوند (`entity_id` / `(thrower, type, start_tick)`) و در `utility_summary.throws` شمارش گردند؛ فلش/دمیج خودی و هم‌تیمی از دشمن تفکیک شوند. | تعداد `utility_throws` و `utility_summary.throws` برابر تعداد واقعی پرتاب‌ها (بدون تکرار مسیر) |
| **CHK-04** | **شاخص‌های تاکتیکی (کلاچ، ۵v۴، مولتی‌کیل، مرگ زودهنگام)** | کلاچ‌های `1v1` / `1v2` / `1v3+`، نرخ تبدیل `5v4` / `4v3` / `4v5`، `multi_kill_rounds` (`2K`–`5K`)، و `early_deaths_under_20s` فقط در راندهای `valid` محاسبه شوند (در راند `invalid`/`degraded` مقدار وابسته به زمان `null` بماند). | تطابق شمارندهٔ کلاچ/مولتی‌کیل/مرگ زودهنگام با رویدادهای ترتیبی کشتار |
| **CHK-05** | **اکونومی و برچسب خرید راند** | راندهای پیستول (اولین راند هر نیمه و شروع OT با حذف اثر راند نایف) دقیقاً `pistol` برچسب بخورند؛ `eco`, `force`, `half_buy`, `full_buy` و `eco_win` / `anti_eco_loss` / `bonus_round` تفکیک شوند؛ اگر داده نبود `unavailable` بماند. | بررسی `economy_breakdown`, `roundOverview.economy_tag_by_team` و `pistol_rounds_won` |
| **CHK-06** | **آمار سلاح و مناطق مپ (`area_callout`)** | مجموع کیل‌های `weapon_stats.weapons` با `stats.kills` برابر باشد؛ در نبود `shots` مقدار `shots` و `accuracy_proxy_pct` برابر `null` باشد؛ مختصات معروف مپ‌های Mirage، Nuke، Inferno، Dust II، Ancient، Anubis، Overpass و Train/Vertigo به نام منطقه نگاشت شوند و خارج زون `null` برگرداند. | جمع کیل‌های سلاح، تست نبود `shots` و بررسی `area_callout` روی مختصات مرجع |
| **CHK-07** | **قرارداد JSON Schema، تطابق جفت و سازگاری عقب‌رو** | اعتبارسنجی `cs2-ai-overview.schema.json (1.2.0)` و `cs2-ai-deep.schema.json (1.1.0)` روی هر دو نسل قدیمی (`v1.1.0`/`v1.0.0`) و جدید بدون خطا پاس شود؛ `match_id` و `source_sha256` هر دو فایل یکسان باشند و مخرج صفر به `null` (`unavailable`) تبدیل شود. | اجرای اسکریپت اعتبارسنجی قرارداد و بررسی فیلدهای `coverage` و `quality` |

---

## ۲. مجموعه دموها و داده‌های مرجع تست

1. **نمونهٔ مرجع ۱ (واقعی — `de_nuke` همراه با OT):**  
   `/public/assets/aistudio/Nuke-9f2460c96e.match_670e16c9.json`  
   - **مشخصات:** فایل واقعی `cs2-match-dossier v2.0.0` استخراج‌شده از `Nuke.dem`، ۲۹ راند (شامل MR3 Overtime)، امتیاز نهایی `team-fartang 15 : 14 team-bahare` (`CT: 12`, `T: 17`)، ۱۰ بازیکن، ۱۴۲۲ رویداد.
2. **نمونهٔ مرجع ۲ (قطعی با Ground Truth — `de_mirage` همراه با Knife + Half + OT):**  
   `/demo-extractor/tests/fixtures/mirage_ot_reference.parsed.json`  
   - **مشخصات:** ۲۹ راند (۱ راند نایف + ۲۴ راند عادی + ۴ راند OT)، امتیاز واقعی `15:13` (`team:initial-ct` برنده)، ۲۴ ردیف مسیر نارنجک برای **۶ پرتاب یکتا**، کلاچ `1v2` بازیکن `101` در راند پیستول اول، مرگ زودهنگام زیر ۲۰ ثانیه، راندهای `pistol`/`eco`/`force`/`full_buy` و مختصات `de_mirage`.
3. **نمونهٔ مرجع ۳ (قطعی حالت دادهٔ ناقص — `de_inferno` بدون `shots` و `round_economy`):**  
   `/demo-extractor/tests/fixtures/inferno_regulation_reference.parsed.json`  
   - **مشخصات:** ۲۰ راند عادی (`13:7` برای `team:initial-ct`) روی `de_inferno`، آرایه‌های خالی `shots: []` و `round_economy: []` برای تست رفتار صادقانهٔ `null` و `unavailable`.

---

## ۳. خط مبنای ثبت‌شدهٔ فعلی (Baseline Snapshot — پیش از فاز ۱)

| نمونهٔ تست | وضعیت فعلی خروجی | موارد پاس‌شده در خط مبنا | کاستی‌ها و باگ‌های کشف‌شده در خط مبنا |
| :--- | :--- | :--- | :--- |
| **نمونه ۱: `Nuke` واقعی (`cs2-match-dossier v2.0.0`)** | قابل خواندن در مسیر legacy `server.js` (`computeDossierCoachingInsights`) | امتیاز نهایی (`15:14`)، ۲۹ راند و لیست ۱۰ بازیکن درست است. | در راند ۱ تیک‌ها همگی `7170` (`duration_seconds_live: 0`)، `economy_by_side: []` خالی، `shots_by_weapon` شامل چاقو و نارنجک در آمار تیراندازی، و نبود شاخص‌های کلاچ، ۵v۴، اکونومی، `side_splits` و `area_callout`. |
| **نمونه ۲: `Mirage` OT + Knife (`node_pipeline.mjs v0.3.0`)** | `overview v1.1.0` + `deep v1.0.0`، `quality.status: valid` | امتیاز نهایی `15:13` درست؛ `grenade_throws: 6` (روی این ورودی تمیز با `entity_id` ثابت درست گروه‌بندی شد). | **باگ ۱:** در `teams[0].side_by_half` به‌خاطر وجود راند نایف، `half` دچار شیفت شد (`[{half:1,side:'CT'},{half:2,side:'CT'},{half:3,side:'T'},{half:4,side:'T'}]`).<br>**باگ ۲:** `pistol_rounds_won` برای تیم ۱ فقط `1` ثبت شد چون شرط ثابت `rn === 1 \|\| rn === 13` وجود راند نایف را در نظر نگرفته است.<br>**باگ ۳:** `economy_coverage` با وجود کامل بودن همهٔ ۲۸ راند غیرنایف، به‌خاطر راند نایف `'partial'` گزارش شد.<br>**کاستی:** تمام بخش‌های `v1.2.0` (`utility_summary`, `tactical_metrics`, `side_splits`, `economy_breakdown`, `weapon_stats`, `area_callout`) هنوز غایب (`false`) هستند. |
| **نمونه ۳: `Inferno` دادهٔ ناقص (`node_pipeline.mjs v0.3.0`)** | `overview v1.1.0` + `deep v1.0.0`، `quality.status: valid` | امتیاز نهایی `13:7`، `side_by_half` نیمهٔ ۱/۲ و `economy: unavailable` درست است. | **باگ ۴:** `coverage.shots` با وجود `shots: []` (`record_count: 0`) به‌اشتباه `status: 'available'` گزارش شد (`mkAvail(shots.length ? 'available' : 'available', ...)`).<br>**کاستی:** نبود بخش‌های `v1.2.0` و نبود گارد `shots_available: false` در `weapon_stats`. |
