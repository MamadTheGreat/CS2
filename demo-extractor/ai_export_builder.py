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


def _build_player_coaching_metrics(player: dict[str, Any], round_data_reliable: bool) -> list[dict[str, Any]]:
    """Build deterministic match-aggregate metrics; round-level claims are intentionally excluded."""
    stats = player.get("stats") or {}
    metrics: list[dict[str, Any]] = []

    def add(name: str, numerator: Any, denominator: Any, unit: str, formula: str,
            *, decimals: int = 3, limitation: str | None = None) -> None:
        n, d = _num(numerator), _num(denominator)
        sample_size = int(d) if d is not None and d >= 0 else None
        status, value = "available", None
        if n is None or d is None or d <= 0:
            status = "unavailable"
            limitation = limitation or "Required aggregate values are missing or the denominator is zero."
        else:
            ratio = (n / d) * (100 if unit == "percent" else 1)
            value = round(ratio, decimals)
            if (sample_size is not None and sample_size < 10) or limitation is not None:
                status = "limited"
                limitation = limitation or "Small sample; use as a prompt for review, not a stable player trait."
        metrics.append({"name": name, "value": value, "numerator": n, "denominator": d,
                        "unit": unit, "formula": formula, "sample_size": sample_size,
                        "status": status, "confidence": "moderate" if status == "available" else "low",
                        "evidence_scope": "match_aggregate", "eligible_for_coaching": value is not None,
                        "limitation": limitation})

    kills, deaths, rounds = stats.get("kills"), stats.get("deaths"), stats.get("rounds_played")
    assists, damage = stats.get("assists"), stats.get("damage_dealt")
    headshots = stats.get("headshot_kills")
    opening_kills, opening_deaths = stats.get("opening_kills"), stats.get("opening_deaths")
    untraded, utility_damage = stats.get("untraded_deaths"), stats.get("utility_damage")
    add("kd_ratio", kills, deaths, "ratio", "kills / deaths")
    add("kills_per_round", kills, rounds, "per_round", "kills / rounds_played")
    add("deaths_per_round", deaths, rounds, "per_round", "deaths / rounds_played")
    add("assists_per_round", assists, rounds, "per_round", "assists / rounds_played")
    add("headshot_kill_pct", headshots, kills, "percent", "headshot_kills / kills * 100", decimals=1)
    add("damage_per_round", damage, rounds, "per_round", "damage_dealt / rounds_played", decimals=1)
    if round_data_reliable and opening_kills is not None and opening_deaths is not None:
        opening_total = (_num(opening_kills) or 0) + (_num(opening_deaths) or 0)
        add("opening_duel_win_pct", opening_kills, opening_total, "percent",
            "opening_kills / (opening_kills + opening_deaths) * 100", decimals=1,
            limitation="Small number of opening duels; do not generalize from this match alone.")
    else:
        add("opening_duel_win_pct", None, None, "percent",
            "opening_kills / (opening_kills + opening_deaths) * 100", decimals=1,
            limitation="Round/event assignment is not reliable enough for opening-duel analysis.")
    if round_data_reliable:
        add("untraded_death_pct", untraded, deaths, "percent", "untraded_deaths / deaths * 100", decimals=1)
    else:
        add("untraded_death_pct", None, None, "percent", "untraded_deaths / deaths * 100", decimals=1,
            limitation="Round/event assignment is not reliable enough for traded-death analysis.")
    rn, dn = _num(rounds), _num(deaths)
    if rn is not None and dn is not None and 0 <= dn <= rn:
        add("round_survival_pct", rn - dn, rn, "percent",
            "(rounds_played - deaths) / rounds_played * 100", decimals=1,
            limitation="Aggregate estimate assumes at most one death per player per round.")
    add("utility_damage_per_round", utility_damage, rounds, "damage_per_round",
        "utility_damage / rounds_played", decimals=1)
    return metrics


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
    for row in roster + stats:
        sid = row.get("steamid", row.get("steam_id"))
        if sid in (None, "", 0, "0"):
            continue
        sid = str(sid)
        info = player_info.setdefault(sid, {"player_id": f"steam:{sid}", "name": str(row.get("name") or sid), "sides": []})
        side = _side(row.get("side"))
        if side and side not in info["sides"]:
            info["sides"].append(side)
        if row.get("name"):
            info["name"] = str(row["name"])

    # Build normalized canonical events and a per-round event index.
    deep_rounds: list[dict[str, Any]] = []
    event_lookup: dict[int, list[dict[str, Any]]] = defaultdict(list)
    event_rows_by_round: dict[int, list[dict[str, Any]]] = defaultdict(list)
    quality_checks: list[dict[str, Any]] = []
    warnings = list(extraction.get("warnings") or [])
    unassigned = 0

    def add_event(rn: int | None, tick: Any, etype: str, actor: Any, targets: list[Any], side: Any,
                  weapon: Any, position: Any, source: str, data: dict[str, Any],
                  extra: dict[str, Any] | None = None) -> None:
        nonlocal unassigned
        tick_value = _num(tick)
        if rn is None or tick_value is None:
            unassigned += 1
            return
        tick_n = int(tick_value)
        event_id = f"r{rn}:e{len(event_rows_by_round[rn]) + 1}"
        ev = {"event_id": event_id, "tick": tick_n,
              "elapsed_seconds": round(tick_n / tick_rate, 3) if tick_rate else None,
              "type": etype, "actor_id": actor, "target_ids": [x for x in targets if x],
              "team_id": None, "side": _side(side), "weapon_id": str(weapon) if weapon else None,
              "position": position, "data_source": source, "data": data}
        if extra:
            for ek, ev_val in extra.items():
                if ev_val is not None:
                    ev[ek] = ev_val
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
        att_pos = row.get("attacker_position") if isinstance(row.get("attacker_position"), dict) else row.get("position")
        vic_pos = row.get("victim_position") if isinstance(row.get("victim_position"), dict) else None
        add_event(round_for(row), row.get("tick"), "kill", f"steam:{attacker}" if attacker else None,
                  [f"steam:{victim}" if victim else None], row.get("attacker_side"), row.get("weapon"), att_pos,
                  "kills", {k: row.get(k) for k in ("headshot", "is_trade", "hitgroup", "attacker_side", "victim_side")},
                  {"target_position": vic_pos} if vic_pos else None)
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
            coordinates = [_num(p.get(k)) for k in ("x", "y", "z")]
            if any(value is None for value in coordinates):
                continue
            xyz = [int(round(value / scale)) for value in coordinates]
            encoded.append([tick, *xyz])
        if not encoded:
            skipped_trajectory_groups += 1
            continue
        deltas = [[cur[0]-prev[0], cur[1]-prev[1], cur[2]-prev[2], cur[3]-prev[3]] for prev, cur in zip(encoded, encoded[1:])]
        pos = lambda p: {"x": round(p[0]*scale, 3), "y": round(p[1]*scale, 3), "z": round(p[2]*scale, 3)}
        utility_by_round[rn].append({"throw_id": f"r{rn}:u{i}", "player_id": f"steam:{sid}" if sid else None,
            "utility_type": str(utility_type or "unknown"), "throw_tick": int(_num(start_tick) or encoded[0][0]),
            "detonate_tick": encoded[-1][0], "start_position": pos(encoded[0][1:]), "end_position": pos(encoded[-1][1:]),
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
        tick = int(vals[0] or 0)
        xyz = [None if v is None else int(round(v / scale)) for v in vals[1:4]]
        yawpitch = [None if v is None else int(round(v * 10)) for v in vals[4:6]]
        hp = [None if v is None else int(v) for v in vals[6:8]]
        snapshots[(rn, str(sid))].append([tick, *xyz, *yawpitch, *hp, row.get("alive") if isinstance(row.get("alive"), bool) else None,
                                           str(row.get("active_weapon", row.get("weapon"))) if row.get("active_weapon", row.get("weapon")) is not None else None,
                                           int(_num(row.get("money"))) if _num(row.get("money")) is not None else None,
                                           int(_num(row.get("equipment_value"))) if _num(row.get("equipment_value")) is not None else None])

    player_team: dict[str, str] = {}
    for sid, p in player_info.items():
        first = p["sides"][0] if p["sides"] else None
        if first:
            player_team[sid] = f"team:initial-{first.lower()}"
    team_ids = ["team:initial-ct", "team:initial-t"]
    teams_out = [{"team_id": tid, "display_name": "Starting CT roster" if tid.endswith("ct") else "Starting T roster",
                  "score": None, "player_ids": [f"steam:{sid}" for sid, t in player_team.items() if t == tid], "side_by_half": []} for tid in team_ids]

    # Build round side maps from each observed player's side and initial roster.
    overview_rounds = []
    winner_by_team = Counter()
    rounds_with_winner_side = 0
    mapped_winner_rounds = 0
    key_moments = []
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
        for ev in event_rows_by_round.get(rn, []):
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
        winner_side = _side(source.get("winner_side"))
        if winner_side:
            rounds_with_winner_side += 1
        winner_team = next((tid for tid, side in sides.items() if side == winner_side), None)
        if winner_team:
            winner_by_team[winner_team] += 1
            mapped_winner_rounds += 1
        half = max(1, (rn - 1) // 12 + 1) if rn <= 24 else None
        for team in teams_out:
            side = sides.get(team["team_id"])
            if side and half is not None and not any(x["half"] == half for x in team["side_by_half"]):
                team["side_by_half"].append({"half": half, "side": side})
        round_econ = [e for e in economy if int(_num(e.get("round_num")) or -1) == rn]
        duration = ((nums[2] - nums[1]) / tick_rate) if tick_rate and nums[1] is not None and nums[2] is not None and nums[2] >= nums[1] else None
        r_events = event_rows_by_round.get(rn, [])
        if nums[0] is not None and nums[2] is not None:
            out_of_range = [ev for ev in r_events if ev["tick"] < nums[0] or ev["tick"] > nums[2]]
            quality_checks.append({"check_id": "event_ticks_within_round", "status": "warning" if out_of_range else "passed",
                "message": f"{len(out_of_range)} normalized event ticks fall outside the decoded round boundaries.", "round_id": rid})
            if out_of_range:
                warnings.append(f"Round {rn} has {len(out_of_range)} event(s) outside its decoded tick boundaries.")
                if status == "valid":
                    status = "degraded"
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
        overview_rounds.append({"round_id": rid, "round_number": rn, "half": half, "winner_team_id": winner_team,
            "winner_side": winner_side, "start_tick": int(nums[0]) if nums[0] is not None else None,
            "live_start_tick": int(nums[1]) if nums[1] is not None else None, "end_tick": int(nums[2]) if nums[2] is not None else None,
            "duration_seconds": round(duration, 3) if duration is not None else None, "economy_status": economy_status,
            "quality_status": status, "key_event_ids": [key_kill["event_id"]] if key_kill else [],
            "round_summary": f"Winner side: {winner_side or 'unknown'}; recorded events: {len(r_events)}."})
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
            purchases.append({"tick": int(purchase_tick), "player_id": f"steam:{item_sid}",
                              "item_id": str(item_name), "price": int(price) if price is not None else None})
        team_start_values = {}
        for econ_row in round_econ:
            side = _side(econ_row.get("side"))
            team = next((tid for tid, s in sides.items() if s == side), None)
            if team:
                team_start_values[team] = int(_num(econ_row.get("equipment_value"))) if _num(econ_row.get("equipment_value")) is not None else None
        deep_rounds.append({"round_id": rid, "round_number": rn, "half": half, "phase": "knife" if source.get("is_knife_round") else "regulation" if rn <= 24 else "unknown",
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
    players_out = []
    for sid, p in player_info.items():
        player_id = p["player_id"]
        player_stats = next((s for s in stats if str(s.get("steamid", s.get("steam_id"))) == sid and str(s.get("side", "")).lower() in ("", "all", "overall")), None)
        agg_kills = _num(player_stats.get("kills")) if player_stats else None
        agg_deaths = _num(player_stats.get("deaths")) if player_stats else None
        agg_assists = _num(player_stats.get("assists")) if player_stats else None
        agg_hs = _num(player_stats.get("headshots", player_stats.get("hs_kills"))) if player_stats else None
        agg_damage = _num(player_stats.get("dmg", player_stats.get("damage"))) if player_stats else None
        rp = _num(player_stats.get("rounds_played")) if player_stats else None
        p_rounds = [r for r in deep_rounds if any(e.get("actor_id") == player_id or player_id in e.get("target_ids", []) for e in r["events"])]
        players_out.append({"player_id": player_id, "display_name": p["name"], "team_id": player_team.get(sid),
            "stats": {"rounds_played": int(rp) if rp is not None else (len(p_rounds) or None),
                "kills": int(agg_kills) if agg_kills is not None else None, "deaths": int(agg_deaths) if agg_deaths is not None else None,
                "assists": int(agg_assists) if agg_assists is not None else None, "headshot_kills": int(agg_hs) if agg_hs is not None else None,
                "damage_dealt": agg_damage, "adr": _num(player_stats.get("adr")) if player_stats else None,
                "kast_pct": None, "opening_kills": int(_num(player_stats.get("opening_kills"))) if player_stats and _num(player_stats.get("opening_kills")) is not None else None,
                "opening_deaths": int(_num(player_stats.get("opening_deaths"))) if player_stats and _num(player_stats.get("opening_deaths")) is not None else None,
                "trade_kills": int(_num(player_stats.get("trade_kills"))) if player_stats and _num(player_stats.get("trade_kills")) is not None else None,
                "untraded_deaths": None, "utility_damage": _num(player_stats.get("utility_damage")) if player_stats else None,
                "enemy_blinds": int(_num(player_stats.get("enemies_flashed"))) if player_stats and _num(player_stats.get("enemies_flashed")) is not None else None,
                "team_blinds": None, "self_blinds": None}})
    players_out.sort(key=lambda p: p["player_id"])

    team_metrics = [{"team_id": team_id, "opening_rounds_won": None, "pistol_rounds_won": None,
                     "post_plant_rounds_won": None, "economy_coverage": "partial" if economy else "unavailable"} for team_id in team_ids]
    round_stats_reliable = bool(overview_rounds) and all(r.get("quality_status") == "valid" for r in overview_rounds)
    coaching_metrics = {"schema_version": "1.0.0", "calculator_version": "1.0.0", "player_metrics": [
        {"player_id": player["player_id"], "metrics": _build_player_coaching_metrics(player, round_stats_reliable)}
        for player in players_out
    ]}
    datasets_present = demo.get("datasets", {}) if isinstance(demo.get("datasets"), dict) else {}
    def count_if_present(name: str, rows: list[dict[str, Any]]) -> int | None:
        return len(rows) if isinstance(datasets_present.get(name), list) else None
    bomb_labels = [str(b.get("event", "")).lower() for b in bombs]
    plants = [label for label in bomb_labels if "plant" in label]
    defuses = [label for label in bomb_labels if "defus" in label]
    total_counts = {"kills": count_if_present("kills", kills), "damage_records": count_if_present("damages", damages),
                    "shots": count_if_present("shots", shots),
                    "grenade_throws": len(grenade_groups) if isinstance(datasets_present.get("grenades"), list) else None,
                    "bomb_plants": len(plants) if plants else (0 if not bombs and isinstance(datasets_present.get("bomb"), list) else None),
                    "bomb_defuses": len(defuses) if defuses else (0 if not bombs and isinstance(datasets_present.get("bomb"), list) else None)}
    deep_quality = "invalid" if any(c["status"] == "failed" for c in quality_checks) else "degraded" if warnings or any(c["status"] == "warning" for c in quality_checks) else "valid"
    if unassigned:
        warnings.append(f"{unassigned} normalized event rows could not be assigned to a round.")
        deep_quality = "degraded"
    snap_count = len(raw_snaps) if isinstance(raw_snaps, list) else None
    snapshots_requested = bool(raw_snaps) or extraction.get("snapshot_sampling_seconds") is not None
    overview = {"contract": "cs2-ai-overview", "contract_version": "1.1.0",
        "provenance": {"match_id": match_id, "source_file_name": "+".join(str(s.get("file_name", "")) for s in source_files) if source_files else "",
            "source_file_size_bytes": sum(int(s.get("file_size_bytes", 0)) for s in source_files) if source_files else 0,
            "source_sha256": source_hash, "extracted_at_utc": extraction.get("extracted_at_utc") or datetime.now(timezone.utc).isoformat(),
            "extractor": {"name": extraction.get("tool", "cs2-demo-extractor"), "version": extraction.get("tool_version", "unknown"),
                          "decoder": extraction.get("decoder", "Awpy"), "decoder_version": extraction.get("decoder_version", "unknown")},
            "deep_file_name": deep_file, "deep_file_sha256": None},
        "match": {"map_name": header.get("map_name"), "tick_rate": tick_rate,
                  "playback_ticks": int(_num(header.get("playback_ticks", header.get("playback_frames")))) if _num(header.get("playback_ticks", header.get("playback_frames"))) is not None else None,
                  "team_score": {team["team_id"]: team["score"] for team in teams_out},
                  "winner_team_id": next((team["team_id"] for team in teams_out if team["score"] is not None and team["score"] > max((other["score"] for other in teams_out if other["score"] is not None and other["team_id"] != team["team_id"]), default=-1)), None),
                  "match_date": header.get("date"), "site_match_id": None},
        "teams": teams_out, "players": players_out, "coaching_metrics": coaching_metrics,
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
