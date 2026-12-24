import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const MMR1_MAGIC = 'MMR1';
export const MMR1_MAGIC_BYTES = Object.freeze([0x4d, 0x4d, 0x52, 0x31]);
export const MMR1_VERSION = 1;
export const MMR1_HEADER_BYTES = 32;
export const MMR1_MAX_PLAYERS = 16;
export const MMR1_MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024; // 64 MB anti-bomb ceiling
export const MMR1_DEFAULT_QUANTIZATION = 0.25;
export const MMR1_DEFAULT_FILENAME = 'replay.bin.gz';

// Header flags (uint32)
export const MMR1_FLAG_ADAPTIVE_HZ = 1 << 0;
export const MMR1_FLAG_HAS_WEAPON_ID = 1 << 1;
export const MMR1_FLAG_HAS_ECONOMY = 1 << 2;
export const MMR1_FLAG_HAS_ARMOR = 1 << 3;

// Per-player delta field flags (uint16 varint)
const P_DX = 1 << 0;
const P_DY = 1 << 1;
const P_DZ = 1 << 2;
const P_DYAW = 1 << 3;
const P_DPITCH = 1 << 4;
const P_HEALTH = 1 << 5;
const P_ARMOR = 1 << 6;
const P_WEAPON = 1 << 7;
const P_MONEY = 1 << 8;
const P_EQUIP = 1 << 9;
const P_NULL_MASK = 1 << 10;
const P_STATE = 1 << 11;

// Per-player null-mask bits (uint16, 10 bits — 1 means field is explicitly null)
const N_X = 1 << 0;
const N_Y = 1 << 1;
const N_Z = 1 << 2;
const N_YAW = 1 << 3;
const N_PITCH = 1 << 4;
const N_HEALTH = 1 << 5;
const N_ARMOR = 1 << 6;
const N_WEAPON = 1 << 7;
const N_MONEY = 1 << 8;
const N_EQUIP = 1 << 9;

// Per-player state byte bits
const S_ALIVE_NULL = 1 << 0;
const S_SCOPED = 1 << 1;
const S_DUCKED = 1 << 2;
const S_HAS_C4 = 1 << 3;

const ALL_NULL_MASK = N_X | N_Y | N_Z | N_YAW | N_PITCH | N_HEALTH | N_ARMOR | N_WEAPON | N_MONEY | N_EQUIP;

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

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

class ByteWriter {
  constructor(initialCapacity = 4096) {
    this.buf = new Uint8Array(Math.max(64, initialCapacity));
    this.pos = 0;
  }

  ensure(extra) {
    const needed = this.pos + extra;
    if (needed <= this.buf.length) return;
    let nextLen = this.buf.length * 2;
    while (nextLen < needed) nextLen *= 2;
    const next = new Uint8Array(nextLen);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
  }

  writeU8(v) {
    this.ensure(1);
    this.buf[this.pos++] = v & 0xff;
  }

  writeU16LE(v) {
    this.ensure(2);
    const x = v & 0xffff;
    this.buf[this.pos++] = x & 0xff;
    this.buf[this.pos++] = (x >>> 8) & 0xff;
  }

  writeUvarint(rawVal) {
    let n = Math.trunc(Number(rawVal));
    if (!Number.isFinite(n) || n < 0) {
      throw new RangeError(`MMR1 uvarint expects non-negative safe integer, got ${rawVal}`);
    }
    // Use BigInt only for values exceeding 32-bit bitwise range
    if (n > 0x7fffffff) {
      let bn = BigInt(n);
      this.ensure(10);
      while (bn >= 0x80n) {
        this.buf[this.pos++] = Number((bn & 0x7fn) | 0x80n);
        bn >>= 7n;
      }
      this.buf[this.pos++] = Number(bn);
      return;
    }
    this.ensure(5);
    while (n >= 0x80) {
      this.buf[this.pos++] = (n & 0x7f) | 0x80;
      n >>>= 7;
    }
    this.buf[this.pos++] = n & 0x7f;
  }

  writeZigzagVarint(rawVal) {
    const n = Math.trunc(Number(rawVal));
    if (!Number.isFinite(n) || !Number.isSafeInteger(n)) {
      throw new RangeError(`MMR1 zigzag varint expects safe integer, got ${rawVal}`);
    }
    if (n >= -0x3fffffff && n <= 0x3fffffff) {
      const zz = ((n << 1) ^ (n >> 31)) >>> 0;
      this.writeUvarint(zz);
      return;
    }
    const bn = BigInt(n);
    const zz = bn >= 0n ? bn << 1n : ((-bn) << 1n) - 1n;
    let cur = zz;
    this.ensure(10);
    while (cur >= 0x80n) {
      this.buf[this.pos++] = Number((cur & 0x7fn) | 0x80n);
      cur >>= 7n;
    }
    this.buf[this.pos++] = Number(cur);
  }

  toUint8Array() {
    return this.buf.slice(0, this.pos);
  }
}

class ByteReader {
  constructor(bytes, startOffset = 0, endOffset = bytes.byteLength) {
    this.bytes = bytes;
    this.pos = startOffset;
    this.end = endOffset;
  }

  requireBytes(count) {
    if (this.pos + count > this.end) {
      throw new RangeError(`MMR1 truncated stream: need ${count} byte(s) at offset ${this.pos}, end=${this.end}`);
    }
  }

  readU8() {
    this.requireBytes(1);
    return this.bytes[this.pos++];
  }

  readU16LE() {
    this.requireBytes(2);
    const v = this.bytes[this.pos] | (this.bytes[this.pos + 1] << 8);
    this.pos += 2;
    return v;
  }

  readUvarint() {
    let shift = 0;
    let result = 0;
    let bigResult = null;
    for (let i = 0; i < 10; i++) {
      this.requireBytes(1);
      const b = this.bytes[this.pos++];
      if (bigResult !== null) {
        bigResult |= BigInt(b & 0x7f) << BigInt(shift);
        if ((b & 0x80) === 0) {
          const asNum = Number(bigResult);
          if (!Number.isSafeInteger(asNum)) {
            throw new RangeError('MMR1 uvarint exceeds safe integer range');
          }
          return asNum;
        }
      } else if (shift >= 28) {
        bigResult = BigInt(result) | (BigInt(b & 0x7f) << BigInt(shift));
        if ((b & 0x80) === 0) {
          const asNum = Number(bigResult);
          if (!Number.isSafeInteger(asNum)) {
            throw new RangeError('MMR1 uvarint exceeds safe integer range');
          }
          return asNum;
        }
      } else {
        result |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) {
          return result >>> 0;
        }
      }
      shift += 7;
    }
    throw new RangeError('MMR1 malformed varint (>10 bytes)');
  }

  readZigzagVarint() {
    let shift = 0;
    let zz = 0n;
    for (let i = 0; i < 10; i++) {
      this.requireBytes(1);
      const b = this.bytes[this.pos++];
      zz |= BigInt(b & 0x7f) << BigInt(shift);
      if ((b & 0x80) === 0) {
        const decoded = (zz & 1n) === 0n ? (zz >> 1n) : -((zz >> 1n) + 1n);
        const asNum = Number(decoded);
        if (!Number.isSafeInteger(asNum)) {
          throw new RangeError('MMR1 zigzag varint exceeds safe integer range');
        }
        return asNum;
      }
      shift += 7;
    }
    throw new RangeError('MMR1 malformed zigzag varint (>10 bytes)');
  }
}

function intOrNull(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

function createEmptyPrevState() {
  return {
    x_q: null,
    y_q: null,
    z_q: null,
    yaw_tenths: null,
    pitch_tenths: null,
    health: null,
    armor: null,
    weapon_idx: 0, // 0 => null
    money: null,
    equipment_value: null,
    null_mask: ALL_NULL_MASK,
    alive: null,
    scoped: false,
    ducked: false,
    has_c4: false,
  };
}

function computeNullMask(row) {
  let mask = 0;
  if (row.x_q === null) mask |= N_X;
  if (row.y_q === null) mask |= N_Y;
  if (row.z_q === null) mask |= N_Z;
  if (row.yaw_tenths === null) mask |= N_YAW;
  if (row.pitch_tenths === null) mask |= N_PITCH;
  if (row.health === null) mask |= N_HEALTH;
  if (row.armor === null) mask |= N_ARMOR;
  if (row.weapon_idx === 0) mask |= N_WEAPON;
  if (row.money === null) mask |= N_MONEY;
  if (row.equipment_value === null) mask |= N_EQUIP;
  return mask;
}

function packStateByte(row) {
  let s = 0;
  if (row.alive === null) s |= S_ALIVE_NULL;
  if (row.scoped) s |= S_SCOPED;
  if (row.ducked) s |= S_DUCKED;
  if (row.has_c4) s |= S_HAS_C4;
  return s;
}

function normalizeInputRounds(input) {
  if (!input) return { rounds: [], quantization: MMR1_DEFAULT_QUANTIZATION, tickrate: 64, adaptiveHz: false, tickTiers: null };
  if (Array.isArray(input)) {
    return { rounds: input, quantization: MMR1_DEFAULT_QUANTIZATION, tickrate: 64, adaptiveHz: false, tickTiers: null };
  }
  const rounds = Array.isArray(input.rounds) ? input.rounds : [];
  const quantization = Number.isFinite(Number(input?.coordinate_system?.quantization_game_units)) &&
    Number(input.coordinate_system.quantization_game_units) > 0
    ? Number(input.coordinate_system.quantization_game_units)
    : MMR1_DEFAULT_QUANTIZATION;
  let tickrate = 64;
  let adaptiveHz = false;
  for (const r of rounds) {
    const first = Array.isArray(r?.snapshots_by_player) ? r.snapshots_by_player[0] : null;
    if (first?.sampling?.adaptive_hz === true) {
      adaptiveHz = true;
      break;
    }
  }
  if (Number.isFinite(Number(input.tickrate)) && Number(input.tickrate) > 0) {
    tickrate = Number(input.tickrate);
  }
  return { rounds, quantization, tickrate, adaptiveHz, tickTiers: null };
}

/**
 * Encodes deep.json rounds (or an explicit array of round objects with snapshots_by_player)
 * into a compact little-endian MMR1 binary buffer.
 */
export function encodeMmr1Binary(input, options = {}) {
  const norm = normalizeInputRounds(input);
  const quantization = Number.isFinite(Number(options.quantization)) && Number(options.quantization) > 0
    ? Number(options.quantization)
    : norm.quantization;
  const tickrate = Math.max(1, Math.min(512, Math.round(Number(options.tickrate) || norm.tickrate || 64)));
  const tickTiers = options.tickTiers instanceof Map ? options.tickTiers : norm.tickTiers;

  let adaptiveHz = typeof options.adaptiveHz === 'boolean' ? options.adaptiveHz : norm.adaptiveHz;
  let hasWeaponId = false;
  let hasEconomy = false;
  let hasArmor = false;

  const playerIdSet = new Set();
  const weaponSet = new Set();
  const roundEntries = [];

  for (const r of norm.rounds) {
    if (!r || r.phase === 'knife') continue;
    const snaps = Array.isArray(r.snapshots_by_player) ? r.snapshots_by_player : [];
    if (!snaps.length) continue;
    const rn = intOrNull(r.round_number ?? r.round_num);
    if (rn == null || rn < 0) continue;

    const frameMap = new Map();
    for (const ps of snaps) {
      const pid = String(ps?.player_id || '').trim();
      if (!pid) continue;
      if (ps?.sampling?.adaptive_hz === true) adaptiveHz = true;
      const rows = Array.isArray(ps?.rows) ? ps.rows : [];
      if (!rows.length) continue;
      playerIdSet.add(pid);

      for (const tuple of rows) {
        if (!Array.isArray(tuple) || tuple.length < 12) continue;
        const tk = intOrNull(tuple[0]);
        if (tk == null || tk < 0) continue;
        const wStr = tuple[9] != null && String(tuple[9]).trim() !== '' ? String(tuple[9]).trim() : null;
        if (wStr) {
          hasWeaponId = true;
          weaponSet.add(wStr);
        }
        const armorVal = intOrNull(tuple[7]);
        const moneyVal = intOrNull(tuple[10]);
        const equipVal = intOrNull(tuple[11]);
        if (armorVal !== null) hasArmor = true;
        if (moneyVal !== null || equipVal !== null) hasEconomy = true;

        const aliveRaw = tuple[8];
        const alive = typeof aliveRaw === 'boolean' ? aliveRaw : null;

        let byPid = frameMap.get(tk);
        if (!byPid) {
          byPid = new Map();
          frameMap.set(tk, byPid);
        }
        byPid.set(pid, {
          tick: tk,
          x_q: intOrNull(tuple[1]),
          y_q: intOrNull(tuple[2]),
          z_q: intOrNull(tuple[3]),
          yaw_tenths: intOrNull(tuple[4]),
          pitch_tenths: intOrNull(tuple[5]),
          health: intOrNull(tuple[6]),
          armor: armorVal,
          alive,
          weapon: wStr,
          money: moneyVal,
          equipment_value: equipVal,
          scoped: false,
          ducked: false,
          has_c4: false,
        });
      }
    }

    if (frameMap.size > 0) {
      const sortedTicks = Array.from(frameMap.keys()).sort((a, b) => a - b);
      roundEntries.push({
        round_number: rn,
        ticks: sortedTicks,
        frameMap,
      });
    }
  }

  roundEntries.sort((a, b) => a.round_number - b.round_number);

  const playerIds = Array.from(playerIdSet).sort((a, b) => a.localeCompare(b));
  if (playerIds.length > MMR1_MAX_PLAYERS) {
    throw new RangeError(`MMR1 supports at most ${MMR1_MAX_PLAYERS} players, got ${playerIds.length}`);
  }
  const weaponDict = Array.from(weaponSet).sort((a, b) => a.localeCompare(b));
  const weaponIndex = new Map();
  weaponDict.forEach((w, idx) => weaponIndex.set(w, idx + 1)); // 1-based; 0 = null

  const payloadWriter = new ByteWriter(8192);
  const roundMeta = [];
  let totalFrames = 0;
  let totalPlayerSamples = 0;
  let combatBurstFrames = 0;

  for (const re of roundEntries) {
    const byteOffset = payloadWriter.pos;
    const prevByPlayer = Array.from({ length: playerIds.length }, () => createEmptyPrevState());
    let prevTick = 0;
    let roundCombatFrames = 0;

    for (let fIdx = 0; fIdx < re.ticks.length; fIdx++) {
      const tk = re.ticks[fIdx];
      const deltaTick = fIdx === 0 ? tk : (tk - prevTick);
      prevTick = tk;
      const byPid = re.frameMap.get(tk);

      const nextDeltaTick = (fIdx + 1 < re.ticks.length) ? (re.ticks[fIdx + 1] - tk) : null;
      if (tickTiers) {
        if (tickTiers.get(tk) === 'combat') roundCombatFrames += 1;
      } else if (adaptiveHz && ((fIdx > 0 && deltaTick === 1) || nextDeltaTick === 1)) {
        roundCombatFrames += 1;
      }

      let aliveBitmask = 0;
      let presentBitmask = 0;
      const presentEntries = [];
      for (let pIdx = 0; pIdx < playerIds.length; pIdx++) {
        const rec = byPid.get(playerIds[pIdx]);
        if (!rec) continue;
        presentBitmask |= (1 << pIdx);
        if (rec.alive === true) aliveBitmask |= (1 << pIdx);
        presentEntries.push({ pIdx, rec });
      }

      payloadWriter.writeUvarint(deltaTick);
      payloadWriter.writeU16LE(aliveBitmask);
      payloadWriter.writeU16LE(presentBitmask);

      for (const { pIdx, rec } of presentEntries) {
        const prev = prevByPlayer[pIdx];
        const weaponIdx = rec.weapon ? (weaponIndex.get(rec.weapon) || 0) : 0;
        const row = {
          x_q: rec.x_q,
          y_q: rec.y_q,
          z_q: rec.z_q,
          yaw_tenths: rec.yaw_tenths,
          pitch_tenths: rec.pitch_tenths,
          health: rec.health,
          armor: rec.armor,
          weapon_idx: weaponIdx,
          money: rec.money,
          equipment_value: rec.equipment_value,
          alive: rec.alive,
          scoped: rec.scoped,
          ducked: rec.ducked,
          has_c4: rec.has_c4,
        };
        const nullMask = computeNullMask(row);
        const stateByte = packStateByte(row);
        const prevStateByte = packStateByte(prev);

        let flagsDelta = 0;
        if (nullMask !== prev.null_mask) flagsDelta |= P_NULL_MASK;
        if (stateByte !== prevStateByte) flagsDelta |= P_STATE;
        if (row.x_q !== null && row.x_q !== prev.x_q) flagsDelta |= P_DX;
        if (row.y_q !== null && row.y_q !== prev.y_q) flagsDelta |= P_DY;
        if (row.z_q !== null && row.z_q !== prev.z_q) flagsDelta |= P_DZ;
        if (row.yaw_tenths !== null && row.yaw_tenths !== prev.yaw_tenths) flagsDelta |= P_DYAW;
        if (row.pitch_tenths !== null && row.pitch_tenths !== prev.pitch_tenths) flagsDelta |= P_DPITCH;
        if (row.health !== null && row.health !== prev.health) flagsDelta |= P_HEALTH;
        if (row.armor !== null && row.armor !== prev.armor) flagsDelta |= P_ARMOR;
        if (row.weapon_idx !== 0 && row.weapon_idx !== prev.weapon_idx) flagsDelta |= P_WEAPON;
        if (row.money !== null && row.money !== prev.money) flagsDelta |= P_MONEY;
        if (row.equipment_value !== null && row.equipment_value !== prev.equipment_value) flagsDelta |= P_EQUIP;

        payloadWriter.writeUvarint(flagsDelta);
        if (flagsDelta & P_NULL_MASK) payloadWriter.writeU16LE(nullMask);
        if (flagsDelta & P_STATE) payloadWriter.writeU8(stateByte);
        if (flagsDelta & P_DX) payloadWriter.writeZigzagVarint(prev.x_q === null ? row.x_q : (row.x_q - prev.x_q));
        if (flagsDelta & P_DY) payloadWriter.writeZigzagVarint(prev.y_q === null ? row.y_q : (row.y_q - prev.y_q));
        if (flagsDelta & P_DZ) payloadWriter.writeZigzagVarint(prev.z_q === null ? row.z_q : (row.z_q - prev.z_q));
        if (flagsDelta & P_DYAW) payloadWriter.writeZigzagVarint(prev.yaw_tenths === null ? row.yaw_tenths : (row.yaw_tenths - prev.yaw_tenths));
        if (flagsDelta & P_DPITCH) payloadWriter.writeZigzagVarint(prev.pitch_tenths === null ? row.pitch_tenths : (row.pitch_tenths - prev.pitch_tenths));
        if (flagsDelta & P_HEALTH) payloadWriter.writeZigzagVarint(row.health);
        if (flagsDelta & P_ARMOR) payloadWriter.writeZigzagVarint(row.armor);
        if (flagsDelta & P_WEAPON) payloadWriter.writeUvarint(row.weapon_idx);
        if (flagsDelta & P_MONEY) payloadWriter.writeZigzagVarint(row.money);
        if (flagsDelta & P_EQUIP) payloadWriter.writeZigzagVarint(row.equipment_value);

        prev.x_q = row.x_q;
        prev.y_q = row.y_q;
        prev.z_q = row.z_q;
        prev.yaw_tenths = row.yaw_tenths;
        prev.pitch_tenths = row.pitch_tenths;
        prev.health = row.health;
        prev.armor = row.armor;
        prev.weapon_idx = row.weapon_idx;
        prev.money = row.money;
        prev.equipment_value = row.equipment_value;
        prev.null_mask = nullMask;
        prev.alive = row.alive;
        prev.scoped = row.scoped;
        prev.ducked = row.ducked;
        prev.has_c4 = row.has_c4;

        totalPlayerSamples += 1;
      }
    }

    totalFrames += re.ticks.length;
    combatBurstFrames += roundCombatFrames;
    roundMeta.push({
      round_number: re.round_number,
      start_tick: re.ticks[0],
      end_tick: re.ticks[re.ticks.length - 1],
      frame_count: re.ticks.length,
      byte_offset: byteOffset,
      ...(roundCombatFrames > 0 ? { combat_frames: roundCombatFrames } : {}),
    });
  }

  let flags = 0;
  if (adaptiveHz) flags |= MMR1_FLAG_ADAPTIVE_HZ;
  if (hasWeaponId) flags |= MMR1_FLAG_HAS_WEAPON_ID;
  if (hasEconomy) flags |= MMR1_FLAG_HAS_ECONOMY;
  if (hasArmor) flags |= MMR1_FLAG_HAS_ARMOR;

  const metadataObj = {
    q: quantization,
    playerIds,
    weaponDict,
    rounds: roundMeta,
  };
  const metadataBytes = textEncoder.encode(JSON.stringify(metadataObj));
  const payloadBytes = payloadWriter.toUint8Array();

  const totalLen = MMR1_HEADER_BYTES + metadataBytes.byteLength + payloadBytes.byteLength;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  // 32-byte Little-Endian Header
  out[0] = MMR1_MAGIC_BYTES[0];
  out[1] = MMR1_MAGIC_BYTES[1];
  out[2] = MMR1_MAGIC_BYTES[2];
  out[3] = MMR1_MAGIC_BYTES[3];
  view.setUint16(4, MMR1_VERSION, true);
  view.setUint16(6, tickrate, true);
  view.setUint16(8, roundMeta.length, true);
  view.setUint16(10, playerIds.length, true);
  view.setUint32(12, flags >>> 0, true);
  view.setUint32(16, metadataBytes.byteLength >>> 0, true);
  // Bytes 20..31 remain zero (reserved)

  out.set(metadataBytes, MMR1_HEADER_BYTES);
  out.set(payloadBytes, MMR1_HEADER_BYTES + metadataBytes.byteLength);

  return {
    binary: out,
    header: {
      magic: MMR1_MAGIC,
      version: MMR1_VERSION,
      tickrate,
      roundCount: roundMeta.length,
      playerCount: playerIds.length,
      flags,
      adaptiveHz,
      hasWeaponId,
      hasEconomy,
      hasArmor,
      metadataLength: metadataBytes.byteLength,
    },
    metadata: metadataObj,
    stats: {
      uncompressedBytes: totalLen,
      metadataBytes: metadataBytes.byteLength,
      payloadBytes: payloadBytes.byteLength,
      roundCount: roundMeta.length,
      playerCount: playerIds.length,
      frameCount: totalFrames,
      playerSampleCount: totalPlayerSamples,
      combatBurstFrames,
    },
  };
}

/**
 * Decodes an uncompressed MMR1 Uint8Array back into lossless 12-column snapshots_by_player rounds.
 * Pure JS (zero Node APIs) so browser decoders can share this exact structure.
 */
export function decodeMmr1Binary(inputBytes) {
  const bytes = inputBytes instanceof Uint8Array
    ? inputBytes
    : (ArrayBuffer.isView(inputBytes)
        ? new Uint8Array(inputBytes.buffer, inputBytes.byteOffset, inputBytes.byteLength)
        : (inputBytes instanceof ArrayBuffer ? new Uint8Array(inputBytes) : null));

  if (!bytes || bytes.byteLength < MMR1_HEADER_BYTES) {
    throw new RangeError('MMR1 invalid input: buffer shorter than 32-byte header');
  }
  if (
    bytes[0] !== MMR1_MAGIC_BYTES[0] ||
    bytes[1] !== MMR1_MAGIC_BYTES[1] ||
    bytes[2] !== MMR1_MAGIC_BYTES[2] ||
    bytes[3] !== MMR1_MAGIC_BYTES[3]
  ) {
    throw new Error('MMR1 invalid magic header');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  if (version !== MMR1_VERSION) {
    throw new Error(`MMR1 unsupported version: ${version}`);
  }
  const tickrate = view.getUint16(6, true);
  const roundCount = view.getUint16(8, true);
  const playerCount = view.getUint16(10, true);
  const flags = view.getUint32(12, true);
  const metadataLength = view.getUint32(16, true);

  if (playerCount > MMR1_MAX_PLAYERS) {
    throw new RangeError(`MMR1 invalid playerCount: ${playerCount}`);
  }
  const metaStart = MMR1_HEADER_BYTES;
  const metaEnd = metaStart + metadataLength;
  if (metaEnd > bytes.byteLength) {
    throw new RangeError(`MMR1 truncated metadata block: need ${metadataLength} byte(s)`);
  }

  const metadata = JSON.parse(textDecoder.decode(bytes.subarray(metaStart, metaEnd)));
  const playerIds = Array.isArray(metadata?.playerIds) ? metadata.playerIds : [];
  const weaponDict = Array.isArray(metadata?.weaponDict) ? metadata.weaponDict : [];
  const roundMetaList = Array.isArray(metadata?.rounds) ? metadata.rounds : [];
  const quantization = Number.isFinite(Number(metadata?.q)) && Number(metadata.q) > 0
    ? Number(metadata.q)
    : MMR1_DEFAULT_QUANTIZATION;

  if (playerIds.length !== playerCount) {
    throw new Error(`MMR1 header/metadata playerCount mismatch: ${playerCount} vs ${playerIds.length}`);
  }
  if (roundMetaList.length !== roundCount) {
    throw new Error(`MMR1 header/metadata roundCount mismatch: ${roundCount} vs ${roundMetaList.length}`);
  }

  const adaptiveHz = Boolean(flags & MMR1_FLAG_ADAPTIVE_HZ);
  const payloadBase = metaEnd;
  const decodedRounds = [];
  let totalFrames = 0;
  let totalPlayerSamples = 0;

  for (let rIdx = 0; rIdx < roundMetaList.length; rIdx++) {
    const rm = roundMetaList[rIdx];
    const startOffset = payloadBase + (Number(rm.byte_offset) || 0);
    const nextMeta = roundMetaList[rIdx + 1];
    const endOffset = nextMeta
      ? payloadBase + (Number(nextMeta.byte_offset) || 0)
      : bytes.byteLength;
    if (startOffset < payloadBase || startOffset > bytes.byteLength || endOffset < startOffset || endOffset > bytes.byteLength) {
      throw new RangeError(`MMR1 invalid round byte_offset for round ${rm?.round_number}`);
    }

    const reader = new ByteReader(bytes, startOffset, endOffset);
    const prevByPlayer = Array.from({ length: playerCount }, () => createEmptyPrevState());
    const rowsByPlayer = Array.from({ length: playerCount }, () => []);
    const frameCount = Math.max(0, Math.trunc(Number(rm.frame_count) || 0));
    let prevTick = 0;

    for (let fIdx = 0; fIdx < frameCount; fIdx++) {
      const deltaTick = reader.readUvarint();
      const tick = fIdx === 0 ? deltaTick : (prevTick + deltaTick);
      prevTick = tick;

      const aliveBitmask = reader.readU16LE();
      const presentBitmask = reader.readU16LE();

      for (let pIdx = 0; pIdx < playerCount; pIdx++) {
        if ((presentBitmask & (1 << pIdx)) === 0) continue;
        const prev = prevByPlayer[pIdx];
        const flagsDelta = reader.readUvarint();

        const nullMask = (flagsDelta & P_NULL_MASK) ? reader.readU16LE() : prev.null_mask;
        const stateByte = (flagsDelta & P_STATE) ? reader.readU8() : packStateByte(prev);

        let x_q = (nullMask & N_X) ? null : prev.x_q;
        let y_q = (nullMask & N_Y) ? null : prev.y_q;
        let z_q = (nullMask & N_Z) ? null : prev.z_q;
        let yaw_tenths = (nullMask & N_YAW) ? null : prev.yaw_tenths;
        let pitch_tenths = (nullMask & N_PITCH) ? null : prev.pitch_tenths;
        let health = (nullMask & N_HEALTH) ? null : prev.health;
        let armor = (nullMask & N_ARMOR) ? null : prev.armor;
        let weapon_idx = (nullMask & N_WEAPON) ? 0 : prev.weapon_idx;
        let money = (nullMask & N_MONEY) ? null : prev.money;
        let equipment_value = (nullMask & N_EQUIP) ? null : prev.equipment_value;

        if (flagsDelta & P_DX) {
          const dx = reader.readZigzagVarint();
          x_q = prev.x_q === null ? dx : (prev.x_q + dx);
        }
        if (flagsDelta & P_DY) {
          const dy = reader.readZigzagVarint();
          y_q = prev.y_q === null ? dy : (prev.y_q + dy);
        }
        if (flagsDelta & P_DZ) {
          const dz = reader.readZigzagVarint();
          z_q = prev.z_q === null ? dz : (prev.z_q + dz);
        }
        if (flagsDelta & P_DYAW) {
          const dyaw = reader.readZigzagVarint();
          yaw_tenths = prev.yaw_tenths === null ? dyaw : (prev.yaw_tenths + dyaw);
        }
        if (flagsDelta & P_DPITCH) {
          const dpitch = reader.readZigzagVarint();
          pitch_tenths = prev.pitch_tenths === null ? dpitch : (prev.pitch_tenths + dpitch);
        }
        if (flagsDelta & P_HEALTH) health = reader.readZigzagVarint();
        if (flagsDelta & P_ARMOR) armor = reader.readZigzagVarint();
        if (flagsDelta & P_WEAPON) weapon_idx = reader.readUvarint();
        if (flagsDelta & P_MONEY) money = reader.readZigzagVarint();
        if (flagsDelta & P_EQUIP) equipment_value = reader.readZigzagVarint();

        const alive = (stateByte & S_ALIVE_NULL) ? null : Boolean(aliveBitmask & (1 << pIdx));
        const activeWeapon = weapon_idx > 0 ? (weaponDict[weapon_idx - 1] ?? null) : null;

        rowsByPlayer[pIdx].push([
          tick,
          x_q,
          y_q,
          z_q,
          yaw_tenths,
          pitch_tenths,
          health,
          armor,
          alive,
          activeWeapon,
          money,
          equipment_value,
        ]);

        prev.x_q = x_q;
        prev.y_q = y_q;
        prev.z_q = z_q;
        prev.yaw_tenths = yaw_tenths;
        prev.pitch_tenths = pitch_tenths;
        prev.health = health;
        prev.armor = armor;
        prev.weapon_idx = weapon_idx;
        prev.money = money;
        prev.equipment_value = equipment_value;
        prev.null_mask = nullMask;
        prev.alive = alive;
        prev.scoped = Boolean(stateByte & S_SCOPED);
        prev.ducked = Boolean(stateByte & S_DUCKED);
        prev.has_c4 = Boolean(stateByte & S_HAS_C4);

        totalPlayerSamples += 1;
      }
      totalFrames += 1;
    }

    const snapshots_by_player = [];
    for (let pIdx = 0; pIdx < playerCount; pIdx++) {
      if (!rowsByPlayer[pIdx].length) continue;
      snapshots_by_player.push({
        player_id: playerIds[pIdx],
        sampling: {
          base_interval_ticks: adaptiveHz ? 8 : 16,
          event_window_sampling: 'enabled',
          ...(adaptiveHz ? { adaptive_hz: true, combat_interval_ticks: 1 } : {}),
        },
        columns: [...REPLAY_SNAPSHOT_COLUMNS],
        rows: rowsByPlayer[pIdx],
      });
    }

    decodedRounds.push({
      round_number: rm.round_number,
      start_tick: rm.start_tick,
      end_tick: rm.end_tick,
      frame_count: frameCount,
      snapshots_by_player,
    });
  }

  return {
    header: {
      magic: MMR1_MAGIC,
      version,
      tickrate,
      roundCount,
      playerCount,
      flags,
      adaptiveHz,
      hasWeaponId: Boolean(flags & MMR1_FLAG_HAS_WEAPON_ID),
      hasEconomy: Boolean(flags & MMR1_FLAG_HAS_ECONOMY),
      hasArmor: Boolean(flags & MMR1_FLAG_HAS_ARMOR),
      metadataLength,
    },
    quantization,
    metadata,
    rounds: decodedRounds,
    stats: {
      roundCount,
      playerCount,
      frameCount: totalFrames,
      playerSampleCount: totalPlayerSamples,
    },
  };
}

/**
 * Encodes MMR1 binary and compresses with gzip, returning Buffer + schema-aligned replay_asset descriptor.
 */
export function encodeReplayToGzip(input, options = {}) {
  const fileName = String(options.fileName || MMR1_DEFAULT_FILENAME).trim() || MMR1_DEFAULT_FILENAME;
  const gzipLevel = Number.isFinite(Number(options.gzipLevel))
    ? Math.max(1, Math.min(9, Math.round(Number(options.gzipLevel))))
    : 6;
  const encoded = encodeMmr1Binary(input, options);
  const gzipBuffer = zlib.gzipSync(encoded.binary, { level: gzipLevel });
  const sha256 = crypto.createHash('sha256').update(gzipBuffer).digest('hex');

  const replayAsset = {
    file: fileName,
    format: 'mmr1',
    version: MMR1_VERSION,
    adaptive_hz: encoded.header.adaptiveHz,
    tickrate: encoded.header.tickrate,
    size_bytes: gzipBuffer.byteLength,
    uncompressed_bytes: encoded.binary.byteLength,
    sha256,
    frame_count: encoded.stats.frameCount,
    combat_burst_frames: encoded.stats.combatBurstFrames,
    round_count: encoded.stats.roundCount,
  };

  return {
    gzipBuffer,
    binary: encoded.binary,
    replayAsset,
    header: encoded.header,
    metadata: encoded.metadata,
    stats: {
      ...encoded.stats,
      compressedBytes: gzipBuffer.byteLength,
      compressionRatio: encoded.binary.byteLength > 0
        ? Math.round((encoded.binary.byteLength / gzipBuffer.byteLength) * 100) / 100
        : 0,
    },
  };
}

/**
 * Safely gunzips and decodes an MMR1 replay.bin.gz buffer with an anti-bomb maxOutputLength guard.
 */
export function decodeReplayFromGzip(gzipInput, options = {}) {
  const maxOutputLength = Math.max(
    MMR1_HEADER_BYTES,
    Math.min(256 * 1024 * 1024, Math.round(Number(options.maxOutputLength) || MMR1_MAX_DECOMPRESSED_BYTES))
  );
  const gzBuf = Buffer.isBuffer(gzipInput)
    ? gzipInput
    : (gzipInput instanceof Uint8Array
        ? Buffer.from(gzipInput.buffer, gzipInput.byteOffset, gzipInput.byteLength)
        : Buffer.from(gzipInput));
  const rawBuf = zlib.gunzipSync(gzBuf, { maxOutputLength });
  return decodeMmr1Binary(new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength));
}

/**
 * Strips snapshots_by_player from a deep.json object and attaches the replay_asset descriptor
 * to deep (and optionally overview) so deep.json stays slim (<1.5 MB target) while remaining schema-valid.
 */
export function stripSnapshotsForSlimDeep(deep, replayAsset, overview = null) {
  if (!deep || typeof deep !== 'object') return { beforeBytes: 0, afterBytes: 0, strippedRows: 0 };
  const beforeBytes = Buffer.byteLength(JSON.stringify(deep), 'utf8');
  let strippedRows = 0;

  if (Array.isArray(deep.rounds)) {
    for (const dr of deep.rounds) {
      if (!Array.isArray(dr?.snapshots_by_player)) continue;
      for (const ps of dr.snapshots_by_player) {
        if (Array.isArray(ps?.rows)) strippedRows += ps.rows.length;
      }
      dr.snapshots_by_player = [];
    }
  }

  deep.replay_asset = replayAsset ? { ...replayAsset } : null;
  if (deep.coverage?.snapshots && replayAsset) {
    deep.coverage.snapshots.status = replayAsset.frame_count > 0 ? 'complete' : 'unavailable';
    deep.coverage.snapshots.record_count = strippedRows;
    deep.coverage.snapshots.reason = `Frames offloaded to ${replayAsset.file} (${replayAsset.format} v${replayAsset.version}, ${replayAsset.frame_count} frames).`;
  }

  if (overview && typeof overview === 'object') {
    overview.replay_asset = replayAsset ? { ...replayAsset } : null;
    if (overview.provenance && typeof overview.provenance === 'object') {
      overview.provenance.replay_asset = replayAsset ? { ...replayAsset } : null;
    }
    if (overview.coverage?.player_positions && replayAsset) {
      overview.coverage.player_positions.status = replayAsset.frame_count > 0 ? 'available' : 'unavailable';
      overview.coverage.player_positions.record_count = strippedRows;
      overview.coverage.player_positions.reason = `Frames offloaded to ${replayAsset.file} (${replayAsset.format} v${replayAsset.version}).`;
    }
  }

  const afterBytes = Buffer.byteLength(JSON.stringify(deep), 'utf8');
  return {
    beforeBytes,
    afterBytes,
    savedBytes: Math.max(0, beforeBytes - afterBytes),
    strippedRows,
  };
}
