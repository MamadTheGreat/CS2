#!/usr/bin/env python3
"""Extract structured, non-analytical data from Counter-Strike 2 .dem files."""

from __future__ import annotations

import argparse
import base64
import hashlib
import importlib.metadata
import json
import math
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any


CONTRACT = "cs2-demo-extraction"
CONTRACT_VERSION = "1.0.0"
TOOL_VERSION = "0.2.0"


def json_safe(value: Any) -> Any:
    """Convert decoder values to standard JSON types without dropping fields."""
    if value is None or isinstance(value, (str, int, bool)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, bytes):
        return {"encoding": "base64", "data": base64.b64encode(value).decode("ascii")}
    if isinstance(value, dict):
        return {str(k): json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [json_safe(v) for v in value]
    # Covers scalar types returned by Polars / Rust bindings (e.g. NumPy scalars).
    if hasattr(value, "item"):
        try:
            return json_safe(value.item())
        except (TypeError, ValueError):
            pass
    return str(value)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def dataframe_rows(value: Any) -> list[dict[str, Any]]:
    if hasattr(value, "to_dicts"):
        return json_safe(value.to_dicts())
    raise TypeError(f"Expected a Polars DataFrame, got {type(value).__name__}")


def dataset_value(value: Any) -> Any:
    """Preserve dataframe tables as rows and preserve Awpy metadata values as-is."""
    if hasattr(value, "to_dicts"):
        return json_safe(value.to_dicts())
    return json_safe(value)


def dataset_category(name: str) -> str:
    categories = {
        "roster_and_player_stats": {"players", "stats", "player_stats"},
        "rounds_and_objectives": {"rounds", "bomb"},
        "combat_events": {"kills", "damages", "kill_assists", "shots"},
        "utility_events": {"grenades", "fires", "smokes", "blinds"},
        "economy_and_inventory": {"round_economy", "item_events"},
        "communication_and_server": {"chat", "convars"},
    }
    for category, names in categories.items():
        if name in names:
            return category
    return "other_decoder_datasets"


def import_decoder():
    try:
        from awpy import Demo
    except ImportError as exc:
        raise RuntimeError(
            "Awpy is not installed. Run: python -m pip install -r requirements.txt"
        ) from exc
    return Demo


def extract_one(paths: list[Path], snapshot_seconds: float | None) -> tuple[dict[str, Any], dict[str, Any]]:
    Demo = import_decoder()
    source_paths = [p.resolve() for p in paths]
    started = time.monotonic()
    warnings: list[str] = []

    demo = Demo(source_paths[0] if len(source_paths) == 1 else source_paths)
    dataset_names = list(Demo.available_datasets())
    datasets: dict[str, Any] = {}

    # Awpy batches compatible dataset requests so shared parser passes are reused.
    try:
        demo.load(*dataset_names)
    except Exception as exc:
        warnings.append(f"Awpy batch load reported: {type(exc).__name__}: {exc}")

    for name in dataset_names:
        try:
            value = getattr(demo, name)
            datasets[name] = dataset_value(value)
        except Exception as exc:
            warnings.append(f"Dataset '{name}' unavailable: {type(exc).__name__}: {exc}")

    # Generic event tables include events without a dedicated Awpy dataset.
    events_payload: dict[str, Any] = {"names": [], "counts": {}, "tables": {}}
    try:
        events = demo.events
        names = list(events.names)
        events_payload["names"] = names
        counts = events.counts
        events_payload["counts"] = json_safe(counts)
        for event_name in names:
            try:
                events_payload["tables"][event_name] = dataframe_rows(events[event_name])
            except Exception as exc:
                warnings.append(
                    f"Event '{event_name}' unavailable: {type(exc).__name__}: {exc}"
                )
    except Exception as exc:
        warnings.append(f"Generic events unavailable: {type(exc).__name__}: {exc}")

    dataset_categories: dict[str, list[str]] = {}
    for name in datasets:
        dataset_categories.setdefault(dataset_category(name), []).append(name)
    dataset_categories["raw_game_events"] = list(events_payload["names"])

    snapshots: dict[str, Any] | None = None
    if snapshot_seconds is not None:
        try:
            snapshots = {
                "sampling_seconds": snapshot_seconds,
                "rows": dataframe_rows(demo.snapshots(seconds=snapshot_seconds)),
            }
        except Exception as exc:
            warnings.append(f"Snapshots unavailable: {type(exc).__name__}: {exc}")

    headers = json_safe(demo.headers)
    header = headers[0] if isinstance(headers, list) and headers else json_safe(demo.header)
    parser_version = importlib.metadata.version("awpy")
    sources = [
        {
            "file_name": p.name,
            "file_size_bytes": p.stat().st_size,
            "sha256": sha256_file(p),
        }
        for p in source_paths
    ]

    payload: dict[str, Any] = {
        "contract": CONTRACT,
        "contract_version": CONTRACT_VERSION,
        "extraction": {
            "tool": "cs2-demo-extractor",
            "tool_version": TOOL_VERSION,
            "decoder": "Awpy",
            "decoder_version": parser_version,
            "extracted_at_utc": datetime.now(timezone.utc).isoformat(),
            "source_files": sources,
            "multipart_recording": len(source_paths) > 1,
            "dataset_names_requested": dataset_names,
            "snapshot_sampling_seconds": snapshot_seconds,
            "warnings": warnings,
        },
        "demo": {
            "header": header,
            "part_headers": headers,
            "tick_rate": json_safe(getattr(demo, "tick_rate", None)),
            "datasets": datasets,
            "dataset_categories": dataset_categories,
            "events": events_payload,
            "snapshots": snapshots,
        },
    }
    report = {
        "source_files": [p.name for p in source_paths],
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
        "snapshot_rows": len(snapshots["rows"]) if snapshots else 0,
        "warnings": warnings,
        "elapsed_seconds": round(time.monotonic() - started, 2),
    }
    return payload, report


def collect_inputs(inputs: list[Path], recursive: bool) -> list[list[Path]]:
    """Return independent demos. Explicit multipart grouping is handled by CLI."""
    found: list[Path] = []
    for item in inputs:
        if item.is_dir():
            pattern = "**/*.dem" if recursive else "*.dem"
            found.extend(item.glob(pattern))
        elif item.is_file() and item.suffix.lower() == ".dem":
            found.append(item)
        else:
            raise ValueError(f"Input is not a .dem file or directory: {item}")
    unique = sorted({p.resolve() for p in found}, key=lambda p: (str(p.parent).lower(), p.name.lower()))
    return [[p] for p in unique]


def write_json(path: Path, value: Any) -> None:
    temp_path = path.with_suffix(path.suffix + ".tmp")
    with temp_path.open("w", encoding="utf-8", newline="\n") as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write("\n")
    temp_path.replace(path)


def write_payload(path: Path, value: Any, pretty: bool) -> None:
    """Atomically write JSON and return only after it is fully on disk."""
    temp_path = path.with_suffix(path.suffix + ".tmp")
    with temp_path.open("w", encoding="utf-8", newline="\n") as stream:
        if pretty:
            json.dump(value, stream, ensure_ascii=False, indent=2, allow_nan=False)
        else:
            json.dump(value, stream, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        stream.write("\n")
    temp_path.replace(path)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extract structured datasets from CS2 demo files. No coaching or performance interpretation is performed."
    )
    parser.add_argument("inputs", nargs="+", type=Path, help="one or more .dem files or folders")
    parser.add_argument("--out", type=Path, default=Path("demo-exports"), help="output folder (default: demo-exports)")
    parser.add_argument("--recursive", action="store_true", help="scan input folders recursively")
    parser.add_argument(
        "--multipart",
        action="store_true",
        help="treat all explicitly listed .dem files as ordered parts of one recording (do not pass folders)",
    )
    parser.add_argument(
        "--snapshots-every-seconds",
        type=float,
        metavar="N",
        help="also include player snapshots sampled every N seconds; this can make exports very large",
    )
    parser.add_argument("--pretty", action="store_true", help="write indented JSON (default is compact JSON)")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.snapshots_every_seconds is not None and args.snapshots_every_seconds <= 0:
        print("--snapshots-every-seconds must be greater than zero", file=sys.stderr)
        return 2

    try:
        if args.multipart:
            if any(not item.is_file() or item.suffix.lower() != ".dem" for item in args.inputs):
                raise ValueError("--multipart requires only .dem file paths, listed in recording order.")
            groups = [[item.resolve() for item in args.inputs]]
        else:
            groups = collect_inputs(args.inputs, args.recursive)
        if not groups:
            print("No .dem files found.", file=sys.stderr)
            return 2
        args.out.mkdir(parents=True, exist_ok=True)
    except (OSError, ValueError) as exc:
        print(str(exc), file=sys.stderr)
        return 2

    reports: list[dict[str, Any]] = []
    failed = 0
    for index, paths in enumerate(groups, 1):
        source = paths[0]
        group_key = hashlib.sha256("|".join(str(p) for p in paths).encode("utf-8")).hexdigest()[:10]
        overview_target = args.out / f"{source.stem}-{group_key}.overview.json"
        deep_target = args.out / f"{source.stem}-{group_key}.deep.json"
        print(f"[{index}/{len(groups)}] Extracting {source.name}...", flush=True)
        try:
            payload, report = extract_one(paths, args.snapshots_every_seconds)
            from ai_export_builder import build_ai_pair, validate_ai_pair
            overview, deep = build_ai_pair(payload, overview_file=overview_target.name, deep_file=deep_target.name)
            write_payload(deep_target, deep, args.pretty)
            overview["provenance"]["deep_file_sha256"] = sha256_file(deep_target)
            validate_ai_pair(overview, deep)
            write_payload(overview_target, overview, args.pretty)
            report["overview_file"] = overview_target.name
            report["deep_file"] = deep_target.name
            reports.append(report)
            print(
                f"  Saved {overview_target.name} and {deep_target.name} | map={report['map_name'] or 'unknown'} | "
                f"datasets={len(report['dataset_record_counts'])} | events={report['event_types']} types"
            )
            if report["warnings"]:
                print(f"  Warnings: {len(report['warnings'])}")
        except Exception as exc:
            failed += 1
            report = {"source_file": source.name, "error": f"{type(exc).__name__}: {exc}"}
            reports.append(report)
            print(f"  FAILED: {report['error']}", file=sys.stderr)

    report_path = args.out / "extraction-report.json"
    write_json(
        report_path,
        {
            "contract": CONTRACT,
            "contract_version": CONTRACT_VERSION,
            "created_at": datetime.now().astimezone().isoformat(),
            "processed": len(groups),
            "failed": failed,
            "results": reports,
        },
    )
    print(f"Report: {report_path}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
