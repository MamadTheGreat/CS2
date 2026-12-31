/* CS2 Coach 5-Stage Demo Uploader Wizard Page Module (v2.0)
 * Supports chunked .dem/.dem.bz2 upload, allowed replay URLs, daily UTC demoParses quota (429),
 * SteamID64 auto-matching, Google Drive (CS2 Data) archiving, goal evaluation,
 * deterministic instant coach report (0 Gemini calls), and collapsible OCR/manual entry.
 */
import { get, post, rpc } from '../core/api.js';
import {
  getActivePlayer,
  getPlayerCalibrationPayload,
  getSessionToken,
  getUserVault,
  isAuthenticated,
  isVerifiedFirebaseSession,
  mustChangePassword,
  refreshQuotaAndByok,
  restoreSession,
} from '../core/auth.js';
import {
  INSIGHTS_ANALYZER_VERSION,
  connectPersonalDrive,
  getDriveAccessToken,
  saveDriveGoals,
  saveMatchInsightsCacheToDrive,
  savePersonalMatch,
  syncPersonalDriveHint,
  uploadDemoJobFilesToPersonalDrive,
} from '../core/drive.js';
import { getState, setActiveGoal, setActiveGoals, setQuota, subscribe } from '../core/state.js';
import { esc, fmtDigits, fmtNum, fmtPct, getLocale, showConfirmModal, t, toast } from '../core/ui.js';
import { mountQuotaBar, normalizeQuotaSnapshot } from '../components/quota-bar.js';
import { openChatWithPrompt } from '../components/chat-widget.js';
import { buildCoachSceneContext } from '../core/coach-scene-context.js';

const ACTIVE_DUTY_MAPS = [
  'Mirage',
  'Inferno',
  'Dust II',
  'Nuke',
  'Ancient',
  'Anubis',
  'Overpass',
  'Train',
  'Vertigo',
];

const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024;
const DEMO_FILE_EXT_RE = /\.(dem|dem\.bz2)$/i;

export function isValidDemoFileName(name) {
  return DEMO_FILE_EXT_RE.test(String(name || '').trim());
}

export function isQuotaExceededError(err) {
  return Number(err?.httpStatus) === 429 && String(err?.code || '') === 'DAILY_QUOTA_EXCEEDED';
}

export function getPreviewPlayerDisplayName(p, idx = 0) {
  const candidates = [
    p?.displayName,
    p?.name,
    p?.playerName,
    ...(Array.isArray(p?.namesSeen) ? p.namesSeen : []),
  ];
  for (const c of candidates) {
    const clean = String(c || '').trim();
    if (!clean) continue;
    // Skip raw SteamID64 values if a real human name exists later in candidates
    if (/^7656119[0-9]{10}$/.test(clean)) continue;
    return clean;
  }
  const fallbackName = String(p?.displayName || p?.name || p?.playerName || '').trim();
  if (fallbackName && !/^7656119[0-9]{10}$/.test(fallbackName)) return fallbackName;
  return `Player ${idx + 1}`;
}

export function matchPreviewPlayer(players = [], { steamId64 = '', displayName = '' } = {}) {
  const list = Array.isArray(players) ? players : [];
  if (!list.length) return { index: -1, confidence: 'none', reason: '' };

  const cleanSid = String(steamId64 || '').replace(/^steam:/, '').trim();
  if (cleanSid && /^7656119[0-9]{10}$/.test(cleanSid)) {
    const idx = list.findIndex(
      (p) => String(p?.steamid || p?.steamId || p?.playerId || p?.player_id || '').replace(/^steam:/, '').trim() === cleanSid
    );
    if (idx >= 0) return { index: idx, confidence: 'high', reason: 'steamid64' };
  }

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
  const needle = norm(displayName);
  if (needle && needle.length >= 2) {
    const exact = list.findIndex((p) => {
      const names = [
        p?.displayName,
        p?.name,
        p?.playerName,
        ...(Array.isArray(p?.namesSeen) ? p.namesSeen : []),
      ];
      return names.some((n) => norm(n) === needle);
    });
    if (exact >= 0) return { index: exact, confidence: 'medium', reason: 'name' };
  }

  return { index: -1, confidence: 'none', reason: '' };
}

export function buildMatchPayloadFromPreview(preview, selectedPlayer, { steamId64 = '' } = {}) {
  const pv = preview && typeof preview === 'object' ? preview : {};
  const sp = selectedPlayer && typeof selectedPlayer === 'object' ? selectedPlayer : {};
  const teams = Array.isArray(pv.teams) ? pv.teams : [];
  const t1Score = Number(pv.group1Score ?? pv.team1Score ?? pv.score1 ?? teams[0]?.score ?? 0) || 0;
  const t2Score = Number(pv.group2Score ?? pv.team2Score ?? pv.score2 ?? teams[1]?.score ?? 0) || 0;
  const rawTeamGroup = Number(sp.group ?? sp.teamSide ?? sp.teamNum ?? 1);
  const myTeamSide = rawTeamGroup === 2 ? 2 : 1;
  const myScore = myTeamSide === 2 ? t2Score : t1Score;
  const oppScore = myTeamSide === 2 ? t1Score : t2Score;
  const result = myScore > oppScore ? 'W' : myScore < oppScore ? 'L' : 'T';

  return {
    date: String(pv.date || pv.matchTimeIso || new Date().toISOString()),
    mapName: String(pv.mapName || pv.map || 'Mirage'),
    mode: ['premier', 'faceit', 'competitive', 'wingman', 'casual', 'other'].includes(String(pv.mode || '').toLowerCase())
      ? String(pv.mode).toLowerCase()
      : 'premier',
    team1Score: myScore,
    team2Score: oppScore,
    result,
    myTeamSide,
    source: 'demo',
    steamPlayerName: getPreviewPlayerDisplayName(sp, 0).slice(0, 64),
    steamId: String(sp.steamid || sp.steamId || sp.playerId || sp.player_id || steamId64 || '').replace(/^steam:/, '').slice(0, 40),
    stats: {
      kills: Math.max(0, Math.round(Number(sp.kills) || 0)),
      deaths: Math.max(0, Math.round(Number(sp.deaths) || 0)),
      assists: Math.max(0, Math.round(Number(sp.assists) || 0)),
      hs: Math.max(0, Math.min(100, Math.round(Number(sp.hs ?? sp.hsPct) || 0))),
      damage: Math.max(0, Math.round(Number(sp.damage ?? sp.dmg) || 0)),
      adr: Math.max(0, Math.round((Number(sp.adr) || 0) * 10) / 10),
      ef: Math.max(0, Math.round(Number(sp.ef ?? sp.enemiesFlashed) || 0)),
      ud: Math.max(0, Math.round(Number(sp.ud ?? sp.utilityDamage) || 0)),
      mvp: Math.max(0, Math.round(Number(sp.mvp ?? sp.mvps) || 0)),
    },
  };
}

export function createInitialSteps() {
  return [
    { id: 1, status: 'pending', titleKey: 'demoWizard.step1Title', subKey: 'demoWizard.step1Sub' },
    { id: 2, status: 'pending', titleKey: 'demoWizard.step2Title', subKey: 'demoWizard.step2Sub' },
    { id: 3, status: 'pending', titleKey: 'demoWizard.step3Title', subKey: 'demoWizard.step3Sub' },
    { id: 4, status: 'pending', titleKey: 'demoWizard.step4Title', subKey: 'demoWizard.step4Sub' },
    { id: 5, status: 'pending', titleKey: 'demoWizard.step5Title', subKey: 'demoWizard.step5Sub' },
  ];
}

function getStepStatusLabel(status) {
  if (status === 'done') return t('demoWizard.statusDone', {}, 'Done');
  if (status === 'active') return t('demoWizard.statusActive', {}, 'Active');
  if (status === 'paused') return t('demoWizard.statusPaused', {}, 'Action needed');
  if (status === 'skipped') return t('demoWizard.statusSkipped', {}, 'Skipped');
  if (status === 'error') return t('demoWizard.statusError', {}, 'Failed');
  return t('demoWizard.statusPending', {}, 'Queued');
}

export function renderStepperHtml(steps) {
  return `
    <div class="upload-stepper" role="list" aria-label="Demo upload progress">
      ${(steps || createInitialSteps())
        .map(
          (s) => `
        <div class="upload-step is-${esc(s.status)}" role="listitem" data-step-id="${esc(s.id)}">
          <div class="upload-step__top">
            <span class="upload-step__num">${esc(fmtDigits(s.id))}</span>
            <span class="upload-step__status">${esc(getStepStatusLabel(s.status))}</span>
          </div>
          <span class="upload-step__title">${esc(t(s.titleKey, {}, `Step ${s.id}`))}</span>
          <span class="upload-step__sub">${esc(t(s.subKey, {}, ''))}</span>
        </div>`
        )
        .join('')}
    </div>`;
}

function renderReportHtml(report, savedMatchId, autoRedirectSec = 0) {
  if (!report) return '';
  const isFa = getLocale() === 'fa';
  const k = report.kpis || {};
  const matchHref = savedMatchId ? `/matches/${encodeURIComponent(savedMatchId)}` : '/matches';
  const strengths = Array.isArray(report.strengths) ? report.strengths : [];
  const fixes = Array.isArray(report.fixes) ? report.fixes : [];
  const ct = report.sideSplits?.ct || null;
  const tSide = report.sideSplits?.t || null;
  const goalEval = report.goalEvaluation || null;

  const goalHtml = goalEval?.status
    ? `<div class="upload-alert ${goalEval.status === 'achieved' ? 'upload-alert--ok' : 'upload-alert--warn'}">
        <div class="upload-alert__body">
          <strong>${esc(
            goalEval.status === 'achieved'
              ? t('demoWizard.goalAchievedTitle', {}, 'Next-Match Goal Achieved')
              : goalEval.status === 'close'
                ? t('demoWizard.goalCloseTitle', {}, 'Close to Next-Match Goal')
                : t('demoWizard.goalRetryTitle', {}, 'Goal Carried Over')
          )}</strong>
          <span class="text-sm text-secondary">${esc(goalEval.summary || '')}</span>
        </div>
      </div>`
    : report.suggestedGoal?.text
      ? `<div class="upload-alert upload-alert--warn">
          <div class="upload-alert__body">
            <strong>${esc(t('demoWizard.goalSkippedNote', {}, 'Suggested Next-Match Goal'))}</strong>
            <span class="text-sm text-secondary">${esc(report.suggestedGoal.text)}</span>
          </div>
          <button type="button" class="btn btn--outline btn--sm" data-up-action="save-suggested-goal">${esc(t('demoWizard.goalSetBtn', {}, 'Set Goal'))}</button>
        </div>`
      : '';

  return `
    <section class="card stack" aria-label="${esc(t('demoWizard.reportTitle', {}, 'Instant Coach Report'))}">
      <div class="card__header">
        <div>
          <span class="status-label status-label--ok">${esc(t('demoWizard.completedBanner', {}, 'Demo Archived · Zero Gemini Calls'))}</span>
          <h2 class="card__title">${esc(report.verdictHeadline || t('demoWizard.reportTitle', {}, 'Instant Coach Report'))}</h2>
          <p class="card__desc">${esc(report.verdictSummary || '')}</p>
        </div>
        <div class="cluster">
          <a class="btn btn--primary" href="${esc(matchHref)}" data-nav-link>${esc(
            autoRedirectSec > 0
              ? isFa
                ? `مشاهدهٔ بازی (${fmtDigits(autoRedirectSec)})`
                : `Open Full Match View (${autoRedirectSec}s)`
              : isFa
                ? 'مشاهدهٔ کامل بازی'
                : 'Open Full Match View'
          )}</a>
          ${autoRedirectSec > 0 ? `<button type="button" class="btn btn--ghost btn--sm" data-up-action="cancel-redirect">${esc(isFa ? 'بمان همین‌جا' : 'Stay here')}</button>` : ''}
        </div>
      </div>

      ${goalHtml}

      <div class="upload-kpi-strip">
        <div class="upload-mini-kpi">
          <div class="upload-mini-kpi__label">K/D/A</div>
          <div class="upload-mini-kpi__val dir-ltr">${esc(`${fmtDigits(k.kills ?? 0)}/${fmtDigits(k.deaths ?? 0)}/${fmtDigits(k.assists ?? 0)}`)}</div>
        </div>
        <div class="upload-mini-kpi">
          <div class="upload-mini-kpi__label">K/D</div>
          <div class="upload-mini-kpi__val dir-ltr">${esc(fmtNum(k.kd ?? 0, 2))}</div>
        </div>
        <div class="upload-mini-kpi">
          <div class="upload-mini-kpi__label">ADR</div>
          <div class="upload-mini-kpi__val dir-ltr">${esc(fmtNum(k.adr ?? 0, 1))}</div>
        </div>
        <div class="upload-mini-kpi">
          <div class="upload-mini-kpi__label">HS%</div>
          <div class="upload-mini-kpi__val dir-ltr">${esc(fmtPct(k.hsPct ?? 0, 0))}</div>
        </div>
      </div>

      <div class="upload-report-grid">
        <div class="card card--surface-2 stack stack--sm">
          <h4>${esc(t('demoWizard.reportStrengthsTitle', {}, 'Match Strengths'))}</h4>
          <ul class="upload-list">
            ${strengths.length ? strengths.map((s) => `<li>${esc(s)}</li>`).join('') : `<li>${esc(isFa ? 'اطلاعات کافی برای برجسته‌سازی قوت یافت نشد.' : 'No standout strengths flagged yet.')}</li>`}
          </ul>
        </div>
        <div class="card card--surface-2 stack stack--sm">
          <h4>${esc(t('demoWizard.reportFixesTitle', {}, 'Priority Fixes'))}</h4>
          <ul class="upload-list">
            ${fixes.length ? fixes.map((f) => `<li>${esc(f)}</li>`).join('') : `<li>${esc(isFa ? 'اطلاعات کافی برای اولویت اصلاح یافت نشد.' : 'No urgent fixes flagged yet.')}</li>`}
          </ul>
        </div>
      </div>

      ${
        ct || tSide
          ? `<div class="upload-report-grid">
              ${ct ? `<div class="card card--surface-2"><strong>${esc(t('demoWizard.sideCtLabel', {}, 'CT Side'))}</strong><div class="text-sm text-secondary num dir-ltr">${esc(t('demoWizard.sideSummary', { rounds: ct.rounds ?? 0, kd: fmtNum(ct.kd ?? 0, 2), adr: fmtNum(ct.adr ?? 0, 0) }, `${ct.rounds ?? 0} rds · K/D ${ct.kd ?? 0} · ADR ${ct.adr ?? 0}`))}</div></div>` : ''}
              ${tSide ? `<div class="card card--surface-2"><strong>${esc(t('demoWizard.sideTLabel', {}, 'T Side'))}</strong><div class="text-sm text-secondary num dir-ltr">${esc(t('demoWizard.sideSummary', { rounds: tSide.rounds ?? 0, kd: fmtNum(tSide.kd ?? 0, 2), adr: fmtNum(tSide.adr ?? 0, 0) }, `${tSide.rounds ?? 0} rds · K/D ${tSide.kd ?? 0} · ADR ${tSide.adr ?? 0}`))}</div></div>` : ''}
            </div>`
          : ''
      }

      <div class="cluster">
        <button type="button" class="btn btn--outline btn--sm" data-up-action="ask-coach-report">${esc(t('demoWizard.askCoachMatchBtn', {}, 'Ask AI Coach About Match'))}</button>
        <button type="button" class="btn btn--ghost btn--sm" data-up-action="reset">${esc(t('demoWizard.uploadAnotherBtn', {}, 'Upload Another Demo'))}</button>
      </div>
    </section>`;
}

export function renderUploadHtml(vm = {}) {
  const isFa = getLocale() === 'fa';
  if (!vm.auth) {
    return `
      <div class="container container--app upload-page">
        <section class="empty-state">
          <img src="/assets/seo/upload-dropzone-art.webp" alt="" width="112" height="112" style="border-radius:var(--r-md)">
          <h1 class="empty-state__title">${esc(isFa ? 'برای آپلود دمو وارد شوید' : 'Sign in to Upload Demos')}</h1>
          <p class="empty-state__desc">${esc(isFa ? 'فایل‌های دمو و گزارش‌های شما به‌صورت خصوصی در Google Drive خودتان ذخیره می‌شوند.' : 'Your parsed replays and instant reports are archived privately inside your Google Drive (CS2 Data).')}</p>
          <div class="cluster">
            <a class="btn btn--primary" href="/dashboard" data-nav-link>${esc(isFa ? 'بازگشت به داشبورد' : 'Go to Dashboard')}</a>
          </div>
        </section>
      </div>`;
  }

  const playerName = String(vm.playerName || 'Player');
  const quotaSnap = normalizeQuotaSnapshot(vm.quota || null, vm.byok || null);
  const hasBonusDemo = quotaSnap.bonusDemoParses > 0;
  const demoExhausted = Boolean(vm.quotaExceeded || (quotaSnap.buckets?.demoParses?.exhausted && !hasBonusDemo));
  const resetTime = String(vm.resetTime || quotaSnap.resetTime || '00:00');
  const uploadDisabled = Boolean(vm.busy || demoExhausted);

  const exhaustedBannerBody = isFa
    ? `سهمیهٔ روزانهٔ شما برای آنالیز فایل دمو تکمیل شده است و تا زمان ریست بعدی، امکان آپلود فایل یا بررسی لینک استیم غیرفعال است. این سهمیه هر ۲۴ ساعت (ساعت ${fmtDigits(resetTime)} UTC) به‌صورت خودکار تمدید می‌شود؛ در این فاصله می‌توانید از بخش ثبت دستی یا اسکن اسکرین‌شات پایین صفحه استفاده کنید.`
    : `You have used all of today's demo processing quota, so file uploads and Steam replay URL checks are paused until reset. Your quota renews automatically every 24 hours (${resetTime} UTC). Meanwhile, you can still log matches manually or via scoreboard screenshot below.`;

  const errorHtml = demoExhausted
    ? `<div class="upload-alert upload-alert--warn" id="upload-quota-exhausted-banner" role="alert">
        <div class="upload-alert__body">
          <strong>${esc(isFa ? 'سهمیهٔ روزانهٔ پردازش فایل دمو به پایان رسیده است' : 'Daily Demo Processing Quota Exhausted')}</strong>
          <span class="text-sm text-secondary">${esc(exhaustedBannerBody)}</span>
        </div>
        <div class="cluster">
          <a class="btn btn--outline btn--sm" href="/settings" data-nav-link>${esc(t('quota.exceededOpenSettings', {}, 'Quota & Settings'))}</a>
          ${vm.errorMsg ? `<button type="button" class="btn btn--ghost btn--sm" data-up-action="reset">${esc(isFa ? 'بستن خطا' : 'Dismiss')}</button>` : ''}
        </div>
      </div>`
    : vm.errorMsg
      ? `<div class="upload-alert" role="alert">
          <div class="upload-alert__body">
            <strong>${esc(isFa ? 'خطا در پردازش دمو' : 'Demo upload error')}</strong>
            <span class="text-sm text-secondary">${esc(vm.errorMsg)}</span>
          </div>
          <div class="cluster">
            <button type="button" class="btn btn--ghost btn--sm" data-up-action="reset">${esc(isFa ? 'تلاش دوباره' : 'Reset')}</button>
          </div>
        </div>`
      : '';

  const showProgress = Boolean(vm.busy || vm.progressDetail || vm.progressPct > 0);
  const progressFillMod = vm.errorMsg ? ' upload-progress__fill--error' : vm.completed ? ' upload-progress__fill--ok' : '';
  const progressHtml = showProgress
    ? `<section class="upload-progress" aria-live="polite">
        <div class="upload-progress__head">
          <strong class="text-sm">${esc(vm.progressDetail || (isFa ? 'در حال پردازش...' : 'Processing...'))}</strong>
          <div class="cluster" style="gap:8px;align-items:center">
            <span class="num text-xs text-muted dir-ltr">${esc(fmtPct(vm.progressPct || 0, 0))}</span>
            ${vm.busy && !vm.completed ? `<button type="button" class="btn btn--ghost btn--sm" data-up-action="cancel-job">${esc(isFa ? 'لغو پردازش' : 'Cancel Processing')}</button>` : ''}
          </div>
        </div>
        <div class="upload-progress__track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(vm.progressPct || 0)}">
          <div class="upload-progress__fill${progressFillMod}" style="width:${Math.max(2, Math.min(100, Math.round(vm.progressPct || 0)))}%"></div>
        </div>
      </section>`
    : '';

  const previewPlayers = Array.isArray(vm.preview?.players) ? vm.preview.players : [];
  const confirmHtml =
    vm.awaitingConfirm && previewPlayers.length
      ? `<section class="card stack">
          <div class="card__header">
            <div>
              <h3 class="card__title">${esc(
                vm.matchConfidence === 'high'
                  ? isFa
                    ? 'بازیکن شما با SteamID64 شناسایی شد ✓'
                    : 'Your Steam row was matched automatically ✓'
                  : t('demoWizard.confirmNeedPlayer', {}, 'Select your player row to continue')
              )}</h3>
              <p class="card__desc">${esc(
                vm.needsDrive
                  ? t('demoWizard.confirmNeedDrive', {}, 'Connect Google Drive to archive this match and build your instant coach report.')
                  : t('demoWizard.confirmReviewHint', {}, 'Confirm your player row to save to Google Drive (CS2 Data) and generate your instant report.')
              )}</p>
            </div>
          </div>
          <div class="upload-player-grid">
            ${previewPlayers
              .map((p, idx) => {
                const selected = idx === vm.selectedPlayerIdx;
                const kda = `${fmtDigits(p.kills ?? 0)}/${fmtDigits(p.deaths ?? 0)}/${fmtDigits(p.assists ?? 0)}`;
                const teamLabel = Number(p.group ?? p.teamSide ?? 1) === 2 ? (isFa ? 'تیم ۲' : 'T2') : (isFa ? 'تیم ۱' : 'T1');
                const inGameName = getPreviewPlayerDisplayName(p, idx);
                return `<button type="button" class="upload-player-btn${selected ? ' is-selected' : ''}" data-up-player-idx="${idx}" aria-pressed="${selected ? 'true' : 'false'}">
                  <span class="upload-player-btn__name dir-ltr">${esc(inGameName)}</span>
                  <span class="upload-player-btn__kda dir-ltr">${esc(`${teamLabel} · ${kda}`)}</span>
                </button>`;
              })
              .join('')}
          </div>
          <div class="cluster">
            <button type="button" class="btn btn--primary" data-up-action="${vm.needsDrive ? 'connect-and-finish' : 'confirm-finish'}"${vm.selectedPlayerIdx < 0 || vm.busy ? ' disabled' : ''}>${esc(
              vm.needsDrive
                ? t('demoWizard.confirmDriveCta', {}, 'Connect Drive & Finish')
                : t('demoWizard.confirmPlayerCta', {}, 'Confirm & Build Report')
            )}</button>
            <button type="button" class="btn btn--ghost btn--sm" data-up-action="reset">${esc(isFa ? 'انصراف' : 'Cancel')}</button>
          </div>
        </section>`
      : '';

  const dropzoneHtml =
    !vm.busy && !vm.awaitingConfirm
      ? `<section class="upload-drop${demoExhausted ? ' is-quota-locked' : ''}" id="upload-dropzone" aria-disabled="${demoExhausted ? 'true' : 'false'}">
          <img class="upload-drop__art" src="/assets/seo/upload-dropzone-art.webp" alt="${esc(isFa ? 'آپلود فایل دمو' : 'Upload CS2 .dem or .dem.bz2 replay')}" width="112" height="112" loading="lazy" decoding="async">
          <div class="stack stack--sm" style="align-items:center">
            <h2 class="upload-drop__title">${esc(t('demoWizard.dropTitle', {}, 'Drop your .dem or .dem.bz2 file here'))}</h2>
            <p class="upload-drop__desc">${esc(t('demoWizard.dropSub', { name: playerName }, `Auto-matches ${playerName} and archives 3 JSON files to Google Drive / CS2 Data`))}</p>
          </div>
          <input type="file" id="upload-file-input" accept=".dem,.bz2" hidden${uploadDisabled ? ' disabled' : ''}>
          <button type="button" class="btn btn--primary btn--lg" data-up-action="pick-file"${uploadDisabled ? ' disabled' : ''}>${esc(t('demoWizard.pickBtn', {}, 'Choose Demo File'))}</button>
          <form class="upload-url-row" id="upload-url-form" novalidate>
            <input type="url" class="input dir-ltr" id="upload-url-input" placeholder="${esc(t('demoWizard.urlPlaceholder', {}, 'Steam replay URL (replay*.valve.net / .dem.bz2)'))}" value="${esc(vm.urlValue || '')}" autocomplete="off"${uploadDisabled ? ' disabled' : ''}>
            <button type="submit" class="btn btn--outline"${uploadDisabled ? ' disabled' : ''}>${esc(t('demoWizard.urlBtn', {}, 'Run URL'))}</button>
          </form>
          ${(() => {
            const rawId = String(
              window.CS2Firebase?.getState?.()?.profile?.steamId64 ||
              getUserVault?.()?.steamId64 ||
              ''
            ).trim();
            const validId = /^7656119\d{10}$/.test(rawId) ? rawId : '';
            const premierWebUrl = validId
              ? `https://steamcommunity.com/profiles/${validId}/gcpd/730/?tab=matchhistorypremier`
              : 'https://steamcommunity.com/my/gcpd/730/?tab=matchhistorypremier';
            const premierSteamAppUrl = `steam://openurl/${premierWebUrl}`;
            return `<div class="stack stack--sm" style="align-items:center;gap:6px;margin-top:8px;max-width:560px;width:100%">
              <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px" id="upload-steam-shortcuts">
                <a class="btn btn--outline btn--sm" href="${esc(premierSteamAppUrl)}" id="upload-steam-premier-app">${esc(isFa ? 'لیست بازی‌های Premier در برنامه استیم' : 'Premier Matches (Steam App)')}</a>
                <a class="btn btn--ghost btn--sm" href="${esc(premierWebUrl)}" target="_blank" rel="noopener noreferrer" id="upload-steam-premier-web">${esc(isFa ? 'لیست بازی‌های Premier (موبایل / وب)' : 'Premier Matches (Mobile / Web)')}</a>
              </div>
              <p class="text-xs text-muted" style="text-align:center;margin:0">${esc(isFa ? 'در صفحه تاریخچه Premier استیم، روی «Download GOTV Replay» بزنید یا لینک فایل .bz2 را کپی کرده و در کادر بالا وارد کنید.' : 'On Steam Premier history, click “Download GOTV Replay” or copy the .bz2 link and paste it above.')}</p>
            </div>`;
          })()}
        </section>`
      : '';

  const m = vm.manual || {};
  const mapOptions = ACTIVE_DUTY_MAPS.map(
    (name) => `<option value="${esc(name)}"${(m.mapName || 'Mirage') === name ? ' selected' : ''}>${esc(name)}</option>`
  ).join('');

  const detailsHtml = !vm.busy && !vm.awaitingConfirm
    ? `
    <details class="upload-details"${vm.detailsOpen ? ' open' : ''}>
      <summary class="upload-details__summary">${esc(t('demoWizard.otherMethodsBtn', {}, 'Scoreboard OCR / Manual Entry'))}</summary>
      <div class="upload-details__body">
        <div class="stack stack--sm">
          <h3>${esc(isFa ? 'اسکن اسکرین‌شات اسکوربورد (OCR)' : 'Scoreboard Screenshot OCR')}</h3>
          <p class="text-xs text-muted">${esc(isFa ? '۱ یا ۲ تصویر از اسکوربورد استیم بارگذاری کنید تا آمار به‌صورت خودکار وارد فرم دستی شود.' : 'Upload 1 or 2 Steam scoreboard screenshots to pre-fill the manual entry form below.')}</p>
          <div class="upload-ocr-grid">
            <div class="upload-ocr-slot">
              <strong class="text-sm">${esc(t('ocr.slot1Title', {}, 'Page 1 (K/D/A & HS%)'))}</strong>
              <input type="file" id="ocr-file-1" accept="image/*">
              <span class="text-xs text-muted">${esc(vm.ocr1Name || t('ocr.slot1Hint', {}, 'First screenshot'))}</span>
            </div>
            <div class="upload-ocr-slot">
              <strong class="text-sm">${esc(t('ocr.slot2Title', {}, 'Page 2 (MVP, UD, EF, ADR)'))}</strong>
              <input type="file" id="ocr-file-2" accept="image/*">
              <span class="text-xs text-muted">${esc(vm.ocr2Name || t('ocr.slot2Hint', {}, 'Second screenshot (optional)'))}</span>
            </div>
          </div>
          <div class="cluster">
            <button type="button" class="btn btn--outline btn--sm" data-up-action="run-ocr"${vm.ocrBusy ? ' disabled' : ''}>${esc(vm.ocrBusy ? (isFa ? 'در حال خواندن تصویر...' : 'Analyzing...') : (isFa ? 'تحلیل اسکرین‌شات' : 'Analyze Screenshot'))}</button>
          </div>
        </div>

        <hr class="divider">

        <form id="upload-manual-form" class="stack" novalidate>
          <h3>${esc(isFa ? 'ثبت دستی مسابقه' : 'Manual Match Entry')}</h3>
          <div class="upload-form-grid">
            <div class="field">
              <label class="field__label" for="man-map">${esc(isFa ? 'مپ' : 'Map')}</label>
              <select class="select" id="man-map" name="mapName">${mapOptions}</select>
            </div>
            <div class="field">
              <label class="field__label" for="man-mode">${esc(isFa ? 'حالت بازی' : 'Mode')}</label>
              <select class="select" id="man-mode" name="mode">
                <option value="premier"${(m.mode || 'premier') === 'premier' ? ' selected' : ''}>Premier</option>
                <option value="faceit"${m.mode === 'faceit' ? ' selected' : ''}>FACEIT</option>
                <option value="competitive"${m.mode === 'competitive' ? ' selected' : ''}>Competitive</option>
              </select>
            </div>
            <div class="field">
              <label class="field__label" for="man-s1">${esc(isFa ? 'امتیاز تیم شما' : 'Your Score')}</label>
              <input class="input dir-ltr num" id="man-s1" name="team1Score" type="number" min="0" max="60" value="${esc(m.team1Score ?? 13)}">
            </div>
            <div class="field">
              <label class="field__label" for="man-s2">${esc(isFa ? 'امتیاز حریف' : 'Enemy Score')}</label>
              <input class="input dir-ltr num" id="man-s2" name="team2Score" type="number" min="0" max="60" value="${esc(m.team2Score ?? 9)}">
            </div>
            <div class="field">
              <label class="field__label" for="man-k">Kills</label>
              <input class="input dir-ltr num" id="man-k" name="kills" type="number" min="0" max="150" value="${esc(m.kills ?? 0)}">
            </div>
            <div class="field">
              <label class="field__label" for="man-d">Deaths</label>
              <input class="input dir-ltr num" id="man-d" name="deaths" type="number" min="0" max="150" value="${esc(m.deaths ?? 0)}">
            </div>
            <div class="field">
              <label class="field__label" for="man-a">Assists</label>
              <input class="input dir-ltr num" id="man-a" name="assists" type="number" min="0" max="150" value="${esc(m.assists ?? 0)}">
            </div>
            <div class="field">
              <label class="field__label" for="man-hs">HS%</label>
              <input class="input dir-ltr num" id="man-hs" name="hs" type="number" min="0" max="100" value="${esc(m.hs ?? 0)}">
            </div>
            <div class="field">
              <label class="field__label" for="man-adr">ADR</label>
              <input class="input dir-ltr num" id="man-adr" name="adr" type="number" step="0.1" min="0" max="500" value="${esc(m.adr ?? 0)}">
            </div>
            <div class="field">
              <label class="field__label" for="man-ud">UD</label>
              <input class="input dir-ltr num" id="man-ud" name="ud" type="number" min="0" max="5000" value="${esc(m.ud ?? 0)}">
            </div>
            <div class="field">
              <label class="field__label" for="man-ef">EF</label>
              <input class="input dir-ltr num" id="man-ef" name="ef" type="number" min="0" max="200" value="${esc(m.ef ?? 0)}">
            </div>
            <div class="field">
              <label class="field__label" for="man-mvp">MVP</label>
              <input class="input dir-ltr num" id="man-mvp" name="mvp" type="number" min="0" max="30" value="${esc(m.mvp ?? 0)}">
            </div>
          </div>
          <div class="cluster">
            <button type="submit" class="btn btn--outline"${vm.manualBusy ? ' disabled' : ''}>${esc(vm.manualBusy ? (isFa ? 'در حال ذخیره...' : 'Saving...') : (isFa ? 'ذخیره در CS2 Data' : 'Save Match to Drive'))}</button>
          </div>
        </form>
      </div>
    </details>`
    : '';

  return `
    <div class="container container--app upload-page">
      <header class="upload-head">
        <div>
          <h1 class="upload-head__title">${esc(t('demoWizard.title', {}, 'Upload & Instant Demo Analysis'))}</h1>
          <p class="upload-head__sub">${esc(t('demoWizard.sub', {}, 'Drop a .dem or .dem.bz2 file or paste a Steam replay URL to archive, evaluate your goal, and view your instant report.'))}</p>
        </div>
        <a class="btn btn--ghost btn--sm" href="/dashboard" data-nav-link>${esc(isFa ? 'بازگشت به داشبورد' : '← Dashboard')}</a>
      </header>
      <div id="upload-quota-mount"></div>
      ${renderStepperHtml(vm.steps)}
      ${errorHtml}
      ${progressHtml}
      ${dropzoneHtml}
      ${confirmHtml}
      ${detailsHtml}
    </div>`;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

const ACTIVE_JOB_STORAGE_KEY = 'cs2_active_demo_job_v1';

function readStoredActiveJobId() {
  try {
    return String(window.sessionStorage?.getItem(ACTIVE_JOB_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

function writeStoredActiveJobId(jobId) {
  try {
    const clean = String(jobId || '').trim();
    if (clean) window.sessionStorage?.setItem(ACTIVE_JOB_STORAGE_KEY, clean);
    else window.sessionStorage?.removeItem(ACTIVE_JOB_STORAGE_KEY);
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

export function syncStepsFromServerProgress(currentSteps, currentPct, progress, status) {
  const steps = Array.isArray(currentSteps) && currentSteps.length === 5
    ? currentSteps.map((s) => ({ ...s }))
    : createInitialSteps();
  const stage = String(progress?.stage || '').toLowerCase();
  const stagePct = Math.max(0, Math.min(100, Number(progress?.stagePct) || 0));
  const prevPct = Math.max(0, Math.min(100, Number(currentPct) || 0));

  const set = (id, nextStatus) => {
    const found = steps.find((s) => s.id === id);
    if (found) found.status = nextStatus;
  };

  if (status === 'ready' || stage === 'ready') {
    set(1, 'done');
    set(2, 'done');
    return { steps, progressPct: Math.max(prevPct, 58), failStepId: 2 };
  }

  if (status === 'error' || stage === 'error') {
    const step1Done = steps[0]?.status === 'done';
    const failStepId = step1Done ? 2 : 1;
    set(failStepId, 'error');
    return { steps, progressPct: prevPct, failStepId };
  }

  if (stage === 'uploading') {
    set(1, 'active');
    set(2, 'pending');
    set(3, 'pending');
    set(4, 'pending');
    set(5, 'pending');
    const mapped = Math.max(2, Math.min(29, Math.round((stagePct / 100) * 29)));
    return { steps, progressPct: Math.max(prevPct, mapped), failStepId: 1 };
  }

  if (status === 'queued' || stage === 'decompressing') {
    set(1, 'done');
    set(2, 'active');
    set(3, 'pending');
    set(4, 'pending');
    set(5, 'pending');
    const mapped = 30 + Math.round((stagePct / 100) * 10);
    return { steps, progressPct: Math.max(prevPct, mapped), failStepId: 2 };
  }

  if (stage === 'decoding') {
    set(1, 'done');
    set(2, 'active');
    const mapped = 40 + Math.round((stagePct / 100) * 12);
    return { steps, progressPct: Math.max(prevPct, mapped), failStepId: 2 };
  }

  if (stage === 'generating' || stage === 'finalizing') {
    set(1, 'done');
    set(2, 'active');
    const mapped = 52 + Math.round((stagePct / 100) * 5);
    return { steps, progressPct: Math.max(prevPct, mapped), failStepId: 2 };
  }

  // Fallback for unknown non-terminal stages: keep Step 1 active if not yet completed
  if (steps[0]?.status !== 'done') {
    set(1, 'active');
    return { steps, progressPct: Math.max(prevPct, 2), failStepId: 1 };
  }
  set(2, 'active');
  const overallPct = Math.max(0, Math.min(100, Number(progress?.overallPct) || 0));
  return { steps, progressPct: Math.max(prevPct, 30 + Math.round((overallPct / 100) * 25)), failStepId: 2 };
}

function createInitialVm() {
  return {
    auth: false,
    playerName: '',
    quota: null,
    byok: null,
    steps: createInitialSteps(),
    busy: false,
    errorMsg: '',
    quotaExceeded: false,
    progressPct: 0,
    progressDetail: '',
    urlValue: '',
    jobId: '',
    preview: null,
    selectedPlayerIdx: -1,
    matchConfidence: 'none',
    awaitingConfirm: false,
    needsDrive: false,
    completed: false,
    report: null,
    savedMatchId: '',
    redirectSec: 0,
    detailsOpen: false,
    ocr1Name: '',
    ocr2Name: '',
    ocrBusy: false,
    manualBusy: false,
    manual: { mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 9, kills: 0, deaths: 0, assists: 0, hs: 0, adr: 0, ud: 0, ef: 0, mvp: 0 },
    runToken: 0,
    pollErrors: 0,
  };
}

function getDemoQuotaState() {
  const snap = getState();
  const qSnap = normalizeQuotaSnapshot(snap.quota || activeVm.quota, snap.byok || activeVm.byok);
  const hasBonusDemo = qSnap.bonusDemoParses > 0;
  const exhausted = Boolean(activeVm.quotaExceeded || (qSnap.buckets?.demoParses?.exhausted && !hasBonusDemo));
  return { exhausted, resetTime: qSnap.resetTime || '00:00' };
}

function notifyDemoQuotaExhausted() {
  const { resetTime } = getDemoQuotaState();
  const msg =
    getLocale() === 'fa'
      ? `سهمیهٔ روزانهٔ پردازش فایل دمو به پایان رسیده است و هر ۲۴ ساعت (ساعت ${fmtDigits(resetTime)} UTC) تمدید می‌شود.`
      : `Daily demo processing quota reached. Renews every 24 hours (${resetTime} UTC).`;
  toast(msg, 'warn');
  notifyPaint();
}

// Module-level singleton state so demo upload/download/extraction/finalization
// continues uninterrupted when the user switches SPA tabs.
const activeVm = createInitialVm();
let activePollTimer = null;
let activeRedirectTimer = null;
let activeOcrFile1 = null;
let activeOcrFile2 = null;
let activeMount = null;
let lastRouter = null;

function clearActiveTimers() {
  if (activePollTimer) {
    clearTimeout(activePollTimer);
    activePollTimer = null;
  }
  if (activeRedirectTimer) {
    clearInterval(activeRedirectTimer);
    activeRedirectTimer = null;
  }
}

function notifyPaint() {
  if (activeMount?.paint) activeMount.paint();
}

function scrollPlayerPickerToCenter() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const doScroll = () => {
    const gridEl = document.querySelector('.upload-player-grid');
    if (!gridEl) return;
    const rect = gridEl.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    try {
      gridEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch {
      const top = Math.max(0, Math.round(window.scrollY + rect.top - (window.innerHeight - rect.height) / 2));
      window.scrollTo({ top, behavior: 'smooth' });
    }
  };
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => setTimeout(doScroll, 60));
  } else {
    setTimeout(doScroll, 70);
  }
}

function setActiveStep(id, status) {
  const step = activeVm.steps.find((s) => s.id === id);
  if (step) step.status = status;
}

function startActiveAutoRedirect(matchId) {
  if (!matchId || !activeMount?.isMounted || !activeMount?.router?.navigate) return;
  activeVm.redirectSec = 6;
  if (activeRedirectTimer) clearInterval(activeRedirectTimer);
  activeRedirectTimer = setInterval(() => {
    if (!activeMount?.isMounted) {
      clearInterval(activeRedirectTimer);
      activeRedirectTimer = null;
      activeVm.redirectSec = 0;
      return;
    }
    activeVm.redirectSec -= 1;
    if (activeVm.redirectSec <= 0) {
      clearInterval(activeRedirectTimer);
      activeRedirectTimer = null;
      void activeMount.router.navigate(`/matches/${encodeURIComponent(matchId)}`);
      return;
    }
    notifyPaint();
  }, 1000);
}

export function hasPendingDemoUpload() {
  if (activeVm.completed) return false;
  return Boolean(activeVm.busy || activeVm.awaitingConfirm || activeVm.jobId);
}

export async function cancelPendingDemoUpload({ discardServer = true } = {}) {
  const prevJobId = activeVm.jobId;
  const shouldDiscard = Boolean(discardServer && prevJobId && !activeVm.completed);
  resetActiveWizard({ discardServer: false });
  if (shouldDiscard) {
    try {
      const res = await post('/api/demo/discard', { jobId: prevJobId });
      if (res?.quota) setQuota(res.quota);
    } catch {
      // ignore discard failures during cancel/logout
    }
  }
}

export async function confirmLogoutWithPendingDemo() {
  if (!hasPendingDemoUpload()) return true;
  const isFa = getLocale() === 'fa';
  const confirmed = await showConfirmModal({
    title: isFa ? 'پردازش فایل دمو هنوز نهایی نشده است' : 'Demo Upload Not Saved Yet',
    message: isFa
      ? 'در صورت خروج از حساب کاربری، اطلاعات پردازش‌شدهٔ این فایل دمو پاک می‌شود و باید دوباره مراحل را از اول طی کنید. آیا مطمئن هستید که می‌خواهید خارج شوید؟'
      : 'If you sign out now, all uncommitted progress for this demo will be discarded and you will have to start over. Are you sure you want to sign out?',
    confirmText: isFa ? 'خروج و پاک‌سازی' : 'Sign Out & Discard',
    cancelText: isFa ? 'ادامهٔ پردازش' : 'Keep Processing',
    danger: true,
  });
  if (!confirmed) return false;
  await cancelPendingDemoUpload({ discardServer: true });
  return true;
}

function resetActiveWizard({ discardServer = false } = {}) {
  const prevJobId = activeVm.jobId;
  const shouldDiscard = Boolean(discardServer && prevJobId && !activeVm.completed);
  clearActiveTimers();
  writeStoredActiveJobId('');

  const nextToken = activeVm.runToken + 1;
  const preservedDetails = activeVm.detailsOpen;
  const preservedManual = activeVm.manual;
  const preservedOcr1 = activeVm.ocr1Name;
  const preservedOcr2 = activeVm.ocr2Name;

  Object.assign(activeVm, createInitialVm(), {
    runToken: nextToken,
    detailsOpen: preservedDetails,
    manual: preservedManual,
    ocr1Name: preservedOcr1,
    ocr2Name: preservedOcr2,
  });

  if (shouldDiscard) {
    void post('/api/demo/discard', { jobId: prevJobId })
      .then((res) => {
        if (res?.quota) setQuota(res.quota);
      })
      .catch(() => null);
  }
  notifyPaint();
}

function handleActiveFailure(err, stepId = 2) {
  clearActiveTimers();
  activeVm.busy = false;
  activeVm.pollErrors = 0;
  setActiveStep(stepId, 'error');
  if (err?.quota) {
    setQuota(err.quota);
  }
  if (isQuotaExceededError(err)) {
    activeVm.quotaExceeded = true;
  }
  writeStoredActiveJobId('');
  activeVm.errorMsg = err?.message || 'Demo processing failed.';
  activeVm.progressDetail = activeVm.errorMsg;
  toast(activeVm.errorMsg, 'danger');
  notifyPaint();
  emitUploadTourEvent('demo-error', { message: activeVm.errorMsg });
}

function emitUploadTourEvent(type, detail = {}) {
  if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
    window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type, ...detail } }));
  }
}

function getEffectiveSteamId64() {
  const fb = String(window.CS2Firebase?.getState?.()?.profile?.steamId64 || '').trim();
  const vault = String(getUserVault?.()?.steamId64 || '').trim();
  const sp = String(getState().steamProfile?.steamId64 || '').trim();
  return fb || vault || sp || '';
}

async function finalizeActiveDemoMatch(expectedToken = activeVm.runToken) {
  if (expectedToken !== activeVm.runToken) return;
  const players = Array.isArray(activeVm.preview?.players) ? activeVm.preview.players : [];
  const selected = players[activeVm.selectedPlayerIdx];
  if (!selected || !activeVm.jobId) return;

  const hasDrive = Boolean(getDriveAccessToken());
  if (!hasDrive) {
    activeVm.awaitingConfirm = true;
    activeVm.needsDrive = true;
    setActiveStep(3, 'paused');
    notifyPaint();
    scrollPlayerPickerToCenter();
    return;
  }

  activeVm.awaitingConfirm = false;
  activeVm.needsDrive = false;
  activeVm.busy = true;
  activeVm.errorMsg = '';
  emitUploadTourEvent('demo-busy', { phase: 'saving' });

  try {
    setActiveStep(3, 'active');
    activeVm.progressPct = Math.max(activeVm.progressPct, 58);
    activeVm.progressDetail = t('demoWizard.stageSavingDrive', {}, 'Archiving to Google Drive / CS2 Data...');
    notifyPaint();

    const matchPayload = buildMatchPayloadFromPreview(activeVm.preview, selected, {
      steamId64: getEffectiveSteamId64(),
    });

    const archive = await uploadDemoJobFilesToPersonalDrive({
      jobId: activeVm.jobId,
      folderName: `${matchPayload.mapName} ${matchPayload.team1Score}-${matchPayload.team2Score}`,
      onProgress: (p) => {
        if (expectedToken !== activeVm.runToken) return;
        activeVm.progressPct = Math.max(58, Math.min(78, 58 + Math.round((Number(p?.pct) || 0) * 0.2)));
        if (p?.detail) activeVm.progressDetail = p.detail;
        notifyPaint();
      },
    });
    if (expectedToken !== activeVm.runToken) return;

    const archiveWithReplay = {
      ...(archive || {}),
      ...(typeof archive?.hasReplayFrames !== 'boolean' && typeof activeVm.preview?.hasReplayFrames === 'boolean'
        ? { hasReplayFrames: activeVm.preview.hasReplayFrames }
        : {}),
      ...(archive?.replayFrameCount == null && activeVm.preview?.replayFrameCount != null
        ? { replayFrameCount: activeVm.preview.replayFrameCount }
        : {}),
      ...(!archive?.replayAsset && activeVm.preview?.replayAsset
        ? { replayAsset: activeVm.preview.replayAsset }
        : {}),
    };

    const saved = await savePersonalMatch({
      ...matchPayload,
      demoArchive: archiveWithReplay,
    });
    if (expectedToken !== activeVm.runToken) return;
    activeVm.savedMatchId = String(saved?.match?.id || saved?.id || '');
    setActiveStep(3, 'done');

    // Pre-warm immutable match detail tab caches (recap + mistakes) once inside Google Drive
    if (activeVm.savedMatchId && archiveWithReplay?.folderId && getDriveAccessToken()) {
      const savedMatchObj = { ...matchPayload, id: activeVm.savedMatchId, demoArchive: archiveWithReplay };
      const activeLoc = getLocale();
      const pid = String(getActivePlayer()?.steamId || matchPayload.steamId || '');
      const cacheKey = `${activeLoc}:${pid || 'default'}`;
      const tok = getDriveAccessToken() || '';
      void Promise.allSettled([
        post('/api/personal/match-recap', { match: savedMatchObj, personalDriveToken: tok, locale: activeLoc }),
        post('/api/personal/match-mistakes', { match: savedMatchObj, playerId: pid, personalDriveToken: tok, locale: activeLoc }),
      ]).then((results) => {
        const recapRes = results[0]?.status === 'fulfilled' ? results[0].value : null;
        const mistakesRes = results[1]?.status === 'fulfilled' ? results[1].value : null;
        const patch = { analyzerVersion: INSIGHTS_ANALYZER_VERSION };
        if (recapRes?.recap) {
          const recapVer = String(
            recapRes.recap.verdict_engine_version ||
            recapRes.recap.verdictEngineVersion ||
            recapRes.verdict_engine_version ||
            recapRes.analyzerVersion ||
            INSIGHTS_ANALYZER_VERSION
          );
          patch.recapByLocale = {
            [activeLoc]: {
              ...recapRes.recap,
              verdict_engine_version: recapVer,
              verdictEngineVersion: recapVer,
            },
          };
        }
        if (mistakesRes?.status === 'available') {
          const stampedMistakes = {
            ...mistakesRes,
            verdict_engine_version: mistakesRes.verdict_engine_version || INSIGHTS_ANALYZER_VERSION,
          };
          patch.mistakesByLocale = { [cacheKey]: stampedMistakes, [activeLoc]: stampedMistakes };
        }
        if (patch.recapByLocale || patch.mistakesByLocale) {
          void saveMatchInsightsCacheToDrive(activeVm.savedMatchId, patch).catch(() => {});
        }
      });
    }

    setActiveStep(4, 'active');
    activeVm.progressPct = Math.max(activeVm.progressPct, 82);
    activeVm.progressDetail = t('demoWizard.stageEvaluatingGoal', {}, 'Evaluating Next-Match Goal...');
    notifyPaint();

    let goalEvaluation = null;
    try {
      const gRes = await rpc('playerEvaluateGoal', {
        demoJobId: activeVm.jobId,
        matchId: activeVm.savedMatchId,
        match: { ...matchPayload, id: activeVm.savedMatchId, demoArchive: archive },
      });
      if (gRes?.evaluated && gRes.evaluation) {
        goalEvaluation = gRes.evaluation;
      }
      if (gRes?.goal) {
        if (String(goalEvaluation?.status || gRes.goal.evaluation?.status || '').toLowerCase() === 'achieved') {
          const histEntry = {
            id: gRes.goal.id || `gh_${Date.now().toString(36)}`,
            text: String(gRes.goal.text || '').trim(),
            metricKey: String(gRes.goal.metricKey || 'custom'),
            source: String(gRes.goal.source || 'personal'),
            baselineValue: gRes.goal.baselineValue ?? null,
            targetValue: gRes.goal.targetValue ?? null,
            actualValue: goalEvaluation?.actualValue ?? gRes.goal.evaluation?.actualValue ?? gRes.goal.targetValue ?? null,
            evaluation: goalEvaluation || gRes.goal.evaluation || { status: 'achieved' },
            achievedAt: new Date().toISOString(),
          };
          const prevHist = Array.isArray(getState().goals?.history) ? getState().goals.history : [];
          const nextHist = [histEntry, ...prevHist.filter((h) => String(h.id) !== String(histEntry.id))].slice(0, 100);
          const prevActive = Array.isArray(getState().goals?.items) ? getState().goals.items : [];
          const remaining = prevActive.filter((g) => String(g.id) !== String(gRes.goal.id));
          setActiveGoals(remaining, nextHist);
          if (getDriveAccessToken()) {
            void saveDriveGoals(remaining, nextHist).catch(() => {});
          }
        } else {
          setActiveGoal(gRes.goal);
          if (getDriveAccessToken()) {
            void saveDriveGoals(getState().goals?.items || []).catch(() => {});
          }
        }
      }
      setActiveStep(4, gRes?.evaluated ? 'done' : 'skipped');
    } catch {
      setActiveStep(4, 'skipped');
    }
    if (expectedToken !== activeVm.runToken) return;

    setActiveStep(5, 'active');
    activeVm.progressPct = Math.max(activeVm.progressPct, 92);
    activeVm.progressDetail = t('demoWizard.stageBuildingReport', {}, 'Building instant coach report...');
    notifyPaint();

    const repRes = await post('/api/demo/instant-report', {
      jobId: activeVm.jobId,
      match: { ...matchPayload, id: activeVm.savedMatchId, demoArchive: archive },
      playerCalibration: getPlayerCalibrationPayload() || undefined,
      steamId: matchPayload.steamId,
      steamPlayerName: matchPayload.steamPlayerName,
      goalEvaluation,
      locale: getLocale(),
    });
    if (expectedToken !== activeVm.runToken) return;

    const finishedMatchId = activeVm.savedMatchId;
    const finishedJobId = activeVm.jobId;
    const doneMsg = t('demoWizard.stageDoneToast', {}, 'Demo archived and instant report ready.');
    const navRouter = activeMount?.router || lastRouter || null;
    // Clear /upload completely and drop the finished server cache (no quota refund on ready jobs).
    resetActiveWizard({ discardServer: false });
    if (finishedJobId) {
      void post('/api/demo/discard', { jobId: finishedJobId }).catch(() => {});
    }
    toast(doneMsg, 'ok');
    if (typeof window !== 'undefined' && window.__CS2TourActive && typeof window.CustomEvent === 'function') {
      if (navRouter?.navigate) {
        await navRouter.navigate('/matches');
      }
      window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'demo-completed', matchId: finishedMatchId } }));
    } else if (navRouter?.navigate) {
      const targetHref = finishedMatchId ? `/matches/${encodeURIComponent(finishedMatchId)}` : '/matches';
      void navRouter.navigate(targetHref);
    }
  } catch (err) {
    if (expectedToken !== activeVm.runToken) return;
    if (err?.code === 'DRIVE_AUTH_REQUIRED') {
      activeVm.busy = false;
      activeVm.awaitingConfirm = true;
      activeVm.needsDrive = true;
      setActiveStep(3, 'paused');
      toast(t('demoWizard.driveRetryRequiredNote', {}, 'Connect Google Drive to save your demo.'), 'warn');
      notifyPaint();
      scrollPlayerPickerToCenter();
      return;
    }
    handleActiveFailure(err, 3);
  }
}

function formatUploadProgressDetail(progress, locale = getLocale(), fallbackText = '') {
  const raw = String(progress?.detail || '').trim();
  const stage = String(progress?.stage || '').toLowerCase();
  const isEn = String(locale || '').toLowerCase().startsWith('en');
  if (!isEn) return raw || fallbackText;
  if (raw && !/[\u0600-\u06FF]/.test(raw)) return raw;

  const pairMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:از|\/)\s*(\d+(?:\.\d+)?)\s*(?:MB|مگابایت)/i);
  const singleMb = raw.match(/(\d+(?:\.\d+)?)\s*(?:MB|مگابایت)/i);
  const chunkMatch = raw.match(/بخش\s*(\d+)\s*از\s*(\d+)/);

  if (pairMatch && /دانلود/.test(raw)) return `Downloading from Steam: ${pairMatch[1]} / ${pairMatch[2]} MB`;
  if (pairMatch && /گوگل درایو|انتقال/.test(raw)) return `Direct server-to-Drive transfer: ${pairMatch[1]} / ${pairMatch[2]} MB`;
  if (chunkMatch) return `Uploading chunk ${chunkMatch[1]} of ${chunkMatch[2]}`;
  if (/شروع استخراج/.test(raw)) return 'Starting high-speed .bz2 demo extraction...';
  if (/آزاد شد|استخراج فایل \.dem/.test(raw) && !/کامل شد/.test(raw)) {
    return `Decompressing .dem from .bz2${singleMb ? ` (${singleMb[1]} MB)` : ''}...`;
  }
  if (/کامل شد/.test(raw) && /\.dem/i.test(raw)) {
    return `Extracted .dem file${singleMb ? ` (${singleMb[1]} MB)` : ''}`;
  }
  if (/باز کردن فایل دمو|خواندن هدر/.test(raw)) return 'Opening demo file and reading CS2 header...';
  if (/آماده‌سازی دیکدر/.test(raw)) return 'Validating demo file and initializing decoder...';
  if (/فهرست‌برداری رویدادها/.test(raw)) return 'Indexing demo events...';
  if (/دیکدینگ کامل کیل‌ها/.test(raw)) return 'Decoding kills, damage, utility, and rounds...';
  if (/مسیر حرکت نیدها|اسموک‌ها/.test(raw)) return 'Extracting grenade and smoke trajectories...';
  if (/دسته‌بندی رویدادها|بازسازی جدول راندها/.test(raw)) return 'Categorizing events and rebuilding round timeline...';
  if (/فریم‌های بازپخش|بردار حرکت/.test(raw)) return 'Extracting movement vectors and 2D replay frames...';
  if (/replay\.bin\.gz|فشرده‌سازی ریپلی/.test(raw)) return 'Compressing binary replay (replay.bin.gz)...';
  if (/ساخت فایل شواهد عمیق/.test(raw)) return 'Building deep.json and overview.json analytics...';
  if (/ذخیره فایل شواهد عمیق/.test(raw)) return 'Saving deep evidence archive (deep.json)...';
  if (/ذخیره فایل خلاصه/.test(raw)) return 'Saving match summary (overview.json)...';
  if (/با موفقیت آماده شدند|با موفقیت پردازش شد/.test(raw)) return 'Demo processed successfully.';
  if (/خواندن فایل‌های خروجی/.test(raw)) return 'Reading generated JSON outputs and matching players...';
  if (/آماده‌سازی جدول آمار/.test(raw)) return 'Preparing match scoreboard and round analytics...';
  if (/برقراری ارتباط|اتصال به سرور/.test(raw)) return 'Connecting to replay server...';
  if (/آماده‌سازی دانلود مستقیم/.test(raw)) return 'Preparing direct demo download from Steam...';
  if (/آماده دریافت تکه‌ها/.test(raw)) return 'Ready to receive demo file chunks...';
  if (/کش ناشناس/.test(raw)) return 'Reusing verified anonymous match cache...';
  if (/ارتباط قطع شد/.test(raw)) return 'Connection dropped — resuming demo download...';

  if (stage === 'uploading') return singleMb ? `Downloading from Steam: ${singleMb[1]} MB received...` : 'Downloading replay from Steam...';
  if (stage === 'decompressing') return 'Decompressing .dem archive...';
  if (stage === 'decoding') return 'Decoding demo events & rounds...';
  if (stage === 'generating') return 'Generating match analytics...';
  if (stage === 'finalizing') return 'Finalizing match outputs...';
  if (stage === 'ready') return 'Demo processed and ready.';
  return fallbackText || 'Processing demo...';
}

async function pollActiveExtractionStatus(jobId, expectedToken = activeVm.runToken) {
  if (!jobId || expectedToken !== activeVm.runToken) return;
  try {
    const st = await get(`/api/demo/status/${encodeURIComponent(jobId)}`);
    if (expectedToken !== activeVm.runToken) return;
    activeVm.pollErrors = 0;

    if (st?.quota) {
      setQuota(st.quota);
    }

    const synced = syncStepsFromServerProgress(activeVm.steps, activeVm.progressPct, st?.progress, st?.status);
    activeVm.steps = synced.steps;
    activeVm.progressPct = synced.progressPct;
    const defaultDetail =
      String(st?.progress?.stage || '') === 'uploading'
        ? (getLocale() === 'fa' ? 'در حال دانلود فایل دمو از استیم...' : 'Downloading replay from Steam...')
        : (getLocale() === 'fa' ? 'در حال استخراج راندها...' : 'Extracting rounds & zones...');
    activeVm.progressDetail = formatUploadProgressDetail(st?.progress, getLocale(), defaultDetail);

    if (st?.status === 'ready') {
      activeVm.preview = st.preview || {};
      setActiveStep(1, 'done');
      setActiveStep(2, 'done');
      const playerName = activeVm.playerName || String(getState().session?.player?.name || 'Player');
      const effectiveSid = getEffectiveSteamId64();
      const match = matchPreviewPlayer(activeVm.preview.players || [], {
        steamId64: effectiveSid,
        displayName: playerName,
      });
      activeVm.selectedPlayerIdx = match.index;
      activeVm.matchConfidence = match.confidence;
      activeVm.needsDrive = !getDriveAccessToken();

      if (match.confidence === 'high' && !activeVm.needsDrive) {
        await finalizeActiveDemoMatch(expectedToken);
      } else {
        activeVm.busy = false;
        activeVm.awaitingConfirm = true;
        setActiveStep(3, activeVm.needsDrive ? 'paused' : 'pending');
        notifyPaint();
        scrollPlayerPickerToCenter();
        emitUploadTourEvent('demo-awaiting-player', { needsDrive: activeVm.needsDrive, confidence: match.confidence });
      }
      return;
    }

    if (st?.status === 'error') {
      const failErr = new Error(st.error || 'Demo extraction failed.');
      if (st?.quota) failErr.quota = st.quota;
      handleActiveFailure(failErr, synced.failStepId);
      return;
    }

    notifyPaint();
    const nextDelay = String(st?.progress?.stage || '') === 'uploading' ? 900 : 1200;
    activePollTimer = setTimeout(() => void pollActiveExtractionStatus(jobId, expectedToken), nextDelay);
  } catch (err) {
    if (expectedToken !== activeVm.runToken) return;
    const status = Number(err?.httpStatus || 0);
    const isTransient = !status || status >= 502;
    if (isTransient && activeVm.pollErrors < 3) {
      activeVm.pollErrors += 1;
      activePollTimer = setTimeout(() => void pollActiveExtractionStatus(jobId, expectedToken), 1800);
      return;
    }
    const failStep = activeVm.steps[0]?.status === 'done' ? 2 : 1;
    handleActiveFailure(err, failStep);
  }
}

async function startActiveDemoFileUpload(file) {
  if (!file || activeVm.busy) return;
  if (getDemoQuotaState().exhausted) {
    notifyDemoQuotaExhausted();
    return;
  }
  if (!isValidDemoFileName(file.name)) {
    toast(getLocale() === 'fa' ? 'فقط فایل‌های .dem یا .dem.bz2 مجاز هستند.' : 'Only .dem or .dem.bz2 replay files are supported.', 'danger');
    return;
  }

  resetActiveWizard();
  const token = activeVm.runToken;
  activeVm.busy = true;
  setActiveStep(1, 'active');
  activeVm.progressPct = 2;
  activeVm.progressDetail = getLocale() === 'fa' ? 'شروع آپلود تکه‌به‌تکه...' : 'Initializing chunked upload...';
  notifyPaint();
  emitUploadTourEvent('demo-busy', { phase: 'upload' });

  try {
    const totalChunks = Math.max(1, Math.ceil(file.size / DEFAULT_CHUNK_BYTES));
    const initRes = await post('/api/demo/upload-init', {
      fileName: file.name,
      fileSize: file.size,
      totalChunks,
    });
    if (token !== activeVm.runToken) return;
    const jobId = initRes?.jobId;
    const chunkBytes = Number(initRes?.chunkBytes) || DEFAULT_CHUNK_BYTES;
    const serverChunks = Number(initRes?.totalChunks) || totalChunks;
    if (!jobId) throw new Error('Failed to initialize demo upload.');
    activeVm.jobId = jobId;
    writeStoredActiveJobId(jobId);

    const uploadOneChunk = async (chunkIdx) => {
      const start = chunkIdx * chunkBytes;
      const end = Math.min(file.size, start + chunkBytes);
      const chunk = file.slice(start, end);
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (token !== activeVm.runToken) return;
        try {
          const res = await fetch('/api/demo/upload-chunk', {
            method: 'POST',
            cache: 'no-store',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-Requested-With': 'XMLHttpRequest',
              'X-CS2-Locale': getLocale(),
              Authorization: `Bearer ${getSessionToken()}`,
              'X-Demo-Job-Id': jobId,
              'X-Chunk-Index': String(chunkIdx),
            },
            body: chunk,
          });
          const data = await res.json().catch(() => null);
          if (token !== activeVm.runToken) return;
          if (!res.ok) {
            const err = new Error(data?.error || `Chunk upload failed (${res.status})`);
            err.httpStatus = res.status;
            err.code = data?.code || '';
            err.quota = data?.quota || null;
            const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
            if (!retryable || attempt === 2) throw err;
            lastErr = err;
          } else {
            return;
          }
        } catch (err) {
          if (token !== activeVm.runToken) return;
          const retryable = !err?.httpStatus || err.httpStatus === 408 || err.httpStatus === 429 || err.httpStatus >= 500;
          if (!retryable || attempt === 2) throw err;
          lastErr = err;
        }
        await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
      }
      if (lastErr) throw lastErr;
    };

    let completedChunks = 0;
    let lastPaintMs = 0;
    const onChunkDone = () => {
      completedChunks += 1;
      activeVm.progressPct = Math.max(activeVm.progressPct, Math.round((completedChunks / serverChunks) * 29));
      activeVm.progressDetail =
        getLocale() === 'fa'
          ? `در حال آپلود بخش ${fmtDigits(completedChunks)} از ${fmtDigits(serverChunks)}...`
          : `Uploading chunk ${completedChunks} of ${serverChunks}...`;
      const nowMs = Date.now();
      if (completedChunks === serverChunks || completedChunks === 1 || nowMs - lastPaintMs >= 250) {
        lastPaintMs = nowMs;
        notifyPaint();
      }
    };

    // Upload chunk 0 first so invalid headers fail fast without wasting bandwidth
    await uploadOneChunk(0);
    if (token !== activeVm.runToken) return;
    onChunkDone();

    if (serverChunks > 1) {
      let nextIdx = 1;
      const workerCount = Math.min(3, serverChunks - 1);
      const runWorker = async () => {
        while (token === activeVm.runToken) {
          const idx = nextIdx;
          if (idx >= serverChunks) return;
          nextIdx += 1;
          await uploadOneChunk(idx);
          if (token !== activeVm.runToken) return;
          onChunkDone();
        }
      };
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    }

    if (token !== activeVm.runToken) return;
    setActiveStep(1, 'done');
    setActiveStep(2, 'active');
    activeVm.progressPct = Math.max(activeVm.progressPct, 30);
    activeVm.progressDetail = getLocale() === 'fa' ? 'بررسی هدر دمو و شروع استخراج...' : 'Validating header & starting extraction...';
    notifyPaint();

    const extractRes = await post('/api/demo/extract', { jobId });
    if (token !== activeVm.runToken) return;
    if (extractRes?.quota) setQuota(extractRes.quota);
    if (extractRes?.status === 'ready') {
      await pollActiveExtractionStatus(jobId, token);
    } else {
      activePollTimer = setTimeout(() => void pollActiveExtractionStatus(jobId, token), 1000);
    }
  } catch (err) {
    if (token !== activeVm.runToken) return;
    handleActiveFailure(err, activeVm.steps[0].status === 'done' ? 2 : 1);
  }
}

async function startActiveRunFromUrl(rawUrl) {
  const cleanUrl = String(rawUrl || '').trim();
  if (!cleanUrl || activeVm.busy) return;
  if (getDemoQuotaState().exhausted) {
    notifyDemoQuotaExhausted();
    return;
  }

  resetActiveWizard();
  const token = activeVm.runToken;
  activeVm.urlValue = cleanUrl;
  activeVm.busy = true;
  setActiveStep(1, 'active');
  activeVm.progressPct = 2;
  activeVm.progressDetail = getLocale() === 'fa' ? 'در حال اتصال به سرور استیم...' : 'Connecting to Steam replay server...';
  notifyPaint();
  emitUploadTourEvent('demo-busy', { phase: 'url' });

  try {
    const res = await post('/api/demo/from-url', { url: cleanUrl });
    if (token !== activeVm.runToken) return;
    if (res?.quota) setQuota(res.quota);
    if (!res?.jobId) throw new Error('Failed to start URL demo job.');
    activeVm.jobId = res.jobId;
    writeStoredActiveJobId(res.jobId);

    // Keep Step 1 active strictly until server progress leaves stage 'uploading'.
    if (res?.progress) {
      const synced = syncStepsFromServerProgress(activeVm.steps, activeVm.progressPct, res.progress, res.status);
      activeVm.steps = synced.steps;
      activeVm.progressPct = synced.progressPct;
      if (res.progress.detail) {
        activeVm.progressDetail = formatUploadProgressDetail(res.progress, getLocale(), activeVm.progressDetail);
      }
    }
    notifyPaint();
    activePollTimer = setTimeout(() => void pollActiveExtractionStatus(res.jobId, token), 700);
  } catch (err) {
    if (token !== activeVm.runToken) return;
    handleActiveFailure(err, 1);
  }
}

async function tryResumeStoredOrCachedJob() {
  if (activeVm.busy || activeVm.awaitingConfirm || activeVm.completed || activeVm.jobId) return;
  if (!isAuthenticated() || mustChangePassword()) return;

  const storedJobId = readStoredActiveJobId();
  if (storedJobId) {
    try {
      const st = await get(`/api/demo/status/${encodeURIComponent(storedJobId)}`);
      if (st && (st.status === 'queued' || st.status === 'processing' || st.status === 'ready')) {
        if (st.quota) setQuota(st.quota);
        activeVm.jobId = storedJobId;
        activeVm.busy = st.status !== 'ready';
        const synced = syncStepsFromServerProgress(activeVm.steps, activeVm.progressPct, st.progress, st.status);
        activeVm.steps = synced.steps;
        activeVm.progressPct = synced.progressPct;
        activeVm.progressDetail = formatUploadProgressDetail(
          st.progress,
          getLocale(),
          getLocale() === 'fa' ? 'در حال ادامهٔ پردازش...' : 'Resuming demo job...'
        );
        notifyPaint();
        emitUploadTourEvent('demo-busy', { phase: st.status === 'ready' ? 'awaiting' : 'resume' });
        await pollActiveExtractionStatus(storedJobId, activeVm.runToken);
        return;
      }
      writeStoredActiveJobId('');
    } catch {
      writeStoredActiveJobId('');
    }
  }

  try {
    const cached = await get('/api/demo/cached');
    const job = cached?.job;
    // Only auto-resume actively running jobs; never re-open old finished cached jobs on return/copy.
    if (job?.jobId && (job.status === 'queued' || job.status === 'processing')) {
      activeVm.jobId = job.jobId;
      writeStoredActiveJobId(job.jobId);
      activeVm.busy = true;
      const synced = syncStepsFromServerProgress(activeVm.steps, activeVm.progressPct, job.progress, job.status);
      activeVm.steps = synced.steps;
      activeVm.progressPct = synced.progressPct;
      activeVm.progressDetail = formatUploadProgressDetail(
        job.progress,
        getLocale(),
        getLocale() === 'fa' ? 'بازیابی وضعیت پردازش...' : 'Restoring active demo job...'
      );
      notifyPaint();
      emitUploadTourEvent('demo-busy', { phase: 'resume' });
      await pollActiveExtractionStatus(job.jobId, activeVm.runToken);
    }
  } catch {
    // ignore cached lookup failures
  }
}

export async function mount(ctx) {
  const container = ctx?.container;
  if (!container) return { unmount: () => {} };

  let destroyed = false;
  let quotaCtrl = null;

  const mountQuota = () => {
    const host = container.querySelector('#upload-quota-mount');
    if (!host) {
      if (quotaCtrl) {
        quotaCtrl.destroy();
        quotaCtrl = null;
      }
      return;
    }
    if (quotaCtrl) quotaCtrl.destroy();
    quotaCtrl = mountQuotaBar(host, { mode: 'inline', kind: 'demoParses', showSettingsLink: true });
    const snap = getState();
    quotaCtrl.update(snap.quota, snap.byok);
  };

  const paint = () => {
    if (destroyed) return;
    const snap = getState();
    activeVm.auth = Boolean(snap.session?.token && snap.session?.player && !mustChangePassword());
    activeVm.playerName = String(snap.session?.player?.name || 'Player');
    activeVm.quota = snap.quota || null;
    activeVm.byok = snap.byok || null;
    const qSnap = normalizeQuotaSnapshot(activeVm.quota, activeVm.byok);
    if (qSnap.available && !qSnap.buckets?.demoParses?.exhausted && activeVm.quotaExceeded) {
      activeVm.quotaExceeded = false;
    }
    container.innerHTML = renderUploadHtml(activeVm);
    if (activeVm.auth) mountQuota();
  };

  if (ctx?.router) lastRouter = ctx.router;
  activeMount = {
    paint,
    router: ctx?.router || null,
    isMounted: true,
  };

  const onClick = async (ev) => {
    const playerBtn = ev.target?.closest?.('[data-up-player-idx]');
    if (playerBtn) {
      activeVm.selectedPlayerIdx = Number(playerBtn.getAttribute('data-up-player-idx'));
      paint();
      return;
    }

    const actionBtn = ev.target?.closest?.('[data-up-action]');
    if (!actionBtn) return;
    const action = actionBtn.getAttribute('data-up-action');

    if (action === 'pick-file') {
      if (getDemoQuotaState().exhausted) {
        notifyDemoQuotaExhausted();
        return;
      }
      container.querySelector('#upload-file-input')?.click();
    } else if (action === 'cancel-job') {
      resetActiveWizard({ discardServer: true });
      toast(
        getLocale() === 'fa'
          ? 'پردازش فایل دمو لغو شد و سهمیه‌ای کسر نشد.'
          : 'Demo processing cancelled. No quota was used.',
        'info'
      );
    } else if (action === 'reset') {
      resetActiveWizard({ discardServer: true });
    } else if (action === 'cancel-redirect') {
      if (activeRedirectTimer) {
        clearInterval(activeRedirectTimer);
        activeRedirectTimer = null;
      }
      activeVm.redirectSec = 0;
      paint();
    } else if (action === 'confirm-finish') {
      await finalizeActiveDemoMatch(activeVm.runToken);
    } else if (action === 'connect-and-finish') {
      const ok = await connectPersonalDrive(false);
      if (ok && getDriveAccessToken()) {
        await finalizeActiveDemoMatch(activeVm.runToken);
      }
    } else if (action === 'save-suggested-goal' && activeVm.report?.suggestedGoal) {
      try {
        const res = await rpc('playerSaveGoal', { goal: { ...activeVm.report.suggestedGoal, source: 'personal' } });
        if (res?.goal) {
          setActiveGoal(res.goal);
          if (getDriveAccessToken()) {
            void saveDriveGoals(getState().goals?.items || []).catch(() => {});
          }
        }
        if (isVerifiedFirebaseSession() && res?.goal) {
          void window.CS2Firebase?.saveActiveUserGoal?.(res.goal).catch(() => {});
        }
        toast(t('demoWizard.goalSetToast', {}, 'Suggested goal saved.'), 'ok');
      } catch (err) {
        toast(err?.message || 'Failed to save goal', 'danger');
      }
    } else if (action === 'ask-coach-report' && activeVm.report) {
      const prompt =
        getLocale() === 'fa'
          ? `دربارهٔ بازی ${activeVm.report.mapName} (${activeVm.report.score1}:${activeVm.report.score2}) با ADR ${activeVm.report.kpis?.adr} و K/D ${activeVm.report.kpis?.kd} یک تحلیل تاکتیکی کوتاه بده.`
          : `Give me a focused tactical review of my ${activeVm.report.mapName} match (${activeVm.report.score1}:${activeVm.report.score2}) with ${activeVm.report.kpis?.adr} ADR and ${activeVm.report.kpis?.kd} K/D.`;
      openChatWithPrompt({
        prompt,
        context: { dataSource: 'personal', scope: { mode: 'all' } },
        coachSceneContext: buildCoachSceneContext({
          source_page: 'match_detail',
          mapName: activeVm.report.mapName || null,
          locale: getLocale(),
        }),
      });
    } else if (action === 'run-ocr') {
      if (!activeOcrFile1 && !activeOcrFile2) {
        toast(t('ocr.needAtLeastOneToast', {}, 'Please select at least one screenshot.'), 'danger');
        return;
      }
      activeVm.ocrBusy = true;
      activeVm.detailsOpen = true;
      paint();
      try {
        const images = [];
        if (activeOcrFile1) images.push(await fileToDataUrl(activeOcrFile1));
        if (activeOcrFile2) images.push(await fileToDataUrl(activeOcrFile2));
        const res = await rpc('parseScoreboard', {
          images,
          imageDataUrl: images[0],
          playerName: activeVm.playerName,
        });
        const row = res?.matchedPlayer || res?.players?.[0] || null;
        if (row) {
          activeVm.manual = {
            ...activeVm.manual,
            mapName: res.mapName || activeVm.manual.mapName,
            kills: Number(row.kills) || 0,
            deaths: Number(row.deaths) || 0,
            assists: Number(row.assists) || 0,
            hs: Number(row.hs ?? row.hsPct) || 0,
            adr: Number(row.adr) || 0,
            ud: Number(row.ud) || 0,
            ef: Number(row.ef) || 0,
            mvp: Number(row.mvp) || 0,
          };
          toast(t('ocr.transferredToast', {}, 'OCR stats copied to the manual form below.'), 'ok');
        }
      } catch (err) {
        toast(err?.message || t('ocr.analyzeErr', {}, 'OCR analysis failed.'), 'danger');
      } finally {
        activeVm.ocrBusy = false;
        paint();
      }
    }
  };

  const onChange = (ev) => {
    const target = ev.target;
    if (!target) return;
    if (target.id === 'upload-file-input' && target.files?.[0]) {
      void startActiveDemoFileUpload(target.files[0]);
      target.value = '';
    } else if (target.id === 'ocr-file-1') {
      activeOcrFile1 = target.files?.[0] || null;
      activeVm.ocr1Name = activeOcrFile1?.name || '';
      activeVm.detailsOpen = true;
      paint();
    } else if (target.id === 'ocr-file-2') {
      activeOcrFile2 = target.files?.[0] || null;
      activeVm.ocr2Name = activeOcrFile2?.name || '';
      activeVm.detailsOpen = true;
      paint();
    }
  };

  const onInput = (ev) => {
    if (ev.target?.id === 'upload-url-input') {
      activeVm.urlValue = String(ev.target.value || '');
    }
  };

  const onSubmit = async (ev) => {
    const form = ev.target;
    if (form?.id === 'upload-url-form') {
      ev.preventDefault();
      const inp = form.querySelector('#upload-url-input');
      await startActiveRunFromUrl(inp?.value || '');
      return;
    }
    if (form?.id === 'upload-manual-form') {
      ev.preventDefault();
      if (!getDriveAccessToken()) {
        const ok = await connectPersonalDrive(false);
        if (!ok) return;
      }
      const fd = new FormData(form);
      const s1 = Number(fd.get('team1Score')) || 0;
      const s2 = Number(fd.get('team2Score')) || 0;
      activeVm.manualBusy = true;
      activeVm.detailsOpen = true;
      paint();
      try {
        const saved = await savePersonalMatch({
          mapName: String(fd.get('mapName') || 'Mirage'),
          mode: String(fd.get('mode') || 'premier'),
          team1Score: s1,
          team2Score: s2,
          result: s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T',
          source: activeOcrFile1 || activeOcrFile2 ? 'ocr' : 'manual',
          stats: {
            kills: Number(fd.get('kills')) || 0,
            deaths: Number(fd.get('deaths')) || 0,
            assists: Number(fd.get('assists')) || 0,
            hs: Number(fd.get('hs')) || 0,
            adr: Number(fd.get('adr')) || 0,
            ud: Number(fd.get('ud')) || 0,
            ef: Number(fd.get('ef')) || 0,
            mvp: Number(fd.get('mvp')) || 0,
          },
        });
        toast(getLocale() === 'fa' ? 'مسابقه در Google Drive ذخیره شد.' : 'Match saved to Google Drive.', 'ok');
        if (saved?.id && activeMount?.isMounted && activeMount?.router?.navigate) {
          void activeMount.router.navigate(`/matches/${encodeURIComponent(saved.id)}`);
        }
      } catch (err) {
        toast(err?.message || 'Failed to save match', 'danger');
      } finally {
        activeVm.manualBusy = false;
        paint();
      }
    }
  };

  const onDragOver = (ev) => {
    const dz = ev.target?.closest?.('#upload-dropzone');
    if (!dz) return;
    ev.preventDefault();
    if (getDemoQuotaState().exhausted) {
      dz.classList.remove('is-dragover');
      return;
    }
    dz.classList.add('is-dragover');
  };

  const onDragLeave = (ev) => {
    const dz = ev.target?.closest?.('#upload-dropzone');
    if (dz) dz.classList.remove('is-dragover');
  };

  const onDrop = (ev) => {
    const dz = ev.target?.closest?.('#upload-dropzone');
    if (!dz) return;
    ev.preventDefault();
    dz.classList.remove('is-dragover');
    if (getDemoQuotaState().exhausted) {
      notifyDemoQuotaExhausted();
      return;
    }
    const file = ev.dataTransfer?.files?.[0];
    if (file) void startActiveDemoFileUpload(file);
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  container.addEventListener('input', onInput);
  container.addEventListener('submit', onSubmit);
  container.addEventListener('dragover', onDragOver);
  container.addEventListener('dragleave', onDragLeave);
  container.addEventListener('drop', onDrop);

  const unsubStore = subscribe(() => {
    if (destroyed) return;
    paint();
  }, ['quota', 'byok', 'session']);

  paint();
  if (!getState().ui?.authReady) {
    await restoreSession().catch(() => false);
  }
  if (!destroyed && isAuthenticated() && !mustChangePassword()) {
    void refreshQuotaAndByok().catch(() => false);
    void syncPersonalDriveHint({ autoRefresh: false }).catch(() => false);
    if (!activeVm.busy && !activeVm.awaitingConfirm && !activeVm.completed && !activeVm.jobId) {
      void tryResumeStoredOrCachedJob();
    } else if (activeVm.busy && activeVm.jobId && !activePollTimer) {
      // Ensure polling resumes if it somehow stopped between navigations
      activePollTimer = setTimeout(() => void pollActiveExtractionStatus(activeVm.jobId, activeVm.runToken), 300);
    }
  }
  paint();

  return {
    unmount: () => {
      destroyed = true;
      unsubStore();
      if (activeRedirectTimer) {
        clearInterval(activeRedirectTimer);
        activeRedirectTimer = null;
        activeVm.redirectSec = 0;
      }
      if (activeMount?.paint === paint) {
        activeMount = null;
      }
      container.removeEventListener('click', onClick);
      container.removeEventListener('change', onChange);
      container.removeEventListener('input', onInput);
      container.removeEventListener('submit', onSubmit);
      container.removeEventListener('dragover', onDragOver);
      container.removeEventListener('dragleave', onDragLeave);
      container.removeEventListener('drop', onDrop);
      if (quotaCtrl) {
        quotaCtrl.destroy();
        quotaCtrl = null;
      }
    },
  };
}
