#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const demoparser2 = require('@laihoe/demoparser2');
const bz2Codec = require('unbzip2-stream/lib/bzip2');
const bitIterator = require('unbzip2-stream/lib/bit_iterator');

const MAX_DECOMPRESSED_DEM_BYTES = 1024 * 1024 * 1024; // 1 GB guard
const CONTRACT = 'cs2-demo-extraction';
const CONTRACT_VERSION = '1.0.0';
const TOOL_VERSION = '0.2.0-node';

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

async function tryFastNativeBz2Decompress(srcPath, dstDemPath, totalSize) {
  const pythonCandidates = [
    process.env.DEMO_PYTHON_BIN,
    '/usr/bin/python3',
    '/usr/bin/python3.11',
    '/usr/bin/python3.10',
    '/usr/local/bin/python3',
    'python3',
  ].filter(Boolean);

  for (const pyBin of pythonCandidates) {
    if (pyBin.includes('/') && !fs.existsSync(pyBin)) continue;
    const pyCode = [
      'import bz2, json, sys',
      'src, dst = sys.argv[1], sys.argv[2]',
      `max_bytes = ${MAX_DECOMPRESSED_DEM_BYTES}`,
      'total = max(1, __import__("os").path.getsize(src))',
      'read_b = written_b = 0',
      'dec = bz2.BZ2Decompressor()',
      'with open(src, "rb") as fi, open(dst, "wb") as fo:',
      '    while True:',
      '        ch = fi.read(1048576)',
      '        if not ch: break',
      '        read_b += len(ch)',
      '        pend = ch',
      '        while pend:',
      '            if dec.eof:',
      '                pend = dec.unused_data + pend',
      '                dec = bz2.BZ2Decompressor()',
      '                if not pend: break',
      '            out = dec.decompress(pend)',
      '            if out:',
      '                written_b += len(out)',
      '                if written_b > max_bytes: raise ValueError("Decompressed size limit exceeded")',
      '                fo.write(out)',
      '            if dec.eof and dec.unused_data:',
      '                pend = dec.unused_data',
      '                dec = bz2.BZ2Decompressor()',
      '            else:',
      '                pend = b""',
      '        pct = min(99, int(read_b * 100 / total))',
      '        print("PROGRESS:" + json.dumps({"stage":"decompressing","stagePct":pct,"detail":f"در حال استخراج سریع فایل .dem از .bz2 ({written_b/1048576:.1f} MB آزاد شد)"}, ensure_ascii=False), flush=True)',
      'if written_b <= 0: raise ValueError("Empty bz2")',
    ].join('\n');

    const ok = await new Promise((resolve) => {
      const child = spawn(pyBin, ['-c', pyCode, srcPath, dstDemPath], {
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let lineBuf = '';
      child.stdout.on('data', (chunk) => {
        lineBuf += chunk.toString('utf8');
        const lines = lineBuf.split(/\r?\n/);
        lineBuf = lines.pop() ?? '';
        for (const l of lines) {
          if (l.startsWith('PROGRESS:')) process.stdout.write(`${l}\n`);
        }
      });
      child.on('error', () => resolve(false));
      child.on('close', (code) => resolve(code === 0));
    });
    if (ok) {
      const st = await fs.promises.stat(dstDemPath).catch(() => null);
      if (st && st.size > 0) {
        emitProgress('decompressing', 100, `استخراج فایل .dem کامل شد (${(st.size / (1024 * 1024)).toFixed(1)} MB)`);
        return true;
      }
    }
    await fs.promises.rm(dstDemPath, { force: true }).catch(() => {});
  }
  return false;
}

async function decompressBz2WithProgress(srcPath, dstDemPath) {
  const stat = await fs.promises.stat(srcPath);
  const totalSize = Math.max(1, stat.size);
  emitProgress('decompressing', 0, 'شروع استخراج فایل دمو از آرشیو .bz2...');

  const fh = await fs.promises.open(srcPath, 'r');
  try {
    const magicBuf = Buffer.alloc(3);
    const { bytesRead } = await fh.read(magicBuf, 0, 3, 0);
    if (bytesRead < 3 || magicBuf[0] !== 0x42 || magicBuf[1] !== 0x5a || magicBuf[2] !== 0x68) {
      throw new Error('فایل انتخاب‌شده یک آرشیو معتبر bzip2 (.bz2) نیست.');
    }
  } finally {
    await fh.close();
  }

  // Prefer native C libbz2 (via Python stdlib bz2 if present on host) before pure-JS fallback
  if (await tryFastNativeBz2Decompress(srcPath, dstDemPath, totalSize)) {
    return;
  }

  // Fast streaming pure-JS bzip2 decoder using preallocated Uint8Array + Int32Array buffers
  const READ_SLICE_BYTES = 4 * 1024 * 1024;
  const OUT_BUF_BYTES = 2 * 1024 * 1024;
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
      if (writtenBytes > MAX_DECOMPRESSED_DEM_BYTES) {
        throw new Error('حجم فایل دمو پس از استخراج از حد مجاز (۱ گیگابایت) بیشتر است.');
      }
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

function computeDemoDossierAndRaw(demPath) {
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
    'round_start',
    'round_freeze_end',
    'round_end',
    'round_officially_ended',
    'round_mvp',
    'announce_phase_end',
    'cs_win_panel_match',
    'player_death',
    'player_hurt',
    'player_blind',
    'weapon_fire',
    'bomb_planted',
    'bomb_defused',
    'bomb_exploded',
    'hegrenade_detonate',
    'flashbang_detonate',
    'smokegrenade_detonate',
    'inferno_startburn',
    'inferno_expire',
    'item_purchase',
    'player_ping',
    'chat_message',
  ];

  const availableSet = new Set(availableEvents);
  const eventsToParse = availableEvents.length
    ? coreEventsWanted.filter((name) => availableSet.has(name))
    : coreEventsWanted;

  emitProgress('decoding', 32, 'در حال دیکدینگ کامل کیل‌ها، دمیج‌ها، یوتیلیتی و راندها...');
  let parsedEventsRaw = [];
  try {
    parsedEventsRaw = demoparser2.parseEvents(
      resolvedDem,
      eventsToParse,
      ['team_num', 'name', 'steamid', 'is_alive'],
      ['total_rounds_played', 'is_warmup_period', 'game_phase']
    ) || [];
  } catch (err) {
    // Fallback without extra props in case older demo lacks one prop
    warnings.push(`parseEvents extra props fallback: ${err?.message || err}`);
    parsedEventsRaw = demoparser2.parseEvents(resolvedDem, eventsToParse, ['team_num', 'name'], ['total_rounds_played']) || [];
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

  // Filter out warmup if begin_new_match is present (take last begin_new_match that still has rounds after it)
  const beginMatches = (eventTables.begin_new_match || []).slice().sort((a, b) => num(a.tick) - num(b.tick));
  const rawRoundEndsAll = (eventTables.round_end || []).slice().sort((a, b) => num(a.tick) - num(b.tick));
  let liveStartTick = 0;
  for (let i = beginMatches.length - 1; i >= 0; i--) {
    const t = num(beginMatches[i].tick);
    if (rawRoundEndsAll.some((r) => num(r.tick) > t)) {
      liveStartTick = t;
      break;
    }
  }

  const isLiveTick = (row) => {
    if (row?.is_warmup_period === true) return false;
    if (liveStartTick > 0 && num(row?.tick) < liveStartTick) return false;
    return true;
  };

  const roundStarts = (eventTables.round_start || []).filter(isLiveTick).sort((a, b) => num(a.tick) - num(b.tick));
  const freezeEnds = (eventTables.round_freeze_end || []).filter(isLiveTick).sort((a, b) => num(a.tick) - num(b.tick));
  const roundEnds = rawRoundEndsAll.filter(isLiveTick);
  const officialEnds = (eventTables.round_officially_ended || []).filter(isLiveTick).sort((a, b) => num(a.tick) - num(b.tick));

  // Build authoritative round boundaries
  const rounds = [];
  if (roundEnds.length) {
    for (let i = 0; i < roundEnds.length; i++) {
      const endEv = roundEnds[i];
      const endTick = num(endEv.tick);
      const prevEndTick = i > 0 ? num(roundEnds[i - 1].tick) : liveStartTick - 1;
      const rs = [...roundStarts].reverse().find((r) => num(r.tick) <= endTick && num(r.tick) > prevEndTick);
      const startTick = rs ? num(rs.tick) : Math.max(liveStartTick, prevEndTick + 1);
      const fe = freezeEnds.find((r) => num(r.tick) >= startTick && num(r.tick) <= endTick);
      const oe = officialEnds.find((r) => num(r.tick) >= endTick && (i + 1 >= roundEnds.length || num(r.tick) < num(roundEnds[i + 1].tick)));
      let winnerSide = sideFromTeamNum(endEv.winner ?? endEv.winner_team ?? endEv.team);
      if (!winnerSide && endEv.message) {
        const msg = String(endEv.message);
        if (/CTs_Win|Bomb_Defused|Target_Saved|Hostages_Rescued/i.test(msg)) winnerSide = 'CT';
        else if (/Terrorists_Win|Target_Bombed/i.test(msg)) winnerSide = 'T';
      }
      if (!winnerSide && endEv.reason != null) {
        const rNum = Number(endEv.reason);
        if ([8, 9, 10, 12].includes(rNum)) winnerSide = 'CT';
        else if ([1, 7].includes(rNum)) winnerSide = 'T';
      }
      const rn = i + 1;
      rounds.push({
        round_num: rn,
        start_tick: startTick,
        freeze_end_tick: fe ? num(fe.tick) : startTick,
        end_tick: endTick,
        official_end_tick: oe ? num(oe.tick) : endTick,
        winner: endEv.winner ?? null,
        winner_side: winnerSide,
        reason: endEv.reason ?? null,
        reason_name: endEv.message ?? null,
        is_knife_round: false,
      });
    }
  }

  const findRoundNumForTick = (tickVal) => {
    const t = num(tickVal);
    for (let i = 0; i < rounds.length; i++) {
      const r = rounds[i];
      const lo = num(r.start_tick);
      const hi = i + 1 < rounds.length ? num(rounds[i + 1].start_tick) : Math.max(num(r.official_end_tick), t + 1);
      if (t >= lo && t < hi) return r.round_num;
      if (i + 1 === rounds.length && t >= lo && t <= num(r.official_end_tick)) return r.round_num;
    }
    return null;
  };

  // Normalize kills, damages, blinds, shots, bomb, fires, smokes
  const rawDeaths = (eventTables.player_death || []).filter(isLiveTick).sort((a, b) => num(a.tick) - num(b.tick));
  const rawHurts = (eventTables.player_hurt || []).filter(isLiveTick).sort((a, b) => num(a.tick) - num(b.tick));
  const rawBlinds = (eventTables.player_blind || []).filter(isLiveTick).sort((a, b) => num(a.tick) - num(b.tick));
  const rawFires = (eventTables.weapon_fire || []).filter(isLiveTick).sort((a, b) => num(a.tick) - num(b.tick));
  const rawMvps = (eventTables.round_mvp || []).filter(isLiveTick);

  // Compute approximate tick_rate (CS2 uses 64 tick subtick)
  let tickRate = 64;
  if (num(header.playback_ticks) > 0 && num(header.playback_time) > 10) {
    const est = Math.round(num(header.playback_ticks) / num(header.playback_time));
    if (est >= 60 && est <= 68) tickRate = 64;
    else if (est >= 120 && est <= 132) tickRate = 128;
  }

  // Identify knife round (round 1 only having knife kills & no firearm kills when match has >1 rounds)
  if (rounds.length > 1) {
    const r1 = rounds[0];
    const r1Deaths = rawDeaths.filter((d) => findRoundNumForTick(d.tick) === r1.round_num);
    const r1Shots = rawFires.filter((f) => findRoundNumForTick(f.tick) === r1.round_num && !isKnifeWeapon(f.weapon));
    if (r1Deaths.length > 0 && r1Deaths.every((d) => isKnifeWeapon(d.weapon)) && r1Shots.length === 0) {
      r1.is_knife_round = true;
    }
  }

  // Track recent teammate deaths per round for trade detection (5 seconds = 5 * tickRate ticks)
  const tradeWindowTicks = 5 * tickRate;
  const recentDeathsByVictimSide = [];

  const kills = rawDeaths.map((d) => {
    const rn = findRoundNumForTick(d.tick);
    const attackerSid = sidStr(d.attacker_steamid);
    const victimSid = sidStr(d.user_steamid ?? d.victim_steamid);
    const assisterSid = sidStr(d.assister_steamid);
    const attackerSide = sideFromTeamNum(d.attacker_team_num);
    const victimSide = sideFromTeamNum(d.user_team_num ?? d.victim_team_num);
    const assisterSide = sideFromTeamNum(d.assister_team_num);

    let isTrade = false;
    if (attackerSid && victimSid && attackerSid !== victimSid && attackerSide) {
      isTrade = recentDeathsByVictimSide.some(
        (prev) =>
          prev.roundNum === rn &&
          prev.victimSide === attackerSide &&
          prev.killerSid === victimSid &&
          num(d.tick) - prev.tick <= tradeWindowTicks
      );
      recentDeathsByVictimSide.push({
        roundNum: rn,
        tick: num(d.tick),
        victimSide,
        killerSid: attackerSid,
      });
    }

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
    };
  });

  const killAssists = rawDeaths
    .filter((d) => sidStr(d.assister_steamid))
    .map((d) => ({
      tick: num(d.tick),
      round_num: findRoundNumForTick(d.tick),
      steamid: sidStr(d.assister_steamid),
      assister_steamid: sidStr(d.assister_steamid),
      name: d.assister_name || null,
      flash: Boolean(d.assistedflash),
    }));

  const damages = rawHurts.map((h) => ({
    tick: num(h.tick),
    round_num: findRoundNumForTick(h.tick),
    attacker_steamid: sidStr(h.attacker_steamid),
    attacker_name: h.attacker_name || null,
    attacker_side: sideFromTeamNum(h.attacker_team_num),
    victim_steamid: sidStr(h.user_steamid ?? h.victim_steamid),
    victim_name: h.user_name || h.victim_name || null,
    victim_side: sideFromTeamNum(h.user_team_num ?? h.victim_team_num),
    weapon: h.weapon || null,
    dmg_health: num(h.dmg_health),
    dmg_armor: num(h.dmg_armor),
    hitgroup: h.hitgroup ?? null,
  }));

  const blinds = rawBlinds.map((b) => ({
    tick: num(b.tick),
    round_num: findRoundNumForTick(b.tick),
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
    round_num: findRoundNumForTick(s.tick),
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
    .map((b) => ({
      tick: num(b.tick),
      round_num: findRoundNumForTick(b.tick),
      event: b.event,
      steamid: sidStr(b.user_steamid),
      bombsite: b.site != null ? String(b.site) : null,
    }));

  const smokes = (eventTables.smokegrenade_detonate || [])
    .filter(isLiveTick)
    .map((s) => ({
      tick: num(s.tick),
      start_tick: num(s.tick),
      end_tick: num(s.tick) + 20 * tickRate,
      round_num: findRoundNumForTick(s.tick),
      thrower_steamid: sidStr(s.user_steamid),
      type: 'smoke',
      x: s.x ?? null,
      y: s.y ?? null,
      z: s.z ?? null,
    }));

  const fires = (eventTables.inferno_startburn || [])
    .filter(isLiveTick)
    .map((f) => ({
      tick: num(f.tick),
      start_tick: num(f.tick),
      end_tick: num(f.tick) + 7 * tickRate,
      round_num: findRoundNumForTick(f.tick),
      thrower_steamid: sidStr(f.user_steamid),
      type: 'inferno',
      x: f.x ?? null,
      y: f.y ?? null,
      z: f.z ?? null,
    }));

  const grenades = (Array.isArray(grenadePoints) ? grenadePoints : [])
    .filter((g) => !liveStartTick || num(g.tick) >= liveStartTick)
    .map((g) => ({
      tick: num(g.tick),
      start_tick: num(g.tick),
      end_tick: num(g.tick),
      round_num: findRoundNumForTick(g.tick),
      entity_id: g.entity_id ?? g.grenade_entity_id ?? null,
      thrower_steamid: sidStr(g.thrower_steamid ?? g.steamid),
      type: g.grenade_type || g.type || 'grenade',
      x: g.X ?? g.x ?? null,
      y: g.Y ?? g.y ?? null,
      z: g.Z ?? g.z ?? null,
    }));

  // Build player registry & aggregate match stats (excluding knife round)
  const liveRoundNums = new Set(rounds.filter((r) => !r.is_knife_round).map((r) => r.round_num));
  const totalLiveRounds = Math.max(1, liveRoundNums.size || rounds.length || 1);

  const playerMap = new Map();
  const ensurePlayer = (sid, name, side) => {
    const cleanSid = sidStr(sid);
    if (!cleanSid) return null;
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
    ensurePlayer(pi.steamid ?? pi.steam_id, pi.name ?? pi.player_name, pi.team_number ?? pi.team_num);
  }
  // Query exact per-player team_num at each round's live start tick via parseTicks
  const roundTickSideLookup = new Map(); // `${rn}:${sid}` -> 'CT' | 'T'
  const roundSideTickTargets = [];
  const tickToRoundNums = new Map();
  for (const r of rounds) {
    const liveStart = Math.max(num(r.freeze_end_tick), num(r.start_tick));
    const roundSpan = Math.max(1, num(r.end_tick) - liveStart);
    const sampleTick = Math.max(
      num(r.start_tick),
      Math.min(num(r.end_tick), liveStart + Math.min(128, Math.max(16, Math.floor(roundSpan / 2))))
    );
    if (sampleTick > 0) {
      if (!tickToRoundNums.has(sampleTick)) {
        roundSideTickTargets.push(sampleTick);
        tickToRoundNums.set(sampleTick, []);
      }
      tickToRoundNums.get(sampleTick).push(r.round_num);
    }
  }
  if (roundSideTickTargets.length) {
    try {
      const tickRows = demoparser2.parseTicks(resolvedDem, ['team_num'], roundSideTickTargets) || [];
      for (const tr of tickRows) {
        const sid = sidStr(tr?.steamid);
        const side = sideFromTeamNum(tr?.team_num);
        const rns = tickToRoundNums.get(num(tr?.tick)) || [];
        if (!sid || !side || !rns.length) continue;
        for (const rn of rns) {
          roundTickSideLookup.set(`${rn}:${sid}`, side);
        }
        ensurePlayer(sid, tr?.name, tr?.team_num);
      }
    } catch (err) {
      warnings.push(`parseTicks team_num fallback: ${err?.message || err}`);
    }
  }

  for (const k of kills) {
    if (k.round_num != null) {
      if (!k.attacker_side && k.attacker_steamid) k.attacker_side = roundTickSideLookup.get(`${k.round_num}:${k.attacker_steamid}`) || null;
      if (!k.victim_side && k.victim_steamid) k.victim_side = roundTickSideLookup.get(`${k.round_num}:${k.victim_steamid}`) || null;
    }
    ensurePlayer(k.attacker_steamid, k.attacker_name, k.attacker_side);
    ensurePlayer(k.victim_steamid, k.victim_name, k.victim_side);
    ensurePlayer(k.assister_steamid, k.assister_name, k.assister_side);
  }
  for (const d of damages) {
    if (d.round_num != null) {
      if (!d.attacker_side && d.attacker_steamid) d.attacker_side = roundTickSideLookup.get(`${d.round_num}:${d.attacker_steamid}`) || null;
      if (!d.victim_side && d.victim_steamid) d.victim_side = roundTickSideLookup.get(`${d.round_num}:${d.victim_steamid}`) || null;
    }
    ensurePlayer(d.attacker_steamid, d.attacker_name, d.attacker_side);
    ensurePlayer(d.victim_steamid, d.victim_name, d.victim_side);
  }
  for (const b of blinds) {
    if (b.round_num != null) {
      if (!b.attacker_side && b.attacker_steamid) b.attacker_side = roundTickSideLookup.get(`${b.round_num}:${b.attacker_steamid}`) || null;
      if (!b.victim_side && b.victim_steamid) b.victim_side = roundTickSideLookup.get(`${b.round_num}:${b.victim_steamid}`) || null;
    }
    ensurePlayer(b.attacker_steamid, b.attacker_name, b.attacker_side);
    ensurePlayer(b.victim_steamid, b.victim_name, b.victim_side);
  }
  for (const s of shots) {
    if (s.round_num != null && !s.side && s.steamid) {
      s.side = roundTickSideLookup.get(`${s.round_num}:${s.steamid}`) || null;
    }
    ensurePlayer(s.steamid, s.name, s.side);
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
    const creditedKill = Boolean(k.attacker_steamid && k.attacker_steamid !== k.victim_steamid);
    if (creditedKill) {
      const st = getRoundPlayerStats(k.round_num, k.attacker_steamid);
      st.kills += 1;
      if (k.headshot) st.headshot_kills += 1;
      if (k.is_trade) st.trade_kills += 1;
    }
    if (k.victim_steamid && k.attacker_steamid !== k.victim_steamid) {
      const vst = getRoundPlayerStats(k.round_num, k.victim_steamid);
      vst.deaths += 1;
    }
    if (k.assister_steamid && k.assister_steamid !== k.victim_steamid) {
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
      elimination_kind: creditedKill
        ? 'player_kill'
        : k.attacker_steamid && k.attacker_steamid === k.victim_steamid
          ? 'self_elimination'
          : 'environmental_or_unattributed',
    });
  }

  for (const r of rounds) {
    const evs = (roundEventsByNum.get(r.round_num) || []).filter((e) => e.type === 'kill' && e.credits_player_kill_stat);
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
    const rn = findRoundNumForTick(m.tick);
    if (rn != null && liveRoundNums.size && !liveRoundNums.has(rn)) continue;
    const mSid = sidStr(m.user_steamid ?? m.userid_steamid ?? m.steamid);
    if (mSid) mvpCounts.set(mSid, (mvpCounts.get(mSid) || 0) + 1);
  }

  const utilWeaponRe = /hegrenade|inferno|molotov|incgrenade|flashbang|smokegrenade|decoy/i;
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
    let totalTrade = 0;
    let totalFlashAssists = 0;
    let roundsPlayed = 0;
    let kastRounds = 0;

    for (const r of rounds) {
      if (r.is_knife_round) continue;
      roundsPlayed += 1;
      const st = perRoundStats.get(`${r.round_num}:${sid}`);
      if (st) {
        totalKills += st.kills;
        totalDeaths += st.deaths;
        totalAssists += st.assists;
        totalHs += st.headshot_kills;
        totalDmg += st.damage_dealt;
        totalOpen += st.opening_kills;
        totalTrade += st.trade_kills;
        totalFlashAssists += st.flash_assists;
      }
      const survived = !st || st.deaths === 0;
      const traded = Boolean(
        st &&
          st.deaths > 0 &&
          kills.some((k) => k.round_num === r.round_num && k.victim_steamid === sid &&
            kills.some((k2) => k2.round_num === r.round_num && k2.is_trade && k2.victim_steamid === k.attacker_steamid))
      );
      if ((st && (st.kills > 0 || st.assists > 0)) || survived || traded) {
        kastRounds += 1;
      }
    }

    for (const d of damages) {
      if (liveRoundNums.size && d.round_num != null && !liveRoundNums.has(d.round_num)) continue;
      if (d.attacker_steamid === sid && d.attacker_steamid !== d.victim_steamid && (!d.attacker_side || !d.victim_side || d.attacker_side !== d.victim_side) && utilWeaponRe.test(String(d.weapon || ''))) {
        totalUd += d.dmg_health;
      }
    }
    for (const b of blinds) {
      if (liveRoundNums.size && b.round_num != null && !liveRoundNums.has(b.round_num)) continue;
      if (b.attacker_steamid === sid && b.attacker_steamid !== b.victim_steamid && b.attacker_side && b.victim_side && b.attacker_side !== b.victim_side && b.duration >= 0.45) {
        totalEf += 1;
      }
    }

    const effectiveRounds = Math.max(1, roundsPlayed || totalLiveRounds);
    statsRows.push({
      steamid: sid,
      name: person.displayName || sid,
      rounds_played: roundsPlayed,
      kills: totalKills,
      deaths: totalDeaths,
      assists: totalAssists,
      headshots: totalHs,
      hs_percent: totalKills > 0 ? Math.round((totalHs / totalKills) * 100) : 0,
      dmg: Math.round(totalDmg),
      adr: Math.round((totalDmg / effectiveRounds) * 10) / 10,
      utility_damage: Math.round(totalUd),
      enemies_flashed: totalEf,
      mvps: mvpCounts.get(sid) || 0,
      opening_kills: totalOpen,
      trade_kills: totalTrade,
      flash_assists: totalFlashAssists,
      kast: Math.round((kastRounds / effectiveRounds) * 100),
    });
  }

  emitProgress('generating', 25, 'در حال ساخت فایل جامع مسابقه (match.json) و فایل خام (raw.json)...');

  const datasets = {
    players: Array.from(playerMap.values()).map((p) => ({
      steamid: p.steamid,
      name: p.displayName || p.steamid,
      side: p.sidesSeen[0] || null,
    })),
    stats: statsRows,
    rounds,
    kills,
    damages,
    kill_assists: killAssists,
    blinds,
    shots,
    bomb,
    fires,
    smokes,
    grenades,
  };

  const statBySid = new Map(statsRows.map((s) => [s.steamid, s]));
  const roundObjects = rounds.map((r) => {
    const rEvs = (roundEventsByNum.get(r.round_num) || []).sort((a, b) => num(a.tick) - num(b.tick));
    const roundPlayers = Array.from(playerMap.values()).map((person) => {
      const c = perRoundStats.get(`${r.round_num}:${person.steamid}`) || {};
      let side = roundTickSideLookup.get(`${r.round_num}:${person.steamid}`) || null;
      if (!side) {
        for (const ev of rEvs) {
          if (ev.attacker_id === `steam:${person.steamid}` && ev.attacker_side) {
            side = ev.attacker_side;
            break;
          }
          if (ev.victim_id === `steam:${person.steamid}` && ev.victim_side) {
            side = ev.victim_side;
            break;
          }
        }
      }
      if (!side) {
        const sMatch = shots.find((s) => s.round_num === r.round_num && s.steamid === person.steamid && s.side);
        if (sMatch) side = sMatch.side;
      }
      return {
        player_id: `steam:${person.steamid}`,
        steamid: person.steamid,
        name: person.displayName || person.steamid,
        side,
        observation_status: (side || Object.keys(c).length) ? 'events_observed' : 'no_player_event_observed',
        stats: c,
      };
    });

    const duration = tickRate ? Math.max(0, num(r.official_end_tick) - num(r.freeze_end_tick)) / tickRate : null;
    return {
      round_number: r.round_num,
      ticks: { start: r.start_tick, live_start: r.freeze_end_tick, end: r.official_end_tick },
      duration_seconds_live: duration != null ? Math.round(duration * 1000) / 1000 : null,
      result: {
        winner_side: r.winner_side,
        winner_side_raw: r.winner,
        winner_value: r.winner,
        reason: r.reason_name || r.reason,
        is_knife_round: Boolean(r.is_knife_round),
      },
      economy_by_side: [],
      players: roundPlayers,
      timeline: rEvs,
    };
  });

  const timeline = [];
  for (const rObj of roundObjects) {
    for (const ev of rObj.timeline) {
      timeline.push({ round_number: rObj.round_number, ...ev });
    }
  }

  const playersOut = Array.from(playerMap.values())
    .map((person) => {
      const agg = statBySid.get(person.steamid) || null;
      return {
        player_id: `steam:${person.steamid}`,
        steamid: person.steamid,
        names_seen: person.namesSeen,
        display_name: person.displayName || person.namesSeen[0] || person.steamid,
        sides_seen: person.sidesSeen,
        site_player_id: null,
        identity_match_status: 'unmatched',
        rounds_played_from_decoder: agg ? agg.rounds_played : null,
        match_aggregate_from_decoder: agg,
        rounds: roundObjects.map((r) => {
          const rp = r.players.find((p) => p.steamid === person.steamid);
          return {
            round_number: r.round_number,
            side: rp?.side || null,
            stats: rp?.stats || {},
          };
        }),
      };
    })
    .sort((a, b) => String(a.display_name || '').localeCompare(String(b.display_name || '')) || a.steamid.localeCompare(b.steamid));

  const ctWins = rounds.filter((r) => !r.is_knife_round && r.winner_side === 'CT').length;
  const tWins = rounds.filter((r) => !r.is_knife_round && r.winner_side === 'T').length;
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
    playersOut,
    roundObjects,
    timeline,
    ctWins,
    tWins,
    warnings,
    nowIso,
    parserVersion,
    elapsedSeconds: Math.round(((Date.now() - started) / 1000) * 100) / 100,
  };
}

async function runPipeline({ inputPath, demOutPath, outDir, isCompressed }) {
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

  const parsed = computeDemoDossierAndRaw(demToParse);
  const demStat = await fs.promises.stat(demToParse);
  const demSha = await sha256File(demToParse);
  const demBaseName = path.basename(demToParse);
  const stem = path.basename(demToParse, path.extname(demToParse));
  const groupKey = crypto.createHash('sha256').update(demToParse).digest('hex').slice(0, 10);

  const rawTarget = path.join(outResolved, `${stem}-${groupKey}.raw.json`);
  const matchTarget = path.join(outResolved, `${stem}-${groupKey}.match.json`);
  const reportTarget = path.join(outResolved, 'extraction-report.json');

  const sourceFiles = [
    {
      file_name: demBaseName,
      file_size_bytes: demStat.size,
      sha256: demSha,
    },
  ];

  const rawPayload = {
    contract: CONTRACT,
    contract_version: CONTRACT_VERSION,
    extraction: {
      tool: 'cs2-demo-extractor-node',
      tool_version: TOOL_VERSION,
      decoder: 'demoparser2',
      decoder_version: parsed.parserVersion,
      extracted_at_utc: parsed.nowIso,
      source_files: sourceFiles,
      multipart_recording: false,
      dataset_names_requested: Object.keys(parsed.datasets),
      snapshot_sampling_seconds: null,
      warnings: parsed.warnings,
    },
    demo: {
      header: parsed.header,
      part_headers: [parsed.header],
      tick_rate: parsed.tickRate,
      datasets: parsed.datasets,
      dataset_categories: {
        roster_and_player_stats: ['players', 'stats'],
        rounds_and_objectives: ['rounds', 'bomb'],
        combat_events: ['kills', 'damages', 'kill_assists', 'shots'],
        utility_events: ['grenades', 'fires', 'smokes', 'blinds'],
        raw_game_events: Object.keys(parsed.eventTables),
      },
      events: {
        names: Object.keys(parsed.eventTables),
        counts: parsed.eventCounts,
        tables: parsed.eventTables,
      },
      snapshots: null,
    },
  };

  emitProgress('generating', 55, 'در حال ذخیره فایل خام دسته‌بندی‌شده (raw.json)...');
  await writeJsonAtomic(rawTarget, rawPayload);
  const rawStat = await fs.promises.stat(rawTarget);
  const rawSha = await sha256File(rawTarget);

  emitProgress('generating', 80, 'در حال ذخیره فایل مرجع مسابقه (match.json)...');
  const dossier = {
    contract: 'cs2-match-dossier',
    contract_version: '2.0.0',
    provenance: {
      tool: 'cs2-demo-extractor-node',
      tool_version: TOOL_VERSION,
      decoder: 'demoparser2',
      decoder_version: parsed.parserVersion,
      extracted_at_utc: parsed.nowIso,
      source_files: sourceFiles,
      raw_archive: {
        file_name: path.basename(rawTarget),
        sha256: rawSha,
        file_size_bytes: rawStat.size,
      },
      calculation_policy: 'Deterministic aggregation via native Rust demoparser2 in Node.js.',
    },
    match: {
      map_name: parsed.header?.map_name || null,
      tick_rate: parsed.tickRate,
      playback_ticks: parsed.header?.playback_ticks ?? null,
      playback_time_seconds: parsed.header?.playback_time ?? null,
      round_count: parsed.roundObjects.length,
      rounds_won_by_round_end_side: { CT: parsed.ctWins, T: parsed.tWins },
      team_identity: 'unresolved_from_demo_alone',
      team_score: null,
      site_match_id: null,
      header: parsed.header,
    },
    summary: {
      rounds_recorded: parsed.roundObjects.length,
      rounds_with_winner: parsed.ctWins + parsed.tWins,
      rounds_without_winner: Math.max(0, parsed.roundObjects.length - (parsed.ctWins + parsed.tWins)),
      score_by_side: { CT: parsed.ctWins, T: parsed.tWins },
      player_count: parsed.playersOut.length,
      event_counts: {
        kill_events: parsed.datasets.kills.length,
        damage_records: parsed.datasets.damages.length,
        bomb_events: parsed.datasets.bomb.length,
        blind_events: parsed.datasets.blinds.length,
      },
    },
    players: parsed.playersOut,
    rounds: parsed.roundObjects,
    event_timeline: parsed.timeline,
    coverage: {
      dataset_record_counts: Object.fromEntries(
        Object.entries(parsed.datasets).map(([k, v]) => [k, Array.isArray(v) ? v.length : null])
      ),
      generic_event_types: Object.keys(parsed.eventTables).length,
      warnings: parsed.warnings,
      unmapped_players: parsed.playersOut.length,
    },
    raw_archive_reference: {
      file_name: path.basename(rawTarget),
      sha256: rawSha,
    },
  };

  await writeJsonAtomic(matchTarget, dossier);

  const report = {
    source_files: [demBaseName],
    map_name: parsed.header?.map_name || null,
    decoder: `demoparser2 ${parsed.parserVersion}`,
    dataset_record_counts: dossier.coverage.dataset_record_counts,
    event_types: Object.keys(parsed.eventTables).length,
    event_rows: parsed.datasets.kills.length + parsed.datasets.damages.length,
    snapshot_rows: 0,
    warnings: parsed.warnings,
    elapsed_seconds: parsed.elapsedSeconds,
    raw_archive_file: path.basename(rawTarget),
    match_dossier_file: path.basename(matchTarget),
  };

  await writeJsonAtomic(reportTarget, {
    contract: CONTRACT,
    contract_version: CONTRACT_VERSION,
    created_at: parsed.nowIso,
    processed: 1,
    failed: 0,
    results: [report],
  });

  emitProgress('generating', 100, 'فایل‌های تحلیلی match و raw با موفقیت آماده شدند.');
}

async function mainCli() {
  const argv = process.argv.slice(2);
  let inputPath = '';
  let demOutPath = '';
  let outDir = '';
  let isCompressed = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dem-out') demOutPath = argv[++i] || '';
    else if (arg === '--out') outDir = argv[++i] || '';
    else if (arg === '--bz2') isCompressed = true;
    else if (!arg.startsWith('--') && !inputPath) inputPath = arg;
  }

  if (!inputPath || !demOutPath || !outDir) {
    process.stderr.write('PIPELINE_ERROR:Missing required pipeline arguments.\n');
    process.exit(2);
  }

  try {
    await runPipeline({ inputPath, demOutPath, outDir, isCompressed });
  } catch (err) {
    process.stderr.write(`PIPELINE_ERROR:${err?.message || String(err)}\n`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}` || path.basename(process.argv[1] || '') === 'node_pipeline.mjs') {
  void mainCli();
}
