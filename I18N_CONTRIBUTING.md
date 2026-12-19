# CS2 Coach — Internationalization (`i18n`) Contributor Guide

This guide explains how to add a new language (such as Turkish `tr`, Russian `ru`, Spanish `es`, German `de`, or Arabic `ar`) to **CS2 Coach** using a single translation file, and how to validate complete key parity automatically.

> **راهنمای سریع (فارسی):**  
> برای افزودن زبان سوم (مثل ترکی، روسی یا اسپانیایی)، فقط کافی است فایل `/public/i18n/locales/template.js` را با کد زبان جدید کپی و ترجمه کنید، سپس دستور `node scripts/validate-i18n.mjs --file=public/i18n/locales/<code>.js` را اجرا کنید. تمام کلیدها و جایگاه‌های متغیر (`{name}`، `{n}` و...) به‌صورت خودکار بررسی می‌شوند.

---

## 1. How `i18n` Works in CS2 Coach

| Layer | File | Responsibility |
| :--- | :--- | :--- |
| **Client Engine** | `/public/i18n/i18n.js` | Registry (`registerLocale`, `registerMessages`), browser language auto-detection, `localStorage` persistence (`cs2_locale_v1`), `dir` (`rtl`/`ltr`) & `lang` DOM sync, `Intl` number/date formatting, and fallback lookup. |
| **Locale Packs** | `/public/i18n/locales/<code>.js` | Optional standalone pack files for additional languages (template at `/public/i18n/locales/template.js`). |
| **Server Registry** | `/server.js` (`SERVER_LOCALE_REGISTRY` & `registerServerLocale`) | Localized API error responses, match recap summaries, draft advice text, and AI coach/chatbot language instructions. |
| **Validator** | `/scripts/validate-i18n.mjs` (`npm run i18n:check`) | Verifies `fa` ↔ `en` parity, zero empty strings, `{var}` placeholder parity, zero leaked Persian characters in `en`, 100% coverage of literal `t('...')` calls in `/Index.html`, and server registry parity. |
| **Persistence Rule** | `/firestore.rules` | Validates `preferredLocale` for signed-in Google accounts (currently `['fa', 'en']`). |

---

## 2. Step-by-Step: Adding a Third Language (e.g. `tr`)

1. **Copy the starter template:**
   ```bash
   cp public/i18n/locales/template.js public/i18n/locales/tr.js
   ```
2. **Set the locale metadata:**
   - `code`: lowercase ISO 639-1 code (e.g. `'tr'`, `'ru'`, `'es'`, `'ar'`).
   - `nativeLabel`: name in the target language (e.g. `'Türkçe'`, `'Русский'`, `'Español'`).
   - `shortLabel`: 2-letter header button code (e.g. `'TR'`, `'RU'`, `'ES'`).
   - `dir`: `'ltr'` (or `'rtl'` for right-to-left scripts such as Arabic or Urdu).
   - `bcp47`: full formatting tag for `Intl.NumberFormat` / `Intl.DateTimeFormat` (e.g. `'tr-TR'`).
   - `htmlLang`: value for `<html lang="...">`.
3. **Translate every namespace** mirroring the `en` dictionary in `/public/i18n/i18n.js` (1,859 keys total across 30 namespaces — checklist in Section 3 below).
4. **Validate your translation file:**
   ```bash
   node scripts/validate-i18n.mjs --file=public/i18n/locales/tr.js
   ```
   Fix any reported missing keys or `{placeholder}` mismatches until it prints `RESULT: PASSED`.
5. **Wire the locale into the app (4 small hooks):**
   - **`/Index.html`**: add `<script src="/i18n/locales/tr.js"></script>` immediately after `<script src="/i18n/i18n.js"></script>`.
   - **`/public/sw.js`**: add `'/i18n/locales/tr.js'` to `CORE_ASSETS` and bump `CACHE_NAME` (e.g. `v18` → `v19`).
   - **`/server.js`**: register matching server messages (109 keys) via:
     ```js
     registerServerLocale(
       'tr',
       {
         languageName: 'Turkish',
         nativeName: 'Türkçe',
         dateLocale: 'tr-TR',
         dir: 'ltr',
       },
       {
         // Copy all 109 keys from SERVER_LOCALE_REGISTRY.en.messages
       }
     );
     ```
   - **`/firestore.rules`** (and `/firebase-blueprint.json`): update `data.preferredLocale in ['fa', 'en']` to include `'tr'`, then run `npm run lint` and redeploy rules.
6. **Verify end-to-end:**
   - Run `npm run i18n:check` (must print `RESULT: PASSED`).
   - Switch to the new language in the header switcher and confirm `document.documentElement.dir` and `document.documentElement.lang` update cleanly with no broken layout.

---

## 3. Complete Namespace Checklist (`fa` & `en` Baseline: 1,859 Client + 109 Server Keys)

### Shell, Branding & Navigation
- [ ] `meta` (2) — `<title>` and meta description (`CS2 Coach`)
- [ ] `brand` (4) — Brand title, logo alt, return tooltip
- [ ] `loader` (1) — Initial loading screen label
- [ ] `lang` (3) — Language switcher aria label & toast
- [ ] `workspace` (5) — Workspace switcher (`Personal` vs `Creator's 5v5 Lobby`)
- [ ] `community` (19) — Friendly lobby banner, sub-navigation & read-only showcase notices
- [ ] `nav` (18) — Desktop & mobile navigation items
- [ ] `header` (6) — Header actions (install app, admin entry)
- [ ] `authMenu` (17) — Account dropdown menu items
- [ ] `lobbyLink` (13) — Optional lobby member invite linking labels
- [ ] `footer` (5) — Footer links, summary & tagline

### Public Entry, Live Sample & Onboarding
- [ ] `entry` (68) — Landing page hero, capabilities, Google sign-in & legacy collapse
- [ ] `sample` (91) — Live zero-AI sample match viewer (`de_mirage`)
- [ ] `onboarding` (66) — 30-second CS2 profile wizard (SteamID, Premier/FACEIT, role, maps)
- [ ] `profileCalib` (10) — Calibration summary card inside account drawer
- [ ] `demoMatch` (10) — Automatic `SteamID64` player matching banner

### Shared Helpers, Auth & PWA
- [ ] `common` (9) — Generic shared UI labels
- [ ] `shellExtra` (33) — Confirm modals, RPC errors & fallback labels
- [ ] `authFlow` (11) — Login, logout, password change toasts & errors
- [ ] `pwa` (34) — Web app install prompt & offline/update notices

### Personal Workspace, Demo Pipeline, Drive & AI Coach
- [ ] `personal` (77) — Personal dashboard, KPIs, match list & empty states
- [ ] `demoLog` (128) — Demo upload/extraction status, chunked transfer & URL errors
- [ ] `ocr` (44) — Scoreboard screenshot importer
- [ ] `archive` (71) — Personal match archive & dossier viewer
- [ ] `drive` (160) — Google Drive (`CS2 Data`) sync, migration & diagnostics
- [ ] `account` (68) — Account & Drive drawer settings
- [ ] `coach` (81) — AI Coach panel, CT/T splits & calibration insights
- [ ] `chat` (306) — Interactive AI Coach chat widget, prompts & follow-ups
- [ ] `goal` (81) — Next-Match Goal tracker & evaluation card

### Creator's 5v5 Friendly Lobby Showcase
- [ ] `lobbyUi` (418) — Matches, series gallery/detail, BO3/BO5 draft room, map advice, leaderboard, player profile, teams rivalry, 5v5 team balancer & medals hall

### Server Registry (`/server.js`)
- [ ] `SERVER_LOCALE_REGISTRY` (109) — API error responses, rate-limit notices, auth/OAuth errors & AI helper messages

---

## 4. Translation Quality Rules

1. **Keep the brand name intact:** Always preserve `CS2 Coach` (do not translate it or revert to legacy names).
2. **Preserve placeholders verbatim:** Keep every `{name}`, `{n}`, `{pct}`, `{team}`, `{map}`, `{date}`, etc. identical to the `en` string. The validator rejects mismatches.
3. **Preserve CS2 terms where standard:** Terms such as `Premier`, `FACEIT`, `K/D`, `ADR`, `HS%`, `KAST`, `CT`, `T`, `MVP`, `EF`, `UD`, `DMG`, `BO3`, `BO5`, and official map names (`Mirage`, `Inferno`, `Dust II`, `Nuke`, `Ancient`, `Anubis`, `Vertigo`, `Train`, `Overpass`) usually stay recognizable.
4. **Keep user data isolated:** Never hardcode specific friendly lobby team names or player names into translation strings; those come dynamically from database records.
5. **Respect CSS logical properties:** Avoid direction-dependent arrows or wording like "on the left/right" when "start/end" or neutral wording works for both `RTL` and `LTR`.
6. **Number localization:** `normalizeDigits()` only converts digits to Persian numerals when `lang === 'fa'`. Other locales automatically use `Intl.NumberFormat` / `Intl.DateTimeFormat` with their configured `bcp47` tag.
7. **Always run `npm run i18n:check`** before committing any change to `/public/i18n/i18n.js`, `/public/i18n/locales/*.js`, `/server.js` locale strings, or `t()` calls in `/Index.html`.
