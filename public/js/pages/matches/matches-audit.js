/* MatchMind CS2 — Match Event Audit Tab Module (/public/js/pages/matches/matches-audit.js)
 * Builds live 2-state (ok / bad) audit items scoped to the focus player and their team,
 * persists draft progress locally per match, validates completeness (every item checked and
 * every 'bad' item explained), and submits JSON to Admin's Google Drive for +1 permanent
 * bonus demo upload quota credit.
 */
import { esc, fmtDigits, getLocale, t } from '../../core/ui.js';
import {
  formatUtilityModelCReasonTag,
  formatUtilityModelCTier,
  getMistakeContextualCopy,
} from './matches-data.js';

const DRAFT_PREFIX = 'cs2_match_audit_draft_v1:';

function formatClockSec(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function resolveAuditMatchKey(match, overviewDoc = null) {
  const raw =
    match?.demoHash ||
    overviewDoc?.match?.demo_hash ||
    overviewDoc?.source?.sha256 ||
    match?.externalMatchKey ||
    match?.id ||
    '';
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_:.-]/g, '')
    .slice(0, 128);
  return cleaned.length >= 3 ? cleaned : `match_${String(match?.mapName || 'cs2').replace(/[^a-z0-9_]/gi, '').toLowerCase() || 'map'}`;
}

export function loadAuditDraft(matchKey) {
  if (!matchKey || typeof localStorage === 'undefined') {
    return { reviews: {}, missed: [] };
  }
  try {
    const raw = localStorage.getItem(`${DRAFT_PREFIX}${matchKey}`);
    if (!raw) return { reviews: {}, missed: [] };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { reviews: {}, missed: [] };
    return {
      reviews: parsed.reviews && typeof parsed.reviews === 'object' && !Array.isArray(parsed.reviews)
        ? parsed.reviews
        : {},
      missed: Array.isArray(parsed.missed) ? parsed.missed.slice(0, 50) : [],
    };
  } catch {
    return { reviews: {}, missed: [] };
  }
}

export function saveAuditDraft(matchKey, draft) {
  if (!matchKey || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      `${DRAFT_PREFIX}${matchKey}`,
      JSON.stringify({
        reviews: draft?.reviews && typeof draft.reviews === 'object' ? draft.reviews : {},
        missed: Array.isArray(draft?.missed) ? draft.missed.slice(0, 50) : [],
      })
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function getReviewEntry(draft, id) {
  const r = draft?.reviews?.[id];
  if (!r || typeof r !== 'object') return { status: '', note: '' };
  const s = String(r.status || '').toLowerCase();
  return {
    status: s === 'ok' || s === 'bad' ? s : '',
    note: String(r.note || ''),
  };
}

function buildPlayerLookup(overviewDoc, deepDoc, focusPlayer) {
  const players = Array.isArray(overviewDoc?.players) && overviewDoc.players.length
    ? overviewDoc.players
    : Array.isArray(deepDoc?.players)
      ? deepDoc.players
      : [];
  const byId = new Map();
  let focusPid = String(focusPlayer?.player_id || '').trim();
  let focusSteam = String(focusPlayer?.steamid || '').replace(/^steam:/, '').trim();
  let focusTeam = String(focusPlayer?.team_id || '').trim();
  let focusName = String(focusPlayer?.name || focusPlayer?.display_name || '').trim();

  for (const p of players) {
    const pid = String(p?.player_id || (p?.steamid ? `steam:${p.steamid}` : '')).trim();
    const sid = String(p?.steamid || pid.replace(/^steam:/, '')).trim();
    const info = {
      player_id: pid,
      steamid: sid,
      name: String(p?.name || p?.display_name || pid || 'Player').trim(),
      team_id: String(p?.team_id || '').trim(),
    };
    if (pid) byId.set(pid, info);
    if (sid) byId.set(sid, info);
    if (!focusPid && focusSteam && sid === focusSteam) {
      focusPid = pid;
      focusTeam = focusTeam || info.team_id;
      focusName = focusName || info.name;
    } else if (focusPid && pid === focusPid) {
      focusTeam = focusTeam || info.team_id;
      focusSteam = focusSteam || info.steamid;
      focusName = focusName || info.name;
    }
  }

  return { byId, focusPid, focusSteam, focusTeam, focusName };
}

function formatUtilTypeLabel(rawType, isFa) {
  const k = String(rawType || '').toLowerCase();
  if (k.includes('smoke')) return isFa ? 'اسموک' : 'Smoke';
  if (k.includes('flash')) return isFa ? 'فلش' : 'Flash';
  if (k.includes('molotov') || k.includes('inc')) return isFa ? 'مولوتف' : 'Molotov';
  if (k.includes('he')) return 'HE';
  if (k.includes('decoy')) return isFa ? 'دکوی' : 'Decoy';
  return rawType || (isFa ? 'یوتیلیتی' : 'Utility');
}

function formatCriticalKindLabel(kind, isFa) {
  const k = String(kind || '').toLowerCase();
  if (k === 'tactical_denial') return isFa ? 'مهار تاکتیکی' : 'Tactical Denial';
  if (k === 'utility_fail') return isFa ? 'یوتیلیتی ناموفق' : 'Low-Impact Utility';
  if (k === 'untraded_death') return isFa ? 'مرگ بدون ترید' : 'Untraded Death';
  if (k === 'clutch') return isFa ? 'کلاچ' : 'Clutch';
  if (k === 'swing') return isFa ? 'چرخش امتیاز راند' : 'Win-Prob Swing';
  if (k === 'mistake') return isFa ? 'خطای تاکتیکی' : 'Tactical Mistake';
  return k || (isFa ? 'لحظهٔ حساس' : 'Critical Moment');
}

export function buildMatchAuditItems({
  overviewDoc = null,
  deepDoc = null,
  mistakesResult = null,
  focusPlayer = null,
  locale = 'fa',
} = {}) {
  const isFa = locale === 'fa';
  const rounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
  if (!rounds.length && !Array.isArray(mistakesResult?.mistakes)) return [];

  const tickRate = Number(overviewDoc?.match?.tick_rate || deepDoc?.match?.tick_rate || 64) || 64;
  const lookup = buildPlayerLookup(overviewDoc, deepDoc, focusPlayer);
  const hasFocus = Boolean(lookup.focusPid || lookup.focusTeam);

  const isPlayerSelf = (pid) => {
    const p = String(pid || '').trim();
    if (!p) return false;
    if (lookup.focusPid && p === lookup.focusPid) return true;
    const sid = p.replace(/^steam:/, '');
    return Boolean(lookup.focusSteam && sid === lookup.focusSteam);
  };
  const isPlayerTeam = (pid) => {
    if (!hasFocus) return true;
    if (isPlayerSelf(pid)) return true;
    if (!lookup.focusTeam) return false;
    const info = lookup.byId.get(String(pid || '').trim()) || lookup.byId.get(String(pid || '').replace(/^steam:/, '').trim());
    return Boolean(info && info.team_id && info.team_id === lookup.focusTeam);
  };
  const actorDisplay = (pid) => {
    if (isPlayerSelf(pid)) return isFa ? `خودت (${lookup.focusName || 'Player'})` : `You (${lookup.focusName || 'Player'})`;
    const info = lookup.byId.get(String(pid || '').trim()) || lookup.byId.get(String(pid || '').replace(/^steam:/, '').trim());
    return info?.name || (isFa ? 'هم‌تیمی' : 'Teammate');
  };

  const items = [];
  let cIdx = 0;
  let mIdx = 0;
  let uIdx = 0;

  // 1) Critical moments (scoped to focus player or team)
  for (const r of rounds) {
    const rNum = Number(r?.round_number || 0);
    const liveStart = Number(r?.boundaries?.live_start_tick ?? r?.boundaries?.start_tick ?? 0);
    const cmList = Array.isArray(r?.critical_moments) ? r.critical_moments : [];
    for (const cm of cmList) {
      const pid = String(cm?.player_id || cm?.actor_id || cm?.evidence_refs?.player_id || '').trim();
      const scopeOk = !pid || isPlayerTeam(pid);
      if (!scopeOk) continue;
      cIdx += 1;
      const tick = Number(cm?.tick);
      const sec = Number.isFinite(Number(cm?.sec))
        ? Number(cm.sec)
        : (Number.isFinite(tick) && tick >= liveStart && tickRate > 0 ? (tick - liveStart) / tickRate : 0);
      const isSelf = isPlayerSelf(pid);
      const kind = String(cm?.kind || 'mistake').toLowerCase();
      const callout = String(cm?.callout || cm?.area_callout || '').trim();
      const rawTags = Array.isArray(cm?.evidence_refs?.reason_tags) ? cm.evidence_refs.reason_tags : [];
      const tagLabels = rawTags.slice(0, 3).map((tag) => formatUtilityModelCReasonTag(tag, locale)).filter(Boolean);
      const facts = [];
      if (callout) facts.push(`${isFa ? 'ناحیه' : 'Zone'}: ${callout}`);
      if (cm?.side) facts.push(`${isFa ? 'ساید' : 'Side'}: ${cm.side}`);
      if (cm?.evidence_refs?.utility_type) facts.push(`${isFa ? 'نوع' : 'Type'}: ${formatUtilTypeLabel(cm.evidence_refs.utility_type, isFa)}`);
      if (cm?.evidence_refs?.utility_score != null) facts.push(`Model C: ${Math.round(Number(cm.evidence_refs.utility_score))}/100`);
      if (cm?.summary_params?.situation) facts.push(`${isFa ? 'وضعیت' : 'Situation'}: ${cm.summary_params.situation}`);
      if (cm?.summary_params?.outcome) facts.push(`${isFa ? 'نتیجه' : 'Outcome'}: ${cm.summary_params.outcome}`);
      if (cm?.summary_params?.delta_pct != null) facts.push(`ΔWin: ${cm.summary_params.delta_pct > 0 ? '+' : ''}${cm.summary_params.delta_pct}%`);
      if (tagLabels.length) facts.push(tagLabels.join(isFa ? '، ' : ', '));

      const polarity = kind === 'tactical_denial'
        ? 'positive'
        : kind === 'clutch'
          ? (String(cm?.summary_params?.outcome || '').toLowerCase() === 'lost' ? 'negative' : 'positive')
          : kind === 'swing'
            ? (Number(cm?.summary_params?.delta_pct ?? 0) >= 0 ? 'positive' : 'negative')
            : 'negative';

      items.push({
        id: `C${cIdx}`,
        section: 'critical',
        sectionLabel: isFa ? 'لحظهٔ حساس' : 'Critical Moment',
        round: rNum,
        clock: formatClockSec(sec),
        code: kind,
        actor: pid ? actorDisplay(pid) : (isFa ? 'تیم' : 'Team'),
        isSelf,
        polarity,
        title: String(cm?.label || formatCriticalKindLabel(kind, isFa)).trim(),
        subtitle: `${formatCriticalKindLabel(kind, isFa)}${callout ? ` · ${callout}` : ''}`,
        facts,
      });
    }
  }

  // 2) Focus player mistakes
  const mList = Array.isArray(mistakesResult?.mistakes) ? mistakesResult.mistakes : [];
  for (const m of mList) {
    mIdx += 1;
    const ctxCopy = getMistakeContextualCopy(m, locale);
    const rNum = m?.round_number != null ? Number(m.round_number) : 0;
    const rObj = rNum > 0 ? rounds.find((x) => Number(x.round_number) === rNum) : null;
    const liveStart = Number(rObj?.boundaries?.live_start_tick ?? rObj?.boundaries?.start_tick ?? 0);
    const tick = Number(m?.tick);
    const sec = Number.isFinite(tick) && tick >= liveStart && tickRate > 0 ? (tick - liveStart) / tickRate : 0;
    const tags = Array.isArray(m?.round_context?.context_tags) ? m.round_context.context_tags : [];
    const facts = [];
    if (m?.area_callout) facts.push(`${isFa ? 'ناحیه' : 'Zone'}: ${m.area_callout}`);
    if (m?.severity) facts.push(`${isFa ? 'شدت' : 'Severity'}: ${m.severity}`);
    if (m?.detail) facts.push(String(m.detail).slice(0, 160));
    if (tags.length) facts.push(`${isFa ? 'برچسب‌ها' : 'Tags'}: ${tags.slice(0, 4).join(', ')}`);

    items.push({
      id: `M${mIdx}`,
      section: 'mistake',
      sectionLabel: isFa ? 'اشتباه راندی' : 'Mistake',
      round: rNum,
      clock: rNum > 0 ? formatClockSec(sec) : (isFa ? 'کل بازی' : 'Match'),
      code: String(m?.code || 'MISTAKE'),
      actor: lookup.focusName ? (isFa ? `خودت (${lookup.focusName})` : `You (${lookup.focusName})`) : (isFa ? 'خودت' : 'You'),
      isSelf: true,
      polarity: 'negative',
      title: ctxCopy.title,
      subtitle: ctxCopy.suggestion || String(m?.code || ''),
      facts,
    });
  }

  // 3) Utility throws (focus player and team)
  for (const r of rounds) {
    const rNum = Number(r?.round_number || 0);
    const liveStart = Number(r?.boundaries?.live_start_tick ?? r?.boundaries?.start_tick ?? 0);
    const throws = Array.isArray(r?.utility_throws) ? r.utility_throws : [];
    for (const ut of throws) {
      const pid = String(ut?.player_id || '').trim();
      if (!isPlayerTeam(pid)) continue;
      uIdx += 1;
      const isSelf = isPlayerSelf(pid);
      const detTick = Number(ut?.detonate_tick ?? ut?.throw_tick);
      const sec = Number.isFinite(detTick) && detTick >= liveStart && tickRate > 0 ? (detTick - liveStart) / tickRate : 0;
      const tier = String(ut?.utility_impact_tier || 'neutral_insufficient').toLowerCase();
      const tierLabel = formatUtilityModelCTier(tier, locale, t) || tier;
      const scoreText = ut?.utility_score != null ? `${Math.round(Number(ut.utility_score))}/100` : '—';
      const rawTags = Array.isArray(ut?.reason_tags) ? ut.reason_tags : [];
      const tagLabels = rawTags.slice(0, 4).map((tag) => formatUtilityModelCReasonTag(tag, locale)).filter(Boolean);
      const typeLabel = formatUtilTypeLabel(ut?.utility_type, isFa);
      const polarity = tier === 'direct_impact' || tier === 'tactical_denial'
        ? 'positive'
        : tier === 'wasted_failed'
          ? 'negative'
          : 'neutral';

      const facts = [];
      if (ut?.side) facts.push(`${isFa ? 'ساید' : 'Side'}: ${ut.side}`);
      facts.push(`${isFa ? 'امتیاز' : 'Score'}: ${scoreText}`);
      if (ut?.utility_confidence) facts.push(`${isFa ? 'اطمینان' : 'Confidence'}: ${ut.utility_confidence}`);
      if (ut?.damage_dealt != null && Number(ut.damage_dealt) > 0) facts.push(`${isFa ? 'دمیج' : 'Damage'}: ${Math.round(Number(ut.damage_dealt))}`);
      if (ut?.enemy_blind_duration_sec != null && Number(ut.enemy_blind_duration_sec) > 0) {
        facts.push(`${isFa ? 'کورشدن دشمن' : 'Enemy blind'}: ${Number(ut.enemy_blind_duration_sec).toFixed(1)}s`);
      }
      if (tagLabels.length) facts.push(tagLabels.join(isFa ? '، ' : ', '));

      items.push({
        id: `U${uIdx}`,
        section: 'utility',
        sectionLabel: isFa ? 'یوتیلیتی' : 'Utility',
        round: rNum,
        clock: formatClockSec(sec),
        code: tier,
        actor: actorDisplay(pid),
        isSelf,
        polarity,
        title: `${typeLabel} — ${tierLabel}`,
        subtitle: tagLabels.slice(0, 2).join(isFa ? ' · ' : ' · ') || tierLabel,
        facts,
      });
    }
  }

  return items;
}

export function computeAuditCompletionStats(items, draft) {
  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  let ok = 0;
  let bad = 0;
  let missingBadNotes = 0;
  for (const item of list) {
    const rev = getReviewEntry(draft, item.id);
    if (rev.status === 'ok') {
      ok += 1;
    } else if (rev.status === 'bad') {
      bad += 1;
      if (!rev.note.trim()) missingBadNotes += 1;
    }
  }
  const reviewed = ok + bad;
  const remaining = Math.max(0, total - reviewed);
  const canSubmit = total > 0 && remaining === 0 && missingBadNotes === 0;
  const pct = total > 0 ? Math.round((reviewed / total) * 100) : 0;
  return { total, reviewed, remaining, ok, bad, missingBadNotes, pct, canSubmit };
}

export function renderAuditTabHtml(localState, match, metrics, locale = getLocale()) {
  const isFa = locale === 'fa';
  const hasDemo = Boolean(localState.deepDoc && Array.isArray(localState.deepDoc.rounds) && localState.deepDoc.rounds.length);

  if (localState.demoLoading) {
    return `<section class="card stack stack--sm"><div class="skeleton" style="height:96px;width:100%"></div><div class="skeleton" style="height:180px;width:100%"></div></section>`;
  }

  if (!hasDemo) {
    return `
      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(t('audit.tabTitle', {}, isFa ? 'بازرسی رویدادهای بازی' : 'Event Audit'))}</h2>
        <p class="text-xs text-secondary">${esc(isFa ? 'برای بازرسی رویدادها و دریافت سهمیهٔ هدیه، ابتدا دمو را بارگذاری کنید (گوگل درایو متصل باشد).' : 'Connect Google Drive and load this match demo to audit events and earn bonus upload quota.')}</p>
      </section>`;
  }

  const items = Array.isArray(localState.auditItems) ? localState.auditItems : [];
  const draft = localState.auditDraft || { reviews: {}, missed: [] };
  const stats = computeAuditCompletionStats(items, draft);
  const sectionFilter = String(localState.auditFilterSection || 'all');
  const statusFilter = String(localState.auditFilterStatus || 'all');
  const bonusCount = Math.max(0, Math.floor(Number(localState.auditBonusQuota ?? 0)));
  const alreadyAudited = Boolean(localState.auditAlreadyAwarded);
  const submitting = Boolean(localState.auditSubmitting);
  const lastResult = localState.auditLastResult || null;

  const filtered = items.filter((item) => {
    if (sectionFilter !== 'all' && item.section !== sectionFilter) return false;
    const rev = getReviewEntry(draft, item.id);
    if (statusFilter === 'unreviewed' && rev.status) return false;
    if (statusFilter === 'ok' && rev.status !== 'ok') return false;
    if (statusFilter === 'bad' && rev.status !== 'bad') return false;
    if (statusFilter === 'missing_note' && !(rev.status === 'bad' && !rev.note.trim())) return false;
    if (statusFilter === 'self' && !item.isSelf) return false;
    return true;
  });

  const hintText = !stats.total
    ? (isFa ? 'هیچ رویدادی برای بازرسی یافت نشد.' : 'No auditable events found for this match.')
    : stats.remaining > 0
      ? (isFa
          ? `${fmtDigits(stats.remaining)} مورد هنوز «درست» یا «غلط» نخورده است.`
          : `${stats.remaining} item(s) still need Correct or Wrong selected.`)
      : stats.missingBadNotes > 0
        ? (isFa
            ? `برای ${fmtDigits(stats.missingBadNotes)} مورد «غلط» توضیح بنویسید تا دکمهٔ ارسال فعال شود.`
            : `Add a note for all ${stats.missingBadNotes} Wrong item(s) to enable submission.`)
        : (isFa
            ? 'بازرسی کامل است و آمادهٔ ارسال برای ادمین.'
            : 'Audit complete and ready to submit.');

  const resultBanner = lastResult
    ? `<div class="audit-result-banner" role="status">
        <strong>${esc(isFa ? 'فایل بازرسی با موفقیت ارسال شد' : 'Audit uploaded successfully')}</strong>
        <span class="text-xs dir-ltr font-mono">${esc(lastResult.fileName || '')}</span>
        <span class="text-xs">${esc(
          lastResult.bonus?.granted
            ? (isFa ? '🎁 +۱ سهمیهٔ دائمی آپلود دمو به حساب شما اضافه شد.' : '🎁 +1 permanent bonus demo upload credit added to your account.')
            : lastResult.bonus?.alreadyAudited
              ? (isFa ? 'این نسخهٔ اصلاح‌شده ارسال شد (سهمیهٔ هدیه قبلاً برای این بازی ثبت شده بود).' : 'Updated audit uploaded (bonus credit was already awarded for this match).')
              : ''
        )}</span>
      </div>`
    : '';

  const missedList = Array.isArray(draft.missed) ? draft.missed : [];

  return `
    <div class="audit-tab stack stack--md">
      <section class="card audit-header stack stack--sm">
        <div class="audit-header__top">
          <div class="stack stack--2xs">
            <h2 class="text-sm">${esc(t('audit.tabTitle', {}, isFa ? 'بازرسی رویدادهای بازی' : 'Event Audit'))}</h2>
            <p class="text-xs text-secondary">${esc(
              isFa
                ? 'تمام رویدادهای مرتبط با خودت و هم‌تیمی‌ها را «درست» یا «غلط» علامت بزنید. برای موارد «غلط» نوشتن توضیح الزامی است.'
                : 'Mark every event related to you and your teammates as Correct or Wrong. Wrong items require an explanation.'
            )}</p>
          </div>
          <div class="audit-bonus-box">
            <span class="audit-bonus-box__label">${esc(isFa ? 'سهمیهٔ هدیه (دائمی)' : 'Bonus Quota (Permanent)')}</span>
            <strong class="audit-bonus-box__value font-mono">${esc(fmtDigits(bonusCount))}</strong>
            <span class="text-2xs text-muted">${esc(
              alreadyAudited
                ? (isFa ? 'هدیهٔ این بازی ثبت شده' : 'Match bonus claimed')
                : (isFa ? 'بازرسی کامل = +۱ آپلود دمو' : 'Full audit = +1 demo upload')
            )}</span>
          </div>
        </div>

        <div class="audit-progress">
          <div class="audit-progress__meta">
            <strong class="text-xs">${esc(
              isFa
                ? `${fmtDigits(stats.reviewed)} از ${fmtDigits(stats.total)} بررسی شده (${fmtDigits(stats.pct)}٪)`
                : `${stats.reviewed} / ${stats.total} reviewed (${stats.pct}%)`
            )}</strong>
            <div class="audit-progress__counts">
              <span class="audit-cnt is-ok">${esc(isFa ? `درست: ${fmtDigits(stats.ok)}` : `Correct: ${stats.ok}`)}</span>
              <span class="audit-cnt is-bad">${esc(isFa ? `غلط: ${fmtDigits(stats.bad)}` : `Wrong: ${stats.bad}`)}</span>
              ${stats.missingBadNotes > 0 ? `<span class="audit-cnt is-warn">${esc(isFa ? `بدون توضیح: ${fmtDigits(stats.missingBadNotes)}` : `Missing note: ${stats.missingBadNotes}`)}</span>` : ''}
            </div>
          </div>
          <div class="audit-progress__track" aria-hidden="true">
            <div class="audit-progress__fill" style="width:${stats.pct}%"></div>
          </div>
          <div class="audit-submit-row">
            <span class="text-xs ${stats.canSubmit ? 'audit-hint-ready' : 'text-muted'}">${esc(hintText)}</span>
            <button
              type="button"
              class="btn btn--primary btn--sm"
              data-audit-action="submit"
              ${stats.canSubmit && !submitting ? '' : 'disabled'}
            >${esc(submitting ? (isFa ? 'در حال ارسال...' : 'Submitting...') : (isFa ? 'ارسال بازرسی کامل برای ادمین' : 'Submit Complete Audit'))}</button>
          </div>
        </div>

        ${resultBanner}

        <div class="audit-filters">
          <select class="input input--sm" data-audit-filter="section" aria-label="${esc(isFa ? 'فیلتر بخش' : 'Filter section')}">
            <option value="all"${sectionFilter === 'all' ? ' selected' : ''}>${esc(isFa ? 'همه بخش‌ها' : 'All Sections')}</option>
            <option value="critical"${sectionFilter === 'critical' ? ' selected' : ''}>${esc(isFa ? 'لحظات حساس' : 'Critical Moments')}</option>
            <option value="mistake"${sectionFilter === 'mistake' ? ' selected' : ''}>${esc(isFa ? 'اشتباهات راندی' : 'Mistakes')}</option>
            <option value="utility"${sectionFilter === 'utility' ? ' selected' : ''}>${esc(isFa ? 'یوتیلیتی' : 'Utility')}</option>
          </select>
          <select class="input input--sm" data-audit-filter="status" aria-label="${esc(isFa ? 'فیلتر وضعیت' : 'Filter status')}">
            <option value="all"${statusFilter === 'all' ? ' selected' : ''}>${esc(isFa ? 'همه وضعیت‌ها' : 'All Statuses')}</option>
            <option value="unreviewed"${statusFilter === 'unreviewed' ? ' selected' : ''}>${esc(isFa ? 'بررسی‌نشده' : 'Unreviewed')}</option>
            <option value="ok"${statusFilter === 'ok' ? ' selected' : ''}>${esc(isFa ? 'درست' : 'Correct')}</option>
            <option value="bad"${statusFilter === 'bad' ? ' selected' : ''}>${esc(isFa ? 'غلط' : 'Wrong')}</option>
            <option value="missing_note"${statusFilter === 'missing_note' ? ' selected' : ''}>${esc(isFa ? 'غلط بدون توضیح' : 'Wrong (no note)')}</option>
            <option value="self"${statusFilter === 'self' ? ' selected' : ''}>${esc(isFa ? 'فقط رویدادهای خودم' : 'Only my events')}</option>
          </select>
          <span class="text-2xs text-muted">${esc(
            isFa
              ? `نمایش ${fmtDigits(filtered.length)} مورد`
              : `Showing ${filtered.length} item(s)`
          )}</span>
        </div>
      </section>

      <div class="audit-list stack stack--sm">
        ${filtered.length
          ? filtered.map((item) => {
              const rev = getReviewEntry(draft, item.id);
              const needsNote = rev.status === 'bad' && !rev.note.trim();
              const cardCls = rev.status === 'ok'
                ? 'is-ok'
                : rev.status === 'bad'
                  ? (needsNote ? 'is-bad is-missing-note' : 'is-bad')
                  : '';
              return `
                <article class="card audit-item ${cardCls}" data-audit-item="${esc(item.id)}">
                  <div class="audit-item__head">
                    <div class="audit-item__meta">
                      <span class="audit-item__id font-mono">${esc(item.id)}</span>
                      <span class="audit-item__sec">${esc(item.sectionLabel)}</span>
                      <span class="text-xs text-muted dir-ltr font-mono">${esc(item.round > 0 ? `R${item.round} · ${item.clock}` : item.clock)}</span>
                      <span class="text-xs text-secondary">${esc(item.actor)}</span>
                    </div>
                    <div class="audit-item__actions" role="group" aria-label="${esc(item.id)}">
                      <button
                        type="button"
                        class="audit-choice audit-choice--ok${rev.status === 'ok' ? ' is-selected' : ''}"
                        data-audit-set-status="ok"
                        data-audit-id="${esc(item.id)}"
                        aria-pressed="${rev.status === 'ok' ? 'true' : 'false'}"
                      >${esc(isFa ? '✓ درست' : '✓ Correct')}</button>
                      <button
                        type="button"
                        class="audit-choice audit-choice--bad${rev.status === 'bad' ? ' is-selected' : ''}"
                        data-audit-set-status="bad"
                        data-audit-id="${esc(item.id)}"
                        aria-pressed="${rev.status === 'bad' ? 'true' : 'false'}"
                      >${esc(isFa ? '✕ غلط' : '✕ Wrong')}</button>
                    </div>
                  </div>
                  <div class="audit-item__body">
                    <strong class="text-sm">${esc(item.title)}</strong>
                    ${item.subtitle && item.subtitle !== item.title ? `<span class="text-xs text-secondary">${esc(item.subtitle)}</span>` : ''}
                    ${item.facts && item.facts.length
                      ? `<div class="audit-facts">${item.facts.map((f) => `<span class="audit-fact">${esc(f)}</span>`).join('')}</div>`
                      : ''}
                  </div>
                  <div class="audit-item__note-wrap">
                    <textarea
                      class="input audit-note${needsNote ? ' is-required-error' : ''}"
                      rows="2"
                      maxlength="1000"
                      data-audit-note="${esc(item.id)}"
                      placeholder="${esc(
                        rev.status === 'bad'
                          ? (isFa ? 'الزامی: توضیح دهید دقیقاً چه چیزی غلط است...' : 'Required: explain what is wrong...')
                          : (isFa ? 'توضیح اختیاری (در حالت غلط الزامی است)...' : 'Optional note (required if marked Wrong)...')
                      )}"
                    >${esc(rev.note)}</textarea>
                    ${needsNote ? `<span class="audit-req-msg">${esc(isFa ? 'برای ثبت گزینهٔ «غلط» نوشتن توضیح الزامی است.' : 'An explanation is required when marked Wrong.')}</span>` : ''}
                  </div>
                </article>`;
            }).join('')
          : `<section class="card"><p class="text-xs text-muted">${esc(isFa ? 'موردی با فیلتر فعلی پیدا نشد.' : 'No items match the current filter.')}</p></section>`}
      </div>

      <section class="card audit-missed stack stack--sm">
        <h3 class="text-sm">${esc(isFa ? 'رویداد جاافتاده (اختیاری)' : 'Missed Event (Optional)')}</h3>
        <div class="audit-missed__form">
          <input type="number" class="input input--sm" min="1" max="100" data-audit-missed-round placeholder="${esc(isFa ? 'راند' : 'Round')}">
          <input type="text" class="input input--sm dir-ltr" maxlength="12" data-audit-missed-clock placeholder="0:35">
          <input type="text" class="input input--sm" maxlength="400" data-audit-missed-note placeholder="${esc(isFa ? 'توضیح رویدادی که برنامه ثبت نکرده...' : 'Describe a missed event...')}">
          <button type="button" class="btn btn--outline btn--sm" data-audit-action="add-missed">${esc(isFa ? 'افزودن' : 'Add')}</button>
        </div>
        ${missedList.length
          ? `<ul class="audit-missed__list">
              ${missedList.map((m, idx) => `
                <li class="audit-missed__item">
                  <span class="text-xs"><strong class="font-mono dir-ltr">${esc(`R${m.round || '?'} ${m.clock || ''}`.trim())}</strong> — ${esc(m.note)}</span>
                  <button type="button" class="btn btn--ghost btn--xs" data-audit-remove-missed="${idx}">${esc(isFa ? 'حذف' : 'Remove')}</button>
                </li>`).join('')}
            </ul>`
          : ''}
      </section>
    </div>`;
}
