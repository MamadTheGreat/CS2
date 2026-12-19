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
  isAuthenticated,
  isVerifiedFirebaseSession,
  mustChangePassword,
  restoreSession,
} from '../core/auth.js';
import {
  connectPersonalDrive,
  getDriveAccessToken,
  savePersonalMatch,
  syncPersonalDriveHint,
  uploadDemoJobFilesToPersonalDrive,
} from '../core/drive.js';
import { getState, setActiveGoal, setQuota } from '../core/state.js';
import { esc, fmtDigits, fmtNum, fmtPct, getLocale, t, toast } from '../core/ui.js';
import { mountQuotaBar } from '../components/quota-bar.js';
import { openChatWithPrompt } from '../components/chat-widget.js';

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

export function matchPreviewPlayer(players = [], { steamId64 = '', displayName = '' } = {}) {
  const list = Array.isArray(players) ? players : [];
  if (!list.length) return { index: -1, confidence: 'none', reason: '' };

  const cleanSid = String(steamId64 || '').replace(/^steam:/, '').trim();
  if (cleanSid && /^7656119[0-9]{10}$/.test(cleanSid)) {
    const idx = list.findIndex(
      (p) => String(p?.steamId || p?.steamid || p?.player_id || '').replace(/^steam:/, '').trim() === cleanSid
    );
    if (idx >= 0) return { index: idx, confidence: 'high', reason: 'steamid64' };
  }

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
  const needle = norm(displayName);
  if (needle && needle.length >= 2) {
    const exact = list.findIndex((p) => norm(p?.name || p?.playerName) === needle);
    if (exact >= 0) return { index: exact, confidence: 'medium', reason: 'name' };
  }

  return { index: -1, confidence: 'none', reason: '' };
}

export function buildMatchPayloadFromPreview(preview, selectedPlayer, { steamId64 = '' } = {}) {
  const pv = preview && typeof preview === 'object' ? preview : {};
  const sp = selectedPlayer && typeof selectedPlayer === 'object' ? selectedPlayer : {};
  const teams = Array.isArray(pv.teams) ? pv.teams : [];
  const t1Score = Number(pv.team1Score ?? pv.score1 ?? teams[0]?.score ?? 0) || 0;
  const t2Score = Number(pv.team2Score ?? pv.score2 ?? teams[1]?.score ?? 0) || 0;
  const myTeamSide = Number(sp.teamSide ?? sp.teamNum ?? 1) === 2 ? 2 : 1;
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
    steamPlayerName: String(sp.name || sp.playerName || '').slice(0, 64),
    steamId: String(sp.steamId || sp.steamid || steamId64 || '').replace(/^steam:/, '').slice(0, 40),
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
            <a class="btn btn--outline" href="/sample">${esc(isFa ? 'نمونهٔ زنده' : 'Live Sample')}</a>
          </div>
        </section>
      </div>`;
  }

  const playerName = String(vm.playerName || 'Player');
  const errorHtml = vm.errorMsg
    ? `<div class="upload-alert" role="alert">
        <div class="upload-alert__body">
          <strong>${esc(vm.quotaExceeded ? (isFa ? 'سهمیهٔ روزانهٔ پردازش دمو تکمیل شده است' : 'Daily demo parse quota reached') : (isFa ? 'خطا در پردازش دمو' : 'Demo upload error'))}</strong>
          <span class="text-sm text-secondary">${esc(vm.errorMsg)}</span>
        </div>
        <div class="cluster">
          ${vm.quotaExceeded ? `<a class="btn btn--outline btn--sm" href="/settings" data-nav-link>${esc(t('quota.exceededOpenSettings', {}, 'Quota & Settings'))}</a>` : ''}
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
          <span class="num text-xs text-muted dir-ltr">${esc(fmtPct(vm.progressPct || 0, 0))}</span>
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
                return `<button type="button" class="upload-player-btn${selected ? ' is-selected' : ''}" data-up-player-idx="${idx}" aria-pressed="${selected ? 'true' : 'false'}">
                  <span class="upload-player-btn__name dir-ltr">${esc(p.name || p.playerName || `Player ${idx + 1}`)}</span>
                  <span class="upload-player-btn__kda dir-ltr">${esc(kda)}</span>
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
    !vm.completed && !vm.awaitingConfirm
      ? `<section class="upload-drop" id="upload-dropzone">
          <img class="upload-drop__art" src="/assets/seo/upload-dropzone-art.webp" alt="${esc(isFa ? 'آپلود فایل دمو' : 'Upload CS2 .dem or .dem.bz2 replay')}" width="112" height="112" loading="lazy" decoding="async">
          <div class="stack stack--sm" style="align-items:center">
            <h2 class="upload-drop__title">${esc(t('demoWizard.dropTitle', {}, 'Drop your .dem or .dem.bz2 file here'))}</h2>
            <p class="upload-drop__desc">${esc(t('demoWizard.dropSub', { name: playerName }, `Auto-matches ${playerName} and archives 3 JSON files to Google Drive / CS2 Data`))}</p>
          </div>
          <input type="file" id="upload-file-input" accept=".dem,.bz2" hidden>
          <button type="button" class="btn btn--primary btn--lg" data-up-action="pick-file"${vm.busy ? ' disabled' : ''}>${esc(t('demoWizard.pickBtn', {}, 'Choose Demo File'))}</button>
          <form class="upload-url-row" id="upload-url-form" novalidate>
            <input type="url" class="input dir-ltr" id="upload-url-input" placeholder="${esc(t('demoWizard.urlPlaceholder', {}, 'Steam replay URL (replay*.valve.net / .dem.bz2)'))}" value="${esc(vm.urlValue || '')}" autocomplete="off"${vm.busy ? ' disabled' : ''}>
            <button type="submit" class="btn btn--outline"${vm.busy ? ' disabled' : ''}>${esc(t('demoWizard.urlBtn', {}, 'Run URL'))}</button>
          </form>
        </section>`
      : '';

  const m = vm.manual || {};
  const mapOptions = ACTIVE_DUTY_MAPS.map(
    (name) => `<option value="${esc(name)}"${(m.mapName || 'Mirage') === name ? ' selected' : ''}>${esc(name)}</option>`
  ).join('');

  const detailsHtml = `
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
    </details>`;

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
      ${vm.completed ? renderReportHtml(vm.report, vm.savedMatchId, vm.redirectSec) : ''}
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

export async function mount(ctx) {
  const container = ctx?.container;
  if (!container) return { unmount: () => {} };

  let destroyed = false;
  let quotaCtrl = null;
  let pollTimer = null;
  let redirectTimer = null;
  let ocrFile1 = null;
  let ocrFile2 = null;

  const vm = {
    auth: false,
    playerName: '',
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
  };

  const clearTimers = () => {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    if (redirectTimer) {
      clearInterval(redirectTimer);
      redirectTimer = null;
    }
  };

  const setStep = (id, status) => {
    const step = vm.steps.find((s) => s.id === id);
    if (step) step.status = status;
  };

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
    vm.auth = Boolean(snap.session?.token && snap.session?.player && !mustChangePassword());
    vm.playerName = String(snap.session?.player?.name || 'Player');
    container.innerHTML = renderUploadHtml(vm);
    if (vm.auth) mountQuota();
  };

  const startAutoRedirect = (matchId) => {
    if (!matchId || !ctx?.router?.navigate) return;
    vm.redirectSec = 6;
    if (redirectTimer) clearInterval(redirectTimer);
    redirectTimer = setInterval(() => {
      if (destroyed) {
        clearTimers();
        return;
      }
      vm.redirectSec -= 1;
      if (vm.redirectSec <= 0) {
        clearInterval(redirectTimer);
        redirectTimer = null;
        void ctx.router.navigate(`/matches/${encodeURIComponent(matchId)}`);
        return;
      }
      paint();
    }, 1000);
  };

  const resetWizard = () => {
    clearTimers();
    vm.steps = createInitialSteps();
    vm.busy = false;
    vm.errorMsg = '';
    vm.quotaExceeded = false;
    vm.progressPct = 0;
    vm.progressDetail = '';
    vm.jobId = '';
    vm.preview = null;
    vm.selectedPlayerIdx = -1;
    vm.matchConfidence = 'none';
    vm.awaitingConfirm = false;
    vm.needsDrive = false;
    vm.completed = false;
    vm.report = null;
    vm.savedMatchId = '';
    vm.redirectSec = 0;
    paint();
  };

  const handleFailure = (err, stepId = 2) => {
    clearTimers();
    vm.busy = false;
    setStep(stepId, 'error');
    if (isQuotaExceededError(err)) {
      vm.quotaExceeded = true;
      if (err.quota) setQuota(err.quota);
    }
    vm.errorMsg = err?.message || 'Demo processing failed.';
    vm.progressDetail = vm.errorMsg;
    toast(vm.errorMsg, 'danger');
    paint();
  };

  const finalizeDemoMatch = async () => {
    const players = Array.isArray(vm.preview?.players) ? vm.preview.players : [];
    const selected = players[vm.selectedPlayerIdx];
    if (!selected || !vm.jobId) return;

    const hasDrive = Boolean(getDriveAccessToken());
    if (!hasDrive) {
      vm.awaitingConfirm = true;
      vm.needsDrive = true;
      setStep(3, 'paused');
      paint();
      return;
    }

    vm.awaitingConfirm = false;
    vm.needsDrive = false;
    vm.busy = true;
    vm.errorMsg = '';

    try {
      setStep(3, 'active');
      vm.progressPct = 58;
      vm.progressDetail = t('demoWizard.stageSavingDrive', {}, 'Archiving to Google Drive / CS2 Data...');
      paint();

      const profile = window.CS2Firebase?.getState?.()?.profile || {};
      const matchPayload = buildMatchPayloadFromPreview(vm.preview, selected, {
        steamId64: profile.steamId64 || '',
      });

      const archive = await uploadDemoJobFilesToPersonalDrive({
        jobId: vm.jobId,
        folderName: `${matchPayload.mapName} ${matchPayload.team1Score}-${matchPayload.team2Score}`,
        onProgress: (p) => {
          if (destroyed) return;
          vm.progressPct = Math.max(58, Math.min(78, 58 + Math.round((Number(p?.pct) || 0) * 0.2)));
          if (p?.detail) vm.progressDetail = p.detail;
          paint();
        },
      });

      const saved = await savePersonalMatch({
        ...matchPayload,
        demoArchive: archive,
      });
      vm.savedMatchId = String(saved?.id || '');
      setStep(3, 'done');

      setStep(4, 'active');
      vm.progressPct = 82;
      vm.progressDetail = t('demoWizard.stageEvaluatingGoal', {}, 'Evaluating Next-Match Goal...');
      paint();

      let goalEvaluation = null;
      try {
        const gRes = await rpc('playerEvaluateGoal', {
          demoJobId: vm.jobId,
          matchId: vm.savedMatchId,
          match: { ...matchPayload, id: vm.savedMatchId, demoArchive: archive },
        });
        if (gRes?.evaluated && gRes.evaluation) {
          goalEvaluation = gRes.evaluation;
        }
        if (gRes?.goal) setActiveGoal(gRes.goal);
        setStep(4, gRes?.evaluated ? 'done' : 'skipped');
      } catch {
        setStep(4, 'skipped');
      }

      setStep(5, 'active');
      vm.progressPct = 92;
      vm.progressDetail = t('demoWizard.stageBuildingReport', {}, 'Building instant coach report...');
      paint();

      const repRes = await post('/api/demo/instant-report', {
        jobId: vm.jobId,
        match: { ...matchPayload, id: vm.savedMatchId, demoArchive: archive },
        playerCalibration: getPlayerCalibrationPayload() || undefined,
        steamId: matchPayload.steamId,
        steamPlayerName: matchPayload.steamPlayerName,
        goalEvaluation,
        locale: getLocale(),
      });

      vm.report = repRes?.report || null;
      vm.completed = true;
      vm.busy = false;
      vm.progressPct = 100;
      vm.progressDetail = t('demoWizard.stageDoneToast', {}, 'Demo archived and instant report ready.');
      setStep(5, 'done');
      toast(vm.progressDetail, 'ok');
      startAutoRedirect(vm.savedMatchId);
      paint();
    } catch (err) {
      if (err?.code === 'DRIVE_AUTH_REQUIRED') {
        vm.busy = false;
        vm.awaitingConfirm = true;
        vm.needsDrive = true;
        setStep(3, 'paused');
        toast(t('demoWizard.driveRetryRequiredNote', {}, 'Connect Google Drive to save your demo.'), 'warn');
        paint();
        return;
      }
      handleFailure(err, 3);
    }
  };

  const pollExtractionStatus = async (jobId) => {
    if (destroyed || !jobId) return;
    try {
      const st = await get(`/api/demo/status/${encodeURIComponent(jobId)}`);
      if (destroyed) return;

      const pct = Math.max(30, Math.min(55, 30 + Math.round((Number(st?.progress?.overallPct) || 0) * 0.25)));
      vm.progressPct = pct;
      vm.progressDetail = String(st?.progress?.detail || (getLocale() === 'fa' ? 'در حال استخراج راندها...' : 'Extracting rounds & zones...'));

      if (st?.status === 'ready') {
        vm.preview = st.preview || {};
        setStep(2, 'done');
        const profile = window.CS2Firebase?.getState?.()?.profile || {};
        const match = matchPreviewPlayer(vm.preview.players || [], {
          steamId64: profile.steamId64 || '',
          displayName: vm.playerName,
        });
        vm.selectedPlayerIdx = match.index;
        vm.matchConfidence = match.confidence;
        vm.needsDrive = !getDriveAccessToken();

        if (match.confidence === 'high' && !vm.needsDrive) {
          await finalizeDemoMatch();
        } else {
          vm.busy = false;
          vm.awaitingConfirm = true;
          setStep(3, vm.needsDrive ? 'paused' : 'pending');
          paint();
        }
        return;
      }

      if (st?.status === 'error') {
        handleFailure(new Error(st.error || 'Demo extraction failed.'), 2);
        return;
      }

      paint();
      pollTimer = setTimeout(() => void pollExtractionStatus(jobId), 1500);
    } catch (err) {
      handleFailure(err, 2);
    }
  };

  const uploadDemoFile = async (file) => {
    if (!file || vm.busy) return;
    if (!isValidDemoFileName(file.name)) {
      toast(getLocale() === 'fa' ? 'فقط فایل‌های .dem یا .dem.bz2 مجاز هستند.' : 'Only .dem or .dem.bz2 replay files are supported.', 'danger');
      return;
    }

    resetWizard();
    vm.busy = true;
    setStep(1, 'active');
    vm.progressPct = 4;
    vm.progressDetail = getLocale() === 'fa' ? 'شروع آپلود تکه‌به‌تکه...' : 'Initializing chunked upload...';
    paint();

    try {
      const totalChunks = Math.max(1, Math.ceil(file.size / DEFAULT_CHUNK_BYTES));
      const initRes = await post('/api/demo/upload-init', {
        fileName: file.name,
        fileSize: file.size,
        totalChunks,
      });
      const jobId = initRes?.jobId;
      const chunkBytes = Number(initRes?.chunkBytes) || DEFAULT_CHUNK_BYTES;
      const serverChunks = Number(initRes?.totalChunks) || totalChunks;
      if (!jobId) throw new Error('Failed to initialize demo upload.');
      vm.jobId = jobId;

      for (let i = 0; i < serverChunks; i++) {
        if (destroyed) return;
        const start = i * chunkBytes;
        const end = Math.min(file.size, start + chunkBytes);
        const chunk = file.slice(start, end);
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
            'X-Chunk-Index': String(i),
          },
          body: chunk,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          const err = new Error(data?.error || `Chunk upload failed (${res.status})`);
          err.httpStatus = res.status;
          err.code = data?.code || '';
          throw err;
        }
        vm.progressPct = Math.round(((i + 1) / serverChunks) * 28);
        vm.progressDetail =
          getLocale() === 'fa'
            ? `در حال آپلود بخش ${fmtDigits(i + 1)} از ${fmtDigits(serverChunks)}...`
            : `Uploading chunk ${i + 1} of ${serverChunks}...`;
        paint();
      }

      setStep(1, 'done');
      setStep(2, 'active');
      vm.progressPct = 30;
      vm.progressDetail = getLocale() === 'fa' ? 'بررسی هدر دمو و شروع استخراج...' : 'Validating header & starting extraction...';
      paint();

      const extractRes = await post('/api/demo/extract', { jobId });
      if (extractRes?.quota) setQuota(extractRes.quota);
      if (extractRes?.status === 'ready') {
        await pollExtractionStatus(jobId);
      } else {
        pollTimer = setTimeout(() => void pollExtractionStatus(jobId), 1200);
      }
    } catch (err) {
      handleFailure(err, vm.steps[0].status === 'done' ? 2 : 1);
    }
  };

  const runFromUrl = async (rawUrl) => {
    const cleanUrl = String(rawUrl || '').trim();
    if (!cleanUrl || vm.busy) return;
    resetWizard();
    vm.urlValue = cleanUrl;
    vm.busy = true;
    setStep(1, 'active');
    vm.progressPct = 10;
    vm.progressDetail = getLocale() === 'fa' ? 'دریافت دمو از لینک مجاز...' : 'Downloading replay from allowed URL...';
    paint();

    try {
      const res = await post('/api/demo/from-url', { url: cleanUrl });
      if (res?.quota) setQuota(res.quota);
      if (!res?.jobId) throw new Error('Failed to start URL demo job.');
      vm.jobId = res.jobId;
      setStep(1, 'done');
      setStep(2, 'active');
      vm.progressPct = 32;
      paint();
      pollTimer = setTimeout(() => void pollExtractionStatus(res.jobId), 1400);
    } catch (err) {
      handleFailure(err, 1);
    }
  };

  const onClick = async (ev) => {
    const playerBtn = ev.target?.closest?.('[data-up-player-idx]');
    if (playerBtn) {
      vm.selectedPlayerIdx = Number(playerBtn.getAttribute('data-up-player-idx'));
      paint();
      return;
    }

    const actionBtn = ev.target?.closest?.('[data-up-action]');
    if (!actionBtn) return;
    const action = actionBtn.getAttribute('data-up-action');

    if (action === 'pick-file') {
      container.querySelector('#upload-file-input')?.click();
    } else if (action === 'reset') {
      resetWizard();
    } else if (action === 'cancel-redirect') {
      if (redirectTimer) {
        clearInterval(redirectTimer);
        redirectTimer = null;
      }
      vm.redirectSec = 0;
      paint();
    } else if (action === 'confirm-finish') {
      await finalizeDemoMatch();
    } else if (action === 'connect-and-finish') {
      const ok = await connectPersonalDrive(false);
      if (ok && getDriveAccessToken()) {
        await finalizeDemoMatch();
      }
    } else if (action === 'save-suggested-goal' && vm.report?.suggestedGoal) {
      try {
        const res = await rpc('playerSaveGoal', { goal: { ...vm.report.suggestedGoal, source: 'personal' } });
        if (res?.goal) setActiveGoal(res.goal);
        if (isVerifiedFirebaseSession() && res?.goal) {
          void window.CS2Firebase?.saveActiveUserGoal?.(res.goal).catch(() => {});
        }
        toast(t('demoWizard.goalSetToast', {}, 'Suggested goal saved.'), 'ok');
      } catch (err) {
        toast(err?.message || 'Failed to save goal', 'danger');
      }
    } else if (action === 'ask-coach-report' && vm.report) {
      const prompt =
        getLocale() === 'fa'
          ? `دربارهٔ بازی ${vm.report.mapName} (${vm.report.score1}:${vm.report.score2}) با ADR ${vm.report.kpis?.adr} و K/D ${vm.report.kpis?.kd} یک تحلیل تاکتیکی کوتاه بده.`
          : `Give me a focused tactical review of my ${vm.report.mapName} match (${vm.report.score1}:${vm.report.score2}) with ${vm.report.kpis?.adr} ADR and ${vm.report.kpis?.kd} K/D.`;
      openChatWithPrompt(prompt);
    } else if (action === 'run-ocr') {
      if (!ocrFile1 && !ocrFile2) {
        toast(t('ocr.needAtLeastOneToast', {}, 'Please select at least one screenshot.'), 'danger');
        return;
      }
      vm.ocrBusy = true;
      vm.detailsOpen = true;
      paint();
      try {
        const images = [];
        if (ocrFile1) images.push(await fileToDataUrl(ocrFile1));
        if (ocrFile2) images.push(await fileToDataUrl(ocrFile2));
        const res = await rpc('parseScoreboard', {
          images,
          imageDataUrl: images[0],
          playerName: vm.playerName,
        });
        const row = res?.matchedPlayer || res?.players?.[0] || null;
        if (row) {
          vm.manual = {
            ...vm.manual,
            mapName: res.mapName || vm.manual.mapName,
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
        vm.ocrBusy = false;
        paint();
      }
    }
  };

  const onChange = (ev) => {
    const target = ev.target;
    if (!target) return;
    if (target.id === 'upload-file-input' && target.files?.[0]) {
      void uploadDemoFile(target.files[0]);
      target.value = '';
    } else if (target.id === 'ocr-file-1') {
      ocrFile1 = target.files?.[0] || null;
      vm.ocr1Name = ocrFile1?.name || '';
      vm.detailsOpen = true;
      paint();
    } else if (target.id === 'ocr-file-2') {
      ocrFile2 = target.files?.[0] || null;
      vm.ocr2Name = ocrFile2?.name || '';
      vm.detailsOpen = true;
      paint();
    }
  };

  const onSubmit = async (ev) => {
    const form = ev.target;
    if (form?.id === 'upload-url-form') {
      ev.preventDefault();
      const inp = form.querySelector('#upload-url-input');
      await runFromUrl(inp?.value || '');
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
      vm.manualBusy = true;
      vm.detailsOpen = true;
      paint();
      try {
        const saved = await savePersonalMatch({
          mapName: String(fd.get('mapName') || 'Mirage'),
          mode: String(fd.get('mode') || 'premier'),
          team1Score: s1,
          team2Score: s2,
          result: s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T',
          source: ocrFile1 || ocrFile2 ? 'ocr' : 'manual',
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
        if (saved?.id && ctx?.router?.navigate) {
          void ctx.router.navigate(`/matches/${encodeURIComponent(saved.id)}`);
        }
      } catch (err) {
        toast(err?.message || 'Failed to save match', 'danger');
      } finally {
        vm.manualBusy = false;
        paint();
      }
    }
  };

  const onDragOver = (ev) => {
    const dz = ev.target?.closest?.('#upload-dropzone');
    if (!dz) return;
    ev.preventDefault();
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
    const file = ev.dataTransfer?.files?.[0];
    if (file) void uploadDemoFile(file);
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  container.addEventListener('submit', onSubmit);
  container.addEventListener('dragover', onDragOver);
  container.addEventListener('dragleave', onDragLeave);
  container.addEventListener('drop', onDrop);

  paint();
  if (!getState().ui?.authReady) {
    await restoreSession().catch(() => false);
  }
  if (!destroyed && isAuthenticated() && !mustChangePassword()) {
    void syncPersonalDriveHint({ autoRefresh: true }).catch(() => false);
  }
  paint();

  return {
    unmount: () => {
      destroyed = true;
      clearTimers();
      container.removeEventListener('click', onClick);
      container.removeEventListener('change', onChange);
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
