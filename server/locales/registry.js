export const DEFAULT_SERVER_LOCALE = 'en';

export const SERVER_LOCALE_REGISTRY = {
  fa: {
    meta: { code: 'fa', languageName: 'Persian (Farsi)', nativeName: 'فارسی', dateLocale: 'fa-IR', dir: 'rtl' },
    messages: {
      apiNotFound: 'مسیر API یافت نشد.',
      serverError: 'خطای سرور',
      invalidAdminPin: 'کد ادمین صحیح نیست.',
      invalidMatchId: 'شناسهٔ مسابقه نامعتبر است.',
      matchNotFound: 'مسابقه مورد نظر یافت نشد.',
      turningPointFallback: 'راند چرخشی',
      rateLimitAi: 'تعداد درخواست‌های تحلیل هوشمند در دقیقه زیاد بوده است؛ چند ثانیه دیگر دوباره تلاش کنید.',
      rateLimitTools: 'تعداد درخواست‌های پردازش بیش از حد مجاز است؛ لطفاً چند لحظه بعد دوباره تلاش کنید.',
      geminiKeyMissing: 'کلید GEMINI_API_KEY در تنظیمات سرور (Settings > Secrets) ثبت نشده است.',
      geminiQuota: 'سهمیه موقت هوش مصنوعی پر شده است؛ لطفاً چند لحظه بعد دوباره امتحان کنید.',
      geminiBusy: 'سرویس هوش مصنوعی موقتاً شلوغ است یا پاسخ با تاخیر مواجه شد؛ چند لحظه بعد دوباره تلاش کنید.',
      geminiAuth: 'کلید API هوش مصنوعی معتبر نیست یا دسترسی ندارد؛ تنظیمات Secrets را بررسی کنید.',
      geminiGeneric: 'خطا در دریافت پاسخ از سرویس هوش مصنوعی؛ لطفاً دوباره تلاش کنید.',
      authRequired: 'برای دسترسی به این بخش، ابتدا وارد حساب کاربری بازیکن خود شوید.',
      sessionInvalid: 'نشست کاربری معتبر نیست یا حساب بازیکن غیرفعال شده است؛ لطفاً دوباره وارد شوید.',
      mustChangePassword: 'لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.',
      playerIdRequired: 'شناسه بازیکن الزامی است.',
      playerNotFound: 'بازیکن مورد نظر یافت نشد.',
      personalAnalysisOwnOnly: 'تحلیل بازی‌های شخصی فقط برای پروفایل خود شما مجاز است.',
      noPersonalMatchesFound: 'هیچ بازی شخصی استیم در پوشه CS2 Data (با فیلتر فعلی) یافت نشد؛ ابتدا یک بازی شخصی ثبت یا گوگل درایو را متصل کنید.',
      minOneMatchRequired: 'برای تحلیل در این منبع و فیلتر، حداقل یک مسابقه لازم است.',
      noGroupMatchesInFilter: 'برای این بازیکن در فیلتر انتخاب‌شده مسابقه‌ای ثبت نشده است؛ برای تحلیل تاکتیکی حداقل یک بازی لازم است.',
      noModelText: 'پاسخ متنی از مدل دریافت نشد.',
      analysisFailed: 'تولید تحلیل هوشمند بازیکن ناموفق بود؛ لطفاً دوباره تلاش کنید.',
      emptyChatMessage: 'متن پیام را بنویسید.',
      chatTimeout: 'زمان پاسخ‌دهی به پایان رسید؛ لطفاً سؤال را کوتاه‌تر دوباره بپرسید.',
      chatNoFinalReply: 'دستیار پس از بررسی فایل‌های دمو پاسخ نهایی تولید نکرد.',
      chatInvalidReply: 'پاسخ معتبری از دستیار دریافت نشد.',
      chatStageInit: 'در حال بررسی پرسش و تعیین دامنه منابع...',
      chatStageLoadingDemo: 'در حال خواندن و استخراج فایل دمو ({map})...',
      chatStageGathering: 'در حال جمع‌آوری و ساختاربندی داده‌های مسابقه...',
      chatStageAnalyzing: 'در حال تحلیل تاکتیکی و مربی‌گری مسابقه...',
      chatStageToolCall: 'در حال استخراج اطلاعات تکمیلی از فایل دمو ({tools})...',
      chatStageSynthesizing: 'در حال جمع‌بندی نکات و تنظیم راهکارهای بهبود...',
      toolLabelDeep: 'بررسی تیک‌ها و رویدادها',
      toolLabelCoaching: 'بررسی مربی‌گری',
      toolLabelCoachAction: 'آماده‌سازی پیشنهاد اکشن مربی',
      chatStagePreparingActions: 'در حال آماده‌سازی کارت اکشن پیشنهادی...',
      toolErrorReadDemo: 'خطا در خواندن فایل دمو',
      goalTextRequired: 'متن هدف بازی بعدی نمی‌تواند خالی باشد.',
      personalScopeAll: 'بازی‌های شخصی استیم (CS2 Data)',
      personalScopeMap: 'بازی‌های شخصی استیم · مپ: {map}',
      bothScopeBase: 'ترکیب گروهی و شخصی',
      bothScopeMap: 'ترکیب گروهی و شخصی · مپ: {map}',
      groupScopeDefault: 'مسابقات گروهی ۵v۵',
      noBaseTeam: 'بدون تیم پایه',
      noTeam: 'بدون تیم',
      unknownTeam: 'نامشخص',
      unknownPlayer: 'ناشناس',
      uncategorized: 'بدون دسته',
      tieOrUnknown: 'مساوی / نامشخص',
      allCategories: 'کل دسته‌ها',
      uncategorizedGames: 'بازی‌های بدون دسته',
      categoryLabel: 'دسته: {name}',
      allMaps: 'همه مپ‌ها',
      mapLabel: 'مپ: {name}',
      selectedCategory: 'دسته انتخابی',
      unknownCategory: 'دسته نامشخص',
      noMatchesInCategoryNotice: 'هیچ مسابقه‌ای در این دسته یافت نشد، لذا داده‌های کلی در اختیار شماست.',
      allPersonalModes: 'همه حالات شخصی',
      personalModeLabel: 'حالت شخصی: {mode}',
      personalMatchSummary: 'بازی شخصی ({mode}): {map} ({score} - {result})',
      groupMatchSummary: 'بازی گروهی #{no}: {map} ({score})',
      authRateLimit: 'تعداد تلاش‌های ورود بیش از حد مجاز است؛ چند لحظه بعد دوباره تلاش کنید.',
      badOrigin: 'درخواست از مبدأ نامعتبر رد شد.',
      firebaseConfigMissing: 'پیکربندی پروژهٔ Firebase روی سرور یافت نشد.',
      missingGoogleToken: 'توکن ورود Google ارسال نشده است.',
      invalidGoogleToken: 'توکن Google/Firebase نامعتبر یا منقضی است؛ لطفاً دوباره وارد شوید.',
      unverifiedGoogleEmail: 'نشانی ایمیل حساب Google شما باید تأییدشده باشد.',
      publicLobbyForbidden: 'این بخش صرفاً برای اعضای تأییدشدهٔ کلاب دوستانه یا ادمین قابل ویرایش است.',
      invalidRequest: 'درخواست نامعتبر است.',
      lobbyLinkEmailInvalid: 'نشانی ایمیل گوگل نامعتبر است.',
      lobbyLinkEmailTaken: 'این ایمیل گوگل قبلاً به بازیکن دیگری در کلاب متصل شده است.',
      lobbyLinkAccountRequired: 'ابتدا باید برای این بازیکن یک حساب ورود (نام کاربری و رمز پشتیبان) ساخته شود.',
      lobbyLinkPlayerNotFound: 'بازیکن مورد نظر در کلاب دوستانه یافت نشد.',
      lobbyLinkGoogleOnly: 'اتصال یا لغو اتصال جیمیل فقط برای کاربرانی که با حساب گوگل وارد شده‌اند مجاز است.',
      lobbyLinkAlreadyMember: 'حساب گوگل شما هم‌اکنون به یک بازیکن در کلاب دوستانه متصل است.',
      lobbyInviteCodeRequired: 'لطفاً کد دعوت کلاب را وارد کنید.',
      lobbyInviteInvalid: 'کد دعوت نامعتبر است، قبلاً استفاده شده یا منقضی شده است.',
      loginCredentialsRequired: 'نام کاربری و رمز عبور را وارد کنید.',
      invalidCredentials: 'نام کاربری یا رمز عبور اشتباه است.',
      accountNotFound: 'حساب کاربری این بازیکن یافت نشد.',
      enabledFlagRequired: 'وضعیت نمایش عمومی (enabled) باید مشخص شود.',
      passwordLengthInvalid: 'رمز عبور جدید باید بین ۴ تا ۱۲۸ کاراکتر باشد.',
      passwordMismatch: 'تکرار رمز عبور جدید با رمز عبور جدید مطابقت ندارد.',
      playerNameTooShort: 'نام بازیکن باید حداقل ۲ کاراکتر باشد.',
      unknownTool: 'ابزار ناشناخته: {tool}',
      demoFolderNotFound: 'پوشه دمو «{folder}» یافت نشد.',
      demoOverviewMissing: 'فایل overview/match در پوشه «{folder}» موجود نیست.',
      demoDeepMissing: 'فایل deep/raw در پوشه «{folder}» موجود نیست.',
      demoDriveTokenRequired: 'برای خواندن فایل دمو از درایو شخصی، کاربر باید ابتدا با دکمهٔ اتصال گوگل درایو متصل شود.',
      medalFartangWeekly: 'MVP هفته فرتنگ',
      medalBahareWeekly: 'MVP هفته بهاره',
      medalKdSpecialist: 'K/D Specialist هفته',
      medalAssistLeader: 'Assist Leader هفته',
      teamNumbered: 'تیم {n}',
      insufficientMatchesTrend: 'برای محاسبهٔ روند معتبر حداقل {min} مسابقه لازم است (فعلاً {total} مسابقه ثبت شده).',
      momentumImproving: 'بهبود',
      momentumDeclining: 'افت',
      momentumSteady: 'ثابت',
      medalMatchMvp: 'Match MVP',
      medalMatchHsAce: 'Headshot Ace',
      medalUtilityImpact: 'Utility Impact',
      aiProcessingError: 'خطا در پردازش هوش مصنوعی',
      personalDriveTokenExpiredNote: 'توکن گوگل درایو شخصی منقضی شده بود؛ تحلیل بر اساس آمار فهرست matches-index انجام شد.',
      chatProactiveTurningPoint: 'راند {round} یکی از نقاط عطف این بازی بود — ببینیم دقیقاً چه اتفاقی افتاد؟',
      chatProactive5v4: 'در این بازی {count} موقعیت ۵ به ۴ از دست رفته — ببینیم کجا چرخید؟',
      chatProactiveAntiEco: 'توی این بازی {count} راند آنتی‌اکو از دست رفته — می‌خوای راندش رو مرور کنیم؟',
      chatProactiveTrendDecline: 'روند اخیرت نشانه‌ای از افت داره — ببینیم روی کدوم شاخص بیشترین تغییر افتاده؟',
      chatProactiveTrendImprove: 'روند چند بازی اخیرت رو به بهبوده — می‌خوای ببینیم چی بیشتر بهتر شده؟',
      chatProactiveTopPick: 'روی {map} تو {games} بازی نرخ برد {winRate}٪ ثبت شده — پیشنهاد پیک و بن کلاب رو ببینی؟',
      chatProactiveRankGap: 'در معیار {tier} بیشترین فاصله روی {metric} است ({val} در برابر {target}) — برنامهٔ رفعش را ببینیم؟',
      chatProactiveRadarHotspot: 'بیشترین مرگ‌های ثبت‌شده‌ات روی رادار در {zone} ({map}، {count} بار) بوده — بررسیش کنیم؟',
      chatProactiveSoloPick: 'روی {map} در مچ‌های شخصی عملکرد قوی‌تری داری ({games} بازی، {winRate}٪ برد) — پیشنهاد پیک و بن Premier/FACEIT رو ببینی؟',
      aimMetricRating: 'امتیاز ایم',
      aimMetricTtd: 'زمان تا اولین دمیج (TTD)',
      aimMetricTtfs: 'زمان تا اولین شلیک (TTFS)',
      aimMetricCounterStrafe: 'دقت توقف (Counter-Strafe)',
      aimMetricCrosshair: 'پیش‌نشانه‌گیری (زاویه)',
      aimMetricSpray: 'کنترل اسپری',
      aimMetricFirstShot: 'دقت تیر اول',
      aimTelemetryUnavailable: 'متریک‌های مکانیکی ایم برای این دمو ثبت نشده است و نیازمند تحلیل دموی جدید است.',
      ttdConfidenceHigh: 'اطمینان: بالا',
      ttdConfidenceMedium: 'اطمینان: متوسط',
      ttdConfidenceLow: 'اطمینان: کم',
      ttdConfidenceUnavailable: 'اطمینان: ناموجود',
      ttdGuardUnavailable: 'سطح اطمینان TTD برابر unavailable است (کمتر از ۵ دوئل تمیز بدون مانع). هرگز دربارهٔ سرعت واکنش یا کندی/تیزی TTD بازیکن ادعای قطعی نکنید و عددی حدس نزنید.',
      ttdGuardLow: 'سطح اطمینان TTD پایین (low — فقط ۵ تا ۷ دوئل تمیز بدون spotted_by) است. هرگز نتیجه‌گیری قطعی دربارهٔ کندی یا سرعت واکنش بازیکن نکنید و فقط به‌صورت محتاطانه کمبود نمونه را یادآور شوید.',
      ttdGuardMedium: 'سطح اطمینان TTD متوسط (medium — ۸+ دوئل فیلترشده از اسموک/دیوار/فلش بدون spotted_by) است. می‌توانید به TTD و time_to_first_shot_ms استناد کنید، با اشارهٔ شفاف به نبود دادهٔ رسمی خط دید.',
      ttdGuardHigh: 'سطح اطمینان TTD بالا (high — مبتنی بر spotted_by رسمی) است. استناد مستقیم به TTD و time_to_first_shot_ms مجاز است.',
      ttdGuardLegacy: 'این دمو پیش از برچسب اطمینان نسخهٔ ۵ تحلیل شده است؛ با در نظر گرفتن تعداد دوئل‌ها با احتیاط به TTD استناد کنید.',
      ttdGuardMissing: 'دادهٔ TTD برای این پروفایل ثبت نشده است؛ هیچ ادعایی دربارهٔ سرعت واکنش مطرح نکنید.',
      hitboxDistributionTitle: 'توزیع محل اصابت (Hitbox)',
      hitboxUnavailable: 'دادهٔ تفکیک محل اصابت در این دمو ثبت نشده است.',
      hitboxZoneHead: 'سر',
      hitboxZoneChest: 'سینه',
      hitboxZoneStomach: 'شکم',
      hitboxZoneArms: 'دست‌ها',
      hitboxZoneLegs: 'پاها',
      mistakesUnavailable: 'جریان رویدادهای راندبه‌راند (deep.json) برای تشخیص قطعی اشتباهات این بازی در دسترس نیست.',
      trendChartTitle: 'نمودار روند عملکرد',
      trendChartUnavailable: 'دادهٔ کافی برای رسم نمودار روند در این بازه موجود نیست.',
      trendChartPersonalOnly: 'صرفاً از مسابقات و دموهای شخصی شما.',
      trendChartGroupOnly: 'صرفاً از تاریخچهٔ مسابقات کلاب ۵v۵.',
      trendChartNoMixNote: 'داده‌های روند شخصی و کلاب ۵v۵ هرگز با هم ترکیب نمی‌شوند.',
      radarReplayTitle: 'پخش متحرک ۲بعدی راند',
      radarReplayUnavailable: 'فریم‌های پخش زندهٔ بازیکنان برای این مسابقه ثبت نشده است.',
      radarReplayBudgetNote: 'مسیرها و اسنپ‌شات‌ها درون سقف بودجهٔ حجم بهینهٔ Google Drive ذخیره می‌شوند.',
      radarReplayTurnPointAction: 'پخش این راند در رادار',
      stratNotFound: 'استراتژی کلاب مورد نظر یافت نشد.',
      stratPayloadTooLarge: 'حجم دادهٔ استراتژی از حد مجاز (۱۵۰ کیلوبایت) بیشتر است.',
      autoSyncAuthRequired: 'برای همگام‌سازی خودکار باید ابتدا وارد حساب خود شوید.',
      autoSyncNoProvider: 'هنوز هیچ سرویس همگام‌سازی خودکاری تنظیم نشده است؛ ابتدا از بخش تنظیمات، Steam Share Code یا FACEIT را متصل کنید.',
      autoSyncQueueFull: 'صف پردازش دمو در حال حاضر پر است. لطفاً چند دقیقه دیگر دوباره تلاش کنید.',
      autoSyncDemoExpired: 'فایل بازپخش این بازی از سرورهای مبدأ منقضی شده است؛ آماری جعل نمی‌شود.',
      autoSyncSteamKeyMissing: 'کلید وب استیم (STEAM_WEB_API_KEY) روی سرور پیکربندی نشده است.',
      autoSyncFaceitKeyMissing: 'کلید FACEIT Open API (FACEIT_API_KEY) روی سرور پیکربندی نشده است.',
      autoSyncSsrfBlocked: 'لینک دمو به دلیل عدم تطابق با فهرست دامنه‌های مجاز مسدود شد.',
      autoSyncVaultInvalid: 'بستهٔ رمزنگاری‌شدهٔ همگام‌سازی نامعتبر است یا با این حساب کاربری تطابق ندارد.',
      autoSyncInvalidCode: 'قالب کد احراز هویت یا اشتراک‌گذاری مچ استیم نامعتبر است.',
      steamBansKeyMissing: 'کلید وب استیم (STEAM_WEB_API_KEY) روی سرور تنظیم نشده است؛ وضعیت بن بازیکنان جدید فعلاً بررسی نشد.',
      steamBansInvalidIds: 'حداقل یک شناسهٔ ۱۷ رقمی معتبر SteamID64 ارسال کنید.',
      steamBansUpstreamError: 'خطا در دریافت وضعیت بن از استیم؛ لطفاً کمی بعد دوباره تلاش کنید.',
      steamBansRateLimited: 'تعداد درخواست‌های بررسی بن استیم زیاد است؛ لطفاً چند لحظه بعد دوباره تلاش کنید.',
      steamBansCachedNote: 'وضعیت بن‌ها از کش موقت ۱۲ ساعتهٔ سرور بازیابی شد.',
      steamBansPartialNote: 'برخی شناسه‌های استیم هنوز در دسترس نیستند و بررسی کامل نشد.',
      frequentTeammatesTitle: 'هم‌تیمی‌های مکرر و هم‌افزایی',
      frequentTeammatesPersonalOnly: 'صرفاً از دموهای شخصی ذخیره‌شده در CS2 Data شما محاسبه می‌شود.',
      frequentTeammatesNullDeepNote: 'در دموهای فاقد deep.json، آمار ترید و هم‌تیمی‌فلش خالی (null) می‌ماند.',
      frequentTeammatesNoClubLeak: 'ماتریس هم‌تیمی‌های شخصی کاملاً از کلاب ۵v۵ جداست.',
      matchRatingTitle: 'امتیاز MatchMind',
      matchRatingUnavailable: 'دادهٔ کافی برای محاسبهٔ MatchMind Rating در این دمو موجود نیست.',
      matchRatingBaselineNote: 'ریتینگ ۱.۰۰-محور بر اساس ۵ ستون: تأثیرگذاری، دمیج، KAST و بقا، کیل راندی و پشتیبانی.',
      roundSwingTitle: 'نوسان راند و احتمال برد',
      roundSwingUnavailable: 'دادهٔ Round Swing برای این مسابقه ثبت نشده است (دموی قدیمی).',
      roundSwingNoMixNote: 'نوسان راند و ریتینگ شخصی هرگز با تاریخچهٔ کلاب ۵v۵ ترکیب نمی‌شوند.',
      winProbTitle: 'احتمال برد درون راند',
      trendMetricMatchRating: 'امتیاز MatchMind',
      replayAdaptive64HzNote: 'ریپلی تطبیقی ۶۴Hz با حداکثر دقت در درگیری‌های داغ و نرخ کم در لحظات آرام.',
      replayBinaryAssetLabel: 'بستهٔ فشردهٔ ریپلی (replay.bin.gz)',
      replayAssetTooLarge: 'حجم فایل فشردهٔ ریپلی بیش از سقف مجاز ۱۶ مگابایت است.',
      matchOwnershipForbidden: 'دسترسی به این مسابقه یا راند برای حساب کاربری فعلی مجاز نیست.',
      roundOutOfMatchRange: 'شمارهٔ راند ({round}) خارج از بازهٔ راندهای ثبت‌شدهٔ مسابقه (۱ تا {max}) است.',
      clubLeakBlocked: 'دسترسی یا ارجاع به داده‌های کلاب ۵v۵ در فضای شخصی مجاز نیست.',
      coachActionProposalOnly: 'این پیشنهاد صرفاً تا زمان تأیید صریح شما نمایش داده می‌شود و هیچ داده‌ای به‌صورت خودکار ذخیره نمی‌شود.',
      coachActionLimitReached: 'سقف مجاز پیشنهاد ابزار در هر پیام (حداکثر {max} مورد) اعمال شد.',
      coachActionInvalidArgs: 'پارامترهای ابزار پیشنهادی نامعتبر بودند و رد شدند.',
      coachActionConfirmedOnly: 'ثبت تغییرات فقط پس از تأیید دستی کاربر مجاز است.',
      providerPartnerKeyMissing: 'اتصال مستقیم {provider} نیازمند کلید رسمی شریک ({envKey}) است؛ تا آن زمان می‌توانید فایل دمو را به‌صورت دستی با برچسب {provider} آپلود کنید.',
      providerManualImportOnly: '{provider} فعلاً API عمومی رسمی ندارد و فقط با آپلود دستی فایل دمو (بدون اسکرپینگ ناپایدار) پشتیبانی می‌شود.',
      providerSsrfHostBlocked: 'لینک دمو برای {provider} مسدود شد؛ دامنه در فهرست سفید رسمی HTTPS این سرویس نیست.',
      syncWebhookSecretMissing: 'کلید امضای وب‌هوک FACEIT روی سرور تنظیم نشده است.',
      syncWebhookInvalidSig: 'امضای HMAC وب‌هوک نامعتبر یا منقضی شده است.',
      syncWebhookDuplicateSkipped: 'این رویداد وب‌هوک قبلاً پردازش شده و دانلود تکراری انجام نشد.',
      clubScoutingTitle: 'اسکاوتینگ حریف کلاب ۵v۵',
      clubScoutingInsufficient: 'برای اسکاوتینگ این تیم یا بازیکن حداقل {min} مسابقهٔ ثبت‌شده در کلاب ۵v۵ لازم است.',
      personalScoutingNoClubLeak: 'اسکاوتینگ شخصی صرفاً از دموهای CS2 Data خود کاربر محاسبه می‌شود و کاملاً از کلاب ۵v۵ جداست.',
      adminOnlyForbidden: 'دسترسی به این بخش صرفاً برای مدیریت سیستم مجاز است.',
      clubMatchNotFound: 'مسابقهٔ کلاب ۵v۵ یافت نشد یا شما در آن حضور نداشته‌اید.',
      clubDemoNotFound: 'فایل دمو برای این مسابقهٔ کلاب ۵v۵ موجود نیست.',
      clubBadge: 'کلاب 5v5',
    },
  },
  en: {
    meta: { code: 'en', languageName: 'English', nativeName: 'English', dateLocale: 'en-US', dir: 'ltr' },
    messages: {
      apiNotFound: 'API route not found.',
      serverError: 'Server error',
      invalidAdminPin: 'Invalid admin PIN.',
      invalidMatchId: 'Invalid match ID.',
      matchNotFound: 'Requested match was not found.',
      turningPointFallback: 'Turning point round',
      rateLimitAi: 'Too many AI requests per minute; please try again in a few seconds.',
      rateLimitTools: 'Too many processing requests; please wait a moment and try again.',
      geminiKeyMissing: 'GEMINI_API_KEY is not configured in server Settings > Secrets.',
      geminiQuota: 'Temporary AI quota reached; please try again shortly.',
      geminiBusy: 'The AI service is temporarily busy or timed out; please try again shortly.',
      geminiAuth: 'The AI API key is invalid or lacks permission; please check Settings > Secrets.',
      geminiGeneric: 'Failed to get a response from the AI service; please try again.',
      authRequired: 'Please sign in to your player account to access this feature.',
      sessionInvalid: 'Your session is invalid or the player account is inactive; please sign in again.',
      mustChangePassword: 'Please change your temporary password first.',
      playerIdRequired: 'Player ID is required.',
      playerNotFound: 'Requested player was not found.',
      personalAnalysisOwnOnly: 'Personal match analysis is only permitted for your own profile.',
      noPersonalMatchesFound: 'No personal Steam matches were found in the CS2 Data folder for the current filter; log a personal match or connect Google Drive first.',
      minOneMatchRequired: 'At least one match is required for analysis in this source and filter.',
      noGroupMatchesInFilter: 'No matches recorded for this player in the selected filter; at least one match is required for tactical analysis.',
      noModelText: 'No text response was received from the model.',
      analysisFailed: 'Failed to generate player AI analysis; please try again.',
      emptyChatMessage: 'Please enter a message.',
      chatTimeout: 'Response timed out; please try asking a shorter question.',
      chatNoFinalReply: 'The assistant did not produce a final reply after inspecting the demo files.',
      chatInvalidReply: 'No valid response was received from the assistant.',
      chatStageInit: 'Analyzing question and resolving data scope...',
      chatStageLoadingDemo: 'Reading and extracting match demo ({map})...',
      chatStageGathering: 'Gathering and structuring match metrics...',
      chatStageAnalyzing: 'Running tactical & coaching analysis...',
      chatStageToolCall: 'Extracting deeper demo details ({tools})...',
      chatStageSynthesizing: 'Synthesizing insights and actionable takeaways...',
      toolLabelDeep: 'ticks & events',
      toolLabelCoaching: 'coaching metrics',
      toolLabelCoachAction: 'coaching action proposal',
      chatStagePreparingActions: 'Preparing suggested action cards...',
      toolErrorReadDemo: 'Failed to read demo file',
      goalTextRequired: 'Next-match goal text cannot be empty.',
      personalScopeAll: 'Personal Steam Matches (CS2 Data)',
      personalScopeMap: 'Personal Steam Matches · Map: {map}',
      bothScopeBase: 'Group 5v5 + Personal Steam',
      bothScopeMap: 'Group 5v5 + Personal Steam · Map: {map}',
      groupScopeDefault: 'Group 5v5 Matches',
      noBaseTeam: 'No base team',
      noTeam: 'No team',
      unknownTeam: 'Unknown',
      unknownPlayer: 'Unknown',
      uncategorized: 'Uncategorized',
      tieOrUnknown: 'Tie / Unknown',
      allCategories: 'All Categories',
      uncategorizedGames: 'Uncategorized Matches',
      categoryLabel: 'Category: {name}',
      allMaps: 'All Maps',
      mapLabel: 'Map: {name}',
      selectedCategory: 'Selected Category',
      unknownCategory: 'Unknown Category',
      noMatchesInCategoryNotice: 'No matches were found in this category, so overall data is provided instead.',
      allPersonalModes: 'All Personal Modes',
      personalModeLabel: 'Personal Mode: {mode}',
      personalMatchSummary: 'Personal match ({mode}): {map} ({score} - {result})',
      groupMatchSummary: 'Group match #{no}: {map} ({score})',
      authRateLimit: 'Too many sign-in attempts; please wait a moment and try again.',
      badOrigin: 'Request rejected due to invalid origin.',
      loginCredentialsRequired: 'Please enter both username and password.',
      invalidCredentials: 'Invalid username or password.',
      accountNotFound: 'Account for this player was not found.',
      enabledFlagRequired: 'Public visibility flag (enabled) is required.',
      passwordLengthInvalid: 'New password must be between 4 and 128 characters.',
      passwordMismatch: 'Password confirmation does not match the new password.',
      playerNameTooShort: 'Player name must be at least 2 characters.',
      unknownTool: 'Unknown tool: {tool}',
      demoFolderNotFound: 'Demo folder "{folder}" was not found.',
      demoOverviewMissing: 'No overview/match file found in demo folder "{folder}".',
      demoDeepMissing: 'No deep/raw file found in demo folder "{folder}".',
      demoDriveTokenRequired: 'To read demo files from personal Google Drive, the user must first connect their Google Drive.',
      medalFartangWeekly: 'Fartang Weekly MVP',
      medalBahareWeekly: 'Bahare Weekly MVP',
      medalKdSpecialist: 'Weekly K/D Specialist',
      medalAssistLeader: 'Weekly Assist Leader',
      teamNumbered: 'Team {n}',
      insufficientMatchesTrend: 'At least {min} matches are required to compute a valid trend (currently {total} recorded).',
      momentumImproving: 'Improving',
      momentumDeclining: 'Declining',
      momentumSteady: 'Steady',
      medalMatchMvp: 'Match MVP',
      medalMatchHsAce: 'Headshot Ace',
      medalUtilityImpact: 'Utility Impact',
      aiProcessingError: 'AI processing error.',
      personalDriveTokenExpiredNote: 'Your personal Google Drive token expired; the analysis used your cached matches-index stats.',
      chatProactiveTurningPoint: 'Round {round} was one of the turning points in this match — want to see what happened?',
      chatProactive5v4: 'You dropped {count} 5v4 man-advantage rounds in this match — want to see where it slipped?',
      chatProactiveAntiEco: 'There were {count} anti-eco losses in this match — want to review those rounds?',
      chatProactiveTrendDecline: 'Your recent form shows signs of a dip — want to see which metric changed most?',
      chatProactiveTrendImprove: 'Your recent form is trending upward — want to see what improved most?',
      chatProactiveTopPick: 'On {map}, a {winRate}% win rate is recorded across {games} matches — want to see lobby pick/ban advice?',
      chatProactiveRankGap: 'Against {tier}, your biggest gap is {metric} ({val} vs {target}) — want a targeted fix plan?',
      chatProactiveRadarHotspot: 'Most of your logged radar deaths happened in {zone} ({map}, {count}x) — want to break down why?',
      chatProactiveSoloPick: 'On {map}, your personal win rate leads at {winRate}% ({games} matches) — want your Premier/FACEIT pick/ban breakdown?',
      firebaseConfigMissing: 'Firebase project configuration is not available on the server.',
      missingGoogleToken: 'Google ID token is required.',
      invalidGoogleToken: 'Your Google/Firebase ID token is invalid or expired; please sign in again.',
      unverifiedGoogleEmail: 'Your Google account email address must be verified.',
      publicLobbyForbidden: 'Only verified community lobby members or admins can modify lobby data.',
      invalidRequest: 'Invalid request payload.',
      lobbyLinkEmailInvalid: 'Please enter a valid Google email address.',
      lobbyLinkEmailTaken: 'This Google email is already linked to another lobby player.',
      lobbyLinkAccountRequired: 'Create a lobby player account (backup username & password) for this player first.',
      lobbyLinkPlayerNotFound: 'The requested lobby player was not found.',
      lobbyLinkGoogleOnly: 'Linking or unlinking a Google email requires a verified Google sign-in session.',
      lobbyLinkAlreadyMember: 'Your Google account is already linked to a lobby player.',
      lobbyInviteCodeRequired: 'Please enter your lobby invite code.',
      lobbyInviteInvalid: 'This invite code is invalid, already used, or expired.',
      aimMetricRating: 'Aim Rating',
      aimMetricTtd: 'Time to Damage (TTD)',
      aimMetricTtfs: 'Time to First Shot (TTFS)',
      aimMetricCounterStrafe: 'Counter-Strafe %',
      aimMetricCrosshair: 'Crosshair Placement',
      aimMetricSpray: 'Spray Control',
      aimMetricFirstShot: 'First-Shot Accuracy',
      aimTelemetryUnavailable: 'Aim mechanics telemetry is unavailable for this demo and requires a newly analyzed replay.',
      ttdConfidenceHigh: 'Confidence: High',
      ttdConfidenceMedium: 'Confidence: Medium',
      ttdConfidenceLow: 'Confidence: Low',
      ttdConfidenceUnavailable: 'Confidence: Unavailable',
      ttdGuardUnavailable: 'ttd_confidence is "unavailable" (<5 clean unoccluded duels). NEVER make definitive claims about reaction speed or cite any TTD figure; state honestly that clean duel sample is insufficient.',
      ttdGuardLow: 'ttd_confidence is "low" (5–7 clean duels without official spotted_by). NEVER make definitive claims calling player reaction speed slow or fast; mention only that sample confidence is too limited.',
      ttdGuardMedium: 'ttd_confidence is "medium" (8+ occlusion-filtered duels without spotted_by). You may cite TTD and time_to_first_shot_ms while noting it uses calibrated geometry without official engine spotted_by.',
      ttdGuardHigh: 'ttd_confidence is "high" (backed by official spotted_by visibility). Direct reaction-speed citations of TTD and time_to_first_shot_ms are grounded.',
      ttdGuardLegacy: 'Legacy pre-v5 demo without ttd_confidence tracking; cite TTD cautiously according to sample_ttd_duels.',
      ttdGuardMissing: 'No TTD telemetry recorded; do not make claims about reaction speed.',
      hitboxDistributionTitle: 'Hitbox Distribution',
      hitboxUnavailable: 'Hitgroup breakdown is not recorded in this demo.',
      hitboxZoneHead: 'Head',
      hitboxZoneChest: 'Chest',
      hitboxZoneStomach: 'Stomach',
      hitboxZoneArms: 'Arms',
      hitboxZoneLegs: 'Legs',
      mistakesUnavailable: 'No deep round event stream is available for deterministic mistake detection.',
      trendChartTitle: 'Performance Trend',
      trendChartUnavailable: 'Not enough recorded data to plot a trend chart in this window.',
      trendChartPersonalOnly: 'Strictly scoped to your personal matches and demos.',
      trendChartGroupOnly: 'Strictly scoped to 5v5 Club match history.',
      trendChartNoMixNote: 'Personal and 5v5 Club trend series are never merged.',
      radarReplayTitle: 'Animated 2D Round Replay',
      radarReplayUnavailable: 'Live player replay frames are not recorded for this demo.',
      radarReplayBudgetNote: 'Trajectories and snapshots stay within the Google Drive size budget.',
      radarReplayTurnPointAction: 'Play this round in radar',
      stratNotFound: 'Requested club strategy was not found.',
      stratPayloadTooLarge: 'Strategy payload exceeds the 150 KB size limit.',
      autoSyncAuthRequired: 'Authentication is required for auto-sync.',
      autoSyncNoProvider: 'No Auto-Sync provider is configured yet. Link Steam Match Share Code or FACEIT in Settings first.',
      autoSyncQueueFull: 'Demo processing queue is currently full. Please try again in a few minutes.',
      autoSyncDemoExpired: 'Replay file expired on provider servers; no stats fabricated.',
      autoSyncSteamKeyMissing: 'Steam Web API key (STEAM_WEB_API_KEY) is not configured on the server.',
      autoSyncFaceitKeyMissing: 'FACEIT API key (FACEIT_API_KEY) is not configured on the server.',
      autoSyncSsrfBlocked: 'Blocked demo URL: hostname is not in the verified CDN allowlist.',
      autoSyncVaultInvalid: 'Encrypted sync vault payload is invalid or bound to a different user.',
      autoSyncInvalidCode: 'Invalid Steam Authentication Code or Match Sharing Code format.',
      steamBansKeyMissing: 'Steam Web API key (STEAM_WEB_API_KEY) is not configured on the server; uncached players were not checked.',
      steamBansInvalidIds: 'Provide at least one valid 17-digit SteamID64.',
      steamBansUpstreamError: 'Failed to retrieve ban status from Steam; please try again shortly.',
      steamBansRateLimited: 'Too many Steam ban-check requests; please wait a moment and try again.',
      steamBansCachedNote: 'Ban statuses were served from the 12-hour server cache.',
      steamBansPartialNote: 'Some Steam profiles could not be checked right now.',
      frequentTeammatesTitle: 'Frequent Teammates & Synergy',
      frequentTeammatesPersonalOnly: 'Computed strictly from your personal CS2 Data demos.',
      frequentTeammatesNullDeepNote: 'Matches without deep.json keep trade and team-flash metrics as null.',
      frequentTeammatesNoClubLeak: 'Personal frequent teammates stay strictly isolated from the 5v5 club.',
      matchRatingTitle: 'MatchMind Rating',
      matchRatingUnavailable: 'Insufficient data to compute MatchMind Rating for this demo.',
      matchRatingBaselineNote: '1.00-centered rating across 5 pillars: Impact, Damage, KAST & Survival, Kills, and Support.',
      roundSwingTitle: 'Round Swing & Win Probability',
      roundSwingUnavailable: 'Round Swing telemetry is unavailable for this legacy demo.',
      roundSwingNoMixNote: 'Personal rating and swing telemetry are never mixed with 5v5 club history.',
      winProbTitle: 'Intra-Round Win Probability',
      trendMetricMatchRating: 'Match Rating',
      replayAdaptive64HzNote: 'Adaptive 64Hz replay captures hot combat at full tickrate while staying compact in quiet moments.',
      replayBinaryAssetLabel: 'Compressed replay bundle (replay.bin.gz)',
      replayAssetTooLarge: 'Compressed replay bundle exceeds the 16 MB safety limit.',
      matchOwnershipForbidden: 'Access to the requested match or round is not permitted for your account.',
      roundOutOfMatchRange: 'Requested round ({round}) is outside the recorded match round range (1..{max}).',
      clubLeakBlocked: 'Accessing or referencing 5v5 club entities is not permitted inside the personal workspace.',
      coachActionProposalOnly: 'This action is shown strictly as a proposal; nothing is saved until you explicitly confirm.',
      coachActionLimitReached: 'Per-message coach action tool cap (max {max}) was applied.',
      coachActionInvalidArgs: 'Proposed tool arguments were invalid and safely rejected.',
      coachActionConfirmedOnly: 'Persisting changes requires explicit user confirmation.',
      providerPartnerKeyMissing: 'Direct {provider} sync requires an official partner API key ({envKey}). Until then, upload your demo manually with the {provider} league tag.',
      providerManualImportOnly: '{provider} does not currently offer a documented public API and is supported via manual demo upload with league tagging (zero fragile scraping).',
      providerSsrfHostBlocked: 'Demo URL blocked for {provider}: hostname is not in the verified official HTTPS allowlist.',
      syncWebhookSecretMissing: 'FACEIT webhook signing secret is not configured on the server.',
      syncWebhookInvalidSig: 'Webhook HMAC signature is invalid or expired.',
      syncWebhookDuplicateSkipped: 'Duplicate webhook delivery ignored; zero duplicate download triggered.',
      clubScoutingTitle: '5v5 Club Opponent Scouting',
      clubScoutingInsufficient: 'At least {min} recorded 5v5 club matches are required to scout this target.',
      personalScoutingNoClubLeak: 'Personal opponent scouting uses only your CS2 Data demos and stays strictly isolated from the 5v5 club.',
      adminOnlyForbidden: 'Administrator privileges are required to access this endpoint.',
      clubMatchNotFound: '5v5 Club match was not found or you did not participate in it.',
      clubDemoNotFound: 'Demo archive file is not available for this 5v5 Club match.',
      clubBadge: '5v5 Club',
    },
  },
};

export function registerServerLocale(code, meta = {}, messages = {}) {
  const norm = String(code || '').trim().toLowerCase().replace(/_/g, '-');
  if (!norm) return null;
  const existing = SERVER_LOCALE_REGISTRY[norm];
  const nextMeta = {
    code: norm,
    languageName: String(meta.languageName || existing?.meta?.languageName || norm.toUpperCase()),
    nativeName: String(meta.nativeName || existing?.meta?.nativeName || norm.toUpperCase()),
    dateLocale: String(meta.dateLocale || existing?.meta?.dateLocale || norm),
    dir: String(meta.dir || existing?.meta?.dir || 'ltr').toLowerCase() === 'rtl' ? 'rtl' : 'ltr',
  };
  SERVER_LOCALE_REGISTRY[norm] = {
    meta: nextMeta,
    messages: { ...(existing?.messages || {}), ...(messages || {}) },
  };
  return nextMeta;
}

export function normalizeServerLocale(raw) {
  const cleanVal = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
  if (!cleanVal) return '';
  if (SERVER_LOCALE_REGISTRY[cleanVal]) return cleanVal;
  const base = cleanVal.split('-')[0];
  if (base && SERVER_LOCALE_REGISTRY[base]) return base;
  return '';
}

export function parseAcceptLanguageHeader(headerVal) {
  const raw = String(headerVal || '').trim();
  if (!raw) return '';
  const items = raw
    .split(',')
    .map((part, idx) => {
      const [langPart, ...params] = part.trim().split(';');
      let q = 1;
      for (const p of params) {
        const m = p.trim().match(/^q=([0-9.]+)$/i);
        if (m) {
          const parsedQ = Number(m[1]);
          if (Number.isFinite(parsedQ)) q = parsedQ;
        }
      }
      return { lang: langPart.trim(), q, idx };
    })
    .filter((item) => item.lang && item.q > 0)
    .sort((a, b) => b.q - a.q || a.idx - b.idx);
  for (const item of items) {
    const matched = normalizeServerLocale(item.lang);
    if (matched) return matched;
  }
  return '';
}

export function resolveRequestLocale(req, explicitLocale = '') {
  const direct = normalizeServerLocale(explicitLocale);
  if (direct) return direct;
  if (req && typeof req === 'object') {
    const fromBody = normalizeServerLocale(req.body?.locale);
    if (fromBody) return fromBody;
    const fromQuery = normalizeServerLocale(req.query?.locale);
    if (fromQuery) return fromQuery;
    const fromHeader = normalizeServerLocale(req.headers?.['x-cs2-locale']);
    if (fromHeader) return fromHeader;
    const fromAccept = parseAcceptLanguageHeader(req.headers?.['accept-language']);
    if (fromAccept) return fromAccept;
  }
  return DEFAULT_SERVER_LOCALE;
}

export function getServerLocaleMeta(locale = DEFAULT_SERVER_LOCALE) {
  const norm = normalizeServerLocale(locale) || DEFAULT_SERVER_LOCALE;
  return { ...(SERVER_LOCALE_REGISTRY[norm]?.meta || SERVER_LOCALE_REGISTRY[DEFAULT_SERVER_LOCALE].meta) };
}

export function formatServerDateByLocale(dateStr, locale = 'fa') {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr).slice(0, 10);
  const meta = getServerLocaleMeta(locale);
  try {
    return d.toLocaleDateString(meta.dateLocale || 'fa-IR');
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function tServer(locale, key, vars = null) {
  const norm = normalizeServerLocale(locale) || DEFAULT_SERVER_LOCALE;
  const tpl =
    SERVER_LOCALE_REGISTRY[norm]?.messages?.[key] ??
    SERVER_LOCALE_REGISTRY[DEFAULT_SERVER_LOCALE].messages[key] ??
    key;
  if (!vars || typeof vars !== 'object') return tpl;
  return String(tpl).replace(/\{([a-zA-Z0-9_.-]+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null
      ? String(vars[name])
      : match
  );
}

export const SERVER_ERROR_EXACT_TRANSLATIONS_EN = {
  'مسیر API یافت نشد.': 'API route not found.',
  'خطای سرور': 'Server error',
  'کد ادمین صحیح نیست.': 'Invalid admin PIN.',
  'شناسهٔ مسابقه نامعتبر است.': 'Invalid match ID.',
  'مسابقه مورد نظر یافت نشد.': 'Requested match was not found.',
  'تعداد درخواست‌های تحلیل هوشمند در دقیقه زیاد بوده است؛ چند ثانیه دیگر دوباره تلاش کنید.': 'Too many AI requests per minute; please try again in a few seconds.',
  'تعداد درخواست‌های پردازش بیش از حد مجاز است؛ لطفاً چند لحظه بعد دوباره تلاش کنید.': 'Too many processing requests; please wait a moment and try again.',
  'کلید GEMINI_API_KEY در تنظیمات سرور (Settings > Secrets) ثبت نشده است.': 'GEMINI_API_KEY is not configured in server Settings > Secrets.',
  'سهمیه موقت هوش مصنوعی پر شده است؛ لطفاً چند لحظه بعد دوباره امتحان کنید.': 'Temporary AI quota reached; please try again shortly.',
  'سرویس هوش مصنوعی موقتاً شلوغ است یا پاسخ با تاخیر مواجه شد؛ چند لحظه بعد دوباره تلاش کنید.': 'The AI service is temporarily busy or timed out; please try again shortly.',
  'کلید API هوش مصنوعی معتبر نیست یا دسترسی ندارد؛ تنظیمات Secrets را بررسی کنید.': 'The AI API key is invalid or lacks permission; please check Settings > Secrets.',
  'خطا در دریافت پاسخ از سرویس هوش مصنوعی؛ لطفاً دوباره تلاش کنید.': 'Failed to get a response from the AI service; please try again.',
  'بازیکن مورد نظر یافت نشد.': 'Requested player was not found.',
  'برای این بازیکن در فیلتر انتخاب‌شده مسابقه‌ای ثبت نشده است؛ برای تحلیل تاکتیکی حداقل یک بازی لازم است.': 'No matches recorded for this player in the selected filter; at least one match is required for tactical analysis.',
  'حساب کاربری بازیکن یافت نشد.': 'Player account was not found.',
  'رمز عبور فعلی اشتباه است.': 'Current password is incorrect.',
  'رمز عبور جدید نمی‌تواند با رمز فعلی یکسان باشد.': 'New password cannot be the same as your current password.',
  'برای دسترسی به این بخش، ابتدا وارد حساب کاربری بازیکن خود شوید.': 'Please sign in to your player account to access this feature.',
  'نشست کاربری معتبر نیست یا حساب بازیکن غیرفعال شده است؛ لطفاً دوباره وارد شوید.': 'Your session is invalid or the player account is inactive; please sign in again.',
  'لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.': 'Please change your temporary password first.',
  'شناسه بازیکن الزامی است.': 'Player ID is required.',
  'متن هدف بازی بعدی نمی‌تواند خالی باشد.': 'Next-match goal text cannot be empty.',
  'نام کاربری و رمز عبور را وارد کنید.': 'Please enter both username and password.',
  'نام کاربری یا رمز عبور اشتباه است.': 'Invalid username or password.',
  'حساب کاربری این بازیکن یافت نشد.': 'Account for this player was not found.',
  'وضعیت نمایش عمومی (enabled) باید مشخص شود.': 'Public visibility flag (enabled) is required.',
  'رمز عبور جدید باید بین ۴ تا ۱۲۸ کاراکتر باشد.': 'New password must be between 4 and 128 characters.',
  'تکرار رمز عبور جدید با رمز عبور جدید مطابقت ندارد.': 'Password confirmation does not match the new password.',
  'نام بازیکن باید حداقل ۲ کاراکتر باشد.': 'Player name must be at least 2 characters.',
  'فرمت تصویر نامعتبر است. لطفاً فایل PNG، JPG یا WebP انتخاب کنید.': 'Invalid image format. Please choose a PNG, JPG, or WebP file.',
  'حجم تصویر انتخاب‌شده زیاد است؛ لطفاً تصویر کوچک‌تری انتخاب کنید.': 'Selected image is too large; please choose a smaller image.',
  'اطلاعات بازیکن یافت نشد.': 'Player information was not found.',
  'تحلیل بازی‌های شخصی فقط برای پروفایل خود شما مجاز است.': 'Personal match analysis is only permitted for your own profile.',
  'هیچ بازی شخصی استیم در پوشه CS2 Data (با فیلتر فعلی) یافت نشد؛ ابتدا یک بازی شخصی ثبت یا گوگل درایو را متصل کنید.': 'No personal Steam matches were found in the CS2 Data folder for the current filter; log a personal match or connect Google Drive first.',
  'برای تحلیل در این منبع و فیلتر، حداقل یک مسابقه لازم است.': 'At least one match is required for analysis in this source and filter.',
  'پاسخ متنی از مدل دریافت نشد.': 'No text response was received from the model.',
  'تولید تحلیل هوشمند بازیکن ناموفق بود؛ لطفاً دوباره تلاش کنید.': 'Failed to generate player AI analysis; please try again.',
  'متن پیام را بنویسید.': 'Please enter a message.',
  'زمان پاسخ‌دهی به پایان رسید؛ لطفاً سؤال را کوتاه‌تر دوباره بپرسید.': 'Response timed out; please try asking a shorter question.',
  'دستیار پس از بررسی فایل‌های دمو پاسخ نهایی تولید نکرد.': 'The assistant did not produce a final reply after inspecting the demo files.',
  'پاسخ معتبری از دستیار دریافت نشد.': 'No valid response was received from the assistant.',
  'حداقل یک تصویر اسکوربورد انتخاب کنید.': 'Please select at least one scoreboard screenshot.',
  'حداکثر ۲ تصویر (صفحه اول و صفحه Cycle stats) قابل ارسال است.': 'A maximum of 2 screenshots (Standard and Cycle stats) can be uploaded.',
  'مجموع حجم تصاویر بیش از حد مجاز است (حداکثر ۱۶ مگابایت).': 'Total image size exceeds the 16 MB limit.',
  'تشخیص ساختار اسکوربورد از این تصاویر ناموفق بود.': 'Could not detect a valid scoreboard layout from these images.',
  'تعداد پردازش‌های فعال شما به حد مجاز رسیده است؛ ابتدا پردازش قبلی را تکمیل یا لغو کنید.': 'Active processing job limit reached; please finish or cancel an existing job first.',
  'حجم فایل دمو باید بین ۱ بایت تا ۶۰۰ مگابایت باشد.': 'Demo file size must be between 1 byte and 600 MB.',
  'تعداد تکه‌های آپلود دمو معتبر نیست.': 'Invalid demo upload chunk count.',
  'نشست آپلود دمو یافت نشد یا منقضی شده است.': 'Demo upload session not found or expired.',
  'محتوای تکه دمو نامعتبر است.': 'Invalid demo chunk payload.',
  'آپلود فایل دمو لغو شده است.': 'Demo file upload was cancelled.',
  'این فایل دمو در حال آپلود نیست.': 'This demo file is not currently uploading.',
  'شماره تکه آپلود دمو نامعتبر است.': 'Invalid demo upload chunk index.',
  'ترتیب تکه‌های آپلود دمو نامعتبر است.': 'Invalid demo upload chunk sequence.',
  'مجموع حجم فایل از حد مجاز بیشتر است.': 'Total file size exceeds the allowed limit.',
  'پرونده دمو یافت نشد یا منقضی شده است.': 'Demo job not found or expired.',
  'آپلود فایل دمو هنوز کامل نشده است.': 'Demo file upload is not yet complete.',
  'فایل خروجی مورد نظر یافت نشد.': 'Requested output file was not found.',
  'فایل خروجی مورد نظر روی سرور یافت نشد.': 'Requested output file was not found on the server.',
  'مقدار offset نامعتبر است.': 'Invalid offset value.',
  'مقدار length نامعتبر است.': 'Invalid length value.',
  'مقدار offset خارج از محدوده فایل است.': 'Offset is outside the file range.',
  'توکن دسترسی گوگل درایو نامعتبر یا ارسال نشده است.': 'Google Drive access token is missing or invalid.',
  'شناسهٔ پوشهٔ مقصد در گوگل درایو معتبر نیست.': 'Destination Google Drive folder ID is invalid.',
  'شناسهٔ پوشهٔ CS2 Data معتبر نیست.': 'CS2 Data folder ID is invalid.',
  'فایل‌های خروجی این دمو هنوز آماده نشده‌اند.': 'Output files for this demo are not ready yet.',
  'مسیر فایل‌های خروجی دمو معتبر نیست.': 'Demo output file paths are invalid.',
  'یکی از فایل‌های خروجی دمو روی سرور یافت نشد.': 'One of the demo output files was not found on the server.',
  'دریافت فایل دمو لغو شد.': 'Demo download was cancelled.',
  'ترکیب باقی‌مانده برای 5 مپ کامل نیست.': 'Remaining pool is incomplete for 5 maps.',
  'ترکیب باقی‌مانده برای 3 مپ کامل نیست.': 'Remaining pool is incomplete for 3 maps.',
  'تعداد بازیکنان دو تیم باید برابر و حداقل یک نفر باشد.': 'Both teams must have an equal number of players (at least 1).',
  'یک بازیکن نمی‌تواند هم‌زمان در هر دو تیم باشد.': 'A player cannot be on both teams at the same time.',
  'تیم انتخاب‌شده معتبر نیست.': 'Selected team is not valid.',
  'اکنون نوبت تیم دیگر است.': 'It is currently the other team’s turn.',
  'مپ انتخاب‌شده در استخر ۷ مپ معتبر نیست.': 'Selected map is not in the active 7-map pool.',
  'این مپ قبلاً انتخاب یا بن شده است.': 'This map has already been picked or banned.',
  'در این مرحله امکان بن وجود ندارد.': 'Banning is not allowed in this phase.',
  'در این مرحله نوبت پیک مپ نیست.': 'It is not the map-pick phase.',
  'این تیم قبلاً مپ خود را انتخاب کرده است.': 'This team has already picked its map.',
  'درخواست درفت نامعتبر است.': 'Invalid draft request.',
  'برای هر تیم باید 5 مپ یکتای معتبر ثبت شود.': 'Each team must submit 5 unique valid maps.',
  'مرحله انتخاب تمام شده است.': 'The pick phase has already ended.',
  'نوبت انتخاب تیم دیگر است.': 'It is the other team’s turn to pick.',
  'انتخاب این تیم قبلا ثبت شده است.': 'This team’s selection has already been recorded.',
  'جایگزینی در این مرحله مجاز نیست.': 'Map replacement is not allowed in this phase.',
  'یک مپ مشترک و یک مپ انتخاب‌نشده را انتخاب کنید.': 'Please select one shared map and one unpicked map.',
  'اکنون نوبت این تیم برای بن نیست.': 'It is not this team’s turn to ban.',
  'این بن ترکیب نهایی را نامتوازن می‌کند.': 'This ban would make the final map pool unbalanced.',
  'برای تنظیم رمز عبور، نام کاربری را هم وارد کنید.': 'Please also provide a username to set a password.',
  'برای ساخت حساب ورود بازیکن، رمز عبور (حداقل ۴ کاراکتر) وارد کنید.': 'Please enter a password (at least 4 characters) to create a player account.',
  'نام بازیکن را وارد کنید.': 'Please enter the player name.',
  'این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.': 'This username is already assigned to another player.',
  'بازیکن را انتخاب کنید.': 'Please select a player.',
  'درخواست از مبدأ نامعتبر رد شد.': 'Request rejected due to invalid origin.',
  'تعداد تلاش‌های ورود بیش از حد مجاز است؛ چند لحظه بعد دوباره تلاش کنید.': 'Too many sign-in attempts; please wait a moment and try again.',
  'نام کاربری باید بین ۲ تا ۴۰ کاراکتر (حروف فارسی یا انگلیسی، عدد، فاصله، نقطه، _ یا -) باشد.': 'Username must be 2–40 characters (letters, digits, spaces, dot, _, or -).',
  'رمز عبور بازیکن باید بین ۴ تا ۱۲۸ کاراکتر باشد.': 'Player password must be between 4 and 128 characters.',
  'تعداد بازیکنان در لیست کلاب یا تیم‌ها بیش از حد مجاز است.': 'Too many players in the club or team roster.',
  'فایل overview/match برای این دمو یافت نشد.': 'Overview/match file not found for this demo.',
  'لیست نقاط عطف بازی فقط در قرارداد جدید overview v1.2.0 در دسترس است.': 'Turning points list is only available in the overview v1.2.0 contract.',
  'نوع اطلاعات نامعتبر است.': 'Invalid item type.',
  'درخواست نامعتبر است.': 'Invalid request.',
  'نوع فایل درخواستی معتبر نیست.': 'Invalid file kind requested.',
  'مسابقه مورد نظر برای ویرایش پیدا نشد.': 'Match requested for editing was not found.',
  'خطا در خواندن فایل از سرور.': 'Failed to read file from server.',
  'خطا در خواندن بخش فایل از سرور.': 'Failed to read file chunk from server.',
  'خطا در پردازش هوش مصنوعی': 'AI processing error.',
  'توکن گوگل درایو شخصی منقضی شده بود؛ تحلیل بر اساس آمار فهرست matches-index انجام شد.': 'Your personal Google Drive token expired; the analysis used your cached matches-index stats.',
};

export function localizeServerMessage(rawMessage, locale = DEFAULT_SERVER_LOCALE) {
  const msg = String(rawMessage || '').trim();
  const norm = normalizeServerLocale(locale) || DEFAULT_SERVER_LOCALE;
  if (!msg) return tServer(norm, 'serverError');
  if (norm === 'fa') {
    if (msg === 'Request timed out' || msg === 'Gemini request timed out' || msg === 'Gemini chat timed out') {
      return 'زمان پاسخ‌دهی سرویس هوش مصنوعی به پایان رسید؛ لطفاً دوباره تلاش کنید.';
    }
    return msg;
  }
  if (SERVER_ERROR_EXACT_TRANSLATIONS_EN[msg]) {
    return SERVER_ERROR_EXACT_TRANSLATIONS_EN[msg];
  }
  if (msg === 'Request timed out' || msg === 'Gemini request timed out' || msg === 'Gemini chat timed out') {
    return tServer(norm, 'geminiBusy');
  }
  const imgFormatMatch = msg.match(/^فرمت تصویر شماره (\d+) معتبر نیست/);
  if (imgFormatMatch) {
    return `Screenshot #${imgFormatMatch[1]} has an invalid format. Please upload PNG, JPG, or WebP.`;
  }
  const imgSizeMatch = msg.match(/^حجم تصویر شماره (\d+) بیش از ۸ مگابایت است\.$/);
  if (imgSizeMatch) {
    return `Screenshot #${imgSizeMatch[1]} exceeds the 8 MB limit.`;
  }
  return msg;
}
