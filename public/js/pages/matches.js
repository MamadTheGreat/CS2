/* MatchMind CS2 Personal Matches Archive & 6-Tab Match Detail Controller (v2.0)
 * Routes: /matches and /matches/:id
 * Thin controller + barrel re-exporting ./matches/matches-data.js and ./matches/matches-views.js.
 * Sub-tabs: Overview | CT/T | 2D Radar | Economy & Clutches | Weapons | Match Recap
 * Strictly isolated from friendly 5v5 lobby names/data. Drive tokens stay strictly in RAM.
 */
import { get, post, rpc } from '../core/api.js';
import {
  getActivePlayer,
  getSessionToken,
  isAuthenticated,
  isLobbyMemberSession,
  isPublicUserSession,
  restoreSession,
  signInWithGoogle,
  syncClubMatches,
} from '../core/auth.js';
import {
  INSIGHTS_ANALYZER_VERSION,
  connectPersonalDrive,
  deletePersonalMatch,
  getDriveAccessToken,
  getDriveState,
  isInsightsMistakesFresh,
  isInsightsRecapFresh,
  loadMatchesIndex,
  mergeVersionedMatchInsightsCacheDoc,
  readPersonalDemoFileJson,
  readPersonalReplayBinary,
  saveMatchInsightsCacheToDrive,
  subscribeDriveState,
  updatePersonalMatch,
  upsertDriveLineup,
} from '../core/drive.js';
import { getMergedMatches, getState, removeMatch, setQuota, subscribe, upsertMatch } from '../core/state.js';
import {
  esc,
  fmtDigits,
  fmtNum,
  getLocale,
  lockBodyScroll,
  renderEmptyState,
  scrollToPageTopInstant,
  t as i18nT,
  toast,
  unlockBodyScroll,
} from '../core/ui.js';
import { openChatWithPrompt, setChatRadarFocus } from '../components/chat-widget.js';
import { buildCoachSceneContext, mergeCoachSceneContexts } from '../core/coach-scene-context.js';
import {
  applyCoachDraftToSuggestedLayer,
  buildStratSceneFromReplayMoment,
  convertCoachStratDiagramToBoardDoc,
  convertStratV1ToV2,
  preloadStratRadarAsset,
  setPendingStratBoardDraft,
} from '../components/strat-board.js';
import { addPracticeTodos } from '../components/todo-card.js';
import { mountAutoSyncBar } from '../components/auto-sync-bar.js';
import { exportMatchShareCardJpeg } from '../components/share-card-export.js';
import { computePersonalOpponentScouting } from '../components/opponent-scouting.js';
import {
  computeLobbyHealthSummary,
  getCachedLobbyHealthSnapshot,
  mountLobbyHealthCard,
  recordMatchBanResult,
  renderLobbyHealthCardHtml,
  scanLobbyHealthForMatches,
  subscribeLobbyHealth,
} from '../components/lobby-health-card.js';
import { bindHitboxInteractions } from '../components/hitbox-svg.js';
import { bindSwingChartInteractions } from '../components/swing-chart.js';
import { attachDatePicker, parseIsoYmd, toIsoYmd } from '../components/date-picker.js';
import { formatMapLabel, getMapThumbnailUrl } from '../core/maps-meta.js';
import {
  DETAIL_TABS,
  MISTAKE_SEVERITIES,
  VERDICT_POLARITIES,
  VERDICT_SCOPES,
  buildLocalFallbackRecap,
  buildIncidentFrameWindow,
  buildMistakeCoachPrompt,
  buildMistakeSceneSnapshot,
  buildMistakeStratHandoffDraft,
  buildMistakeTodoEntry,
  computePlayerHsPct,
  computeFrequentTeammatesMatrix,
  computeScoreboardRows,
  extractMatchDetailMetrics,
  extractPlayerMatchRating,
  extractMatchScoreboardSteamIds,
  extractMatchMistakesState,
  extractPlayerSteamId64,
  filterAndSortMatches,
  findDemoFocusPlayer,
  formatRoundOutcomeReason,
  formatTurningPointReason,
  getCachedFrequentTeammatesForChat,
  getMistakeStableId,
  hasDemoArchive,
  resolveTurningPointReplayJump,
  setCachedFrequentTeammates,
  sortFrequentTeammates,
  sortScoreboardRows,
} from './matches/matches-data.js';
import {
  buildMatchAuditItems,
  computeAuditCompletionStats,
  loadAuditDraft,
  resolveAuditMatchKey,
  saveAuditDraft,
} from './matches/matches-audit.js';
import {
  renderAimMechanicsSectionHtml,
  renderArchiveHtml,
  renderDetailHtml,
  renderFrequentTeammatesSectionHtml,
  renderMatchRatingCardHtml,
  renderMistakesSectionHtml,
  renderPlayerBanBadgeHtml,
} from './matches/matches-views.js';

export {
  formatMapLabel,
  getMapThumbnailUrl,
  formatTurningPointReason,
  resolveTurningPointReplayJump,
  filterAndSortMatches,
  findDemoFocusPlayer,
  computePlayerHsPct,
  computeFrequentTeammatesMatrix,
  sortFrequentTeammates,
  getCachedFrequentTeammatesForChat,
  computeScoreboardRows,
  extractPlayerSteamId64,
  extractMatchScoreboardSteamIds,
  sortScoreboardRows,
  extractMatchDetailMetrics,
  extractPlayerMatchRating,
  buildLocalFallbackRecap,
  renderAimMechanicsSectionHtml,
  renderFrequentTeammatesSectionHtml,
  renderMatchRatingCardHtml,
  renderMistakesSectionHtml,
  renderPlayerBanBadgeHtml,
  computeLobbyHealthSummary,
  renderLobbyHealthCardHtml,
  renderArchiveHtml,
  renderDetailHtml,
};

const DRIVE_JSON_CACHE = new Map();
const MATCH_INSIGHTS_CACHE = new Map(); // RAM cache keyed by matchId -> { recapByLocale, mistakesByLocale }
const BAN_STATUS_CACHE = new Map(); // In-memory only (zero browser storage)
const BAN_STATUS_CACHE_TTL_MS = 10 * 60_000;
let radarScriptPromise = null;

function ensureRadarScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.CS2RadarMap) return Promise.resolve(window.CS2RadarMap);
  if (radarScriptPromise) return radarScriptPromise;

  radarScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-cs2-radar-script]');
    if (existing && existing.dataset.radarError !== '1') {
      if (window.CS2RadarMap || existing.dataset.radarLoaded === '1') {
        resolve(window.CS2RadarMap || null);
        return;
      }
      let settled = false;
      const doneOk = () => {
        if (settled) return;
        settled = true;
        existing.dataset.radarLoaded = '1';
        resolve(window.CS2RadarMap || null);
      };
      const doneErr = () => {
        if (settled) return;
        settled = true;
        existing.dataset.radarError = '1';
        radarScriptPromise = null;
        reject(new Error('Failed to load radar engine'));
      };
      existing.addEventListener('load', doneOk, { once: true });
      existing.addEventListener('error', doneErr, { once: true });
      setTimeout(() => {
        if (!settled && window.CS2RadarMap) doneOk();
      }, 400);
      setTimeout(() => {
        if (!settled && !window.CS2RadarMap) {
          existing.dataset.radarError = '1';
          radarScriptPromise = null;
          reject(new Error('Timed out loading radar engine'));
        }
      }, 15000);
      return;
    }
    if (existing && existing.dataset.radarError === '1') {
      try {
        existing.remove();
      } catch {}
    }
    const script = document.createElement('script');
    script.src = '/radar-map.js';
    script.defer = true;
    script.setAttribute('data-cs2-radar-script', '1');
    script.onload = () => {
      script.dataset.radarLoaded = '1';
      resolve(window.CS2RadarMap || null);
    };
    script.onerror = () => {
      script.dataset.radarError = '1';
      radarScriptPromise = null;
      reject(new Error('Failed to load radar engine'));
    };
    document.head.appendChild(script);
  });

  return radarScriptPromise;
}

async function copyTextSafe(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

export async function mount(ctx) {
  const container = ctx?.container;
  if (!container) return { unmount: () => {} };

  const matchId = ctx?.params?.matchId ? String(ctx.params.matchId) : '';
  const initialTab = DETAIL_TABS.includes(String(ctx?.query?.tab || ''))
    ? String(ctx.query.tab)
    : 'overview';

  let disposed = false;
  let lastRadarDataset = null;
  let activeHitboxBinding = null;
  let activeSwingBinding = null;
  let autoSyncCtrl = null;
  let lobbyHealthCtrl = null;
  let replayLaunchBusy = false;
  const radarViewState = {
    layers: { kills: true, deaths: true, bomb_plants: true, utility: false },
    levelFilter: 'all',
    selectedZone: '',
    hoveredZone: '',
    selectedEventType: 'all',
    focusScope: 'player',
  };

  const initialBannedOnly =
    ctx?.query?.bannedOnly === '1' ||
    ctx?.query?.bannedOnly === 'true' ||
    ctx?.query?.flagged === '1';
  const rawArchiveView = String(ctx?.query?.view || '').toLowerCase();
  const initialArchiveView = !matchId && (rawArchiveView === 'teammates' || rawArchiveView === 'scouting')
    ? rawArchiveView
    : 'matches';

  const rawReplayFlag = String(ctx?.query?.replay || '').toLowerCase();
  const rawQueryRound = Number(ctx?.query?.round);
  const rawQuerySec =
    ctx?.query?.sec !== undefined && ctx?.query?.sec !== null && ctx?.query?.sec !== ''
      ? Number(ctx.query.sec)
      : null;
  const rawQueryTick =
    ctx?.query?.tick !== undefined && ctx?.query?.tick !== null && ctx?.query?.tick !== ''
      ? Number(ctx.query.tick)
      : null;
  const rawQueryCm = String(ctx?.query?.cm || '')
    .trim()
    .replace(/[^A-Za-z0-9_.:@-]/g, '')
    .slice(0, 128);
  const rawQueryMistake = String(ctx?.query?.mistake || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '')
    .slice(0, 64);
  const rawQueryFocus = String(ctx?.query?.focus || '')
    .trim()
    .replace(/[^A-Za-z0-9_.:@-]/g, '')
    .slice(0, 128);
  const rawQueryLevel = String(ctx?.query?.level || '').trim().toLowerCase();
  const rawQueryReturnTab = String(ctx?.query?.returnTab || '').trim().toLowerCase();

  let pendingDeepLinkReplay =
    matchId &&
    initialTab === 'radar' &&
    (rawReplayFlag === '1' || rawReplayFlag === 'true') &&
    Number.isInteger(rawQueryRound) &&
    rawQueryRound >= 1 &&
    rawQueryRound <= 60
      ? {
          round: rawQueryRound,
          tick: Number.isInteger(rawQueryTick) && rawQueryTick >= 0 && rawQueryTick <= 2000000 ? rawQueryTick : null,
          criticalMomentId: rawQueryCm || null,
          sec: Number.isFinite(rawQuerySec) && rawQuerySec >= 0 ? Math.min(180, Math.round(rawQuerySec * 10) / 10) : null,
          focusPlayerId: rawQueryFocus,
          level: rawQueryLevel === 'upper' || rawQueryLevel === 'lower' ? rawQueryLevel : null,
          returnTab: rawQueryReturnTab === 'mistakes' ? 'mistakes' : null,
          consumed: false,
        }
      : null;

  const consumePendingDeepLinkReplay = () => {
    if (!pendingDeepLinkReplay || pendingDeepLinkReplay.consumed) return null;
    const snap = { ...pendingDeepLinkReplay };
    pendingDeepLinkReplay.consumed = true;
    if (typeof window !== 'undefined' && window.history?.replaceState && matchId) {
      const cleanUrl = `/matches/${encodeURIComponent(matchId)}?tab=${encodeURIComponent(localState.activeTab || 'radar')}`;
      try {
        window.history.replaceState({ path: cleanUrl }, '', cleanUrl);
      } catch {}
    }
    return snap;
  };

  const highlightedMistake =
    matchId &&
    initialTab === 'mistakes' &&
    (rawQueryMistake || (Number.isInteger(rawQueryRound) && rawQueryRound >= 1 && rawQueryRound <= 60))
      ? {
          code: rawQueryMistake,
          roundNumber:
            Number.isInteger(rawQueryRound) && rawQueryRound >= 1 && rawQueryRound <= 60
              ? rawQueryRound
              : null,
        }
      : null;

  const localState = {
    matches: getMergedMatches(),
    showClubFilter: isLobbyMemberSession() && !isPublicUserSession(),
    driveConnected: Boolean(getDriveAccessToken() || getDriveState().connected),
    archiveView: initialArchiveView,
    filters: {
      map: String(ctx?.query?.map || 'all').toLowerCase(),
      mode: String(ctx?.query?.mode || 'all').toLowerCase(),
      query: '',
      sort: 'newest',
      onlyBanned: initialBannedOnly,
    },
    lobbyHealth: getCachedLobbyHealthSnapshot(),
    teammates: {
      status: 'idle',
      minGames: 2,
      sort: 'games',
      progress: { done: 0, total: 0 },
      matrix: null,
      message: '',
    },
    scouting: {
      status: 'idle',
      sort: 'games',
      query: '',
      progress: { done: 0, total: 0 },
      report: null,
      message: '',
    },
    activeMatch: null,
    activeTab: initialTab,
    swingMode: 'team',
    swingActiveRound: null,
    econView: 'team',
    overviewDoc: null,
    deepDoc: null,
    reportDoc: null,
    demoLoading: false,
    radarLoading: false,
    recap: null,
    recapLoading: false,
    mistakesResult: null,
    mistakesLoading: false,
    mistakeSeverity: 'all',
    verdictPolarity: 'all',
    verdictScope: 'all',
    mistakeIncludeUncertain: false,
    highlightedMistake,
    addedMistakeIds: new Set(),
    savingMistakeId: '',
    sbSort: { key: 'score', dir: 'desc' },
    playerBans: { status: 'idle', byId: {}, message: '' },
    bansFetchedForMatchId: '',
    auditItems: [],
    auditDraft: { reviews: {}, missed: [] },
    auditMatchKey: '',
    auditFilterSection: 'all',
    auditFilterStatus: 'all',
    auditBonusQuota: 0,
    auditAlreadyAwarded: false,
    auditSubmitting: false,
    auditLastResult: null,
    hydrating: true,
  };

  const ensureAuditState = () => {
    const m = localState.activeMatch;
    if (!m) return;
    const nextKey = resolveAuditMatchKey(m, localState.overviewDoc);
    if (nextKey !== localState.auditMatchKey) {
      localState.auditMatchKey = nextKey;
      localState.auditDraft = loadAuditDraft(nextKey);
      localState.auditLastResult = null;
    }
    const player = getActivePlayer();
    const metrics = extractMatchDetailMetrics(m, localState.overviewDoc, player);
    localState.auditItems = buildMatchAuditItems({
      overviewDoc: localState.overviewDoc,
      deepDoc: localState.deepDoc,
      mistakesResult: localState.mistakesResult,
      focusPlayer: metrics.focusPlayer || player || null,
      locale: getLocale(),
    });
  };

  const loadAuditStatus = async () => {
    if (!isAuthenticated() || !localState.activeMatch) return;
    ensureAuditState();
    try {
      const qs = localState.auditMatchKey ? `?matchKey=${encodeURIComponent(localState.auditMatchKey)}` : '';
      const res = await get(`/api/personal/audit/status${qs}`);
      if (disposed || !res || typeof res !== 'object') return;
      localState.auditBonusQuota = Math.max(0, Math.floor(Number(res.bonusDemoParses ?? 0)));
      localState.auditAlreadyAwarded = Boolean(res.alreadyAudited);
      if (res.quota) setQuota(res.quota);
      render();
    } catch {
      // Non-fatal: tab still usable offline while drafting
    }
  };

  const resolveMatchRecordById = (targetId) => {
    const raw = String(targetId || '').trim();
    if (!raw || !Array.isArray(localState.matches)) return null;
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {}
    const exactCandidates = new Set([raw, decoded]);
    const lowerCandidates = new Set([raw.toLowerCase(), decoded.toLowerCase()]);
    for (const val of [raw, decoded]) {
      const stripped = val.replace(/^club_/i, '');
      if (stripped) {
        exactCandidates.add(stripped);
        exactCandidates.add(`club_${stripped}`);
        lowerCandidates.add(stripped.toLowerCase());
        lowerCandidates.add(`club_${stripped.toLowerCase()}`);
      }
    }
    return (
      localState.matches.find((m) => {
        if (!m || typeof m !== 'object') return false;
        const idStr = String(m.id || '').trim();
        const clubStr = String(m.clubMatchId || '').trim();
        return (idStr && exactCandidates.has(idStr)) || (clubStr && exactCandidates.has(clubStr));
      }) ||
      localState.matches.find((m) => {
        if (!m || typeof m !== 'object') return false;
        const idLow = String(m.id || '').trim().toLowerCase();
        const clubLow = String(m.clubMatchId || '').trim().toLowerCase();
        return (idLow && lowerCandidates.has(idLow)) || (clubLow && lowerCandidates.has(clubLow));
      }) ||
      null
    );
  };

  const syncActiveMatch = () => {
    if (!matchId) {
      localState.activeMatch = null;
      return;
    }
    localState.activeMatch = resolveMatchRecordById(matchId);
  };

  let stratHandoffInFlight = false;
  let activeThinkingModalCleanup = null;
  let activeStratAbortCtrl = null;
  const closeAiThinkingModal = () => {
    if (typeof activeThinkingModalCleanup === 'function') {
      try { activeThinkingModalCleanup(); } catch {}
      activeThinkingModalCleanup = null;
    }
  };
  const openAiThinkingModal = ({ isFaLocale = true, onOpenBeforeOnly = null, onCancel = null } = {}) => {
    closeAiThinkingModal();
    if (typeof document === 'undefined' || !document.body) {
      return { setStage: () => {}, setModel: () => {}, setThought: () => {}, close: () => {} };
    }
    const overlay = document.createElement('div');
    overlay.className = 'ai-think-backdrop';
    overlay.setAttribute('data-ai-thinking-modal', '1');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('dir', isFaLocale ? 'rtl' : 'ltr');
    const titleText = i18nT(
      'stratBoard.thinkingModalTitle',
      {},
      isFaLocale ? 'مربی هوشمند در حال تفکر و تحلیل صحنه است' : 'AI Coach is reasoning over the frozen scene'
    );
    const subtitleText = i18nT(
      'stratBoard.thinkingModalSubtitle',
      {},
      isFaLocale
        ? 'تا آماده شدن نقشه، فرآیند واقعی فکر کردن مدل اینجا به صورت زنده نمایش داده می‌شود.'
        : 'Real reasoning deltas appear live below while the tactical delta patch is compiled.'
    );
    const emptyThoughtText = i18nT(
      'stratBoard.thinkingWaitingPlaceholder',
      {},
      isFaLocale ? 'در انتظار اولین گام تحلیلی مدل...' : 'Waiting for the first reasoning step...'
    );
    const openBeforeLabel = i18nT(
      'stratBoard.thinkingOpenBeforeBtn',
      {},
      isFaLocale ? 'فعلاً فقط صحنهٔ واقعی را باز کن' : 'Open Before scene now'
    );
    const cancelLabel = i18nT(
      'stratBoard.thinkingCancelBtn',
      {},
      isFaLocale ? 'لغو' : 'Cancel'
    );
    overlay.innerHTML = `
      <div class="ai-think-modal">
        <div class="ai-think-modal__head">
          <div class="ai-think-modal__title-wrap">
            <span class="ai-think-pulse" aria-hidden="true"></span>
            <div>
              <h2 class="ai-think-modal__title">${esc(titleText)}</h2>
              <p class="ai-think-modal__sub">${esc(subtitleText)}</p>
            </div>
          </div>
          <span class="ai-think-model-badge" data-ai-think-model hidden></span>
        </div>
        <div class="ai-think-stage" data-ai-think-stage>
          <span class="ai-think-stage__dot" aria-hidden="true"></span>
          <span class="ai-think-stage__text" data-ai-think-stage-text>${esc(
            i18nT('mistakes.toastAiAnalyzingFrozenScene', {}, isFaLocale ? 'در حال تحلیل مستقیم صحنهٔ واقعی فریز‌شده توسط هوش مصنوعی...' : 'Analyzing the real frozen scene with AI coach...')
          )}</span>
        </div>
        <div class="ai-think-stream" data-ai-think-stream dir="auto">
          <p class="ai-think-stream__placeholder" data-ai-think-placeholder>${esc(emptyThoughtText)}</p>
          <div class="ai-think-stream__text" data-ai-think-text></div>
        </div>
        <div class="ai-think-modal__foot">
          <button type="button" class="btn btn--secondary btn--sm" data-ai-think-before>${esc(openBeforeLabel)}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-ai-think-cancel>${esc(cancelLabel)}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const stageEl = overlay.querySelector('[data-ai-think-stage-text]');
    const modelEl = overlay.querySelector('[data-ai-think-model]');
    const placeholderEl = overlay.querySelector('[data-ai-think-placeholder]');
    const textEl = overlay.querySelector('[data-ai-think-text]');
    const streamBox = overlay.querySelector('[data-ai-think-stream]');
    const beforeBtn = overlay.querySelector('[data-ai-think-before]');
    const cancelBtn = overlay.querySelector('[data-ai-think-cancel]');

    const onBeforeClick = () => { if (typeof onOpenBeforeOnly === 'function') onOpenBeforeOnly(); };
    const onCancelClick = () => { if (typeof onCancel === 'function') onCancel(); };
    beforeBtn?.addEventListener('click', onBeforeClick);
    cancelBtn?.addEventListener('click', onCancelClick);

    const cleanup = () => {
      beforeBtn?.removeEventListener('click', onBeforeClick);
      cancelBtn?.removeEventListener('click', onCancelClick);
      overlay.remove();
    };
    activeThinkingModalCleanup = cleanup;

    return {
      setStage: (label) => {
        if (stageEl && label) stageEl.textContent = String(label);
      },
      setModel: (model, fallbackFrom = '') => {
        if (!modelEl || !model) return;
        modelEl.hidden = false;
        const suffix = fallbackFrom
          ? (isFaLocale ? ' (پشتیبان سبک‌تر)' : ' (fallback)')
          : '';
        modelEl.textContent = `${String(model)}${suffix}`;
        modelEl.classList.toggle('is-fallback', Boolean(fallbackFrom));
      },
      setThought: (fullText) => {
        if (!textEl || !fullText) return;
        if (placeholderEl) placeholderEl.hidden = true;
        textEl.textContent = String(fullText);
        if (streamBox) streamBox.scrollTop = streamBox.scrollHeight;
      },
      close: () => {
        if (activeThinkingModalCleanup === cleanup) {
          cleanup();
          activeThinkingModalCleanup = null;
        }
      },
    };
  };
  const openStratBoardFromMatchHandoff = (
    stratDraft,
    activeCmOrEvent = null,
    replayFrame = null,
    matchObj = null,
    extraOpts = {}
  ) => {
    const m = matchObj || localState.activeMatch;
    if (!m && !stratDraft && !activeCmOrEvent) return;
    const isClubTarget = Boolean(m?.isClubMatch && !isPublicUserSession() && isLobbyMemberSession());
    const scope = isClubTarget ? 'club' : 'solo';
    const matchRefId = String(m?.isClubMatch ? (m.clubMatchId || m.id || '') : (m?.id || '')).trim();
    const rawDraft = stratDraft && typeof stratDraft === 'object' ? stratDraft : null;
    const draftDoc =
      rawDraft &&
      (Array.isArray(rawDraft.elements) ||
        Array.isArray(rawDraft.beforeElements) ||
        Array.isArray(rawDraft.actualElements))
        ? convertCoachStratDiagramToBoardDoc(rawDraft, {
            idPrefix: 'replay_cm',
            sideFallback: rawDraft.side || 'T',
          })
        : null;
    const cmOrEv = activeCmOrEvent && typeof activeCmOrEvent === 'object' ? activeCmOrEvent : null;
    const srcCtx =
      rawDraft?.sourceContext && typeof rawDraft.sourceContext === 'object'
        ? rawDraft.sourceContext
        : {};
    const focusPlayerId =
      extraOpts.focusPlayerId ??
      cmOrEv?.focusPlayerId ??
      cmOrEv?.focus_player_id ??
      srcCtx.focusPlayerId ??
      localState.overviewDoc?.focus_player_id ??
      null;
    const sourcePage =
      extraOpts.sourcePage ||
      srcCtx.source_page ||
      (replayFrame ? 'replay_2d' : 'matches');
    const resolvedMap =
      m?.mapName ||
      rawDraft?.map ||
      draftDoc?.map ||
      localState.deepDoc?.match?.map ||
      'de_mirage';
    const seedInput = replayFrame?.players?.length ? replayFrame : cmOrEv;
    let finalDoc = null;
    if (seedInput) {
      const seeded = buildStratSceneFromReplayMoment(
        localState.deepDoc,
        seedInput,
        focusPlayerId,
        {
          map: resolvedMap,
          matchId: matchRefId || srcCtx.matchId || undefined,
          roundNumber:
            extraOpts.roundNumber ??
            cmOrEv?.roundNumber ??
            cmOrEv?.round_number ??
            srcCtx.roundNumber,
          tick: extraOpts.tick ?? cmOrEv?.tick ?? srcCtx.tick,
          sec:
            extraOpts.sec ??
            cmOrEv?.elapsedSec ??
            cmOrEv?.time_sec ??
            cmOrEv?.sec ??
            srcCtx.sec,
          mistakeCode:
            extraOpts.mistakeCode ||
            cmOrEv?.mistakeCode ||
            cmOrEv?.mistake_code ||
            srcCtx.mistakeCode ||
            '',
          criticalMomentId:
            extraOpts.criticalMomentId ||
            cmOrEv?.id ||
            cmOrEv?.criticalMomentId ||
            srcCtx.criticalMomentId ||
            '',
          callout: extraOpts.callout || cmOrEv?.callout || srcCtx.callout || '',
          side: extraOpts.side || rawDraft?.side || cmOrEv?.teamSide || srcCtx.teamSide || undefined,
          scope,
          sourcePage,
          title: extraOpts.title || rawDraft?.title || draftDoc?.title || '',
          notes: extraOpts.notes || rawDraft?.summary || draftDoc?.notes || '',
          includeAllPlayersSightlines: true,
          includeUtilityVectors: true,
        }
      );
      if (seeded) {
        finalDoc = seeded;
        if (draftDoc) {
          if (draftDoc.isCoachDraft && Array.isArray(draftDoc.items) && draftDoc.items.length) {
            finalDoc = applyCoachDraftToSuggestedLayer(seeded, draftDoc, { scope });
            if (
              Array.isArray(draftDoc.beforeItems) &&
              draftDoc.beforeItems.length &&
              finalDoc?.layers &&
              draftDoc.beforeItems.length > (finalDoc.layers.actual?.length || 0)
            ) {
              finalDoc.layers.actual = draftDoc.beforeItems;
              finalDoc.compare_mode = 'overlay';
            }
          } else {
            if (Array.isArray(draftDoc.items) && draftDoc.items.length && !finalDoc.layers.suggested.length) {
              finalDoc.layers.suggested = draftDoc.items;
            }
            if (
              Array.isArray(draftDoc.beforeItems) &&
              draftDoc.beforeItems.length &&
              !finalDoc.layers.actual.length
            ) {
              finalDoc.layers.actual = draftDoc.beforeItems;
            }
          }
          if (Array.isArray(draftDoc.utilityItems) && draftDoc.utilityItems.length && finalDoc?.layers) {
            const seenUv = new Set((finalDoc.layers.utility || []).map((u) => u.id));
            finalDoc.layers.utility = [
              ...(finalDoc.layers.utility || []),
              ...draftDoc.utilityItems.filter((u) => u?.id && !seenUv.has(u.id)),
            ];
          }
          if (Array.isArray(draftDoc.sightlineItems) && draftDoc.sightlineItems.length && finalDoc?.layers) {
            const seenSl = new Set((finalDoc.layers.sightlines || []).map((s) => s.id));
            finalDoc.layers.sightlines = [
              ...(finalDoc.layers.sightlines || []),
              ...draftDoc.sightlineItems.filter((s) => s?.id && !seenSl.has(s.id)),
            ];
          }
        }
      }
    }
    if (!finalDoc && draftDoc) {
      finalDoc = {
        ...draftDoc,
        scope,
        sourceContext: {
          source_page: sourcePage,
          ...(matchRefId ? { matchId: matchRefId } : {}),
          ...(extraOpts.mistakeCode ? { mistakeCode: extraOpts.mistakeCode } : {}),
          ...(srcCtx.roundNumber != null ? { roundNumber: srcCtx.roundNumber } : {}),
          ...(srcCtx.tick != null ? { tick: srcCtx.tick } : {}),
          ...(srcCtx.callout ? { callout: srcCtx.callout } : {}),
          ...(focusPlayerId ? { focusPlayerId: String(focusPlayerId) } : {}),
        },
      };
    }
    if (!finalDoc) return;
    setPendingStratBoardDraft(finalDoc, { target: isClubTarget ? 'club_lobby' : 'personal' });
    const rawSlug = String(finalDoc.slug || rawDraft?.slug || resolvedMap || 'mirage')
      .toLowerCase()
      .replace(/^de_/, '');
    const mapSlug = rawSlug.replace(/[^a-z0-9_]/g, '') || 'mirage';
    const nextUrl = isClubTarget
      ? '/lobby/strats'
      : `/lineups?tab=board&map=${encodeURIComponent(mapSlug)}`;
    const navigateToBoard = () => {
      const activeRouter = ctx?.router || window.CS2Router;
      if (activeRouter && typeof activeRouter.navigate === 'function') {
        void activeRouter.navigate(nextUrl);
      } else if (typeof window !== 'undefined' && window.location?.assign) {
        window.location.assign(nextUrl);
      }
    };

    const sceneSnap = rawDraft?.sceneSnapshot || cmOrEv?.sceneSnapshot || null;
    const roundNum = extraOpts.roundNumber ?? cmOrEv?.roundNumber ?? cmOrEv?.round_number ?? srcCtx.roundNumber ?? null;
    const tickVal = extraOpts.tick ?? cmOrEv?.tick ?? srcCtx.tick ?? null;
    const secVal = extraOpts.sec ?? cmOrEv?.elapsedSec ?? cmOrEv?.time_sec ?? cmOrEv?.sec ?? srcCtx.sec ?? null;
    const mistakeCodeVal = extraOpts.mistakeCode || cmOrEv?.mistakeCode || cmOrEv?.mistake_code || srcCtx.mistakeCode || null;
    const criticalMomentKindVal = extraOpts.criticalMomentKind || cmOrEv?.criticalMomentKind || cmOrEv?.kind || null;
    const calloutVal = extraOpts.callout || cmOrEv?.callout || srcCtx.callout || null;
    const levelVal = finalDoc.level || rawDraft?.level || cmOrEv?.level || sceneSnap?.level || null;
    const incidentFrameVal = extraOpts.incidentFrame || null;
    const victimPlayerIdVal = extraOpts.victimPlayerId || null;
    const tradeCandidateIdsVal = Array.isArray(extraOpts.tradeCandidateIds)
      ? extraOpts.tradeCandidateIds.filter((id) => typeof id === 'string' && id.trim()).slice(0, 8)
      : [];
    const roundEvidenceVal =
      extraOpts.roundEvidence && typeof extraOpts.roundEvidence === 'object' && !Array.isArray(extraOpts.roundEvidence)
        ? extraOpts.roundEvidence
        : null;
    const isFrozenV82 = Boolean(
      extraOpts.useDirectAi === true ||
      extraOpts.mode === 'frozen_v8_2' ||
      incidentFrameVal
    );
    preloadStratRadarAsset(mapSlug, levelVal || finalDoc.level || 'upper');
    const activeLocale = getLocale();
    const isFaLocale = activeLocale === 'fa';

    const stripToFrozenBeforeOnly = (doc) => {
      const baseV2 = convertStratV1ToV2(doc, { defaultScope: scope });
      const frozenActual = (Array.isArray(baseV2.layers?.actual) ? baseV2.layers.actual : []).map((el) => ({
        ...el,
        locked: true,
        patch_source: 'frozen_before',
      }));
      return {
        ...baseV2,
        scope,
        compare_mode: 'overlay',
        ai_patch_status: 'unavailable',
        is_coach_draft: true,
        layers: {
          ...baseV2.layers,
          actual: frozenActual,
          suggested: frozenActual.map((el) => ({ ...el })),
        },
      };
    };

    const queueFallbackDraft = () => {
      const fallbackDoc = isFrozenV82 ? stripToFrozenBeforeOnly(finalDoc) : finalDoc;
      setPendingStratBoardDraft(fallbackDoc, { target: isClubTarget ? 'club_lobby' : 'personal' });
    };

    if (!isFrozenV82) {
      setPendingStratBoardDraft(finalDoc, { target: isClubTarget ? 'club_lobby' : 'personal' });
    }

    if (!isAuthenticated() || stratHandoffInFlight) {
      if (isFrozenV82) {
        if (extraOpts.requireReplayFrames && !incidentFrameVal) {
          showReplayRequiredForStratNotice(activeLocale);
          return;
        }
        queueFallbackDraft();
        if (isFrozenV82 && !isAuthenticated()) {
          toast(
            i18nT(
              'mistakes.toastAiPatchUnavailable',
              {},
              isFaLocale
                ? 'تحلیل هوش مصنوعی موقتاً در دسترس نیست. فقط صحنهٔ واقعی فریز‌شده بدون حرکت حدسی باز شد.'
                : 'AI tactical patch is temporarily unavailable. Opening the real frozen Before scene without guessed arrows.'
            ),
            'warn'
          );
        }
      }
      navigateToBoard();
      return;
    }

    stratHandoffInFlight = true;
    const loadingBtn = extraOpts.loadingButton instanceof HTMLElement ? extraOpts.loadingButton : null;
    if (loadingBtn) {
      loadingBtn.disabled = true;
      loadingBtn.setAttribute('aria-busy', 'true');
    }
    if (isFrozenV82) {
      toast(
        i18nT(
          'mistakes.toastAiAnalyzingFrozenScene',
          {},
          isFaLocale
            ? 'در حال تحلیل مستقیم صحنهٔ واقعی فریز‌شده توسط هوش مصنوعی...'
            : 'Analyzing the real frozen scene with AI coach...'
        ),
        'info'
      );
    }

    const coachSceneCtx = buildCoachSceneContext({
      source_page: sourcePage,
      matchId: matchRefId || srcCtx.matchId || null,
      mapName: resolvedMap || mapSlug,
      roundNumber: roundNum,
      tick: tickVal,
      sec: secVal,
      mistakeCode: mistakeCodeVal,
      criticalMomentId: extraOpts.criticalMomentId || cmOrEv?.id || cmOrEv?.criticalMomentId || srcCtx.criticalMomentId || null,
      focusPlayerId: focusPlayerId ? String(focusPlayerId) : null,
      callout: calloutVal,
      level: levelVal,
      ...(sceneSnap ? { sceneSnapshot: sceneSnap } : {}),
      locale: activeLocale,
    });

    const compilePayload = {
      mapSlug,
      side: finalDoc.side || rawDraft?.side || 'T',
      title: finalDoc.title || extraOpts.title || rawDraft?.title || '',
      notes: finalDoc.notes || extraOpts.notes || rawDraft?.summary || '',
      mistakeCode: mistakeCodeVal || undefined,
      criticalMomentKind: criticalMomentKindVal || undefined,
      callout: calloutVal || undefined,
      level: levelVal || undefined,
      target: isClubTarget ? 'club_lobby' : 'personal',
      dataSource: m?.isClubMatch ? 'group' : 'personal',
      coachSceneContext: coachSceneCtx,
      ...(isFrozenV82
        ? {
            useDirectAi: true,
            mode: 'frozen_v8_2',
            ...(incidentFrameVal ? { incidentFrame: incidentFrameVal } : {}),
            ...(victimPlayerIdVal ? { victimPlayerId: String(victimPlayerIdVal) } : {}),
            ...(tradeCandidateIdsVal.length ? { tradeCandidateIds: tradeCandidateIdsVal } : {}),
            ...(roundEvidenceVal ? { roundEvidence: roundEvidenceVal } : {}),
          }
        : {}),
    };

    const resolveUnavailableToastMsg = (reasonCode, fallbackMsg = '') => {
      if (fallbackMsg) return fallbackMsg;
      if (reasonCode === 'quota_exceeded') {
        return i18nT(
          'mistakes.toastAiPatchQuotaExceeded',
          {},
          isFaLocale
            ? 'سهمیهٔ روزانهٔ هوش مصنوعی به پایان رسیده است. صحنهٔ واقعی فریز‌شده بدون حرکت حدسی نمایش داده می‌شود.'
            : 'Daily AI quota reached. Showing the real frozen Before scene without guessed arrows.'
        );
      }
      if (reasonCode === 'missing_key') {
        return i18nT(
          'mistakes.toastAiPatchMissingKey',
          {},
          isFaLocale
            ? 'سرویس هوش مصنوعی پیکربندی نشده است. فقط صحنهٔ واقعی فریز‌شده نمایش داده می‌شود.'
            : 'AI service is currently unconfigured. Showing the real frozen Before scene only.'
        );
      }
      if (reasonCode === 'timeout') {
        return i18nT(
          'mistakes.toastAiPatchTimeout',
          {},
          isFaLocale
            ? 'زمان تحلیل هوش مصنوعی به پایان رسید. صحنهٔ واقعی فریز‌شده باز شد؛ دوباره تلاش کنید یا دستی اصلاح کنید.'
            : 'AI analysis timed out. Showing the real frozen Before scene; please retry or edit manually.'
        );
      }
      return i18nT(
        'mistakes.toastAiPatchUnavailable',
        {},
        isFaLocale
          ? 'تحلیل هوش مصنوعی موقتاً در دسترس نیست. فقط صحنهٔ واقعی فریز‌شده بدون حرکت حدسی باز شد.'
          : 'AI tactical patch is temporarily unavailable. Opening the real frozen Before scene without guessed arrows.'
      );
    };

    const timeoutMs = isFrozenV82 ? 70000 : 2500;
    const abortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
    activeStratAbortCtrl = abortCtrl;
    let userAction = '';
    let streamedThoughtText = '';
    let timedOut = false;

    const thinkingModal = isFrozenV82
      ? openAiThinkingModal({
          isFaLocale,
          onOpenBeforeOnly: () => {
            userAction = 'open_before';
            try { abortCtrl?.abort(); } catch {}
          },
          onCancel: () => {
            userAction = 'cancel';
            try { abortCtrl?.abort(); } catch {}
          },
        })
      : null;

    let timeoutHandle = null;
    if (abortCtrl) {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        try { abortCtrl.abort(); } catch {}
      }, timeoutMs);
    }

    const runHandoffRequest = async () => {
      if (!isFrozenV82 || typeof fetch !== 'function') {
        const plainPromise = rpc('aiCompileStratHandoff', compilePayload);
        if (!abortCtrl) {
          let fbTimer = null;
          const fbTimeout = new Promise((resolve) => {
            fbTimer = setTimeout(() => resolve({ __timedOut: true }), timeoutMs);
          });
          try {
            return await Promise.race([plainPromise, fbTimeout]);
          } finally {
            if (fbTimer) clearTimeout(fbTimer);
          }
        }
        return plainPromise;
      }

      const token = String(getSessionToken?.() || '').trim();
      const response = await fetch('/api/ai/compile-strat-handoff', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-CS2-Locale': activeLocale,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ ...compilePayload, stream: true }),
        signal: abortCtrl?.signal,
      });

      const contentType = String(response.headers?.get?.('content-type') || '');
      if (contentType.includes('text/event-stream') && response.body?.getReader) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalResult = null;
        let streamErr = null;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';
          for (const chunk of parts) {
            const evMatch = chunk.match(/^event:\s*(\S+)/m);
            const dataMatch = chunk.match(/^data:\s*(.+)$/m);
            if (!dataMatch) continue;
            const evName = evMatch ? evMatch[1] : 'message';
            let parsed = null;
            try {
              parsed = JSON.parse(dataMatch[1]);
            } catch {}
            if (!parsed) continue;
            if (evName === 'ping') {
              continue;
            } else if (evName === 'stage') {
              thinkingModal?.setStage(parsed.label);
            } else if (evName === 'model') {
              thinkingModal?.setModel(parsed.model, parsed.fallbackFrom || '');
            } else if (evName === 'thought') {
              streamedThoughtText = typeof parsed.text === 'string' && parsed.text
                ? parsed.text
                : `${streamedThoughtText}${typeof parsed.delta === 'string' ? parsed.delta : ''}`;
              thinkingModal?.setThought(streamedThoughtText);
            } else if (evName === 'result') {
              finalResult = parsed;
            } else if (evName === 'error') {
              streamErr = parsed;
            }
          }
        }
        if (streamErr) {
          const err = new Error(streamErr.error || 'AI analysis failed');
          err.status = streamErr.status;
          err.code = streamErr.code;
          err.data = streamErr;
          throw err;
        }
        return finalResult;
      }

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const err = new Error(data?.error || `HTTP ${response.status}`);
        err.status = response.status;
        err.code = data?.errorCode || data?.code;
        err.data = data;
        throw err;
      }
      return data;
    };

    let shouldNavigate = true;
    void runHandoffRequest()
      .then((res) => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (res && res.__timedOut) {
          if (isFrozenV82) {
            queueFallbackDraft();
            toast(resolveUnavailableToastMsg('timeout'), 'warn');
          }
          return;
        }
        if (res && res.beforeReady === false && res.ok === false) {
          if (isFrozenV82 || extraOpts.requireReplayFrames) {
            shouldNavigate = false;
            showReplayRequiredForStratNotice(activeLocale);
          }
          return;
        }
        if (res && res.ok && res.compiledBoardDoc) {
          const compV2 = convertStratV1ToV2(res.compiledBoardDoc, { defaultScope: scope });
          const aiPatchStatus = res.aiPatchStatus || (res.status === 'ai_patch_unavailable' ? 'unavailable' : null);
          const mergedThinking =
            compV2.coaching_summary?.thinking_summary ||
            res.coachingSummary?.thinking_summary ||
            res.thinkingSummary ||
            streamedThoughtText ||
            '';
          const mergedModelUsed =
            compV2.coaching_summary?.model_used ||
            res.coachingSummary?.model_used ||
            res.modelUsed ||
            '';
          const mergedCoachingSummary =
            compV2.coaching_summary || mergedThinking || mergedModelUsed
              ? {
                  ...(compV2.coaching_summary || {}),
                  ...(mergedThinking ? { thinking_summary: String(mergedThinking).slice(0, 2400) } : {}),
                  ...(mergedModelUsed ? { model_used: String(mergedModelUsed).slice(0, 64) } : {}),
                }
              : null;
          const serverDoc = {
            ...compV2,
            scope,
            ...(aiPatchStatus ? { ai_patch_status: aiPatchStatus } : {}),
            ...(res.unavailableReason ? { unavailable_reason: res.unavailableReason } : {}),
            ...(res.unavailableMessage ? { unavailable_message: res.unavailableMessage } : {}),
            ...(res.strategyChoice ? { strategy_choice: res.strategyChoice } : {}),
            ...(mergedCoachingSummary ? { coaching_summary: mergedCoachingSummary } : {}),
            ...(compV2.grounding_report ? { grounding_report: compV2.grounding_report } : {}),
            compare_mode: compV2.compare_mode || 'overlay',
            is_coach_draft: true,
          };
          setPendingStratBoardDraft(serverDoc, { target: isClubTarget ? 'club_lobby' : 'personal' });
          if (aiPatchStatus === 'unavailable') {
            toast(resolveUnavailableToastMsg(res.unavailableReason, res.unavailableMessage), 'warn');
          }
          return;
        }
        if (isFrozenV82) {
          queueFallbackDraft();
          toast(resolveUnavailableToastMsg('upstream_error'), 'warn');
        }
      })
      .catch((err) => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (userAction === 'cancel') {
          shouldNavigate = false;
          return;
        }
        if (userAction === 'open_before') {
          queueFallbackDraft();
          return;
        }
        const errCode = String(err?.code || err?.data?.errorCode || err?.message || '');
        const isMissingReplayErr =
          err?.status === 422 ||
          /REPLAY_FRAMES_REQUIRED|INCOMPLETE_SCENE_SNAPSHOT/i.test(errCode);
        if (isMissingReplayErr && (isFrozenV82 || extraOpts.requireReplayFrames)) {
          shouldNavigate = false;
          showReplayRequiredForStratNotice(activeLocale);
          return;
        }
        if (isFrozenV82) {
          queueFallbackDraft();
          const reason = timedOut || err?.name === 'AbortError' ? 'timeout' : 'upstream_error';
          toast(resolveUnavailableToastMsg(reason), 'warn');
        }
      })
      .finally(() => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        thinkingModal?.close();
        if (activeStratAbortCtrl === abortCtrl) activeStratAbortCtrl = null;
        if (loadingBtn) {
          loadingBtn.disabled = false;
          loadingBtn.removeAttribute('aria-busy');
        }
        stratHandoffInFlight = false;
        if (shouldNavigate && !disposed) navigateToBoard();
      });
  };

  const renderRadarIntoHost = async () => {
    if (disposed || localState.activeTab !== 'radar' || !localState.activeMatch) return;
    const host = container.querySelector('#match-radar-host');
    if (!host) return;
    if (!localState.overviewDoc && !localState.deepDoc) return;

    try {
      if (!window.CS2RadarMap) {
        localState.radarLoading = true;
        host.innerHTML = `<div class="skeleton" style="height:360px;width:100%"></div>`;
        await ensureRadarScript();
        localState.radarLoading = false;
      }
      if (disposed || !window.CS2RadarMap) return;
      const m = localState.activeMatch;
      if ((m?.demoArchive?.replayFileId || m?.demoArchive?.isClubArchive) && !window.CS2RadarMap.hasEmbeddedReplaySnapshots?.(localState.deepDoc)) {
        const hydrated = await ensureMatchReplayHydrated(m, localState.deepDoc);
        if (hydrated && !disposed) localState.deepDoc = hydrated;
      }
      const player = getActivePlayer();
      const dataset = window.CS2RadarMap.extractMatchRadarPoints({
        overview: localState.overviewDoc,
        deep: localState.deepDoc,
        mapName: m.mapName,
        focusSteamId: player?.steamId || m.steamId || '',
        focusPlayerName: m.steamPlayerName || player?.name || '',
        focusStats: m.stats || null,
        focusScope: radarViewState.focusScope,
      });
      lastRadarDataset = dataset;

      const locale = getLocale();
      host.innerHTML = window.CS2RadarMap.renderRadarComponentHtml(dataset, radarViewState, {
        radarId: `matchRadar_${m.id}`,
        mode: 'single',
        hasReplay: Boolean(localState.deepDoc),
      });

      const rawFocusSteam = String(player?.steamId || m.steamId || '').trim();
      const focusPlayerId = rawFocusSteam
        ? (rawFocusSteam.startsWith('steam:') ? rawFocusSteam : `steam:${rawFocusSteam}`)
        : null;

      const getSavedLineupKeys = () => {
        const items = getState().lineups?.items;
        return Array.isArray(items)
          ? items.map((it) => String(it?.demoRef?.eventKey || '').trim()).filter(Boolean)
          : [];
      };

      const handleSavePersonalLineup = async (draft) => {
        if (!draft || typeof draft !== 'object') return null;
        const isFa = getLocale() === 'fa';
        if (!isAuthenticated()) {
          throw new Error(isFa ? 'ابتدا با حساب گوگل خود وارد شوید.' : 'Please sign in with Google first.');
        }
        const saved = await upsertDriveLineup(
          {
            ...draft,
            demoRef: {
              ...(draft.demoRef && typeof draft.demoRef === 'object' ? draft.demoRef : {}),
              matchId: String(m.id || ''),
            },
          },
          { interactiveAuth: true }
        );
        toast(
          isFa
            ? 'لاین‌آپ در کتابخانه شخصی شما (CS2 Data/lineups.json) ذخیره شد.'
            : 'Saved to your personal lineup library (CS2 Data/lineups.json).',
          'success'
        );
        return saved;
      };

      window.CS2RadarMap.bindRadarInteractions(host, dataset, radarViewState, {
        mode: 'single',
        locale,
        matchId: String(m.id || ''),
        overviewDoc: localState.overviewDoc || null,
        deepDoc: localState.deepDoc || null,
        focusPlayerId,
        savedLineupKeys: getSavedLineupKeys(),
        onSaveLineup: handleSavePersonalLineup,
        onChange: () => {
          void renderRadarIntoHost();
        },
        onScopeChange: (nextScope) => {
          radarViewState.focusScope = nextScope === 'match' ? 'match' : 'player';
          void renderRadarIntoHost();
        },
        onAskCoach: (queryObj) => {
          if (!queryObj) return;
          setChatRadarFocus(queryObj.radarFocus);
          const _mid = String(m.isClubMatch ? (m.clubMatchId || m.id || '') : (m.id || ''));
          openChatWithPrompt({
            prompt: queryObj.prompt,
            radarFocus: queryObj.radarFocus,
            coachSceneContext: mergeCoachSceneContexts(
              buildCoachSceneContext({
                source_page: 'radar_overview',
                matchId: _mid || null,
                mapName: m.mapName || null,
                locale: getLocale(),
              }),
              queryObj.coachSceneContext || null
            ),
            context: {
              dataSource: m.isClubMatch ? 'group' : 'personal',
              scope: { mode: 'match', matchId: _mid },
            },
          });
        },
        onOpenStratBoard: (stratDraft, activeCmOrEvent = null, replayFrame = null) => {
          openStratBoardFromMatchHandoff(stratDraft, activeCmOrEvent, replayFrame, m);
        },
      });
    } catch (err) {
      localState.radarLoading = false;
      host.innerHTML = `<p class="text-xs text-danger">${esc(err?.message || 'Failed to render 2D radar.')}</p>`;
    }
  };

  const render = () => {
    if (disposed) return;
    if (activeHitboxBinding) {
      activeHitboxBinding.destroy();
      activeHitboxBinding = null;
    }
    if (activeSwingBinding) {
      activeSwingBinding.destroy();
      activeSwingBinding = null;
    }
    if (autoSyncCtrl) {
      autoSyncCtrl.destroy();
      autoSyncCtrl = null;
    }
    if (lobbyHealthCtrl) {
      lobbyHealthCtrl.destroy();
      lobbyHealthCtrl = null;
    }
    const locale = getLocale();
    if (!isAuthenticated()) {
      const isFa = locale === 'fa';
      container.innerHTML = `
        <div class="matches-page">
          ${renderEmptyState({
            title: isFa ? 'برای مشاهدهٔ مسابقات وارد شوید' : 'Sign in to view your matches',
            description: isFa
              ? 'آرشیو شخصی بازی‌ها، رادار ۲بعدی و گزارش دیسکورد در فضای اختصاصی شما نگه‌داری می‌شود.'
              : 'Your personal match archive, 2D radar, and Discord recaps live inside your account.',
            ctaLabel: isFa ? 'ورود با گوگل' : 'Sign in with Google',
            ctaAction: 'matches-sign-in',
          })}
        </div>`;
      return;
    }

    syncActiveMatch();
    localState.lobbyHealth = getCachedLobbyHealthSnapshot();
    container.innerHTML = matchId
      ? renderDetailHtml(localState, locale)
      : renderArchiveHtml(localState, locale);

    if (!matchId) {
      const syncHost = container.querySelector('#matches-auto-sync-mount');
      if (syncHost) {
        autoSyncCtrl = mountAutoSyncBar(syncHost, {
          variant: 'matches',
          onMatchesUpdated: () => {
            localState.matches = getMergedMatches();
            render();
          },
        });
      }
      const healthHost = container.querySelector('#matches-lobby-health-mount');
      if (healthHost) {
        lobbyHealthCtrl = mountLobbyHealthCard(healthHost, {
          variant: 'archive',
          matches: localState.matches,
          onlyBanned: Boolean(localState.filters.onlyBanned),
          onToggleBannedFilter: (nextVal) => {
            localState.filters.onlyBanned = Boolean(nextVal);
            render();
          },
        });
      }
    }

    if (matchId && localState.activeTab === 'overview' && (localState.overviewDoc || localState.deepDoc)) {
      const swingHost = container.querySelector('#match-swing-chart-host');
      if (swingHost) {
        activeSwingBinding = bindSwingChartInteractions(swingHost, {
          onModeChange: (nextMode) => {
            localState.swingMode = nextMode === 'player' ? 'player' : 'team';
            render();
          },
          onRoundSelect: (_rec, roundNum) => {
            localState.swingActiveRound = roundNum;
          },
          onReplayJump: (rec, roundNum) => {
            localState.swingActiveRound = roundNum;
            const replayBtn = swingHost.querySelector('[data-swing-replay-btn]');
            const isFa = getLocale() === 'fa';
            void openMatchRoundReplay(roundNum, {
              swingRec: rec,
              leadInSec: 3,
              triggerEl: replayBtn,
              loadingLabel: isFa ? 'در حال باز کردن رادار…' : 'Opening radar…',
            });
          },
        });
      }
    }

    if (matchId && localState.activeTab === 'weapons') {
      activeHitboxBinding = bindHitboxInteractions(container);
    }

    if (matchId && localState.activeTab === 'radar' && (localState.overviewDoc || localState.deepDoc)) {
      void renderRadarIntoHost();
    }
  };

  const loadDriveJsonCached = async (fileId) => {
    if (!fileId) return null;
    if (DRIVE_JSON_CACHE.has(fileId)) return DRIVE_JSON_CACHE.get(fileId);
    const data = await readPersonalDemoFileJson(fileId);
    if (data && typeof data === 'object') {
      DRIVE_JSON_CACHE.set(fileId, data);
    }
    return data;
  };

  const canLoadMatchDemo = (match) => {
    const da = match?.demoArchive || {};
    if (da.isClubArchive && da.clubMatchId) {
      return isLobbyMemberSession() && !isPublicUserSession();
    }
    return Boolean(getDriveAccessToken());
  };

  const loadDemoJsonForMatch = async (match, kind) => {
    const da = match?.demoArchive || {};
    if (da.isClubArchive && da.clubMatchId) {
      const clubId = String(da.clubMatchId);
      const cacheKey = `club:${clubId}:${kind}`;
      if (DRIVE_JSON_CACHE.has(cacheKey)) return DRIVE_JSON_CACHE.get(cacheKey);
      const doc = await get(`/api/personal/club-matches/${encodeURIComponent(clubId)}/demo/${encodeURIComponent(kind)}`);
      if (doc && typeof doc === 'object') {
        DRIVE_JSON_CACHE.set(cacheKey, doc);
      }
      return doc;
    }
    const fileId = kind === 'overview'
      ? da.overviewFileId
      : kind === 'deep'
        ? da.deepFileId
        : da.reportFileId;
    if (!fileId || !getDriveAccessToken()) return null;
    return loadDriveJsonCached(fileId);
  };

  const readClubReplayBinary = async (clubMatchId) => {
    const token = getSessionToken();
    const res = await fetch(`/api/personal/club-matches/${encodeURIComponent(String(clubMatchId))}/demo/replay`, {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error(`Club replay fetch failed (${res.status})`);
    }
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  };

  let teammatesScanRunning = false;
  const scanFrequentTeammates = async ({ force = false } = {}) => {
    if (disposed || matchId || teammatesScanRunning) return;
    if (!force && localState.teammates.status === 'ready') return;

    const list = Array.isArray(localState.matches) ? localState.matches : [];
    const demoMatches = list.filter((m) => Boolean(m?.demoArchive?.overviewFileId));
    if (!demoMatches.length) {
      localState.teammates = {
        ...localState.teammates,
        status: 'no_demos',
        progress: { done: 0, total: 0 },
        matrix: null,
        message: '',
      };
      setCachedFrequentTeammates(null);
      render();
      return;
    }

    const hasReadableDemo = demoMatches.some((m) => canLoadMatchDemo(m));
    if (!hasReadableDemo) {
      localState.teammates = {
        ...localState.teammates,
        status: 'drive_disconnected',
        progress: { done: 0, total: demoMatches.length },
        matrix: null,
        message: '',
      };
      render();
      return;
    }

    teammatesScanRunning = true;
    localState.teammates = {
      ...localState.teammates,
      status: 'loading',
      progress: { done: 0, total: demoMatches.length },
      message: '',
    };
    render();

    const overviewsByMatchId = {};
    const deepsByMatchId = {};
    let cursor = 0;
    let done = 0;
    const workerCount = Math.min(3, demoMatches.length);

    try {
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < demoMatches.length && !disposed) {
            const idx = cursor;
            cursor += 1;
            const m = demoMatches[idx];
            const mid = String(m?.id || '').trim();
            const da = m?.demoArchive || {};
            const [ov, dp] = canLoadMatchDemo(m)
              ? await Promise.all([
                  da.overviewFileId ? loadDemoJsonForMatch(m, 'overview').catch(() => null) : Promise.resolve(null),
                  da.deepFileId ? loadDemoJsonForMatch(m, 'deep').catch(() => null) : Promise.resolve(null),
                ])
              : [null, null];
            if (mid && ov && typeof ov === 'object') overviewsByMatchId[mid] = ov;
            if (mid && dp && typeof dp === 'object') deepsByMatchId[mid] = dp;
            done += 1;
            if (!disposed) {
              localState.teammates.progress = { done, total: demoMatches.length };
              if (localState.archiveView === 'teammates') render();
            }
          }
        })
      );
      if (disposed) return;
      const matrix = computeFrequentTeammatesMatrix(list, {
        overviewsByMatchId,
        deepsByMatchId,
        focusPlayer: getActivePlayer(),
        minGames: 1,
      });
      setCachedFrequentTeammates({
        ...matrix,
        minGames: localState.teammates.minGames,
        teammates: matrix.teammates.filter((t) => Number(t.games_together || 0) >= 2),
      });
      localState.teammates = {
        ...localState.teammates,
        status: 'ready',
        progress: { done: demoMatches.length, total: demoMatches.length },
        matrix,
        message: '',
      };
    } catch (err) {
      if (!disposed) {
        localState.teammates = {
          ...localState.teammates,
          status: 'error',
          message: err?.message || '',
        };
      }
    } finally {
      teammatesScanRunning = false;
      if (!disposed) render();
    }
  };

  let scoutingScanRunning = false;
  const scanPersonalOpponents = async ({ force = false } = {}) => {
    if (disposed || matchId || scoutingScanRunning) return;
    if (!force && localState.scouting.status === 'ready') return;

    const list = Array.isArray(localState.matches) ? localState.matches : [];
    const demoMatches = list.filter((m) => Boolean(m?.demoArchive?.overviewFileId));
    if (!demoMatches.length) {
      localState.scouting = {
        ...localState.scouting,
        status: 'no_demos',
        progress: { done: 0, total: 0 },
        report: null,
        message: '',
      };
      render();
      return;
    }

    if (!demoMatches.some((m) => canLoadMatchDemo(m))) {
      localState.scouting = {
        ...localState.scouting,
        status: 'drive_disconnected',
        progress: { done: 0, total: demoMatches.length },
        report: null,
        message: '',
      };
      render();
      return;
    }

    scoutingScanRunning = true;
    localState.scouting = {
      ...localState.scouting,
      status: 'loading',
      progress: { done: 0, total: demoMatches.length },
      message: '',
    };
    render();

    const overviewsByMatchId = {};
    const deepsByMatchId = {};
    let cursor = 0;
    let done = 0;
    const workerCount = Math.min(3, demoMatches.length);

    try {
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < demoMatches.length && !disposed) {
            const idx = cursor;
            cursor += 1;
            const m = demoMatches[idx];
            const mid = String(m?.id || '').trim();
            const da = m?.demoArchive || {};
            const [ov, dp] = canLoadMatchDemo(m)
              ? await Promise.all([
                  da.overviewFileId ? loadDemoJsonForMatch(m, 'overview').catch(() => null) : Promise.resolve(null),
                  da.deepFileId ? loadDemoJsonForMatch(m, 'deep').catch(() => null) : Promise.resolve(null),
                ])
              : [null, null];
            if (mid && ov && typeof ov === 'object') overviewsByMatchId[mid] = ov;
            if (mid && dp && typeof dp === 'object') deepsByMatchId[mid] = dp;
            done += 1;
            if (!disposed) {
              localState.scouting.progress = { done, total: demoMatches.length };
              if (localState.archiveView === 'scouting') render();
            }
          }
        })
      );
      if (disposed) return;
      const report = computePersonalOpponentScouting(list, {
        overviewsByMatchId,
        deepsByMatchId,
        focusPlayer: getActivePlayer(),
        minGames: 3,
      });
      localState.scouting = {
        ...localState.scouting,
        status: 'ready',
        progress: { done: demoMatches.length, total: demoMatches.length },
        report,
        message: '',
      };
    } catch (err) {
      if (!disposed) {
        localState.scouting = {
          ...localState.scouting,
          status: 'error',
          message: err?.message || '',
        };
      }
    } finally {
      scoutingScanRunning = false;
      if (!disposed) render();
    }
  };

  const ensureMatchReplayHydrated = async (match, baseDeepDoc) => {
    const da = match?.demoArchive || {};
    const isClub = Boolean(da.isClubArchive && da.clubMatchId);
    const replayFileId = String(da.replayFileId || '').trim();
    if (!isClub && (!replayFileId || !getDriveAccessToken())) return baseDeepDoc || null;
    if (isClub && (!isLobbyMemberSession() || isPublicUserSession())) return baseDeepDoc || null;
    if (isClub && !replayFileId && !da.hasReplayFrames && baseDeepDoc?.replay_asset?.format !== 'mmr1') return baseDeepDoc || null;
    if (!window.CS2RadarMap?.resolveReplaySource) {
      await ensureRadarScript().catch(() => null);
    }
    const resolver = window.CS2RadarMap?.resolveReplaySource;
    if (typeof resolver !== 'function') return baseDeepDoc || null;
    const matchKey = String(match?.id || replayFileId || da.clubMatchId);
    const res = await resolver({
      matchKey,
      deepDoc: baseDeepDoc || null,
      loadReplayBinary: () => (isClub ? readClubReplayBinary(da.clubMatchId) : readPersonalReplayBinary(replayFileId)),
    }).catch(() => null);
    return res?.ok && res.deepDoc ? res.deepDoc : (baseDeepDoc || null);
  };

  const hasRoundReplaySnapshots = (deepDoc, roundNumber = null) => {
    if (!deepDoc || !Array.isArray(deepDoc.rounds)) return false;
    if (roundNumber != null && Number.isFinite(Number(roundNumber))) {
      const targetRn = Math.round(Number(roundNumber));
      const targetRound = deepDoc.rounds.find((r) => Number(r?.round_number) === targetRn);
      const snaps = Array.isArray(targetRound?.snapshots_by_player) ? targetRound.snapshots_by_player : [];
      return snaps.some((ps) => Array.isArray(ps?.rows) && ps.rows.length > 0);
    }
    return deepDoc.rounds.some((r) => {
      const snaps = Array.isArray(r?.snapshots_by_player) ? r.snapshots_by_player : [];
      return snaps.some((ps) => Array.isArray(ps?.rows) && ps.rows.length > 0);
    });
  };

  const showReplayRequiredForStratNotice = (locale = getLocale()) => {
    const isFa = locale === 'fa';
    const title = i18nT(
      'mistakes.replayRequiredForStratBoardTitle',
      {},
      isFa ? 'فایل بازپخش کامل موجود نیست' : 'Full replay frames are unavailable'
    );
    const body = i18nT(
      'mistakes.replayRequiredForStratBoardBody',
      {},
      isFa
        ? 'برای نمایش دقیق صحنهٔ واقعی بدون حدس‌زدن، لطفاً این دمو را دوباره آپلود کنید.'
        : 'To display the exact frozen real scene without guessing, please re-upload this demo.'
    );
    toast(`${title} — ${body}`, 'warn');
  };

  let replayHydrationInFlight = false;
  const ensureReplayReadyForMistake = async (matchObj, roundNumber = null) => {
    const baseDeep = localState.deepDoc;
    if (!baseDeep || typeof baseDeep !== 'object') {
      localState.replayHydrationStatus = 'missing';
      return { ready: false, reason: 'missing_deep_doc', deepDoc: null };
    }
    const embeddedCheck = window.CS2RadarMap?.hasEmbeddedReplaySnapshots;
    const hasEmbedded =
      (typeof embeddedCheck === 'function' ? Boolean(embeddedCheck(baseDeep)) : false) ||
      hasRoundReplaySnapshots(baseDeep, roundNumber);
    if (hasEmbedded && hasRoundReplaySnapshots(baseDeep, roundNumber)) {
      localState.replayHydrationStatus = 'ready';
      return { ready: true, reason: 'already_hydrated', deepDoc: baseDeep };
    }
    const da = matchObj?.demoArchive || {};
    const isClub = Boolean(da.isClubArchive && da.clubMatchId);
    const canTryHydrate =
      Boolean(da.replayFileId) ||
      Boolean(da.hasReplayFrames) ||
      (isClub && (baseDeep?.replay_asset?.format === 'mmr1' || Boolean(da.clubMatchId)));
    if (!canTryHydrate) {
      localState.replayHydrationStatus = 'missing';
      return { ready: false, reason: 'replay_missing', deepDoc: baseDeep };
    }
    if (replayHydrationInFlight) {
      return { ready: false, reason: 'hydration_in_flight', deepDoc: baseDeep };
    }
    replayHydrationInFlight = true;
    try {
      const hydrated = await ensureMatchReplayHydrated(matchObj, baseDeep);
      if (disposed) return { ready: false, reason: 'disposed', deepDoc: baseDeep };
      if (hydrated && hydrated !== baseDeep) {
        localState.deepDoc = hydrated;
      }
      const finalDeep = localState.deepDoc || hydrated || baseDeep;
      const readyNow = hasRoundReplaySnapshots(finalDeep, roundNumber);
      localState.replayHydrationStatus = readyNow ? 'ready' : 'error';
      return {
        ready: readyNow,
        reason: readyNow ? 'hydrated' : 'hydration_failed_or_empty',
        deepDoc: finalDeep,
      };
    } catch {
      localState.replayHydrationStatus = 'error';
      return { ready: false, reason: 'hydration_error', deepDoc: baseDeep };
    } finally {
      replayHydrationInFlight = false;
    }
  };

  const loadMatchDemoDocs = async () => {
    syncActiveMatch();
    const m = localState.activeMatch;
    if (!m || !hasDemoArchive(m) || !canLoadMatchDemo(m)) return;
    if (localState.demoLoading) return;
    const da = m.demoArchive || {};
    localState.demoLoading = true;
    render();
    try {
      const isClubArchive = Boolean(da.isClubArchive && da.clubMatchId);
      const [ov, dp, rp] = await Promise.all([
        (da.overviewFileId || isClubArchive) ? loadDemoJsonForMatch(m, 'overview').catch(() => null) : Promise.resolve(null),
        (da.deepFileId || isClubArchive) ? loadDemoJsonForMatch(m, 'deep').catch(() => null) : Promise.resolve(null),
        da.reportFileId ? loadDemoJsonForMatch(m, 'report').catch(() => null) : Promise.resolve(null),
      ]);
      if (disposed) return;
      let resolvedDeep = dp;
      let hydrationStatus = hasRoundReplaySnapshots(dp, null) ? 'ready' : 'missing';
      if (
        da.replayFileId ||
        da.hasReplayFrames ||
        (da.isClubArchive && (dp?.replay_asset?.format === 'mmr1' || Boolean(da.clubMatchId)))
      ) {
        resolvedDeep = await ensureMatchReplayHydrated(m, dp);
        if (disposed) return;
        hydrationStatus = hasRoundReplaySnapshots(resolvedDeep, null) ? 'ready' : 'error';
      }
      localState.overviewDoc = ov;
      localState.deepDoc = resolvedDeep;
      localState.reportDoc = rp;
      localState.replayHydrationStatus = hydrationStatus;
      if (ov) {
        void maybeLoadPlayerBans(ov, String(m.id || ''));
      }
      if (localState.activeTab === 'audit') {
        ensureAuditState();
      }
    } finally {
      localState.demoLoading = false;
      render();
    }
  };

  const maybeLoadPlayerBans = async (overviewDoc, targetMatchId) => {
    if (disposed || !overviewDoc || !isAuthenticated()) return;
    if (localState.bansFetchedForMatchId === targetMatchId && localState.playerBans.status !== 'idle') return;
    const steamIds = extractMatchScoreboardSteamIds(overviewDoc);
    if (!steamIds.length) {
      localState.bansFetchedForMatchId = targetMatchId;
      localState.playerBans = { status: 'idle', byId: {}, message: '' };
      return;
    }

    const now = Date.now();
    const cachedMap = {};
    const missing = [];
    for (const sid of steamIds) {
      const hit = BAN_STATUS_CACHE.get(sid);
      if (hit && now < hit.expiresAt) {
        cachedMap[sid] = hit.record;
      } else {
        missing.push(sid);
      }
    }

    localState.bansFetchedForMatchId = targetMatchId;
    if (!missing.length) {
      localState.playerBans = { status: 'ready', byId: cachedMap, message: '' };
      render();
      return;
    }

    localState.playerBans = { status: 'loading', byId: cachedMap, message: '' };
    render();
    try {
      const res = await rpc('steamPlayerBans', { steamIds: missing });
      if (disposed || localState.bansFetchedForMatchId !== targetMatchId) return;
      const merged = { ...cachedMap };
      if (res?.bans && typeof res.bans === 'object') {
        for (const [sid, rec] of Object.entries(res.bans)) {
          if (!rec || typeof rec !== 'object') continue;
          BAN_STATUS_CACHE.set(sid, { record: rec, expiresAt: Date.now() + BAN_STATUS_CACHE_TTL_MS });
          merged[sid] = rec;
        }
      }
      if (res?.available === false && res?.code === 'steam_api_key_missing') {
        localState.playerBans = {
          status: Object.keys(merged).length ? 'ready' : 'unavailable',
          byId: merged,
          message: String(res.message || ''),
        };
      } else if (res?.ok) {
        localState.playerBans = { status: 'ready', byId: merged, message: '' };
        recordMatchBanResult(targetMatchId, overviewDoc, merged, localState.matches, getActivePlayer());
      } else {
        localState.playerBans = { status: 'error', byId: merged, message: '' };
      }
    } catch {
      if (disposed || localState.bansFetchedForMatchId !== targetMatchId) return;
      localState.playerBans = { status: Object.keys(cachedMap).length ? 'ready' : 'error', byId: cachedMap, message: '' };
    }
    render();
  };

  const loadMatchInsightsCache = async (match) => {
    const midKey = String(match?.id || '').trim();
    if (!midKey) return null;
    if (MATCH_INSIGHTS_CACHE.has(midKey)) {
      return MATCH_INSIGHTS_CACHE.get(midKey);
    }
    const da = match?.demoArchive || {};
    if (!da.isClubArchive && da.insightsFileId && getDriveAccessToken()) {
      try {
        const remote = await loadDriveJsonCached(da.insightsFileId);
        if (remote && typeof remote === 'object') {
          MATCH_INSIGHTS_CACHE.set(midKey, remote);
          return remote;
        }
      } catch {}
    }
    return null;
  };

  const persistMatchInsightsPatch = (match, patch) => {
    const midKey = String(match?.id || '').trim();
    if (!midKey || !patch || typeof patch !== 'object') return;
    const prev = MATCH_INSIGHTS_CACHE.get(midKey) || {
      version: 1,
      analyzerVersion: INSIGHTS_ANALYZER_VERSION,
      matchId: midKey,
      recapByLocale: {},
      mistakesByLocale: {},
    };
    const nextDoc = mergeVersionedMatchInsightsCacheDoc(
      prev,
      patch,
      midKey,
      INSIGHTS_ANALYZER_VERSION
    );
    MATCH_INSIGHTS_CACHE.set(midKey, nextDoc);

    const da = match?.demoArchive || {};
    if (!da.isClubArchive && da.folderId && getDriveAccessToken()) {
      void saveMatchInsightsCacheToDrive(midKey, patch, nextDoc)
        .then((saved) => {
          if (saved?.fileId) {
            DRIVE_JSON_CACHE.set(saved.fileId, saved.doc);
            if (localState.activeMatch && String(localState.activeMatch.id) === midKey) {
              localState.activeMatch = {
                ...localState.activeMatch,
                demoArchive: {
                  ...localState.activeMatch.demoArchive,
                  insightsFileId: saved.fileId,
                  insightsFileName: saved.fileName,
                },
              };
            }
          }
        })
        .catch(() => {});
    }
  };

  const loadRecap = async () => {
    syncActiveMatch();
    const m = localState.activeMatch;
    if (!m || localState.recapLoading) return;
    const locale = getLocale();
    localState.recapLoading = true;
    render();
    try {
      const cachedDoc = await loadMatchInsightsCache(m);
      const cachedRecap = cachedDoc?.recapByLocale?.[locale];
      if (isInsightsRecapFresh(cachedRecap, INSIGHTS_ANALYZER_VERSION)) {
        if (!disposed) localState.recap = cachedRecap;
        return;
      }
      const res = await post('/api/personal/match-recap', {
        match: m,
        primaryDoc: localState.overviewDoc || null,
        secondaryDoc: localState.deepDoc || null,
        reportDoc: localState.reportDoc || null,
        personalDriveToken: getDriveAccessToken() || '',
        locale,
      });
      if (!disposed && res?.recap) {
        const recapVersion = String(
          res.recap.verdict_engine_version ||
          res.recap.verdictEngineVersion ||
          res.verdict_engine_version ||
          res.analyzerVersion ||
          INSIGHTS_ANALYZER_VERSION
        );
        const versionedRecap = {
          ...res.recap,
          verdict_engine_version: recapVersion,
          verdictEngineVersion: recapVersion,
        };
        localState.recap = versionedRecap;
        persistMatchInsightsPatch(m, {
          analyzerVersion: INSIGHTS_ANALYZER_VERSION,
          recapByLocale: { [locale]: versionedRecap },
        });
      }
    } catch {
      if (!disposed) {
        localState.recap = buildLocalFallbackRecap(m, locale);
      }
    } finally {
      localState.recapLoading = false;
      render();
    }
  };

  const buildPrecomputedMistakesResult = (deepDoc, overviewDoc, rawPid, locale) => {
    const preCol = deepDoc?.verdicts && typeof deepDoc.verdicts === 'object' && !Array.isArray(deepDoc.verdicts)
      ? deepDoc.verdicts
      : null;
    if (!preCol || preCol.verdict_engine_version !== INSIGHTS_ANALYZER_VERSION || !Array.isArray(preCol.verdicts)) {
      return null;
    }
    const preStatus = preCol.summary?.status;
    if (preStatus !== 'available' && preStatus !== 'limited') return null;

    const normSteam = (raw) => String(raw || '').replace(/^steam:/i, '').trim();
    const targetPid = normSteam(rawPid);
    const resolvedPid = targetPid ? `steam:${targetPid}` : '';
    const matchesPlayer = (item) => {
      if (!item || !resolvedPid) return false;
      const ids = Array.isArray(item.player_ids) && item.player_ids.length
        ? item.player_ids.map((x) => `steam:${normSteam(x)}`)
        : (item.player_id ? [`steam:${normSteam(item.player_id)}`] : []);
      return ids.includes(resolvedPid);
    };

    const allVerdicts = preCol.verdicts;
    const allMistakes = Array.isArray(preCol.mistakes)
      ? preCol.mistakes
      : allVerdicts.filter((v) => v?.polarity !== 'good_play');
    const allGoodPlays = Array.isArray(preCol.good_plays)
      ? preCol.good_plays
      : allVerdicts.filter((v) => v?.polarity === 'good_play');
    const playersList = Array.isArray(overviewDoc?.players) ? overviewDoc.players : [];
    const playerExists = Boolean(
      resolvedPid &&
      (playersList.some((p) => normSteam(p?.player_id) === targetPid) ||
        allVerdicts.some(matchesPlayer))
    );
    const usePlayerScope = Boolean(resolvedPid && playerExists);
    const mistakes = usePlayerScope
      ? allMistakes.filter((m) => m?.player_id && `steam:${normSteam(m.player_id)}` === resolvedPid)
      : allMistakes;
    const goodPlays = usePlayerScope ? allGoodPlays.filter(matchesPlayer) : allGoodPlays;
    const verdicts = usePlayerScope ? allVerdicts.filter(matchesPlayer) : allVerdicts;

    let summary = preCol.summary;
    if (usePlayerScope) {
      let high = 0;
      let medium = 0;
      let low = 0;
      let scopePlayer = 0;
      let scopeTeam = 0;
      const byCode = {};
      const byConfidence = { high: 0, medium: 0, low: 0 };
      for (const m of mistakes) {
        if (m?.severity === 'high') high += 1;
        else if (m?.severity === 'medium') medium += 1;
        else if (m?.severity === 'low') low += 1;
        if (m?.confidence === 'high') byConfidence.high += 1;
        else if (m?.confidence === 'medium') byConfidence.medium += 1;
        else if (m?.confidence === 'low') byConfidence.low += 1;
        if (m?.scope === 'team') scopeTeam += 1;
        else scopePlayer += 1;
        if (m?.code) byCode[m.code] = (byCode[m.code] || 0) + 1;
      }
      const total = mistakes.length;
      summary = {
        status: preStatus,
        total,
        total_mistakes: total,
        good_plays_total: goodPlays.length,
        high,
        medium,
        low,
        by_confidence: byConfidence,
        by_scope: { player: scopePlayer, team: scopeTeam },
        by_code: byCode,
        data_availability: preCol.summary?.data_availability || null,
        limitation: preCol.summary?.limitation ?? null,
      };
    }

    return {
      ok: true,
      geminiCallsUsed: 0,
      analyzerVersion: INSIGHTS_ANALYZER_VERSION,
      locale,
      scope: usePlayerScope ? 'player' : 'match',
      status: preStatus,
      verdict_engine_version: preCol.verdict_engine_version,
      is_legacy_demo: typeof preCol.is_legacy_demo === 'boolean' ? preCol.is_legacy_demo : null,
      recommend_reupload: typeof preCol.recommend_reupload === 'boolean' ? preCol.recommend_reupload : null,
      reupload_reason_code: preCol.reupload_reason_code || null,
      capabilities: preCol.capabilities || null,
      mistakes,
      good_plays: goodPlays,
      verdicts,
      summary,
      evaluations: {},
      fromPrecomputed: true,
    };
  };

  const loadMistakes = async () => {
    syncActiveMatch();
    const m = localState.activeMatch;
    if (!m || localState.mistakesLoading) return;
    if (!hasDemoArchive(m) && !localState.overviewDoc && !localState.deepDoc) return;
    if (!localState.overviewDoc && !localState.deepDoc && !canLoadMatchDemo(m)) return;
    const locale = getLocale();
    const player = getActivePlayer();
    const pid = String(player?.steamId || m.steamId || '');
    const cacheKey = `${locale}:${pid || 'default'}`;
    if (
      localState.mistakesResult &&
      isInsightsMistakesFresh(localState.mistakesResult, INSIGHTS_ANALYZER_VERSION) &&
      localState.mistakesLoadedKey === `${m.id}:${cacheKey}`
    ) {
      return;
    }

    // 0-network instant path: reuse precomputed v7.0 verdicts already embedded in deepDoc
    const precomputedRes = buildPrecomputedMistakesResult(localState.deepDoc, localState.overviewDoc, pid, locale);
    if (precomputedRes) {
      if (!disposed) {
        localState.mistakesResult = precomputedRes;
        localState.mistakesLoadedKey = `${m.id}:${cacheKey}`;
        if (localState.activeTab === 'audit') ensureAuditState();
        render();
      }
      persistMatchInsightsPatch(m, {
        analyzerVersion: INSIGHTS_ANALYZER_VERSION,
        mistakesByLocale: { [cacheKey]: precomputedRes, [locale]: precomputedRes },
      });
      return;
    }

    localState.mistakesLoading = true;
    render();
    try {
      const cachedDoc = await loadMatchInsightsCache(m);
      const cachedByKey = cachedDoc?.mistakesByLocale?.[cacheKey];
      const cachedByLocale = cachedDoc?.mistakesByLocale?.[locale];
      const cachedMistakes = isInsightsMistakesFresh(cachedByKey, INSIGHTS_ANALYZER_VERSION)
        ? cachedByKey
        : (isInsightsMistakesFresh(cachedByLocale, INSIGHTS_ANALYZER_VERSION) ? cachedByLocale : null);
      if (cachedMistakes) {
        if (!disposed) {
          localState.mistakesResult = cachedMistakes;
          localState.mistakesLoadedKey = `${m.id}:${cacheKey}`;
        }
        return;
      }
      const res = await post('/api/personal/match-mistakes', {
        match: m,
        overviewDoc: localState.overviewDoc || null,
        deepDoc: localState.deepDoc || null,
        playerId: pid,
        personalDriveToken: getDriveAccessToken() || '',
        locale,
      });
      if (!disposed && res && typeof res === 'object') {
        const versionedRes = {
          ...res,
          verdict_engine_version: res.verdict_engine_version || INSIGHTS_ANALYZER_VERSION,
        };
        localState.mistakesResult = versionedRes;
        localState.mistakesLoadedKey = `${m.id}:${cacheKey}`;
        if (versionedRes.status === 'available' || versionedRes.status === 'limited') {
          persistMatchInsightsPatch(m, {
            analyzerVersion: INSIGHTS_ANALYZER_VERSION,
            mistakesByLocale: { [cacheKey]: versionedRes, [locale]: versionedRes },
          });
        }
      }
    } catch {
      if (!disposed) {
        localState.mistakesResult = {
          status: 'unavailable',
          scope: 'player',
          mistakes: [],
          summary: { total: null, high: null, medium: null, low: null, by_code: {} },
        };
      }
    } finally {
      localState.mistakesLoading = false;
      if (localState.activeTab === 'audit') {
        ensureAuditState();
      }
      render();
      if (localState.highlightedMistake && !disposed) {
        const hlCard = container.querySelector('[data-mistake-card].is-highlighted');
        if (hlCard && typeof hlCard.scrollIntoView === 'function') {
          try {
            hlCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } catch {}
        }
      }
    }
  };

  const hydrateData = async () => {
    localState.hydrating = true;
    try {
      if (!isAuthenticated()) {
        await restoreSession().catch(() => {});
      }
      if (disposed) return;
      if (isAuthenticated() && isLobbyMemberSession() && !isPublicUserSession()) {
        if (!(getState().clubMatches || []).length) {
          await syncClubMatches({ force: true }).catch(() => {});
        } else {
          void syncClubMatches({ force: true }).catch(() => {});
        }
      }
      if (disposed) return;
      localState.matches = getMergedMatches();
      localState.showClubFilter = isLobbyMemberSession() && !isPublicUserSession();
      localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
      syncActiveMatch();
      render();

      if (isAuthenticated() && !(getState().matches || []).length && getDriveAccessToken()) {
        try {
          await loadMatchesIndex({ createIfMissing: false });
          if (!disposed) {
            localState.matches = getMergedMatches();
            localState.driveConnected = true;
          }
        } catch {}
      }
      if (disposed) return;
      syncActiveMatch();
    } finally {
      if (!disposed) {
        localState.hydrating = false;
        render();
      }
    }
    if (disposed) return;
    if (matchId && localState.activeMatch) {
      if (hasDemoArchive(localState.activeMatch) && canLoadMatchDemo(localState.activeMatch)) {
        await loadMatchDemoDocs();
      }
      if (disposed) return;
      if (pendingDeepLinkReplay && !pendingDeepLinkReplay.consumed) {
        if (localState.overviewDoc || localState.deepDoc) {
          const dl = consumePendingDeepLinkReplay();
          if (dl) {
            void openMatchRoundReplay(dl.round, {
              tick: dl.tick,
              criticalMomentId: dl.criticalMomentId,
              startSec: dl.sec,
              focusPlayerId: dl.focusPlayerId || null,
              level: dl.level || null,
              returnTab: dl.returnTab || null,
            });
          }
        } else if (!hasDemoArchive(localState.activeMatch)) {
          consumePendingDeepLinkReplay();
          toast(
            getLocale() === 'fa'
              ? 'این مسابقه فاقد فایل دمو برای پخش رادار ۲بعدی است.'
              : 'This match has no demo archive for 2D radar replay.',
            'warn'
          );
        } else if (!canLoadMatchDemo(localState.activeMatch)) {
          toast(
            i18nT(
              'radarReplay.deepLinkConnectDrive',
              {},
              getLocale() === 'fa'
                ? 'برای پرش دقیق به این صحنه در بازپخش ۲بعدی، ابتدا Google Drive را متصل کنید.'
                : 'Connect Google Drive to open this 2D replay moment.'
            ),
            'info'
          );
        }
      }
      if (localState.activeTab === 'recap' && !localState.recap) {
        void loadRecap();
      }
      if (localState.activeTab === 'mistakes' && !localState.mistakesResult) {
        void loadMistakes();
      }
      if (localState.activeTab === 'audit') {
        ensureAuditState();
        if (!localState.mistakesResult) void loadMistakes();
        void loadAuditStatus();
      }
    } else if (!matchId && localState.archiveView === 'teammates' && localState.teammates.status === 'idle') {
      void scanFrequentTeammates();
    } else if (!matchId && localState.archiveView === 'scouting' && localState.scouting.status === 'idle') {
      void scanPersonalOpponents();
    }
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const archiveViewBtn = target.closest('[data-archive-view]');
    if (archiveViewBtn && !matchId) {
      const rawNext = String(archiveViewBtn.getAttribute('data-archive-view') || '');
      const nextView = rawNext === 'teammates' || rawNext === 'scouting' ? rawNext : 'matches';
      if (nextView !== localState.archiveView) {
        localState.archiveView = nextView;
        if (typeof window !== 'undefined' && window.history?.replaceState) {
          const nextUrl = nextView === 'matches' ? '/matches' : `/matches?view=${nextView}`;
          try {
            window.history.replaceState({ path: nextUrl }, '', nextUrl);
          } catch {}
        }
        render();
        if (nextView === 'teammates' && (localState.teammates.status === 'idle' || localState.teammates.status === 'drive_disconnected')) {
          void scanFrequentTeammates();
        } else if (nextView === 'scouting' && (localState.scouting.status === 'idle' || localState.scouting.status === 'drive_disconnected')) {
          void scanPersonalOpponents();
        }
      }
      return;
    }

    const tmMinBtn = target.closest('[data-teammates-min-games]');
    if (tmMinBtn) {
      const nextMin = Number(tmMinBtn.getAttribute('data-teammates-min-games')) === 3 ? 3 : 2;
      localState.teammates.minGames = nextMin;
      render();
      return;
    }

    const tmActionBtn = target.closest('[data-teammates-action]');
    if (tmActionBtn) {
      const tmAct = tmActionBtn.getAttribute('data-teammates-action');
      if (tmAct === 'scan') {
        void scanFrequentTeammates({ force: true });
        return;
      }
      if (tmAct === 'ask-coach') {
        const isFa = getLocale() === 'fa';
        const prompt = isFa
          ? 'بر اساس ماتریس هم‌تیمی‌های مکرر شخصی من در CS2 Data، بگو با کدام هم‌تیمی‌ها بیشترین هم‌افزایی و نرخ برد را دارم و در ترید یا هم‌تیمی‌فلش روی چه نکته‌ای تمرکز کنم؟'
          : 'Based on my personal Frequent Teammates matrix in CS2 Data, which teammates give me the best win-rate synergy and what should I adjust in mutual trades or team flashes?';
        openChatWithPrompt({
          prompt,
          context: { dataSource: 'personal', scope: { mode: 'all' } },
          coachSceneContext: buildCoachSceneContext({
            source_page: 'match_detail',
            locale: getLocale(),
          }),
        });
        return;
      }
    }

    const scoutActionBtn = target.closest('[data-scout-action]');
    if (scoutActionBtn) {
      const scAct = scoutActionBtn.getAttribute('data-scout-action');
      if (scAct === 'scan') {
        void scanPersonalOpponents({ force: true });
        return;
      }
      if (scAct === 'ask-coach') {
        const isFa = getLocale() === 'fa';
        const ops = Array.isArray(localState.scouting.report?.opponents)
          ? localState.scouting.report.opponents.slice(0, 3)
          : [];
        const summary = ops.map((o) => `${o.name} (${o.games_against}g, WR ${o.win_rate_against_pct ?? '—'}%, ADR ${o.avg_adr ?? '—'})`).join(', ');
        const prompt = isFa
          ? `بر اساس تاریخچهٔ شخصی CS2 Data من، این حریف‌های تکراری (حداقل ۳ بازی) را تحلیل کن و یک ضد‌تاکتیک عملی بده: ${summary}`
          : `Based strictly on my personal CS2 Data demos, suggest concrete counter-tactics against my recurring opponents (3+ games): ${summary}`;
        openChatWithPrompt({
          prompt,
          context: { dataSource: 'personal', scope: { mode: 'all' } },
          coachSceneContext: buildCoachSceneContext({
            source_page: 'match_detail',
            locale: getLocale(),
          }),
        });
        return;
      }
    }

    const modeBtn = target.closest('[data-filter-mode]');
    if (modeBtn) {
      localState.filters.mode = modeBtn.getAttribute('data-filter-mode') || 'all';
      render();
      return;
    }

    const bannedToggleBtn = target.closest('[data-filter-banned]');
    if (bannedToggleBtn) {
      const next = !localState.filters.onlyBanned;
      localState.filters.onlyBanned = next;
      const snap = getCachedLobbyHealthSnapshot();
      if (next && snap.status !== 'ready' && snap.status !== 'loading' && getDriveAccessToken()) {
        void scanLobbyHealthForMatches(localState.matches, { focusPlayer: getActivePlayer() });
      }
      render();
      return;
    }

    const sbSortBtn = target.closest('[data-sb-sort]');
    if (sbSortBtn) {
      const nextKey = sbSortBtn.getAttribute('data-sb-sort') || 'score';
      const cur = localState.sbSort || { key: 'score', dir: 'desc' };
      const nextDir = cur.key === nextKey ? (cur.dir === 'desc' ? 'asc' : 'desc') : nextKey === 'name' ? 'asc' : 'desc';
      localState.sbSort = { key: nextKey, dir: nextDir };
      render();
      return;
    }

    const tabBtn = target.closest('[data-detail-tab]');
    if (tabBtn) {
      const nextTab = tabBtn.getAttribute('data-detail-tab') || 'overview';
      if (DETAIL_TABS.includes(nextTab) && nextTab !== localState.activeTab) {
        localState.activeTab = nextTab;
        if (typeof window !== 'undefined' && window.history?.replaceState && matchId) {
          const nextUrl = `/matches/${encodeURIComponent(matchId)}?tab=${nextTab}`;
          try {
            window.history.replaceState({ path: nextUrl }, '', nextUrl);
          } catch {}
        }
        render();
        if (!(typeof window !== 'undefined' && window.__CS2TourActive)) {
          scrollToPageTopInstant();
        }
        if (nextTab === 'recap' && !localState.recap) {
          void loadRecap();
        }
        if (nextTab === 'mistakes' && !localState.mistakesResult) {
          void loadMistakes();
        }
        if (nextTab === 'audit') {
          ensureAuditState();
          if (!localState.mistakesResult) void loadMistakes();
          void loadAuditStatus();
          render();
        }
      }
      return;
    }

    const auditSetBtn = target.closest('[data-audit-set-status]');
    if (auditSetBtn && localState.activeMatch) {
      const nextStatus = auditSetBtn.getAttribute('data-audit-set-status');
      const itemId = String(auditSetBtn.getAttribute('data-audit-id') || '');
      if (itemId && (nextStatus === 'ok' || nextStatus === 'bad')) {
        ensureAuditState();
        const prev = localState.auditDraft.reviews?.[itemId] || { status: '', note: '' };
        localState.auditDraft.reviews[itemId] = {
          status: prev.status === nextStatus ? '' : nextStatus,
          note: String(prev.note || ''),
        };
        saveAuditDraft(localState.auditMatchKey, localState.auditDraft);
        render();
      }
      return;
    }

    const auditRemoveMissed = target.closest('[data-audit-remove-missed]');
    if (auditRemoveMissed && localState.activeMatch) {
      const idx = Number(auditRemoveMissed.getAttribute('data-audit-remove-missed'));
      if (Number.isInteger(idx) && idx >= 0 && Array.isArray(localState.auditDraft?.missed)) {
        localState.auditDraft.missed.splice(idx, 1);
        saveAuditDraft(localState.auditMatchKey, localState.auditDraft);
        render();
      }
      return;
    }

    const auditActBtn = target.closest('[data-audit-action]');
    if (auditActBtn && localState.activeMatch) {
      const auditAct = auditActBtn.getAttribute('data-audit-action');
      const isFa = getLocale() === 'fa';
      if (auditAct === 'add-missed') {
        const roundEl = container.querySelector('[data-audit-missed-round]');
        const clockEl = container.querySelector('[data-audit-missed-clock]');
        const noteEl = container.querySelector('[data-audit-missed-note]');
        const note = String(noteEl?.value || '').trim();
        if (!note) {
          toast(isFa ? 'ابتدا توضیح رویداد جاافتاده را بنویسید.' : 'Enter a note for the missed event first.', 'warn');
          return;
        }
        if (!Array.isArray(localState.auditDraft.missed)) localState.auditDraft.missed = [];
        localState.auditDraft.missed.push({
          round: roundEl?.value ? Number(roundEl.value) : null,
          clock: String(clockEl?.value || '').trim(),
          note: note.slice(0, 400),
        });
        saveAuditDraft(localState.auditMatchKey, localState.auditDraft);
        render();
        return;
      }
      if (auditAct === 'submit') {
        if (localState.auditSubmitting) return;
        ensureAuditState();
        const stats = computeAuditCompletionStats(localState.auditItems, localState.auditDraft);
        if (!stats.canSubmit) {
          toast(
            stats.remaining > 0
              ? (isFa ? 'همهٔ موارد را ابتدا «درست» یا «غلط» بزنید.' : 'Mark every item as Correct or Wrong first.')
              : (isFa ? 'برای همهٔ موارد «غلط» نوشتن توضیح الزامی است.' : 'Add an explanation for every Wrong item first.'),
            'warn'
          );
          return;
        }
        const m = localState.activeMatch;
        const player = getActivePlayer();
        const metrics = extractMatchDetailMetrics(m, localState.overviewDoc, player);
        const payload = {
          matchKey: localState.auditMatchKey,
          mapName: m.mapName || localState.overviewDoc?.match?.map_name || 'cs2_map',
          focusPlayer: String(metrics.focusPlayer?.name || player?.name || ''),
          matchDate: String(m.date || '').slice(0, 32),
          score: `${m.team1Score ?? ''}-${m.team2Score ?? ''}`,
          items: localState.auditItems.map((it) => {
            const rev = localState.auditDraft.reviews?.[it.id] || {};
            return {
              id: it.id,
              section: it.section,
              round: it.round,
              clock: it.clock,
              code: it.code,
              actor: it.actor,
              isSelf: Boolean(it.isSelf),
              polarity: it.polarity,
              ...(it.scope ? { scope: it.scope } : {}),
              ...(it.confidence ? { confidence: it.confidence } : {}),
              ...(it.level ? { level: it.level } : {}),
              title: it.title,
              subtitle: it.subtitle,
              facts: Array.isArray(it.facts) ? it.facts : [],
              status: rev.status,
              note: String(rev.note || '').trim(),
            };
          }),
          missed: Array.isArray(localState.auditDraft.missed) ? localState.auditDraft.missed : [],
        };
        localState.auditSubmitting = true;
        render();
        try {
          const res = await post('/api/personal/audit/submit', payload);
          localState.auditLastResult = res;
          if (res?.bonus) {
            localState.auditBonusQuota = Math.max(0, Math.floor(Number(res.bonus.bonusDemoParses ?? localState.auditBonusQuota)));
            localState.auditAlreadyAwarded = Boolean(res.bonus.alreadyAudited || res.bonus.granted);
          }
          if (res?.quota) setQuota(res.quota);
          toast(
            res?.bonus?.granted
              ? (isFa ? 'بازرسی ارسال شد و +۱ سهمیهٔ دائمی آپلود دمو دریافت کردید!' : 'Audit submitted! +1 permanent bonus demo upload added.')
              : (isFa ? 'نسخهٔ جدید بازرسی با موفقیت ارسال شد.' : 'Updated audit submitted successfully.'),
            'success'
          );
        } catch (err) {
          toast(
            err?.message || (isFa ? 'ارسال بازرسی انجام نشد.' : 'Could not submit audit.'),
            'danger'
          );
        } finally {
          localState.auditSubmitting = false;
          render();
        }
        return;
      }
    }

    const mistakeTodoBtn = target.closest('[data-mistake-todo]');
    if (mistakeTodoBtn && localState.activeMatch) {
      ev.preventDefault();
      const mid = String(mistakeTodoBtn.getAttribute('data-mistake-todo') || '');
      if (!mid || localState.savingMistakeId || localState.addedMistakeIds.has(mid)) return;
      const locale = getLocale();
      const isFa = locale === 'fa';
      const player = getActivePlayer();
      const metrics = extractMatchDetailMetrics(localState.activeMatch, localState.overviewDoc, player);
      const mState = extractMatchMistakesState(
        localState.mistakesResult,
        metrics.focusPlayer,
        localState.overviewDoc,
        localState.deepDoc
      );
      const found =
        mState.mistakes.find((x, idx) => getMistakeStableId(x, idx) === mid) ||
        (() => {
          const cardEl = mistakeTodoBtn.closest('[data-mistake-card]');
          const cCode = cardEl?.getAttribute('data-mistake-code') || '';
          const cRound = cardEl?.getAttribute('data-mistake-round') || '';
          return cCode
            ? mState.mistakes.find(
                (x) => String(x.code || '') === cCode && String(x.round_number ?? '') === cRound
              ) || null
            : null;
        })();
      if (!found) return;
      const tTitle = i18nT(`mistakes.codes.${found.code}.title`, {}, '');
      const tSuggestion = i18nT(`mistakes.codes.${found.code}.suggestion`, {}, '');
      const entry = buildMistakeTodoEntry(found, localState.activeMatch, locale, {
        title: tTitle && !tTitle.startsWith('mistakes.') ? tTitle : '',
        suggestion: tSuggestion && !tSuggestion.startsWith('mistakes.') ? tSuggestion : '',
      });
      if (!entry) return;
      localState.savingMistakeId = mid;
      render();
      try {
        const res = await addPracticeTodos([entry], { source: 'manual' });
        localState.addedMistakeIds.add(mid);
        if (res?.added?.length) {
          toast(
            i18nT('mistakes.toastTodoAdded', {}, isFa ? 'تمرین این اشتباه به لیست To-Do داشبورد اضافه شد.' : 'Added practice drill to your dashboard To-Do List.'),
            'success'
          );
        } else {
          toast(
            i18nT('mistakes.toastTodoDuplicate', {}, isFa ? 'این تمرین قبلاً در لیست To-Do شما وجود داشت.' : 'This practice drill is already in your To-Do List.'),
            'info'
          );
        }
      } catch {
        toast(
          i18nT('mistakes.toastTodoError', {}, isFa ? 'افزودن به لیست To-Do ناموفق بود.' : 'Could not add this drill to your To-Do List.'),
          'danger'
        );
      } finally {
        localState.savingMistakeId = '';
        render();
      }
      return;
    }

    const mistakeAskBtn = target.closest('[data-mistake-ask]');
    if (mistakeAskBtn && localState.activeMatch) {
      ev.preventDefault();
      const mid = String(mistakeAskBtn.getAttribute('data-mistake-ask') || '');
      if (!mid) return;
      const locale = getLocale();
      const player = getActivePlayer();
      const metrics = extractMatchDetailMetrics(localState.activeMatch, localState.overviewDoc, player);
      const mState = extractMatchMistakesState(
        localState.mistakesResult,
        metrics.focusPlayer,
        localState.overviewDoc,
        localState.deepDoc
      );
      const verdictPool = mState.verdicts && mState.verdicts.length ? mState.verdicts : mState.mistakes;
      const found =
        verdictPool.find((x, idx) => getMistakeStableId(x, idx) === mid) ||
        (() => {
          const cardEl = mistakeAskBtn.closest('[data-mistake-card]');
          const cCode = cardEl?.getAttribute('data-mistake-code') || '';
          const cRound = cardEl?.getAttribute('data-mistake-round') || '';
          return cCode
            ? verdictPool.find(
                (x) => String(x.code || '') === cCode && String(x.round_number ?? '') === cRound
              ) || null
            : null;
        })();
      if (!found) return;
      const tTitle = i18nT(`mistakes.codes.${found.code}.title`, {}, '');
      const rawViewerSteam = String(player?.steamId || localState.activeMatch.steamId || '').trim();
      const viewerFocusId =
        metrics.focusPlayer?.player_id ||
        (rawViewerSteam ? (rawViewerSteam.startsWith('steam:') ? rawViewerSteam : `steam:${rawViewerSteam}`) : null);
      const viewerDisplayName = String(
        metrics.focusPlayer?.display_name || localState.activeMatch.steamPlayerName || player?.name || ''
      ).trim();
      const prompt = buildMistakeCoachPrompt(found, localState.activeMatch, locale, {
        title: tTitle && !tTitle.startsWith('mistakes.') ? tTitle : '',
        viewerPlayerId: viewerFocusId,
        viewerPlayerName: viewerDisplayName,
      });
      if (prompt) {
        const m = localState.activeMatch;
        const _mid = String(m.isClubMatch ? (m.clubMatchId || m.id || '') : (m.id || ''));
        const replayGate = await ensureReplayReadyForMistake(m, found.round_number ?? null);
        if (disposed) return;
        const hydratedDeep = replayGate.deepDoc || localState.deepDoc;
        const mistSnap = buildMistakeSceneSnapshot(
          found,
          hydratedDeep,
          localState.overviewDoc,
          metrics.focusPlayer,
          m,
          { focusPlayerId: viewerFocusId || found.player_id || null }
        );
        const anchorTickForAsk = found.tick ?? mistSnap?.tick ?? null;
        const mistIncidentFrame = replayGate.ready
          ? buildIncidentFrameWindow(hydratedDeep, {
              matchId: _mid || null,
              mapName: m.mapName || '',
              roundNumber: found.round_number ?? null,
              anchorTick: anchorTickForAsk,
              mistakeOrMoment: found,
              mistakeCode: found.code || '',
              adaptive: true,
              includeAdaptiveMeta: true,
            })
          : null;
        openChatWithPrompt({
          prompt,
          coachSceneContext: buildCoachSceneContext({
            source_page: 'match_mistakes',
            matchId: _mid || null,
            mapName: m.mapName || null,
            roundNumber: found.round_number ?? null,
            tick: found.tick ?? null,
            sec: found.sec ?? null,
            eventId: found.event_id || found.id || null,
            mistakeCode: found.code || null,
            focusPlayerId: viewerFocusId || found.player_id || null,
            callout: found.area_callout || found.zone || null,
            level: found.level || found.evidence?.level || null,
            utilityImpactTier: found.utility_impact_tier || null,
            ...(mistSnap ? { sceneSnapshot: mistSnap } : {}),
            locale,
          }),
          ...(mistIncidentFrame ? { incidentFrame: mistIncidentFrame } : {}),
          context: {
            dataSource: m.isClubMatch ? 'group' : 'personal',
            scope: { mode: 'match', matchId: _mid },
          },
        });
      }
      return;
    }

    const mistakeStratBtn = target.closest('[data-mistake-strat]');
    if (mistakeStratBtn && localState.activeMatch) {
      const mid = String(mistakeStratBtn.getAttribute('data-mistake-strat') || '');
      const locale = getLocale();
      const player = getActivePlayer();
      const metrics = extractMatchDetailMetrics(localState.activeMatch, localState.overviewDoc, player);
      const mState = extractMatchMistakesState(
        localState.mistakesResult,
        metrics.focusPlayer,
        localState.overviewDoc,
        localState.deepDoc
      );
      const verdictPool = mState.verdicts && mState.verdicts.length ? mState.verdicts : mState.mistakes;
      const found =
        verdictPool.find((x, idx) => getMistakeStableId(x, idx) === mid) ||
        (() => {
          const cardEl = mistakeStratBtn.closest('[data-mistake-card]');
          const cCode = cardEl?.getAttribute('data-mistake-code') || '';
          const cRound = cardEl?.getAttribute('data-mistake-round') || '';
          return cCode
            ? verdictPool.find(
                (x) => String(x.code || '') === cCode && String(x.round_number ?? '') === cRound
              ) || null
            : null;
        })();
      if (!found) return;
      const replayGate = await ensureReplayReadyForMistake(localState.activeMatch, found.round_number ?? null);
      if (disposed) return;
      if (!replayGate.ready) {
        if (replayGate.reason !== 'hydration_in_flight') {
          showReplayRequiredForStratNotice(locale);
        }
        return;
      }
      const hydratedDeep = replayGate.deepDoc || localState.deepDoc;
      const tTitle = i18nT(`mistakes.codes.${found.code}.title`, {}, '');
      const labelTitle = tTitle && !tTitle.startsWith('mistakes.') ? tTitle : String(found.code || '');
      const handoff = buildMistakeStratHandoffDraft(
        found,
        hydratedDeep,
        localState.overviewDoc,
        metrics.focusPlayer,
        localState.activeMatch,
        locale
      );
      const draftObj = handoff?.stratDraft || {
        map: localState.activeMatch.mapName || 'mirage',
        side: found.side || 'T',
        title: labelTitle,
        summary: String(found.detail || ''),
      };
      const momentSeed = handoff?.momentSeed || {
        id: found.event_id || found.id || mid,
        round_number: found.round_number ?? undefined,
        tick: found.tick ?? undefined,
        time_sec: found.sec ?? undefined,
        mistakeCode: found.code || undefined,
        callout: found.area_callout || found.zone || undefined,
        focus_player_id: metrics.focusPlayer?.player_id || player?.steamid || undefined,
        radar_position: found.radar_position || undefined,
      };
      const activeMatchId = String(
        localState.activeMatch.isClubMatch
          ? (localState.activeMatch.clubMatchId || localState.activeMatch.id || '')
          : (localState.activeMatch.id || '')
      ).trim();
      const anchorTickForStrat = found.tick ?? draftObj?.sceneSnapshot?.tick ?? null;
      const adaptiveIncidentFrame = buildIncidentFrameWindow(hydratedDeep, {
        matchId: activeMatchId || null,
        mapName: localState.activeMatch.mapName || '',
        roundNumber: found.round_number ?? null,
        anchorTick: anchorTickForStrat,
        mistakeOrMoment: found,
        mistakeCode: found.code || '',
        adaptive: true,
        includeAdaptiveMeta: true,
      });
      if (!adaptiveIncidentFrame) {
        showReplayRequiredForStratNotice(locale);
        return;
      }
      const victimPlayerId =
        found.victim_id ||
        found.evidence?.victim_id ||
        (found.code === 'MISSED_TRADE_OPPORTUNITY' ? found.player_id : null) ||
        null;
      const tradeCandidateIds = Array.from(
        new Set(
          [
            ...(Array.isArray(found.evidence?.support_teammate_ids) ? found.evidence.support_teammate_ids : []),
            ...(Array.isArray(found.player_ids) ? found.player_ids : []),
          ]
            .map((id) => String(id || '').trim())
            .filter((id) => id && id !== String(victimPlayerId || '').trim() && id !== String(found.attacker_id || '').trim())
        )
      ).slice(0, 6);
      const roundEvidence = {
        round_number: found.round_number ?? null,
        tick: anchorTickForStrat ?? null,
        mistake_code: found.code || null,
        severity: found.severity || null,
        callout: found.area_callout || found.zone || null,
        ...(found.detail ? { detail: String(found.detail).slice(0, 220) } : {}),
        ...(victimPlayerId ? { victim_id: String(victimPlayerId) } : {}),
        ...(found.attacker_id ? { attacker_id: String(found.attacker_id) } : {}),
        ...(tradeCandidateIds.length ? { support_teammate_ids: tradeCandidateIds } : {}),
      };
      openStratBoardFromMatchHandoff(
        {
          ...draftObj,
          title: labelTitle ? (draftObj.title || labelTitle) : draftObj.title,
        },
        momentSeed,
        null,
        localState.activeMatch,
        {
          sourcePage: 'mistakes',
          mistakeCode: found.code || '',
          roundNumber: found.round_number ?? undefined,
          tick: anchorTickForStrat ?? undefined,
          sec: found.sec ?? undefined,
          callout: found.area_callout || found.zone || undefined,
          focusPlayerId: metrics.focusPlayer?.player_id || player?.steamid || null,
          title: draftObj.title || labelTitle,
          notes: draftObj.notes || found.detail || '',
          requireReplayFrames: true,
          useDirectAi: true,
          mode: 'frozen_v8_2',
          incidentFrame: adaptiveIncidentFrame,
          victimPlayerId,
          tradeCandidateIds,
          roundEvidence,
          loadingButton: mistakeStratBtn,
        }
      );
      return;
    }

    const sevBtn = target.closest('button[data-mistake-severity], .match-mistake-filter[data-mistake-severity]');
    if (sevBtn && !sevBtn.hasAttribute('data-mistake-card')) {
      const nextSev = String(sevBtn.getAttribute('data-mistake-severity') || 'all');
      if (MISTAKE_SEVERITIES.includes(nextSev) && nextSev !== localState.mistakeSeverity) {
        localState.mistakeSeverity = nextSev;
        render();
      }
      return;
    }

    const uncertainToggleBtn = target.closest('[data-verdict-uncertain-toggle]');
    if (uncertainToggleBtn) {
      ev.preventDefault();
      const forced = uncertainToggleBtn.getAttribute('data-verdict-uncertain-toggle');
      localState.mistakeIncludeUncertain = forced === '1' ? true : !localState.mistakeIncludeUncertain;
      render();
      return;
    }

    const polarityBtn = target.closest('[data-verdict-polarity]');
    if (polarityBtn && !polarityBtn.hasAttribute('data-mistake-card')) {
      const nextPol = String(polarityBtn.getAttribute('data-verdict-polarity') || 'all');
      if (VERDICT_POLARITIES.includes(nextPol) && nextPol !== localState.verdictPolarity) {
        localState.verdictPolarity = nextPol;
        render();
      }
      return;
    }

    const scopeBtn = target.closest('[data-verdict-scope]');
    if (scopeBtn && !scopeBtn.hasAttribute('data-mistake-card')) {
      const nextScope = String(scopeBtn.getAttribute('data-verdict-scope') || 'all');
      if (VERDICT_SCOPES.includes(nextScope) && nextScope !== localState.verdictScope) {
        localState.verdictScope = nextScope;
        render();
      }
      return;
    }

    const mistakeRadarBtn = target.closest('[data-mistake-radar]');
    if (mistakeRadarBtn && localState.activeMatch) {
      ev.preventDefault();
      const mid = String(mistakeRadarBtn.getAttribute('data-mistake-radar') || '');
      if (!mid) return;
      const locale = getLocale();
      const isFa = locale === 'fa';
      const player = getActivePlayer();
      const metrics = extractMatchDetailMetrics(localState.activeMatch, localState.overviewDoc, player);
      const mState = extractMatchMistakesState(
        localState.mistakesResult,
        metrics.focusPlayer,
        localState.overviewDoc,
        localState.deepDoc
      );
      const verdictPool = mState.verdicts && mState.verdicts.length ? mState.verdicts : mState.mistakes;
      const found = verdictPool.find((x, idx) => getMistakeStableId(x, idx) === mid) || null;
      if (!found || found.round_number == null || Number(found.round_number) <= 0) return;
      const roundObj = (metrics.rounds || []).find((r) => Number(r.round_number) === Number(found.round_number)) || null;
      const rawViewerSteam = String(player?.steamId || localState.activeMatch.steamId || '').trim();
      const viewerFocusId =
        metrics.focusPlayer?.player_id ||
        metrics.focusPlayerId ||
        (rawViewerSteam ? (rawViewerSteam.startsWith('steam:') ? rawViewerSteam : `steam:${rawViewerSteam}`) : null);
      void openMatchRoundReplay(found.round_number, {
        roundObj,
        tick: found.tick ?? null,
        startSec: found.sec ?? null,
        level: found.level || found.evidence?.level || null,
        focusPlayerId: viewerFocusId || (found.scope === 'player' ? (found.player_id || null) : null),
        returnTab: 'mistakes',
        triggerEl: mistakeRadarBtn,
        loadingLabel: isFa ? 'در حال باز کردن رادار...' : 'Opening radar…',
      });
      return;
    }

    const aimInfoBtn = target.closest('[data-aim-info-btn]');
    if (aimInfoBtn && localState.activeMatch) {
      ev.preventDefault();
      ev.stopPropagation();
      const metricKey = String(aimInfoBtn.getAttribute('data-aim-info-btn') || '').trim();
      if (metricKey) {
        openAimMetricInfoModal(metricKey, localState.activeMatch);
      }
      return;
    }

    const econViewBtn = target.closest('[data-econ-view]');
    if (econViewBtn && localState.activeMatch) {
      ev.preventDefault();
      const nextView = econViewBtn.getAttribute('data-econ-view') === 'player' ? 'player' : 'team';
      if (localState.econView !== nextView) {
        localState.econView = nextView;
        render();
      }
      return;
    }

    const econInfoBtn = target.closest('[data-econ-info-btn]');
    if (econInfoBtn && localState.activeMatch) {
      ev.preventDefault();
      ev.stopPropagation();
      openEconRuleInfoModal();
      return;
    }

    const swingReplayFallbackBtn = target.closest('[data-swing-replay-btn]');
    if (swingReplayFallbackBtn && localState.activeMatch && !ev.defaultPrevented) {
      ev.preventDefault();
      const swingRoot = swingReplayFallbackBtn.closest('[data-swing-root]');
      const attrRound = Number(
        swingReplayFallbackBtn.getAttribute('data-round-number') ||
        swingRoot?.getAttribute('data-swing-active-round') ||
        localState.swingActiveRound
      );
      if (Number.isFinite(attrRound) && attrRound > 0) {
        localState.swingActiveRound = attrRound;
        const isFa = getLocale() === 'fa';
        void openMatchRoundReplay(attrRound, {
          leadInSec: 3,
          triggerEl: swingReplayFallbackBtn,
          loadingLabel: isFa ? 'در حال باز کردن رادار…' : 'Opening radar…',
        });
      }
      return;
    }

    const tpBtn = target.closest('[data-tp-round]');
    if (tpBtn && localState.activeMatch) {
      const roundNum = Number(tpBtn.getAttribute('data-tp-round'));
      if (Number.isFinite(roundNum) && roundNum > 0) {
        openTurningPointModal(roundNum, localState.activeMatch);
      }
      return;
    }

    const actionBtn = target.closest('[data-matches-action], [data-action]');
    if (actionBtn) {
      const act =
        actionBtn.getAttribute('data-matches-action') || actionBtn.getAttribute('data-action');
      if (act === 'matches-sign-in') {
        try {
          await signInWithGoogle();
          await hydrateData();
        } catch (err) {
          toast(err?.message || 'Sign-in failed', 'danger');
        }
        return;
      }
      if (act === 'connect-drive') {
        try {
          await connectPersonalDrive(false);
          localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
          const res = await loadMatchesIndex({ createIfMissing: false, forceReload: true });
          if (Array.isArray(res?.index?.matches)) localState.matches = res.index.matches;
          render();
          if (matchId) {
            await loadMatchDemoDocs();
            if (pendingDeepLinkReplay && !pendingDeepLinkReplay.consumed && (localState.overviewDoc || localState.deepDoc)) {
              const dl = consumePendingDeepLinkReplay();
              if (dl) {
                void openMatchRoundReplay(dl.round, {
                  tick: dl.tick,
                  criticalMomentId: dl.criticalMomentId,
                  startSec: dl.sec,
                  focusPlayerId: dl.focusPlayerId || null,
                  level: dl.level || null,
                  returnTab: dl.returnTab || null,
                });
              }
            }
            if (localState.activeTab === 'mistakes' && !localState.mistakesResult) {
              void loadMistakes();
            }
          } else if (localState.archiveView === 'teammates') {
            void scanFrequentTeammates({ force: true });
          } else if (localState.archiveView === 'scouting') {
            void scanPersonalOpponents({ force: true });
          }
        } catch (err) {
          toast(err?.message || 'Could not connect Google Drive', 'danger');
        }
        return;
      }
      if (act === 'teammates-scan') {
        void scanFrequentTeammates({ force: true });
        return;
      }
      if (act === 'scout-scan') {
        void scanPersonalOpponents({ force: true });
        return;
      }
      if (act === 'scout-clear-query') {
        localState.scouting.query = '';
        render();
        return;
      }
      if (act === 'teammates-min-2') {
        localState.teammates.minGames = 2;
        render();
        return;
      }
      if (act === 'matches-reset-filters') {
        localState.filters = { map: 'all', mode: 'all', query: '', sort: 'newest', onlyBanned: false };
        render();
        return;
      }
      if (act === 'copy-discord') {
        const text =
          localState.recap?.discordText ||
          buildLocalFallbackRecap(localState.activeMatch, getLocale()).discordText;
        const ok = await copyTextSafe(text);
        toast(
          ok
            ? getLocale() === 'fa'
              ? 'خلاصه بازی برای دیسکورد کپی شد.'
              : 'Discord recap copied to clipboard.'
            : getLocale() === 'fa'
              ? 'کپی خودکار انجام نشد.'
              : 'Could not copy automatically.',
          ok ? 'success' : 'warn'
        );
        return;
      }
      if (act === 'refresh-recap') {
        void loadRecap();
        return;
      }
      if (act === 'ask-selected-zone' && localState.activeMatch) {
        const m = localState.activeMatch;
        const zone = radarViewState.selectedZone || radarViewState.hoveredZone || '';
        if (window.CS2RadarMap && lastRadarDataset && zone) {
          const queryObj = window.CS2RadarMap.buildRadarCoachQuery(lastRadarDataset, radarViewState, {
            zoneName: zone,
            eventFocus: radarViewState.selectedEventType || 'all',
            mode: 'single',
            locale: getLocale(),
          });
          if (queryObj) {
            setChatRadarFocus(queryObj.radarFocus);
            const _mid = String(m.isClubMatch ? (m.clubMatchId || m.id || '') : (m.id || ''));
            openChatWithPrompt({
              prompt: queryObj.prompt,
              radarFocus: queryObj.radarFocus,
              coachSceneContext: mergeCoachSceneContexts(
                buildCoachSceneContext({
                  source_page: 'radar_overview',
                  matchId: _mid || null,
                  mapName: m.mapName || null,
                  locale: getLocale(),
                }),
                queryObj.coachSceneContext || null
              ),
              context: {
                dataSource: m.isClubMatch ? 'group' : 'personal',
                scope: { mode: 'match', matchId: _mid },
              },
            });
            return;
          }
        }
        const mapLabel = formatMapLabel(m.mapName);
        const prompt =
          getLocale() === 'fa'
            ? `مهم‌ترین زون‌های مرگ و درگیری من روی ${mapLabel} در بازی ${m.team1Score}:${m.team2Score} را تحلیل کن، یک تغییر تاکتیکی بده و اگر الگوی مکانی مشخص است چیدمان اصلاحی آن را روی تخته تاکتیک رسم کن.`
            : `Analyze my key kill and death zones on ${mapLabel} (${m.team1Score}:${m.team2Score}), give one tactical adjustment, and draw the corrective setup on the Strat Board if localized.`;
        const _mid = String(m.isClubMatch ? (m.clubMatchId || m.id || '') : (m.id || ''));
        openChatWithPrompt({
          prompt,
          coachSceneContext: buildCoachSceneContext({
            source_page: 'radar_overview',
            matchId: _mid || null,
            mapName: m.mapName || null,
            locale: getLocale(),
          }),
          context: {
            dataSource: m.isClubMatch ? 'group' : 'personal',
            scope: { mode: 'match', matchId: _mid },
          },
        });
        return;
      }
      if (act === 'export-match-jpeg' && localState.activeMatch) {
        const player = getActivePlayer();
        const metrics = extractMatchDetailMetrics(localState.activeMatch, localState.overviewDoc, player);
        actionBtn.disabled = true;
        try {
          await exportMatchShareCardJpeg(localState.activeMatch, metrics, {
            locale: getLocale(),
            playerName: String(player?.name || ''),
          });
        } finally {
          actionBtn.disabled = false;
        }
        return;
      }
      if (act === 'ask-match-coach' && localState.activeMatch) {
        const m = localState.activeMatch;
        const mapLabel = formatMapLabel(m.mapName);
        const kda = `${m.stats?.kills ?? 0}/${m.stats?.deaths ?? 0}/${m.stats?.assists ?? 0}`;
        const prompt =
          getLocale() === 'fa'
            ? `این بازی روی ${mapLabel} با نتیجه ${m.team1Score}:${m.team2Score} و آمار ${kda} (ADR ${m.stats?.adr ?? 0}) را تحلیل کن، ۲ نکتهٔ عملی بده و برای مهم‌ترین نقطهٔ ضعف یک چیدمان اصلاحی روی تخته تاکتیک رسم کن.`
            : `Analyze this ${mapLabel} match (${m.team1Score}:${m.team2Score}, ${kda}, ADR ${m.stats?.adr ?? 0}), give 2 concrete adjustments, and draw a corrective Strat Board diagram for my biggest positional leak.`;
        const _mid = String(m.isClubMatch ? (m.clubMatchId || m.id || '') : (m.id || ''));
        openChatWithPrompt({
          prompt,
          coachSceneContext: buildCoachSceneContext({
            source_page: 'match_detail',
            matchId: _mid || null,
            mapName: m.mapName || null,
            locale: getLocale(),
          }),
          context: {
            dataSource: m.isClubMatch ? 'group' : 'personal',
            scope: { mode: 'match', matchId: _mid },
          },
        });
        return;
      }
      if (act === 'edit-match' && localState.activeMatch && !localState.activeMatch.isClubMatch) {
        openEditMatchModal(localState.activeMatch);
        return;
      }
      if (act === 'delete-match' && localState.activeMatch && !localState.activeMatch.isClubMatch) {
        try {
          const res = await deletePersonalMatch(localState.activeMatch.id, { requireConfirm: true });
          if (res?.deleted) {
            removeMatch(localState.activeMatch.id);
            toast(
              getLocale() === 'fa' ? 'مسابقه حذف شد.' : 'Match deleted.',
              'success'
            );
            if (ctx?.router?.navigate) {
              void ctx.router.navigate('/matches');
            }
          }
        } catch (err) {
          toast(err?.message || 'Could not delete match', 'danger');
        }
        return;
      }
    }

    const row = target.closest('.matches-row[data-match-href]');
    if (row && !target.closest('a')) {
      const href = row.getAttribute('data-match-href');
      if (href && ctx?.router?.navigate) {
        void ctx.router.navigate(href);
      }
    }
  };

  const onChange = (ev) => {
    const target = ev.target;
    if (!target) return;
    if (target.matches?.('[data-filter-map]')) {
      localState.filters.map = target.value || 'all';
      render();
    } else if (target.matches?.('[data-filter-sort]')) {
      localState.filters.sort = target.value || 'newest';
      render();
    } else if (target.matches?.('[data-teammates-sort]')) {
      localState.teammates.sort = target.value || 'games';
      render();
    } else if (target.matches?.('[data-scout-sort]')) {
      localState.scouting.sort = target.value || 'games';
      render();
    } else if (target.matches?.('[data-audit-filter="section"]')) {
      localState.auditFilterSection = target.value || 'all';
      render();
    } else if (target.matches?.('[data-audit-filter="status"]')) {
      localState.auditFilterStatus = target.value || 'all';
      render();
    }
  };

  const onInput = (ev) => {
    const target = ev.target;
    if (target?.matches?.('[data-filter-query]')) {
      localState.filters.query = target.value || '';
      const selStart = target.selectionStart;
      render();
      const nextInput = container.querySelector('[data-filter-query]');
      if (nextInput) {
        nextInput.focus();
        try {
          if (typeof selStart === 'number') nextInput.setSelectionRange(selStart, selStart);
        } catch {}
      }
    } else if (target?.matches?.('[data-scout-query]')) {
      localState.scouting.query = target.value || '';
      const selStart = target.selectionStart;
      render();
      const nextInput = container.querySelector('[data-scout-query]');
      if (nextInput) {
        nextInput.focus();
        try {
          if (typeof selStart === 'number') nextInput.setSelectionRange(selStart, selStart);
        } catch {}
      }
    } else if (target?.matches?.('[data-audit-note]')) {
      const itemId = String(target.getAttribute('data-audit-note') || '');
      if (itemId) {
        if (!localState.auditDraft.reviews) localState.auditDraft.reviews = {};
        const prev = localState.auditDraft.reviews[itemId] || { status: '', note: '' };
        const nextNote = String(target.value || '');
        localState.auditDraft.reviews[itemId] = { status: prev.status || '', note: nextNote };
        saveAuditDraft(localState.auditMatchKey, localState.auditDraft);
        const needsNote = prev.status === 'bad' && !nextNote.trim();
        const card = target.closest('[data-audit-item]');
        if (card) card.classList.toggle('is-missing-note', needsNote);
        target.classList.toggle('is-required-error', needsNote);
        const wrap = target.parentElement;
        if (wrap) {
          const oldMsg = wrap.querySelector('.audit-req-msg');
          if (needsNote && !oldMsg) {
            const msgEl = document.createElement('span');
            msgEl.className = 'audit-req-msg';
            msgEl.textContent = getLocale() === 'fa'
              ? 'برای ثبت گزینهٔ «غلط» نوشتن توضیح الزامی است.'
              : 'An explanation is required when marked Wrong.';
            wrap.appendChild(msgEl);
          } else if (!needsNote && oldMsg) {
            oldMsg.remove();
          }
        }
        const stats = computeAuditCompletionStats(localState.auditItems, localState.auditDraft);
        const submitBtn = container.querySelector('[data-audit-action="submit"]');
        if (submitBtn) submitBtn.disabled = !(stats.canSubmit && !localState.auditSubmitting);
        const hintEl = container.querySelector('.audit-submit-row > span');
        if (hintEl) {
          const isFa = getLocale() === 'fa';
          hintEl.classList.toggle('audit-hint-ready', stats.canSubmit);
          hintEl.classList.toggle('text-muted', !stats.canSubmit);
          hintEl.textContent = stats.remaining > 0
            ? (isFa ? `${fmtDigits(stats.remaining)} مورد هنوز «درست» یا «غلط» نخورده است.` : `${stats.remaining} item(s) still need Correct or Wrong selected.`)
            : stats.missingBadNotes > 0
              ? (isFa ? `برای ${fmtDigits(stats.missingBadNotes)} مورد «غلط» توضیح بنویسید تا دکمهٔ ارسال فعال شود.` : `Add a note for all ${stats.missingBadNotes} Wrong item(s) to enable submission.`)
              : (isFa ? 'بازرسی کامل است و آمادهٔ ارسال برای ادمین.' : 'Audit complete and ready to submit.');
        }
      }
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const row = ev.target?.closest?.('.matches-row[data-match-href]');
    if (row && !ev.target.closest('a')) {
      ev.preventDefault();
      const href = row.getAttribute('data-match-href');
      if (href && ctx?.router?.navigate) {
        void ctx.router.navigate(href);
      }
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  container.addEventListener('input', onInput);
  container.addEventListener('keydown', onKeyDown);

  const unsubStore = subscribe(() => {
    if (disposed) return;
    localState.matches = getMergedMatches();
    localState.showClubFilter = isLobbyMemberSession() && !isPublicUserSession();
    syncActiveMatch();
    render();
    if (matchId && localState.activeMatch && hasDemoArchive(localState.activeMatch) && canLoadMatchDemo(localState.activeMatch) && !localState.overviewDoc && !localState.demoLoading) {
      void loadMatchDemoDocs();
    }
  }, ['matches', 'clubMatches', 'session']);

  const unsubDrive = subscribeDriveState(() => {
    if (disposed) return;
    localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
    render();
  });

  const unsubHealth = subscribeLobbyHealth((snap) => {
    if (disposed || matchId) return;
    localState.lobbyHealth = snap;
    if (snap?.status !== 'loading') {
      render();
    }
  });

  let activeEditCleanup = null;

  const openEditMatchModal = (match) => {
    if (!match || typeof document === 'undefined') return;
    if (activeEditCleanup) {
      activeEditCleanup();
      activeEditCleanup = null;
    }

    const locale = getLocale();
    const isFa = locale === 'fa';
    const parsedDate = parseIsoYmd(match.date || new Date().toISOString());
    let selectedIso = toIsoYmd(parsedDate.gy, parsedDate.gm, parsedDate.gd);
    let saving = false;

    const backdrop = document.createElement('div');
    backdrop.className = 'match-edit-backdrop';
    backdrop.setAttribute('role', 'presentation');
    backdrop.innerHTML = `
      <div class="match-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="match-edit-title" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-edit-head">
          <h2 id="match-edit-title">${esc(isFa ? 'ویرایش بازی' : 'Edit Match')}</h2>
          <button type="button" class="match-edit-close" data-edit-close aria-label="${esc(isFa ? 'بستن' : 'Close')}">✕</button>
        </div>
        <form class="match-edit-form" id="match-edit-form" autocomplete="off">
          <div class="field">
            <label class="field__label" for="match-edit-name">${esc(isFa ? 'عنوان بازی' : 'Match Title')}</label>
            <input class="input" id="match-edit-name" type="text" maxlength="120" value="${esc(match.title || '')}" placeholder="${esc(isFa ? `اختیاری — پیش‌فرض: ${formatMapLabel(match.mapName)}` : `Optional — defaults to ${formatMapLabel(match.mapName)}`)}">
          </div>
          <div class="field">
            <span class="field__label">${esc(isFa ? 'تاریخ بازی (شمسی)' : 'Match Date (Gregorian)')}</span>
            <div id="match-edit-date-host"></div>
          </div>
          <div class="match-edit-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-edit-close>${esc(isFa ? 'انصراف' : 'Cancel')}</button>
            <button type="submit" class="btn btn--primary btn--sm" id="match-edit-save">${esc(isFa ? 'ذخیره تغییرات' : 'Save Changes')}</button>
          </div>
        </form>
      </div>`;

    document.body.appendChild(backdrop);
    lockBodyScroll();

    const dateHost = backdrop.querySelector('#match-edit-date-host');
    const picker = attachDatePicker(dateHost, {
      value: selectedIso,
      locale,
      onSelect: (iso) => {
        selectedIso = iso;
      },
    });

    const closeModal = () => {
      picker.destroy();
      backdrop.remove();
      document.removeEventListener('keydown', onModalKey);
      unlockBodyScroll();
      if (activeEditCleanup === closeModal) activeEditCleanup = null;
    };
    activeEditCleanup = closeModal;

    const onModalKey = (ev) => {
      if (ev.key === 'Escape' && !ev.defaultPrevented && !backdrop.querySelector('.mm-cal-pop')) {
        closeModal();
      }
    };
    document.addEventListener('keydown', onModalKey);

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop || ev.target.closest?.('[data-edit-close]')) {
        if (!saving) closeModal();
      }
    });

    const form = backdrop.querySelector('#match-edit-form');
    const titleInput = backdrop.querySelector('#match-edit-name');
    const saveBtn = backdrop.querySelector('#match-edit-save');
    titleInput?.focus();

    form?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (saving) return;
      saving = true;
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = isFa ? 'در حال ذخیره...' : 'Saving...';
      }
      try {
        const nextTitle = String(titleInput?.value || '').trim();
        const nextDate = picker.getValue() || selectedIso;
        const res = await updatePersonalMatch(match.id, {
          title: nextTitle,
          date: nextDate,
        });
        if (res?.match) {
          upsertMatch(res.match);
          localState.activeMatch = res.match;
        }
        toast(isFa ? 'اطلاعات بازی به‌روزرسانی شد.' : 'Match updated.', 'success');
        closeModal();
        render();
      } catch (err) {
        toast(err?.message || (isFa ? 'ذخیره تغییرات ناموفق بود.' : 'Could not update match.'), 'danger');
        saving = false;
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = isFa ? 'ذخیره تغییرات' : 'Save Changes';
        }
      }
    });
  };

  const openMatchRoundReplay = async (
    rawRoundNum,
    {
      tpObj = null,
      roundObj = null,
      swingRec = null,
      leadInSec = 4,
      tick = null,
      criticalMomentId = null,
      startSec = null,
      focusPlayerId: explicitFocusId = null,
      level = null,
      returnTab = null,
      triggerEl = null,
      loadingLabel = '',
      beforeLaunch = null,
    } = {}
  ) => {
    const match = localState.activeMatch;
    const roundNum = Number(rawRoundNum);
    if (!match || !Number.isFinite(roundNum) || roundNum <= 0) return;
    if (replayLaunchBusy) {
      toast(
        getLocale() === 'fa' ? 'رادار در حال بارگذاری است، لطفاً چند لحظه صبر کنید.' : 'Radar replay is already opening…',
        'info'
      );
      return;
    }
    replayLaunchBusy = true;
    const origLabel = triggerEl ? triggerEl.textContent : '';
    if (triggerEl) {
      triggerEl.disabled = true;
      if (loadingLabel) triggerEl.textContent = loadingLabel;
    }
    const locale = getLocale();
    const isFa = locale === 'fa';
    const player = getActivePlayer();
    try {
      const hasDeepArchive = Boolean(match?.demoArchive?.deepFileId || (match?.demoArchive?.isClubArchive && match?.demoArchive?.clubMatchId));
      if (!localState.deepDoc && hasDeepArchive && canLoadMatchDemo(match)) {
        const fetchedDeep = await loadDemoJsonForMatch(match, 'deep').catch(() => null);
        if (fetchedDeep && typeof fetchedDeep === 'object' && !disposed) {
          localState.deepDoc = fetchedDeep;
        }
      }
      if (!localState.overviewDoc && !localState.deepDoc) {
        toast(
          match?.isClubMatch
            ? (isFa ? 'فایل دمو برای این مسابقهٔ کلاب ۵v۵ در دسترس نیست.' : 'Demo file is unavailable for this 5v5 Club match.')
            : (isFa
              ? 'برای پخش این راند در رادار، ابتدا فایل دمو را از Google Drive متصل کنید.'
              : 'Connect Google Drive with this demo archive to play this round in radar.'),
          'warning'
        );
        return;
      }
      if (!window.CS2RadarMap) {
        await ensureRadarScript();
      }
      if (disposed || !window.CS2RadarMap?.openRadarFullscreen) {
        toast(isFa ? 'موتور رادار در دسترس نیست.' : 'Radar engine is unavailable.', 'error');
        return;
      }
      if ((match?.demoArchive?.replayFileId || match?.demoArchive?.isClubArchive) && !window.CS2RadarMap.hasEmbeddedReplaySnapshots?.(localState.deepDoc)) {
        const hydrated = await ensureMatchReplayHydrated(match, localState.deepDoc);
        if (hydrated && !disposed) {
          localState.deepDoc = hydrated;
        }
      }
      const rawFocusSteam = String(player?.steamId || match.steamId || '').trim();
      const defaultFocusId = rawFocusSteam
        ? (rawFocusSteam.startsWith('steam:') ? rawFocusSteam : `steam:${rawFocusSteam}`)
        : null;
      const focusPlayerId =
        explicitFocusId && /^[A-Za-z0-9_.:@-]{1,128}$/.test(String(explicitFocusId).trim())
          ? String(explicitFocusId).trim()
          : defaultFocusId;
      const effectiveMapName =
        match.mapName ||
        localState.overviewDoc?.match?.map_name ||
        localState.deepDoc?.coordinate_system?.map_name ||
        '';
      const dataset = window.CS2RadarMap.extractMatchRadarPoints({
        overview: localState.overviewDoc,
        deep: localState.deepDoc,
        mapName: effectiveMapName,
        focusSteamId: rawFocusSteam,
        focusPlayerName: match.steamPlayerName || player?.name || '',
        focusStats: match.stats || null,
        focusScope: radarViewState.focusScope,
      });
      lastRadarDataset = dataset;
      if (!dataset || !dataset.supported) {
        toast(isFa ? 'نقشهٔ این مسابقه توسط رادار ۲بعدی پشتیبانی نمی‌شود.' : 'This map is not supported by the 2D radar.', 'warning');
        return;
      }
      const metrics = extractMatchDetailMetrics(match, localState.overviewDoc, player);
      const effectiveRoundObj =
        roundObj ||
        metrics.rounds.find((r) => Number(r?.round_number) === roundNum) ||
        null;
      const effectiveTpObj =
        tpObj ||
        (swingRec?.topEvent?.tick != null
          ? {
              round_number: roundNum,
              tick: swingRec.topEvent.tick,
              winner_side: swingRec.winnerSide || null,
              reason: swingRec.turningPointReason || '',
            }
          : null) ||
        metrics.turningPoints.find((tp) => Number(tp?.round_number) === roundNum) ||
        null;
      const jump = resolveTurningPointReplayJump(localState.deepDoc, roundNum, effectiveTpObj, effectiveRoundObj, leadInSec);
      if (!jump.hasReplayFrames && !window.CS2RadarMap.hasEmbeddedReplaySnapshots?.(localState.deepDoc)) {
        toast(
          isFa
            ? 'فایل فریم‌های پخش زنده (replay.bin.gz) برای این بازی ثبت نشده است. برای پخش متحرک، این دمو را یک‌بار دیگر آپلود و ثبت کنید.'
            : 'Live replay frame data (replay.bin.gz) is missing for this match. Re-upload and finalize this demo to enable animated replay.',
          'warning'
        );
      }
      const hasExplicitTick =
        tick !== null &&
        tick !== undefined &&
        tick !== '' &&
        Number.isFinite(Number(tick)) &&
        Number(tick) >= 0;
      const clampedTick = hasExplicitTick
        ? Math.min(2000000, Math.round(Number(tick)))
        : null;
      const cleanCriticalMomentId =
        criticalMomentId && /^[A-Za-z0-9_.:@-]{1,128}$/.test(String(criticalMomentId).trim())
          ? String(criticalMomentId).trim()
          : null;
      const hasExplicitStartSec =
        !hasExplicitTick &&
        startSec !== null &&
        startSec !== undefined &&
        startSec !== '' &&
        Number.isFinite(Number(startSec)) &&
        Number(startSec) >= 0;
      const clampedStartSec = hasExplicitStartSec
        ? Math.min(180, Math.round(Number(startSec) * 10) / 10)
        : null;
      if (typeof beforeLaunch === 'function') {
        beforeLaunch();
      }
      const savedItems = getState().lineups?.items;
      const savedKeys = Array.isArray(savedItems)
        ? savedItems.map((it) => String(it?.demoRef?.eventKey || '').trim()).filter(Boolean)
        : [];
      window.CS2RadarMap.openRadarFullscreen(dataset, radarViewState, {
        mode: 'single',
        locale,
        matchId: String(match.id || ''),
        overviewDoc: localState.overviewDoc || null,
        deepDoc: localState.deepDoc || null,
        focusPlayerId,
        initialMode: 'replay',
        ...(level === 'upper' || level === 'lower' ? { initialLevel: level } : {}),
        initialRoundNumber: jump.roundNumber ?? roundNum,
        ...(hasExplicitTick
          ? {
              initialTick: clampedTick,
              ...(cleanCriticalMomentId ? { initialCriticalMomentId: cleanCriticalMomentId } : {}),
            }
          : cleanCriticalMomentId
            ? {
                initialTick: null,
                initialCriticalMomentId: cleanCriticalMomentId,
                ...(clampedStartSec !== null ? { initialSeconds: clampedStartSec } : {}),
              }
            : hasExplicitStartSec
              ? { initialTick: null, initialSeconds: clampedStartSec }
              : { initialTick: jump.hasReplayFrames ? jump.targetTick : null }),
        tickRate: jump.tickRate,
        savedLineupKeys: savedKeys,
        onSaveLineup: async (draft) => {
          if (!draft || typeof draft !== 'object') return null;
          if (!isAuthenticated()) {
            throw new Error(isFa ? 'ابتدا با حساب گوگل خود وارد شوید.' : 'Please sign in with Google first.');
          }
          const saved = await upsertDriveLineup(
            {
              ...draft,
              demoRef: {
                ...(draft.demoRef && typeof draft.demoRef === 'object' ? draft.demoRef : {}),
                matchId: String(match.id || ''),
              },
            },
            { interactiveAuth: true }
          );
          toast(
            isFa
              ? 'لاین‌آپ در کتابخانه شخصی شما (CS2 Data/lineups.json) ذخیره شد.'
              : 'Saved to your personal lineup library (CS2 Data/lineups.json).',
            'success'
          );
          return saved;
        },
        onChange: () => {
          void renderRadarIntoHost();
        },
        onAskCoach: (queryObj) => {
          if (!queryObj) return;
          setChatRadarFocus(queryObj.radarFocus);
          const _mid = String(match.isClubMatch ? (match.clubMatchId || match.id || '') : (match.id || ''));
          openChatWithPrompt({
            prompt: queryObj.prompt,
            radarFocus: queryObj.radarFocus,
            coachSceneContext: mergeCoachSceneContexts(
              buildCoachSceneContext({
                source_page: 'replay_2d',
                matchId: _mid || null,
                mapName: match.mapName || null,
                locale: getLocale(),
              }),
              queryObj.coachSceneContext ? { ...queryObj.coachSceneContext, source_page: 'replay_2d' } : null
            ),
            context: {
              dataSource: match.isClubMatch ? 'group' : 'personal',
              scope: { mode: 'match', matchId: _mid },
            },
          });
        },
        onOpenStratBoard: (stratDraft, activeCmOrEvent = null, replayFrame = null) => {
          openStratBoardFromMatchHandoff(stratDraft, activeCmOrEvent, replayFrame, match);
        },
        ...(returnTab === 'mistakes'
          ? {
              backToRoundReviewLabel: i18nT(
                'radarReplay.backToRoundReview',
                {},
                isFa ? 'بازگشت به بررسی راندها' : 'Back to Round Review'
              ),
              onBackToRoundReview: () => {
                localState.activeTab = 'mistakes';
                if (typeof window !== 'undefined' && window.history?.replaceState && matchId) {
                  const nextUrl = `/matches/${encodeURIComponent(matchId)}?tab=mistakes`;
                  try {
                    window.history.replaceState({ path: nextUrl }, '', nextUrl);
                  } catch {}
                }
                render();
                if (!localState.mistakesResult) {
                  void loadMistakes();
                }
                scrollToPageTopInstant();
              },
            }
          : {}),
      });
    } catch (err) {
      toast(err?.message || (isFa ? 'خطا در باز کردن پخش راند.' : 'Failed to open round replay.'), 'error');
    } finally {
      replayLaunchBusy = false;
      if (triggerEl && triggerEl.isConnected) {
        triggerEl.disabled = false;
        triggerEl.textContent = origLabel;
      }
    }
  };

  let activeAimInfoCleanup = null;

  const openAimMetricInfoModal = (metricKey, match) => {
    if (!match || typeof document === 'undefined') return;
    if (activeAimInfoCleanup) {
      activeAimInfoCleanup();
      activeAimInfoCleanup = null;
    }
    const locale = getLocale();
    const isFa = locale === 'fa';
    const player = getActivePlayer();
    const metrics = extractMatchDetailMetrics(match, localState.overviewDoc, player);
    const am = metrics?.aimMechanics || null;

    const specs = {
      aim_rating: {
        title: isFa ? 'امتیاز ایم (Aim Rating)' : 'Aim Rating',
        summary: isFa
          ? 'یک نمرهٔ ترکیبی از ۰ تا ۱۰۰ است که کیفیت کلی نشانه‌گیری و تیراندازی شما را در این مسابقه خلاصه می‌کند.'
          : 'A composite 0–100 score summarizing your overall gunplay and mechanical accuracy in this match.',
        formula: isFa
          ? 'میانگین وزنی شاخص‌های معتبر موجود: زمان تا آسیب (TTD)، Counter-Strafe%، Crosshair Placement، کنترل اسپری و دقت تیر اول. اگر یکی از شاخص‌ها دادهٔ کافی نداشته باشد، وزن آن بین بقیه تقسیم می‌شود (با صفر پر نمی‌شود).'
          : 'Weighted average of available valid pillars: TTD, Counter-Strafe%, Crosshair Placement, Spray Control, and First-Shot Accuracy. Missing pillars are excluded and weights renormalized (never zero-filled).',
        direction: isFa ? 'بیشتر = بهتر' : 'Higher is better',
        minSample: isFa ? 'حداقل ۳ شاخص معتبر' : '3+ valid pillars',
        range: isFa ? '۵۰ متوسط · ۶۵+ خوب · ۸۰+ عالی' : '50 avg · 65+ solid · 80+ elite',
      },
      time_to_damage_ms: {
        title: isFa ? 'زمان تا آسیب (TTD)' : 'Time to Damage (TTD)',
        summary: isFa
          ? 'میانهٔ زمانی (به میلی‌ثانیه) از لحظهٔ دیده‌شدن حریف تا ثبت اولین آسیب توسط شما در دوئل‌های تمیز.'
          : 'Median time (in ms) from when an enemy becomes visible until your first bullet deals damage in clean duels.',
        formula: isFa
          ? 'میانه (Median) فاصلهٔ زمانی بین اولین تیک دیده‌شدن حریف (spotted_by یا فیلتر هندسی بدون اسموک/وال‌بنگ/فلش/اختلاف طبقه) تا اولین اصابت. استفاده از میانه مانع از خراب‌شدن عدد توسط یک دوئل غیرعادی می‌شود.'
          : 'Median elapsed ms from enemy exposure (spotted_by or occlusion-filtered geometry excluding smoke, wallbang, blind, and vertical floor splits) to first damage hit.',
        direction: isFa ? 'کمتر = سریع‌تر و بهتر' : 'Lower is faster',
        minSample: isFa ? '۵ تا ۷ دوئل: اطمینان کم · ۸+ دوئل: متوسط · پوشش ≥۶۰٪ spotted_by: بالا' : '5–7 clean duels: low · 8+: medium · ≥60% spotted_by: high',
        range: isFa ? '۲۵۰–۳۸۰ms حرفه‌ای · ۳۸۰–۵۵۰ms خوب' : '250–380ms elite · 380–550ms solid',
        extra: (() => {
          const bd = am?.ttd_source_breakdown;
          const conf = am?.ttd_confidence || '';
          if (!bd && !conf) return '';
          const confFa = { high: 'بالا', medium: 'متوسط', low: 'کم', unavailable: 'ناموجود' }[conf] || conf;
          const spotted = Number(bd?.spotted_by || 0);
          const geom = Number(bd?.geometry_fallback || 0);
          const filtered =
            Number(bd?.filtered_smoke || 0) +
            Number(bd?.filtered_wallbang || 0) +
            Number(bd?.filtered_blind || 0) +
            Number(bd?.filtered_z_band || 0);
          return isFa
            ? `در این مسابقه — سطح اطمینان: ${confFa} | دوئل با spotted_by رسمی: ${fmtDigits(spotted)} | هندسی تمیز: ${fmtDigits(geom)} | حذف‌شده (اسموک/وال‌بنگ/فلش/طبقه): ${fmtDigits(filtered)}.`
            : `In this match — Confidence: ${conf} | Official spotted_by duels: ${spotted} | Clean geometry duels: ${geom} | Filtered out (smoke/wallbang/blind/z-band): ${filtered}.`;
        })(),
      },
      counter_strafe_pct: {
        title: isFa ? 'توقف دقیق هنگام شلیک (Counter-Strafe%)' : 'Counter-Strafe%',
        summary: isFa
          ? 'درصد شلیک‌هایی که در لحظهٔ تیراندازی سرعت حرکت شما تقریباً صفر (در بازهٔ دقیق اسلحه) بوده است.'
          : 'Percentage of ballistic shots fired while your movement speed was near zero (within the weapon accurate-speed window).',
        formula: isFa
          ? '(تعداد شلیک‌های بالستیک در سرعت مجاز توقف ÷ کل شلیک‌های بالستیک راندهای زنده) × ۱۰۰. شلیک‌های در حال دویدن یا پریدن این عدد را پایین می‌آورند.'
          : '(Ballistic shots fired within weapon accurate speed ÷ total live-round ballistic shots) × 100.',
        direction: isFa ? 'بیشتر = بهتر' : 'Higher is better',
        minSample: isFa ? 'حداقل ۱۵ شلیک بالستیک' : '15+ ballistic shots',
        range: isFa ? '۶۵٪ متوسط · ۷۸٪+ عالی' : '65% avg · 78%+ elite',
      },
      crosshair_placement_deg: {
        title: isFa ? 'جای‌گیری نشانه (Crosshair Placement)' : 'Crosshair Placement',
        summary: isFa
          ? 'میانگین خطای زاویهٔ نشانه (به درجه) نسبت به سر حریف در لحظهٔ شروع درگیری.'
          : 'Average angular distance (in degrees) between your crosshair and the enemy head at duel onset.',
        formula: isFa
          ? 'میانگین اختلاف زاویهٔ سه‌بعدی بین جهت نگاه (yaw/pitch) شما و موقعیت چشم/سر حریف در اولین تیک دیده‌شدن. زاویهٔ کمتر یعنی نیاز کمتر به فلیک بزرگ.'
          : 'Mean 3D angular error between your view vector (yaw/pitch) and the enemy head position at first exposure.',
        direction: isFa ? 'کمتر = دقیق‌تر و بهتر' : 'Lower (tighter angle) is better',
        minSample: isFa ? 'نمونهٔ دوئل معتبر با زاویه دید' : 'Valid exposed duels',
        range: isFa ? 'زیر ۸° عالی · ۸°–۱۴° خوب' : '< 8° elite · 8°–14° solid',
      },
      spray_control_score: {
        title: isFa ? 'کنترل اسپری (Spray Control)' : 'Spray Control',
        summary: isFa
          ? 'نمرهٔ ۰ تا ۱۰۰ برای میزان پیوستگی و ثبات اصابت تیرها در رگبارهای ۴ تیر یا بیشتر.'
          : 'A 0–100 score measuring how consistently bullets land during sustained bursts of 4+ shots.',
        formula: isFa
          ? 'ترکیب نرخ اصابت تیرهای ۴ به بعد در هر رگبار پیوسته، روی رگبارهای ۴ تیری و بیشتر (منهای راندهای گرم‌کردن و نایف).'
          : 'Measures sustained hit consistency across consecutive bullets in bursts of 4+ shots during live rounds.',
        direction: isFa ? 'بیشتر = بهتر' : 'Higher is better',
        minSample: isFa ? 'حداقل ۳ رگبار پیوسته (۴+ تیر)' : '3+ spray bursts (4+ shots)',
        range: isFa ? '۴۵–۶۰ متوسط · ۶۵+ عالی' : '45–60 avg · 65+ elite',
      },
      first_shot_accuracy_pct: {
        title: isFa ? 'دقت تیر اول (First-Shot Acc)' : 'First-Shot Accuracy',
        summary: isFa
          ? 'درصد اصابت اولین گلوله پس از شروع هر درگیری یا هر مکث تازه در تیراندازی.'
          : 'Percentage of opening bullets (first shot of each burst after a pause) that connect with an enemy.',
        formula: isFa
          ? '(تعداد تیرهای اولی که به هدف اصابت کرده‌اند ÷ کل شروع درگیری‌ها/رگبارها) × ۱۰۰.'
          : '(Opening shots that hit an enemy ÷ total opening burst attempts) × 100.',
        direction: isFa ? 'بیشتر = بهتر' : 'Higher is better',
        minSample: isFa ? 'حداقل ۸ شروع درگیری' : '8+ opening bursts',
        range: isFa ? '۲۵٪–۳۵٪ خوب · ۴۰٪+ عالی' : '25%–35% solid · 40%+ elite',
      },
    };

    const info = specs[metricKey];
    if (!info) return;
    const closeLabel = isFa ? 'بستن' : 'Close';

    const backdrop = document.createElement('div');
    backdrop.className = 'match-edit-backdrop';
    backdrop.setAttribute('role', 'presentation');
    backdrop.innerHTML = `
      <div class="match-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="match-aim-info-title" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-edit-head">
          <h2 id="match-aim-info-title">${esc(info.title)}</h2>
          <button type="button" class="match-edit-close" data-aim-info-close aria-label="${esc(closeLabel)}">✕</button>
        </div>
        <div class="cs2-info-modal-body">
          <p>${esc(info.summary)}</p>
          <div class="cs2-info-modal-formula">
            <strong>${esc(isFa ? 'نحوهٔ محاسبه:' : 'How it is calculated:')}</strong>
            ${esc(` ${info.formula}`)}
          </div>
          ${info.extra ? `<p class="text-xs">${esc(info.extra)}</p>` : ''}
          <div class="cs2-info-modal-meta">
            <div>
              <span>${esc(isFa ? 'جهت بهینه' : 'Direction')}</span>
              <strong>${esc(info.direction)}</strong>
            </div>
            <div>
              <span>${esc(isFa ? 'بازهٔ مرجع' : 'Benchmark')}</span>
              <strong>${esc(info.range)}</strong>
            </div>
            <div>
              <span>${esc(isFa ? 'حداقل نمونه' : 'Min Sample')}</span>
              <strong>${esc(info.minSample)}</strong>
            </div>
          </div>
          <div class="match-edit-actions">
            <button type="button" class="btn btn--primary btn--sm" data-aim-info-close>${esc(closeLabel)}</button>
          </div>
        </div>
      </div>`;

    document.body.appendChild(backdrop);
    lockBodyScroll();

    const closeModal = () => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      unlockBodyScroll();
      if (activeAimInfoCleanup === closeModal) activeAimInfoCleanup = null;
    };
    activeAimInfoCleanup = closeModal;

    const onKey = (kEv) => {
      if (kEv.key === 'Escape') {
        kEv.preventDefault();
        closeModal();
      }
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (bEv) => {
      if (bEv.target === backdrop || bEv.target?.closest?.('[data-aim-info-close]')) {
        closeModal();
      }
    });
  };

  let activeEconInfoCleanup = null;

  const openEconRuleInfoModal = () => {
    if (typeof document === 'undefined') return;
    if (activeEconInfoCleanup) {
      activeEconInfoCleanup();
      activeEconInfoCleanup = null;
    }
    const isFa = getLocale() === 'fa';
    const closeLabel = isFa ? 'بستن' : 'Close';
    const backdrop = document.createElement('div');
    backdrop.className = 'match-edit-backdrop';
    backdrop.setAttribute('role', 'presentation');
    backdrop.innerHTML = `
      <div class="match-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="econ-info-title" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-edit-head">
          <h2 id="econ-info-title">${esc(isFa ? 'روش ترکیبی تشخیص نوع خرید (Hybrid v2)' : 'Hybrid v2 Buy-Type Classification')}</h2>
          <button type="button" class="match-edit-close" data-econ-info-close aria-label="${esc(closeLabel)}">✕</button>
        </div>
        <div class="match-tp-modal-body">
          <p class="text-xs text-secondary">${esc(
            isFa
              ? 'این سیستم همزمان ارزش تجهیزات لحظهٔ شروع راند (freeze_end)، خرج جدید (cash_spent_this_round / رویداد خرید) و پول باقی‌مانده (balance) را بررسی می‌کند تا راندهای اکو عمدی و سلاح‌های سیوشده اشتباه طبقه‌بندی نشوند.'
              : 'This classifier combines freeze-end equipment value, actual new round spend (cash_spent_this_round / purchase events), and remaining balance so deliberate saves and carried rifles are classified accurately.'
          )}</p>
          <div class="match-kv-grid">
            <div class="match-kv"><span>${esc(isFa ? 'اکو فردی' : 'Individual Eco')}</span><strong>${esc(isFa ? 'تجهیزات < $1,600 یا خرج ≤ $350 و تجهیزات < $2,200' : 'Equip < $1,600 or spend ≤ $350 & equip < $2,200')}</strong></div>
            <div class="match-kv"><span>${esc(isFa ? 'فورس / نیمه‌بای / فول‌بای فردی' : 'Force / Half / Full (Player)')}</span><strong>${esc('$1,600–$2,699 · $2,700–$3,899 · ≥ $3,900')}</strong></div>
            <div class="match-kv"><span>${esc(isFa ? 'اکو بدون خرید تیمی' : 'Zero-Spend Team Eco')}</span><strong>${esc(isFa ? 'حداقل ۴ از ۵ نفر خرج ≤ $350 و میانگین < $2,700' : '≥4/5 spend ≤ $350 & team avg < $2,700')}</strong></div>
            <div class="match-kv"><span>${esc(isFa ? 'اکثریت اکو (۱ سیو تکی)' : 'Eco Majority Override')}</span><strong>${esc(isFa ? 'اگر ۴ از ۵ نفر اکو باشند، کل تیم اکو است حتی با ۱ AWP' : 'If 4/5 players eco, team is Eco even with 1 hero AWP')}</strong></div>
            <div class="match-kv"><span>${esc(isFa ? 'سلاح سیوشده' : 'Saved Weapon')}</span><strong>${esc(isFa ? 'خرج ≤ $350 با تجهیزات ≥ $2,700 (سیو رافل از راند قبل)' : 'Spend ≤ $350 with equip ≥ $2,700 (carried rifle)')}</strong></div>
            <div class="match-kv"><span>${esc(isFa ? 'اکو عمدی با پول کافی' : 'Deliberate Eco')}</span><strong>${esc(isFa ? 'وضعیت اکو با موجودی باقی‌مانده ≥ $2,000' : 'Eco while holding balance ≥ $2,000')}</strong></div>
          </div>
          <div class="match-edit-actions">
            <button type="button" class="btn btn--primary btn--sm" data-econ-info-close>${esc(closeLabel)}</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(backdrop);
    lockBodyScroll();
    const closeModal = () => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      unlockBodyScroll();
      if (activeEconInfoCleanup === closeModal) activeEconInfoCleanup = null;
    };
    activeEconInfoCleanup = closeModal;
    const onKey = (kEv) => {
      if (kEv.key === 'Escape') {
        kEv.preventDefault();
        closeModal();
      }
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (bEv) => {
      if (bEv.target === backdrop || bEv.target?.closest?.('[data-econ-info-close]')) {
        closeModal();
      }
    });
  };

  let activeTpCleanup = null;

  const openTurningPointModal = (roundNum, match) => {
    if (!match || typeof document === 'undefined') return;
    if (activeTpCleanup) {
      activeTpCleanup();
      activeTpCleanup = null;
    }
    const locale = getLocale();
    const isFa = locale === 'fa';
    const player = getActivePlayer();
    const metrics = extractMatchDetailMetrics(match, localState.overviewDoc, player);
    const rObj = metrics.rounds.find((r) => Number(r.round_number) === roundNum) || null;
    const tpObj = metrics.turningPoints.find((tp) => Number(tp.round_number) === roundNum) || (rObj ? {
      round_number: roundNum,
      winner_side: rObj.winner_side,
      reason: rObj.turning_point_reason,
      swing_score: rObj.turning_point_score,
      bomb_plant_callout: rObj.bomb_plant_callout,
    } : null);
    if (!tpObj) return;

    const side = String(tpObj.winner_side || rObj?.winner_side || '').toUpperCase();
    const sideBadgeCls = side === 'CT' ? 'is-ct-ink' : side === 'T' ? 'is-t-ink' : '';
    const rawCallout = String(tpObj.bomb_plant_callout || rObj?.bomb_plant_callout || '').trim();
    const callout = rawCallout && typeof window !== 'undefined' && window.CS2RadarMap?.resolveBombPlantCallout
      ? (window.CS2RadarMap.resolveBombPlantCallout(match?.mapName || '', {
          ...(rObj?.bomb_plant_radar_position || {}),
          area_callout: rawCallout,
        }) || rawCallout)
      : rawCallout;
    const rawReason = String(tpObj.reason || rObj?.turning_point_reason || '').trim();
    const localizedClauses = rawReason
      ? rawReason.split(/\s*;\s*/).map((part) => formatTurningPointReason(part, locale)).filter(Boolean)
      : [formatTurningPointReason('', locale)];
    const swingVal = tpObj.swing_score ?? rObj?.turning_point_score;
    const scoreBefore = tpObj.score_before || rObj?.score_before || '';
    const scoreAfter = tpObj.score_after || rObj?.score_after || '';

    const outcomeLabel = formatRoundOutcomeReason(rObj?.round_outcome_reason, locale, i18nT);
    const outcomeFieldLabel = i18nT('roundOutcome.fieldLabel') !== 'roundOutcome.fieldLabel'
      ? i18nT('roundOutcome.fieldLabel')
      : (isFa ? 'علت تاکتیکی راند' : 'Tactical Reason');

    const backdrop = document.createElement('div');
    backdrop.className = 'match-edit-backdrop';
    backdrop.setAttribute('role', 'presentation');
    backdrop.innerHTML = `
      <div class="match-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="match-tp-title" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-edit-head">
          <h2 id="match-tp-title">${esc(isFa ? `نقطهٔ عطف راند ${fmtDigits(roundNum)}` : `Round ${roundNum} Turning Point`)}</h2>
          <button type="button" class="match-edit-close" data-tp-close aria-label="${esc(isFa ? 'بستن' : 'Close')}">✕</button>
        </div>
        <div class="match-tp-modal-body">
          <div class="match-kv-grid">
            ${side ? `<div class="match-kv"><span>${esc(isFa ? 'برنده راند' : 'Round Winner')}</span><b class="${sideBadgeCls}">${esc(side)}</b></div>` : ''}
            ${outcomeLabel ? `<div class="match-kv"><span>${esc(outcomeFieldLabel)}</span><b>${esc(outcomeLabel)}</b></div>` : ''}
            ${swingVal != null ? `<div class="match-kv"><span>${esc(isFa ? 'امتیاز تأثیر (Swing)' : 'Swing Impact')}</span><b>${esc(fmtNum(swingVal, 1))}</b></div>` : ''}
            ${callout ? `<div class="match-kv"><span>${esc(isFa ? 'محل کاشت بمب' : 'Bomb Plant')}</span><b class="dir-ltr">${esc(callout)}</b></div>` : ''}
            ${scoreBefore && scoreAfter ? `<div class="match-kv"><span>${esc(isFa ? 'تغییر امتیاز' : 'Score Shift')}</span><b class="dir-ltr">${esc(fmtDigits(`${scoreBefore} → ${scoreAfter}`))}</b></div>` : ''}
          </div>
          <div class="match-tp-modal-reasons">
            <strong class="text-xs">${esc(isFa ? 'چرا این راند نقطهٔ عطف بود؟' : 'Why was this round a turning point?')}</strong>
            <ul>
              ${localizedClauses.map((clause) => `<li>${esc(clause)}</li>`).join('')}
            </ul>
            <p class="text-xs text-muted">${esc(isFa ? 'راندهای نقطهٔ عطف معمولاً روند اکونومی حریف را می‌شکنند یا کفهٔ برتری روانی و امتیازی بازی را تغییر می‌دهند.' : 'Turning points shift the match economy, break momentum streaks, or swing high-leverage late rounds.')}</p>
          </div>
          <div class="match-edit-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-tp-close>${esc(isFa ? 'بستن' : 'Close')}</button>
            <button type="button" class="btn btn--secondary btn--sm" data-tp-replay>${esc(i18nT('radarReplay.tpPlayInRadar') !== 'radarReplay.tpPlayInRadar' ? i18nT('radarReplay.tpPlayInRadar') : (isFa ? '🎬 پخش این راند در رادار' : '🎬 Play this round in radar'))}</button>
            <button type="button" class="btn btn--primary btn--sm" data-tp-ask>${esc(isFa ? 'تحلیل این راند با مربی AI' : 'Ask AI Coach about this round')}</button>
          </div>
        </div>
      </div>`;

    document.body.appendChild(backdrop);
    lockBodyScroll();

    const closeModal = () => {
      backdrop.remove();
      document.removeEventListener('keydown', onTpKey);
      unlockBodyScroll();
      if (activeTpCleanup === closeModal) activeTpCleanup = null;
    };
    activeTpCleanup = closeModal;

    const onTpKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeModal();
      }
    };
    document.addEventListener('keydown', onTpKey);

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop || ev.target.closest?.('[data-tp-close]')) {
        closeModal();
        return;
      }
      const replayBtn = ev.target.closest?.('[data-tp-replay]');
      if (replayBtn) {
        if (replayBtn.disabled) return;
        const openingLbl = i18nT('radarReplay.tpOpeningRadar') !== 'radarReplay.tpOpeningRadar'
          ? i18nT('radarReplay.tpOpeningRadar')
          : (isFa ? 'در حال باز کردن رادار…' : 'Opening radar…');
        void openMatchRoundReplay(roundNum, {
          tpObj,
          roundObj: rObj,
          leadInSec: 4,
          triggerEl: replayBtn,
          loadingLabel: openingLbl,
          beforeLaunch: closeModal,
        });
        return;
      }
      if (ev.target.closest?.('[data-tp-ask]')) {
        const mapLabel = formatMapLabel(match.mapName);
        const reasonSummary = localizedClauses.join('، ');
        const tpTick = tpObj?.tick ?? tpObj?.event_tick ?? rObj?.turning_point_tick ?? null;
        const tpSnap = buildMistakeSceneSnapshot(null, localState.deepDoc, localState.overviewDoc, metrics.focusPlayer, match, {
          roundNumber: roundNum || null,
          tick: tpTick,
          callout: callout || null,
          side: side || null,
          bombPlantPos: rObj?.bomb_plant_radar_position || null,
        });
        const prompt = isFa
          ? `نقطهٔ عطف راند ${roundNum} در مپ ${mapLabel} (${match.team1Score}:${match.team2Score}${side ? `، برنده ${side}` : ''}${callout ? `، پلنت در ${callout}` : ''}) با دلیل «${reasonSummary}» را تحلیل کن، بگو در چنین راندی چه تصمیم تاکتیکی بهتر است و پلن اصلاحی آن را روی تخته تاکتیک رسم کن.`
          : `Analyze Round ${roundNum} turning point on ${mapLabel} (${match.team1Score}:${match.team2Score}${side ? `, ${side} win` : ''}${callout ? `, plant at ${callout}` : ''}) — reason: "${rawReason || reasonSummary}". What tactical decision matters most here, and draw the corrective plan on the Strat Board.`;
        closeModal();
        const _mid = String(match.isClubMatch ? (match.clubMatchId || match.id || '') : (match.id || ''));
        const tpIncidentFrame = buildIncidentFrameWindow(localState.deepDoc, {
          matchId: _mid || null,
          mapName: match.mapName || '',
          roundNumber: roundNum || null,
          anchorTick: tpSnap?.tick ?? tpTick ?? null,
        });
        openChatWithPrompt({
          prompt,
          coachSceneContext: buildCoachSceneContext({
            source_page: 'match_detail',
            matchId: _mid || null,
            mapName: match.mapName || null,
            roundNumber: roundNum || null,
            tick: tpSnap?.tick ?? tpTick ?? null,
            callout: callout || null,
            roundOutcomeReason: rObj?.round_outcome_reason || null,
            ...(tpSnap ? { sceneSnapshot: tpSnap } : {}),
            locale: isFa ? 'fa' : 'en',
          }),
          ...(tpIncidentFrame ? { incidentFrame: tpIncidentFrame } : {}),
          context: {
            dataSource: match.isClubMatch ? 'group' : 'personal',
            scope: { mode: 'match', matchId: _mid },
          },
        });
      }
    });
  };

  render();
  void hydrateData();

  return {
    unmount: () => {
      disposed = true;
      closeAiThinkingModal();
      try { activeStratAbortCtrl?.abort(); } catch {}
      activeStratAbortCtrl = null;
      if (typeof window !== 'undefined') {
        window.CS2RadarMap?.closeRadarFullscreen?.();
      }
      if (activeHitboxBinding) {
        activeHitboxBinding.destroy();
        activeHitboxBinding = null;
      }
      if (activeSwingBinding) {
        activeSwingBinding.destroy();
        activeSwingBinding = null;
      }
      if (autoSyncCtrl) {
        autoSyncCtrl.destroy();
        autoSyncCtrl = null;
      }
      if (lobbyHealthCtrl) {
        lobbyHealthCtrl.destroy();
        lobbyHealthCtrl = null;
      }
      if (activeEditCleanup) activeEditCleanup();
      if (activeTpCleanup) activeTpCleanup();
      if (activeAimInfoCleanup) activeAimInfoCleanup();
      container.removeEventListener('click', onClick);
      container.removeEventListener('change', onChange);
      container.removeEventListener('input', onInput);
      container.removeEventListener('keydown', onKeyDown);
      unsubStore();
      unsubDrive();
      unsubHealth();
    },
  };
}
