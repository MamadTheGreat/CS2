# Community 24

> 32 nodes

## Key Concepts

- **fast_bz2.py** (20 connections) — `demo-extractor/fast_bz2.py`
- **time** (9 connections)
- **decompress_bz2_fast()** (8 connections) — `demo-extractor/fast_bz2.py`
- **json** (8 connections)
- **bz2** (7 connections)
- **_decode_last_block()** (6 connections) — `demo-extractor/fast_bz2.py`
- **_decompress_block_exact_bit()** (6 connections) — `demo-extractor/fast_bz2.py`
- **_decompress_sequential()** (6 connections) — `demo-extractor/fast_bz2.py`
- **_decompress_single_block()** (5 connections) — `demo-extractor/fast_bz2.py`
- **_extract_block_crc()** (5 connections) — `demo-extractor/fast_bz2.py`
- **typing** (5 connections)
- **_find_last_eos_bit_pos()** (4 connections) — `demo-extractor/fast_bz2.py`
- **emit_progress()** (4 connections) — `demo-extractor/fast_bz2.py`
- **_scan_block_starts()** (4 connections) — `demo-extractor/fast_bz2.py`
- **submit_one()** (3 connections) — `demo-extractor/fast_bz2.py`
- **_shift_bytes_left()** (3 connections) — `demo-extractor/fast_bz2.py`
- **sys** (3 connections)
- **_build_shift_patterns()** (2 connections) — `demo-extractor/fast_bz2.py`
- **main()** (2 connections) — `demo-extractor/fast_bz2.py`
- **os** (2 connections)
- **Shift a byte buffer left by `bit_shift` bits (0..7) using fast C big-int ops.** (1 connections) — `demo-extractor/fast_bz2.py`
- **Extract the 32-bit block CRC located immediately after the 48-bit magic.** (1 connections) — `demo-extractor/fast_bz2.py`
- **Decode one standalone bzip2 block via GIL-free C libbz2 and verify its CRC.** (1 connections) — `demo-extractor/fast_bz2.py`
- **Decode one block with EXACT bit boundary `[start_byte:bit_shift ..…** (1 connections) — `demo-extractor/fast_bz2.py`
- **Multi-core parallel bzip2 (.bz2) decompressor with per-block CRC verification.…** (1 connections) — `demo-extractor/fast_bz2.py`
- *... and 7 more nodes in this community*

## Relationships

- [Community 67](Community_67.md) (8 shared connections)
- [Community 0](Community_0.md) (8 shared connections)
- [Community 34](Community_34.md) (2 shared connections)
- [Community 14](Community_14.md) (1 shared connections)
- [Community 6](Community_6.md) (1 shared connections)

## Source Files

- `demo-extractor/fast_bz2.py`

## Audit Trail

- EXTRACTED: 70 (97%)
- INFERRED: 2 (3%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*