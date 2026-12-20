#!/usr/bin/env python3
"""Web pipeline runner for .dem and .dem.bz2 with real-time stage progress."""
from __future__ import annotations

import argparse
import bz2
import hashlib
import importlib.metadata
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import extractor
from ai_export_builder import build_ai_pair, build_web_preview, validate_ai_pair

MAX_DECOMPRESSED_DEM_BYTES = 1024 * 1024 * 1024  # 1 GB decompression bomb guard
CHUNK_READ_BYTES = 4 * 1024 * 1024


def emit_progress(stage: str, stage_pct: float, detail: str = "") -> None:
    pct = max(0, min(100, int(round(stage_pct))))
    payload = {"stage": stage, "stagePct": pct, "detail": detail}
    print(f"PROGRESS:{json.dumps(payload, ensure_ascii=False)}", flush=True)


def decompress_bz2_with_progress(src_path: Path, dst_dem_path: Path) -> None:
    import subprocess
    here = Path(__file__).resolve().parent
    for bin_name in ("ibzip2_fast", "fast_bz2_native"):
        native_bin = here / bin_name
        if not native_bin.exists():
            continue
        try:
            import os
            if not os.access(native_bin, os.X_OK):
                os.chmod(native_bin, 0o755)
        except Exception:
            pass
        try:
            proc = subprocess.Popen(
                [str(native_bin), str(src_path), str(dst_dem_path)],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
            )
            if proc.stdout:
                for line in proc.stdout:
                    if line.startswith("PROGRESS:"):
                        print(line, end="", flush=True)
            proc.wait()
            if proc.returncode == 0 and dst_dem_path.exists() and dst_dem_path.stat().st_size > 0:
                return
            dst_dem_path.unlink(missing_ok=True)
        except Exception:
            dst_dem_path.unlink(missing_ok=True)
    try:
        import fast_bz2
        fast_bz2.decompress_bz2_fast(str(src_path), str(dst_dem_path), emit=True)
        return
    except ImportError:
        pass
    total_size = max(1, src_path.stat().st_size)
    emit_progress("decompressing", 0, "شروع استخراج فایل دمو از آرشیو .bz2...")

    with src_path.open("rb") as test_stream:
        magic = test_stream.read(3)
    if magic != b"BZh":
        raise ValueError("فایل انتخاب‌شده یک آرشیو معتبر bzip2 (.bz2) نیست.")

    read_bytes = 0
    written_bytes = 0
    last_emit_pct = -1
    last_emit_ts = 0.0
    decompressor = bz2.BZ2Decompressor()

    with src_path.open("rb") as src, dst_dem_path.open("wb") as dst:
        while True:
            chunk = src.read(CHUNK_READ_BYTES)
            if not chunk:
                break
            read_bytes += len(chunk)
            pending = chunk
            while pending:
                if decompressor.eof:
                    trailing = decompressor.unused_data
                    decompressor = bz2.BZ2Decompressor()
                    pending = trailing + pending
                    if not pending:
                        break
                out = decompressor.decompress(pending)
                if out:
                    written_bytes += len(out)
                    if written_bytes > MAX_DECOMPRESSED_DEM_BYTES:
                        raise ValueError("حجم فایل دمو پس از استخراج از حد مجاز (۱ گیگابایت) بیشتر است.")
                    dst.write(out)
                if decompressor.eof and decompressor.unused_data:
                    pending = decompressor.unused_data
                    decompressor = bz2.BZ2Decompressor()
                else:
                    pending = b""

            pct = min(99, int((read_bytes * 100) / total_size))
            now = time.monotonic()
            if pct >= last_emit_pct + 2 or (now - last_emit_ts) >= 0.2:
                last_emit_pct = pct
                last_emit_ts = now
                mb_done = written_bytes / (1024 * 1024)
                emit_progress("decompressing", pct, f"در حال استخراج فایل .dem از .bz2 ({mb_done:.1f} MB آزاد شد)")

    if written_bytes <= 0:
        raise ValueError("فایل .bz2 خالی است یا فایل دموی معتبری در آن یافت نشد.")
    emit_progress("decompressing", 100, f"استخراج فایل .dem کامل شد ({written_bytes / (1024 * 1024):.1f} MB)")


def decode_and_generate(dem_path: Path, out_dir: Path) -> None:
    started = time.monotonic()
    resolved_dem = dem_path.resolve()
    emit_progress("decoding", 5, "باز کردن فایل دمو و آماده‌سازی دیکدر Awpy...")

    Demo = extractor.import_decoder()
    warnings: list[str] = []
    demo = Demo(resolved_dem)
    dataset_names = list(Demo.available_datasets())
    datasets: dict[str, Any] = {}

    emit_progress("decoding", 15, "در حال دیکدینگ جدول‌های اصلی دمو توسط Awpy...")
    try:
        demo.load(*dataset_names)
    except Exception as exc:
        warnings.append(f"Awpy batch load reported: {type(exc).__name__}: {exc}")
    emit_progress("decoding", 40, "جدول‌های اصلی دمو دیکد شدند؛ در حال دسته‌بندی دیتاست‌ها...")

    total_ds = max(1, len(dataset_names))
    for idx, name in enumerate(dataset_names, 1):
        try:
            datasets[name] = extractor.dataset_value(getattr(demo, name))
        except Exception as exc:
            warnings.append(f"Dataset '{name}' unavailable: {type(exc).__name__}: {exc}")
        ds_pct = 40 + (idx / total_ds) * 28
        emit_progress("decoding", ds_pct, f"استخراج دیتاست {name} ({idx}/{total_ds})")

    snapshots_rows: list[dict[str, Any]] = []
    rounds_data = datasets.get("rounds", [])
    if isinstance(rounds_data, list) and rounds_data:
        live_ticks = []
        for r in rounds_data:
            t = r.get("freeze_end_tick") or r.get("start_tick")
            if t is not None:
                try:
                    live_ticks.append(int(t))
                except (ValueError, TypeError):
                    pass
        if live_ticks:
            try:
                snaps_df = demo.snapshots(ticks=live_ticks)
                extracted_snaps = extractor.dataset_value(snaps_df)
                if isinstance(extracted_snaps, list):
                    snapshots_rows = extracted_snaps
            except Exception as exc:
                warnings.append(f"Round snapshots notice: {type(exc).__name__}: {exc}")

    events_payload: dict[str, Any] = {"names": [], "counts": {}, "tables": {}}
    try:
        events = demo.events
        names = list(events.names)
        events_payload["names"] = names
        events_payload["counts"] = extractor.json_safe(events.counts)
        total_ev = max(1, len(names))
        for idx, event_name in enumerate(names, 1):
            try:
                events_payload["tables"][event_name] = extractor.dataframe_rows(events[event_name])
            except Exception as exc:
                warnings.append(f"Event '{event_name}' unavailable: {type(exc).__name__}: {exc}")
            if idx == total_ev or idx % 3 == 0:
                ev_pct = 68 + (idx / total_ev) * 24
                emit_progress("decoding", ev_pct, f"استخراج رویدادهای بازی ({idx}/{total_ev})")
    except Exception as exc:
        warnings.append(f"Generic events unavailable: {type(exc).__name__}: {exc}")

    emit_progress("decoding", 94, "تکمیل ساختار دسته‌بندی و محاسبه امضای فایل...")
    dataset_categories: dict[str, list[str]] = {}
    for name in datasets:
        dataset_categories.setdefault(extractor.dataset_category(name), []).append(name)
    dataset_categories["raw_game_events"] = list(events_payload["names"])

    headers = extractor.json_safe(demo.headers)
    header = headers[0] if isinstance(headers, list) and headers else extractor.json_safe(demo.header)
    parser_version = importlib.metadata.version("awpy")
    sources = [
        {
            "file_name": resolved_dem.name,
            "file_size_bytes": resolved_dem.stat().st_size,
            "sha256": extractor.sha256_file(resolved_dem),
        }
    ]

    payload: dict[str, Any] = {
        "contract": extractor.CONTRACT,
        "contract_version": extractor.CONTRACT_VERSION,
        "extraction": {
            "tool": "cs2-demo-extractor",
            "tool_version": extractor.TOOL_VERSION,
            "decoder": "Awpy",
            "decoder_version": parser_version,
            "extracted_at_utc": datetime.now(timezone.utc).isoformat(),
            "source_files": sources,
            "multipart_recording": False,
            "dataset_names_requested": dataset_names,
            "snapshot_sampling_seconds": None,
            "warnings": warnings,
        },
        "demo": {
            "header": header,
            "part_headers": headers,
            "tick_rate": extractor.json_safe(getattr(demo, "tick_rate", None)),
            "datasets": datasets,
            "dataset_categories": dataset_categories,
            "events": events_payload,
            "snapshots": snapshots_rows,
        },
    }

    report = {
        "source_files": [resolved_dem.name],
        "map_name": header.get("map_name") if isinstance(header, dict) else None,
        "decoder": f"Awpy {parser_version}",
        "dataset_record_counts": {
            name: len(value) if isinstance(value, list) else None
            for name, value in datasets.items()
        },
        "event_types": len(events_payload["names"]),
        "event_rows": sum(
            value for value in events_payload["counts"].values() if isinstance(value, (int, float))
        ) if isinstance(events_payload["counts"], dict) else 0,
        "snapshot_rows": len(snapshots_rows),
        "warnings": warnings,
        "elapsed_seconds": 0.0,
    }
    emit_progress("decoding", 100, "دیکدینگ کامل شد.")

    emit_progress("generating", 10, "در حال ساخت و بسته‌بندی فایل شواهد عمیق deep.json...")
    group_key = hashlib.sha256(str(resolved_dem).encode("utf-8")).hexdigest()[:10]
    deep_target = out_dir / f"{resolved_dem.stem}-{group_key}.deep.json"
    overview_target = out_dir / f"{resolved_dem.stem}-{group_key}.overview.json"
    overview, deep = build_ai_pair(payload, overview_file=overview_target.name, deep_file=deep_target.name)

    extractor.write_payload(deep_target, deep, False)
    emit_progress("generating", 45, "فایل deep.json آماده شد؛ در حال محاسبه SHA-256 و ساخت فایل overview.json...")

    overview["provenance"]["deep_file_sha256"] = extractor.sha256_file(deep_target)
    try:
        validate_ai_pair(overview, deep)
    except Exception as exc:
        warnings.append(f"AI contract validation warning: {exc}")
        overview["quality"]["warnings"] = list(dict.fromkeys(list(overview["quality"].get("warnings") or []) + [f"Schema validation notice: {exc}"]))

    emit_progress("generating", 75, "در حال ذخیره نهایی فایل overview.json...")
    extractor.write_payload(overview_target, overview, False)

    report["overview_file"] = overview_target.name
    report["deep_file"] = deep_target.name
    report["web_preview"] = build_web_preview(payload, overview, deep)
    report["elapsed_seconds"] = round(time.monotonic() - started, 2)

    extractor.write_json(
        out_dir / "extraction-report.json",
        {
            "contract": extractor.CONTRACT,
            "contract_version": extractor.CONTRACT_VERSION,
            "created_at": datetime.now().astimezone().isoformat(),
            "processed": 1,
            "failed": 0,
            "results": [report],
        },
    )
    emit_progress("generating", 100, "تمام فایل‌های خروجی JSON با موفقیت تولید شدند.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Run web CS2 demo extraction pipeline with live progress.")
    parser.add_argument("input_file", type=Path, help="Path to uploaded .dem or .dem.bz2 file")
    parser.add_argument("--dem-out", type=Path, required=True, help="Target .dem path when decompressing .bz2")
    parser.add_argument("--out", type=Path, required=True, help="Output folder for JSON archives")
    parser.add_argument("--bz2", action="store_true", help="Decompress bzip2 archive before decoding")
    args = parser.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    input_path = args.input_file
    dem_path = args.dem_out if args.bz2 else input_path

    try:
        if args.bz2:
            decompress_bz2_with_progress(input_path, dem_path)
            input_path.unlink(missing_ok=True)
        decode_and_generate(dem_path, args.out)
        return 0
    except Exception as exc:
        print(f"PIPELINE_ERROR:{exc}", file=sys.stderr, flush=True)
        return 1
    finally:
        dem_path.unlink(missing_ok=True)
        if args.bz2:
            input_path.unlink(missing_ok=True)


if __name__ == "__main__":
    raise SystemExit(main())
