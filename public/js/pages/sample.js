/* CS2 Coach Standalone Live Sample Viewer (/sample)
 * Interactive 5-tab demo replay inspector backed by /api/sample-match
 * with CS2RadarMap integration, EN/FA switching, and ZERO Gemini calls.
 */
(() => {
  'use strict';

  const LOCALE_STORAGE_KEY = 'cs2_locale_v1';
  const AUTH_INTENT_KEY = 'cs2_auth_intent';
  const ALLOWED_TABS = new Set(['overview', 'sides', 'radar', 'weapons', 'coach']);

  const SHELL_COPY = {
    en: {
      skipLink: 'Skip to main content',
      homeLabel: 'Home',
      crumbCurrent: 'Live Sample',
      navFeatures: 'Features',
      navSample: 'Live Sample',
      navPrivacy: 'Privacy & BYOK',
      navShowcase: '5v5 Showcase',
      navSignIn: 'Sign in',
      ctaPrimary: 'Start Free with Google',
      bannerTag: 'Live Sample (Read-Only)',
      bannerText:
        'Real de_mirage overtime replay (15:13 · 28 live rounds) — deterministic metrics & pre-computed coach (0 Gemini calls).',
      ssrHeroSub: '28 live rounds · Overtime · 64 tick · Zero AI quota',
      ctaH2: 'Ready to analyze your own demos?',
      ctaDesc:
        'Sign in with Google, upload .dem or .dem.bz2 replays, and store private match archives inside your own Google Drive.',
      ctaBtn: 'Sign in with Google',
      footerTagline: 'Deterministic CS2 demo analytics, 2D radar heatmaps & rank-calibrated AI coaching.',
      footerColProduct: 'Product',
      footerLiveSample: 'Live Sample',
      footerDemoAnalyzer: 'Demo Analyzer',
      footerRadar: '2D Radar Heatmap',
      footerBench: 'Rank Benchmarks',
      footerColCommunity: 'Community & Help',
      footerShowcase: '5v5 Showcase',
      footerAbout: 'About',
      footerPrivacy: 'Privacy Policy',
      footerColAccount: 'Account',
      footerSignIn: 'Sign in with Google',
      footerUpload: 'Upload Demo',
      footerAdmin: 'Admin',
      footerBottomNote: 'Google Drive drive.file scope · Optional encrypted BYOK',
      fontsHref:
        'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500;600;700&family=Space+Grotesk:wght@600;700&display=swap',
    },
    fa: {
      skipLink: 'رفتن به محتوای اصلی',
      homeLabel: 'خانه',
      crumbCurrent: 'نمونه زنده',
      navFeatures: 'امکانات',
      navSample: 'نمونه زنده',
      navPrivacy: 'حریم خصوصی و BYOK',
      navShowcase: 'ویترین ۵v۵',
      navSignIn: 'ورود',
      ctaPrimary: 'شروع رایگان با گوگل',
      bannerTag: 'نمونهٔ زنده (فقط‌خواندنی)',
      bannerText:
        'دموی واقعی de_mirage (اضافه‌وقت ۱۵:۱۳ · ۲۸ راند زنده) — آمارها قطعی و پاسخ‌های مربی ازپیش‌آماده و بدون مصرف سهمیه Gemini هستند.',
      ssrHeroSub: '۲۸ راند زنده · اضافه‌وقت · تیک‌ریت ۶۴ · صفر مصرف سهمیه AI',
      ctaH2: 'آمادهٔ تحلیل دموهای خودتان هستید؟',
      ctaDesc:
        'با گوگل وارد شوید، فایل‌های .dem یا .dem.bz2 را آپلود کنید و آرشیو بازی‌ها را درون Google Drive شخصی خود نگه دارید.',
      ctaBtn: 'شروع با گوگل',
      footerTagline: 'تحلیل قطعی دمو CS2، رادار ۲بعدی و مربی هوش مصنوعی متناسب با رنک شما.',
      footerColProduct: 'محصول',
      footerLiveSample: 'نمونه زنده',
      footerDemoAnalyzer: 'تحلیلگر دمو',
      footerRadar: 'رادار ۲بعدی',
      footerBench: 'معیارهای رنک',
      footerColCommunity: 'جامعه و راهنما',
      footerShowcase: 'ویترین ۵v۵',
      footerAbout: 'درباره ما',
      footerPrivacy: 'حریم خصوصی',
      footerColAccount: 'حساب کاربری',
      footerSignIn: 'ورود با گوگل',
      footerUpload: 'آپلود دمو',
      footerAdmin: 'مدیریت',
      footerBottomNote: 'اسکوپ محدود Google Drive (drive.file) · کلید رمزنگاری‌شدهٔ BYOK',
      fontsHref:
        'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Vazirmatn:wght@400;500;600;700;800&display=swap',
    },
  };

  const state = {
    locale: 'en',
    loading: false,
    error: '',
    data: null,
    tab: 'overview',
    focusPlayerId: 'steam:101',
    activeQaId: 'turning-point',
    zoneFocus: null,
    radarView: {
      focusScope: 'match',
      levelFilter: 'all',
      layers: {
        kills: true,
        deaths: true,
        bomb_plants: true,
        utility: true,
      },
      selectedZone: '',
      selectedEventType: 'all',
      hoveredZone: '',
    },
  };

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function t(key, vars) {
    if (window.CS2I18n && typeof window.CS2I18n.t === 'function') {
      return window.CS2I18n.t(key, vars);
    }
    return key;
  }

  function fmtPct(v) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
    return `${Number(v).toFixed(1).replace(/\.0$/, '')}%`;
  }

  function fmtNum(v, digits = 0) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
    return Number(v).toFixed(digits).replace(/\.0+$/, '');
  }

  function toPersianDigitsStr(str) {
    return String(str ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  }

  function fmtDigits(rootEl) {
    if (state.locale !== 'fa' || !rootEl || typeof document.createTreeWalker !== 'function') return;
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest('script, style, svg, code, .entity-name-ltr, .sample-map-title')) continue;
      nodes.push(node);
    }
    nodes.forEach((node) => {
      const next = toPersianDigitsStr(node.nodeValue);
      if (next !== node.nodeValue) node.nodeValue = next;
    });
  }

  function statusLabel(st) {
    if (st === 'available' || st === 'complete') return t('sample.statusAvailable');
    if (st === 'partial' || st === 'limited') return t('sample.statusPartial');
    if (st === 'not_requested') return t('sample.statusNotRequested');
    return t('sample.statusUnavailable');
  }

  function resolveInitialLocale() {
    const params = new URLSearchParams(window.location.search);
    const qLang = (params.get('lang') || params.get('locale') || '').trim().toLowerCase();
    const explicit = qLang === 'fa' || qLang === 'en' ? qLang : '';

    if (window.CS2I18n && typeof window.CS2I18n.init === 'function') {
      const res = window.CS2I18n.init({
        urlLocale: explicit || undefined,
      });
      state.locale = res?.locale === 'fa' ? 'fa' : 'en';
      return state.locale;
    }

    const ssrLoc = document.documentElement.getAttribute('data-ssr-locale');
    state.locale = explicit || (ssrLoc === 'fa' ? 'fa' : 'en');
    return state.locale;
  }

  function ensureLocaleFontLoaded(loc) {
    const copy = SHELL_COPY[loc] || SHELL_COPY.en;
    const links = Array.from(document.querySelectorAll('head link[rel="stylesheet"]'));
    const hasMatch = links.some((lnk) => lnk.href === copy.fontsHref);
    if (hasMatch) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = copy.fontsHref;
    document.head.appendChild(link);
  }

  function syncShellLocale(loc) {
    const resolved = loc === 'fa' ? 'fa' : 'en';
    const copy = SHELL_COPY[resolved];
    const isFa = resolved === 'fa';

    document.documentElement.setAttribute('lang', resolved);
    document.documentElement.setAttribute('dir', isFa ? 'rtl' : 'ltr');
    ensureLocaleFontLoaded(resolved);

    const hrefMap = {
      home: isFa ? '/fa' : '/',
      features: isFa ? '/fa#features' : '/#features',
      privacyAnchor: isFa ? '/fa#data-privacy' : '/#data-privacy',
      demoAnalyzer: isFa ? '/fa/cs2-demo-analyzer' : '/cs2-demo-analyzer',
      radar: isFa ? '/fa/cs2-radar-heatmap' : '/cs2-radar-heatmap',
      bench: isFa ? '/fa/cs2-rank-benchmarks' : '/cs2-rank-benchmarks',
    };

    document.querySelectorAll('[data-sample-href]').forEach((el) => {
      const key = el.getAttribute('data-sample-href');
      if (key && hrefMap[key]) el.setAttribute('href', hrefMap[key]);
    });

    document.querySelectorAll('[data-sample-i18n]').forEach((el) => {
      const key = el.getAttribute('data-sample-i18n');
      if (key && Object.prototype.hasOwnProperty.call(copy, key)) {
        el.textContent = copy[key];
      }
    });

    document.querySelectorAll('.lang-btn[lang]').forEach((btn) => {
      const isCurrent = btn.getAttribute('lang') === resolved;
      btn.classList.toggle('is-active', isCurrent);
      if (isCurrent) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });
  }

  function buildRadarOverviewForSample(d, focusPlayer, focusScope) {
    if (!d || typeof d !== 'object') return d;
    if (focusScope !== 'match') return d;

    const mapKey = window.CS2RadarMap?.normalizeMapKey(d.match?.map_name || 'de_mirage') || 'de_mirage';
    const existing = d.radar_summary && typeof d.radar_summary === 'object' ? d.radar_summary : {};
    const hasSpatialCombat =
      (Array.isArray(existing.kills) && existing.kills.length > 0) ||
      (Array.isArray(existing.deaths) && existing.deaths.length > 0) ||
      (Array.isArray(existing.bomb_plants) && existing.bomb_plants.length > 0);

    if (hasSpatialCombat) return d;

    // Deterministically project verified mirage-sample callout counts onto de_mirage callout centers
    const kills = [];
    const deaths = [];
    const bombPlants = [];
    const utility = Array.isArray(existing.utility) ? existing.utility.slice() : [];
    const callouts = Array.isArray(d.callouts) ? d.callouts : [];

    callouts.forEach((c) => {
      const zoneName = String(c?.area_callout || '').trim();
      if (!zoneName || !window.CS2RadarMap?.resolveCalloutCenterPixel) return;
      const pt = window.CS2RadarMap.resolveCalloutCenterPixel(mapKey, zoneName);
      if (!pt) return;
      const kCount = Number(c.kinds?.kill) || 0;
      const dCount = Number(c.kinds?.death) || 0;
      const pCount = Number(c.kinds?.plant) || 0;
      if (kCount > 0) {
        kills.push({ radar_x: Math.max(0, pt.radar_x - 16), radar_y: pt.radar_y, count: kCount, area_callout: zoneName });
      }
      if (dCount > 0) {
        deaths.push({ radar_x: Math.min(1024, pt.radar_x + 16), radar_y: pt.radar_y, count: dCount, area_callout: zoneName });
      }
      if (pCount > 0) {
        bombPlants.push({ radar_x: pt.radar_x, radar_y: Math.max(0, pt.radar_y - 16), count: pCount, area_callout: zoneName });
      }
    });

    return {
      ...d,
      radar_summary: {
        ...existing,
        kills,
        deaths,
        bomb_plants: bombPlants,
        utility,
      },
    };
  }

  function renderRadarTabHtml(d, fp) {
    if (!window.CS2RadarMap) {
      return `<div class="sample-panel"><p class="sample-panel__hint">${esc(t('sample.loadError'))}</p></div>`;
    }
    const overviewForRadar = buildRadarOverviewForSample(d, fp, state.radarView.focusScope);
    const dataset = window.CS2RadarMap.extractMatchRadarPoints({
      overview: overviewForRadar,
      mapName: d.match?.map_name || 'de_mirage',
      focusPlayerName: fp?.display_name || '',
      focusScope: state.radarView.focusScope,
    });
    const radarHtml = window.CS2RadarMap.renderRadarComponentHtml(dataset, state.radarView, {
      radarId: 'sampleRadar',
      mode: 'single',
      subtitle: t('sample.radarSub'),
    });

    return `
      <div class="sample-panel">
        ${radarHtml}
        <p class="sample-panel__hint">${esc(t('sample.radarSourceNote'))}</p>
      </div>`;
  }

  function bindRadarEvents(container, d, fp) {
    if (!window.CS2RadarMap || state.tab !== 'radar') return;
    const host = container.querySelector('.sample-panel');
    if (!host) return;
    const overviewForRadar = buildRadarOverviewForSample(d, fp, state.radarView.focusScope);
    const dataset = window.CS2RadarMap.extractMatchRadarPoints({
      overview: overviewForRadar,
      mapName: d.match?.map_name || 'de_mirage',
      focusPlayerName: fp?.display_name || '',
      focusScope: state.radarView.focusScope,
    });

    window.CS2RadarMap.bindRadarInteractions(host, dataset, state.radarView, {
      mode: 'single',
      locale: state.locale,
      onChange: () => renderApp(),
      onScopeChange: (nextScope) => {
        state.radarView.focusScope = nextScope === 'player' ? 'player' : 'match';
        state.radarView.selectedZone = '';
        state.radarView.selectedEventType = 'all';
        state.radarView.hoveredZone = '';
        renderApp();
      },
      onAskCoach: (queryPayload) => {
        const zoneName = String(queryPayload?.radarFocus?.zoneName || state.radarView.selectedZone || '').trim();
        const zoneStats = (zoneName && dataset?.zonesSummary?.[zoneName]) || null;
        state.zoneFocus = zoneName
          ? {
              zoneName,
              eventFocus: queryPayload?.radarFocus?.eventFocus || 'all',
              kills: zoneStats?.kills ?? 0,
              deaths: zoneStats?.deaths ?? 0,
              bomb_plants: zoneStats?.bomb_plants ?? 0,
              utility: zoneStats?.utility ?? 0,
            }
          : null;
        state.tab = 'coach';
        renderApp();
      },
    });
  }

  function renderOverviewTabHtml(d, fp, teamA) {
    const players = Array.isArray(d.players) ? d.players : [];
    const fpStats = fp?.stats || {};
    const fpKd = fpStats.deaths
      ? (fpStats.kills / fpStats.deaths).toFixed(2)
      : fpStats.kills
        ? `${fpStats.kills}.00`
        : '0.00';
    const fpHs = fpStats.kills ? fmtPct((fpStats.headshot_kills / fpStats.kills) * 100) : '—';

    const rows = players
      .map((p) => {
        const s = p.stats || {};
        const kdRatio = s.deaths ? (s.kills / s.deaths).toFixed(2) : s.kills ? String(s.kills) : '0';
        const hsPct = s.kills ? fmtPct((s.headshot_kills / s.kills) * 100) : '—';
        const active = fp && p.player_id === fp.player_id;
        return `<tr class="sample-row ${active ? 'is-active' : ''}" data-action="focus-player" data-player-id="${esc(p.player_id)}" tabindex="0">
          <td><strong class="entity-name-ltr">${esc(p.display_name)}</strong>${active ? ' ✓' : ''}</td>
          <td>${esc(p.team_id === teamA.team_id ? 'CT*' : 'T*')}</td>
          <td class="sample-ltr-num">${s.kills ?? 0} / ${s.deaths ?? 0} / ${s.assists ?? 0} <span class="sample-row-sub">(${esc(kdRatio)})</span></td>
          <td class="sample-ltr-num">${fmtNum(s.adr, 1)}</td>
          <td class="sample-ltr-num">${fmtPct(s.kast_pct)}</td>
          <td class="sample-ltr-num">${esc(hsPct)}</td>
          <td class="sample-ltr-num">${s.opening_kills ?? 0} / ${s.opening_deaths ?? 0}</td>
          <td class="sample-ltr-num">${s.utility_damage ?? 0}</td>
        </tr>`;
      })
      .join('');

    return `
      <div class="sample-kpis">
        <div class="sample-kpi"><span class="sample-kpi__label">K/D (<span class="entity-name-ltr">${esc(fp?.display_name || '')}</span>)</span><b class="sample-kpi__val is-accent">${esc(fpKd)}</b></div>
        <div class="sample-kpi"><span class="sample-kpi__label">ADR</span><b class="sample-kpi__val">${fmtNum(fpStats.adr, 1)}</b></div>
        <div class="sample-kpi"><span class="sample-kpi__label">KAST</span><b class="sample-kpi__val">${fmtPct(fpStats.kast_pct)}</b></div>
        <div class="sample-kpi"><span class="sample-kpi__label">HS%</span><b class="sample-kpi__val">${esc(fpHs)}</b></div>
        <div class="sample-kpi"><span class="sample-kpi__label">${esc(t('sample.colOpen'))}</span><b class="sample-kpi__val">${fpStats.opening_kills ?? 0}/${fpStats.opening_deaths ?? 0}</b></div>
        <div class="sample-kpi"><span class="sample-kpi__label">${esc(t('sample.colUtil'))}</span><b class="sample-kpi__val">${fpStats.utility_damage ?? 0}</b></div>
      </div>

      <section class="sample-panel">
        <div class="sample-panel__head">
          <h2 class="sample-panel__title">${esc(t('sample.scoreboardTitle'))}</h2>
          <span class="sample-panel__hint">${esc(t('sample.focusHint'))}</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr>
              <th>${esc(t('sample.colPlayer'))}</th>
              <th>${esc(t('sample.colTeam'))}</th>
              <th class="col-num">${esc(t('sample.colKD'))}</th>
              <th class="col-num">${esc(t('sample.colADR'))}</th>
              <th class="col-num">${esc(t('sample.colKAST'))}</th>
              <th class="col-num">${esc(t('sample.colHS'))}</th>
              <th class="col-num">${esc(t('sample.colOpen'))}</th>
              <th class="col-num">${esc(t('sample.colUtil'))}</th>
            </tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </section>`;
  }

  function renderSidesTabHtml(fp, teamA, teamB) {
    const renderTeamSideCard = (team, label) => {
      const ct = team.side_splits?.CT || {};
      const ts = team.side_splits?.T || {};
      return `<article class="sample-subcard">
        <div class="sample-subcard__head"><span>${esc(label)}</span><span class="tnum">${team.score ?? 0}</span></div>
        <div class="sample-kv-grid">
          <div class="sample-kv"><span class="is-ct-ink">CT ${esc(t('sample.sideRounds'))}</span><b>${ct.rounds_won ?? 0}/${ct.rounds_played ?? 0}</b></div>
          <div class="sample-kv"><span class="is-t-ink">T ${esc(t('sample.sideRounds'))}</span><b>${ts.rounds_won ?? 0}/${ts.rounds_played ?? 0}</b></div>
          <div class="sample-kv"><span class="is-ct-ink">CT ${esc(t('sample.sideWinPct'))}</span><b>${fmtPct(ct.win_pct)}</b></div>
          <div class="sample-kv"><span class="is-t-ink">T ${esc(t('sample.sideWinPct'))}</span><b>${fmtPct(ts.win_pct)}</b></div>
          <div class="sample-kv"><span class="is-ct-ink">CT ${esc(t('sample.sideRetakes'))}</span><b>${ct.retakes_won ?? 0}</b></div>
          <div class="sample-kv"><span class="is-t-ink">T ${esc(t('sample.sidePostPlant'))}</span><b>${ts.post_plant_rounds_won ?? 0}</b></div>
          <div class="sample-kv"><span class="is-ct-ink">CT ${esc(t('sample.sideOpening'))}</span><b>${ct.opening_rounds_won ?? 0}</b></div>
          <div class="sample-kv"><span class="is-t-ink">T ${esc(t('sample.sideOpening'))}</span><b>${ts.opening_rounds_won ?? 0}</b></div>
        </div>
      </article>`;
    };

    const pCt = fp?.side_splits?.CT || {};
    const pT = fp?.side_splits?.T || {};

    return `
      <section class="sample-panel">
        <h2 class="sample-panel__title">${esc(t('sample.sideTeamTitle'))}</h2>
        <div class="sample-two-col">
          ${renderTeamSideCard(teamA, t('sample.teamAlpha'))}
          ${renderTeamSideCard(teamB, t('sample.teamBravo'))}
        </div>
      </section>

      <section class="sample-panel">
        <h2 class="sample-panel__title">${esc(t('sample.sidePlayerTitle', { name: fp?.display_name || '' }))}</h2>
        <div class="sample-two-col">
          <article class="sample-subcard">
            <div class="sample-subcard__head"><span class="is-ct-ink">CT Side</span><span class="tnum">${pCt.rounds_won ?? 0}/${pCt.rounds_played ?? 0}</span></div>
            <div class="sample-kv-grid">
              <div class="sample-kv"><span>${esc(t('sample.sideKillsDeaths'))}</span><b>${pCt.kills ?? 0} / ${pCt.deaths ?? 0}</b></div>
              <div class="sample-kv"><span>K/D</span><b>${pCt.kd_ratio == null ? esc(t('sample.unavailable')) : fmtNum(pCt.kd_ratio, 2)}</b></div>
              <div class="sample-kv"><span>ADR</span><b>${fmtNum(pCt.adr, 1)}</b></div>
              <div class="sample-kv"><span>KAST</span><b>${fmtPct(pCt.kast_pct)}</b></div>
              <div class="sample-kv"><span>Opening</span><b>${pCt.opening_kills ?? 0} / ${pCt.opening_deaths ?? 0}</b></div>
              <div class="sample-kv"><span>${esc(t('sample.sideClutches'))}</span><b>${pCt.clutches_won ?? 0}</b></div>
            </div>
          </article>
          <article class="sample-subcard">
            <div class="sample-subcard__head"><span class="is-t-ink">T Side</span><span class="tnum">${pT.rounds_won ?? 0}/${pT.rounds_played ?? 0}</span></div>
            <div class="sample-kv-grid">
              <div class="sample-kv"><span>${esc(t('sample.sideKillsDeaths'))}</span><b>${pT.kills ?? 0} / ${pT.deaths ?? 0}</b></div>
              <div class="sample-kv"><span>K/D</span><b>${pT.kd_ratio == null ? esc(t('sample.unavailable')) : fmtNum(pT.kd_ratio, 2)}</b></div>
              <div class="sample-kv"><span>ADR</span><b>${fmtNum(pT.adr, 1)}</b></div>
              <div class="sample-kv"><span>KAST</span><b>${fmtPct(pT.kast_pct)}</b></div>
              <div class="sample-kv"><span>Opening</span><b>${pT.opening_kills ?? 0} / ${pT.opening_deaths ?? 0}</b></div>
              <div class="sample-kv"><span>${esc(t('sample.sideClutches'))}</span><b>${pT.clutches_won ?? 0}</b></div>
            </div>
          </article>
        </div>
        <p class="sample-panel__hint">${esc(t('sample.sideLimitedNote'))}</p>
      </section>`;
  }

  function renderWeaponsEconomyTabHtml(d, fp) {
    const weps = Array.isArray(fp?.weapon_stats?.weapons) ? fp.weapon_stats.weapons : [];
    const wepRows = weps.length
      ? weps
          .map(
            (w) => `<tr>
              <td><strong class="entity-name-ltr">${esc(w.display_name || w.weapon_id)}</strong></td>
              <td class="col-num">${w.kills ?? 0}</td>
              <td class="col-num">${w.headshot_pct == null ? '—' : fmtPct(w.headshot_pct)}</td>
              <td class="col-num">${w.damage_dealt ?? 0}</td>
              <td class="col-num">${w.shots == null ? '—' : `${w.hits ?? 0} / ${w.shots}`}</td>
              <td class="col-num">${w.accuracy_proxy_pct == null ? '—' : fmtPct(w.accuracy_proxy_pct)}</td>
            </tr>`
          )
          .join('')
      : `<tr><td colspan="6" class="empty">${esc(t('sample.noWeapons'))}</td></tr>`;

    const u = fp?.utility_summary || {};
    const th = u.throws || {};
    const unusedStatus =
      u.unused_utility_on_death?.status === 'unavailable'
        ? t('sample.unavailable')
        : String(u.unused_utility_on_death?.total_unused_count ?? '—');

    const tacA = d.tactical_metrics?.by_team?.[0] || {};
    const econA = d.economy_breakdown?.by_team?.[0] || {};
    const econCats = econA.categories || {};
    const buyRows = [
      ['pistol', t('sample.buyPistol')],
      ['eco', t('sample.buyEco')],
      ['force', t('sample.buyForce')],
      ['half_buy', t('sample.buyHalf')],
      ['full_buy', t('sample.buyFull')],
    ]
      .map(([k, lbl]) => {
        const c = econCats[k] || {};
        return `<tr>
          <td><strong>${esc(lbl)}</strong></td>
          <td class="col-num">${c.rounds ?? 0}</td>
          <td class="col-num">${c.wins ?? 0}</td>
          <td class="col-num">${fmtPct(c.win_pct)}</td>
          <td class="col-num">${c.avg_equipment_value == null ? '—' : `$${Number(c.avg_equipment_value).toLocaleString()}`}</td>
        </tr>`;
      })
      .join('');

    const tps = Array.isArray(d.tactical_metrics?.turning_points) ? d.tactical_metrics.turning_points : [];
    const tpRoundSet = new Set(tps.map((x) => Number(x.round_number)));
    const tpHtml = tps
      .map(
        (tp) => `<div class="sample-tp-item">
          <div class="sample-tp-meta">
            <strong>${esc(t('sample.roundPrefix'))} ${tp.round_number} · ${esc(tp.winner_side || '')}</strong>
            <span>${esc(tp.reason || '')}</span>
            ${(tp.tags || []).length ? `<span class="sample-tp-tags">${esc(tp.tags.join(' · '))}</span>` : ''}
          </div>
          <span class="sample-swing">${esc(t('sample.swingLabel'))} ${fmtNum(tp.swing_score, 1)}</span>
        </div>`
      )
      .join('');

    const callouts = Array.isArray(d.callouts) ? d.callouts : [];
    const calloutHtml = callouts
      .map(
        (c) => `<div class="sample-callout-card">
          <strong class="entity-name-ltr">${esc(c.area_callout)}</strong>
          <span>${c.count} · ${esc(
            Object.entries(c.kinds || {})
              .map(([k, v]) => `${k}: ${v}`)
              .join(' · ')
          )}</span>
        </div>`
      )
      .join('');

    const liveRounds = (d.rounds || []).filter((r) => !r.is_knife_round);
    const roundStrip = liveRounds
      .map((r) => {
        const sideCls = String(r.winner_side || '').toLowerCase() === 'ct' ? 'is-ct' : 'is-t';
        const tpCls = tpRoundSet.has(Number(r.round_number)) ? 'is-tp' : '';
        return `<div class="sample-rnd ${sideCls} ${tpCls}" title="R${r.round_number} · ${esc(r.winner_side || '')}">${r.round_number}</div>`;
      })
      .join('');

    const cov = d.coverage || {};

    return `
      <section class="sample-panel">
        <h2 class="sample-panel__title">${esc(t('sample.weaponsTitle', { name: fp?.display_name || '' }))}</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr>
              <th>${esc(t('sample.colWeapon'))}</th>
              <th class="col-num">${esc(t('sample.colKills'))}</th>
              <th class="col-num">${esc(t('sample.colHS'))}</th>
              <th class="col-num">${esc(t('sample.colDamage'))}</th>
              <th class="col-num">${esc(t('sample.colShots'))}</th>
              <th class="col-num">${esc(t('sample.colAcc'))}</th>
            </tr></thead>
            <tbody>${wepRows}</tbody>
          </table>
        </div>
      </section>

      <section class="sample-panel">
        <h2 class="sample-panel__title">${esc(t('sample.utilityTitle', { name: fp?.display_name || '' }))}</h2>
        <div class="sample-kpis sample-kpis--4">
          <div class="sample-kpi"><span class="sample-kpi__label">${esc(t('sample.utilThrows'))}</span><b class="sample-kpi__val is-accent">${th.total ?? '—'}</b></div>
          <div class="sample-kpi"><span class="sample-kpi__label">${esc(t('sample.utilEnemyBlind'))}</span><b class="sample-kpi__val">${u.enemy_blinds ?? '—'} (${fmtNum(u.enemy_blind_duration_seconds, 1)}s)</b></div>
          <div class="sample-kpi"><span class="sample-kpi__label">${esc(t('sample.utilTeamBlind'))}</span><b class="sample-kpi__val">${u.team_blinds ?? '—'} (${fmtNum(u.team_blind_duration_seconds, 1)}s)</b></div>
          <div class="sample-kpi"><span class="sample-kpi__label">${esc(t('sample.utilHeDmg'))}</span><b class="sample-kpi__val">${u.he_damage ?? '—'}</b></div>
        </div>
        <div class="sample-kv-grid">
          <div class="sample-kv"><span>${esc(t('sample.utilFlash'))}</span><b>${th.flashbang ?? '—'} / ${th.smokegrenade ?? '—'} / ${th.hegrenade ?? '—'} / ${th.molotov_inc ?? '—'}</b></div>
          <div class="sample-kv"><span>${esc(t('sample.utilUnusedTitle'))}</span><b>${esc(unusedStatus)}</b></div>
        </div>
      </section>

      <section class="sample-panel">
        <h2 class="sample-panel__title">${esc(t('sample.roundsStripTitle'))}</h2>
        <div class="sample-rounds-strip">${roundStrip}</div>
      </section>

      <div class="sample-two-col">
        <section class="sample-panel">
          <h2 class="sample-panel__title">${esc(t('sample.econTitle'))} (${esc(t('sample.teamAlpha'))})</h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr>
                <th>${esc(t('sample.colBuyType'))}</th>
                <th class="col-num">R</th>
                <th class="col-num">W</th>
                <th class="col-num">Win%</th>
                <th class="col-num">Avg $</th>
              </tr></thead>
              <tbody>${buyRows}</tbody>
            </table>
          </div>
          <p class="sample-panel__hint">${esc(
            t('sample.specialEconSummary', {
              ecoWins: econA.eco_wins ?? 0,
              antiEco: econA.anti_eco_losses ?? 0,
              bonusW: econA.bonus_round_wins ?? 0,
              bonusA: econA.bonus_round_attempts ?? 0,
            })
          )}</p>
        </section>

        <section class="sample-panel">
          <h2 class="sample-panel__title">${esc(t('sample.tacticalTitle'))} (${esc(t('sample.teamAlpha'))})</h2>
          <div class="sample-kv-grid">
            <div class="sample-kv"><span>${esc(t('sample.manAdvLabel'))}</span><b>${tacA.man_advantage?.wins_5v4 ?? 0}/${tacA.man_advantage?.opportunities_5v4 ?? 0} (${fmtPct(tacA.man_advantage?.win_pct_5v4)})</b></div>
            <div class="sample-kv"><span>${esc(t('sample.manDisLabel'))}</span><b>${tacA.man_disadvantage?.wins_4v5 ?? 0}/${tacA.man_disadvantage?.situations_4v5 ?? 0} (${fmtPct(tacA.man_disadvantage?.win_pct_4v5)})</b></div>
            <div class="sample-kv"><span>${esc(t('sample.clutchLabel'))}</span><b>${tacA.clutches?.wins ?? 0}/${tacA.clutches?.attempts ?? 0} (${fmtPct(tacA.clutches?.win_pct)})</b></div>
            <div class="sample-kv"><span>${esc(t('sample.earlyDeathLabel'))}</span><b>${tacA.early_deaths_under_20s ?? 0}</b></div>
          </div>

          <h3 class="sample-panel__title" style="font-size:var(--fs-sm)">${esc(t('sample.coverageTitle'))}</h3>
          <div class="sample-kv-grid">
            <div class="sample-kv"><span>${esc(t('sample.covEcon'))}</span><b>${esc(statusLabel(cov.economy?.status))}</b></div>
            <div class="sample-kv"><span>${esc(t('sample.covShots'))}</span><b>${esc(statusLabel(cov.shots?.status))}</b></div>
            <div class="sample-kv"><span>${esc(t('sample.covCallouts'))}</span><b>${esc(statusLabel(cov.map_callouts?.status))}</b></div>
            <div class="sample-kv"><span>${esc(t('sample.covGrenades'))}</span><b>${esc(statusLabel(cov.grenade_throws?.status))}</b></div>
            <div class="sample-kv"><span>${esc(t('sample.covVoice'))}</span><b>${esc(statusLabel(cov.voice_comms?.status))}</b></div>
          </div>
        </section>
      </div>

      <section class="sample-panel">
        <h2 class="sample-panel__title">${esc(t('sample.turningTitle'))}</h2>
        <div class="sample-tp-list">${tpHtml}</div>
      </section>

      <section class="sample-panel">
        <h2 class="sample-panel__title">${esc(t('sample.calloutsTitle'))}</h2>
        <div class="sample-callout-grid">${calloutHtml}</div>
        <p class="sample-panel__hint">${esc(t('sample.calloutNote'))}</p>
      </section>`;
  }

  function renderCoachTabHtml(d) {
    const coachPack = d.aiCoachPreview?.[state.locale] || d.coach || d.aiCoachPreview?.en || {};
    const qaList = Array.isArray(coachPack.qa) ? coachPack.qa : [];
    const activeQa = qaList.find((q) => q.id === state.activeQaId) || qaList[0];

    const zoneBriefHtml = state.zoneFocus
      ? `<div class="sample-zone-brief" role="region" aria-label="${esc(state.zoneFocus.zoneName)}">
          <div class="sample-zone-brief__title">${esc(t('sample.zoneFocusTitle', { zone: state.zoneFocus.zoneName }))}</div>
          <div class="sample-zone-brief__stats">${esc(
            t('sample.zoneFocusSummary', {
              zone: state.zoneFocus.zoneName,
              kills: state.zoneFocus.kills,
              deaths: state.zoneFocus.deaths,
              plants: state.zoneFocus.bomb_plants,
              utility: state.zoneFocus.utility,
            })
          )}</div>
          <p class="sample-zone-brief__note">${esc(t('sample.zoneFocusZeroAi'))}</p>
        </div>`
      : '';

    return `
      ${zoneBriefHtml}
      <section class="sample-panel">
        <div class="sample-panel__head">
          <h2 class="sample-panel__title">${esc(coachPack.headline || '')}</h2>
          <span class="sample-panel__hint is-acid-ink">${esc(coachPack.badge || '')} · 0 Gemini Calls</span>
        </div>
        <p class="prose-measure">${esc(coachPack.summary || '')}</p>

        <div class="sample-two-col">
          <article class="sample-subcard">
            <strong class="is-acid-ink">${esc(t('sample.coachStrengths'))}</strong>
            <ul class="sample-list">${(coachPack.strengths || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          </article>
          <article class="sample-subcard">
            <strong class="is-t-ink">${esc(t('sample.coachImprovements'))}</strong>
            <ul class="sample-list">${(coachPack.improvements || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          </article>
        </div>

        <div class="sample-goal-box">
          <strong>${esc(t('sample.coachGoalTitle'))}</strong>
          <p>${esc(coachPack.nextMatchGoal || '')}</p>
        </div>
      </section>

      <section class="sample-panel">
        <h2 class="sample-panel__title">${esc(t('sample.coachQaTitle'))}</h2>
        <div class="sample-qa-grid">
          ${qaList
            .map(
              (q) =>
                `<button type="button" class="sample-qa-btn ${activeQa && q.id === activeQa.id ? 'is-active' : ''}" data-action="select-qa" data-qa-id="${esc(q.id)}">${esc(q.question)}</button>`
            )
            .join('')}
        </div>
        ${activeQa ? `<div class="sample-qa-answer">${esc(activeQa.answer)}</div>` : ''}
      </section>`;
  }

  function renderApp() {
    const root = document.getElementById('sample-app');
    if (!root) return;

    if (state.loading && !state.data) {
      root.innerHTML = `<div class="sample-panel"><p class="sample-panel__hint">${esc(t('sample.loading'))}</p><div class="skeleton" style="height:220px;width:100%"></div></div>`;
      fmtDigits(root);
      return;
    }

    if (state.error || !state.data) {
      root.innerHTML = `<div class="empty-state">
        <p class="empty-state__desc">${esc(state.error || t('sample.loadError'))}</p>
        <button type="button" class="btn btn--primary btn--sm" data-action="retry">${esc(t('sample.retry'))}</button>
      </div>`;
      fmtDigits(root);
      return;
    }

    const d = state.data;
    const m = d.match || {};
    const teams = Array.isArray(d.teams) ? d.teams : [];
    const teamA = teams[0] || { team_id: 'team:initial-ct', score: 15, side_splits: {} };
    const teamB = teams[1] || { team_id: 'team:initial-t', score: 13, side_splits: {} };
    const players = Array.isArray(d.players) ? d.players : [];
    const fp = players.find((p) => p.player_id === state.focusPlayerId) || players[0];

    let tabBodyHtml = '';
    if (state.tab === 'overview') tabBodyHtml = renderOverviewTabHtml(d, fp, teamA);
    else if (state.tab === 'sides') tabBodyHtml = renderSidesTabHtml(fp, teamA, teamB);
    else if (state.tab === 'radar') tabBodyHtml = renderRadarTabHtml(d, fp);
    else if (state.tab === 'weapons') tabBodyHtml = renderWeaponsEconomyTabHtml(d, fp);
    else tabBodyHtml = renderCoachTabHtml(d);

    const tabs = [
      ['overview', t('sample.tabOverview')],
      ['sides', t('sample.tabSides')],
      ['radar', t('sample.tabRadar')],
      ['weapons', t('sample.tabWeaponsEconomy')],
      ['coach', t('sample.tabCoach')],
    ];

    root.innerHTML = `
      <section class="sample-hero">
        <img class="sample-hero__bg" src="${esc(d.mapImage || '/assets/maps/mirage.webp')}" alt="${esc(m.map_name || 'de_mirage')}" width="960" height="540">
        <div class="sample-hero__top">
          <div class="sample-hero__info">
            <h1 class="sample-map-title">${esc(String(m.map_name || 'de_mirage').toUpperCase())}</h1>
            <p class="sample-meta-line">${esc(
              t('sample.metaLine', {
                rounds: m.live_rounds_count || 28,
                tick: m.tick_rate || 64,
                ver: d.contract_version || '1.2.0',
              })
            )}</p>
            ${m.knife_round_excluded ? `<p class="sample-sub-note">${esc(t('sample.knifeExcluded'))}</p>` : ''}
          </div>
          <div class="sample-scoreboard-box">
            <div class="sample-team-score">
              <span class="sample-team-score__num ${m.winner_team_id === teamA.team_id ? 'is-win' : ''}">${teamA.score ?? 15}</span>
              <span class="sample-team-score__label">${esc(t('sample.teamAlpha'))}</span>
            </div>
            <span class="sample-score-sep">:</span>
            <div class="sample-team-score">
              <span class="sample-team-score__num ${m.winner_team_id === teamB.team_id ? 'is-win' : ''}">${teamB.score ?? 13}</span>
              <span class="sample-team-score__label">${esc(t('sample.teamBravo'))}</span>
            </div>
          </div>
        </div>
        <div class="sample-focus-bar">
          <span class="sample-focus-label">${esc(t('sample.focusedPlayer'))}: <strong class="entity-name-ltr">${esc(fp?.display_name || '')}</strong></span>
          <div class="sample-player-list" role="group" aria-label="${esc(t('sample.focusedPlayer'))}">
            ${players
              .map(
                (p) =>
                  `<button type="button" class="sample-player-btn entity-name-ltr ${fp && p.player_id === fp.player_id ? 'is-active' : ''}" data-action="focus-player" data-player-id="${esc(p.player_id)}">${esc(p.display_name)}</button>`
              )
              .join('')}
          </div>
        </div>
      </section>

      <div class="sample-tabs" role="tablist" aria-label="Sample match analysis tabs">
        ${tabs
          .map(
            ([id, lbl]) =>
              `<button type="button" role="tab" aria-selected="${state.tab === id ? 'true' : 'false'}" class="sample-tab ${state.tab === id ? 'is-active' : ''}" data-action="set-tab" data-tab="${id}">${esc(lbl)}</button>`
          )
          .join('')}
      </div>

      <div role="tabpanel">
        ${tabBodyHtml}
      </div>`;

    bindRadarEvents(root, d, fp);
    fmtDigits(root);
  }

  async function loadSampleMatchData(force = false) {
    if (state.loading && !force) return;
    state.loading = true;
    state.error = '';
    if (!state.data) renderApp();

    const loc = state.locale === 'fa' ? 'fa' : 'en';
    try {
      let payload = null;
      try {
        const resp = await fetch(`/api/sample-match?lang=${encodeURIComponent(loc)}`, {
          headers: { 'X-CS2-Locale': loc },
        });
        if (resp.ok) payload = await resp.json();
      } catch {}

      if (!payload) {
        const fallback = await fetch('/sample/mirage-sample.json');
        if (!fallback.ok) throw new Error(`HTTP ${fallback.status}`);
        payload = await fallback.json();
      }

      if (payload && typeof payload.geminiCallsUsed === 'number' && payload.geminiCallsUsed !== 0) {
        payload.geminiCallsUsed = 0;
      }

      state.data = payload;
      if (payload.focusPlayerId && !force) {
        state.focusPlayerId = payload.focusPlayerId;
      }
    } catch {
      state.error = t('sample.loadError');
    } finally {
      state.loading = false;
      renderApp();
    }
  }

  function setupDrawer() {
    const drawer = document.getElementById('sample-drawer');
    const backdrop = document.getElementById('sample-drawer-backdrop');
    const openBtn = document.querySelector('[data-drawer-open]');
    const closeBtn = document.querySelector('[data-drawer-close]');
    if (!drawer || !backdrop || !openBtn) return;

    let closeTimer = null;
    let lastTrigger = null;

    const getFocusable = () =>
      Array.from(drawer.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'));

    const openDrawer = () => {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      lastTrigger = openBtn;
      backdrop.hidden = false;
      drawer.hidden = false;
      drawer.setAttribute('aria-hidden', 'false');
      openBtn.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => {
        backdrop.classList.add('is-open');
        drawer.classList.add('is-open');
        if (closeBtn) closeBtn.focus();
      });
    };

    const closeDrawer = (restore = true) => {
      if (drawer.hidden) return;
      backdrop.classList.remove('is-open');
      drawer.classList.remove('is-open');
      drawer.setAttribute('aria-hidden', 'true');
      openBtn.setAttribute('aria-expanded', 'false');
      closeTimer = setTimeout(() => {
        backdrop.hidden = true;
        drawer.hidden = true;
        closeTimer = null;
      }, 210);
      if (restore && lastTrigger) lastTrigger.focus();
    };

    openBtn.addEventListener('click', () => (drawer.classList.contains('is-open') ? closeDrawer(true) : openDrawer()));
    if (closeBtn) closeBtn.addEventListener('click', () => closeDrawer(true));
    backdrop.addEventListener('click', () => closeDrawer(true));
    drawer.addEventListener('click', (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('a[href]')) closeDrawer(false);
    });
    document.addEventListener('keydown', (ev) => {
      if (drawer.hidden || !drawer.classList.contains('is-open')) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeDrawer(true);
      } else if (ev.key === 'Tab') {
        const items = getFocusable();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    });
  }

  function bindGlobalEvents() {
    document.addEventListener('click', (ev) => {
      const target = ev.target;
      if (!target || !target.closest) return;

      // Language switch (EN <-> FA) inline without leaving /sample
      const langBtn = target.closest('.lang-btn[lang]');
      if (langBtn) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
        ev.preventDefault();
        const nextLoc = langBtn.getAttribute('lang') === 'fa' ? 'fa' : 'en';
        try {
          localStorage.setItem(LOCALE_STORAGE_KEY, nextLoc);
        } catch {}
        if (window.CS2I18n && typeof window.CS2I18n.setLocale === 'function') {
          window.CS2I18n.setLocale(nextLoc);
        }
        state.locale = nextLoc;
        syncShellLocale(nextLoc);
        try {
          window.history.replaceState(null, '', `/sample?lang=${nextLoc}`);
        } catch {}
        void loadSampleMatchData(true);
        return;
      }

      // Google Sign-In handoff to /dashboard
      const authLink = target.closest('[data-sample-auth]');
      if (authLink) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
        ev.preventDefault();
        const activeLocale = state.locale === 'fa' ? 'fa' : 'en';
        try {
          localStorage.setItem(LOCALE_STORAGE_KEY, activeLocale);
          sessionStorage.setItem(AUTH_INTENT_KEY, 'google');
        } catch {}
        window.location.assign(`/dashboard?auth=google&lang=${activeLocale}`);
        return;
      }

      // Interactive Sample App actions
      const actEl = target.closest('[data-action]');
      if (!actEl) return;
      const action = actEl.getAttribute('data-action');
      if (action === 'set-tab') {
        const next = actEl.getAttribute('data-tab');
        state.tab = ALLOWED_TABS.has(next) ? next : 'overview';
        renderApp();
        try {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        } catch {
          window.scrollTo(0, 0);
        }
        if (document.documentElement) document.documentElement.scrollTop = 0;
        if (document.body) document.body.scrollTop = 0;
      } else if (action === 'focus-player') {
        state.focusPlayerId = String(actEl.getAttribute('data-player-id') || 'steam:101');
        renderApp();
      } else if (action === 'select-qa') {
        state.activeQaId = String(actEl.getAttribute('data-qa-id') || '');
        renderApp();
      } else if (action === 'retry') {
        void loadSampleMatchData(true);
      }
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const row = ev.target && ev.target.closest ? ev.target.closest('tr[data-action="focus-player"]') : null;
      if (row) {
        ev.preventDefault();
        state.focusPlayerId = String(row.getAttribute('data-player-id') || 'steam:101');
        renderApp();
      }
    });
  }

  function bootstrap() {
    const loc = resolveInitialLocale();
    syncShellLocale(loc);
    setupDrawer();
    bindGlobalEvents();
    void loadSampleMatchData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
