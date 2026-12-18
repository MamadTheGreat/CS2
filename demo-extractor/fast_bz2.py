#!/usr/bin/env python3
"""Multi-core parallel bzip2 (.bz2) decompressor with per-block CRC verification.

Uses CPython's GIL-free C libbz2 (stdlib ``bz2``) across all available CPU cores
by locating independent 48-bit bzip2 block headers (0x314159265359) at any bit
offset, wrapping each block with its own 32-bit CRC as a standalone valid bzip2
stream, and writing decompressed blocks sequentially with bounded memory.
Falls back automatically to single-threaded C libbz2 for small files or any
non-standard stream layout so output is always byte-for-byte exact.
"""
from __future__ import annotations

import bz2
import concurrent.futures
import json
import os
import sys
import time
from typing import Iterator

MAX_DECOMPRESSED_DEM_BYTES = 1024 * 1024 * 1024  # 1 GB guard
PARALLEL_THRESHOLD_BYTES = 2 * 1024 * 1024  # use multi-core for files >= 2 MB
SEQ_CHUNK_BYTES = 4 * 1024 * 1024  # 4 MB sequential read buffer
SCAN_CHUNK_BYTES = 8 * 1024 * 1024  # 8 MB header scan buffer
SCAN_OVERLAP_BYTES = 16

BLOCK_MAGIC_INT = 0x314159265359  # 48-bit pi magic
EOS_MAGIC_BYTES = bytes.fromhex("177245385090")  # 48-bit sqrt(pi) magic


def _build_shift_patterns() -> list[tuple[int, bytes, int, int, int]]:
    """Precompute (bit_shift, 4-byte aligned inner pattern, byte_delta, mask, shifted_magic)."""
    patterns: list[tuple[int, bytes, int, int, int]] = []
    # We shift the 48-bit magic right by bit_shift bits (0..7) so it spans bytes 0..6.
    # For each shift, bits [8..39] (4 whole bytes) sit at exact byte offset 1 (shift 0..7)
    # Wait: if a 48-bit value starts at bit offset `s` (0 = MSB of byte 0):
    #   bit layout across 7 bytes (56 bits): [s padding][48 magic bits][8-s padding]
    #   shifted_56 = BLOCK_MAGIC_INT << (8 - s)
    #   inner 4 full bytes are always bytes 1..4 of shifted_56 -> (shifted_56 >> 16) & 0xFFFFFFFF!
    mask_48 = (1 << 48) - 1
    for s in range(8):
        shifted_56 = BLOCK_MAGIC_INT << (8 - s)
        inner_4 = ((shifted_56 >> 16) & 0xFFFFFFFF).to_bytes(4, "big")
        patterns.append((s, inner_4, 1, mask_48, shifted_56))
    return patterns


_SHIFT_PATTERNS = _build_shift_patterns()


def emit_progress(stage_pct: float, detail: str = "") -> None:
    pct = max(0, min(100, int(round(stage_pct))))
    print(
        "PROGRESS:" + json.dumps({"stage": "decompressing", "stagePct": pct, "detail": detail}, ensure_ascii=False),
        flush=True,
    )


def _scan_block_starts(fd: int, total_size: int, default_level: int) -> list[tuple[int, int, int]]:
    """Return sorted list of unique (byte_offset, bit_offset, level_byte) block starts."""
    starts: list[tuple[int, int, int]] = []
    seen: set[tuple[int, int]] = set()
    # Record initial block if standard header present.
    pos = 0
    while pos < total_size:
        read_len = min(SCAN_CHUNK_BYTES + SCAN_OVERLAP_BYTES, total_size - pos)
        buf = os.pread(fd, read_len, pos)
        if len(buf) < 7:
            break
        # Limit hits to strictly inside the non-overlap window so duplicates don't occur.
        limit = min(len(buf) - 6, SCAN_CHUNK_BYTES)
        # First scan for concatenated byte-aligned stream headers ("BZh[1-9]" + 48-bit magic)
        # Note: block magic at s=0 is already covered below; we also inspect the 4 preceding bytes for BZh[1-9].
        for bit_shift, inner_4, delta, mask_48, _ in _SHIFT_PATTERNS:
            idx = 0
            while True:
                hit = buf.find(inner_4, idx, limit + 4)
                if hit < 0:
                    break
                start_rel = hit - delta
                idx = hit + 1
                if start_rel < 0 or start_rel + 7 > len(buf):
                    continue
                if start_rel >= limit:
                    continue
                # Verify exact 48 bits starting at (start_rel, bit_shift)
                raw7 = int.from_bytes(buf[start_rel : start_rel + 7], "big")
                val48 = (raw7 >> (8 - bit_shift)) & mask_48
                if val48 != BLOCK_MAGIC_INT:
                    continue
                abs_byte = pos + start_rel
                key = (abs_byte, bit_shift)
                if key in seen:
                    continue
                seen.add(key)
                lvl = default_level
                if bit_shift == 0 and start_rel >= 4:
                    prev4 = buf[start_rel - 4 : start_rel]
                    if prev4[0:3] == b"BZh" and 0x31 <= prev4[3] <= 0x39:
                        lvl = prev4[3]
                elif bit_shift == 0 and abs_byte >= 4 and start_rel < 4:
                    prev4 = os.pread(fd, 4, abs_byte - 4)
                    if len(prev4) == 4 and prev4[0:3] == b"BZh" and 0x31 <= prev4[3] <= 0x39:
                        lvl = prev4[3]
                starts.append((abs_byte, bit_shift, lvl))
        pos += SCAN_CHUNK_BYTES

    starts.sort(key=lambda x: (x[0], x[1]))
    # Filter impossible overlapping hits (a bzip2 block is at least ~14 bytes)
    filtered: list[tuple[int, int, int]] = []
    for item in starts:
        if not filtered or item[0] - filtered[-1][0] >= 12:
            filtered.append(item)
    return filtered


def _shift_bytes_left(raw: bytes, bit_shift: int) -> bytes:
    """Shift a byte buffer left by `bit_shift` bits (0..7) using fast C big-int ops."""
    if bit_shift == 0:
        return raw
    n = len(raw)
    if n == 0:
        return b""
    val = (int.from_bytes(raw, "big") << bit_shift)
    # Trim to exact length (drop the leading shifted-out bits and keep aligned bytes)
    # Because bit_shift is in 1..7, val fits in n+1 bytes; we want the lower n bytes of (val << 0) >> 0
    # Wait: MSB of original bit_shift becomes MSB of byte 0:
    # Original buffer represents n*8 bits. Shifting left by bit_shift moves bit[bit_shift] to MSB of byte 0
    # of an n-byte window (masking off the top `bit_shift` bits).
    return (val & ((1 << (n * 8)) - 1)).to_bytes(n, "big")


def _extract_block_crc(raw: bytes, bit_shift: int) -> int | None:
    """Extract the 32-bit block CRC located immediately after the 48-bit magic."""
    if len(raw) < 11:
        return None
    # Magic is 48 bits, CRC is next 32 bits -> total 80 bits (+ up to 7 shift bits = 87 bits -> 11 bytes)
    chunk_int = int.from_bytes(raw[:11], "big")
    total_bits = 11 * 8
    crc_shift = total_bits - bit_shift - 80
    if crc_shift < 0:
        return None
    return (chunk_int >> crc_shift) & 0xFFFFFFFF


def _decompress_single_block(fd: int, start_byte: int, bit_shift: int, end_byte: int, level_byte: int) -> bytes:
    """Decode one standalone bzip2 block via GIL-free C libbz2 and verify its CRC."""
    read_len = max(0, end_byte - start_byte)
    if read_len < 11:
        raise ValueError("Block slice too short")
    raw = os.pread(fd, read_len, start_byte)
    if len(raw) < read_len:
        raise ValueError("Short pread on block")

    # Trim trailing concatenated stream header ("BZh[1-9]") if present right before next block
    if read_len >= 15 and raw[-4:-1] == b"BZh" and 0x31 <= raw[-1] <= 0x39:
        raw = raw[:-4]

    block_crc = _extract_block_crc(raw, bit_shift)
    if block_crc is None:
        raise ValueError("Missing block CRC")

    aligned = _shift_bytes_left(raw, bit_shift)
    # Append EOS marker + block_crc (exact stream CRC for a 1-block stream)
    standalone = bytes([0x42, 0x5A, 0x68, level_byte]) + aligned + EOS_MAGIC_BYTES + block_crc.to_bytes(4, "big")
    # Note: because the last byte of `aligned` may contain trailing bits belonging to the next block,
    # libbz2 stops immediately at the exact bit where the current block's Huffman payload ends.
    # For a single-block stream, our appended EOS sits only after padding bits unless we test exact end,
    # so we use bz2.BZ2Decompressor().decompress(standalone) without forcing EOS CRC if trailing bits exist.
    dec = bz2.BZ2Decompressor()
    out = dec.decompress(standalone)
    if not out and not dec.eof:
        raise ValueError("Empty block output")
    return out


def _decompress_block_exact_bit(fd: int, start_byte: int, bit_shift: int, next_byte: int, next_bit: int, level_byte: int) -> bytes:
    """Decode one block with EXACT bit boundary `[start_byte:bit_shift .. next_byte:next_bit)`."""
    end_read = next_byte + (1 if next_bit > 0 else 0)
    # Ensure we grab all bits up to the exact start of the next block.
    read_len = max(0, end_read - start_byte)
    if read_len < 11:
        raise ValueError("Block slice too short")
    raw = os.pread(fd, read_len, start_byte)
    if len(raw) < read_len:
        raise ValueError("Short pread on block")

    total_bits_available = len(raw) * 8 - bit_shift
    exact_block_bits = (next_byte - start_byte) * 8 + (next_bit - bit_shift)
    # If next block starts a concatenated stream (`BZh[1-9]`), strip its 4-byte header AND EOS trailer (10 bytes).
    # We detect concatenated stream by checking `next_bit == 0` and 4 bytes preceding next_byte == `BZh[1-9]`.
    is_concat_next = False
    if next_bit == 0 and next_byte >= 4:
        prev4 = os.pread(fd, 4, next_byte - 4)
        if len(prev4) == 4 and prev4[0:3] == b"BZh" and 0x31 <= prev4[3] <= 0x39:
            is_concat_next = True

    if is_concat_next:
        stream_slice = raw[:-4]
        eos_bit_abs = _find_last_eos_bit_pos(stream_slice, bit_shift)
        if eos_bit_abs is None:
            raise ValueError("EOS marker not found before concatenated stream")
        block_crc = _extract_block_crc(stream_slice, bit_shift)
        if block_crc is None:
            raise ValueError("Missing block CRC before concatenated stream")
        exact_bits = eos_bit_abs - bit_shift
        drop_tail = len(stream_slice) * 8 - eos_bit_abs
        payload_int = (int.from_bytes(stream_slice, "big") >> drop_tail) & ((1 << exact_bits) - 1)
        eos_crc_int = (0x177245385090 << 32) | block_crc
        full_bits = exact_bits + 80
        pad_bits = (8 - (full_bits % 8)) % 8
        stream_bytes = (((payload_int << 80) | eos_crc_int) << pad_bits).to_bytes((full_bits + pad_bits) // 8, "big")
        dec = bz2.BZ2Decompressor()
        out = dec.decompress(bytes([0x42, 0x5A, 0x68, level_byte]) + stream_bytes)
        if not dec.eof:
            raise ValueError("Concatenated block did not reach EOF")
        return out

    # Non-concatenated next block: the exact bits `[0 .. exact_block_bits)` end right before the next 0x314159265359!
    block_crc = _extract_block_crc(raw, bit_shift)
    if block_crc is None:
        raise ValueError("Missing block CRC")

    # Build exact bit-packed block payload + 48-bit EOS + 32-bit CRC = `exact_block_bits + 80` bits.
    val = int.from_bytes(raw, "big")
    # Drop the leading `bit_shift` bits and the trailing `(total_bits_available - exact_block_bits)` bits.
    drop_tail = max(0, total_bits_available - exact_block_bits)
    payload_int = (val >> drop_tail) & ((1 << exact_block_bits) - 1)
    eos_crc_int = (0x177245385090 << 32) | block_crc
    full_bits = exact_block_bits + 80
    pad_bits = (8 - (full_bits % 8)) % 8
    stream_int = ((payload_int << 80) | eos_crc_int) << pad_bits
    stream_bytes = stream_int.to_bytes((full_bits + pad_bits) // 8, "big")

    standalone = bytes([0x42, 0x5A, 0x68, level_byte]) + stream_bytes
    dec = bz2.BZ2Decompressor()
    out = dec.decompress(standalone)
    if not dec.eof:
        raise ValueError("Standalone block did not verify EOS/CRC")
    return out


def _decompress_sequential(src_path: str, dst_path: str, total_size: int, emit: bool = True) -> int:
    """Fast single-threaded C libbz2 extraction with 4 MB buffers and throttled progress."""
    read_bytes = 0
    written_bytes = 0
    last_emit_pct = -1
    last_emit_ts = 0.0
    dec = bz2.BZ2Decompressor()

    with open(src_path, "rb", buffering=SEQ_CHUNK_BYTES) as fi, open(dst_path, "wb", buffering=SEQ_CHUNK_BYTES) as fo:
        while True:
            ch = fi.read(SEQ_CHUNK_BYTES)
            if not ch:
                break
            read_bytes += len(ch)
            pend = ch
            while pend:
                if dec.eof:
                    trailing = dec.unused_data
                    dec = bz2.BZ2Decompressor()
                    pend = trailing + pend
                    if not pend:
                        break
                out = dec.decompress(pend)
                if out:
                    written_bytes += len(out)
                    if written_bytes > MAX_DECOMPRESSED_DEM_BYTES:
                        raise ValueError("حجم فایل دمو پس از استخراج از حد مجاز (۱ گیگابایت) بیشتر است.")
                    fo.write(out)
                if dec.eof and dec.unused_data:
                    pend = dec.unused_data
                    dec = bz2.BZ2Decompressor()
                else:
                    pend = b""
            if emit:
                pct = min(99, int(read_bytes * 100 / total_size))
                now = time.monotonic()
                if pct >= last_emit_pct + 2 or (now - last_emit_ts) >= 0.25:
                    last_emit_pct = pct
                    last_emit_ts = now
                    emit_progress(pct, f"در حال استخراج فایل .dem از .bz2 ({written_bytes / 1048576:.1f} MB آزاد شد)")
    return written_bytes


def _find_last_eos_bit_pos(raw: bytes, bit_shift: int) -> int | None:
    """Locate the exact bit offset (relative to start of `raw`) of the 48-bit EOS magic near EOF."""
    # EOS (48 bits) + stream CRC (32 bits) + padding (0..7 bits) = 80..87 bits from EOF (<= 11 bytes).
    n = len(raw)
    if n < 11:
        return None
    tail_start = max(0, n - 14)
    tail = raw[tail_start:]
    tail_bits = len(tail) * 8
    tail_int = int.from_bytes(tail, "big")
    mask_48 = (1 << 48) - 1
    eos_int = 0x177245385090
    # Scan valid end-of-file padding offsets 0..7 (exact bit right after stream CRC).
    for pad in range(8):
        eos_pos_from_end = 80 + pad
        if eos_pos_from_end > tail_bits:
            continue
        candidate = (tail_int >> (32 + pad)) & mask_48
        if candidate == eos_int:
            abs_bit = tail_start * 8 + (tail_bits - eos_pos_from_end)
            if abs_bit >= bit_shift:
                return abs_bit
    return None


def _decode_last_block(fd: int, b_byte: int, b_bit: int, total_size: int, lvl: int) -> bytes:
    """Decode the final block of a .bz2 file using its own CRC as the standalone stream CRC."""
    raw = os.pread(fd, total_size - b_byte, b_byte)
    if len(raw) < 11:
        raise ValueError("Final block slice too short")
    eos_bit_abs = _find_last_eos_bit_pos(raw, b_bit)
    if eos_bit_abs is None:
        raise ValueError("EOS marker not found in final block")
    block_crc = _extract_block_crc(raw, b_bit)
    if block_crc is None:
        raise ValueError("Missing block CRC in final block")
    exact_block_bits = eos_bit_abs - b_bit
    total_bits = len(raw) * 8
    drop_tail = total_bits - eos_bit_abs
    val = int.from_bytes(raw, "big")
    payload_int = (val >> drop_tail) & ((1 << exact_block_bits) - 1)
    eos_crc_int = (0x177245385090 << 32) | block_crc
    full_bits = exact_block_bits + 80
    pad_bits = (8 - (full_bits % 8)) % 8
    stream_int = ((payload_int << 80) | eos_crc_int) << pad_bits
    stream_bytes = stream_int.to_bytes((full_bits + pad_bits) // 8, "big")
    dec = bz2.BZ2Decompressor()
    out = dec.decompress(bytes([0x42, 0x5A, 0x68, lvl]) + stream_bytes)
    if not dec.eof:
        raise ValueError("Final block did not reach EOF")
    return out


def decompress_bz2_fast(src_path: str, dst_path: str, emit: bool = True) -> int:
    """Decompress .bz2 to .dem using multi-core libbz2 when beneficial, with safe fallback."""
    total_size = max(1, os.path.getsize(src_path))
    if emit:
        emit_progress(0, "شروع استخراج پرسرعت فایل دمو از آرشیو .bz2...")

    with open(src_path, "rb") as f:
        magic = f.read(4)
    if len(magic) < 4 or magic[0:3] != b"BZh" or not (0x31 <= magic[3] <= 0x39):
        raise ValueError("فایل انتخاب‌شده یک آرشیو معتبر bzip2 (.bz2) نیست.")

    cpu_count = os.cpu_count() or 1
    if total_size < PARALLEL_THRESHOLD_BYTES or cpu_count < 2:
        written = _decompress_sequential(src_path, dst_path, total_size, emit=emit)
        if written <= 0:
            raise ValueError("فایل .bz2 خالی است یا فایل دموی معتبری در آن یافت نشد.")
        if emit:
            emit_progress(100, f"استخراج فایل .dem کامل شد ({written / 1048576:.1f} MB)")
        return written

    # Multi-core parallel path using verified per-block standalone bzip2 streams.
    fd = os.open(src_path, os.O_RDONLY)
    try:
        blocks = _scan_block_starts(fd, total_size, magic[3])
        # Require at least 2 real blocks starting at the very first block (byte 4, bit 0)
        if len(blocks) >= 2 and blocks[0][0] == 4 and blocks[0][1] == 0:
            workers = max(2, min(cpu_count, 16))
            window_size = workers * 2
            written_bytes = 0
            last_emit_pct = -1
            last_emit_ts = 0.0
            total_blocks = len(blocks)
            ok = True

            try:
                with open(dst_path, "wb", buffering=SEQ_CHUNK_BYTES) as fo, concurrent.futures.ThreadPoolExecutor(
                    max_workers=workers
                ) as pool:
                    pending: list[concurrent.futures.Future[bytes]] = []
                    submit_idx = 0
                    done_idx = 0

                    def submit_one(i: int) -> concurrent.futures.Future[bytes]:
                        b_byte, b_bit, lvl = blocks[i]
                        if i + 1 < total_blocks:
                            n_byte, n_bit, _ = blocks[i + 1]
                            return pool.submit(_decompress_block_exact_bit, fd, b_byte, b_bit, n_byte, n_bit, lvl)
                        return pool.submit(_decode_last_block, fd, b_byte, b_bit, total_size, lvl)

                    while submit_idx < total_blocks and len(pending) < window_size:
                        pending.append(submit_one(submit_idx))
                        submit_idx += 1

                    while pending:
                        fut = pending.pop(0)
                        out = fut.result()
                        if out:
                            written_bytes += len(out)
                            if written_bytes > MAX_DECOMPRESSED_DEM_BYTES:
                                raise ValueError("حجم فایل دمو پس از استخراج از حد مجاز (۱ گیگابایت) بیشتر است.")
                            fo.write(out)
                        done_idx += 1
                        if submit_idx < total_blocks:
                            pending.append(submit_one(submit_idx))
                            submit_idx += 1
                        pct = min(99, int(done_idx * 100 / total_blocks))
                        now = time.monotonic()
                        if emit and (pct >= last_emit_pct + 2 or (now - last_emit_ts) >= 0.25):
                            last_emit_pct = pct
                            last_emit_ts = now
                            emit_progress(
                                pct,
                                f"در حال استخراج موازی ({workers} هسته) فایل .dem از .bz2 ({written_bytes / 1048576:.1f} MB آزاد شد)",
                            )
            except ValueError as ve:
                if "گیگابایت" in str(ve):
                    raise
                ok = False
            except Exception:
                ok = False

            if ok and written_bytes > 0:
                if emit:
                    emit_progress(100, f"استخراج موازی فایل .dem کامل شد ({written_bytes / 1048576:.1f} MB)")
                return written_bytes
    finally:
        try:
            os.close(fd)
        except OSError:
            pass

    # Safe fallback to sequential C libbz2 if parallel block split encountered any unusual stream.
    try:
        os.remove(dst_path)
    except OSError:
        pass
    written = _decompress_sequential(src_path, dst_path, total_size, emit=emit)
    if written <= 0:
        raise ValueError("فایل .bz2 خالی است یا فایل دموی معتبری در آن یافت نشد.")
    if emit:
        emit_progress(100, f"استخراج فایل .dem کامل شد ({written / 1048576:.1f} MB)")
    return written


def main() -> int:
    if len(sys.argv) < 3:
        sys.stderr.write("Usage: fast_bz2.py <input.bz2> <output.dem>\n")
        return 2
    try:
        decompress_bz2_fast(sys.argv[1], sys.argv[2], emit=True)
        return 0
    except Exception as exc:
        sys.stderr.write(f"{exc}\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
