/*!
 * MatchMind CS2 — Third-Language Translation Pack Template
 *
 * HOW TO USE:
 * 1. Copy this file to /public/i18n/locales/<code>.js (for example: tr.js, ru.js, es.js).
 * 2. Update the locale code and metadata below (nativeLabel, shortLabel, dir, bcp47, htmlLang).
 * 3. Translate every namespace mirroring "en" in /public/i18n/i18n.js.
 *    Keep every {placeholder} variable name exactly as-is (e.g. {name}, {n}, {pct}, {map}).
 * 4. Validate your file:
 *      node scripts/validate-i18n.mjs --file=public/i18n/locales/<code>.js
 * 5. Activate in the app:
 *      - Add <script src="/i18n/locales/<code>.js"></script> right after /i18n/i18n.js in Index.html
 *      - Add '/i18n/locales/<code>.js' to CORE_ASSETS and bump CACHE_NAME in public/sw.js
 *      - Register server-side strings via registerServerLocale('<code>', ...) in server.js
 *      - Allow '<code>' in firestore.rules preferredLocale validation if users should persist it
 *
 * NOTE: This template file is intentionally NOT loaded by Index.html so it does not add
 * an incomplete language to the live language switcher.
 */
(function registerTemplateLocale(globalRef) {
  const i18n = globalRef && globalRef.CS2I18n ? globalRef.CS2I18n : null;
  if (!i18n || typeof i18n.registerLocale !== 'function') return;

  // Example configuration for Turkish (tr). Replace with your target locale code.
  i18n.registerLocale(
    'tr',
    {
      nativeLabel: 'Türkçe',
      shortLabel: 'TR',
      dir: 'ltr', // Use 'rtl' for right-to-left languages (e.g., 'ar', 'ur', 'he')
      bcp47: 'tr-TR',
      htmlLang: 'tr',
    },
    {
      // --- Shell & Branding (keep brand name "MatchMind CS2") ---
      meta: {
        title: 'MatchMind CS2',
        description: 'Personal Counter-Strike 2 analytics with .dem parsing, private Google Drive storage, and a rank-calibrated AI coach.',
      },
      brand: {
        title: 'MatchMind CS2',
        // Copy remaining keys from "en" in /public/i18n/i18n.js:
        // subtitle, logoAlt, returnTitle
      },
      loader: {
        ariaLabel: 'Yükleniyor...',
      },
      lang: {
        // switchAria, switchedToast, label
      },
      workspace: {
        // ariaLabel, personal, personalShort, public, publicShort
      },
      community: {
        // bannerTitle, bannerDesc, badge, readOnlyBadge, metaCounts, ctaPersonal,
        // ctaStart, ctaSample, subnavAria, subnavDraft, subnavPlayers, subnavMatches,
        // subnavTeams, readOnlyHint, balancerReadOnlyHint, balancerReadOnlySaveLabel, ...
      },
      nav: {
        // desktopAria, mobileAria, backToLobbyTitle, backToLobby, ...
      },
      header: {
        // installApp, adminTitle, adminPanel, ...
      },
      authMenu: {
        // Copy all 17 keys from "en"
      },
      lobbyLink: {
        // Copy all 13 keys from "en"
      },
      footer: {
        // about, privacy, adminLink, summary, tagline
      },

      // --- Public Entry, Sample Match & Onboarding ---
      entry: {
        // Copy all 68 keys from "en"
      },
      sample: {
        // Copy all 91 keys from "en"
      },
      onboarding: {
        // Copy all 66 keys from "en"
      },
      profileCalib: {
        // Copy all 10 keys from "en"
      },
      demoMatch: {
        // Copy all 10 keys from "en"
      },

      // --- Shared Helpers, Auth & PWA ---
      common: {
        // Copy all 9 keys from "en"
      },
      shellExtra: {
        // Copy all 33 keys from "en"
      },
      authFlow: {
        // Copy all 11 keys from "en"
      },
      pwa: {
        // Copy all 34 keys from "en"
      },

      // --- Personal Workspace, Demo Pipeline, Drive & AI Coach ---
      personal: {
        // Copy all 109 keys from "en"
      },
      demoLog: {
        // Copy all 128 keys from "en"
      },
      ocr: {
        // Copy all 44 keys from "en"
      },
      archive: {
        // Copy all 71 keys from "en"
      },
      drive: {
        // Copy all 160 keys from "en"
      },
      account: {
        // Copy all 68 keys from "en"
      },
      coach: {
        // Copy all 81 keys from "en"
      },
      chat: {
        // Copy all 306 keys from "en"
      },
      goal: {
        // Copy all 81 keys from "en"
      },

      // --- Creator's 5v5 Friendly Lobby Showcase ---
      lobbyUi: {
        // Copy all 418 keys from "en"
        // Keep team/category/player names dynamic from data (do not hardcode team names).
      },
      radar: {
        // Copy all 50 keys from "en"
      },
    }
  );
})(typeof window !== 'undefined' ? window : globalThis);
