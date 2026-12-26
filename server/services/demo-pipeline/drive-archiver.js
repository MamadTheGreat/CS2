/* Demo Pipeline — Drive Upload, Match Archive Commit & Archive Resolution */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  DRIVE_FOLDER_ID,
  DRIVE_DEMO_FOLDER_ID,
  DRIVE_DEMO_ROOT_NAME,
  DRIVE_FILES_URL,
} from '../../config/env.js';
import { createError } from '../../middleware/security-headers.js';
import { validateDemoJobId } from '../demo-security.js';
import {
  uid,
  clean,
  safeJson,
  sanitizeDriveFolderName,
  findOrCreateDriveFolder,
  createUniqueMatchDriveFolder,
  uploadJsonToDrive,
  uploadBinaryToDrive,
  invalidateDemoCaches,
  listDriveDemoArchives,
  getServiceAccountCreds,
  getServiceAccessToken,
  sheetsFetch,
  memoryStore,
  loadCurrentAppData,
} from '../sheets-store.js';
import { demoJobs, getOrRestoreDemoJob } from './job-store.js';
import { normalizeDemoMapName } from './preview-builder.js';
import { validateReplayAssetSize, REPLAY_ASSET_MIME_TYPE } from './personal-drive-stream.js';

export function cleanUserDriveToken(raw) {
  let s = String(raw || '').trim();
  if (/^Bearer\s+/i.test(s)) s = s.slice(7).trim();
  if (!s || s.length < 16 || s.length > 4096 || /\s/.test(s)) return '';
  return s;
}

export function isDriveAuthOrQuotaError(err) {
  const status = Number(err?.status || 0);
  const reason = String(err?.driveReason || '');
  const msg = String(err?.message || '');
  return (
    status === 401 ||
    status === 403 ||
    /storageQuotaExceeded|insufficientPermissions|insufficientFilePermissions|authError|unauthorized/i.test(reason) ||
    /storageQuotaExceeded|insufficientPermissions|insufficientFilePermissions|invalid_token|UNAUTHENTICATED|Invalid Credentials|Service Accounts do not have storage quota/i.test(msg)
  );
}

export async function prepareAndUploadDemoArchive({ token, driveToken = '', matchId, matchInput, score1, score2, t1, t2, matchDate }) {
  const jobId = validateDemoJobId(matchInput?.demoJobId);
  const job = await getOrRestoreDemoJob(jobId);
  if (!job || job.status !== 'ready') {
    throw createError('پروندهٔ استخراج‌شده دمو یافت نشد یا منقضی شده است؛ لطفاً فایل دمو را دوباره پردازش کنید.', 400);
  }

  let safeFolderName = sanitizeDriveFolderName(matchInput.demoFolderName || job.defaultFolderName || 'CS2 Match');
  const primaryPath = job.overviewPath || job.matchPath;
  const secondaryPath = job.deepPath || job.rawPath;
  const primaryDoc = JSON.parse(await fs.promises.readFile(primaryPath, 'utf8'));
  let secondaryText = await fs.promises.readFile(secondaryPath, 'utf8');
  const report = JSON.parse(await fs.promises.readFile(job.reportPath, 'utf8'));

  const playerMap = matchInput?.demoPlayerMap && typeof matchInput.demoPlayerMap === 'object' ? matchInput.demoPlayerMap : {};
  const matchFileName = path.basename(primaryPath);
  const rawFileName = path.basename(secondaryPath);
  let replayPath = job.replayPath && fs.existsSync(job.replayPath) ? job.replayPath : '';
  if (!replayPath && job.outDir && fs.existsSync(job.outDir)) {
    const outFiles = await fs.promises.readdir(job.outDir).catch(() => []);
    const foundReplay = outFiles.find((f) => f === 'replay.bin.gz' || f.endsWith('.replay.bin.gz'));
    if (foundReplay) replayPath = path.join(job.outDir, foundReplay);
  }
  let replayBuffer = null;
  let replayFileName = '';
  let replayBytes = 0;
  if (replayPath) {
    const rStat = await fs.promises.stat(replayPath).catch(() => null);
    if (rStat?.isFile()) {
      const sizeCheck = validateReplayAssetSize(rStat.size);
      if (sizeCheck.ok) {
        replayBuffer = await fs.promises.readFile(replayPath);
        replayFileName = path.basename(replayPath);
        replayBytes = replayBuffer.byteLength;
      }
    }
  }
  const team1Name = clean(matchInput.team1Name, 60) || String(t1);
  const team2Name = clean(matchInput.team2Name, 60) || String(t2);

  let unmappedCount = 0;
  let reportOut = {
    ...report,
    site_match_id: String(matchId),
    drive_folder_name: safeFolderName,
    site_player_map: playerMap,
    site_teams: { [t1]: team1Name, [t2]: team2Name },
  };

  if (primaryDoc?.contract === 'cs2-ai-overview') {
    const deepObj = JSON.parse(secondaryText);
    const appData = await loadCurrentAppData().catch(() => ({ players: [] }));
    const sitePlayerById = new Map((appData.players || []).map((sp) => [String(sp.id), clean(sp.name, 60)]));
    const siteTeamByPlayerId = new Map();
    (Array.isArray(matchInput.players) ? matchInput.players : []).forEach((mp) => {
      if (mp?.playerId && mp?.teamId) siteTeamByPlayerId.set(String(mp.playerId), String(mp.teamId));
    });

    const teams = Array.isArray(primaryDoc.teams) ? primaryDoc.teams : [];
    const oldTeamIds = teams.map((t) => String(t.team_id));
    const votes = {};
    oldTeamIds.forEach((oid) => { votes[oid] = { [t1]: 0, [t2]: 0 }; });
    (primaryDoc.players || []).forEach((p) => {
      const sid = String(p?.player_id || '').replace(/^steam:/, '');
      const sitePid = clean(playerMap[sid] || '', 80);
      const stid = sitePid ? siteTeamByPlayerId.get(sitePid) : null;
      if (p?.team_id && votes[p.team_id] && (stid === t1 || stid === t2)) {
        votes[p.team_id][stid] += 1;
      }
    });

    const teamIdRemap = new Map();
    if (oldTeamIds.length >= 2) {
      const o0 = oldTeamIds[0];
      const o1 = oldTeamIds[1];
      const forwardScore = (votes[o0]?.[t1] || 0) + (votes[o1]?.[t2] || 0);
      const swapScore = (votes[o0]?.[t2] || 0) + (votes[o1]?.[t1] || 0);
      let swapTeams = false;
      if (swapScore > forwardScore) {
        swapTeams = true;
      } else if (swapScore === forwardScore && teams[0]?.score != null && teams[1]?.score != null) {
        const ds0 = Number(teams[0].score);
        const ds1 = Number(teams[1].score);
        if (ds0 !== ds1 && ds0 === score2 && ds1 === score1) {
          swapTeams = true;
        }
      }
      teamIdRemap.set(o0, swapTeams ? t2 : t1);
      teamIdRemap.set(o1, swapTeams ? t1 : t2);
    }
    const mapTid = (tid) => (tid && teamIdRemap.has(String(tid)) ? teamIdRemap.get(String(tid)) : tid);

    const resolvedNameByPid = new Map();
    if (Array.isArray(primaryDoc.players)) {
      primaryDoc.players.forEach((p) => {
        const pid = String(p?.player_id || '');
        const sid = pid.replace(/^steam:/, '');
        const sitePid = clean(playerMap[sid] || '', 80);
        const siteName = sitePid ? sitePlayerById.get(sitePid) : '';
        if (sitePid) {
          if (siteName) p.display_name = siteName;
          const stid = siteTeamByPlayerId.get(sitePid);
          if (stid) p.team_id = stid;
          else if (p.team_id) p.team_id = mapTid(p.team_id);
        } else {
          unmappedCount += 1;
          if (p.team_id) p.team_id = mapTid(p.team_id);
        }
        resolvedNameByPid.set(pid, p.display_name);
      });
    }

    if (Array.isArray(primaryDoc.teams)) {
      primaryDoc.teams.forEach((tm) => {
        const newTid = mapTid(tm.team_id);
        tm.team_id = newTid;
        if (newTid === t1) {
          tm.display_name = team1Name;
          tm.score = score1;
        } else if (newTid === t2) {
          tm.display_name = team2Name;
          tm.score = score2;
        }
        tm.player_ids = (primaryDoc.players || [])
          .filter((p) => p.team_id === newTid)
          .map((p) => p.player_id);
      });
    }

    primaryDoc.match = primaryDoc.match || {};
    primaryDoc.match.site_match_id = String(matchId);
    primaryDoc.match.match_date = matchDate;
    primaryDoc.match.team_score = { [t1]: score1, [t2]: score2 };
    primaryDoc.match.winner_team_id = score1 === score2 ? null : (score1 > score2 ? t1 : t2);

    if (primaryDoc.summary) {
      primaryDoc.summary.rounds_won_by_team = { [t1]: score1, [t2]: score2 };
      if (Array.isArray(primaryDoc.summary.team_metrics)) {
        primaryDoc.summary.team_metrics.forEach((tm) => {
          tm.team_id = String(mapTid(tm.team_id) || tm.team_id);
        });
      }
    }

    if (Array.isArray(primaryDoc.rounds)) {
      primaryDoc.rounds.forEach((r) => {
        if (r.winner_team_id) r.winner_team_id = mapTid(r.winner_team_id);
      });
    }

    if (Array.isArray(deepObj.player_index)) {
      deepObj.player_index.forEach((pr) => {
        const pid = String(pr.player_id || '');
        const sid = pid.replace(/^steam:/, '');
        const sitePid = clean(playerMap[sid] || '', 80);
        if (resolvedNameByPid.has(pid)) pr.display_name = resolvedNameByPid.get(pid);
        const stid = sitePid ? siteTeamByPlayerId.get(sitePid) : null;
        pr.team_id = stid || mapTid(pr.team_id) || null;
      });
    }
    if (Array.isArray(deepObj.rounds)) {
      deepObj.rounds.forEach((r) => {
        if (r.side_by_team && typeof r.side_by_team === 'object') {
          const nextSbt = {};
          for (const [k, v] of Object.entries(r.side_by_team)) {
            nextSbt[String(mapTid(k) || k)] = v;
          }
          r.side_by_team = nextSbt;
        }
        if (r.outcome?.winner_team_id) {
          r.outcome.winner_team_id = mapTid(r.outcome.winner_team_id);
        }
        if (r.economy?.team_start_values && typeof r.economy.team_start_values === 'object') {
          const nextEsv = {};
          for (const [k, v] of Object.entries(r.economy.team_start_values)) {
            nextEsv[String(mapTid(k) || k)] = v;
          }
          r.economy.team_start_values = nextEsv;
        }
        if (Array.isArray(r.events)) {
          r.events.forEach((ev) => {
            if (ev.team_id) ev.team_id = mapTid(ev.team_id);
          });
        }
      });
    }

    deepObj.provenance = deepObj.provenance || {};
    deepObj.provenance.overview_file_name = matchFileName;
    if (replayFileName && replayBytes > 0) {
      deepObj.replay_asset = {
        ...(deepObj.replay_asset && typeof deepObj.replay_asset === 'object' ? deepObj.replay_asset : {}),
        file: replayFileName,
        format: 'mmr1',
        size_bytes: replayBytes,
      };
      primaryDoc.replay_asset = {
        ...(primaryDoc.replay_asset && typeof primaryDoc.replay_asset === 'object' ? primaryDoc.replay_asset : {}),
        file: replayFileName,
        format: 'mmr1',
        size_bytes: replayBytes,
      };
    }
    secondaryText = JSON.stringify(deepObj);
    const updatedDeepSha = crypto.createHash('sha256').update(secondaryText, 'utf8').digest('hex');

    primaryDoc.provenance = primaryDoc.provenance || {};
    primaryDoc.provenance.deep_file_name = rawFileName;
    primaryDoc.provenance.deep_file_sha256 = updatedDeepSha;
    reportOut.unmapped_players = unmappedCount;
    if (replayFileName && replayBytes > 0) {
      reportOut.replay_file = replayFileName;
      reportOut.replay_bytes = replayBytes;
    }
  } else {
    if (Array.isArray(primaryDoc.players)) {
      primaryDoc.players.forEach((p) => {
        const sid = String(p?.steamid || '');
        const sitePid = clean(playerMap[sid] || '', 80);
        if (sitePid) {
          p.site_player_id = sitePid;
          p.identity_match_status = 'matched_by_admin';
        } else {
          p.site_player_id = null;
          p.identity_match_status = 'unmatched';
          unmappedCount += 1;
        }
      });
    }
    primaryDoc.match = primaryDoc.match || {};
    primaryDoc.match.site_match_id = String(matchId);
    primaryDoc.match.team_identity = 'resolved_by_admin';
    primaryDoc.match.team_score = {
      [t1]: score1,
      [t2]: score2,
      team1_id: t1,
      team1_name: team1Name,
      team2_id: t2,
      team2_name: team2Name,
      date: matchDate,
    };
    primaryDoc.coverage = primaryDoc.coverage || {};
    primaryDoc.coverage.unmapped_players = unmappedCount;
    primaryDoc.coverage.unresolved_fields = unmappedCount > 0 ? ['remaining_unmapped_players'] : [];
  }

  const archiveId = uid();
  const mapLabel = normalizeDemoMapName(primaryDoc.match?.map_name) || clean(matchInput.mapName, 60);
  const scoreSummary = `${score1}:${score2}`;
  const createdAt = new Date().toISOString();

  let targetFolderId = '';
  let matchUpload = null;
  let rawUpload = null;
  let reportUpload = null;
  let replayUpload = null;

  const userDriveToken = cleanUserDriveToken(driveToken);
  const cleanupEmptyDriveFolder = async (effectiveDriveToken, folderId) => {
    if (!effectiveDriveToken || !folderId) return;
    await fetch(`${DRIVE_FILES_URL}/${encodeURIComponent(folderId)}?supportsAllDrives=true`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${effectiveDriveToken}` },
    }).catch(() => {});
  };

  const attemptDriveUpload = async (effectiveDriveToken) => {
    const uploadIntoRoot = async (parentRootId) => {
      const folderInfo = await createUniqueMatchDriveFolder(effectiveDriveToken, safeFolderName, parentRootId);
      const folderId = folderInfo.id;
      const resolvedName = folderInfo.name || safeFolderName;
      try {
        const nextReport = folderInfo.name ? { ...reportOut, drive_folder_name: resolvedName } : reportOut;
        const [mUp, rUp, repUp, replayUp] = await Promise.all([
          uploadJsonToDrive(effectiveDriveToken, {
            fileName: matchFileName,
            jsonData: primaryDoc,
            parentId: folderId,
          }),
          uploadJsonToDrive(effectiveDriveToken, {
            fileName: rawFileName,
            jsonData: secondaryText,
            parentId: folderId,
          }),
          uploadJsonToDrive(effectiveDriveToken, {
            fileName: 'extraction-report.json',
            jsonData: nextReport,
            parentId: folderId,
          }),
          replayBuffer && replayFileName
            ? uploadBinaryToDrive(effectiveDriveToken, {
                fileName: replayFileName,
                buffer: replayBuffer,
                mimeType: REPLAY_ASSET_MIME_TYPE,
                parentId: folderId,
              })
            : Promise.resolve(null),
        ]);
        if (folderInfo.name) {
          safeFolderName = resolvedName;
          reportOut = nextReport;
        }
        return { folderId, mUp, rUp, repUp, replayUp };
      } catch (uploadErr) {
        await cleanupEmptyDriveFolder(effectiveDriveToken, folderId);
        throw uploadErr;
      }
    };

    const primaryRootId = DRIVE_FOLDER_ID || DRIVE_DEMO_FOLDER_ID;
    const secondaryRootId =
      DRIVE_DEMO_FOLDER_ID && DRIVE_DEMO_FOLDER_ID !== primaryRootId
        ? DRIVE_DEMO_FOLDER_ID
        : '';
    try {
      return await uploadIntoRoot(primaryRootId);
    } catch (primaryErr) {
      const pStatus = Number(primaryErr?.status || 0);
      if (secondaryRootId && (pStatus === 404 || pStatus === 403)) {
        return await uploadIntoRoot(secondaryRootId);
      }
      throw primaryErr;
    }
  };

  if (token) {
    const primaryToken = userDriveToken || token;
    try {
      const uploaded = await attemptDriveUpload(primaryToken);
      targetFolderId = uploaded.folderId;
      matchUpload = uploaded.mUp;
      rawUpload = uploaded.rUp;
      reportUpload = uploaded.repUp;
      replayUpload = uploaded.replayUp || null;
    } catch (driveErr) {
      const status = Number(driveErr?.status || 0);
      const reason = String(driveErr?.driveReason || '');
      const msg = String(driveErr?.message || '');
      const combined = `${reason} ${msg}`;

      if (!userDriveToken) {
        const saEmail = getServiceAccountCreds()?.client_email || '';
        const saHint = saEmail ? ` (${saEmail})` : '';
        if (/storageQuotaExceeded|Service Accounts do not have storage quota/i.test(combined)) {
          const err = createError(
            `سرویس‌اکانت گوگل${saHint} در پوشهٔ شخصی Google Drive سهمیهٔ ساخت فایل جدید ندارد (خطای storageQuotaExceeded). برای ذخیرهٔ دائمی دموهای کلاب بدون نیاز به اتصال مجدد، پوشهٔ درایو کلاب را در یک Shared Drive (درایو اشتراکی) قرار دهید، دسترسی Content Manager به ایمیل سرویس‌اکانت بدهید و شناسهٔ آن را در سکرت GOOGLE_DRIVE_DEMO_FOLDER_ID ثبت کنید.`,
            403
          );
          err.code = 'DRIVE_SERVICE_ACCOUNT_QUOTA';
          throw err;
        }
        if (status === 404 || /notFound/i.test(reason)) {
          const primaryId = DRIVE_FOLDER_ID || DRIVE_DEMO_FOLDER_ID;
          const err = createError(
            `پوشهٔ گوگل درایو کلاب (${primaryId}) برای سرویس‌اکانت${saHint} یافت نشد. مقدار سکرت GOOGLE_DRIVE_FOLDER_ID / GOOGLE_DRIVE_DEMO_FOLDER_ID و اشتراک‌گذاری پوشه با سرویس‌اکانت را بررسی کنید.`,
            404
          );
          err.code = 'DRIVE_SERVICE_ACCOUNT_FOLDER_NOT_FOUND';
          throw err;
        }
        if (status === 403 || /insufficientPermissions|insufficientFilePermissions|forbidden/i.test(combined)) {
          const primaryId = DRIVE_FOLDER_ID || DRIVE_DEMO_FOLDER_ID;
          const err = createError(
            `سرویس‌اکانت گوگل${saHint} مجوز نوشتن در پوشهٔ کلاب (${primaryId}) را ندارد. دسترسی Editor / Content Manager این پوشه را به ایمیل سرویس‌اکانت بدهید.`,
            403
          );
          err.code = 'DRIVE_SERVICE_ACCOUNT_PERMISSION';
          throw err;
        }
        if (status === 401 || /invalid_token|UNAUTHENTICATED|Invalid Credentials|authError/i.test(combined)) {
          const err = createError(
            'اعتبار سرویس‌اکانت گوگل (GOOGLE_SERVICE_ACCOUNT_JSON) نامعتبر یا منقضی شده است؛ لطفاً سکرت سرویس‌اکانت را بررسی کنید.',
            401
          );
          err.code = 'DRIVE_SERVICE_ACCOUNT_AUTH';
          throw err;
        }
        throw createError(`خطا در ذخیره‌سازی دموهای کلاب روی گوگل درایو سرویس‌اکانت: ${msg || 'خطای نامشخص'}`, 500);
      }

      let verifiedValidToken = false;
      let tokenEmail = '';
      if (userDriveToken) {
        try {
          const tInfoRes = await fetch(
            `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(userDriveToken)}`
          );
          if (tInfoRes.ok) {
            const tInfo = await tInfoRes.json();
            tokenEmail = tInfo?.email || '';
            const scopes = String(tInfo?.scope || '');
            if (scopes.includes('https://www.googleapis.com/auth/drive') || scopes.includes('https://www.googleapis.com/auth/drive.file')) {
              verifiedValidToken = true;
            } else {
              const err = createError(
                'تیک اجازهٔ دسترسی به Google Drive در پنجرهٔ گوگل تأیید نشده است؛ لطفاً دوباره متصل شوید و تیک دسترسی درایو را بزنید.',
                401
              );
              err.code = 'DRIVE_SCOPE_MISSING';
              throw err;
            }
          } else {
            const err = createError(
              'نشست گوگل درایو منقضی شده است؛ لطفاً دوباره روی دکمهٔ اتصال به گوگل درایو بزنید.',
              401
            );
            err.code = 'DRIVE_TOKEN_EXPIRED';
            throw err;
          }
        } catch (tErr) {
          if (tErr?.code === 'DRIVE_SCOPE_MISSING' || tErr?.code === 'DRIVE_TOKEN_EXPIRED') {
            throw tErr;
          }
        }
      }

      if (userDriveToken && verifiedValidToken) {
        if (/storageQuotaExceeded/i.test(combined)) {
          const err = createError(
            `فضای ذخیره‌سازی حساب Google Drive متصل‌شده (${tokenEmail || 'کاربر'}) پر است؛ لطفاً فضای درایو را خالی کنید یا حساب دیگری متصل نمایید.`,
            403
          );
          err.code = 'DRIVE_STORAGE_FULL';
          throw err;
        }
        if (
          status === 404 ||
          status === 403 ||
          /notFound|insufficientFilePermissions|insufficientPermissions|forbidden/i.test(combined)
        ) {
          const targetId = DRIVE_FOLDER_ID || DRIVE_DEMO_FOLDER_ID || '';
          const err = createError(
            `حساب Google Drive (${tokenEmail || 'متصل'}) هنوز مجوز نوشتن در پوشهٔ مقصد کلاب (${targetId}) را ندارد. روی دکمهٔ «تأیید پوشهٔ مقصد» بزنید و همان پوشه را یک‌بار انتخاب کنید (یا مطمئن شوید این حساب دسترسی ویرایشگر روی آن پوشه دارد).`,
            403
          );
          err.code = 'DRIVE_FOLDER_ACCESS_REQUIRED';
          throw err;
        }
      }

      if (isDriveAuthOrQuotaError(driveErr)) {
        const err = createError(
          'دسترسی ذخیره‌سازی Google Drive ناموفق بود؛ لطفاً در کادر دمو دکمهٔ «اتصال به گوگل درایو» را بزنید و تیک دسترسی را فعال کنید.',
          401
        );
        err.code = 'DRIVE_AUTH_REQUIRED';
        throw err;
      }
      throw createError(`خطا در ذخیره‌سازی فایل‌های دمو در گوگل درایو: ${driveErr.message || 'خطای نامشخص'}`, 500);
    }
  }

  return {
    jobId,
    job,
    archiveId,
    safeFolderName,
    targetFolderId,
    matchUpload: matchUpload || { id: `local-match-${archiveId}`, name: matchFileName },
    rawUpload: rawUpload || { id: `local-raw-${archiveId}`, name: rawFileName },
    reportUpload: reportUpload || { id: `local-report-${archiveId}`, name: 'extraction-report.json' },
    replayUpload: replayUpload || (replayBuffer && replayFileName ? { id: `local-replay-${archiveId}`, name: replayFileName } : null),
    matchFileName,
    rawFileName,
    replayFileName,
    replayBytes,
    replayBuffer,
    mapLabel,
    scoreSummary,
    createdAt,
    dossier: primaryDoc,
    deepObj: primaryDoc?.contract === 'cs2-ai-overview' ? safeJson(secondaryText, null) : null,
    rawText: secondaryText,
    report: reportOut,
    matchId: String(matchId),
  };
}

export async function commitDemoArchiveRecord({ token, prepared }) {
  if (!prepared) return;
  const {
    jobId,
    job,
    archiveId,
    safeFolderName,
    targetFolderId,
    matchUpload,
    rawUpload,
    reportUpload,
    replayUpload,
    matchFileName,
    rawFileName,
    replayFileName,
    replayBytes,
    replayBuffer,
    mapLabel,
    scoreSummary,
    createdAt,
    dossier,
    rawText,
    report,
    matchId,
  } = prepared;

  if (token) {
    try {
      const existingRows = await sheetsFetch(token, `/values/${encodeURIComponent('DemoArchives!A:O')}`);
      const rows = existingRows?.values || [];
      const matchSiteMatchIdx = 8;
      const filteredValues = rows.filter((r, idx) => idx === 0 || String(r[matchSiteMatchIdx] || '') !== String(matchId));
      if (filteredValues.length < rows.length) {
        await sheetsFetch(token, `/values/${encodeURIComponent('DemoArchives!A:O')}?valueInputOption=RAW`, {
          method: 'PUT',
          body: JSON.stringify({ values: filteredValues }),
        });
      }
    } catch {}

    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('DemoArchives!A:O')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [
            [
              archiveId,
              safeFolderName,
              targetFolderId,
              matchUpload.id,
              matchFileName,
              rawUpload.id,
              rawFileName,
              reportUpload.id,
              String(matchId),
              mapLabel,
              scoreSummary,
              createdAt,
              replayUpload?.id || '',
              replayFileName || '',
              replayBytes > 0 ? String(replayBytes) : '',
            ],
          ],
        }),
      }
    );
  } else {
    const matchFileId = `local-match-${archiveId}`;
    const rawFileId = `local-raw-${archiveId}`;
    const reportFileId = `local-report-${archiveId}`;
    const replayFileId = replayBuffer && replayFileName ? `local-replay-${archiveId}` : '';
    memoryStore.localDemoFiles.set(matchFileId, dossier);
    memoryStore.localDemoFiles.set(rawFileId, typeof rawText === 'string' ? JSON.parse(rawText) : rawText);
    memoryStore.localDemoFiles.set(reportFileId, report);
    if (replayFileId && replayBuffer) {
      memoryStore.localDemoFiles.set(replayFileId, replayBuffer);
    }
    memoryStore.demoArchives = memoryStore.demoArchives.filter((da) => String(da.siteMatchId) !== String(matchId));
    memoryStore.demoArchives.push({
      id: archiveId,
      folderName: safeFolderName,
      folderId: `local-folder-${archiveId}`,
      matchFileId,
      matchFileName,
      rawFileId,
      rawFileName,
      reportFileId,
      replayFileId,
      replayFileName: replayFileName || '',
      replayBytes: replayBytes > 0 ? replayBytes : 0,
      siteMatchId: String(matchId),
      mapName: mapLabel,
      scoreSummary,
      createdAt,
      hasOverview: matchFileName.endsWith('.overview.json'),
      hasDeep: rawFileName.endsWith('.deep.json'),
      hasReplay: Boolean(replayFileId),
      contractFormat: matchFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
    });
  }

  // Only clear cached demo job after match + archive persistence has succeeded.
  demoJobs.delete(jobId);
  if (job?.dir) {
    await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
  }
  invalidateDemoCaches();
}

export async function finalizeDemoJobForMatch(params) {
  const prepared = await prepareAndUploadDemoArchive(params);
  await commitDemoArchiveRecord({ token: params.token, prepared });
  return prepared;
}

export async function getDemoArchivesList(data) {
  const token = await getServiceAccessToken();
  return listDriveDemoArchives(token, data?.demoArchives || []);
}

export async function resolveDemoArchiveByFolder(data, folderQuery) {
  const list = await getDemoArchivesList(data);
  const q = String(folderQuery || '').trim().toLowerCase();
  if (!q) return null;
  return (
    list.find((x) => x.folderName.toLowerCase() === q || String(x.siteMatchId) === String(folderQuery || '').trim()) ||
    list.find((x) => x.folderName.toLowerCase().includes(q) || x.mapName.toLowerCase().includes(q)) ||
    null
  );
}
