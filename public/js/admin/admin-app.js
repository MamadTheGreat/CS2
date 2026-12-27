/* MatchMind CS2 Standalone Admin Console (v2.0)
 * Strictly isolated inside /admin — zero bytes downloaded by public/workspace pages.
 * Admin PIN lives strictly in JS memory; never written to localStorage/sessionStorage.
 */

const VALID_TABS = ['matches', 'players', 'teams', 'maps', 'categories', 'links', 'health'];

const state = {
  locale: detectInitialLocale(),
  pin: '',
  verified: false,
  loading: false,
  busy: false,
  error: '',
  tab: 'matches',
  data: {
    players: [],
    teams: [],
    maps: [],
    categories: [],
    matches: [],
    rounds: [],
    medals: [],
  },
  lobbyLinks: [],
  linksLoading: false,
  linksError: '',
  selectedLinkPlayerId: '',
  latestInvite: null,
  inviteTtlHours: 72,
  pipelineHealth: null,
  healthLoading: false,
  healthError: '',
  editingMatchId: '',
  editingPlayerId: '',
  editingCategoryId: '',
  matchDraftRows: [],
  matchEntryMode: 'manual',
  matchFormDraft: null,
  inlineSeriesOpen: false,
  inlineSeriesName: '',
  inlineSeriesDesc: '',
  inlineSeriesBusy: false,
  demoJobId: '',
  demoFolderName: '',
  demoPlayerMap: {},
  demoBusy: false,
  demoError: '',
  demoProgressPct: 0,
  demoProgressDetail: '',
  demoUrl: '',
  demoPreview: null,
  demoRowMappings: [],
  ocrBusy: false,
  ocrError: '',
  ocrWarnings: [],
  ocrDetectedPages: null,
  ocr1Name: '',
  ocr2Name: '',
};

const ADMIN_DEMO_CHUNK_BYTES = 4 * 1024 * 1024;
const ADMIN_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ADMIN_DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const ADMIN_DRIVE_TOKEN_MARGIN_MS = 45_000;
const ADMIN_DRIVE_ERROR_CODES = new Set([
  'DRIVE_AUTH_REQUIRED',
  'DRIVE_TOKEN_EXPIRED',
  'DRIVE_SCOPE_MISSING',
  'DRIVE_FOLDER_ACCESS_REQUIRED',
  'DRIVE_STORAGE_FULL',
  'DRIVE_SERVICE_ACCOUNT_QUOTA',
  'DRIVE_SERVICE_ACCOUNT_PERMISSION',
  'DRIVE_SERVICE_ACCOUNT_FOLDER_NOT_FOUND',
  'DRIVE_SERVICE_ACCOUNT_AUTH',
]);

// Strictly RAM-only Google Drive OAuth token cache for the Admin console.
// Never written to localStorage or sessionStorage.
const adminDriveMem = {
  accessToken: '',
  expiresAt: 0,
  email: '',
  displayName: '',
  folderGranted: false,
  folderChecked: false,
  folderId: '',
  folderName: '',
  notice: '',
  noticeKind: '',
  connecting: false,
  picking: false,
  oauthCfg: null,
  serverCfg: null,
};

let adminGisLoadPromise = null;
let adminPickerLoadPromise = null;
let adminDemoPollTimer = null;
let adminDemoRunToken = 0;
let adminOcrFile1 = null;
let adminOcrFile2 = null;

function getAdminDriveToken() {
  if (!adminDriveMem.accessToken) return '';
  if (adminDriveMem.expiresAt && Date.now() >= adminDriveMem.expiresAt - ADMIN_DRIVE_TOKEN_MARGIN_MS) {
    adminDriveMem.accessToken = '';
    adminDriveMem.expiresAt = 0;
    adminDriveMem.folderGranted = false;
    adminDriveMem.folderChecked = false;
    return '';
  }
  return adminDriveMem.accessToken;
}

function clearAdminDriveSession({ clearConfig = false } = {}) {
  adminDriveMem.accessToken = '';
  adminDriveMem.expiresAt = 0;
  adminDriveMem.email = '';
  adminDriveMem.displayName = '';
  adminDriveMem.folderGranted = false;
  adminDriveMem.folderChecked = false;
  adminDriveMem.folderId = '';
  adminDriveMem.folderName = '';
  adminDriveMem.notice = '';
  adminDriveMem.noticeKind = '';
  adminDriveMem.connecting = false;
  adminDriveMem.picking = false;
  if (clearConfig) {
    adminDriveMem.serverCfg = null;
  }
}

function normalizeAdminDriveId(raw) {
  const s = String(raw || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (!s) return '';
  const folderMatch = s.match(/\/folders\/([A-Za-z0-9_-]{10,128})/);
  if (folderMatch?.[1]) return folderMatch[1];
  const queryMatch = s.match(/[?&]id=([A-Za-z0-9_-]{10,128})/);
  if (queryMatch?.[1]) return queryMatch[1];
  const bareMatch = s.match(/^([A-Za-z0-9_-]{10,128})(?:[?#].*)?$/);
  if (bareMatch?.[1]) return bareMatch[1];
  return s;
}

function getAdminDriveTargetFolderId() {
  const srv = adminDriveMem.serverCfg || {};
  return normalizeAdminDriveId(srv.targetFolderId || srv.rootFolderId || srv.demoFolderId || '');
}

function getAdminDriveClientId() {
  const cfg = adminDriveMem.oauthCfg || {};
  return String(cfg.personalDriveOAuthClientId || cfg.oAuthClientId || '').trim();
}

function getAdminDriveAppId() {
  const cfg = adminDriveMem.oauthCfg || {};
  const cid = getAdminDriveClientId();
  const clientProjMatch = cid.match(/^(\d{6,})-/);
  return String(clientProjMatch?.[1] || cfg.messagingSenderId || '').trim();
}

function loadAdminGisScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.oauth2?.initTokenClient) return Promise.resolve(true);
  if (!adminGisLoadPromise) {
    adminGisLoadPromise = new Promise((resolve) => {
      const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (existing) {
        const finish = () => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient));
        existing.addEventListener('load', finish, { once: true });
        existing.addEventListener('error', () => resolve(false), { once: true });
        setTimeout(finish, 4500);
        return;
      }
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient));
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
      setTimeout(() => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient)), 4500);
    }).then((ok) => {
      if (!ok) adminGisLoadPromise = null;
      return ok;
    });
  }
  return adminGisLoadPromise;
}

function loadAdminPickerApi() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error(tr('Google Picker is only available in browser.', 'ابزار انتخاب پوشهٔ گوگل فقط در مرورگر در دسترس است.')));
  }
  if (window.google?.picker?.PickerBuilder) return Promise.resolve(true);
  if (adminPickerLoadPromise) return adminPickerLoadPromise;
  adminPickerLoadPromise = new Promise((resolve, reject) => {
    const loadModule = () => {
      if (!window.gapi?.load) {
        reject(new Error(tr('Google API loader unavailable.', 'بارگذار Google API در دسترس نیست.')));
        return;
      }
      window.gapi.load('picker', {
        callback: () => {
          if (window.google?.picker?.PickerBuilder) resolve(true);
          else reject(new Error(tr('Google Picker failed to initialize.', 'راه‌اندازی Google Picker ناموفق بود.')));
        },
        onerror: () => reject(new Error(tr('Google Picker module failed to load.', 'بارگذاری ماژول Google Picker ناموفق بود.'))),
        timeout: 8000,
        ontimeout: () => reject(new Error(tr('Google Picker timed out.', 'بارگذاری Google Picker بیش از حد طول کشید.'))),
      });
    };
    if (window.gapi?.load) {
      loadModule();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = loadModule;
    script.onerror = () => reject(new Error(tr('Failed to load Google Picker script.', 'بارگذاری اسکریپت Google Picker ناموفق بود.')));
    document.head.appendChild(script);
  }).catch((err) => {
    adminPickerLoadPromise = null;
    throw err;
  });
  return adminPickerLoadPromise;
}

async function loadAdminDriveConfigs() {
  const tasks = [];
  if (!adminDriveMem.oauthCfg) {
    tasks.push(
      apiJson('/api/firebase-config')
        .then((cfg) => {
          if (cfg && typeof cfg === 'object') adminDriveMem.oauthCfg = cfg;
        })
        .catch(() => {})
    );
  }
  if (state.pin && !adminDriveMem.serverCfg) {
    tasks.push(
      apiJson('/api/admin/drive-config', {
        method: 'POST',
        body: JSON.stringify({ pin: state.pin }),
      })
        .then((cfg) => {
          if (cfg && cfg.ok) adminDriveMem.serverCfg = cfg;
        })
        .catch(() => {})
    );
  }
  tasks.push(loadAdminGisScript().catch(() => false));
  await Promise.all(tasks);
}

async function probeAdminDriveFolder(token, folderId) {
  const cleanId = normalizeAdminDriveId(folderId);
  if (!token || !cleanId) return { ok: false, status: 0, name: '', readOnly: false, driveReason: '', error: '' };
  const res = await fetch(
    `${ADMIN_DRIVE_API_BASE}/files/${encodeURIComponent(cleanId)}?fields=id,name,mimeType,capabilities(canAddChildren)&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let parsed = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {}
    const driveReason = String(parsed?.error?.errors?.[0]?.reason || '').trim();
    const error = String(parsed?.error?.message || raw || `HTTP ${res.status}`).trim().slice(0, 220);
    return { ok: false, status: res.status, name: '', readOnly: false, driveReason, error };
  }
  const json = await res.json().catch(() => null);
  const canWrite = json?.capabilities?.canAddChildren !== false;
  return {
    ok: canWrite && json?.mimeType === 'application/vnd.google-apps.folder',
    status: res.status,
    name: String(json?.name || '').trim(),
    readOnly: json?.capabilities?.canAddChildren === false,
    driveReason: '',
    error: json?.mimeType !== 'application/vnd.google-apps.folder' ? 'Target ID is not a folder' : '',
  };
}

async function verifyAdminDriveTokenAndFolder(token) {
  const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  const profile = profileRes?.ok ? await profileRes.json().catch(() => null) : null;
  if (profile?.email) adminDriveMem.email = String(profile.email).trim();
  if (profile?.name) adminDriveMem.displayName = String(profile.name).trim();

  const srv = adminDriveMem.serverCfg || {};
  const primaryFolderId = normalizeAdminDriveId(srv.targetFolderId || srv.demoFolderId || srv.rootFolderId || '');
  const secondaryFolderId = normalizeAdminDriveId(srv.rootFolderId || '');

  adminDriveMem.folderChecked = true;
  adminDriveMem.folderGranted = false;
  adminDriveMem.folderId = '';
  adminDriveMem.folderName = '';

  const candidates = [
    primaryFolderId,
    secondaryFolderId && secondaryFolderId !== primaryFolderId ? secondaryFolderId : '',
  ].filter(Boolean);
  let lastProbe = null;
  for (const fid of candidates) {
    const probe = await probeAdminDriveFolder(token, fid).catch((err) => ({
      ok: false,
      status: 0,
      name: '',
      readOnly: false,
      driveReason: '',
      error: String(err?.message || 'Network error'),
    }));
    lastProbe = { ...probe, folderId: fid };
    if (probe.ok) {
      adminDriveMem.folderGranted = true;
      adminDriveMem.folderId = fid;
      adminDriveMem.folderName = probe.name;
      return { ok: true, folderId: fid, folderName: probe.name, readOnly: false, status: probe.status, driveReason: '', error: '' };
    }
    if (probe.readOnly) {
      return { ok: false, folderId: fid, folderName: probe.name, readOnly: true, status: probe.status, driveReason: '', error: '' };
    }
  }
  return {
    ok: false,
    folderId: lastProbe?.folderId || primaryFolderId || secondaryFolderId,
    folderName: lastProbe?.name || '',
    readOnly: false,
    status: Number(lastProbe?.status || 0),
    driveReason: String(lastProbe?.driveReason || ''),
    error: String(lastProbe?.error || ''),
  };
}

function requestAdminDriveTokenPopup(clientId, { prompt = 'select_account', hint = '' } = {}) {
  const oauth2 = typeof window !== 'undefined' ? window.google?.accounts?.oauth2 : null;
  if (!oauth2?.initTokenClient || !clientId) {
    return Promise.reject(new Error(tr('Google Drive authorization is not ready yet. Please try again.', 'ابزار اتصال به گوگل درایو هنوز آماده نیست؛ دوباره تلاش کنید.')));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const timerId = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err = new Error(tr('Google Drive authorization timed out.', 'زمان اتصال به گوگل درایو به پایان رسید.'));
      err.type = 'timeout';
      reject(err);
    }, 120_000);
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timerId);
      fn(val);
    };
    try {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: `openid email ${ADMIN_DRIVE_SCOPE}`,
        include_granted_scopes: true,
        hint,
        callback: (resp) => {
          if (resp?.access_token) {
            finish(resolve, {
              token: String(resp.access_token),
              expiresInSec: Math.max(60, Number(resp.expires_in) || 3600),
            });
          } else {
            const err = new Error(resp?.error_description || resp?.error || tr('No Google Drive token received.', 'توکن دسترسی از گوگل دریافت نشد.'));
            err.type = resp?.error || 'token_missing';
            finish(reject, err);
          }
        },
        error_callback: (error) => {
          const err = new Error(error?.message || tr('Google popup could not open.', 'پنجرهٔ ورود گوگل باز نشد.'));
          err.type = error?.type || 'oauth_error';
          finish(reject, err);
        },
      });
      client.requestAccessToken({ prompt });
    } catch (err) {
      finish(reject, err);
    }
  });
}

async function connectAdminGoogleDrive({ switchAccount = false } = {}) {
  if (adminDriveMem.connecting) return false;
  // Trigger popup synchronously if GIS + config are already prefetched (prevents popup blockers).
  let clientId = getAdminDriveClientId();
  if (!clientId || !window.google?.accounts?.oauth2?.initTokenClient) {
    adminDriveMem.connecting = true;
    adminDriveMem.notice = '';
    render();
    await loadAdminDriveConfigs();
    clientId = getAdminDriveClientId();
  }
  if (!clientId || !window.google?.accounts?.oauth2?.initTokenClient) {
    adminDriveMem.connecting = false;
    adminDriveMem.notice = tr('Google Drive sign-in is still loading. Please retry in a second.', 'بارگذاری پنجرهٔ گوگل هنوز کامل نشده؛ یک لحظه دیگر دوباره بزنید.');
    adminDriveMem.noticeKind = 'warn';
    showToast(adminDriveMem.notice, 'err');
    render();
    return false;
  }

  adminDriveMem.connecting = true;
  adminDriveMem.notice = '';
  adminDriveMem.noticeKind = '';
  state.lastSaveErrorCode = '';
  render();

  try {
    const prevEmail = adminDriveMem.email;
    const { token, expiresInSec } = await requestAdminDriveTokenPopup(clientId, {
      prompt: switchAccount ? 'select_account' : (prevEmail ? '' : 'select_account'),
      hint: switchAccount ? '' : prevEmail,
    });
    adminDriveMem.accessToken = token;
    adminDriveMem.expiresAt = Date.now() + expiresInSec * 1000;

    if (!adminDriveMem.serverCfg && state.pin) {
      const srv = await apiJson('/api/admin/drive-config', {
        method: 'POST',
        body: JSON.stringify({ pin: state.pin }),
      }).catch(() => null);
      if (srv?.ok) adminDriveMem.serverCfg = srv;
    }

    const probe = await verifyAdminDriveTokenAndFolder(token);
    if (probe.ok) {
      adminDriveMem.notice = tr(
        `Connected (${adminDriveMem.email || 'Google Drive'}) — target folder verified.`,
        `متصل شد (${adminDriveMem.email || 'Google Drive'}) — دسترسی به پوشهٔ مقصد تأیید شد.`
      );
      adminDriveMem.noticeKind = 'ok';
      state.error = '';
      showToast(adminDriveMem.notice, 'ok');
    } else if (probe.readOnly) {
      adminDriveMem.notice = tr(
        'This Google account has read-only access to the target folder. Grant Editor access or switch accounts.',
        'این حساب گوگل فقط دسترسی مشاهده روی پوشهٔ مقصد دارد؛ دسترسی ویرایشگر بدهید یا حساب را عوض کنید.'
      );
      adminDriveMem.noticeKind = 'warn';
      showToast(adminDriveMem.notice, 'err');
    } else {
      adminDriveMem.notice = tr(
        'Google Drive connected. Click "Select Target Folder" once to grant write access to the configured Club folder.',
        'اتصال برقرار شد. برای مجوز نوشتن در پوشهٔ از‌پیش‌ساخته‌شدهٔ کلاب، یک‌بار روی «تأیید پوشهٔ مقصد» بزنید و همان پوشه را انتخاب کنید.'
      );
      adminDriveMem.noticeKind = 'warn';
      showToast(adminDriveMem.notice, 'ok');
    }
    return true;
  } catch (err) {
    const msg =
      err?.type === 'popup_closed'
        ? tr('Google popup was closed before completing sign-in.', 'پنجرهٔ گوگل پیش از تکمیل اتصال بسته شد.')
        : err?.type === 'popup_failed_to_open'
          ? tr('Browser blocked the Google popup. Allow pop-ups and try again.', 'مرورگر پنجرهٔ گوگل را مسدود کرد؛ مجوز pop-up را فعال کنید و دوباره بزنید.')
          : err?.message || tr('Failed to connect Google Drive.', 'اتصال به گوگل درایو ناموفق بود.');
    adminDriveMem.notice = msg;
    adminDriveMem.noticeKind = 'warn';
    showToast(msg, 'err');
    return false;
  } finally {
    adminDriveMem.connecting = false;
    render();
  }
}

async function grantAdminSecretFolderWithPicker() {
  if (adminDriveMem.picking) return false;
  const token = getAdminDriveToken();
  if (!token) {
    return connectAdminGoogleDrive({ switchAccount: false });
  }
  const appId = getAdminDriveAppId();
  if (!appId) {
    adminDriveMem.notice = tr('Google Picker App ID is missing.', 'شناسهٔ Google Picker یافت نشد.');
    adminDriveMem.noticeKind = 'warn';
    render();
    return false;
  }

  adminDriveMem.picking = true;
  adminDriveMem.notice = '';
  render();
  try {
    await loadAdminPickerApi();
    const pickerNs = window.google?.picker;
    if (!pickerNs?.PickerBuilder) {
      throw new Error(tr('Google Picker is unavailable.', 'ابزار Google Picker در دسترس نیست.'));
    }
    const isFa = state.locale === 'fa';
    const targetId = getAdminDriveTargetFolderId();
    const pickedDoc = await new Promise((resolve, reject) => {
      try {
        const myDriveFolderView = new pickerNs.DocsView(pickerNs.ViewId.FOLDERS)
          .setIncludeFolders(true)
          .setSelectFolderEnabled(true)
          .setMode(pickerNs.DocsViewMode.LIST);
        if (typeof myDriveFolderView.setEnableDrives === 'function') {
          myDriveFolderView.setEnableDrives(false);
        }
        if (typeof myDriveFolderView.setLabel === 'function') {
          myDriveFolderView.setLabel(isFa ? 'درایو من' : 'My Drive');
        }
        const sharedDrivesFolderView = new pickerNs.DocsView(pickerNs.ViewId.FOLDERS)
          .setIncludeFolders(true)
          .setSelectFolderEnabled(true)
          .setMode(pickerNs.DocsViewMode.LIST);
        if (typeof sharedDrivesFolderView.setEnableDrives === 'function') {
          sharedDrivesFolderView.setEnableDrives(true);
        }
        if (typeof sharedDrivesFolderView.setLabel === 'function') {
          sharedDrivesFolderView.setLabel(isFa ? 'درایوهای اشتراکی' : 'Shared drives');
        }
        const pickerOrigin =
          window.location?.ancestorOrigins && window.location.ancestorOrigins.length > 0
            ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
            : window.location?.origin || '';
        const builder = new pickerNs.PickerBuilder()
          .setAppId(appId)
          .setOAuthToken(token)
          .setLocale(isFa ? 'fa' : 'en')
          .setTitle(
            isFa
              ? 'پوشهٔ مقصد دموهای کلاب (مشخص‌شده در سکرت پروژه) را انتخاب کنید'
              : 'Select the configured Club demo archive folder'
          )
          .addView(myDriveFolderView)
          .addView(sharedDrivesFolderView)
          .setCallback((data) => {
            if (!data) return;
            if (data[pickerNs.Response.ACTION] === pickerNs.Action.PICKED) {
              const doc = Array.isArray(data[pickerNs.Response.DOCUMENTS]) ? data[pickerNs.Response.DOCUMENTS][0] : null;
              resolve(doc || null);
            } else if (data[pickerNs.Response.ACTION] === pickerNs.Action.CANCEL) {
              resolve(null);
            }
          });
        if (pickerOrigin && typeof builder.setOrigin === 'function') {
          builder.setOrigin(pickerOrigin);
        }
        if (pickerNs.Feature?.SUPPORT_DRIVES && typeof builder.enableFeature === 'function') {
          builder.enableFeature(pickerNs.Feature.SUPPORT_DRIVES);
        }
        const picker = builder.build();
        picker.setVisible(true);
      } catch (err) {
        reject(err);
      }
    });

    if (!pickedDoc?.id) {
      return false;
    }

    const pickedId = normalizeAdminDriveId(pickedDoc.id);
    const pickedName = String(pickedDoc.name || '').trim();
    const srv = adminDriveMem.serverCfg || {};
    const configuredIds = Array.from(
      new Set(
        [srv.targetFolderId, srv.rootFolderId, srv.demoFolderId, targetId]
          .map(normalizeAdminDriveId)
          .filter(Boolean)
      )
    );
    const pickedMatchesConfigured = configuredIds.includes(pickedId);

    const retryDelays = pickedMatchesConfigured ? [0, 500, 1200] : [0];
    let probe = null;
    for (const delayMs of retryDelays) {
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
      probe = await verifyAdminDriveTokenAndFolder(token);
      if (probe.ok || probe.readOnly) break;
    }

    if (probe?.ok) {
      state.lastSaveErrorCode = '';
      state.error = '';
      adminDriveMem.notice = tr(
        `Target folder "${probe.folderName || probe.folderId}" verified. Ready to archive Club demos.`,
        `دسترسی به پوشهٔ مقصد «${probe.folderName || probe.folderId}» تأیید شد. آمادهٔ ذخیرهٔ دموهای کلاب.`
      );
      adminDriveMem.noticeKind = 'ok';
      showToast(adminDriveMem.notice, 'ok');
      return true;
    }

    if (probe?.readOnly) {
      adminDriveMem.notice = tr(
        `Folder "${probe.folderName || pickedName || pickedId}" is read-only for the connected Google account. Connect with the folder owner account or grant Editor access.`,
        `پوشهٔ «${probe.folderName || pickedName || pickedId}» برای حساب گوگل متصل‌شده فقط‌خواندنی است. با حساب مالک پوشه وصل شوید یا دسترسی ویرایش (Editor) بدهید.`
      );
      adminDriveMem.noticeKind = 'warn';
      showToast(adminDriveMem.notice, 'err');
      return false;
    }

    if (pickedMatchesConfigured) {
      const diag = [
        probe?.status ? `HTTP ${probe.status}` : '',
        probe?.driveReason || '',
        probe?.error || '',
      ]
        .filter(Boolean)
        .join(' — ');
      adminDriveMem.notice = tr(
        `You selected the exact configured folder "${pickedName || pickedId}" (${pickedId}), but Google Drive API could not verify write access${diag ? ` (${diag})` : ''}. Wait a few seconds and try again, or verify the OAuth Client ID / Google Drive API in your Google Cloud project.`,
        `دقیقاً همان پوشهٔ سکرت «${pickedName || pickedId}» (${pickedId}) را انتخاب کردید، اما Google Drive API نتوانست دسترسی نوشتن را تأیید کند${diag ? ` (${diag})` : ''}. چند ثانیه صبر کنید و دوباره بزنید؛ اگر تکرار شد، فعال بودن Google Drive API و تطابق OAuth Client ID در پروژهٔ Google Cloud را بررسی کنید.`
      );
      adminDriveMem.noticeKind = 'warn';
      showToast(adminDriveMem.notice, 'err');
      return false;
    }

    const expectedIds = configuredIds.join(' / ') || targetId;
    adminDriveMem.notice = tr(
      `Picked "${pickedName || pickedId}" (${pickedId}), but the configured secret folder is ${expectedIds}. Please select the exact configured folder.`,
      `پوشهٔ انتخاب‌شده «${pickedName || pickedId}» (${pickedId}) با پوشهٔ ثبت‌شده در سکرت پروژه (${expectedIds}) فرق دارد. لطفاً دقیقاً همان پوشهٔ سکرت را انتخاب کنید.`
    );
    adminDriveMem.noticeKind = 'warn';
    showToast(adminDriveMem.notice, 'err');
    return false;
  } catch (err) {
    adminDriveMem.notice = err?.message || tr('Folder selection failed.', 'تأیید پوشه ناموفق بود.');
    adminDriveMem.noticeKind = 'warn';
    showToast(adminDriveMem.notice, 'err');
    return false;
  } finally {
    adminDriveMem.picking = false;
    render();
  }
}

function renderGoogleMarkSvg() {
  return `<svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path></svg>`;
}

function renderAdminDriveBarHtml() {
  const token = getAdminDriveToken();
  const connected = Boolean(token);
  const folderOk = connected && adminDriveMem.folderGranted;
  const needsPicker = connected && adminDriveMem.folderChecked && !adminDriveMem.folderGranted;
  const srv = adminDriveMem.serverCfg || {};
  const targetFolderId = getAdminDriveTargetFolderId();
  const folderUrl = srv.folderUrl || (targetFolderId ? `https://drive.google.com/drive/folders/${encodeURIComponent(targetFolderId)}` : '');

  const barCls = folderOk ? 'is-connected' : (needsPicker || adminDriveMem.noticeKind === 'warn' ? 'is-warn' : '');
  const badgeCls = folderOk ? 'admin-badge--ok' : (needsPicker ? 'admin-badge--warn' : 'admin-badge--muted');
  const badgeText = folderOk
    ? tr('Drive Connected', 'متصل به گوگل درایو')
    : needsPicker
      ? tr('Folder Approval Needed', 'نیاز به تأیید پوشهٔ مقصد')
      : connected
        ? tr('Drive Connected', 'متصل به گوگل درایو')
        : tr('Not Connected', 'متصل نیست');

  const subtitle = folderOk
    ? tr(
        `Uploads processed Club demo folders to "${adminDriveMem.folderName || adminDriveMem.folderId}".`,
        `پوشهٔ دموهای پردازش‌شده مستقیماً در «${adminDriveMem.folderName || adminDriveMem.folderId}» ذخیره می‌شود.`
      )
    : needsPicker
      ? tr(
          'Click "Select Target Folder" once and pick the configured Drive folder to grant write permission.',
          'یک‌بار روی «تأیید پوشهٔ مقصد» بزنید و همین پوشه را انتخاب کنید تا مجوز نوشتن فعال شود.'
        )
      : tr(
          'Reconnect Google Drive to archive processed Club 5v5 demo folders directly into the project secret folder.',
          'برای ذخیرهٔ پوشهٔ دموهای پردازش‌شده در پوشهٔ گوگل درایو مشخص‌شده در سکرت پروژه، به گوگل درایو متصل شوید.'
        );

  return `
    <div class="admin-drive-bar ${barCls}" data-admin-drive-bar>
      <div class="admin-drive-bar__info">
        <div class="admin-drive-bar__head">
          <strong>${esc(tr('Club Demo Google Drive', 'گوگل درایو دموهای کلاب'))}</strong>
          <span class="admin-badge ${badgeCls}">${esc(badgeText)}</span>
          ${connected && adminDriveMem.email ? `<span class="admin-muted dir-ltr">${esc(adminDriveMem.email)}</span>` : ''}
        </div>
        <div class="admin-muted">${esc(subtitle)}</div>
        ${targetFolderId ? `<div class="admin-muted">${esc(tr('Secret Folder ID:', 'شناسهٔ پوشهٔ مقصد:'))} <a class="admin-drive-folder-link dir-ltr" href="${esc(folderUrl)}" target="_blank" rel="noopener noreferrer">${esc(targetFolderId)}</a></div>` : ''}
        ${adminDriveMem.notice ? `<div class="admin-muted" style="color:${adminDriveMem.noticeKind === 'ok' ? 'var(--accent-lime, #c8f36b)' : '#fde68a'}">${esc(adminDriveMem.notice)}</div>` : ''}
      </div>
      <div class="admin-drive-bar__actions">
        ${connected ? `
          <button type="button" class="btn btn--${needsPicker ? 'primary' : 'outline'} btn--sm" data-admin-drive-pick ${adminDriveMem.picking || adminDriveMem.connecting ? 'disabled' : ''}>
            ${esc(adminDriveMem.picking ? tr('Opening Picker…', 'در حال باز کردن…') : tr('Select Target Folder', 'تأیید پوشهٔ مقصد'))}
          </button>
          <button type="button" class="btn btn--outline btn--sm" data-admin-drive-reconnect ${adminDriveMem.connecting || adminDriveMem.picking ? 'disabled' : ''}>
            ${esc(adminDriveMem.connecting ? tr('Reconnecting…', 'در حال اتصال…') : tr('Reconnect Drive', 'اتصال مجدد'))}
          </button>
          <button type="button" class="btn btn--ghost btn--sm" data-admin-drive-disconnect ${adminDriveMem.connecting || adminDriveMem.picking ? 'disabled' : ''}>
            ${esc(tr('Disconnect', 'قطع اتصال'))}
          </button>
        ` : `
          <button type="button" class="admin-google-btn" data-admin-drive-connect ${adminDriveMem.connecting ? 'disabled' : ''}>
            ${renderGoogleMarkSvg()}
            <span>${esc(adminDriveMem.connecting ? tr('Connecting…', 'در حال اتصال…') : tr('Reconnect Google Drive', 'اتصال / ریکانت به گوگل درایو'))}</span>
          </button>
        `}
      </div>
    </div>`;
}

function createEmptyStatRow(playerId = '', teamId = '') {
  return {
    playerId,
    teamId,
    kills: 0,
    deaths: 0,
    assists: 0,
    hs: 0,
    damage: 0,
    adr: 0,
    ef: 0,
    ud: 0,
    mvp: 0,
  };
}

function clearAdminDemoTimer() {
  if (adminDemoPollTimer) {
    clearTimeout(adminDemoPollTimer);
    adminDemoPollTimer = null;
  }
}

function resetMatchFormState({ discardServerDemo = false } = {}) {
  const prevJobId = state.demoJobId;
  clearAdminDemoTimer();
  adminDemoRunToken += 1;
  state.editingMatchId = '';
  state.matchDraftRows = [];
  state.matchFormDraft = null;
  state.inlineSeriesOpen = false;
  state.inlineSeriesName = '';
  state.inlineSeriesDesc = '';
  state.inlineSeriesBusy = false;
  state.demoJobId = '';
  state.demoFolderName = '';
  state.demoPlayerMap = {};
  state.demoBusy = false;
  state.demoError = '';
  state.demoProgressPct = 0;
  state.demoProgressDetail = '';
  state.demoUrl = '';
  state.demoPreview = null;
  state.demoRowMappings = [];
  state.ocrBusy = false;
  state.ocrError = '';
  state.ocrWarnings = [];
  state.ocrDetectedPages = null;
  state.ocr1Name = '';
  state.ocr2Name = '';
  adminOcrFile1 = null;
  adminOcrFile2 = null;
  if (discardServerDemo && prevJobId && state.pin) {
    void apiJson('/api/demo/discard', {
      method: 'POST',
      body: JSON.stringify({ pin: state.pin, jobId: prevJobId }),
    }).catch(() => {});
  }
}

function normNameForMatch(s) {
  return String(s || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/\u064a/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .replace(/[آأإٱ]/g, 'آ')
    .replace(/[ةۀ]/g, 'ه')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ی')
    .replace(/[Ξξ]/g, 'e')
    .replace(/[Λλ]/g, 'a')
    .replace(/[Øø]/g, 'o')
    .replace(/[Đđ]/g, 'd')
    .replace(/[Łł]/g, 'l')
    .replace(/ß/g, 'ss')
    .replace(/[ΑАαа]/g, 'a')
    .replace(/[ΒВβ]/g, 'b')
    .replace(/[ΕЕεе]/g, 'e')
    .replace(/[ОоΟο]/g, 'o')
    .replace(/[РрΡρ]/g, 'p')
    .replace(/[СсϹϲ]/g, 'c')
    .replace(/[ТтΤτ]/g, 't')
    .replace(/[ХхΧχ]/g, 'x')
    .replace(/[ΙІіι]/g, 'i')
    .replace(/[ΚКкκ]/g, 'k')
    .replace(/[ΜМмμ]/g, 'm')
    .replace(/[ΗНη]/g, 'h')
    .replace(/[Νν]/g, 'n')
    .replace(/[Ѕѕ]/g, 's')
    .replace(/[ΥУуυ]/g, 'y')
    .replace(/[Ζζ]/g, 'z')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^[\[\(\{][^\]\)\}]+[\]\)\}]\s*/, '')
    .replace(/^(?:dr|cpt|captain|general|gen|mr|mrs|ms|pro|col|sgt|lt|sir|lord|king|mvp|ttv|yt)[._\s-]+/i, '')
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, '')
    .trim();
}

function splitClientNameParts(name) {
  const raw = String(name || '').trim();
  if (!raw) return [];
  const out = [raw];
  raw.split(/[\/|()\[\]{}\-—–:]+/).forEach((seg) => {
    const t = seg.trim();
    if (t && !out.includes(t)) out.push(t);
  });
  return out;
}

function transliteratePersianClient(str) {
  const map = {
    'آ': 'a', 'ا': 'a', 'ب': 'b', 'پ': 'p', 'ت': 't', 'ط': 't', 'ث': 's', 'س': 's', 'ص': 's',
    'ج': 'j', 'چ': 'ch', 'ح': 'h', 'ه': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'z', 'ز': 'z', 'ض': 'z',
    'ظ': 'z', 'ر': 'r', 'ژ': 'zh', 'ش': 'sh', 'ع': 'a', 'غ': 'gh', 'ق': 'gh', 'ف': 'f', 'ک': 'k',
    'گ': 'g', 'ل': 'l', 'م': 'm', 'ن': 'n', 'و': 'o', 'ی': 'i',
  };
  let out = '';
  for (const ch of String(str || '')) out += map[ch] !== undefined ? map[ch] : ch;
  return out;
}

function phoneticSkeletonClient(raw) {
  let s = transliteratePersianClient(String(raw || '')).toLowerCase().replace(/[^a-z]+/g, '');
  if (!s) return '';
  s = s.replace(/^io|^iu|^ia|^ie|^ye/, 'y').replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/gh|qu|q/g, 'g').replace(/w/g, 'v').replace(/z/g, 's').replace(/ei|ie|ee|ea|ey|ai|ay|y/g, 'i').replace(/oo|ou|u/g, 'o').replace(/(.)\1+/g, '$1');
  if (s.length <= 2) return s;
  const merged = (s[0] + s.slice(1).replace(/[aeiou]/g, '')).replace(/(.)\1+/g, '$1');
  return merged.length >= 3 ? merged.replace(/^[aeiou]/, 'a') : merged;
}

function findMatchingClubPlayerId(rawNames, players = [], excludedIds = null) {
  const namesList = (Array.isArray(rawNames) ? rawNames : [rawNames]).filter(Boolean);
  const candTokens = Array.from(new Set(namesList.flatMap(splitClientNameParts).map(normNameForMatch).filter((x) => x.length >= 2)));
  if (!candTokens.length || !Array.isArray(players) || !players.length) return '';
  const candStems = candTokens.map((t) => t.replace(/(?:\d+(?:st|nd|rd|th)?)$/i, '')).filter((x) => x.length >= 3);
  const candSkels = candTokens.map(phoneticSkeletonClient).filter((x) => x.length >= 3);
  const available = players.filter((p) => p?.id && !(excludedIds && excludedIds.has(String(p.id))));

  const profiles = available.map((p) => {
    const rawParts = [
      ...splitClientNameParts(p?.name),
      ...splitClientNameParts(p?.username),
      ...(Array.isArray(p?.aliases) ? p.aliases.flatMap(splitClientNameParts) : []),
    ];
    const tokens = Array.from(new Set(rawParts.map(normNameForMatch).filter((x) => x.length >= 2)));
    const stems = tokens.map((t) => t.replace(/(?:\d+(?:st|nd|rd|th)?)$/i, '')).filter((x) => x.length >= 3);
    const skels = tokens.map(phoneticSkeletonClient).filter((x) => x.length >= 3);
    return { id: String(p.id), tokens, stems, skels };
  });

  // Pass 1: exact normalized token match (name / username / alias)
  for (const t of candTokens) {
    const hit = profiles.find((sp) => sp.tokens.includes(t));
    if (hit) return hit.id;
  }
  // Pass 2: ordinal/digit-stripped stem match
  for (const st of candStems) {
    const hit = profiles.find((sp) => sp.stems.includes(st));
    if (hit) return hit.id;
  }
  // Pass 3: partial containment (>=4 chars or >=70% overlap)
  for (const c of [...candTokens, ...candStems]) {
    if (c.length < 3) continue;
    const hit = profiles.find((sp) => sp.tokens.some((p) => p.length >= 3 && (p.includes(c) || c.includes(p)) && (Math.min(c.length, p.length) >= 4 || Math.min(c.length, p.length) / Math.max(c.length, p.length) >= 0.7)));
    if (hit) return hit.id;
  }
  // Pass 4: Persian <-> Latin phonetic skeleton match
  for (const sk of candSkels) {
    const hit = profiles.find((sp) => sp.skels.includes(sk));
    if (hit) return hit.id;
  }
  return '';
}

function getDemoMatchBadge(source, isMapped) {
  if (!isMapped) {
    return { cls: 'admin-badge--warn', label: tr('Manual pick', 'انتخاب دستی') };
  }
  if (source === 'steamid') {
    return { cls: 'admin-badge--ok', label: tr('SteamID', 'استیم') };
  }
  if (source === 'exact_name' || source === 'exact_alias' || source === 'exact_part') {
    return { cls: 'admin-badge--ok', label: tr('Auto exact', 'تطبیق دقیق') };
  }
  if (source === 'partial' || source === 'fuzzy') {
    return { cls: 'admin-badge--muted', label: tr('Auto similar', 'تطبیق مشابه') };
  }
  return { cls: 'admin-badge--ok', label: tr('Matched', 'تطبیق‌یافته') };
}

const MAP_CANONICAL_ALIASES = Object.freeze({
  dust2: 'dust2',
  dustii: 'dust2',
  dusttwo: 'dust2',
  'داست2': 'dust2',
  'داستدو': 'dust2',
  'داست': 'dust2',
  mirage: 'mirage',
  'میراژ': 'mirage',
  inferno: 'inferno',
  'اینفرنو': 'inferno',
  nuke: 'nuke',
  'نیوک': 'nuke',
  overpass: 'overpass',
  'اورپس': 'overpass',
  'اورپاس': 'overpass',
  ancient: 'ancient',
  'انشنت': 'ancient',
  anubis: 'anubis',
  'آنوبیس': 'anubis',
  'انوبیس': 'anubis',
  train: 'train',
  'ترین': 'train',
  vertigo: 'vertigo',
  'ورتیگو': 'vertigo',
  cache: 'cache',
  'کش': 'cache',
});

function canonicalMapSlug(rawMapName) {
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const base = String(rawMapName || '')
    .replace(/^.*[/\\]/, '')
    .replace(/\.bsp$/i, '')
    .replace(/\u064a/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .replace(/[۰-۹]/g, (ch) => String(persianDigits.indexOf(ch)))
    .replace(/[٠-٩]/g, (ch) => String(arabicDigits.indexOf(ch)))
    .toLowerCase()
    .trim()
    .replace(/^(?:de_|cs_|ar_|map[-_])/, '');
  const compact = base.replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
  if (!compact) return '';
  if (MAP_CANONICAL_ALIASES[compact]) return MAP_CANONICAL_ALIASES[compact];
  for (const [aliasKey, canon] of Object.entries(MAP_CANONICAL_ALIASES)) {
    if (aliasKey.length >= 3 && compact.includes(aliasKey)) {
      return canon;
    }
  }
  return compact;
}

export function findMatchingMapId(rawMapName, maps = []) {
  const needle = canonicalMapSlug(rawMapName);
  if (!needle) return '';
  for (const m of maps) {
    if (!m || m.id == null) continue;
    const candName = canonicalMapSlug(m.name);
    const candId = canonicalMapSlug(m.id);
    if ((candName && candName === needle) || (candId && candId === needle)) {
      return String(m.id);
    }
  }
  for (const m of maps) {
    if (!m || m.id == null) continue;
    const candName = canonicalMapSlug(m.name);
    if (candName && (candName.includes(needle) || needle.includes(candName))) {
      return String(m.id);
    }
  }
  return '';
}

function getOrientedDemoScores(preview, mappings = [], t1 = '', t2 = '') {
  const rawScore1 = Number(preview?.group1Score ?? preview?.team1Score ?? 0);
  const rawScore2 = Number(preview?.group2Score ?? preview?.team2Score ?? 0);
  let forwardScoreVotes = 0;
  let swapScoreVotes = 0;
  const players = Array.isArray(preview?.players) ? preview.players : [];
  players.forEach((p, idx) => {
    const mp = mappings[idx] || {};
    const teamId = String(mp.teamId || (Number(p?.group) === 2 ? t2 : t1));
    if (Number(p?.group) === 2) {
      if (teamId === t2) forwardScoreVotes += 1;
      else if (teamId === t1) swapScoreVotes += 1;
    } else {
      if (teamId === t1) forwardScoreVotes += 1;
      else if (teamId === t2) swapScoreVotes += 1;
    }
  });
  const shouldSwapScores = swapScoreVotes > forwardScoreVotes;
  return {
    score1: shouldSwapScores ? rawScore2 : rawScore1,
    score2: shouldSwapScores ? rawScore1 : rawScore2,
  };
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function detectInitialLocale() {
  try {
    const urlLang = new URLSearchParams(globalThis.location?.search || '').get('locale');
    if (urlLang === 'fa' || urlLang === 'en') return urlLang;
    const langs = Array.isArray(globalThis.navigator?.languages) && globalThis.navigator.languages.length
      ? globalThis.navigator.languages
      : [globalThis.navigator?.language || 'en'];
    for (const raw of langs) {
      if (String(raw || '').toLowerCase().startsWith('fa')) return 'fa';
      if (String(raw || '').toLowerCase().startsWith('en')) return 'en';
    }
  } catch {}
  return 'en';
}

function tr(en, fa) {
  return state.locale === 'fa' ? fa : en;
}

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeImgUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('/assets/')) return s;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(s)) return s;
  return '';
}

function fmtDate(raw) {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return esc(raw);
  return d.toISOString().slice(0, 10);
}

function syncDocDir() {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.lang = state.locale;
  document.documentElement.dir = state.locale === 'fa' ? 'rtl' : 'ltr';
}

function showToast(message, kind = 'ok') {
  const root = document.getElementById('admin-toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `admin-toast ${kind === 'err' ? 'admin-toast--err' : 'admin-toast--ok'}`;
  el.textContent = String(message || '');
  root.appendChild(el);
  setTimeout(() => {
    try { el.remove(); } catch {}
  }, 3400);
}

function showConfirm({ title, body, confirmLabel, onConfirm }) {
  const root = document.getElementById('admin-modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="admin-modal-backdrop" data-admin-modal-close>
      <div class="admin-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h3 class="admin-card-title">${esc(title)}</h3>
        <p class="admin-muted" style="margin:0">${esc(body)}</p>
        <div class="admin-form-actions">
          <button type="button" class="btn btn--sm admin-btn-danger" data-admin-modal-ok>${esc(confirmLabel)}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-admin-modal-close>${esc(tr('Cancel', 'انصراف'))}</button>
        </div>
      </div>
    </div>`;
  const close = () => { root.innerHTML = ''; };
  root.querySelectorAll('[data-admin-modal-close]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (e.target === btn || btn.tagName === 'BUTTON') close();
    });
  });
  root.querySelector('[data-admin-modal-ok]')?.addEventListener('click', async () => {
    close();
    await onConfirm?.();
  });
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
      'X-CS2-Locale': state.locale,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const msg = json?.error || json?.message || `HTTP ${res.status}`;
    const err = new Error(String(msg));
    err.status = res.status;
    if (json?.code) err.code = String(json.code);
    throw err;
  }
  return json;
}

function normalizeData(raw) {
  return {
    players: Array.isArray(raw?.players) ? raw.players : [],
    teams: Array.isArray(raw?.teams) ? raw.teams : [],
    maps: Array.isArray(raw?.maps) ? raw.maps : [],
    categories: Array.isArray(raw?.categories) ? raw.categories : [],
    matches: Array.isArray(raw?.matches) ? raw.matches : [],
    rounds: Array.isArray(raw?.rounds) ? raw.rounds : [],
    medals: Array.isArray(raw?.medals) ? raw.medals : [],
  };
}

function indexById(arr) {
  const map = new Map();
  for (const item of arr || []) {
    if (item && item.id != null) map.set(String(item.id), item);
  }
  return map;
}

function renderLangSwitchHtml() {
  return `
    <div class="admin-lang-switch" role="group" aria-label="Language">
      <button type="button" class="admin-lang-btn ${state.locale === 'en' ? 'is-active' : ''}" data-admin-locale="en">EN</button>
      <button type="button" class="admin-lang-btn ${state.locale === 'fa' ? 'is-active' : ''}" data-admin-locale="fa">FA</button>
    </div>`;
}

export function renderAdminLoginHtml({ error = '', busy = false } = {}) {
  return `
    <main class="admin-gate">
      <section class="admin-gate-card" aria-label="${esc(tr('Admin sign in', 'ورود مدیریت'))}">
        <div class="admin-brand-row">
          <a class="admin-brand" href="/">
            <img src="/assets/seo/brand-logo-128.webp" alt="" width="34" height="34">
            <span class="admin-brand-title">MatchMind CS2</span>
            <span class="admin-brand-badge">${esc(tr('Admin', 'مدیریت'))}</span>
          </a>
          ${renderLangSwitchHtml()}
        </div>
        <div>
          <h1 class="admin-gate-title">${esc(tr('Admin Console', 'کنسول مدیریت'))}</h1>
          <p class="admin-gate-sub">${esc(tr('Enter the server-configured admin PIN to manage matches, players, teams, maps, and series. The PIN stays strictly in memory.', 'برای مدیریت بازی‌ها، بازیکنان، تیم‌ها، مپ‌ها و سریزها پین مدیریت سرور را وارد کنید. پین فقط در حافظهٔ موقت نگهداری می‌شود.'))}</p>
        </div>
        ${error ? `<div class="admin-error-box" role="alert">${esc(error)}</div>` : ''}
        <form class="admin-gate-form" id="admin-login-form" autocomplete="off">
          <div class="admin-field">
            <label for="admin-pin-input">${esc(tr('Admin PIN', 'پین مدیریت'))}</label>
            <input id="admin-pin-input" name="pin" type="password" inputmode="text" class="admin-input" required placeholder="••••" autocomplete="off">
          </div>
          <button type="submit" class="btn btn--primary" ${busy ? 'disabled' : ''}>
            ${esc(busy ? tr('Verifying…', 'در حال بررسی…') : tr('Unlock Console', 'باز کردن کنسول'))}
          </button>
        </form>
        <a href="/lobby" class="btn btn--ghost btn--sm" style="align-self:flex-start">${esc(tr('← Back to 5v5 Showcase', 'بازگشت به ویترین ۵v۵ ←'))}</a>
      </section>
    </main>`;
}

function renderMatchesTab(data) {
  const mapMap = indexById(data.maps);
  const teamMap = indexById(data.teams);
  const catMap = indexById(data.categories);
  const editing = state.editingMatchId
    ? data.matches.find((m) => String(m.id) === String(state.editingMatchId)) || null
    : null;
  const draft = state.matchFormDraft || null;

  const teamOptions = (selected) => data.teams
    .map((t) => `<option value="${esc(t.id)}" ${String(t.id) === String(selected || '') ? 'selected' : ''}>${esc(t.name)}</option>`)
    .join('');
  const mapOptions = (selected) => data.maps
    .map((m) => `<option value="${esc(m.id)}" ${String(m.id) === String(selected || '') ? 'selected' : ''}>${esc(m.name)}</option>`)
    .join('');
  const catOptions = (selected) => `<option value="">${esc(tr('— None —', '— بدون سریز —'))}</option>` + data.categories
    .map((c) => `<option value="${esc(c.id)}" ${String(c.id) === String(selected || '') ? 'selected' : ''}>${esc(c.name)}</option>`)
    .join('');
  const playerOptions = (selected, allowBlank = false) =>
    (allowBlank ? `<option value="">${esc(tr('— Unmapped —', '— بدون نگاشت —'))}</option>` : '') +
    data.players
      .map((p) => `<option value="${esc(p.id)}" ${String(p.id) === String(selected || '') ? 'selected' : ''}>${esc(p.name)}</option>`)
      .join('');

  const dateVal = draft?.date
    ? String(draft.date).slice(0, 10)
    : (editing?.date ? String(editing.date).slice(0, 10) : new Date().toISOString().slice(0, 10));
  const selectedMapId = (draft?.mapId && mapMap.has(String(draft.mapId)))
    ? draft.mapId
    : (editing?.mapId ?? data.maps[0]?.id ?? '');
  const selectedTeam1Id = draft?.team1Id ?? editing?.team1Id ?? data.teams[0]?.id ?? '';
  const selectedTeam2Id = draft?.team2Id ?? editing?.team2Id ?? data.teams[1]?.id ?? data.teams[0]?.id ?? '';
  const score1Val = draft?.score1 ?? editing?.score1 ?? 13;
  const score2Val = draft?.score2 ?? editing?.score2 ?? 0;
  const selectedCatId = draft?.categoryId ?? editing?.categoryId ?? '';
  const notesVal = draft?.notes ?? editing?.notes ?? '';

  const numCell = (field, label, val, { step = '1', max = '' } = {}) => `
    <div class="admin-stat-cell">
      <span class="admin-stat-cell__lbl">${esc(label)}</span>
      <input class="admin-input" type="number" min="0" ${max ? `max="${esc(max)}"` : ''} step="${esc(step)}" data-stat-field="${esc(field)}" value="${esc(val ?? 0)}" placeholder="${esc(label)}" title="${esc(label)}" aria-label="${esc(label)}">
    </div>`;

  const statRowsHtml = state.matchDraftRows.map((row, idx) => `
    <div class="admin-stat-row" data-stat-idx="${idx}">
      <div class="admin-stat-cell admin-stat-cell--wide">
        <span class="admin-stat-cell__lbl">${esc(tr('Player', 'بازیکن'))}</span>
        <select class="admin-select" data-stat-field="playerId" aria-label="${esc(tr('Player', 'بازیکن'))}">${playerOptions(row.playerId)}</select>
      </div>
      <div class="admin-stat-cell admin-stat-cell--wide">
        <span class="admin-stat-cell__lbl">${esc(tr('Team', 'تیم'))}</span>
        <select class="admin-select" data-stat-field="teamId" aria-label="${esc(tr('Team', 'تیم'))}">${teamOptions(row.teamId)}</select>
      </div>
      ${numCell('kills', 'K', row.kills)}
      ${numCell('deaths', 'D', row.deaths)}
      ${numCell('assists', 'A', row.assists)}
      ${numCell('hs', 'HS%', row.hs, { max: '100' })}
      ${numCell('damage', 'DMG', row.damage)}
      ${numCell('adr', 'ADR', row.adr, { step: '0.1' })}
      ${numCell('ef', 'EF', row.ef)}
      ${numCell('ud', 'UD', row.ud)}
      ${numCell('mvp', 'MVP', row.mvp)}
      <button type="button" class="btn btn--ghost btn--sm" data-remove-stat="${idx}" title="${esc(tr('Remove row', 'حذف ردیف'))}">×</button>
    </div>`).join('');

  const demoPreviewPlayers = Array.isArray(state.demoPreview?.players) ? state.demoPreview.players : [];
  const demoMatchedCount = demoPreviewPlayers.filter((_, idx) => Boolean(state.demoRowMappings[idx]?.sitePlayerId)).length;
  const demoUnmatchedCount = demoPreviewPlayers.length - demoMatchedCount;
  const demoMappingHtml = demoPreviewPlayers.length
    ? `
      <div class="admin-card-head">
        <div>
          <strong>${esc(tr('Extracted Match Ready', 'دمو استخراج شد و آمادهٔ ثبت است'))}:</strong>
          <span class="dir-ltr"> ${esc(state.demoPreview.mapName || 'CS2')} (${esc(state.demoPreview.group1Score ?? 0)} : ${esc(state.demoPreview.group2Score ?? 0)})</span>
          <div class="admin-demo-match-meta">
            <span class="admin-badge ${demoUnmatchedCount === 0 ? 'admin-badge--ok' : 'admin-badge--warn'}">
              ${esc(demoUnmatchedCount === 0
                ? tr(`All ${demoMatchedCount}/${demoPreviewPlayers.length} club players auto-matched`, `هر ${demoMatchedCount} از ${demoPreviewPlayers.length} بازیکن کلاب خودکار تطبیق یافت`)
                : tr(`${demoMatchedCount}/${demoPreviewPlayers.length} auto-matched · ${demoUnmatchedCount} need manual selection`, `${demoMatchedCount} از ${demoPreviewPlayers.length} تطبیق خودکار · ${demoUnmatchedCount} نیازمند انتخاب دستی`))}
            </span>
          </div>
          <div class="admin-muted">${esc(tr('Auto-matched by SteamID, username & club name. Review if needed, then click Apply to fill the scoreboard form.', 'تطبیق خودکار بر اساس نام کاربری کلاب، نام بازیکن و SteamID انجام شد؛ در صورت نیاز بازبینی و سپس روی «انتقال به فرم» بزنید.'))}</div>
        </div>
        <div class="admin-row-actions">
          <button type="button" class="btn btn--primary btn--sm" data-apply-demo-preview>${esc(tr('Apply to Form', 'انتقال به فرم مسابقه'))}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-discard-demo>${esc(tr('Discard Demo', 'حذف دمو'))}</button>
        </div>
      </div>
      <div class="admin-demo-map-list">
        ${demoPreviewPlayers.map((p, idx) => {
          const mapEntry = state.demoRowMappings[idx] || {};
          const pName = String(p.displayName || p.name || p.steamid || `Player ${idx + 1}`);
          const kda = `${p.kills ?? 0}/${p.deaths ?? 0}/${p.assists ?? 0} · ADR ${p.adr ?? 0} · DMG ${p.damage ?? 0}`;
          const grpLbl = Number(p.group) === 2 ? tr('T2', 'تیم ۲') : tr('T1', 'تیم ۱');
          const badge = getDemoMatchBadge(mapEntry.matchSource || p.matchSource, Boolean(mapEntry.sitePlayerId));
          return `
            <div class="admin-demo-map-row${mapEntry.sitePlayerId ? '' : ' is-unmatched'}" data-demo-map-idx="${idx}">
              <div>
                <div class="admin-demo-match-meta">
                  <strong class="dir-ltr">${esc(pName)}</strong>
                  <span class="admin-badge ${badge.cls}">${esc(badge.label)}</span>
                </div>
                <div class="admin-muted dir-ltr">${esc(`${grpLbl} · ${kda}`)}</div>
              </div>
              <select class="admin-select" data-demo-map-field="sitePlayerId" aria-label="${esc(tr('Club player', 'بازیکن کلاب'))}">${playerOptions(mapEntry.sitePlayerId || '', true)}</select>
              <select class="admin-select" data-demo-map-field="teamId" aria-label="${esc(tr('Team', 'تیم'))}">${teamOptions(mapEntry.teamId || (Number(p.group) === 2 ? selectedTeam2Id : selectedTeam1Id))}</select>
              <span class="admin-badge admin-badge--muted dir-ltr">HS ${esc(p.hs ?? 0)}% · MVP ${esc(p.mvp ?? 0)}</span>
            </div>`;
        }).join('')}
      </div>`
    : '';

  const importerPanelHtml = state.matchEntryMode === 'demo'
    ? `
      <div class="admin-import-box">
        <div class="admin-card-head">
          <div>
            <strong>${esc(tr('Import CS2 Demo (.dem / .dem.bz2) or Replay URL', 'آپلود فایل دمو (.dem / .dem.bz2) یا لینک دانلود استیم'))}</strong>
            <div class="admin-muted">${esc(tr('Extracts full match stats, radar replay & economy data, then maps players to your club match.', 'تمام آمار، رادار دوبعدی و اکونومی بازی استخراج می‌شود و بازیکنان به کلاب متصل می‌شوند.'))}</div>
          </div>
          ${state.demoBusy ? `<button type="button" class="btn btn--sm admin-btn-danger" data-cancel-demo>${esc(tr('Cancel', 'لغو پردازش'))}</button>` : ''}
        </div>
        ${renderAdminDriveBarHtml()}
        ${state.demoError ? `<div class="admin-error-box" role="alert">${esc(state.demoError)}</div>` : ''}
        ${!state.demoPreview ? `
          <div class="admin-form-row">
            <div class="admin-field">
              <label for="admin-demo-file">${esc(tr('Demo File (.dem or .dem.bz2)', 'فایل دمو (.dem یا .dem.bz2)'))}</label>
              <input id="admin-demo-file" type="file" accept=".dem,.bz2" class="admin-input" ${state.demoBusy ? 'disabled' : ''}>
            </div>
            <div class="admin-field">
              <label for="admin-demo-url">${esc(tr('Direct Steam / Replay URL', 'لینک مستقیم فایل دمو استیم'))}</label>
              <div class="admin-inline-row">
                <input id="admin-demo-url" type="url" dir="ltr" class="admin-input" placeholder="https://replay*.valve.net/...dem.bz2" value="${esc(state.demoUrl || '')}" ${state.demoBusy ? 'disabled' : ''}>
                <button type="button" class="btn btn--outline btn--sm" data-run-demo-url ${state.demoBusy ? 'disabled' : ''}>${esc(tr('Fetch & Parse', 'دانلود و پردازش'))}</button>
              </div>
            </div>
          </div>` : ''}
        ${(state.demoBusy || state.demoProgressPct > 0 || state.demoProgressDetail) && !state.demoPreview ? `
          <div class="admin-field">
            <div class="admin-card-head">
              <span class="admin-muted">${esc(state.demoProgressDetail || tr('Processing…', 'در حال پردازش…'))}</span>
              <span class="admin-badge admin-badge--ok dir-ltr">${esc(Math.round(state.demoProgressPct || 0))}%</span>
            </div>
            <div class="admin-progress-track">
              <div class="admin-progress-fill ${state.demoError ? 'is-error' : ''}" style="width:${Math.max(2, Math.min(100, Math.round(state.demoProgressPct || 0)))}%"></div>
            </div>
          </div>` : ''}
        ${demoMappingHtml}
      </div>`
    : state.matchEntryMode === 'ocr'
      ? `
        <div class="admin-import-box">
          <div>
            <strong>${esc(tr('Import from 1 or 2 Scoreboard Screenshots', 'استخراج آمار از ۱ یا ۲ عکس اسکوربورد انتهای بازی'))}</strong>
            <div class="admin-muted">${esc(tr('Upload both Standard (K/D/A, HS%, DMG) and Cycle Stats (MVP, UD, EF, ADR, DMG) screenshots in any order to fill all columns automatically.', 'هر دو صفحه اسکوربورد (صفحه اصلی و Cycle stats) را به هر ترتیبی آپلود کنید تا تمام ستون‌های بازیکنان به‌صورت خودکار پر شوند.'))}</div>
          </div>
          ${state.ocrError ? `<div class="admin-error-box" role="alert">${esc(state.ocrError)}</div>` : ''}
          ${state.ocrWarnings?.length ? `<div class="admin-warn-box">${state.ocrWarnings.map((w) => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
          <div class="admin-ocr-grid">
            <div class="admin-ocr-slot">
              <label for="admin-ocr-file-1"><strong>${esc(tr('Page 1 — Standard (K/D/A, HS%, DMG)', 'صفحه ۱ — اصلی (K/D/A, HS%, DMG)'))}</strong></label>
              <input id="admin-ocr-file-1" type="file" accept="image/png,image/jpeg,image/webp" class="admin-input" ${state.ocrBusy ? 'disabled' : ''}>
              <span class="admin-muted">${esc(state.ocr1Name || tr('Required or swap with Page 2', 'تصویر اول اسکوربورد'))}</span>
            </div>
            <div class="admin-ocr-slot">
              <label for="admin-ocr-file-2"><strong>${esc(tr('Page 2 — Cycle stats (MVP, UD, EF, ADR)', 'صفحه ۲ — Cycle stats (MVP, UD, EF, ADR)'))}</strong></label>
              <input id="admin-ocr-file-2" type="file" accept="image/png,image/jpeg,image/webp" class="admin-input" ${state.ocrBusy ? 'disabled' : ''}>
              <span class="admin-muted">${esc(state.ocr2Name || tr('Optional second screenshot', 'تصویر دوم اسکوربورد (اختیاری)'))}</span>
            </div>
          </div>
          <div class="admin-form-actions">
            <button type="button" class="btn btn--primary btn--sm" data-run-admin-ocr ${state.ocrBusy ? 'disabled' : ''}>
              ${esc(state.ocrBusy ? tr('Analyzing screenshots…', 'در حال خواندن اسکوربورد…') : tr('Analyze & Fill Scoreboard', 'تحلیل عکس‌ها و پر کردن فرم'))}
            </button>
            ${state.ocrDetectedPages ? `<span class="admin-badge admin-badge--ok">${esc(
              [
                state.ocrDetectedPages.standard ? tr('Standard ✓', 'صفحه اصلی ✓') : '',
                state.ocrDetectedPages.cycleStats ? tr('Cycle stats ✓', 'Cycle stats ✓') : '',
              ].filter(Boolean).join(' · ') || tr('Partial read', 'خوانش ناقص')
            )}</span>` : ''}
          </div>
        </div>`
      : '';

  const attachedDemoBannerHtml = state.demoJobId
    ? `
      <div class="admin-attached-banner">
        <div>
          <strong>${esc(tr('Demo Archive Attached', 'فایل دمو به این مسابقه پیوست شد'))}:</strong>
          <span class="dir-ltr"> ${esc(state.demoFolderName || state.demoJobId)}</span>
          <span class="admin-muted"> — ${esc(tr('Will be archived when you save the match.', 'با زدن دکمه ثبت مسابقه، دمو هم همراه آن آرشیو می‌شود.'))}</span>
        </div>
        <button type="button" class="btn btn--ghost btn--sm" data-discard-demo>${esc(tr('Remove Demo', 'حذف پیوست دمو'))}</button>
      </div>
      ${state.matchEntryMode !== 'demo' ? renderAdminDriveBarHtml() : ''}`
    : '';

  const inlineSeriesHtml = state.inlineSeriesOpen
    ? `
      <div class="admin-inline-series-box">
        <div class="admin-form-row">
          <div class="admin-field">
            <label for="inline-series-name">${esc(tr('New Series Name', 'نام سریز جدید'))}</label>
            <input id="inline-series-name" maxlength="80" class="admin-input" value="${esc(state.inlineSeriesName)}" placeholder="${esc(tr('e.g. Week 12 Finals', 'مثلاً هفته ۱۲'))}">
          </div>
          <div class="admin-field">
            <label for="inline-series-desc">${esc(tr('Description (optional)', 'توضیحات (اختیاری)'))}</label>
            <input id="inline-series-desc" maxlength="300" class="admin-input" value="${esc(state.inlineSeriesDesc)}" placeholder="${esc(tr('Optional note', 'یادداشت کوتاه'))}">
          </div>
        </div>
        <div class="admin-form-actions">
          <button type="button" class="btn btn--primary btn--sm" data-save-inline-series ${state.inlineSeriesBusy ? 'disabled' : ''}>
            ${esc(state.inlineSeriesBusy ? tr('Creating…', 'در حال ساخت…') : tr('Create & Select', 'ساخت و انتخاب'))}
          </button>
          <button type="button" class="btn btn--ghost btn--sm" data-cancel-inline-series>${esc(tr('Cancel', 'انصراف'))}</button>
        </div>
      </div>`
    : '';

  const rowsHtml = data.matches
    .slice()
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .map((m) => {
      const t1 = teamMap.get(String(m.team1Id))?.name || m.team1Name || '—';
      const t2 = teamMap.get(String(m.team2Id))?.name || m.team2Name || '—';
      const mp = mapMap.get(String(m.mapId))?.name || m.mapName || '—';
      const cat = catMap.get(String(m.categoryId))?.name || '—';
      return `
        <tr>
          <td class="dir-ltr">${esc(fmtDate(m.date))}</td>
          <td class="dir-ltr">${esc(mp)}</td>
          <td>${esc(t1)} <span class="admin-muted">vs</span> ${esc(t2)}</td>
          <td class="num dir-ltr">${esc(m.score1 ?? 0)} : ${esc(m.score2 ?? 0)}</td>
          <td>${esc(cat)}</td>
          <td>
            <div class="admin-row-actions">
              <button type="button" class="btn btn--outline btn--sm" data-edit-match="${esc(m.id)}">${esc(tr('Edit', 'ویرایش'))}</button>
              <button type="button" class="btn btn--sm admin-btn-danger" data-delete-type="matches" data-delete-id="${esc(m.id)}" data-delete-label="${esc(`${mp} ${m.score1 ?? 0}:${m.score2 ?? 0}`)}">${esc(tr('Delete', 'حذف'))}</button>
            </div>
          </td>
        </tr>`;
    }).join('');

  return `
    <div class="admin-grid admin-grid--stacked">
      <section class="admin-card">
        <div class="admin-card-head">
          <h2 class="admin-card-title">${esc(editing ? tr('Edit Match', 'ویرایش مسابقه') : tr('New Match', 'ثبت مسابقه جدید'))}</h2>
          <div class="admin-row-actions">
            <div class="admin-mode-tabs" role="tablist" aria-label="${esc(tr('Match entry method', 'روش ثبت مسابقه'))}">
              <button type="button" role="tab" aria-selected="${state.matchEntryMode === 'manual' ? 'true' : 'false'}" class="admin-mode-tab ${state.matchEntryMode === 'manual' ? 'is-active' : ''}" data-match-mode="manual">${esc(tr('Manual Entry', 'ورود دستی'))}</button>
              <button type="button" role="tab" aria-selected="${state.matchEntryMode === 'demo' ? 'true' : 'false'}" class="admin-mode-tab ${state.matchEntryMode === 'demo' ? 'is-active' : ''}" data-match-mode="demo">${esc(tr('Demo File / URL', 'آپلود دمو / لینک'))}</button>
              <button type="button" role="tab" aria-selected="${state.matchEntryMode === 'ocr' ? 'true' : 'false'}" class="admin-mode-tab ${state.matchEntryMode === 'ocr' ? 'is-active' : ''}" data-match-mode="ocr">${esc(tr('Scoreboard Photos (1–2)', 'اسکرین‌شات اسکوربورد (۱ یا ۲ عکس)'))}</button>
            </div>
            ${editing ? `<button type="button" class="btn btn--ghost btn--sm" data-cancel-edit="matches">${esc(tr('Cancel', 'انصراف'))}</button>` : ''}
          </div>
        </div>

        ${importerPanelHtml}
        ${attachedDemoBannerHtml}

        <form class="admin-form" id="admin-match-form">
          <input type="hidden" name="id" value="${esc(editing?.id || '')}">
          <div class="admin-form-grid-3">
            <div class="admin-field">
              <label for="m-date">${esc(tr('Date', 'تاریخ'))}</label>
              <input id="m-date" name="date" type="date" class="admin-input" value="${esc(dateVal)}" required>
            </div>
            <div class="admin-field">
              <label for="m-map">${esc(tr('Map', 'مپ'))}</label>
              <select id="m-map" name="mapId" class="admin-select" required>${mapOptions(selectedMapId)}</select>
            </div>
            <div class="admin-field">
              <label for="m-cat">${esc(tr('Series', 'سریز'))}</label>
              <div class="admin-cat-row">
                <select id="m-cat" name="categoryId" class="admin-select">${catOptions(selectedCatId)}</select>
                <button type="button" class="btn btn--outline btn--sm" data-toggle-inline-series>${esc(state.inlineSeriesOpen ? tr('Close', 'بستن') : tr('+ New Series', '+ سریز جدید'))}</button>
              </div>
              ${inlineSeriesHtml}
            </div>
          </div>
          <div class="admin-form-row">
            <div class="admin-field">
              <label for="m-t1">${esc(tr('Team 1', 'تیم ۱'))}</label>
              <select id="m-t1" name="team1Id" class="admin-select" required>${teamOptions(selectedTeam1Id)}</select>
            </div>
            <div class="admin-field">
              <label for="m-t2">${esc(tr('Team 2', 'تیم ۲'))}</label>
              <select id="m-t2" name="team2Id" class="admin-select" required>${teamOptions(selectedTeam2Id)}</select>
            </div>
          </div>
          <div class="admin-form-grid-3">
            <div class="admin-field">
              <label for="m-s1">${esc(tr('Score 1', 'امتیاز ۱'))}</label>
              <input id="m-s1" name="score1" type="number" min="0" class="admin-input" value="${esc(score1Val)}" required>
            </div>
            <div class="admin-field">
              <label for="m-s2">${esc(tr('Score 2', 'امتیاز ۲'))}</label>
              <input id="m-s2" name="score2" type="number" min="0" class="admin-input" value="${esc(score2Val)}" required>
            </div>
            <div class="admin-field">
              <label for="m-notes">${esc(tr('Notes', 'یادداشت'))}</label>
              <input id="m-notes" name="notes" maxlength="300" class="admin-input" value="${esc(notesVal)}" placeholder="${esc(tr('Optional match notes', 'یادداشت اختیاری'))}">
            </div>
          </div>
          <div class="admin-field">
            <div class="admin-card-head">
              <label>${esc(tr('Full 2-Page Player Scoreboard (K / D / A / HS% / DMG / ADR / EF / UD / MVP)', 'اسکوربورد کامل ۲ صفحه‌ای بازیکنان (K / D / A / HS% / DMG / ADR / EF / UD / MVP)'))}</label>
              <button type="button" class="btn btn--outline btn--sm" data-add-stat-row ${!data.players.length || !data.teams.length ? 'disabled' : ''}>${esc(tr('+ Add Row', '+ افزودن ردیف'))}</button>
            </div>
            <div class="admin-stat-scroll">
              ${state.matchDraftRows.length ? `
                <div class="admin-stat-head" aria-hidden="true">
                  <span>${esc(tr('Player', 'بازیکن'))}</span>
                  <span>${esc(tr('Team', 'تیم'))}</span>
                  <span>K</span>
                  <span>D</span>
                  <span>A</span>
                  <span>HS%</span>
                  <span>DMG</span>
                  <span>ADR</span>
                  <span>EF</span>
                  <span>UD</span>
                  <span>MVP</span>
                  <span></span>
                </div>` : ''}
              <div class="admin-stat-rows" id="admin-stat-rows">${statRowsHtml || `<div class="admin-muted">${esc(tr('Add player rows manually, or import from a demo file / scoreboard photos above.', 'می‌توانید ردیف‌ها را دستی اضافه کنید یا از دمو/اسکرین‌شات بالا به‌صورت خودکار پر کنید.'))}</div>`}</div>
            </div>
          </div>
          <div class="admin-form-actions">
            <button type="submit" class="btn btn--primary" ${state.busy || !data.maps.length || !data.teams.length ? 'disabled' : ''}>
              ${esc(editing ? tr('Update Match', 'به‌روزرسانی مسابقه') : tr('Save Match', 'ثبت مسابقه'))}
            </button>
          </div>
        </form>
      </section>
      <section class="admin-card">
        <div class="admin-card-head">
          <h2 class="admin-card-title">${esc(tr('Matches Archive', 'آرشیو مسابقات'))} (${data.matches.length})</h2>
        </div>
        ${data.matches.length
          ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>${esc(tr('Date', 'تاریخ'))}</th><th>${esc(tr('Map', 'مپ'))}</th><th>${esc(tr('Teams', 'تیم‌ها'))}</th><th class="num">${esc(tr('Score', 'نتیجه'))}</th><th>${esc(tr('Series', 'سریز'))}</th><th>${esc(tr('Actions', 'عملیات'))}</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`
          : `<div class="admin-empty">${esc(tr('No matches yet.', 'هنوز مسابقه‌ای ثبت نشده است.'))}</div>`}
      </section>
    </div>`;
}

function renderPlayersTab(data) {
  const teamMap = indexById(data.teams);
  const editing = state.editingPlayerId
    ? data.players.find((p) => String(p.id) === String(state.editingPlayerId)) || null
    : null;
  const teamOptions = (selected) => `<option value="">${esc(tr('— Unassigned —', '— بدون تیم —'))}</option>` + data.teams
    .map((t) => `<option value="${esc(t.id)}" ${String(t.id) === String(selected || '') ? 'selected' : ''}>${esc(t.name)}</option>`)
    .join('');

  const rowsHtml = data.players.map((p) => `
    <tr>
      <td><strong>${esc(p.name)}</strong></td>
      <td>${esc(teamMap.get(String(p.teamId))?.name || '—')}</td>
      <td>${esc(p.username || '—')}</td>
      <td>
        <div class="admin-row-actions">
          <button type="button" class="btn btn--outline btn--sm" data-edit-player="${esc(p.id)}">${esc(tr('Edit', 'ویرایش'))}</button>
          <button type="button" class="btn btn--sm admin-btn-danger" data-delete-type="players" data-delete-id="${esc(p.id)}" data-delete-label="${esc(p.name)}">${esc(tr('Delete', 'حذف'))}</button>
        </div>
      </td>
    </tr>`).join('');

  return `
    <div class="admin-grid">
      <section class="admin-card">
        <div class="admin-card-head">
          <h2 class="admin-card-title">${esc(editing ? tr('Edit Player', 'ویرایش بازیکن') : tr('Add Player', 'افزودن بازیکن'))}</h2>
          ${editing ? `<button type="button" class="btn btn--ghost btn--sm" data-cancel-edit="players">${esc(tr('Cancel', 'انصراف'))}</button>` : ''}
        </div>
        <form class="admin-form" id="admin-player-form" autocomplete="off">
          <input type="hidden" name="id" value="${esc(editing?.id || '')}">
          <div class="admin-field">
            <label for="p-name">${esc(tr('Display Name', 'نام نمایشی'))}</label>
            <input id="p-name" name="name" maxlength="60" class="admin-input" value="${esc(editing?.name || '')}" required>
          </div>
          <div class="admin-field">
            <label for="p-team">${esc(tr('Default Team', 'تیم پیش‌فرض'))}</label>
            <select id="p-team" name="teamId" class="admin-select">${teamOptions(editing?.teamId)}</select>
          </div>
          <div class="admin-form-row">
            <div class="admin-field">
              <label for="p-user">${esc(tr('Optional Username', 'نام کاربری (اختیاری)'))}</label>
              <input id="p-user" name="username" class="admin-input" value="" placeholder="${esc(editing?.username || '')}" autocomplete="off">
            </div>
            <div class="admin-field">
              <label for="p-pass">${esc(tr('Optional Password', 'رمز عبور (اختیاری)'))}</label>
              <input id="p-pass" name="password" type="password" class="admin-input" autocomplete="new-password">
            </div>
          </div>
          ${editing ? `<label class="admin-check"><input type="checkbox" name="clearAccount" value="1">${esc(tr('Remove linked username/password account', 'حذف حساب نام کاربری/رمز عبور متصل'))}</label>` : ''}
          <div class="admin-form-actions">
            <button type="submit" class="btn btn--primary" ${state.busy ? 'disabled' : ''}>${esc(editing ? tr('Update Player', 'به‌روزرسانی بازیکن') : tr('Save Player', 'ثبت بازیکن'))}</button>
          </div>
        </form>
      </section>
      <section class="admin-card">
        <h2 class="admin-card-title">${esc(tr('Club Players', 'بازیکنان کلاب'))} (${data.players.length})</h2>
        ${data.players.length
          ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>${esc(tr('Name', 'نام'))}</th><th>${esc(tr('Team', 'تیم'))}</th><th>${esc(tr('Account', 'حساب'))}</th><th>${esc(tr('Actions', 'عملیات'))}</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`
          : `<div class="admin-empty">${esc(tr('No players registered yet.', 'هنوز بازیکنی ثبت نشده است.'))}</div>`}
      </section>
    </div>`;
}

function renderTeamsTab(data) {
  const rowsHtml = data.teams.map((t) => `
    <tr>
      <td><strong>${esc(t.name)}</strong></td>
      <td class="dir-ltr">${esc(t.tag || '—')}</td>
      <td>
        <button type="button" class="btn btn--sm admin-btn-danger" data-delete-type="teams" data-delete-id="${esc(t.id)}" data-delete-label="${esc(t.name)}">${esc(tr('Delete', 'حذف'))}</button>
      </td>
    </tr>`).join('');

  return `
    <div class="admin-grid">
      <section class="admin-card">
        <h2 class="admin-card-title">${esc(tr('Add Team', 'افزودن تیم'))}</h2>
        <form class="admin-form" id="admin-team-form">
          <div class="admin-field">
            <label for="t-name">${esc(tr('Team Name', 'نام تیم'))}</label>
            <input id="t-name" name="name" maxlength="60" class="admin-input" required>
          </div>
          <div class="admin-field">
            <label for="t-tag">${esc(tr('Short Tag', 'تگ کوتاه'))}</label>
            <input id="t-tag" name="tag" maxlength="8" class="admin-input" placeholder="FTG">
          </div>
          <div class="admin-form-actions">
            <button type="submit" class="btn btn--primary" ${state.busy ? 'disabled' : ''}>${esc(tr('Save Team', 'ثبت تیم'))}</button>
          </div>
        </form>
      </section>
      <section class="admin-card">
        <h2 class="admin-card-title">${esc(tr('Teams', 'تیم‌ها'))} (${data.teams.length})</h2>
        ${data.teams.length
          ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>${esc(tr('Name', 'نام'))}</th><th>${esc(tr('Tag', 'تگ'))}</th><th>${esc(tr('Actions', 'عملیات'))}</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`
          : `<div class="admin-empty">${esc(tr('No teams yet.', 'هنوز تیمی ثبت نشده است.'))}</div>`}
      </section>
    </div>`;
}

function isMapInBo3Pool(m) {
  if (!m) return false;
  if (m.bo3Active !== undefined && m.bo3Active !== null && m.bo3Active !== '') {
    return m.bo3Active !== false && String(m.bo3Active).toLowerCase() !== 'false';
  }
  return m.active !== false;
}

function isMapInBo5Pool(m) {
  if (!m) return false;
  if (m.bo5Active !== undefined && m.bo5Active !== null && m.bo5Active !== '') {
    return m.bo5Active !== false && String(m.bo5Active).toLowerCase() !== 'false';
  }
  return m.active !== false;
}

function renderMapsTab(data) {
  const bo3Count = data.maps.filter(isMapInBo3Pool).length;
  const bo5Count = data.maps.filter(isMapInBo5Pool).length;
  const rowsHtml = data.maps.map((m) => {
    const imgSrc = safeImgUrl(m.image);
    const inBo3 = isMapInBo3Pool(m);
    const inBo5 = isMapInBo5Pool(m);
    return `
      <tr>
        <td>
          <label class="admin-pool-check">
            <input type="checkbox" data-toggle-map-pool="bo3" data-map-id="${esc(m.id)}" ${inBo3 ? 'checked' : ''} ${state.busy ? 'disabled' : ''}>
            <span class="${inBo3 ? 'admin-badge admin-badge--ok' : 'admin-badge admin-badge--muted'}">${esc(inBo3 ? tr('BO3 On', 'فعال') : tr('Off', 'خاموش'))}</span>
          </label>
        </td>
        <td>
          <label class="admin-pool-check">
            <input type="checkbox" data-toggle-map-pool="bo5" data-map-id="${esc(m.id)}" ${inBo5 ? 'checked' : ''} ${state.busy ? 'disabled' : ''}>
            <span class="${inBo5 ? 'admin-badge admin-badge--ok' : 'admin-badge admin-badge--muted'}">${esc(inBo5 ? tr('BO5 On', 'فعال') : tr('Off', 'خاموش'))}</span>
          </label>
        </td>
        <td>${imgSrc ? `<img class="admin-thumb" src="${esc(imgSrc)}" alt="" loading="lazy">` : '—'}</td>
        <td class="dir-ltr"><strong>${esc(m.name)}</strong></td>
        <td>
          <button type="button" class="btn btn--sm admin-btn-danger" data-delete-type="maps" data-delete-id="${esc(m.id)}" data-delete-label="${esc(m.name)}">${esc(tr('Delete', 'حذف'))}</button>
        </td>
      </tr>`;
  }).join('');

  const warnings = [];
  if (bo3Count < 7) {
    warnings.push(tr(`BO3 has ${bo3Count} active maps (7 maps recommended for standard BO3 veto).`, `درفت BO3 فقط ${bo3Count} مپ فعال دارد (برای وتوی استاندارد BO3 حداقل ۷ مپ فعال پیشنهاد می‌شود).`));
  }
  if (bo5Count < 5) {
    warnings.push(tr(`BO5 has ${bo5Count} active maps (at least 5 maps required for BO5 draft).`, `درفت BO5 فقط ${bo5Count} مپ فعال دارد (برای درفت BO5 حداقل ۵ مپ فعال لازم است).`));
  }
  const poolWarning = warnings.length
    ? `<div class="admin-warn-box">${warnings.map((w) => `<div>${esc(w)}</div>`).join('')}</div>`
    : '';

  return `
    <div class="admin-grid">
      <section class="admin-card">
        <h2 class="admin-card-title">${esc(tr('Add Map', 'افزودن مپ'))}</h2>
        <form class="admin-form" id="admin-map-form">
          <div class="admin-field">
            <label for="map-name">${esc(tr('Map Name', 'نام مپ'))}</label>
            <input id="map-name" name="name" maxlength="60" class="admin-input" placeholder="de_mirage" required>
          </div>
          <div class="admin-field">
            <label for="map-image">${esc(tr('Optional Image URL', 'لینک تصویر (اختیاری)'))}</label>
            <input id="map-image" name="image" class="admin-input" placeholder="/assets/maps/mirage.webp">
          </div>
          <label class="admin-pool-check">
            <input type="checkbox" name="bo3Active" value="1" checked>
            <span>${esc(tr('Include in BO3 map draft', 'نمایش در درفت BO3'))}</span>
          </label>
          <label class="admin-pool-check">
            <input type="checkbox" name="bo5Active" value="1" checked>
            <span>${esc(tr('Include in BO5 map draft', 'نمایش در درفت BO5'))}</span>
          </label>
          <div class="admin-form-actions">
            <button type="submit" class="btn btn--primary" ${state.busy ? 'disabled' : ''}>${esc(tr('Save Map', 'ثبت مپ'))}</button>
          </div>
        </form>
      </section>
      <section class="admin-card">
        <div class="admin-card-head">
          <h2 class="admin-card-title">${esc(tr('Map Pool', 'مجموعه مپ‌ها'))} (${data.maps.length})</h2>
          <div class="admin-form-actions" style="gap:6px;">
            <span class="admin-badge admin-badge--ok">${esc(tr(`BO3: ${bo3Count}`, `BO3: ${bo3Count} مپ`))}</span>
            <span class="admin-badge admin-badge--ok">${esc(tr(`BO5: ${bo5Count}`, `BO5: ${bo5Count} مپ`))}</span>
          </div>
        </div>
        ${poolWarning}
        ${data.maps.length
          ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>${esc(tr('BO3 Draft', 'درفت BO3'))}</th><th>${esc(tr('BO5 Draft', 'درفت BO5'))}</th><th>${esc(tr('Preview', 'پیش‌نمایش'))}</th><th>${esc(tr('Name', 'نام'))}</th><th>${esc(tr('Actions', 'عملیات'))}</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`
          : `<div class="admin-empty">${esc(tr('No maps added yet.', 'هنوز مپی ثبت نشده است.'))}</div>`}
      </section>
    </div>`;
}

function renderCategoriesTab(data) {
  const editing = state.editingCategoryId
    ? data.categories.find((c) => String(c.id) === String(state.editingCategoryId)) || null
    : null;
  const mapMap = indexById(data.maps);
  const countByCat = new Map();
  for (const m of data.matches) {
    const cid = String(m.categoryId || '');
    if (cid) countByCat.set(cid, (countByCat.get(cid) || 0) + 1);
  }

  const checklistHtml = data.matches
    .slice()
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .map((m) => {
      const checked = editing && String(m.categoryId || '') === String(editing.id);
      const mp = mapMap.get(String(m.mapId))?.name || m.mapName || m.mapId || '—';
      return `<label class="admin-check"><input type="checkbox" name="matchIds" value="${esc(m.id)}" ${checked ? 'checked' : ''}><span class="dir-ltr">${esc(fmtDate(m.date))} · ${esc(mp)} (${esc(m.score1 ?? 0)}:${esc(m.score2 ?? 0)})</span></label>`;
    }).join('');

  const rowsHtml = data.categories.map((c) => `
    <tr>
      <td><strong>${esc(c.name)}</strong><div class="admin-muted">${esc(c.description || '')}</div></td>
      <td class="num">${countByCat.get(String(c.id)) || 0}</td>
      <td>
        <div class="admin-row-actions">
          <button type="button" class="btn btn--outline btn--sm" data-edit-cat="${esc(c.id)}">${esc(tr('Edit', 'ویرایش'))}</button>
          <button type="button" class="btn btn--sm admin-btn-danger" data-delete-type="categories" data-delete-id="${esc(c.id)}" data-delete-label="${esc(c.name)}">${esc(tr('Delete', 'حذف'))}</button>
        </div>
      </td>
    </tr>`).join('');

  return `
    <div class="admin-grid">
      <section class="admin-card">
        <div class="admin-card-head">
          <h2 class="admin-card-title">${esc(editing ? tr('Edit Series', 'ویرایش سریز') : tr('New Series', 'سریز جدید'))}</h2>
          ${editing ? `<button type="button" class="btn btn--ghost btn--sm" data-cancel-edit="categories">${esc(tr('Cancel', 'انصراف'))}</button>` : ''}
        </div>
        <form class="admin-form" id="admin-cat-form">
          <input type="hidden" name="id" value="${esc(editing?.id || '')}">
          <div class="admin-field">
            <label for="c-name">${esc(tr('Series Name', 'نام سریز'))}</label>
            <input id="c-name" name="name" maxlength="80" class="admin-input" value="${esc(editing?.name || '')}" required>
          </div>
          <div class="admin-field">
            <label for="c-desc">${esc(tr('Description', 'توضیحات'))}</label>
            <textarea id="c-desc" name="description" maxlength="300" class="admin-textarea">${esc(editing?.description || '')}</textarea>
          </div>
          <div class="admin-field">
            <label>${esc(tr('Assign Matches', 'انتساب مسابقات'))}</label>
            <div class="admin-match-checklist">${checklistHtml || `<span class="admin-muted">${esc(tr('No matches available.', 'مسابقه‌ای موجود نیست.'))}</span>`}</div>
          </div>
          <div class="admin-form-actions">
            <button type="submit" class="btn btn--primary" ${state.busy ? 'disabled' : ''}>${esc(editing ? tr('Update Series', 'به‌روزرسانی سریز') : tr('Save Series', 'ثبت سریز'))}</button>
          </div>
        </form>
      </section>
      <section class="admin-card">
        <h2 class="admin-card-title">${esc(tr('Series / Weekly Groups', 'سریزها و دسته‌های هفتگی'))} (${data.categories.length})</h2>
        ${data.categories.length
          ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>${esc(tr('Series', 'سریز'))}</th><th class="num">${esc(tr('Matches', 'بازی‌ها'))}</th><th>${esc(tr('Actions', 'عملیات'))}</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`
          : `<div class="admin-empty">${esc(tr('No series created yet.', 'هنوز سریزی ساخته نشده است.'))}</div>`}
      </section>
    </div>`;
}

function buildLobbyLinkMap(links) {
  const map = new Map();
  for (const item of Array.isArray(links) ? links : []) {
    if (item && item.playerId != null) map.set(String(item.playerId), item);
  }
  return map;
}

function renderLinksTab(data, lobbyLinks = state.lobbyLinks) {
  const players = Array.isArray(data.players) ? data.players : [];
  if (!players.length) {
    return `<div class="admin-empty">${esc(tr('No lobby players exist yet. Add players first in the Players tab.', 'هنوز بازیکنی ثبت نشده است؛ ابتدا در تب «بازیکنان» بازیکن اضافه کنید.'))}</div>`;
  }

  const teamMap = indexById(data.teams);
  const linkMap = buildLobbyLinkMap(lobbyLinks);
  const selectedId = players.some((p) => String(p.id) === String(state.selectedLinkPlayerId))
    ? String(state.selectedLinkPlayerId)
    : String(players[0].id);
  const curPlayer = players.find((p) => String(p.id) === selectedId) || players[0];
  const curLink = linkMap.get(selectedId) || null;
  const hasAccount = Boolean(curLink?.hasAccount ?? (curPlayer.hasAccount && curPlayer.username));
  const curUsername = curLink?.username || curPlayer.username || '';
  const curLinkedEmail = String(curLink?.linkedEmail || '');
  const curHasActiveInvite = Boolean(curLink?.hasActiveInvite);
  const latestInvite = state.latestInvite && String(state.latestInvite.playerId) === selectedId
    ? state.latestInvite
    : null;

  const withGoogleCount = players.filter((p) => Boolean(linkMap.get(String(p.id))?.linkedEmail || p.hasLinkedEmail)).length;

  const playerSelectOptions = players.map((p) => {
    const lk = linkMap.get(String(p.id));
    const statusTag = lk?.linkedEmail
      ? ` · ${lk.linkedEmail}`
      : (lk?.hasActiveInvite ? ` · ${tr('Invite Active', 'کد فعال')}` : (p.hasAccount ? '' : ` (${tr('No Account', 'بدون اکانت')})`));
    return `<option value="${esc(p.id)}" ${String(p.id) === selectedId ? 'selected' : ''}>${esc(p.name)}${esc(statusTag)}</option>`;
  }).join('');

  const rowsHtml = players.map((p) => {
    const pid = String(p.id);
    const lk = linkMap.get(pid) || null;
    const isSelected = pid === selectedId;
    const pHasAcc = Boolean(lk?.hasAccount ?? (p.hasAccount && p.username));
    const pUser = lk?.username || p.username || '';
    const linkedEmail = String(lk?.linkedEmail || '');

    let googleCell = `<span class="admin-badge admin-badge--muted">${esc(tr('Unlinked', 'متصل نشده'))}</span>`;
    if (linkedEmail) {
      googleCell = `
        <div class="admin-inline-row">
          <span class="admin-badge admin-badge--ok dir-ltr">${esc(linkedEmail)}</span>
          <button type="button" class="btn btn--sm admin-btn-danger" data-link-unlink="${esc(pid)}" data-link-label="${esc(p.name)}">${esc(tr('Unlink', 'لغو لینک'))}</button>
        </div>`;
    } else if (p.hasLinkedEmail) {
      googleCell = `<span class="admin-badge admin-badge--ok">${esc(tr('Linked', 'متصل ✓'))}</span>`;
    } else if (lk?.hasActiveInvite) {
      googleCell = `
        <div class="admin-inline-row">
          <span class="admin-badge admin-badge--warn">${esc(tr('Active Invite', 'کد دعوت فعال'))}</span>
          <button type="button" class="btn btn--ghost btn--sm" data-invite-revoke="${esc(pid)}" data-link-label="${esc(p.name)}">${esc(tr('Revoke', 'ابطال کد'))}</button>
        </div>`;
    }

    return `
      <tr class="${isSelected ? 'admin-row-selected' : ''}">
        <td><strong>${esc(p.name)}</strong></td>
        <td>${esc(teamMap.get(String(p.teamId))?.name || '—')}</td>
        <td>${pHasAcc && pUser ? `<span class="dir-ltr">${esc(pUser)}</span>` : `<span class="admin-muted">${esc(tr('None', 'ندارد'))}</span>`}</td>
        <td>${googleCell}</td>
        <td>
          <button type="button" class="btn btn--outline btn--sm" data-select-link-player="${esc(pid)}">${esc(tr('Manage', 'مدیریت'))}</button>
        </td>
      </tr>`;
  }).join('');

  return `
    <div class="admin-grid">
      <section class="admin-card">
        <div class="admin-card-head">
          <h2 class="admin-card-title">${esc(tr('Google Link & Invite Code', 'لینک جیمیل و کد دعوت'))}</h2>
          <button type="button" class="btn btn--ghost btn--sm" data-links-refresh ${state.linksLoading ? 'disabled' : ''}>
            ${esc(state.linksLoading ? tr('Loading…', 'در حال بارگذاری…') : tr('Sync Status', 'همگام‌سازی'))}
          </button>
        </div>

        <div class="admin-field">
          <label for="link-player-select">${esc(tr('Club Player', 'بازیکن کلاب'))}</label>
          <select id="link-player-select" class="admin-select">${playerSelectOptions}</select>
        </div>

        <form class="admin-form" id="admin-account-form" autocomplete="off">
          <input type="hidden" name="playerId" value="${esc(curPlayer.id)}">
          <div class="admin-card-head">
            <label style="font-size:0.86rem;font-weight:700">${esc(hasAccount ? tr('Backup Login Account', 'حساب ورود پشتیبان') : tr('Create Backup Account Required First', 'ابتدا حساب ورود پشتیبان بسازید'))}</label>
            ${hasAccount ? `<span class="admin-badge admin-badge--ok dir-ltr">${esc(curUsername)}</span>` : ''}
          </div>
          <div class="admin-form-row">
            <div class="admin-field">
              <label for="acc-username">${esc(tr('Username', 'نام کاربری'))}</label>
              <input id="acc-username" name="username" class="admin-input" value="${esc(curUsername || curPlayer.name || '')}" autocomplete="off" required>
            </div>
            <div class="admin-field">
              <label for="acc-password">${esc(tr('Password', 'رمز عبور'))}</label>
              <input id="acc-password" name="password" type="password" class="admin-input" placeholder="${esc(hasAccount ? tr('Leave blank to keep', 'خالی = حفظ فعلی') : tr('Min 4 chars', 'حداقل ۴ کاراکتر'))}" autocomplete="new-password">
            </div>
          </div>
          <div class="admin-form-actions">
            <button type="submit" class="btn btn--outline btn--sm" ${state.busy ? 'disabled' : ''}>
              ${esc(hasAccount ? tr('Update Account', 'به‌روزرسانی حساب') : tr('Create Account', 'ساخت حساب ورود'))}
            </button>
            ${hasAccount ? `<button type="button" class="btn btn--sm admin-btn-danger" data-clear-account="${esc(curPlayer.id)}" data-link-label="${esc(curPlayer.name)}" ${state.busy ? 'disabled' : ''}>${esc(tr('Remove Account', 'حذف حساب'))}</button>` : ''}
          </div>
        </form>

        <hr class="admin-divider">

        ${hasAccount ? `
          <form class="admin-form" id="admin-google-link-form" autocomplete="off">
            <input type="hidden" name="playerId" value="${esc(curPlayer.id)}">
            <div class="admin-field">
              <label for="acc-linked-email">${esc(tr('Direct Gmail Link', 'اتصال مستقیم با ایمیل گوگل'))}</label>
              <div class="admin-inline-row">
                <input id="acc-linked-email" name="email" type="email" dir="ltr" class="admin-input" value="${esc(curLinkedEmail)}" placeholder="friend@gmail.com" autocomplete="off">
                <button type="submit" class="btn btn--primary btn--sm" ${state.busy ? 'disabled' : ''}>${esc(tr('Link Gmail', 'اتصال جیمیل'))}</button>
                ${curLinkedEmail ? `<button type="button" class="btn btn--sm admin-btn-danger" data-link-unlink="${esc(curPlayer.id)}" data-link-label="${esc(curPlayer.name)}" ${state.busy ? 'disabled' : ''}>${esc(tr('Unlink', 'قطع اتصال'))}</button>` : ''}
              </div>
            </div>
          </form>

          <hr class="admin-divider">

          <div class="admin-form">
            <label>${esc(tr('One-Time Invite Code (CS2L-)', 'کد دعوت یک‌بارمصرف (CS2L-)'))}</label>
            <div class="admin-inline-row">
              <select id="admin-invite-ttl" class="admin-select" style="width:auto" aria-label="${esc(tr('Invite expiration', 'اعتبار کد'))}">
                <option value="24" ${state.inviteTtlHours === 24 ? 'selected' : ''}>24h</option>
                <option value="72" ${state.inviteTtlHours === 72 ? 'selected' : ''}>72h</option>
                <option value="168" ${state.inviteTtlHours === 168 ? 'selected' : ''}>168h (7d)</option>
              </select>
              <button type="button" class="btn btn--outline btn--sm" data-invite-generate="${esc(curPlayer.id)}" ${state.busy ? 'disabled' : ''}>
                ${esc(tr('Generate CS2L- Invite', 'صدور کد دعوت CS2L-'))}
              </button>
              ${curHasActiveInvite ? `<button type="button" class="btn btn--sm admin-btn-danger" data-invite-revoke="${esc(curPlayer.id)}" data-link-label="${esc(curPlayer.name)}" ${state.busy ? 'disabled' : ''}>${esc(tr('Revoke Active Code', 'ابطال کد فعال'))}</button>` : ''}
            </div>
            ${curHasActiveInvite ? `<div class="admin-muted">${esc(tr('Active invite expires:', 'انقضای کد فعال:'))} <span class="dir-ltr">${esc(fmtDate(curLink.inviteExpiresAt))}</span></div>` : ''}
            ${latestInvite ? `
              <div class="admin-invite-box">
                <div>
                  <div class="admin-badge admin-badge--ok">${esc(tr('Shown once — copy now', 'فقط همین یک بار نمایش داده می‌شود'))}</div>
                  <div><code class="admin-invite-code dir-ltr">${esc(latestInvite.code)}</code></div>
                </div>
                <button type="button" class="btn btn--primary btn--sm" data-copy-invite="${esc(latestInvite.code)}">${esc(tr('Copy Code', 'کپی کد'))}</button>
              </div>` : ''}
          </div>
        ` : `<div class="admin-muted">${esc(tr('Create a backup login account above before linking a Gmail address or issuing a one-time CS2L- invite code.', 'پیش از اتصال جیمیل یا صدور کد دعوت CS2L-، ابتدا حساب ورود پشتیبان را در فرم بالا بسازید.'))}</div>`}

        ${state.linksError ? `<div class="admin-error-box" role="alert">${esc(state.linksError)}</div>` : ''}
      </section>

      <section class="admin-card">
        <div class="admin-card-head">
          <h2 class="admin-card-title">${esc(tr('Club Membership Links', 'وضعیت اتصال اعضای کلاب'))} (${withGoogleCount}/${players.length})</h2>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>${esc(tr('Player', 'بازیکن'))}</th>
                <th>${esc(tr('Team', 'تیم'))}</th>
                <th>${esc(tr('Username', 'نام کاربری'))}</th>
                <th>${esc(tr('Google / Invite Status', 'وضعیت گوگل / کد دعوت'))}</th>
                <th>${esc(tr('Actions', 'عملیات'))}</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </section>
    </div>`;
}

function fmtDurationMs(ms) {
  const n = Number(ms);
  if (ms === null || ms === undefined || !Number.isFinite(n) || n < 0) return '—';
  if (n < 1000) return `${Math.round(n)} ms`;
  return `${(n / 1000).toFixed(1)} s`;
}

function fmtBytesCompact(bytes) {
  const n = Number(bytes);
  if (bytes === null || bytes === undefined || !Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtPctOrDash(val) {
  const n = Number(val);
  if (val === null || val === undefined || !Number.isFinite(n)) return '—';
  return `${n.toFixed(1)}%`;
}

function fmtUptime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

function renderPipelineHealthTab(health) {
  const h = health && typeof health === 'object' ? health : null;
  if (!h) {
    return `
      <section class="admin-card">
        <div class="admin-card-head">
          <h2 class="admin-card-title">${esc(tr('Pipeline & Queue Health', 'سلامت پایپ‌لاین و صف'))}</h2>
          <button type="button" class="btn btn--outline btn--sm" data-health-refresh ${state.healthLoading ? 'disabled' : ''}>
            ${esc(state.healthLoading ? tr('Loading…', 'در حال بارگذاری…') : tr('Load Health Snapshot', 'دریافت وضعیت سلامت'))}
          </button>
        </div>
        ${state.healthError ? `<div class="admin-error-box" role="alert">${esc(state.healthError)}</div>` : ''}
        <div class="admin-empty">${esc(state.healthLoading ? tr('Loading pipeline health metrics…', 'در حال دریافت آمار سلامت پایپ‌لاین…') : tr('No health snapshot loaded yet. Click the button above to inspect queue, parse times, caches, and league adapters.', 'هنوز گزارشی دریافت نشده است. برای مشاهدهٔ صف، زمان پارس، کش‌ها و آداپترها دکمهٔ بالا را بزنید.'))}</div>
      </section>`;
  }

  const q = h.queue || {};
  const p = h.pipeline || {};
  const d = h.decompression || {};
  const dd = h.dedupe || {};
  const bc = h.banCache || {};
  const sc = h.scheduler || {};
  const adapters = Array.isArray(h.adapters) ? h.adapters : [];
  const errCodes = Array.isArray(p.recentErrorsByCode) ? p.recentErrorsByCode : [];
  const isHealthy = h.status === 'healthy';

  const statusBadge = isHealthy
    ? `<span class="admin-health-badge admin-health-badge--ok">${esc(tr('Healthy', 'سالم'))}</span>`
    : `<span class="admin-health-badge admin-health-badge--warn">${esc(tr('Degraded', 'نیازمند بررسی'))}</span>`;

  const nativeToolsLabel = Array.isArray(d.nativeTools) && d.nativeTools.length
    ? d.nativeTools.join(', ')
    : tr('None (JS fallback)', 'ندارد (fallback جاوااسکریپت)');

  const tierLabel = (tier) => {
    if (tier === 'official_api') return tr('Official API', 'API رسمی');
    if (tier === 'via_partner') return tr('Via Partner', 'از طریق شریک');
    if (tier === 'partner_required') return tr('Partner Key Required', 'نیازمند کلید شریک');
    return tr('Manual Import', 'آپلود دستی');
  };

  const adapterRowsHtml = adapters.length
    ? adapters.map((a) => {
      const cfgBadge = a.configured
        ? `<span class="admin-health-badge admin-health-badge--ok">${esc(tr('Ready', 'آماده'))}</span>`
        : `<span class="admin-health-badge admin-health-badge--muted">${esc(a.statusCode || tr('Unconfigured', 'تنظیم‌نشده'))}</span>`;
      const errText = a.errorCount > 0
        ? `${a.errorCount}${a.lastErrorCode ? ` (${a.lastErrorCode})` : ''}`
        : '0';
      return `
        <tr>
          <td><strong class="dir-ltr">${esc(a.label || a.id)}</strong>${a.upstreamProvider ? ` <span class="admin-muted dir-ltr">→ ${esc(a.upstreamProvider)}</span>` : ''}</td>
          <td>${esc(tierLabel(a.supportTier))}</td>
          <td>${cfgBadge}</td>
          <td class="num"><span class="dir-ltr">${esc(errText)}</span></td>
        </tr>`;
    }).join('')
    : `<tr><td colspan="4" class="admin-muted">${esc(tr('No adapters registered.', 'آداپتری ثبت نشده است.'))}</td></tr>`;

  const errorsHtml = errCodes.length
    ? `<div class="admin-health-err-list">${errCodes.map((e) => `<span class="admin-health-badge admin-health-badge--warn"><span class="dir-ltr">${esc(e.code)}</span> × ${esc(e.count)}</span>`).join('')}</div>`
    : `<div class="admin-muted">${esc(tr('Zero recorded pipeline errors in this uptime window.', 'هیچ خطای پایپ‌لاینی در این بازه ثبت نشده است.'))}</div>`;

  return `
    <div class="admin-grid admin-grid--stacked">
      <section class="admin-card">
        <div class="admin-card-head">
          <div class="admin-health-head-group">
            <h2 class="admin-card-title">${esc(tr('Pipeline & Queue Health', 'سلامت پایپ‌لاین و صف'))}</h2>
            ${statusBadge}
            <span class="admin-muted dir-ltr">${esc(tr('Role', 'نقش'))}: ${esc(h.role || 'all')} · ${esc(tr('Uptime', 'آپتایم'))}: ${esc(fmtUptime(h.uptimeSec))}</span>
          </div>
          <button type="button" class="btn btn--outline btn--sm" data-health-refresh ${state.healthLoading ? 'disabled' : ''}>
            ${esc(state.healthLoading ? tr('Refreshing…', 'در حال بروزرسانی…') : tr('Refresh Metrics', 'بروزرسانی آمار'))}
          </button>
        </div>
        ${state.healthError ? `<div class="admin-error-box" role="alert">${esc(state.healthError)}</div>` : ''}

        <div class="admin-health-kpi-grid">
          <div class="admin-health-tile">
            <div class="admin-health-tile__label">${esc(tr('Active / Queued Jobs', 'جاب‌های فعال / در صف'))}</div>
            <div class="admin-health-tile__val dir-ltr">${esc(q.active ?? 0)} / ${esc(q.maxConcurrent ?? 2)} · Q:${esc(q.queued ?? 0)}/${esc(q.maxQueued ?? 6)}</div>
            <div class="admin-health-tile__sub dir-ltr">${esc(tr('Driver', 'درایور'))}: ${esc(q.driver || 'memory')} · ${esc(q.workerEnabled ? tr('Worker On', 'Worker فعال') : tr('Worker Off', 'Worker خاموش'))}</div>
          </div>

          <div class="admin-health-tile">
            <div class="admin-health-tile__label">${esc(tr('Avg Parse Time', 'میانگین زمان پارس'))}</div>
            <div class="admin-health-tile__val dir-ltr">${esc(fmtDurationMs(p.avgParseDurationMs))}</div>
            <div class="admin-health-tile__sub">${esc(tr(`${p.parseSampleCount ?? 0} samples · max ${fmtDurationMs(p.maxParseDurationMs)}`, `${p.parseSampleCount ?? 0} نمونه · بیشینه ${fmtDurationMs(p.maxParseDurationMs)}`))}</div>
          </div>

          <div class="admin-health-tile">
            <div class="admin-health-tile__label">${esc(tr('demo_expired Rate', 'نرخ demo_expired'))}</div>
            <div class="admin-health-tile__val dir-ltr">${esc(fmtPctOrDash(p.demoExpiredRatePct))}</div>
            <div class="admin-health-tile__sub">${esc(tr(`${p.demoExpiredCount ?? 0} expired · ${p.totalCompletedJobs ?? 0} ok / ${p.totalFailedJobs ?? 0} fail`, `${p.demoExpiredCount ?? 0} منقضی · ${p.totalCompletedJobs ?? 0} موفق / ${p.totalFailedJobs ?? 0} خطا`))}</div>
          </div>

          <div class="admin-health-tile">
            <div class="admin-health-tile__label">${esc(tr('Avg replay.bin.gz Size', 'میانگین حجم replay.bin.gz'))}</div>
            <div class="admin-health-tile__val dir-ltr">${esc(fmtBytesCompact(p.avgReplaySizeBytes))}</div>
            <div class="admin-health-tile__sub">${esc(tr(`${p.replaySampleCount ?? 0} replay artifacts`, `${p.replaySampleCount ?? 0} فایل ریپلی`))}</div>
          </div>

          <div class="admin-health-tile">
            <div class="admin-health-tile__label">${esc(tr('Ban Cache Hit Rate', 'نرخ hit کش بن‌ها'))}</div>
            <div class="admin-health-tile__val dir-ltr">${esc(fmtPctOrDash(bc.hitRatePct))}</div>
            <div class="admin-health-tile__sub dir-ltr">Hit ${esc(bc.hits ?? 0)} / Miss ${esc(bc.misses ?? 0)} · ${esc(bc.size ?? 0)}/${esc(bc.maxSize ?? 5000)}</div>
          </div>

          <div class="admin-health-tile">
            <div class="admin-health-tile__label">${esc(tr('Dedupe Cache Hit Rate', 'نرخ hit کش match_hash'))}</div>
            <div class="admin-health-tile__val dir-ltr">${esc(fmtPctOrDash(dd.hitRatePct))}</div>
            <div class="admin-health-tile__sub dir-ltr">Hit ${esc(dd.hits ?? 0)} / Miss ${esc(dd.misses ?? 0)} · ${esc(dd.entries ?? 0)} ${esc(tr('entries', 'آیتم'))}</div>
          </div>
        </div>

        <div class="admin-health-meta-row">
          <div><span class="admin-muted">${esc(tr('Decompression Engine', 'موتور بازگشایی bz2'))}:</span> <strong class="dir-ltr">${esc(d.preferredEngine || 'unbzip2-stream')}</strong> <span class="admin-muted">(${esc(nativeToolsLabel)})</span></div>
          <div><span class="admin-muted">${esc(tr('Sync Scheduler', 'زمان‌بند همگام‌سازی'))}:</span> <strong>${esc(sc.enabled ? tr('Active', 'فعال') : tr('Paused', 'غیرفعال'))}</strong> <span class="admin-muted dir-ltr">· ticks=${esc(sc.totalTicks ?? 0)} · backoffs=${esc(sc.totalBackoffs ?? 0)} · webhooks=${esc(sc.pendingWebhookDeliveries ?? 0)}</span></div>
        </div>

        <div>
          <div class="admin-health-subhead">${esc(tr('Recent Error Codes', 'کدهای خطای اخیر'))}</div>
          ${errorsHtml}
        </div>
      </section>

      <section class="admin-card">
        <div class="admin-card-head">
          <h2 class="admin-card-title">${esc(tr('League & Demo Provider Adapters', 'وضعیت آداپترهای لیگ و دمو'))} (${adapters.length})</h2>
          <span class="admin-muted">${esc(tr('Admin-only telemetry · zero secrets exposed', 'فقط مخصوص ادمین · صفر نمایش کلید یا راز'))}</span>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>${esc(tr('Provider', 'سرویس'))}</th>
                <th>${esc(tr('Support Tier', 'سطح پشتیبانی'))}</th>
                <th>${esc(tr('Status', 'وضعیت'))}</th>
                <th class="num">${esc(tr('Errors', 'خطاها'))}</th>
              </tr>
            </thead>
            <tbody>${adapterRowsHtml}</tbody>
          </table>
        </div>
      </section>
    </div>`;
}

export function renderAdminWorkspaceHtml({ tab = 'matches', data = state.data, lobbyLinks = state.lobbyLinks, pipelineHealth = state.pipelineHealth } = {}) {
  const safeData = normalizeData(data);
  const safeLinks = Array.isArray(lobbyLinks) ? lobbyLinks : [];
  const activeTab = VALID_TABS.includes(tab) ? tab : 'matches';
  const linkedCount = safeLinks.filter((l) => Boolean(l?.linkedEmail)).length;
  const activeQueuedCount = pipelineHealth?.queue
    ? (Number(pipelineHealth.queue.active) || 0) + (Number(pipelineHealth.queue.queued) || 0)
    : 0;
  const tabs = [
    { key: 'matches', en: 'Matches', fa: 'مسابقات', count: safeData.matches.length },
    { key: 'players', en: 'Players', fa: 'بازیکنان', count: safeData.players.length },
    { key: 'teams', en: 'Teams', fa: 'تیم‌ها', count: safeData.teams.length },
    { key: 'maps', en: 'Maps', fa: 'مپ‌ها', count: safeData.maps.length },
    { key: 'categories', en: 'Series', fa: 'سریزها', count: safeData.categories.length },
    { key: 'links', en: 'Lobby Links', fa: 'اتصال جیمیل و دعوت', count: linkedCount },
    { key: 'health', en: 'Pipeline Health', fa: 'سلامت پایپ‌لاین و صف', count: activeQueuedCount },
  ];

  let panelHtml = '';
  if (activeTab === 'matches') panelHtml = renderMatchesTab(safeData);
  else if (activeTab === 'players') panelHtml = renderPlayersTab(safeData);
  else if (activeTab === 'teams') panelHtml = renderTeamsTab(safeData);
  else if (activeTab === 'maps') panelHtml = renderMapsTab(safeData);
  else if (activeTab === 'categories') panelHtml = renderCategoriesTab(safeData);
  else if (activeTab === 'health') panelHtml = renderPipelineHealthTab(pipelineHealth);
  else panelHtml = renderLinksTab(safeData, safeLinks);

  return `
    <header class="admin-header">
      <div class="admin-header-inner">
        <a class="admin-brand" href="/admin">
          <img src="/assets/seo/brand-logo-128.webp" alt="" width="34" height="34">
          <span class="admin-brand-title">MatchMind CS2</span>
          <span class="admin-brand-badge">${esc(tr('Admin Console', 'کنسول مدیریت'))}</span>
        </a>
        <div class="admin-header-actions">
          ${renderLangSwitchHtml()}
          <a href="/lobby" class="btn btn--outline btn--sm">${esc(tr('5v5 Showcase', 'ویترین ۵v۵'))}</a>
          <button type="button" class="btn btn--ghost btn--sm" data-admin-refresh>${esc(tr('Refresh', 'بروزرسانی'))}</button>
          <button type="button" class="btn btn--sm admin-btn-danger" data-admin-signout>${esc(tr('Lock & Sign Out', 'قفل و خروج'))}</button>
        </div>
      </div>
    </header>
    <main class="admin-main">
      <section class="admin-kpi-grid" aria-label="${esc(tr('Summary counts', 'آمار کلی'))}">
        <div class="admin-kpi"><div class="admin-kpi__label">${esc(tr('Matches', 'مسابقات'))}</div><div class="admin-kpi__value">${safeData.matches.length}</div></div>
        <div class="admin-kpi"><div class="admin-kpi__label">${esc(tr('Players', 'بازیکنان'))}</div><div class="admin-kpi__value">${safeData.players.length}</div></div>
        <div class="admin-kpi"><div class="admin-kpi__label">${esc(tr('Teams', 'تیم‌ها'))}</div><div class="admin-kpi__value">${safeData.teams.length}</div></div>
        <div class="admin-kpi"><div class="admin-kpi__label">${esc(tr('Maps', 'مپ‌ها'))}</div><div class="admin-kpi__value">${safeData.maps.length}</div></div>
        <div class="admin-kpi"><div class="admin-kpi__label">${esc(tr('Series', 'سریزها'))}</div><div class="admin-kpi__value">${safeData.categories.length}</div></div>
        <div class="admin-kpi"><div class="admin-kpi__label">${esc(tr('Linked Gmail', 'جیمیل متصل'))}</div><div class="admin-kpi__value">${linkedCount}</div></div>
      </section>
      <nav class="admin-tabs" role="tablist" aria-label="${esc(tr('Admin sections', 'بخش‌های مدیریت'))}">
        ${tabs.map((t) => `<button type="button" role="tab" aria-selected="${t.key === activeTab ? 'true' : 'false'}" class="admin-tab ${t.key === activeTab ? 'is-active' : ''}" data-admin-tab="${t.key}">${esc(tr(t.en, t.fa))} <span>(${t.count})</span></button>`).join('')}
      </nav>
      ${state.error ? (
        ADMIN_DRIVE_ERROR_CODES.has(state.lastSaveErrorCode || '')
          ? `<div class="admin-error-box admin-error-box--with-action" role="alert">
               <span>${esc(state.error)}</span>
               <div class="admin-drive-bar__actions">
                 ${state.lastSaveErrorCode === 'DRIVE_FOLDER_ACCESS_REQUIRED' && getAdminDriveToken()
                   ? `<button type="button" class="btn btn--primary btn--sm" data-admin-drive-pick ${adminDriveMem.picking ? 'disabled' : ''}>${esc(tr('Select Target Folder', 'تأیید پوشهٔ مقصد'))}</button>`
                   : ''}
                 <button type="button" class="admin-google-btn" data-admin-drive-reconnect ${adminDriveMem.connecting ? 'disabled' : ''}>
                   ${renderGoogleMarkSvg()}
                   <span>${esc(tr('Reconnect Google Drive', 'اتصال / ریکانت به گوگل درایو'))}</span>
                 </button>
               </div>
             </div>`
          : `<div class="admin-error-box" role="alert">${esc(state.error)}</div>`
      ) : ''}
      ${panelHtml}
    </main>`;
}

async function refreshData() {
  const [data, linksRes, healthRes, driveCfgRes, oauthCfgRes] = await Promise.all([
    apiJson('/api/data'),
    state.pin ? apiJson('/api/admin/lobby-links/status', { method: 'POST', body: JSON.stringify({ pin: state.pin }) }).catch(() => null) : Promise.resolve(null),
    state.pin ? apiJson('/api/admin/pipeline-health', { method: 'POST', body: JSON.stringify({ pin: state.pin }) }).catch(() => null) : Promise.resolve(null),
    state.pin ? apiJson('/api/admin/drive-config', { method: 'POST', body: JSON.stringify({ pin: state.pin }) }).catch(() => null) : Promise.resolve(null),
    apiJson('/api/firebase-config').catch(() => null),
  ]);
  state.data = normalizeData(data);
  if (Array.isArray(linksRes?.links)) {
    state.lobbyLinks = linksRes.links;
    state.linksError = '';
  }
  if (healthRes && healthRes.ok === true) {
    state.pipelineHealth = healthRes;
    state.healthError = '';
  }
  if (driveCfgRes && driveCfgRes.ok === true) {
    adminDriveMem.serverCfg = driveCfgRes;
  }
  if (oauthCfgRes && typeof oauthCfgRes === 'object') {
    adminDriveMem.oauthCfg = oauthCfgRes;
  }
  void loadAdminGisScript().catch(() => false);
}

async function fetchPipelineHealth({ showErrors = true } = {}) {
  if (!state.pin) return;
  state.healthLoading = true;
  state.healthError = '';
  render();
  try {
    const res = await apiJson('/api/admin/pipeline-health', {
      method: 'POST',
      body: JSON.stringify({ pin: state.pin }),
    });
    if (res && res.ok === true) {
      state.pipelineHealth = res;
    }
  } catch (err) {
    state.healthError = err?.message || tr('Failed to load pipeline health.', 'خطا در دریافت وضعیت سلامت پایپ‌لاین.');
    if (showErrors) showToast(state.healthError, 'err');
  } finally {
    state.healthLoading = false;
    render();
  }
}

async function fetchLobbyLinksStatus({ showErrors = true } = {}) {
  if (!state.pin) return;
  state.linksLoading = true;
  state.linksError = '';
  try {
    const res = await apiJson('/api/admin/lobby-links/status', {
      method: 'POST',
      body: JSON.stringify({ pin: state.pin }),
    });
    state.lobbyLinks = Array.isArray(res?.links) ? res.links : [];
  } catch (err) {
    state.linksError = err?.message || tr('Failed to load lobby links.', 'خطا در دریافت وضعیت اتصال گوگل.');
    if (showErrors) showToast(state.linksError, 'err');
  } finally {
    state.linksLoading = false;
    render();
  }
}

async function saveGoogleLink(playerId, email) {
  state.busy = true;
  state.linksError = '';
  render();
  try {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const res = await apiJson('/api/admin/lobby-links/link', {
      method: 'POST',
      body: JSON.stringify({ pin: state.pin, playerId, email: cleanEmail }),
    });
    if (Array.isArray(res?.links)) state.lobbyLinks = res.links;
    if (cleanEmail && state.latestInvite?.playerId === String(playerId)) {
      state.latestInvite = null;
    }
    state.data = normalizeData(await apiJson('/api/data'));
    showToast(cleanEmail ? tr(`Linked ${cleanEmail} to lobby member.`, `ایمیل ${cleanEmail} متصل شد.`) : tr('Google link removed.', 'اتصال ایمیل گوگل قطع شد.'), 'ok');
  } catch (err) {
    state.linksError = err?.message || tr('Failed to update Google link.', 'به‌روزرسانی اتصال گوگل ناموفق بود.');
    showToast(state.linksError, 'err');
  } finally {
    state.busy = false;
    render();
  }
}

async function manageInviteCode(playerId, { revoke = false, ttlHours = state.inviteTtlHours } = {}) {
  state.busy = true;
  state.linksError = '';
  render();
  try {
    const res = await apiJson('/api/admin/lobby-links/invite', {
      method: 'POST',
      body: JSON.stringify({ pin: state.pin, playerId, revoke, ttlHours }),
    });
    if (Array.isArray(res?.links)) state.lobbyLinks = res.links;
    if (revoke) {
      if (state.latestInvite?.playerId === String(playerId)) state.latestInvite = null;
      showToast(tr('Invite code revoked.', 'کد دعوت فعال باطل شد.'), 'ok');
    } else {
      state.latestInvite = {
        playerId: String(playerId),
        code: String(res?.inviteCode || ''),
        expiresAt: String(res?.inviteExpiresAt || ''),
      };
      showToast(tr('One-time invite created — copy it now.', 'کد دعوت یک‌بارمصرف صادر شد؛ همین الان کپی کنید.'), 'ok');
    }
  } catch (err) {
    state.linksError = err?.message || tr('Invite operation failed.', 'عملیات کد دعوت ناموفق بود.');
    showToast(state.linksError, 'err');
  } finally {
    state.busy = false;
    render();
  }
}

async function copyInviteCode(code) {
  try {
    if (!code) return;
    if (globalThis.navigator?.clipboard?.writeText) {
      await globalThis.navigator.clipboard.writeText(code);
    } else {
      const ta = document.createElement('textarea');
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(tr('Invite code copied.', 'کد دعوت کپی شد.'), 'ok');
  } catch {
    showToast(tr('Copy failed — please select the code manually.', 'کپی خودکار ممکن نشد؛ کد را دستی کپی کنید.'), 'err');
  }
}

async function saveItem(type, item, { preserveMatchDraft = false } = {}) {
  state.busy = true;
  state.error = '';
  state.lastSaveErrorCode = '';
  render();
  try {
    const reqHeaders = {};
    if (type === 'matches' && item?.demoJobId) {
      const adminDriveToken = getAdminDriveToken();
      if (adminDriveToken) {
        reqHeaders['X-Drive-Access-Token'] = adminDriveToken;
      }
    }
    const next = await apiJson('/api/save', {
      method: 'POST',
      headers: reqHeaders,
      body: JSON.stringify({ pin: state.pin, type, item }),
    });
    state.data = normalizeData(next);
    if (!preserveMatchDraft) {
      if (type === 'matches') {
        resetMatchFormState({ discardServerDemo: false });
      }
      state.editingPlayerId = '';
      state.editingCategoryId = '';
    }
    if (state.pin && (type === 'playerAccount' || type === 'players')) {
      const linksRes = await apiJson('/api/admin/lobby-links/status', {
        method: 'POST',
        body: JSON.stringify({ pin: state.pin }),
      }).catch(() => null);
      if (Array.isArray(linksRes?.links)) state.lobbyLinks = linksRes.links;
    }
    showToast(tr('Saved successfully.', 'با موفقیت ذخیره شد.'), 'ok');
    return true;
  } catch (err) {
    const errCode = String(err?.code || '');
    state.lastSaveErrorCode = errCode;
    if (errCode === 'DRIVE_TOKEN_EXPIRED' || errCode === 'DRIVE_SCOPE_MISSING') {
      clearAdminDriveSession();
      adminDriveMem.notice = err?.message || tr('Google Drive session expired. Please reconnect.', 'نشست گوگل درایو منقضی شده است؛ دوباره متصل شوید.');
      adminDriveMem.noticeKind = 'warn';
    } else if (errCode === 'DRIVE_FOLDER_ACCESS_REQUIRED') {
      adminDriveMem.folderChecked = true;
      adminDriveMem.folderGranted = false;
      adminDriveMem.notice = err?.message || tr('Please grant access to the target Drive folder.', 'لطفاً مجوز دسترسی به پوشهٔ مقصد گوگل درایو را تأیید کنید.');
      adminDriveMem.noticeKind = 'warn';
    }
    state.error = err?.message || tr('Save failed.', 'ذخیره ناموفق بود.');
    showToast(state.error, 'err');
    return false;
  } finally {
    state.busy = false;
    render();
  }
}

async function toggleMapPool(mapId, pool, nextEnabled) {
  const field = pool === 'bo3' ? 'bo3Active' : 'bo5Active';
  const label = pool === 'bo3' ? 'BO3' : 'BO5';
  const target = state.data.maps.find((m) => String(m.id) === String(mapId));
  const prevBo3 = target ? isMapInBo3Pool(target) : true;
  const prevBo5 = target ? isMapInBo5Pool(target) : true;
  const prevActive = target ? target.active !== false : true;
  if (target) {
    target[field] = Boolean(nextEnabled);
    target.active = Boolean(isMapInBo3Pool(target) || isMapInBo5Pool(target));
  }
  state.busy = true;
  state.error = '';
  render();
  try {
    const next = await apiJson('/api/save', {
      method: 'POST',
      body: JSON.stringify({
        pin: state.pin,
        type: 'maps',
        item: {
          id: String(mapId),
          [field]: Boolean(nextEnabled),
        },
      }),
    });
    state.data = normalizeData(next);
    showToast(
      nextEnabled
        ? tr(`Map enabled for ${label} draft.`, `مپ در درفت ${label} فعال شد.`)
        : tr(`Map disabled for ${label} draft.`, `مپ از درفت ${label} خارج شد.`),
      'ok'
    );
  } catch (err) {
    if (target) {
      target.bo3Active = prevBo3;
      target.bo5Active = prevBo5;
      target.active = prevActive;
    }
    state.error = err?.message || tr('Failed to update map pool.', 'به‌روزرسانی وضعیت مپ ناموفق بود.');
    showToast(state.error, 'err');
  } finally {
    state.busy = false;
    render();
  }
}

async function createInlineSeries(root) {
  syncMatchFormDraftFromDom(root);
  syncDraftRowsFromDom(root);
  const nameInput = root.querySelector('#inline-series-name');
  const descInput = root.querySelector('#inline-series-desc');
  const name = String(nameInput?.value ?? state.inlineSeriesName ?? '').trim();
  const description = String(descInput?.value ?? state.inlineSeriesDesc ?? '').trim();
  if (!name) {
    showToast(tr('Enter a series name.', 'نام سریز را وارد کنید.'), 'err');
    return;
  }
  const prevIds = new Set(state.data.categories.map((c) => String(c.id)));
  state.inlineSeriesBusy = true;
  state.inlineSeriesName = name;
  state.inlineSeriesDesc = description;
  render();
  try {
    const next = await apiJson('/api/save', {
      method: 'POST',
      body: JSON.stringify({
        pin: state.pin,
        type: 'categories',
        item: { name, description },
      }),
    });
    state.data = normalizeData(next);
    const created = state.data.categories.find((c) => !prevIds.has(String(c.id)))
      || state.data.categories.find((c) => String(c.name).trim() === name);
    state.matchFormDraft = {
      ...(state.matchFormDraft || {}),
      categoryId: created ? String(created.id) : (state.matchFormDraft?.categoryId || ''),
    };
    state.inlineSeriesOpen = false;
    state.inlineSeriesName = '';
    state.inlineSeriesDesc = '';
    showToast(tr('Series created and selected.', 'سریز جدید ساخته و انتخاب شد.'), 'ok');
  } catch (err) {
    showToast(err?.message || tr('Failed to create series.', 'ساخت سریز جدید ناموفق بود.'), 'err');
  } finally {
    state.inlineSeriesBusy = false;
    render();
  }
}

async function deleteItem(type, id) {
  state.busy = true;
  state.error = '';
  render();
  try {
    const next = await apiJson('/api/delete', {
      method: 'POST',
      body: JSON.stringify({ pin: state.pin, type, id }),
    });
    state.data = normalizeData(next);
    if (type === 'matches' && state.editingMatchId === String(id)) {
      resetMatchFormState({ discardServerDemo: false });
    }
    if (type === 'players' && state.editingPlayerId === String(id)) state.editingPlayerId = '';
    if (type === 'categories' && state.editingCategoryId === String(id)) state.editingCategoryId = '';
    showToast(tr('Deleted successfully.', 'با موفقیت حذف شد.'), 'ok');
  } catch (err) {
    state.error = err?.message || tr('Delete failed.', 'حذف ناموفق بود.');
    showToast(state.error, 'err');
  } finally {
    state.busy = false;
    render();
  }
}

function syncMatchFormDraftFromDom(root) {
  const form = root.querySelector('#admin-match-form');
  if (!form) return;
  const val = (sel) => form.querySelector(sel)?.value ?? '';
  state.matchFormDraft = {
    date: val('#m-date'),
    mapId: val('#m-map'),
    team1Id: val('#m-t1'),
    team2Id: val('#m-t2'),
    score1: val('#m-s1'),
    score2: val('#m-s2'),
    categoryId: val('#m-cat'),
    notes: val('#m-notes'),
  };
}

function syncDemoMappingsFromDom(root) {
  const previewPlayers = Array.isArray(state.demoPreview?.players) ? state.demoPreview.players : [];
  if (!previewPlayers.length) return;
  root.querySelectorAll('[data-demo-map-idx]').forEach((rowEl) => {
    const idx = Number(rowEl.getAttribute('data-demo-map-idx'));
    if (!Number.isInteger(idx) || idx < 0) return;
    state.demoRowMappings[idx] = {
      sitePlayerId: rowEl.querySelector('[data-demo-map-field="sitePlayerId"]')?.value || '',
      teamId: rowEl.querySelector('[data-demo-map-field="teamId"]')?.value || '',
    };
  });
}

function syncDraftRowsFromDom(root) {
  const rowEls = root.querySelectorAll('.admin-stat-row');
  if (!rowEls.length && state.matchDraftRows.length) return;
  const rows = [];
  rowEls.forEach((rowEl) => {
    const getVal = (field) => rowEl.querySelector(`[data-stat-field="${field}"]`)?.value ?? '';
    rows.push({
      playerId: getVal('playerId'),
      teamId: getVal('teamId'),
      kills: Number(getVal('kills') || 0),
      deaths: Number(getVal('deaths') || 0),
      assists: Number(getVal('assists') || 0),
      hs: Number(getVal('hs') || 0),
      damage: Number(getVal('damage') || 0),
      adr: Number(getVal('adr') || 0),
      ef: Number(getVal('ef') || 0),
      ud: Number(getVal('ud') || 0),
      mvp: Number(getVal('mvp') || 0),
    });
  });
  state.matchDraftRows = rows;
}

function buildInitialDemoMappings(preview) {
  const players = Array.isArray(preview?.players) ? preview.players : [];
  const t1 = state.matchFormDraft?.team1Id || state.data.teams[0]?.id || '';
  const t2 = state.matchFormDraft?.team2Id || state.data.teams[1]?.id || t1;
  const usedSiteIds = new Set();

  // Pass 1: lock server-assigned 1-to-1 club matches (SteamID / exact / partial / fuzzy)
  const preliminary = players.map((p) => {
    const serverPid = p?.suggestedSitePlayerId ? String(p.suggestedSitePlayerId) : '';
    const validServerPid = serverPid && !usedSiteIds.has(serverPid) && state.data.players.some((cp) => String(cp.id) === serverPid)
      ? serverPid
      : '';
    if (validServerPid) usedSiteIds.add(validServerPid);
    return {
      sitePlayerId: validServerPid,
      matchSource: validServerPid ? (p?.matchSource || 'exact_name') : 'unmatched',
      clubTeamId: '',
      group: Number(p?.group) === 2 ? 2 : 1,
      rawNames: [p?.displayName, p?.name, ...(Array.isArray(p?.namesSeen) ? p.namesSeen : [])].filter(Boolean),
    };
  });

  // Pass 2: client-side fallback for any remaining unmatched row against unassigned club players
  preliminary.forEach((item) => {
    if (!item.sitePlayerId) {
      const localPid = findMatchingClubPlayerId(item.rawNames, state.data.players, usedSiteIds);
      if (localPid) {
        item.sitePlayerId = String(localPid);
        item.matchSource = 'exact_name';
        usedSiteIds.add(String(localPid));
      }
    }
    const clubP = item.sitePlayerId ? state.data.players.find((cp) => String(cp.id) === String(item.sitePlayerId)) : null;
    item.clubTeamId = clubP?.teamId ? String(clubP.teamId) : '';
  });

  let forwardVotes = 0;
  let swapVotes = 0;
  preliminary.forEach((item) => {
    if (!item.clubTeamId) return;
    if (item.group === 1) {
      if (item.clubTeamId === t1) forwardVotes += 1;
      else if (item.clubTeamId === t2) swapVotes += 1;
    } else {
      if (item.clubTeamId === t2) forwardVotes += 1;
      else if (item.clubTeamId === t1) swapVotes += 1;
    }
  });
  const g1Team = swapVotes > forwardVotes ? t2 : t1;
  const g2Team = swapVotes > forwardVotes ? t1 : t2;
  return preliminary.map((item) => ({
    sitePlayerId: item.sitePlayerId,
    matchSource: item.matchSource,
    teamId: String((item.group === 2 ? g2Team : g1Team) || t1),
  }));
}

async function pollAdminDemoStatus(jobId, token) {
  if (!jobId || token !== adminDemoRunToken) return;
  try {
    const st = await apiJson(`/api/demo/status/${encodeURIComponent(jobId)}`, {
      headers: { 'X-Admin-Pin': state.pin },
    });
    if (token !== adminDemoRunToken) return;
    if (st?.progress) {
      const stagePct = Number(st.progress.stagePct) || 0;
      state.demoProgressPct = Math.max(state.demoProgressPct, Number(st.progress.overallPct) || (st.progress.stage === 'uploading' ? Math.round(stagePct * 0.4) : 40 + Math.round(stagePct * 0.55)));
      state.demoProgressDetail = String(st.progress.detail || state.demoProgressDetail);
    }
    if (st?.status === 'ready') {
      clearAdminDemoTimer();
      state.demoBusy = false;
      state.demoProgressPct = 100;
      state.demoPreview = st.preview || {};
      state.demoFolderName = String(st.preview?.defaultFolderName || '');
      state.demoRowMappings = buildInitialDemoMappings(state.demoPreview);
      const matchedMapId = findMatchingMapId(state.demoPreview.mapName, state.data.maps);
      const t1 = state.matchFormDraft?.team1Id || state.data.teams[0]?.id || '';
      const t2 = state.matchFormDraft?.team2Id || state.data.teams[1]?.id || t1;
      const orientedScores = getOrientedDemoScores(state.demoPreview, state.demoRowMappings, t1, t2);
      state.matchFormDraft = {
        ...(state.matchFormDraft || {}),
        ...(state.demoPreview.matchTimeIso ? { date: String(state.demoPreview.matchTimeIso).slice(0, 10) } : {}),
        ...(matchedMapId ? { mapId: matchedMapId } : {}),
        team1Id: t1,
        team2Id: t2,
        score1: orientedScores.score1,
        score2: orientedScores.score2,
      };
      const autoMatchedCount = state.demoRowMappings.filter((m) => Boolean(m?.sitePlayerId)).length;
      const totalPreviewPlayers = Array.isArray(state.demoPreview?.players) ? state.demoPreview.players.length : 0;
      showToast(
        totalPreviewPlayers > 0 && autoMatchedCount === totalPreviewPlayers
          ? tr(`Demo parsed! All ${autoMatchedCount} club players matched automatically.`, `دمو پردازش شد؛ همهٔ ${autoMatchedCount} بازیکن کلاب به‌صورت خودکار تطبیق داده شدند.`)
          : tr(`Demo parsed! ${autoMatchedCount}/${totalPreviewPlayers} players auto-matched. Review and click Apply.`, `دمو پردازش شد؛ ${autoMatchedCount} از ${totalPreviewPlayers} بازیکن خودکار تطبیق داده شدند. بررسی و روی «انتقال به فرم» بزنید.`),
        'ok'
      );
      render();
      return;
    }
    if (st?.status === 'error') {
      clearAdminDemoTimer();
      state.demoBusy = false;
      state.demoError = String(st.error || tr('Demo extraction failed.', 'استخراج دمو ناموفق بود.'));
      showToast(state.demoError, 'err');
      render();
      return;
    }
    render();
    adminDemoPollTimer = setTimeout(() => void pollAdminDemoStatus(jobId, token), 1200);
  } catch (err) {
    if (token !== adminDemoRunToken) return;
    clearAdminDemoTimer();
    state.demoBusy = false;
    state.demoError = err?.message || tr('Failed to check demo status.', 'خطا در بررسی وضعیت دمو.');
    showToast(state.demoError, 'err');
    render();
  }
}

async function startAdminDemoFileUpload(file) {
  if (!file || state.demoBusy) return;
  if (!/\.(dem|dem\.bz2)$/i.test(String(file.name || '').trim())) {
    state.demoError = tr('Only .dem or .dem.bz2 replay files are supported.', 'فقط فایل‌های .dem یا .dem.bz2 پشتیبانی می‌شوند.');
    showToast(state.demoError, 'err');
    render();
    return;
  }
  clearAdminDemoTimer();
  const token = ++adminDemoRunToken;
  state.demoBusy = true;
  state.demoError = '';
  state.demoPreview = null;
  state.demoRowMappings = [];
  state.demoProgressPct = 3;
  state.demoProgressDetail = tr('Initializing demo upload…', 'آماده‌سازی آپلود دمو…');
  render();
  try {
    const totalChunks = Math.max(1, Math.ceil(file.size / ADMIN_DEMO_CHUNK_BYTES));
    const initRes = await apiJson('/api/demo/upload-init', {
      method: 'POST',
      body: JSON.stringify({
        pin: state.pin,
        fileName: file.name,
        fileSize: file.size,
        totalChunks,
      }),
    });
    if (token !== adminDemoRunToken) return;
    const jobId = initRes?.jobId;
    const chunkBytes = Number(initRes?.chunkBytes) || ADMIN_DEMO_CHUNK_BYTES;
    const serverChunks = Number(initRes?.totalChunks) || totalChunks;
    if (!jobId) throw new Error(tr('Failed to start demo upload.', 'شروع آپلود دمو ناموفق بود.'));
    state.demoJobId = jobId;

    const uploadOneChunk = async (chunkIdx) => {
      const start = chunkIdx * chunkBytes;
      const end = Math.min(file.size, start + chunkBytes);
      const chunk = file.slice(start, end);
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (token !== adminDemoRunToken) return;
        try {
          const res = await fetch('/api/demo/upload-chunk', {
            method: 'POST',
            cache: 'no-store',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-Requested-With': 'XMLHttpRequest',
              'X-CS2-Locale': state.locale,
              'X-Admin-Pin': state.pin,
              'X-Demo-Job-Id': jobId,
              'X-Chunk-Index': String(chunkIdx),
            },
            body: chunk,
          });
          const json = await res.json().catch(() => null);
          if (token !== adminDemoRunToken) return;
          if (!res.ok) {
            const err = new Error(json?.error || `Chunk upload failed (${res.status})`);
            err.httpStatus = res.status;
            const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
            if (!retryable || attempt === 2) throw err;
            lastErr = err;
          } else {
            return;
          }
        } catch (err) {
          if (token !== adminDemoRunToken) return;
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
      state.demoProgressPct = Math.max(state.demoProgressPct, Math.round((completedChunks / serverChunks) * 35));
      state.demoProgressDetail = tr(
        `Uploading chunk ${completedChunks} of ${serverChunks}…`,
        `در حال آپلود بخش ${completedChunks} از ${serverChunks}…`,
      );
      const nowMs = Date.now();
      if (completedChunks === serverChunks || completedChunks === 1 || nowMs - lastPaintMs >= 300) {
        lastPaintMs = nowMs;
        render();
      }
    };

    // Upload chunk 0 first so invalid headers fail fast without wasting bandwidth
    await uploadOneChunk(0);
    if (token !== adminDemoRunToken) return;
    onChunkDone();

    if (serverChunks > 1) {
      let nextIdx = 1;
      const workerCount = Math.min(3, serverChunks - 1);
      const runWorker = async () => {
        while (token === adminDemoRunToken) {
          const idx = nextIdx;
          if (idx >= serverChunks) return;
          nextIdx += 1;
          await uploadOneChunk(idx);
          if (token !== adminDemoRunToken) return;
          onChunkDone();
        }
      };
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    }

    if (token !== adminDemoRunToken) return;
    state.demoProgressPct = 38;
    state.demoProgressDetail = tr('Validating header & starting extraction…', 'بررسی فایل و شروع استخراج…');
    render();

    const extRes = await apiJson('/api/demo/extract', {
      method: 'POST',
      body: JSON.stringify({ pin: state.pin, jobId }),
    });
    if (token !== adminDemoRunToken) return;
    if (extRes?.status === 'ready') {
      await pollAdminDemoStatus(jobId, token);
    } else {
      adminDemoPollTimer = setTimeout(() => void pollAdminDemoStatus(jobId, token), 1000);
    }
  } catch (err) {
    if (token !== adminDemoRunToken) return;
    clearAdminDemoTimer();
    state.demoBusy = false;
    state.demoError = err?.message || tr('Demo upload failed.', 'آپلود فایل دمو ناموفق بود.');
    showToast(state.demoError, 'err');
    render();
  }
}

async function startAdminDemoFromUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url || state.demoBusy) return;
  clearAdminDemoTimer();
  const token = ++adminDemoRunToken;
  state.demoUrl = url;
  state.demoBusy = true;
  state.demoError = '';
  state.demoPreview = null;
  state.demoRowMappings = [];
  state.demoProgressPct = 4;
  state.demoProgressDetail = tr('Connecting to replay server…', 'در حال اتصال به سرور دانلود دمو…');
  render();
  try {
    const res = await apiJson('/api/demo/from-url', {
      method: 'POST',
      body: JSON.stringify({ pin: state.pin, url }),
    });
    if (token !== adminDemoRunToken) return;
    if (!res?.jobId) throw new Error(tr('Failed to start URL download.', 'شروع دانلود از لینک ناموفق بود.'));
    state.demoJobId = res.jobId;
    if (res.progress?.detail) state.demoProgressDetail = String(res.progress.detail);
    render();
    adminDemoPollTimer = setTimeout(() => void pollAdminDemoStatus(res.jobId, token), 900);
  } catch (err) {
    if (token !== adminDemoRunToken) return;
    clearAdminDemoTimer();
    state.demoBusy = false;
    state.demoError = err?.message || tr('Failed to fetch demo from URL.', 'دریافت دمو از لینک ناموفق بود.');
    showToast(state.demoError, 'err');
    render();
  }
}

function applyDemoPreviewToForm(root, { silent = false } = {}) {
  syncMatchFormDraftFromDom(root);
  syncDemoMappingsFromDom(root);
  const pv = state.demoPreview;
  if (!pv) return false;
  const matchedMapId = findMatchingMapId(pv.mapName, state.data.maps);
  const t1 = state.matchFormDraft?.team1Id || state.data.teams[0]?.id || '';
  const t2 = state.matchFormDraft?.team2Id || state.data.teams[1]?.id || t1;
  const playerMap = {};
  const nextRows = [];
  (Array.isArray(pv.players) ? pv.players : []).forEach((p, idx) => {
    const mp = state.demoRowMappings[idx] || {};
    const sitePid = String(mp.sitePlayerId || '');
    const teamId = String(mp.teamId || (Number(p.group) === 2 ? t2 : t1));
    const sid = String(p.steamid || p.playerId || '').replace(/^steam:/, '').trim();
    if (sid && sitePid) playerMap[sid] = sitePid;
    if (!sitePid) return;
    nextRows.push({
      playerId: sitePid,
      teamId,
      kills: Number(p.kills) || 0,
      deaths: Number(p.deaths) || 0,
      assists: Number(p.assists) || 0,
      hs: Number(p.hs) || 0,
      damage: Number(p.damage) || 0,
      adr: Number(p.adr) || 0,
      ef: Number(p.ef) || 0,
      ud: Number(p.ud) || 0,
      mvp: Number(p.mvp) || 0,
    });
  });
  if (!nextRows.length) {
    showToast(
      tr('Map at least one extracted player to a club member before applying or saving.', 'لطفاً قبل از انتقال یا ثبت مسابقه، حداقل یک بازیکن دمو را به عضو کلاب تطبیق دهید.'),
      'err'
    );
    return false;
  }
  const orientedScores = getOrientedDemoScores(pv, state.demoRowMappings, t1, t2);
  state.demoPlayerMap = playerMap;
  state.matchFormDraft = {
    ...(state.matchFormDraft || {}),
    date: pv.matchTimeIso ? String(pv.matchTimeIso).slice(0, 10) : (state.matchFormDraft?.date || new Date().toISOString().slice(0, 10)),
    mapId: matchedMapId || state.matchFormDraft?.mapId || state.data.maps[0]?.id || '',
    team1Id: t1,
    team2Id: t2,
    score1: orientedScores.score1,
    score2: orientedScores.score2,
  };
  state.matchDraftRows = nextRows;
  state.demoPreview = null;
  state.demoRowMappings = [];
  state.matchEntryMode = 'manual';
  if (!silent) {
    showToast(
      tr(`Applied ${nextRows.length} mapped players to the form. Review and click Save Match.`, `${nextRows.length} بازیکن با تمام آمار ۲ صفحه‌ای به فرم منتقل شد. بررسی و ثبت کنید.`),
      'ok'
    );
    render();
  }
  return true;
}

async function runAdminScoreboardOcr(root) {
  if (!adminOcrFile1 && !adminOcrFile2) {
    state.ocrError = tr('Select at least one scoreboard screenshot.', 'حداقل یک تصویر اسکوربورد انتخاب کنید.');
    showToast(state.ocrError, 'err');
    render();
    return;
  }
  syncMatchFormDraftFromDom(root);
  state.ocrBusy = true;
  state.ocrError = '';
  state.ocrWarnings = [];
  render();
  try {
    const images = [];
    if (adminOcrFile1) images.push(await fileToDataUrl(adminOcrFile1));
    if (adminOcrFile2) images.push(await fileToDataUrl(adminOcrFile2));
    const res = await apiJson('/api/parse-scoreboard', {
      method: 'POST',
      body: JSON.stringify({
        pin: state.pin,
        images,
        knownPlayers: state.data.players.map((p) => p.name).filter(Boolean),
      }),
    });
    state.ocrWarnings = Array.isArray(res?.warnings) ? res.warnings : [];
    state.ocrDetectedPages = res?.detectedPages || null;
    const t1 = state.matchFormDraft?.team1Id || state.data.teams[0]?.id || '';
    const t2 = state.matchFormDraft?.team2Id || state.data.teams[1]?.id || t1;
    const fallbackPlayerId = state.data.players[0]?.id || '';
    const mapRow = (p, teamId) => ({
      playerId: findMatchingClubPlayerId(p?.name, state.data.players) || fallbackPlayerId,
      teamId,
      kills: Number(p?.kills) || 0,
      deaths: Number(p?.deaths) || 0,
      assists: Number(p?.assists) || 0,
      hs: Number(p?.hs) || 0,
      damage: Number(p?.damage) || 0,
      adr: Number(p?.adr) || 0,
      ef: Number(p?.ef) || 0,
      ud: Number(p?.ud) || 0,
      mvp: Number(p?.mvp) || 0,
    });
    const rows = [
      ...(Array.isArray(res?.team1Players) ? res.team1Players.map((p) => mapRow(p, t1)) : []),
      ...(Array.isArray(res?.team2Players) ? res.team2Players.map((p) => mapRow(p, t2)) : []),
    ];
    const matchedMapId = findMatchingMapId(res?.mapName, state.data.maps);
    state.matchFormDraft = {
      ...(state.matchFormDraft || {}),
      mapId: matchedMapId || state.matchFormDraft?.mapId || state.data.maps[0]?.id || '',
      score1: Number(res?.team1Score ?? state.matchFormDraft?.score1 ?? 0),
      score2: Number(res?.team2Score ?? state.matchFormDraft?.score2 ?? 0),
    };
    if (rows.length) {
      state.matchDraftRows = rows;
    }
    showToast(
      tr(`Extracted ${rows.length} player rows from screenshot(s). Review player names & save.`, `${rows.length} بازیکن با تمام ستون‌ها استخراج شد. نام‌ها را بررسی کرده و ذخیره کنید.`),
      'ok'
    );
  } catch (err) {
    state.ocrError = err?.message || tr('OCR analysis failed.', 'تحلیل تصاویر اسکوربورد ناموفق بود.');
    showToast(state.ocrError, 'err');
  } finally {
    state.ocrBusy = false;
    render();
  }
}

function bindEvents(root) {
  root.querySelectorAll('[data-admin-locale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-admin-locale');
      if (next === 'en' || next === 'fa') {
        state.locale = next;
        syncDocDir();
        render();
      }
    });
  });

  if (!state.verified) {
    root.querySelector('#admin-login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = root.querySelector('#admin-pin-input');
      const pin = String(input?.value || '').trim();
      if (!pin) return;
      state.busy = true;
      state.error = '';
      render();
      try {
        const res = await apiJson('/api/verify', {
          method: 'POST',
          body: JSON.stringify({ pin }),
        });
        if (res === true || res?.ok === true) {
          state.pin = pin;
          state.verified = true;
          await refreshData();
          showToast(tr('Console unlocked.', 'کنسول باز شد.'), 'ok');
        } else {
          state.error = tr('Invalid admin PIN.', 'پین مدیریت نامعتبر است.');
        }
      } catch (err) {
        state.error = err?.message || tr('Invalid admin PIN.', 'پین مدیریت نامعتبر است.');
      } finally {
        state.busy = false;
        render();
      }
    });
    return;
  }

  root.querySelector('[data-admin-signout]')?.addEventListener('click', () => {
    resetMatchFormState({ discardServerDemo: true });
    clearAdminDriveSession({ clearConfig: true });
    state.pin = '';
    state.verified = false;
    state.error = '';
    state.lastSaveErrorCode = '';
    state.lobbyLinks = [];
    state.linksError = '';
    state.latestInvite = null;
    state.selectedLinkPlayerId = '';
    state.pipelineHealth = null;
    state.healthLoading = false;
    state.healthError = '';
    state.editingPlayerId = '';
    state.editingCategoryId = '';
    render();
  });

  root.querySelectorAll('[data-admin-drive-connect]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncMatchFormDraftFromDom(root);
      syncDraftRowsFromDom(root);
      void connectAdminGoogleDrive({ switchAccount: false });
    });
  });

  root.querySelectorAll('[data-admin-drive-reconnect]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncMatchFormDraftFromDom(root);
      syncDraftRowsFromDom(root);
      void connectAdminGoogleDrive({ switchAccount: true });
    });
  });

  root.querySelectorAll('[data-admin-drive-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncMatchFormDraftFromDom(root);
      syncDraftRowsFromDom(root);
      void grantAdminSecretFolderWithPicker();
    });
  });

  root.querySelectorAll('[data-admin-drive-disconnect]').forEach((btn) => {
    btn.addEventListener('click', () => {
      clearAdminDriveSession();
      showToast(tr('Google Drive disconnected.', 'اتصال گوگل درایو قطع شد.'), 'ok');
      render();
    });
  });

  root.querySelector('[data-admin-refresh]')?.addEventListener('click', async () => {
    try {
      await refreshData();
      showToast(tr('Data refreshed.', 'داده‌ها بروزرسانی شد.'), 'ok');
      render();
    } catch (err) {
      showToast(err?.message || tr('Refresh failed.', 'بروزرسانی ناموفق بود.'), 'err');
    }
  });

  root.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-admin-tab');
      if (VALID_TABS.includes(next)) {
        state.tab = next;
        state.error = '';
        state.lastSaveErrorCode = '';
        render();
        try {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        } catch {
          window.scrollTo(0, 0);
        }
        if (document.documentElement) document.documentElement.scrollTop = 0;
        if (document.body) document.body.scrollTop = 0;
        if (next === 'links' && !state.lobbyLinks.length && !state.linksLoading) {
          fetchLobbyLinksStatus({ showErrors: false });
        }
        if (next === 'health' && !state.pipelineHealth && !state.healthLoading) {
          void fetchPipelineHealth({ showErrors: false });
        }
      }
    });
  });

  root.querySelector('[data-health-refresh]')?.addEventListener('click', () => {
    void fetchPipelineHealth({ showErrors: true });
  });

  root.querySelectorAll('[data-cancel-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.getAttribute('data-cancel-edit');
      if (kind === 'matches') {
        resetMatchFormState({ discardServerDemo: true });
      } else if (kind === 'players') state.editingPlayerId = '';
      else if (kind === 'categories') state.editingCategoryId = '';
      render();
    });
  });

  root.querySelectorAll('[data-match-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-match-mode');
      if (!['manual', 'demo', 'ocr'].includes(mode)) return;
      syncMatchFormDraftFromDom(root);
      syncDraftRowsFromDom(root);
      syncDemoMappingsFromDom(root);
      state.matchEntryMode = mode;
      render();
    });
  });

  root.querySelector('[data-toggle-inline-series]')?.addEventListener('click', () => {
    syncMatchFormDraftFromDom(root);
    syncDraftRowsFromDom(root);
    state.inlineSeriesOpen = !state.inlineSeriesOpen;
    render();
  });

  root.querySelector('[data-cancel-inline-series]')?.addEventListener('click', () => {
    syncMatchFormDraftFromDom(root);
    syncDraftRowsFromDom(root);
    state.inlineSeriesOpen = false;
    state.inlineSeriesName = '';
    state.inlineSeriesDesc = '';
    render();
  });

  root.querySelector('#inline-series-name')?.addEventListener('input', (e) => {
    state.inlineSeriesName = String(e.currentTarget.value || '');
  });
  root.querySelector('#inline-series-desc')?.addEventListener('input', (e) => {
    state.inlineSeriesDesc = String(e.currentTarget.value || '');
  });

  root.querySelector('[data-save-inline-series]')?.addEventListener('click', () => {
    void createInlineSeries(root);
  });

  root.querySelector('#admin-demo-url')?.addEventListener('input', (e) => {
    state.demoUrl = String(e.currentTarget.value || '');
  });

  root.querySelector('#admin-demo-file')?.addEventListener('change', (e) => {
    const file = e.currentTarget.files?.[0];
    if (file) {
      syncMatchFormDraftFromDom(root);
      syncDraftRowsFromDom(root);
      void startAdminDemoFileUpload(file);
    }
    e.currentTarget.value = '';
  });

  root.querySelector('[data-run-demo-url]')?.addEventListener('click', () => {
    syncMatchFormDraftFromDom(root);
    syncDraftRowsFromDom(root);
    const val = root.querySelector('#admin-demo-url')?.value || state.demoUrl || '';
    void startAdminDemoFromUrl(val);
  });

  root.querySelector('[data-cancel-demo]')?.addEventListener('click', () => {
    const prevJobId = state.demoJobId;
    clearAdminDemoTimer();
    adminDemoRunToken += 1;
    state.demoBusy = false;
    state.demoProgressPct = 0;
    state.demoProgressDetail = '';
    state.demoJobId = '';
    state.demoPreview = null;
    state.demoRowMappings = [];
    if (prevJobId && state.pin) {
      void apiJson('/api/demo/discard', {
        method: 'POST',
        body: JSON.stringify({ pin: state.pin, jobId: prevJobId }),
      }).catch(() => {});
    }
    render();
  });

  root.querySelector('[data-discard-demo]')?.addEventListener('click', () => {
    const prevJobId = state.demoJobId;
    state.demoJobId = '';
    state.demoFolderName = '';
    state.demoPlayerMap = {};
    state.demoPreview = null;
    state.demoRowMappings = [];
    state.demoProgressPct = 0;
    state.demoProgressDetail = '';
    if (prevJobId && state.pin) {
      void apiJson('/api/demo/discard', {
        method: 'POST',
        body: JSON.stringify({ pin: state.pin, jobId: prevJobId }),
      }).catch(() => {});
    }
    render();
  });

  root.querySelector('[data-apply-demo-preview]')?.addEventListener('click', () => {
    applyDemoPreviewToForm(root);
  });

  root.querySelector('#admin-ocr-file-1')?.addEventListener('change', (e) => {
    syncMatchFormDraftFromDom(root);
    syncDraftRowsFromDom(root);
    adminOcrFile1 = e.currentTarget.files?.[0] || null;
    state.ocr1Name = adminOcrFile1?.name || '';
    render();
  });

  root.querySelector('#admin-ocr-file-2')?.addEventListener('change', (e) => {
    syncMatchFormDraftFromDom(root);
    syncDraftRowsFromDom(root);
    adminOcrFile2 = e.currentTarget.files?.[0] || null;
    state.ocr2Name = adminOcrFile2?.name || '';
    render();
  });

  root.querySelector('[data-run-admin-ocr]')?.addEventListener('click', () => {
    void runAdminScoreboardOcr(root);
  });

  root.querySelectorAll('[data-toggle-map-pool]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const pool = chk.getAttribute('data-toggle-map-pool') === 'bo3' ? 'bo3' : 'bo5';
      const mapId = chk.getAttribute('data-map-id') || '';
      void toggleMapPool(mapId, pool, Boolean(chk.checked));
    });
  });

  root.querySelectorAll('[data-edit-match]').forEach((btn) => {
    btn.addEventListener('click', () => {
      resetMatchFormState({ discardServerDemo: true });
      const id = btn.getAttribute('data-edit-match') || '';
      const match = state.data.matches.find((m) => String(m.id) === String(id));
      state.editingMatchId = id;
      state.matchEntryMode = 'manual';
      state.matchDraftRows = Array.isArray(match?.stats)
        ? match.stats.map((s) => ({
            playerId: s.playerId || '',
            teamId: s.teamId || match.team1Id || '',
            kills: s.kills ?? s.k ?? 0,
            deaths: s.deaths ?? s.d ?? 0,
            assists: s.assists ?? s.a ?? 0,
            hs: s.hs ?? s.hsPct ?? 0,
            damage: s.damage ?? s.dmg ?? 0,
            adr: s.adr ?? 0,
            ef: s.ef ?? s.enemiesFlashed ?? 0,
            ud: s.ud ?? s.utilityDamage ?? 0,
            mvp: typeof (s.mvp ?? s.mvps) === 'boolean' ? ((s.mvp ?? s.mvps) ? 1 : 0) : (s.mvp ?? s.mvps ?? 0),
          }))
        : [];
      render();
    });
  });

  root.querySelectorAll('[data-edit-player]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingPlayerId = btn.getAttribute('data-edit-player') || '';
      render();
    });
  });

  root.querySelectorAll('[data-edit-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingCategoryId = btn.getAttribute('data-edit-cat') || '';
      render();
    });
  });

  root.querySelector('[data-add-stat-row]')?.addEventListener('click', () => {
    syncMatchFormDraftFromDom(root);
    syncDraftRowsFromDom(root);
    state.matchDraftRows.push(createEmptyStatRow(state.data.players[0]?.id || '', state.matchFormDraft?.team1Id || state.data.teams[0]?.id || ''));
    render();
  });

  root.querySelectorAll('[data-remove-stat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncMatchFormDraftFromDom(root);
      syncDraftRowsFromDom(root);
      const idx = Number(btn.getAttribute('data-remove-stat'));
      if (Number.isInteger(idx) && idx >= 0) {
        state.matchDraftRows.splice(idx, 1);
      }
      render();
    });
  });

  root.querySelectorAll('[data-delete-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.getAttribute('data-delete-type');
      const id = btn.getAttribute('data-delete-id');
      const label = btn.getAttribute('data-delete-label') || id;
      showConfirm({
        title: tr('Confirm deletion', 'تأیید حذف'),
        body: tr(`Delete "${label}" permanently?`, `آیا از حذف دائمی «${label}» مطمئن هستید؟`),
        confirmLabel: tr('Delete', 'حذف'),
        onConfirm: () => deleteItem(type, id),
      });
    });
  });

  root.querySelector('#admin-match-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    syncMatchFormDraftFromDom(root);
    syncDraftRowsFromDom(root);
    const autoAppliedDemo = Boolean(state.demoPreview);
    if (autoAppliedDemo) {
      const applied = applyDemoPreviewToForm(root, { silent: true });
      if (!applied) return;
    }
    const fd = new FormData(e.currentTarget);
    const draft = state.matchFormDraft || {};
    const team1Id = String((autoAppliedDemo ? draft.team1Id : fd.get('team1Id')) || '');
    const team2Id = String((autoAppliedDemo ? draft.team2Id : fd.get('team2Id')) || '');
    if (team1Id && team1Id === team2Id) {
      showToast(tr('Please select two different teams.', 'لطفاً دو تیم متفاوت انتخاب کنید.'), 'err');
      return;
    }
    const mapId = String((autoAppliedDemo ? draft.mapId : fd.get('mapId')) || '');
    const mapObj = state.data.maps.find((m) => String(m.id) === mapId);
    const t1Obj = state.data.teams.find((t) => String(t.id) === team1Id);
    const t2Obj = state.data.teams.find((t) => String(t.id) === team2Id);
    const playerRows = Array.isArray(state.matchDraftRows)
      ? state.matchDraftRows.filter((r) => r && String(r.playerId || '').trim())
      : [];
    if (state.demoJobId && !playerRows.length) {
      showToast(
        tr('Map the extracted demo players to club members before saving this match.', 'لطفاً قبل از ثبت این بازی، بازیکنان دمو را به اعضای کلاب متصل کنید تا جدول امتیاز و پنل اعضا پر شود.'),
        'err'
      );
      return;
    }
    const payload = {
      id: String(fd.get('id') || '').trim() || undefined,
      date: String((autoAppliedDemo ? draft.date : fd.get('date')) || ''),
      mapId,
      mapName: mapObj?.name || '',
      team1Id,
      team1Name: t1Obj?.name || '',
      team2Id,
      team2Name: t2Obj?.name || '',
      score1: Number((autoAppliedDemo ? draft.score1 : fd.get('score1')) || 0),
      score2: Number((autoAppliedDemo ? draft.score2 : fd.get('score2')) || 0),
      categoryId: String(fd.get('categoryId') || ''),
      notes: String(fd.get('notes') || '').trim(),
      players: playerRows,
    };
    if (state.demoJobId) {
      payload.demoJobId = state.demoJobId;
      payload.demoFolderName = state.demoFolderName || `${mapObj?.name || 'CS2'} ${payload.score1}-${payload.score2}`;
      payload.demoPlayerMap = state.demoPlayerMap || {};
    }
    await saveItem('matches', payload);
  });

  root.querySelector('#admin-player-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await saveItem('players', {
      id: String(fd.get('id') || '').trim() || undefined,
      name: String(fd.get('name') || '').trim(),
      teamId: String(fd.get('teamId') || ''),
      username: String(fd.get('username') || '').trim() || undefined,
      password: String(fd.get('password') || '') || undefined,
      clearAccount: fd.get('clearAccount') === '1',
    });
  });

  root.querySelector('#admin-team-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await saveItem('teams', {
      name: String(fd.get('name') || '').trim(),
      tag: String(fd.get('tag') || '').trim(),
    });
  });

  root.querySelector('#admin-map-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const rawImage = String(fd.get('image') || '').trim();
    const image = rawImage ? safeImgUrl(rawImage) : '';
    if (rawImage && !image) {
      showToast(tr('Image URL must start with /assets/, https://, http://, or valid image data URL.', 'آدرس تصویر نامعتبر است.'), 'err');
      return;
    }
    const bo3Active = fd.get('bo3Active') === '1';
    const bo5Active = fd.get('bo5Active') === '1';
    await saveItem('maps', {
      name: String(fd.get('name') || '').trim(),
      image,
      active: bo3Active || bo5Active,
      bo3Active,
      bo5Active,
    });
  });

  root.querySelector('#admin-cat-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await saveItem('categories', {
      id: String(fd.get('id') || '').trim() || undefined,
      name: String(fd.get('name') || '').trim(),
      description: String(fd.get('description') || '').trim(),
      matchIds: fd.getAll('matchIds').map((x) => String(x)),
    });
  });

  root.querySelector('#link-player-select')?.addEventListener('change', (e) => {
    state.selectedLinkPlayerId = String(e.currentTarget.value || '');
    state.linksError = '';
    render();
  });

  root.querySelectorAll('[data-select-link-player]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedLinkPlayerId = String(btn.getAttribute('data-select-link-player') || '');
      state.linksError = '';
      render();
    });
  });

  root.querySelector('[data-links-refresh]')?.addEventListener('click', () => {
    fetchLobbyLinksStatus({ showErrors: true });
  });

  root.querySelector('#admin-account-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await saveItem('playerAccount', {
      playerId: String(fd.get('playerId') || '').trim(),
      username: String(fd.get('username') || '').trim(),
      password: String(fd.get('password') || '') || undefined,
    });
  });

  root.querySelector('[data-clear-account]')?.addEventListener('click', (e) => {
    const playerId = e.currentTarget.getAttribute('data-clear-account') || '';
    const label = e.currentTarget.getAttribute('data-link-label') || playerId;
    showConfirm({
      title: tr('Remove login account', 'حذف حساب ورود'),
      body: tr(`Remove backup username/password and links for "${label}"?`, `آیا حساب ورود و اتصال جیمیل «${label}» حذف شود؟`),
      confirmLabel: tr('Remove Account', 'حذف حساب'),
      onConfirm: () => saveItem('playerAccount', { playerId, clearAccount: true }),
    });
  });

  root.querySelector('#admin-google-link-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const playerId = String(fd.get('playerId') || '').trim();
    const email = String(fd.get('email') || '').trim();
    if (!email) {
      showToast(tr('Please enter a Gmail address.', 'لطفاً ایمیل گوگل را وارد کنید.'), 'err');
      return;
    }
    await saveGoogleLink(playerId, email);
  });

  root.querySelectorAll('[data-link-unlink]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const playerId = btn.getAttribute('data-link-unlink') || '';
      const label = btn.getAttribute('data-link-label') || playerId;
      showConfirm({
        title: tr('Unlink Google account', 'لغو اتصال جیمیل'),
        body: tr(`Unlink Google account for "${label}"? Backup username/password will be kept.`, `آیا اتصال ایمیل گوگل برای «${label}» قطع شود؟ (حساب پشتیبان حفظ می‌شود)`),
        confirmLabel: tr('Unlink', 'قطع اتصال'),
        onConfirm: () => saveGoogleLink(playerId, ''),
      });
    });
  });

  root.querySelector('#admin-invite-ttl')?.addEventListener('change', (e) => {
    const ttl = Number(e.currentTarget.value);
    if (ttl === 24 || ttl === 72 || ttl === 168) state.inviteTtlHours = ttl;
  });

  root.querySelector('[data-invite-generate]')?.addEventListener('click', async (e) => {
    const playerId = e.currentTarget.getAttribute('data-invite-generate') || '';
    const ttl = Number(root.querySelector('#admin-invite-ttl')?.value || state.inviteTtlHours || 72);
    state.inviteTtlHours = ttl;
    await manageInviteCode(playerId, { revoke: false, ttlHours: ttl });
  });

  root.querySelectorAll('[data-invite-revoke]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const playerId = btn.getAttribute('data-invite-revoke') || '';
      const label = btn.getAttribute('data-link-label') || playerId;
      showConfirm({
        title: tr('Revoke invite code', 'ابطال کد دعوت'),
        body: tr(`Revoke active CS2L- invite code for "${label}"?`, `آیا کد دعوت فعال CS2L- برای «${label}» باطل شود؟`),
        confirmLabel: tr('Revoke', 'ابطال کد'),
        onConfirm: () => manageInviteCode(playerId, { revoke: true }),
      });
    });
  });

  root.querySelector('[data-copy-invite]')?.addEventListener('click', (e) => {
    copyInviteCode(e.currentTarget.getAttribute('data-copy-invite') || '');
  });
}

function render() {
  const root = document.getElementById('admin-root');
  if (!root) return;
  syncDocDir();
  root.innerHTML = state.verified
    ? renderAdminWorkspaceHtml({ tab: state.tab, data: state.data, pipelineHealth: state.pipelineHealth })
    : renderAdminLoginHtml({ error: state.error, busy: state.busy });
  bindEvents(root);
}

export function mountAdminApp() {
  if (typeof document === 'undefined' || !document.getElementById('admin-root')) return;
  render();
}

if (typeof document !== 'undefined' && document.getElementById('admin-root')) {
  mountAdminApp();
}
