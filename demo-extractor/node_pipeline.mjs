#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  CALLOUT_MAPPING_VERSION,
  MAP_CALLOUT_ZONES,
  RADAR_CANVAS_SIZE,
  getMapRadarMeta,
  isMapSupportedForCallouts,
  normalizeMapName,
  resolveBombPlantCallout,
  resolveCalloutFromEvent,
  resolveCalloutFromEventDetailed,
  worldToRadarPixel,
  worldToRadarPoint,
} from './map_callouts.mjs';
import {
  computeWinProbability,
  attributeEventSwing,
} from './win_prob_table.mjs';
import {
  encodeMmr1Binary,
  decodeMmr1Binary,
  encodeReplayToGzip,
  decodeReplayFromGzip,
  stripSnapshotsForSlimDeep,
} from './replay_codec.mjs';
import {
  UTILITY_MODEL_VERSION,
  evaluateRoundUtilityEffectiveness,
} from './utility_effectiveness.mjs';
import {
  extractCriticalMoments,
} from './critical_moments.mjs';
import {
  VERDICT_ENGINE_VERSION,
  evaluateMatchVerdicts,
  buildVerdictsCollection,
} from './verdict_engine.mjs';
import {
  analyzeRoundDeathContexts,
} from './tactical_behavior.mjs';
import {
  computeSameDeckDistance,
  isSegmentBlockedByWall,
  loadMapTactics,
} from './tactical_geometry.mjs';

const require = createRequire(import.meta.url);
const demoparser2 = require('@laihoe/demoparser2');
const bz2Codec = require('unbzip2-stream/lib/bzip2');
const bitIterator = require('unbzip2-stream/lib/bit_iterator');

const MAX_DECOMPRESSED_DEM_BYTES = 1024 * 1024 * 1024; // 1 GB guard
const MAX_BZ2_EXPANSION_RATIO = 40; // Reject synthetic bz2 decompression bombs
const MIN_BZ2_RATIO_CHECK_BYTES = 64 * 1024;
const MAX_TINY_BZ2_DECOMPRESSED_BYTES = 4 * 1024 * 1024; // <64 KB archive cannot expand >4 MB
const CONTRACT = 'cs2-demo-extraction';
const CONTRACT_VERSION = '1.0.0';
const TOOL_VERSION = '0.3.0-node';

function assertSafeBz2Expansion(compressedBytes, decompressedBytes) {
  const cBytes = Math.max(0, Number(compressedBytes) || 0);
  const dBytes = Math.max(0, Number(decompressedBytes) || 0);
  if (dBytes > MAX_DECOMPRESSED_DEM_BYTES) {
    throw new Error('حجم فایل دمو پس از استخراج از حد مجاز (۱ گیگابایت) بیشتر است.');
  }
  if (cBytes > 0 && cBytes < MIN_BZ2_RATIO_CHECK_BYTES && dBytes > MAX_TINY_BZ2_DECOMPRESSED_BYTES) {
    throw new Error('نسبت فشرده‌سازی فایل .bz2 مشکوک و غیرمجاز است (محافظت ضدبمب).');
  }
  if (cBytes >= MIN_BZ2_RATIO_CHECK_BYTES && dBytes / cBytes > MAX_BZ2_EXPANSION_RATIO) {
    throw new Error('نسبت بازشدن فایل .bz2 از سقف مجاز فراتر رفت (محافظت ضدبمب).');
  }
}

async function verifyDemMagicHeader(filePath) {
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const hdr = Buffer.alloc(16);
    const { bytesRead } = await fh.read(hdr, 0, 16, 0);
    if (bytesRead < 8) {
      throw new Error('فایل دمو بیش از حد کوتاه یا نامعتبر است.');
    }
    const sig = hdr.subarray(0, 7).toString('ascii');
    const nullTerm = hdr[7] === 0x00;
    if (!nullTerm || (sig !== 'PBDEMS2' && sig !== 'HL2DEMO')) {
      throw new Error('هدر فایل دمو نامعتبر است (فقط PBDEMS2 یا HL2DEMO مجاز است).');
    }
  } finally {
    await fh.close();
  }
}

function emitProgress(stage, stagePct, detail = '') {
  const pct = Math.max(0, Math.min(100, Math.round(Number(stagePct) || 0)));
  process.stdout.write(`PROGRESS:${JSON.stringify({ stage, stagePct: pct, detail })}\n`);
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function sidStr(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || s === '0' || s === 'false' || s === 'null' || s === 'undefined') return null;
  return s;
}

function sideFromTeamNum(teamNumOrSide) {
  if (teamNumOrSide === null || teamNumOrSide === undefined) return null;
  if (typeof teamNumOrSide === 'number') {
    if (teamNumOrSide === 3) return 'CT';
    if (teamNumOrSide === 2) return 'T';
    return null;
  }
  const s = String(teamNumOrSide).trim().toLowerCase().replace(/[_ ]+/g, '-');
  if (s === '3' || s === 'ct' || s === 'counter-terrorist' || s === 'counterterrorist' || s === 'counter-terrorists') {
    return 'CT';
  }
  if (s === '2' || s === 't' || s === 'terrorist' || s === 'terrorists') {
    return 'T';
  }
  return null;
}

function computeCappedHurtDamageList(rows, findRnFn = null) {
  const list = Array.isArray(rows) ? rows : [];
  const indexed = list.map((row, idx) => ({
    row,
    idx,
    tick: finiteOrNull(row?.tick) ?? 0,
  }));
  indexed.sort((a, b) => (a.tick - b.tick) || (a.idx - b.idx));
  const remainingHpByKey = new Map();
  const out = new Array(list.length);
  for (const item of indexed) {
    const h = item.row;
    const rawDmg = Math.max(0, finiteOrNull(h?.dmg_health_raw ?? h?.dmg_health ?? h?.damage_health) ?? 0);
    if (h?.dmg_health_real != null && Number.isFinite(Number(h.dmg_health_real))) {
      out[item.idx] = { rawDmg, realDmg: Math.max(0, Number(h.dmg_health_real)) };
      continue;
    }
    const vicSid = sidStr(h?.user_steamid ?? h?.victim_steamid);
    const rn = h?.round_num != null
      ? Math.round(Number(h.round_num))
      : (typeof findRnFn === 'function' ? findRnFn(h?.tick, h?.total_rounds_played) : null);
    const hpAfter = finiteOrNull(h?.health ?? h?.user_health ?? h?.victim_health);
    let realDmg = rawDmg;
    if (vicSid && rn != null) {
      const key = `${rn}:${vicSid}`;
      const rem = remainingHpByKey.has(key) ? remainingHpByKey.get(key) : 100;
      if (hpAfter != null && hpAfter >= 0 && hpAfter <= rem && (hpAfter > 0 || rawDmg >= rem - 1 || rawDmg === 0)) {
        realDmg = Math.min(rem, Math.max(0, rem - hpAfter));
      } else {
        realDmg = Math.min(rawDmg, rem);
      }
      remainingHpByKey.set(key, Math.max(0, rem - realDmg));
    } else {
      realDmg = Math.min(rawDmg, 100);
    }
    out[item.idx] = { rawDmg, realDmg };
  }
  return out;
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function writeJsonAtomic(targetPath, data) {
  const tmpPath = `${targetPath}.tmp`;
  await fs.promises.writeFile(tmpPath, `${JSON.stringify(data)}\n`, 'utf8');
  await fs.promises.rename(tmpPath, targetPath);
}

function hasBin(bin) {
  if (!bin) return false;
  if (bin.includes('/')) return fs.existsSync(bin);
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of dirs) {
    const p = path.join(d, bin);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return true;
    } catch {}
  }
  return false;
}

async function runCliDecompressToFile(bin, args, dstDemPath, totalSize, label) {
  const ok = await new Promise((resolve) => {
    const outStream = fs.createWriteStream(dstDemPath, { highWaterMark: 4 * 1024 * 1024 });
    let child = null;
    let written = 0;
    let lastEmitTs = 0;
    let failed = false;
    const finish = (res) => {
      if (failed) return;
      failed = true;
      resolve(res);
    };
    try {
      child = spawn(bin, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      outStream.destroy();
      finish(false);
      return;
    }
    child.stderr.on('data', () => {}); // Drain stderr so pipe buffer can never deadlock
    child.stdout.on('data', (chunk) => {
      written += chunk.length;
      try {
        assertSafeBz2Expansion(totalSize, written);
      } catch {
        try { child.kill('SIGKILL'); } catch {}
        outStream.destroy();
        finish(false);
        return;
      }
      const now = Date.now();
      if (now - lastEmitTs >= 350) {
        lastEmitTs = now;
        const estPct = Math.min(95, Math.max(5, Math.round((written / Math.max(1, totalSize * 2.4)) * 100)));
        emitProgress('decompressing', estPct, `${label} (${(written / 1048576).toFixed(1)} MB آزاد شد)`);
      }
    });
    child.stdout.pipe(outStream);
    outStream.on('error', () => {
      try { child.kill('SIGKILL'); } catch {}
      finish(false);
    });
    child.on('error', () => {
      outStream.destroy();
      finish(false);
    });
    let childCode = null;
    let streamDone = false;
    const checkDone = () => {
      if (childCode !== null && streamDone) finish(childCode === 0 && written > 0);
    };
    outStream.on('finish', () => { streamDone = true; checkDone(); });
    child.on('close', (code) => { childCode = code ?? 1; checkDone(); });
  });
  if (ok) {
    const st = await fs.promises.stat(dstDemPath).catch(() => null);
    if (st && st.size > 0) {
      emitProgress('decompressing', 100, `استخراج فایل .dem کامل شد (${(st.size / 1048576).toFixed(1)} MB)`);
      return true;
    }
  }
  await fs.promises.rm(dstDemPath, { force: true }).catch(() => {});
  return false;
}

async function tryFastNativeBz2Decompress(srcPath, dstDemPath, totalSize) {
  const cpuCount = Math.max(1, (await import('node:os')).default.cpus()?.length || 1);
  const scriptDir = path.dirname(new URL(import.meta.url).pathname);

  const runProgressBinary = async (bin, args) => {
    const ok = await new Promise((resolve) => {
      let child;
      try {
        child = spawn(bin, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch {
        resolve(false);
        return;
      }
      let lineBuf = '';
      child.stderr.on('data', () => {}); // Always drain stderr to prevent pipe deadlock
      child.stdout.on('data', (chunk) => {
        lineBuf += chunk.toString('utf8');
        const lines = lineBuf.split(/\r?\n/);
        lineBuf = lines.pop() ?? '';
        for (const l of lines) {
          if (l.startsWith('PROGRESS:')) process.stdout.write(`${l}\n`);
        }
      });
      let bombTriggered = false;
      const bombPoll = setInterval(() => {
        try {
          const cur = fs.statSync(dstDemPath).size;
          assertSafeBz2Expansion(totalSize, cur);
        } catch (err) {
          if (err?.code === 'ENOENT') return;
          bombTriggered = true;
          try { child.kill('SIGKILL'); } catch {}
        }
      }, 250);
      bombPoll.unref?.();
      child.on('error', () => { clearInterval(bombPoll); resolve(false); });
      child.on('close', (code) => {
        clearInterval(bombPoll);
        if (lineBuf.startsWith('PROGRESS:')) process.stdout.write(`${lineBuf}\n`);
        resolve(!bombTriggered && code === 0);
      });
    });
    if (ok) {
      const st = await fs.promises.stat(dstDemPath).catch(() => null);
      if (st && st.size > 0) {
        assertSafeBz2Expansion(totalSize, st.size);
        return true;
      }
    }
    await fs.promises.rm(dstDemPath, { force: true }).catch(() => {});
    return false;
  };

  const ensureExecutable = (binPath) => {
    try {
      if (!fs.existsSync(binPath)) return false;
      const st = fs.statSync(binPath);
      if ((st.mode & 0o111) === 0) {
        try { fs.chmodSync(binPath, 0o755); } catch {}
      }
      fs.accessSync(binPath, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };

  // 1) Fastest engine: vendored mxmlnkn/librapidarchive (ibzip2) — runtime SIMD + LUT Huffman + multi-core (~2.6x-3.5x faster than lbzip2)
  const ibzip2Fast = path.join(scriptDir, 'ibzip2_fast');
  if (fs.existsSync(ibzip2Fast) && ensureExecutable(ibzip2Fast)) {
    if (await runProgressBinary(ibzip2Fast, [srcPath, dstDemPath])) {
      return true;
    }
  }

  // 1b) Host multi-threaded C bzip2 CLI fallbacks if installed
  if (hasBin('lbzip2')) {
    if (await runCliDecompressToFile('lbzip2', ['-d', '-c', '-n', String(cpuCount), srcPath], dstDemPath, totalSize, 'استخراج فوق‌سریع موازی با lbzip2')) {
      return true;
    }
  }
  if (hasBin('pbzip2')) {
    if (await runCliDecompressToFile('pbzip2', ['-d', '-c', `-p${cpuCount}`, srcPath], dstDemPath, totalSize, 'استخراج فوق‌سریع موازی با pbzip2')) {
      return true;
    }
  }

  // 1c) Built-in native multi-core C libbz2 extractor (zero Python/BigInt/GIL overhead)
  const nativeFastBz2 = path.join(scriptDir, 'fast_bz2_native');
  if (fs.existsSync(nativeFastBz2) && ensureExecutable(nativeFastBz2)) {
    if (await runProgressBinary(nativeFastBz2, [srcPath, dstDemPath])) {
      return true;
    }
  }

  // 2) Built-in multi-core parallel C libbz2 extractor (Python stdlib bz2 releases GIL across threads)
  const fastBz2Script = path.join(scriptDir, 'fast_bz2.py');
  const pythonCandidates = [
    process.env.DEMO_PYTHON_BIN,
    '/usr/bin/python3',
    '/usr/bin/python3.11',
    '/usr/bin/python3.10',
    '/usr/local/bin/python3',
    'python3',
  ].filter(Boolean);

  if (fs.existsSync(fastBz2Script)) {
    for (const pyBin of pythonCandidates) {
      if (pyBin.includes('/') && !fs.existsSync(pyBin)) continue;
      if (await runProgressBinary(pyBin, [fastBz2Script, srcPath, dstDemPath])) {
        return true;
      }
    }
  }

  // 3) Native single-threaded C CLI fallbacks (still faster than pure JS)
  if (hasBin('bunzip2')) {
    if (await runCliDecompressToFile('bunzip2', ['-c', srcPath], dstDemPath, totalSize, 'استخراج سریع فایل .dem با bunzip2')) {
      return true;
    }
  }
  if (hasBin('bzip2')) {
    if (await runCliDecompressToFile('bzip2', ['-d', '-c', srcPath], dstDemPath, totalSize, 'استخراج سریع فایل .dem با bzip2')) {
      return true;
    }
  }

  return false;
}

async function decompressBz2WithProgress(srcPath, dstDemPath) {
  const stat = await fs.promises.stat(srcPath);
  const totalSize = Math.max(1, stat.size);
  emitProgress('decompressing', 0, 'شروع استخراج پرسرعت فایل دمو از آرشیو .bz2...');

  const fh = await fs.promises.open(srcPath, 'r');
  try {
    const magicBuf = Buffer.alloc(4);
    const { bytesRead } = await fh.read(magicBuf, 0, 4, 0);
    if (
      bytesRead < 4 ||
      magicBuf[0] !== 0x42 ||
      magicBuf[1] !== 0x5a ||
      magicBuf[2] !== 0x68 ||
      magicBuf[3] < 0x31 ||
      magicBuf[3] > 0x39
    ) {
      throw new Error('فایل انتخاب‌شده یک آرشیو معتبر bzip2 (.bz2) نیست.');
    }
  } finally {
    await fh.close();
  }

  // Prefer native multi-core C libbz2 (lbzip2/pbzip2 -> parallel fast_bz2.py -> bzip2) unless ALLOW_NATIVE_BZIP2 is disabled
  const allowNativeBzip2 = !/^(0|false|no|off)$/i.test(String(process.env.ALLOW_NATIVE_BZIP2 || '').trim());
  if (allowNativeBzip2 && await tryFastNativeBz2Decompress(srcPath, dstDemPath, totalSize)) {
    return;
  }

  // Streaming pure-JS bzip2 fallback using larger preallocated buffers
  const READ_SLICE_BYTES = 8 * 1024 * 1024;
  const OUT_BUF_BYTES = 4 * 1024 * 1024;
  const srcFd = fs.openSync(srcPath, 'r');
  const dstFd = fs.openSync(dstDemPath, 'w');
  let writtenBytes = 0;

  try {
    let filePos = 0;
    let eofReached = false;
    const readBuf = Buffer.allocUnsafe(READ_SLICE_BYTES);
    const nextBuffer = () => {
      if (filePos >= totalSize) {
        eofReached = true;
        throw new Error('پایان غیرمنتظره فایل فشرده .bz2');
      }
      const n = fs.readSync(srcFd, readBuf, 0, READ_SLICE_BYTES, filePos);
      if (n <= 0) {
        eofReached = true;
        throw new Error('پایان غیرمنتظره فایل فشرده .bz2');
      }
      filePos += n;
      return n === READ_SLICE_BYTES ? readBuf : readBuf.subarray(0, n);
    };

    const bitReader = bitIterator(nextBuffer);
    let blockSize = 0;
    let streamCRC = 0;
    let workBuf = null;
    const outArr = new Uint8Array(OUT_BUF_BYTES);
    let outIdx = 0;
    let lastPct = -1;
    let lastTs = 0;
    let blocksProcessed = 0;

    const flushOut = () => {
      if (outIdx <= 0) return;
      writtenBytes += outIdx;
      assertSafeBz2Expansion(totalSize, writtenBytes);
      fs.writeSync(dstFd, outArr, 0, outIdx);
      outIdx = 0;
    };

    const sink = (b) => {
      outArr[outIdx++] = b;
      if (outIdx >= OUT_BUF_BYTES) flushOut();
    };

    while (!eofReached) {
      if (!blockSize) {
        if (totalSize - bitReader.bytesRead < 4) break;
        blockSize = bz2Codec.header(bitReader);
        streamCRC = 0;
        const needed = 100000 * blockSize;
        if (!workBuf || workBuf.length !== needed) {
          workBuf = new Int32Array(needed);
        }
      } else {
        streamCRC = bz2Codec.decompress(bitReader, sink, workBuf, workBuf.length, streamCRC);
        if (streamCRC === null) {
          blockSize = 0;
        }
        blocksProcessed += 1;
        const now = Date.now();
        const pct = Math.min(99, Math.floor((bitReader.bytesRead * 100) / totalSize));
        if (pct >= lastPct + 1 || now - lastTs >= 500) {
          lastPct = pct;
          lastTs = now;
          const totalWritten = writtenBytes + outIdx;
          const mbDone = (totalWritten / (1024 * 1024)).toFixed(1);
          emitProgress('decompressing', pct, `در حال استخراج فایل .dem از .bz2 (${mbDone} MB آزاد شد)`);
        }
        if (blocksProcessed % 4 === 0) {
          await new Promise((r) => setImmediate(r));
        }
      }
    }

    flushOut();
    if (streamCRC !== null && blockSize !== 0) {
      throw new Error('فایل .bz2 ناقص است یا در انتهای جریان قطع شده است.');
    }
  } catch (err) {
    throw new Error(`خطا در باز کردن فایل فشرده .bz2: ${err?.message || err}`);
  } finally {
    try { fs.closeSync(srcFd); } catch {}
    try { fs.closeSync(dstFd); } catch {}
  }

  if (writtenBytes <= 0) {
    throw new Error('فایل .bz2 خالی است یا فایل دموی معتبری در آن یافت نشد.');
  }
  emitProgress('decompressing', 100, `استخراج فایل .dem کامل شد (${(writtenBytes / (1024 * 1024)).toFixed(1)} MB)`);
}

function normalizeDemHeader(rawHeader) {
  if (!rawHeader || typeof rawHeader !== 'object') return {};
  return { ...rawHeader };
}

function isKnifeWeapon(weapon) {
  const w = String(weapon || '').toLowerCase();
  return w.includes('knife') || w.includes('bayonet') || w.includes('karambit') || w.includes('daggers') || w.includes('knifegg');
}

const NON_BALLISTIC_WEAPONS = new Set([
  'knife', 'knife_t', 'knife_ct', 'knife_css', 'knife_karambit', 'knife_m9_bayonet',
  'knife_butterfly', 'knife_flip', 'knife_gut', 'knife_falchion', 'knife_tactical',
  'knife_push', 'knife_bowie', 'knife_ursus', 'knife_gypsy_jackknife', 'knife_stiletto',
  'knife_widowmaker', 'knife_canis', 'knife_cord', 'knife_outdoor', 'knife_skeleton',
  'knife_kukri', 'bayonet', 'karambit', 'daggers', 'knifegg',
  'c4', 'hegrenade', 'flashbang', 'smokegrenade', 'molotov', 'incgrenade', 'decoy',
  'taser', 'zeus', 'fists', 'axe', 'hammer', 'spanner', 'breachcharge', 'bumpmine',
  'shield', 'tagrenade', 'snowball', 'healthshot', 'inferno',
]);

const STANDING_EYE_Z_OFFSET = 64;
const CROUCH_EYE_Z_DELTA = 18;
const MAX_COMBAT_TICK_TARGETS = 28000;
const REPLAY_SNAPSHOT_COLUMNS = Object.freeze([
  'tick',
  'x_q',
  'y_q',
  'z_q',
  'yaw_tenths',
  'pitch_tenths',
  'health',
  'armor',
  'alive',
  'active_weapon',
  'money',
  'equipment_value',
]);
const REPLAY_BASE_INTERVAL_TICKS = 16;
const REPLAY_EVENT_INTERVAL_TICKS = 8;
const REPLAY_EVENT_WINDOW_SEC = 1.5;
const MAX_REPLAY_TICK_TARGETS = 12000;
const REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS = 1; // 64Hz @ 64 tickrate
const REPLAY_ADAPTIVE_UTILITY_INTERVAL_TICKS = 4; // 16Hz @ 64 tickrate (2..4 => 16..32Hz)
const REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS = 8; // 8Hz @ 64 tickrate
const REPLAY_ADAPTIVE_FREEZE_INTERVAL_TICKS = 32; // 2Hz @ 64 tickrate
const REPLAY_ADAPTIVE_COMBAT_WINDOW_SEC = 1.0;
const REPLAY_ADAPTIVE_UTILITY_WINDOW_SEC = 2.0;
const REPLAY_ADAPTIVE_CLOSE_FIRE_RADIUS = 1600;
const REPLAY_ADAPTIVE_FIRE_FALLBACK_WINDOW_SEC = 1.5;
const REPLAY_ADAPTIVE_MAX_GRENADE_FLIGHT_SEC = 4.5;
const MAX_ADAPTIVE_REPLAY_TICK_TARGETS = 24000;
const DEEP_JSON_BUDGET_BYTES = 8 * 1024 * 1024; // ~8 MB optimal Drive/browser budget
const DEEP_TRAJECTORY_MAX_POINTS = 48;
const DEEP_TRAJECTORY_COMPACT_MAX_POINTS = 16;
const REPLAY_BUDGET_COMPACT_INTERVALS = Object.freeze([24, 32, 48]);

function normalizeWeaponId(weapon) {
  const raw = String(weapon || '').trim().toLowerCase();
  if (!raw) return '';
  return raw.replace(/^(?:weapon_|item_)/, '');
}

function isNonBallisticWeapon(weapon) {
  const norm = normalizeWeaponId(weapon);
  if (!norm) return true;
  if (NON_BALLISTIC_WEAPONS.has(norm)) return true;
  return isKnifeWeapon(norm);
}

function isBallisticWeapon(weapon) {
  return !isNonBallisticWeapon(weapon);
}

function roundDec(val, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function finiteOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function computeEyePosition(pos, duckAmount = 0) {
  if (!pos || typeof pos !== 'object') return null;
  const nx = finiteOrNull(pos.x ?? pos.X ?? pos.pos_x);
  const ny = finiteOrNull(pos.y ?? pos.Y ?? pos.pos_y);
  const nz = finiteOrNull(pos.z ?? pos.Z ?? pos.pos_z);
  if (nx == null || ny == null || nz == null) return null;
  const rawDuck = finiteOrNull(duckAmount);
  const clampedDuck = rawDuck == null ? 0 : Math.max(0, Math.min(1, rawDuck));
  const eyeZ = nz + (STANDING_EYE_Z_OFFSET - CROUCH_EYE_Z_DELTA * clampedDuck);
  return {
    x: roundDec(nx, 1),
    y: roundDec(ny, 1),
    z: roundDec(eyeZ, 1),
  };
}

function buildUniquePlayerNameMap(entries = []) {
  const counts = new Map();
  const map = new Map();
  for (const entry of (Array.isArray(entries) ? entries : [])) {
    if (!entry || typeof entry !== 'object') continue;
    const sid = sidStr(entry.steamid ?? entry.steam_id);
    if (!sid) continue;
    const candidateNames = [];
    if (entry.name) candidateNames.push(entry.name);
    if (entry.player_name) candidateNames.push(entry.player_name);
    if (entry.displayName) candidateNames.push(entry.displayName);
    if (Array.isArray(entry.namesSeen)) candidateNames.push(...entry.namesSeen);
    const seenForSid = new Set();
    for (const rawName of candidateNames) {
      const key = String(rawName || '').trim().toLowerCase();
      if (!key || seenForSid.has(key)) continue;
      seenForSid.add(key);
      counts.set(key, (counts.get(key) || 0) + 1);
      map.set(key, sid);
    }
  }
  const unique = new Map();
  for (const [key, sid] of map.entries()) {
    if (counts.get(key) === 1) unique.set(key, sid);
  }
  return unique;
}

function resolveMissingTickSteamId(row, {
  orphanPlayerInfo = null,
  uniqueNameToSid = null,
  allowUnnamedBackfill = true,
} = {}) {
  const existing = sidStr(row?.steamid ?? row?.user_steamid);
  if (existing) return existing;
  const rowName = String(row?.name ?? row?.user_name ?? '').trim();
  if (rowName) {
    if (uniqueNameToSid instanceof Map) {
      const mapped = uniqueNameToSid.get(rowName.toLowerCase());
      if (mapped) return mapped;
    }
    return null;
  }
  if (orphanPlayerInfo?.steamid && allowUnnamedBackfill) {
    if (row?.team_num != null && row.team_num !== '' && sideFromTeamNum(row.team_num) == null) {
      return null;
    }
    return orphanPlayerInfo.steamid;
  }
  return null;
}

function backfillOrphanPlayerInTickRows(rawRows = [], {
  orphanPlayerInfo = null,
  uniqueNameToSid = null,
} = {}) {
  if (!Array.isArray(rawRows) || !rawRows.length) return rawRows;
  if (!orphanPlayerInfo?.steamid && !(uniqueNameToSid instanceof Map && uniqueNameToSid.size)) {
    return rawRows;
  }

  // Only backfill unnamed rows when there is EXACTLY ONE unnamed non-spectator row on that tick,
  // avoiding accidental attribution across multiple bots/HLTV/unknown entities.
  const unnamedCountByTick = new Map();
  if (orphanPlayerInfo?.steamid) {
    for (let i = 0; i < rawRows.length; i++) {
      const r = rawRows[i];
      if (!r || typeof r !== 'object') continue;
      if (sidStr(r.steamid ?? r.user_steamid)) continue;
      if (String(r.name ?? r.user_name ?? '').trim()) continue;
      if (r.team_num != null && r.team_num !== '' && sideFromTeamNum(r.team_num) == null) continue;
      const tk = Math.round(num(r.tick));
      unnamedCountByTick.set(tk, (unnamedCountByTick.get(tk) || 0) + 1);
    }
  }

  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    if (!r || typeof r !== 'object') continue;
    if (sidStr(r.steamid ?? r.user_steamid)) continue;
    const tk = Math.round(num(r.tick));
    const allowUnnamedBackfill = unnamedCountByTick.get(tk) === 1;
    const resolvedSid = resolveMissingTickSteamId(r, {
      orphanPlayerInfo,
      uniqueNameToSid,
      allowUnnamedBackfill,
    });
    if (!resolvedSid) continue;
    r.steamid = resolvedSid;
    if (!String(r.name ?? '').trim() && orphanPlayerInfo?.steamid === resolvedSid && orphanPlayerInfo.name) {
      r.name = orphanPlayerInfo.name;
    }
  }
  return rawRows;
}

function normalizePlayerTickRow(row, roundNum = null) {
  if (!row || typeof row !== 'object') return null;
  const tick = finiteOrNull(row.tick);
  const sid = sidStr(row.steamid ?? row.user_steamid);
  if (tick == null || tick < 0 || !sid) return null;

  const x = finiteOrNull(row.x ?? row.X ?? row.pos_x);
  const y = finiteOrNull(row.y ?? row.Y ?? row.pos_y);
  const z = finiteOrNull(row.z ?? row.Z ?? row.pos_z);
  const vx = finiteOrNull(row.velocity_x ?? row.velocity_X);
  const vy = finiteOrNull(row.velocity_y ?? row.velocity_Y);
  const vz = finiteOrNull(row.velocity_z ?? row.velocity_Z);
  const pitch = finiteOrNull(row.pitch);
  const yaw = finiteOrNull(row.yaw);
  const rawDuck = finiteOrNull(row.duck_amount ?? row.m_flDuckAmount);
  const duckAmount = rawDuck == null ? null : Math.max(0, Math.min(1, roundDec(rawDuck, 3)));
  const isScopedRaw = row.is_scoped ?? row.m_bIsScoped;
  const isScoped = isScopedRaw == null ? null : Boolean(isScopedRaw);
  const weaponRaw = row.active_weapon ?? row.active_weapon_name ?? row.weapon_id ?? row.weapon;
  const activeWeapon = weaponRaw ? (normalizeWeaponId(weaponRaw) || null) : null;
  const speed2d = (vx != null && vy != null) ? roundDec(Math.hypot(vx, vy), 1) : null;

  const existingEye = row.eye_position && typeof row.eye_position === 'object'
    ? (() => {
      const ex = finiteOrNull(row.eye_position.x);
      const ey = finiteOrNull(row.eye_position.y);
      const ez = finiteOrNull(row.eye_position.z);
      return (ex != null && ey != null && ez != null)
        ? { x: roundDec(ex, 1), y: roundDec(ey, 1), z: roundDec(ez, 1) }
        : null;
    })()
    : null;
  const eyePosition = existingEye || (x != null && y != null && z != null ? computeEyePosition({ x, y, z }, duckAmount ?? 0) : null);

  const health = finiteOrNull(row.health);
  const armor = finiteOrNull(row.armor ?? row.armor_value ?? row.m_ArmorValue);
  const balance = finiteOrNull(row.balance ?? row.money);
  const equipVal = finiteOrNull(row.current_equip_value ?? row.equipment_value);
  const aliveRaw = row.is_alive ?? row.alive;
  const aliveVal = typeof aliveRaw === 'boolean'
    ? aliveRaw
    : (aliveRaw === 0 || aliveRaw === 1 ? Boolean(aliveRaw) : undefined);

  return {
    tick: Math.round(tick),
    round_num: roundNum != null ? roundNum : (finiteOrNull(row.round_num) ?? null),
    steamid: sid,
    ...(x != null ? { x: roundDec(x, 1) } : { x: null }),
    ...(y != null ? { y: roundDec(y, 1) } : { y: null }),
    ...(z != null ? { z: roundDec(z, 1) } : { z: null }),
    ...(eyePosition ? { eye_position: eyePosition } : {}),
    velocity_x: vx != null ? roundDec(vx, 2) : null,
    velocity_y: vy != null ? roundDec(vy, 2) : null,
    velocity_z: vz != null ? roundDec(vz, 2) : null,
    speed_2d: speed2d,
    pitch: pitch != null ? roundDec(pitch, 3) : null,
    yaw: yaw != null ? roundDec(yaw, 3) : null,
    is_scoped: isScoped,
    duck_amount: duckAmount,
    active_weapon: activeWeapon,
    ...(aliveVal !== undefined ? { alive: aliveVal } : {}),
    ...(row.spotted != null || row.is_spotted != null ? { spotted: Boolean(row.spotted ?? row.is_spotted) } : {}),
    ...(Array.isArray(row.spotted_by) ? { spotted_by: row.spotted_by.map((id) => sidStr(id)).filter(Boolean) } : {}),
    ...(health != null ? { health: Math.max(0, Math.round(health)) } : {}),
    ...(armor != null ? { armor: Math.max(0, Math.round(armor)) } : {}),
    ...(balance != null ? { balance: Math.max(0, Math.round(balance)) } : {}),
    ...(equipVal != null ? { current_equip_value: Math.max(0, Math.round(equipVal)) } : {}),
  };
}

function buildLiveRoundWindowHelpers(rounds = []) {
  const byRoundNum = new Map();
  const liveWindows = [];
  for (const r of (Array.isArray(rounds) ? rounds : [])) {
    if (!r || r.is_knife_round) continue;
    const rn = finiteOrNull(r.round_num);
    if (rn == null) continue;
    const freezeEnd = finiteOrNull(r.freeze_end_tick);
    const startTick = finiteOrNull(r.start_tick) ?? 0;
    const liveStart = freezeEnd != null && freezeEnd >= startTick ? freezeEnd : startTick;
    const endTick = finiteOrNull(r.official_end_tick) ?? finiteOrNull(r.end_tick) ?? liveStart;
    if (endTick < liveStart) continue;
    const win = { round_num: Math.round(rn), start: Math.round(liveStart), end: Math.round(endTick) };
    byRoundNum.set(win.round_num, win);
    liveWindows.push(win);
  }
  liveWindows.sort((a, b) => a.start - b.start);

  const isLiveMechanicalTick = (tickVal, roundNum = null) => {
    const tk = finiteOrNull(tickVal);
    if (tk == null || tk < 0) return false;
    if (roundNum != null) {
      const win = byRoundNum.get(Math.round(Number(roundNum)));
      if (!win) return false;
      return tk >= win.start && tk <= win.end;
    }
    for (const win of liveWindows) {
      if (tk >= win.start && tk <= win.end) return true;
    }
    return false;
  };

  return { byRoundNum, liveWindows, isLiveMechanicalTick };
}

function filterLiveBallisticShots(shots = [], rounds = []) {
  const hasRoundDefs = Array.isArray(rounds) && rounds.length > 0;
  const { isLiveMechanicalTick } = buildLiveRoundWindowHelpers(rounds);
  const out = [];
  for (const s of (Array.isArray(shots) ? shots : [])) {
    if (!s || !sidStr(s.steamid)) continue;
    if (!isBallisticWeapon(s.weapon)) continue;
    const tk = finiteOrNull(s.tick);
    if (tk == null || tk < 0) continue;
    if (hasRoundDefs && !isLiveMechanicalTick(tk, s.round_num ?? null)) continue;
    out.push({
      tick: Math.round(tk),
      round_num: s.round_num ?? null,
      steamid: sidStr(s.steamid),
      side: s.side ?? null,
      weapon: normalizeWeaponId(s.weapon),
      is_ballistic: true,
    });
  }
  return out;
}

function collectLiveCombatTickTargets({
  shots = [],
  damages = [],
  kills = [],
  rounds = [],
  tickRate = 64,
  maxTicks = MAX_COMBAT_TICK_TARGETS,
} = {}) {
  const hasRoundDefs = Array.isArray(rounds) && rounds.length > 0;
  const { byRoundNum, isLiveMechanicalTick } = buildLiveRoundWindowHelpers(rounds);
  const tickSet = new Set();
  const preDuelOffset1 = Math.max(4, Math.round((Number(tickRate) || 64) * 0.25));
  const preDuelOffset2 = Math.max(2, Math.round((Number(tickRate) || 64) * 0.125));
  const preDuelLookbackOffsets = Array.from(new Set([
    preDuelOffset2,
    preDuelOffset1,
    Math.max(6, Math.round((Number(tickRate) || 64) * 0.375)),
    Math.max(10, Math.round((Number(tickRate) || 64) * 0.625)),
    Math.max(16, Math.round((Number(tickRate) || 64) * 1.0)),
    Math.max(24, Math.round((Number(tickRate) || 64) * 1.5)),
  ]));

  const tryAddTick = (tk, rn = null) => {
    const cleanTick = Math.round(Number(tk));
    if (!Number.isFinite(cleanTick) || cleanTick <= 0) return;
    if (hasRoundDefs && !isLiveMechanicalTick(cleanTick, rn)) return;
    tickSet.add(cleanTick);
  };

  for (const s of (Array.isArray(shots) ? shots : [])) {
    if (!s || !isBallisticWeapon(s.weapon)) continue;
    tryAddTick(s.tick, s.round_num ?? null);
  }

  const pushCombatEventWithLookback = (ev) => {
    if (!ev) return;
    const rn = ev.round_num ?? null;
    if (hasRoundDefs && !isLiveMechanicalTick(ev.tick, rn)) return;
    const baseTick = Math.round(Number(ev.tick));
    tickSet.add(baseTick);
    const win = rn != null ? byRoundNum.get(Math.round(Number(rn))) : null;
    const minFloor = win ? win.start : 1;
    for (const off of preDuelLookbackOffsets) {
      const preTk = baseTick - off;
      if (preTk >= minFloor) tickSet.add(preTk);
    }
  };

  for (const d of (Array.isArray(damages) ? damages : [])) {
    if (!d || (d.weapon && isNonBallisticWeapon(d.weapon))) continue;
    pushCombatEventWithLookback(d);
  }
  for (const k of (Array.isArray(kills) ? kills : [])) {
    if (!k || (k.weapon && isNonBallisticWeapon(k.weapon))) continue;
    pushCombatEventWithLookback(k);
  }

  const sorted = Array.from(tickSet).sort((a, b) => a - b);
  const cap = Math.max(1, Number(maxTicks) || MAX_COMBAT_TICK_TARGETS);
  if (sorted.length <= cap) return sorted;

  // Deterministic uniform striding when extreme OT demos exceed the tick budget
  const thinned = [];
  const step = sorted.length / cap;
  for (let i = 0; i < cap; i++) {
    thinned.push(sorted[Math.min(sorted.length - 1, Math.floor(i * step))]);
  }
  return Array.from(new Set(thinned)).sort((a, b) => a - b);
}

function extractCombatPlayerTicks(demPath, combatTickTargets = [], {
  findRoundNumForTick = null,
  isLiveRoundNum = null,
  wantedPlayers = null,
  orphanPlayerInfo = null,
  uniqueNameToSid = null,
  parseTicksFn = null,
  warnings = null,
} = {}) {
  const targets = Array.isArray(combatTickTargets) ? combatTickTargets.filter((t) => Number.isFinite(Number(t)) && t > 0) : [];
  if (!targets.length) {
    return { playerTicks: [], usedProps: [] };
  }

  const parseFn = typeof parseTicksFn === 'function' ? parseTicksFn : demoparser2.parseTicks;
  const baseAttempts = [
    ['X', 'Y', 'Z', 'velocity_X', 'velocity_Y', 'velocity_Z', 'pitch', 'yaw', 'is_scoped', 'duck_amount', 'active_weapon_name', 'is_alive'],
    ['X', 'Y', 'Z', 'velocity_X', 'velocity_Y', 'velocity_Z', 'pitch', 'yaw', 'is_scoped', 'duck_amount', 'active_weapon_name'],
    ['X', 'Y', 'Z', 'velocity_X', 'velocity_Y', 'velocity_Z', 'pitch', 'yaw', 'is_scoped', 'duck_amount'],
    ['X', 'Y', 'Z', 'velocity_X', 'velocity_Y', 'velocity_Z', 'pitch', 'yaw'],
    ['X', 'Y', 'Z', 'pitch', 'yaw'],
  ];
  const needsOrphanBypass = Boolean(orphanPlayerInfo?.steamid);
  const combatTickPropAttempts = needsOrphanBypass
    ? [...baseAttempts.map((p) => ['name', 'team_num', ...p]), ...baseAttempts]
    : baseAttempts;

  let rawRows = null;
  let usedProps = [];
  let lastErr = null;
  // Do NOT apply steamid playerFilter when an orphan POV player has steamid='0'/null in parseTicks.
  const playerFilter = (!needsOrphanBypass && Array.isArray(wantedPlayers) && wantedPlayers.length) ? wantedPlayers : undefined;

  for (const props of combatTickPropAttempts) {
    try {
      rawRows = parseFn(demPath, props, targets, playerFilter) || [];
      usedProps = props;
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (lastErr && !rawRows) {
    if (Array.isArray(warnings)) {
      warnings.push(`Combat player_ticks extraction unavailable: ${lastErr?.message || lastErr}`);
    }
    return { playerTicks: [], usedProps: [] };
  }

  if (needsOrphanBypass || (uniqueNameToSid instanceof Map && uniqueNameToSid.size)) {
    backfillOrphanPlayerInTickRows(rawRows, { orphanPlayerInfo, uniqueNameToSid });
  }

  const playerTicks = [];
  const seenKeys = new Set();
  for (let i = 0; i < rawRows.length; i++) {
    const raw = rawRows[i];
    if (!raw || raw.is_warmup_period === true || raw.is_warmup_period === 1) continue;
    if (raw.is_alive === false) continue;
    const rn = typeof findRoundNumForTick === 'function' ? findRoundNumForTick(raw.tick, raw.total_rounds_played) : null;
    if (typeof isLiveRoundNum === 'function' && rn != null && !isLiveRoundNum(rn)) continue;
    const norm = normalizePlayerTickRow(raw, rn);
    if (!norm) continue;
    const dedupKey = `${norm.steamid}:${norm.tick}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    playerTicks.push(norm);
  }
  rawRows = null; // Allow V8 GC to release raw decoder objects immediately
  return { playerTicks, usedProps };
}

function mergeTickIntervals(intervals = []) {
  if (!Array.isArray(intervals) || !intervals.length) return [];
  const sorted = intervals
    .filter((iv) => iv && Number.isFinite(iv[0]) && Number.isFinite(iv[1]) && iv[1] >= iv[0])
    .map((iv) => [Math.round(iv[0]), Math.round(iv[1])])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (!sorted.length) return [];
  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = sorted[i];
    if (cur[0] <= prev[1] + 1) {
      if (cur[1] > prev[1]) prev[1] = cur[1];
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

function buildCloseFirePositionIndex(playerPositions = []) {
  const byRound = new Map();
  for (const row of (Array.isArray(playerPositions) ? playerPositions : [])) {
    if (!row) continue;
    const tk = finiteOrNull(row.tick);
    const x = finiteOrNull(row.x ?? row.X);
    const y = finiteOrNull(row.y ?? row.Y);
    const z = finiteOrNull(row.z ?? row.Z) ?? 0;
    const sid = sidStr(row.steamid ?? row.user_steamid);
    if (tk == null || x == null || y == null || !sid) continue;
    const rn = finiteOrNull(row.round_num);
    const rKey = rn != null ? Math.round(rn) : '__all__';
    let list = byRound.get(rKey);
    if (!list) {
      list = [];
      byRound.set(rKey, list);
    }
    const sideRaw = String(row.side || '').trim().toUpperCase();
    list.push({
      tick: Math.round(tk),
      sid,
      side: sideRaw === 'CT' || sideRaw === 'T' ? sideRaw : null,
      x,
      y,
      z,
    });
  }
  for (const list of byRound.values()) {
    list.sort((a, b) => a.tick - b.tick);
  }
  return byRound;
}

function isWeaponFireNearEnemy(shot, roundNum, posIndex, fallbackCombatTicks, {
  closeFireRadius = REPLAY_ADAPTIVE_CLOSE_FIRE_RADIUS,
  tickRate = 64,
  fallbackWindowSec = REPLAY_ADAPTIVE_FIRE_FALLBACK_WINDOW_SEC,
} = {}) {
  const tk = finiteOrNull(shot?.tick);
  if (tk == null) return { accepted: false, mode: 'invalid' };
  const cleanTick = Math.round(tk);
  const shooterSid = sidStr(shot?.steamid ?? shot?.user_steamid);
  const shooterSideRaw = String(shot?.side || '').trim().toUpperCase();
  const shooterSide = shooterSideRaw === 'CT' || shooterSideRaw === 'T' ? shooterSideRaw : null;
  const maxPosTickDelta = Math.max(8, Math.round(tickRate * 0.5));
  const radiusSq = closeFireRadius * closeFireRadius;

  const list = posIndex.get(roundNum) || posIndex.get('__all__') || null;
  if (list && list.length && shooterSid) {
    // Binary search first index >= cleanTick - maxPosTickDelta
    const loTick = cleanTick - maxPosTickDelta;
    const hiTick = cleanTick + maxPosTickDelta;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].tick < loTick) lo = mid + 1;
      else hi = mid;
    }

    let shooterPos = finiteOrNull(shot?.x ?? shot?.X) != null && finiteOrNull(shot?.y ?? shot?.Y) != null
      ? {
          x: Number(shot.x ?? shot.X),
          y: Number(shot.y ?? shot.Y),
          z: finiteOrNull(shot?.z ?? shot?.Z) ?? 0,
          side: shooterSide,
          delta: 0,
        }
      : null;
    const enemies = [];
    for (let i = lo; i < list.length && list[i].tick <= hiTick; i++) {
      const p = list[i];
      const delta = Math.abs(p.tick - cleanTick);
      if (p.sid === shooterSid) {
        if (!shooterPos || delta < shooterPos.delta) {
          shooterPos = { x: p.x, y: p.y, z: p.z, side: p.side || shooterSide, delta };
        }
      } else {
        enemies.push(p);
      }
    }

    const effShooterSide = shooterPos?.side || shooterSide;
    const rivalSamples = effShooterSide
      ? enemies.filter((e) => e.side && e.side !== effShooterSide)
      : enemies;
    if (shooterPos && rivalSamples.length > 0) {
      for (const en of rivalSamples) {
        const dx = en.x - shooterPos.x;
        const dy = en.y - shooterPos.y;
        const dz = en.z - shooterPos.z;
        if ((dx * dx + dy * dy + dz * dz) <= radiusSq) {
          return { accepted: true, mode: 'position' };
        }
      }
      return { accepted: false, mode: 'position' };
    }
  }

  // Fallback when spatial positions are absent: accept fire within +-1.5s of damage/kill/blind
  if (Array.isArray(fallbackCombatTicks) && fallbackCombatTicks.length) {
    const winTicks = Math.max(16, Math.round(tickRate * fallbackWindowSec));
    let lo = 0;
    let hi = fallbackCombatTicks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (fallbackCombatTicks[mid] < cleanTick - winTicks) lo = mid + 1;
      else hi = mid;
    }
    if (lo < fallbackCombatTicks.length && fallbackCombatTicks[lo] <= cleanTick + winTicks) {
      return { accepted: true, mode: 'fallback' };
    }
  }

  return { accepted: false, mode: 'fallback' };
}

function collectAdaptiveReplayTickTargets({
  shots = [],
  damages = [],
  kills = [],
  bomb = [],
  blinds = [],
  grenades = [],
  grenadeThrows = [],
  smokes = [],
  fires = [],
  playerPositions = [],
  rounds = [],
  tickRate = 64,
  combatIntervalTicks = REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS,
  utilityIntervalTicks = REPLAY_ADAPTIVE_UTILITY_INTERVAL_TICKS,
  quietIntervalTicks = REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS,
  freezeIntervalTicks = REPLAY_ADAPTIVE_FREEZE_INTERVAL_TICKS,
  combatWindowSec = REPLAY_ADAPTIVE_COMBAT_WINDOW_SEC,
  utilityWindowSec = REPLAY_ADAPTIVE_UTILITY_WINDOW_SEC,
  closeFireRadius = REPLAY_ADAPTIVE_CLOSE_FIRE_RADIUS,
  maxTicks = MAX_ADAPTIVE_REPLAY_TICK_TARGETS,
} = {}) {
  const safeTickRate = Math.max(1, Number(tickRate) || 64);
  const safeCombatStep = Math.max(1, Math.round(Number(combatIntervalTicks) || REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS));
  const safeUtilityStep = Math.max(safeCombatStep, Math.min(8, Math.round(Number(utilityIntervalTicks) || REPLAY_ADAPTIVE_UTILITY_INTERVAL_TICKS)));
  const safeQuietStep = Math.max(safeUtilityStep, Math.round(Number(quietIntervalTicks) || REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS));
  const safeFreezeStep = Math.max(safeQuietStep, Math.round(Number(freezeIntervalTicks) || REPLAY_ADAPTIVE_FREEZE_INTERVAL_TICKS));
  const combatWinTicks = Math.max(safeCombatStep, Math.round(safeTickRate * Math.max(0, Number(combatWindowSec) || 0)));
  const utilityWinTicks = Math.max(safeUtilityStep, Math.round(safeTickRate * Math.max(0, Number(utilityWindowSec) || 0)));
  const maxGrenadeFlightTicks = Math.max(safeUtilityStep, Math.round(safeTickRate * REPLAY_ADAPTIVE_MAX_GRENADE_FLIGHT_SEC));

  const roundRanges = [];
  for (const r of (Array.isArray(rounds) ? rounds : [])) {
    if (!r || r.is_knife_round) continue;
    const rnRaw = finiteOrNull(r.round_num);
    if (rnRaw == null) continue;
    const rn = Math.round(rnRaw);
    const startTick = Math.max(0, Math.round(finiteOrNull(r.start_tick) ?? 0));
    const freezeEndRaw = finiteOrNull(r.freeze_end_tick);
    const liveStart = freezeEndRaw != null && Math.round(freezeEndRaw) >= startTick ? Math.round(freezeEndRaw) : startTick;
    const liveEndRaw = finiteOrNull(r.end_tick);
    const officialEndRaw = finiteOrNull(r.official_end_tick);
    const liveEnd = liveEndRaw != null && Math.round(liveEndRaw) >= liveStart
      ? Math.round(liveEndRaw)
      : (officialEndRaw != null && Math.round(officialEndRaw) >= liveStart ? Math.round(officialEndRaw) : liveStart);
    const roundEnd = officialEndRaw != null && Math.round(officialEndRaw) >= liveEnd ? Math.round(officialEndRaw) : liveEnd;
    roundRanges.push({
      round_num: rn,
      start: startTick,
      liveStart,
      liveEnd,
      end: roundEnd,
    });
  }
  roundRanges.sort((a, b) => a.start - b.start || a.round_num - b.round_num);

  if (!roundRanges.length) {
    return {
      ticks: [],
      tickTiers: new Map(),
      adaptiveHz: true,
      baseIntervalTicks: safeQuietStep,
      eventIntervalTicks: safeCombatStep,
      combatIntervalTicks: safeCombatStep,
      utilityIntervalTicks: safeUtilityStep,
      quietIntervalTicks: safeQuietStep,
      freezeIntervalTicks: safeFreezeStep,
      eventWindowSampling: 'none',
      eventCount: 0,
      stats: {
        total_ticks: 0,
        combat_64hz_ticks: 0,
        utility_ticks: 0,
        quiet_8hz_ticks: 0,
        freeze_2hz_ticks: 0,
        ratio_64hz_to_8hz: 0,
        combat_share_pct: 0,
        estimated_frames_10p: 0,
        rounds_covered: 0,
        combat_windows_count: 0,
        utility_windows_count: 0,
        close_fire_accepted: 0,
        far_fire_skipped: 0,
        density_multiplier_vs_v4: 0,
        capped: false,
      },
    };
  }

  const findRound = (evTick, evRn) => {
    if (evRn != null) {
      const target = roundRanges.find((w) => w.round_num === Math.round(evRn));
      if (target) return target;
    }
    return roundRanges.find((w) => evTick >= w.start && evTick <= w.end) || null;
  };

  const combatEventsByRound = new Map();
  const utilitySpansByRound = new Map();
  const fallbackFireRefByRound = new Map();
  const pushToMapList = (map, key, val) => {
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(val);
  };

  const keyBombTypes = new Set(['planted', 'defused', 'exploded', 'beginplant', 'begindefuse']);
  let totalCombatEvents = 0;

  // 1) Kills -> Combat (+-1.0s @ 64Hz) & Utility (+-2.0s @ 16-32Hz)
  for (const k of (Array.isArray(kills) ? kills : [])) {
    const tk = finiteOrNull(k?.tick);
    if (tk == null || tk < 0) continue;
    const cleanTick = Math.round(tk);
    const r = findRound(cleanTick, finiteOrNull(k?.round_num));
    if (!r || cleanTick < r.liveStart || cleanTick > r.end) continue;
    pushToMapList(combatEventsByRound, r.round_num, cleanTick);
    pushToMapList(fallbackFireRefByRound, r.round_num, cleanTick);
    pushToMapList(utilitySpansByRound, r.round_num, [Math.max(r.liveStart, cleanTick - utilityWinTicks), Math.min(r.liveEnd, cleanTick + utilityWinTicks)]);
    totalCombatEvents += 1;
  }

  // 2) Damages (player_hurt) -> Combat (+-1.0s @ 64Hz)
  for (const d of (Array.isArray(damages) ? damages : [])) {
    const tk = finiteOrNull(d?.tick);
    if (tk == null || tk < 0) continue;
    const dmgVal = finiteOrNull(d?.dmg_health ?? d?.dmg ?? d?.damage);
    if (dmgVal != null && dmgVal <= 0) continue;
    const cleanTick = Math.round(tk);
    const r = findRound(cleanTick, finiteOrNull(d?.round_num));
    if (!r || cleanTick < r.liveStart || cleanTick > r.liveEnd) continue;
    pushToMapList(combatEventsByRound, r.round_num, cleanTick);
    pushToMapList(fallbackFireRefByRound, r.round_num, cleanTick);
    totalCombatEvents += 1;
  }

  // 3) Bomb events -> Combat (+-1.0s @ 64Hz) & Utility (+-2.0s @ 16-32Hz for planted/defused)
  for (const b of (Array.isArray(bomb) ? bomb : [])) {
    const tk = finiteOrNull(b?.tick);
    if (tk == null || tk < 0) continue;
    const bType = String(b?.event || b?.type || b?.action || '').trim().toLowerCase();
    if (bType && !keyBombTypes.has(bType)) continue;
    const cleanTick = Math.round(tk);
    const r = findRound(cleanTick, finiteOrNull(b?.round_num));
    if (!r || cleanTick < r.liveStart || cleanTick > r.end) continue;
    pushToMapList(combatEventsByRound, r.round_num, cleanTick);
    totalCombatEvents += 1;
    if (!bType || bType === 'planted' || bType === 'defused' || bType === 'exploded') {
      pushToMapList(utilitySpansByRound, r.round_num, [Math.max(r.liveStart, cleanTick - utilityWinTicks), Math.min(r.liveEnd, cleanTick + utilityWinTicks)]);
    }
  }

  // 4) Blinds (player_blind >= 0.45s) -> Combat (+-1.0s @ 64Hz)
  for (const bl of (Array.isArray(blinds) ? blinds : [])) {
    const tk = finiteOrNull(bl?.tick);
    if (tk == null || tk < 0) continue;
    const dur = finiteOrNull(bl?.duration ?? bl?.blind_duration);
    if (dur != null && dur < 0.45) continue;
    const cleanTick = Math.round(tk);
    const r = findRound(cleanTick, finiteOrNull(bl?.round_num));
    if (!r || cleanTick < r.liveStart || cleanTick > r.liveEnd) continue;
    pushToMapList(combatEventsByRound, r.round_num, cleanTick);
    pushToMapList(fallbackFireRefByRound, r.round_num, cleanTick);
    totalCombatEvents += 1;
  }

  // 5) Sort fallback combat ticks per round & evaluate close weapon_fire events
  for (const list of fallbackFireRefByRound.values()) {
    list.sort((a, b) => a - b);
  }
  const posIndex = buildCloseFirePositionIndex(playerPositions);
  let closeFireAccepted = 0;
  let farFireSkipped = 0;
  for (const sh of (Array.isArray(shots) ? shots : [])) {
    const tk = finiteOrNull(sh?.tick);
    if (tk == null || tk < 0) continue;
    const cleanTick = Math.round(tk);
    const r = findRound(cleanTick, finiteOrNull(sh?.round_num));
    if (!r || cleanTick < r.liveStart || cleanTick > r.liveEnd) continue;
    const verdict = isWeaponFireNearEnemy(sh, r.round_num, posIndex, fallbackFireRefByRound.get(r.round_num) || null, {
      closeFireRadius,
      tickRate: safeTickRate,
    });
    if (verdict.accepted) {
      pushToMapList(combatEventsByRound, r.round_num, cleanTick);
      closeFireAccepted += 1;
      totalCombatEvents += 1;
    } else {
      farFireSkipped += 1;
    }
  }

  // 6) Utility flight spans from grenade trajectory entities, grenadeThrows, smokes, fires
  const grenadeEntitySpans = new Map();
  for (const g of (Array.isArray(grenades) ? grenades : [])) {
    const tk = finiteOrNull(g?.tick ?? g?.start_tick);
    if (tk == null || tk < 0) continue;
    const cleanTick = Math.round(tk);
    const r = findRound(cleanTick, finiteOrNull(g?.round_num));
    if (!r || cleanTick < r.liveStart || cleanTick > r.liveEnd) continue;
    const ent = g?.entity_id ?? g?.grenade_entity_id ?? g?.projectile_entity_id;
    const startTk = finiteOrNull(g?.start_tick);
    const endTk = finiteOrNull(g?.end_tick);
    if (startTk != null && endTk != null && endTk >= startTk) {
      const lo = Math.max(r.liveStart, Math.round(startTk));
      const hi = Math.min(r.liveEnd, Math.min(lo + maxGrenadeFlightTicks, Math.round(endTk)));
      pushToMapList(utilitySpansByRound, r.round_num, [lo, hi]);
    } else if (ent != null && String(ent).trim() !== '' && String(ent).trim() !== '0') {
      const key = `${r.round_num}:${String(ent).trim()}`;
      const cur = grenadeEntitySpans.get(key);
      if (!cur) grenadeEntitySpans.set(key, { rn: r.round_num, min: cleanTick, max: cleanTick, liveStart: r.liveStart, liveEnd: r.liveEnd });
      else {
        if (cleanTick < cur.min) cur.min = cleanTick;
        if (cleanTick > cur.max) cur.max = cleanTick;
      }
    } else {
      const lo = Math.max(r.liveStart, cleanTick - Math.round(safeTickRate * 0.5));
      const hi = Math.min(r.liveEnd, cleanTick + Math.round(safeTickRate * 0.5));
      pushToMapList(utilitySpansByRound, r.round_num, [lo, hi]);
    }
  }
  for (const span of grenadeEntitySpans.values()) {
    const lo = Math.max(span.liveStart, span.min);
    const hi = Math.min(span.liveEnd, Math.min(lo + maxGrenadeFlightTicks, span.max));
    if (hi >= lo) pushToMapList(utilitySpansByRound, span.rn, [lo, hi]);
  }
  const defaultFlightTicks = Math.max(safeUtilityStep, Math.round(safeTickRate * 1.8));
  for (const gt of (Array.isArray(grenadeThrows) ? grenadeThrows : [])) {
    const tk = finiteOrNull(gt?.tick);
    if (tk == null || tk < 0) continue;
    const cleanTick = Math.round(tk);
    const r = findRound(cleanTick, finiteOrNull(gt?.round_num));
    if (!r || cleanTick < r.liveStart || cleanTick > r.liveEnd) continue;
    const lo = Math.max(r.liveStart, cleanTick);
    const hi = Math.min(r.liveEnd, cleanTick + defaultFlightTicks);
    pushToMapList(utilitySpansByRound, r.round_num, [lo, hi]);
  }
  for (const u of [...(Array.isArray(smokes) ? smokes : []), ...(Array.isArray(fires) ? fires : [])]) {
    const tk = finiteOrNull(u?.start_tick ?? u?.tick);
    if (tk == null || tk < 0) continue;
    const cleanTick = Math.round(tk);
    const r = findRound(cleanTick, finiteOrNull(u?.round_num));
    if (!r || cleanTick < r.liveStart || cleanTick > r.liveEnd) continue;
    const lo = Math.max(r.liveStart, cleanTick - Math.round(safeTickRate * 1.2));
    const hi = Math.min(r.liveEnd, cleanTick + Math.round(safeTickRate * 0.5));
    pushToMapList(utilitySpansByRound, r.round_num, [lo, hi]);
  }

  // 7) Assign highest-priority tier per tick: combat (4) > utility (3) > quiet (2) > freeze (1)
  const TIER_RANK = { freeze: 1, quiet: 2, utility: 3, combat: 4 };
  const tickTierMap = new Map();
  const priorityTicks = new Set();
  const setTickTier = (t, tier, isPriority = false) => {
    const prev = tickTierMap.get(t);
    if (!prev || TIER_RANK[tier] > TIER_RANK[prev]) {
      tickTierMap.set(t, tier);
    }
    if (isPriority) priorityTicks.add(t);
  };

  let combatWindowsCount = 0;
  let utilityWindowsCount = 0;

  for (const r of roundRanges) {
    // Freeze window: [start .. liveStart) @ 2Hz
    if (r.liveStart > r.start) {
      for (let t = r.start; t < r.liveStart; t += safeFreezeStep) {
        setTickTier(t, 'freeze', t === r.start);
      }
      setTickTier(r.start, 'freeze', true);
    }

    // Post-round window: (liveEnd .. end] @ 2Hz
    if (r.end > r.liveEnd) {
      for (let t = r.liveEnd + safeFreezeStep; t < r.end; t += safeFreezeStep) {
        setTickTier(t, 'freeze', false);
      }
      setTickTier(r.end, 'freeze', true);
    }

    // Quiet live baseline: [liveStart .. liveEnd] @ 8Hz
    for (let t = r.liveStart; t <= r.liveEnd; t += safeQuietStep) {
      setTickTier(t, 'quiet', t === r.liveStart);
    }
    setTickTier(r.liveStart, 'quiet', true);
    setTickTier(r.liveEnd, 'quiet', true);

    // Utility flight & setup windows: @ 16-32Hz
    const mergedUtility = mergeTickIntervals(utilitySpansByRound.get(r.round_num) || []);
    utilityWindowsCount += mergedUtility.length;
    for (const [lo, hi] of mergedUtility) {
      const alignedStart = r.liveStart + Math.ceil((lo - r.liveStart) / safeUtilityStep) * safeUtilityStep;
      for (let t = alignedStart; t <= hi; t += safeUtilityStep) {
        if (t >= r.liveStart && t <= r.liveEnd) setTickTier(t, 'utility', false);
      }
    }

    // Combat burst windows: +-1.0s @ 64Hz (highest priority)
    const rawCombatEvents = combatEventsByRound.get(r.round_num) || [];
    const combatRawSpans = rawCombatEvents.map((et) => [Math.max(r.liveStart, et - combatWinTicks), Math.min(r.liveEnd, et + combatWinTicks)]);
    const mergedCombat = mergeTickIntervals(combatRawSpans);
    combatWindowsCount += mergedCombat.length;
    for (const [lo, hi] of mergedCombat) {
      for (let t = lo; t <= hi; t += safeCombatStep) {
        setTickTier(t, 'combat', false);
      }
    }
    for (const et of rawCombatEvents) {
      setTickTier(et, 'combat', true);
    }
  }

  let sortedTicks = Array.from(tickTierMap.keys()).sort((a, b) => a - b);
  const cap = Math.max(1, Math.round(Number(maxTicks) || MAX_ADAPTIVE_REPLAY_TICK_TARGETS));
  let capped = false;

  if (sortedTicks.length > cap) {
    capped = true;
    const kept = new Set();
    const priorityArr = Array.from(priorityTicks).sort((a, b) => a - b);
    if (priorityArr.length >= cap) {
      const pStep = priorityArr.length / cap;
      for (let i = 0; i < cap; i++) {
        kept.add(priorityArr[Math.min(priorityArr.length - 1, Math.floor(i * pStep))]);
      }
    } else {
      for (const pt of priorityArr) kept.add(pt);
      const remaining = cap - kept.size;
      const nonPriorityByTier = {
        combat: [],
        utility: [],
        quiet: [],
        freeze: [],
      };
      for (const t of sortedTicks) {
        if (kept.has(t)) continue;
        const tier = tickTierMap.get(t) || 'quiet';
        if (nonPriorityByTier[tier]) nonPriorityByTier[tier].push(t);
        else nonPriorityByTier.quiet.push(t);
      }
      const addThinned = (cands, quota) => {
        if (quota <= 0 || !cands.length) return 0;
        if (cands.length <= quota) {
          for (const t of cands) kept.add(t);
          return cands.length;
        }
        const step = cands.length / quota;
        for (let i = 0; i < quota; i++) {
          kept.add(cands[Math.min(cands.length - 1, Math.floor(i * step))]);
        }
        return quota;
      };
      // Reserve baseline coverage for quiet/utility/freeze rotation so all tiers stay continuous across every round
      const quietQuota = Math.min(nonPriorityByTier.quiet.length, Math.floor(remaining * 0.20));
      const utilityQuota = Math.min(nonPriorityByTier.utility.length, Math.floor(remaining * 0.10));
      const freezeQuota = Math.min(nonPriorityByTier.freeze.length, Math.floor(remaining * 0.05));
      let used = 0;
      used += addThinned(nonPriorityByTier.quiet, quietQuota);
      used += addThinned(nonPriorityByTier.utility, utilityQuota);
      used += addThinned(nonPriorityByTier.freeze, freezeQuota);
      // Spend remaining budget prioritizing combat bursts (64Hz), then leftover utility/quiet/freeze
      const afterSkeleton = remaining - used;
      used += addThinned(nonPriorityByTier.combat, Math.min(nonPriorityByTier.combat.length, afterSkeleton));
      for (const tierName of ['utility', 'quiet', 'freeze']) {
        if (remaining - used <= 0) break;
        const extra = nonPriorityByTier[tierName].filter((t) => !kept.has(t));
        used += addThinned(extra, Math.min(extra.length, remaining - used));
      }
    }
    sortedTicks = Array.from(kept).sort((a, b) => a - b);
    for (const key of Array.from(tickTierMap.keys())) {
      if (!kept.has(key)) tickTierMap.delete(key);
    }
  }

  let combat64HzTicks = 0;
  let utilityTicks = 0;
  let quiet8HzTicks = 0;
  let freeze2HzTicks = 0;
  for (const t of sortedTicks) {
    const tier = tickTierMap.get(t);
    if (tier === 'combat') combat64HzTicks += 1;
    else if (tier === 'utility') utilityTicks += 1;
    else if (tier === 'quiet') quiet8HzTicks += 1;
    else freeze2HzTicks += 1;
  }

  // Estimate legacy v4.0 baseline tick count (base=16 across live windows) for density ratio
  const legacyV4Ticks = roundRanges.reduce((acc, r) => acc + Math.floor((r.end - r.liveStart) / REPLAY_BASE_INTERVAL_TICKS) + 1, 0);
  const ratio64To8 = quiet8HzTicks > 0 ? Math.round((combat64HzTicks / quiet8HzTicks) * 100) / 100 : (combat64HzTicks > 0 ? combat64HzTicks : 0);
  const totalTicks = sortedTicks.length;

  return {
    ticks: sortedTicks,
    tickTiers: tickTierMap,
    adaptiveHz: true,
    baseIntervalTicks: safeQuietStep,
    eventIntervalTicks: safeCombatStep,
    combatIntervalTicks: safeCombatStep,
    utilityIntervalTicks: safeUtilityStep,
    quietIntervalTicks: safeQuietStep,
    freezeIntervalTicks: safeFreezeStep,
    eventWindowSampling: totalCombatEvents > 0 || utilityWindowsCount > 0 ? 'enabled' : 'none',
    eventCount: totalCombatEvents,
    stats: {
      total_ticks: totalTicks,
      combat_64hz_ticks: combat64HzTicks,
      utility_ticks: utilityTicks,
      quiet_8hz_ticks: quiet8HzTicks,
      freeze_2hz_ticks: freeze2HzTicks,
      ratio_64hz_to_8hz: ratio64To8,
      combat_share_pct: totalTicks > 0 ? Math.round((combat64HzTicks / totalTicks) * 1000) / 10 : 0,
      estimated_frames_10p: totalTicks * 10,
      rounds_covered: roundRanges.length,
      combat_windows_count: combatWindowsCount,
      utility_windows_count: utilityWindowsCount,
      close_fire_accepted: closeFireAccepted,
      far_fire_skipped: farFireSkipped,
      density_multiplier_vs_v4: legacyV4Ticks > 0 ? Math.round((totalTicks / legacyV4Ticks) * 100) / 100 : 0,
      capped,
    },
  };
}

function collectReplaySnapshotTickTargets({
  shots = [],
  damages = [],
  kills = [],
  bomb = [],
  blinds = [],
  grenades = [],
  grenadeThrows = [],
  smokes = [],
  fires = [],
  playerPositions = [],
  rounds = [],
  tickRate = 64,
  baseIntervalTicks = REPLAY_BASE_INTERVAL_TICKS,
  eventIntervalTicks = REPLAY_EVENT_INTERVAL_TICKS,
  eventWindowSec = REPLAY_EVENT_WINDOW_SEC,
  maxTicks = MAX_REPLAY_TICK_TARGETS,
  adaptiveHz = false,
  combatIntervalTicks = REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS,
  utilityIntervalTicks = REPLAY_ADAPTIVE_UTILITY_INTERVAL_TICKS,
  quietIntervalTicks = REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS,
  freezeIntervalTicks = REPLAY_ADAPTIVE_FREEZE_INTERVAL_TICKS,
  combatWindowSec = REPLAY_ADAPTIVE_COMBAT_WINDOW_SEC,
  utilityWindowSec = REPLAY_ADAPTIVE_UTILITY_WINDOW_SEC,
  closeFireRadius = REPLAY_ADAPTIVE_CLOSE_FIRE_RADIUS,
} = {}) {
  if (adaptiveHz === true) {
    return collectAdaptiveReplayTickTargets({
      shots,
      damages,
      kills,
      bomb,
      blinds,
      grenades,
      grenadeThrows,
      smokes,
      fires,
      playerPositions,
      rounds,
      tickRate,
      combatIntervalTicks,
      utilityIntervalTicks,
      quietIntervalTicks,
      freezeIntervalTicks,
      combatWindowSec,
      utilityWindowSec,
      closeFireRadius,
      maxTicks,
    });
  }
  const safeBase = Math.max(1, Math.round(Number(baseIntervalTicks) || REPLAY_BASE_INTERVAL_TICKS));
  const safeEventStep = Math.max(1, Math.min(safeBase, Math.round(Number(eventIntervalTicks) || REPLAY_EVENT_INTERVAL_TICKS)));
  const safeTickRate = Math.max(1, Number(tickRate) || 64);
  const windowTicks = Math.max(safeEventStep, Math.round(safeTickRate * Math.max(0, Number(eventWindowSec) || 0)));
  const { liveWindows } = buildLiveRoundWindowHelpers(rounds);

  if (!liveWindows.length) {
    return {
      ticks: [],
      baseIntervalTicks: safeBase,
      eventIntervalTicks: safeEventStep,
      eventWindowSampling: 'none',
      eventCount: 0,
    };
  }

  const keyEventsByRound = new Map();
  const pushKeyEvent = (ev) => {
    if (!ev) return;
    const tk = finiteOrNull(ev.tick);
    if (tk == null || tk < 0) return;
    const cleanTick = Math.round(tk);
    const rn = finiteOrNull(ev.round_num);
    let targetWin = null;
    if (rn != null) {
      targetWin = liveWindows.find((w) => w.round_num === Math.round(rn)) || null;
    }
    if (!targetWin) {
      targetWin = liveWindows.find((w) => cleanTick >= w.start && cleanTick <= w.end) || null;
    }
    if (!targetWin || cleanTick < targetWin.start || cleanTick > targetWin.end) return;
    let list = keyEventsByRound.get(targetWin.round_num);
    if (!list) {
      list = [];
      keyEventsByRound.set(targetWin.round_num, list);
    }
    list.push(cleanTick);
  };

  for (const k of (Array.isArray(kills) ? kills : [])) {
    pushKeyEvent(k);
  }
  const keyBombTypes = new Set(['planted', 'defused', 'exploded', 'beginplant', 'begindefuse']);
  for (const b of (Array.isArray(bomb) ? bomb : [])) {
    const bType = String(b?.event || b?.type || b?.action || '').trim().toLowerCase();
    if (!bType || keyBombTypes.has(bType)) {
      pushKeyEvent(b);
    }
  }

  const tickSet = new Set();
  const priorityTicks = new Set();
  let totalEventCount = 0;

  for (const win of liveWindows) {
    const start = Math.max(0, Math.round(win.start));
    const end = Math.max(start, Math.round(win.end));
    for (let t = start; t <= end; t += safeBase) {
      tickSet.add(t);
    }
    tickSet.add(start);
    tickSet.add(end);
    priorityTicks.add(start);
    priorityTicks.add(end);

    const evTicks = keyEventsByRound.get(win.round_num) || [];
    if (evTicks.length) {
      totalEventCount += evTicks.length;
      for (const et of evTicks) {
        tickSet.add(et);
        priorityTicks.add(et);
        const lo = Math.max(start, et - windowTicks);
        const hi = Math.min(end, et + windowTicks);
        const alignedStart = start + Math.ceil((lo - start) / safeEventStep) * safeEventStep;
        for (let t = alignedStart; t <= hi; t += safeEventStep) {
          if (t >= start && t <= end) tickSet.add(t);
        }
      }
    }
  }

  const sorted = Array.from(tickSet).sort((a, b) => a - b);
  const cap = Math.max(1, Number(maxTicks) || MAX_REPLAY_TICK_TARGETS);
  if (sorted.length <= cap) {
    return {
      ticks: sorted,
      baseIntervalTicks: safeBase,
      eventIntervalTicks: safeEventStep,
      eventWindowSampling: totalEventCount > 0 ? 'enabled' : 'none',
      eventCount: totalEventCount,
    };
  }

  // Deterministic thinning when extreme OT demos exceed the replay tick cap, preserving key events & round bounds
  const kept = new Set();
  const priorityArr = Array.from(priorityTicks).sort((a, b) => a - b);
  if (priorityArr.length >= cap) {
    const pStep = priorityArr.length / cap;
    for (let i = 0; i < cap; i++) {
      kept.add(priorityArr[Math.min(priorityArr.length - 1, Math.floor(i * pStep))]);
    }
  } else {
    for (const pt of priorityArr) kept.add(pt);
    const remainingBudget = cap - kept.size;
    const candidates = sorted.filter((t) => !kept.has(t));
    const step = candidates.length / Math.max(1, remainingBudget);
    for (let i = 0; i < remainingBudget && i < candidates.length; i++) {
      kept.add(candidates[Math.min(candidates.length - 1, Math.floor(i * step))]);
    }
  }

  return {
    ticks: Array.from(kept).sort((a, b) => a - b),
    baseIntervalTicks: safeBase,
    eventIntervalTicks: safeEventStep,
    eventWindowSampling: totalEventCount > 0 ? 'enabled' : 'none',
    eventCount: totalEventCount,
  };
}

function extractReplaySnapshots(demPath, replayTickTargets = [], {
  findRoundNumForTick = null,
  isLiveRoundNum = null,
  wantedPlayers = null,
  orphanPlayerInfo = null,
  uniqueNameToSid = null,
  parseTicksFn = null,
  warnings = null,
} = {}) {
  const targets = Array.isArray(replayTickTargets)
    ? replayTickTargets.map((t) => Math.round(Number(t))).filter((t) => Number.isFinite(t) && t >= 0)
    : [];
  if (!targets.length) {
    return { replaySnapshots: [], usedProps: [] };
  }

  const parseFn = typeof parseTicksFn === 'function' ? parseTicksFn : demoparser2.parseTicks;
  const baseReplayAttempts = [
    ['X', 'Y', 'Z', 'yaw', 'pitch', 'health', 'armor_value', 'is_alive', 'active_weapon_name', 'balance', 'current_equip_value'],
    ['X', 'Y', 'Z', 'yaw', 'pitch', 'health', 'armor', 'is_alive', 'active_weapon_name', 'balance', 'current_equip_value'],
    ['X', 'Y', 'Z', 'yaw', 'pitch', 'health', 'is_alive', 'active_weapon_name', 'balance', 'current_equip_value'],
    ['X', 'Y', 'Z', 'yaw', 'pitch', 'health', 'is_alive', 'active_weapon_name'],
    ['X', 'Y', 'Z', 'yaw', 'pitch', 'is_alive'],
  ];
  const needsOrphanBypass = Boolean(orphanPlayerInfo?.steamid);
  const replayPropAttempts = needsOrphanBypass
    ? [...baseReplayAttempts.map((p) => ['name', 'team_num', ...p]), ...baseReplayAttempts]
    : baseReplayAttempts;

  let rawRows = null;
  let usedProps = [];
  let lastErr = null;
  // Do NOT apply steamid playerFilter when an orphan POV player has steamid='0'/null in parseTicks.
  const playerFilter = (!needsOrphanBypass && Array.isArray(wantedPlayers) && wantedPlayers.length) ? wantedPlayers : undefined;

  for (const props of replayPropAttempts) {
    try {
      rawRows = parseFn(demPath, props, targets, playerFilter) || [];
      usedProps = props;
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (lastErr && !rawRows) {
    if (Array.isArray(warnings)) {
      warnings.push(`Replay snapshots extraction unavailable: ${lastErr?.message || lastErr}`);
    }
    return { replaySnapshots: [], usedProps: [] };
  }

  if (needsOrphanBypass || (uniqueNameToSid instanceof Map && uniqueNameToSid.size)) {
    backfillOrphanPlayerInTickRows(rawRows, { orphanPlayerInfo, uniqueNameToSid });
  }

  const replaySnapshots = [];
  const seenKeys = new Set();
  for (let i = 0; i < rawRows.length; i++) {
    const raw = rawRows[i];
    if (!raw || raw.is_warmup_period === true || raw.is_warmup_period === 1) continue;
    const rn = typeof findRoundNumForTick === 'function' ? findRoundNumForTick(raw.tick, raw.total_rounds_played) : null;
    if (typeof isLiveRoundNum === 'function' && rn != null && !isLiveRoundNum(rn)) continue;
    const norm = normalizePlayerTickRow(raw, rn);
    if (!norm) continue;
    const dedupKey = `${norm.steamid}:${norm.tick}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    replaySnapshots.push({
      tick: norm.tick,
      round_num: norm.round_num,
      steamid: norm.steamid,
      x: norm.x,
      y: norm.y,
      z: norm.z,
      yaw: norm.yaw,
      pitch: norm.pitch,
      health: norm.health ?? null,
      armor: norm.armor ?? null,
      alive: typeof norm.alive === 'boolean' ? norm.alive : null,
      active_weapon: norm.active_weapon ?? null,
      balance: norm.balance ?? null,
      current_equip_value: norm.current_equip_value ?? null,
    });
  }
  rawRows = null;
  return { replaySnapshots, usedProps };
}

function quantizeIntOrNull(val, divisor = 1) {
  const n = finiteOrNull(val);
  if (n == null || !Number.isFinite(divisor) || divisor <= 0) return null;
  const r = Math.round(n / divisor);
  return r === 0 ? 0 : r;
}

function scaleTenthsIntOrNull(val) {
  const n = finiteOrNull(val);
  if (n == null) return null;
  const r = Math.round(n * 10);
  return r === 0 ? 0 : r;
}

function nonNegIntOrNull(val) {
  const n = finiteOrNull(val);
  if (n == null) return null;
  const r = Math.max(0, Math.round(n));
  return r === 0 ? 0 : r;
}

function buildRoundSnapshotsByPlayer(snapshotRows = [], {
  quantization = 0.25,
  baseIntervalTicks = REPLAY_BASE_INTERVAL_TICKS,
  eventWindowSampling = 'enabled',
  adaptiveHz = null,
  combatIntervalTicks = null,
  validPlayerIds = null,
} = {}) {
  const q = Number.isFinite(Number(quantization)) && Number(quantization) > 0 ? Number(quantization) : 0.25;
  const baseInterval = baseIntervalTicks != null && Number.isFinite(Number(baseIntervalTicks)) && Number(baseIntervalTicks) >= 1
    ? Math.round(Number(baseIntervalTicks))
    : null;
  const eventWindow = eventWindowSampling === 'enabled' ? 'enabled' : 'none';
  const safeAdaptive = typeof adaptiveHz === 'boolean' ? adaptiveHz : null;
  const safeCombatInterval = combatIntervalTicks != null && Number.isFinite(Number(combatIntervalTicks)) && Number(combatIntervalTicks) >= 1
    ? Math.round(Number(combatIntervalTicks))
    : null;
  const rowsByPlayer = new Map();

  for (const row of (Array.isArray(snapshotRows) ? snapshotRows : [])) {
    if (!row) continue;
    const rawTick = finiteOrNull(row.tick);
    if (rawTick == null || rawTick < 0) continue;
    const sid = sidStr(row.steamid ?? (typeof row.player_id === 'string' ? row.player_id.replace(/^steam:/, '') : ''));
    const pid = typeof row.player_id === 'string' && row.player_id.trim()
      ? row.player_id.trim()
      : (sid ? `steam:${sid}` : '');
    if (!pid) continue;
    if (validPlayerIds instanceof Set && validPlayerIds.size && !validPlayerIds.has(pid)) continue;

    const tick = Math.max(0, Math.round(rawTick));
    const aliveRaw = row.alive ?? row.is_alive;
    const alive = typeof aliveRaw === 'boolean'
      ? aliveRaw
      : (aliveRaw === 0 || aliveRaw === 1 ? Boolean(aliveRaw) : null);
    const weapRaw = row.active_weapon ?? row.active_weapon_name ?? row.weapon_id ?? row.weapon;
    const activeWeapon = weapRaw ? (normalizeWeaponId(weapRaw) || null) : null;

    const rowTuple = [
      tick,
      quantizeIntOrNull(row.x ?? row.X, q),
      quantizeIntOrNull(row.y ?? row.Y, q),
      quantizeIntOrNull(row.z ?? row.Z, q),
      scaleTenthsIntOrNull(row.yaw),
      scaleTenthsIntOrNull(row.pitch),
      nonNegIntOrNull(row.health),
      nonNegIntOrNull(row.armor ?? row.armor_value ?? row.m_ArmorValue),
      alive,
      activeWeapon,
      nonNegIntOrNull(row.money ?? row.balance),
      nonNegIntOrNull(row.equipment_value ?? row.current_equip_value),
    ];

    let byTick = rowsByPlayer.get(pid);
    if (!byTick) {
      byTick = new Map();
      rowsByPlayer.set(pid, byTick);
    }
    byTick.set(tick, rowTuple);
  }

  const out = [];
  const sortedPids = Array.from(rowsByPlayer.keys()).sort((a, b) => a.localeCompare(b));
  for (const pid of sortedPids) {
    const byTick = rowsByPlayer.get(pid);
    const sortedRows = Array.from(byTick.values()).sort((a, b) => a[0] - b[0]);
    if (!sortedRows.length) continue;
    out.push({
      player_id: pid,
      sampling: {
        base_interval_ticks: baseInterval,
        event_window_sampling: eventWindow,
        ...(safeAdaptive !== null ? { adaptive_hz: safeAdaptive } : {}),
        ...(safeCombatInterval !== null ? { combat_interval_ticks: safeCombatInterval } : {}),
      },
      columns: [...REPLAY_SNAPSHOT_COLUMNS],
      rows: sortedRows,
    });
  }
  return out;
}

function thinIndexedPointsKeepEnds(items = [], maxPoints = DEEP_TRAJECTORY_MAX_POINTS) {
  const cap = Math.max(2, Math.round(Number(maxPoints) || DEEP_TRAJECTORY_MAX_POINTS));
  if (!Array.isArray(items) || items.length <= cap) return Array.isArray(items) ? items : [];
  const lastIdx = items.length - 1;
  const out = [items[0]];
  const innerCount = cap - 2;
  if (innerCount > 0) {
    const step = lastIdx / (innerCount + 1);
    let prevIdx = 0;
    for (let i = 1; i <= innerCount; i++) {
      let idx = Math.round(i * step);
      if (idx <= prevIdx) idx = prevIdx + 1;
      if (idx >= lastIdx) break;
      out.push(items[idx]);
      prevIdx = idx;
    }
  }
  out.push(items[lastIdx]);
  return out;
}

function encodeDeltaTrajectory(points = [], {
  scale = 0.25,
  maxPoints = DEEP_TRAJECTORY_MAX_POINTS,
  throwOrigin = null,
  throwTick = null,
} = {}) {
  const qScale = Number.isFinite(Number(scale)) && Number(scale) > 0 ? Number(scale) : 0.25;
  const raw = [];
  for (const pt of (Array.isArray(points) ? points : [])) {
    if (!pt) continue;
    const x = finiteOrNull(pt.x ?? pt.X);
    const y = finiteOrNull(pt.y ?? pt.Y);
    const z = finiteOrNull(pt.z ?? pt.Z);
    if (x == null || y == null || z == null) continue;
    const tk = Math.max(0, Math.round(num(pt.tick ?? pt.start_tick)));
    const qx = Math.round(x / qScale);
    const qy = Math.round(y / qScale);
    const qz = Math.round(z / qScale);
    raw.push([tk, qx === 0 ? 0 : qx, qy === 0 ? 0 : qy, qz === 0 ? 0 : qz]);
  }
  if (!raw.length) return null;
  raw.sort((a, b) => a[0] - b[0]);

  // Collapse consecutive exact duplicates & redundant middle stationary points while keeping origin & end
  const deduped = [];
  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i];
    const prev = deduped.length ? deduped[deduped.length - 1] : null;
    if (prev && prev[0] === cur[0] && prev[1] === cur[1] && prev[2] === cur[2] && prev[3] === cur[3]) {
      continue;
    }
    if (deduped.length >= 2) {
      const pp = deduped[deduped.length - 2];
      if (prev[1] === pp[1] && prev[2] === pp[2] && prev[3] === pp[3] &&
          cur[1] === prev[1] && cur[2] === prev[2] && cur[3] === prev[3]) {
        deduped[deduped.length - 1] = cur;
        continue;
      }
    }
    deduped.push(cur);
  }

  // If trajectory barely moved (<16 units) and throwOrigin is supplied, prepend it so flight animation has a real arc
  if (throwOrigin && typeof throwOrigin === 'object') {
    const ox = finiteOrNull(throwOrigin.x);
    const oy = finiteOrNull(throwOrigin.y);
    const oz = finiteOrNull(throwOrigin.z);
    if (ox != null && oy != null && oz != null) {
      const first = deduped[0];
      const last = deduped[deduped.length - 1];
      const dx = (last[1] - first[1]) * qScale;
      const dy = (last[2] - first[2]) * qScale;
      const dz = (last[3] - first[3]) * qScale;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 16) {
        const oqx = Math.round(ox / qScale);
        const oqy = Math.round(oy / qScale);
        const oqz = Math.round(oz / qScale);
        const ot = throwTick != null && Number.isFinite(Number(throwTick))
          ? Math.max(0, Math.min(first[0], Math.round(Number(throwTick))))
          : first[0];
        if (oqx !== first[1] || oqy !== first[2] || oqz !== first[3]) {
          deduped.unshift([ot, oqx === 0 ? 0 : oqx, oqy === 0 ? 0 : oqy, oqz === 0 ? 0 : oqz]);
        }
      }
    }
  }

  const kept = thinIndexedPointsKeepEnds(deduped, maxPoints);
  const origin = kept[0];
  const deltas = [];
  for (let i = 1; i < kept.length; i++) {
    const prev = kept[i - 1];
    const cur = kept[i];
    const dt = Math.max(0, cur[0] - prev[0]);
    const dx = cur[1] - prev[1];
    const dy = cur[2] - prev[2];
    const dz = cur[3] - prev[3];
    deltas.push([dt === 0 ? 0 : dt, dx === 0 ? 0 : dx, dy === 0 ? 0 : dy, dz === 0 ? 0 : dz]);
  }
  return {
    encoding: 'delta_tick_and_position',
    scale_game_units: qScale,
    origin,
    deltas,
  };
}

function decodeDeltaTrajectory(trajectory) {
  if (!trajectory || trajectory.encoding !== 'delta_tick_and_position' || !Array.isArray(trajectory.origin) || trajectory.origin.length < 4) {
    return [];
  }
  const scale = Number.isFinite(Number(trajectory.scale_game_units)) && Number(trajectory.scale_game_units) > 0
    ? Number(trajectory.scale_game_units)
    : 0.25;
  let [tick, qx, qy, qz] = trajectory.origin.map((v) => Math.round(num(v)));
  const out = [{
    tick,
    x: Math.round(qx * scale * 1000) / 1000,
    y: Math.round(qy * scale * 1000) / 1000,
    z: Math.round(qz * scale * 1000) / 1000,
  }];
  for (const d of (Array.isArray(trajectory.deltas) ? trajectory.deltas : [])) {
    if (!Array.isArray(d) || d.length < 4) continue;
    tick += Math.max(0, Math.round(num(d[0])));
    qx += Math.round(num(d[1]));
    qy += Math.round(num(d[2]));
    qz += Math.round(num(d[3]));
    out.push({
      tick,
      x: Math.round(qx * scale * 1000) / 1000,
      y: Math.round(qy * scale * 1000) / 1000,
      z: Math.round(qz * scale * 1000) / 1000,
    });
  }
  return out;
}

function compactSnapshotRowsForBudget(rows = [], targetIntervalTicks = 24, importantTicks = null) {
  if (!Array.isArray(rows) || rows.length <= 2) return rows;
  const out = [rows[0]];
  let lastKeptTick = rows[0][0];
  let prevAlive = rows[0][8];
  const lastIdx = rows.length - 1;
  for (let i = 1; i < lastIdx; i++) {
    const r = rows[i];
    const tick = r[0];
    const alive = r[8];
    const aliveChanged = alive !== prevAlive;
    prevAlive = alive;
    const isImportant = importantTicks instanceof Set && importantTicks.has(tick);
    if (aliveChanged || isImportant || (tick - lastKeptTick) >= targetIntervalTicks) {
      out.push(r);
      lastKeptTick = tick;
    }
  }
  if (out[out.length - 1][0] !== rows[lastIdx][0]) {
    out.push(rows[lastIdx]);
  }
  return out;
}

function countDeepReplayRows(deep) {
  let total = 0;
  let roundsWithRows = 0;
  let nonKnifeRounds = 0;
  for (const dr of (Array.isArray(deep?.rounds) ? deep.rounds : [])) {
    if (dr?.phase !== 'knife') nonKnifeRounds += 1;
    let rRows = 0;
    for (const ps of (Array.isArray(dr?.snapshots_by_player) ? dr.snapshots_by_player : [])) {
      if (Array.isArray(ps?.rows)) rRows += ps.rows.length;
    }
    total += rRows;
    if (dr?.phase !== 'knife' && rRows > 0) roundsWithRows += 1;
  }
  return { total, roundsWithRows, nonKnifeRounds };
}

function enforceDeepJsonSizeBudget(deep, overview = null, {
  budgetBytes = DEEP_JSON_BUDGET_BYTES,
  compactTrajPoints = DEEP_TRAJECTORY_COMPACT_MAX_POINTS,
  preserveEventWindow = true,
} = {}) {
  const safeBudget = Math.max(1024, Math.round(Number(budgetBytes) || DEEP_JSON_BUDGET_BYTES));
  const measure = () => Buffer.byteLength(JSON.stringify(deep), 'utf8');
  const initialBytes = measure();
  let currentInterval = null;
  for (const dr of (Array.isArray(deep?.rounds) ? deep.rounds : [])) {
    const first = Array.isArray(dr?.snapshots_by_player) ? dr.snapshots_by_player[0] : null;
    if (first?.sampling?.base_interval_ticks) {
      currentInterval = first.sampling.base_interval_ticks;
      break;
    }
  }

  if (initialBytes <= safeBudget) {
    return {
      applied: false,
      initialBytes,
      finalBytes: initialBytes,
      budgetBytes: safeBudget,
      stage: 'none',
      snapshotIntervalTicks: currentInterval,
      trajectoriesCompacted: 0,
      totalRowsAfter: countDeepReplayRows(deep).total,
    };
  }

  let stage = 'none';
  let bytes = initialBytes;
  let trajectoriesCompacted = 0;

  // Stage 1: Compact utility grenade trajectories (keeps origin + detonation)
  for (const dr of (Array.isArray(deep?.rounds) ? deep.rounds : [])) {
    for (const ut of (Array.isArray(dr?.utility_throws) ? dr.utility_throws : [])) {
      const traj = ut?.trajectory;
      if (!traj || !Array.isArray(traj.deltas) || traj.deltas.length + 1 <= compactTrajPoints) continue;
      const decoded = decodeDeltaTrajectory(traj);
      const reencoded = encodeDeltaTrajectory(decoded, {
        scale: traj.scale_game_units || 0.25,
        maxPoints: compactTrajPoints,
      });
      if (reencoded) {
        ut.trajectory = reencoded;
        trajectoriesCompacted += 1;
      }
    }
  }
  if (trajectoriesCompacted > 0) {
    stage = 'trajectory_compact';
    bytes = measure();
  }

  // Stage 2..N: Progressively thin replay snapshots while preserving round bounds & alive flips
  const syncCoverage = (statusReason, intervalLabel) => {
    const { total, roundsWithRows, nonKnifeRounds } = countDeepReplayRows(deep);
    if (deep?.coverage?.snapshots) {
      deep.coverage.snapshots.record_count = total;
      deep.coverage.snapshots.status = total > 0
        ? (roundsWithRows >= nonKnifeRounds && nonKnifeRounds > 0 ? 'complete' : 'partial')
        : 'unavailable';
      deep.coverage.snapshots.reason = statusReason;
    }
    if (overview?.coverage?.player_positions) {
      overview.coverage.player_positions.record_count = total;
      overview.coverage.player_positions.status = total > 0
        ? (roundsWithRows >= nonKnifeRounds && nonKnifeRounds > 0 ? 'available' : 'partial')
        : 'unavailable';
      overview.coverage.player_positions.reason = statusReason;
    }
    if (deep?.quality?.warnings && !deep.quality.warnings.includes(statusReason)) {
      deep.quality.warnings.push(statusReason);
    }
    if (overview?.quality?.warnings && !overview.quality.warnings.includes(statusReason)) {
      overview.quality.warnings.push(statusReason);
    }
    currentInterval = intervalLabel;
  };

  if (bytes > safeBudget) {
    for (const stride of REPLAY_BUDGET_COMPACT_INTERVALS) {
      for (const dr of (Array.isArray(deep?.rounds) ? deep.rounds : [])) {
        let importantTicks = null;
        if (preserveEventWindow && stride <= 32 && Array.isArray(dr?.events)) {
          importantTicks = new Set();
          for (const ev of dr.events) {
            if (ev?.type === 'kill' || ev?.type === 'bomb') {
              importantTicks.add(Math.round(num(ev.tick)));
            }
          }
        }
        for (const ps of (Array.isArray(dr?.snapshots_by_player) ? dr.snapshots_by_player : [])) {
          if (!Array.isArray(ps?.rows) || !ps.rows.length) continue;
          ps.rows = compactSnapshotRowsForBudget(ps.rows, stride, importantTicks);
          if (ps.sampling) {
            ps.sampling.base_interval_ticks = Math.max(stride, Number(ps.sampling.base_interval_ticks) || stride);
            if (Object.prototype.hasOwnProperty.call(ps.sampling, 'adaptive_hz')) {
              ps.sampling.adaptive_hz = false;
            }
            if (Object.prototype.hasOwnProperty.call(ps.sampling, 'combat_interval_ticks')) {
              ps.sampling.combat_interval_ticks = Math.max(stride, Number(ps.sampling.combat_interval_ticks) || stride);
            }
          }
        }
      }
      stage = `snapshot_stride_${stride}`;
      currentInterval = stride;
      bytes = measure();
      if (bytes <= safeBudget) break;
    }
  }

  // Final safeguard: keep only round start, death/alive flips, and round end; drop snapshots if still over budget
  if (bytes > safeBudget) {
    for (const dr of (Array.isArray(deep?.rounds) ? deep.rounds : [])) {
      for (const ps of (Array.isArray(dr?.snapshots_by_player) ? dr.snapshots_by_player : [])) {
        if (!Array.isArray(ps?.rows) || !ps.rows.length) continue;
        ps.rows = compactSnapshotRowsForBudget(ps.rows, Number.MAX_SAFE_INTEGER, null);
        if (ps.sampling) {
          ps.sampling.event_window_sampling = 'none';
          if (Object.prototype.hasOwnProperty.call(ps.sampling, 'adaptive_hz')) {
            ps.sampling.adaptive_hz = false;
          }
          if (Object.prototype.hasOwnProperty.call(ps.sampling, 'combat_interval_ticks')) {
            ps.sampling.combat_interval_ticks = null;
          }
        }
      }
    }
    stage = 'snapshot_key_states_only';
    bytes = measure();
  }

  if (bytes > safeBudget) {
    for (const dr of (Array.isArray(deep?.rounds) ? deep.rounds : [])) {
      dr.snapshots_by_player = [];
    }
    stage = 'snapshots_omitted_budget';
    bytes = measure();
  }

  const finalCounts = countDeepReplayRows(deep);
  const reasonMsg = stage === 'snapshots_omitted_budget'
    ? `Replay snapshots omitted to keep deep.json within ${(safeBudget / (1024 * 1024)).toFixed(1)} MB budget (initial ${(initialBytes / (1024 * 1024)).toFixed(2)} MB).`
    : `deep.json automatically compacted (${stage}) from ${(initialBytes / (1024 * 1024)).toFixed(2)} MB to ${(bytes / (1024 * 1024)).toFixed(2)} MB (budget ${(safeBudget / (1024 * 1024)).toFixed(1)} MB).`;
  syncCoverage(reasonMsg, currentInterval);

  return {
    applied: true,
    initialBytes,
    finalBytes: bytes,
    budgetBytes: safeBudget,
    stage,
    snapshotIntervalTicks: currentInterval,
    trajectoriesCompacted,
    totalRowsAfter: finalCounts.total,
  };
}

const SHOTGUN_WEAPONS = new Set(['nova', 'xm1014', 'mag7', 'sawedoff']);
const COUNTER_STRAFE_RATIO = 0.34;
const MIN_COUNTER_STRAFE_SHOTS = 15;
const DEFAULT_COUNTER_STRAFE_SPEED_CAP = 85;
const WEAPON_MAX_MOVE_SPEED = {
  ak47: 215, galilar: 215, sg556: 210, sg553: 210,
  m4a1: 225, m4a1_silencer: 225, m4a1_silencer_off: 225, m4a4: 225,
  famas: 220, aug: 220, awp: 200, ssg08: 230, scar20: 215, g3sg1: 215,
  mac10: 240, mp9: 240, mp7: 220, mp5sd: 235, ump45: 230, p90: 230, bizon: 240,
  glock: 240, usp_silencer: 240, usp_silencer_off: 240, hkp2000: 240,
  p250: 240, fiveseven: 240, tec9: 240, cz75a: 240, elite: 240, deagle: 230, revolver: 220,
  m249: 195, negev: 195,
};
const WEAPON_SCOPED_MAX_MOVE_SPEED = {
  awp: 100, scar20: 120, g3sg1: 120, aug: 150, sg556: 150, sg553: 150, ssg08: 230,
};

function isShotgunWeapon(weapon) {
  return SHOTGUN_WEAPONS.has(normalizeWeaponId(weapon));
}

function getWeaponCounterStrafeThreshold(weapon, isScoped = false) {
  const norm = normalizeWeaponId(weapon);
  if (!norm || isNonBallisticWeapon(norm) || isShotgunWeapon(norm)) return null;
  const baseMax = (isScoped && WEAPON_SCOPED_MAX_MOVE_SPEED[norm])
    ? WEAPON_SCOPED_MAX_MOVE_SPEED[norm]
    : WEAPON_MAX_MOVE_SPEED[norm];
  if (baseMax != null) {
    return roundDec(baseMax * COUNTER_STRAFE_RATIO, 1);
  }
  return DEFAULT_COUNTER_STRAFE_SPEED_CAP;
}

function buildPlayerTickLookup(playerTicks = []) {
  const lookup = new Map();
  for (const row of (Array.isArray(playerTicks) ? playerTicks : [])) {
    const norm = (row && row.eye_position !== undefined && row.speed_2d !== undefined && row.velocity_x !== undefined)
      ? row
      : normalizePlayerTickRow(row, row?.round_num ?? null);
    if (!norm) continue;
    const key = `${norm.steamid}:${norm.tick}`;
    if (!lookup.has(key)) lookup.set(key, norm);
  }
  return lookup;
}

function findTickRowNearShot(tickLookup, sid, tick) {
  if (!(tickLookup instanceof Map) || !sid || tick == null) return null;
  const tk = Math.round(Number(tick));
  return tickLookup.get(`${sid}:${tk}`)
    || tickLookup.get(`${sid}:${tk - 1}`)
    || tickLookup.get(`${sid}:${tk + 1}`)
    || null;
}

function computePlayerCounterStrafeMetrics({
  steamid,
  shots = [],
  ballisticShots = null,
  playerTicks = [],
  tickLookup = null,
  rounds = [],
  minShots = MIN_COUNTER_STRAFE_SHOTS,
} = {}) {
  const cleanSid = sidStr(steamid);
  if (!cleanSid) {
    return {
      status: 'unavailable',
      counter_strafe_pct: null,
      counter_strafe_shots: 0,
      counter_strafe_good_shots: null,
      sample_size: 0,
      limitation: 'Missing player steamid.',
    };
  }

  const lookup = tickLookup instanceof Map ? tickLookup : buildPlayerTickLookup(playerTicks);
  const eligibleShots = (Array.isArray(ballisticShots) ? ballisticShots : filterLiveBallisticShots(shots, rounds))
    .filter((s) => s && sidStr(s.steamid) === cleanSid && !isShotgunWeapon(s.weapon));

  let matchedShots = 0;
  let goodShots = 0;

  for (const s of eligibleShots) {
    const tkRow = findTickRowNearShot(lookup, cleanSid, s.tick);
    if (!tkRow) continue;
    const speed2d = finiteOrNull(tkRow.speed_2d)
      ?? (finiteOrNull(tkRow.velocity_x) != null && finiteOrNull(tkRow.velocity_y) != null
        ? Math.hypot(tkRow.velocity_x, tkRow.velocity_y)
        : null);
    if (speed2d == null) continue;
    const threshold = getWeaponCounterStrafeThreshold(s.weapon, Boolean(tkRow.is_scoped));
    if (threshold == null) continue;
    matchedShots += 1;
    const vz = finiteOrNull(tkRow.velocity_z) ?? 0;
    const grounded = Math.abs(vz) <= 50;
    if (grounded && speed2d <= threshold) {
      goodShots += 1;
    }
  }

  const minReq = Math.max(1, Math.round(Number(minShots) || MIN_COUNTER_STRAFE_SHOTS));
  if (matchedShots === 0) {
    return {
      status: 'unavailable',
      counter_strafe_pct: null,
      counter_strafe_shots: 0,
      counter_strafe_good_shots: null,
      sample_size: 0,
      limitation: 'No firing tick velocity samples available.',
    };
  }
  if (matchedShots < minReq) {
    return {
      status: 'limited',
      counter_strafe_pct: null,
      counter_strafe_shots: matchedShots,
      counter_strafe_good_shots: goodShots,
      sample_size: matchedShots,
      limitation: `Insufficient ballistic rifle/SMG/pistol shots (${matchedShots}/${minReq} minimum).`,
    };
  }

  return {
    status: 'available',
    counter_strafe_pct: roundDec((goodShots / matchedShots) * 100, 1),
    counter_strafe_shots: matchedShots,
    counter_strafe_good_shots: goodShots,
    sample_size: matchedShots,
    limitation: null,
  };
}

function normalizeHitgroupKey(hitgroupRaw) {
  if (hitgroupRaw === null || hitgroupRaw === undefined || hitgroupRaw === '') return null;
  if (typeof hitgroupRaw === 'number' || /^\d+$/.test(String(hitgroupRaw).trim())) {
    const code = Math.round(Number(hitgroupRaw));
    if (code === 1 || code === 8) return 'head';
    if (code === 2) return 'chest';
    if (code === 3) return 'stomach';
    if (code === 4 || code === 5) return 'arms';
    if (code === 6 || code === 7) return 'legs';
    return 'other';
  }
  const s = String(hitgroupRaw).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'head' || s === 'neck') return 'head';
  if (s === 'chest' || s === 'upperchest' || s === 'upper_chest') return 'chest';
  if (s === 'stomach') return 'stomach';
  if (s === 'arms' || s === 'arm' || s === 'leftarm' || s === 'rightarm' || s === 'left_arm' || s === 'right_arm') return 'arms';
  if (s === 'legs' || s === 'leg' || s === 'leftleg' || s === 'rightleg' || s === 'left_leg' || s === 'right_leg') return 'legs';
  return 'other';
}

function computePlayerHitgroupBreakdown({
  steamid,
  damages = [],
  rounds = [],
  damagesAvailable = true,
  playerSideByRound = null,
} = {}) {
  const cleanSid = sidStr(steamid);
  if (!cleanSid || !damagesAvailable) {
    return {
      status: 'unavailable',
      total_hits: null,
      hits_total: null,
      head: null,
      chest: null,
      stomach: null,
      arms: null,
      legs: null,
      other: null,
      counts: null,
      damage_by_hitgroup: null,
      pct_by_hitgroup: null,
      limitation: !cleanSid ? 'Missing player steamid.' : 'Damage events were not decoded.',
    };
  }

  const hasRoundDefs = Array.isArray(rounds) && rounds.length > 0;
  const { isLiveMechanicalTick } = buildLiveRoundWindowHelpers(rounds);
  const knifeRoundNums = new Set(
    (Array.isArray(rounds) ? rounds : [])
      .filter((r) => r && r.is_knife_round && r.round_num != null)
      .map((r) => Math.round(Number(r.round_num)))
  );
  const resolveSide = (rn, sid, rawSide) => {
    const direct = sideFromTeamNum(rawSide);
    if (direct) return direct;
    if (playerSideByRound instanceof Map && rn != null && sid) {
      return playerSideByRound.get(`${rn}:${sid}`) || null;
    }
    return null;
  };

  const counts = { total_hits: 0, head: 0, chest: 0, stomach: 0, arms: 0, legs: 0, other: 0 };
  const dmgByHg = { total_damage: 0, head: 0, chest: 0, stomach: 0, arms: 0, legs: 0, other: 0 };
  let enemyBallisticHits = 0;

  for (const d of (Array.isArray(damages) ? damages : [])) {
    if (!d) continue;
    const attSid = sidStr(d.attacker_steamid);
    if (attSid !== cleanSid) continue;
    const vicSid = sidStr(d.victim_steamid);
    if (vicSid && vicSid === cleanSid) continue;
    if (d.round_num != null && knifeRoundNums.has(Math.round(Number(d.round_num)))) continue;
    if (hasRoundDefs && d.tick != null && !isLiveMechanicalTick(d.tick, d.round_num ?? null)) continue;

    const attSide = resolveSide(d.round_num, attSid, d.attacker_side);
    const vicSide = resolveSide(d.round_num, vicSid, d.victim_side);
    if (attSide && vicSide && attSide === vicSide) continue;
    if (!isBallisticWeapon(d.weapon)) continue;

    enemyBallisticHits += 1;
    const hgKey = normalizeHitgroupKey(d.hitgroup);
    if (!hgKey) continue;

    const dmgVal = Math.max(0, finiteOrNull(d.dmg_health_real ?? d.dmg_health ?? d.damage_health) ?? 0);
    counts.total_hits += 1;
    counts[hgKey] += 1;
    dmgByHg.total_damage += dmgVal;
    dmgByHg[hgKey] += dmgVal;
  }

  if (counts.total_hits === 0) {
    return {
      status: 'unavailable',
      total_hits: enemyBallisticHits > 0 ? null : 0,
      hits_total: enemyBallisticHits > 0 ? null : 0,
      head: enemyBallisticHits > 0 ? null : 0,
      chest: enemyBallisticHits > 0 ? null : 0,
      stomach: enemyBallisticHits > 0 ? null : 0,
      arms: enemyBallisticHits > 0 ? null : 0,
      legs: enemyBallisticHits > 0 ? null : 0,
      other: enemyBallisticHits > 0 ? null : 0,
      counts: enemyBallisticHits > 0 ? null : { ...counts },
      damage_by_hitgroup: enemyBallisticHits > 0 ? null : { ...dmgByHg },
      pct_by_hitgroup: null,
      limitation: enemyBallisticHits > 0
        ? 'Damage events lacked body hitgroup fields.'
        : 'Player recorded 0 ballistic hits against enemies.',
    };
  }

  const roundedDmg = {
    total_damage: roundDec(dmgByHg.total_damage, 1),
    head: roundDec(dmgByHg.head, 1),
    chest: roundDec(dmgByHg.chest, 1),
    stomach: roundDec(dmgByHg.stomach, 1),
    arms: roundDec(dmgByHg.arms, 1),
    legs: roundDec(dmgByHg.legs, 1),
    other: roundDec(dmgByHg.other, 1),
  };
  const pcts = {
    head: roundDec((counts.head / counts.total_hits) * 100, 1),
    chest: roundDec((counts.chest / counts.total_hits) * 100, 1),
    stomach: roundDec((counts.stomach / counts.total_hits) * 100, 1),
    arms: roundDec((counts.arms / counts.total_hits) * 100, 1),
    legs: roundDec((counts.legs / counts.total_hits) * 100, 1),
    other: roundDec((counts.other / counts.total_hits) * 100, 1),
  };

  return {
    status: 'available',
    total_hits: counts.total_hits,
    hits_total: counts.total_hits,
    head: counts.head,
    chest: counts.chest,
    stomach: counts.stomach,
    arms: counts.arms,
    legs: counts.legs,
    other: counts.other,
    counts: { ...counts },
    damage_by_hitgroup: roundedDmg,
    pct_by_hitgroup: pcts,
    limitation: null,
  };
}

const MIN_CROSSHAIR_PLACEMENT_DUELS = 6;
const MIN_TTD_DUELS = 5;
const TTD_MIN_VALID_MS = 80;
const TTD_MAX_VALID_MS = 1800;
const TTD_MAX_VALID_MS_FALLBACK = 1200;
const MIN_SPOTTED_SHOTS = 10;
const MIN_FIRST_SHOT_ATTEMPTS = 8;
const MIN_SPRAY_BURSTS = 3;
const SPRAY_MIN_SHOTS = 4;
const DUEL_EXPOSURE_FOV_DEG = 35;
const TTD_OCCLUSION_YAW_DEG = 18;
const TTD_OCCLUSION_PITCH_DEG = 12;
const TTD_OCCLUSION_MAX_DZ_U = 130;
const TTD_CONSECUTIVE_TICKS_REQUIRED = 3;
const TTD_SMOKE_RADIUS_U = 144;
const TTD_SMOKE_BLOOM_SEC = 1.5;
const TTD_SMOKE_EXPIRE_SEC = 18.0;
const TTD_SMOKE_CENTER_Z_OFFSET_U = 48;
const TTD_BLIND_MIN_DURATION_S = 1.2;

function normalizeAngleDeg(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  let wrapped = ((n + 180) % 360 + 360) % 360 - 180;
  if (wrapped <= -180) wrapped += 360;
  return wrapped;
}

function computeLookAngles(fromEyePos, toEyePos) {
  if (!fromEyePos || !toEyePos) return null;
  const fx = finiteOrNull(fromEyePos.x);
  const fy = finiteOrNull(fromEyePos.y);
  const fz = finiteOrNull(fromEyePos.z);
  const tx = finiteOrNull(toEyePos.x);
  const ty = finiteOrNull(toEyePos.y);
  const tz = finiteOrNull(toEyePos.z);
  if (fx == null || fy == null || fz == null || tx == null || ty == null || tz == null) return null;
  const dx = tx - fx;
  const dy = ty - fy;
  const dz = tz - fz;
  const horiz = Math.hypot(dx, dy);
  if (horiz < 1e-3 && Math.abs(dz) < 1e-3) return null;
  const yaw = normalizeAngleDeg(Math.atan2(dy, dx) * (180 / Math.PI));
  const pitch = Math.max(-89, Math.min(89, -Math.atan2(dz, horiz) * (180 / Math.PI)));
  const distance = Math.hypot(dx, dy, dz);
  return { yaw: roundDec(yaw, 3), pitch: roundDec(pitch, 3), distance: roundDec(distance, 1) };
}

function computeAngularErrorDeg(yaw, pitch, fromEyePos, toEyePos) {
  const detail = computeAngularOffsetDetail(yaw, pitch, fromEyePos, toEyePos);
  return detail ? detail.total_deg : null;
}

function computeAngularOffsetDetail(yaw, pitch, fromEyePos, toEyePos) {
  const y = finiteOrNull(yaw);
  const p = finiteOrNull(pitch);
  if (y == null || p == null) return null;
  const ideal = computeLookAngles(fromEyePos, toEyePos);
  if (!ideal) return null;
  // Source 2 convention: yaw increases CCW (left), pitch increases looking down.
  // offset_yaw_deg > 0 => crosshair sits to the RIGHT of enemy head.
  // offset_pitch_deg > 0 => crosshair sits BELOW enemy head (chest/stomach).
  const offsetYawDeg = normalizeAngleDeg(ideal.yaw - y);
  const offsetPitchDeg = normalizeAngleDeg(p - ideal.pitch);
  const totalDeg = roundDec(Math.min(180, Math.hypot(offsetYawDeg, offsetPitchDeg)), 2);
  return {
    total_deg: totalDeg,
    offset_yaw_deg: roundDec(offsetYawDeg, 2),
    offset_pitch_deg: roundDec(offsetPitchDeg, 2),
    distance_u: ideal.distance,
  };
}

function isSegmentBlockedBySphere(a, b, center, radius) {
  if (!a || !b || !center || !(radius > 0)) return false;
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (abLenSq > 1e-6) {
    t = ((center.x - a.x) * abx + (center.y - a.y) * aby + (center.z - a.z) * abz) / abLenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const px = a.x + t * abx;
  const py = a.y + t * aby;
  const pz = a.z + t * abz;
  const dx = px - center.x;
  const dy = py - center.y;
  const dz = pz - center.z;
  return (dx * dx + dy * dy + dz * dz) <= (radius * radius);
}

function indexSmokesByRound(smokes = [], rate = 64) {
  const byRound = new Map();
  const bloomTicks = Math.round(TTD_SMOKE_BLOOM_SEC * rate);
  const expireTicks = Math.round(TTD_SMOKE_EXPIRE_SEC * rate);
  for (const s of (Array.isArray(smokes) ? smokes : [])) {
    if (!s) continue;
    const x = finiteOrNull(s.x ?? s.position?.x);
    const y = finiteOrNull(s.y ?? s.position?.y);
    const z = finiteOrNull(s.z ?? s.position?.z);
    if (x == null || y == null || z == null) continue;
    const detTk = finiteOrNull(s.detonate_tick ?? s.start_tick ?? s.tick);
    if (detTk == null) continue;
    const activeStart = detTk + bloomTicks;
    const rawEnd = finiteOrNull(s.expire_tick ?? s.end_tick);
    const activeEnd = rawEnd != null && rawEnd >= detTk ? rawEnd : (detTk + expireTicks);
    const r = finiteOrNull(s.radius);
    const entry = {
      activeStart,
      activeEnd,
      center: { x, y, z: z + TTD_SMOKE_CENTER_Z_OFFSET_U },
      radius: r != null && r > 0 ? r : TTD_SMOKE_RADIUS_U,
    };
    const rnKey = s.round_num != null ? Math.round(Number(s.round_num)) : 'all';
    if (!byRound.has(rnKey)) byRound.set(rnKey, []);
    byRound.get(rnKey).push(entry);
  }
  return byRound;
}

function isTickBlockedBySmoke(tick, attEye, vicEye, roundSmokes) {
  if (!roundSmokes || !roundSmokes.length || !attEye || !vicEye) return false;
  for (let i = 0; i < roundSmokes.length; i += 1) {
    const sm = roundSmokes[i];
    if (tick < sm.activeStart || tick > sm.activeEnd) continue;
    if (isSegmentBlockedBySphere(attEye, vicEye, sm.center, sm.radius)) return true;
  }
  return false;
}

function indexBlindsByRoundSid(blinds = [], rate = 64) {
  const byKey = new Map();
  for (const b of (Array.isArray(blinds) ? blinds : [])) {
    if (!b) continue;
    const sid = sidStr(b.victim_steamid ?? b.steamid);
    const tk = finiteOrNull(b.tick);
    const dur = finiteOrNull(b.duration ?? b.duration_s ?? b.blind_duration);
    if (!sid || tk == null || dur == null || dur < TTD_BLIND_MIN_DURATION_S) continue;
    const entry = { start: tk, end: tk + Math.round(dur * rate) };
    const rnKey = b.round_num != null ? Math.round(Number(b.round_num)) : 'all';
    const key = `${rnKey}:${sid}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(entry);
  }
  return byKey;
}

function isPlayerBlindedAtTick(sid, rn, tick, blindsIndex) {
  if (!blindsIndex || !blindsIndex.size || !sid) return false;
  const rnKey = rn != null ? Math.round(Number(rn)) : 'all';
  const rows = blindsIndex.get(`${rnKey}:${sid}`);
  if (rows) {
    for (let i = 0; i < rows.length; i += 1) {
      if (tick >= rows[i].start && tick <= rows[i].end) return true;
    }
  }
  if (rnKey !== 'all') {
    const allRows = blindsIndex.get(`all:${sid}`);
    if (allRows) {
      for (let i = 0; i < allRows.length; i += 1) {
        if (tick >= allRows[i].start && tick <= allRows[i].end) return true;
      }
    }
  }
  return false;
}

function buildPlayerTickRoundIndex(playerTicks = []) {
  const ticksBySidRound = new Map();
  const ticksByRound = new Map();
  const ticksBySid = new Map();
  const allRows = [];

  for (const raw of (Array.isArray(playerTicks) ? playerTicks : [])) {
    const norm = (raw && raw.eye_position !== undefined && raw.speed_2d !== undefined && raw.velocity_x !== undefined)
      ? raw
      : normalizePlayerTickRow(raw, raw?.round_num ?? null);
    if (!norm) continue;
    allRows.push(norm);
    const sid = norm.steamid;
    let sidArr = ticksBySid.get(sid);
    if (!sidArr) {
      sidArr = [];
      ticksBySid.set(sid, sidArr);
    }
    sidArr.push(norm);

    if (norm.round_num != null) {
      const rn = Math.round(Number(norm.round_num));
      let rnArr = ticksByRound.get(rn);
      if (!rnArr) {
        rnArr = [];
        ticksByRound.set(rn, rnArr);
      }
      rnArr.push(norm);

      const srKey = `${rn}:${sid}`;
      let srArr = ticksBySidRound.get(srKey);
      if (!srArr) {
        srArr = [];
        ticksBySidRound.set(srKey, srArr);
      }
      srArr.push(norm);
    }
  }

  const byTickAsc = (a, b) => a.tick - b.tick;
  for (const arr of ticksBySidRound.values()) arr.sort(byTickAsc);
  for (const arr of ticksByRound.values()) arr.sort(byTickAsc);
  for (const arr of ticksBySid.values()) arr.sort(byTickAsc);
  allRows.sort(byTickAsc);

  return { ticksBySidRound, ticksByRound, ticksBySid, allRows };
}

function resolveAimSide(playerSideByRound, rn, sid, rawSide) {
  const direct = sideFromTeamNum(rawSide);
  if (direct) return direct;
  if (playerSideByRound instanceof Map && rn != null && sid) {
    return playerSideByRound.get(`${Math.round(Number(rn))}:${sid}`) || null;
  }
  return null;
}

function collectPlayerEnemyBallisticDamages({
  cleanSid,
  damages = [],
  kills = [],
  rounds = [],
  playerSideByRound = null,
} = {}) {
  const hasRoundDefs = Array.isArray(rounds) && rounds.length > 0;
  const { isLiveMechanicalTick } = buildLiveRoundWindowHelpers(rounds);
  const knifeRoundNums = new Set(
    (Array.isArray(rounds) ? rounds : [])
      .filter((r) => r && r.is_knife_round && r.round_num != null)
      .map((r) => Math.round(Number(r.round_num)))
  );

  const out = [];
  for (const d of (Array.isArray(damages) ? damages : [])) {
    if (!d) continue;
    const attSid = sidStr(d.attacker_steamid);
    if (attSid !== cleanSid) continue;
    const vicSid = sidStr(d.victim_steamid);
    if (!vicSid || vicSid === cleanSid) continue;
    const rn = d.round_num != null ? Math.round(Number(d.round_num)) : null;
    if (rn != null && knifeRoundNums.has(rn)) continue;
    if (hasRoundDefs && d.tick != null && !isLiveMechanicalTick(d.tick, rn)) continue;
    const attSide = resolveAimSide(playerSideByRound, rn, attSid, d.attacker_side);
    const vicSide = resolveAimSide(playerSideByRound, rn, vicSid, d.victim_side);
    if (attSide && vicSide && attSide === vicSide) continue;
    if (!isBallisticWeapon(d.weapon)) continue;
    const tk = finiteOrNull(d.tick);
    if (tk == null || tk < 0) continue;
    out.push({
      tick: Math.round(tk),
      round_num: rn,
      victim_steamid: vicSid,
      attacker_side: attSide,
      victim_side: vicSide,
      weapon: normalizeWeaponId(d.weapon),
      dmg_health: Math.max(0, finiteOrNull(d.dmg_health_real ?? d.dmg_health ?? d.damage_health) ?? 0),
      attacker_position: d.attacker_position || null,
      victim_position: d.victim_position || null,
      ...(num(d.penetrated) > 0 ? { penetrated: num(d.penetrated) } : {}),
      ...(d.thrusmoke === true || d.through_smoke === true ? { thrusmoke: true } : {}),
      ...(d.attackerblind === true || d.attacker_blind === true ? { attackerblind: true } : {}),
    });
  }

  for (const k of (Array.isArray(kills) ? kills : [])) {
    if (!k) continue;
    const attSid = sidStr(k.attacker_steamid);
    if (attSid !== cleanSid) continue;
    const vicSid = sidStr(k.victim_steamid);
    if (!vicSid || vicSid === cleanSid) continue;
    const rn = k.round_num != null ? Math.round(Number(k.round_num)) : null;
    if (rn != null && knifeRoundNums.has(rn)) continue;
    if (hasRoundDefs && k.tick != null && !isLiveMechanicalTick(k.tick, rn)) continue;
    const attSide = resolveAimSide(playerSideByRound, rn, attSid, k.attacker_side);
    const vicSide = resolveAimSide(playerSideByRound, rn, vicSid, k.victim_side);
    if (attSide && vicSide && attSide === vicSide) continue;
    if (!isBallisticWeapon(k.weapon)) continue;
    const tk = Math.round(finiteOrNull(k.tick) ?? -1);
    if (tk < 0) continue;
    const alreadyCovered = out.some(
      (ev) => ev.victim_steamid === vicSid && (rn == null || ev.round_num === rn) && Math.abs(ev.tick - tk) <= 4
    );
    if (!alreadyCovered) {
      out.push({
        tick: tk,
        round_num: rn,
        victim_steamid: vicSid,
        attacker_side: attSide,
        victim_side: vicSide,
        weapon: normalizeWeaponId(k.weapon),
        dmg_health: 100,
        attacker_position: k.attacker_position || null,
        victim_position: k.victim_position || null,
        ...(num(k.penetrated) > 0 ? { penetrated: num(k.penetrated) } : {}),
        ...(k.thrusmoke === true || k.through_smoke === true ? { thrusmoke: true } : {}),
        ...(k.attackerblind === true || k.attacker_blind === true ? { attackerblind: true } : {}),
      });
    } else if (
      k.victim_position
      || k.attacker_position
      || num(k.penetrated) > 0
      || k.thrusmoke === true || k.through_smoke === true
      || k.attackerblind === true || k.attacker_blind === true
    ) {
      for (const ev of out) {
        if (ev.victim_steamid === vicSid && (rn == null || ev.round_num === rn) && Math.abs(ev.tick - tk) <= 4) {
          if (!ev.victim_position && k.victim_position) ev.victim_position = k.victim_position;
          if (!ev.attacker_position && k.attacker_position) ev.attacker_position = k.attacker_position;
          if (num(k.penetrated) > 0 && !(num(ev.penetrated) > 0)) ev.penetrated = num(k.penetrated);
          if (k.thrusmoke === true || k.through_smoke === true) ev.thrusmoke = true;
          if (k.attackerblind === true || k.attacker_blind === true) ev.attackerblind = true;
        }
      }
    }
  }

  out.sort((a, b) => a.tick - b.tick);
  return out;
}

function matchShotsToEnemyDamages(playerShots = [], enemyDamages = []) {
  const sortedShots = [...playerShots].sort((a, b) => a.tick - b.tick);
  const usedDmgIndices = new Set();
  const matchedShotIndices = new Set();
  const shotToDamageMap = new Map();

  for (let si = 0; si < sortedShots.length; si += 1) {
    const sh = sortedShots[si];
    let bestIdx = -1;
    let bestDelta = Infinity;
    for (let di = 0; di < enemyDamages.length; di += 1) {
      if (usedDmgIndices.has(di)) continue;
      const dmg = enemyDamages[di];
      if (sh.round_num != null && dmg.round_num != null && sh.round_num !== dmg.round_num) continue;
      const delta = dmg.tick - sh.tick;
      if (delta >= -1 && delta <= 2) {
        const absD = Math.abs(delta);
        if (absD < bestDelta) {
          bestDelta = absD;
          bestIdx = di;
          if (absD === 0) break;
        }
      }
    }
    if (bestIdx >= 0) {
      usedDmgIndices.add(bestIdx);
      matchedShotIndices.add(si);
      shotToDamageMap.set(si, enemyDamages[bestIdx]);
    }
  }

  return { sortedShots, matchedShotIndices, shotToDamageMap };
}

function getEyePosFromRowOrPos(rowOrPos, fallbackDuck = 0) {
  if (!rowOrPos || typeof rowOrPos !== 'object') return null;
  if (rowOrPos.eye_position && finiteOrNull(rowOrPos.eye_position.x) != null) {
    return rowOrPos.eye_position;
  }
  const x = finiteOrNull(rowOrPos.x ?? rowOrPos.pos_x);
  const y = finiteOrNull(rowOrPos.y ?? rowOrPos.pos_y);
  const z = finiteOrNull(rowOrPos.z ?? rowOrPos.pos_z);
  if (x == null || y == null || z == null) return null;
  return computeEyePosition({ x, y, z }, rowOrPos.duck_amount ?? fallbackDuck);
}

function computePlayerFirstShotAndSprayMetrics({
  steamid,
  shots = [],
  ballisticShots = null,
  damages = [],
  kills = [],
  rounds = [],
  tickLookup = null,
  playerTicks = [],
  tickRate = 64,
  damagesAvailable = true,
  playerSideByRound = null,
} = {}) {
  const cleanSid = sidStr(steamid);
  const rate = num(tickRate) > 0 ? num(tickRate) : 64;
  if (!cleanSid || !damagesAvailable) {
    return {
      first_shot_accuracy_pct: null,
      first_shot_attempts: 0,
      first_shot_hits: 0,
      spray_control_score: null,
      spray_bursts: 0,
    };
  }

  const eligibleShots = (Array.isArray(ballisticShots) ? ballisticShots : filterLiveBallisticShots(shots, rounds))
    .filter((s) => s && sidStr(s.steamid) === cleanSid);
  if (!eligibleShots.length) {
    return {
      first_shot_accuracy_pct: null,
      first_shot_attempts: 0,
      first_shot_hits: 0,
      spray_control_score: null,
      spray_bursts: 0,
    };
  }

  const enemyDamages = collectPlayerEnemyBallisticDamages({
    cleanSid,
    damages,
    kills,
    rounds,
    playerSideByRound,
  });
  const { sortedShots, matchedShotIndices, shotToDamageMap } = matchShotsToEnemyDamages(eligibleShots, enemyDamages);
  const lookup = tickLookup instanceof Map
    ? tickLookup
    : (Array.isArray(playerTicks) && playerTicks.length ? buildPlayerTickLookup(playerTicks) : null);

  const firstShotGapTicks = Math.max(2, Math.round(0.4 * rate));
  const sprayMaxGapTicks = Math.max(1, Math.round(0.2 * rate));

  let firstShotAttempts = 0;
  let firstShotHits = 0;
  const sprayBursts = [];
  let currentBurst = [];

  for (let i = 0; i < sortedShots.length; i += 1) {
    const sh = sortedShots[i];
    const prev = i > 0 ? sortedShots[i - 1] : null;
    const sameRound = prev && (sh.round_num == null || prev.round_num == null || sh.round_num === prev.round_num);
    const sameWeapon = prev && normalizeWeaponId(prev.weapon) === normalizeWeaponId(sh.weapon);
    const gap = sameRound ? (sh.tick - prev.tick) : Infinity;

    if (!sameRound || !sameWeapon || gap > firstShotGapTicks) {
      firstShotAttempts += 1;
      if (matchedShotIndices.has(i)) firstShotHits += 1;
    }

    if (sameRound && sameWeapon && gap <= sprayMaxGapTicks && !isShotgunWeapon(sh.weapon)) {
      currentBurst.push(i);
    } else {
      if (currentBurst.length >= SPRAY_MIN_SHOTS) {
        sprayBursts.push(currentBurst);
      }
      currentBurst = isShotgunWeapon(sh.weapon) ? [] : [i];
    }
  }
  if (currentBurst.length >= SPRAY_MIN_SHOTS) {
    sprayBursts.push(currentBurst);
  }

  const firstShotAccPct = firstShotAttempts >= MIN_FIRST_SHOT_ATTEMPTS
    ? roundDec((firstShotHits / firstShotAttempts) * 100, 1)
    : null;

  const burstScores = [];
  for (const burstIndices of sprayBursts) {
    const tailIndices = burstIndices.slice(3);
    if (!tailIndices.length) continue;
    let tailHits = 0;
    let estDist = null;
    for (const bi of burstIndices) {
      const dmg = shotToDamageMap.get(bi);
      if (dmg && estDist == null) {
        const aEye = getEyePosFromRowOrPos(dmg.attacker_position) || (lookup ? getEyePosFromRowOrPos(findTickRowNearShot(lookup, cleanSid, sortedShots[bi].tick)) : null);
        const vEye = getEyePosFromRowOrPos(dmg.victim_position) || (lookup ? getEyePosFromRowOrPos(findTickRowNearShot(lookup, dmg.victim_steamid, sortedShots[bi].tick)) : null);
        const look = computeLookAngles(aEye, vEye);
        if (look?.distance != null) estDist = look.distance;
      }
    }
    for (const ti of tailIndices) {
      if (matchedShotIndices.has(ti)) tailHits += 1;
    }
    const dist = estDist ?? 650;
    const expectedTailRate = dist < 450 ? 0.42 : (dist <= 1000 ? 0.30 : 0.18);
    const actualTailRate = tailHits / tailIndices.length;
    const score = tailHits === 0 ? 0 : Math.min(100, roundDec((actualTailRate / expectedTailRate) * 65, 1));
    burstScores.push(score);
  }

  const sprayControlScore = burstScores.length >= MIN_SPRAY_BURSTS
    ? roundDec(burstScores.reduce((a, b) => a + b, 0) / burstScores.length, 1)
    : null;

  return {
    first_shot_accuracy_pct: firstShotAccPct,
    first_shot_attempts: firstShotAttempts,
    first_shot_hits: firstShotHits,
    spray_control_score: sprayControlScore,
    spray_bursts: sprayBursts.length,
  };
}

function computeMedianNum(values = []) {
  if (!Array.isArray(values) || !values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function computePlayerDuelAndSpottedMetrics({
  steamid,
  shots = [],
  ballisticShots = null,
  damages = [],
  kills = [],
  rounds = [],
  playerTicks = [],
  smokes = [],
  blinds = [],
  tickLookup = null,
  tickIndex = null,
  tickRate = 64,
  damagesAvailable = true,
  playerSideByRound = null,
} = {}) {
  const cleanSid = sidStr(steamid);
  const rate = num(tickRate) > 0 ? num(tickRate) : 64;
  const lookup = tickLookup instanceof Map ? tickLookup : buildPlayerTickLookup(playerTicks);
  const index = tickIndex && tickIndex.ticksBySidRound ? tickIndex : buildPlayerTickRoundIndex(playerTicks);

  const empty = {
    crosshair_placement_deg: null,
    crosshair_offset_yaw_deg: null,
    crosshair_offset_pitch_deg: null,
    crosshair_abs_yaw_deg: null,
    crosshair_abs_pitch_deg: null,
    crosshair_avg_distance_u: null,
    crosshair_offset_samples: 0,
    time_to_damage_ms: null,
    time_to_first_shot_ms: null,
    ttd_confidence: 'unavailable',
    spotted_accuracy_pct: null,
    spotted_shots: 0,
    spotted_hits: 0,
    sample_duels: 0,
    sample_ttd_duels: 0,
    ttd_outliers_excluded: 0,
    ttd_source_breakdown: {
      spotted_by: 0,
      geometry_fallback: 0,
      filtered_smoke: 0,
      filtered_wallbang: 0,
      filtered_blind: 0,
      filtered_z_band: 0,
    },
  };
  if (!cleanSid || !damagesAvailable || !index.allRows.length) return empty;

  const { byRoundNum } = buildLiveRoundWindowHelpers(rounds);
  const eligibleShots = (Array.isArray(ballisticShots) ? ballisticShots : filterLiveBallisticShots(shots, rounds))
    .filter((s) => s && sidStr(s.steamid) === cleanSid)
    .sort((a, b) => a.tick - b.tick);
  const enemyDamages = collectPlayerEnemyBallisticDamages({
    cleanSid,
    damages,
    kills,
    rounds,
    playerSideByRound,
  });

  // 1) Cluster enemy damages into duel engagements by (round_num, enemy_steamid)
  const duelClusterGap = Math.round(2.5 * rate);
  const duels = [];
  const lastDuelByKey = new Map();
  for (const ev of enemyDamages) {
    const key = `${ev.round_num ?? 'x'}:${ev.victim_steamid}`;
    const prev = lastDuelByKey.get(key);
    if (prev && ev.tick - prev.lastTick <= duelClusterGap) {
      prev.events.push(ev);
      prev.lastTick = ev.tick;
    } else {
      const duel = {
        round_num: ev.round_num,
        enemy_steamid: ev.victim_steamid,
        firstTick: ev.tick,
        lastTick: ev.tick,
        events: [ev],
      };
      duels.push(duel);
      lastDuelByKey.set(key, duel);
    }
  }

  const getPlayerTicksWindow = (sid, rn, minTk, maxTk) => {
    const source = rn != null
      ? (index.ticksBySidRound.get(`${rn}:${sid}`) || [])
      : (index.ticksBySid.get(sid) || []);
    return source.filter((r) => r.tick >= minTk && r.tick <= maxTk);
  };

  const preMinOffset = Math.max(1, Math.round(0.08 * rate));
  const preMaxOffset = Math.max(6, Math.round(0.55 * rate));
  const preIdealOffset = Math.max(2, Math.round(0.25 * rate));
  const ttdSearchWindow = Math.max(16, Math.round(2.4 * rate));
  const syncWindow = Math.max(2, Math.round(0.15 * rate));

  const crosshairErrors = [];
  const crosshairOffsetYaws = [];
  const crosshairOffsetPitches = [];
  const crosshairDistances = [];
  const validTtdMs = [];
  const validFirstShotMs = [];
  let ttdOutliersExcluded = 0;
  const ttdSourceBreakdown = {
    spotted_by: 0,
    geometry_fallback: 0,
    filtered_smoke: 0,
    filtered_wallbang: 0,
    filtered_blind: 0,
    filtered_z_band: 0,
  };
  const smokesByRound = indexSmokesByRound(smokes, rate);
  const blindsIndex = indexBlindsByRoundSid(blinds, rate);
  const killsForAttacker = (Array.isArray(kills) ? kills : [])
    .filter((k) => k && sidStr(k.attacker_steamid) === cleanSid);

  for (const duel of duels) {
    const rn = duel.round_num;
    const roundWin = rn != null ? byRoundNum.get(rn) : null;
    const roundFloor = roundWin ? roundWin.start : 0;
    const firstDmgTick = duel.firstTick;

    // Earliest shot belonging to this duel
    let firstDuelTick = firstDmgTick;
    for (const sh of eligibleShots) {
      if (rn != null && sh.round_num != null && sh.round_num !== rn) continue;
      if (sh.tick >= firstDmgTick - Math.round(0.45 * rate) && sh.tick <= firstDmgTick + 2) {
        if (sh.tick < firstDuelTick) firstDuelTick = sh.tick;
        break;
      }
    }

    const matchingKill = killsForAttacker.find((k) => (
      (rn == null || k.round_num == null || Math.round(Number(k.round_num)) === Math.round(Number(rn)))
      && sidStr(k.victim_steamid) === duel.enemy_steamid
      && k.tick >= duel.firstTick - 4
      && k.tick <= duel.lastTick + Math.round(0.35 * rate)
    ));
    const isWallbangDuel = duel.events.some((ev) => num(ev.penetrated) > 0)
      || (matchingKill != null && num(matchingKill.penetrated) > 0);
    const isThroughSmokeDuel = duel.events.some((ev) => ev.thrusmoke === true || ev.through_smoke === true)
      || (matchingKill != null && (matchingKill.thrusmoke === true || matchingKill.through_smoke === true));
    const isAttackerBlindDuel = duel.events.some((ev) => ev.attackerblind === true || ev.attacker_blind === true)
      || (matchingKill != null && (matchingKill.attackerblind === true || matchingKill.attacker_blind === true));

    // A) Crosshair placement angular error (~200-350ms pre first shot/damage)
    // Skip occluded duels (wallbang, through-smoke, blinded) and dead enemy ticks.
    if (!isWallbangDuel && !isThroughSmokeDuel && !isAttackerBlindDuel) {
      const preCandidates = getPlayerTicksWindow(
        cleanSid,
        rn,
        Math.max(roundFloor, firstDuelTick - preMaxOffset),
        firstDuelTick - preMinOffset
      ).filter((r) => r.yaw != null && r.pitch != null && getEyePosFromRowOrPos(r) != null);

      if (preCandidates.length) {
        const targetTk = firstDuelTick - preIdealOffset;
        preCandidates.sort((a, b) => Math.abs(a.tick - targetTk) - Math.abs(b.tick - targetTk));
        const attPre = preCandidates[0];
        const enemyNear = getPlayerTicksWindow(
          duel.enemy_steamid,
          rn,
          attPre.tick - Math.round(0.35 * rate),
          attPre.tick + Math.round(0.25 * rate)
        ).filter((r) => getEyePosFromRowOrPos(r) != null && r.alive !== false);
        let enemyEye = null;
        if (enemyNear.length) {
          enemyNear.sort((a, b) => Math.abs(a.tick - attPre.tick) - Math.abs(b.tick - attPre.tick));
          enemyEye = getEyePosFromRowOrPos(enemyNear[0]);
        } else {
          const evWithPos = duel.events.find((ev) => ev.victim_position);
          if (evWithPos) enemyEye = getEyePosFromRowOrPos(evWithPos.victim_position);
        }
        if (enemyEye) {
          const errDetail = computeAngularOffsetDetail(attPre.yaw, attPre.pitch, getEyePosFromRowOrPos(attPre), enemyEye);
          if (errDetail != null) {
            crosshairErrors.push(errDetail.total_deg);
            crosshairOffsetYaws.push(errDetail.offset_yaw_deg);
            crosshairOffsetPitches.push(errDetail.offset_pitch_deg);
            if (errDetail.distance_u != null && errDetail.distance_u > 0) {
              crosshairDistances.push(errDetail.distance_u);
            }
          }
        }
      }
    }

    // B) Time to Damage (ms): 3-layer exposure with occlusion filters when spotted_by is unavailable
    if (isWallbangDuel) {
      ttdSourceBreakdown.filtered_wallbang += 1;
      continue;
    }
    if (isThroughSmokeDuel) {
      ttdSourceBreakdown.filtered_smoke += 1;
      continue;
    }
    if (isAttackerBlindDuel) {
      ttdSourceBreakdown.filtered_blind += 1;
      continue;
    }

    const ttdFloor = Math.max(roundFloor, firstDmgTick - ttdSearchWindow);
    const attWin = getPlayerTicksWindow(cleanSid, rn, ttdFloor, firstDmgTick)
      .filter((r) => r.yaw != null && r.pitch != null && getEyePosFromRowOrPos(r) != null);
    const enemyWin = getPlayerTicksWindow(duel.enemy_steamid, rn, ttdFloor, firstDmgTick)
      .filter((r) => getEyePosFromRowOrPos(r) != null && r.alive !== false);

    if (attWin.length && enemyWin.length) {
      const rnSmokeKey = rn != null ? Math.round(Number(rn)) : 'all';
      const specificSmokes = smokesByRound.get(rnSmokeKey) || [];
      const fallbackSmokes = rnSmokeKey !== 'all' ? (smokesByRound.get('all') || []) : [];
      const roundSmokes = fallbackSmokes.length
        ? (specificSmokes.length ? specificSmokes.concat(fallbackSmokes) : fallbackSmokes)
        : specificSmokes;
      let earliestExposureTick = null;
      let exposureSource = null;
      let consecutiveHits = 0;
      let candidateExposureTick = null;
      let sawSmokeBlock = false;
      let sawBlindBlock = false;
      let sawVerticalBlock = false;
      let sawOfficialSpottedBy = false;
      let sawSpottedByBlocked = false;

      for (const attRow of attWin) {
        let bestEnemy = null;
        let bestDelta = Infinity;
        for (const eRow of enemyWin) {
          const dTk = Math.abs(eRow.tick - attRow.tick);
          if (dTk <= syncWindow && dTk < bestDelta) {
            bestDelta = dTk;
            bestEnemy = eRow;
          }
        }
        if (!bestEnemy) {
          consecutiveHits = 0;
          candidateExposureTick = null;
          continue;
        }
        const attEye = getEyePosFromRowOrPos(attRow);
        const vicEye = getEyePosFromRowOrPos(bestEnemy);
        if (Array.isArray(bestEnemy.spotted_by)) {
          sawOfficialSpottedBy = true;
          if (bestEnemy.spotted_by.includes(cleanSid)) {
            if (attEye && vicEye && isTickBlockedBySmoke(attRow.tick, attEye, vicEye, roundSmokes)) {
              sawSmokeBlock = true;
              sawSpottedByBlocked = true;
              consecutiveHits = 0;
              candidateExposureTick = null;
              continue;
            }
            if (isPlayerBlindedAtTick(cleanSid, rn, attRow.tick, blindsIndex)) {
              sawBlindBlock = true;
              sawSpottedByBlocked = true;
              consecutiveHits = 0;
              candidateExposureTick = null;
              continue;
            }
            earliestExposureTick = attRow.tick;
            exposureSource = 'spotted_by';
            break;
          }
          consecutiveHits = 0;
          candidateExposureTick = null;
          continue;
        }
        if (bestEnemy.spotted === false) {
          consecutiveHits = 0;
          candidateExposureTick = null;
          continue;
        }
        if (!attEye || !vicEye) {
          consecutiveHits = 0;
          candidateExposureTick = null;
          continue;
        }
        if (Math.abs(attEye.z - vicEye.z) > TTD_OCCLUSION_MAX_DZ_U) {
          sawVerticalBlock = true;
          consecutiveHits = 0;
          candidateExposureTick = null;
          continue;
        }
        if (isTickBlockedBySmoke(attRow.tick, attEye, vicEye, roundSmokes)) {
          sawSmokeBlock = true;
          consecutiveHits = 0;
          candidateExposureTick = null;
          continue;
        }
        if (
          isPlayerBlindedAtTick(cleanSid, rn, attRow.tick, blindsIndex)
          || isPlayerBlindedAtTick(duel.enemy_steamid, rn, attRow.tick, blindsIndex)
        ) {
          sawBlindBlock = true;
          consecutiveHits = 0;
          candidateExposureTick = null;
          continue;
        }
        const detail = computeAngularOffsetDetail(attRow.yaw, attRow.pitch, attEye, vicEye);
        const inTightCone = detail != null
          && Math.abs(detail.offset_yaw_deg) <= TTD_OCCLUSION_YAW_DEG
          && Math.abs(detail.offset_pitch_deg) <= TTD_OCCLUSION_PITCH_DEG;
        if (inTightCone) {
          if (consecutiveHits === 0) candidateExposureTick = attRow.tick;
          consecutiveHits += 1;
          if (consecutiveHits >= TTD_CONSECUTIVE_TICKS_REQUIRED) {
            earliestExposureTick = candidateExposureTick;
            exposureSource = 'geometry_fallback';
            break;
          }
        } else {
          consecutiveHits = 0;
          candidateExposureTick = null;
        }
      }

      if (earliestExposureTick != null) {
        const ttdMs = ((firstDmgTick - earliestExposureTick) / rate) * 1000;
        const maxValidMs = exposureSource === 'spotted_by' ? TTD_MAX_VALID_MS : TTD_MAX_VALID_MS_FALLBACK;
        if (ttdMs < TTD_MIN_VALID_MS || ttdMs > maxValidMs) {
          ttdOutliersExcluded += 1;
        } else {
          validTtdMs.push(ttdMs);
          if (exposureSource === 'spotted_by') ttdSourceBreakdown.spotted_by += 1;
          else ttdSourceBreakdown.geometry_fallback += 1;

          // Earliest ballistic response shot inside [earliestExposureTick, firstDmgTick + 2]
          const respShot = eligibleShots.find((sh) => (
            (rn == null || sh.round_num == null || sh.round_num === rn)
            && sh.tick >= earliestExposureTick
            && sh.tick <= firstDmgTick + 2
          ));
          if (respShot) {
            const ttfsMs = ((respShot.tick - earliestExposureTick) / rate) * 1000;
            if (ttfsMs >= 0 && ttfsMs <= maxValidMs) {
              validFirstShotMs.push(ttfsMs);
            }
          }
        }
      } else if (!sawOfficialSpottedBy || sawSpottedByBlocked) {
        if (sawSmokeBlock) ttdSourceBreakdown.filtered_smoke += 1;
        else if (sawBlindBlock) ttdSourceBreakdown.filtered_blind += 1;
        else if (sawVerticalBlock) ttdSourceBreakdown.filtered_z_band += 1;
      }
    }
  }

  // 2) Spotted Accuracy % (shots where an enemy was inside spotted / FOV window [-150ms, +150ms])
  const { matchedShotIndices } = matchShotsToEnemyDamages(eligibleShots, enemyDamages);
  let spottedShots = 0;
  let spottedHits = 0;
  const spottedHalfWin = Math.max(2, Math.round(0.15 * rate));

  for (let i = 0; i < eligibleShots.length; i += 1) {
    const sh = eligibleShots[i];
    const attRow = findTickRowNearShot(lookup, cleanSid, sh.tick);
    if (!attRow || attRow.yaw == null || attRow.pitch == null) continue;
    const attEye = getEyePosFromRowOrPos(attRow);
    if (!attEye) continue;
    const attSide = resolveAimSide(playerSideByRound, sh.round_num, cleanSid, sh.side);

    const roundPool = sh.round_num != null
      ? (index.ticksByRound.get(Math.round(Number(sh.round_num))) || [])
      : index.allRows;
    const enemyRowsNear = roundPool.filter((r) => {
      if (r.steamid === cleanSid || r.alive === false) return false;
      if (Math.abs(r.tick - sh.tick) > spottedHalfWin) return false;
      const eSide = resolveAimSide(playerSideByRound, sh.round_num ?? r.round_num, r.steamid, null);
      if (attSide && eSide && attSide === eSide) return false;
      return getEyePosFromRowOrPos(r) != null;
    });
    if (!enemyRowsNear.length) continue;

    let anySpotted = false;
    for (const eRow of enemyRowsNear) {
      if (Array.isArray(eRow.spotted_by)) {
        if (eRow.spotted_by.includes(cleanSid)) {
          anySpotted = true;
          break;
        }
      } else if (eRow.spotted !== false) {
        const ang = computeAngularErrorDeg(attRow.yaw, attRow.pitch, attEye, getEyePosFromRowOrPos(eRow));
        if (ang != null && ang <= DUEL_EXPOSURE_FOV_DEG) {
          anySpotted = true;
          break;
        }
      }
    }

    const hit = matchedShotIndices.has(i);
    if (anySpotted || hit) {
      spottedShots += 1;
      if (hit) spottedHits += 1;
    }
  }

  const crosshairPlacementDeg = crosshairErrors.length >= MIN_CROSSHAIR_PLACEMENT_DUELS
    ? roundDec(crosshairErrors.reduce((a, b) => a + b, 0) / crosshairErrors.length, 1)
    : null;
  const hasChOffsetSample = crosshairOffsetYaws.length >= MIN_CROSSHAIR_PLACEMENT_DUELS;
  const crosshairOffsetYawDeg = hasChOffsetSample
    ? roundDec(crosshairOffsetYaws.reduce((a, b) => a + b, 0) / crosshairOffsetYaws.length, 2)
    : null;
  const crosshairOffsetPitchDeg = hasChOffsetSample
    ? roundDec(crosshairOffsetPitches.reduce((a, b) => a + b, 0) / crosshairOffsetPitches.length, 2)
    : null;
  const crosshairAbsYawDeg = hasChOffsetSample
    ? roundDec(crosshairOffsetYaws.reduce((a, b) => a + Math.abs(b), 0) / crosshairOffsetYaws.length, 2)
    : null;
  const crosshairAbsPitchDeg = hasChOffsetSample
    ? roundDec(crosshairOffsetPitches.reduce((a, b) => a + Math.abs(b), 0) / crosshairOffsetPitches.length, 2)
    : null;
  const crosshairAvgDistanceU = hasChOffsetSample && crosshairDistances.length > 0
    ? roundDec(crosshairDistances.reduce((a, b) => a + b, 0) / crosshairDistances.length, 1)
    : null;
  const medianTtd = computeMedianNum(validTtdMs);
  const timeToDamageMs = validTtdMs.length >= MIN_TTD_DUELS && medianTtd != null
    ? Math.max(0, Math.round(medianTtd))
    : null;
  const medianFirstShot = computeMedianNum(validFirstShotMs);
  const timeToFirstShotMs = timeToDamageMs != null && validFirstShotMs.length >= MIN_TTD_DUELS && medianFirstShot != null
    ? Math.max(0, Math.round(medianFirstShot))
    : null;
  let ttdConfidence = 'unavailable';
  if (timeToDamageMs != null && validTtdMs.length >= MIN_TTD_DUELS) {
    const spottedShare = ttdSourceBreakdown.spotted_by / validTtdMs.length;
    if (spottedShare >= 0.6) ttdConfidence = 'high';
    else if (validTtdMs.length >= 8) ttdConfidence = 'medium';
    else ttdConfidence = 'low';
  }
  const spottedAccuracyPct = spottedShots >= MIN_SPOTTED_SHOTS
    ? roundDec(Math.min(100, (spottedHits / spottedShots) * 100), 1)
    : null;

  return {
    crosshair_placement_deg: crosshairPlacementDeg,
    crosshair_offset_yaw_deg: crosshairOffsetYawDeg,
    crosshair_offset_pitch_deg: crosshairOffsetPitchDeg,
    crosshair_abs_yaw_deg: crosshairAbsYawDeg,
    crosshair_abs_pitch_deg: crosshairAbsPitchDeg,
    crosshair_avg_distance_u: crosshairAvgDistanceU,
    crosshair_offset_samples: hasChOffsetSample ? crosshairOffsetYaws.length : 0,
    time_to_damage_ms: timeToDamageMs,
    time_to_first_shot_ms: timeToFirstShotMs,
    ttd_confidence: ttdConfidence,
    spotted_accuracy_pct: spottedAccuracyPct,
    spotted_shots: spottedShots,
    spotted_hits: spottedHits,
    sample_duels: duels.length,
    sample_ttd_duels: validTtdMs.length,
    ttd_outliers_excluded: ttdOutliersExcluded,
    ttd_source_breakdown: ttdSourceBreakdown,
  };
}

function computePlayerAimRating({
  time_to_damage_ms = null,
  ttd_confidence = null,
  crosshair_placement_deg = null,
  counter_strafe_pct = null,
  spotted_accuracy_pct = null,
  headshot_pct = null,
} = {}) {
  const clampPct = (v) => Math.max(0, Math.min(100, v));
  const components = [];

  const ttd = ttd_confidence === 'unavailable' ? null : finiteOrNull(time_to_damage_ms);
  if (ttd != null) {
    const score = clampPct(((1100 - Math.max(200, Math.min(1100, ttd))) / 900) * 100);
    components.push({ weight: 0.25, score });
  }
  const ch = finiteOrNull(crosshair_placement_deg);
  if (ch != null) {
    const score = clampPct(((20 - Math.max(2, Math.min(20, ch))) / 18) * 100);
    components.push({ weight: 0.25, score });
  }
  const cs = finiteOrNull(counter_strafe_pct);
  if (cs != null) {
    const score = clampPct(((Math.max(30, Math.min(95, cs)) - 30) / 65) * 100);
    components.push({ weight: 0.20, score });
  }
  const sa = finiteOrNull(spotted_accuracy_pct);
  if (sa != null) {
    const score = clampPct(((Math.max(8, Math.min(55, sa)) - 8) / 47) * 100);
    components.push({ weight: 0.15, score });
  }
  const hs = finiteOrNull(headshot_pct);
  if (hs != null) {
    const score = clampPct(((Math.max(15, Math.min(65, hs)) - 15) / 50) * 100);
    components.push({ weight: 0.15, score });
  }

  // Zero-hallucination rule: require at least 3 of 5 submetrics (missing <= 2)
  if (components.length < 3) return null;
  const totalWeight = components.reduce((acc, c) => acc + c.weight, 0);
  if (totalWeight <= 0) return null;
  const weighted = components.reduce((acc, c) => acc + c.score * c.weight, 0) / totalWeight;
  return roundDec(clampPct(weighted), 1);
}

function computePlayerAimMechanics({
  steamid,
  shots = [],
  ballisticShots = null,
  damages = [],
  kills = [],
  rounds = [],
  playerTicks = [],
  smokes = [],
  blinds = [],
  tickLookup = null,
  tickIndex = null,
  tickRate = 64,
  damagesAvailable = true,
  headshotPct = null,
  playerSideByRound = null,
  hitgroupBreakdown = null,
} = {}) {
  const cs = computePlayerCounterStrafeMetrics({
    steamid,
    shots,
    ballisticShots,
    playerTicks,
    tickLookup,
    rounds,
  });
  const duelSpotted = computePlayerDuelAndSpottedMetrics({
    steamid,
    shots,
    ballisticShots,
    damages,
    kills,
    rounds,
    playerTicks,
    smokes,
    blinds,
    tickLookup,
    tickIndex,
    tickRate,
    damagesAvailable,
    playerSideByRound,
  });
  const firstSpray = computePlayerFirstShotAndSprayMetrics({
    steamid,
    shots,
    ballisticShots,
    damages,
    kills,
    rounds,
    tickLookup,
    playerTicks,
    tickRate,
    damagesAvailable,
    playerSideByRound,
  });
  const aimRating = computePlayerAimRating({
    time_to_damage_ms: duelSpotted.time_to_damage_ms,
    ttd_confidence: duelSpotted.ttd_confidence,
    crosshair_placement_deg: duelSpotted.crosshair_placement_deg,
    counter_strafe_pct: cs.counter_strafe_pct,
    spotted_accuracy_pct: duelSpotted.spotted_accuracy_pct,
    headshot_pct: headshotPct,
  });

  const nonNullCore = [
    cs.counter_strafe_pct,
    duelSpotted.crosshair_placement_deg,
    duelSpotted.time_to_damage_ms,
    duelSpotted.spotted_accuracy_pct,
    firstSpray.first_shot_accuracy_pct,
    firstSpray.spray_control_score,
  ].filter((v) => v != null).length;

  let status = 'limited';
  if (
    aimRating != null &&
    cs.counter_strafe_pct != null &&
    duelSpotted.crosshair_placement_deg != null &&
    duelSpotted.time_to_damage_ms != null
  ) {
    status = 'available';
  } else if (nonNullCore === 0 && aimRating == null) {
    status = 'unavailable';
  }

  let limitation = null;
  if (status !== 'available') {
    const missing = [];
    if (cs.counter_strafe_pct == null) missing.push('counter_strafe');
    if (duelSpotted.crosshair_placement_deg == null) missing.push('crosshair_placement');
    if (duelSpotted.time_to_damage_ms == null) missing.push('time_to_damage');
    if (duelSpotted.spotted_accuracy_pct == null) missing.push('spotted_accuracy');
    if (firstSpray.first_shot_accuracy_pct == null) missing.push('first_shot_accuracy');
    if (firstSpray.spray_control_score == null) missing.push('spray_control');
    limitation = cs.limitation || (missing.length
      ? `Insufficient duel/tick sample size for: ${missing.join(', ')}.`
      : 'Partial aim mechanics coverage.');
  }

  return {
    status,
    aim_rating: aimRating,
    time_to_damage_ms: duelSpotted.time_to_damage_ms,
    time_to_first_shot_ms: duelSpotted.time_to_first_shot_ms,
    ttd_confidence: duelSpotted.ttd_confidence,
    ttd_source_breakdown: duelSpotted.ttd_source_breakdown,
    crosshair_placement_deg: duelSpotted.crosshair_placement_deg,
    crosshair_offset_yaw_deg: duelSpotted.crosshair_offset_yaw_deg,
    crosshair_offset_pitch_deg: duelSpotted.crosshair_offset_pitch_deg,
    crosshair_abs_yaw_deg: duelSpotted.crosshair_abs_yaw_deg,
    crosshair_abs_pitch_deg: duelSpotted.crosshair_abs_pitch_deg,
    crosshair_avg_distance_u: duelSpotted.crosshair_avg_distance_u,
    crosshair_offset_samples: duelSpotted.crosshair_offset_samples,
    counter_strafe_pct: cs.counter_strafe_pct,
    counter_strafe_shots: cs.counter_strafe_shots,
    counter_strafe_good_shots: cs.counter_strafe_good_shots,
    spotted_accuracy_pct: duelSpotted.spotted_accuracy_pct,
    spotted_shots: duelSpotted.spotted_shots,
    spotted_hits: duelSpotted.spotted_hits,
    first_shot_accuracy_pct: firstSpray.first_shot_accuracy_pct,
    first_shot_attempts: firstSpray.first_shot_attempts,
    first_shot_hits: firstSpray.first_shot_hits,
    spray_control_score: firstSpray.spray_control_score,
    spray_bursts: firstSpray.spray_bursts,
    sample_duels: duelSpotted.sample_duels,
    sample_ttd_duels: duelSpotted.sample_ttd_duels,
    ...(hitgroupBreakdown ? { hitgroups: hitgroupBreakdown, hitgroup_breakdown: hitgroupBreakdown } : {}),
    limitation,
  };
}

const MATCH_RATING_WEIGHTS = Object.freeze({
  impact: 0.28,
  damage: 0.24,
  kast_survival: 0.20,
  kills: 0.18,
  support: 0.10,
});

function computeMatchMindRatingCore({
  roundsPlayed = null,
  kills = null,
  deaths = null,
  assists = null,
  adr = null,
  damageDealt = null,
  kastPct = null,
  openingKills = null,
  openingDeaths = null,
  tradeKills = null,
  utilityDamage = null,
  flashAssists = null,
  multiKills = null,
  clutchesWon = null,
  swingTotal = null,
  swingRounds = null,
  ownAvgEquip = null,
  oppAvgEquip = null,
  side = null,
  supportAvailable = true,
} = {}) {
  const nFin = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round2 = (v) => {
    const res = Math.round(v * 100) / 100;
    return Object.is(res, -0) ? 0 : res;
  };

  const R = nFin(roundsPlayed);
  if (R == null || R <= 0) {
    return {
      rating: null,
      components: { impact: null, damage: null, kast_survival: null, kills: null, support: null },
      availableCount: 0,
    };
  }

  const k = nFin(kills);
  const d = nFin(deaths);
  const ast = nFin(assists);
  const ok = nFin(openingKills);
  const od = nFin(openingDeaths);
  const tr = nFin(tradeKills);
  const fa = nFin(flashAssists);
  const ud = nFin(utilityDamage);
  const cw = nFin(clutchesWon);
  const swTot = nFin(swingTotal);
  const swRnd = nFin(swingRounds);

  // 1. Kills per Round (KR, weight 0.18)
  let killsComp = null;
  if (k != null) {
    const kVal = Math.max(0, k);
    if (ok != null || tr != null) {
      const effKills = kVal + 0.18 * Math.max(0, ok || 0) + 0.12 * Math.max(0, tr || 0);
      killsComp = round2(clamp((effKills / R) / 0.715, 0, 3.2));
    } else {
      killsComp = round2(clamp((kVal / R) / 0.68, 0, 3.2));
    }
  }

  // 2. Damage (D, weight 0.24)
  const rawAdr = nFin(adr) != null ? Math.max(0, nFin(adr)) : (nFin(damageDealt) != null ? Math.max(0, nFin(damageDealt)) / R : null);
  let damageComp = null;
  if (rawAdr != null) {
    const baseAdr = side === 'CT' ? 78.0 : side === 'T' ? 81.0 : 79.5;
    const ownEq = nFin(ownAvgEquip);
    const oppEq = nFin(oppAvgEquip);
    const econFactor = (ownEq != null && oppEq != null)
      ? clamp(1 + (oppEq - ownEq) / 40000, 0.94, 1.06)
      : 1.0;
    damageComp = round2(clamp((rawAdr / baseAdr) * econFactor, 0, 3.0));
  }

  // 3. Survival & KAST (K, weight 0.20)
  const kastVal = nFin(kastPct) != null ? clamp(nFin(kastPct), 0, 100) : null;
  const survRate = d != null ? clamp(1 - (Math.max(0, d) / R), 0, 1) : null;
  let kastSurvComp = null;
  if (kastVal != null && survRate != null) {
    kastSurvComp = round2(clamp(0.65 * (kastVal / 70.0) + 0.35 * (survRate / 0.32), 0, 2.5));
  } else if (kastVal != null) {
    kastSurvComp = round2(clamp(kastVal / 70.0, 0, 2.5));
  } else if (survRate != null) {
    kastSurvComp = round2(clamp(survRate / 0.32, 0, 2.5));
  }

  // 4. Support / Utility (S, weight 0.10) — null when support streams are absent so 4 core pillars renormalize
  let supportComp = null;
  if (supportAvailable !== false && (fa != null || ud != null || tr != null)) {
    const sTerms = [];
    if (fa != null) sTerms.push({ w: 0.30, v: clamp((Math.max(0, fa) / R) / 0.06, 0, 3.0) });
    if (ud != null) sTerms.push({ w: 0.35, v: clamp((Math.max(0, ud) / R) / 4.5, 0, 3.0) });
    if (tr != null) sTerms.push({ w: 0.20, v: clamp((Math.max(0, tr) / R) / 0.13, 0, 2.8) });
    if (ast != null) sTerms.push({ w: 0.15, v: clamp((Math.max(0, ast) / R) / 0.18, 0, 2.5) });
    const wSum = sTerms.reduce((acc, item) => acc + item.w, 0);
    if (wSum > 0) {
      supportComp = round2(sTerms.reduce((acc, item) => acc + item.w * item.v, 0) / wSum);
    }
  }

  // 5. Impact (I, weight 0.28)
  let impactComp = null;
  const hasMultiKillsObj = Boolean(
    multiKills && typeof multiKills === 'object' &&
    (nFin(multiKills.k2 ?? multiKills['2k']) != null || nFin(multiKills.k3 ?? multiKills['3k']) != null)
  );
  const swingAvg = (swTot != null && swRnd != null && swRnd > 0) ? (swTot / swRnd) : null;
  const swingTerm = swingAvg != null ? clamp(swingAvg / 18.0, -0.55, 0.75) : null;

  if (k != null) {
    const openingTerm = (ok != null && od != null)
      ? (1.1 * Math.max(0, ok) - 0.55 * Math.max(0, od)) / R
      : (ok != null ? ((0.8 * Math.max(0, ok)) / R) - 0.04 : null);

    if (hasMultiKillsObj) {
      const k2 = Math.max(0, nFin(multiKills.k2 ?? multiKills['2k']) || 0);
      const k3 = Math.max(0, nFin(multiKills.k3 ?? multiKills['3k']) || 0);
      const k4 = Math.max(0, nFin(multiKills.k4 ?? multiKills['4k']) || 0);
      const k5 = Math.max(0, nFin(multiKills.k5 ?? multiKills['5k']) || 0);
      const mkTerm = (1.0 * k2 + 1.9 * k3 + 2.9 * k4 + 4.0 * k5) / R;
      const clutchTerm = cw != null ? (2.6 * Math.max(0, cw)) / R : 0;
      impactComp = round2(clamp(0.68 + mkTerm + (openingTerm ?? 0) + clutchTerm + (swingTerm ?? 0), 0, 3.5));
    } else {
      const kTerm = (Math.max(0, k) / R) * 1.15;
      const aTerm = ast != null ? (Math.max(0, ast) / R) * 0.45 : 0.08;
      const clutchTerm = cw != null ? (2.2 * Math.max(0, cw)) / R : 0;
      impactComp = round2(clamp(0.14 + kTerm + aTerm + (openingTerm ?? 0) + clutchTerm + (swingTerm ?? 0), 0, 3.5));
    }
  } else if (swingTerm != null) {
    impactComp = round2(clamp(1.0 + swingTerm, 0, 3.5));
  }

  const components = {
    impact: impactComp,
    damage: damageComp,
    kast_survival: kastSurvComp,
    kills: killsComp,
    support: supportComp,
  };

  let weightedSum = 0;
  let weightTotal = 0;
  let availableCount = 0;
  for (const [key, w] of Object.entries(MATCH_RATING_WEIGHTS)) {
    const val = components[key];
    if (val != null && Number.isFinite(val)) {
      weightedSum += w * val;
      weightTotal += w;
      availableCount += 1;
    }
  }

  const rating = weightTotal > 0 ? round2(clamp(weightedSum / weightTotal, 0, 3.5)) : null;
  return { rating, components, availableCount };
}

function computeMatchMindRating({
  overall = {},
  ct = null,
  t = null,
  hasDeepStreams = true,
  hasSwing = true,
} = {}) {
  const nFin = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const round2 = (v) => {
    const res = Math.round(v * 100) / 100;
    return Object.is(res, -0) ? 0 : res;
  };
  const round1 = (v) => {
    const res = Math.round(v * 10) / 10;
    return Object.is(res, -0) ? 0 : res;
  };

  const overallCore = computeMatchMindRatingCore(overall);
  const ctCore = ct && nFin(ct.roundsPlayed) > 0
    ? computeMatchMindRatingCore({ ...ct, side: 'CT' })
    : { rating: null };
  const tCore = t && nFin(t.roundsPlayed) > 0
    ? computeMatchMindRatingCore({ ...t, side: 'T' })
    : { rating: null };

  const swTot = nFin(overall.swingTotal);
  const swRnd = nFin(overall.swingRounds);
  const winProbSwingTotal = (hasSwing && swTot != null && swRnd != null && swRnd > 0) ? round1(swTot) : null;
  const winProbSwingAvg = (hasSwing && swTot != null && swRnd != null && swRnd > 0) ? round2(swTot / swRnd) : null;

  const rPlayed = nFin(overall.roundsPlayed) || 0;
  let confidence = 'unavailable';
  const missingReasons = [];
  if (overallCore.rating == null || rPlayed <= 0) {
    confidence = 'unavailable';
    missingReasons.push('Insufficient match round stats to compute MatchMind Rating.');
  } else {
    const hasDmgKast = overallCore.components.damage != null && overallCore.components.kast_survival != null;
    if (rPlayed >= 8 && hasDeepStreams && hasSwing && overallCore.availableCount >= 4 && hasDmgKast) {
      confidence = 'high';
    } else if (rPlayed >= 4 && overallCore.availableCount >= 3) {
      confidence = 'medium';
    } else {
      confidence = 'low';
    }
    if (!hasSwing) missingReasons.push('Round-level Win-Probability Swing was unavailable.');
    if (overallCore.components.support == null) missingReasons.push('Support pillar omitted; remaining weights re-normalized.');
    if (rPlayed < 8) missingReasons.push(`Small match sample (${rPlayed} rounds).`);
  }

  const isOverallValid = overallCore.rating != null && rPlayed > 0;

  return {
    version: '1.0',
    overall: isOverallValid ? overallCore.rating : null,
    ct_rating: isOverallValid ? ctCore.rating : null,
    t_rating: isOverallValid ? tCore.rating : null,
    win_prob_swing_avg: winProbSwingAvg,
    win_prob_swing_total: winProbSwingTotal,
    components: isOverallValid ? overallCore.components : null,
    confidence,
    limitation: missingReasons.length ? missingReasons.join(' ') : null,
  };
}

function resolveLiveMatchBoundaries({ eventTables = {}, tickRate = 64 } = {}) {
  const isWarmupFlag = (row) => row?.is_warmup_period === true || row?.is_warmup_period === 1;
  const isRestartEnd = (row) => {
    const msg = String(row?.message || '').toLowerCase();
    const rRaw = row?.reason ?? row?.round_win_reason;
    const rStr = String(rRaw || '').toLowerCase();
    const rNum = Number(rRaw);
    return (
      msg.includes('warmup') ||
      msg.includes('game_commencing') ||
      msg.includes('match_start') ||
      msg.includes('restart') ||
      rStr.includes('game_commencing') ||
      rStr.includes('match_start') ||
      rStr.includes('warmup') ||
      rStr.includes('restart') ||
      rNum === 16
    );
  };

  const beginMatches = [
    ...(eventTables.begin_new_match || []),
    ...(eventTables.round_announce_match_start || []),
    ...(eventTables.warmup_end || []),
  ].sort((a, b) => num(a.tick) - num(b.tick));
  const rawRoundEndsAll = (eventTables.round_end || []).slice().sort((a, b) => num(a.tick) - num(b.tick));
  const rawOfficialEndsAll = [
    ...(eventTables.round_officially_ended || []),
    ...(eventTables.round_end_upload_stats || []),
  ].sort((a, b) => num(a.tick) - num(b.tick));
  const rawWinPanelsAll = (eventTables.cs_win_panel_round || []).slice().sort((a, b) => num(a.tick) - num(b.tick));
  const rawFreezeEndsAll = (eventTables.round_freeze_end || []).slice().sort((a, b) => num(a.tick) - num(b.tick));
  const rawRoundStartsAll = [
    ...(eventTables.round_start || []),
    ...(eventTables.round_prestart || []),
  ].sort((a, b) => num(a.tick) - num(b.tick));

  const allWinPanelMatch = (eventTables.cs_win_panel_match || [])
    .filter((e) => num(e?.tick) > 0);
  const nonWarmupWinPanelMatch = allWinPanelMatch.filter(
    (e) => !isWarmupFlag(e) && (e?.total_rounds_played == null || num(e.total_rounds_played) > 0 || num(e?.game_phase) === 5)
  );
  const validWinPanelMatchRows = nonWarmupWinPanelMatch.length ? nonWarmupWinPanelMatch : allWinPanelMatch;
  const maxMatchPanelTickGlobal = validWinPanelMatchRows
    .map((e) => num(e?.tick))
    .filter((t) => t > 0)
    .reduce((mx, t) => Math.max(mx, t), 0);

  // Deduplicate round_start + round_prestart pairs firing within <=32 ticks so R1 isn't mistaken for two starts
  const dedupNonWarmupStarts = [];
  for (const rs of rawRoundStartsAll) {
    if (isWarmupFlag(rs)) continue;
    const tk = num(rs.tick);
    const prev = dedupNonWarmupStarts[dedupNonWarmupStarts.length - 1];
    if (!prev || Math.abs(tk - num(prev.tick)) > 32) {
      dedupNonWarmupStarts.push(rs);
    } else if (prev.total_rounds_played == null && rs.total_rounds_played != null) {
      dedupNonWarmupStarts[dedupNonWarmupStarts.length - 1] = rs;
    }
  }

  const endReferenceTicks = (
    rawRoundEndsAll.length
      ? rawRoundEndsAll.filter((r) => !isRestartEnd(r))
      : rawOfficialEndsAll.length
        ? rawOfficialEndsAll
        : rawWinPanelsAll
  ).map((r) => num(r.tick));

  const nonWarmupDeathsTicks = (eventTables.player_death || [])
    .filter((r) => !isWarmupFlag(r))
    .map((r) => num(r.tick));
  const nonWarmupFreezeTicks = rawFreezeEndsAll
    .filter((r) => !isWarmupFlag(r))
    .map((r) => num(r.tick));

  // Detect any server reset back to round 1 (total_rounds_played === 0) after prior rounds OR R1 restarts
  const trpResetStarts = [];
  let maxTrpSeenInStarts = 0;
  let prevZeroStartTick = null;
  for (const rs of dedupNonWarmupStarts) {
    const tk = num(rs.tick);
    const trp = rs?.total_rounds_played != null ? num(rs.total_rounds_played) : null;
    if (trp == null) continue;
    if (trp >= 1) {
      maxTrpSeenInStarts = Math.max(maxTrpSeenInStarts, trp);
      prevZeroStartTick = null;
    } else if (trp === 0) {
      const hadActivityAfterPrevZero = prevZeroStartTick != null && (
        tk - prevZeroStartTick > Math.max(64, Math.round(tickRate * 2)) ||
        nonWarmupDeathsTicks.some((dt) => dt > prevZeroStartTick && dt < tk) ||
        nonWarmupFreezeTicks.some((ft) => ft > prevZeroStartTick && ft < tk) ||
        rawRoundEndsAll.some((re) => num(re.tick) > prevZeroStartTick && num(re.tick) < tk)
      );
      if (maxTrpSeenInStarts >= 1 || hadActivityAfterPrevZero) {
        trpResetStarts.push({ tick: tk, total_rounds_played: 0, event_name: 'trp_reset' });
      }
      prevZeroStartTick = tk;
    }
  }

  // Convert server restart round_end logs (reason 16 / Game_Commencing / Match_Start / Restart) into reset triggers
  const restartEndTriggers = rawRoundEndsAll
    .filter((r) => isRestartEnd(r))
    .map((r) => {
      const reTick = num(r.tick);
      const nextRs = rawRoundStartsAll.find((rs) => !isWarmupFlag(rs) && num(rs.tick) >= reTick);
      const nextTrp = nextRs?.total_rounds_played != null ? num(nextRs.total_rounds_played) : 0;
      const anchorTick = nextRs && nextTrp === 0 ? num(nextRs.tick) : reTick + 1;
      return {
        tick: anchorTick,
        raw_reset_tick: reTick,
        total_rounds_played: nextTrp,
        event_name: 'restart_round_end',
      };
    });

  // Sort ALL reset & match-start candidates chronologically by tick (prevents array-order bugs)
  const startTriggerRows = [...beginMatches, ...trpResetStarts, ...restartEndTriggers]
    .sort((a, b) => num(a.tick) - num(b.tick));

  const anchorToRoundOneStart = (candTick, rawResetTick = null) => {
    const searchWindow = Math.round(tickRate * 25);
    const minLower = rawResetTick != null ? rawResetTick + 1 : Math.max(0, candTick - searchWindow);
    const scoringEndBeforeCand = rawRoundEndsAll
      .filter((r) => num(r.tick) < candTick && (isRestartEnd(r) || num(r.tick) >= minLower))
      .reduce((mx, r) => Math.max(mx, num(r.tick) + 1), minLower);
    const matchingZeroStart = rawRoundStartsAll.find((rs) => {
      if (isWarmupFlag(rs)) return false;
      const st = num(rs.tick);
      const trp = rs?.total_rounds_played != null ? num(rs.total_rounds_played) : 0;
      return st >= scoringEndBeforeCand && st <= candTick && trp === 0;
    });
    if (matchingZeroStart) {
      return num(matchingZeroStart.tick);
    }
    const immediateAfter = rawRoundStartsAll.find((rs) => {
      if (isWarmupFlag(rs)) return false;
      const st = num(rs.tick);
      const trp = rs?.total_rounds_played != null ? num(rs.total_rounds_played) : 0;
      return st > candTick && st <= candTick + Math.round(tickRate * 5) && trp === 0;
    });
    if (immediateAfter && (candTick - (rawResetTick ?? candTick) <= 0)) {
      return num(immediateAfter.tick);
    }
    return candTick;
  };

  let liveStartTick = 0;
  if (startTriggerRows.length) {
    const matchEndCap = maxMatchPanelTickGlobal > 0 ? maxMatchPanelTickGlobal : Infinity;
    const candidates = startTriggerRows
      .map((bm) => {
        const t = num(bm.tick);
        const roundsAfter = endReferenceTicks.filter((et) => et > t && et <= matchEndCap + Math.round(tickRate * 4)).length;
        const trp = bm.total_rounds_played != null ? num(bm.total_rounds_played) : 0;
        const nextRs = dedupNonWarmupStarts.find((rs) => num(rs.tick) > t);
        const nextRsTrp = nextRs?.total_rounds_played != null ? num(nextRs.total_rounds_played) : null;
        return {
          t,
          rawResetTick: bm.raw_reset_tick != null ? num(bm.raw_reset_tick) : null,
          roundsAfter,
          trp,
          nextRsTrp,
          name: bm.event_name,
        };
      })
      .filter((c) => {
        if (c.t >= matchEndCap) return false;
        if (c.roundsAfter <= 0 || c.trp !== 0) return false;
        // Reject halftime triggers masquerading with missing trp when subsequent round_start already has trp >= 2
        if (c.nextRsTrp != null && c.nextRsTrp >= 2) {
          const prevNonRestartStarts = dedupNonWarmupStarts.filter((rs) => num(rs.tick) < c.t);
          if (prevNonRestartStarts.length >= 2) return false;
        }
        return true;
      });

    // Always prefer the CHRONOLOGICALLY LAST valid reset trigger (so any pre-match warmup/practice segment before the final reset is excluded).
    // Only skip a trailing 1-round anomaly when an earlier valid reset has >= 2 rounds.
    const multiRoundCandidates = candidates.filter((c) => c.roundsAfter >= 2);
    const chosen = (multiRoundCandidates.length ? multiRoundCandidates : candidates).pop();
    if (chosen) {
      liveStartTick = anchorToRoundOneStart(chosen.t, chosen.rawResetTick);
    }
  }

  const matchEndTickCap = maxMatchPanelTickGlobal > liveStartTick
    ? maxMatchPanelTickGlobal + Math.round(tickRate * 2)
    : 0;

  return {
    liveStartTick,
    maxMatchPanelTickGlobal,
    matchEndTickCap,
    isRestartEnd,
    beginMatches,
    rawRoundEndsAll,
    rawOfficialEndsAll,
    rawWinPanelsAll,
    rawFreezeEndsAll,
    rawRoundStartsAll,
  };
}

function inferMapNameFromWorldCoords({ bombEvents = [], spawnEvents = [], deathEvents = [] } = {}) {
  const toPos = (ev) => {
    if (!ev || typeof ev !== 'object') return null;
    const x = ev.user_X ?? ev.X ?? ev.x;
    const y = ev.user_Y ?? ev.Y ?? ev.y;
    const z = ev.user_Z ?? ev.Z ?? ev.z ?? 0;
    if (x == null || y == null || x === '' || y === '') return null;
    const nx = Number(x);
    const ny = Number(y);
    const nz = Number(z);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
    return { x: nx, y: ny, z: Number.isFinite(nz) ? nz : 0 };
  };
  const plants = bombEvents.map(toPos).filter(Boolean).slice(0, 24);
  const spawns = spawnEvents.map(toPos).filter(Boolean).slice(0, 120);
  const deaths = deathEvents.map(toPos).filter(Boolean).slice(0, 150);
  if (!plants.length && spawns.length < 10 && deaths.length < 10) return null;

  const exactCallout = (mapKey, pt) => {
    const res = resolveCalloutFromEventDetailed(mapKey, pt);
    return res.callout_precision === 'exact' ? res.area_callout : null;
  };
  const scores = [];
  for (const mapKey of Object.keys(MAP_CALLOUT_ZONES)) {
    let sc = 0;
    for (const p of plants) {
      const c = exactCallout(mapKey, p);
      if (c === 'A Site' || c === 'B Site') sc += 20;
      else if (c) sc += 3;
    }
    for (const s of spawns) {
      const c = exactCallout(mapKey, s);
      if (c === 'CT Spawn' || c === 'T Spawn') sc += 5;
      else if (c) sc += 1;
    }
    for (const d of deaths) {
      if (exactCallout(mapKey, d)) sc += 2;
    }
    scores.push([mapKey, sc]);
  }
  scores.sort((a, b) => b[1] - a[1]);
  const [bestMap, bestScore] = scores[0] || [null, 0];
  const secondScore = scores[1]?.[1] || 0;
  if (bestMap && bestScore >= 100 && (secondScore <= 0 || bestScore >= secondScore * 1.5)) {
    return bestMap;
  }
  return null;
}

function isEnvironmentalWeapon(weapon) {
  const w = String(weapon || '').toLowerCase();
  return !w ? false : /^(planted_c4|c4|world|worldspawn|trigger_hurt|env_|fall|suicide)$/i.test(w);
}

function resolveCombatEndTickCap({ finalRoundEndTick = 0, matchEndTickCap = 0, winPanelMatchRows = [] } = {}) {
  const fEnd = num(finalRoundEndTick);
  const mCap = num(matchEndTickCap);
  const finalPanelAfterLastEnd = fEnd > 0
    ? (Array.isArray(winPanelMatchRows) ? winPanelMatchRows : [])
        .map((e) => num(e?.tick))
        .filter((t) => t >= fEnd && (mCap <= 0 || t <= mCap))
        .sort((a, b) => a - b)[0] || 0
    : 0;
  return finalPanelAfterLastEnd > 0 ? finalPanelAfterLastEnd : mCap;
}

function reconcileScoreboardKills({
  totalKills = 0,
  totalDeaths = 0,
  cappedEventDmg = 0,
  tkAndSuicideCount = 0,
  sb = null,
  sbSignedKills = null,
  sbBase = null,
  hasKnifeRound = false,
  liveStartTick = 0,
} = {}) {
  const missingBaselineWithKnife = Boolean(hasKnifeRound && !sbBase);
  const expectedNetKillsMin = Math.max(0, num(totalKills) - num(tkAndSuicideCount));
  const lostStatsOnReconnect = Boolean(
    sb &&
    (expectedNetKillsMin > num(sbSignedKills) + 1 ||
      num(totalDeaths) > num(sb.deaths) + 1 ||
      (num(cappedEventDmg) > 250 && num(sb.dmg) < Math.floor(num(cappedEventDmg) * 0.55)))
  );
  const inflatedWithoutBaseline = Boolean(
    sb &&
    (missingBaselineWithKnife || (!sbBase && num(liveStartTick) > 0)) &&
    (num(sbSignedKills) > num(totalKills) + 1 || num(sb.deaths) > num(totalDeaths) + 1)
  );
  // Prefer CS2's exact net Tab scoreboard when aligned with live events; only restore TK/suicide penalties when Tab kills actually dropped below live enemy kills
  const sbValid = Boolean(
    sb &&
    !lostStatsOnReconnect &&
    !inflatedWithoutBaseline &&
    (num(sb.kills) > 0 || num(sb.deaths) > 0 || num(sb.dmg) > 0 || num(totalKills) === 0)
  );
  const penalizedGap = sbValid && sbSignedKills != null ? num(totalKills) - num(sbSignedKills) : 0;
  const tkCompensation = (penalizedGap > 0 && penalizedGap <= num(tkAndSuicideCount)) ? penalizedGap : 0;
  const finalKills = sbValid ? Math.max(0, num(sbSignedKills) + tkCompensation) : num(totalKills);
  const finalDeaths = sbValid ? num(sb.deaths) : num(totalDeaths);
  return {
    sbValid,
    lostStatsOnReconnect,
    inflatedWithoutBaseline,
    tkCompensation,
    finalKills,
    finalDeaths,
  };
}

function computeDemoDossierAndRaw(demPath, { includeReplaySnapshots = true, adaptiveReplayHz = true } = {}) {
  const started = Date.now();
  const warnings = [];
  const resolvedDem = path.resolve(demPath);
  emitProgress('decoding', 8, 'باز کردن فایل دمو و خواندن هدر CS2...');

  const header = normalizeDemHeader(demoparser2.parseHeader(resolvedDem));
  let playerInfos = [];
  try {
    playerInfos = demoparser2.parsePlayerInfo(resolvedDem) || [];
  } catch (err) {
    warnings.push(`parsePlayerInfo unavailable: ${err?.message || err}`);
  }

  emitProgress('decoding', 18, 'در حال فهرست‌برداری رویدادهای داخل فایل دمو...');
  let availableEvents = [];
  try {
    availableEvents = demoparser2.listGameEvents(resolvedDem) || [];
  } catch (err) {
    warnings.push(`listGameEvents unavailable: ${err?.message || err}`);
  }

  const coreEventsWanted = [
    'begin_new_match',
    'round_announce_match_start',
    'warmup_end',
    'round_prestart',
    'round_poststart',
    'round_start',
    'round_freeze_end',
    'round_end',
    'round_end_upload_stats',
    'round_officially_ended',
    'cs_win_panel_round',
    'round_mvp',
    'announce_phase_end',
    'cs_win_panel_match',
    'player_death',
    'player_hurt',
    'player_blind',
    'weapon_fire',
    'player_team',
    'player_spawn',
    'bomb_planted',
    'bomb_defused',
    'bomb_exploded',
    'hegrenade_detonate',
    'flashbang_detonate',
    'smokegrenade_detonate',
    'smokegrenade_expired',
    'decoy_detonate',
    'grenade_thrown',
    'inferno_startburn',
    'inferno_expire',
    'item_purchase',
    'player_ping',
    'chat_message',
  ];

  // Client-recorded POV demos (e.g. club 5v5 practice servers) often omit core lifecycle events from listGameEvents()
  // even though parseEvents() decodes all of them accurately.
  const ALWAYS_PARSE_EVENTS = new Set([
    'begin_new_match',
    'round_announce_match_start',
    'warmup_end',
    'round_prestart',
    'round_poststart',
    'round_start',
    'round_freeze_end',
    'round_end',
    'round_end_upload_stats',
    'round_officially_ended',
    'cs_win_panel_round',
    'cs_win_panel_match',
    'round_mvp',
    'player_death',
    'player_hurt',
    'player_blind',
    'weapon_fire',
    'bomb_planted',
    'bomb_defused',
    'bomb_exploded',
    'item_purchase',
  ]);
  const availableSet = new Set(availableEvents);
  const eventsToParse = availableEvents.length
    ? coreEventsWanted.filter((name) => availableSet.has(name) || ALWAYS_PARSE_EVENTS.has(name))
    : coreEventsWanted;

  emitProgress('decoding', 32, 'در حال دیکدینگ کامل کیل‌ها، دمیج‌ها، یوتیلیتی و راندها...');
  let parsedEventsRaw = [];
  const parsePropAttempts = [
    [['team_num', 'name', 'steamid', 'is_alive', 'X', 'Y', 'Z'], ['total_rounds_played', 'is_warmup_period', 'game_phase', 'round_win_status', 'round_win_reason']],
    [['team_num', 'name', 'steamid', 'is_alive'], ['total_rounds_played', 'is_warmup_period', 'game_phase', 'round_win_status', 'round_win_reason']],
    [['team_num', 'name', 'steamid'], ['total_rounds_played', 'is_warmup_period', 'round_win_status', 'round_win_reason']],
    [['team_num', 'name', 'steamid'], ['total_rounds_played', 'is_warmup_period']],
    [['team_num', 'name', 'steamid'], ['total_rounds_played']],
    [['team_num', 'name'], []],
  ];
  let parsePropErr = null;
  for (let i = 0; i < parsePropAttempts.length; i++) {
    const [pExtra, oExtra] = parsePropAttempts[i];
    try {
      parsedEventsRaw = demoparser2.parseEvents(resolvedDem, eventsToParse, pExtra, oExtra) || [];
      parsePropErr = null;
      break;
    } catch (err) {
      parsePropErr = err;
    }
  }
  if (parsePropErr) {
    throw parsePropErr;
  }

  emitProgress('decoding', 64, 'در حال استخراج مسیر حرکت نیدها و اسموک‌ها...');
  let grenadePoints = [];
  try {
    grenadePoints = demoparser2.parseGrenades(resolvedDem, [], false) || [];
  } catch (err) {
    warnings.push(`parseGrenades unavailable: ${err?.message || err}`);
  }

  emitProgress('decoding', 78, 'در حال دسته‌بندی رویدادها و بازسازی جدول راندها...');
  const eventTables = {};
  const eventCounts = {};
  for (const ev of parsedEventsRaw) {
    const name = ev?.event_name;
    if (!name) continue;
    if (!eventTables[name]) eventTables[name] = [];
    eventTables[name].push(ev);
  }
  for (const [k, rows] of Object.entries(eventTables)) {
    eventCounts[k] = rows.length;
  }

  // Client-recorded POV demos leave header.map_name empty; infer deterministically from world coordinates.
  if (!String(header.map_name || '').trim()) {
    const inferredMap = inferMapNameFromWorldCoords({
      bombEvents: eventTables.bomb_planted || [],
      spawnEvents: eventTables.player_spawn || [],
      deathEvents: eventTables.player_death || [],
    });
    if (inferredMap) {
      header.map_name = inferredMap;
    }
  }

  // Client-recorded POV demos can omit one player's userinfo stringtable entry (steamid='0'/null, name=null)
  // while parsePlayerInfo() still lists all 10 players. Detect that unique orphan player cleanly.
  const seenEventSids = new Set();
  for (const ev of parsedEventsRaw) {
    for (const rawSid of [ev?.steamid, ev?.user_steamid, ev?.attacker_steamid, ev?.victim_steamid, ev?.assister_steamid]) {
      const s = sidStr(rawSid);
      if (s) seenEventSids.add(s);
    }
  }
  const isBotOrHltvInfo = (pi) => {
    if (!pi || typeof pi !== 'object') return false;
    if (pi.is_bot === true || pi.is_fake_player === true || pi.fakeplayer === true || pi.is_hltv === true) return true;
    const rawSid = String(pi.steamid ?? pi.steam_id ?? '').trim();
    const rawName = String(pi.name ?? pi.player_name ?? '').trim();
    if (/^bot$/i.test(rawSid)) return true;
    if (/^gotv$/i.test(rawName) && pi.team_number == null && pi.team_num == null) return true;
    return false;
  };
  const excludedBotOrHltvSids = new Set();
  for (const pi of playerInfos) {
    if (!isBotOrHltvInfo(pi)) continue;
    const bs = sidStr(pi?.steamid ?? pi?.steam_id);
    if (bs) excludedBotOrHltvSids.add(bs);
  }
  const missingInfoPlayers = playerInfos.filter((pi) => {
    if (isBotOrHltvInfo(pi)) return false;
    const s = sidStr(pi?.steamid ?? pi?.steam_id);
    return s && !seenEventSids.has(s);
  });
  const orphanPlayerInfo = missingInfoPlayers.length === 1
    ? {
        steamid: sidStr(missingInfoPlayers[0].steamid ?? missingInfoPlayers[0].steam_id),
        name: String(missingInfoPlayers[0].name ?? missingInfoPlayers[0].player_name ?? '').trim() || null,
        team_number: missingInfoPlayers[0].team_number ?? missingInfoPlayers[0].team_num ?? null,
      }
    : null;
  if (orphanPlayerInfo) {
    for (const ev of parsedEventsRaw) {
      const en = ev?.event_name;
      if (en === 'player_death') {
        if (!sidStr(ev.user_steamid ?? ev.victim_steamid) && !ev.user_name && !ev.victim_name) {
          ev.user_steamid = orphanPlayerInfo.steamid;
          ev.user_name = orphanPlayerInfo.name;
        }
        if (!sidStr(ev.attacker_steamid) && !ev.attacker_name && !isEnvironmentalWeapon(ev.weapon)) {
          ev.attacker_steamid = orphanPlayerInfo.steamid;
          ev.attacker_name = orphanPlayerInfo.name;
        }
        if (ev.assistedflash != null && !sidStr(ev.assister_steamid) && !ev.assister_name && ev.assister_steamid === '0') {
          ev.assister_steamid = orphanPlayerInfo.steamid;
          ev.assister_name = orphanPlayerInfo.name;
        }
      } else if (en === 'player_hurt' || en === 'player_blind') {
        if (!sidStr(ev.user_steamid ?? ev.victim_steamid) && !ev.user_name && !ev.victim_name) {
          ev.user_steamid = orphanPlayerInfo.steamid;
          ev.user_name = orphanPlayerInfo.name;
        }
        if (!sidStr(ev.attacker_steamid) && !ev.attacker_name && !isEnvironmentalWeapon(ev.weapon)) {
          ev.attacker_steamid = orphanPlayerInfo.steamid;
          ev.attacker_name = orphanPlayerInfo.name;
        }
      } else if (
        en === 'weapon_fire' ||
        en === 'item_purchase' ||
        en === 'grenade_thrown' ||
        en === 'smokegrenade_detonate' ||
        en === 'flashbang_detonate' ||
        en === 'hegrenade_detonate' ||
        en === 'decoy_detonate' ||
        en === 'inferno_startburn' ||
        en === 'bomb_planted' ||
        en === 'bomb_defused' ||
        en === 'round_mvp' ||
        en === 'player_spawn' ||
        en === 'player_team'
      ) {
        if (!sidStr(ev.user_steamid ?? ev.steamid) && !ev.user_name && !ev.name) {
          ev.user_steamid = orphanPlayerInfo.steamid;
          ev.user_name = orphanPlayerInfo.name;
        }
      }
    }
  }

  const isRowWarmup = (row) => row?.is_warmup_period === true || row?.is_warmup_period === 1;

  // Estimate tickRate early so reset clustering & match boundaries adapt to 64/128 tickrate
  let estTickRateInit = 64;
  if (num(header.playback_ticks) > 0 && num(header.playback_time) > 10) {
    const est = Math.round(num(header.playback_ticks) / num(header.playback_time));
    if (est >= 60 && est <= 68) estTickRateInit = 64;
    else if (est >= 120 && est <= 132) estTickRateInit = 128;
  }

  const boundaryState = resolveLiveMatchBoundaries({ eventTables, tickRate: estTickRateInit });
  const {
    liveStartTick,
    maxMatchPanelTickGlobal,
    matchEndTickCap,
    isRestartEnd: isNonScoringRestartEnd,
    rawRoundEndsAll,
    rawOfficialEndsAll,
    rawWinPanelsAll,
    rawFreezeEndsAll,
    rawRoundStartsAll,
  } = boundaryState;

  const isWithinMatchBounds = (row) => {
    const tk = num(row?.tick);
    if (liveStartTick > 0 && tk < liveStartTick) return false;
    if (matchEndTickCap > 0 && tk > matchEndTickCap) return false;
    return true;
  };

  const isLiveTick = (row) => {
    if (isRowWarmup(row)) return false;
    return isWithinMatchBounds(row);
  };

  let roundStarts = rawRoundStartsAll.filter((r) => isLiveTick(r));
  if (!roundStarts.length && rawRoundStartsAll.length) {
    roundStarts = rawRoundStartsAll.filter((r) => isWithinMatchBounds(r) && (!isRowWarmup(r) || num(r.total_rounds_played) > 0));
  }
  // Deduplicate round_start + round_prestart firing within 32 ticks of each other
  const dedupRoundStarts = [];
  for (const rs of roundStarts) {
    const prev = dedupRoundStarts[dedupRoundStarts.length - 1];
    if (!prev || Math.abs(num(rs.tick) - num(prev.tick)) > 32) {
      dedupRoundStarts.push(rs);
    }
  }
  roundStarts = dedupRoundStarts;

  const freezeEnds = rawFreezeEndsAll
    .filter((r) => isLiveTick(r))
    .sort((a, b) => num(a.tick) - num(b.tick));
  let roundEnds = rawRoundEndsAll.filter((r) => isLiveTick(r) && !isNonScoringRestartEnd(r));
  if (!roundEnds.length && rawRoundEndsAll.length) {
    const nonWarmupByMsg = rawRoundEndsAll.filter((r) => {
      if (!isWithinMatchBounds(r)) return false;
      if (isNonScoringRestartEnd(r)) return false;
      return num(r.total_rounds_played) > 0 || !isRowWarmup(r) || rawRoundEndsAll.length >= 2;
    });
    if (nonWarmupByMsg.length) {
      roundEnds = nonWarmupByMsg;
    }
  }
  let officialEnds = rawOfficialEndsAll.filter(isLiveTick);
  if (!officialEnds.length && rawOfficialEndsAll.length) {
    officialEnds = rawOfficialEndsAll.filter((r) => isWithinMatchBounds(r) && (!isRowWarmup(r) || num(r.total_rounds_played) > 0));
  }
  const winPanels = rawWinPanelsAll.filter((r) => isWithinMatchBounds(r) && (!isRowWarmup(r) || num(r.total_rounds_played) > 0));

  const inferWinnerSide = (ev, startTick = 0, endTick = 0) => {
    if (ev) {
      let ws = sideFromTeamNum(ev.winner ?? ev.winner_team ?? ev.team ?? ev.winning_team ?? ev.round_win_status);
      if (!ws && ev.message) {
        const msg = String(ev.message);
        if (/CTs_Win|CT_Win|Bomb_Defused|Target_Saved|Hostages_Rescued|Terrorists_Surrender/i.test(msg)) ws = 'CT';
        else if (/Terrorists_Win|T_Win|Target_Bombed|Hostages_Not_Rescued|CTs_Surrender/i.test(msg)) ws = 'T';
      }
      const rVal = ev.reason ?? ev.round_win_reason;
      if (!ws && rVal != null) {
        if (typeof rVal === 'string' && rVal.trim() && !/^\d+$/.test(rVal.trim())) {
          const rs = rVal.trim().toLowerCase();
          if (/(t_killed|cts?_win|bomb_defused|time_ran_out|target_saved|hostages_rescued|terrorists_surrender)/.test(rs)) ws = 'CT';
          else if (/(ct_killed|terrorists?_win|t_win|bomb_exploded|target_bombed|hostages_not_rescued|cts_surrender)/.test(rs)) ws = 'T';
        } else {
          // Official CS2 CSRoundEndReason enum (1-indexed):
          // 1=TargetBombed(T), 7=BombDefused(CT), 8=CTWin(CT), 9=TerroristWin(T),
          // 10=RoundDraw(null), 11=HostagesNotRescued(T), 12=TargetSaved(CT),
          // 13=HostagesRescued(CT), 17=TerroristsSurrender(CT), 18=CTsSurrender(T)
          const rNum = Number(rVal);
          if ([7, 8, 12, 13, 17].includes(rNum)) ws = 'CT';
          else if ([1, 9, 11, 18].includes(rNum)) ws = 'T';
        }
      }
      if (ws) return ws;
    }
    if (endTick > 0) {
      const panel = winPanels.find((p) => Math.abs(num(p.tick) - endTick) <= 128);
      if (panel) {
        const pws = sideFromTeamNum(panel.winner ?? panel.winning_team ?? panel.team ?? panel.round_win_status);
        if (pws) return pws;
      }
      const defused = (eventTables.bomb_defused || []).some((b) => num(b.tick) >= startTick && num(b.tick) <= endTick + 64);
      if (defused) return 'CT';
      const exploded = (eventTables.bomb_exploded || []).some((b) => num(b.tick) >= startTick && num(b.tick) <= endTick + 64);
      if (exploded) return 'T';
    }
    return null;
  };

  // Helper: estimate tickRate early for clustering/dedup windows
  let estTickRate = 64;
  if (num(header.playback_ticks) > 0 && num(header.playback_time) > 10) {
    const est = Math.round(num(header.playback_ticks) / num(header.playback_time));
    if (est >= 60 && est <= 68) estTickRate = 64;
    else if (est >= 120 && est <= 132) estTickRate = 128;
  }

  // Helper: pair a round's endTick with its true start_tick and freeze_end_tick,
  // never letting a next round's round_start or round_prestart coinciding with endTick collapse the round.
  const pairRoundStartAndFreeze = (idx, endTick, prevBoundaryTick, allowInclusivePrevBoundary = false) => {
    const minStartTick = idx === 0
      ? Math.max(0, liveStartTick > 0 ? liveStartTick - 16 : 0)
      : (allowInclusivePrevBoundary ? prevBoundaryTick : prevBoundaryTick + 1);
    const maxStartTick = endTick - 4;

    const fe = freezeEnds.find((r) => {
      const ft = num(r.tick);
      return ft >= minStartTick && ft < endTick;
    });

    const candidateStarts = roundStarts.filter((r) => {
      const rt = num(r.tick);
      return rt >= minStartTick && rt <= maxStartTick;
    });

    let startTick = null;
    if (fe) {
      const feTick = num(fe.tick);
      // Prefer the closest round_start/round_prestart right before this round's freeze_end
      const beforeFe = candidateStarts.filter((r) => num(r.tick) <= feTick);
      if (beforeFe.length) {
        startTick = num(beforeFe[beforeFe.length - 1].tick);
      } else {
        startTick = Math.min(feTick, Math.max(liveStartTick, idx === 0 ? 0 : prevBoundaryTick));
      }
    } else if (candidateStarts.length) {
      // Without freeze_end, pick the earliest valid start in range so a trailing round_start cannot swallow the round
      startTick = num(candidateStarts[0].tick);
    } else {
      const fallback = idx === 0 ? liveStartTick : prevBoundaryTick + 1;
      startTick = endTick > fallback ? Math.max(0, fallback) : Math.max(0, Math.min(fallback, endTick));
    }

    const freezeEndTick = fe && num(fe.tick) >= startTick && num(fe.tick) < endTick
      ? num(fe.tick)
      : startTick;

    return { startTick, freezeEndTick };
  };

  // Deduplicate double-fired round_end events within 2 seconds (keeping the richest metadata)
  const dedupRoundEnds = [];
  const endDedupGap = Math.round(estTickRate * 2);
  for (const ev of roundEnds) {
    const prev = dedupRoundEnds[dedupRoundEnds.length - 1];
    if (!prev || Math.abs(num(ev.tick) - num(prev.tick)) > endDedupGap) {
      dedupRoundEnds.push({ ...ev });
    } else {
      const hasRichWinner = (x) => sideFromTeamNum(x.winner ?? x.winner_team ?? x.team ?? x.winning_team ?? x.round_win_status) != null;
      if (!hasRichWinner(prev) && hasRichWinner(ev)) {
        dedupRoundEnds[dedupRoundEnds.length - 1] = { ...ev };
      } else {
        if (!prev.message && ev.message) prev.message = ev.message;
        if (prev.reason == null && ev.reason != null) prev.reason = ev.reason;
        if (prev.round_win_reason == null && ev.round_win_reason != null) prev.round_win_reason = ev.round_win_reason;
      }
    }
  }
  roundEnds = dedupRoundEnds;

  // Build authoritative round boundaries cleanly
  const rounds = [];
  if (roundEnds.length) {
    for (let i = 0; i < roundEnds.length; i++) {
      const endEv = roundEnds[i];
      const endTick = num(endEv.tick);
      const prevEndTick = i > 0 ? num(roundEnds[i - 1].tick) : liveStartTick - 1;
      const { startTick, freezeEndTick } = pairRoundStartAndFreeze(i, endTick, prevEndTick, false);
      const oe = officialEnds.find((r) => num(r.tick) >= endTick && (i + 1 >= roundEnds.length || num(r.tick) < num(roundEnds[i + 1].tick)));
      const lastPanelTick = i + 1 >= roundEnds.length
        ? (eventTables.cs_win_panel_match || [])
            .map((r) => num(r?.tick))
            .filter((t) => t >= endTick)
            .reduce((mx, t) => Math.max(mx, t), 0)
        : 0;
      const officialEndTick = oe ? Math.max(endTick, num(oe.tick)) : (lastPanelTick >= endTick ? lastPanelTick : endTick);
      const winnerSide = inferWinnerSide(endEv, startTick, endTick);
      rounds.push({
        round_num: i + 1,
        start_tick: startTick,
        freeze_end_tick: freezeEndTick,
        end_tick: endTick,
        official_end_tick: officialEndTick,
        winner: endEv.winner ?? endEv.round_win_status ?? null,
        winner_side: winnerSide,
        reason: endEv.reason ?? endEv.round_win_reason ?? null,
        reason_name: endEv.message ?? null,
        is_knife_round: false,
      });
    }
  } else if (winPanels.length || officialEnds.length) {
    // Cluster officialEnds and winPanels into one end event per round.
    // CS2 round_restart_delay is 5-7s (320-448 ticks @64Hz), so merge events within 9s unless a round_freeze_end occurred between them.
    const mergedEndRaw = [...winPanels.map((e) => ({ ...e, _isWinPanel: true })), ...officialEnds.map((e) => ({ ...e, _isOfficial: true }))]
      .sort((a, b) => num(a.tick) - num(b.tick));
    const endClusterGap = Math.round(estTickRate * 9);
    const endCandidates = [];
    for (const ev of mergedEndRaw) {
      const prev = endCandidates[endCandidates.length - 1];
      const prevTick = prev ? num(prev._officialTick || prev.tick) : -Infinity;
      const hasFreezeBetween = prev && freezeEnds.some((fe) => num(fe.tick) > prevTick && num(fe.tick) < num(ev.tick));
      if (!prev || hasFreezeBetween || Math.abs(num(ev.tick) - num(prev.tick)) > endClusterGap) {
        endCandidates.push({
          ...ev,
          _endTick: num(ev.tick),
          _officialTick: ev._isOfficial ? num(ev.tick) : num(ev.tick),
        });
      } else {
        if (ev._isWinPanel && !prev._isWinPanel) {
          prev._endTick = num(ev.tick);
          prev._isWinPanel = true;
        }
        if (num(ev.tick) > num(prev._officialTick)) prev._officialTick = num(ev.tick);
        if (!prev.round_win_status && ev.round_win_status) prev.round_win_status = ev.round_win_status;
        if (!prev.round_win_reason && ev.round_win_reason) prev.round_win_reason = ev.round_win_reason;
        if (!prev.winner && ev.winner) prev.winner = ev.winner;
        if (!prev.message && ev.message) prev.message = ev.message;
        if (prev.reason == null && ev.reason != null) prev.reason = ev.reason;
      }
    }
    for (let i = 0; i < endCandidates.length; i++) {
      const endEv = endCandidates[i];
      const endTick = num(endEv._endTick ?? endEv.tick);
      const offTick = Math.max(endTick, num(endEv._officialTick || endTick));
      // Allow round_start at prevOfficialTick because CS2 fires round_officially_ended on the same tick as the next round_start/round_prestart
      const prevBoundaryTick = i > 0 ? num(endCandidates[i - 1]._officialTick || endCandidates[i - 1].tick) : liveStartTick - 1;
      const { startTick, freezeEndTick } = pairRoundStartAndFreeze(i, endTick, prevBoundaryTick, true);
      const winnerSide = inferWinnerSide(endEv, startTick, offTick);
      rounds.push({
        round_num: i + 1,
        start_tick: startTick,
        freeze_end_tick: freezeEndTick,
        end_tick: endTick,
        official_end_tick: offTick,
        winner: endEv.winner ?? endEv.round_win_status ?? null,
        winner_side: winnerSide,
        reason: endEv.reason ?? endEv.round_win_reason ?? null,
        reason_name: endEv.message ?? null,
        is_knife_round: false,
      });
    }
  } else if (roundStarts.length || freezeEnds.length) {
    const starts = roundStarts.length ? roundStarts : freezeEnds;
    const allEvMaxTick = Math.max(
      ...parsedEventsRaw.map((e) => num(e?.tick)),
      num(starts[starts.length - 1]?.tick)
    );
    for (let i = 0; i < starts.length; i++) {
      const startTick = num(starts[i].tick);
      const nextStartTick = i + 1 < starts.length ? num(starts[i + 1].tick) - 1 : Math.max(startTick, allEvMaxTick);
      const fe = freezeEnds.find((r) => num(r.tick) >= startTick && num(r.tick) < nextStartTick);
      const winnerSide = inferWinnerSide(null, startTick, nextStartTick);
      rounds.push({
        round_num: i + 1,
        start_tick: startTick,
        freeze_end_tick: fe ? num(fe.tick) : startTick,
        end_tick: Math.max(startTick, nextStartTick),
        official_end_tick: Math.max(startTick, nextStartTick),
        winner: null,
        winner_side: winnerSide,
        reason: null,
        reason_name: null,
        is_knife_round: false,
      });
    }
  }

  const finalRoundEndTick = rounds.length ? num(rounds[rounds.length - 1]?.end_tick) : 0;
  const combatEndTickCap = resolveCombatEndTickCap({
    finalRoundEndTick,
    matchEndTickCap,
    winPanelMatchRows: eventTables.cs_win_panel_match || [],
  });
  const isWithinCombatBounds = (row) => {
    const tk = num(row?.tick);
    if (liveStartTick > 0 && tk < liveStartTick) return false;
    if (combatEndTickCap > 0 && tk > combatEndTickCap) return false;
    return true;
  };
  const isLiveCombatTick = (row) => {
    if (isRowWarmup(row)) return false;
    return isWithinCombatBounds(row);
  };

  // Normalize kills, damages, blinds, shots, bomb, fires, smokes
  let rawDeaths = (eventTables.player_death || []).filter(isLiveCombatTick).sort((a, b) => num(a.tick) - num(b.tick));
  let rawHurts = (eventTables.player_hurt || []).filter(isLiveCombatTick).sort((a, b) => num(a.tick) - num(b.tick));
  let rawBlinds = (eventTables.player_blind || []).filter(isLiveCombatTick).sort((a, b) => num(a.tick) - num(b.tick));
  let rawFires = (eventTables.weapon_fire || []).filter(isLiveCombatTick).sort((a, b) => num(a.tick) - num(b.tick));
  let rawMvps = (eventTables.round_mvp || []).filter(isLiveCombatTick);

  // If is_warmup_period was stuck true across the whole demo (no live deaths/hurts survived), relax warmup filter strictly within live match bounds
  if (!rawDeaths.length && (eventTables.player_death || []).length) {
    rawDeaths = (eventTables.player_death || []).filter(isWithinCombatBounds).sort((a, b) => num(a.tick) - num(b.tick));
    rawHurts = (eventTables.player_hurt || []).filter(isWithinCombatBounds).sort((a, b) => num(a.tick) - num(b.tick));
    rawBlinds = (eventTables.player_blind || []).filter(isWithinCombatBounds).sort((a, b) => num(a.tick) - num(b.tick));
    rawFires = (eventTables.weapon_fire || []).filter(isWithinCombatBounds).sort((a, b) => num(a.tick) - num(b.tick));
    rawMvps = (eventTables.round_mvp || []).filter(isWithinCombatBounds);
  }

  // Client-recorded POV demos (e.g. local/club 5v5 servers) omit `player_blind` game events
  // even though `flashbang_detonate` and per-tick `flash_duration` remain fully recorded.
  // Reconstruct exact blind durations deterministically from flash_duration jumps across each detonation.
  let playerBlindReconstructed = false;
  if (rawBlinds.length === 0 && (eventTables.flashbang_detonate || []).length > 0) {
    const liveFlashDets = (eventTables.flashbang_detonate || [])
      .filter((d) => d && (isLiveTick(d) || isWithinMatchBounds(d)) && num(d.tick) > 1)
      .sort((a, b) => num(a.tick) - num(b.tick));
    if (liveFlashDets.length > 0 && liveFlashDets.length <= 300) {
      try {
        const FLASH_PROBE_RADIUS = 6;
        const MIN_RECONSTRUCTED_BLIND_SEC = 0.5;
        const probeTicksSet = new Set();
        for (const d of liveFlashDets) {
          const dt = Math.round(num(d.tick));
          for (let off = -FLASH_PROBE_RADIUS; off <= FLASH_PROBE_RADIUS; off += 1) {
            const candidate = dt + off;
            if (candidate > 0) probeTicksSet.add(candidate);
          }
        }
        const probeTicks = Array.from(probeTicksSet).sort((a, b) => a - b);
        const tickRows = demoparser2.parseTicks(
          resolvedDem,
          ['name', 'steamid', 'team_num', 'is_alive', 'flash_duration'],
          probeTicks
        ) || [];
        const byTick = new Map();
        for (const r of tickRows) {
          const tKey = Math.round(num(r?.tick));
          const vSid = sidStr(r?.steamid);
          if (!vSid) continue;
          if (!byTick.has(tKey)) byTick.set(tKey, new Map());
          byTick.get(tKey).set(vSid, r);
        }
        const reconstructedRows = [];
        const lastAttributedByVictim = new Map();
        for (let i = 0; i < liveFlashDets.length; i += 1) {
          const d = liveFlashDets[i];
          const dt = Math.round(num(d.tick));
          const prevDt = i > 0 ? Math.round(num(liveFlashDets[i - 1].tick)) : -Infinity;
          const nextDt = i < liveFlashDets.length - 1 ? Math.round(num(liveFlashDets[i + 1].tick)) : Infinity;

          let beforeMap = null;
          const minBef = Math.max(1, dt - FLASH_PROBE_RADIUS);
          for (let t = dt - 1; t >= minBef; t -= 1) {
            if (t >= prevDt && byTick.has(t)) { beforeMap = byTick.get(t); break; }
          }
          if (!beforeMap) {
            for (let t = dt - 1; t >= minBef; t -= 1) {
              if (byTick.has(t)) { beforeMap = byTick.get(t); break; }
            }
          }

          let afterMap = null;
          const maxAft = dt + FLASH_PROBE_RADIUS;
          for (let t = dt + 1; t <= maxAft; t += 1) {
            if (t < nextDt && byTick.has(t)) { afterMap = byTick.get(t); break; }
          }
          if (!afterMap && byTick.has(dt)) {
            afterMap = byTick.get(dt);
          }
          if (!afterMap) {
            for (let t = dt + 1; t <= maxAft; t += 1) {
              if (byTick.has(t)) { afterMap = byTick.get(t); break; }
            }
          }
          if (!beforeMap || !afterMap) continue;

          const attSid = sidStr(d.user_steamid) || '';
          const attAfter = attSid ? (afterMap.get(attSid) || beforeMap.get(attSid)) : null;
          const attTeam = d.user_team_num ?? attAfter?.team_num ?? null;
          const attName = d.user_name || attAfter?.name || null;
          for (const [vSid, aRow] of afterMap.entries()) {
            if (aRow?.is_alive === false) continue;
            const bRow = beforeMap.get(vSid);
            if (!bRow) continue;
            const durAfter = num(aRow?.flash_duration);
            const durBefore = num(bRow?.flash_duration);
            if (
              durAfter >= MIN_RECONSTRUCTED_BLIND_SEC &&
              Math.abs(durAfter - durBefore) > 0.01 &&
              (durAfter > durBefore || durBefore === 0)
            ) {
              const prevAttr = lastAttributedByVictim.get(vSid);
              if (prevAttr && Math.abs(dt - prevAttr.tick) <= 8 && Math.abs(durAfter - prevAttr.dur) < 0.02) {
                continue;
              }
              lastAttributedByVictim.set(vSid, { tick: dt, dur: durAfter });
              reconstructedRows.push({
                event_name: 'player_blind',
                tick: dt,
                total_rounds_played: d.total_rounds_played,
                attacker_steamid: attSid || null,
                attacker_name: attName,
                attacker_team_num: attTeam,
                user_steamid: vSid,
                user_name: aRow?.name || null,
                user_team_num: aRow?.team_num ?? null,
                blind_duration: Math.round(durAfter * 1000) / 1000,
                reconstructed_from_flash_duration: true,
              });
            }
          }
        }
        if (reconstructedRows.length > 0) {
          rawBlinds = reconstructedRows;
          playerBlindReconstructed = true;
        }
      } catch (err) {
        warnings.push(`flash_duration reconstruction skipped: ${err?.message || err}`);
      }
    }
  }

  // Reconstruct trailing live round(s) when CS2 ends a match (e.g. 15:15 tie or sudden match end)
  // without emitting a final round_end event (or when warmup flag flickers on the last tick).
  if (rounds.length) {
    const allLiveCombatEvents = [...rawDeaths, ...rawHurts, ...rawBlinds, ...rawFires]
      .filter((e) => e && Number.isFinite(Number(e.tick)))
      .sort((a, b) => num(a.tick) - num(b.tick));
    const matchPanelEndTicks = (eventTables.cs_win_panel_match || [])
      .map((e) => num(e.tick))
      .filter((t) => t > 0);
    const maxMatchPanelTick = matchPanelEndTicks.length ? Math.max(...matchPanelEndTicks) : 0;

    let appendedTrailing = 0;
    while (appendedTrailing < 4) {
      const prevRound = rounds[rounds.length - 1];
      const prevEnd = num(prevRound.end_tick);
      const prevOff = Math.max(prevEnd, num(prevRound.official_end_tick));
      if (maxMatchPanelTick > 0 && prevOff >= maxMatchPanelTick - Math.round(estTickRate * 2)) {
        break;
      }

      // Look for a new round_start/round_prestart or round_freeze_end after the last decoded round ended
      const withinMatchCap = (t) => !(maxMatchPanelTick > 0 && t > maxMatchPanelTick + Math.round(estTickRate * 2));
      const nextFreeze = freezeEnds.find((fe) => num(fe.tick) > prevEnd && num(fe.tick) >= prevOff - 4 && withinMatchCap(num(fe.tick)));
      const nextStart = roundStarts.find((rs) => num(rs.tick) > prevEnd && num(rs.tick) >= prevOff - 4 && withinMatchCap(num(rs.tick)));
      const trailingCombat = allLiveCombatEvents.filter((ev) => num(ev.tick) > prevOff && withinMatchCap(num(ev.tick)));
      const trailingWinPanel = winPanels.find((wp) => num(wp.tick) > prevOff + Math.round(estTickRate * 2) && withinMatchCap(num(wp.tick)));
      const trailingOffEnd = officialEnds.find((oe) => num(oe.tick) > prevOff + Math.round(estTickRate * 2) && withinMatchCap(num(oe.tick)));
      const trailingRawEnd = rawRoundEndsAll.find((re) => {
        if (num(re.tick) <= prevOff + Math.round(estTickRate * 2) || !withinMatchCap(num(re.tick))) return false;
        return !isNonScoringRestartEnd(re);
      });

      const hasRealTrailingRound = Boolean(
        nextFreeze ||
        (nextStart && (trailingCombat.length >= 1 || trailingWinPanel || trailingRawEnd || trailingOffEnd)) ||
        trailingWinPanel ||
        trailingRawEnd ||
        trailingCombat.length >= 10
      );
      if (!hasRealTrailingRound) break;

      // Determine start_tick & freeze_end_tick for the trailing round
      const firstTrailingCombatTick = trailingCombat.length ? num(trailingCombat[0].tick) : 0;
      let startTick = nextStart
        ? num(nextStart.tick)
        : (nextFreeze
          ? Math.max(prevOff, prevEnd + 1)
          : (firstTrailingCombatTick > prevOff ? prevOff + 1 : prevEnd + 1));
      if (nextFreeze && startTick > num(nextFreeze.tick)) {
        startTick = Math.max(prevEnd + 1, num(nextFreeze.tick));
      }
      const freezeEndTick = nextFreeze && num(nextFreeze.tick) >= startTick
        ? num(nextFreeze.tick)
        : startTick;

      // If another freeze_end follows later, stop this trailing round before the next round starts
      const followingFreeze = freezeEnds.find((fe) => num(fe.tick) > freezeEndTick + Math.round(estTickRate * 5));
      const followingStart = followingFreeze
        ? roundStarts.find((rs) => num(rs.tick) > freezeEndTick && num(rs.tick) <= num(followingFreeze.tick))
        : null;
      const upperCap = followingStart
        ? num(followingStart.tick) - 1
        : (followingFreeze ? num(followingFreeze.tick) - 1 : Infinity);

      const candidateEndEv = [trailingRawEnd, trailingWinPanel, trailingOffEnd]
        .filter((ev) => ev && num(ev.tick) > freezeEndTick && num(ev.tick) <= upperCap)
        .sort((a, b) => num(a.tick) - num(b.tick))[0] || null;

      const combatInTrailing = trailingCombat.filter((ev) => num(ev.tick) >= startTick && num(ev.tick) <= upperCap);
      const maxCombatTick = combatInTrailing.length ? num(combatInTrailing[combatInTrailing.length - 1].tick) : 0;
      const panelInTrailing = maxMatchPanelTick > freezeEndTick && maxMatchPanelTick <= upperCap ? maxMatchPanelTick : 0;
      const offInTrailing = trailingOffEnd && num(trailingOffEnd.tick) > freezeEndTick && num(trailingOffEnd.tick) <= upperCap
        ? num(trailingOffEnd.tick)
        : 0;

      const endTick = Math.max(
        startTick,
        candidateEndEv ? num(candidateEndEv.tick) : 0,
        maxCombatTick,
        panelInTrailing
      );
      const officialEndTick = Math.max(endTick, offInTrailing, panelInTrailing);
      if (endTick <= startTick) break;

      rounds.push({
        round_num: rounds.length + 1,
        start_tick: startTick,
        freeze_end_tick: freezeEndTick,
        end_tick: endTick,
        official_end_tick: officialEndTick,
        winner: candidateEndEv?.winner ?? candidateEndEv?.round_win_status ?? null,
        winner_side: inferWinnerSide(candidateEndEv, startTick, officialEndTick),
        reason: candidateEndEv?.reason ?? candidateEndEv?.round_win_reason ?? null,
        reason_name: candidateEndEv?.message ?? null,
        is_knife_round: false,
      });
      appendedTrailing += 1;
      if (!followingFreeze) break;
    }
  }

  // Last-resort round reconstruction from total_rounds_played transitions if still no rounds
  if (!rounds.length) {
    const trpBuckets = new Map();
    for (const ev of [...rawDeaths, ...rawHurts, ...rawFires, ...rawBlinds]) {
      if (ev?.total_rounds_played == null) continue;
      const trp = Math.max(0, Math.round(num(ev.total_rounds_played)));
      const t = num(ev.tick);
      let b = trpBuckets.get(trp);
      if (!b) {
        b = { trp, minTick: t, maxTick: t };
        trpBuckets.set(trp, b);
      } else {
        if (t < b.minTick) b.minTick = t;
        if (t > b.maxTick) b.maxTick = t;
      }
    }
    const orderedBuckets = Array.from(trpBuckets.values()).sort((a, b) => a.trp - b.trp);
    if (orderedBuckets.length) {
      orderedBuckets.forEach((b, idx) => {
        rounds.push({
          round_num: idx + 1,
          start_tick: b.minTick,
          freeze_end_tick: b.minTick,
          end_tick: b.maxTick,
          official_end_tick: b.maxTick,
          winner: null,
          winner_side: inferWinnerSide(null, b.minTick, b.maxTick),
          reason: null,
          reason_name: null,
          is_knife_round: false,
          _trp: b.trp,
        });
      });
    }
  }

  const findRoundNumForTick = (tickVal, totalRoundsPlayedVal = null) => {
    if (!rounds.length) return null;
    if (totalRoundsPlayedVal != null) {
      const targetTrp = Math.round(num(totalRoundsPlayedVal));
      const matchedBucket = rounds.find((r) => r._trp === targetTrp);
      if (matchedBucket) return matchedBucket.round_num;
    }
    const t = num(tickVal);
    for (let i = 0; i < rounds.length; i++) {
      const r = rounds[i];
      const lo = num(r.start_tick);
      const hi = i + 1 < rounds.length ? num(rounds[i + 1].start_tick) : Math.max(num(r.official_end_tick), t + 1);
      if (t >= lo && t < hi) return r.round_num;
      if (i + 1 === rounds.length && t >= lo && t <= num(r.official_end_tick)) return r.round_num;
    }
    // If event happened between liveStartTick and rounds[0].start_tick (e.g. round_start fired slightly after begin_new_match), assign to round 1
    if (t >= liveStartTick && t < num(rounds[0].start_tick)) {
      return rounds[0].round_num;
    }
    return rounds[rounds.length - 1].round_num;
  };

  // Compute approximate tick_rate (CS2 uses 64 tick subtick)
  let tickRate = 64;
  if (num(header.playback_ticks) > 0 && num(header.playback_time) > 10) {
    const est = Math.round(num(header.playback_ticks) / num(header.playback_time));
    if (est >= 60 && est <= 68) tickRate = 64;
    else if (est >= 120 && est <= 132) tickRate = 128;
  }

  // Identify knife round (round 1 only having knife/environmental combat & no ballistic shots/damage when match has >1 rounds, including 0-death knife damage rounds)
  if (rounds.length > 1) {
    const r1 = rounds[0];
    const r1Deaths = rawDeaths.filter((d) => findRoundNumForTick(d.tick, d.total_rounds_played) === r1.round_num);
    const r1Hurts = rawHurts.filter((h) => findRoundNumForTick(h.tick, h.total_rounds_played) === r1.round_num);
    const r1Shots = rawFires.filter((f) => findRoundNumForTick(f.tick, f.total_rounds_played) === r1.round_num && isBallisticWeapon(f.weapon));
    const isKnifeOrEnvWeapon = (w) => isKnifeWeapon(w) || isEnvironmentalWeapon(w);
    if (
      ((r1Deaths.length > 0 && r1Deaths.every((d) => isKnifeOrEnvWeapon(d.weapon))) ||
        (r1Deaths.length === 0 && r1Hurts.length > 0)) &&
      r1Hurts.every((h) => isKnifeOrEnvWeapon(h.weapon)) &&
      r1Shots.length === 0
    ) {
      r1.is_knife_round = true;
    }
  }

  // Track recent teammate deaths per round for trade detection (5 seconds = 5 * tickRate ticks)
  const tradeWindowTicks = 5 * tickRate;
  const recentDeathsByVictimSide = [];

  const kills = rawDeaths.map((d) => {
    const rn = findRoundNumForTick(d.tick, d.total_rounds_played);
    const attackerSid = sidStr(d.attacker_steamid);
    const victimSid = sidStr(d.user_steamid ?? d.victim_steamid);
    const assisterSid = sidStr(d.assister_steamid);
    const attackerSide = sideFromTeamNum(d.attacker_team_num);
    const victimSide = sideFromTeamNum(d.user_team_num ?? d.victim_team_num);
    const assisterSide = sideFromTeamNum(d.assister_team_num);
    const isSelfKill = Boolean(attackerSid && victimSid && attackerSid === victimSid);
    const isSameTeamKill = Boolean(
      !isSelfKill &&
      (d.teamkill === true ||
        (attackerSid && victimSid && attackerSide && victimSide && attackerSide === victimSide))
    );

    let isTrade = false;
    if (attackerSid && victimSid && !isSelfKill && attackerSide && !isSameTeamKill) {
      const curTick = num(d.tick);
      isTrade = recentDeathsByVictimSide.some(
        (prev) =>
          prev.roundNum === rn &&
          prev.victimSid !== attackerSid &&
          prev.victimSide === attackerSide &&
          prev.killerSid === victimSid &&
          curTick >= prev.tick &&
          curTick - prev.tick <= tradeWindowTicks
      );
      recentDeathsByVictimSide.push({
        roundNum: rn,
        tick: curTick,
        victimSid,
        victimSide,
        killerSid: attackerSid,
      });
    }

    const readEventPos = (row, prefix) => {
      const rx = row?.[`${prefix}X`] ?? row?.[`${prefix}x`];
      const ry = row?.[`${prefix}Y`] ?? row?.[`${prefix}y`];
      const rz = row?.[`${prefix}Z`] ?? row?.[`${prefix}z`];
      if (rx == null || ry == null || rx === '' || ry === '') return null;
      const nx = Number(rx);
      const ny = Number(ry);
      const nz = (rz != null && rz !== '') ? Number(rz) : 0;
      if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) return null;
      return { x: Math.round(nx * 10) / 10, y: Math.round(ny * 10) / 10, z: Math.round(nz * 10) / 10 };
    };
    const attPos = readEventPos(d, 'attacker_');
    const vicPos = readEventPos(d, 'user_') || readEventPos(d, 'victim_');

    return {
      tick: num(d.tick),
      round_num: rn,
      attacker_steamid: attackerSid,
      attacker_name: d.attacker_name || null,
      attacker_side: attackerSide,
      victim_steamid: victimSid,
      victim_name: d.user_name || d.victim_name || null,
      victim_side: victimSide,
      assister_steamid: assisterSid,
      assister_name: d.assister_name || null,
      assister_side: assisterSide,
      weapon: d.weapon || null,
      headshot: Boolean(d.headshot),
      hitgroup: d.hitgroup ?? null,
      is_trade: isTrade,
      assistedflash: Boolean(d.assistedflash),
      ...(num(d.penetrated) > 0 ? { penetrated: num(d.penetrated) } : {}),
      ...(d.thrusmoke === true ? { thrusmoke: true } : {}),
      ...(d.attackerblind === true ? { attackerblind: true } : {}),
      ...(attPos ? { attacker_position: attPos } : {}),
      ...(vicPos ? { victim_position: vicPos } : {}),
      ...(Array.isArray(d.user_inventory) ? { victim_inventory: d.user_inventory } : {}),
    };
  });

  // Extract death-time player inventory snapshots (1 tick before death) when supported by decoder.
  // Keep deathInventories victim-only for unused_utility_on_death accounting, and retain all alive
  // players' inventories separately in aliveInventoriesAtDeath (v8.1 Action 8.1.1).
  const deathInventories = [];
  const aliveInventoriesAtDeath = [];
  if (kills.length) {
    const deathTickSet = new Set();
    const deathMetaByTickSid = new Map();
    const deathKillMetaBySampleTick = new Map();
    for (const k of kills) {
      if (!k.victim_steamid || !Number.isFinite(Number(k.tick)) || k.tick <= 0) continue;
      const sampleTick = Math.max(1, Math.round(k.tick) - 1);
      deathTickSet.add(sampleTick);
      deathMetaByTickSid.set(`${sampleTick}:${k.victim_steamid}`, k);
      if (!deathKillMetaBySampleTick.has(sampleTick)) {
        deathKillMetaBySampleTick.set(sampleTick, { round_num: k.round_num, kill_tick: Math.round(Number(k.tick)) });
      }
    }
    const deathTicks = Array.from(deathTickSet).sort((a, b) => a - b);
    if (deathTicks.length) {
      try {
        let invRows = [];
        let hasAliveProp = false;
        try {
          invRows = demoparser2.parseTicks(resolvedDem, ['inventory', 'is_alive'], deathTicks) || [];
          hasAliveProp = true;
        } catch {
          invRows = demoparser2.parseTicks(resolvedDem, ['inventory'], deathTicks) || [];
        }
        for (const row of invRows) {
          const tk = Math.round(num(row?.tick));
          const sid = sidStr(row?.steamid);
          if (!sid || !Array.isArray(row?.inventory)) continue;
          const items = row.inventory
            .map((it) => {
              if (typeof it === 'object' && it !== null) return String(it.name || it.weapon || it.item_name || '').trim();
              return String(it || '').trim();
            })
            .filter(Boolean);
          const kMatch = deathMetaByTickSid.get(`${tk}:${sid}`);
          if (kMatch) {
            kMatch.victim_inventory = items;
            deathInventories.push({
              tick: kMatch.tick,
              round_num: kMatch.round_num,
              steamid: sid,
              items,
            });
          }
          const isAlive = hasAliveProp
            ? (row?.is_alive === true || row?.is_alive === 1)
            : (Boolean(kMatch) || items.length > 0);
          if (isAlive || kMatch) {
            const sampleMeta = deathKillMetaBySampleTick.get(tk);
            aliveInventoriesAtDeath.push({
              tick: tk,
              kill_tick: kMatch ? Math.round(Number(kMatch.tick)) : (sampleMeta?.kill_tick ?? (tk + 1)),
              round_num: kMatch ? kMatch.round_num : (sampleMeta?.round_num ?? null),
              steamid: sid,
              is_victim: Boolean(kMatch),
              items,
            });
          }
        }
      } catch {
        // Ignore if decoder build or demo lacks inventory property; pipeline falls back to unavailable
      }
    }
  }

  let killAssists = rawDeaths
    .filter((d) => sidStr(d.assister_steamid))
    .map((d) => ({
      tick: num(d.tick),
      round_num: findRoundNumForTick(d.tick, d.total_rounds_played),
      steamid: sidStr(d.assister_steamid),
      assister_steamid: sidStr(d.assister_steamid),
      name: d.assister_name || null,
      flash: Boolean(d.assistedflash),
    }));

  const hurtCaps = computeCappedHurtDamageList(rawHurts, findRoundNumForTick);
  const damages = rawHurts.map((h, idx) => {
    const cap = hurtCaps[idx] || { rawDmg: num(h.dmg_health), realDmg: Math.min(100, num(h.dmg_health)) };
    return {
      tick: num(h.tick),
      round_num: findRoundNumForTick(h.tick, h.total_rounds_played),
      attacker_steamid: sidStr(h.attacker_steamid),
      attacker_name: h.attacker_name || null,
      attacker_side: sideFromTeamNum(h.attacker_team_num),
      victim_steamid: sidStr(h.user_steamid ?? h.victim_steamid),
      victim_name: h.user_name || h.victim_name || null,
      victim_side: sideFromTeamNum(h.user_team_num ?? h.victim_team_num),
      weapon: h.weapon || null,
      dmg_health: cap.realDmg,
      dmg_health_real: cap.realDmg,
      dmg_health_raw: cap.rawDmg,
      dmg_armor: num(h.dmg_armor),
      hitgroup: h.hitgroup ?? null,
      ...(h.health != null && Number.isFinite(Number(h.health)) ? { health: num(h.health) } : {}),
    };
  });

  const blinds = rawBlinds.map((b) => ({
    tick: num(b.tick),
    round_num: findRoundNumForTick(b.tick, b.total_rounds_played),
    attacker_steamid: sidStr(b.attacker_steamid),
    attacker_name: b.attacker_name || null,
    attacker_side: sideFromTeamNum(b.attacker_team_num),
    victim_steamid: sidStr(b.user_steamid ?? b.victim_steamid),
    victim_name: b.user_name || b.victim_name || null,
    victim_side: sideFromTeamNum(b.user_team_num ?? b.victim_team_num),
    duration: num(b.blind_duration),
  }));

  const shots = rawFires.map((s) => ({
    tick: num(s.tick),
    round_num: findRoundNumForTick(s.tick, s.total_rounds_played),
    steamid: sidStr(s.user_steamid),
    name: s.user_name || null,
    side: sideFromTeamNum(s.user_team_num),
    weapon: s.weapon || null,
  }));

  const bomb = [
    ...(eventTables.bomb_planted || []).map((b) => ({ ...b, event: 'planted' })),
    ...(eventTables.bomb_defused || []).map((b) => ({ ...b, event: 'defused' })),
    ...(eventTables.bomb_exploded || []).map((b) => ({ ...b, event: 'exploded' })),
  ]
    .filter(isLiveTick)
    .sort((a, b) => num(a.tick) - num(b.tick))
    .map((b) => {
      const bx = b.user_X ?? b.x;
      const by = b.user_Y ?? b.y;
      const bz = b.user_Z ?? b.z;
      const hasBPos = bx != null && by != null && bx !== '' && by !== '' && Number.isFinite(Number(bx)) && Number.isFinite(Number(by));
      const bPos = hasBPos
        ? {
          x: Math.round(Number(bx) * 10) / 10,
          y: Math.round(Number(by) * 10) / 10,
          z: (bz != null && bz !== '' && Number.isFinite(Number(bz))) ? Math.round(Number(bz) * 10) / 10 : 0,
        }
        : null;
      return {
        tick: num(b.tick),
        round_num: findRoundNumForTick(b.tick, b.total_rounds_played),
        event: b.event,
        steamid: sidStr(b.user_steamid),
        bombsite: b.site != null ? String(b.site) : null,
        ...(bPos ? { position: bPos } : {}),
      };
    });

  const smokeExpiredEvents = (eventTables.smokegrenade_expired || [])
    .filter(isLiveTick)
    .map((e) => ({
      tick: num(e.tick),
      round_num: findRoundNumForTick(e.tick, e.total_rounds_played),
      entity_id: e.entityid ?? e.entity_id ?? null,
      x: finiteOrNull(e.x),
      y: finiteOrNull(e.y),
      z: finiteOrNull(e.z),
    }));
  const smokeExpiredByEntity = new Map();
  for (const exp of smokeExpiredEvents) {
    if (exp.entity_id == null) continue;
    const key = String(exp.entity_id);
    if (!smokeExpiredByEntity.has(key)) smokeExpiredByEntity.set(key, []);
    smokeExpiredByEntity.get(key).push(exp);
  }
  const smokes = (eventTables.smokegrenade_detonate || [])
    .filter(isLiveTick)
    .map((s) => {
      const startTk = num(s.tick);
      const rn = findRoundNumForTick(s.tick, s.total_rounds_played);
      const entId = s.entityid ?? s.entity_id ?? null;
      const sx = finiteOrNull(s.x);
      const sy = finiteOrNull(s.y);
      const sz = finiteOrNull(s.z);
      let expireTk = null;
      if (entId != null && smokeExpiredByEntity.has(String(entId))) {
        const cand = smokeExpiredByEntity.get(String(entId))
          .filter((e) => e.tick >= startTk && e.tick <= startTk + 24 * tickRate)
          .sort((a, b) => a.tick - b.tick)[0];
        if (cand) expireTk = cand.tick;
      }
      if (expireTk == null && sx != null && sy != null && smokeExpiredEvents.length) {
        const cand = smokeExpiredEvents
          .filter((e) => (
            (rn == null || e.round_num == null || e.round_num === rn)
            && e.tick >= startTk
            && e.tick <= startTk + 24 * tickRate
            && e.x != null && e.y != null
            && Math.hypot(e.x - sx, e.y - sy) <= 32
            && (sz == null || e.z == null || Math.abs(e.z - sz) <= 48)
          ))
          .sort((a, b) => a.tick - b.tick)[0];
        if (cand) expireTk = cand.tick;
      }
      const endTk = expireTk != null ? expireTk : (startTk + 20 * tickRate);
      return {
        tick: startTk,
        start_tick: startTk,
        end_tick: endTk,
        ...(expireTk != null ? { expire_tick: expireTk } : {}),
        round_num: rn,
        entity_id: entId,
        thrower_steamid: sidStr(s.user_steamid),
        type: 'smoke',
        x: s.x ?? null,
        y: s.y ?? null,
        z: s.z ?? null,
      };
    });

  const mapDetonateRows = (rows, normType) => (rows || [])
    .filter(isLiveTick)
    .map((d) => ({
      tick: num(d.tick),
      round_num: findRoundNumForTick(d.tick, d.total_rounds_played),
      entity_id: d.entityid ?? d.entity_id ?? null,
      thrower_steamid: sidStr(d.user_steamid),
      type: normType,
      x: d.x ?? null,
      y: d.y ?? null,
      z: d.z ?? null,
    }));

  const flashDetonations = mapDetonateRows(eventTables.flashbang_detonate, 'flashbang');
  const heDetonations = mapDetonateRows(eventTables.hegrenade_detonate, 'hegrenade');
  const decoyDetonations = mapDetonateRows(eventTables.decoy_detonate, 'decoy');

  const fires = (eventTables.inferno_startburn || [])
    .filter(isLiveTick)
    .map((f) => ({
      tick: num(f.tick),
      start_tick: num(f.tick),
      end_tick: num(f.tick) + 7 * tickRate,
      round_num: findRoundNumForTick(f.tick, f.total_rounds_played),
      thrower_steamid: sidStr(f.user_steamid),
      type: 'inferno',
      x: f.x ?? null,
      y: f.y ?? null,
      z: f.z ?? null,
    }));

  const grenades = (Array.isArray(grenadePoints) ? grenadePoints : [])
    .filter((g) => isWithinMatchBounds(g))
    .map((g) => ({
      tick: num(g.tick),
      start_tick: g.start_tick != null ? num(g.start_tick) : null,
      end_tick: g.end_tick != null ? num(g.end_tick) : null,
      round_num: findRoundNumForTick(g.tick),
      entity_id: g.entity_id ?? g.grenade_entity_id ?? g.projectile_entity_id ?? null,
      thrower_steamid: sidStr(g.thrower_steamid ?? g.steamid),
      type: g.grenade_type || g.type || g.name || 'grenade',
      x: g.X ?? g.x ?? null,
      y: g.Y ?? g.y ?? null,
      z: g.Z ?? g.z ?? null,
    }));

  const grenadeThrows = (eventTables.grenade_thrown || [])
    .filter(isLiveTick)
    .map((gt) => ({
      tick: num(gt.tick),
      round_num: findRoundNumForTick(gt.tick, gt.total_rounds_played),
      thrower_steamid: sidStr(gt.user_steamid ?? gt.steamid),
      type: gt.weapon ?? gt.grenade_type ?? gt.type ?? 'grenade',
      x: gt.user_X ?? gt.X ?? null,
      y: gt.user_Y ?? gt.Y ?? null,
      z: gt.user_Z ?? gt.Z ?? 0,
    }));

  // Build player registry & aggregate match stats (excluding knife round)
  const liveRoundNums = new Set(rounds.filter((r) => !r.is_knife_round).map((r) => r.round_num));
  const totalLiveRounds = Math.max(1, liveRoundNums.size || rounds.length || 1);

  const playerMap = new Map();
  const ensurePlayer = (sid, name, side) => {
    const cleanSid = sidStr(sid);
    if (!cleanSid || excludedBotOrHltvSids.has(cleanSid)) return null;
    let p = playerMap.get(cleanSid);
    if (!p) {
      p = {
        steamid: cleanSid,
        namesSeen: [],
        sidesSeen: [],
        displayName: null,
      };
      playerMap.set(cleanSid, p);
    }
    if (name && !p.namesSeen.includes(String(name))) {
      p.namesSeen.push(String(name));
      if (!p.displayName) p.displayName = String(name);
    }
    const normSide = sideFromTeamNum(side);
    if (normSide && !p.sidesSeen.includes(normSide)) {
      p.sidesSeen.push(normSide);
    }
    return p;
  };

  for (const pi of playerInfos) {
    if (isBotOrHltvInfo(pi)) continue;
    ensurePlayer(pi.steamid ?? pi.steam_id, pi.name ?? pi.player_name, null);
  }
  // Query exact per-player team_num, team_rounds_total, and final Tab scoreboard stats via parseTicks
  const roundTickSideLookup = new Map(); // `${rn}:${sid}` -> 'CT' | 'T'
  const roundHasSideSnapshot = new Set(); // round_num with active parseTicks side snapshot
  const roundParticipants = new Map(); // rn -> Set<sid>
  const markRoundParticipant = (rn, sid) => {
    if (rn == null || !sid) return;
    let sSet = roundParticipants.get(rn);
    if (!sSet) {
      sSet = new Set();
      roundParticipants.set(rn, sSet);
    }
    sSet.add(sid);
  };
  const roundSideTickTargets = [];
  const tickToRoundNums = new Map();
  const roundEndTickMap = new Map(); // rn -> postEndTick
  const maxObservedDemoTick = Math.max(
    1,
    num(header?.playback_ticks),
    ...parsedEventsRaw.map((e) => num(e?.tick)),
    ...rounds.map((r) => num(r.official_end_tick || r.end_tick))
  );

  for (let i = 0; i < rounds.length; i++) {
    const r = rounds[i];
    const freezeEnd = num(r.freeze_end_tick);
    const roundEnd = num(r.end_tick);
    const validFreezeEnd = freezeEnd > 0 && (roundEnd <= 0 || freezeEnd <= roundEnd) ? freezeEnd : 0;
    const liveStart = Math.max(validFreezeEnd, num(r.start_tick));
    const roundSpan = Math.max(1, roundEnd - liveStart);
    const econTick = validFreezeEnd > 0 ? validFreezeEnd : liveStart;
    if (econTick > 0) {
      if (!tickToRoundNums.has(econTick)) {
        roundSideTickTargets.push(econTick);
        tickToRoundNums.set(econTick, []);
      }
      tickToRoundNums.get(econTick).push({ rn: r.round_num, kind: 'econ' });
    }
    const sampleTick = Math.max(
      num(r.start_tick),
      Math.min(num(r.end_tick), liveStart + Math.min(128, Math.max(16, Math.floor(roundSpan / 2))))
    );
    if (sampleTick > 0) {
      if (!tickToRoundNums.has(sampleTick)) {
        roundSideTickTargets.push(sampleTick);
        tickToRoundNums.set(sampleTick, []);
      }
      tickToRoundNums.get(sampleTick).push({ rn: r.round_num, kind: 'mid' });
    }
    const nextStart = i + 1 < rounds.length ? num(rounds[i + 1].start_tick) : maxObservedDemoTick;
    const maxSafeEnd = i + 1 < rounds.length && nextStart > num(r.end_tick) + 1
      ? Math.min(maxObservedDemoTick, nextStart - 2)
      : maxObservedDemoTick;
    const baseEnd = Math.min(maxSafeEnd, Math.max(num(r.official_end_tick), num(r.end_tick)));
    const earlyEndTick = Math.min(maxSafeEnd, num(r.end_tick) + 4);
    const postEndTick = Math.min(
      maxSafeEnd,
      i + 1 < rounds.length ? Math.max(baseEnd, Math.min(baseEnd + 64, nextStart - 1)) : baseEnd + 32
    );
    for (const eTick of (earlyEndTick > 0 && earlyEndTick !== postEndTick ? [earlyEndTick, postEndTick] : [postEndTick])) {
      if (eTick > 0) {
        roundEndTickMap.set(r.round_num, eTick);
        if (!tickToRoundNums.has(eTick)) {
          roundSideTickTargets.push(eTick);
          tickToRoundNums.set(eTick, []);
        }
        tickToRoundNums.get(eTick).push({ rn: r.round_num, kind: 'end' });
      }
    }
  }

  const rawWinPanelMatchRows = (eventTables.cs_win_panel_match || [])
    .filter((e) => num(e?.tick) > 0 && num(e.tick) >= liveStartTick);
  const nonWarmupWinPanelMatchRows = rawWinPanelMatchRows.filter(
    (e) => !isRowWarmup(e) && (e?.total_rounds_played == null || num(e.total_rounds_played) > 0 || num(e?.game_phase) === 5)
  );
  const winPanelMatchTicks = (nonWarmupWinPanelMatchRows.length ? nonWarmupWinPanelMatchRows : rawWinPanelMatchRows)
    .map((e) => num(e.tick))
    .filter((t) => t > 0);
  const lastRound = rounds.length ? rounds[rounds.length - 1] : null;
  const maxAllowedScoreTick = matchEndTickCap > 0 ? matchEndTickCap : maxObservedDemoTick;
  const finalScoreTickSet = new Set();
  if (winPanelMatchTicks.length) {
    finalScoreTickSet.add(Math.min(maxObservedDemoTick, Math.max(...winPanelMatchTicks)));
  }
  if (lastRound) {
    if (num(lastRound.end_tick) > 0) {
      finalScoreTickSet.add(Math.min(maxAllowedScoreTick, num(lastRound.end_tick) + 8));
      finalScoreTickSet.add(Math.min(maxAllowedScoreTick, num(lastRound.end_tick) + 64));
    }
    if (num(lastRound.official_end_tick) > 0) {
      finalScoreTickSet.add(Math.min(maxAllowedScoreTick, num(lastRound.official_end_tick)));
      finalScoreTickSet.add(Math.min(maxAllowedScoreTick, num(lastRound.official_end_tick) + 16));
    }
  }
  if (!winPanelMatchTicks.length) {
    finalScoreTickSet.add(Math.max(1, maxObservedDemoTick - 1));
    finalScoreTickSet.add(maxObservedDemoTick);
  }
  const finalScoreTickCandidates = Array.from(finalScoreTickSet)
    .filter((t) => t > 0 && (matchEndTickCap <= 0 || t <= matchEndTickCap))
    .sort((a, b) => a - b);
  for (const ft of finalScoreTickCandidates) {
    if (!tickToRoundNums.has(ft)) {
      roundSideTickTargets.push(ft);
    }
  }
  const finalScoreTickSetFast = new Set(finalScoreTickCandidates);

  // Sample scoreboard baseline right at the start of the first real non-knife live round so unreset warmup/knife stats can be subtracted cleanly
  const firstRealLiveRound = rounds.find((r) => !r.is_knife_round) || rounds[0] || null;
  const baselineTick = firstRealLiveRound
    ? Math.max(1, num(firstRealLiveRound.freeze_end_tick) || num(firstRealLiveRound.start_tick))
    : 0;
  if (baselineTick > 0) {
    if (!tickToRoundNums.has(baselineTick)) {
      roundSideTickTargets.push(baselineTick);
      tickToRoundNums.set(baselineTick, []);
    }
    tickToRoundNums.get(baselineTick).push({ rn: firstRealLiveRound.round_num, kind: 'baseline' });
  }

  const scoreboardBySid = new Map();
  const scoreboardBaselineBySid = new Map();
  const roundEndScoreByRn = new Map(); // rn -> { ctScore, tScore, roundWinStatus, roundWinReason, bySid: Map }
  const roundStartScoreByRn = new Map(); // rn -> { ctScore, tScore, bySid: Map }
  const finalScoreSnapshotsMap = new Map(); // tick -> Array<{ sid, side, score }>
  let finalTickTeamScores = null;

  if (roundSideTickTargets.length) {
    // Keep unsupported team_score_* props OUT of the primary scoreboard batch so demoparser2 never falls back and drops HS/UD/EF/round_win_status
    const tickPropAttempts = [
      [
        'team_num',
        'team_rounds_total',
        'round_win_status',
        'round_win_reason',
        'kills_total',
        'deaths_total',
        'assists_total',
        'headshot_kills_total',
        'damage_total',
        'utility_damage_total',
        'enemies_flashed_total',
        'mvps',
        'balance',
        'current_equip_value',
      ],
      [
        'team_num',
        'team_rounds_total',
        'round_win_status',
        'round_win_reason',
        'kills_total',
        'deaths_total',
        'assists_total',
        'headshot_kills_total',
        'damage_total',
        'utility_damage_total',
        'enemies_flashed_total',
        'mvps',
      ],
      [
        'team_num',
        'team_rounds_total',
        'kills_total',
        'deaths_total',
        'assists_total',
        'headshot_kills_total',
        'damage_total',
        'utility_damage_total',
        'enemies_flashed_total',
        'mvps',
        'current_equip_value',
      ],
      ['team_num', 'team_rounds_total', 'kills_total', 'deaths_total', 'assists_total', 'damage_total', 'mvps'],
      ['team_num', 'current_equip_value'],
      ['team_num'],
    ];
    let tickRows = [];
    for (const props of tickPropAttempts) {
      try {
        tickRows = demoparser2.parseTicks(resolvedDem, props, roundSideTickTargets) || [];
        break;
      } catch {}
    }

    const hasEquipInTickRows = tickRows.some((tr) => tr?.current_equip_value != null);
    let econFallbackRows = [];
    if (!hasEquipInTickRows) {
      try {
        econFallbackRows = demoparser2.parseTicks(resolvedDem, ['team_num', 'current_equip_value'], roundSideTickTargets) || [];
      } catch {}
    }

    const roundEconFreezeSum = new Map(); // rn -> preferred freeze-end buy values
    const roundEconStartSum = new Map(); // rn -> fallback mid-round values
    const playerEconFreezeMap = new Map(); // `${rn}:${sid}` -> { round_num, steamid, side, equip_value, balance, cash_spent }
    const playerEconMidMap = new Map(); // fallback if freeze_end missing
    const recordEconSample = (map, rn, sid, side, rawVal, playerMap = null, rawBalance = null) => {
      if (!sid || !side || rawVal == null) return;
      const eq = Math.max(0, Math.round(num(rawVal)));
      const eCur = map.get(rn) || { CT: 0, T: 0, countCT: 0, countT: 0, seenSids: new Set(), seen: false };
      if (!eCur.seenSids.has(sid)) {
        eCur.seenSids.add(sid);
        eCur[side] = (eCur[side] || 0) + eq;
        if (side === 'CT') eCur.countCT += 1;
        else eCur.countT += 1;
        eCur.seen = true;
        map.set(rn, eCur);
      }
      if (playerMap) {
        const key = `${rn}:${sid}`;
        if (!playerMap.has(key)) {
          const bal = rawBalance != null && Number.isFinite(Number(rawBalance))
            ? Math.max(0, Math.round(num(rawBalance)))
            : null;
          playerMap.set(key, {
            round_num: rn,
            steamid: sid,
            side,
            equip_value: eq,
            balance: bal,
            cash_spent: null,
          });
        }
      }
    };

    const uniqueTickNameToSid = buildUniquePlayerNameMap([...playerInfos, ...Array.from(playerMap.values())]);
    if (orphanPlayerInfo || uniqueTickNameToSid.size) {
      backfillOrphanPlayerInTickRows(tickRows, { orphanPlayerInfo, uniqueNameToSid: uniqueTickNameToSid });
    }
    for (const tr of tickRows) {
      const tk = num(tr?.tick);
      let sid = sidStr(tr?.steamid);
      let rowName = tr?.name;
      if (!sid && orphanPlayerInfo && !tr?.name && (tr?.kills_total != null || tr?.deaths_total != null || tr?.damage_total != null)) {
        sid = orphanPlayerInfo.steamid;
        rowName = orphanPlayerInfo.name;
      }
      const side = sideFromTeamNum(tr?.team_num);
      const tags = tickToRoundNums.get(tk) || [];
      if (sid && side) {
        ensurePlayer(sid, rowName, tr?.team_num);
      }
      for (const tag of tags) {
        if (tag.kind === 'baseline' && sid && tr?.kills_total != null) {
          scoreboardBaselineBySid.set(sid, {
            _tick: tk,
            kills: num(tr.kills_total),
            deaths: num(tr.deaths_total),
            assists: num(tr.assists_total),
            headshots: tr.headshot_kills_total != null ? num(tr.headshot_kills_total) : 0,
            dmg: num(tr.damage_total),
            utility_damage: tr.utility_damage_total != null ? num(tr.utility_damage_total) : 0,
            enemies_flashed: tr.enemies_flashed_total != null ? num(tr.enemies_flashed_total) : 0,
            mvps: tr.mvps != null ? num(tr.mvps) : 0,
          });
        } else if (tag.kind === 'econ' && sid && side) {
          markRoundParticipant(tag.rn, sid);
          if (!roundTickSideLookup.has(`${tag.rn}:${sid}`)) {
            roundTickSideLookup.set(`${tag.rn}:${sid}`, side);
          }
          if (tr?.current_equip_value != null) {
            recordEconSample(roundEconFreezeSum, tag.rn, sid, side, tr.current_equip_value, playerEconFreezeMap, tr?.balance);
          }
        } else if (tag.kind === 'mid' && sid && side) {
          roundTickSideLookup.set(`${tag.rn}:${sid}`, side);
          roundHasSideSnapshot.add(tag.rn);
          markRoundParticipant(tag.rn, sid);
          if (tr?.team_rounds_total != null) {
            const sc = num(tr.team_rounds_total);
            const cur = roundStartScoreByRn.get(tag.rn) || { bySid: {} };
            if (side === 'CT' && (cur.ctScore == null || sc < cur.ctScore)) cur.ctScore = sc;
            if (side === 'T' && (cur.tScore == null || sc < cur.tScore)) cur.tScore = sc;
            cur.bySid[sid] = sc;
            roundStartScoreByRn.set(tag.rn, cur);
          }
          if (tr?.current_equip_value != null) {
            recordEconSample(roundEconStartSum, tag.rn, sid, side, tr.current_equip_value, playerEconMidMap, tr?.balance);
          }
        } else if (tag.kind === 'end') {
          if (sid && side) markRoundParticipant(tag.rn, sid);
          const cur = roundEndScoreByRn.get(tag.rn) || { bySid: {} };
          if (tr?.round_win_status != null && cur.roundWinStatus == null) cur.roundWinStatus = tr.round_win_status;
          if (tr?.round_win_reason != null && cur.roundWinReason == null) cur.roundWinReason = tr.round_win_reason;
          if (side && tr?.team_rounds_total != null) {
            const sc = num(tr.team_rounds_total);
            if (side === 'CT' && (cur.ctScore == null || sc > cur.ctScore)) cur.ctScore = sc;
            if (side === 'T' && (cur.tScore == null || sc > cur.tScore)) cur.tScore = sc;
            if (sid && (cur.bySid[sid] == null || sc > cur.bySid[sid])) cur.bySid[sid] = sc;
          }
          roundEndScoreByRn.set(tag.rn, cur);
        }
      }
      // Track latest non-reset scoreboard snapshot within match bounds (covers disconnected players and prevents post-match reset overwrites)
      if (sid && tr?.kills_total != null && (matchEndTickCap <= 0 || tk <= matchEndTickCap)) {
        const prev = scoreboardBySid.get(sid);
        const kTot = num(tr.kills_total);
        const dTot = num(tr.deaths_total);
        const dmgTot = num(tr.damage_total);
        const isServerStatsWipe = Boolean(
          prev &&
          (prev.kills > 0 || prev.deaths > 0 || prev.dmg > 0) &&
          ((kTot === 0 && dTot === 0 && dmgTot === 0) || (dmgTot < prev.dmg && kTot <= prev.kills) || dTot < prev.deaths)
        );
        if (!isServerStatsWipe && (!prev || tk >= prev._tick)) {
          scoreboardBySid.set(sid, {
            _tick: tk,
            side,
            kills: kTot,
            deaths: dTot,
            assists: num(tr.assists_total),
            headshots: tr.headshot_kills_total != null ? num(tr.headshot_kills_total) : null,
            dmg: dmgTot,
            utility_damage: tr.utility_damage_total != null ? num(tr.utility_damage_total) : null,
            enemies_flashed: tr.enemies_flashed_total != null ? num(tr.enemies_flashed_total) : null,
            mvps: tr.mvps != null ? num(tr.mvps) : null,
            team_rounds_total: tr.team_rounds_total != null ? num(tr.team_rounds_total) : null,
          });
        }
      }
      if (finalScoreTickSetFast.has(tk) && sid && side && tr?.team_rounds_total != null) {
        let arr = finalScoreSnapshotsMap.get(tk);
        if (!arr) {
          arr = [];
          finalScoreSnapshotsMap.set(tk, arr);
        }
        const scVal = num(tr.team_rounds_total);
        const existingIdx = arr.findIndex((item) => item.sid === sid);
        if (existingIdx === -1) {
          arr.push({ sid, side, score: scVal });
        } else if (scVal >= arr[existingIdx].score) {
          arr[existingIdx] = { sid, side, score: scVal };
        }
      }
    }

    if (orphanPlayerInfo || uniqueTickNameToSid.size) {
      backfillOrphanPlayerInTickRows(econFallbackRows, { orphanPlayerInfo, uniqueNameToSid: uniqueTickNameToSid });
    }
    for (const tr of econFallbackRows) {
      const tk = num(tr?.tick);
      const sid = sidStr(tr?.steamid);
      const side = sideFromTeamNum(tr?.team_num);
      const tags = tickToRoundNums.get(tk) || [];
      for (const tag of tags) {
        if (sid && side) {
          markRoundParticipant(tag.rn, sid);
          if (tag.kind === 'econ' && !roundTickSideLookup.has(`${tag.rn}:${sid}`)) {
            roundTickSideLookup.set(`${tag.rn}:${sid}`, side);
          }
        }
        if (tag.kind === 'econ') recordEconSample(roundEconFreezeSum, tag.rn, sid, side, tr?.current_equip_value, playerEconFreezeMap, tr?.balance);
        else if (tag.kind === 'mid') recordEconSample(roundEconStartSum, tag.rn, sid, side, tr?.current_equip_value, playerEconMidMap, tr?.balance);
      }
    }

    // Optional lightweight fetch of exact per-round buy spend on freeze_end ticks only (~24-30 ticks)
    const econOnlyTicks = [];
    for (const [tk, tags] of tickToRoundNums.entries()) {
      if (tags.some((tg) => tg.kind === 'econ')) econOnlyTicks.push(tk);
    }
    if (econOnlyTicks.length) {
      try {
        const spendRows = demoparser2.parseTicks(resolvedDem, ['cash_spent_this_round'], econOnlyTicks) || [];
        if (orphanPlayerInfo || uniqueTickNameToSid.size) {
          backfillOrphanPlayerInTickRows(spendRows, { orphanPlayerInfo, uniqueNameToSid: uniqueTickNameToSid });
        }
        for (const sr of spendRows) {
          const tk = num(sr?.tick);
          const sid = sidStr(sr?.steamid);
          if (!sid || sr?.cash_spent_this_round == null || !Number.isFinite(Number(sr.cash_spent_this_round))) continue;
          const spentVal = Math.max(0, Math.round(num(sr.cash_spent_this_round)));
          const tags = tickToRoundNums.get(tk) || [];
          for (const tg of tags) {
            if (tg.kind !== 'econ') continue;
            const rec = playerEconFreezeMap.get(`${tg.rn}:${sid}`);
            if (rec) rec.cash_spent = spentVal;
          }
        }
      } catch {}
    }

    // Attach aggregated round_economy rows preferring freeze_end buy-phase equipment value
    for (const r of rounds) {
      const eCur = roundEconFreezeSum.get(r.round_num) || roundEconStartSum.get(r.round_num);
      if (eCur && eCur.seen) {
        r._econ_by_side = { CT: eCur.CT, T: eCur.T, countCT: eCur.countCT, countT: eCur.countT };
      }
      const pSrc = roundEconFreezeSum.has(r.round_num) ? playerEconFreezeMap : playerEconMidMap;
      const pList = [];
      for (const rec of pSrc.values()) {
        if (rec.round_num === r.round_num) pList.push(rec);
      }
      if (pList.length) r._player_econ = pList;
    }
  }

  // Pick best finalScoreSnapshot (highest combined team score, tie-break latest tick)
  const finalScoreSnapshots = Array.from(finalScoreSnapshotsMap.entries())
    .map(([tick, rows]) => ({ tick, rows }))
    .sort((a, b) => a.tick - b.tick);
  for (const snap of finalScoreSnapshots) {
    let ctMax = null;
    let tMax = null;
    for (const row of snap.rows) {
      if (row.side === 'CT') ctMax = ctMax == null ? row.score : Math.max(ctMax, row.score);
      if (row.side === 'T') tMax = tMax == null ? row.score : Math.max(tMax, row.score);
    }
    if (ctMax != null && tMax != null) {
      const prevSum = finalTickTeamScores ? (finalTickTeamScores.CT + finalTickTeamScores.T) : -1;
      if (ctMax + tMax >= prevSum) {
        finalTickTeamScores = { CT: ctMax, T: tMax, tick: snap.tick };
      }
    }
  }

  // Backfill any missing round.winner_side using round_win_status or team_rounds_total delta from parseTicks
  for (const r of rounds) {
    if (r.winner_side) continue;
    const endSnap = roundEndScoreByRn.get(r.round_num);
    const startSnap = roundStartScoreByRn.get(r.round_num);
    const nextStartSnap = roundStartScoreByRn.get(r.round_num + 1);
    if (endSnap) {
      const fromStatus = sideFromTeamNum(endSnap.roundWinStatus);
      if (fromStatus) {
        r.winner_side = fromStatus;
        if (r.winner == null) r.winner = endSnap.roundWinStatus;
        if (r.reason == null && endSnap.roundWinReason != null) r.reason = endSnap.roundWinReason;
        continue;
      }
      if (startSnap) {
        const ctDelta = endSnap.ctScore != null && startSnap.ctScore != null ? endSnap.ctScore - startSnap.ctScore : 0;
        const tDelta = endSnap.tScore != null && startSnap.tScore != null ? endSnap.tScore - startSnap.tScore : 0;
        if (ctDelta === 1 && tDelta === 0) {
          r.winner_side = 'CT';
          continue;
        }
        if (tDelta === 1 && ctDelta === 0) {
          r.winner_side = 'T';
          continue;
        }
      }
    }
    if (startSnap && nextStartSnap && nextStartSnap.bySid && startSnap.bySid) {
      // Same-half check using persistent SteamIDs across consecutive round starts
      let ctDelta = null;
      let tDelta = null;
      for (const [sid, sVal] of Object.entries(startSnap.bySid)) {
        const nVal = nextStartSnap.bySid[sid];
        const sSide = roundTickSideLookup.get(`${r.round_num}:${sid}`);
        const nSide = roundTickSideLookup.get(`${r.round_num + 1}:${sid}`);
        if (nVal == null || !sSide || sSide !== nSide) continue;
        const d = num(nVal) - num(sVal);
        if (sSide === 'CT') ctDelta = ctDelta == null ? d : Math.max(ctDelta, d);
        else if (sSide === 'T') tDelta = tDelta == null ? d : Math.max(tDelta, d);
      }
      if (ctDelta === 1 && tDelta === 0) r.winner_side = 'CT';
      else if (tDelta === 1 && ctDelta === 0) r.winner_side = 'T';
    }
  }

  for (const k of kills) {
    if (k.round_num != null) {
      if (!k.attacker_side && k.attacker_steamid) k.attacker_side = roundTickSideLookup.get(`${k.round_num}:${k.attacker_steamid}`) || null;
      if (!k.victim_side && k.victim_steamid) k.victim_side = roundTickSideLookup.get(`${k.round_num}:${k.victim_steamid}`) || null;
      if (!k.assister_side && k.assister_steamid) k.assister_side = roundTickSideLookup.get(`${k.round_num}:${k.assister_steamid}`) || null;
      if (k.attacker_steamid) markRoundParticipant(k.round_num, k.attacker_steamid);
      if (k.victim_steamid) markRoundParticipant(k.round_num, k.victim_steamid);
      if (k.assister_steamid) markRoundParticipant(k.round_num, k.assister_steamid);
    }
    ensurePlayer(k.attacker_steamid, k.attacker_name, k.attacker_side);
    ensurePlayer(k.victim_steamid, k.victim_name, k.victim_side);
    ensurePlayer(k.assister_steamid, k.assister_name, k.assister_side);
  }
  for (const d of damages) {
    if (d.round_num != null) {
      if (!d.attacker_side && d.attacker_steamid) d.attacker_side = roundTickSideLookup.get(`${d.round_num}:${d.attacker_steamid}`) || null;
      if (!d.victim_side && d.victim_steamid) d.victim_side = roundTickSideLookup.get(`${d.round_num}:${d.victim_steamid}`) || null;
      if (d.attacker_steamid) markRoundParticipant(d.round_num, d.attacker_steamid);
      if (d.victim_steamid) markRoundParticipant(d.round_num, d.victim_steamid);
    }
    ensurePlayer(d.attacker_steamid, d.attacker_name, d.attacker_side);
    ensurePlayer(d.victim_steamid, d.victim_name, d.victim_side);
  }
  for (const b of blinds) {
    if (b.round_num != null) {
      if (!b.attacker_side && b.attacker_steamid) b.attacker_side = roundTickSideLookup.get(`${b.round_num}:${b.attacker_steamid}`) || null;
      if (!b.victim_side && b.victim_steamid) b.victim_side = roundTickSideLookup.get(`${b.round_num}:${b.victim_steamid}`) || null;
      if (b.attacker_steamid) markRoundParticipant(b.round_num, b.attacker_steamid);
      if (b.victim_steamid) markRoundParticipant(b.round_num, b.victim_steamid);
    }
    ensurePlayer(b.attacker_steamid, b.attacker_name, b.attacker_side);
    ensurePlayer(b.victim_steamid, b.victim_name, b.victim_side);
  }
  for (const s of shots) {
    if (s.round_num != null) {
      if (!s.side && s.steamid) s.side = roundTickSideLookup.get(`${s.round_num}:${s.steamid}`) || null;
      if (s.steamid) markRoundParticipant(s.round_num, s.steamid);
    }
    ensurePlayer(s.steamid, s.name, s.side);
  }

  // Deterministic POV orphan assister recovery: when a client POV demo blanks one player's userinfo
  // on player_death assist slots (assister_steamid/name null), recover >=41 real HP damage or >=0.8s flash assist
  if (orphanPlayerInfo?.steamid) {
    const orphanSid = orphanPlayerInfo.steamid;
    const flashAssWindowTicks = Math.round(5 * tickRate);
    for (const k of kills) {
      if (k.assister_steamid || k.assister_name) continue;
      if (k.round_num == null || !k.attacker_steamid || !k.victim_steamid) continue;
      if (k.attacker_steamid === k.victim_steamid) continue;
      if (k.attacker_steamid === orphanSid || k.victim_steamid === orphanSid) continue;
      if (k.attacker_side && k.victim_side && k.attacker_side === k.victim_side) continue;
      const orphanSide = roundTickSideLookup.get(`${k.round_num}:${orphanSid}`) || sideFromTeamNum(orphanPlayerInfo.team_number) || null;
      if (k.attacker_side && orphanSide && orphanSide !== k.attacker_side) continue;
      if (k.victim_side && orphanSide && orphanSide === k.victim_side) continue;

      let orphanDmgToVictim = 0;
      for (const d of damages) {
        if (d.round_num !== k.round_num) continue;
        if (d.attacker_steamid !== orphanSid || d.victim_steamid !== k.victim_steamid) continue;
        if (d.tick > k.tick) continue;
        orphanDmgToVictim += Math.max(0, num(d.dmg_health_real ?? d.dmg_health));
      }
      const hasFlashAssistMatch = Boolean(
        k.assistedflash &&
        blinds.some((b) =>
          b.round_num === k.round_num &&
          b.attacker_steamid === orphanSid &&
          b.victim_steamid === k.victim_steamid &&
          b.tick <= k.tick &&
          (k.tick - b.tick) <= flashAssWindowTicks &&
          num(b.duration) >= 0.8
        )
      );
      if (orphanDmgToVictim >= 41 || hasFlashAssistMatch) {
        k.assister_steamid = orphanSid;
        k.assister_name = orphanPlayerInfo.name || null;
        k.assister_side = orphanSide || k.attacker_side || null;
        markRoundParticipant(k.round_num, orphanSid);
      }
    }
    killAssists = kills
      .filter((k) => {
        if (!k.assister_steamid || k.assister_steamid === k.victim_steamid || k.assister_steamid === k.attacker_steamid) return false;
        if (k.assister_side && k.victim_side && k.assister_side === k.victim_side) return false;
        return true;
      })
      .map((k) => ({
        tick: k.tick,
        round_num: k.round_num,
        steamid: k.assister_steamid,
        assister_steamid: k.assister_steamid,
        name: k.assister_name || null,
        flash: Boolean(k.assistedflash),
      }));
  }

  for (const m of rawMvps) {
    ensurePlayer(m.user_steamid ?? m.userid_steamid ?? m.steamid, m.user_name ?? m.name, m.user_team_num ?? m.team_num);
  }
  for (const pt of (eventTables.player_team || [])) {
    if (!isLiveTick(pt)) continue;
    ensurePlayer(pt.user_steamid ?? pt.steamid, pt.user_name ?? pt.name, pt.team ?? pt.user_team_num ?? pt.team_num);
  }
  for (const ps of (eventTables.player_spawn || [])) {
    if (!isLiveTick(ps)) continue;
    ensurePlayer(ps.user_steamid ?? ps.steamid, ps.user_name ?? ps.name, ps.teamnum ?? ps.user_team_num ?? ps.team_num);
  }
  for (const pi of playerInfos) {
    ensurePlayer(pi.steamid ?? pi.steam_id, pi.name ?? pi.player_name, pi.team_number ?? pi.team_num);
  }

  // Filter out pure GOTV/spectator entries that never held CT/T side and recorded zero match activity
  const activeSids = new Set();
  for (const key of roundTickSideLookup.keys()) {
    const sidPart = sidStr(String(key).split(':')[1]);
    if (sidPart) activeSids.add(sidPart);
  }
  for (const k of kills) {
    if (k.attacker_steamid) activeSids.add(k.attacker_steamid);
    if (k.victim_steamid) activeSids.add(k.victim_steamid);
    if (k.assister_steamid) activeSids.add(k.assister_steamid);
  }
  for (const d of damages) {
    if (d.attacker_steamid) activeSids.add(d.attacker_steamid);
    if (d.victim_steamid) activeSids.add(d.victim_steamid);
  }
  for (const b of blinds) {
    if (b.attacker_steamid) activeSids.add(b.attacker_steamid);
    if (b.victim_steamid) activeSids.add(b.victim_steamid);
  }
  for (const s of shots) {
    if (s.steamid) activeSids.add(s.steamid);
  }
  for (const b of bomb) {
    if (b.steamid) activeSids.add(b.steamid);
  }
  for (const [sid, p] of Array.from(playerMap.entries())) {
    const sbRow = scoreboardBySid.get(sid);
    const hasSbActivity = Boolean(sbRow && (sbRow.kills > 0 || sbRow.deaths > 0 || sbRow.assists > 0 || sbRow.dmg > 0 || sbRow.mvps > 0));
    if (!p.sidesSeen.length && !activeSids.has(sid) && !hasSbActivity) {
      playerMap.delete(sid);
    }
  }

  // Per-player & per-round stats
  const perRoundStats = new Map(); // `${rn}:${sid}` -> stats obj
  const roundEventsByNum = new Map();
  const getRoundPlayerStats = (rn, sid) => {
    const key = `${rn}:${sid}`;
    let st = perRoundStats.get(key);
    if (!st) {
      st = {
        kills: 0,
        deaths: 0,
        assists: 0,
        headshot_kills: 0,
        trade_kills: 0,
        opening_kills: 0,
        opening_deaths: 0,
        damage_dealt: 0,
        damage_received: 0,
        flash_assists: 0,
        shots: 0,
        shots_by_weapon: {},
      };
      perRoundStats.set(key, st);
    }
    return st;
  };

  const pushRoundEvent = (rn, ev) => {
    if (rn == null) return;
    let list = roundEventsByNum.get(rn);
    if (!list) {
      list = [];
      roundEventsByNum.set(rn, list);
    }
    list.push(ev);
  };

  for (const k of kills) {
    if (k.round_num == null) continue;
    const isSelfKill = Boolean(k.attacker_steamid && k.attacker_steamid === k.victim_steamid);
    const isSameTeamKill = Boolean(
      !isSelfKill &&
      (k.teamkill === true ||
        (k.attacker_steamid &&
          k.victim_steamid &&
          k.attacker_side &&
          k.victim_side &&
          k.attacker_side === k.victim_side))
    );
    const creditedKill = Boolean(k.attacker_steamid && !isSelfKill && !isSameTeamKill);
    if (creditedKill) {
      const st = getRoundPlayerStats(k.round_num, k.attacker_steamid);
      st.kills += 1;
      if (k.headshot) st.headshot_kills += 1;
      if (k.is_trade) st.trade_kills += 1;
    }
    if (k.victim_steamid) {
      const vst = getRoundPlayerStats(k.round_num, k.victim_steamid);
      vst.deaths += 1;
    }
    if (
      k.assister_steamid &&
      k.assister_steamid !== k.victim_steamid &&
      k.assister_steamid !== k.attacker_steamid &&
      (!k.assister_side || !k.victim_side || k.assister_side !== k.victim_side)
    ) {
      const ast = getRoundPlayerStats(k.round_num, k.assister_steamid);
      ast.assists += 1;
      if (k.assistedflash) ast.flash_assists += 1;
    }
    pushRoundEvent(k.round_num, {
      type: 'kill',
      tick: k.tick,
      attacker_id: k.attacker_steamid ? `steam:${k.attacker_steamid}` : null,
      victim_id: k.victim_steamid ? `steam:${k.victim_steamid}` : null,
      assister_id: k.assister_steamid ? `steam:${k.assister_steamid}` : null,
      weapon: k.weapon,
      headshot: k.headshot,
      is_trade: k.is_trade,
      attacker_side: k.attacker_side,
      victim_side: k.victim_side,
      hitgroup: k.hitgroup,
      credits_player_kill_stat: creditedKill,
      teamkill: isSameTeamKill,
      elimination_kind: creditedKill
        ? 'player_kill'
        : isSelfKill
          ? 'self_elimination'
          : isSameTeamKill
            ? 'teamkill'
            : 'environmental_or_unattributed',
    });
  }

  for (const r of rounds) {
    if (r.is_knife_round) continue;
    const evs = (roundEventsByNum.get(r.round_num) || [])
      .filter((e) => e.type === 'kill' && e.credits_player_kill_stat)
      .sort((a, b) => num(a.tick) - num(b.tick));
    if (evs.length) {
      const firstKill = evs[0];
      if (firstKill.attacker_id) {
        const sid = firstKill.attacker_id.replace(/^steam:/, '');
        getRoundPlayerStats(r.round_num, sid).opening_kills += 1;
      }
      if (firstKill.victim_id) {
        const sid = firstKill.victim_id.replace(/^steam:/, '');
        getRoundPlayerStats(r.round_num, sid).opening_deaths += 1;
      }
    }
  }

  for (const d of damages) {
    if (d.round_num == null) continue;
    const enemyDamage = Boolean(d.attacker_steamid && d.attacker_steamid !== d.victim_steamid && (!d.attacker_side || !d.victim_side || d.attacker_side !== d.victim_side));
    if (enemyDamage) {
      getRoundPlayerStats(d.round_num, d.attacker_steamid).damage_dealt += d.dmg_health;
    }
    if (d.victim_steamid) {
      getRoundPlayerStats(d.round_num, d.victim_steamid).damage_received += d.dmg_health;
    }
    pushRoundEvent(d.round_num, {
      type: 'damage',
      tick: d.tick,
      attacker_id: d.attacker_steamid ? `steam:${d.attacker_steamid}` : null,
      victim_id: d.victim_steamid ? `steam:${d.victim_steamid}` : null,
      weapon: d.weapon,
      damage_health: d.dmg_health,
      damage_armor: d.dmg_armor,
      hitgroup: d.hitgroup,
      attacker_side: d.attacker_side,
      victim_side: d.victim_side,
    });
  }

  for (const b of blinds) {
    if (b.round_num == null) continue;
    pushRoundEvent(b.round_num, {
      type: 'blind',
      tick: b.tick,
      attacker_id: b.attacker_steamid ? `steam:${b.attacker_steamid}` : null,
      victim_id: b.victim_steamid ? `steam:${b.victim_steamid}` : null,
      duration_seconds: b.duration,
      attacker_side: b.attacker_side,
      victim_side: b.victim_side,
    });
  }

  for (const b of bomb) {
    if (b.round_num == null) continue;
    pushRoundEvent(b.round_num, {
      type: 'bomb',
      tick: b.tick,
      event: b.event,
      player_id: b.steamid ? `steam:${b.steamid}` : null,
      bombsite: b.bombsite,
    });
  }

  for (const s of shots) {
    if (s.round_num == null || !s.steamid) continue;
    const st = getRoundPlayerStats(s.round_num, s.steamid);
    st.shots += 1;
    const w = String(s.weapon || 'unknown');
    st.shots_by_weapon[w] = (st.shots_by_weapon[w] || 0) + 1;
  }

  const mvpCounts = new Map();
  for (const m of rawMvps) {
    const rn = findRoundNumForTick(m.tick, m.total_rounds_played);
    if (rn != null && liveRoundNums.size && !liveRoundNums.has(rn)) continue;
    const mSid = sidStr(m.user_steamid ?? m.userid_steamid ?? m.steamid);
    if (mSid) mvpCounts.set(mSid, (mvpCounts.get(mSid) || 0) + 1);
  }

  const utilWeaponRe = /hegrenade|inferno|molotov|incgrenade|flashbang|smokegrenade|decoy/i;
  const maxObservedTrps = [...rawDeaths, ...rawHurts, ...rawFires]
    .reduce((mx, ev) => (ev?.total_rounds_played != null ? Math.max(mx, num(ev.total_rounds_played) + 1) : mx), 0);
  const effectiveMatchRounds = Math.max(1, liveRoundNums.size || rounds.length || maxObservedTrps || 1);

  const statsRows = [];
  for (const [sid, person] of playerMap.entries()) {
    let totalKills = 0;
    let totalDeaths = 0;
    let totalAssists = 0;
    let totalHs = 0;
    let totalDmg = 0;
    let totalUd = 0;
    let totalEf = 0;
    let totalOpen = 0;
    let totalOpenDeaths = 0;
    let totalTrade = 0;
    let totalFlashAssists = 0;
    let roundsPlayed = 0;
    let kastRounds = 0;

    for (const r of rounds) {
      if (r.is_knife_round) continue;
      if (
        roundHasSideSnapshot.has(r.round_num) &&
        !roundTickSideLookup.has(`${r.round_num}:${sid}`) &&
        !roundParticipants.get(r.round_num)?.has(sid)
      ) {
        continue;
      }
      roundsPlayed += 1;
      const st = perRoundStats.get(`${r.round_num}:${sid}`);
      if (st) {
        totalKills += st.kills;
        totalDeaths += st.deaths;
        totalAssists += st.assists;
        totalHs += st.headshot_kills;
        totalDmg += st.damage_dealt;
        totalOpen += st.opening_kills;
        totalOpenDeaths += st.opening_deaths;
        totalTrade += st.trade_kills;
        totalFlashAssists += st.flash_assists;
      }
      const survived = !st || st.deaths === 0;
      const traded = Boolean(
        st &&
          st.deaths > 0 &&
          kills.some((k) => {
            if (k.round_num !== r.round_num || k.victim_steamid !== sid) return false;
            if (!k.attacker_steamid || k.attacker_steamid === sid || k.teamkill === true) return false;
            if (k.attacker_side && k.victim_side && k.attacker_side === k.victim_side) return false;
            return kills.some((k2) => {
              if (k2.round_num !== r.round_num || k2.victim_steamid !== k.attacker_steamid) return false;
              if (!k2.attacker_steamid || k2.attacker_steamid === sid || k2.attacker_steamid === k2.victim_steamid || k2.teamkill === true) return false;
              if (k2.attacker_side && k2.victim_side && k2.attacker_side === k2.victim_side) return false;
              if (k2.attacker_side && k.victim_side && k2.attacker_side !== k.victim_side) return false;
              const dt = num(k2.tick) - num(k.tick);
              return dt >= 0 && dt <= tradeWindowTicks;
            });
          })
      );
      if ((st && (st.kills > 0 || st.assists > 0)) || survived || traded) {
        kastRounds += 1;
      }
    }

    // Direct event-table fallback: guarantees K/D/A/HS%/DMG/ADR never drop to 0 when rounds/round_num are missing
    if (!rounds.length || perRoundStats.size === 0) {
      for (const k of kills) {
        if (liveRoundNums.size && k.round_num != null && !liveRoundNums.has(k.round_num)) continue;
        const isSelfKill = Boolean(k.attacker_steamid && k.attacker_steamid === k.victim_steamid);
        const isSameTeamKill = Boolean(
          !isSelfKill &&
          (k.teamkill === true ||
            (k.attacker_steamid &&
              k.victim_steamid &&
              k.attacker_side &&
              k.victim_side &&
              k.attacker_side === k.victim_side))
        );
        const creditedKill = Boolean(k.attacker_steamid && !isSelfKill && !isSameTeamKill);
        if (creditedKill && k.attacker_steamid === sid) {
          totalKills += 1;
          if (k.headshot) totalHs += 1;
          if (k.is_trade) totalTrade += 1;
        }
        if (k.victim_steamid === sid) {
          totalDeaths += 1;
        }
        if (
          k.assister_steamid === sid &&
          k.assister_steamid !== k.victim_steamid &&
          k.assister_steamid !== k.attacker_steamid &&
          (!k.assister_side || !k.victim_side || k.assister_side !== k.victim_side)
        ) {
          totalAssists += 1;
          if (k.assistedflash) totalFlashAssists += 1;
        }
      }
      for (const d of damages) {
        if (liveRoundNums.size && d.round_num != null && !liveRoundNums.has(d.round_num)) continue;
        if (d.attacker_steamid === sid && d.attacker_steamid !== d.victim_steamid && d.teamkill !== true && (!d.attacker_side || !d.victim_side || d.attacker_side !== d.victim_side)) {
          totalDmg += d.dmg_health;
        }
      }
    }

    for (const d of damages) {
      if (liveRoundNums.size && d.round_num != null && !liveRoundNums.has(d.round_num)) continue;
      if (d.attacker_steamid === sid && d.attacker_steamid !== d.victim_steamid && d.teamkill !== true && (!d.attacker_side || !d.victim_side || d.attacker_side !== d.victim_side) && utilWeaponRe.test(String(d.weapon || ''))) {
        totalUd += d.dmg_health;
      }
    }
    for (const b of blinds) {
      if (liveRoundNums.size && b.round_num != null && !liveRoundNums.has(b.round_num)) continue;
      if (b.attacker_steamid === sid && b.attacker_steamid !== b.victim_steamid && (!b.attacker_side || !b.victim_side || b.attacker_side !== b.victim_side) && b.duration >= 0.45) {
        totalEf += 1;
      }
    }

    let tkAndSuicideCount = 0;
    for (const k of kills) {
      if (liveRoundNums.size && k.round_num != null && !liveRoundNums.has(k.round_num)) continue;
      const kIsSelf = Boolean(k.attacker_steamid && k.attacker_steamid === k.victim_steamid);
      const kIsEnvSelf = kIsSelf && isEnvironmentalWeapon(k.weapon);
      const kIsTk = Boolean(
        !kIsSelf &&
        (k.teamkill === true ||
          (k.attacker_steamid && k.victim_steamid && k.attacker_side && k.victim_side && k.attacker_side === k.victim_side))
      );
      if ((kIsTk || (kIsSelf && !kIsEnvSelf)) && k.attacker_steamid === sid) {
        tkAndSuicideCount += 1;
      }
    }

    const hasKnownRoundParticipation = roundHasSideSnapshot.size > 0 && rounds.some((r) => !r.is_knife_round);
    const reportedRounds = hasKnownRoundParticipation ? roundsPlayed : (roundsPlayed || effectiveMatchRounds);
    const sbRaw = scoreboardBySid.get(sid);
    const sbBase = scoreboardBaselineBySid.get(sid);
    const hasKnifeRound = rounds.some((r) => r.is_knife_round);
    const subBase = (val, baseVal) => {
      if (val == null) return null;
      const v = num(val);
      const b = baseVal != null ? num(baseVal) : 0;
      return b > 0 && v >= b ? Math.max(0, v - b) : Math.max(0, v);
    };
    const sbSignedKills = sbRaw && sbRaw.kills != null
      ? (() => {
          const v = num(sbRaw.kills);
          const b = sbBase?.kills != null ? num(sbBase.kills) : 0;
          return b > 0 && v >= b - tkAndSuicideCount ? v - b : v;
        })()
      : null;
    const sb = sbRaw
      ? {
          ...sbRaw,
          kills: subBase(sbRaw.kills, sbBase?.kills),
          deaths: subBase(sbRaw.deaths, sbBase?.deaths),
          assists: subBase(sbRaw.assists, sbBase?.assists),
          headshots: sbRaw.headshots != null ? subBase(sbRaw.headshots, sbBase?.headshots) : null,
          dmg: subBase(sbRaw.dmg, sbBase?.dmg),
          utility_damage: sbRaw.utility_damage != null ? subBase(sbRaw.utility_damage, sbBase?.utility_damage) : null,
          enemies_flashed: sbRaw.enemies_flashed != null ? subBase(sbRaw.enemies_flashed, sbBase?.enemies_flashed) : null,
          mvps: sbRaw.mvps != null ? subBase(sbRaw.mvps, sbBase?.mvps) : null,
        }
      : null;
    // Cap damage at 100 HP per victim per live round to match CS2 Tab scoreboard and avoid false reconnect-wipe detection from AWP/overkill hits
    let cappedEventDmg = 0;
    const roundVictimDmg = new Map();
    for (const d of damages) {
      if (liveRoundNums.size && d.round_num != null && !liveRoundNums.has(d.round_num)) continue;
      if (d.attacker_steamid === sid && d.attacker_steamid !== d.victim_steamid && d.teamkill !== true && (!d.attacker_side || !d.victim_side || d.attacker_side !== d.victim_side)) {
        const hitDmg = Math.max(0, num(d.dmg_health_real ?? d.dmg_health));
        if (d.round_num != null && d.victim_steamid) {
          const key = `${d.round_num}:${d.victim_steamid}`;
          const prev = roundVictimDmg.get(key) || 0;
          roundVictimDmg.set(key, Math.min(100, prev + hitDmg));
        } else {
          cappedEventDmg += Math.min(100, hitDmg);
        }
      }
    }
    for (const v of roundVictimDmg.values()) cappedEventDmg += v;
    const {
      sbValid,
      finalKills,
      finalDeaths,
    } = reconcileScoreboardKills({
      totalKills,
      totalDeaths,
      cappedEventDmg,
      tkAndSuicideCount,
      sb,
      sbSignedKills,
      sbBase,
      hasKnifeRound,
      liveStartTick,
    });
    const finalAssists = sbValid ? sb.assists : totalAssists;
    const finalHs = sbValid && sb.headshots != null ? Math.min(finalKills, sb.headshots) : totalHs;
    const finalDmg = sbValid && sb.dmg > 0 ? sb.dmg : Math.round(totalDmg);
    const finalUd = sbValid && sb.utility_damage != null ? sb.utility_damage : Math.round(totalUd);
    const finalEf = sbValid && sb.enemies_flashed != null ? sb.enemies_flashed : totalEf;
    const finalMvps = sbValid && sb.mvps != null ? sb.mvps : (mvpCounts.get(sid) || 0);

    statsRows.push({
      steamid: sid,
      name: person.displayName || sid,
      rounds_played: reportedRounds,
      kills: finalKills,
      deaths: finalDeaths,
      assists: finalAssists,
      headshots: finalHs,
      hs_percent: finalKills > 0 ? Math.min(100, Math.round((finalHs / finalKills) * 100)) : null,
      dmg: Math.round(finalDmg),
      adr: reportedRounds > 0 ? Math.round((finalDmg / reportedRounds) * 10) / 10 : null,
      utility_damage: Math.round(finalUd),
      enemies_flashed: finalEf,
      mvps: finalMvps,
      opening_kills: totalOpen,
      opening_deaths: totalOpenDeaths,
      trade_kills: totalTrade,
      flash_assists: totalFlashAssists,
      kast: kills.length > 0 && reportedRounds > 0 ? Math.min(100, Math.round((kastRounds / reportedRounds) * 100)) : null,
    });
  }

  const itemEvents = (eventTables.item_purchase || [])
    .filter(isLiveTick)
    .map((p) => ({
      tick: Math.max(0, Math.round(num(p.tick))),
      round_num: findRoundNumForTick(p.tick, p.total_rounds_played),
      steamid: sidStr(p.user_steamid ?? p.steamid ?? p.userid_steamid),
      item_name: p.weapon || p.item_name || p.item || null,
      price: p.cost != null ? Math.max(0, Math.round(num(p.cost))) : (p.price != null ? Math.max(0, Math.round(num(p.price))) : null),
    }))
    .filter((p) => p.steamid && p.item_name);

  const roundEconomyRows = [];
  const playerEconomyRows = [];
  for (const r of rounds) {
    if (r._econ_by_side) {
      for (const s of ['CT', 'T']) {
        if (r._econ_by_side[s] != null) {
          const pCount = s === 'CT' ? r._econ_by_side.countCT : r._econ_by_side.countT;
          roundEconomyRows.push({
            round_num: r.round_num,
            side: s,
            equipment_value: r._econ_by_side[s],
            ...(pCount > 0 ? { player_count: pCount } : {}),
          });
        }
      }
    }
    if (Array.isArray(r._player_econ) && r._player_econ.length) {
      for (const pe of r._player_econ) {
        playerEconomyRows.push(pe);
      }
    }
  }

  const liveBallisticShots = filterLiveBallisticShots(shots, rounds);
  const playerIdsForTicks = Array.from(playerMap.keys());
  const combatTickTargets = collectLiveCombatTickTargets({
    shots: liveBallisticShots,
    damages,
    kills,
    rounds,
    tickRate,
  });
  let playerTicks = [];
  let replaySnapshots = [];
  let replaySamplingMeta = {
    requested: Boolean(includeReplaySnapshots),
    adaptive_hz: Boolean(adaptiveReplayHz),
    base_interval_ticks: adaptiveReplayHz ? REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS : REPLAY_BASE_INTERVAL_TICKS,
    event_interval_ticks: adaptiveReplayHz ? REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS : REPLAY_EVENT_INTERVAL_TICKS,
    combat_interval_ticks: adaptiveReplayHz ? REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS : null,
    utility_interval_ticks: adaptiveReplayHz ? REPLAY_ADAPTIVE_UTILITY_INTERVAL_TICKS : null,
    quiet_interval_ticks: adaptiveReplayHz ? REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS : null,
    freeze_interval_ticks: adaptiveReplayHz ? REPLAY_ADAPTIVE_FREEZE_INTERVAL_TICKS : null,
    event_window_sampling: 'none',
    adaptive_stats: null,
  };

  let replayPlan = null;
  if (includeReplaySnapshots) {
    // Fast path: merge combat + replay tick extraction into ONE parseTicks pass
    // when adaptive replay doesn't depend on pre-extracted playerTicks (close-fire radius fallback uses shots/kills/damages directly).
    const preliminaryPlan = adaptiveReplayHz
      ? collectAdaptiveReplayTickTargets({
          shots: liveBallisticShots,
          damages,
          kills,
          bomb,
          blinds,
          grenades,
          grenadeThrows,
          smokes,
          fires,
          playerPositions: [],
          rounds,
          tickRate,
          combatIntervalTicks: REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS,
          utilityIntervalTicks: REPLAY_ADAPTIVE_UTILITY_INTERVAL_TICKS,
          quietIntervalTicks: REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS,
          freezeIntervalTicks: REPLAY_ADAPTIVE_FREEZE_INTERVAL_TICKS,
          combatWindowSec: REPLAY_ADAPTIVE_COMBAT_WINDOW_SEC,
          utilityWindowSec: REPLAY_ADAPTIVE_UTILITY_WINDOW_SEC,
          closeFireRadius: REPLAY_ADAPTIVE_CLOSE_FIRE_RADIUS,
          maxTicks: MAX_ADAPTIVE_REPLAY_TICK_TARGETS,
        })
      : collectReplaySnapshotTickTargets({
          kills,
          bomb,
          rounds,
          tickRate,
          baseIntervalTicks: REPLAY_BASE_INTERVAL_TICKS,
          eventIntervalTicks: REPLAY_EVENT_INTERVAL_TICKS,
          eventWindowSec: REPLAY_EVENT_WINDOW_SEC,
          maxTicks: MAX_REPLAY_TICK_TARGETS,
        });
    replayPlan = preliminaryPlan;
    replaySamplingMeta = {
      requested: true,
      adaptive_hz: Boolean(replayPlan.adaptiveHz),
      base_interval_ticks: replayPlan.baseIntervalTicks,
      event_interval_ticks: replayPlan.eventIntervalTicks,
      combat_interval_ticks: replayPlan.adaptiveHz ? replayPlan.combatIntervalTicks : null,
      utility_interval_ticks: replayPlan.adaptiveHz ? replayPlan.utilityIntervalTicks : null,
      quiet_interval_ticks: replayPlan.adaptiveHz ? replayPlan.quietIntervalTicks : null,
      freeze_interval_ticks: replayPlan.adaptiveHz ? replayPlan.freezeIntervalTicks : null,
      event_window_sampling: replayPlan.eventWindowSampling,
      adaptive_stats: replayPlan.stats || null,
    };

    const combatSet = new Set(combatTickTargets.map((t) => Math.round(Number(t))).filter((t) => Number.isFinite(t) && t > 0));
    const replaySet = new Set((replayPlan.ticks || []).map((t) => Math.round(Number(t))).filter((t) => Number.isFinite(t) && t >= 0));
    const mergedTickSet = new Set([...combatSet, ...replaySet]);
    const mergedTargets = Array.from(mergedTickSet).sort((a, b) => a - b);

    if (mergedTargets.length) {
      emitProgress('decoding', 92, 'در حال استخراج یکپارچهٔ بردار حرکت و فریم‌های بازپخش ۲بعدی...');
      const uniqueNameToSid = buildUniquePlayerNameMap([...playerInfos, ...Array.from(playerMap.values())]);
      const baseCombinedAttempts = [
        ['X', 'Y', 'Z', 'velocity_X', 'velocity_Y', 'velocity_Z', 'pitch', 'yaw', 'is_scoped', 'duck_amount', 'active_weapon_name', 'is_alive', 'health', 'armor_value', 'balance', 'current_equip_value'],
        ['X', 'Y', 'Z', 'velocity_X', 'velocity_Y', 'velocity_Z', 'pitch', 'yaw', 'is_scoped', 'duck_amount', 'active_weapon_name', 'is_alive', 'health', 'armor', 'balance', 'current_equip_value'],
        ['X', 'Y', 'Z', 'velocity_X', 'velocity_Y', 'velocity_Z', 'pitch', 'yaw', 'is_scoped', 'duck_amount', 'active_weapon_name', 'is_alive', 'health', 'balance', 'current_equip_value'],
        ['X', 'Y', 'Z', 'velocity_X', 'velocity_Y', 'velocity_Z', 'pitch', 'yaw', 'is_alive', 'health', 'active_weapon_name'],
        ['X', 'Y', 'Z', 'pitch', 'yaw', 'is_alive'],
      ];
      const needsOrphanBypass = Boolean(orphanPlayerInfo?.steamid);
      const combinedPropAttempts = needsOrphanBypass
        ? [...baseCombinedAttempts.map((p) => ['name', 'team_num', ...p]), ...baseCombinedAttempts]
        : baseCombinedAttempts;
      // Do NOT filter parseTicks by steamid when a POV orphan player has steamid='0'/null,
      // otherwise demoparser2 silently omits that player from every 2D radar frame and combat tick.
      const playerFilter = (!needsOrphanBypass && Array.isArray(playerIdsForTicks) && playerIdsForTicks.length)
        ? playerIdsForTicks
        : undefined;
      let mergedRows = null;
      let mergedErr = null;
      for (const props of combinedPropAttempts) {
        try {
          mergedRows = demoparser2.parseTicks(resolvedDem, props, mergedTargets, playerFilter) || [];
          mergedErr = null;
          break;
        } catch (err) {
          mergedErr = err;
        }
      }
      if (!mergedErr && Array.isArray(mergedRows)) {
        if (needsOrphanBypass || uniqueNameToSid.size) {
          backfillOrphanPlayerInTickRows(mergedRows, { orphanPlayerInfo, uniqueNameToSid });
        }
        const seenCombat = new Set();
        const seenReplay = new Set();
        const isLiveRn = (rn) => !liveRoundNums.size || liveRoundNums.has(rn);
        for (let i = 0; i < mergedRows.length; i++) {
          const raw = mergedRows[i];
          if (!raw || raw.is_warmup_period === true || raw.is_warmup_period === 1) continue;
          const tk = Math.round(num(raw.tick));
          const inCombat = combatSet.has(tk);
          const inReplay = replaySet.has(tk);
          if (!inCombat && !inReplay) continue;
          const rn = findRoundNumForTick(raw.tick, raw.total_rounds_played);
          if (rn != null && !isLiveRn(rn)) continue;
          const norm = normalizePlayerTickRow(raw, rn);
          if (!norm) continue;
          const dedupKey = `${norm.steamid}:${norm.tick}`;
          if (inCombat && norm.alive !== false && !seenCombat.has(dedupKey)) {
            seenCombat.add(dedupKey);
            playerTicks.push(norm);
          }
          if (inReplay && !seenReplay.has(dedupKey)) {
            seenReplay.add(dedupKey);
            replaySnapshots.push({
              tick: norm.tick,
              round_num: norm.round_num,
              steamid: norm.steamid,
              x: norm.x,
              y: norm.y,
              z: norm.z,
              yaw: norm.yaw,
              pitch: norm.pitch,
              health: norm.health ?? null,
              armor: norm.armor ?? null,
              alive: typeof norm.alive === 'boolean' ? norm.alive : null,
              active_weapon: norm.active_weapon ?? null,
              balance: norm.balance ?? null,
              current_equip_value: norm.current_equip_value ?? null,
            });
          }
        }
        mergedRows = null;
      } else {
        // Fallback to separate passes if combined attempt failed unexpectedly
        if (combatTickTargets.length) {
          const tickExtract = extractCombatPlayerTicks(resolvedDem, combatTickTargets, {
            findRoundNumForTick,
            isLiveRoundNum: (rn) => !liveRoundNums.size || liveRoundNums.has(rn),
            wantedPlayers: playerIdsForTicks,
            orphanPlayerInfo,
            uniqueNameToSid,
            warnings,
          });
          playerTicks = tickExtract.playerTicks;
        }
        if (replayPlan.ticks.length) {
          const replayExtract = extractReplaySnapshots(resolvedDem, replayPlan.ticks, {
            findRoundNumForTick,
            isLiveRoundNum: (rn) => !liveRoundNums.size || liveRoundNums.has(rn),
            wantedPlayers: playerIdsForTicks,
            orphanPlayerInfo,
            uniqueNameToSid,
            warnings,
          });
          replaySnapshots = replayExtract.replaySnapshots;
        }
      }
    }
  } else if (combatTickTargets.length) {
    emitProgress('decoding', 92, 'در حال استخراج بردار حرکت و زاویه دید تیک‌های درگیری...');
    const uniqueNameToSid = buildUniquePlayerNameMap([...playerInfos, ...Array.from(playerMap.values())]);
    const tickExtract = extractCombatPlayerTicks(resolvedDem, combatTickTargets, {
      findRoundNumForTick,
      isLiveRoundNum: (rn) => !liveRoundNums.size || liveRoundNums.has(rn),
      wantedPlayers: playerIdsForTicks,
      orphanPlayerInfo,
      uniqueNameToSid,
      warnings,
    });
    playerTicks = tickExtract.playerTicks;
  }

  emitProgress('generating', 25, 'در حال ساخت فایل شواهد عمیق deep.json و فایل خلاصه overview.json...');

  const datasets = {
    players: Array.from(playerMap.values()).map((p) => ({
      steamid: p.steamid,
      name: p.displayName || p.steamid,
      side: p.sidesSeen[0] || null,
      names_seen: p.namesSeen,
      sides_seen: p.sidesSeen,
    })),
    stats: statsRows,
    rounds,
    kills,
    damages,
    kill_assists: killAssists,
    blinds,
    shots,
    ballistic_shots: liveBallisticShots,
    player_ticks: playerTicks,
    replay_snapshots: replaySnapshots,
    replay_sampling: replaySamplingMeta,
    bomb,
    fires,
    smokes,
    grenades,
    grenade_throws: grenadeThrows,
    death_inventories: deathInventories,
    alive_inventories_at_death: aliveInventoriesAtDeath,
    item_events: itemEvents,
    round_economy: roundEconomyRows,
    player_economy: playerEconomyRows,
  };

  let ctWins = rounds.filter((r) => !r.is_knife_round && r.winner_side === 'CT').length;
  let tWins = rounds.filter((r) => !r.is_knife_round && r.winner_side === 'T').length;
  if (ctWins === 0 && tWins === 0 && finalTickTeamScores && (finalTickTeamScores.CT > 0 || finalTickTeamScores.T > 0)) {
    ctWins = finalTickTeamScores.CT || 0;
    tWins = finalTickTeamScores.T || 0;
  }
  const nowIso = new Date().toISOString();
  const parserVersion = 'demoparser2-0.42.3';

  return {
    resolvedDem,
    header,
    tickRate,
    datasets,
    eventTables,
    eventCounts,
    availableEvents,
    eventAvailability: {
      player_blind: playerBlindReconstructed ? true : (availableEvents.length ? availableSet.has('player_blind') : null),
      player_blind_inferred: playerBlindReconstructed,
      flashbang_detonate: availableEvents.length ? availableSet.has('flashbang_detonate') : null,
    },
    eventDetonations: {
      flashes: flashDetonations,
      hes: heDetonations,
      decoys: decoyDetonations,
    },
    roundTickSideLookup,
    roundsWithTickSideData: roundHasSideSnapshot,
    roundParticipants,
    roundStartScoreByRn,
    roundEndScoreByRn,
    finalScoreSnapshots,
    finalTickTeamScores,
    statsRows,
    mvpCounts,
    playerMap,
    ctWins,
    tWins,
    warnings,
    nowIso,
    parserVersion,
    elapsedSeconds: Math.round(((Date.now() - started) / 1000) * 100) / 100,
  };
}

function buildPlayerCoachingMetrics(player, roundDataReliable) {
  const stats = player?.stats || {};
  const metrics = [];
  const asNumber = (value) => value == null || !Number.isFinite(Number(value)) ? null : Number(value);
  const add = (name, numerator, denominator, unit, formula, decimals = 3, explicitLimitation = null, opts = {}) => {
    const scope = opts.scope || 'match_aggregate';
    const minEligibleSample = opts.minEligibleSample != null ? opts.minEligibleSample : 3;
    const n = asNumber(numerator);
    const d = asNumber(denominator);
    const sampleSize = d != null && d >= 0 ? Math.floor(d) : null;
    let status = 'available';
    let value = null;
    let limitation = explicitLimitation;
    if (n == null || d == null || d <= 0) {
      status = 'unavailable';
      limitation ||= 'Missing value or zero denominator.';
    } else {
      const scaled = (n / d) * (unit === 'percent' ? 100 : 1);
      value = Math.round(scaled * (10 ** decimals)) / (10 ** decimals);
      if ((sampleSize != null && sampleSize < 10) || limitation) {
        status = 'limited';
        limitation ||= 'Small sample (<10); review only.';
      }
    }
    const confidence = status === 'available'
      ? (sampleSize != null && sampleSize >= 20 ? 'high' : 'moderate')
      : 'low';
    const eligible = value != null && d != null && d > 0 && status !== 'unavailable' &&
      (sampleSize == null || sampleSize >= minEligibleSample) && !opts.forceIneligible;
    metrics.push({
      name,
      value,
      numerator: n,
      denominator: d,
      unit,
      formula,
      sample_size: sampleSize,
      status,
      confidence,
      evidence_scope: scope,
      eligible_for_coaching: eligible,
      limitation,
    });
  };

  const { kills, deaths, rounds_played: rounds, assists, damage_dealt: damage,
    headshot_kills: headshots, opening_kills: openingKills, opening_deaths: openingDeaths,
    untraded_deaths: untraded, utility_damage: utilityDamage } = stats;
  add('kd_ratio', kills, deaths, 'ratio', 'kills/deaths');
  add('kills_per_round', kills, rounds, 'per_round', 'kills/rounds');
  add('deaths_per_round', deaths, rounds, 'per_round', 'deaths/rounds');
  add('assists_per_round', assists, rounds, 'per_round', 'assists/rounds');
  add('headshot_kill_pct', headshots, kills, 'percent', 'hs/kills*100', 1);
  add('damage_per_round', damage, rounds, 'per_round', 'dmg/rounds', 1);
  if (roundDataReliable && openingKills != null && openingDeaths != null) {
    const openingTotal = (asNumber(openingKills) || 0) + (asNumber(openingDeaths) || 0);
    add('opening_duel_win_pct', openingKills, openingTotal, 'percent',
      'ok/(ok+od)*100', 1,
      openingTotal < 10 ? 'Small opening-duel sample.' : null,
      { minEligibleSample: 3 });
  } else {
    add('opening_duel_win_pct', null, null, 'percent',
      'ok/(ok+od)*100', 1,
      'Unreliable round/event timing.', { forceIneligible: true });
  }
  if (roundDataReliable) {
    add('untraded_death_pct', untraded, deaths, 'percent', 'untraded/deaths*100', 1, null, { minEligibleSample: 4 });
  } else {
    add('untraded_death_pct', null, null, 'percent', 'untraded/deaths*100', 1,
      'Unreliable round/event timing.', { forceIneligible: true });
  }
  const rn = asNumber(rounds);
  const dn = asNumber(deaths);
  if (rn != null && dn != null && dn >= 0 && dn <= rn) {
    add('round_survival_pct', rn - dn, rn, 'percent',
      '(rounds-deaths)/rounds*100', 1,
      'Assumes <=1 death per round.');
  }
  add('utility_damage_per_round', utilityDamage, rounds, 'damage_per_round',
    'util_dmg/rounds', 1);

  // Phase 1 v1.2.0 tactical & side-split derived metrics (emitted only when underlying section is present)
  const tac = player?.tactical_metrics;
  if (tac && tac.status !== 'unavailable') {
    if (tac.clutches && typeof tac.clutches === 'object') {
      add('clutch_win_pct', tac.clutches.wins, tac.clutches.attempts, 'percent',
        'clutch_wins/attempts*100', 1, null, { scope: 'tactical_aggregate', minEligibleSample: 2 });
    }
    if (tac.early_deaths_under_20s != null && roundDataReliable) {
      add('early_death_pct', tac.early_deaths_under_20s, deaths, 'percent',
        'early_deaths/deaths*100', 1, null, { scope: 'tactical_aggregate', minEligibleSample: 4 });
    }
  }
  const util = player?.utility_summary;
  if (util && util.status !== 'unavailable') {
    const eb = asNumber(util.enemy_blinds) || 0;
    const tb = asNumber(util.team_blinds) || 0;
    const sb = asNumber(util.self_blinds) || 0;
    const totalBlinds = util.enemy_blinds != null || util.team_blinds != null || util.self_blinds != null ? eb + tb + sb : null;
    if (totalBlinds != null) {
      add('friendly_blind_pct', tb + sb, totalBlinds, 'percent',
        '(team+self)/blinds*100', 1, null, { scope: 'tactical_aggregate', minEligibleSample: 4 });
    }
    const unused = util.unused_utility_on_death;
    if (unused && unused.status !== 'unavailable') {
      add('unused_utility_per_death', unused.total_unused_count, unused.deaths_checked, 'per_death',
        'unused/deaths_checked', 2, null, { scope: 'tactical_aggregate', minEligibleSample: 4 });
    }
  }
  const ctSplit = player?.side_splits?.CT;
  const tSplit = player?.side_splits?.T;
  if (ctSplit && ctSplit.status !== 'unavailable') {
    add('ct_adr', ctSplit.damage_dealt, ctSplit.rounds_played, 'per_round',
      'ct_dmg/ct_rounds', 1, null, { scope: 'side_split', minEligibleSample: 4 });
  }
  if (tSplit && tSplit.status !== 'unavailable') {
    add('t_adr', tSplit.damage_dealt, tSplit.rounds_played, 'per_round',
      't_dmg/t_rounds', 1, null, { scope: 'side_split', minEligibleSample: 4 });
  }
  return metrics;
}

function buildAiPairFromParsed(parsed, { sourceFiles = [], overviewFile = 'match.overview.json', deepFile = 'match.deep.json', deferSnapshotBudget = false } = {}) {
  const rounds = Array.isArray(parsed.datasets?.rounds) ? parsed.datasets.rounds.slice().sort((a, b) => num(a.round_num) - num(b.round_num)) : [];
  const kills = parsed.datasets?.kills || [];
  const damagesRaw = parsed.datasets?.damages || [];
  const shots = parsed.datasets?.shots || [];
  const blinds = parsed.datasets?.blinds || [];
  const bomb = parsed.datasets?.bomb || [];
  const fires = parsed.datasets?.fires || [];
  const smokes = parsed.datasets?.smokes || [];
  const grenades = parsed.datasets?.grenades || [];
  const grenadeThrows = Array.isArray(parsed.datasets?.grenade_throws) ? parsed.datasets.grenade_throws : [];
  const itemEvents = parsed.datasets?.item_events || [];
  const roundEconomy = parsed.datasets?.round_economy || [];
  const playerEconomy = Array.isArray(parsed.datasets?.player_economy) ? parsed.datasets.player_economy : [];
  const statsRows = parsed.datasets?.stats || parsed.statsRows || [];
  const playersDataset = parsed.datasets?.players || [];

  // Reconcile capped HP damage so overkill > remaining HP never inflates ADR/weapon_stats/side_splits
  // while preserving synthetic raw fixtures where no HP fields exist and statsRows explicitly holds raw sum.
  const hasExplicitRealDmg = damagesRaw.some((d) => d?.dmg_health_real != null);
  const hasHpFieldInDamages = damagesRaw.some((d) => d && (d.health != null || d.user_health != null || d.victim_health != null));
  const damageCaps = computeCappedHurtDamageList(damagesRaw, null);
  const rawAttackerSums = new Map();
  const cappedAttackerSums = new Map();
  damagesRaw.forEach((d, idx) => {
    if (!d) return;
    const att = sidStr(d.attacker_steamid);
    const vic = sidStr(d.victim_steamid);
    if (!att || att === vic || d.teamkill === true) return;
    if (d.attacker_side && d.victim_side && d.attacker_side === d.victim_side) return;
    const cap = damageCaps[idx] || { rawDmg: num(d.dmg_health), realDmg: num(d.dmg_health) };
    rawAttackerSums.set(att, (rawAttackerSums.get(att) || 0) + cap.rawDmg);
    cappedAttackerSums.set(att, (cappedAttackerSums.get(att) || 0) + cap.realDmg);
  });
  const statsDmgBySid = new Map(
    statsRows
      .filter((s) => s && s.steamid != null && s.dmg != null)
      .map((s) => [sidStr(s.steamid), num(s.dmg)])
  );
  const preserveRawByAttacker = new Set();
  if (!hasExplicitRealDmg && !hasHpFieldInDamages) {
    for (const [att, rawSum] of rawAttackerSums.entries()) {
      const capSum = cappedAttackerSums.get(att) || 0;
      const statDmg = statsDmgBySid.get(att);
      if (statDmg != null && rawSum > capSum + 1 && Math.abs(statDmg - rawSum) <= 1) {
        preserveRawByAttacker.add(att);
      }
    }
  }
  const damages = damagesRaw.map((d, idx) => {
    if (!d) return d;
    const cap = damageCaps[idx] || { rawDmg: num(d.dmg_health), realDmg: num(d.dmg_health) };
    const att = sidStr(d.attacker_steamid);
    const finalReal = hasExplicitRealDmg ? cap.realDmg : (preserveRawByAttacker.has(att) ? cap.rawDmg : cap.realDmg);
    return {
      ...d,
      dmg_health: finalReal,
      dmg_health_real: finalReal,
      ...(cap.rawDmg !== finalReal ? { dmg_health_raw: cap.rawDmg } : {}),
    };
  });
  const tickRate = num(parsed.tickRate) > 0 ? num(parsed.tickRate) : 64;
  const warnings = Array.isArray(parsed.warnings) ? parsed.warnings.slice() : [];
  const qualityChecks = [];
  const mapNameRaw = parsed.header?.map_name || null;
  const calloutsSupported = isMapSupportedForCallouts(mapNameRaw);
  const radarMeta = getMapRadarMeta(mapNameRaw);
  const RADAR_HOTSPOT_GRID = 32;
  const normalizePosObj = (p) => {
    if (!p || typeof p !== 'object') return null;
    const x = p.x ?? p.pos_x;
    const y = p.y ?? p.pos_y;
    const z = p.z ?? p.pos_z;
    if (x == null || y == null || x === '' || y === '') return null;
    const nx = Number(x);
    const ny = Number(y);
    const nz = (z != null && z !== '') ? Number(z) : 0;
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) return null;
    return { x: nx, y: ny, z: nz };
  };
  let calloutEligibleCount = 0;
  let calloutMappedCount = 0;
  let radarEligibleCount = 0;
  let radarMappedCount = 0;
  const resolveAndCountCallout = (pos) => {
    const normPos = normalizePosObj(pos);
    if (!normPos) return null;
    calloutEligibleCount += 1;
    if (!calloutsSupported) return null;
    const label = resolveCalloutFromEvent(mapNameRaw, normPos);
    if (label) calloutMappedCount += 1;
    return label;
  };
  const resolveCalloutQuiet = (pos) => {
    if (!calloutsSupported) return null;
    const normPos = normalizePosObj(pos);
    if (!normPos) return null;
    return resolveCalloutFromEvent(mapNameRaw, normPos);
  };
  const resolveAndCountRadar = (pos) => {
    const normPos = normalizePosObj(pos);
    if (!normPos) return null;
    radarEligibleCount += 1;
    if (!radarMeta) return null;
    const pt = worldToRadarPoint(mapNameRaw, normPos.x, normPos.y, normPos.z);
    if (pt) radarMappedCount += 1;
    return pt;
  };
  const resolveRadarQuiet = (pos) => {
    if (!radarMeta) return null;
    const normPos = normalizePosObj(pos);
    if (!normPos) return null;
    // Reuse worldToRadarPixel via worldToRadarPoint so bounds stay strictly inside [0, 1024]
    const px = worldToRadarPixel(mapNameRaw, normPos.x, normPos.y);
    if (!px) return null;
    return worldToRadarPoint(mapNameRaw, normPos.x, normPos.y, normPos.z);
  };

  const sourceHash = sourceFiles.length === 1 && sourceFiles[0]?.sha256
    ? String(sourceFiles[0].sha256).toLowerCase()
    : crypto.createHash('sha256').update(JSON.stringify(parsed.header || {})).digest('hex');
  const matchId = `cs2:${sourceHash.slice(0, 24)}`;

  // 1. Register all players and resolve their earliest observed side (filtering explicit bots & HLTV)
  const pairExcludedBotSids = new Set();
  for (const p of playersDataset) {
    if (!p || typeof p !== 'object') continue;
    if (p.is_bot === true || p.is_fake_player === true || p.fakeplayer === true || p.is_hltv === true || /^bot$/i.test(String(p.steamid ?? p.steam_id ?? '').trim())) {
      const bs = sidStr(p.steamid ?? p.steam_id);
      if (bs) pairExcludedBotSids.add(bs);
    }
  }
  const playerInfo = new Map();
  const regPlayer = (sidRaw, nameRaw, sideRaw) => {
    const sid = sidStr(sidRaw);
    if (!sid || pairExcludedBotSids.has(sid)) return;
    let info = playerInfo.get(sid);
    if (!info) {
      info = { player_id: `steam:${sid}`, steamid: sid, name: sid, sides: [], namesSeen: [] };
      playerInfo.set(sid, info);
    }
    const nm = String(nameRaw || '').trim();
    if (nm) {
      if (info.name === sid) info.name = nm;
      if (!info.namesSeen.includes(nm)) info.namesSeen.push(nm);
    }
    const s = sideFromTeamNum(sideRaw);
    if (s && !info.sides.includes(s)) info.sides.push(s);
  };

  // Seed Half-1 starting team via majority vote over live non-knife Half-1 rounds from parseTicks before event fallbacks
  const seededHalfOneTeam = new Map();
  const nonKnifeRoundsAll = rounds.filter((r) => !r.is_knife_round);
  if (parsed.roundTickSideLookup && nonKnifeRoundsAll.length) {
    const halfOneRounds = nonKnifeRoundsAll.slice(0, Math.min(12, nonKnifeRoundsAll.length));
    const sidsToSeed = new Set([
      ...playersDataset.map((p) => sidStr(p.steamid)).filter(Boolean),
      ...Array.from(statsRows).map((s) => sidStr(s.steamid)).filter(Boolean),
    ]);
    for (const sid of sidsToSeed) {
      let ctVotes = 0;
      let tVotes = 0;
      for (const lr of halfOneRounds) {
        const rs = parsed.roundTickSideLookup.get(`${lr.round_num}:${sid}`);
        if (rs === 'CT') ctVotes += 1;
        else if (rs === 'T') tVotes += 1;
      }
      if (ctVotes > 0 || tVotes > 0) {
        const side = ctVotes >= tVotes ? 'CT' : 'T';
        seededHalfOneTeam.set(sid, `team:initial-${side.toLowerCase()}`);
        const nameHint = playersDataset.find((p) => sidStr(p.steamid) === sid)?.name || sid;
        regPlayer(sid, nameHint, side);
      }
    }
  }
  for (const p of playersDataset) regPlayer(p.steamid, p.name, p.side);
  for (const k of kills) {
    regPlayer(k.attacker_steamid, k.attacker_name, k.attacker_side);
    regPlayer(k.victim_steamid, k.victim_name, k.victim_side);
    regPlayer(k.assister_steamid, k.assister_name, k.assister_side);
  }
  for (const d of damages) {
    regPlayer(d.attacker_steamid, d.attacker_name, d.attacker_side);
    regPlayer(d.victim_steamid, d.victim_name, d.victim_side);
  }
  for (const b of blinds) {
    regPlayer(b.attacker_steamid, b.attacker_name, b.attacker_side);
    regPlayer(b.victim_steamid, b.victim_name, b.victim_side);
  }
  for (const s of shots) regPlayer(s.steamid, s.name, s.side);
  for (const s of statsRows) regPlayer(s.steamid, s.name, null);

  // Pick single best final-tick scoreboard snapshot to cluster players missing Half-1 team_num votes (e.g. POV demos)
  const finalSideBySid = new Map();
  const finalSideToInitTeam = new Map();
  if (Array.isArray(parsed.finalScoreSnapshots) && parsed.finalScoreSnapshots.length) {
    let bestSnap = null;
    let bestSum = -1;
    let bestCount = -1;
    for (const snap of parsed.finalScoreSnapshots) {
      let ctMax = null;
      let tMax = null;
      for (const row of snap.rows || []) {
        if (row.side === 'CT') ctMax = ctMax == null ? row.score : Math.max(ctMax, row.score);
        if (row.side === 'T') tMax = tMax == null ? row.score : Math.max(tMax, row.score);
      }
      if (ctMax == null || tMax == null) continue;
      const sum = ctMax + tMax;
      const cnt = (snap.rows || []).length;
      if (sum > bestSum || (sum === bestSum && (cnt > bestCount || (cnt === bestCount && snap.tick >= (bestSnap?.tick || 0))))) {
        bestSnap = snap;
        bestSum = sum;
        bestCount = cnt;
      }
    }
    if (bestSnap) {
      for (const row of bestSnap.rows || []) {
        const sid = sidStr(row.sid);
        if (sid && (row.side === 'CT' || row.side === 'T')) {
          finalSideBySid.set(sid, row.side);
        }
      }
      let ctInitCt = 0;
      let ctInitT = 0;
      let tInitCt = 0;
      let tInitT = 0;
      for (const [sid, initTeam] of seededHalfOneTeam.entries()) {
        const fs = finalSideBySid.get(sid);
        if (fs === 'CT') {
          if (initTeam === 'team:initial-ct') ctInitCt += 1;
          else ctInitT += 1;
        } else if (fs === 'T') {
          if (initTeam === 'team:initial-ct') tInitCt += 1;
          else tInitT += 1;
        }
      }
      const sameScore = ctInitCt + tInitT;
      const swapScore = ctInitT + tInitCt;
      if (sameScore > swapScore) {
        finalSideToInitTeam.set('CT', 'team:initial-ct');
        finalSideToInitTeam.set('T', 'team:initial-t');
      } else if (swapScore > sameScore) {
        finalSideToInitTeam.set('CT', 'team:initial-t');
        finalSideToInitTeam.set('T', 'team:initial-ct');
      }
    }
  }

  const playerTeam = new Map();
  for (const [sid, p] of playerInfo.entries()) {
    if (seededHalfOneTeam.has(sid)) {
      playerTeam.set(sid, seededHalfOneTeam.get(sid));
      continue;
    }
    const finalSide = finalSideBySid.get(sid);
    if (finalSide && finalSideToInitTeam.has(finalSide)) {
      playerTeam.set(sid, finalSideToInitTeam.get(finalSide));
      continue;
    }
    if (parsed.roundTickSideLookup && nonKnifeRoundsAll.length > 12) {
      let h2Ct = 0;
      let h2T = 0;
      for (const lr of nonKnifeRoundsAll.slice(12, Math.min(24, nonKnifeRoundsAll.length))) {
        const rs = parsed.roundTickSideLookup.get(`${lr.round_num}:${sid}`);
        if (rs === 'CT') h2Ct += 1;
        else if (rs === 'T') h2T += 1;
      }
      if (h2Ct > 0 || h2T > 0) {
        // Half 2 is swapped relative to Half 1
        playerTeam.set(sid, h2Ct >= h2T ? 'team:initial-t' : 'team:initial-ct');
        continue;
      }
    }
    const first = p.sides[0] || null;
    if (first) playerTeam.set(sid, `team:initial-${first.toLowerCase()}`);
  }

  // Filter out pure spectators/HLTV entries that have no CT/T side, no team assignment, and zero match stats/events
  const statBySidPre = new Map(statsRows.map((s) => [sidStr(s.steamid), s]));
  const activeSidsPair = new Set();
  if (parsed.roundTickSideLookup instanceof Map) {
    for (const k of parsed.roundTickSideLookup.keys()) {
      const s = sidStr(String(k).split(':')[1]);
      if (s) activeSidsPair.add(s);
    }
  }
  for (const k of kills) {
    if (sidStr(k.attacker_steamid)) activeSidsPair.add(sidStr(k.attacker_steamid));
    if (sidStr(k.victim_steamid)) activeSidsPair.add(sidStr(k.victim_steamid));
    if (sidStr(k.assister_steamid)) activeSidsPair.add(sidStr(k.assister_steamid));
  }
  for (const d of damages) {
    if (sidStr(d.attacker_steamid)) activeSidsPair.add(sidStr(d.attacker_steamid));
    if (sidStr(d.victim_steamid)) activeSidsPair.add(sidStr(d.victim_steamid));
  }
  for (const b of blinds) {
    if (sidStr(b.attacker_steamid)) activeSidsPair.add(sidStr(b.attacker_steamid));
    if (sidStr(b.victim_steamid)) activeSidsPair.add(sidStr(b.victim_steamid));
  }
  for (const s of shots) {
    if (sidStr(s.steamid)) activeSidsPair.add(sidStr(s.steamid));
  }
  for (const b of bomb) {
    if (sidStr(b.steamid)) activeSidsPair.add(sidStr(b.steamid));
  }
  for (const [sid, p] of Array.from(playerInfo.entries())) {
    const stPre = statBySidPre.get(sid);
    const hasStatActivity = Boolean(stPre && (num(stPre.kills) > 0 || num(stPre.deaths) > 0 || num(stPre.assists) > 0 || num(stPre.dmg) > 0 || num(stPre.rounds_played) > 0));
    if (!p.sides.length && !playerTeam.has(sid) && !activeSidsPair.has(sid) && !hasStatActivity) {
      playerInfo.delete(sid);
    }
  }

  // Track per-round participation so disconnected players' unplayed rounds are never counted in side_splits/KAST/swing
  const roundHasTickSnapshotPair = new Set();
  if (parsed.roundsWithTickSideData instanceof Set) {
    for (const rn of parsed.roundsWithTickSideData) roundHasTickSnapshotPair.add(Math.round(num(rn)));
  } else if (Array.isArray(parsed.roundsWithTickSideData)) {
    for (const rn of parsed.roundsWithTickSideData) roundHasTickSnapshotPair.add(Math.round(num(rn)));
  }
  const tickLookupCountByRnPair = new Map();
  if (parsed.roundTickSideLookup instanceof Map) {
    for (const key of parsed.roundTickSideLookup.keys()) {
      const rnPart = Math.round(num(String(key).split(':')[0]));
      if (rnPart > 0) tickLookupCountByRnPair.set(rnPart, (tickLookupCountByRnPair.get(rnPart) || 0) + 1);
    }
  }
  const roundParticipantsPair = new Map();
  if (parsed.roundParticipants instanceof Map) {
    for (const [rn, sSet] of parsed.roundParticipants.entries()) {
      roundParticipantsPair.set(Math.round(num(rn)), new Set(sSet));
    }
  }
  const markPairParticipant = (rn, sidRaw) => {
    const s = sidStr(sidRaw);
    if (rn == null || !s) return;
    const rNum = Math.round(num(rn));
    let set = roundParticipantsPair.get(rNum);
    if (!set) {
      set = new Set();
      roundParticipantsPair.set(rNum, set);
    }
    set.add(s);
  };
  const didPlayerParticipateInRound = (rn, sid) => {
    const rNum = Math.round(num(rn));
    const hasSnap = roundHasTickSnapshotPair.has(rNum) || (!parsed.roundsWithTickSideData && (tickLookupCountByRnPair.get(rNum) || 0) >= 6);
    if (!hasSnap) return true;
    if (parsed.roundTickSideLookup?.has(`${rNum}:${sid}`)) return true;
    if (roundParticipantsPair.get(rNum)?.has(sid)) return true;
    return false;
  };
  const teamIds = ['team:initial-ct', 'team:initial-t'];
  const teamsOut = teamIds.map((tid) => ({
    team_id: tid,
    display_name: tid.endsWith('ct') ? 'Starting CT roster' : 'Starting T roster',
    score: null,
    player_ids: Array.from(playerTeam.entries()).filter(([, t]) => t === tid).map(([sid]) => `steam:${sid}`).sort(),
    side_by_half: [],
  }));

  // 2. Round uniqueness & ordering check
  const seenRns = new Set();
  const dupRns = [];
  let outOfOrder = false;
  let prevRn = 0;
  rounds.forEach((r, idx) => {
    const rn = Math.max(1, Math.round(num(r.round_num) || (idx + 1)));
    if (seenRns.has(rn)) dupRns.push(rn);
    seenRns.add(rn);
    if (rn < prevRn) outOfOrder = true;
    prevRn = rn;
  });
  qualityChecks.push({
    check_id: 'round_uniqueness_and_order',
    status: dupRns.length || outOfOrder ? 'failed' : 'passed',
    message: dupRns.length || outOfOrder
      ? `Round numbering anomaly (duplicates=${dupRns.join(',')}, outOfOrder=${outOfOrder}).`
      : `All ${rounds.length} rounds are unique and ordered.`,
    round_id: null,
  });
  if (dupRns.length || outOfOrder) {
    warnings.push('Round numbers contain duplicates or are out of order.');
  }

  // 3. Canonical normalized events per round (single canonical copy; no duplicate top-level timeline)
  const validRoundNums = new Set(rounds.map((r, i) => Math.max(1, Math.round(num(r.round_num) || (i + 1)))));
  const eventRowsByRound = new Map();
  let unassigned = 0;

  const roundForRow = (row) => {
    if (row?.round_num != null) {
      const rn = Math.round(num(row.round_num));
      if (validRoundNums.has(rn)) return rn;
    }
    const tickVal = row?.tick ?? row?.start_tick;
    if (tickVal == null) return null;
    const t = num(tickVal);
    for (let i = 0; i < rounds.length; i++) {
      const r = rounds[i];
      const lo = r.start_tick != null ? num(r.start_tick) : null;
      const hi = r.official_end_tick != null ? num(r.official_end_tick) : (r.end_tick != null ? num(r.end_tick) : null);
      if (lo == null) continue;
      const nextLo = i + 1 < rounds.length && rounds[i + 1].start_tick != null ? num(rounds[i + 1].start_tick) : null;
      if (nextLo != null && t >= lo && t < nextLo) return Math.max(1, Math.round(num(r.round_num) || (i + 1)));
      if (nextLo == null && hi != null && t >= lo && t <= hi) return Math.max(1, Math.round(num(r.round_num) || (i + 1)));
    }
    return null;
  };

  const addEvent = (rn, tickRaw, type, actorId, targetIds, sideRaw, weaponId, position, source, data, extraCallouts = null) => {
    if (rn == null || tickRaw == null || !Number.isFinite(Number(tickRaw))) {
      unassigned += 1;
      return;
    }
    const tick = Math.max(0, Math.round(Number(tickRaw)));
    let list = eventRowsByRound.get(rn);
    if (!list) {
      list = [];
      eventRowsByRound.set(rn, list);
    }
    const uniqTargets = Array.from(new Set((targetIds || []).filter(Boolean)));
    list.push({
      event_id: `r${rn}:e${list.length + 1}`,
      tick,
      elapsed_seconds: tickRate > 0 ? Math.round((tick / tickRate) * 1000) / 1000 : null,
      type,
      actor_id: actorId || null,
      target_ids: uniqTargets,
      team_id: null,
      side: sideFromTeamNum(sideRaw),
      weapon_id: weaponId ? String(weaponId) : null,
      position: position || null,
      ...(extraCallouts && extraCallouts.radar_position ? { radar_position: extraCallouts.radar_position } : {}),
      ...(extraCallouts && extraCallouts.area_callout !== undefined ? { area_callout: extraCallouts.area_callout } : {}),
      ...(extraCallouts && extraCallouts.target_position ? { target_position: extraCallouts.target_position } : {}),
      ...(extraCallouts && extraCallouts.target_area_callout !== undefined ? { target_area_callout: extraCallouts.target_area_callout } : {}),
      ...(extraCallouts && extraCallouts.target_radar_position ? { target_radar_position: extraCallouts.target_radar_position } : {}),
      ...(extraCallouts && extraCallouts.start_position ? { start_position: extraCallouts.start_position } : {}),
      ...(extraCallouts && extraCallouts.start_area_callout !== undefined ? { start_area_callout: extraCallouts.start_area_callout } : {}),
      ...(extraCallouts && extraCallouts.start_radar_position ? { start_radar_position: extraCallouts.start_radar_position } : {}),
      data_source: source,
      data: data || {},
    });
  };

  for (const k of kills) {
    const kAttPos = normalizePosObj(k.attacker_position ?? k.position);
    const kVicPos = normalizePosObj(k.victim_position ?? k.position);
    const kAreaCallout = resolveAndCountCallout(kAttPos);
    const kTargetCallout = kVicPos === kAttPos
      ? kAreaCallout
      : (kVicPos ? resolveCalloutQuiet(kVicPos) : null);
    const kRadarPos = resolveAndCountRadar(kAttPos);
    const kTargetRadarPos = kVicPos === kAttPos
      ? kRadarPos
      : (kVicPos ? resolveRadarQuiet(kVicPos) : null);
    const kAttSid = sidStr(k.attacker_steamid);
    const kVicSid = sidStr(k.victim_steamid);
    const kAttTeam = kAttSid ? (playerTeam.get(kAttSid) || null) : null;
    const kVicTeam = kVicSid ? (playerTeam.get(kVicSid) || null) : null;
    const kIsSelf = Boolean(kAttSid && kVicSid && kAttSid === kVicSid);
    const kIsSameTeam = Boolean(
      !kIsSelf &&
      kAttSid &&
      kVicSid &&
      (k.teamkill === true ||
        (kAttTeam && kVicTeam && kAttTeam === kVicTeam) ||
        ((!kAttTeam || !kVicTeam) && k.attacker_side && k.victim_side && k.attacker_side === k.victim_side))
    );
    const kCredits = Boolean(kAttSid && !kIsSelf && !kIsSameTeam);
    const kElimKind = kCredits
      ? 'player_kill'
      : kIsSelf
        ? 'self_elimination'
        : kIsSameTeam
          ? 'teamkill'
          : 'environmental_or_unattributed';
    const kRn = roundForRow(k);
    markPairParticipant(kRn, kAttSid);
    markPairParticipant(kRn, kVicSid);
    markPairParticipant(kRn, k.assister_steamid);
    addEvent(
      kRn,
      k.tick,
      'kill',
      k.attacker_steamid ? `steam:${k.attacker_steamid}` : null,
      k.victim_steamid ? [`steam:${k.victim_steamid}`] : [],
      k.attacker_side,
      k.weapon,
      kAttPos,
      'kills',
      {
        headshot: Boolean(k.headshot),
        is_trade: Boolean(k.is_trade),
        hitgroup: k.hitgroup ?? null,
        attacker_side: k.attacker_side ?? null,
        victim_side: k.victim_side ?? null,
        assister_steamid: k.assister_steamid ?? null,
        assistedflash: Boolean(k.assistedflash),
        credits_player_kill_stat: kCredits,
        teamkill: kIsSameTeam,
        elimination_kind: kElimKind,
      },
      (kAreaCallout !== null || kTargetCallout !== null || kRadarPos || kTargetRadarPos || kVicPos)
        ? {
          ...(kAreaCallout !== null || kTargetCallout !== null ? { area_callout: kAreaCallout, target_area_callout: kTargetCallout } : {}),
          ...(kRadarPos ? { radar_position: kRadarPos } : {}),
          ...(kVicPos ? { target_position: kVicPos } : {}),
          ...(kTargetRadarPos ? { target_radar_position: kTargetRadarPos } : {}),
        }
        : null
    );
  }
  for (const d of damages) {
    const dRn = roundForRow(d);
    markPairParticipant(dRn, d.attacker_steamid);
    markPairParticipant(dRn, d.victim_steamid);
    addEvent(
      dRn,
      d.tick,
      'damage',
      d.attacker_steamid ? `steam:${d.attacker_steamid}` : null,
      d.victim_steamid ? [`steam:${d.victim_steamid}`] : [],
      d.attacker_side,
      d.weapon,
      null,
      'damages',
      {
        dmg_health: num(d.dmg_health),
        dmg_health_real: num(d.dmg_health_real ?? d.dmg_health),
        ...(d.dmg_health_raw != null ? { dmg_health_raw: num(d.dmg_health_raw) } : {}),
        dmg_armor: num(d.dmg_armor),
        hitgroup: d.hitgroup ?? null,
        attacker_side: d.attacker_side ?? null,
        victim_side: d.victim_side ?? null,
      }
    );
  }
  for (const s of shots) {
    addEvent(
      roundForRow(s),
      s.tick,
      'shot',
      s.steamid ? `steam:${s.steamid}` : null,
      [],
      s.side,
      s.weapon,
      null,
      'shots',
      {}
    );
  }
  for (const b of blinds) {
    addEvent(
      roundForRow(b),
      b.tick,
      'blind',
      b.attacker_steamid ? `steam:${b.attacker_steamid}` : null,
      b.victim_steamid ? [`steam:${b.victim_steamid}`] : [],
      b.attacker_side,
      null,
      null,
      'blinds',
      {
        duration: Math.max(0, num(b.duration ?? b.blind_duration ?? b.duration_seconds ?? b.duration_s)),
        attacker_side: b.attacker_side ?? null,
        victim_side: b.victim_side ?? null,
      }
    );
  }
  for (const b of bomb) {
    const bPos = normalizePosObj(b.position);
    const bEvName = String(b.event || '').toLowerCase();
    const isRealBombPlant = bEvName.includes('plant') && !bEvName.includes('begin') && !bEvName.includes('abort');
    let bCallout = null;
    if (isRealBombPlant) {
      if (bPos) calloutEligibleCount += 1;
      if (calloutsSupported) {
        bCallout = resolveBombPlantCallout(mapNameRaw, bPos, b.bombsite ?? null);
        if (bPos && bCallout) calloutMappedCount += 1;
      }
    } else {
      bCallout = resolveAndCountCallout(bPos);
    }
    const bRadarPos = resolveAndCountRadar(bPos);
    addEvent(
      roundForRow(b),
      b.tick,
      'bomb',
      b.steamid ? `steam:${b.steamid}` : null,
      [],
      b.side ?? null,
      null,
      bPos,
      'bomb',
      { event: b.event ?? null, bombsite: b.bombsite ?? null },
      (bCallout !== null || bRadarPos)
        ? {
          ...(bCallout !== null ? { area_callout: bCallout } : {}),
          ...(bRadarPos ? { radar_position: bRadarPos } : {}),
        }
        : null
    );
  }
  const normalizeUtilityType = (rawType) => {
    const s = String(rawType ?? '').toLowerCase().trim();
    if (!s) return 'unknown';
    if (s.includes('flash')) return 'flashbang';
    if (s.includes('smoke')) return 'smokegrenade';
    if (s === 'he' || s.includes('hegrenade')) return 'hegrenade';
    if (s.includes('incgrenade') || s.includes('incendiary')) return 'incgrenade';
    if (s.includes('molotov') || s.includes('inferno')) return 'molotov';
    if (s.includes('decoy')) return 'decoy';
    return s.replace(/^weapon_/, '').replace(/projectile$/, '') || 'unknown';
  };

  // Index grenade_thrown origin coordinates so utility_throws and smoke/fire fallbacks always retain throw origin.
  const thrownOriginByKey = new Map();
  for (const gt of grenadeThrows) {
    const rn = roundForRow(gt);
    const sid = sidStr(gt.thrower_steamid ?? gt.user_steamid ?? gt.steamid);
    const normType = normalizeUtilityType(gt.type ?? gt.weapon ?? gt.grenade_type);
    const pos = normalizePosObj(
      gt.x != null && gt.y != null
        ? { x: num(gt.x), y: num(gt.y), z: num(gt.z ?? 0) }
        : (gt.position || null)
    );
    if (rn == null || !sid || !pos) continue;
    const key = `${rn}|${sid}|${normType}`;
    let list = thrownOriginByKey.get(key);
    if (!list) {
      list = [];
      thrownOriginByKey.set(key, list);
    }
    list.push({ tick: num(gt.tick), pos, used: false });
  }
  for (const list of thrownOriginByKey.values()) {
    list.sort((a, b) => a.tick - b.tick);
  }
  const matchThrownOrigin = (rn, sid, rawType, detTick, consume = false) => {
    if (rn == null || !sid) return null;
    const normType = normalizeUtilityType(rawType);
    const candidateKeys = normType === 'molotov' || normType === 'incgrenade'
      ? [`${rn}|${sid}|molotov`, `${rn}|${sid}|incgrenade`]
      : [`${rn}|${sid}|${normType}`];
    const maxWindow = Math.round(tickRate * 14);
    let best = null;
    let bestDt = Infinity;
    for (const k of candidateKeys) {
      const list = thrownOriginByKey.get(k);
      if (!list) continue;
      for (const item of list) {
        if (consume && item.used) continue;
        const dt = detTick - item.tick;
        if (dt >= -Math.round(tickRate * 0.5) && dt <= maxWindow && Math.abs(dt) < bestDt) {
          best = item;
          bestDt = Math.abs(dt);
        }
      }
    }
    if (best && consume) best.used = true;
    return best ? best.pos : null;
  };

  for (const [rows, evType, srcName] of [[fires, 'fire', 'fires'], [smokes, 'smoke', 'smokes']]) {
    for (const row of rows) {
      const hasPos = typeof row.x === 'number' && typeof row.y === 'number' && typeof row.z === 'number';
      const fPos = hasPos ? { x: row.x, y: row.y, z: row.z } : null;
      const fCallout = fPos ? resolveCalloutQuiet(fPos) : null;
      const fRadarPos = fPos ? resolveRadarQuiet(fPos) : null;
      const rn = roundForRow(row);
      const startPos = matchThrownOrigin(rn, row.thrower_steamid, row.type ?? evType, num(row.start_tick ?? row.tick), false);
      const startCallout = startPos ? resolveCalloutQuiet(startPos) : null;
      const startRadarPos = startPos ? resolveRadarQuiet(startPos) : null;
      addEvent(
        rn,
        row.start_tick ?? row.tick,
        evType,
        row.thrower_steamid ? `steam:${row.thrower_steamid}` : null,
        [],
        row.thrower_side ?? null,
        row.type ?? evType,
        fPos,
        srcName,
        { end_tick: row.end_tick ?? null, type: row.type ?? null },
        (fCallout !== null || fRadarPos || startPos || startRadarPos)
          ? {
            ...(fCallout !== null ? { area_callout: fCallout } : {}),
            ...(fRadarPos ? { radar_position: fRadarPos } : {}),
            ...(startPos ? { start_position: startPos } : {}),
            ...(startCallout !== null ? { start_area_callout: startCallout } : {}),
            ...(startRadarPos ? { start_radar_position: startRadarPos } : {}),
          }
          : null
      );
    }
  }

  for (const [rn, list] of eventRowsByRound.entries()) {
    list.sort((a, b) => a.tick - b.tick || a.event_id.localeCompare(b.event_id));
    list.forEach((ev, idx) => {
      ev.event_id = `r${rn}:e${idx + 1}`;
    });
  }

  // 4. Deduplicated logical grenade throws & quantized delta trajectories

  const scale = 0.25;
  const replaySnapshotsInput = Array.isArray(parsed.datasets?.replay_snapshots)
    ? parsed.datasets.replay_snapshots
    : null;
  const replaySamplingRaw = parsed.datasets?.replay_sampling && typeof parsed.datasets.replay_sampling === 'object'
    ? parsed.datasets.replay_sampling
    : null;
  const replayRequested = Boolean(replaySamplingRaw?.requested) || (replaySnapshotsInput !== null);
  const replayBaseInterval = replaySamplingRaw?.base_interval_ticks ?? REPLAY_BASE_INTERVAL_TICKS;
  const replayEventWindow = replaySamplingRaw?.event_window_sampling ?? 'enabled';
  const replayAdaptiveHz = typeof replaySamplingRaw?.adaptive_hz === 'boolean' ? replaySamplingRaw.adaptive_hz : null;
  const replayCombatInterval = replaySamplingRaw?.combat_interval_ticks ?? null;
  const replayRowsByRound = new Map();
  if (Array.isArray(replaySnapshotsInput) && replaySnapshotsInput.length) {
    for (const sr of replaySnapshotsInput) {
      const rn = roundForRow(sr);
      if (rn == null) continue;
      let list = replayRowsByRound.get(rn);
      if (!list) {
        list = [];
        replayRowsByRound.set(rn, list);
      }
      list.push(sr);
    }
  }
  const playerTicksByRoundForDeaths = new Map();
  if (Array.isArray(parsed.datasets?.player_ticks) && parsed.datasets.player_ticks.length) {
    for (const pt of parsed.datasets.player_ticks) {
      const rn = roundForRow(pt);
      if (rn == null) continue;
      let list = playerTicksByRoundForDeaths.get(rn);
      if (!list) {
        list = [];
        playerTicksByRoundForDeaths.set(rn, list);
      }
      list.push(pt);
    }
  }
  const grenadeRowsWithRound = [];
  for (const g of grenades) {
    const rn = roundForRow(g);
    if (rn == null) continue;
    const ptTick = Math.max(0, Math.round(num(g.tick ?? g.start_tick)));
    const rawEnt = g.entity_id ?? g.grenade_entity_id ?? g.projectile_entity_id ?? null;
    const entTrimmed = rawEnt != null ? String(rawEnt).trim() : '';
    const entStr = entTrimmed !== '' && entTrimmed !== '0' ? entTrimmed : null;
    const entVal = entStr == null
      ? null
      : (typeof rawEnt === 'number' && Number.isFinite(rawEnt) ? Math.trunc(rawEnt) : entStr);
    const sid = sidStr(g.thrower_steamid ?? g.steamid);
    const normType = normalizeUtilityType(g.grenade_type ?? g.type ?? g.name);
    grenadeRowsWithRound.push({ g, rn, ptTick, entStr, entVal, sid, normType });
  }
  grenadeRowsWithRound.sort((a, b) =>
    a.rn - b.rn ||
    a.ptTick - b.ptTick ||
    String(a.entStr || '').localeCompare(String(b.entStr || '')) ||
    String(a.sid || '').localeCompare(String(b.sid || '')) ||
    a.normType.localeCompare(b.normType)
  );

  const grenadeGroups = [];
  const activeEntityGroups = new Map();
  const activeFallbackGroups = new Map();
  const entityRecycleGapTicks = Math.round(tickRate * 25);
  const fallbackFlightWindowTicks = Math.round(tickRate * 5);
  let missingEntityIdPoints = 0;

  for (const row of grenadeRowsWithRound) {
    const { g, rn, ptTick, entStr, entVal, sid, normType } = row;
    let grp = null;
    if (entStr) {
      const entKey = `${rn}|ent:${entStr}|${normType}`;
      const existing = activeEntityGroups.get(entKey);
      const sameThrower = !existing || !existing.sid || !sid || existing.sid === sid;
      if (existing && sameThrower && ptTick - existing.lastTick <= entityRecycleGapTicks) {
        grp = existing;
      } else {
        const seqSuffix = existing ? `:${ptTick}` : '';
        grp = {
          rn,
          sid,
          entityId: entVal,
          hasEntityId: true,
          dedupeKey: `ent:${rn}:${entStr}:${normType}${seqSuffix}`,
          startTick: g.start_tick != null ? Math.max(0, Math.round(num(g.start_tick))) : ptTick,
          lastTick: ptTick,
          type: normType,
          points: [],
        };
        activeEntityGroups.set(entKey, grp);
        grenadeGroups.push(grp);
      }
    } else {
      missingEntityIdPoints += 1;
      const fbKey = `${rn}|fb:${sid || 'unknown'}|${normType}`;
      const existing = activeFallbackGroups.get(fbKey);
      if (existing && ptTick - existing.lastTick <= fallbackFlightWindowTicks) {
        grp = existing;
      } else {
        const startVal = g.start_tick != null ? Math.max(0, Math.round(num(g.start_tick))) : ptTick;
        grp = {
          rn,
          sid,
          entityId: null,
          hasEntityId: false,
          dedupeKey: `fb:${rn}:${sid || 'unknown'}:${normType}:${startVal}`,
          startTick: startVal,
          lastTick: ptTick,
          type: normType,
          points: [],
        };
        activeFallbackGroups.set(fbKey, grp);
        grenadeGroups.push(grp);
      }
    }

    if (!grp.sid && sid) grp.sid = sid;
    if (ptTick < grp.startTick) grp.startTick = ptTick;
    if (ptTick > grp.lastTick) grp.lastTick = ptTick;
    grp.points.push(g);
  }

  const missingEntityIdGroups = grenadeGroups.filter((grp) => !grp.hasEntityId).length;
  if (!grenades.length) {
    qualityChecks.push({
      check_id: 'utility_throw_deduplication',
      status: 'not_applicable',
      message: 'No grenade trajectory records were decoded.',
      round_id: null,
    });
  } else if (missingEntityIdGroups > 0) {
    const msg = `${missingEntityIdGroups} of ${grenadeGroups.length} utility throw(s) lacked entity_id (${missingEntityIdPoints} trajectory row(s)); fallback (round, thrower, type, flight_window) deduplication was used.`;
    warnings.push(msg);
    qualityChecks.push({
      check_id: 'utility_throw_deduplication',
      status: 'warning',
      message: msg,
      round_id: null,
    });
  } else {
    qualityChecks.push({
      check_id: 'utility_throw_deduplication',
      status: 'passed',
      message: `Deduplicated ${grenades.length} grenade trajectory row(s) into ${grenadeGroups.length} unique throw(s) via stable entity_id.`,
      round_id: null,
    });
  }

  const MAX_DETONATE_MATCH_SEC = 10.5;
  const MAX_DETONATE_ANOMALY_SEC = 12.0;
  const MAX_DETONATE_SPATIAL_DIST_U = 120;
  const MAX_DETONATE_ENTITY_DIST_U = 320;
  const maxDetonateMatchTicks = Math.round(tickRate * MAX_DETONATE_MATCH_SEC);
  const maxDetonateAnomalyTicks = Math.round(tickRate * MAX_DETONATE_ANOMALY_SEC);
  const maxPreThrowJitterTicks = Math.round(tickRate * 0.5);
  const isExpiredSourceEvent = (det) => {
    const src = String(det?.source_event ?? det?.event_name ?? det?.event ?? '').toLowerCase();
    return src.includes('expired') || src.includes('fade');
  };
  const detonateTypesCompatible = (grpType, detType) => {
    if (grpType === detType) return true;
    if ((grpType === 'molotov' || grpType === 'incgrenade') && (detType === 'molotov' || detType === 'incgrenade')) {
      return true;
    }
    return false;
  };
  const fallbackDetonateFlightTicks = (normType) => {
    if (normType === 'smokegrenade') return Math.round(tickRate * 2.0);
    if (normType === 'hegrenade') return Math.round(tickRate * 1.7);
    if (normType === 'molotov' || normType === 'incgrenade') return Math.round(tickRate * 1.8);
    if (normType === 'flashbang') return Math.round(tickRate * 1.6);
    if (normType === 'decoy') return Math.round(tickRate * 2.0);
    return maxDetonateMatchTicks;
  };

  const detonateRowsForRecovery = [
    ...(Array.isArray(parsed.eventDetonations?.flashes) ? parsed.eventDetonations.flashes : []).map((d) => ({ ...d, source_event: d.source_event || 'flashbang_detonate' })),
    ...(Array.isArray(parsed.eventDetonations?.hes) ? parsed.eventDetonations.hes : []).map((d) => ({ ...d, source_event: d.source_event || 'hegrenade_detonate' })),
    ...(Array.isArray(parsed.eventDetonations?.decoys) ? parsed.eventDetonations.decoys : []).map((d) => ({ ...d, source_event: d.source_event || 'decoy_detonate' })),
    ...smokes
      .filter((s) => !isExpiredSourceEvent(s) && finiteOrNull(s.start_tick ?? s.tick) != null)
      .map((s) => ({
        tick: num(s.start_tick ?? s.tick),
        round_num: roundForRow(s),
        entity_id: s.entity_id ?? null,
        thrower_steamid: sidStr(s.thrower_steamid),
        type: 'smokegrenade',
        source_event: 'smokegrenade_detonate',
        x: s.x ?? null,
        y: s.y ?? null,
        z: s.z ?? null,
      })),
  ].filter((d) => !isExpiredSourceEvent(d));

  // Include inferno_startburn strictly for matching molotov/incgrenade detonation ticks without inflating recovery counts.
  const detonateRowsForMatching = [
    ...detonateRowsForRecovery,
    ...fires
      .filter((f) => !isExpiredSourceEvent(f) && finiteOrNull(f.start_tick ?? f.tick) != null)
      .map((f) => ({
        tick: num(f.start_tick ?? f.tick),
        round_num: roundForRow(f),
        entity_id: f.entity_id ?? null,
        thrower_steamid: sidStr(f.thrower_steamid),
        type: 'molotov',
        source_event: 'inferno_startburn',
        x: f.x ?? null,
        y: f.y ?? null,
        z: f.z ?? null,
      })),
  ];

  // Build entity -> detonate z fallback so null-z projectile trajectories preserve real 3D height
  const detonateZByEntKey = new Map();
  for (const det of detonateRowsForRecovery) {
    const rn = det.round_num != null ? det.round_num : roundForRow(det);
    const entRaw = det.entity_id;
    const entTrimmed = entRaw != null ? String(entRaw).trim() : '';
    const entStr = entTrimmed !== '' && entTrimmed !== '0' ? entTrimmed : null;
    const dz = finiteOrNull(det.z);
    if (rn != null && entStr && dz != null) {
      const dType = normalizeUtilityType(det.type);
      detonateZByEntKey.set(`${rn}|ent:${entStr}|${dType}`, dz);
    }
  }

  const utilityByRound = new Map();
  let skippedTraj = 0;
  let clampedDetonateAnomaliesCount = 0;
  let resolvedUtilityThrowsCount = 0;
  for (const grp of grenadeGroups) {
    grp.points.sort((a, b) => num(a.tick) - num(b.tick));
    const fallbackZ = grp.entityId != null
      ? (detonateZByEntKey.get(`${grp.rn}|ent:${String(grp.entityId).trim()}|${grp.type}`) ?? 0)
      : 0;
    const validPts = [];
    for (const pt of grp.points) {
      if (!pt) continue;
      const px = finiteOrNull(pt.x ?? pt.X);
      const py = finiteOrNull(pt.y ?? pt.Y);
      if (px == null || py == null) continue;
      const pz = finiteOrNull(pt.z ?? pt.Z);
      validPts.push(pz != null ? pt : { ...pt, z: fallbackZ });
    }
    if (!validPts.length) {
      skippedTraj += 1;
      continue;
    }
    const baseEncoded = encodeDeltaTrajectory(validPts, {
      scale,
      maxPoints: DEEP_TRAJECTORY_MAX_POINTS,
    });
    if (!baseEncoded) {
      skippedTraj += 1;
      continue;
    }
    const decodedBase = decodeDeltaTrajectory(baseEncoded);
    let startPos = {
      x: decodedBase[0].x,
      y: decodedBase[0].y,
      z: decodedBase[0].z,
    };
    const endPos = {
      x: decodedBase[decodedBase.length - 1].x,
      y: decodedBase[decodedBase.length - 1].y,
      z: decodedBase[decodedBase.length - 1].z,
    };
    const flightDistUnits = Math.hypot(endPos.x - startPos.x, endPos.y - startPos.y, endPos.z - startPos.z);
    let throwOriginForTraj = null;
    if (flightDistUnits < 16) {
      const originPos = matchThrownOrigin(grp.rn, grp.sid, grp.type, Math.max(0, decodedBase[decodedBase.length - 1].tick), true);
      if (originPos) {
        startPos = originPos;
        throwOriginForTraj = originPos;
      }
    }
    const trajectory = throwOriginForTraj
      ? (encodeDeltaTrajectory(validPts, {
        scale,
        maxPoints: DEEP_TRAJECTORY_MAX_POINTS,
        throwOrigin: throwOriginForTraj,
        throwTick: Math.max(0, Math.round(num(grp.startTick ?? baseEncoded.origin[0]))),
      }) || baseEncoded)
      : baseEncoded;
    const startCallout = resolveCalloutQuiet(startPos);
    const endCallout = resolveAndCountCallout(endPos);
    const startRadarPos = resolveRadarQuiet(startPos);
    const endRadarPos = resolveAndCountRadar(endPos);
    const grpThrowTick = Math.max(0, Math.round(num(grp.startTick ?? trajectory.origin[0])));
    const trajEndTick = Math.max(0, trajectory.origin[0] + trajectory.deltas.reduce((s, d) => s + Math.max(0, d[0]), 0));
    const grpNormType = normalizeUtilityType(grp.type);
    const grpEntStr = grp.entityId != null && String(grp.entityId).trim() !== '' && String(grp.entityId).trim() !== '0'
      ? String(grp.entityId).trim()
      : null;
    // Match strictly real detonation events (smokegrenade_detonate / inferno_startburn / flashbang_detonate / hegrenade_detonate / decoy_detonate)
    // within <= 10.5s of throw_tick so smoke fade/expire ticks or reused entity IDs never masquerade as detonate_tick (v7.0 Action 1.2.2).
    let matchedDet = null;
    let matchedDetTier = Infinity;
    let matchedDetScore = Infinity;
    for (const det of detonateRowsForMatching) {
      if (isExpiredSourceEvent(det)) continue;
      const dRn = det.round_num != null ? det.round_num : roundForRow(det);
      if (dRn != null && grp.rn != null && dRn !== grp.rn) continue;
      const dNormType = normalizeUtilityType(det.type);
      if (!detonateTypesCompatible(grpNormType, dNormType)) continue;
      const dTick = Math.max(0, Math.round(num(det.tick)));
      const dt = dTick - grpThrowTick;
      if (dt < -maxPreThrowJitterTicks || dt > maxDetonateMatchTicks) continue;
      const dx = finiteOrNull(det.x);
      const dy = finiteOrNull(det.y);
      const detDistU = (dx != null && dy != null && endPos)
        ? Math.hypot(dx - endPos.x, dy - endPos.y)
        : null;
      const dEntStr = det.entity_id != null && String(det.entity_id).trim() !== '' && String(det.entity_id).trim() !== '0'
        ? String(det.entity_id).trim()
        : null;
      const dSid = sidStr(det.thrower_steamid);

      let tier = Infinity;
      let score = Infinity;
      if (grpEntStr && dEntStr && grpEntStr === dEntStr && (detDistU == null || detDistU <= MAX_DETONATE_ENTITY_DIST_U)) {
        tier = 0;
        score = Math.abs(dt) + (detDistU != null ? detDistU * 0.25 : 0);
      } else if (grp.sid && dSid && grp.sid === dSid && dt >= 0) {
        if (detDistU != null && detDistU <= MAX_DETONATE_SPATIAL_DIST_U) {
          tier = 1;
          score = dt + detDistU * 0.5;
        } else if (detDistU == null) {
          tier = 2;
          score = dt;
        }
      } else if (detDistU != null && detDistU <= MAX_DETONATE_SPATIAL_DIST_U && dt >= 0) {
        tier = 3;
        score = dt + detDistU * 0.5;
      }

      if (tier < matchedDetTier || (tier === matchedDetTier && score < matchedDetScore)) {
        matchedDet = det;
        matchedDetTier = tier;
        matchedDetScore = score;
      }
    }

    const rawFlightTicks = trajEndTick - grpThrowTick;
    let realDetonateTick;
    if (matchedDet) {
      realDetonateTick = Math.max(grpThrowTick, Math.round(num(matchedDet.tick)));
    } else if (rawFlightTicks > maxDetonateMatchTicks) {
      realDetonateTick = grpThrowTick + fallbackDetonateFlightTicks(grpNormType);
      clampedDetonateAnomaliesCount += 1;
    } else if (grpNormType === 'smokegrenade' && rawFlightTicks > Math.round(tickRate * 8.5)) {
      realDetonateTick = grpThrowTick + Math.round(tickRate * 2.0);
      clampedDetonateAnomaliesCount += 1;
    } else if (grpNormType === 'hegrenade' && rawFlightTicks > Math.round(tickRate * 4.5)) {
      realDetonateTick = grpThrowTick + Math.round(tickRate * 1.7);
      clampedDetonateAnomaliesCount += 1;
    } else {
      realDetonateTick = trajEndTick;
    }
    if ((realDetonateTick - grpThrowTick) > maxDetonateAnomalyTicks) {
      realDetonateTick = grpThrowTick + fallbackDetonateFlightTicks(grpNormType);
      clampedDetonateAnomaliesCount += 1;
    }
    resolvedUtilityThrowsCount += 1;

    const list = utilityByRound.get(grp.rn) || [];
    list.push({
      throw_id: `r${grp.rn}:u${list.length + 1}`,
      dedupe_key: grp.dedupeKey,
      entity_id: grp.entityId ?? null,
      player_id: grp.sid ? `steam:${grp.sid}` : null,
      utility_type: String(grp.type || 'unknown'),
      throw_tick: grpThrowTick,
      detonate_tick: realDetonateTick,
      start_position: startPos,
      end_position: endPos,
      ...(startCallout !== null ? { start_area_callout: startCallout } : {}),
      ...(endCallout !== null ? { end_area_callout: endCallout } : {}),
      ...(startRadarPos ? { start_radar_position: startRadarPos } : {}),
      ...(endRadarPos ? { end_radar_position: endRadarPos } : {}),
      trajectory,
    });
    utilityByRound.set(grp.rn, list);
  }
  if (resolvedUtilityThrowsCount > 0) {
    qualityChecks.push({
      check_id: 'utility_detonation_window',
      status: clampedDetonateAnomaliesCount > 0 ? 'warning' : 'passed',
      message: clampedDetonateAnomaliesCount > 0
        ? `Clamped ${clampedDetonateAnomaliesCount} of ${resolvedUtilityThrowsCount} utility throw(s) whose unmatched trajectory exceeded ${MAX_DETONATE_MATCH_SEC}s/${MAX_DETONATE_ANOMALY_SEC}s to prevent expire_as_detonate anomalies.`
        : `All ${resolvedUtilityThrowsCount} utility throw(s) resolved detonation ticks within <= ${MAX_DETONATE_ANOMALY_SEC}s without expire_as_detonate anomalies.`,
      round_id: null,
    });
  }

  // Recover throws whose projectiles were omitted by parseGrenades (e.g. orphan players or null-coord smoke rows in POV demos)
  let recoveredDetonateThrowsCount = 0;
  let recoveredNonSmokeThrowsCount = 0;
  const matchDetEntityWindow = Math.round(tickRate * 25);
  const matchDetPlayerWindow = Math.round(tickRate * 3.5);
  const matchDetSpatialWindow = Math.round(tickRate * 1.5);
  const findThrownOriginWithTick = (rn, sid, rawType, detTick) => {
    if (rn == null || !sid) return null;
    const normType = normalizeUtilityType(rawType);
    const candidateKeys = normType === 'molotov' || normType === 'incgrenade'
      ? [`${rn}|${sid}|molotov`, `${rn}|${sid}|incgrenade`]
      : [`${rn}|${sid}|${normType}`];
    const maxWindow = maxDetonateMatchTicks;
    let best = null;
    let bestDt = Infinity;
    for (const k of candidateKeys) {
      const list = thrownOriginByKey.get(k);
      if (!list) continue;
      for (const item of list) {
        if (item.used) continue;
        const dt = detTick - item.tick;
        if (dt >= -Math.round(tickRate * 0.5) && dt <= maxWindow && Math.abs(dt) < bestDt) {
          best = item;
          bestDt = Math.abs(dt);
        }
      }
    }
    if (best) best.used = true;
    return best ? { tick: best.tick, pos: best.pos } : null;
  };
  for (const det of detonateRowsForRecovery) {
    const rn = det.round_num != null ? det.round_num : roundForRow(det);
    if (rn == null) continue;
    const normType = normalizeUtilityType(det.type);
    if (!normType || (normType === 'smokegrenade' && grenades.length === 0)) continue;
    const dx = finiteOrNull(det.x);
    const dy = finiteOrNull(det.y);
    if (dx == null || dy == null) continue;
    const dz = finiteOrNull(det.z) ?? 0;
    const detTick = Math.max(0, Math.round(num(det.tick)));
    const rawEnt = det.entity_id;
    const entTrimmed = rawEnt != null ? String(rawEnt).trim() : '';
    const entStr = entTrimmed !== '' && entTrimmed !== '0' ? entTrimmed : null;
    const entVal = entStr == null
      ? null
      : (typeof rawEnt === 'number' && Number.isFinite(rawEnt) ? Math.trunc(rawEnt) : entStr);
    const sid = sidStr(det.thrower_steamid);
    const detPid = sid ? `steam:${sid}` : null;
    const list = utilityByRound.get(rn) || [];
    const alreadyExists = list.some((ut) => {
      if (normalizeUtilityType(ut.utility_type) !== normType) return false;
      const utTick = ut.detonate_tick != null ? num(ut.detonate_tick) : num(ut.throw_tick);
      if (entStr && ut.entity_id != null && String(ut.entity_id).trim() === entStr && Math.abs(utTick - detTick) <= matchDetEntityWindow) {
        return true;
      }
      if (detPid && ut.player_id === detPid && Math.abs(utTick - detTick) <= matchDetPlayerWindow) {
        return true;
      }
      if ((!ut.player_id || !detPid) && Math.abs(utTick - detTick) <= matchDetSpatialWindow && ut.end_position) {
        const dist = Math.hypot(num(ut.end_position.x) - dx, num(ut.end_position.y) - dy);
        if (dist < 96) return true;
      }
      return false;
    });
    if (alreadyExists) continue;

    const endPos = { x: dx, y: dy, z: dz };
    const originMatch = findThrownOriginWithTick(rn, sid, normType, detTick);
    const startPos = originMatch?.pos || endPos;
    const throwTick = originMatch ? Math.max(0, Math.min(detTick, Math.round(num(originMatch.tick)))) : detTick;
    const trajectory = encodeDeltaTrajectory([{ tick: detTick, x: dx, y: dy, z: dz }], {
      scale,
      maxPoints: DEEP_TRAJECTORY_MAX_POINTS,
      throwOrigin: originMatch?.pos || null,
      throwTick,
    });
    if (!trajectory) continue;

    const startCallout = resolveCalloutQuiet(startPos);
    const endCallout = resolveAndCountCallout(endPos);
    const startRadarPos = resolveRadarQuiet(startPos);
    const endRadarPos = resolveAndCountRadar(endPos);
    list.push({
      throw_id: `r${rn}:u${list.length + 1}`,
      dedupe_key: `det:${rn}:${entStr || sid || 'unknown'}:${normType}:${detTick}`,
      entity_id: entVal,
      player_id: detPid,
      utility_type: normType,
      throw_tick: throwTick,
      detonate_tick: detTick,
      start_position: startPos,
      end_position: endPos,
      ...(startCallout !== null ? { start_area_callout: startCallout } : {}),
      ...(endCallout !== null ? { end_area_callout: endCallout } : {}),
      ...(startRadarPos ? { start_radar_position: startRadarPos } : {}),
      ...(endRadarPos ? { end_radar_position: endRadarPos } : {}),
      trajectory,
    });
    utilityByRound.set(rn, list);
    recoveredDetonateThrowsCount += 1;
    if (normType !== 'smokegrenade') recoveredNonSmokeThrowsCount += 1;
  }

  if (recoveredDetonateThrowsCount > 0) {
    warnings.push(`Recovered ${recoveredDetonateThrowsCount} utility throw(s) from detonate events omitted by grenade trajectory decoding.`);
  }
  if (skippedTraj) {
    warnings.push(`${skippedTraj} grenade trajectory group(s) lacked coordinates and were omitted.`);
  }

  // 5. Rounds reconstruction & per-round side mapping
  const overviewRounds = [];
  const deepRounds = [];
  const keyMoments = [];
  const winnerByTeam = { 'team:initial-ct': 0, 'team:initial-t': 0 };
  const teamOpeningWon = { 'team:initial-ct': 0, 'team:initial-t': 0 };
  const teamPistolWon = { 'team:initial-ct': 0, 'team:initial-t': 0 };
  const teamPostPlantWon = { 'team:initial-ct': 0, 'team:initial-t': 0 };
  const ECON_CATEGORIES = ['pistol', 'eco', 'force', 'half_buy', 'full_buy'];
  const CS2_ITEM_PRICES = Object.freeze({
    ak47: 2700, m4a1_silencer: 2900, m4a1: 3000, aug: 3300, sg553: 3000, sg556: 3000,
    famas: 1950, galilar: 1800, awp: 4750, ssg08: 1700, scar20: 5000, g3sg1: 5000,
    mac10: 1050, mp9: 1250, mp7: 1500, mp5sd: 1500, ump45: 1200, p90: 2350, bizon: 1400,
    nova: 1050, xm1014: 2000, mag7: 1300, sawedoff: 1100, m249: 5200, negev: 1700,
    p250: 300, fiveseven: 500, tec9: 500, cz75a: 500, deagle: 700, revolver: 600, elite: 300,
    vest: 650, vesthelm: 1000, kevlar: 650, assaultsuit: 1000, defuser: 400, taser: 200, zeus: 200,
    smokegrenade: 300, flashbang: 200, hegrenade: 300, molotov: 400, incgrenade: 500, decoy: 50,
  });
  const estimateItemPrice = (itemName, rawPrice) => {
    if (rawPrice != null && Number.isFinite(Number(rawPrice)) && Number(rawPrice) >= 0) {
      return Math.round(Number(rawPrice));
    }
    const key = String(itemName || '').toLowerCase().replace(/^weapon_/, '').replace(/^item_/, '').trim();
    return Object.prototype.hasOwnProperty.call(CS2_ITEM_PRICES, key) ? CS2_ITEM_PRICES[key] : 0;
  };
  const emptyEconCategoryAcc = () => ({ rounds: 0, wins: 0, eqSum: 0, eqCount: 0, spendSum: 0, spendCount: 0 });
  const econCategoryAccByTeam = new Map(
    teamIds.map((tid) => [
      tid,
      Object.fromEntries(ECON_CATEGORIES.map((cat) => [cat, emptyEconCategoryAcc()])),
    ])
  );
  const teamHybridEconMeta = new Map(
    teamIds.map((tid) => [tid, { zero_spend_eco_rounds: 0, saved_buy_rounds: 0 }])
  );
  const econCategoryAccByPlayer = new Map();
  const getPlayerEconAcc = (pid, tid) => {
    let rec = econCategoryAccByPlayer.get(pid);
    if (!rec) {
      rec = {
        player_id: pid,
        team_id: tid || null,
        categories: Object.fromEntries(ECON_CATEGORIES.map((cat) => [cat, emptyEconCategoryAcc()])),
        solo_eco_rounds: 0,
        deliberate_eco_rounds: 0,
        saved_weapon_rounds: 0,
        hero_buy_rounds: 0,
        spendSum: 0,
        spendCount: 0,
      };
      econCategoryAccByPlayer.set(pid, rec);
    }
    return rec;
  };
  const playerEconByRnMap = new Map();
  for (const pe of playerEconomy) {
    const rNum = Math.round(num(pe?.round_num));
    const sid = sidStr(pe?.steamid);
    if (!rNum || !sid) continue;
    const list = playerEconByRnMap.get(rNum) || [];
    list.push({
      steamid: sid,
      side: sideFromTeamNum(pe?.side),
      equip_value: pe?.equip_value != null && Number.isFinite(Number(pe.equip_value)) ? Math.max(0, Math.round(num(pe.equip_value))) : null,
      balance: pe?.balance != null && Number.isFinite(Number(pe.balance)) ? Math.max(0, Math.round(num(pe.balance))) : null,
      cash_spent: pe?.cash_spent != null && Number.isFinite(Number(pe.cash_spent)) ? Math.max(0, Math.round(num(pe.cash_spent))) : null,
    });
    playerEconByRnMap.set(rNum, list);
  }
  const classifyPlayerBuyCategory = ({ equipValue, spend, balance, liveOrd, isKnife }) => {
    if (isKnife) return { category: null, isSavedWeapon: false, isDeliberateEco: false, isLowSpend: false };
    const isRegPistol = liveOrd === 1 || liveOrd === 13;
    const isOtStart = liveOrd > 24 && (liveOrd - 25) % 6 === 0;
    const eq = equipValue != null && Number.isFinite(Number(equipValue)) ? Math.max(0, Math.round(num(equipValue))) : null;
    const sp = spend != null && Number.isFinite(Number(spend)) ? Math.max(0, Math.round(num(spend))) : null;
    const bal = balance != null && Number.isFinite(Number(balance)) ? Math.max(0, Math.round(num(balance))) : null;
    const isLowSpend = sp != null && sp <= 350;
    if (isRegPistol) return { category: 'pistol', isSavedWeapon: false, isDeliberateEco: false, isLowSpend };
    if (eq == null) return { category: null, isSavedWeapon: false, isDeliberateEco: false, isLowSpend };
    if (isOtStart && eq <= 1000) return { category: 'pistol', isSavedWeapon: false, isDeliberateEco: false, isLowSpend };
    const isSavedWeapon = isLowSpend && eq >= 2700;
    let category;
    // Hybrid eco: very low gear (< $1,600) OR player spent <= $350 without carrying a rifle (< $2,200)
    if (eq < 1600 || (isLowSpend && eq < 2200)) {
      category = 'eco';
    } else if (eq < 2700) {
      category = 'force';
    } else if (eq < 3900) {
      category = 'half_buy';
    } else {
      category = 'full_buy';
    }
    const isDeliberateEco = category === 'eco' && bal != null && bal >= 2000;
    return { category, isSavedWeapon, isDeliberateEco, isLowSpend };
  };
  const classifyTeamBuyCategory = (teamEquipVal, playerCount, { liveOrd, isKnife, playerEntries = null }) => {
    if (isKnife) return { category: null, avgEquip: null, isZeroSpendEco: false, isSavedBuy: false };
    const isRegPistol = liveOrd === 1 || liveOrd === 13;
    const isOtStart = liveOrd > 24 && (liveOrd - 25) % 6 === 0;
    const rawCount = Math.round(num(playerCount));
    const denom = rawCount > 0 ? Math.min(5, rawCount) : 5;
    const avgEquip = teamEquipVal != null ? Math.round((teamEquipVal / denom) * 10) / 10 : null;
    if (isRegPistol) return { category: 'pistol', avgEquip, isZeroSpendEco: false, isSavedBuy: false };
    if (avgEquip == null) return { category: null, avgEquip: null, isZeroSpendEco: false, isSavedBuy: false };
    // Allow pistol classification on OT start only when equipment matches pistol money (<= $1,000/player)
    if (isOtStart && avgEquip <= 1000) return { category: 'pistol', avgEquip, isZeroSpendEco: false, isSavedBuy: false };

    // Hybrid v2: when per-player economy & spend data exist, resolve deliberate zero-spend ecos,
    // saved-rifle rounds, and 1-hero-save outliers accurately.
    if (Array.isArray(playerEntries) && playerEntries.length >= 3) {
      const n = playerEntries.length;
      const spendKnown = playerEntries.filter((p) => p.spend != null);
      const hasSpend = spendKnown.length >= Math.ceil(n * 0.6);
      const lowSpendCount = spendKnown.filter((p) => p.spend <= 350).length;
      const ecoCount = playerEntries.filter((p) => p.category === 'eco').length;
      const zeroSpendMajority = hasSpend && lowSpendCount >= Math.ceil(n * 0.8);
      if (zeroSpendMajority && avgEquip < 2700) {
        return { category: 'eco', avgEquip, isZeroSpendEco: true, isSavedBuy: false };
      }
      if (n >= 4 && ecoCount >= n - 1) {
        return { category: 'eco', avgEquip, isZeroSpendEco: zeroSpendMajority, isSavedBuy: false };
      }
      if (zeroSpendMajority && avgEquip >= 2700) {
        const savedCat = avgEquip < 3900 ? 'half_buy' : 'full_buy';
        return { category: savedCat, avgEquip, isZeroSpendEco: false, isSavedBuy: true };
      }
    }

    // Standard CS2 fallback thresholds: < $2,000/player eco, < $2,900 force, < $3,900 half_buy
    if (avgEquip < 2000) return { category: 'eco', avgEquip, isZeroSpendEco: false, isSavedBuy: false };
    if (avgEquip < 2900) return { category: 'force', avgEquip, isZeroSpendEco: false, isSavedBuy: false };
    if (avgEquip < 3900) return { category: 'half_buy', avgEquip, isZeroSpendEco: false, isSavedBuy: false };
    return { category: 'full_buy', avgEquip, isZeroSpendEco: false, isSavedBuy: false };
  };
  const roundLiveEndByRn = new Map();
  let roundsWithWinnerSide = 0;
  let mappedWinnerRounds = 0;
  let liveRoundOrdinal = 0;

  rounds.forEach((source, ix) => {
    const rn = Math.max(1, Math.round(num(source.round_num) || (ix + 1)));
    const rid = `round:${rn}`;
    const startVal = source.start_tick != null ? Math.max(0, Math.round(num(source.start_tick))) : null;
    const liveVal = source.freeze_end_tick != null ? Math.max(0, Math.round(num(source.freeze_end_tick))) : startVal;
    const endValRaw = source.official_end_tick ?? source.end_tick;
    const endVal = endValRaw != null ? Math.max(0, Math.round(num(endValRaw))) : null;
    const offEndVal = source.official_end_tick != null ? Math.max(0, Math.round(num(source.official_end_tick))) : endVal;
    const liveEndCandidate = source.end_tick != null ? Math.max(0, Math.round(num(source.end_tick))) : endVal;
    const liveEndVal = (liveEndCandidate != null && liveVal != null && liveEndCandidate >= liveVal && (endVal == null || liveEndCandidate <= endVal))
      ? liveEndCandidate
      : endVal;
    if (liveEndVal != null) roundLiveEndByRn.set(rn, liveEndVal);

    let rStatus = 'valid';
    if (startVal == null || liveVal == null || endVal == null || liveVal < startVal || endVal < liveVal) {
      rStatus = 'invalid';
      warnings.push(`Round ${rn} has missing or out-of-order tick boundaries.`);
    } else if (startVal === endVal || liveVal === endVal) {
      rStatus = 'degraded';
      warnings.push(`Round ${rn} has zero live duration between tick boundaries.`);
    }
    qualityChecks.push({
      check_id: 'round_boundaries',
      status: rStatus === 'valid' ? 'passed' : rStatus === 'invalid' ? 'failed' : 'warning',
      message: `Round ${rn} boundary status: ${rStatus}.`,
      round_id: rid,
    });

    const rEvents = eventRowsByRound.get(rn) || [];
    const votes = { 'team:initial-ct': { CT: 0, T: 0 }, 'team:initial-t': { CT: 0, T: 0 } };
    const addVote = (tm, sd) => {
      if (tm && (sd === 'CT' || sd === 'T') && votes[tm]) votes[tm][sd] += 1;
    };
    if (parsed.roundTickSideLookup) {
      for (const [sid] of playerInfo.entries()) {
        const tm = playerTeam.get(sid);
        const sd = parsed.roundTickSideLookup.get(`${rn}:${sid}`);
        if (tm && sd) addVote(tm, sd);
      }
    }
    for (const ev of rEvents) {
      const aSid = ev.actor_id ? ev.actor_id.replace(/^steam:/, '') : '';
      if (aSid) addVote(playerTeam.get(aSid), ev.side);
      for (const tid of ev.target_ids || []) {
        const tSid = tid.replace(/^steam:/, '');
        addVote(playerTeam.get(tSid), sideFromTeamNum(ev.data?.victim_side));
      }
    }

    const pickSide = (tm) => {
      const v = votes[tm];
      if (v.CT === 0 && v.T === 0) return null;
      return v.CT >= v.T ? 'CT' : 'T';
    };
    const sideByTeam = {
      'team:initial-ct': pickSide('team:initial-ct'),
      'team:initial-t': pickSide('team:initial-t'),
    };
    if (sideByTeam['team:initial-ct'] && !sideByTeam['team:initial-t']) {
      sideByTeam['team:initial-t'] = sideByTeam['team:initial-ct'] === 'CT' ? 'T' : 'CT';
    } else if (sideByTeam['team:initial-t'] && !sideByTeam['team:initial-ct']) {
      sideByTeam['team:initial-ct'] = sideByTeam['team:initial-t'] === 'CT' ? 'T' : 'CT';
    }

    for (const ev of rEvents) {
      const aSid = ev.actor_id ? ev.actor_id.replace(/^steam:/, '') : '';
      if (aSid && playerTeam.has(aSid)) ev.team_id = playerTeam.get(aSid);
      else if (ev.side) ev.team_id = teamIds.find((t) => sideByTeam[t] === ev.side) || null;
    }

    const isKnife = Boolean(source.is_knife_round);
    let winnerSide = sideFromTeamNum(source.winner_side);
    let winnerTeam = winnerSide ? (teamIds.find((t) => sideByTeam[t] === winnerSide) || null) : null;

    // Cross-check & reconcile against persistent team_rounds_total delta from parseTicks (immune to enum & halftime swap bugs)
    if (!isKnife && parsed.roundStartScoreByRn && (parsed.roundEndScoreByRn || parsed.roundStartScoreByRn.get(rn + 1))) {
      const sSnap = parsed.roundStartScoreByRn.get(rn);
      const eSnap = parsed.roundEndScoreByRn?.get(rn) || null;
      const nextStartSnap = parsed.roundStartScoreByRn.get(rn + 1) || null;
      const teamScoreMin = (bySid) => {
        const acc = { 'team:initial-ct': null, 'team:initial-t': null };
        for (const [sid, val] of Object.entries(bySid)) {
          const tm = playerTeam.get(sid);
          if (!tm) continue;
          acc[tm] = acc[tm] == null ? num(val) : Math.max(acc[tm], num(val));
        }
        return acc;
      };
      const checkDeltaScores = (stScores, enScores) => {
        const ct0 = stScores['team:initial-ct'];
        const ct1 = enScores['team:initial-ct'];
        const t0 = stScores['team:initial-t'];
        const t1 = enScores['team:initial-t'];
        if (ct0 == null || ct1 == null || t0 == null || t1 == null) return null;
        const d0 = ct1 - ct0;
        const d1 = t1 - t0;
        return (d0 === 1 && d1 === 0) ? 'team:initial-ct' : ((d1 === 1 && d0 === 0) ? 'team:initial-t' : null);
      };
      if (sSnap?.bySid) {
        const stScores = teamScoreMin(sSnap.bySid);
        let deltaWinner = eSnap?.bySid ? checkDeltaScores(stScores, teamScoreMin(eSnap.bySid)) : null;
        if (!deltaWinner && nextStartSnap?.bySid) {
          deltaWinner = checkDeltaScores(stScores, teamScoreMin(nextStartSnap.bySid));
        }
        if (deltaWinner && deltaWinner !== winnerTeam) {
          winnerTeam = deltaWinner;
          if (sideByTeam[deltaWinner]) winnerSide = sideByTeam[deltaWinner];
        }
      }
    }

    if (winnerSide && !isKnife) roundsWithWinnerSide += 1;
    if (winnerTeam && !isKnife) {
      winnerByTeam[winnerTeam] = (winnerByTeam[winnerTeam] || 0) + 1;
      mappedWinnerRounds += 1;
    }

    if (!isKnife) liveRoundOrdinal += 1;
    const half = isKnife
      ? null
      : (liveRoundOrdinal <= 24 ? (Math.floor((liveRoundOrdinal - 1) / 12) + 1) : (3 + Math.floor((liveRoundOrdinal - 25) / 3)));
    const phase = isKnife ? 'knife' : liveRoundOrdinal <= 24 ? 'regulation' : 'overtime';
    if (!isKnife && half != null) {
      for (const team of teamsOut) {
        const s = sideByTeam[team.team_id];
        if (s && !team.side_by_half.some((x) => x.half === half)) {
          team.side_by_half.push({ half, side: s });
        }
      }
    }

    if (startVal != null && endVal != null) {
      const outOfRange = rEvents.filter((ev) => ev.tick < startVal || ev.tick > Math.max(endVal, offEndVal || endVal));
      qualityChecks.push({
        check_id: 'event_ticks_within_round',
        status: outOfRange.length ? 'warning' : 'passed',
        message: `${outOfRange.length} event(s) outside decoded boundaries for round ${rn}.`,
        round_id: rid,
        ...(outOfRange.length ? { event_ids: outOfRange.slice(0, 20).map((e) => e.event_id) } : {}),
      });
      if (outOfRange.length) {
        warnings.push(`Round ${rn} has ${outOfRange.length} event(s) outside decoded tick boundaries.`);
        if (rStatus === 'valid') rStatus = 'degraded';
      }
    }

    const duration = (rStatus === 'valid' && tickRate > 0 && liveVal != null && endVal != null && endVal > liveVal)
      ? Math.round(((endVal - liveVal) / tickRate) * 1000) / 1000
      : null;
    if (rStatus !== 'valid') {
      for (const ev of rEvents) ev.elapsed_seconds = null;
    }

    const rEconRows = roundEconomy.filter((e) => Math.round(num(e.round_num)) === rn);
    const purchases = itemEvents
      .filter((it) => it.round_num === rn)
      .map((it) => ({
        tick: it.tick,
        player_id: `steam:${it.steamid}`,
        item_id: String(it.item_name),
        price: it.price,
      }));
    const teamStartValues = {};
    const teamPlayerCounts = {};
    for (const er of rEconRows) {
      const tm = teamIds.find((t) => sideByTeam[t] === sideFromTeamNum(er.side));
      if (tm && er.equipment_value != null) {
        teamStartValues[tm] = Math.max(0, Math.round(num(er.equipment_value)));
        if (er.player_count != null && num(er.player_count) > 0) {
          teamPlayerCounts[tm] = Math.min(5, Math.round(num(er.player_count)));
        }
      }
    }
    const purchaseSpendBySid = new Map();
    for (const p of purchases) {
      const sid = String(p.player_id || '').replace(/^steam:/, '');
      if (!sid) continue;
      purchaseSpendBySid.set(sid, (purchaseSpendBySid.get(sid) || 0) + estimateItemPrice(p.item_id, p.price));
    }
    const rPlayerEconRaw = playerEconByRnMap.get(rn) || [];
    const playerEntriesByTeam = { 'team:initial-ct': [], 'team:initial-t': [] };
    if (!isKnife && rPlayerEconRaw.length) {
      for (const pe of rPlayerEconRaw) {
        const tm = playerTeam.get(pe.steamid) || teamIds.find((t) => sideByTeam[t] === pe.side) || null;
        if (!tm || !playerEntriesByTeam[tm]) continue;
        const spendVal = pe.cash_spent != null
          ? pe.cash_spent
          : (purchases.length ? (purchaseSpendBySid.get(pe.steamid) ?? 0) : null);
        const cls = classifyPlayerBuyCategory({
          equipValue: pe.equip_value,
          spend: spendVal,
          balance: pe.balance,
          liveOrd: liveRoundOrdinal,
          isKnife,
        });
        playerEntriesByTeam[tm].push({
          player_id: `steam:${pe.steamid}`,
          team_id: tm,
          equip_value: pe.equip_value,
          spend: spendVal,
          balance: pe.balance,
          ...cls,
        });
      }
    }

    const econStatus = rEconRows.length >= 2 ? 'complete' : (rEconRows.length > 0 || purchases.length > 0 ? 'partial' : 'unavailable');
    const isRegulationPistol = !isKnife && (liveRoundOrdinal === 1 || liveRoundOrdinal === 13);
    const economyTagByTeam = {};
    const teamAvgEquipValues = {};
    const roundSpecialTags = [];
    if (!isKnife) {
      for (const tid of teamIds) {
        const startVal = Object.prototype.hasOwnProperty.call(teamStartValues, tid) ? teamStartValues[tid] : null;
        const tEntries = playerEntriesByTeam[tid] || [];
        const { category, avgEquip, isZeroSpendEco, isSavedBuy } = classifyTeamBuyCategory(startVal, teamPlayerCounts[tid], {
          liveOrd: liveRoundOrdinal,
          isKnife,
          playerEntries: tEntries.length ? tEntries : null,
        });
        if (avgEquip != null) teamAvgEquipValues[tid] = avgEquip;
        if (category) economyTagByTeam[tid] = category;
        const hMeta = teamHybridEconMeta.get(tid);
        if (hMeta) {
          if (isZeroSpendEco) hMeta.zero_spend_eco_rounds += 1;
          if (isSavedBuy) hMeta.saved_buy_rounds += 1;
        }
      }
      if (isRegulationPistol || Object.values(economyTagByTeam).some((c) => c === 'pistol')) {
        roundSpecialTags.push('pistol_round');
      }
      for (const tid of teamIds) {
        const cat = economyTagByTeam[tid];
        if (!cat) continue;
        const acc = econCategoryAccByTeam.get(tid)?.[cat];
        if (!acc) continue;
        acc.rounds += 1;
        if (winnerTeam === tid) acc.wins += 1;
        if (teamStartValues[tid] != null) {
          acc.eqSum += teamStartValues[tid];
          acc.eqCount += 1;
        }
        const tEntries = playerEntriesByTeam[tid] || [];
        for (const pe of tEntries) {
          if (!pe.category) continue;
          const pAcc = getPlayerEconAcc(pe.player_id, tid);
          const pc = pAcc.categories[pe.category];
          if (pc) {
            pc.rounds += 1;
            if (winnerTeam === tid) pc.wins += 1;
            if (pe.equip_value != null) {
              pc.eqSum += pe.equip_value;
              pc.eqCount += 1;
            }
            if (pe.spend != null) {
              pc.spendSum += pe.spend;
              pc.spendCount += 1;
            }
          }
          if (pe.spend != null) {
            pAcc.spendSum += pe.spend;
            pAcc.spendCount += 1;
          }
          if (pe.category === 'eco' && cat && cat !== 'eco' && cat !== 'pistol') {
            pAcc.solo_eco_rounds += 1;
          }
          if (pe.isDeliberateEco) {
            pAcc.deliberate_eco_rounds += 1;
          }
          if (pe.isSavedWeapon) {
            pAcc.saved_weapon_rounds += 1;
          }
          if (cat === 'eco' && (pe.category === 'force' || pe.category === 'half_buy' || pe.category === 'full_buy')) {
            pAcc.hero_buy_rounds += 1;
          }
        }
      }
    }

    const firstKill = [...rEvents]
      .sort((a, b) => num(a?.tick) - num(b?.tick))
      .find((e) => {
        if (e.type !== 'kill' || !e.actor_id) return false;
        if (e.data?.credits_player_kill_stat === false || e.data?.teamkill === true) return false;
        const vicId = e.target_ids?.[0] || null;
        if (vicId && e.actor_id === vicId) return false;
        const aSid = String(e.actor_id).replace(/^steam:/, '');
        const vSid = vicId ? String(vicId).replace(/^steam:/, '') : '';
        const aTm = playerTeam.get(aSid) || null;
        const vTm = vSid ? (playerTeam.get(vSid) || null) : null;
        if (aTm && vTm && aTm === vTm) return false;
        const aSideEv = sideFromTeamNum(e.data?.attacker_side) || e.side || null;
        const vSideEv = sideFromTeamNum(e.data?.victim_side) || null;
        if ((!aTm || !vTm) && aSideEv && vSideEv && aSideEv === vSideEv) return false;
        return true;
      }) || null;
    if (firstKill) {
      keyMoments.push({
        round_id: rid,
        event_id: firstKill.event_id,
        tick: firstKill.tick,
        category: 'first_kill',
        importance: 'medium',
        factual_label: 'First recorded kill in round',
        ...(firstKill.area_callout ? { area_callout: firstKill.area_callout } : {}),
        ...(firstKill.radar_position ? { radar_position: firstKill.radar_position } : {}),
      });
    }
    const isRealPlantEv = (e) => {
      if (e.type !== 'bomb') return false;
      const evName = String(e.data?.event || '').toLowerCase();
      return evName.includes('plant') && !evName.includes('begin') && !evName.includes('abort');
    };
    const isRealDefuseEv = (e) => {
      if (e.type !== 'bomb') return false;
      const evName = String(e.data?.event || '').toLowerCase();
      return evName.includes('defus') && !evName.includes('begin') && !evName.includes('abort');
    };
    const plantEv = !isKnife ? (rEvents.find(isRealPlantEv) || null) : null;
    const bombPlantCallout = plantEv?.area_callout || null;
    const bombPlantRadarPos = plantEv?.radar_position || null;
    const defuseEv = !isKnife ? (rEvents.find(isRealDefuseEv) || null) : null;
    const keyIds = Array.from(new Set([firstKill?.event_id, plantEv?.event_id, defuseEv?.event_id].filter(Boolean)));

    if (!isKnife && winnerTeam) {
      if (firstKill?.team_id === winnerTeam) teamOpeningWon[winnerTeam] = (teamOpeningWon[winnerTeam] || 0) + 1;
      if (isRegulationPistol) teamPistolWon[winnerTeam] = (teamPistolWon[winnerTeam] || 0) + 1;
      if (plantEv && sideByTeam[winnerTeam] === 'T') teamPostPlantWon[winnerTeam] = (teamPostPlantWon[winnerTeam] || 0) + 1;
    }

    overviewRounds.push({
      round_id: rid,
      round_number: rn,
      half,
      winner_team_id: winnerTeam,
      winner_side: winnerSide || null,
      start_tick: startVal,
      live_start_tick: liveVal,
      end_tick: endVal,
      duration_seconds: duration,
      economy_status: econStatus,
      quality_status: rStatus,
      key_event_ids: keyIds,
      round_summary: `Phase: ${phase}; winner side: ${winnerSide || 'unknown'}; recorded events: ${rEvents.length}.`.slice(0, 500),
      ...(bombPlantCallout ? { bomb_plant_callout: bombPlantCallout } : {}),
      ...(bombPlantRadarPos ? { bomb_plant_radar_position: bombPlantRadarPos } : {}),
      ...(Object.keys(economyTagByTeam).length ? { economy_tag_by_team: economyTagByTeam } : {}),
      ...(roundSpecialTags.length ? { economy_special_tags: roundSpecialTags } : {}),
    });

    deepRounds.push({
      round_id: rid,
      round_number: rn,
      half,
      phase,
      side_by_team: sideByTeam,
      boundaries: {
        freeze_start_tick: startVal,
        live_start_tick: liveVal,
        end_tick: endVal,
        official_end_tick: offEndVal,
        duration_seconds_live: duration,
        status: rStatus,
        source_event_ids: [],
      },
      outcome: {
        winner_team_id: winnerTeam,
        winner_side: winnerSide || null,
        reason: source.reason_name != null ? String(source.reason_name) : (source.reason != null ? String(source.reason) : null),
      },
      economy: {
        status: econStatus,
        team_start_values: teamStartValues,
        ...(Object.keys(teamAvgEquipValues).length ? { team_avg_equipment_values: teamAvgEquipValues } : {}),
        ...(Object.keys(economyTagByTeam).length ? { team_buy_categories: economyTagByTeam } : {}),
        ...(roundSpecialTags.length ? { special_tags: roundSpecialTags } : {}),
        purchases,
      },
      events: rEvents,
      snapshots_by_player: replayRowsByRound.has(rn)
        ? buildRoundSnapshotsByPlayer(replayRowsByRound.get(rn), {
          quantization: scale,
          baseIntervalTicks: replayBaseInterval,
          eventWindowSampling: replayEventWindow,
          adaptiveHz: replayAdaptiveHz,
          combatIntervalTicks: replayCombatInterval,
        })
        : [],
      utility_throws: utilityByRound.get(rn) || [],
    });
  });

  // Resolve authoritative final match score from CS2 team_rounds_total mapped to persistent teams (mode per team so 1 stray player swap never corrupts score)
  const hasKnifeRound = rounds.some((r) => r.is_knife_round);
  const nonKnifeRoundsCount = rounds.filter((r) => !r.is_knife_round).length;
  let finalScoreByTeam = null;
  const pickModeScore = (countsMap) => {
    let bestScore = null;
    let bestVotes = -1;
    for (const [sc, cnt] of countsMap.entries()) {
      if (cnt > bestVotes || (cnt === bestVotes && sc > bestScore)) {
        bestVotes = cnt;
        bestScore = sc;
      }
    }
    return bestScore;
  };
  if (Array.isArray(parsed.finalScoreSnapshots) && parsed.finalScoreSnapshots.length) {
    for (const snap of parsed.finalScoreSnapshots) {
      const votes0 = new Map();
      const votes1 = new Map();
      for (const row of snap.rows || []) {
        const tm = playerTeam.get(row.sid);
        const sc = Math.max(0, Math.round(num(row.score)));
        if (tm === 'team:initial-ct') votes0.set(sc, (votes0.get(sc) || 0) + 1);
        else if (tm === 'team:initial-t') votes1.set(sc, (votes1.get(sc) || 0) + 1);
      }
      const s0 = pickModeScore(votes0);
      const s1 = pickModeScore(votes1);
      if (s0 != null && s1 != null) {
        const prevSum = finalScoreByTeam ? (finalScoreByTeam['team:initial-ct'] + finalScoreByTeam['team:initial-t']) : -1;
        if (s0 + s1 >= prevSum) {
          finalScoreByTeam = { 'team:initial-ct': s0, 'team:initial-t': s1, tick: snap.tick };
        }
      }
    }
  }

  const teamMappingComplete = roundsWithWinnerSide === mappedWinnerRounds && teamsOut.every((t) => t.player_ids.length > 0);
  const tally0 = winnerByTeam['team:initial-ct'] || 0;
  const tally1 = winnerByTeam['team:initial-t'] || 0;
  const tallyTotal = tally0 + tally1;

  let scoreSource = 'round_end_tally';
  let reconciledFromScoreboard = false;
  let finalScores = {
    'team:initial-ct': teamMappingComplete ? tally0 : null,
    'team:initial-t': teamMappingComplete ? tally1 : null,
  };

  if (finalScoreByTeam) {
    const f0 = finalScoreByTeam['team:initial-ct'];
    const f1 = finalScoreByTeam['team:initial-t'];
    const finalTotal = f0 + f1;
    const plausibleTotal = finalTotal > 0 && (
      tallyTotal === 0 ||
      finalTotal === nonKnifeRoundsCount ||
      (f0 >= tally0 && f1 >= tally1 && finalTotal <= nonKnifeRoundsCount + 2) ||
      (!hasKnifeRound && finalTotal <= nonKnifeRoundsCount + 2 && Math.abs(finalTotal - tallyTotal) <= 4) ||
      (hasKnifeRound && finalTotal <= nonKnifeRoundsCount && Math.abs(finalTotal - tallyTotal) <= 4)
    );
    if (plausibleTotal) {
      if (!teamMappingComplete || f0 !== tally0 || f1 !== tally1) {
        reconciledFromScoreboard = true;
        scoreSource = 'team_rounds_total';
      }
      finalScores = { 'team:initial-ct': f0, 'team:initial-t': f1 };
    }
  }

  for (const team of teamsOut) {
    team.score = finalScores[team.team_id];
  }
  const hasFinalScores = teamsOut[0].score != null && teamsOut[1].score != null;
  const authoritativeScoreRounds = hasFinalScores
    ? Math.max(0, Number(teamsOut[0].score) + Number(teamsOut[1].score))
    : 0;
  const reconciledScoreRounds = (
    authoritativeScoreRounds > 0 &&
    nonKnifeRoundsCount > authoritativeScoreRounds &&
    (authoritativeScoreRounds >= tallyTotal || scoreSource === 'team_rounds_total')
  ) ? authoritativeScoreRounds : null;
  const winnerTeamId = hasFinalScores && teamsOut[0].score !== teamsOut[1].score
    ? (teamsOut[0].score > teamsOut[1].score ? teamsOut[0].team_id : teamsOut[1].team_id)
    : null;

  if (reconciledFromScoreboard) {
    warnings.push(`Final match score reconciled from CS2 scoreboard team_rounds_total (${teamsOut[0].score}:${teamsOut[1].score}); decoded round_end tally was ${tally0}:${tally1}.`);
  }

  qualityChecks.push({
    check_id: 'aggregate_reconciliation',
    status: hasFinalScores ? (reconciledFromScoreboard ? 'warning' : 'passed') : 'warning',
    message: hasFinalScores
      ? (reconciledFromScoreboard
        ? `Final score reconciled from ${scoreSource} (${teamsOut[0].score}:${teamsOut[1].score}) vs round_end tally (${tally0}:${tally1}).`
        : `Team wins sum (${tallyTotal}) matches rounds with winner_side (${roundsWithWinnerSide}) and scoreboard.`)
      : 'Could not map every round winner to a persistent team roster.',
    round_id: null,
  });

  // Compute player-level & round-level utility + deep metrics (excluding knife rounds)
  const EFFECTIVE_BLIND_MIN_SECONDS = 1.0;
  const MIN_BLIND_EVENT_SEC = 0.1;
  const tradeWindowTicks = Math.round(tickRate * 5);
  const openingDeathsByP = new Map();
  const untradedDeathsByP = new Map();
  const flashAssistsByP = new Map();
  const effectiveBlindsByP = new Map();
  const enemyBlindsByP = new Map();
  const teamBlindsByP = new Map();
  const selfBlindsByP = new Map();
  const enemyBlindDurByP = new Map();
  const teamBlindDurByP = new Map();
  const selfBlindDurByP = new Map();
  const effectiveFlashThrowsByP = new Map();
  const bestFlashByP = new Map();
  const bestFlashByTeam = new Map();
  let bestFlashMatch = null;
  const round2Flash = (v) => Math.round(num(v) * 100) / 100;
  const isBetterFlashCandidate = (candidate, current) => {
    if (!candidate || !(num(candidate.enemy_blind_duration_sec) > 0) || !(num(candidate.enemies_blinded) > 0)) return false;
    if (!current) return true;
    const cDur = round2Flash(candidate.enemy_blind_duration_sec);
    const curDur = round2Flash(current.enemy_blind_duration_sec);
    if (cDur !== curDur) return cDur > curDur;
    const cEn = num(candidate.enemies_blinded);
    const curEn = num(current.enemies_blinded);
    if (cEn !== curEn) return cEn > curEn;
    const cTm = num(candidate.teammates_blinded);
    const curTm = num(current.teammates_blinded);
    if (cTm !== curTm) return cTm < curTm;
    const cTick = candidate.tick != null ? num(candidate.tick) : Infinity;
    const curTick = current.tick != null ? num(current.tick) : Infinity;
    return cTick < curTick;
  };
  const considerBestFlash = (mapOrNull, key, candidate) => {
    if (!candidate || !(num(candidate.enemy_blind_duration_sec) > 0) || !(num(candidate.enemies_blinded) > 0)) return;
    if (mapOrNull) {
      if (isBetterFlashCandidate(candidate, mapOrNull.get(key) || null)) {
        mapOrNull.set(key, candidate);
      }
    } else if (isBetterFlashCandidate(candidate, bestFlashMatch)) {
      bestFlashMatch = candidate;
    }
  };
  const buildFlashMetricsObject = ({
    includeOverviewMeta = false,
    blindsAvailable = false,
    throwsAvailable = false,
    flashThrowsCount = 0,
    enemyBlindDur = 0,
    enemyBlindCount = 0,
    effectiveFlashCount = null,
    teamBlindDur = 0,
    teamBlindCount = 0,
    selfBlindDur = 0,
    selfBlindCount = 0,
    bestFlash = null,
  }) => {
    const enemyDurOut = blindsAvailable ? round2Flash(enemyBlindDur) : null;
    const avgPerFlash = (blindsAvailable && throwsAvailable && flashThrowsCount > 0)
      ? round2Flash(enemyBlindDur / flashThrowsCount)
      : null;
    const base = {
      enemy_blind_duration_total_sec: enemyDurOut,
      enemy_blind_avg_sec_per_flash: avgPerFlash,
      enemy_blind_count: blindsAvailable ? Math.max(0, Math.round(num(enemyBlindCount))) : null,
      effective_flash_count: (blindsAvailable && throwsAvailable && effectiveFlashCount != null)
        ? Math.max(0, Math.round(num(effectiveFlashCount)))
        : null,
      team_blind_duration_total_sec: blindsAvailable ? round2Flash(teamBlindDur) : null,
      team_blind_count: blindsAvailable ? Math.max(0, Math.round(num(teamBlindCount))) : null,
      self_blind_duration_total_sec: blindsAvailable ? round2Flash(selfBlindDur) : null,
      self_blind_count: blindsAvailable ? Math.max(0, Math.round(num(selfBlindCount))) : null,
      best_flash_throw: blindsAvailable ? (bestFlash || null) : null,
    };
    if (!includeOverviewMeta) return base;
    let status = 'unavailable';
    let limitation = null;
    if (!blindsAvailable) {
      status = 'unavailable';
      limitation = 'Player blind events were not decoded.';
    } else if (!throwsAvailable) {
      status = 'limited';
      limitation = 'Grenade throw counts absent; per-flash average duration and effective flash throw counts are unavailable.';
    } else {
      status = 'available';
      limitation = null;
    }
    return { status, ...base, limitation };
  };
  const utilDamageByP = new Map();
  const heDamageByP = new Map();
  const molotovDamageByP = new Map();
  const teamUtilDamageByP = new Map();
  const throwsByP = new Map();
  const failedThrowsByP = new Map();
  const emptyModelCAcc = () => ({
    total_evaluated: 0,
    scored_count: 0,
    score_sum: 0,
    tier_counts: {
      direct_impact: 0,
      tactical_denial: 0,
      neutral_insufficient: 0,
      wasted_failed: 0,
    },
  });
  const recordModelCAcc = (acc, mcRes) => {
    if (!acc || !mcRes) return;
    const tier = mcRes.utility_impact_tier;
    if (tier && Object.prototype.hasOwnProperty.call(acc.tier_counts, tier)) {
      acc.tier_counts[tier] += 1;
    }
    acc.total_evaluated += 1;
    if (mcRes.utility_score != null && Number.isFinite(Number(mcRes.utility_score))) {
      acc.scored_count += 1;
      acc.score_sum += Number(mcRes.utility_score);
    }
  };
  const finalizeModelCSummary = (acc) => {
    if (!acc || acc.total_evaluated <= 0) return null;
    return {
      model_version: UTILITY_MODEL_VERSION,
      total_evaluated: acc.total_evaluated,
      scored_count: acc.scored_count,
      avg_utility_score: acc.scored_count > 0 ? Math.round((acc.score_sum / acc.scored_count) * 10) / 10 : null,
      tier_counts: { ...acc.tier_counts },
    };
  };
  const modelCAccByP = new Map();
  const modelCAccByTeam = new Map(teamIds.map((tid) => [tid, emptyModelCAcc()]));
  const modelCAccMatch = emptyModelCAcc();
  const nonKnifeDeathsByP = new Map();
  const deathsCheckedByP = new Map();
  const unusedUtilCountByP = new Map();
  const unusedUtilValueByP = new Map();
  const unusedUtilByTypeByP = new Map();

  const emptyClutchStats = () => ({
    attempts: 0,
    wins: 0,
    saves: 0,
    losses: 0,
    v1: { attempts: 0, wins: 0, saves: 0, losses: 0 },
    v2: { attempts: 0, wins: 0, saves: 0, losses: 0 },
    v3: { attempts: 0, wins: 0, saves: 0, losses: 0 },
  });
  const emptyManAdvStats = () => ({ opp5v4: 0, wins5v4: 0, opp4v3: 0, wins4v3: 0 });
  const emptyManDisStats = () => ({ sit4v5: 0, wins4v5: 0 });
  const emptyMultiKillStats = () => ({ k2: 0, k3: 0, k4: 0, k5: 0, total: 0 });
  const emptyPostPlantTeam = () => ({ t_plants: 0, t_post_plant_wins: 0, ct_retake_attempts: 0, ct_retake_wins: 0 });
  const clutchesByP = new Map();
  const clutchesByTeam = new Map(teamIds.map((tid) => [tid, emptyClutchStats()]));
  const manAdvByTeam = new Map(teamIds.map((tid) => [tid, emptyManAdvStats()]));
  const manDisByTeam = new Map(teamIds.map((tid) => [tid, emptyManDisStats()]));
  const multiKillsByP = new Map();
  const multiKillsByTeam = new Map(teamIds.map((tid) => [tid, emptyMultiKillStats()]));
  const earlyDeathsByP = new Map();
  const validTimingDeathsByP = new Map();
  const earlyDeathsByTeam = new Map(teamIds.map((tid) => [tid, 0]));
  const postPlantKillsByP = new Map();
  const postPlantDeathsByP = new Map();
  const postPlantByTeam = new Map(teamIds.map((tid) => [tid, emptyPostPlantTeam()]));
  const swingTotalByP = new Map();
  const swingRoundsByP = new Map();
  let swingRoundsComputedCount = 0;
  const emptyPlayerSideAcc = () => ({
    rounds_played: 0,
    rounds_won: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    headshot_kills: 0,
    damage_dealt: 0,
    kast_rounds: 0,
    opening_kills: 0,
    opening_deaths: 0,
    trade_kills: 0,
    untraded_deaths: 0,
    utility_damage: 0,
    clutches_won: 0,
    flash_assists: 0,
    multi_kill_2k: 0,
    multi_kill_3k: 0,
    multi_kill_4k: 0,
    multi_kill_5k: 0,
    swing_total: 0,
    swing_rounds: 0,
    own_econ_sum: 0,
    own_econ_count: 0,
    opp_econ_sum: 0,
    opp_econ_count: 0,
  });
  const playerSideAcc = new Map();
  const getPSideAcc = (pid, side) => {
    if (!pid || (side !== 'CT' && side !== 'T')) return null;
    let obj = playerSideAcc.get(pid);
    if (!obj) {
      obj = { CT: emptyPlayerSideAcc(), T: emptyPlayerSideAcc() };
      playerSideAcc.set(pid, obj);
    }
    return obj[side];
  };
  const emptyTeamSideAcc = () => ({
    rounds_played: 0,
    rounds_won: 0,
    opening_rounds_won: 0,
    post_plant_rounds_won: 0,
    retakes_won: 0,
  });
  const teamSideAcc = new Map(teamIds.map((tid) => [tid, { CT: emptyTeamSideAcc(), T: emptyTeamSideAcc() }]));
  const canComputeTactical = Boolean(kills.length && teamMappingComplete && teamsOut.every((t) => t.player_ids.length >= 2));
  const hasBombDataset = bomb.length > 0;
  let validTacticalRoundsCount = 0;
  let validTimingRoundsCount = 0;
  let validMultiKillRoundsCount = 0;
  let validPostPlantRoundsCount = 0;
  let totalNonKnifeRoundsForTactical = 0;

  const emptyThrowCounts = () => ({
    total: 0,
    flashbang: 0,
    smokegrenade: 0,
    hegrenade: 0,
    molotov_inc: 0,
    decoy: 0,
  });
  const addThrowTypeCount = (bucket, utilType) => {
    const t = String(utilType || '').toLowerCase().trim().replace(/^weapon_/, '');
    if (t === 'flashbang' || t === 'flash') { bucket.flashbang += 1; bucket.total += 1; }
    else if (t === 'smokegrenade' || t === 'smoke') { bucket.smokegrenade += 1; bucket.total += 1; }
    else if (t === 'hegrenade' || t === 'he') { bucket.hegrenade += 1; bucket.total += 1; }
    else if (t === 'molotov' || t === 'incgrenade' || t === 'incendiary' || t === 'inferno') { bucket.molotov_inc += 1; bucket.total += 1; }
    else if (t === 'decoy') { bucket.decoy += 1; bucket.total += 1; }
  };
  const classifyUtilWeapon = (weaponId) => {
    const w = String(weaponId || '').toLowerCase().replace(/^weapon_/, '');
    if (w === 'hegrenade') return 'he';
    if (w === 'inferno' || w === 'molotov' || w === 'incgrenade' || w === 'incendiary') return 'molotov';
    if (w === 'flashbang' || w === 'smokegrenade' || w === 'decoy') return 'other_util';
    return null;
  };
  const WEAPON_CATALOG = {
    // Rifles
    ak47: { display_name: 'AK-47', category: 'rifle' },
    m4a1_silencer: { display_name: 'M4A1-S', category: 'rifle' },
    m4a1: { display_name: 'M4A4', category: 'rifle' },
    aug: { display_name: 'AUG', category: 'rifle' },
    sg556: { display_name: 'SG 553', category: 'rifle' },
    famas: { display_name: 'FAMAS', category: 'rifle' },
    galilar: { display_name: 'Galil AR', category: 'rifle' },
    // Snipers
    awp: { display_name: 'AWP', category: 'sniper' },
    ssg08: { display_name: 'SSG 08', category: 'sniper' },
    scar20: { display_name: 'SCAR-20', category: 'sniper' },
    g3sg1: { display_name: 'G3SG1', category: 'sniper' },
    // SMGs
    mac10: { display_name: 'MAC-10', category: 'smg' },
    mp9: { display_name: 'MP9', category: 'smg' },
    mp7: { display_name: 'MP7', category: 'smg' },
    mp5sd: { display_name: 'MP5-SD', category: 'smg' },
    ump45: { display_name: 'UMP-45', category: 'smg' },
    p90: { display_name: 'P90', category: 'smg' },
    bizon: { display_name: 'PP-Bizon', category: 'smg' },
    // Pistols
    glock: { display_name: 'Glock-18', category: 'pistol' },
    usp_silencer: { display_name: 'USP-S', category: 'pistol' },
    hkp2000: { display_name: 'P2000', category: 'pistol' },
    p250: { display_name: 'P250', category: 'pistol' },
    fiveseven: { display_name: 'Five-SeveN', category: 'pistol' },
    tec9: { display_name: 'Tec-9', category: 'pistol' },
    cz75a: { display_name: 'CZ75-Auto', category: 'pistol' },
    deagle: { display_name: 'Desert Eagle', category: 'pistol' },
    revolver: { display_name: 'R8 Revolver', category: 'pistol' },
    elite: { display_name: 'Dual Berettas', category: 'pistol' },
    // Shotguns
    nova: { display_name: 'Nova', category: 'shotgun' },
    xm1014: { display_name: 'XM1014', category: 'shotgun' },
    mag7: { display_name: 'MAG-7', category: 'shotgun' },
    sawedoff: { display_name: 'Sawed-Off', category: 'shotgun' },
    // Heavy
    m249: { display_name: 'M249', category: 'heavy' },
    negev: { display_name: 'Negev', category: 'heavy' },
    // Utility
    hegrenade: { display_name: 'HE Grenade', category: 'utility' },
    molotov: { display_name: 'Molotov', category: 'utility' },
    incgrenade: { display_name: 'Incendiary', category: 'utility' },
    inferno: { display_name: 'Molotov/Incendiary', category: 'utility' },
    flashbang: { display_name: 'Flashbang', category: 'utility' },
    smokegrenade: { display_name: 'Smoke Grenade', category: 'utility' },
    decoy: { display_name: 'Decoy', category: 'utility' },
    // Melee / other
    knife: { display_name: 'Knife', category: 'melee' },
    taser: { display_name: 'Zeus x27', category: 'other' },
  };
  const SILENCED_BASE_TO_VAR = {
    m4a1: 'm4a1_silencer',
    hkp2000: 'usp_silencer',
  };
  const canonicalizeWeaponId = (rawWeapon) => {
    const w = String(rawWeapon || '').trim().toLowerCase().replace(/^weapon_/, '').replace(/_off$/, '');
    if (!w) return 'unknown';
    if (w === 'm4a1-s' || w === 'm4a1s') return 'm4a1_silencer';
    if (w === 'm4a4') return 'm4a1';
    if (w === 'usp-s' || w === 'usps') return 'usp_silencer';
    if (w === 'p2000') return 'hkp2000';
    if (w === 'cz75') return 'cz75a';
    if (w === 'sg553') return 'sg556';
    if (w === 'incendiary') return 'incgrenade';
    if (w === 'planted_c4' || w === 'c4') return 'c4';
    if (w === 'bayonet' || w.startsWith('knife')) return 'knife';
    return w;
  };
  const classifyActiveWeaponCategory = (rawWeapon) => {
    const w = canonicalizeWeaponId(rawWeapon);
    if (!w || w === 'unknown') return { weapon: null, category: null };
    if (w === 'c4') return { weapon: 'c4', category: 'c4' };
    const cat = WEAPON_CATALOG[w]?.category || null;
    if (cat === 'heavy') return { weapon: w, category: 'rifle' };
    if (
      cat === 'utility'
      || cat === 'rifle'
      || cat === 'smg'
      || cat === 'pistol'
      || cat === 'sniper'
      || cat === 'shotgun'
      || cat === 'melee'
    ) {
      return { weapon: w, category: cat };
    }
    return { weapon: w, category: null };
  };
  const getWeaponMeta = (weaponId) => {
    const known = WEAPON_CATALOG[weaponId];
    if (known) return known;
    if (weaponId === 'unknown') return { display_name: 'Unknown', category: 'other' };
    if (weaponId === 'c4') return { display_name: 'C4', category: 'other' };
    if (weaponId === 'world') return { display_name: 'World', category: 'other' };
    const pretty = weaponId.split('_').map((part) => (part ? part[0].toUpperCase() + part.slice(1) : '')).join(' ');
    return { display_name: pretty || weaponId, category: 'other' };
  };
  const weaponStatsByP = new Map();
  const getWeaponAcc = (pid, rawWeapon) => {
    if (!pid) return null;
    const wid = canonicalizeWeaponId(rawWeapon);
    let pMap = weaponStatsByP.get(pid);
    if (!pMap) {
      pMap = new Map();
      weaponStatsByP.set(pid, pMap);
    }
    let rec = pMap.get(wid);
    if (!rec) {
      const meta = getWeaponMeta(wid);
      rec = {
        weapon_id: wid,
        display_name: meta.display_name,
        category: meta.category,
        kills: 0,
        headshot_kills: 0,
        damage_dealt: 0,
        hits: 0,
        shots: 0,
      };
      pMap.set(wid, rec);
    }
    return rec;
  };
  const shotsDatasetAvailable = shots.length > 0;
  const killCalloutsByP = new Map();
  const deathCalloutsByP = new Map();
  const killCalloutRadarByP = new Map();
  const deathCalloutRadarByP = new Map();
  const mappedKillsTotalByP = new Map();
  const mappedDeathsTotalByP = new Map();
  const radarKillsByP = new Map();
  const radarDeathsByP = new Map();
  const radarPlantsByP = new Map();
  const radarUtilByP = new Map();
  const matchRadarKills = new Map();
  const matchRadarDeaths = new Map();
  const matchRadarPlants = new Map();
  const matchRadarUtil = new Map();
  const clampRadarCoord = (v) => Math.max(0, Math.min(RADAR_CANVAS_SIZE, Math.round(v * 10) / 10));
  const bumpHotspot = (outerMap, totalMap, pid, label, radarOuterMap = null, radarPos = null) => {
    if (!pid || !label) return;
    let inner = outerMap.get(pid);
    if (!inner) {
      inner = new Map();
      outerMap.set(pid, inner);
    }
    inner.set(label, (inner.get(label) || 0) + 1);
    totalMap.set(pid, (totalMap.get(pid) || 0) + 1);
    if (radarOuterMap && radarPos && Number.isFinite(radarPos.radar_x) && Number.isFinite(radarPos.radar_y)) {
      let rInner = radarOuterMap.get(pid);
      if (!rInner) {
        rInner = new Map();
        radarOuterMap.set(pid, rInner);
      }
      const acc = rInner.get(label) || { x: 0, y: 0, count: 0 };
      acc.x += radarPos.radar_x;
      acc.y += radarPos.radar_y;
      acc.count += 1;
      rInner.set(label, acc);
    }
  };
  const bumpRadarCell = (bucketMap, radarPos, areaCallout = null, side = null, utilityType = null, isFailed = false) => {
    if (!radarPos || !Number.isFinite(radarPos.radar_x) || !Number.isFinite(radarPos.radar_y)) return;
    const gx = Math.min(Math.floor(RADAR_CANVAS_SIZE / RADAR_HOTSPOT_GRID) - 1, Math.max(0, Math.floor(radarPos.radar_x / RADAR_HOTSPOT_GRID)));
    const gy = Math.min(Math.floor(RADAR_CANVAS_SIZE / RADAR_HOTSPOT_GRID) - 1, Math.max(0, Math.floor(radarPos.radar_y / RADAR_HOTSPOT_GRID)));
    const lvlKey = radarPos.level || '';
    const utilKey = utilityType || '';
    const failKey = utilityType ? (isFailed ? '1' : '0') : '';
    const key = `${gx}:${gy}:${lvlKey}:${utilKey}:${failKey}`;
    let cell = bucketMap.get(key);
    if (!cell) {
      cell = {
        xSum: 0,
        ySum: 0,
        count: 0,
        failed_count: 0,
        level: radarPos.level || null,
        utility_type: utilityType || null,
        callouts: new Map(),
        sides: new Map(),
      };
      bucketMap.set(key, cell);
    }
    cell.xSum += radarPos.radar_x;
    cell.ySum += radarPos.radar_y;
    cell.count += 1;
    if (isFailed) cell.failed_count += 1;
    if (areaCallout) cell.callouts.set(areaCallout, (cell.callouts.get(areaCallout) || 0) + 1);
    if (side === 'CT' || side === 'T') cell.sides.set(side, (cell.sides.get(side) || 0) + 1);
  };
  const bumpPlayerRadarCell = (outerMap, pid, radarPos, areaCallout = null, side = null, utilityType = null, isFailed = false) => {
    if (!pid || !radarPos) return;
    let inner = outerMap.get(pid);
    if (!inner) {
      inner = new Map();
      outerMap.set(pid, inner);
    }
    bumpRadarCell(inner, radarPos, areaCallout, side, utilityType, isFailed);
  };
  const pickTopKey = (m) => {
    if (!m || !m.size) return null;
    let bestKey = null;
    let bestCount = -1;
    for (const [k, c] of m.entries()) {
      if (c > bestCount || (c === bestCount && String(k).localeCompare(String(bestKey)) < 0)) {
        bestKey = k;
        bestCount = c;
      }
    }
    return bestKey;
  };
  const formatRadarHotspots = (bucketMap, maxItems = 5) => {
    if (!bucketMap || !bucketMap.size) return [];
    return Array.from(bucketMap.values())
      .sort((a, b) => (b.count - a.count) || ((a.xSum / a.count) - (b.xSum / b.count)) || ((a.ySum / a.count) - (b.ySum / b.count)))
      .slice(0, maxItems)
      .map((cell) => {
        const area_callout = pickTopKey(cell.callouts);
        const side = pickTopKey(cell.sides);
        return {
          radar_x: clampRadarCoord(cell.xSum / cell.count),
          radar_y: clampRadarCoord(cell.ySum / cell.count),
          count: cell.count,
          ...(area_callout ? { area_callout } : {}),
          ...(side ? { side } : {}),
          ...(cell.level ? { level: cell.level } : {}),
          ...(cell.utility_type ? { utility_type: cell.utility_type } : {}),
          ...(cell.failed_count > 0 ? { failed_count: cell.failed_count, failed: cell.failed_count >= cell.count } : {}),
        };
      });
  };
  const formatTopHotspots = (outerMap, totalMap, pid, maxItems = 3, radarOuterMap = null) => {
    const inner = outerMap.get(pid);
    const total = totalMap.get(pid) || 0;
    if (!inner || total === 0) return [];
    const rInner = radarOuterMap ? radarOuterMap.get(pid) : null;
    return Array.from(inner.entries())
      .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
      .slice(0, maxItems)
      .map(([area_callout, count]) => {
        const rAcc = rInner?.get(area_callout);
        return {
          area_callout,
          count,
          pct: Math.round((count / total) * 1000) / 10,
          ...(rAcc && rAcc.count > 0
            ? {
              radar_x: clampRadarCoord(rAcc.x / rAcc.count),
              radar_y: clampRadarCoord(rAcc.y / rAcc.count),
            }
            : {}),
        };
      });
  };
  const parseUnusedUtilityItem = (rawItem) => {
    const rawText = typeof rawItem === 'object' && rawItem !== null
      ? (rawItem.name || rawItem.weapon || rawItem.item_name || '')
      : (rawItem || '');
    const s = String(rawText).toLowerCase().trim().replace(/^weapon_/, '');
    if (!s) return null;
    if (s.includes('flashbang') || s === 'flash') return { type: 'flashbang', price: 200 };
    if (s.includes('smokegrenade') || s.includes('smoke grenade') || s === 'smoke') return { type: 'smokegrenade', price: 300 };
    if (s.includes('hegrenade') || s.includes('high explosive') || s === 'he grenade' || s === 'he') return { type: 'hegrenade', price: 300 };
    if (s.includes('incgrenade') || s.includes('incendiary')) return { type: 'incgrenade', price: 500 };
    if (s.includes('molotov')) return { type: 'molotov', price: 400 };
    if (s.includes('decoy')) return { type: 'decoy', price: 50 };
    return null;
  };

  const deathInventoriesRaw = Array.isArray(parsed.datasets?.death_inventories) ? parsed.datasets.death_inventories : [];
  const deathInvIndex = new Map();
  for (const di of deathInventoriesRaw) {
    const sid = sidStr(di?.steamid ?? di?.player_id?.replace(/^steam:/, ''));
    const rn = roundForRow(di);
    if (!sid || rn == null || !Array.isArray(di?.items)) continue;
    const key = `${rn}:${sid}`;
    if (!deathInvIndex.has(key)) deathInvIndex.set(key, []);
    deathInvIndex.get(key).push({ tick: Math.max(0, Math.round(num(di.tick))), items: di.items });
  }
  const aliveInventoriesRaw = Array.isArray(parsed.datasets?.alive_inventories_at_death)
    ? parsed.datasets.alive_inventories_at_death
    : [];
  const aliveInvIndex = new Map();
  for (const ai of aliveInventoriesRaw) {
    const sid = sidStr(ai?.steamid ?? ai?.player_id?.replace(/^steam:/, ''));
    const rn = roundForRow(ai);
    if (!sid || rn == null || !Array.isArray(ai?.items)) continue;
    const key = `${rn}:${sid}`;
    if (!aliveInvIndex.has(key)) aliveInvIndex.set(key, []);
    aliveInvIndex.get(key).push({
      tick: Math.max(0, Math.round(num(ai.tick))),
      kill_tick: ai.kill_tick != null ? Math.max(0, Math.round(num(ai.kill_tick))) : null,
      is_victim: ai.is_victim === true,
      items: ai.items,
    });
  }
  const hasAliveInventoryDataset = aliveInvIndex.size > 0;
  const killVictimInvLookup = new Map();
  for (const k of kills) {
    if (!k?.victim_steamid || !Array.isArray(k?.victim_inventory)) continue;
    const rn = roundForRow(k);
    if (rn == null) continue;
    killVictimInvLookup.set(`${rn}:steam:${k.victim_steamid}:${Math.max(0, Math.round(num(k.tick)))}`, k.victim_inventory);
  }
  const hasDeathInventoryDataset = deathInventoriesRaw.some((di) => Array.isArray(di?.items)) || killVictimInvLookup.size > 0;

  const hasGrenadeDataset = grenades.length > 0 || recoveredNonSmokeThrowsCount > 0;
  const hasSmokeDetonationsOnly = !hasGrenadeDataset && smokes.length > 0;
  const hasScoreboardBlindsMismatch = blinds.length === 0 && statsRows.some((s) => num(s?.enemies_flashed) > 0);
  const playerBlindEventAvailable = parsed.eventAvailability?.player_blind;
  const blindsDatasetAvailable = blinds.length > 0 || (
    playerBlindEventAvailable === true &&
    Array.isArray(parsed.datasets?.blinds) &&
    !hasScoreboardBlindsMismatch
  );
  const damagesDatasetAvailable = damages.length > 0;
  const firesDatasetAvailable = fires.length > 0;
  const throwsDatasetAvailable = hasGrenadeDataset || hasSmokeDetonationsOnly;

  const deduplicationMethod = hasGrenadeDataset
    ? (missingEntityIdGroups === 0
      ? 'entity_id'
      : (missingEntityIdGroups === grenadeGroups.length ? 'fallback_thrower_type_window' : 'entity_id_with_fallback'))
    : (hasSmokeDetonationsOnly ? 'smoke_detonations_only' : null);

  const classifyRoundOutcomeReason = ({
    isKnifeRound,
    dr,
    ovRound,
    rPlantEv,
    rThrows,
    roundClutchEvents,
    roundEndLimit,
    tickRate: tickRateIn,
    mapName,
    activeWinRosterCount,
    activeLoseRosterCount,
    playerTeam,
  }) => {
    if (isKnifeRound) return null;
    const winnerTeam = dr?.outcome?.winner_team_id || ovRound?.winner_team_id || null;
    const winnerSideRaw = String(dr?.outcome?.winner_side || ovRound?.winner_side || '').toUpperCase();
    const winnerSide = winnerSideRaw === 'CT' || winnerSideRaw === 'T' ? winnerSideRaw : null;
    if (!winnerTeam || !winnerSide) return null;

    const tRate = tickRateIn > 0 ? tickRateIn : 64;
    const localTradeWindowTicks = Math.round(tRate * 5);
    const reasonRaw = String(dr?.outcome?.reason ?? '').trim().toLowerCase();
    const events = Array.isArray(dr?.events) ? dr.events : [];
    const loserTeam = Object.keys(dr?.side_by_team || {}).find((tid) => tid && tid !== winnerTeam) || null;
    const loserSide = winnerSide === 'CT' ? 'T' : 'CT';
    const liveStartTick = finiteOrNull(dr?.boundaries?.live_start_tick ?? dr?.boundaries?.start_tick);
    const liveEndLimit = finiteOrNull(roundEndLimit ?? dr?.boundaries?.official_end_tick ?? dr?.boundaries?.end_tick);

    const resolveEvSideAndTeam = (ev, targetIdx = null) => {
      if (targetIdx == null) {
        const pid = ev?.actor_id || null;
        const sid = pid ? String(pid).replace(/^steam:/, '') : '';
        const tm = (sid ? playerTeam.get(sid) : null) || ev?.team_id || null;
        const sd = (tm ? dr?.side_by_team?.[tm] : null) || sideFromTeamNum(ev?.data?.attacker_side) || ev?.side || null;
        return { pid, tm, sd };
      }
      const pid = ev?.target_ids?.[targetIdx] || null;
      const sid = pid ? String(pid).replace(/^steam:/, '') : '';
      const tm = sid ? (playerTeam.get(sid) || null) : null;
      const sd = (tm ? dr?.side_by_team?.[tm] : null) || sideFromTeamNum(ev?.data?.victim_side) || null;
      return { pid, tm, sd };
    };

    const hasDefuseEv = events.some((e) => {
      if (e?.type !== 'bomb') return false;
      const n = String(e.data?.event || '').toLowerCase();
      return n.includes('defus') && !n.includes('begin') && !n.includes('abort');
    });
    const hasExplodeEv = events.some((e) => {
      if (e?.type !== 'bomb') return false;
      const n = String(e.data?.event || '').toLowerCase();
      return n.includes('explod') || n.includes('detonat') || n.includes('bombed');
    });

    // Priority 1: CT timer win without planted/exploded bomb
    const isTimeSaved = winnerSide === 'CT' && !rPlantEv && !hasExplodeEv && (
      reasonRaw === '12' ||
      reasonRaw.includes('target_saved') ||
      reasonRaw.includes('targetsaved') ||
      reasonRaw.includes('time') ||
      reasonRaw.includes('saved')
    );
    if (isTimeSaved) return 'time_expired';

    // Step 1 (Filter): remove post-round-end kills, self-eliminations, disconnects, world kills & teamkills for opening/untraded/collapse
    const cleanKills = [];
    const liveAllDeaths = [];
    let loserTeamkillCount = 0;

    for (const e of events) {
      if (e?.type !== 'kill' || e.tick == null) continue;
      const tk = num(e.tick);
      if (liveEndLimit != null && tk > liveEndLimit) continue;
      if (e.data?.elimination_kind === 'disconnect') continue;
      const { pid: att, tm: aTm, sd: aSd } = resolveEvSideAndTeam(e, null);
      const { pid: vic, tm: vTm, sd: vSd } = resolveEvSideAndTeam(e, 0);
      if (!vic) continue;

      const isSelfOrWorld = Boolean(
        e.data?.elimination_kind === 'self_elimination' ||
        String(e.weapon_id || '').toLowerCase() === 'world' ||
        !att ||
        att === vic
      );
      const isTeamKill = Boolean(
        !isSelfOrWorld && (
          e.data?.teamkill === true ||
          (aTm && vTm && aTm === vTm) ||
          ((!aTm || !vTm) && aSd && vSd && aSd === vSd)
        )
      );

      if (isTeamKill && ((loserTeam && vTm === loserTeam) || (!vTm && vSd === loserSide))) {
        loserTeamkillCount += 1;
      }

      if (liveStartTick == null || tk >= liveStartTick) {
        liveAllDeaths.push({ ev: e, tick: tk, vic, vTm, vSd });
      }

      if (isSelfOrWorld || isTeamKill || e.data?.credits_player_kill_stat === false) continue;
      cleanKills.push({ ev: e, tick: tk, att, aTm, aSd, vic, vTm, vSd });
    }
    cleanKills.sort((a, b) => a.tick - b.tick);
    liveAllDeaths.sort((a, b) => a.tick - b.tick);

    // Economy helpers (using both deep economy and overview round economy tags)
    const specialTags = Array.isArray(ovRound?.economy_special_tags)
      ? ovRound.economy_special_tags
      : (Array.isArray(dr?.economy?.special_tags) ? dr.economy.special_tags : []);
    const buyByTeam = (dr?.economy?.team_buy_categories && typeof dr.economy.team_buy_categories === 'object'
      ? dr.economy.team_buy_categories
      : null) || (ovRound?.economy_tag_by_team && typeof ovRound.economy_tag_by_team === 'object'
      ? ovRound.economy_tag_by_team
      : {});
    const winBuy = buyByTeam[winnerTeam] || null;
    const loseBuy = loserTeam ? (buyByTeam[loserTeam] || null) : null;
    const winAvgEq = finiteOrNull(dr?.economy?.team_avg_equipment_values?.[winnerTeam])
      ?? (finiteOrNull(dr?.economy?.team_start_values?.[winnerTeam]) != null ? Number(dr.economy.team_start_values[winnerTeam]) / 5 : null);
    const loseAvgEq = loserTeam
      ? (finiteOrNull(dr?.economy?.team_avg_equipment_values?.[loserTeam])
        ?? (finiteOrNull(dr?.economy?.team_start_values?.[loserTeam]) != null ? Number(dr.economy.team_start_values[loserTeam]) / 5 : null))
      : null;
    const winnerAvgDeficit = (winAvgEq != null && loseAvgEq != null) ? (loseAvgEq - winAvgEq) : null;
    const loserAvgDeficit = (winAvgEq != null && loseAvgEq != null) ? (winAvgEq - loseAvgEq) : null;
    const isPistolBoth = (winBuy === 'pistol' && loseBuy === 'pistol')
      || (specialTags.includes('pistol_round') && (!winBuy || !loseBuy));

    // Priority 2: Eco upset (eco/pistol vs higher buy OR >= $1800 avg equipment deficit against winner)
    const isEcoUpset = specialTags.includes('eco_win') || (
      !isPistolBoth && (
        ((winBuy === 'eco' || winBuy === 'pistol') && (loseBuy === 'full_buy' || loseBuy === 'half_buy' || loseBuy === 'force')) ||
        (winnerAvgDeficit != null && winnerAvgDeficit >= 1800 && (!winBuy || winBuy !== 'full_buy'))
      )
    );
    if (isEcoUpset) return 'eco_upset';

    // Priority 3: Direct 1vX clutch win by winning team
    const clutch = ovRound?.clutch_summary;
    const winnerWonClutch = Boolean(
      (clutch && clutch.won === true && clutch.team_id && clutch.team_id === winnerTeam) ||
      (Array.isArray(roundClutchEvents) && roundClutchEvents.some((c) => c.won === true && c.team_id === winnerTeam))
    );
    if (winnerWonClutch) return 'clutch_win';

    // Severe economic deficit guard on loser (prevents eco/save teams getting tagged with advantage_thrown or utility_gap)
    const loserSevereEconDeficit = Boolean(
      (loseBuy === 'eco' && (winBuy === 'full_buy' || winBuy === 'half_buy' || winBuy === 'force')) ||
      (loseBuy === 'pistol' && !isPistolBoth) ||
      (loserAvgDeficit != null && loserAvgDeficit >= 2200 && loseBuy !== 'full_buy')
    );

    // Priority 4: advantage_thrown (loser reached 5v3/2+ advantage OR sustained >=4.0s 5v4 after first kill without severe econ deficit)
    if (!loserSevereEconDeficit && liveAllDeaths.length > 0 && loserTeam) {
      const winStart = Math.max(1, Number.isFinite(activeWinRosterCount) && activeWinRosterCount > 0 ? activeWinRosterCount : 5);
      const loseStart = Math.max(1, Number.isFinite(activeLoseRosterCount) && activeLoseRosterCount > 0 ? activeLoseRosterCount : 5);
      let wAlive = winStart;
      let lAlive = loseStart;
      const deadSeen = new Set();
      let loserHadTwoPlusAdv = false;
      let sustainedFromOpening5v4Sec = 0;
      let maxSustained5v4Sec = 0;
      let tracking5v4Streak = false;
      let prevTick = liveStartTick ?? liveAllDeaths[0].tick;

      // Group live deaths by exact tick
      const batches = [];
      for (const d of liveAllDeaths) {
        const last = batches[batches.length - 1];
        if (last && last.tick === d.tick) last.items.push(d);
        else batches.push({ tick: d.tick, items: [d] });
      }

      for (const batch of batches) {
        const dtSec = Math.max(0, (batch.tick - prevTick) / tRate);
        if (lAlive > wAlive) {
          if (lAlive === loseStart && wAlive === winStart - 1 && wAlive >= 1) {
            tracking5v4Streak = true;
          }
          if (tracking5v4Streak) {
            sustainedFromOpening5v4Sec += dtSec;
            if (sustainedFromOpening5v4Sec > maxSustained5v4Sec) {
              maxSustained5v4Sec = sustainedFromOpening5v4Sec;
            }
          }
        } else {
          tracking5v4Streak = false;
          sustainedFromOpening5v4Sec = 0;
        }
        prevTick = batch.tick;

        for (const item of batch.items) {
          if (deadSeen.has(item.vic)) continue;
          deadSeen.add(item.vic);
          const isWinVictim = (item.vTm && item.vTm === winnerTeam) || (!item.vTm && item.vSd === winnerSide);
          const isLoseVictim = (item.vTm && item.vTm === loserTeam) || (!item.vTm && item.vSd === loserSide);
          if (isWinVictim) wAlive = Math.max(0, wAlive - 1);
          else if (isLoseVictim) lAlive = Math.max(0, lAlive - 1);
        }

        if ((lAlive - wAlive) >= 2 && lAlive >= 2) {
          loserHadTwoPlusAdv = true;
        }
      }

      if (wAlive > 0 && lAlive > wAlive && liveEndLimit != null && liveEndLimit > prevTick) {
        const tailSec = (liveEndLimit - prevTick) / tRate;
        if (lAlive === loseStart && wAlive === winStart - 1) tracking5v4Streak = true;
        if (tracking5v4Streak) {
          sustainedFromOpening5v4Sec += tailSec;
          if (sustainedFromOpening5v4Sec > maxSustained5v4Sec) {
            maxSustained5v4Sec = sustainedFromOpening5v4Sec;
          }
        }
      }

      if (loserHadTwoPlusAdv || maxSustained5v4Sec >= 4.0) {
        return 'advantage_thrown';
      }
    }

    // Reconstruct clean per-kill trade graph (excluding TK, self-kills, and post-round-end kills)
    const cleanDeadList = [];
    const cleanTradedSet = new Set();
    for (const k of cleanKills) {
      for (const prev of cleanDeadList) {
        if (cleanTradedSet.has(prev.vic)) continue;
        const dt = k.tick - prev.tick;
        const sameVictimTeam = (k.aTm && prev.vicTeam)
          ? k.aTm === prev.vicTeam
          : Boolean(k.aSd && prev.vicSide && k.aSd === prev.vicSide);
        if (
          k.att &&
          prev.vic !== k.vic &&
          prev.killer === k.vic &&
          k.att !== prev.vic &&
          sameVictimTeam &&
          dt >= 0 &&
          dt <= localTradeWindowTicks
        ) {
          cleanTradedSet.add(prev.vic);
        }
      }
      if (!cleanDeadList.some((d) => d.vic === k.vic)) {
        cleanDeadList.push({
          vic: k.vic,
          vicTeam: k.vTm,
          vicSide: k.vSd,
          killer: k.att,
          tick: k.tick,
          pos: k.ev?.target_position || k.ev?.position || null,
          callout: k.ev?.target_area_callout || k.ev?.area_callout || null,
          isPreMarkedTrade: Boolean(k.ev?.data?.is_trade),
        });
      }
    }

    const loserValidDeaths = cleanDeadList.filter((d) => (
      loserTeam && d.vicTeam ? d.vicTeam === loserTeam : (d.vicSide && d.vicSide === loserSide)
    ));
    const winnerValidDeaths = cleanDeadList.filter((d) => (
      winnerTeam && d.vicTeam ? d.vicTeam === winnerTeam : (d.vicSide && d.vicSide === winnerSide)
    ));

    // Priority 5: fast_collapse (>=3 loser deaths within <=5.0s in a close same-deck zone OR without reciprocal trade)
    if (loserValidDeaths.length >= 3) {
      const collapseWindowTicks = Math.round(tRate * 5.0);
      const preMarginTicks = Math.round(tRate * 1.5);
      for (let i = 0; i < loserValidDeaths.length; i++) {
        const winStartTick = loserValidDeaths[i].tick;
        const cluster = [loserValidDeaths[i]];
        for (let j = i + 1; j < loserValidDeaths.length; j++) {
          if ((loserValidDeaths[j].tick - winStartTick) <= collapseWindowTicks) {
            cluster.push(loserValidDeaths[j]);
          } else {
            break;
          }
        }
        if (cluster.length < 3) continue;

        const winEndTick = cluster[cluster.length - 1].tick;
        const noReciprocalTrade = !cluster.some((d) => cleanTradedSet.has(d.vic))
          && !winnerValidDeaths.some((wd) => wd.tick >= (winStartTick - preMarginTicks) && wd.tick <= (winEndTick + localTradeWindowTicks));

        let isCloseSameDeckZone = false;
        const posPts = cluster.map((d) => d.pos).filter((p) => p && finiteOrNull(p.x) != null && finiteOrNull(p.y) != null);
        if (posPts.length >= 2) {
          let allSameDeck = true;
          let maxDist2d = 0;
          for (let a = 0; a < posPts.length; a++) {
            for (let b = a + 1; b < posPts.length; b++) {
              const dCheck = computeSameDeckDistance(mapName, posPts[a], posPts[b], { allowRampDz: false });
              if (!dCheck.same_deck) {
                allSameDeck = false;
                break;
              }
              const dx = num(posPts[a].x) - num(posPts[b].x);
              const dy = num(posPts[a].y) - num(posPts[b].y);
              const d2 = Math.hypot(dx, dy);
              if (d2 > maxDist2d) maxDist2d = d2;
            }
            if (!allSameDeck) break;
          }
          if (allSameDeck && maxDist2d <= 1100) {
            isCloseSameDeckZone = true;
          }
        } else {
          const callouts = cluster.map((d) => d.callout).filter(Boolean);
          if (callouts.length >= 2 && new Set(callouts).size === 1) {
            isCloseSameDeckZone = true;
          }
        }

        if (isCloseSameDeckZone || noReciprocalTrade) {
          return 'fast_collapse';
        }
      }
    }

    // Priority 6: retake_success / retake_denied
    const isBombDefused = winnerSide === 'CT' && (
      hasDefuseEv || reasonRaw === '7' || reasonRaw.includes('defus')
    );
    if (isBombDefused) return 'retake_success';

    const isBombExploded = winnerSide === 'T' && (
      hasExplodeEv || reasonRaw === '1' || reasonRaw.includes('explod') || reasonRaw.includes('bombed')
    );
    if (isBombExploded) return 'retake_denied';

    const plantTick = rPlantEv?.tick != null ? num(rPlantEv.tick) : null;
    if (winnerSide === 'T' && rPlantEv) {
      const ctDeathsAfterPlant = plantTick != null
        ? cleanDeadList.filter((d) => d.vicSide === 'CT' && d.tick >= plantTick).length
        : 0;
      if (ctDeathsAfterPlant >= 2) return 'retake_denied';

      // Priority 7: site_execute_success (T planted bomb, limited T deaths before plant, >=1 team smoke/flash when utility stream exists)
      const tDeathsBeforePlant = plantTick != null
        ? cleanDeadList.filter((d) => d.vicSide === 'T' && d.tick <= plantTick).length
        : cleanDeadList.filter((d) => d.vicSide === 'T').length;
      const tSiteUtilCount = Array.isArray(rThrows)
        ? rThrows.filter((ut) => {
          const sid = ut?.player_id ? String(ut.player_id).replace(/^steam:/, '') : '';
          const tId = sid ? (playerTeam.get(sid) || null) : null;
          const uSide = ut?.side || (tId ? dr?.side_by_team?.[tId] : null);
          if (tId !== winnerTeam && uSide !== 'T') return false;
          const uType = normalizeUtilityType(ut?.utility_type);
          if (uType !== 'smokegrenade' && uType !== 'flashbang') return false;
          return plantTick == null || ut?.throw_tick == null || num(ut.throw_tick) <= plantTick;
        }).length
        : 0;
      if (tDeathsBeforePlant <= 3 && (!throwsDatasetAvailable || tSiteUtilCount >= 1)) {
        return 'site_execute_success';
      }
    }

    // Priority 8: utility_gap (strictly gated against eco rounds, 0-dmg denial noise, and negative Model C score balance)
    if (!loserSevereEconDeficit && Array.isArray(rThrows) && rThrows.length > 0 && loserTeam) {
      let winDmg = 0;
      let loseDmg = 0;
      let winEffectiveFlashes = 0;
      let winDirectCount = 0;
      let loseDirectCount = 0;
      let winEffScoreSum = 0;
      let loseEffScoreSum = 0;
      let winScoredSum = 0;
      let winScoredCount = 0;
      let loseScoredSum = 0;
      let loseScoredCount = 0;

      for (const ut of rThrows) {
        const sid = ut?.player_id ? String(ut.player_id).replace(/^steam:/, '') : '';
        const tId = sid ? (playerTeam.get(sid) || null) : null;
        const uSide = ut?.side || (tId ? dr?.side_by_team?.[tId] : null);
        const isWinThrow = tId ? tId === winnerTeam : uSide === winnerSide;
        const isLoseThrow = tId ? tId === loserTeam : uSide === loserSide;
        const tier = ut?.utility_impact_tier || null;
        const sc = finiteOrNull(ut?.utility_score);
        const dmg = Number(ut?.damage_dealt || 0);
        const uType = normalizeUtilityType(ut?.utility_type);
        const effFlash = uType === 'flashbang' && (
          Number(ut?.flash_assists || 0) >= 1 || Number(ut?.enemy_blind_duration_sec || 0) >= 1.5
        );

        if (isWinThrow) {
          winDmg += dmg;
          if (effFlash) winEffectiveFlashes += 1;
          if (tier === 'direct_impact') winDirectCount += 1;
          if ((tier === 'direct_impact' || tier === 'tactical_denial') && sc != null) {
            winEffScoreSum += sc;
          }
          if (sc != null) {
            winScoredSum += sc;
            winScoredCount += 1;
          }
        } else if (isLoseThrow) {
          loseDmg += dmg;
          if (tier === 'direct_impact') loseDirectCount += 1;
          if ((tier === 'direct_impact' || tier === 'tactical_denial') && sc != null) {
            loseEffScoreSum += sc;
          }
          if (sc != null) {
            loseScoredSum += sc;
            loseScoredCount += 1;
          }
        }
      }

      const hasConcreteUtilityImpact = (winDmg >= 55 && (winDmg - loseDmg) >= 35) || winEffectiveFlashes >= 2;
      const winAvgScore = winScoredCount > 0 ? (winScoredSum / winScoredCount) : 0;
      const loseAvgScore = loseScoredCount > 0 ? (loseScoredSum / loseScoredCount) : 0;
      const hasMeaningfulModelCGap = winDirectCount >= 1
        && (winEffScoreSum - loseEffScoreSum) >= 90
        && (
          loseScoredCount === 0
          || (winAvgScore - loseAvgScore) >= 5
          || ((winDirectCount - loseDirectCount) >= 2 && (loseDmg - winDmg) < 20)
        );

      if (hasConcreteUtilityImpact && hasMeaningfulModelCGap) {
        return 'utility_gap';
      }
    }

    // Priority 9: opening_advantage vs untraded_isolation (clean post-filter kills & TK guard)
    const cleanFirstKill = cleanKills[0] || null;
    const fkTeam = cleanFirstKill
      ? (cleanFirstKill.aTm || (cleanFirstKill.aSd && dr?.side_by_team
        ? Object.keys(dr.side_by_team).find((tid) => dr.side_by_team[tid] === cleanFirstKill.aSd) || null
        : null))
      : null;
    if (fkTeam && fkTeam === winnerTeam) {
      return 'opening_advantage';
    }

    if (loserTeamkillCount === 0 && loserValidDeaths.length >= 3) {
      const loserUntradedCount = loserValidDeaths.filter((d) => !cleanTradedSet.has(d.vic)).length;
      if (loserUntradedCount >= 3 && (loserUntradedCount / loserValidDeaths.length) > 0.6) {
        return 'untraded_isolation';
      }
    }

    return null;
  };

  for (let rIdx = 0; rIdx < deepRounds.length; rIdx++) {
    const dr = deepRounds[rIdx];
    const ovRound = overviewRounds[rIdx];
    const isKnifeRound = dr.phase === 'knife';
    const rThrows = Array.isArray(dr.utility_throws) ? dr.utility_throws : [];
    const resolveRoundPlayerSide = (pid, fallbackSide = null) => {
      if (!pid) return fallbackSide === 'CT' || fallbackSide === 'T' ? fallbackSide : null;
      const sid = pid.replace(/^steam:/, '');
      const tid = playerTeam.get(sid);
      const ts = tid ? dr.side_by_team?.[tid] : null;
      if (ts === 'CT' || ts === 'T') return ts;
      return fallbackSide === 'CT' || fallbackSide === 'T' ? fallbackSide : null;
    };

    const roundFireEvents = dr.events.filter((e) => e.type === 'fire');
    const matchedFireIds = new Set();
    const fireMatchWindowTicks = Math.round(tickRate * 4);
    for (const ut of rThrows) {
      if (!ut.side) ut.side = resolveRoundPlayerSide(ut.player_id, null);
      const normUtType = normalizeUtilityType(ut.utility_type);
      if (blindsDatasetAvailable && normUtType === 'flashbang') {
        ut.enemies_blinded = 0;
        ut.teammates_blinded = 0;
        ut.enemy_blind_duration_sec = 0;
        ut.team_blind_duration_sec = 0;
        ut.self_blind_duration_sec = 0;
      }
      if (damagesDatasetAvailable && (normUtType === 'hegrenade' || normUtType === 'molotov' || normUtType === 'incgrenade')) {
        ut.damage_dealt = 0;
      }
      if (firesDatasetAvailable && (normUtType === 'molotov' || normUtType === 'incgrenade')) {
        const tMin = Math.max(0, (ut.throw_tick != null ? ut.throw_tick : 0) - 2);
        const tDet = ut.detonate_tick != null ? ut.detonate_tick : tMin;
        const tMax = tDet + fireMatchWindowTicks;
        let bestFire = null;
        let bestScore = Infinity;
        for (const fEv of roundFireEvents) {
          if (matchedFireIds.has(fEv.event_id)) continue;
          if (fEv.actor_id && ut.player_id && fEv.actor_id !== ut.player_id) continue;
          if (fEv.tick < tMin || fEv.tick > tMax) continue;
          const distPenalty = (fEv.position && ut.end_position)
            ? Math.hypot(fEv.position.x - ut.end_position.x, fEv.position.y - ut.end_position.y) * 0.02
            : 0;
          const score = Math.abs(fEv.tick - tDet) + distPenalty;
          if (score < bestScore) {
            bestScore = score;
            bestFire = fEv;
          }
        }
        if (bestFire) {
          matchedFireIds.add(bestFire.event_id);
          ut.popped_midair = false;
        } else {
          ut.popped_midair = true;
        }
      }
    }

    if (isKnifeRound) {
      dr.round_swing = null;
      dr.win_prob_timeline = null;
      if (ovRound) ovRound.round_swing = null;
      continue;
    }

    const rWinnerTeamId = dr.outcome?.winner_team_id || null;
    for (const tid of teamIds) {
      const tSide = dr.side_by_team?.[tid];
      if (tSide === 'CT' || tSide === 'T') {
        const tsa = teamSideAcc.get(tid)?.[tSide];
        if (tsa) {
          tsa.rounds_played += 1;
          const teamWon = Boolean(rWinnerTeamId ? rWinnerTeamId === tid : (dr.outcome?.winner_side === tSide));
          if (teamWon) tsa.rounds_won += 1;
        }
      }
    }
    const rCtTidEcon = teamIds.find((tid) => dr.side_by_team?.[tid] === 'CT') || null;
    const rTTidEcon = teamIds.find((tid) => dr.side_by_team?.[tid] === 'T') || null;
    const rCtStartEq = rCtTidEcon != null ? dr.economy?.team_start_values?.[rCtTidEcon] : null;
    const rTStartEq = rTTidEcon != null ? dr.economy?.team_start_values?.[rTTidEcon] : null;
    const hasBothRoundEcon = rCtStartEq != null && rTStartEq != null && Number.isFinite(Number(rCtStartEq)) && Number.isFinite(Number(rTStartEq));
    for (const [sid, pInfo] of playerInfo.entries()) {
      if (!didPlayerParticipateInRound(dr.round_number, sid)) continue;
      const pid = pInfo.player_id;
      const pTid = playerTeam.get(sid);
      const pSide = pTid ? (dr.side_by_team?.[pTid] || null) : null;
      if (pSide === 'CT' || pSide === 'T') {
        const psa = getPSideAcc(pid, pSide);
        if (psa) {
          psa.rounds_played += 1;
          const pWon = Boolean(rWinnerTeamId && pTid ? rWinnerTeamId === pTid : (dr.outcome?.winner_side === pSide));
          if (pWon) psa.rounds_won += 1;
          if (hasBothRoundEcon) {
            psa.own_econ_sum += pSide === 'CT' ? Number(rCtStartEq) : Number(rTStartEq);
            psa.own_econ_count += 1;
            psa.opp_econ_sum += pSide === 'CT' ? Number(rTStartEq) : Number(rCtStartEq);
            psa.opp_econ_count += 1;
          }
        }
      }
    }

    const rKills = dr.events
      .filter((e) => {
        if (e.type !== 'kill' || !e.actor_id) return false;
        if (e.data?.credits_player_kill_stat === false || e.data?.teamkill === true) return false;
        const vicId = e.target_ids?.[0] || null;
        if (vicId && e.actor_id === vicId) return false;
        const aSid = String(e.actor_id).replace(/^steam:/, '');
        const vSid = vicId ? String(vicId).replace(/^steam:/, '') : '';
        const aTm = playerTeam.get(aSid) || null;
        const vTm = vSid ? (playerTeam.get(vSid) || null) : null;
        if (aTm && vTm && aTm === vTm) return false;
        const aSideEv = sideFromTeamNum(e.data?.attacker_side) || e.side || null;
        const vSideEv = sideFromTeamNum(e.data?.victim_side) || null;
        if ((!aTm || !vTm) && aSideEv && vSideEv && aSideEv === vSideEv) return false;
        return true;
      })
      .sort((a, b) => num(a?.tick) - num(b?.tick));
    if (rKills.length) {
      const fk = rKills[0];
      if (fk.actor_id) {
        const fkA = fk.actor_id.replace(/^steam:/, '');
        const fkV = fk.target_ids[0] ? fk.target_ids[0].replace(/^steam:/, '') : '';
        const fkATeam = playerTeam.get(fkA) || null;
        const fkVTeam = fkV ? (playerTeam.get(fkV) || null) : null;
        if (!fkATeam || !fkVTeam || fkATeam !== fkVTeam) {
          const fkPsa = getPSideAcc(fk.actor_id, resolveRoundPlayerSide(fk.actor_id, sideFromTeamNum(fk.data?.attacker_side) || fk.side));
          if (fkPsa) fkPsa.opening_kills += 1;
        }
      }
      if (fk.target_ids[0]) {
        const vic = fk.target_ids[0];
        openingDeathsByP.set(vic, (openingDeathsByP.get(vic) || 0) + 1);
        const fdPsa = getPSideAcc(vic, resolveRoundPlayerSide(vic, sideFromTeamNum(fk.data?.victim_side)));
        if (fdPsa) fdPsa.opening_deaths += 1;
      }
    }
    const rDiedSet = new Set();
    const deathVictimUtilByEventId = new Map();
    let roundUnusedDeathsChecked = 0;
    const roundUnusedBucket = emptyThrowCounts();
    let roundUnusedVal = 0;
    const roundUnusedByPlayer = hasDeathInventoryDataset ? {} : null;
    const roundUnusedByTeam = hasDeathInventoryDataset
      ? Object.fromEntries(teamIds.map((tid) => [tid, { deaths_checked: 0, total_unused_count: 0, total_unused_value: 0, by_type: emptyThrowCounts() }]))
      : null;
    const rAllKills = dr.events.filter((e) => e.type === 'kill' && e.target_ids.length);
    for (const kEv of rAllKills) {
      const vic = kEv.target_ids[0];
      if (!vic) continue;
      nonKnifeDeathsByP.set(vic, (nonKnifeDeathsByP.get(vic) || 0) + 1);
      rDiedSet.add(vic);
      const dPsa = getPSideAcc(vic, resolveRoundPlayerSide(vic, sideFromTeamNum(kEv.data?.victim_side)));
      if (dPsa) dPsa.deaths += 1;
      if (!hasDeathInventoryDataset) continue;
      const vicSid = vic.replace(/^steam:/, '');
      let invItems = killVictimInvLookup.get(`${dr.round_number}:${vic}:${kEv.tick}`) || null;
      let invSnapTick = invItems ? Math.max(0, kEv.tick - 1) : null;
      if (!invItems) {
        const cands = deathInvIndex.get(`${dr.round_number}:${vicSid}`) || [];
        let bestPre = null;
        let bestPreDiff = Infinity;
        let bestPost = null;
        let bestPostDiff = Infinity;
        for (const c of cands) {
          const diff = Math.abs(c.tick - kEv.tick);
          if (diff > 4) continue;
          if (c.tick <= kEv.tick) {
            if (diff < bestPreDiff) {
              bestPreDiff = diff;
              bestPre = c;
            }
          } else if (diff < bestPostDiff) {
            bestPostDiff = diff;
            bestPost = c;
          }
        }
        const chosen = bestPre || bestPost;
        if (chosen) {
          invItems = chosen.items;
          invSnapTick = chosen.tick;
        }
      }
      if (Array.isArray(invItems)) {
        // Subtract grenades already thrown between snapshot tick and death tick so consumed utility is never double-counted
        const thrownNearDeath = new Map();
        if (invSnapTick != null && invSnapTick <= kEv.tick) {
          for (const ut of rThrows) {
            if (ut.player_id !== vic) continue;
            const tTick = ut.throw_tick != null ? Math.round(num(ut.throw_tick)) : null;
            if (tTick == null || tTick < invSnapTick || tTick > kEv.tick) continue;
            const nType = normalizeUtilityType(ut.utility_type);
            if (!nType || nType === 'unknown') continue;
            thrownNearDeath.set(nType, (thrownNearDeath.get(nType) || 0) + 1);
          }
        }
        const consumeThrownNearDeath = (typeKey) => {
          const exact = thrownNearDeath.get(typeKey) || 0;
          if (exact > 0) {
            thrownNearDeath.set(typeKey, exact - 1);
            return true;
          }
          if (typeKey === 'molotov' || typeKey === 'incgrenade') {
            const altKey = typeKey === 'molotov' ? 'incgrenade' : 'molotov';
            const alt = thrownNearDeath.get(altKey) || 0;
            if (alt > 0) {
              thrownNearDeath.set(altKey, alt - 1);
              return true;
            }
          }
          return false;
        };

        deathsCheckedByP.set(vic, (deathsCheckedByP.get(vic) || 0) + 1);
        roundUnusedDeathsChecked += 1;
        let uBucket = unusedUtilByTypeByP.get(vic);
        if (!uBucket) {
          uBucket = emptyThrowCounts();
          unusedUtilByTypeByP.set(vic, uBucket);
        }
        let valSum = unusedUtilValueByP.get(vic) || 0;
        const victimUtilItems = [];
        let victimUtilVal = 0;
        const vicTid = playerTeam.get(vicSid) || null;
        if (!roundUnusedByPlayer[vic]) {
          roundUnusedByPlayer[vic] = {
            team_id: vicTid,
            deaths_checked: 0,
            total_unused_count: 0,
            total_unused_value: 0,
            by_type: emptyThrowCounts(),
            items: [],
          };
        }
        const rPlayerEntry = roundUnusedByPlayer[vic];
        rPlayerEntry.deaths_checked += 1;
        const rTeamEntry = vicTid && roundUnusedByTeam ? roundUnusedByTeam[vicTid] : null;
        if (rTeamEntry) rTeamEntry.deaths_checked += 1;

        for (const rawItem of invItems) {
          const parsedItem = parseUnusedUtilityItem(rawItem);
          if (!parsedItem) continue;
          if (consumeThrownNearDeath(parsedItem.type)) continue;
          addThrowTypeCount(uBucket, parsedItem.type);
          addThrowTypeCount(roundUnusedBucket, parsedItem.type);
          addThrowTypeCount(rPlayerEntry.by_type, parsedItem.type);
          if (rTeamEntry) addThrowTypeCount(rTeamEntry.by_type, parsedItem.type);
          victimUtilVal += parsedItem.price;
          victimUtilItems.push(parsedItem.type);
        }
        valSum += victimUtilVal;
        roundUnusedVal += victimUtilVal;
        rPlayerEntry.total_unused_count = rPlayerEntry.by_type.total;
        rPlayerEntry.total_unused_value += victimUtilVal;
        rPlayerEntry.items = rPlayerEntry.items.concat(victimUtilItems).slice(0, 6);
        if (rTeamEntry) {
          rTeamEntry.total_unused_count = rTeamEntry.by_type.total;
          rTeamEntry.total_unused_value += victimUtilVal;
        }
        unusedUtilValueByP.set(vic, valSum);
        unusedUtilCountByP.set(vic, uBucket.total);
        if (kEv.event_id != null) {
          deathVictimUtilByEventId.set(String(kEv.event_id), {
            items: victimUtilItems.slice(0, 6),
            count: victimUtilItems.length,
            value: victimUtilVal,
          });
        }
      }
    }
    const rHasKillSet = new Set();
    const rHasAssistSet = new Set();
    const deadList = [];
    const tradedSet = new Set();
    for (const kEv of rKills) {
      const att = kEv.actor_id;
      const vic = kEv.target_ids[0] || null;
      const aSid = att ? att.replace(/^steam:/, '') : '';
      const vSid = vic ? vic.replace(/^steam:/, '') : '';
      const aTeam = aSid ? (playerTeam.get(aSid) || null) : null;
      const vTeam = vSid ? (playerTeam.get(vSid) || null) : null;
      const aSideEv = sideFromTeamNum(kEv.data?.attacker_side) || kEv.side || null;
      const vSideEv = sideFromTeamNum(kEv.data?.victim_side) || null;
      const isTeamKill = Boolean(
        kEv.data?.teamkill === true ||
        (aTeam && vTeam && aTeam === vTeam) ||
        ((!aTeam || !vTeam) && aSideEv && vSideEv && aSideEv === vSideEv)
      );
      const aSide = resolveRoundPlayerSide(att, sideFromTeamNum(kEv.data?.attacker_side) || kEv.side);

      let isTradeKill = Boolean(kEv.data?.is_trade && !isTeamKill && att && att !== vic);
      for (const prev of deadList) {
        if (tradedSet.has(prev.vic)) continue;
        const dt = num(kEv.tick) - num(prev.tick);
        const sameVictimTeam = (aTeam && prev.vicTeam)
          ? aTeam === prev.vicTeam
          : Boolean(aSideEv && prev.vicSide && aSideEv === prev.vicSide);
        if (
          att &&
          prev.vic !== vic &&
          prev.killer === vic &&
          att !== prev.vic &&
          !isTeamKill &&
          sameVictimTeam &&
          dt >= 0 &&
          dt <= tradeWindowTicks
        ) {
          tradedSet.add(prev.vic);
          isTradeKill = true;
        }
      }
      if (vic && !deadList.some((d) => d.vic === vic)) {
        deadList.push({ vic, vicTeam: vTeam, vicSide: vSideEv, killer: att, tick: kEv.tick });
      }

      if (att && !isTeamKill) {
        rHasKillSet.add(att);
        const aPsa = getPSideAcc(att, aSide);
        if (aPsa) {
          aPsa.kills += 1;
          if (kEv.data?.headshot) aPsa.headshot_kills += 1;
          if (isTradeKill) aPsa.trade_kills += 1;
        }
        const wAcc = getWeaponAcc(att, kEv.weapon_id);
        if (wAcc) {
          wAcc.kills += 1;
          if (kEv.data?.headshot) wAcc.headshot_kills += 1;
        }
        const kRadarForMap = kEv.radar_position || (!kEv.position ? kEv.target_radar_position : null);
        const kZoneForMap = kEv.area_callout || (!kEv.position ? (kEv.target_area_callout || null) : null);
        if (kZoneForMap) {
          bumpHotspot(killCalloutsByP, mappedKillsTotalByP, att, kZoneForMap, killCalloutRadarByP, kRadarForMap || null);
        }
        if (kRadarForMap) {
          bumpPlayerRadarCell(radarKillsByP, att, kRadarForMap, kZoneForMap, aSide);
          bumpRadarCell(matchRadarKills, kRadarForMap, kZoneForMap, aSide);
        }
      }
      if (vic) {
        const dZone = kEv.target_area_callout || kEv.area_callout || null;
        const dRadar = kEv.target_radar_position || kEv.radar_position || null;
        const vSide = resolveRoundPlayerSide(vic, sideFromTeamNum(kEv.data?.victim_side));
        if (dZone) bumpHotspot(deathCalloutsByP, mappedDeathsTotalByP, vic, dZone, deathCalloutRadarByP, dRadar);
        if (dRadar) {
          bumpPlayerRadarCell(radarDeathsByP, vic, dRadar, dZone, vSide);
          bumpRadarCell(matchRadarDeaths, dRadar, dZone, vSide);
        }
      }
    }
    for (const kEv of rAllKills) {
      if (!kEv.data?.assister_steamid) continue;
      const att = kEv.actor_id;
      const vic = kEv.target_ids[0] || null;
      const assSid = String(kEv.data.assister_steamid);
      const assPid = `steam:${assSid}`;
      if (assPid === vic || assPid === att) continue;
      const assTeam = playerTeam.get(assSid) || null;
      const vTeam = vic ? (playerTeam.get(vic.replace(/^steam:/, '')) || null) : null;
      const assSideEv = sideFromTeamNum(kEv.data?.assister_side) || null;
      const vSideEv = sideFromTeamNum(kEv.data?.victim_side) || null;
      if (assTeam && vTeam && assTeam === vTeam) continue;
      if ((!assTeam || !vTeam) && assSideEv && vSideEv && assSideEv === vSideEv) continue;
      rHasAssistSet.add(assPid);
      const aSide = resolveRoundPlayerSide(att, sideFromTeamNum(kEv.data?.attacker_side) || kEv.side);
      const assSideFallback = assSideEv || (vTeam && dr.side_by_team?.[vTeam] ? (dr.side_by_team[vTeam] === 'CT' ? 'T' : 'CT') : aSide);
      const assPsa = getPSideAcc(assPid, resolveRoundPlayerSide(assPid, assSideFallback));
      if (assPsa) assPsa.assists += 1;
    }
    for (const d of deadList) {
      if (!tradedSet.has(d.vic)) {
        untradedDeathsByP.set(d.vic, (untradedDeathsByP.get(d.vic) || 0) + 1);
        const udPsa = getPSideAcc(d.vic, resolveRoundPlayerSide(d.vic));
        if (udPsa) udPsa.untraded_deaths += 1;
      }
    }
    if (kills.length) {
      for (const [sid, pInfo] of playerInfo.entries()) {
        if (!didPlayerParticipateInRound(dr.round_number, sid)) continue;
        const pid = pInfo.player_id;
        const psa = getPSideAcc(pid, resolveRoundPlayerSide(pid));
        if (!psa) continue;
        const survived = !rDiedSet.has(pid);
        const traded = rDiedSet.has(pid) && tradedSet.has(pid);
        if (rHasKillSet.has(pid) || rHasAssistSet.has(pid) || survived || traded) {
          psa.kast_rounds += 1;
        }
      }
    }

    totalNonKnifeRoundsForTactical += 1;
    const firstKillEv = rKills[0] || null;
    if (kills.length && firstKillEv?.team_id && rWinnerTeamId && firstKillEv.team_id === rWinnerTeamId) {
      const wSide = dr.side_by_team?.[rWinnerTeamId];
      if (wSide === 'CT' || wSide === 'T') {
        const tsa = teamSideAcc.get(rWinnerTeamId)?.[wSide];
        if (tsa) tsa.opening_rounds_won += 1;
      }
    }
    let round5v4TeamId = null;
    let round4v3TeamId = null;
    let roundClutchEvents = [];
    const isValidTacticalRound = canComputeTactical && dr.boundaries?.status === 'valid' && Boolean(rWinnerTeamId);
    const hasValidTimingRound = dr.boundaries?.status === 'valid' && dr.boundaries?.live_start_tick != null && tickRate > 0;
    const roundEndLimit = roundLiveEndByRn.get(dr.round_number) ?? (dr.boundaries?.end_tick != null ? dr.boundaries.end_tick : null);
    const roundMultiKills = [];
    const roundEarlyDeaths = [];

    if (kills.length && dr.boundaries?.status !== 'invalid') {
      validMultiKillRoundsCount += 1;
      const killCountsInRound = new Map();
      for (const kEv of rKills) {
        const actorPid = kEv.actor_id;
        const vicPid = kEv.target_ids[0] || null;
        if (!actorPid || kEv.data?.teamkill === true || kEv.data?.credits_player_kill_stat === false) continue;
        if (vicPid && actorPid === vicPid) continue;
        const aTeam = playerTeam.get(actorPid.replace(/^steam:/, '')) || kEv.team_id || null;
        const vTeam = vicPid ? (playerTeam.get(vicPid.replace(/^steam:/, '')) || null) : null;
        if (aTeam && vTeam && aTeam === vTeam) continue;
        const aSideEv = sideFromTeamNum(kEv.data?.attacker_side) || kEv.side || null;
        const vSideEv = sideFromTeamNum(kEv.data?.victim_side) || null;
        if ((!aTeam || !vTeam) && aSideEv && vSideEv && aSideEv === vSideEv) continue;
        killCountsInRound.set(actorPid, (killCountsInRound.get(actorPid) || 0) + 1);
      }
      for (const [actorPid, kCount] of killCountsInRound.entries()) {
        if (kCount < 2) continue;
        const aTid = playerTeam.get(actorPid.replace(/^steam:/, '')) || null;
        roundMultiKills.push({
          player_id: actorPid,
          team_id: aTid,
          side: aTid ? (dr.side_by_team?.[aTid] || null) : null,
          kills: kCount,
        });
        let pmk = multiKillsByP.get(actorPid);
        if (!pmk) {
          pmk = emptyMultiKillStats();
          multiKillsByP.set(actorPid, pmk);
        }
        const tmk = aTid ? multiKillsByTeam.get(aTid) : null;
        const applyMk = (b) => {
          if (!b) return;
          b.total += 1;
          if (kCount === 2) b.k2 += 1;
          else if (kCount === 3) b.k3 += 1;
          else if (kCount === 4) b.k4 += 1;
          else b.k5 += 1;
        };
        applyMk(pmk);
        applyMk(tmk);
        const mkSide = aTid ? (dr.side_by_team?.[aTid] || null) : null;
        if (mkSide === 'CT' || mkSide === 'T') {
          const mkPsa = getPSideAcc(actorPid, mkSide);
          if (mkPsa) {
            if (kCount === 2) mkPsa.multi_kill_2k += 1;
            else if (kCount === 3) mkPsa.multi_kill_3k += 1;
            else if (kCount === 4) mkPsa.multi_kill_4k += 1;
            else mkPsa.multi_kill_5k += 1;
          }
        }
      }
    }

    if (hasValidTimingRound) {
      validTimingRoundsCount += 1;
      const liveStartTick = dr.boundaries.live_start_tick;
      const deadTimingSet = new Set();
      for (const kEv of dr.events) {
        if (kEv.type !== 'kill' || !kEv.target_ids?.length) continue;
        if (roundEndLimit != null && kEv.tick > roundEndLimit) continue;
        const vicPid = kEv.target_ids[0];
        if (!vicPid || deadTimingSet.has(vicPid)) continue;
        deadTimingSet.add(vicPid);
        validTimingDeathsByP.set(vicPid, (validTimingDeathsByP.get(vicPid) || 0) + 1);
        const elapsedLiveSec = (kEv.tick - liveStartTick) / tickRate;
        if (elapsedLiveSec >= 0 && elapsedLiveSec < 20) {
          const vTid = playerTeam.get(vicPid.replace(/^steam:/, '')) || null;
          earlyDeathsByP.set(vicPid, (earlyDeathsByP.get(vicPid) || 0) + 1);
          if (vTid) earlyDeathsByTeam.set(vTid, (earlyDeathsByTeam.get(vTid) || 0) + 1);
          const edRadar = kEv.target_radar_position || kEv.radar_position || null;
          roundEarlyDeaths.push({
            player_id: vicPid,
            team_id: vTid,
            side: vTid ? (dr.side_by_team?.[vTid] || null) : null,
            elapsed_seconds: Math.round(elapsedLiveSec * 100) / 100,
            area_callout: kEv.area_callout ?? null,
            ...(edRadar ? { radar_position: edRadar } : {}),
            event_id: kEv.event_id,
          });
        }
      }
    }

    const rPlantEv = hasBombDataset
      ? (dr.events.find((e) => {
        if (e.type !== 'bomb') return false;
        if (roundEndLimit != null && e.tick > roundEndLimit) return false;
        const evName = String(e.data?.event || '').toLowerCase();
        return evName.includes('plant') && !evName.includes('begin') && !evName.includes('abort');
      }) || null)
      : null;
    if (rPlantEv?.radar_position) {
      const pSide = resolveRoundPlayerSide(rPlantEv.actor_id, rPlantEv.side || 'T');
      bumpPlayerRadarCell(radarPlantsByP, rPlantEv.actor_id, rPlantEv.radar_position, rPlantEv.area_callout || null, pSide);
      bumpRadarCell(matchRadarPlants, rPlantEv.radar_position, rPlantEv.area_callout || null, pSide);
    }
    if (hasBombDataset && dr.boundaries?.status === 'valid' && teamMappingComplete && rWinnerTeamId) {
      validPostPlantRoundsCount += 1;
      if (rPlantEv) {
        const tTid = teamIds.find((tid) => dr.side_by_team?.[tid] === 'T') || null;
        const ctTid = teamIds.find((tid) => dr.side_by_team?.[tid] === 'CT') || null;
        if (tTid && ctTid) {
          const tPp = postPlantByTeam.get(tTid);
          const ctPp = postPlantByTeam.get(ctTid);
          tPp.t_plants += 1;
          ctPp.ct_retake_attempts += 1;
          if (rWinnerTeamId === tTid) {
            tPp.t_post_plant_wins += 1;
            const tsa = teamSideAcc.get(tTid)?.T;
            if (tsa) tsa.post_plant_rounds_won += 1;
          } else if (rWinnerTeamId === ctTid) {
            ctPp.ct_retake_wins += 1;
            const ctsa = teamSideAcc.get(ctTid)?.CT;
            if (ctsa) ctsa.retakes_won += 1;
          }
        }
        if (kills.length) {
          for (const kEv of dr.events) {
            if (kEv.type !== 'kill' || !kEv.target_ids?.length) continue;
            if (kEv.tick < rPlantEv.tick) continue;
            if (roundEndLimit != null && kEv.tick > roundEndLimit) continue;
            const vicPid = kEv.target_ids[0];
            if (vicPid) postPlantDeathsByP.set(vicPid, (postPlantDeathsByP.get(vicPid) || 0) + 1);
            const actorPid = kEv.actor_id;
            if (actorPid && actorPid !== vicPid) {
              const aTid = playerTeam.get(actorPid.replace(/^steam:/, '')) || kEv.team_id || null;
              const vTid = vicPid ? (playerTeam.get(vicPid.replace(/^steam:/, '')) || null) : null;
              if (!aTid || !vTid || aTid !== vTid) {
                postPlantKillsByP.set(actorPid, (postPlantKillsByP.get(actorPid) || 0) + 1);
              }
            }
          }
        }
      }
    }

    if (isValidTacticalRound) {
      validTacticalRoundsCount += 1;
      const tid0 = teamIds[0];
      const tid1 = teamIds[1];
      const activeRosterForTeam = (idx) => {
        const full = teamsOut[idx].player_ids;
        const filtered = full.filter((pid) => didPlayerParticipateInRound(dr.round_number, pid.replace(/^steam:/, '')));
        return new Set(filtered.length > 0 ? filtered : full);
      };
      const alive0 = activeRosterForTeam(0);
      const alive1 = activeRosterForTeam(1);
      const aliveByTeam = new Map([[tid0, alive0], [tid1, alive1]]);
      const deadInRound = new Set();
      const liveDeathEvents = dr.events
        .filter((e) =>
          e.type === 'kill' &&
          e.target_ids?.length > 0 &&
          (roundEndLimit == null || e.tick <= roundEndLimit)
        )
        .sort((a, b) => num(a?.tick) - num(b?.tick));

      // Group deaths at the exact same tick to handle collateral / simultaneous kills accurately
      const tickBatches = [];
      for (const kEv of liveDeathEvents) {
        const lastBatch = tickBatches[tickBatches.length - 1];
        if (lastBatch && lastBatch.tick === kEv.tick) lastBatch.events.push(kEv);
        else tickBatches.push({ tick: kEv.tick, events: [kEv] });
      }

      let reached5v4 = false;
      let reached4v3 = false;
      const activeClutchByTeam = new Map();

      for (const batch of tickBatches) {
        const prevSize0 = alive0.size;
        const prevSize1 = alive1.size;

        for (const kEv of batch.events) {
          const vicPid = kEv.target_ids[0];
          for (const entry of activeClutchByTeam.values()) {
            if (kEv.actor_id === entry.player_id || kEv.target_ids.includes(entry.player_id)) {
              if (!entry.event_ids.includes(kEv.event_id)) entry.event_ids.push(kEv.event_id);
            }
          }
          if (!vicPid || deadInRound.has(vicPid)) continue;
          deadInRound.add(vicPid);
          alive0.delete(vicPid);
          alive1.delete(vicPid);
        }

        const n0 = alive0.size;
        const n1 = alive1.size;

        if (!reached5v4) {
          if (n0 === 5 && n1 === 4) {
            reached5v4 = true;
            round5v4TeamId = tid0;
            const ma = manAdvByTeam.get(tid0);
            const md = manDisByTeam.get(tid1);
            ma.opp5v4 += 1;
            md.sit4v5 += 1;
            if (rWinnerTeamId === tid0) ma.wins5v4 += 1;
            if (rWinnerTeamId === tid1) md.wins4v5 += 1;
          } else if (n1 === 5 && n0 === 4) {
            reached5v4 = true;
            round5v4TeamId = tid1;
            const ma = manAdvByTeam.get(tid1);
            const md = manDisByTeam.get(tid0);
            ma.opp5v4 += 1;
            md.sit4v5 += 1;
            if (rWinnerTeamId === tid1) ma.wins5v4 += 1;
            if (rWinnerTeamId === tid0) md.wins4v5 += 1;
          }
        }

        if (!reached4v3) {
          if (n0 === 4 && n1 === 3) {
            reached4v3 = true;
            round4v3TeamId = tid0;
            const ma = manAdvByTeam.get(tid0);
            ma.opp4v3 += 1;
            if (rWinnerTeamId === tid0) ma.wins4v3 += 1;
          } else if (n1 === 4 && n0 === 3) {
            reached4v3 = true;
            round4v3TeamId = tid1;
            const ma = manAdvByTeam.get(tid1);
            ma.opp4v3 += 1;
            if (rWinnerTeamId === tid1) ma.wins4v3 += 1;
          }
        }

        const checkTeamClutch = (tid, aliveSet, prevSize, oppAliveCount) => {
          if (activeClutchByTeam.has(tid)) return;
          if (prevSize > 1 && aliveSet.size === 1 && oppAliveCount >= 1) {
            const soloPid = Array.from(aliveSet)[0];
            const sit = oppAliveCount === 1 ? '1v1' : oppAliveCount === 2 ? '1v2' : '1v3+';
            const won = rWinnerTeamId === tid;
            const evIds = batch.events.map((e) => e.event_id);
            activeClutchByTeam.set(tid, {
              player_id: soloPid,
              team_id: tid,
              side: dr.side_by_team?.[tid] || null,
              situation: sit,
              won,
              start_tick: batch.tick,
              event_ids: Array.from(new Set(evIds)),
            });
          }
        };
        checkTeamClutch(tid0, alive0, prevSize0, n1);
        checkTeamClutch(tid1, alive1, prevSize1, n0);
      }

      roundClutchEvents = Array.from(activeClutchByTeam.values()).map((ce) => {
        const survived = Boolean(aliveByTeam.get(ce.team_id)?.has(ce.player_id));
        const outcome = ce.won ? 'won' : (survived ? 'saved' : 'lost');
        return { ...ce, outcome };
      });
      for (const ce of roundClutchEvents) {
        let pc = clutchesByP.get(ce.player_id);
        if (!pc) {
          pc = emptyClutchStats();
          clutchesByP.set(ce.player_id, pc);
        }
        const tc = clutchesByTeam.get(ce.team_id);
        const applyClutch = (bucket) => {
          if (!bucket) return;
          bucket.attempts += 1;
          if (ce.outcome === 'won') bucket.wins += 1;
          else if (ce.outcome === 'saved') bucket.saves += 1;
          else bucket.losses += 1;
          const bKey = ce.situation === '1v1' ? 'v1' : ce.situation === '1v2' ? 'v2' : 'v3';
          bucket[bKey].attempts += 1;
          if (ce.outcome === 'won') bucket[bKey].wins += 1;
          else if (ce.outcome === 'saved') bucket[bKey].saves += 1;
          else bucket[bKey].losses += 1;
        };
        applyClutch(pc);
        applyClutch(tc);
        if (ce.won && (ce.side === 'CT' || ce.side === 'T')) {
          const cPsa = getPSideAcc(ce.player_id, ce.side);
          if (cPsa) cPsa.clutches_won += 1;
        }
      }
    }

    // v5.0 Action 2.1.2: Deterministic Round Win-Probability Timeline & Round Swing Attribution
    if (kills.length && teamMappingComplete && dr.boundaries?.status === 'valid' && rCtTidEcon && rTTidEcon) {
      swingRoundsComputedCount += 1;
      const swRound2 = (v) => {
        const res = Math.round(Number(v) * 100) / 100;
        return Object.is(res, -0) ? 0 : res;
      };
      const swAliveCt = new Set(teamsOut.find((t) => t.team_id === rCtTidEcon)?.player_ids || []);
      const swAliveT = new Set(teamsOut.find((t) => t.team_id === rTTidEcon)?.player_ids || []);
      const swDeadSet = new Set();
      const swLiveStartTick = dr.boundaries?.live_start_tick ?? dr.boundaries?.start_tick ?? 0;
      const swEndTick = roundEndLimit ?? dr.boundaries?.end_tick ?? swLiveStartTick;
      const swHasClock = tickRate > 0 && dr.boundaries?.live_start_tick != null;
      const swMapSlug = mapNameRaw || null;
      const swCalcElapsed = (tickVal) => {
        if (tickRate > 0 && tickVal != null && tickVal >= swLiveStartTick) {
          return Math.round(((tickVal - swLiveStartTick) / tickRate) * 1000) / 1000;
        }
        return 0;
      };
      const swPrePlantRemaining = (tickVal) => (
        swHasClock && !bombPlantedState && tickVal != null
          ? Math.max(0, 115.0 - Math.max(0, (tickVal - swLiveStartTick) / tickRate))
          : null
      );
      let bombPlantedTick = null;
      const swPostPlantC4Remaining = (tickVal) => (
        tickRate > 0 && bombPlantedState && bombPlantedTick != null && tickVal != null
          ? Math.max(0, 40.0 - Math.max(0, (tickVal - bombPlantedTick) / tickRate))
          : null
      );
      const swDamageStream = damages.length > 0
        ? dr.events
          .filter((e) => e.type === 'damage' && e.target_ids?.[0] && (roundEndLimit == null || e.tick <= roundEndLimit))
          .sort((a, b) => a.tick - b.tick)
        : [];
      const swTrackHp = swDamageStream.length > 0;
      const swHpByPid = new Map();
      if (swTrackHp) {
        for (const pid of swAliveCt) swHpByPid.set(pid, 100);
        for (const pid of swAliveT) swHpByPid.set(pid, 100);
      }
      let swDmgCursor = 0;
      const advanceDmgCursor = (upToTick, inclusive = false) => {
        if (!swTrackHp || upToTick == null) return;
        while (swDmgCursor < swDamageStream.length) {
          const dEv = swDamageStream[swDmgCursor];
          if (inclusive ? dEv.tick > upToTick : dEv.tick >= upToTick) break;
          const tPid = dEv.target_ids?.[0];
          if (tPid && !swDeadSet.has(tPid) && swHpByPid.has(tPid)) {
            const explicitHp = dEv.data?.health != null && Number.isFinite(Number(dEv.data.health))
              ? Math.max(0, Math.min(100, Number(dEv.data.health)))
              : null;
            if (explicitHp !== null) {
              swHpByPid.set(tPid, explicitHp);
            } else {
              const dmgVal = Math.max(0, Number(dEv.data?.dmg_health_real ?? dEv.data?.dmg_health ?? dEv.data?.damage_health ?? 0) || 0);
              swHpByPid.set(tPid, Math.max(0, (swHpByPid.get(tPid) ?? 100) - dmgVal));
            }
          }
          swDmgCursor += 1;
        }
      };
      const getTeamHpTotal = (aliveSet) => {
        if (!swTrackHp) return null;
        let total = 0;
        for (const pid of aliveSet) total += (swHpByPid.get(pid) ?? 100);
        return Math.max(0, Math.round(total));
      };
      const ctEq = hasBothRoundEcon ? Number(rCtStartEq) : null;
      const tEq = hasBothRoundEcon ? Number(rTStartEq) : null;

      let bombPlantedState = false;
      let bombDefusedState = false;
      const startProb = computeWinProbability({
        aliveCT: swAliveCt.size,
        aliveT: swAliveT.size,
        bombPlanted: false,
        ctEquipValue: ctEq,
        tEquipValue: tEq,
        roundTimeRemainingSec: swHasClock ? 115.0 : null,
        ctHpTotal: getTeamHpTotal(swAliveCt),
        tHpTotal: getTeamHpTotal(swAliveT),
        mapSlug: swMapSlug,
      });

      const winProbTimeline = [
        {
          tick: Math.max(0, Math.round(swLiveStartTick)),
          elapsed_seconds: 0,
          event_id: null,
          alive_ct: startProb.alive_ct,
          alive_t: startProb.alive_t,
          bomb_planted: false,
          ct_win_prob_pct: startProb.ct_win_prob_pct,
          t_win_prob_pct: startProb.t_win_prob_pct,
          delta_ct_pct: 0,
          factors: startProb.factors || null,
        },
      ];

      const roundEventsForSwing = [];
      let plantCaptured = false;
      let defuseCaptured = false;
      dr.events.forEach((ev, evOrd) => {
        if (roundEndLimit != null && ev.tick > roundEndLimit) return;
        if (ev.type === 'kill' && ev.target_ids?.length > 0) {
          roundEventsForSwing.push({ kind: 'kill', orderWeight: 0, evOrd, ev });
        } else if (ev.type === 'bomb') {
          const evName = String(ev.data?.event || '').toLowerCase();
          if (!plantCaptured && evName.includes('plant') && !evName.includes('begin') && !evName.includes('abort')) {
            plantCaptured = true;
            roundEventsForSwing.push({ kind: 'bomb_planted', orderWeight: 1, evOrd, ev });
          } else if (!defuseCaptured && evName.includes('defus') && !evName.includes('begin') && !evName.includes('abort')) {
            defuseCaptured = true;
            roundEventsForSwing.push({ kind: 'bomb_defused', orderWeight: 2, evOrd, ev });
          }
        }
      });
      roundEventsForSwing.sort((a, b) => (a.ev.tick - b.ev.tick) || (a.orderWeight - b.orderWeight) || (a.evOrd - b.evOrd));

      const roundPlayerSwings = {};
      const bumpRoundPlayerSwing = (pid, val) => {
        if (!pid || !Number.isFinite(val) || val === 0) return;
        roundPlayerSwings[pid] = swRound2((roundPlayerSwings[pid] || 0) + val);
      };
      const keySwingEvents = [];
      let prevCtProb = startProb.ct_win_prob_pct;

      for (const item of roundEventsForSwing) {
        const { kind, ev } = item;
        advanceDmgCursor(ev.tick, false);
        const beforeState = {
          aliveCT: swAliveCt.size,
          aliveT: swAliveT.size,
          bombPlanted: bombPlantedState,
          bombDefused: bombDefusedState,
          ctEquipValue: ctEq,
          tEquipValue: tEq,
          roundTimeRemainingSec: swPrePlantRemaining(ev.tick),
          c4TimeRemainingSec: swPostPlantC4Remaining(ev.tick),
          ctHpTotal: getTeamHpTotal(swAliveCt),
          tHpTotal: getTeamHpTotal(swAliveT),
          mapSlug: swMapSlug,
        };

        if (kind === 'kill') {
          const vicPid = ev.target_ids[0];
          if (!vicPid || swDeadSet.has(vicPid)) continue;
          advanceDmgCursor(ev.tick, true);
          swDeadSet.add(vicPid);
          swAliveCt.delete(vicPid);
          swAliveT.delete(vicPid);
          if (swTrackHp) swHpByPid.set(vicPid, 0);

          const vSid = vicPid.replace(/^steam:/, '');
          const vSide = resolveRoundPlayerSide(vicPid, sideFromTeamNum(ev.data?.victim_side));
          const aSideRaw = resolveRoundPlayerSide(ev.actor_id, sideFromTeamNum(ev.data?.attacker_side) || ev.side);
          const aSide = aSideRaw || (vSide === 'CT' ? 'T' : vSide === 'T' ? 'CT' : null);

          let assisterPid = null;
          if (ev.data?.assister_steamid) {
            const assSid = String(ev.data.assister_steamid);
            const candAss = `steam:${assSid}`;
            const assTeam = playerTeam.get(assSid) || null;
            const vTeam = vSid ? (playerTeam.get(vSid) || null) : null;
            if (candAss !== vicPid && candAss !== ev.actor_id && (!assTeam || !vTeam || assTeam !== vTeam)) {
              assisterPid = candAss;
            }
          }

          const afterState = {
            aliveCT: swAliveCt.size,
            aliveT: swAliveT.size,
            bombPlanted: bombPlantedState,
            bombDefused: bombDefusedState,
            ctEquipValue: ctEq,
            tEquipValue: tEq,
            roundTimeRemainingSec: swPrePlantRemaining(ev.tick),
            c4TimeRemainingSec: swPostPlantC4Remaining(ev.tick),
            ctHpTotal: getTeamHpTotal(swAliveCt),
            tHpTotal: getTeamHpTotal(swAliveT),
            mapSlug: swMapSlug,
          };

          const attr = attributeEventSwing({
            eventId: ev.event_id,
            tick: ev.tick,
            eventType: 'kill',
            actingSide: aSide,
            teamId: ev.team_id || (aSide === 'CT' ? rCtTidEcon : aSide === 'T' ? rTTidEcon : null),
            actorId: ev.actor_id || null,
            victimId: vicPid,
            victimSide: vSide,
            assisterId: ev.data?.assistedflash ? null : assisterPid,
            flashAssisterId: ev.data?.assistedflash ? assisterPid : null,
            beforeState,
            afterState,
          });

          if (!ev.actor_id && vSide) {
            const worldVicDelta = vSide === 'CT' ? attr.delta_ct_pct : attr.delta_t_pct;
            if (worldVicDelta !== 0) {
              attr.player_deltas = { [vicPid]: worldVicDelta };
            }
          }
          for (const [pid, deltaVal] of Object.entries(attr.player_deltas || {})) {
            bumpRoundPlayerSwing(pid, deltaVal);
          }
          keySwingEvents.push(attr.event);
          const nextCtProb = attr.event.side === 'T'
            ? swRound2(100.0 - attr.event.prob_after_pct)
            : attr.event.prob_after_pct;
          const deltaCt = swRound2(nextCtProb - prevCtProb);
          prevCtProb = nextCtProb;
          winProbTimeline.push({
            tick: Math.max(0, Math.round(ev.tick)),
            elapsed_seconds: swCalcElapsed(ev.tick),
            event_id: ev.event_id,
            alive_ct: attr.event.alive_ct,
            alive_t: attr.event.alive_t,
            bomb_planted: attr.event.bomb_planted,
            ct_win_prob_pct: nextCtProb,
            t_win_prob_pct: swRound2(100.0 - nextCtProb),
            delta_ct_pct: deltaCt,
            factors: attr.after_factors || null,
          });
        } else if (kind === 'bomb_planted' && !bombPlantedState) {
          advanceDmgCursor(ev.tick, true);
          bombPlantedState = true;
          bombPlantedTick = ev.tick;
          const afterState = {
            aliveCT: swAliveCt.size,
            aliveT: swAliveT.size,
            bombPlanted: true,
            bombDefused: bombDefusedState,
            ctEquipValue: ctEq,
            tEquipValue: tEq,
            roundTimeRemainingSec: null,
            c4TimeRemainingSec: swPostPlantC4Remaining(ev.tick),
            ctHpTotal: getTeamHpTotal(swAliveCt),
            tHpTotal: getTeamHpTotal(swAliveT),
            mapSlug: swMapSlug,
          };
          const attr = attributeEventSwing({
            eventId: ev.event_id,
            tick: ev.tick,
            eventType: 'bomb_planted',
            actingSide: 'T',
            teamId: rTTidEcon,
            actorId: ev.actor_id || null,
            beforeState,
            afterState,
          });
          for (const [pid, deltaVal] of Object.entries(attr.player_deltas || {})) {
            bumpRoundPlayerSwing(pid, deltaVal);
          }
          keySwingEvents.push(attr.event);
          const nextCtProb = swRound2(100.0 - attr.event.prob_after_pct);
          const deltaCt = swRound2(nextCtProb - prevCtProb);
          prevCtProb = nextCtProb;
          winProbTimeline.push({
            tick: Math.max(0, Math.round(ev.tick)),
            elapsed_seconds: swCalcElapsed(ev.tick),
            event_id: ev.event_id,
            alive_ct: attr.event.alive_ct,
            alive_t: attr.event.alive_t,
            bomb_planted: true,
            ct_win_prob_pct: nextCtProb,
            t_win_prob_pct: swRound2(100.0 - nextCtProb),
            delta_ct_pct: deltaCt,
            factors: attr.after_factors || null,
          });
        } else if (kind === 'bomb_defused' && !bombDefusedState) {
          advanceDmgCursor(ev.tick, true);
          bombDefusedState = true;
          const afterState = {
            aliveCT: swAliveCt.size,
            aliveT: swAliveT.size,
            bombPlanted: bombPlantedState,
            bombDefused: true,
            roundEnded: true,
            winnerSide: 'CT',
            ctEquipValue: ctEq,
            tEquipValue: tEq,
            mapSlug: swMapSlug,
          };
          const attr = attributeEventSwing({
            eventId: ev.event_id,
            tick: ev.tick,
            eventType: 'bomb_defused',
            actingSide: 'CT',
            teamId: rCtTidEcon,
            actorId: ev.actor_id || null,
            beforeState,
            afterState,
          });
          for (const [pid, deltaVal] of Object.entries(attr.player_deltas || {})) {
            bumpRoundPlayerSwing(pid, deltaVal);
          }
          keySwingEvents.push(attr.event);
          const nextCtProb = attr.event.prob_after_pct;
          const deltaCt = swRound2(nextCtProb - prevCtProb);
          prevCtProb = nextCtProb;
          winProbTimeline.push({
            tick: Math.max(0, Math.round(ev.tick)),
            elapsed_seconds: swCalcElapsed(ev.tick),
            event_id: ev.event_id,
            alive_ct: attr.event.alive_ct,
            alive_t: attr.event.alive_t,
            bomb_planted: attr.event.bomb_planted,
            ct_win_prob_pct: nextCtProb,
            t_win_prob_pct: swRound2(100.0 - nextCtProb),
            delta_ct_pct: deltaCt,
            factors: attr.after_factors || null,
          });
        }
      }

      const normRoundWinnerSide = dr.outcome?.winner_side === 'CT' || dr.outcome?.winner_side === 'T'
        ? dr.outcome.winner_side
        : null;
      const terminalProb = normRoundWinnerSide
        ? computeWinProbability({
          aliveCT: swAliveCt.size,
          aliveT: swAliveT.size,
          bombPlanted: bombPlantedState,
          bombDefused: bombDefusedState,
          roundEnded: true,
          winnerSide: normRoundWinnerSide,
          mapSlug: swMapSlug,
        })
        : null;
      const endCtProbPct = terminalProb ? terminalProb.ct_win_prob_pct : prevCtProb;
      if (terminalProb && Math.abs(endCtProbPct - prevCtProb) > 0.001) {
        winProbTimeline.push({
          tick: Math.max(0, Math.round(swEndTick)),
          elapsed_seconds: swCalcElapsed(swEndTick),
          event_id: null,
          alive_ct: swAliveCt.size,
          alive_t: swAliveT.size,
          bomb_planted: bombPlantedState,
          ct_win_prob_pct: endCtProbPct,
          t_win_prob_pct: terminalProb.t_win_prob_pct,
          delta_ct_pct: swRound2(endCtProbPct - prevCtProb),
          factors: terminalProb.factors || null,
        });
      }

      const ctSwingTotal = swRound2(endCtProbPct - startProb.ct_win_prob_pct);
      const tSwingTotal = swRound2(-ctSwingTotal);
      const topOvKeyEvents = keySwingEvents.length
        ? [[...keySwingEvents].sort((a, b) => Math.abs(Number(b?.swing_pct || 0)) - Math.abs(Number(a?.swing_pct || 0)))[0]]
        : [];
      const roundSwingSummary = {
        round_number: dr.round_number,
        start_ct_prob_pct: startProb.ct_win_prob_pct,
        end_ct_prob_pct: endCtProbPct,
        ct_swing_total: ctSwingTotal,
        t_swing_total: tSwingTotal,
        player_swings: roundPlayerSwings,
        key_events: keySwingEvents,
      };
      const ovRoundSwingSummary = {
        round_number: dr.round_number,
        start_ct_prob_pct: startProb.ct_win_prob_pct,
        end_ct_prob_pct: endCtProbPct,
        ct_swing_total: ctSwingTotal,
        t_swing_total: tSwingTotal,
        key_events: topOvKeyEvents,
      };
      dr.round_swing = roundSwingSummary;
      dr.win_prob_timeline = winProbTimeline;
      if (ovRound) ovRound.round_swing = ovRoundSwingSummary;

      for (const [sid, pInfo] of playerInfo.entries()) {
        if (!didPlayerParticipateInRound(dr.round_number, sid)) continue;
        const pid = pInfo.player_id;
        const pTid = playerTeam.get(sid);
        const pSide = pTid ? (dr.side_by_team?.[pTid] || null) : null;
        if (pSide !== 'CT' && pSide !== 'T') continue;
        const pDelta = Number(roundPlayerSwings[pid] || 0);
        swingTotalByP.set(pid, swRound2((swingTotalByP.get(pid) || 0) + pDelta));
        swingRoundsByP.set(pid, (swingRoundsByP.get(pid) || 0) + 1);
        const swPsa = getPSideAcc(pid, pSide);
        if (swPsa) {
          swPsa.swing_total = swRound2((swPsa.swing_total || 0) + pDelta);
          swPsa.swing_rounds += 1;
        }
      }
    } else {
      dr.round_swing = null;
      dr.win_prob_timeline = null;
      if (ovRound) ovRound.round_swing = null;
    }

    dr.tactical_summary = {
      first_kill_event_id: firstKillEv?.event_id ?? null,
      first_kill_team_id: firstKillEv?.team_id ?? null,
      first_kill_side: firstKillEv?.side ?? null,
      man_advantage_5v4_team_id: round5v4TeamId,
      man_advantage_4v3_team_id: round4v3TeamId,
      ...(hasBombDataset && dr.boundaries?.status === 'valid' ? { post_plant_occurred: Boolean(rPlantEv) } : {}),
      ...(ovRound?.bomb_plant_callout ? { bomb_plant_callout: ovRound.bomb_plant_callout } : {}),
      ...(ovRound?.bomb_plant_radar_position ? { bomb_plant_radar_position: ovRound.bomb_plant_radar_position } : {}),
      clutch_events: roundClutchEvents,
      ...(hasValidTimingRound ? { early_deaths_under_20s: roundEarlyDeaths } : {}),
      ...(kills.length && dr.boundaries?.status !== 'invalid' ? { multi_kills: roundMultiKills } : {}),
    };
    if (ovRound) {
      ovRound.first_kill_team_id = firstKillEv?.team_id ?? null;
      ovRound.first_kill_side = firstKillEv?.side ?? null;
      const primaryClutch = roundClutchEvents.find((c) => c.won) || roundClutchEvents[0] || null;
      ovRound.clutch_summary = primaryClutch
        ? {
          player_id: primaryClutch.player_id,
          team_id: primaryClutch.team_id,
          side: primaryClutch.side,
          situation: primaryClutch.situation,
          won: primaryClutch.won,
          outcome: primaryClutch.outcome ?? (primaryClutch.won ? 'won' : 'lost'),
        }
        : null;
    }

    let roundFlashAssists = 0;
    let roundEnemyBlinds = 0;
    let roundTeamBlinds = 0;
    let roundSelfBlinds = 0;
    let roundEnemyBlindDur = 0;
    let roundTeamBlindDur = 0;
    let roundSelfBlindDur = 0;
    let roundHeDamage = 0;
    let roundMolotovDamage = 0;
    const roundFlashStatsByThrow = new Map();
    const getRoundFlashStat = (ut) => {
      if (!ut) return null;
      let fs = roundFlashStatsByThrow.get(ut);
      if (!fs) {
        fs = {
          throwObj: ut,
          event_id: null,
          tick: ut.detonate_tick != null ? ut.detonate_tick : (ut.throw_tick != null ? ut.throw_tick : null),
          enemies_blinded: 0,
          teammates_blinded: 0,
          enemy_blind_duration_sec: 0,
          team_blind_duration_sec: 0,
          self_blind_duration_sec: 0,
          isEffective: false,
        };
        roundFlashStatsByThrow.set(ut, fs);
      }
      return fs;
    };

    const findMatchingThrow = (actorId, types, evTick, maxAfterDetTicks) => {
      let best = null;
      let bestDist = Infinity;
      for (const ut of rThrows) {
        if (ut.player_id !== actorId || !types.includes(ut.utility_type)) continue;
        const tStart = ut.throw_tick != null ? ut.throw_tick : 0;
        const tDet = ut.detonate_tick != null ? ut.detonate_tick : tStart;
        if (evTick < tStart || evTick > tDet + maxAfterDetTicks) continue;
        const dist = Math.abs(evTick - tDet);
        if (dist < bestDist) {
          bestDist = dist;
          best = ut;
        }
      }
      return best;
    };

    for (const ev of dr.events) {
      if (ev.type === 'kill' && ev.data?.assistedflash && ev.data?.assister_steamid) {
        const assisterSid = String(ev.data.assister_steamid);
        const assisterPid = `steam:${assisterSid}`;
        const vic = ev.target_ids[0] || null;
        const vicSid = vic ? vic.replace(/^steam:/, '') : '';
        const assisterTeam = playerTeam.get(assisterSid) || null;
        const vicTeam = vicSid ? (playerTeam.get(vicSid) || null) : null;
        const assisterSide = sideFromTeamNum(ev.data?.assister_side) || resolveRoundPlayerSide(assisterPid, null);
        const vicSide = sideFromTeamNum(ev.data?.victim_side) || resolveRoundPlayerSide(vic, null);
        const isSameSideAssist = Boolean((assisterTeam && vicTeam) ? assisterTeam === vicTeam : (assisterSide && vicSide && assisterSide === vicSide));
        if (assisterPid !== vic && assisterPid !== ev.actor_id && !isSameSideAssist) {
          flashAssistsByP.set(assisterPid, (flashAssistsByP.get(assisterPid) || 0) + 1);
          roundFlashAssists += 1;
          const faPsa = getPSideAcc(assisterPid, resolveRoundPlayerSide(assisterPid, ev.side));
          if (faPsa) faPsa.flash_assists += 1;
        }
      } else if (ev.type === 'blind' && ev.actor_id) {
        const vic = ev.target_ids[0] || null;
        const aSid = ev.actor_id.replace(/^steam:/, '');
        const vSid = vic ? vic.replace(/^steam:/, '') : '';
        const aTeam = playerTeam.get(aSid) || null;
        const vTeam = vSid ? (playerTeam.get(vSid) || null) : null;
        const aSide = sideFromTeamNum(ev.data?.attacker_side) || ev.side;
        const vSide = sideFromTeamNum(ev.data?.victim_side);
        const isSelf = vic === ev.actor_id;
        const isSameTeam = !isSelf && Boolean((aTeam && vTeam) ? aTeam === vTeam : (aSide && vSide && aSide === vSide));
        const dur = Math.max(0, num(ev.data?.duration));
        const countsAsBlind = dur >= MIN_BLIND_EVENT_SEC;
        const matchedFlash = findMatchingThrow(ev.actor_id, ['flashbang'], ev.tick, Math.round(tickRate * 1.5));
        const flashStat = matchedFlash ? getRoundFlashStat(matchedFlash) : null;

        if (isSelf) {
          if (countsAsBlind) {
            selfBlindsByP.set(ev.actor_id, (selfBlindsByP.get(ev.actor_id) || 0) + 1);
            roundSelfBlinds += 1;
          }
          selfBlindDurByP.set(ev.actor_id, (selfBlindDurByP.get(ev.actor_id) || 0) + dur);
          roundSelfBlindDur += dur;
          if (flashStat) {
            flashStat.self_blind_duration_sec += dur;
            if (countsAsBlind && !flashStat.event_id && ev.event_id) flashStat.event_id = ev.event_id;
          }
        } else if (isSameTeam) {
          if (countsAsBlind) {
            teamBlindsByP.set(ev.actor_id, (teamBlindsByP.get(ev.actor_id) || 0) + 1);
            roundTeamBlinds += 1;
          }
          teamBlindDurByP.set(ev.actor_id, (teamBlindDurByP.get(ev.actor_id) || 0) + dur);
          roundTeamBlindDur += dur;
          if (matchedFlash) {
            if (countsAsBlind) {
              matchedFlash.teammates_blinded = (matchedFlash.teammates_blinded || 0) + 1;
              flashStat.teammates_blinded += 1;
            }
            flashStat.team_blind_duration_sec += dur;
            if (countsAsBlind && !flashStat.event_id && ev.event_id) flashStat.event_id = ev.event_id;
          }
        } else if (vic) {
          if (countsAsBlind) {
            enemyBlindsByP.set(ev.actor_id, (enemyBlindsByP.get(ev.actor_id) || 0) + 1);
            roundEnemyBlinds += 1;
          }
          enemyBlindDurByP.set(ev.actor_id, (enemyBlindDurByP.get(ev.actor_id) || 0) + dur);
          roundEnemyBlindDur += dur;
          if (dur >= EFFECTIVE_BLIND_MIN_SECONDS) {
            effectiveBlindsByP.set(ev.actor_id, (effectiveBlindsByP.get(ev.actor_id) || 0) + 1);
          }
          if (matchedFlash) {
            if (countsAsBlind) {
              matchedFlash.enemies_blinded = (matchedFlash.enemies_blinded || 0) + 1;
              flashStat.enemies_blinded += 1;
            }
            flashStat.enemy_blind_duration_sec += dur;
            if (dur >= EFFECTIVE_BLIND_MIN_SECONDS) flashStat.isEffective = true;
            if (countsAsBlind && !flashStat.event_id && ev.event_id) flashStat.event_id = ev.event_id;
            if (countsAsBlind && flashStat.tick == null && ev.tick != null) flashStat.tick = ev.tick;
          }
        }
      } else if (ev.type === 'damage' && ev.actor_id) {
        const utilKind = classifyUtilWeapon(ev.weapon_id);
        const vic = ev.target_ids[0] || null;
        const aSid = ev.actor_id.replace(/^steam:/, '');
        const vSid = vic ? vic.replace(/^steam:/, '') : '';
        const aTeam = playerTeam.get(aSid) || null;
        const vTeam = vSid ? (playerTeam.get(vSid) || null) : null;
        const aSide = sideFromTeamNum(ev.data?.attacker_side) || ev.side;
        const vSide = sideFromTeamNum(ev.data?.victim_side);
        const isSelf = Boolean(vic && vic === ev.actor_id);
        const isSameTeam = Boolean(vic && !isSelf && ((aTeam && vTeam) ? aTeam === vTeam : (aSide && vSide && aSide === vSide)));
        const dmgVal = Math.max(0, num(ev.data?.dmg_health));

        if (vic && !isSelf && !isSameTeam) {
          const dPsa = getPSideAcc(ev.actor_id, resolveRoundPlayerSide(ev.actor_id, aSide));
          if (dPsa) {
            dPsa.damage_dealt += dmgVal;
            if (utilKind) dPsa.utility_damage += dmgVal;
          }
          let resolvedDmgWeapon = ev.weapon_id;
          const baseDmgWid = canonicalizeWeaponId(ev.weapon_id);
          const silVariant = SILENCED_BASE_TO_VAR[baseDmgWid];
          if (silVariant) {
            const matchedKill = rKills.find((k) => {
              if (k.actor_id !== ev.actor_id) return false;
              const kVic = k.target_ids[0] || null;
              if (kVic !== vic) return false;
              if (Math.abs(k.tick - ev.tick) > 2) return false;
              return canonicalizeWeaponId(k.weapon_id) === silVariant;
            });
            if (matchedKill) {
              resolvedDmgWeapon = silVariant;
            } else {
              const usedSilInRound = dr.events.some(
                (re) => re.actor_id === ev.actor_id && (re.type === 'kill' || re.type === 'shot') && canonicalizeWeaponId(re.weapon_id) === silVariant
              );
              const usedBaseInRound = dr.events.some(
                (re) => re.actor_id === ev.actor_id && (re.type === 'kill' || re.type === 'shot') && canonicalizeWeaponId(re.weapon_id) === baseDmgWid
              );
              if (usedSilInRound && !usedBaseInRound) {
                resolvedDmgWeapon = silVariant;
              }
            }
          }
          const wAcc = getWeaponAcc(ev.actor_id, resolvedDmgWeapon);
          if (wAcc) {
            wAcc.damage_dealt += dmgVal;
            wAcc.hits += 1;
          }
        }
        if (!utilKind) continue;

        if (!vic || isSelf || isSameTeam) {
          if (vic && (isSelf || isSameTeam)) {
            teamUtilDamageByP.set(ev.actor_id, (teamUtilDamageByP.get(ev.actor_id) || 0) + dmgVal);
          }
        } else {
          utilDamageByP.set(ev.actor_id, (utilDamageByP.get(ev.actor_id) || 0) + dmgVal);
          if (utilKind === 'he') {
            heDamageByP.set(ev.actor_id, (heDamageByP.get(ev.actor_id) || 0) + dmgVal);
            roundHeDamage += dmgVal;
            const matchedHe = findMatchingThrow(ev.actor_id, ['hegrenade'], ev.tick, Math.round(tickRate * 3));
            if (matchedHe) matchedHe.damage_dealt = Math.round(((matchedHe.damage_dealt || 0) + dmgVal) * 10) / 10;
          } else if (utilKind === 'molotov') {
            molotovDamageByP.set(ev.actor_id, (molotovDamageByP.get(ev.actor_id) || 0) + dmgVal);
            roundMolotovDamage += dmgVal;
            const matchedMolly = findMatchingThrow(ev.actor_id, ['molotov', 'incgrenade'], ev.tick, Math.round(tickRate * 9));
            if (matchedMolly) matchedMolly.damage_dealt = Math.round(((matchedMolly.damage_dealt || 0) + dmgVal) * 10) / 10;
          }
        }
      } else if (ev.type === 'shot' && ev.actor_id && shotsDatasetAvailable) {
        const wAcc = getWeaponAcc(ev.actor_id, ev.weapon_id);
        if (wAcc && wAcc.category !== 'utility' && wAcc.category !== 'melee') {
          wAcc.shots += 1;
        }
      }
    }

    if (hasGrenadeDataset) {
      for (const ut of rThrows) {
        const uType = normalizeUtilityType(ut.utility_type);
        let isFailed = null;
        if (uType === 'flashbang') {
          if (blindsDatasetAvailable) isFailed = (ut.enemies_blinded || 0) === 0;
        } else if (uType === 'hegrenade') {
          if (damagesDatasetAvailable) isFailed = (ut.damage_dealt || 0) === 0;
        } else if (uType === 'molotov' || uType === 'incgrenade') {
          if ((ut.damage_dealt || 0) > 0) {
            ut.popped_midair = false;
            isFailed = false;
          } else if (ut.popped_midair === true) {
            isFailed = true;
          } else if (damagesDatasetAvailable) {
            isFailed = (ut.damage_dealt || 0) === 0;
          }
        } else if (uType === 'smokegrenade' || uType === 'decoy') {
          isFailed = false;
        }
        if (isFailed !== null) {
          ut.failed = isFailed;
          ut.effective = !isFailed;
        }
        if (!ut.player_id) continue;
        let b = throwsByP.get(ut.player_id);
        if (!b) {
          b = emptyThrowCounts();
          throwsByP.set(ut.player_id, b);
        }
        addThrowTypeCount(b, ut.utility_type);
      }
    } else if (hasSmokeDetonationsOnly) {
      for (const ev of dr.events) {
        if (ev.type === 'smoke' && ev.actor_id) {
          let b = throwsByP.get(ev.actor_id);
          if (!b) {
            b = emptyThrowCounts();
            throwsByP.set(ev.actor_id, b);
          }
          addThrowTypeCount(b, 'smokegrenade');
          if (ev.radar_position) {
            const sSide = resolveRoundPlayerSide(ev.actor_id, ev.side);
            bumpPlayerRadarCell(radarUtilByP, ev.actor_id, ev.radar_position, ev.area_callout || null, sSide, 'smokegrenade', false);
            bumpRadarCell(matchRadarUtil, ev.radar_position, ev.area_callout || null, sSide, 'smokegrenade', false);
          }
        }
      }
    }

    const roundByType = {};
    if (hasGrenadeDataset) {
      for (const ut of rThrows) {
        const key = String(ut.utility_type || 'unknown');
        roundByType[key] = (roundByType[key] || 0) + 1;
      }
    } else if (hasSmokeDetonationsOnly) {
      const smokeEvCount = dr.events.filter((e) => e.type === 'smoke').length;
      if (smokeEvCount > 0) roundByType.smokegrenade = smokeEvCount;
    }
    let roundFlashThrowsCount = 0;
    let roundEffectiveFlashThrows = 0;
    let roundBestFlash = null;
    if (hasGrenadeDataset) {
      for (const ut of rThrows) {
        if (normalizeUtilityType(ut.utility_type) !== 'flashbang') continue;
        roundFlashThrowsCount += 1;
        if (!blindsDatasetAvailable) continue;
        const fs = roundFlashStatsByThrow.get(ut);
        const enemyDur = fs ? round2Flash(fs.enemy_blind_duration_sec) : 0;
        const teamDur = fs ? round2Flash(fs.team_blind_duration_sec) : 0;
        const selfDur = fs ? round2Flash(fs.self_blind_duration_sec) : 0;
        ut.enemy_blind_duration_sec = enemyDur;
        ut.team_blind_duration_sec = teamDur;
        ut.self_blind_duration_sec = selfDur;
        if (fs?.isEffective) {
          roundEffectiveFlashThrows += 1;
          if (ut.player_id) {
            effectiveFlashThrowsByP.set(ut.player_id, (effectiveFlashThrowsByP.get(ut.player_id) || 0) + 1);
          }
        }
        const bestEnemiesBlinded = fs ? fs.enemies_blinded : (ut.enemies_blinded || 0);
        if (enemyDur > 0 && bestEnemiesBlinded > 0) {
          const candidate = {
            round_id: dr.round_id || null,
            round_number: dr.round_number != null ? Math.max(1, Math.round(num(dr.round_number))) : null,
            throw_id: ut.throw_id || null,
            event_id: fs?.event_id || null,
            tick: fs?.tick != null ? Math.round(num(fs.tick)) : (ut.detonate_tick != null ? Math.round(num(ut.detonate_tick)) : null),
            enemies_blinded: bestEnemiesBlinded,
            teammates_blinded: fs ? fs.teammates_blinded : (ut.teammates_blinded || 0),
            enemy_blind_duration_sec: enemyDur,
            area_callout: ut.end_area_callout || ut.start_area_callout || null,
            start_area_callout: ut.start_area_callout || null,
            start_radar_position: ut.start_radar_position || null,
            end_radar_position: ut.end_radar_position || null,
          };
          if (isBetterFlashCandidate(candidate, roundBestFlash)) roundBestFlash = candidate;
          if (ut.player_id) {
            considerBestFlash(bestFlashByP, ut.player_id, candidate);
            const pSid = ut.player_id.replace(/^steam:/, '');
            const pTid = playerTeam.get(pSid) || null;
            if (pTid) considerBestFlash(bestFlashByTeam, pTid, candidate);
          }
          considerBestFlash(null, null, candidate);
        }
      }
    }

    const roundFlashMetrics = buildFlashMetricsObject({
      includeOverviewMeta: false,
      blindsAvailable: blindsDatasetAvailable,
      throwsAvailable: hasGrenadeDataset,
      flashThrowsCount: roundFlashThrowsCount,
      enemyBlindDur: roundEnemyBlindDur,
      enemyBlindCount: roundEnemyBlinds,
      effectiveFlashCount: hasGrenadeDataset ? roundEffectiveFlashThrows : null,
      teamBlindDur: roundTeamBlindDur,
      teamBlindCount: roundTeamBlinds,
      selfBlindDur: roundSelfBlindDur,
      selfBlindCount: roundSelfBlinds,
      bestFlash: roundBestFlash,
    });
    let roundModelCSummary = null;
    if (hasGrenadeDataset && rThrows.length > 0) {
      const roundPlayerSides = {};
      for (const [sid, pInfo] of playerInfo.entries()) {
        const pid = pInfo?.player_id;
        if (!pid) continue;
        const rSide = resolveRoundPlayerSide(pid, null);
        if (rSide === 'CT' || rSide === 'T') roundPlayerSides[pid] = rSide;
      }
      for (const ut of rThrows) {
        if (ut.player_id && (ut.side === 'CT' || ut.side === 'T') && !roundPlayerSides[ut.player_id]) {
          roundPlayerSides[ut.player_id] = ut.side;
        }
      }
      const rawSnapRows = replayRowsByRound.get(dr.round_number);
      const rawSnapRowsFallback = (Array.isArray(rawSnapRows) && rawSnapRows.length)
        ? rawSnapRows
        : (playerTicksByRoundForDeaths.get(dr.round_number) || []);
      const roundPlayerTicks = rawSnapRowsFallback.length
        ? rawSnapRowsFallback.map((sr) => {
          if (!sr) return null;
          const sid = sidStr(sr.steamid ?? (typeof sr.player_id === 'string' ? sr.player_id.replace(/^steam:/, '') : ''));
          const pid = typeof sr.player_id === 'string' && sr.player_id.trim()
            ? sr.player_id.trim()
            : (sid ? `steam:${sid}` : '');
          if (!pid) return null;
          const aliveRaw = sr.alive ?? sr.is_alive;
          const alive = typeof aliveRaw === 'boolean'
            ? aliveRaw
            : (aliveRaw === 0 || aliveRaw === 1 ? Boolean(aliveRaw) : true);
          return {
            tick: sr.tick,
            player_id: pid,
            side: roundPlayerSides[pid] || null,
            alive,
            x: sr.x ?? sr.X,
            y: sr.y ?? sr.Y,
            z: sr.z ?? sr.Z,
          };
        }).filter(Boolean)
        : null;

      const smokeEventsInRound = dr.events.filter((e) => e.type === 'smoke' && e.position && e.tick != null);
      const flashAssistKillsInRound = dr.events.filter((e) => e.type === 'kill' && e.data?.assistedflash && e.data?.assister_steamid && e.tick != null);
      const damageEventsInRound = dr.events.filter((e) => (e.type === 'damage' || e.type === 'kill') && e.tick != null);
      const smokeLifetimeTicks = Math.round(tickRate * 18);
      const flashAssistWindowTicks = Math.round(tickRate * 3.5);
      const smokeBreakFollowupTicks = Math.round(tickRate * 4.0);
      const roundMapTactics = loadMapTactics(mapNameRaw);
      const mapSpecificRules = Array.isArray(roundMapTactics?.map_specific_rules) ? roundMapTactics.map_specific_rules : [];
      const roundLiveStartTick = dr.boundaries?.live_start_tick ?? dr.boundaries?.start_tick ?? null;
      const firstPlantEv = dr.events.find((e) => {
        if (e.tick == null) return false;
        if (e.type === 'bomb_planted') return true;
        if (e.type === 'bomb') {
          const evAct = String(e.data?.event || e.data?.action || '');
          return /plant/i.test(evAct) && !/begin|abort/i.test(evAct);
        }
        return false;
      });
      const firstPlantTick = firstPlantEv ? num(firstPlantEv.tick) : null;
      const pointInBounds = (pt, b) => {
        if (!pt || !b) return false;
        const x = pt.x != null ? num(pt.x) : null;
        const y = pt.y != null ? num(pt.y) : null;
        if (x == null || y == null) return false;
        if (b.x_min != null && x < b.x_min) return false;
        if (b.x_max != null && x > b.x_max) return false;
        if (b.y_min != null && y < b.y_min) return false;
        if (b.y_max != null && y > b.y_max) return false;
        if (b.z_min != null || b.z_max != null) {
          const z = pt.z != null ? num(pt.z) : null;
          if (z != null) {
            if (b.z_min != null && z < b.z_min) return false;
            if (b.z_max != null && z > b.z_max) return false;
          }
        }
        return true;
      };
      const heMetaForCoordRules = rThrows.map((ut) => {
        if (normalizeUtilityType(ut.utility_type) !== 'hegrenade' || !ut.end_position || ut.detonate_tick == null) return null;
        const dt = num(ut.detonate_tick);
        const side = ut.side || (ut.player_id ? roundPlayerSides[ut.player_id] : null) || null;
        const worldPt = { x: num(ut.end_position.x), y: num(ut.end_position.y), z: ut.end_position.z != null ? num(ut.end_position.z) : null };
        const radPt = worldToRadarPixel(mapNameRaw, worldPt.x, worldPt.y);
        const radarPt = radPt ? { x: radPt.px, y: radPt.py } : null;
        return { detTick: dt, side, worldPt, radarPt };
      });
      const snapRowsByPid = new Map();
      if (Array.isArray(roundPlayerTicks) && roundPlayerTicks.length) {
        for (const pt of roundPlayerTicks) {
          if (!pt?.player_id) continue;
          let rows = snapRowsByPid.get(pt.player_id);
          if (!rows) {
            rows = [];
            snapRowsByPid.set(pt.player_id, rows);
          }
          rows.push(pt);
        }
      }
      const roundKillTicksByVictim = new Map();
      for (const e of dr.events) {
        if (e?.type === 'kill' && e.tick != null && Array.isArray(e.target_ids) && e.target_ids[0]) {
          const vId = e.target_ids[0];
          const prev = roundKillTicksByVictim.get(vId);
          const tk = num(e.tick);
          if (prev == null || tk < prev) roundKillTicksByVictim.set(vId, tk);
        }
      }
      const roundOfficialEndTick = finiteOrNull(dr.boundaries?.official_end_tick ?? dr.boundaries?.end_tick);
      const roundLiveEndTick = finiteOrNull(roundLiveEndByRn.get(dr.round_number)) ?? roundOfficialEndTick;
      const sideRosterPids = { CT: [], T: [] };
      for (const [pid, side] of Object.entries(roundPlayerSides)) {
        if (side === 'CT' || side === 'T') sideRosterPids[side].push(pid);
      }
      const hasFullRosterSides = sideRosterPids.CT.length > 0 && sideRosterPids.T.length > 0;
      const maxSnapDeltaTicks = Math.max(1, Math.round(tickRate * 1.5));
      const pickPlayerTickNear = (pid, refTick) => {
        const rows = snapRowsByPid.get(pid);
        if (!rows || !rows.length || refTick == null) return null;
        let bestPre = null;
        let bestPreDiff = Infinity;
        let bestPost = null;
        let bestPostDiff = Infinity;
        for (const r of rows) {
          const rt = finiteOrNull(r.tick);
          if (rt == null) continue;
          const diff = Math.abs(rt - refTick);
          if (diff > maxSnapDeltaTicks) continue;
          if (rt <= refTick) {
            if (diff < bestPreDiff) {
              bestPreDiff = diff;
              bestPre = r;
            }
          } else if (diff < bestPostDiff) {
            bestPostDiff = diff;
            bestPost = r;
          }
        }
        return bestPre || bestPost || null;
      };
      const computeAliveCountsAtTick = (refTick, throwerSide) => {
        if (refTick == null || (throwerSide !== 'CT' && throwerSide !== 'T')) {
          return { teamAlive: null, enemyAlive: null };
        }
        const enemySide = throwerSide === 'CT' ? 'T' : 'CT';
        if (snapRowsByPid.size > 0) {
          let teamAlive = 0;
          let enemyAlive = 0;
          let observed = 0;
          for (const [pid, side] of Object.entries(roundPlayerSides)) {
            if (side !== 'CT' && side !== 'T') continue;
            const snap = pickPlayerTickNear(pid, refTick);
            if (!snap) continue;
            observed += 1;
            if (snap.alive !== false) {
              if (side === throwerSide) teamAlive += 1;
              else if (side === enemySide) enemyAlive += 1;
            }
          }
          if (observed > 0) return { teamAlive, enemyAlive };
        }
        if (hasFullRosterSides) {
          const countSide = (s) => sideRosterPids[s].reduce((acc, pid) => {
            const deathTick = roundKillTicksByVictim.get(pid);
            return acc + ((deathTick == null || deathTick > refTick) ? 1 : 0);
          }, 0);
          return { teamAlive: countSide(throwerSide), enemyAlive: countSide(enemySide) };
        }
        return { teamAlive: null, enemyAlive: null };
      };

      // Populate throw_snapshot before evalThrows/Model C so is_post_wipe_noise flows into tactical_behavior Gate 3 (v7.0 Action 1.2.3 + 2.1.1)
      for (let i = 0; i < rThrows.length; i++) {
        const ut = rThrows[i];
        const throwTick = finiteOrNull(ut.throw_tick);
        const detTick = finiteOrNull(ut.detonate_tick ?? ut.throw_tick);
        const throwerSide = ut.side || (ut.player_id ? roundPlayerSides[ut.player_id] : null) || null;
        const enemySide = throwerSide === 'CT' ? 'T' : (throwerSide === 'T' ? 'CT' : null);

        const aliveAtThrow = computeAliveCountsAtTick(throwTick, throwerSide);
        const aliveAtPost = computeAliveCountsAtTick(
          throwTick != null ? throwTick + Math.round(tickRate * 1.5) : null,
          throwerSide,
        );
        const throwerAliveMates = aliveAtThrow.teamAlive != null ? Math.max(0, aliveAtThrow.teamAlive - 1) : null;
        const enemyAliveCount = aliveAtThrow.enemyAlive;
        const roundElapsedSec = (throwTick != null && roundLiveStartTick != null)
          ? roundDec(Math.max(0, (throwTick - num(roundLiveStartTick)) / tickRate), 2)
          : null;
        const manState = (aliveAtThrow.teamAlive != null && enemyAliveCount != null)
          ? `${aliveAtThrow.teamAlive}v${enemyAliveCount}`
          : null;
        const hadPostPlant = firstPlantTick != null
          ? (throwTick != null ? throwTick >= firstPlantTick : (detTick != null ? detTick >= firstPlantTick : false))
          : false;

        let nearestEnemyAtDetM = null;
        let losBlockedByWall = null;
        if (ut.end_position && detTick != null && enemySide && snapRowsByPid.size > 0) {
          let bestDist = Infinity;
          let bestEnemyPt = null;
          for (const pid of (sideRosterPids[enemySide] || [])) {
            const snap = pickPlayerTickNear(pid, detTick);
            if (!snap || snap.alive === false) continue;
            const d = computeSameDeckDistance(mapNameRaw, ut.end_position, snap, { allowRampDz: false });
            if (d.same_deck && d.distance_m != null && d.distance_m < bestDist) {
              bestDist = d.distance_m;
              bestEnemyPt = snap;
            }
          }
          if (bestEnemyPt && Number.isFinite(bestDist)) {
            nearestEnemyAtDetM = roundDec(bestDist, 2);
            losBlockedByWall = Boolean(isSegmentBlockedByWall(mapNameRaw, ut.end_position, bestEnemyPt, {
              kind: 'sight',
              space: 'world',
            }));
          }
        }

        const isPostOfficialEnd = roundOfficialEndTick != null && detTick != null && detTick > roundOfficialEndTick;
        const isPostLiveEnd = roundLiveEndTick != null && (throwTick != null ? throwTick > roundLiveEndTick : (detTick != null && detTick > roundLiveEndTick));
        const wipeAtThrow = aliveAtThrow.teamAlive != null && aliveAtThrow.enemyAlive != null
          && aliveAtThrow.teamAlive <= 1 && aliveAtThrow.enemyAlive >= 3;
        const wipeSoon = aliveAtPost.teamAlive != null && aliveAtPost.enemyAlive != null
          && aliveAtPost.teamAlive <= 1 && aliveAtPost.enemyAlive >= 3;
        let isPostWipeNoise = null;
        if (isPostOfficialEnd) {
          isPostWipeNoise = true;
        } else if (aliveAtThrow.teamAlive != null && aliveAtThrow.enemyAlive != null) {
          isPostWipeNoise = Boolean((wipeAtThrow || wipeSoon) && (hadPostPlant || isPostLiveEnd));
        }

        ut.throw_snapshot = {
          thrower_alive_teammates: throwerAliveMates,
          enemy_alive_count: enemyAliveCount,
          round_elapsed_sec: roundElapsedSec,
          man_state: manState,
          had_post_plant: hadPostPlant,
          nearest_enemy_at_detonate_m: nearestEnemyAtDetM,
          los_blocked_by_wall: losBlockedByWall,
          is_post_wipe_noise: isPostWipeNoise,
        };
      }

      const activeFriendlySmokes = [];
      const evalThrows = rThrows.map((ut, idx) => {
        const uNorm = normalizeUtilityType(ut.utility_type);
        const throwId = ut.throw_id ?? `ut_${dr.round_number}_${idx}`;
        const detTick = ut.detonate_tick != null ? num(ut.detonate_tick) : null;
        const throwerSide = ut.side || (ut.player_id ? roundPlayerSides[ut.player_id] : null) || null;
        let flashAssists = 0;
        let smokeBreak = null;
        let smokeBreakFollowup = null;
        let nukeDoorBreak = false;
        let coordinatedHeExec = false;
        let postPlantSmoke = false;
        let redundantSmoke = false;

        if (uNorm === 'smokegrenade' && ut.end_position && detTick != null) {
          if (throwerSide === 'T' && firstPlantTick != null && detTick >= firstPlantTick) {
            postPlantSmoke = true;
          }
          for (const prevSm of activeFriendlySmokes) {
            if (throwerSide && prevSm.side && prevSm.side !== throwerSide) continue;
            if (detTick < prevSm.tick || detTick > prevSm.endTick) continue;
            const dxy = Math.hypot(num(ut.end_position.x) - prevSm.x, num(ut.end_position.y) - prevSm.y);
            const dzOk = prevSm.z == null || ut.end_position.z == null ? true : Math.abs(num(ut.end_position.z) - prevSm.z) <= 130;
            if (dzOk && dxy <= 210) {
              redundantSmoke = true;
              break;
            }
          }
          activeFriendlySmokes.push({
            side: throwerSide,
            tick: detTick,
            endTick: detTick + smokeLifetimeTicks,
            x: num(ut.end_position.x),
            y: num(ut.end_position.y),
            z: ut.end_position.z != null ? num(ut.end_position.z) : null,
          });
        }
        if (uNorm === 'flashbang' && ut.player_id && detTick != null && flashAssistKillsInRound.length) {
          const throwerSid = ut.player_id.replace(/^steam:/, '');
          for (const kEv of flashAssistKillsInRound) {
            if (String(kEv.data.assister_steamid) !== throwerSid) continue;
            if (kEv.tick >= detTick && kEv.tick <= detTick + flashAssistWindowTicks) {
              flashAssists += 1;
            }
          }
        }
        if (uNorm === 'hegrenade' && ut.end_position && detTick != null) {
          const ex = num(ut.end_position.x);
          const ey = num(ut.end_position.y);
          const ez = ut.end_position.z != null ? num(ut.end_position.z) : null;
          const heDmg = Number(ut.damage_dealt ?? 0);
          const heSide = throwerSide;
          const heMeta = heMetaForCoordRules[idx];
          for (const rule of mapSpecificRules) {
            if (!rule || (rule.side && rule.side !== 'ANY' && heSide !== rule.side)) continue;
            if (rule.map_key && normalizeMapName(rule.map_key) !== normalizeMapName(mapNameRaw)) continue;
            if (rule.rule_type === 'door_break_he' && heDmg <= 0) {
              const matchedWorld = rule.world_bounds && heMeta && pointInBounds(heMeta.worldPt, rule.world_bounds);
              const matchedRadar = rule.radar_bounds && heMeta?.radarPt && pointInBounds(heMeta.radarPt, rule.radar_bounds);
              if (matchedWorld || matchedRadar) {
                nukeDoorBreak = true;
              }
            } else if (rule.rule_type === 'coordinated_he_exec' && heMeta) {
              const elapsedSec = roundLiveStartTick != null && tickRate > 0 ? (detTick - roundLiveStartTick) / tickRate : null;
              if (rule.max_round_elapsed_sec != null && (elapsedSec == null || elapsedSec > rule.max_round_elapsed_sec)) continue;
              const inSelfBounds = (rule.world_bounds && pointInBounds(heMeta.worldPt, rule.world_bounds))
                || (rule.radar_bounds && heMeta.radarPt && pointInBounds(heMeta.radarPt, rule.radar_bounds));
              if (!inSelfBounds) continue;
              const winTicks = Math.round((rule.window_sec ?? 4.0) * tickRate);
              const minCount = rule.min_count ?? 3;
              let matchedCount = 0;
              for (const other of heMetaForCoordRules) {
                if (!other) continue;
                if (rule.side && rule.side !== 'ANY' && other.side !== rule.side) continue;
                if (Math.abs(other.detTick - detTick) > winTicks) continue;
                const otherInBounds = (rule.world_bounds && pointInBounds(other.worldPt, rule.world_bounds))
                  || (rule.radar_bounds && other.radarPt && pointInBounds(other.radarPt, rule.radar_bounds));
                if (otherInBounds) matchedCount += 1;
              }
              if (matchedCount >= minCount) {
                coordinatedHeExec = true;
              }
            }
          }
          if (smokeEventsInRound.length) {
            smokeBreak = false;
            for (const sEv of smokeEventsInRound) {
              const sEnd = sEv.end_tick != null ? num(sEv.end_tick) : (sEv.tick + smokeLifetimeTicks);
              if (detTick < sEv.tick + Math.round(tickRate * 0.4) || detTick > sEnd) continue;
              const dx = ex - num(sEv.position.x);
              const dy = ey - num(sEv.position.y);
              const zA = ez;
              const zB = sEv.position.z;
              const dzOk = (zA == null || zB == null) ? true : Math.abs(num(zA) - num(zB)) <= 130;
              if (dzOk && Math.hypot(dx, dy) <= 170) {
                smokeBreak = true;
                smokeBreakFollowup = damageEventsInRound.some((ev) => {
                  if (ev.tick < detTick || ev.tick > detTick + smokeBreakFollowupTicks) return false;
                  const evSide = ev.side || (ev.actor_id ? roundPlayerSides[ev.actor_id] : null);
                  if (heSide && evSide && evSide !== heSide) return false;
                  const evPos = ev.target_position || ev.position;
                  if (!evPos || evPos.x == null || evPos.y == null) return false;
                  return Math.hypot(num(evPos.x) - num(sEv.position.x), num(evPos.y) - num(sEv.position.y)) <= 650;
                });
                break;
              }
            }
          }
          if (nukeDoorBreak && smokeBreak === true && !smokeBreakFollowup) {
            smokeBreak = false;
            smokeBreakFollowup = null;
          }
        }
        return {
          ...ut,
          throw_id: throwId,
          ...(flashAssists > 0 ? { flash_assists: flashAssists } : {}),
          ...(smokeBreak !== null ? { smoke_break: smokeBreak } : {}),
          ...(smokeBreakFollowup !== null ? { smoke_break_followup: smokeBreakFollowup } : {}),
          ...(nukeDoorBreak ? { nuke_door_break: true } : {}),
          ...(coordinatedHeExec ? { coordinated_he_exec: true } : {}),
          ...(postPlantSmoke ? { post_plant: true } : {}),
          ...(redundantSmoke ? { redundant_smoke: true } : {}),
        };
      });

      const modelCBatch = evaluateRoundUtilityEffectiveness({
        mapName: mapNameRaw,
        utilityThrows: evalThrows,
        playerTicks: roundPlayerTicks,
        playerSides: roundPlayerSides,
        tickRate,
        options: { space: 'world' },
      });

      const roundModelCAcc = emptyModelCAcc();
      for (let i = 0; i < rThrows.length; i++) {
        const ut = rThrows[i];
        const key = String(evalThrows[i].throw_id);
        const mcRes = modelCBatch.by_throw_id.get(key);
        if (mcRes) {
          ut.utility_model_version = mcRes.model_version;
          ut.utility_impact_tier = mcRes.utility_impact_tier;
          ut.utility_score = mcRes.utility_score;
          ut.utility_confidence = mcRes.utility_confidence;
          ut.reason_tags = mcRes.reason_tags;
          ut.good_play_reason = mcRes.good_play_reason ?? null;
          ut.evidence = mcRes.evidence;
          // Synchronize legacy failed/effective strictly with Model C verdict (v7.0 Action 1.2.3)
          if (mcRes.utility_impact_tier === 'wasted_failed') {
            ut.failed = true;
            ut.effective = false;
          } else if (mcRes.utility_impact_tier === 'direct_impact' || mcRes.utility_impact_tier === 'tactical_denial') {
            ut.failed = false;
            ut.effective = true;
          } else if (mcRes.utility_impact_tier === 'neutral_insufficient') {
            ut.failed = null;
            ut.effective = null;
          }
          recordModelCAcc(roundModelCAcc, mcRes);
          recordModelCAcc(modelCAccMatch, mcRes);
          if (ut.player_id) {
            let pAcc = modelCAccByP.get(ut.player_id);
            if (!pAcc) {
              pAcc = emptyModelCAcc();
              modelCAccByP.set(ut.player_id, pAcc);
            }
            recordModelCAcc(pAcc, mcRes);
            const pSid = ut.player_id.replace(/^steam:/, '');
            const pTid = playerTeam.get(pSid) || null;
            if (pTid && modelCAccByTeam.has(pTid)) {
              recordModelCAcc(modelCAccByTeam.get(pTid), mcRes);
            }
          }
        }

        // Accumulate failedThrowsByP and radar utility cells AFTER Model C reconciliation
        if (ut.player_id) {
          if (ut.failed === true) {
            let fb = failedThrowsByP.get(ut.player_id);
            if (!fb) {
              fb = emptyThrowCounts();
              failedThrowsByP.set(ut.player_id, fb);
            }
            addThrowTypeCount(fb, ut.utility_type);
          }
          const uRadarPos = ut.end_radar_position || ut.start_radar_position || null;
          const uCallout = ut.end_area_callout || ut.start_area_callout || null;
          if (uRadarPos) {
            const uSide = ut.side || resolveRoundPlayerSide(ut.player_id);
            bumpPlayerRadarCell(radarUtilByP, ut.player_id, uRadarPos, uCallout, uSide, ut.utility_type, ut.failed === true);
            bumpRadarCell(matchRadarUtil, uRadarPos, uCallout, uSide, ut.utility_type, ut.failed === true);
          }
        }
      }
      roundModelCSummary = finalizeModelCSummary(roundModelCAcc);
    }

    // Populate lightweight death snapshots and positional death support context on real kills (v7.0 Action 1.2.1)
    const roundKillEvents = dr.events.filter((e) => (
      e.type === 'kill'
      && e.tick != null
      && e.data?.elimination_kind !== 'self_elimination'
      && e.data?.elimination_kind !== 'disconnect'
      && e.data?.credits_player_kill_stat !== false
      && String(e.weapon_id || '').toLowerCase() !== 'world'
      && Array.isArray(e.target_ids)
      && e.target_ids.length > 0
      && e.actor_id !== e.target_ids[0]
    ));
    if (roundKillEvents.length > 0) {
      const deathSnapWindowTicks = Math.max(1, Math.round(tickRate * 0.25));
      const roundEndTick = finiteOrNull(roundLiveEndByRn.get(dr.round_number)) ?? finiteOrNull(dr.boundaries?.end_tick);
      const replayRowsForRound = replayRowsByRound.get(dr.round_number);
      const rawSnapRowsForDeaths = (Array.isArray(replayRowsForRound) && replayRowsForRound.length > 0)
        ? replayRowsForRound
        : (playerTicksByRoundForDeaths.get(dr.round_number) || []);
      const deathSnapRowsByPid = new Map();
      let deathCtxById = new Map();

      if (Array.isArray(rawSnapRowsForDeaths) && rawSnapRowsForDeaths.length > 0) {
        const deathPlayerSides = {};
        for (const [, pInfo] of playerInfo.entries()) {
          const pid = pInfo?.player_id;
          if (!pid) continue;
          const rSide = resolveRoundPlayerSide(pid, null);
          if (rSide === 'CT' || rSide === 'T') deathPlayerSides[pid] = rSide;
        }
        const deathPlayerTicks = [];
        for (const sr of rawSnapRowsForDeaths) {
          if (!sr) continue;
          const sid = sidStr(sr.steamid ?? (typeof sr.player_id === 'string' ? sr.player_id.replace(/^steam:/, '') : ''));
          const pid = typeof sr.player_id === 'string' && sr.player_id.trim()
            ? sr.player_id.trim()
            : (sid ? `steam:${sid}` : '');
          if (!pid) continue;
          let pidRows = deathSnapRowsByPid.get(pid);
          if (!pidRows) {
            pidRows = [];
            deathSnapRowsByPid.set(pid, pidRows);
          }
          pidRows.push(sr);
          const aliveRaw = sr.alive ?? sr.is_alive;
          const alive = typeof aliveRaw === 'boolean'
            ? aliveRaw
            : (aliveRaw === 0 || aliveRaw === 1 ? Boolean(aliveRaw) : true);
          deathPlayerTicks.push({
            tick: sr.tick,
            player_id: pid,
            side: deathPlayerSides[pid] || null,
            alive,
            x: sr.x ?? sr.X,
            y: sr.y ?? sr.Y,
            z: sr.z ?? sr.Z,
          });
        }
        const smokeLifeTicks = Math.round(tickRate * 18);
        const activeSmokesForDeaths = dr.events
          .filter((e) => e.type === 'smoke' && e.position && e.tick != null)
          .map((se) => {
            const rawSmokeEnd = se.end_tick ?? se.data?.end_tick;
            return {
              bloom_tick: se.tick,
              end_tick: rawSmokeEnd != null ? num(rawSmokeEnd) : (se.tick + smokeLifeTicks),
              position: se.position,
            };
          });
        const deathInputs = roundKillEvents.map((kEv) => ({
          event_id: kEv.event_id,
          tick: kEv.tick,
          victim_id: kEv.target_ids[0],
          victim_side: kEv.data?.victim_side || deathPlayerSides[kEv.target_ids[0]] || null,
          victim_position: kEv.target_position || kEv.position || null,
          attacker_position: kEv.target_position ? (kEv.position || null) : null,
          is_traded: tradedSet.has(kEv.target_ids[0]),
        }));
        const deathCtxResults = analyzeRoundDeathContexts({
          mapName: mapNameRaw,
          deaths: deathInputs,
          activeSmokes: activeSmokesForDeaths,
          playerTicks: deathPlayerTicks,
          playerSides: deathPlayerSides,
          tickRate,
          options: { space: 'world' },
        });
        deathCtxById = new Map(deathCtxResults.map((r) => [String(r.death_id), r]));
      }

      const blindEventsByVictim = new Map();
      if (blindsDatasetAvailable) {
        for (const be of dr.events) {
          if (be?.type !== 'blind' || be.tick == null || !Array.isArray(be.target_ids) || !be.target_ids.length) continue;
          const durSec = finiteOrNull(be.data?.duration ?? be.data?.duration_seconds ?? be.data?.blind_duration);
          if (durSec == null || durSec < MIN_BLIND_EVENT_SEC) continue;
          const vId = be.target_ids[0];
          if (!vId) continue;
          let list = blindEventsByVictim.get(vId);
          if (!list) {
            list = [];
            blindEventsByVictim.set(vId, list);
          }
          list.push({ tick: num(be.tick), durSec });
        }
      }

      const pickClosestVictimSnap = (rows, killTick) => {
        if (!Array.isArray(rows) || rows.length === 0) return null;
        let bestAliveWepPre = null;
        let bestAliveWepPreDiff = Infinity;
        let bestAlivePre = null;
        let bestAlivePreDiff = Infinity;
        let bestPre = null;
        let bestPreDiff = Infinity;
        let bestPost = null;
        let bestPostDiff = Infinity;
        for (const row of rows) {
          const rTick = finiteOrNull(row?.tick);
          if (rTick == null) continue;
          const diff = Math.abs(rTick - killTick);
          if (diff > deathSnapWindowTicks) continue;
          const aliveRaw = row?.alive ?? row?.is_alive;
          const isDead = aliveRaw === false || aliveRaw === 0;
          const rawWep = row?.active_weapon ?? row?.active_weapon_name ?? row?.weapon_id ?? row?.weapon;
          const hasWep = typeof rawWep === 'string' && rawWep.trim() !== '';
          if (rTick <= killTick) {
            if (!isDead && hasWep && diff < bestAliveWepPreDiff) {
              bestAliveWepPreDiff = diff;
              bestAliveWepPre = row;
            }
            if (!isDead && diff < bestAlivePreDiff) {
              bestAlivePreDiff = diff;
              bestAlivePre = row;
            }
            if (diff < bestPreDiff) {
              bestPreDiff = diff;
              bestPre = row;
            }
          } else if (diff < bestPostDiff) {
            bestPostDiff = diff;
            bestPost = row;
          }
        }
        return bestAliveWepPre || bestAlivePre || bestPre || bestPost || null;
      };

      const resolveVictimBlindAtKill = (victimId, killTick) => {
        if (!blindsDatasetAvailable) return { blinded: null, sec: null };
        const list = blindEventsByVictim.get(victimId);
        if (!list || list.length === 0) return { blinded: false, sec: null };
        let maxRemSec = 0;
        for (const b of list) {
          const endTick = b.tick + b.durSec * tickRate;
          if (killTick >= b.tick && killTick <= endTick) {
            const remSec = (endTick - killTick) / tickRate;
            if (remSec > maxRemSec) maxRemSec = remSec;
          }
        }
        if (maxRemSec > 0.05) {
          return { blinded: true, sec: roundDec(maxRemSec, 2) };
        }
        return { blinded: false, sec: null };
      };

      for (const kEv of roundKillEvents) {
        if (!kEv.data) continue;
        const vic = kEv.target_ids[0];
        const killTick = num(kEv.tick);
        const snap = pickClosestVictimSnap(deathSnapRowsByPid.get(vic), killTick);

        const rawActiveW = snap
          ? (snap.active_weapon ?? snap.active_weapon_name ?? snap.weapon_id ?? snap.weapon)
          : null;
        const { weapon: vActiveWeapon, category: vActiveCat } = rawActiveW
          ? classifyActiveWeaponCategory(rawActiveW)
          : { weapon: null, category: null };
        kEv.data.victim_active_weapon = vActiveWeapon;
        kEv.data.victim_active_weapon_category = vActiveCat;

        const vUtil = kEv.event_id != null ? (deathVictimUtilByEventId.get(String(kEv.event_id)) || null) : null;
        kEv.data.victim_utility_items = vUtil ? vUtil.items : null;
        kEv.data.victim_utility_count = vUtil ? vUtil.count : null;
        kEv.data.victim_utility_value = vUtil ? vUtil.value : null;

        let vSpeed2d = null;
        if (snap) {
          const directSpeed = finiteOrNull(snap.speed_2d);
          if (directSpeed != null) {
            vSpeed2d = roundDec(directSpeed, 1);
          } else {
            const svx = finiteOrNull(snap.velocity_x ?? snap.velocity_X);
            const svy = finiteOrNull(snap.velocity_y ?? snap.velocity_Y);
            if (svx != null && svy != null) vSpeed2d = roundDec(Math.hypot(svx, svy), 1);
          }
        }
        kEv.data.victim_speed_2d = vSpeed2d;

        const vBlind = resolveVictimBlindAtKill(vic, killTick);
        kEv.data.victim_blinded = vBlind.blinded;
        if (vBlind.blinded === true && vBlind.sec != null) {
          kEv.data.victim_blinded_sec = vBlind.sec;
        }

        const ctx = deathCtxById.get(String(kEv.event_id)) || null;
        if (ctx) {
          if (typeof ctx.tradeable_window === 'boolean') kEv.data.tradeable_window = ctx.tradeable_window;
          if (ctx.teammate_nearest_m != null) kEv.data.teammate_nearest_m = ctx.teammate_nearest_m;
          if (ctx.teammate_nearest_callout != null) kEv.data.teammate_nearest_callout = ctx.teammate_nearest_callout;
          if (ctx.teammate_nearest_path_m != null) kEv.data.teammate_nearest_path_m = ctx.teammate_nearest_path_m;
          if (ctx.teammate_trade_travel_sec != null) kEv.data.teammate_trade_travel_sec = ctx.teammate_trade_travel_sec;
          if (typeof ctx.crossfire_support === 'boolean') kEv.data.crossfire_support = ctx.crossfire_support;
          if (typeof ctx.smoke_blocked_support === 'boolean') kEv.data.smoke_blocked_support = ctx.smoke_blocked_support;
          if (typeof ctx.wall_blocked_support === 'boolean') kEv.data.wall_blocked_support = ctx.wall_blocked_support;
          if (ctx.path_blocked_support === true) kEv.data.path_blocked_support = true;
          if (ctx.alive_teammates_count != null) kEv.data.alive_teammates_count = ctx.alive_teammates_count;
          if (ctx.has_positional_evidence === true || ctx.alive_teammates_count === 0) {
            const rawSupportIds = Array.isArray(ctx.nearby_teammate_ids) && ctx.nearby_teammate_ids.length > 0
              ? ctx.nearby_teammate_ids
              : (ctx.teammate_nearest_id != null ? [String(ctx.teammate_nearest_id)] : []);
            kEv.data.support_teammate_ids = rawSupportIds.slice(0, 4);
            kEv.data.support_teammate_context = Array.isArray(ctx.support_teammate_context)
              ? ctx.support_teammate_context.slice(0, 4)
              : [];
          } else {
            kEv.data.support_teammate_ids = null;
            kEv.data.support_teammate_context = null;
          }
        } else {
          kEv.data.support_teammate_ids = null;
          kEv.data.support_teammate_context = null;
        }

        // Attach compact per-support-teammate utility inventory from alive_inventories_at_death (v8.1 Action 8.1.1)
        const resolveTeammateUtilitySnapshot = (mateId, refKillTick) => {
          if (!hasAliveInventoryDataset || !mateId) return null;
          const mateSid = String(mateId).replace(/^steam:/, '');
          const cands = aliveInvIndex.get(`${dr.round_number}:${mateSid}`) || [];
          if (!cands.length) return null;
          let bestPre = null;
          let bestPreDiff = Infinity;
          let bestPost = null;
          let bestPostDiff = Infinity;
          for (const c of cands) {
            const diff = Math.abs(c.tick - refKillTick);
            if (diff > 4) continue;
            if (c.tick <= refKillTick) {
              if (diff < bestPreDiff) {
                bestPreDiff = diff;
                bestPre = c;
              }
            } else if (diff < bestPostDiff) {
              bestPostDiff = diff;
              bestPost = c;
            }
          }
          const chosen = bestPre || bestPost;
          if (!chosen) return null;
          const thrownNear = new Map();
          if (chosen.tick <= refKillTick) {
            for (const ut of rThrows) {
              if (ut.player_id !== mateId) continue;
              const tTick = ut.throw_tick != null ? Math.round(num(ut.throw_tick)) : null;
              if (tTick == null || tTick < chosen.tick || tTick > refKillTick) continue;
              const nType = normalizeUtilityType(ut.utility_type);
              if (!nType || nType === 'unknown') continue;
              thrownNear.set(nType, (thrownNear.get(nType) || 0) + 1);
            }
          }
          const utilItems = [];
          for (const rawItem of chosen.items) {
            const parsedUtil = parseUnusedUtilityItem(rawItem);
            if (!parsedUtil) continue;
            const exact = thrownNear.get(parsedUtil.type) || 0;
            if (exact > 0) {
              thrownNear.set(parsedUtil.type, exact - 1);
              continue;
            }
            if (parsedUtil.type === 'molotov' || parsedUtil.type === 'incgrenade') {
              const altKey = parsedUtil.type === 'molotov' ? 'incgrenade' : 'molotov';
              const alt = thrownNear.get(altKey) || 0;
              if (alt > 0) {
                thrownNear.set(altKey, alt - 1);
                continue;
              }
            }
            utilItems.push(parsedUtil.type);
          }
          return utilItems;
        };

        const supIds = Array.isArray(kEv.data.support_teammate_ids) ? kEv.data.support_teammate_ids : null;
        if (hasAliveInventoryDataset && supIds !== null) {
          const mateUtilMap = {};
          let matchedCount = 0;
          for (const mid of supIds) {
            const items = resolveTeammateUtilitySnapshot(mid, killTick);
            if (Array.isArray(items)) {
              mateUtilMap[mid] = items;
              matchedCount += 1;
            }
          }
          if (supIds.length === 0) {
            kEv.data.teammate_utility_by_id = {};
            kEv.data.alive_inventories_scope = 'all_alive';
          } else if (matchedCount > 0) {
            kEv.data.teammate_utility_by_id = mateUtilMap;
            kEv.data.alive_inventories_scope = matchedCount === supIds.length ? 'all_alive' : 'victim_only';
          } else {
            kEv.data.teammate_utility_by_id = null;
            kEv.data.alive_inventories_scope = hasDeathInventoryDataset ? 'victim_only' : 'unavailable';
          }
        } else {
          kEv.data.teammate_utility_by_id = null;
          kEv.data.alive_inventories_scope = (kEv.data.victim_utility_items !== null || hasDeathInventoryDataset)
            ? 'victim_only'
            : 'unavailable';
        }

        const wasVictimTraded = tradedSet.has(vic);
        const isPostRoundEnd = roundEndTick != null && killTick > roundEndTick;
        let tradeWindowStatus = null;
        if (wasVictimTraded) {
          tradeWindowStatus = 'traded';
        } else if (isPostRoundEnd) {
          tradeWindowStatus = 'round_end_or_save';
        } else if (ctx && (ctx.has_positional_evidence === true || ctx.alive_teammates_count === 0)) {
          if (ctx.alive_teammates_count === 0) tradeWindowStatus = 'isolated_no_teammate';
          else if (ctx.tradeable_window === true) tradeWindowStatus = 'missed_close_teammate';
          else if (ctx.wall_blocked_support === true || ctx.path_blocked_support === true) tradeWindowStatus = 'blocked_by_wall';
          else if (ctx.smoke_blocked_support === true) tradeWindowStatus = 'blocked_by_smoke';
          else tradeWindowStatus = 'isolated_no_teammate';
        }
        kEv.data.trade_window_status = tradeWindowStatus;
      }
    }

    // Ensure every kill event in rAllKills (including teamkills, world/C4, and self-eliminations) carries reconciled victim_utility_* fields (v7.0 Action 1.2.4)
    for (const kEv of rAllKills) {
      if (!kEv.data) continue;
      const vUtil = kEv.event_id != null ? (deathVictimUtilByEventId.get(String(kEv.event_id)) || null) : null;
      if (kEv.data.victim_utility_items === undefined) {
        kEv.data.victim_utility_items = vUtil ? vUtil.items : null;
      }
      if (kEv.data.victim_utility_count === undefined) {
        kEv.data.victim_utility_count = vUtil ? vUtil.count : null;
      }
      if (kEv.data.victim_utility_value === undefined) {
        kEv.data.victim_utility_value = vUtil ? vUtil.value : null;
      }
    }

    const roundUnusedSummary = hasDeathInventoryDataset
      ? {
        status: roundUnusedDeathsChecked > 0
          ? (roundUnusedDeathsChecked >= rAllKills.length ? 'available' : 'limited')
          : (rAllKills.length === 0 ? 'limited' : 'unavailable'),
        deaths_checked: roundUnusedDeathsChecked,
        total_unused_count: roundUnusedBucket.total,
        total_unused_value: roundUnusedVal,
        avg_unused_per_death: roundUnusedDeathsChecked > 0 ? Math.round((roundUnusedBucket.total / roundUnusedDeathsChecked) * 100) / 100 : null,
        by_type: { ...roundUnusedBucket },
        by_team: roundUnusedByTeam,
      }
      : {
        status: 'unavailable',
        deaths_checked: null,
        total_unused_count: null,
        total_unused_value: null,
        avg_unused_per_death: null,
        by_type: { total: null, flashbang: null, smokegrenade: null, hegrenade: null, molotov_inc: null, decoy: null },
        by_team: null,
      };
    dr.unused_utility_on_death_by_player = roundUnusedByPlayer;

    dr.utility_summary = {
      unique_throws: hasGrenadeDataset ? rThrows.length : (hasSmokeDetonationsOnly ? (roundByType.smokegrenade || 0) : null),
      by_type: roundByType,
      flash_assists: kills.length ? roundFlashAssists : null,
      enemy_blinds: blindsDatasetAvailable ? roundEnemyBlinds : null,
      team_blinds: blindsDatasetAvailable ? roundTeamBlinds : null,
      self_blinds: blindsDatasetAvailable ? roundSelfBlinds : null,
      enemy_blind_duration_total_sec: roundFlashMetrics.enemy_blind_duration_total_sec,
      enemy_blind_avg_sec_per_flash: roundFlashMetrics.enemy_blind_avg_sec_per_flash,
      team_blind_duration_total_sec: roundFlashMetrics.team_blind_duration_total_sec,
      team_blind_count: roundFlashMetrics.team_blind_count,
      self_blind_duration_total_sec: roundFlashMetrics.self_blind_duration_total_sec,
      self_blind_count: roundFlashMetrics.self_blind_count,
      best_flash_throw: roundFlashMetrics.best_flash_throw,
      flash_metrics: roundFlashMetrics,
      he_damage: damagesDatasetAvailable ? Math.round(roundHeDamage * 10) / 10 : null,
      molotov_damage: damagesDatasetAvailable ? Math.round(roundMolotovDamage * 10) / 10 : null,
      unused_utility_on_death: roundUnusedSummary,
      ...(roundModelCSummary ? { model_c_summary: roundModelCSummary } : {}),
    };

    const wRosterPids = (teamsOut.find((t) => t.team_id === rWinnerTeamId)?.player_ids || [])
      .filter((pid) => didPlayerParticipateInRound(dr.round_number, pid.replace(/^steam:/, '')));
    const lTeamIdForReason = teamIds.find((tid) => tid && tid !== rWinnerTeamId) || null;
    const lRosterPids = lTeamIdForReason
      ? (teamsOut.find((t) => t.team_id === lTeamIdForReason)?.player_ids || [])
        .filter((pid) => didPlayerParticipateInRound(dr.round_number, pid.replace(/^steam:/, '')))
      : [];
    const roundOutcomeReason = classifyRoundOutcomeReason({
      isKnifeRound,
      dr,
      ovRound,
      rPlantEv,
      rThrows,
      roundClutchEvents,
      roundEndLimit,
      tickRate,
      mapName: mapNameRaw,
      activeWinRosterCount: wRosterPids.length,
      activeLoseRosterCount: lRosterPids.length,
      playerTeam,
    });
    if (dr.outcome && roundOutcomeReason !== null) {
      dr.outcome.round_outcome_reason = roundOutcomeReason;
    }
    if (ovRound && roundOutcomeReason !== null) {
      ovRound.round_outcome_reason = roundOutcomeReason;
    }
  }

  const tacticalAvailable = canComputeTactical && validTacticalRoundsCount > 0;
  const tacticalStatus = !tacticalAvailable
    ? 'unavailable'
    : (validTacticalRoundsCount < totalNonKnifeRoundsForTactical ? 'limited' : 'available');
  const tacticalLimitation = !canComputeTactical
    ? 'Kill stream or persistent 5v5 team roster mapping is incomplete.'
    : validTacticalRoundsCount === 0
      ? 'No non-knife rounds had valid tick boundaries and resolved outcomes.'
      : (validTacticalRoundsCount < totalNonKnifeRoundsForTactical
        ? `Tactical metrics reconstructed across ${validTacticalRoundsCount} of ${totalNonKnifeRoundsForTactical} valid non-knife rounds.`
        : null);

  const pctOrNull = (w, a) => (a > 0 ? Math.round((w / a) * 1000) / 10 : null);
  const formatClutchSummary = (c, isAvailable) => {
    if (!isAvailable) {
      return {
        attempts: null,
        wins: null,
        saves: null,
        losses: null,
        win_pct: null,
        '1v1': { attempts: null, wins: null, saves: null, losses: null, win_pct: null },
        '1v2': { attempts: null, wins: null, saves: null, losses: null, win_pct: null },
        '1v3_plus': { attempts: null, wins: null, saves: null, losses: null, win_pct: null },
      };
    }
    const cs = c || emptyClutchStats();
    return {
      attempts: cs.attempts,
      wins: cs.wins,
      saves: cs.saves,
      losses: cs.losses,
      win_pct: pctOrNull(cs.wins, cs.attempts),
      '1v1': { attempts: cs.v1.attempts, wins: cs.v1.wins, saves: cs.v1.saves, losses: cs.v1.losses, win_pct: pctOrNull(cs.v1.wins, cs.v1.attempts) },
      '1v2': { attempts: cs.v2.attempts, wins: cs.v2.wins, saves: cs.v2.saves, losses: cs.v2.losses, win_pct: pctOrNull(cs.v2.wins, cs.v2.attempts) },
      '1v3_plus': { attempts: cs.v3.attempts, wins: cs.v3.wins, saves: cs.v3.saves, losses: cs.v3.losses, win_pct: pctOrNull(cs.v3.wins, cs.v3.attempts) },
    };
  };

  const multiKillAvailable = Boolean(kills.length && validMultiKillRoundsCount > 0);
  const timingAvailable = Boolean(kills.length && tickRate > 0 && validTimingRoundsCount > 0);
  const postPlantAvailable = Boolean(hasBombDataset && teamMappingComplete && validPostPlantRoundsCount > 0);
  const formatMultiKillSummary = (mk, isAvailable) => {
    if (!isAvailable) {
      return { '2k': null, '3k': null, '4k': null, '5k': null, total_multi_kill_rounds: null };
    }
    const b = mk || emptyMultiKillStats();
    return { '2k': b.k2, '3k': b.k3, '4k': b.k4, '5k': b.k5, total_multi_kill_rounds: b.total };
  };

  const playerTicksDataset = Array.isArray(parsed.datasets?.player_ticks) ? parsed.datasets.player_ticks : [];
  const tickLookupV4 = buildPlayerTickLookup(playerTicksDataset);
  const tickIndexV4 = buildPlayerTickRoundIndex(playerTicksDataset);
  const liveBallisticShotsV4 = Array.isArray(parsed.datasets?.ballistic_shots)
    ? parsed.datasets.ballistic_shots
    : filterLiveBallisticShots(shots, rounds);
  const hasTickVelocityDataset = playerTicksDataset.some((t) => finiteOrNull(t?.velocity_x) != null && finiteOrNull(t?.velocity_y) != null);
  const hasHitgroupDataset = damages.some((d) => d?.hitgroup != null && String(d.hitgroup).trim() !== '');

  const statBySid = new Map(statsRows.map((s) => [String(s.steamid), s]));
  const mvpsBySteamId = {};
  const scoreboardBySteamId = {};
  const namesSeenBySteamId = {};
  const playersOut = Array.from(playerInfo.entries())
    .map(([sid, p]) => {
      const pid = p.player_id;
      const s = statBySid.get(sid) || {};
      const rawRoundsVal = s.rounds_played != null ? Math.max(0, Math.round(num(s.rounds_played))) : null;
      const effectiveScoreRounds = reconciledScoreRounds != null
        ? reconciledScoreRounds
        : (authoritativeScoreRounds > 0 && rawRoundsVal != null && rawRoundsVal > authoritativeScoreRounds
          ? authoritativeScoreRounds
          : null);
      const roundsPlayedVal = (
        effectiveScoreRounds != null &&
        rawRoundsVal != null &&
        (rawRoundsVal >= nonKnifeRoundsCount || rawRoundsVal > effectiveScoreRounds)
      ) ? effectiveScoreRounds : rawRoundsVal;
      const dmgV = s.dmg != null ? Math.max(0, Math.round(num(s.dmg))) : null;
      const dmgVal = roundsPlayedVal === 0 ? 0 : dmgV;
      const adrVal = roundsPlayedVal === 0
        ? null
        : (dmgVal != null && roundsPlayedVal > 0 && ((effectiveScoreRounds != null && roundsPlayedVal === effectiveScoreRounds) || s.adr == null))
          ? Math.round((dmgVal / roundsPlayedVal) * 10) / 10
          : (s.adr != null ? Math.max(0, Math.round(num(s.adr) * 10) / 10) : null);
      if (roundsPlayedVal != null && s.rounds_played !== roundsPlayedVal) {
        s.rounds_played = roundsPlayedVal;
      }
      if (roundsPlayedVal === 0 || (adrVal != null && s.adr !== adrVal)) {
        s.adr = adrVal;
      }
      const killsCount = s.kills != null ? Math.max(0, Math.round(num(s.kills))) : null;
      const hsCount = s.headshots != null ? Math.max(0, Math.round(num(s.headshots))) : null;
      const udVal = s.utility_damage != null ? Math.max(0, Math.round(num(s.utility_damage) * 10) / 10) : (damages.length ? Math.round((utilDamageByP.get(pid) || 0) * 10) / 10 : null);
      const efVal = s.enemies_flashed != null ? Math.max(0, Math.round(num(s.enemies_flashed))) : (blinds.length ? (enemyBlindsByP.get(pid) || 0) : null);
      const mvpsVal = s.mvps != null ? Math.max(0, Math.round(num(s.mvps))) : (parsed.mvpCounts?.get(sid) ?? 0);
      mvpsBySteamId[sid] = mvpsVal;
      namesSeenBySteamId[sid] = p.namesSeen;
      scoreboardBySteamId[sid] = {
        steamid: sid,
        name: p.name,
        team_id: playerTeam.get(sid) || null,
        kills: killsCount,
        deaths: s.deaths != null ? Math.max(0, Math.round(num(s.deaths))) : null,
        assists: s.assists != null ? Math.max(0, Math.round(num(s.assists))) : null,
        headshot_kills: hsCount,
        hs_percent: killsCount > 0 ? (s.hs_percent != null ? num(s.hs_percent) : (hsCount != null ? Math.round((hsCount / killsCount) * 100) : null)) : null,
        damage_dealt: dmgVal,
        adr: adrVal,
        utility_damage: udVal,
        enemy_blinds: efVal,
        mvps: mvpsVal,
      };
      const utilLimitations = [];
      if (!hasGrenadeDataset && !hasSmokeDetonationsOnly) utilLimitations.push('Grenade trajectories were not decoded.');
      else if (hasSmokeDetonationsOnly) utilLimitations.push('Grenade trajectories absent; only smoke detonations were decoded.');
      if (!blindsDatasetAvailable) utilLimitations.push('Player blind events were not decoded.');
      if (!damagesDatasetAvailable) utilLimitations.push('Damage events were not decoded.');

      const hasAnyUtilityMetric = throwsDatasetAvailable || blindsDatasetAvailable || damagesDatasetAvailable;
      const utilSummaryStatus = !hasAnyUtilityMetric
        ? 'unavailable'
        : (hasGrenadeDataset && blindsDatasetAvailable && damagesDatasetAvailable ? 'available' : 'limited');

      const pThrows = throwsByP.get(pid) || emptyThrowCounts();
      const pFailedThrows = failedThrowsByP.get(pid) || emptyThrowCounts();
      const hasFailedEval = hasGrenadeDataset && (blindsDatasetAvailable || damagesDatasetAvailable || firesDatasetAvailable);
      const playerThrowsSummary = hasGrenadeDataset
        ? { ...pThrows }
        : hasSmokeDetonationsOnly
          ? { total: null, flashbang: null, smokegrenade: pThrows.smokegrenade, hegrenade: null, molotov_inc: null, decoy: null }
          : { total: null, flashbang: null, smokegrenade: null, hegrenade: null, molotov_inc: null, decoy: null };

      const round1 = (v) => Math.round(v * 10) / 10;
      const round2 = (v) => Math.round(v * 100) / 100;

      const totalNonKnifeDeaths = kills.length
        ? (nonKnifeDeathsByP.get(pid) || 0)
        : (s.deaths != null ? Math.max(0, Math.round(num(s.deaths))) : 0);
      const deathsChecked = deathsCheckedByP.get(pid) || 0;
      const unusedBucket = unusedUtilByTypeByP.get(pid) || emptyThrowCounts();
      const unusedVal = unusedUtilValueByP.get(pid) || 0;
      let unusedUtilityOnDeath;
      if (deathsChecked > 0) {
        const completeUnused = totalNonKnifeDeaths > 0 && deathsChecked >= totalNonKnifeDeaths;
        unusedUtilityOnDeath = {
          status: completeUnused ? 'available' : 'limited',
          deaths_checked: deathsChecked,
          total_unused_count: unusedBucket.total,
          total_unused_value: unusedVal,
          avg_unused_per_death: round2(unusedBucket.total / deathsChecked),
          by_type: { ...unusedBucket },
          limitation: completeUnused
            ? null
            : `Death-time inventory snapshots covered ${deathsChecked} of ${totalNonKnifeDeaths} deaths.`,
        };
      } else if (hasDeathInventoryDataset && totalNonKnifeDeaths === 0) {
        unusedUtilityOnDeath = {
          status: 'limited',
          deaths_checked: 0,
          total_unused_count: 0,
          total_unused_value: 0,
          avg_unused_per_death: null,
          by_type: emptyThrowCounts(),
          limitation: 'Player recorded 0 deaths in non-knife rounds.',
        };
      } else {
        unusedUtilityOnDeath = {
          status: 'unavailable',
          deaths_checked: null,
          total_unused_count: null,
          total_unused_value: null,
          avg_unused_per_death: null,
          by_type: { total: null, flashbang: null, smokegrenade: null, hegrenade: null, molotov_inc: null, decoy: null },
          limitation: 'Death-time inventory snapshots are unavailable.',
        };
      }

      return {
        player_id: pid,
        display_name: p.name,
        team_id: playerTeam.get(sid) || null,
        stats: {
          rounds_played: roundsPlayedVal,
          kills: killsCount,
          deaths: s.deaths != null ? Math.max(0, Math.round(num(s.deaths))) : null,
          assists: s.assists != null ? Math.max(0, Math.round(num(s.assists))) : null,
          headshot_kills: hsCount,
          damage_dealt: dmgVal != null ? dmgVal : null,
          adr: adrVal != null ? adrVal : null,
          kast_pct: s.kast != null ? Math.max(0, Math.min(100, num(s.kast))) : null,
          opening_kills: s.opening_kills != null ? Math.max(0, Math.round(num(s.opening_kills))) : null,
          opening_deaths: kills.length ? (openingDeathsByP.get(pid) || 0) : null,
          trade_kills: s.trade_kills != null ? Math.max(0, Math.round(num(s.trade_kills))) : null,
          untraded_deaths: kills.length ? (untradedDeathsByP.get(pid) || 0) : null,
          utility_damage: udVal,
          enemy_blinds: efVal,
          team_blinds: blindsDatasetAvailable ? (teamBlindsByP.get(pid) || 0) : null,
          self_blinds: blindsDatasetAvailable ? (selfBlindsByP.get(pid) || 0) : null,
        },
        utility_summary: {
          status: utilSummaryStatus,
          throws: playerThrowsSummary,
          ...(hasFailedEval ? {
            failed_throws: {
              ...pFailedThrows,
              ...(!blindsDatasetAvailable ? { flashbang: null } : {}),
            },
          } : {}),
          flash_assists: kills.length ? (flashAssistsByP.get(pid) || 0) : null,
          effective_blinds: blindsDatasetAvailable ? (effectiveBlindsByP.get(pid) || 0) : null,
          enemy_blinds: blindsDatasetAvailable ? (enemyBlindsByP.get(pid) || 0) : null,
          team_blinds: blindsDatasetAvailable ? (teamBlindsByP.get(pid) || 0) : null,
          self_blinds: blindsDatasetAvailable ? (selfBlindsByP.get(pid) || 0) : null,
          enemy_blind_duration_seconds: blindsDatasetAvailable ? round2(enemyBlindDurByP.get(pid) || 0) : null,
          team_blind_duration_seconds: blindsDatasetAvailable ? round2(teamBlindDurByP.get(pid) || 0) : null,
          ...(blindsDatasetAvailable
            ? {
              flash_metrics: buildFlashMetricsObject({
                includeOverviewMeta: true,
                blindsAvailable: true,
                throwsAvailable: hasGrenadeDataset,
                flashThrowsCount: hasGrenadeDataset ? (pThrows.flashbang || 0) : 0,
                enemyBlindDur: enemyBlindDurByP.get(pid) || 0,
                enemyBlindCount: enemyBlindsByP.get(pid) || 0,
                effectiveFlashCount: hasGrenadeDataset ? (effectiveFlashThrowsByP.get(pid) || 0) : null,
                teamBlindDur: teamBlindDurByP.get(pid) || 0,
                teamBlindCount: teamBlindsByP.get(pid) || 0,
                selfBlindDur: selfBlindDurByP.get(pid) || 0,
                selfBlindCount: selfBlindsByP.get(pid) || 0,
                bestFlash: bestFlashByP.get(pid) || null,
              }),
            }
            : { flash_metrics: null }),
          he_damage: damagesDatasetAvailable ? round1(heDamageByP.get(pid) || 0) : null,
          molotov_damage: damagesDatasetAvailable ? round1(molotovDamageByP.get(pid) || 0) : null,
          total_utility_damage: damagesDatasetAvailable ? round1(utilDamageByP.get(pid) || 0) : null,
          team_utility_damage: damagesDatasetAvailable ? round1(teamUtilDamageByP.get(pid) || 0) : null,
          unused_utility_on_death: unusedUtilityOnDeath,
          ...(finalizeModelCSummary(modelCAccByP.get(pid)) ? { model_c_summary: finalizeModelCSummary(modelCAccByP.get(pid)) } : {}),
          deduplication_method: deduplicationMethod,
          limitation: utilLimitations.length ? utilLimitations.join(' ') : null,
        },
        tactical_metrics: {
          status: tacticalStatus,
          clutches: formatClutchSummary(clutchesByP.get(pid), tacticalAvailable),
          multi_kill_rounds: formatMultiKillSummary(multiKillsByP.get(pid), multiKillAvailable),
          early_deaths_under_20s: timingAvailable ? (earlyDeathsByP.get(pid) || 0) : null,
          early_death_pct: timingAvailable ? pctOrNull(earlyDeathsByP.get(pid) || 0, validTimingDeathsByP.get(pid) || 0) : null,
          post_plant_kills: postPlantAvailable && kills.length ? (postPlantKillsByP.get(pid) || 0) : null,
          post_plant_deaths: postPlantAvailable && kills.length ? (postPlantDeathsByP.get(pid) || 0) : null,
          ...(() => {
            const hk = formatTopHotspots(killCalloutsByP, mappedKillsTotalByP, pid, 3, killCalloutRadarByP);
            const hd = formatTopHotspots(deathCalloutsByP, mappedDeathsTotalByP, pid, 3, deathCalloutRadarByP);
            const rKills = formatRadarHotspots(radarKillsByP.get(pid), 128);
            const rDeaths = formatRadarHotspots(radarDeathsByP.get(pid), 128);
            const rPlants = formatRadarHotspots(radarPlantsByP.get(pid), 64);
            const rUtil = formatRadarHotspots(radarUtilByP.get(pid), 128);
            const hasPlayerRadar = rKills.length || rDeaths.length || rPlants.length || rUtil.length;
            return {
              ...(hk.length ? { hotspot_kill_callouts: hk } : {}),
              ...(hd.length ? { hotspot_death_callouts: hd } : {}),
              ...(hasPlayerRadar
                ? {
                  radar_hotspots: {
                    ...(rKills.length ? { kills: rKills } : {}),
                    ...(rDeaths.length ? { deaths: rDeaths } : {}),
                    ...(rPlants.length ? { bomb_plants: rPlants } : {}),
                    ...(rUtil.length ? { utility: rUtil } : {}),
                  },
                }
                : {}),
            };
          })(),
          ...(() => {
            const pHitgroup = hasHitgroupDataset
              ? computePlayerHitgroupBreakdown({
                steamid: sid,
                damages,
                rounds,
                damagesAvailable: damagesDatasetAvailable,
                playerSideByRound: parsed.roundTickSideLookup,
              })
              : null;
            const playerHsPct = killsCount > 0 && hsCount != null
              ? roundDec((hsCount / killsCount) * 100, 1)
              : null;
            const pAimMechanics = hasTickVelocityDataset
              ? computePlayerAimMechanics({
                steamid: sid,
                shots,
                ballisticShots: liveBallisticShotsV4,
                damages,
                kills,
                rounds,
                playerTicks: playerTicksDataset,
                smokes,
                blinds,
                tickLookup: tickLookupV4,
                tickIndex: tickIndexV4,
                tickRate,
                damagesAvailable: damagesDatasetAvailable,
                headshotPct: playerHsPct,
                playerSideByRound: parsed.roundTickSideLookup,
                hitgroupBreakdown: pHitgroup,
              })
              : null;
            return {
              ...(pHitgroup ? { hitgroup_breakdown: pHitgroup } : {}),
              ...(pAimMechanics ? { aim_mechanics: pAimMechanics } : {}),
            };
          })(),
          limitation: tacticalLimitation,
        },
        side_splits: (() => {
          const pSides = playerSideAcc.get(pid) || { CT: emptyPlayerSideAcc(), T: emptyPlayerSideAcc() };
          const ct = pSides.CT;
          const tr = pSides.T;
          const totR = ct.rounds_played + tr.rounds_played;
          const sumKills = ct.kills + tr.kills;
          const sumDeaths = ct.deaths + tr.deaths;
          const sumDmg = round1(ct.damage_dealt + tr.damage_dealt);
          const statRounds = s.rounds_played != null ? Math.max(0, Math.round(num(s.rounds_played))) : null;
          const statDmg = s.dmg != null ? Math.max(0, num(s.dmg)) : null;
          const statDeaths = s.deaths != null ? Math.max(0, Math.round(num(s.deaths))) : null;
          const mismatchReasons = [];
          if (statRounds != null && statRounds !== totR) mismatchReasons.push(`rounds (${totR} vs ${statRounds})`);
          if (kills.length && killsCount != null && sumKills !== killsCount) mismatchReasons.push(`kills (${sumKills} vs ${killsCount})`);
          if (kills.length && statDeaths != null && sumDeaths !== statDeaths) mismatchReasons.push(`deaths (${sumDeaths} vs ${statDeaths})`);
          if (damagesDatasetAvailable && statDmg != null && Math.abs(sumDmg - statDmg) > 1) mismatchReasons.push(`damage (${sumDmg} vs ${statDmg})`);
          const missingStreams = !kills.length || !damagesDatasetAvailable || !teamMappingComplete;
          const reconNote = mismatchReasons.length
            ? `Event-reconstructed side splits differ from summary stats on: ${mismatchReasons.join(', ')}.`
            : null;

          const buildSide = (acc) => {
            if (!acc || acc.rounds_played === 0) {
              return {
                rounds_played: 0,
                rounds_won: 0,
                kills: null,
                deaths: null,
                assists: null,
                headshot_kills: null,
                damage_dealt: null,
                adr: null,
                kd_ratio: null,
                kast_pct: null,
                opening_kills: null,
                opening_deaths: null,
                trade_kills: null,
                untraded_deaths: null,
                utility_damage: null,
                clutches_won: null,
                status: 'unavailable',
                limitation: 'Player recorded 0 non-knife rounds on this side.',
              };
            }
            const sideStatus = (missingStreams || mismatchReasons.length) ? 'limited' : 'available';
            const sideLim = [
              !kills.length ? 'Kill events were not decoded.' : null,
              !damagesDatasetAvailable ? 'Damage events were not decoded.' : null,
              !teamMappingComplete ? 'Per-round team side mapping is incomplete.' : null,
              reconNote,
            ].filter(Boolean).join(' ') || null;
            return {
              rounds_played: acc.rounds_played,
              rounds_won: acc.rounds_won,
              kills: kills.length ? acc.kills : null,
              deaths: kills.length ? acc.deaths : null,
              assists: kills.length ? acc.assists : null,
              headshot_kills: kills.length ? acc.headshot_kills : null,
              damage_dealt: damagesDatasetAvailable ? round1(acc.damage_dealt) : null,
              adr: damagesDatasetAvailable ? round1(acc.damage_dealt / acc.rounds_played) : null,
              kd_ratio: kills.length && acc.deaths > 0 ? round2(acc.kills / acc.deaths) : null,
              kast_pct: kills.length ? round1((acc.kast_rounds / acc.rounds_played) * 100) : null,
              opening_kills: kills.length ? acc.opening_kills : null,
              opening_deaths: kills.length ? acc.opening_deaths : null,
              trade_kills: kills.length ? acc.trade_kills : null,
              untraded_deaths: kills.length ? acc.untraded_deaths : null,
              utility_damage: damagesDatasetAvailable ? round1(acc.utility_damage) : null,
              clutches_won: tacticalAvailable ? acc.clutches_won : null,
              status: sideStatus,
              limitation: sideLim,
            };
          };
          return { CT: buildSide(ct), T: buildSide(tr) };
        })(),
        weapon_stats: (() => {
          if (!kills.length) {
            return {
              status: 'unavailable',
              total_weapon_kills: null,
              shots_available: shotsDatasetAvailable,
              weapons: [],
              limitation: 'Kill events were not decoded.',
            };
          }
          const pMap = weaponStatsByP.get(pid);
          if (pMap) {
            // Reconcile leftover CS2 player_hurt base-class damage/hits (e.g. non-lethal hits) into silenced variant
            for (const [baseId, silId] of Object.entries(SILENCED_BASE_TO_VAR)) {
              const baseAcc = pMap.get(baseId);
              const silAcc = pMap.get(silId);
              if (
                baseAcc &&
                silAcc &&
                silAcc.kills > 0 &&
                baseAcc.kills === 0 &&
                baseAcc.shots === 0 &&
                (baseAcc.damage_dealt > 0 || baseAcc.hits > 0)
              ) {
                silAcc.damage_dealt += baseAcc.damage_dealt;
                silAcc.hits += baseAcc.hits;
                pMap.delete(baseId);
              }
            }
          }
          const list = pMap
            ? Array.from(pMap.values())
              .filter((w) => w.kills > 0 || w.damage_dealt > 0 || w.shots > 0)
              .sort((a, b) => (b.kills - a.kills) || (b.damage_dealt - a.damage_dealt) || (b.shots - a.shots) || a.weapon_id.localeCompare(b.weapon_id))
            : [];
          const totalWeaponKills = list.reduce((acc, w) => acc + w.kills, 0);
          const weaponsFormatted = list.map((w) => {
            const isUtilOrMelee = w.category === 'utility' || w.category === 'melee';
            const hsPct = w.kills > 0 ? round1((w.headshot_kills / w.kills) * 100) : null;
            const dmgOut = damagesDatasetAvailable ? round1(w.damage_dealt) : null;
            const hitsOut = damagesDatasetAvailable && !isUtilOrMelee ? w.hits : null;
            const shotsOut = shotsDatasetAvailable && !isUtilOrMelee ? w.shots : null;
            const accProxy = (shotsDatasetAvailable && damagesDatasetAvailable && !isUtilOrMelee && w.shots > 0)
              ? Math.min(100, round1((w.hits / w.shots) * 100))
              : null;
            return {
              weapon_id: w.weapon_id,
              display_name: w.display_name,
              category: w.category,
              kills: w.kills,
              headshot_kills: w.headshot_kills,
              headshot_pct: hsPct,
              damage_dealt: dmgOut,
              hits: hitsOut,
              shots: shotsOut,
              accuracy_proxy_pct: accProxy,
            };
          });
          const limitations = [];
          let status = 'available';
          if (killsCount != null && totalWeaponKills !== killsCount) {
            status = 'limited';
            limitations.push(`Event-reconstructed weapon kills (${totalWeaponKills}) differ from summary stats kills (${killsCount}).`);
          }
          if (!damagesDatasetAvailable) {
            status = 'limited';
            limitations.push('Damage events were not decoded; damage_dealt, hits, and accuracy_proxy_pct are unavailable.');
          }
          if (!shotsDatasetAvailable) {
            limitations.push('Shot events were not decoded; shots and accuracy_proxy_pct are unavailable.');
          }
          return {
            status,
            total_weapon_kills: totalWeaponKills,
            shots_available: shotsDatasetAvailable,
            weapons: weaponsFormatted,
            limitation: limitations.length ? limitations.join(' ') : null,
          };
        })(),
        match_rating: (() => {
          const rPlayedVal = s.rounds_played != null ? Math.max(0, Math.round(num(s.rounds_played))) : null;
          const deathsVal = s.deaths != null ? Math.max(0, Math.round(num(s.deaths))) : null;
          const assistsVal = s.assists != null ? Math.max(0, Math.round(num(s.assists))) : null;
          const dmgVal = s.dmg != null ? Math.max(0, num(s.dmg)) : null;
          const adrVal = s.adr != null ? Math.max(0, num(s.adr)) : null;
          const kastVal = s.kast != null ? Math.max(0, Math.min(100, num(s.kast))) : null;
          const okVal = s.opening_kills != null ? Math.max(0, Math.round(num(s.opening_kills))) : null;
          const odVal = kills.length ? (openingDeathsByP.get(pid) || 0) : null;
          const trVal = s.trade_kills != null ? Math.max(0, Math.round(num(s.trade_kills))) : null;
          const faVal = s.flash_assists != null ? Math.max(0, Math.round(num(s.flash_assists))) : (kills.length ? (flashAssistsByP.get(pid) || 0) : null);
          const pClutch = clutchesByP.get(pid);
          const pMk = multiKillsByP.get(pid);
          const pSides = playerSideAcc.get(pid) || { CT: emptyPlayerSideAcc(), T: emptyPlayerSideAcc() };

          const totalOwnEqCount = (pSides.CT?.own_econ_count || 0) + (pSides.T?.own_econ_count || 0);
          const totalOppEqCount = (pSides.CT?.opp_econ_count || 0) + (pSides.T?.opp_econ_count || 0);
          const ownAvgEq = totalOwnEqCount > 0 ? ((pSides.CT.own_econ_sum + pSides.T.own_econ_sum) / totalOwnEqCount) : null;
          const oppAvgEq = totalOppEqCount > 0 ? ((pSides.CT.opp_econ_sum + pSides.T.opp_econ_sum) / totalOppEqCount) : null;

          const swTot = swingRoundsByP.get(pid) > 0 ? (swingTotalByP.get(pid) ?? 0) : null;
          const swRnd = swingRoundsByP.get(pid) || 0;
          const supportAvail = Boolean(faVal != null || udVal != null || trVal != null);

          const buildSideRatingInput = (acc, sideCode) => {
            if (!acc || acc.rounds_played <= 0) return null;
            return {
              roundsPlayed: acc.rounds_played,
              kills: kills.length ? acc.kills : null,
              deaths: kills.length ? acc.deaths : null,
              assists: kills.length ? acc.assists : null,
              damageDealt: damagesDatasetAvailable ? acc.damage_dealt : null,
              adr: damagesDatasetAvailable ? (acc.damage_dealt / acc.rounds_played) : null,
              kastPct: kills.length ? ((acc.kast_rounds / acc.rounds_played) * 100) : null,
              openingKills: kills.length ? acc.opening_kills : null,
              openingDeaths: kills.length ? acc.opening_deaths : null,
              tradeKills: kills.length ? acc.trade_kills : null,
              utilityDamage: damagesDatasetAvailable ? acc.utility_damage : null,
              flashAssists: kills.length ? acc.flash_assists : null,
              multiKills: kills.length && drSafeMultiKillsAvailable()
                ? { k2: acc.multi_kill_2k, k3: acc.multi_kill_3k, k4: acc.multi_kill_4k, k5: acc.multi_kill_5k }
                : null,
              clutchesWon: tacticalAvailable ? acc.clutches_won : null,
              swingTotal: acc.swing_rounds > 0 ? acc.swing_total : null,
              swingRounds: acc.swing_rounds,
              ownAvgEquip: acc.own_econ_count > 0 ? (acc.own_econ_sum / acc.own_econ_count) : null,
              oppAvgEquip: acc.opp_econ_count > 0 ? (acc.opp_econ_sum / acc.opp_econ_count) : null,
              side: sideCode,
              supportAvailable: Boolean(kills.length || damagesDatasetAvailable),
            };
          };
          function drSafeMultiKillsAvailable() {
            return Boolean(multiKillAvailable);
          }

          return computeMatchMindRating({
            overall: {
              roundsPlayed: rPlayedVal,
              kills: killsCount,
              deaths: deathsVal,
              assists: assistsVal,
              adr: adrVal,
              damageDealt: dmgVal,
              kastPct: kastVal,
              openingKills: okVal,
              openingDeaths: odVal,
              tradeKills: trVal,
              utilityDamage: udVal,
              flashAssists: faVal,
              multiKills: multiKillAvailable ? (pMk || emptyMultiKillStats()) : null,
              clutchesWon: tacticalAvailable ? (pClutch?.wins || 0) : null,
              swingTotal: swTot,
              swingRounds: swRnd,
              ownAvgEquip: ownAvgEq,
              oppAvgEquip: oppAvgEq,
              side: null,
              supportAvailable: supportAvail,
            },
            ct: buildSideRatingInput(pSides.CT, 'CT'),
            t: buildSideRatingInput(pSides.T, 'T'),
            hasDeepStreams: Boolean(kills.length && damagesDatasetAvailable),
            hasSwing: Boolean(swingRoundsComputedCount > 0 && swRnd > 0),
          });
        })(),
      };
    })
    .sort((a, b) => a.player_id.localeCompare(b.player_id));

  for (const team of teamsOut) {
    const tPlayers = playersOut.filter((p) => p.team_id === team.team_id);
    const tSides = teamSideAcc.get(team.team_id) || { CT: emptyTeamSideAcc(), T: emptyTeamSideAcc() };
    const buildTeamSide = (sideKey) => {
      const tsa = tSides[sideKey];
      if (!tsa || tsa.rounds_played === 0) {
        return {
          rounds_played: 0,
          rounds_won: 0,
          win_pct: null,
          opening_rounds_won: null,
          post_plant_rounds_won: null,
          retakes_won: null,
          kills: null,
          deaths: null,
          utility_damage: null,
          status: 'unavailable',
        };
      }
      const sideStatus = (kills.length && damagesDatasetAvailable && teamMappingComplete) ? 'available' : 'limited';
      return {
        rounds_played: tsa.rounds_played,
        rounds_won: tsa.rounds_won,
        win_pct: pctOrNull(tsa.rounds_won, tsa.rounds_played),
        opening_rounds_won: teamMappingComplete && kills.length ? tsa.opening_rounds_won : null,
        post_plant_rounds_won: teamMappingComplete && hasBombDataset ? (sideKey === 'T' ? tsa.post_plant_rounds_won : 0) : null,
        retakes_won: teamMappingComplete && hasBombDataset ? (sideKey === 'CT' ? tsa.retakes_won : 0) : null,
        kills: kills.length ? tPlayers.reduce((acc, p) => acc + (p.side_splits?.[sideKey]?.kills ?? 0), 0) : null,
        deaths: kills.length ? tPlayers.reduce((acc, p) => acc + (p.side_splits?.[sideKey]?.deaths ?? 0), 0) : null,
        utility_damage: damagesDatasetAvailable
          ? Math.round(tPlayers.reduce((acc, p) => acc + (p.side_splits?.[sideKey]?.utility_damage ?? 0), 0) * 10) / 10
          : null,
        status: sideStatus,
      };
    };
    team.side_splits = { CT: buildTeamSide('CT'), T: buildTeamSide('T') };
  }

  const sumNullableInt = (arr, getter) => {
    let any = false;
    let total = 0;
    for (const item of arr) {
      const v = getter(item);
      if (v != null && Number.isFinite(Number(v))) {
        any = true;
        total += Math.round(Number(v));
      }
    }
    return any ? total : null;
  };
  const sumNullableFloat = (arr, getter) => {
    let any = false;
    let total = 0;
    for (const item of arr) {
      const v = getter(item);
      if (v != null && Number.isFinite(Number(v))) {
        any = true;
        total += Number(v);
      }
    }
    return any ? Math.round(total * 10) / 10 : null;
  };
  const aggThrowCounts = (list, field = 'throws') => ({
    total: sumNullableInt(list, (p) => p.utility_summary?.[field]?.total),
    flashbang: sumNullableInt(list, (p) => p.utility_summary?.[field]?.flashbang),
    smokegrenade: sumNullableInt(list, (p) => p.utility_summary?.[field]?.smokegrenade),
    hegrenade: sumNullableInt(list, (p) => p.utility_summary?.[field]?.hegrenade),
    molotov_inc: sumNullableInt(list, (p) => p.utility_summary?.[field]?.molotov_inc),
    decoy: sumNullableInt(list, (p) => p.utility_summary?.[field]?.decoy),
  });

  const matchUtilLimitations = [];
  if (!hasGrenadeDataset && !hasSmokeDetonationsOnly) matchUtilLimitations.push('Grenade trajectories were not decoded.');
  else if (hasSmokeDetonationsOnly) matchUtilLimitations.push('Grenade trajectories absent; only smoke detonations were decoded.');
  if (!blindsDatasetAvailable) matchUtilLimitations.push('Player blind events were not decoded.');
  if (!damagesDatasetAvailable) matchUtilLimitations.push('Damage events were not decoded.');
  const matchUtilStatus = !(throwsDatasetAvailable || blindsDatasetAvailable || damagesDatasetAvailable)
    ? 'unavailable'
    : (hasGrenadeDataset && blindsDatasetAvailable && damagesDatasetAvailable ? 'available' : 'limited');
  const hasMatchFailedEval = hasGrenadeDataset && (blindsDatasetAvailable || damagesDatasetAvailable || firesDatasetAvailable);

  const sumRawByP = (list, map) => list.reduce((acc, p) => acc + (map.get(p.player_id) || 0), 0);
  const matchTotalThrows = aggThrowCounts(playersOut, 'throws');
  const matchFlashMetrics = blindsDatasetAvailable
    ? buildFlashMetricsObject({
      includeOverviewMeta: true,
      blindsAvailable: true,
      throwsAvailable: hasGrenadeDataset,
      flashThrowsCount: hasGrenadeDataset ? (matchTotalThrows.flashbang || 0) : 0,
      enemyBlindDur: sumRawByP(playersOut, enemyBlindDurByP),
      enemyBlindCount: sumRawByP(playersOut, enemyBlindsByP),
      effectiveFlashCount: hasGrenadeDataset ? sumRawByP(playersOut, effectiveFlashThrowsByP) : null,
      teamBlindDur: sumRawByP(playersOut, teamBlindDurByP),
      teamBlindCount: sumRawByP(playersOut, teamBlindsByP),
      selfBlindDur: sumRawByP(playersOut, selfBlindDurByP),
      selfBlindCount: sumRawByP(playersOut, selfBlindsByP),
      bestFlash: bestFlashMatch,
    })
    : null;

  const unavailableUnusedUtilitySummary = () => ({
    status: 'unavailable',
    deaths_checked: null,
    total_unused_count: null,
    total_unused_value: null,
    avg_unused_per_death: null,
    by_type: { total: null, flashbang: null, smokegrenade: null, hegrenade: null, molotov_inc: null, decoy: null },
    limitation: 'Death-time inventory snapshots are unavailable.',
  });
  const aggregateUnusedUtilityGroup = (list) => {
    if (!hasDeathInventoryDataset) return unavailableUnusedUtilitySummary();
    const deathsChecked = sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.deaths_checked);
    const groupNonKnifeDeaths = list.reduce((acc, p) => acc + (nonKnifeDeathsByP.get(p.player_id) || 0), 0);
    if (deathsChecked != null && deathsChecked > 0) {
      const totalCount = sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.total_unused_count) ?? 0;
      const totalValue = sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.total_unused_value) ?? 0;
      const byType = {
        total: totalCount,
        flashbang: sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.by_type?.flashbang) ?? 0,
        smokegrenade: sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.by_type?.smokegrenade) ?? 0,
        hegrenade: sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.by_type?.hegrenade) ?? 0,
        molotov_inc: sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.by_type?.molotov_inc) ?? 0,
        decoy: sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.by_type?.decoy) ?? 0,
      };
      const completeUnused = groupNonKnifeDeaths > 0 && deathsChecked >= groupNonKnifeDeaths;
      return {
        status: completeUnused ? 'available' : 'limited',
        deaths_checked: deathsChecked,
        total_unused_count: totalCount,
        total_unused_value: totalValue,
        avg_unused_per_death: Math.round((totalCount / deathsChecked) * 100) / 100,
        by_type: byType,
        limitation: completeUnused
          ? null
          : `Death-time inventory snapshots covered ${deathsChecked} of ${groupNonKnifeDeaths} deaths.`,
      };
    }
    const anyGroupCount = sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.total_unused_count);
    if (deathsChecked != null && anyGroupCount != null) {
      return {
        status: 'limited',
        deaths_checked: deathsChecked,
        total_unused_count: anyGroupCount,
        total_unused_value: sumNullableInt(list, (p) => p.utility_summary?.unused_utility_on_death?.total_unused_value) ?? 0,
        avg_unused_per_death: null,
        by_type: emptyThrowCounts(),
        limitation: groupNonKnifeDeaths === 0
          ? 'No deaths recorded in non-knife rounds.'
          : `Death-time inventory snapshots covered ${deathsChecked} of ${groupNonKnifeDeaths} deaths.`,
      };
    }
    return unavailableUnusedUtilitySummary();
  };
  const matchUnusedUtilityOnDeath = aggregateUnusedUtilityGroup(playersOut);

  const summaryUtility = {
    status: matchUtilStatus,
    total_throws: matchTotalThrows,
    ...(hasMatchFailedEval ? { failed_throws: aggThrowCounts(playersOut, 'failed_throws') } : {}),
    by_team: teamIds.map((tid) => {
      const tp = playersOut.filter((p) => p.team_id === tid);
      const tThrows = aggThrowCounts(tp, 'throws');
      const teamUnusedSummary = aggregateUnusedUtilityGroup(tp);
      const teamFlashMetrics = blindsDatasetAvailable
        ? buildFlashMetricsObject({
          includeOverviewMeta: true,
          blindsAvailable: true,
          throwsAvailable: hasGrenadeDataset,
          flashThrowsCount: hasGrenadeDataset ? (tThrows.flashbang || 0) : 0,
          enemyBlindDur: sumRawByP(tp, enemyBlindDurByP),
          enemyBlindCount: sumRawByP(tp, enemyBlindsByP),
          effectiveFlashCount: hasGrenadeDataset ? sumRawByP(tp, effectiveFlashThrowsByP) : null,
          teamBlindDur: sumRawByP(tp, teamBlindDurByP),
          teamBlindCount: sumRawByP(tp, teamBlindsByP),
          selfBlindDur: sumRawByP(tp, selfBlindDurByP),
          selfBlindCount: sumRawByP(tp, selfBlindsByP),
          bestFlash: bestFlashByTeam.get(tid) || null,
        })
        : null;
      return {
        team_id: tid,
        throws: tThrows,
        ...(hasMatchFailedEval ? { failed_throws: aggThrowCounts(tp, 'failed_throws') } : {}),
        flash_assists: sumNullableInt(tp, (p) => p.utility_summary?.flash_assists),
        effective_blinds: sumNullableInt(tp, (p) => p.utility_summary?.effective_blinds),
        enemy_blinds: sumNullableInt(tp, (p) => p.utility_summary?.enemy_blinds),
        team_blinds: sumNullableInt(tp, (p) => p.utility_summary?.team_blinds),
        flash_metrics: teamFlashMetrics,
        he_damage: sumNullableFloat(tp, (p) => p.utility_summary?.he_damage),
        molotov_damage: sumNullableFloat(tp, (p) => p.utility_summary?.molotov_damage),
        total_utility_damage: sumNullableFloat(tp, (p) => p.utility_summary?.total_utility_damage),
        total_unused_on_death: teamUnusedSummary.total_unused_count,
        ...(hasDeathInventoryDataset ? {
          total_unused_value_on_death: teamUnusedSummary.total_unused_value,
          unused_utility_on_death: teamUnusedSummary,
        } : {}),
        ...(finalizeModelCSummary(modelCAccByTeam.get(tid)) ? { model_c_summary: finalizeModelCSummary(modelCAccByTeam.get(tid)) } : {}),
      };
    }),
    flash_metrics: matchFlashMetrics,
    ...(hasDeathInventoryDataset ? { unused_utility_on_death: matchUnusedUtilityOnDeath } : {}),
    ...(finalizeModelCSummary(modelCAccMatch) ? { model_c_summary: finalizeModelCSummary(modelCAccMatch) } : {}),
    deduplication_method: deduplicationMethod,
    limitation: matchUtilLimitations.length ? matchUtilLimitations.join(' ') : null,
  };

  const nonKnifeOverviewRounds = overviewRounds.filter((_, idx) => deepRounds[idx]?.phase !== 'knife');
  const econCoverage = nonKnifeOverviewRounds.length && nonKnifeOverviewRounds.every((r) => r.economy_status === 'complete')
    ? 'complete'
    : (roundEconomy.length || itemEvents.length ? 'partial' : 'unavailable');
  const hasEconClassification = econCoverage !== 'unavailable' && teamMappingComplete;

  const teamEconSpecial = new Map(
    teamIds.map((tid) => [tid, { eco_wins: 0, anti_eco_losses: 0, bonus_round_attempts: 0, bonus_round_wins: 0 }])
  );
  const keyEconomyRounds = [];
  const turningPointCandidates = [];

  const liveRoundPairs = [];
  for (let i = 0; i < deepRounds.length; i++) {
    if (deepRounds[i]?.phase === 'knife') continue;
    liveRoundPairs.push({ ov: overviewRounds[i], dr: deepRounds[i], liveOrd: liveRoundPairs.length + 1 });
  }

  let runningScore0 = 0;
  let runningScore1 = 0;
  let streakTeamId = null;
  let streakLen = 0;

  for (let i = 0; i < liveRoundPairs.length; i++) {
    const { ov, dr, liveOrd } = liveRoundPairs[i];
    const wTid = ov.winner_team_id || null;
    const lTid = wTid ? (teamIds.find((t) => t !== wTid) || null) : null;
    const tagsSet = new Set(Array.isArray(ov.economy_special_tags) ? ov.economy_special_tags : []);
    const buyCats = dr.economy?.team_buy_categories || {};
    const equipVals = dr.economy?.team_start_values || {};
    const equipSnapshot = {};
    for (const tid of teamIds) {
      if (Object.prototype.hasOwnProperty.call(equipVals, tid)) equipSnapshot[tid] = equipVals[tid];
    }

    let isEcoWin = false;
    let isForceWin = false;
    let isBonusRoundWin = false;

    if (hasEconClassification && wTid && lTid) {
      const wCat = buyCats[wTid] || null;
      const lCat = buyCats[lTid] || null;

      if (wCat === 'eco' && (lCat === 'full_buy' || lCat === 'half_buy')) {
        isEcoWin = true;
        teamEconSpecial.get(wTid).eco_wins += 1;
        teamEconSpecial.get(lTid).anti_eco_losses += 1;
        tagsSet.add('eco_win');
        tagsSet.add('anti_eco_loss');
        keyEconomyRounds.push({
          round_id: ov.round_id,
          round_number: ov.round_number,
          tag: 'eco_win',
          team_id: wTid,
          winner_team_id: wTid,
          team_equipment_values: equipSnapshot,
        });
        keyEconomyRounds.push({
          round_id: ov.round_id,
          round_number: ov.round_number,
          tag: 'anti_eco_loss',
          team_id: lTid,
          winner_team_id: wTid,
          team_equipment_values: equipSnapshot,
        });
      } else if (wCat === 'force' && (lCat === 'full_buy' || lCat === 'half_buy')) {
        isForceWin = true;
        tagsSet.add('force_win');
        keyEconomyRounds.push({
          round_id: ov.round_id,
          round_number: ov.round_number,
          tag: 'force_win',
          team_id: wTid,
          winner_team_id: wTid,
          team_equipment_values: equipSnapshot,
        });
      }

      // Bonus round: 3rd round of regulation half (liveOrd 3 or 15) when same team won pistol & R2 and opponent bought up
      if ((liveOrd === 3 || liveOrd === 15) && i >= 2) {
        const prev1 = liveRoundPairs[i - 1].ov;
        const prev2 = liveRoundPairs[i - 2].ov;
        const bonusTid = prev2.winner_team_id || null;
        if (bonusTid && prev1.winner_team_id === bonusTid) {
          const oppTid = teamIds.find((t) => t !== bonusTid) || null;
          const oppCat = oppTid ? (buyCats[oppTid] || null) : null;
          if (oppTid && (oppCat === 'full_buy' || oppCat === 'half_buy')) {
            const sp = teamEconSpecial.get(bonusTid);
            sp.bonus_round_attempts += 1;
            if (wTid === bonusTid) {
              sp.bonus_round_wins += 1;
              isBonusRoundWin = true;
            }
            tagsSet.add('bonus_round');
            keyEconomyRounds.push({
              round_id: ov.round_id,
              round_number: ov.round_number,
              tag: 'bonus_round',
              team_id: bonusTid,
              winner_team_id: wTid,
              team_equipment_values: equipSnapshot,
            });
          }
        }
      }
    }

    if (tagsSet.size > 0) {
      const mergedTags = Array.from(tagsSet);
      ov.economy_special_tags = mergedTags;
      if (dr.economy) dr.economy.special_tags = mergedTags;
    }

    // Turning point deterministic scoring
    if (wTid && ov.quality_status !== 'invalid') {
      let swingScore = 0;
      const tpTags = [];
      const tpReasons = [];

      if (isEcoWin) {
        swingScore += 3.5;
        tpTags.push('eco_win');
        tpReasons.push(`Eco win vs ${buyCats[lTid] === 'full_buy' ? 'full buy' : 'half buy'}`);
      } else if (isForceWin) {
        swingScore += 2.5;
        tpTags.push('force_win');
        tpReasons.push(`Force-buy win vs ${buyCats[lTid] === 'full_buy' ? 'full buy' : 'half buy'}`);
      }

      if (ov.clutch_summary?.won === true) {
        const sit = ov.clutch_summary.situation;
        if (sit === '1v3+') {
          swingScore += 3.5;
          tpTags.push('clutch_1v3_plus');
          tpReasons.push('1v3+ clutch won');
        } else if (sit === '1v2') {
          swingScore += 2.5;
          tpTags.push('clutch_1v2');
          tpReasons.push('1v2 clutch won');
        } else if (sit === '1v1') {
          swingScore += 1.5;
          tpTags.push('clutch_1v1');
          tpReasons.push('1v1 clutch won');
        }
      }

      const adv5v4Tid = dr.tactical_summary?.man_advantage_5v4_team_id || null;
      if (adv5v4Tid && adv5v4Tid !== wTid) {
        swingScore += 2.0;
        tpTags.push('5v4_throw');
        tpReasons.push('Overcame 4v5 disadvantage');
      }

      if (isBonusRoundWin) {
        swingScore += 1.5;
        tpTags.push('bonus_round_win');
        tpReasons.push('Converted bonus round');
      }

      if (streakTeamId && streakTeamId !== wTid && streakLen >= 4) {
        swingScore += 2.0;
        tpTags.push('streak_breaker');
        tpReasons.push(`Ended ${streakLen}-round win streak`);
      }

      const roundMks = Array.isArray(dr.tactical_summary?.multi_kills) ? dr.tactical_summary.multi_kills : [];
      const winningBigMk = roundMks.find((mk) => mk.team_id === wTid && mk.kills >= 4);
      if (winningBigMk) {
        swingScore += 1.0;
        tpTags.push('multi_kill_4k_plus');
        tpReasons.push(`${winningBigMk.kills}K impact round`);
      }

      const isRegPistol = liveOrd === 1 || liveOrd === 13;
      if (isRegPistol) {
        swingScore += 1.0;
        tpTags.push('pistol_round');
        tpReasons.push(`Half ${ov.half || 1} pistol round`);
      }

      if (dr.phase === 'overtime') {
        swingScore += 1.0;
        tpTags.push('overtime');
        tpReasons.push('Overtime round');
      }

      const otBlockIdx = dr.phase === 'overtime' ? Math.floor((liveOrd - 25) / 6) : -1;
      const otWinThreshold = otBlockIdx >= 0 ? (15 + otBlockIdx * 3) : 12;
      const isMatchPointCtx = (runningScore0 >= otWinThreshold || runningScore1 >= otWinThreshold)
        || (dr.phase === 'regulation' && runningScore0 >= 10 && runningScore0 === runningScore1);
      if (isMatchPointCtx) {
        swingScore += 1.0;
        tpTags.push((runningScore0 >= otWinThreshold || runningScore1 >= otWinThreshold) ? 'match_point' : 'close_late_round');
        tpReasons.push((runningScore0 >= otWinThreshold || runningScore1 >= otWinThreshold) ? 'Match-point pressure' : 'Late tied round');
      }

      const finalScore = Math.round(swingScore * 10) / 10;
      const primaryTags = tpTags.filter((t) => !['overtime', 'match_point', 'close_late_round', 'pistol_round'].includes(t));
      ov.is_turning_point = false;
      ov.turning_point_reason = null;
      ov.turning_point_score = finalScore > 0 ? finalScore : null;

      if (finalScore >= 3.0 && primaryTags.length > 0) {
        turningPointCandidates.push({
          ov,
          round_id: ov.round_id,
          round_number: ov.round_number,
          winner_team_id: wTid,
          winner_side: ov.winner_side || null,
          reason: tpReasons.join('; ').slice(0, 240),
          tags: Array.from(new Set(tpTags)),
          swing_score: finalScore,
          key_event_ids: Array.from(new Set(ov.key_event_ids || [])),
        });
      }
    }

    if (wTid === teamIds[0]) runningScore0 += 1;
    else if (wTid === teamIds[1]) runningScore1 += 1;
    if (wTid) {
      if (streakTeamId === wTid) streakLen += 1;
      else {
        streakTeamId = wTid;
        streakLen = 1;
      }
    }
  }

  // Pick up to top 5 turning points by swing_score (tie-break: later round), then return in chronological order
  const selectedTurningPoints = turningPointCandidates
    .slice()
    .sort((a, b) => (b.swing_score - a.swing_score) || (b.round_number - a.round_number))
    .slice(0, 5)
    .sort((a, b) => a.round_number - b.round_number);

  const turningPointsOut = selectedTurningPoints.map((tp) => {
    tp.ov.is_turning_point = true;
    tp.ov.turning_point_reason = tp.reason;
    tp.ov.turning_point_score = tp.swing_score;
    return {
      round_id: tp.round_id,
      round_number: tp.round_number,
      winner_team_id: tp.winner_team_id,
      winner_side: tp.winner_side,
      reason: tp.reason,
      tags: tp.tags,
      swing_score: tp.swing_score,
      key_event_ids: tp.key_event_ids,
    };
  });

  const matchTacticalMetrics = {
    status: tacticalStatus,
    by_team: teamIds.map((tid) => {
      const ma = manAdvByTeam.get(tid) || emptyManAdvStats();
      const md = manDisByTeam.get(tid) || emptyManDisStats();
      const totalAdvOpps = ma.opp5v4 + ma.opp4v3;
      const totalAdvWins = ma.wins5v4 + ma.wins4v3;
      return {
        team_id: tid,
        clutches: formatClutchSummary(clutchesByTeam.get(tid), tacticalAvailable),
        man_advantage: tacticalAvailable
          ? {
            opportunities_5v4: ma.opp5v4,
            wins_5v4: ma.wins5v4,
            win_pct_5v4: pctOrNull(ma.wins5v4, ma.opp5v4),
            opportunities_4v3: ma.opp4v3,
            wins_4v3: ma.wins4v3,
            win_pct_4v3: pctOrNull(ma.wins4v3, ma.opp4v3),
            total_opportunities: totalAdvOpps,
            total_wins: totalAdvWins,
            win_pct: pctOrNull(totalAdvWins, totalAdvOpps),
          }
          : {
            opportunities_5v4: null,
            wins_5v4: null,
            win_pct_5v4: null,
            opportunities_4v3: null,
            wins_4v3: null,
            win_pct_4v3: null,
            total_opportunities: null,
            total_wins: null,
            win_pct: null,
          },
        man_disadvantage: tacticalAvailable
          ? {
            situations_4v5: md.sit4v5,
            wins_4v5: md.wins4v5,
            win_pct_4v5: pctOrNull(md.wins4v5, md.sit4v5),
            total_situations: md.sit4v5,
            total_wins: md.wins4v5,
            win_pct: pctOrNull(md.wins4v5, md.sit4v5),
          }
          : {
            situations_4v5: null,
            wins_4v5: null,
            win_pct_4v5: null,
            total_situations: null,
            total_wins: null,
            win_pct: null,
          },
        multi_kill_rounds: formatMultiKillSummary(multiKillsByTeam.get(tid), multiKillAvailable),
        early_deaths_under_20s: timingAvailable ? (earlyDeathsByTeam.get(tid) || 0) : null,
        post_plant: postPlantAvailable
          ? (() => {
            const pp = postPlantByTeam.get(tid) || emptyPostPlantTeam();
            return {
              t_plants: pp.t_plants,
              t_post_plant_wins: pp.t_post_plant_wins,
              t_post_plant_win_pct: pctOrNull(pp.t_post_plant_wins, pp.t_plants),
              ct_retake_attempts: pp.ct_retake_attempts,
              ct_retake_wins: pp.ct_retake_wins,
              ct_retake_win_pct: pctOrNull(pp.ct_retake_wins, pp.ct_retake_attempts),
            };
          })()
          : {
            t_plants: null,
            t_post_plant_wins: null,
            t_post_plant_win_pct: null,
            ct_retake_attempts: null,
            ct_retake_wins: null,
            ct_retake_win_pct: null,
          },
      };
    }),
    turning_points: turningPointsOut,
    limitation: tacticalLimitation,
  };

  const hasPlayerEconBreakdown = econCategoryAccByPlayer.size > 0;
  const economyBreakdown = {
    status: econCoverage,
    rule_version: hasPlayerEconBreakdown ? 'hybrid-v2' : 'team-equip-v1',
    by_team: teamIds.map((tid) => {
      const catAccs = econCategoryAccByTeam.get(tid);
      const sp = teamEconSpecial.get(tid);
      const hMeta = teamHybridEconMeta.get(tid) || { zero_spend_eco_rounds: 0, saved_buy_rounds: 0 };
      const categories = {};
      for (const cat of ECON_CATEGORIES) {
        if (econCoverage === 'unavailable') {
          categories[cat] = { rounds: null, wins: null, win_pct: null, avg_equipment_value: null };
        } else {
          const acc = catAccs[cat];
          categories[cat] = {
            rounds: acc.rounds,
            wins: teamMappingComplete ? acc.wins : null,
            win_pct: teamMappingComplete ? pctOrNull(acc.wins, acc.rounds) : null,
            avg_equipment_value: acc.eqCount > 0 ? Math.round(acc.eqSum / acc.eqCount) : null,
          };
        }
      }
      return {
        team_id: tid,
        categories,
        eco_wins: hasEconClassification ? sp.eco_wins : null,
        anti_eco_losses: hasEconClassification ? sp.anti_eco_losses : null,
        bonus_round_attempts: hasEconClassification ? sp.bonus_round_attempts : null,
        bonus_round_wins: hasEconClassification ? sp.bonus_round_wins : null,
        ...(hasPlayerEconBreakdown ? {
          zero_spend_eco_rounds: hMeta.zero_spend_eco_rounds,
          saved_buy_rounds: hMeta.saved_buy_rounds,
        } : {}),
      };
    }),
    ...(hasPlayerEconBreakdown ? {
      by_player: Array.from(econCategoryAccByPlayer.values()).map((pAcc) => {
        const categories = {};
        for (const cat of ECON_CATEGORIES) {
          const acc = pAcc.categories[cat];
          categories[cat] = {
            rounds: acc.rounds,
            wins: teamMappingComplete ? acc.wins : null,
            win_pct: teamMappingComplete ? pctOrNull(acc.wins, acc.rounds) : null,
            avg_equipment_value: acc.eqCount > 0 ? Math.round(acc.eqSum / acc.eqCount) : null,
            avg_spend: acc.spendCount > 0 ? Math.round(acc.spendSum / acc.spendCount) : null,
          };
        }
        return {
          player_id: pAcc.player_id,
          team_id: pAcc.team_id,
          categories,
          solo_eco_rounds: pAcc.solo_eco_rounds,
          deliberate_eco_rounds: pAcc.deliberate_eco_rounds,
          saved_weapon_rounds: pAcc.saved_weapon_rounds,
          hero_buy_rounds: pAcc.hero_buy_rounds,
          avg_spend: pAcc.spendCount > 0 ? Math.round(pAcc.spendSum / pAcc.spendCount) : null,
        };
      }),
    } : {}),
    key_economy_rounds: keyEconomyRounds.sort((a, b) => a.round_number - b.round_number),
    limitation: econCoverage === 'complete'
      ? null
      : econCoverage === 'partial'
        ? 'Some non-knife rounds lacked complete team start equipment values.'
        : 'Round start equipment values were not decoded.',
  };
  const teamMetrics = teamIds.map((tid) => ({
    team_id: tid,
    opening_rounds_won: teamMappingComplete && kills.length ? (teamOpeningWon[tid] || 0) : null,
    pistol_rounds_won: teamMappingComplete ? (teamPistolWon[tid] || 0) : null,
    post_plant_rounds_won: teamMappingComplete && bomb.length ? (teamPostPlantWon[tid] || 0) : null,
    economy_coverage: econCoverage,
  }));
  const coachingMetrics = {
    schema_version: '1.0.0',
    calculator_version: '1.1.0',
    player_metrics: playersOut.map((player) => ({
      player_id: player.player_id,
      metrics: buildPlayerCoachingMetrics(player,
        overviewRounds.length > 0 && overviewRounds.every((r) => r.quality_status === 'valid')),
    })),
  };

  const knifeRoundNums = new Set(
    rounds.filter((r) => Boolean(r?.is_knife_round)).map((r) => Math.round(num(r.round_num)))
  );
  const countCompletedBombRounds = (kind) => {
    const seenKeys = new Set();
    let total = 0;
    for (const b of bomb) {
      const evName = String(b?.event || '').toLowerCase();
      if (!evName.includes(kind) || evName.includes('begin') || evName.includes('abort')) continue;
      const rn = b?.round_num != null ? Math.round(num(b.round_num)) : roundForRow(b);
      if (rn != null && knifeRoundNums.has(rn)) continue;
      const key = rn != null ? `r:${rn}` : `t:${num(b?.tick)}:${b?.steamid || ''}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      total += 1;
    }
    return total;
  };
  const plantCount = countCompletedBombRounds('plant');
  const defuseCount = countCompletedBombRounds('defus');

  if (hasDeathInventoryDataset) {
    let deepKillUnusedCount = 0;
    let deepKillUnusedValue = 0;
    let deepRoundUnusedCount = 0;
    let deepRoundUnusedValue = 0;
    let deepRoundDeathsChecked = 0;
    for (const dr of deepRounds) {
      if (dr.phase === 'knife') continue;
      for (const ev of (dr.events || [])) {
        if (ev?.type === 'kill' && ev.data?.victim_utility_count != null) {
          deepKillUnusedCount += Math.round(num(ev.data.victim_utility_count));
          deepKillUnusedValue += Math.round(num(ev.data.victim_utility_value || 0));
        }
      }
      const rUnused = dr.utility_summary?.unused_utility_on_death;
      if (rUnused && rUnused.status !== 'unavailable' && rUnused.total_unused_count != null) {
        deepRoundUnusedCount += Math.round(num(rUnused.total_unused_count));
        deepRoundUnusedValue += Math.round(num(rUnused.total_unused_value || 0));
        deepRoundDeathsChecked += Math.round(num(rUnused.deaths_checked || 0));
      } else if (rUnused?.deaths_checked != null) {
        deepRoundDeathsChecked += Math.round(num(rUnused.deaths_checked));
      }
    }
    const ovPlayerUnusedCount = sumNullableInt(playersOut, (p) => p.utility_summary?.unused_utility_on_death?.total_unused_count) ?? 0;
    const ovPlayerUnusedValue = sumNullableInt(playersOut, (p) => p.utility_summary?.unused_utility_on_death?.total_unused_value) ?? 0;
    const ovPlayerDeathsChecked = sumNullableInt(playersOut, (p) => p.utility_summary?.unused_utility_on_death?.deaths_checked) ?? 0;
    const ovTeamUnusedCount = sumNullableInt(summaryUtility.by_team, (t) => t.total_unused_on_death) ?? 0;
    const ovTeamUnusedValue = sumNullableInt(summaryUtility.by_team, (t) => t.total_unused_value_on_death) ?? 0;
    const matchCount = matchUnusedUtilityOnDeath.total_unused_count ?? 0;
    const matchVal = matchUnusedUtilityOnDeath.total_unused_value ?? 0;
    const countReconciled = (
      deepKillUnusedCount === deepRoundUnusedCount &&
      deepRoundUnusedCount === ovPlayerUnusedCount &&
      ovPlayerUnusedCount === ovTeamUnusedCount &&
      ovTeamUnusedCount === matchCount
    );
    const valueReconciled = (
      deepKillUnusedValue === deepRoundUnusedValue &&
      deepRoundUnusedValue === ovPlayerUnusedValue &&
      ovPlayerUnusedValue === ovTeamUnusedValue &&
      ovTeamUnusedValue === matchVal
    );
    const deathsReconciled = deepRoundDeathsChecked === ovPlayerDeathsChecked;
    qualityChecks.push({
      check_id: 'utility_unused_reconciliation',
      status: (countReconciled && valueReconciled && deathsReconciled) ? 'passed' : 'failed',
      message: (countReconciled && valueReconciled && deathsReconciled)
        ? `Unused utility on death reconciled across kills, rounds, players, and teams (deaths=${ovPlayerDeathsChecked}, count=${matchCount}, value=$${matchVal}).`
        : `Unused utility reconciliation mismatch: kills=${deepKillUnusedCount}/$${deepKillUnusedValue}, rounds=${deepRoundUnusedCount}/$${deepRoundUnusedValue}, players=${ovPlayerUnusedCount}/$${ovPlayerUnusedValue}, teams=${ovTeamUnusedCount}/$${ovTeamUnusedValue}, match=${matchCount}/$${matchVal}.`,
      round_id: null,
    });
  }

  qualityChecks.push({
    check_id: 'source_pair_consistency',
    status: 'passed',
    message: `Overview and deep pair bound by match_id=${matchId} and source_sha256.`,
    round_id: null,
  });

  if (unassigned > 0) {
    warnings.push(`${unassigned} normalized event(s) could not be assigned to any round.`);
  }
  const uniqWarnings = Array.from(new Set(warnings));
  const docQualityStatus = qualityChecks.some((c) => c.status === 'failed')
    ? 'invalid'
    : (uniqWarnings.length || qualityChecks.some((c) => c.status === 'warning') ? 'degraded' : 'valid');

  const mkAvail = (status, count, reason = null) => ({ status, record_count: count, reason });
  const totalDeepEvents = deepRounds.reduce((acc, r) => acc + r.events.length, 0);

  const grenadeThrowsOverviewStatus = hasGrenadeDataset
    ? (missingEntityIdGroups === 0 && !skippedTraj ? 'available' : 'partial')
    : (hasSmokeDetonationsOnly ? 'partial' : 'unavailable');
  const grenadeThrowsDeepStatus = grenadeThrowsOverviewStatus === 'available' ? 'complete' : grenadeThrowsOverviewStatus;
  const grenadeThrowsCount = hasGrenadeDataset
    ? grenadeGroups.length
    : (hasSmokeDetonationsOnly ? smokes.length : 0);
  const grenadeThrowsReason = !hasGrenadeDataset && !hasSmokeDetonationsOnly
    ? 'No grenade trajectory records were decoded.'
    : hasSmokeDetonationsOnly
      ? 'Only smoke detonations were decoded; full projectile trajectories absent.'
      : (missingEntityIdGroups > 0 || skippedTraj)
        ? `${missingEntityIdGroups} throw(s) used fallback deduplication; ${skippedTraj} group(s) lacked coordinates.`
        : 'Unique grenade throws deduplicated via stable projectile entity_id.';

  const totalReplayRows = deepRounds.reduce(
    (acc, dr) => acc + (Array.isArray(dr.snapshots_by_player)
      ? dr.snapshots_by_player.reduce((s, p) => s + (Array.isArray(p?.rows) ? p.rows.length : 0), 0)
      : 0),
    0
  );
  const nonKnifeDeepRoundsCount = deepRounds.filter((dr) => dr.phase !== 'knife').length;
  const roundsWithReplayCount = deepRounds.filter(
    (dr) => dr.phase !== 'knife' && Array.isArray(dr.snapshots_by_player) && dr.snapshots_by_player.length > 0
  ).length;
  const overviewSnapStatus = totalReplayRows > 0
    ? (roundsWithReplayCount >= nonKnifeDeepRoundsCount && nonKnifeDeepRoundsCount > 0 ? 'available' : 'partial')
    : (replayRequested ? 'unavailable' : 'not_requested');
  const deepSnapStatus = totalReplayRows > 0
    ? (roundsWithReplayCount >= nonKnifeDeepRoundsCount && nonKnifeDeepRoundsCount > 0 ? 'complete' : 'partial')
    : (replayRequested ? 'unavailable' : 'not_requested');
  const snapReason = totalReplayRows > 0
    ? (roundsWithReplayCount >= nonKnifeDeepRoundsCount
      ? null
      : `Replay snapshots captured for ${roundsWithReplayCount} of ${nonKnifeDeepRoundsCount} live rounds (base=${replayBaseInterval}, event_window=${replayEventWindow}).`)
    : (replayRequested
      ? 'Replay snapshots were requested but no player position ticks were decoded.'
      : 'Spatial snapshots were not requested.');

  const overview = {
    contract: 'cs2-ai-overview',
    contract_version: '1.2.0',
    provenance: {
      match_id: matchId,
      source_file_name: sourceFiles.map((s) => s.file_name || '').filter(Boolean).join('+'),
      source_file_size_bytes: sourceFiles.reduce((acc, s) => acc + Math.max(0, Math.round(num(s.file_size_bytes))), 0),
      source_sha256: sourceHash,
      extracted_at_utc: parsed.nowIso || new Date().toISOString(),
      extractor: {
        name: 'cs2-demo-extractor-node',
        version: TOOL_VERSION,
        decoder: 'demoparser2',
        decoder_version: parsed.parserVersion || '0.42.3',
      },
      deep_file_name: deepFile,
      deep_file_sha256: null,
      verdict_engine_version: VERDICT_ENGINE_VERSION,
    },
    match: {
      map_name: parsed.header?.map_name || null,
      tick_rate: tickRate > 0 ? tickRate : null,
      playback_ticks: parsed.header?.playback_ticks != null ? Math.max(0, Math.round(num(parsed.header.playback_ticks))) : null,
      team_score: {
        'team:initial-ct': teamsOut[0].score,
        'team:initial-t': teamsOut[1].score,
      },
      winner_team_id: winnerTeamId,
      match_date: parsed.header?.date || null,
      site_match_id: null,
    },
    teams: teamsOut,
    players: playersOut,
    coaching_metrics: coachingMetrics,
    tactical_metrics: matchTacticalMetrics,
    economy_breakdown: economyBreakdown,
    summary: {
      rounds_played: rounds.length,
      rounds_won_by_team: {
        'team:initial-ct': finalScores['team:initial-ct'],
        'team:initial-t': finalScores['team:initial-t'],
      },
      event_counts: {
        kills: kills.length,
        damage_records: damages.length,
        shots: shots.length,
        grenade_throws: hasGrenadeDataset ? grenadeGroups.length : null,
        bomb_plants: plantCount,
        bomb_defuses: defuseCount,
      },
      utility_summary: summaryUtility,
      verdict_engine_version: VERDICT_ENGINE_VERSION,
      verdicts_summary: null,
      team_metrics: teamMetrics,
    },
    rounds: overviewRounds,
    key_moments: keyMoments,
    coverage: {
      player_positions: mkAvail(overviewSnapStatus, totalReplayRows, snapReason),
      economy: mkAvail(
        roundEconomy.length ? (econCoverage === 'complete' ? 'available' : 'partial') : (itemEvents.length ? 'partial' : 'unavailable'),
        roundEconomy.length + itemEvents.length,
        econCoverage === 'complete'
          ? null
          : (roundEconomy.length ? 'Some non-knife rounds lacked complete team start equipment values.' : 'Round start equipment table unavailable; purchase events used where present.')
      ),
      shots: mkAvail(
        shots.length ? 'available' : 'unavailable',
        shots.length,
        shots.length ? null : 'No weapon_fire shot events were recorded in the demo.'
      ),
      utility_paths: mkAvail(
        grenades.length ? (skippedTraj ? 'partial' : 'available') : 'unavailable',
        grenades.length,
        skippedTraj ? 'Some grenade trajectories lacked coordinates.' : (!grenades.length ? 'Grenade trajectories are absent or empty.' : null)
      ),
      grenade_throws: mkAvail(grenadeThrowsOverviewStatus, grenadeThrowsCount, grenadeThrowsReason),
      map_callouts: (() => {
        if (!calloutsSupported) {
          return mkAvail('unavailable', 0, `Map "${mapNameRaw || 'unknown'}" is not supported for callout mapping.`);
        }
        if (calloutMappedCount === 0) {
          return mkAvail('unavailable', 0, 'No events with coordinates mapped to known callout zones.');
        }
        if (calloutMappedCount < calloutEligibleCount) {
          return mkAvail('partial', calloutMappedCount, `Mapped ${calloutMappedCount} of ${calloutEligibleCount} spatial events to callout zones.`);
        }
        return mkAvail('available', calloutMappedCount, null);
      })(),
      voice_comms: mkAvail('unavailable', null, 'Voice communications are not decoded.'),
    },
    radar_summary: (() => {
      const mKills = formatRadarHotspots(matchRadarKills, 256);
      const mDeaths = formatRadarHotspots(matchRadarDeaths, 256);
      const mPlants = formatRadarHotspots(matchRadarPlants, 128);
      const mUtil = formatRadarHotspots(matchRadarUtil, 256);
      const status = !radarMeta
        ? 'unavailable'
        : (radarMappedCount === 0
          ? 'unavailable'
          : (radarMappedCount < radarEligibleCount ? 'limited' : 'available'));
      const limitation = !radarMeta
        ? `Map "${mapNameRaw || 'unknown'}" is not supported for radar projection.`
        : (radarMappedCount === 0
          ? 'No events with coordinates projected inside the 1024x1024 radar canvas.'
          : (radarMappedCount < radarEligibleCount
            ? `Projected ${radarMappedCount} of ${radarEligibleCount} spatial events onto the 1024x1024 radar canvas.`
            : null));
      return {
        status,
        canvas_size: RADAR_CANVAS_SIZE,
        grid_size: RADAR_HOTSPOT_GRID,
        mapped_events: radarMappedCount,
        radar_meta: radarMeta
          ? {
            map_name: radarMeta.map_name,
            canvas_size: radarMeta.canvas_size,
            pos_x: radarMeta.pos_x,
            pos_y: radarMeta.pos_y,
            scale: radarMeta.scale,
            z_threshold: radarMeta.z_threshold,
          }
          : null,
        ...(mKills.length ? { kills: mKills } : {}),
        ...(mDeaths.length ? { deaths: mDeaths } : {}),
        ...(mPlants.length ? { bomb_plants: mPlants } : {}),
        ...(mUtil.length ? { utility: mUtil } : {}),
        limitation,
      };
    })(),
    quality: {
      status: docQualityStatus,
      checks: qualityChecks,
      warnings: uniqWarnings,
    },
  };

  const deep = {
    contract: 'cs2-ai-deep',
    contract_version: '1.1.0',
    provenance: {
      match_id: matchId,
      source_sha256: sourceHash,
      overview_file_name: overviewFile,
      extractor_version: TOOL_VERSION,
      decoder_version: parsed.parserVersion || '0.42.3',
      verdict_engine_version: VERDICT_ENGINE_VERSION,
    },
    verdict_engine_version: VERDICT_ENGINE_VERSION,
    coordinate_system: {
      map_name: mapNameRaw,
      axis_order: ['x', 'y', 'z'],
      coordinate_unit: 'decoder_game_units',
      quantization_game_units: scale,
      callout_mapping_version: calloutsSupported ? CALLOUT_MAPPING_VERSION : null,
      radar_meta: radarMeta
        ? {
          map_name: radarMeta.map_name,
          canvas_size: radarMeta.canvas_size,
          pos_x: radarMeta.pos_x,
          pos_y: radarMeta.pos_y,
          scale: radarMeta.scale,
          z_threshold: radarMeta.z_threshold,
        }
        : null,
    },
    player_index: playersOut.map((p) => ({
      player_id: p.player_id,
      display_name: p.display_name,
      team_id: p.team_id,
    })),
    rounds: deepRounds,
    coverage: {
      events: mkAvail(unassigned > 0 ? 'partial' : 'complete', totalDeepEvents, unassigned > 0 ? `${unassigned} event(s) could not be assigned.` : null),
      snapshots: mkAvail(deepSnapStatus, totalReplayRows, snapReason),
      economy: mkAvail(
        roundEconomy.length ? (econCoverage === 'complete' ? 'complete' : 'partial') : (itemEvents.length ? 'partial' : 'unavailable'),
        roundEconomy.length + itemEvents.length,
        roundEconomy.length ? null : 'Round start equipment values absent; item purchases retained where decoded.'
      ),
      utility_paths: mkAvail(
        grenades.length ? (skippedTraj ? 'partial' : 'complete') : 'unavailable',
        grenades.length,
        skippedTraj ? 'Some grenade trajectories lacked coordinates.' : (!grenades.length ? 'No grenade trajectories decoded.' : null)
      ),
      grenade_throws: mkAvail(grenadeThrowsDeepStatus, grenadeThrowsCount, grenadeThrowsReason),
      map_callouts: (() => {
        if (!calloutsSupported) {
          return mkAvail('unavailable', 0, `Map "${mapNameRaw || 'unknown'}" is not supported for callout mapping.`);
        }
        if (calloutMappedCount === 0) {
          return mkAvail('unavailable', 0, 'No events with coordinates mapped to known callout zones.');
        }
        if (calloutMappedCount < calloutEligibleCount) {
          return mkAvail('partial', calloutMappedCount, `Mapped ${calloutMappedCount} of ${calloutEligibleCount} spatial events to callout zones.`);
        }
        return mkAvail('complete', calloutMappedCount, null);
      })(),
      unassigned_event_count: unassigned,
    },
    verdicts: null,
    critical_moments: [],
    quality: {
      status: docQualityStatus,
      checks: qualityChecks,
      warnings: uniqWarnings,
    },
  };

  // v7.0 Action 4.2.1 — Precompute unified Play Verdict Engine verdicts before critical_moments extraction
  const precomputedVerdictResult = evaluateMatchVerdicts(deep, overview);
  const precomputedVerdictsCollection = buildVerdictsCollection(precomputedVerdictResult);
  const { data_availability: _omitVerdictDataAvail, ...overviewVerdictsSummary } = precomputedVerdictsCollection.summary || {};
  overview.provenance.verdict_engine_version = precomputedVerdictsCollection.verdict_engine_version || VERDICT_ENGINE_VERSION;
  overview.summary.verdict_engine_version = precomputedVerdictsCollection.verdict_engine_version || VERDICT_ENGINE_VERSION;
  overview.summary.verdicts_summary = overviewVerdictsSummary;

  const verdictsByRound = new Map();
  for (const v of precomputedVerdictsCollection.verdicts) {
    const rn = Number(v?.round_number);
    if (!Number.isFinite(rn) || rn < 1) continue;
    const key = Math.round(rn);
    const bucket = verdictsByRound.get(key) || [];
    bucket.push(v);
    verdictsByRound.set(key, bucket);
  }
  for (const dr of deepRounds) {
    if (!dr || typeof dr !== 'object') continue;
    if (dr.phase === 'knife') {
      dr.verdicts = null;
      continue;
    }
    dr.verdicts = verdictsByRound.get(dr.round_number) || [];
  }

  deep.provenance.verdict_engine_version = precomputedVerdictsCollection.verdict_engine_version || VERDICT_ENGINE_VERSION;
  deep.verdict_engine_version = precomputedVerdictsCollection.verdict_engine_version || VERDICT_ENGINE_VERSION;
  deep.verdicts = precomputedVerdictsCollection;
  deep.critical_moments = extractCriticalMoments({
    rounds: deepRounds,
    tickRate,
    verdicts: precomputedVerdictsCollection.verdicts,
  });

  const sizeBudgetReport = deferSnapshotBudget
    ? {
      applied: false,
      deferred: true,
      initialBytes: null,
      finalBytes: null,
      budgetBytes: DEEP_JSON_BUDGET_BYTES,
      stage: 'none',
      snapshotIntervalTicks: null,
      trajectoriesCompacted: 0,
      totalRowsAfter: countDeepReplayRows(deep).total,
    }
    : enforceDeepJsonSizeBudget(deep, overview, {
      budgetBytes: DEEP_JSON_BUDGET_BYTES,
    });

  const webPreview = {
    mvps_by_steamid: mvpsBySteamId,
    names_seen_by_steamid: namesSeenBySteamId,
    scoreboard_by_steamid: scoreboardBySteamId,
    non_knife_round_numbers: deepRounds.filter((r) => r.phase !== 'knife').map((r) => r.round_number),
    knife_round_numbers: deepRounds.filter((r) => r.phase === 'knife').map((r) => r.round_number),
    deep_budget: sizeBudgetReport,
  };

  return { overview, deep, webPreview };
}

async function runPipeline({ inputPath, demOutPath, outDir, isCompressed, sourceSha256 = '' }) {
  const inputResolved = path.resolve(inputPath);
  const demResolved = path.resolve(demOutPath);
  const outResolved = path.resolve(outDir);
  await fs.promises.mkdir(outResolved, { recursive: true });

  let demToParse = inputResolved;
  if (isCompressed) {
    await decompressBz2WithProgress(inputResolved, demResolved);
    demToParse = demResolved;
  } else {
    emitProgress('decoding', 3, 'بررسی فایل دمو و آماده‌سازی دیکدر Node.js...');
  }

  await verifyDemMagicHeader(demToParse);
  const parsed = computeDemoDossierAndRaw(demToParse);
  const demStat = await fs.promises.stat(demToParse);
  const precomputedSha = !isCompressed && /^[a-f0-9]{64}$/i.test(String(sourceSha256 || '').trim())
    ? String(sourceSha256).trim().toLowerCase()
    : '';
  const demSha = precomputedSha || await sha256File(demToParse);
  const demBaseName = path.basename(demToParse);
  const stem = path.basename(demToParse, path.extname(demToParse));
  const groupKey = crypto.createHash('sha256').update(demToParse).digest('hex').slice(0, 10);

  const deepTarget = path.join(outResolved, `${stem}-${groupKey}.deep.json`);
  const overviewTarget = path.join(outResolved, `${stem}-${groupKey}.overview.json`);
  const replayTarget = path.join(outResolved, `${stem}-${groupKey}.replay.bin.gz`);
  const reportTarget = path.join(outResolved, 'extraction-report.json');

  const sourceFiles = [
    {
      file_name: demBaseName,
      file_size_bytes: demStat.size,
      sha256: demSha,
    },
  ];

  const { overview, deep, webPreview } = buildAiPairFromParsed(parsed, {
    sourceFiles,
    overviewFile: path.basename(overviewTarget),
    deepFile: path.basename(deepTarget),
    deferSnapshotBudget: true,
  });

  let replayReportMeta = {
    replay_file: null,
    replay_bytes: 0,
    replay_uncompressed_bytes: 0,
    replay_compression_ratio: null,
    replay_asset: null,
  };
  const totalSnapshotRowsForCodec = Array.isArray(deep?.rounds)
    ? deep.rounds.reduce((sum, r) => (
      sum + (Array.isArray(r?.snapshots_by_player)
        ? r.snapshots_by_player.reduce((ps, p) => ps + (Array.isArray(p?.rows) ? p.rows.length : 0), 0)
        : 0)
    ), 0)
    : 0;
  if (totalSnapshotRowsForCodec > 0) {
    emitProgress('generating', 48, 'در حال فشرده‌سازی ریپلی باینری (replay.bin.gz)...');
    const replayFileName = path.basename(replayTarget);
    const tickRateNum = Number(parsed.tickRate) || Number(parsed.header?.tick_rate) || 64;
    const encodedReplay = encodeReplayToGzip(deep, {
      fileName: replayFileName,
      tickrate: tickRateNum,
      adaptiveHz: Boolean(parsed.datasets?.replay_sampling?.adaptive_hz),
    });
    const replayTmp = `${replayTarget}.tmp-${process.pid}-${Date.now()}`;
    await fs.promises.writeFile(replayTmp, encodedReplay.gzipBuffer);
    await fs.promises.rename(replayTmp, replayTarget);
    const slimRes = stripSnapshotsForSlimDeep(deep, encodedReplay.replayAsset, overview);
    const slimBudgetReport = enforceDeepJsonSizeBudget(deep, overview, {
      budgetBytes: DEEP_JSON_BUDGET_BYTES,
    });
    if (webPreview && typeof webPreview === 'object') {
      webPreview.replay_asset = encodedReplay.replayAsset;
      webPreview.deep_budget = {
        ...slimBudgetReport,
        deferred: false,
        beforeReplayStripBytes: slimRes.beforeBytes,
        savedByReplayAssetBytes: slimRes.savedBytes,
      };
    }
    replayReportMeta = {
      replay_file: replayFileName,
      replay_bytes: encodedReplay.replayAsset.size_bytes,
      replay_uncompressed_bytes: encodedReplay.replayAsset.uncompressed_bytes,
      replay_compression_ratio: encodedReplay.stats.compressionRatio,
      replay_asset: encodedReplay.replayAsset,
    };
  } else {
    const fallbackBudgetReport = enforceDeepJsonSizeBudget(deep, overview, {
      budgetBytes: DEEP_JSON_BUDGET_BYTES,
    });
    if (webPreview && typeof webPreview === 'object') {
      webPreview.deep_budget = fallbackBudgetReport;
    }
  }

  emitProgress('generating', 55, 'در حال ذخیره فایل شواهد عمیق (deep.json)...');
  await writeJsonAtomic(deepTarget, deep);
  const deepSha = await sha256File(deepTarget);
  overview.provenance.deep_file_sha256 = deepSha;

  emitProgress('generating', 80, 'در حال ذخیره فایل خلاصه مسابقه (overview.json)...');
  await writeJsonAtomic(overviewTarget, overview);

  const report = {
    source_files: [demBaseName],
    map_name: parsed.header?.map_name || null,
    decoder: `demoparser2 ${parsed.parserVersion}`,
    dataset_record_counts: Object.fromEntries(
      Object.entries(parsed.datasets).map(([k, v]) => [k, Array.isArray(v) ? v.length : null])
    ),
    event_types: Object.keys(parsed.eventTables).length,
    event_rows: (parsed.datasets.kills?.length || 0) + (parsed.datasets.damages?.length || 0),
    snapshot_rows: (parsed.datasets.replay_snapshots?.length || parsed.datasets.player_ticks?.length || 0),
    deep_bytes: (webPreview?.deep_budget?.finalBytes ?? Buffer.byteLength(JSON.stringify(deep), 'utf8')),
    deep_budget_bytes: DEEP_JSON_BUDGET_BYTES,
    budget_compaction_stage: webPreview?.deep_budget?.stage || 'none',
    warnings: overview.quality.warnings,
    elapsed_seconds: parsed.elapsedSeconds,
    overview_file: path.basename(overviewTarget),
    deep_file: path.basename(deepTarget),
    ...replayReportMeta,
    web_preview: webPreview,
  };

  await writeJsonAtomic(reportTarget, {
    contract: CONTRACT,
    contract_version: CONTRACT_VERSION,
    created_at: parsed.nowIso,
    processed: 1,
    failed: 0,
    results: [report],
  });

  emitProgress('generating', 100, 'فایل‌های یکدست overview.json و deep.json با موفقیت آماده شدند.');
}

async function mainCli() {
  const argv = process.argv.slice(2);
  let inputPath = '';
  let demOutPath = '';
  let outDir = '';
  let isCompressed = false;
  let sourceSha256 = '';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dem-out') demOutPath = argv[++i] || '';
    else if (arg === '--out') outDir = argv[++i] || '';
    else if (arg === '--bz2') isCompressed = true;
    else if (arg === '--source-sha256') sourceSha256 = argv[++i] || '';
    else if (!arg.startsWith('--') && !inputPath) inputPath = arg;
  }

  if (!inputPath || !demOutPath || !outDir) {
    process.stderr.write('PIPELINE_ERROR:Missing required pipeline arguments.\n');
    process.exit(2);
  }

  try {
    await runPipeline({ inputPath, demOutPath, outDir, isCompressed, sourceSha256 });
  } catch (err) {
    process.stderr.write(`PIPELINE_ERROR:${err?.message || String(err)}\n`);
    process.exit(1);
  }
}

export {
  resolveLiveMatchBoundaries,
  resolveCombatEndTickCap,
  reconcileScoreboardKills,
  inferMapNameFromWorldCoords,
  computeDemoDossierAndRaw,
  buildAiPairFromParsed,
  assertSafeBz2Expansion,
  verifyDemMagicHeader,
  normalizeWeaponId,
  isBallisticWeapon,
  isNonBallisticWeapon,
  isShotgunWeapon,
  getWeaponCounterStrafeThreshold,
  computeEyePosition,
  buildUniquePlayerNameMap,
  resolveMissingTickSteamId,
  backfillOrphanPlayerInTickRows,
  normalizePlayerTickRow,
  buildPlayerTickLookup,
  filterLiveBallisticShots,
  collectLiveCombatTickTargets,
  extractCombatPlayerTicks,
  computePlayerCounterStrafeMetrics,
  normalizeHitgroupKey,
  computePlayerHitgroupBreakdown,
  normalizeAngleDeg,
  computeLookAngles,
  computeAngularErrorDeg,
  buildPlayerTickRoundIndex,
  computePlayerFirstShotAndSprayMetrics,
  computePlayerDuelAndSpottedMetrics,
  computePlayerAimRating,
  computePlayerAimMechanics,
  MATCH_RATING_WEIGHTS,
  computeMatchMindRating,
  REPLAY_SNAPSHOT_COLUMNS,
  REPLAY_BASE_INTERVAL_TICKS,
  REPLAY_EVENT_INTERVAL_TICKS,
  REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS,
  REPLAY_ADAPTIVE_UTILITY_INTERVAL_TICKS,
  REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS,
  REPLAY_ADAPTIVE_FREEZE_INTERVAL_TICKS,
  REPLAY_ADAPTIVE_COMBAT_WINDOW_SEC,
  REPLAY_ADAPTIVE_UTILITY_WINDOW_SEC,
  REPLAY_ADAPTIVE_CLOSE_FIRE_RADIUS,
  MAX_ADAPTIVE_REPLAY_TICK_TARGETS,
  DEEP_JSON_BUDGET_BYTES,
  DEEP_TRAJECTORY_MAX_POINTS,
  DEEP_TRAJECTORY_COMPACT_MAX_POINTS,
  collectAdaptiveReplayTickTargets,
  collectReplaySnapshotTickTargets,
  extractReplaySnapshots,
  buildRoundSnapshotsByPlayer,
  encodeDeltaTrajectory,
  decodeDeltaTrajectory,
  enforceDeepJsonSizeBudget,
  encodeMmr1Binary,
  decodeMmr1Binary,
  encodeReplayToGzip,
  decodeReplayFromGzip,
  stripSnapshotsForSlimDeep,
};

if (import.meta.url === `file://${process.argv[1]}` || path.basename(process.argv[1] || '') === 'node_pipeline.mjs') {
  void mainCli();
}
