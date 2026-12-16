"""Build the versioned overview/deep AI pair from Awpy's decoder archive."""
from __future__ import annotations

import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _num(v: Any) -> float | None:
    try:
        return float(v) if v is not None else None
    except (TypeError, ValueError):
        return None


def _side(v: Any) -> str | None:
    s = str(v or "").strip().upper()
    if s in {"CT", "3", "TEAM_CT", "TEAM-CT"}:
        return "CT"
    if s in {"T", "2", "TEAM_T", "TEAM-T"}:
        return "T"
    return None


def _rows(raw: dict[str, Any], dataset: str) -> list[dict[str, Any]]:
    value = raw.get("demo", {}).get("datasets", {}).get(dataset, [])
    return value if isinstance(value, list) else []


def _stable_match_id(source_hash: str) -> str:
    return "cs2:" + source_hash[:24]


def _availability(count: int | None, reason: str | None = None, *, requested: bool = True) -> dict[str, Any]:
    if not requested:
        status = "not_requested"
    elif count is None:
        status = "unavailable"
    elif count == 0:
        status = "partial" if reason else "available"
    else:
        status = "partial" if reason else "available"
    return {"status": status, "record_count": count, "reason": reason}


def _deep_availability(count: int | None, reason: str | None = None, *, requested: bool = True) -> dict[str, Any]:
    value = _availability(count, reason, requested=requested)
    value["status"] = {"available": "complete", "partial": "partial", "unavailable": "unavailable",
                        "not_requested": "not_requested"}[value["status"]]
    return value


def validate_ai_document(document: dict[str, Any], schema_name: str) -> None:
    """Validate output against the checked-in Draft 2020-12 contract."""
    try:
        from jsonschema import Draft202012Validator, FormatChecker
    except ImportError as exc:
        raise RuntimeError("JSON Schema validation requires jsonschema; reinstall requirements.txt") from exc
    schema_path = Path(__file__).resolve().parent / "Schema for AI" / schema_name
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    errors = sorted(Draft202012Validator(schema, format_checker=FormatChecker()).iter_errors(document),
                    key=lambda error: list(map(str, error.absolute_path)))
    if errors:
        first = errors[0]
        location = ".".join(str(part) for part in first.absolute_path) or "$"
        raise ValueError(f"AI output failed {schema_name} validation at {location}: {first.message}")


def validate_ai_pair(overview: dict[str, Any], deep: dict[str, Any]) -> None:
    if overview.get("provenance", {}).get("match_id") != deep.get("provenance", {}).get("match_id"):
        raise ValueError("Overview and deep files have different match_id values.")
    if overview.get("provenance", {}).get("source_sha256") != deep.get("provenance", {}).get("source_sha256"):
        raise ValueError("Overview and deep files refer to different source demo hashes.")
    validate_ai_document(overview, "cs2-ai-overview.schema.json")
    validate_ai_document(deep, "cs2-ai-deep.schema.json")


def build_ai_pair(raw: dict[str, Any], *, overview_file: str, deep_file: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """Return documents matching cs2-ai-overview/deep schema v1.0.0.

    Website team IDs are not present in a demo. Synthetic team identities are
    anchored to each roster's first observed CT/T side; side changes are inferred
    from each player's event rows and left unknown when the evidence is missing.
    """
    demo = raw.get("demo", {})
    extraction = raw.get("extraction", {})
    source_files = extraction.get("source_files") or []
    if len(source_files) == 1 and source_files[0].get("sha256"):
        source_hash = str(source_files[0]["sha256"]).lower()
    elif source_files:
        source_hash = hashlib.sha256("".join(str(s.get("sha256", "")) for s in source_files).encode()).hexdigest()
    else:
        source_hash = hashlib.sha256(repr(raw.get("demo", {}).get("header", {})).encode()).hexdigest()
    match_id = _stable_match_id(source_hash)
    tick_rate = _num(demo.get("tick_rate"))
    rounds = sorted(_rows(raw, "rounds"), key=lambda r: _num(r.get("round_num")) or 0)
    kills, damages = _rows(raw, "kills"), _rows(raw, "damages")
    shots, blinds = _rows(raw, "shots"), _rows(raw, "blinds")
    economy, bombs, grenades = _rows(raw, "round_economy"), _rows(raw, "bomb"), _rows(raw, "grenades")
    fires, smokes = _rows(raw, "fires"), _rows(raw, "smokes")
    stats, roster = _rows(raw, "stats"), _rows(raw, "players")
    header = demo.get("header") if isinstance(demo.get("header"), dict) else {}

    # Player identities are decoder SteamIDs. Infer two stable in-demo teams
    # from each player's earliest observed side; never invent website IDs.
    player_info: dict[str, dict[str, Any]] = {}
    names_seen: dict[str, list[str]] = defaultdict(list)

    def _register_player(sid_raw: Any, name_raw: Any = None, side_raw: Any = None) -> None:
        if sid_raw in (None, "", 0, "0"):
            return
        sid = str(sid_raw).strip()
        if not sid or sid == "0":
            return
        info = player_info.setdefault(sid, {"player_id": f"steam:{sid}", "name": sid, "sides": []})
        nm = str(name_raw or "").strip()
        if nm:
            info["name"] = nm
            if nm not in names_seen[sid]:
                names_seen[sid].append(nm)
        side_val = _side(side_raw)
        if side_val and side_val not in info["sides"]:
            info["sides"].append(side_val)

    for row in roster + stats:
        _register_player(row.get("steamid", row.get("steam_id")), row.get("name"), row.get("side"))

    # Fallback registration & earliest side inference from ordered combat/utility events
    for row in kills:
        _register_player(row.get("attacker_steamid", row.get("attacker_steam_id")), row.get("attacker_name"), row.get("attacker_side"))
        _register_player(row.get("victim_steamid", row.get("victim_steam_id")), row.get("victim_name"), row.get("victim_side"))
        _register_player(row.get("assister_steamid", row.get("assister_steam_id")), row.get("assister_name"), None)
    for row in damages:
        _register_player(row.get("attacker_steamid", row.get("attacker_steam_id")), row.get("attacker_name"), row.get("attacker_side"))
        _register_player(row.get("victim_steamid", row.get("victim_steam_id")), row.get("victim_name"), row.get("victim_side"))
    for row in shots:
        _register_player(row.get("steamid", row.get("player_steamid")), row.get("name"), row.get("side"))
    for row in blinds:
        _register_player(row.get("attacker_steamid"), row.get("attacker_name"), row.get("attacker_side"))
        _register_player(row.get("victim_steamid"), row.get("victim_name"), row.get("victim_side"))
    for row in bombs:
        _register_player(row.get("steamid"), row.get("name"), row.get("side"))

    # Build normalized canonical events and a per-round event index.
    deep_rounds: list[dict[str, Any]] = []
    event_lookup: dict[int, list[dict[str, Any]]] = defaultdict(list)
    event_rows_by_round: dict[int, list[dict[str, Any]]] = defaultdict(list)
    quality_checks: list[dict[str, Any]] = []
    warnings = list(extraction.get("warnings") or [])
    unassigned = 0

    def add_event(rn: int | None, tick: Any, etype: str, actor: Any, targets: list[Any], side: Any,
                  weapon: Any, position: Any, source: str, data: dict[str, Any]) -> None:
        nonlocal unassigned
        tick_value = _num(tick)
        if rn is None or tick_value is None:
            unassigned += 1
            return
        tick_n = int(tick_value)
        event_id = f"r{rn}:e{len(event_rows_by_round[rn]) + 1}"
        clean_targets = []
        for x in targets:
            if x and x not in clean_targets:
                clean_targets.append(x)
        ev = {"event_id": event_id, "tick": tick_n,
              "elapsed_seconds": round(tick_n / tick_rate, 3) if tick_rate and tick_n >= 0 else None,
              "type": etype, "actor_id": actor, "target_ids": clean_targets,
              "team_id": None, "side": _side(side), "weapon_id": str(weapon) if weapon else None,
              "position": position, "data_source": source, "data": data}
        event_rows_by_round[rn].append(ev)
        event_lookup[rn].append(ev)

    round_numbers = [int(_num(r.get("round_num")) or i + 1) for i, r in enumerate(rounds)]

    def round_for(row: dict[str, Any]) -> int | None:
        direct = row.get("round_num")
        if direct is not None:
            try:
                n = int(direct)
                if n in round_numbers:
                    return n
            except (ValueError, TypeError):
                pass
        total_played = _num(row.get("total_rounds_played"))
        if total_played is not None:
            indexed_round = int(total_played) + 1
            if indexed_round in round_numbers:
                return indexed_round
        tick = _num(row.get("tick", row.get("start_tick")))
        if tick is None:
            return None
        for i, rnd in enumerate(rounds):
            lo = _num(rnd.get("start_tick"))
            hi = _num(rnd.get("official_end_tick", rnd.get("end_tick")))
            if lo is None:
                continue
            if i + 1 < len(rounds):
                nxt = _num(rounds[i + 1].get("start_tick"))
                if nxt is not None and lo <= tick < nxt:
                    return round_numbers[i]
            elif hi is not None and lo <= tick <= hi:
                return round_numbers[i]
        return None

    for row in kills:
        attacker = row.get("attacker_steamid", row.get("attacker_steam_id"))
        victim = row.get("victim_steamid", row.get("victim_steam_id"))
        add_event(round_for(row), row.get("tick"), "kill", f"steam:{attacker}" if attacker else None,
                  [f"steam:{victim}" if victim else None], row.get("attacker_side"), row.get("weapon"), None,
                  "kills", {k: row.get(k) for k in ("headshot", "is_trade", "hitgroup", "attacker_side", "victim_side", "assister_steamid", "assistedflash")})
    for row in damages:
        attacker = row.get("attacker_steamid", row.get("attacker_steam_id"))
        victim = row.get("victim_steamid", row.get("victim_steam_id"))
        add_event(round_for(row), row.get("tick"), "damage", f"steam:{attacker}" if attacker else None,
                  [f"steam:{victim}" if victim else None], row.get("attacker_side"), row.get("weapon"), None,
                  "damages", {k: row.get(k) for k in ("dmg_health", "dmg_armor", "hitgroup", "attacker_side", "victim_side")})
    for row in shots:
        sid = row.get("steamid")
        add_event(round_for(row), row.get("tick"), "shot", f"steam:{sid}" if sid else None, [], row.get("side"),
                  row.get("weapon"), None, "shots", {k: v for k, v in row.items() if k not in {"tick", "steamid", "side", "weapon"}})
    for row in blinds:
        a, v = row.get("attacker_steamid"), row.get("victim_steamid")
        add_event(round_for(row), row.get("tick"), "blind", f"steam:{a}" if a else None,
                  [f"steam:{v}" if v else None], row.get("attacker_side"), None, None, "blinds",
                  {k: row.get(k) for k in ("duration", "attacker_side", "victim_side")})
    for row in bombs:
        sid = row.get("steamid")
        add_event(round_for(row), row.get("tick"), "bomb", f"steam:{sid}" if sid else None, [], row.get("side"), None, None,
                  "bomb", {k: row.get(k) for k in ("event", "bombsite")})
    for ds, typ in ((fires, "fire"), (smokes, "smoke")):
        for row in ds:
            sid = row.get("thrower_steamid")
            pos = {k: row[k] for k in ("x", "y", "z") if isinstance(row.get(k), (int, float))}
            add_event(round_for(row), row.get("start_tick", row.get("tick")), typ, f"steam:{sid}" if sid else None, [],
                      row.get("thrower_side"), row.get("type"), pos if len(pos) == 3 else None,
                      "fires" if typ == "fire" else "smokes", {k: row.get(k) for k in ("end_tick", "type")})
    for rn in event_rows_by_round:
        event_rows_by_round[rn].sort(key=lambda x: (x["tick"], x["event_id"]))
        # IDs are stable after sort and unique even when source rows share a tick.
        for i, event in enumerate(event_rows_by_round[rn], 1):
            event["event_id"] = f"r{rn}:e{i}"

    # Encode trajectories as quantized deltas to keep the detailed file compact.
    grenade_groups: dict[tuple[Any, ...], list[dict[str, Any]]] = defaultdict(list)
    for row in grenades:
        rn = round_for(row)
        if rn is None:
            continue
        key = (rn, row.get("entity_id"), row.get("thrower_steamid"), row.get("start_tick"), row.get("type"))
        grenade_groups[key].append(row)
    utility_by_round: dict[int, list[dict[str, Any]]] = defaultdict(list)
    scale = 0.25
    skipped_trajectory_groups = 0
    for i, (key, points) in enumerate(grenade_groups.items(), 1):
        rn, entity, sid, start_tick, utility_type = key
        points.sort(key=lambda p: int(_num(p.get("tick")) or 0))
        encoded = []
        for p in points:
            tick = int(_num(p.get("tick")) or _num(p.get("start_tick")) or 0)
            if tick < 0:
                tick = 0
            coordinates = [_num(p.get(k)) for k in ("x", "y", "z")]
            if any(value is None for value in coordinates):
                continue
            xyz = [int(round(value / scale)) for value in coordinates]
            encoded.append([tick, *xyz])
        if not encoded:
            skipped_trajectory_groups += 1
            continue
        deltas = [[max(0, cur[0] - prev[0]), cur[1] - prev[1], cur[2] - prev[2], cur[3] - prev[3]] for prev, cur in zip(encoded, encoded[1:])]
        pos = lambda p: {"x": round(p[0]*scale, 3), "y": round(p[1]*scale, 3), "z": round(p[2]*scale, 3)}
        utility_by_round[rn].append({"throw_id": f"r{rn}:u{i}", "player_id": f"steam:{sid}" if sid else None,
            "utility_type": str(utility_type or "unknown"), "throw_tick": max(0, int(_num(start_tick) or encoded[0][0])),
            "detonate_tick": max(0, encoded[-1][0]), "start_position": pos(encoded[0][1:]), "end_position": pos(encoded[-1][1:]),
            "trajectory": {"encoding": "delta_tick_and_position", "scale_game_units": scale,
                           "origin": encoded[0], "deltas": deltas}})
    if skipped_trajectory_groups:
        warnings.append(f"{skipped_trajectory_groups} grenade trajectory group(s) lacked usable coordinates and were omitted.")

    # Snapshot rows are player-indexed and columnar. Missing sampling fields remain null.
    raw_snaps = demo.get("snapshots") or []
    if isinstance(raw_snaps, dict):
        raw_snaps = raw_snaps.get("rows", [])
    snapshots: dict[tuple[int, str], list[list[Any]]] = defaultdict(list)
    for row in raw_snaps if isinstance(raw_snaps, list) else []:
        if not isinstance(row, dict):
            continue
        rn, sid = round_for(row), row.get("steamid", row.get("steam_id"))
        if rn is None or sid is None:
            continue
        vals = [_num(row.get(k)) for k in ("tick", "x", "y", "z", "yaw", "pitch", "health", "armor")]
        tick = max(0, int(vals[0] or 0))
        xyz = [None if v is None else int(round(v / scale)) for v in vals[1:4]]
        yawpitch = [None if v is None else int(round(v * 10)) for v in vals[4:6]]
        hp = [None if v is None else max(0, int(v)) for v in vals[6:8]]
        money_val = _num(row.get("money"))
        eq_val = _num(row.get("equipment_value"))
        snapshots[(rn, str(sid))].append([tick, *xyz, *yawpitch, *hp, row.get("alive") if isinstance(row.get("alive"), bool) else None,
                                           str(row.get("active_weapon", row.get("weapon"))) if row.get("active_weapon", row.get("weapon")) is not None else None,
                                           max(0, int(money_val)) if money_val is not None else None,
                                           max(0, int(eq_val)) if eq_val is not None else None])

    player_team: dict[str, str] = {}
    for sid, p in player_info.items():
        first = p["sides"][0] if p["sides"] else None
        if first:
            player_team[sid] = f"team:initial-{first.lower()}"
    team_ids = ["team:initial-ct", "team:initial-t"]
    teams_out = [{"team_id": tid, "display_name": "Starting CT roster" if tid.endswith("ct") else "Starting T roster",
                  "score": None, "player_ids": [f"steam:{sid}" for sid, t in player_team.items() if t == tid], "side_by_half": []} for tid in team_ids]

    # Check round uniqueness & monotonic ordering
    seen_round_nums: set[int] = set()
    dup_rounds: list[int] = []
    out_of_order_rounds = False
    prev_rn = 0
    for ix, source in enumerate(rounds):
        rn = int(_num(source.get("round_num")) or ix + 1)
        if rn in seen_round_nums:
            dup_rounds.append(rn)
        seen_round_nums.add(rn)
        if rn < prev_rn:
            out_of_order_rounds = True
        prev_rn = rn
    if dup_rounds or out_of_order_rounds:
        quality_checks.append({
            "check_id": "round_uniqueness_and_order",
            "status": "failed",
            "message": f"Round sequence anomaly (duplicates={dup_rounds}, out_of_order={out_of_order_rounds}).",
            "round_id": None,
        })
        warnings.append("Round numbering has duplicates or out-of-order entries.")
    else:
        quality_checks.append({
            "check_id": "round_uniqueness_and_order",
            "status": "passed",
            "message": f"All {len(rounds)} round numbers are unique and strictly ordered.",
            "round_id": None,
        })

    # Build round side maps from each observed player's side and initial roster.
    overview_rounds = []
    winner_by_team = Counter()
    rounds_with_winner_side = 0
    mapped_winner_rounds = 0
    non_knife_rounds_played = 0
    key_moments = []

    team_opening_won = Counter()
    team_pistol_won = Counter()
    team_post_plant_won = Counter()

    for ix, source in enumerate(rounds):
        rn = int(_num(source.get("round_num")) or ix + 1)
        rid = f"round:{rn}"
        start = source.get("start_tick")
        live = source.get("freeze_end_tick", start)
        end = source.get("official_end_tick", source.get("end_tick"))
        nums = [_num(x) for x in (start, live, end)]
        status = "valid"
        if any(x is None for x in nums) or (nums[0] is not None and nums[1] is not None and nums[1] < nums[0]) or (nums[1] is not None and nums[2] is not None and nums[2] < nums[1]):
            status = "invalid"
            warnings.append(f"Round {rn} has missing or inconsistent tick boundaries.")
        elif nums[0] == nums[1] or nums[1] == nums[2]:
            status = "degraded"
            warnings.append(f"Round {rn} has a zero-length boundary interval; duration was retained as decoded.")
        quality_checks.append({"check_id": "round_boundaries", "status": "passed" if status == "valid" else "failed" if status == "invalid" else "warning",
                               "message": f"Round {rn} boundary status: {status}.", "round_id": rid})

        side_votes: dict[str, Counter] = defaultdict(Counter)
        r_events = event_rows_by_round.get(rn, [])
        for ev in r_events:
            sid = str(ev.get("actor_id", "")).removeprefix("steam:")
            tm = player_team.get(sid)
            if tm and ev.get("side"):
                side_votes[tm][ev["side"]] += 1
            for target in ev["target_ids"]:
                tsid = str(target).removeprefix("steam:")
                tteam = player_team.get(tsid)
                if tteam:
                    raw_side = ev.get("data", {}).get("victim_side")
                    if _side(raw_side):
                        side_votes[tteam][_side(raw_side)] += 1
        sides = {tid: (votes.most_common(1)[0][0] if votes else None) for tid, votes in side_votes.items()}
        # Deduce complementary side if only one team voted in this round
        if sides.get("team:initial-ct") in ("CT", "T") and not sides.get("team:initial-t"):
            sides["team:initial-t"] = "T" if sides["team:initial-ct"] == "CT" else "CT"
        elif sides.get("team:initial-t") in ("CT", "T") and not sides.get("team:initial-ct"):
            sides["team:initial-ct"] = "T" if sides["team:initial-t"] == "CT" else "CT"

        # Fill team_id on each round event once round sides are known
        for ev in r_events:
            sid = str(ev.get("actor_id") or "").removeprefix("steam:")
            if sid and sid in player_team:
                ev["team_id"] = player_team[sid]
            elif ev.get("side"):
                ev["team_id"] = next((tid for tid, s in sides.items() if s == ev["side"]), None)

        is_knife = bool(source.get("is_knife_round"))
        winner_side = _side(source.get("winner_side"))
        if winner_side and not is_knife:
            rounds_with_winner_side += 1
        winner_team = next((tid for tid, side in sides.items() if side == winner_side), None)
        if winner_team and not is_knife:
            winner_by_team[winner_team] += 1
            mapped_winner_rounds += 1
        if not is_knife:
            non_knife_rounds_played += 1

        half = max(1, (rn - 1) // 12 + 1) if rn <= 24 else 3 + ((rn - 25) // 6)
        phase = "knife" if is_knife else "regulation" if rn <= 24 else "overtime"
        for team in teams_out:
            side = sides.get(team["team_id"])
            if side and half is not None and not any(x["half"] == half for x in team["side_by_half"]):
                team["side_by_half"].append({"half": half, "side": side})

        round_econ = [e for e in economy if int(_num(e.get("round_num")) or -1) == rn]
        duration = ((nums[2] - nums[1]) / tick_rate) if tick_rate and nums[1] is not None and nums[2] is not None and nums[2] >= nums[1] else None

        if nums[0] is not None and nums[2] is not None:
            out_of_range = [ev for ev in r_events if ev["tick"] < nums[0] or ev["tick"] > nums[2]]
            quality_checks.append({"check_id": "event_ticks_within_round", "status": "warning" if out_of_range else "passed",
                "message": f"{len(out_of_range)} normalized event ticks fall outside the decoded round boundaries.", "round_id": rid,
                **({"event_ids": [ev["event_id"] for ev in out_of_range]} if out_of_range else {})})
            if out_of_range:
                warnings.append(f"Round {rn} has {len(out_of_range)} event(s) outside its decoded tick boundaries.")
                if status == "valid":
                    status = "degraded"

        economy_status = "complete" if len(round_econ) >= 2 else "partial" if round_econ else "unavailable"
        key_kill = next((e for e in r_events if e["type"] == "kill"), None)
        if key_kill:
            key_moments.append({"round_id": rid, "event_id": key_kill["event_id"], "tick": key_kill["tick"], "category": "first_kill", "importance": "medium", "factual_label": "First recorded kill in round"})
        bomb_plant = next((e for e in r_events if e["type"] == "bomb" and "plant" in str(e.get("data", {}).get("event", "")).lower()), None)
        bomb_defuse = next((e for e in r_events if e["type"] == "bomb" and "defus" in str(e.get("data", {}).get("event", "")).lower()), None)
        key_ids = []
        for km in (key_kill, bomb_plant, bomb_defuse):
            if km and km["event_id"] not in key_ids:
                key_ids.append(km["event_id"])

        if not is_knife and winner_team:
            if key_kill and key_kill.get("team_id") == winner_team:
                team_opening_won[winner_team] += 1
            if rn in (1, 13):
                team_pistol_won[winner_team] += 1
            if bomb_plant and sides.get(winner_team) == "T":
                team_post_plant_won[winner_team] += 1

        overview_rounds.append({"round_id": rid, "round_number": rn, "half": half, "winner_team_id": winner_team,
            "winner_side": winner_side, "start_tick": int(nums[0]) if nums[0] is not None else None,
            "live_start_tick": int(nums[1]) if nums[1] is not None else None, "end_tick": int(nums[2]) if nums[2] is not None else None,
            "duration_seconds": round(duration, 3) if duration is not None else None, "economy_status": economy_status,
            "quality_status": status, "key_event_ids": key_ids,
            "round_summary": f"Phase: {phase}; winner side: {winner_side or 'unknown'}; recorded events: {len(r_events)}."})

        snapshots_for_round = []
        for (snap_rn, sid), rows in snapshots.items():
            if snap_rn == rn:
                interval = _num(extraction.get("snapshot_sampling_seconds"))
                snapshots_for_round.append({"player_id": f"steam:{sid}",
                    "sampling": {"base_interval_ticks": int(round(interval * tick_rate)) if interval and tick_rate else None, "event_window_sampling": "none"},
                    "columns": ["tick", "x_q", "y_q", "z_q", "yaw_tenths", "pitch_tenths", "health", "armor", "alive", "active_weapon", "money", "equipment_value"],
                    "rows": sorted(rows, key=lambda x: x[0])})

        # Preserve available purchases with nullable prices; never infer prices.
        purchases = []
        for item in _rows(raw, "item_events"):
            if round_for(item) != rn:
                continue
            action = str(item.get("event", item.get("action", ""))).casefold()
            if action and not any(word in action for word in ("buy", "purchase")):
                continue
            purchase_tick = _num(item.get("tick", item.get("start_tick")))
            item_sid = item.get("steamid", item.get("player_steamid", item.get("userid_steamid")))
            item_name = item.get("item", item.get("item_name", item.get("weapon", item.get("name"))))
            if purchase_tick is None or item_sid is None or item_name is None:
                continue
            price = _num(item.get("price"))
            purchases.append({"tick": max(0, int(purchase_tick)), "player_id": f"steam:{item_sid}",
                              "item_id": str(item_name), "price": max(0, int(price)) if price is not None else None})

        team_start_values = {}
        for econ_row in round_econ:
            side = _side(econ_row.get("side"))
            team = next((tid for tid, s in sides.items() if s == side), None)
            if team:
                eq_v = _num(econ_row.get("equipment_value"))
                team_start_values[team] = max(0, int(eq_v)) if eq_v is not None else None

        deep_rounds.append({"round_id": rid, "round_number": rn, "half": half, "phase": phase,
            "side_by_team": sides, "boundaries": {"freeze_start_tick": int(nums[0]) if nums[0] is not None else None,
                "live_start_tick": int(nums[1]) if nums[1] is not None else None, "end_tick": int(nums[2]) if nums[2] is not None else None,
                "official_end_tick": int(_num(source.get("official_end_tick"))) if _num(source.get("official_end_tick")) is not None else None,
                "duration_seconds_live": round(duration, 3) if duration is not None else None, "status": status,
                "source_event_ids": []},
            "outcome": {"winner_team_id": winner_team, "winner_side": winner_side, "reason": source.get("reason_name", source.get("reason"))},
            "economy": {"status": "complete" if len(round_econ) >= 2 else "partial" if round_econ or purchases else "unavailable",
                        "team_start_values": team_start_values, "purchases": purchases},
            "events": r_events, "snapshots_by_player": snapshots_for_round, "utility_throws": utility_by_round.get(rn, [])})

    # Populate team scores only when the round-side mapping establishes winners.
    team_mapping_complete = (rounds_with_winner_side == mapped_winner_rounds and
                             all(team["player_ids"] for team in teams_out))
    for team in teams_out:
        team["score"] = winner_by_team.get(team["team_id"], 0) if team_mapping_complete else None

    if team_mapping_complete:
        total_team_wins = sum(winner_by_team.values())
        quality_checks.append({
            "check_id": "aggregate_reconciliation",
            "status": "passed" if total_team_wins == rounds_with_winner_side else "warning",
            "message": f"Team wins sum ({total_team_wins}) vs non-knife rounds with winner_side ({rounds_with_winner_side}).",
            "round_id": None,
        })
    else:
        quality_checks.append({
            "check_id": "aggregate_reconciliation",
            "status": "warning",
            "message": "Could not attribute every round winner to a persistent team roster.",
            "round_id": None,
        })

    # Compute event-backed per-player aggregates for KAST, openings, trades, blinds, utility damage
    trade_window_ticks = int(round((tick_rate or 64) * 5))
    util_weapons = {"hegrenade", "inferno", "incgrenade", "molotov", "flashbang", "smokegrenade", "decoy"}

    event_kills_by_p: Counter = Counter()
    event_deaths_by_p: Counter = Counter()
    event_hs_by_p: Counter = Counter()
    event_assists_by_p: Counter = Counter()
    event_dmg_by_p: Counter = Counter()
    event_util_dmg_by_p: Counter = Counter()
    event_opening_k: Counter = Counter()
    event_opening_d: Counter = Counter()
    event_trade_k: Counter = Counter()
    event_untraded_d: Counter = Counter()
    event_enemy_blinds: Counter = Counter()
    event_team_blinds: Counter = Counter()
    event_self_blinds: Counter = Counter()
    kast_rounds_by_p: Counter = Counter()
    played_rounds_by_p: set[tuple[str, int]] = set()

    for dr in deep_rounds:
        if dr["phase"] == "knife":
            continue
        rn = dr["round_number"]
        r_kills = [ev for ev in dr["events"] if ev["type"] == "kill"]
        if r_kills:
            first_k = r_kills[0]
            if first_k.get("actor_id"):
                event_opening_k[first_k["actor_id"]] += 1
            if first_k.get("target_ids"):
                event_opening_d[first_k["target_ids"][0]] += 1

        # Track per-round survival / KAST
        dead_in_round: dict[str, dict[str, Any]] = {}
        got_k_or_a: set[str] = set()
        traded_victims: set[str] = set()

        for k_ev in r_kills:
            att = k_ev.get("actor_id")
            vic = k_ev["target_ids"][0] if k_ev.get("target_ids") else None
            assister_sid = k_ev.get("data", {}).get("assister_steamid")
            assister = f"steam:{assister_sid}" if assister_sid else None
            if att:
                event_kills_by_p[att] += 1
                got_k_or_a.add(att)
                if k_ev.get("data", {}).get("headshot"):
                    event_hs_by_p[att] += 1
            if assister and assister != att:
                event_assists_by_p[assister] += 1
                got_k_or_a.add(assister)
            if vic:
                event_deaths_by_p[vic] += 1
                dead_in_round[vic] = {"tick": k_ev["tick"], "killer": att, "side": _side(k_ev.get("data", {}).get("victim_side"))}

            # Trade check: if previous victim died to `att` within trade window
            is_trade_flag = bool(k_ev.get("data", {}).get("is_trade"))
            matched_trade = False
            if att and vic:
                for prev_vic, prev_info in list(dead_in_round.items()):
                    if prev_vic == vic:
                        continue
                    if prev_info.get("killer") == vic and 0 <= (k_ev["tick"] - prev_info["tick"]) <= trade_window_ticks:
                        traded_victims.add(prev_vic)
                        matched_trade = True
            if is_trade_flag or matched_trade:
                if att:
                    event_trade_k[att] += 1

        for vic, d_info in dead_in_round.items():
            if vic not in traded_victims:
                event_untraded_d[vic] += 1

        for ev in dr["events"]:
            if ev.get("actor_id"):
                played_rounds_by_p.add((ev["actor_id"], rn))
            for tid in ev.get("target_ids", []):
                played_rounds_by_p.add((tid, rn))
            if ev["type"] == "damage" and ev.get("actor_id"):
                dmg_v = _num(ev.get("data", {}).get("dmg_health")) or 0.0
                vic_id = ev["target_ids"][0] if ev.get("target_ids") else None
                if vic_id and vic_id != ev["actor_id"] and _side(ev.get("data", {}).get("attacker_side")) != _side(ev.get("data", {}).get("victim_side")):
                    event_dmg_by_p[ev["actor_id"]] += dmg_v
                    w_norm = str(ev.get("weapon_id") or "").lower().replace("weapon_", "")
                    if w_norm in util_weapons:
                        event_util_dmg_by_p[ev["actor_id"]] += dmg_v
            elif ev["type"] == "blind" and ev.get("actor_id"):
                vic_id = ev["target_ids"][0] if ev.get("target_ids") else None
                a_side = _side(ev.get("data", {}).get("attacker_side")) or ev.get("side")
                v_side = _side(ev.get("data", {}).get("victim_side"))
                if vic_id == ev["actor_id"]:
                    event_self_blinds[ev["actor_id"]] += 1
                elif a_side and v_side and a_side == v_side:
                    event_team_blinds[ev["actor_id"]] += 1
                elif vic_id:
                    event_enemy_blinds[ev["actor_id"]] += 1

        for sid in player_info:
            pid = f"steam:{sid}"
            if (pid in got_k_or_a) or (pid in traded_victims) or (pid not in dead_in_round):
                kast_rounds_by_p[pid] += 1

    players_out = []
    for sid, p in player_info.items():
        player_id = p["player_id"]
        player_stats = next((s for s in stats if str(s.get("steamid", s.get("steam_id"))) == sid and str(s.get("side", "")).lower() in ("", "all", "overall")), None)
        if player_stats is None:
            side_rows = [s for s in stats if str(s.get("steamid", s.get("steam_id"))) == sid]
            if side_rows:
                # Aggregate per-side rows when Awpy only emits CT/T rows
                player_stats = {}
                for col in ("kills", "deaths", "assists", "headshots", "hs_kills", "dmg", "damage", "rounds_played", "opening_kills", "opening_deaths", "trade_kills", "utility_damage", "enemies_flashed"):
                    vals = [_num(sr.get(col)) for sr in side_rows if _num(sr.get(col)) is not None]
                    if vals:
                        player_stats[col] = sum(vals)

        agg_kills = _num(player_stats.get("kills")) if player_stats else None
        agg_deaths = _num(player_stats.get("deaths")) if player_stats else None
        agg_assists = _num(player_stats.get("assists")) if player_stats else None
        agg_hs = _num(player_stats.get("headshots", player_stats.get("hs_kills"))) if player_stats else None
        agg_damage = _num(player_stats.get("dmg", player_stats.get("damage"))) if player_stats else None
        rp = _num(player_stats.get("rounds_played")) if player_stats else None

        ev_rp = sum(1 for (epid, _) in played_rounds_by_p if epid == player_id)
        effective_rp = int(rp) if rp is not None and rp > 0 else (non_knife_rounds_played if non_knife_rounds_played > 0 else (ev_rp or None))
        effective_dmg = round(agg_damage, 1) if agg_damage is not None else (round(event_dmg_by_p[player_id], 1) if damages else None)
        effective_adr = _num(player_stats.get("adr")) if player_stats else None
        if effective_adr is None and effective_dmg is not None and effective_rp:
            effective_adr = round(effective_dmg / effective_rp, 1)

        kast_pct = round((kast_rounds_by_p[player_id] / non_knife_rounds_played) * 100.0, 1) if non_knife_rounds_played > 0 and kills else None
        stat_ud = _num(player_stats.get("utility_damage")) if player_stats else None
        if stat_ud is None and damages:
            stat_ud = round(event_util_dmg_by_p[player_id], 1)

        stat_ef = _num(player_stats.get("enemies_flashed")) if player_stats else None
        if stat_ef is None and isinstance(demo.get("datasets", {}).get("blinds"), list):
            stat_ef = event_enemy_blinds[player_id]

        blinds_present = isinstance(demo.get("datasets", {}).get("blinds"), list)

        players_out.append({"player_id": player_id, "display_name": p["name"], "team_id": player_team.get(sid),
            "stats": {
                "rounds_played": effective_rp,
                "kills": int(agg_kills) if agg_kills is not None else (event_kills_by_p[player_id] if kills else None),
                "deaths": int(agg_deaths) if agg_deaths is not None else (event_deaths_by_p[player_id] if kills else None),
                "assists": int(agg_assists) if agg_assists is not None else (event_assists_by_p[player_id] if kills else None),
                "headshot_kills": int(agg_hs) if agg_hs is not None else (event_hs_by_p[player_id] if kills else None),
                "damage_dealt": effective_dmg,
                "adr": round(effective_adr, 1) if effective_adr is not None else None,
                "kast_pct": kast_pct,
                "opening_kills": int(_num(player_stats.get("opening_kills"))) if player_stats and _num(player_stats.get("opening_kills")) is not None else (event_opening_k[player_id] if kills else None),
                "opening_deaths": int(_num(player_stats.get("opening_deaths"))) if player_stats and _num(player_stats.get("opening_deaths")) is not None else (event_opening_d[player_id] if kills else None),
                "trade_kills": int(_num(player_stats.get("trade_kills"))) if player_stats and _num(player_stats.get("trade_kills")) is not None else (event_trade_k[player_id] if kills else None),
                "untraded_deaths": event_untraded_d[player_id] if kills else None,
                "utility_damage": stat_ud,
                "enemy_blinds": int(stat_ef) if stat_ef is not None else None,
                "team_blinds": event_team_blinds[player_id] if blinds_present else None,
                "self_blinds": event_self_blinds[player_id] if blinds_present else None,
            }})
    players_out.sort(key=lambda p: p["player_id"])

    econ_cov = "complete" if (overview_rounds and all(r["economy_status"] == "complete" for r in overview_rounds)) else ("partial" if economy else "unavailable")
    team_metrics = [{
        "team_id": team_id,
        "opening_rounds_won": team_opening_won.get(team_id, 0) if (kills and team_mapping_complete) else None,
        "pistol_rounds_won": team_pistol_won.get(team_id, 0) if team_mapping_complete else None,
        "post_plant_rounds_won": team_post_plant_won.get(team_id, 0) if (bombs and team_mapping_complete) else None,
        "economy_coverage": econ_cov,
    } for team_id in team_ids]

    datasets_present = demo.get("datasets", {}) if isinstance(demo.get("datasets"), dict) else {}

    def count_if_present(name: str, rows: list[dict[str, Any]]) -> int | None:
        return len(rows) if isinstance(datasets_present.get(name), list) else None

    bomb_labels = [str(b.get("event", "")).lower() for b in bombs]
    plants = [label for label in bomb_labels if "plant" in label]
    defuses = [label for label in bomb_labels if "defus" in label]
    bomb_present = isinstance(datasets_present.get("bomb"), list)
    total_counts = {"kills": count_if_present("kills", kills), "damage_records": count_if_present("damages", damages),
                    "shots": count_if_present("shots", shots),
                    "grenade_throws": len(grenade_groups) if isinstance(datasets_present.get("grenades"), list) else None,
                    "bomb_plants": len(plants) if bomb_present else None,
                    "bomb_defuses": len(defuses) if bomb_present else None}

    quality_checks.append({
        "check_id": "source_pair_consistency",
        "status": "passed",
        "message": f"Overview and deep share match_id={match_id} and source_sha256.",
        "round_id": None,
    })

    deep_quality = "invalid" if any(c["status"] == "failed" for c in quality_checks) else "degraded" if warnings or any(c["status"] == "warning" for c in quality_checks) else "valid"
    if unassigned:
        warnings.append(f"{unassigned} normalized event rows could not be assigned to a round.")
        if deep_quality == "valid":
            deep_quality = "degraded"
    snap_count = len(raw_snaps) if isinstance(raw_snaps, list) else None
    snapshots_requested = bool(raw_snaps) or extraction.get("snapshot_sampling_seconds") is not None
    overview = {"contract": "cs2-ai-overview", "contract_version": "1.0.0",
        "provenance": {"match_id": match_id, "source_file_name": "+".join(str(s.get("file_name", "")) for s in source_files) if source_files else "",
            "source_file_size_bytes": sum(int(s.get("file_size_bytes", 0)) for s in source_files) if source_files else 0,
            "source_sha256": source_hash, "extracted_at_utc": extraction.get("extracted_at_utc") or datetime.now(timezone.utc).isoformat(),
            "extractor": {"name": extraction.get("tool", "cs2-demo-extractor"), "version": extraction.get("tool_version", "unknown"),
                          "decoder": extraction.get("decoder", "Awpy"), "decoder_version": extraction.get("decoder_version", "unknown")},
            "deep_file_name": deep_file, "deep_file_sha256": None},
        "match": {"map_name": header.get("map_name"), "tick_rate": tick_rate,
                  "playback_ticks": max(0, int(_num(header.get("playback_ticks", header.get("playback_frames"))))) if _num(header.get("playback_ticks", header.get("playback_frames"))) is not None else None,
                  "team_score": {team["team_id"]: team["score"] for team in teams_out},
                  "winner_team_id": next((team["team_id"] for team in teams_out if team["score"] is not None and team["score"] > max((other["score"] for other in teams_out if other["score"] is not None and other["team_id"] != team["team_id"]), default=-1)), None),
                  "match_date": header.get("date"), "site_match_id": None},
        "teams": teams_out, "players": players_out,
        "summary": {"rounds_played": len(rounds), "rounds_won_by_team": {tid: winner_by_team.get(tid, 0) if team_mapping_complete else None for tid in team_ids},
                    "event_counts": total_counts, "team_metrics": team_metrics},
        "rounds": overview_rounds, "key_moments": key_moments,
        "coverage": {"player_positions": _availability(snap_count, "Snapshots were requested but unavailable." if snapshots_requested and not snap_count else "No player snapshots were sampled." if not snapshots_requested else None, requested=snapshots_requested),
                     "economy": _availability(len(economy), "Economy table is absent or empty." if not economy else None),
                     "shots": _availability(len(shots), "Shots table is absent or empty." if not shots else None),
                     "utility_paths": _availability(len(grenades), ("Some grenade trajectories lacked coordinates." if skipped_trajectory_groups else "Grenade trajectories are absent or empty." if not grenades else None)),
                     "voice_comms": {"status": "unavailable", "record_count": None, "reason": "Voice communications are not decoded."}},
        "quality": {"status": deep_quality, "checks": quality_checks, "warnings": list(dict.fromkeys(warnings))}}
    deep = {"contract": "cs2-ai-deep", "contract_version": "1.0.0",
        "provenance": {"match_id": match_id, "source_sha256": source_hash, "overview_file_name": overview_file,
                       "extractor_version": extraction.get("tool_version", "unknown"), "decoder_version": extraction.get("decoder_version", "unknown")},
        "coordinate_system": {"map_name": header.get("map_name"), "axis_order": ["x", "y", "z"], "coordinate_unit": "decoder_game_units", "quantization_game_units": scale},
        "player_index": [{"player_id": p["player_id"], "display_name": p["display_name"], "team_id": p["team_id"]} for p in players_out],
        "rounds": deep_rounds,
        "coverage": {"events": _deep_availability(sum(len(r["events"]) for r in deep_rounds), "Some events were not assigned to rounds." if unassigned else None),
                     "snapshots": _deep_availability(snap_count, "Snapshots were requested but unavailable." if snapshots_requested and not snap_count else "Snapshots were not requested." if not snapshots_requested else None, requested=snapshots_requested),
                     "economy": _deep_availability(len(economy), "Economy is partial when fewer than two side rows exist per round." if economy else "No economy rows decoded."),
                     "utility_paths": _deep_availability(len(grenades), ("Some grenade trajectories lacked coordinates." if skipped_trajectory_groups else "No grenade trajectories decoded." if not grenades else None)),
                     "unassigned_event_count": unassigned},
        "quality": {"status": deep_quality, "checks": quality_checks, "warnings": list(dict.fromkeys(warnings))}}
    return overview, deep


def build_web_preview(raw: dict[str, Any], overview: dict[str, Any], deep: dict[str, Any]) -> dict[str, Any]:
    """Return auxiliary scoreboard/MVP hints for the website admin table without polluting overview schema."""
    demo = raw.get("demo", {})
    stats = _rows(raw, "stats")
    roster = _rows(raw, "players")
    rounds = sorted(_rows(raw, "rounds"), key=lambda r: _num(r.get("round_num")) or 0)
    names_seen: dict[str, list[str]] = defaultdict(list)
    mvps_by_steamid: dict[str, int] = {}
    scoreboard_by_steamid: dict[str, dict[str, Any]] = {}

    for row in roster + stats:
        sid_raw = row.get("steamid", row.get("steam_id"))
        if sid_raw in (None, "", 0, "0"):
            continue
        sid = str(sid_raw).strip()
        nm = str(row.get("name") or "").strip()
        if nm and nm not in names_seen[sid]:
            names_seen[sid].append(nm)
        if str(row.get("side", "")).lower() in ("", "all", "overall"):
            mvp_v = _num(row.get("mvps"))
            if mvp_v is not None:
                mvps_by_steamid[sid] = int(mvp_v)

    for p in overview.get("players", []):
        sid = str(p.get("player_id", "")).removeprefix("steam:")
        st = p.get("stats", {})
        k = st.get("kills") or 0
        hs_k = st.get("headshot_kills") or 0
        hs_pct = round((hs_k / k) * 100.0, 1) if k > 0 and st.get("headshot_kills") is not None else None
        scoreboard_by_steamid[sid] = {
            "steamid": sid,
            "name": p.get("display_name") or sid,
            "team_id": p.get("team_id"),
            "kills": st.get("kills"),
            "deaths": st.get("deaths"),
            "assists": st.get("assists"),
            "headshot_kills": st.get("headshot_kills"),
            "hs_percent": hs_pct,
            "damage_dealt": st.get("damage_dealt"),
            "adr": st.get("adr"),
            "utility_damage": st.get("utility_damage"),
            "enemy_blinds": st.get("enemy_blinds"),
            "mvps": mvps_by_steamid.get(sid),
        }

    return {
        "mvps_by_steamid": mvps_by_steamid,
        "names_seen_by_steamid": dict(names_seen),
        "scoreboard_by_steamid": scoreboard_by_steamid,
        "non_knife_round_numbers": [r["round_number"] for r in deep.get("rounds", []) if r.get("phase") != "knife"],
        "knife_round_numbers": [int(_num(r.get("round_num")) or 0) for r in rounds if r.get("is_knife_round")],
    }

