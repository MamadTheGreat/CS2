"""Build a compact, factual match dossier from Awpy's decoded tables."""
from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any


def _rows(demo: dict[str, Any], name: str) -> list[dict[str, Any]]:
    value = demo.get("datasets", {}).get(name, [])
    return value if isinstance(value, list) else []


def _first(row: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        value = row.get(key)
        if value not in (None, ""):
            return value
    return None


def _num(value: Any) -> float:
    try:
        return float(value) if value is not None else 0.0
    except (TypeError, ValueError):
        return 0.0


def _sid(row: dict[str, Any], *keys: str) -> str | None:
    value = _first(row, *keys)
    return str(value) if value not in (None, "", "0", 0) else None


def _side(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip().casefold().replace("_", "-").replace(" ", "-")
    if text in {"ct", "counter-terrorist", "counterterrorist", "counter-terrorists", "3", "team-3", "team3", "team-ct"}:
        return "CT"
    if text in {"t", "terrorist", "terrorists", "2", "team-2", "team2", "team-t"}:
        return "T"
    return str(value)


def _plain_counter(counter: Counter) -> dict[str, Any]:
    return {key: dict(value) if isinstance(value, Counter) else value for key, value in counter.items()}


def build_dossier(raw: dict[str, Any], raw_file: str, raw_sha256: str, raw_bytes: int) -> dict[str, Any]:
    demo = raw.get("demo", {})
    extraction = raw.get("extraction", {})
    datasets = demo.get("datasets", {})
    rounds = sorted(_rows(demo, "rounds"), key=lambda r: _num(r.get("round_num")))
    stats = _rows(demo, "stats")
    roster = _rows(demo, "players")
    snapshots = demo.get("snapshots") or datasets.get("snapshots") or []
    if not isinstance(snapshots, list):
        snapshots = []
    kills = _rows(demo, "kills")
    damages = _rows(demo, "damages")
    assists = _rows(demo, "kill_assists")
    blinds = _rows(demo, "blinds")
    economy = _rows(demo, "round_economy")
    bombs = _rows(demo, "bomb")
    grenades = _rows(demo, "grenades")
    fires = _rows(demo, "fires")
    smokes = _rows(demo, "smokes")
    shots = _rows(demo, "shots")
    tick_rate = _num(demo.get("tick_rate")) or None
    header = demo.get("header", {}) if isinstance(demo.get("header"), dict) else {}

    # Establish a stable ID only from SteamID values present in decoder output.
    player_rows: dict[str, dict[str, Any]] = {}
    for row in roster + stats:
        sid = _sid(row, "steamid", "steam_id")
        if sid:
            item = player_rows.setdefault(sid, {"player_id": f"steam:{sid}", "steamid": sid, "names_seen": [], "sides_seen": []})
            name = _first(row, "name", "player_name")
            side = _side(_first(row, "side"))
            if name and name not in item["names_seen"]:
                item["names_seen"].append(name)
            if side and side not in item["sides_seen"]:
                item["sides_seen"].append(side)
    preferred_name_by_sid: dict[str, Any] = {}
    for row in stats:
        sid = _sid(row, "steamid", "steam_id")
        name = _first(row, "name", "player_name")
        if sid and name:
            side_norm = str(row.get("side") or "").strip().casefold()
            if sid not in preferred_name_by_sid or side_norm in ("", "all", "overall"):
                preferred_name_by_sid[sid] = name
    for row in kills + damages + shots + blinds:
        for sid_keys, name_keys, side_keys in (
            (("attacker_steamid", "attacker_steam_id"), ("attacker_name",), ("attacker_side",)),
            (("victim_steamid", "victim_steam_id"), ("victim_name",), ("victim_side",)),
            (("assister_steamid", "assister_steam_id"), ("assister_name",), ("assister_side",)),
            (("steamid", "player_steamid"), ("name", "player_name"), ("side",)),
        ):
            sid = _sid(row, *sid_keys)
            if sid:
                item = player_rows.setdefault(sid, {"player_id": f"steam:{sid}", "steamid": sid, "names_seen": [], "sides_seen": []})
                name = _first(row, *name_keys)
                side = _side(_first(row, *side_keys))
                if name and name not in item["names_seen"]:
                    item["names_seen"].append(name)
                if side and side not in item["sides_seen"]:
                    item["sides_seen"].append(side)

    def round_for_tick(tick: Any) -> dict[str, Any] | None:
        if tick is None or not rounds:
            return None
        t = _num(tick)
        for index, rnd in enumerate(rounds):
            lo = _num(_first(rnd, "start_tick", "freeze_end_tick"))
            if index + 1 < len(rounds):
                hi = _num(_first(rounds[index + 1], "start_tick", "freeze_end_tick"))
                inside = lo <= t < hi
            else:
                hi = _num(_first(rnd, "official_end_tick", "end_tick"))
                if hi <= lo:
                    hi = float("inf")
                inside = lo <= t <= hi
            if inside and hi >= lo:
                return rnd
        last_rnd = rounds[-1]
        last_lo = _num(_first(last_rnd, "start_tick", "freeze_end_tick"))
        if t >= last_lo:
            return last_rnd
        return None

    def round_num_for(row: dict[str, Any]) -> int | None:
        direct = row.get("round_num")
        if direct is not None:
            try:
                return int(direct)
            except (ValueError, TypeError):
                pass
        rnd = round_for_tick(row.get("tick", row.get("start_tick")))
        try:
            return int(rnd["round_num"]) if rnd else None
        except (KeyError, ValueError, TypeError):
            return None

    # Per-round/player counters are computed from decoder event rows; no AI-derived values.
    per_round: dict[int, dict[str, Counter]] = defaultdict(lambda: defaultdict(Counter))
    round_events: dict[int, list[dict[str, Any]]] = defaultdict(list)
    assigned_rows: Counter = Counter()
    unassigned_rows: Counter = Counter()
    direct_player_totals: dict[str, Counter] = defaultdict(Counter)

    def record_assignment(dataset_name: str, round_number: int | None) -> None:
        (assigned_rows if round_number is not None else unassigned_rows)[dataset_name] += 1

    for row in kills:
        attacker = _sid(row, "attacker_steamid", "attacker_steam_id")
        victim = _sid(row, "victim_steamid", "victim_steam_id")
        assister = _sid(row, "assister_steamid", "assister_steam_id")
        credited_player_kill = bool(attacker and attacker != victim)
        if credited_player_kill:
            direct_player_totals[attacker]["kills"] += 1
            direct_player_totals[attacker]["headshots"] += int(bool(row.get("headshot")))
            direct_player_totals[attacker]["trade_kills"] += int(bool(row.get("is_trade")))
        if victim and attacker != victim:
            direct_player_totals[victim]["deaths"] += 1
        if assister:
            direct_player_totals[assister]["assists"] += 1

        rn = round_num_for(row)
        record_assignment("kills", rn)
        if rn is None:
            continue
        if credited_player_kill:
            per_round[rn][attacker]["kills"] += 1
            per_round[rn][attacker]["headshot_kills"] += int(bool(row.get("headshot")))
            per_round[rn][attacker]["trade_kills"] += int(bool(row.get("is_trade")))
        if victim and attacker != victim:
            per_round[rn][victim]["deaths"] += 1
        if assister:
            per_round[rn][assister]["assists"] += 1
        round_events[rn].append({"type": "kill", "tick": row.get("tick"), "attacker_id": f"steam:{attacker}" if attacker else None,
                                 "victim_id": f"steam:{victim}" if victim else None, "assister_id": f"steam:{assister}" if assister else None,
                                 "weapon": row.get("weapon"), "headshot": row.get("headshot"), "is_trade": row.get("is_trade"),
                                 "attacker_side": _side(row.get("attacker_side")), "victim_side": _side(row.get("victim_side")), "hitgroup": row.get("hitgroup"),
                                 "credits_player_kill_stat": credited_player_kill,
                                 "elimination_kind": "player_kill" if credited_player_kill else ("self_elimination" if attacker and attacker == victim else "environmental_or_unattributed")})
    for rn, group in per_round.items():
        kill_rows = [e for e in round_events[rn] if e["type"] == "kill" and e["credits_player_kill_stat"]]
        if kill_rows:
            opening = min(kill_rows, key=lambda e: _num(e.get("tick")))
            if opening.get("attacker_id"):
                per_round[rn][opening["attacker_id"].removeprefix("steam:")]["opening_kills"] += 1
            if opening.get("victim_id"):
                per_round[rn][opening["victim_id"].removeprefix("steam:")]["opening_deaths"] += 1
        for sid, counts in group.items():
            n = counts["kills"]
            for threshold in range(2, 6):
                if n == threshold:
                    counts[f"{threshold}k_rounds"] += 1
    for row in damages:
        attacker = _sid(row, "attacker_steamid", "attacker_steam_id")
        victim = _sid(row, "victim_steamid", "victim_steam_id")
        amount = _num(_first(row, "dmg_health", "damage", "dmg", "damage_health"))
        a_side = _side(row.get("attacker_side"))
        v_side = _side(row.get("victim_side"))
        weapon_name = str(row.get("weapon") or "").casefold()
        if attacker and (not a_side or not v_side or a_side != v_side):
            direct_player_totals[attacker]["dmg"] += amount
            if any(w in weapon_name for w in ("hegrenade", "inferno", "molotov", "incgrenade", "flashbang", "smokegrenade", "decoy")):
                direct_player_totals[attacker]["utility_damage"] += amount

        rn = round_num_for(row)
        record_assignment("damages", rn)
        if rn is None:
            continue
        if attacker:
            per_round[rn][attacker]["damage_dealt"] += amount
        if victim:
            per_round[rn][victim]["damage_received"] += amount
        round_events[rn].append({"type": "damage", "tick": row.get("tick"), "attacker_id": f"steam:{attacker}" if attacker else None,
                                 "victim_id": f"steam:{victim}" if victim else None, "weapon": row.get("weapon"), "damage_health": amount,
                                 "damage_armor": row.get("dmg_armor"), "hitgroup": row.get("hitgroup"),
                                 "attacker_side": a_side, "victim_side": v_side})
    for row in assists:
        sid = _sid(row, "steamid", "assister_steamid")
        if sid and row.get("flash"):
            direct_player_totals[sid]["flash_assists"] += 1
        rn = round_num_for(row)
        record_assignment("kill_assists", rn)
        if rn is not None and sid and row.get("flash"):
            per_round[rn][sid]["flash_assists"] += 1

    # Normalize objective and utility events; trajectory point clouds remain in the raw archive.
    for row in bombs:
        rn = round_num_for(row)
        record_assignment("bomb", rn)
        if rn is not None:
            round_events[rn].append({"type": "bomb", "tick": row.get("tick"), "event": row.get("event"), "player_id": (f"steam:{_sid(row, 'steamid')}" if _sid(row, 'steamid') else None), "bombsite": row.get("bombsite")})
    for kind, rows in (("fire", fires), ("smoke", smokes)):
        for row in rows:
            rn = round_num_for(row)
            record_assignment("fires" if kind == "fire" else "smokes", rn)
            if rn is not None:
                round_events[rn].append({"type": kind, "tick": row.get("start_tick", row.get("tick")), "end_tick": row.get("end_tick"),
                                         "player_id": (f"steam:{_sid(row, 'thrower_steamid')}" if _sid(row, 'thrower_steamid') else None), "utility": row.get("type"),
                                         "position": {k: row.get(k) for k in ("x", "y", "z")}})
    # Awpy's grenades table is a trajectory point cloud. Collapse each throw to
    # one event here; the full point-by-point trajectory remains in the raw archive.
    grenade_groups: dict[tuple[Any, ...], dict[str, Any]] = {}
    for row in grenades:
        rn = round_num_for(row)
        record_assignment("grenades_trajectory_points", rn)
        if rn is None:
            continue
        thrower = _sid(row, "thrower_steamid")
        key = (rn, row.get("entity_id"), thrower, row.get("start_tick"), row.get("type"))
        item = grenade_groups.setdefault(key, {"round_number": rn, "tick": row.get("start_tick", row.get("tick")),
                                               "end_tick": row.get("end_tick"), "player_id": f"steam:{thrower}" if thrower else None,
                                               "utility": row.get("type"), "trajectory_point_count": 0, "start_position": None, "end_position": None})
        position = {axis: row.get(axis) for axis in ("x", "y", "z")}
        if item["start_position"] is None:
            item["start_position"] = position
        item["end_position"] = position
        item["trajectory_point_count"] += 1
    for grenade in grenade_groups.values():
        rn = grenade.pop("round_number")
        round_events[rn].append({"type": "grenade", **grenade})
    for row in blinds:
        a_sid = _sid(row, "attacker_steamid", "attacker_steam_id")
        a_side = _side(row.get("attacker_side"))
        v_side = _side(row.get("victim_side"))
        if a_sid and a_side and v_side and a_side != v_side and _num(row.get("duration")) >= 0.45:
            direct_player_totals[a_sid]["enemies_flashed"] += 1
        rn = round_num_for(row)
        record_assignment("blinds", rn)
        if rn is not None:
            round_events[rn].append({"type": "blind", "tick": row.get("tick"), "attacker_id": (f"steam:{a_sid}" if a_sid else None),
                                     "victim_id": (f"steam:{_sid(row, 'victim_steamid')}" if _sid(row, 'victim_steamid') else None), "duration_seconds": row.get("duration"),
                                     "attacker_side": a_side, "victim_side": v_side})
    for row in shots:
        rn = round_num_for(row)
        record_assignment("shots", rn)
        sid = _sid(row, "steamid")
        if rn is not None and sid:
            per_round[rn][sid]["shots"] += 1
            weapon = str(row.get("weapon") or "unknown")
            if not isinstance(per_round[rn][sid].get("shots_by_weapon"), Counter):
                per_round[rn][sid]["shots_by_weapon"] = Counter()
            per_round[rn][sid]["shots_by_weapon"][weapon] += 1

    # Build each round with outcomes, economy, and participant stats.
    round_objects = []
    for source in rounds:
        rn = int(_num(source.get("round_num")))
        start = _first(source, "start_tick")
        live_start = _first(source, "freeze_end_tick", "start_tick")
        end = _first(source, "official_end_tick", "end_tick")
        duration = (max(0, _num(end) - _num(live_start)) / tick_rate) if tick_rate else None
        econ = [r for r in economy if int(_num(r.get("round_num"))) == rn]
        round_players = []
        for sid, person in player_rows.items():
            c = per_round[rn].get(sid, Counter())
            side = next((_side(e.get("attacker_side")) for e in round_events[rn] if e.get("attacker_id") == f"steam:{sid}" and _side(e.get("attacker_side")) in ("CT", "T")), None)
            if not side:
                side = next((_side(e.get("victim_side")) for e in round_events[rn] if e.get("victim_id") == f"steam:{sid}" and _side(e.get("victim_side")) in ("CT", "T")), None)
            if not side and snapshots:
                snap = next((s for s in snapshots if _sid(s, "steamid", "steam_id") == sid and round_num_for(s) == rn), None)
                if snap:
                    side = _side(_first(snap, "side", "team_num", "team"))
            if not side and person.get("sides_seen"):
                side = next((_side(s) for s in person["sides_seen"] if _side(s) in ("CT", "T")), None)
            if side and side in ("CT", "T") and side not in person["sides_seen"]:
                person["sides_seen"].append(side)
            round_players.append({"player_id": person["player_id"], "steamid": sid, "name": preferred_name_by_sid.get(sid) or (person["names_seen"][0] if person["names_seen"] else None),
                                 "side": side, "observation_status": "events_observed" if bool(c) else "no_player_event_observed",
                                 "stats": _plain_counter(c)})
        round_objects.append({"round_number": rn, "ticks": {"start": start, "live_start": live_start, "end": end},
                              "duration_seconds_live": round(duration, 3) if duration is not None else None,
                              "result": {"winner_side": _side(source.get("winner_side")), "winner_side_raw": source.get("winner_side"), "winner_value": source.get("winner"), "reason": _first(source, "reason_name", "reason"), "is_knife_round": source.get("is_knife_round")},
                              "economy_by_side": [{"side": _side(e.get("side")), "equipment_value": e.get("equipment_value"), "buy_type": e.get("buy_type"), "player_count": e.get("n_players")} for e in econ],
                              "players": round_players,
                              "timeline": sorted(round_events[rn], key=lambda e: _num(e.get("tick")))})

    # Per-player round sequence and decoder-provided match aggregates are both retained.
    # Awpy's stats table can include separate 'all', 'CT', and 'T' rows per SteamID.
    # Prefer the 'all'/'overall' row; otherwise sum numeric fields across side rows.
    stat_rows_by_sid: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in stats:
        sid = _sid(r, "steamid", "steam_id")
        if sid:
            stat_rows_by_sid[sid].append(r)

    stat_by_sid: dict[str, dict[str, Any]] = {}
    sum_stat_keys = ("kills", "deaths", "assists", "headshots", "hs_kills", "dmg", "damage", "total_damage", "utility_damage", "enemies_flashed", "mvps", "mvp", "opening_kills", "trade_kills", "flash_assists", "clutches_won", "rounds_played")
    for sid, rows_list in stat_rows_by_sid.items():
        all_row = next((r for r in rows_list if str(r.get("side") or "").strip().casefold() in ("", "all", "overall")), None)
        if all_row is not None:
            chosen = dict(all_row)
        elif len(rows_list) == 1:
            chosen = dict(rows_list[0])
        else:
            chosen = dict(rows_list[0])
            chosen["side"] = "all"
            for sk in sum_stat_keys:
                vals = [r.get(sk) for r in rows_list if r.get(sk) is not None]
                if vals:
                    total_v = sum(_num(v) for v in vals)
                    chosen[sk] = int(round(total_v)) if all(isinstance(v, int) or float(v).is_integer() for v in vals) else round(total_v, 2)
            rp_val = _num(chosen.get("rounds_played")) or len(rounds)
            dmg_val = _num(_first(chosen, "dmg", "damage", "total_damage"))
            if rp_val > 0 and dmg_val > 0:
                chosen["adr"] = round(dmg_val / rp_val, 1)
            k_val = _num(chosen.get("kills"))
            hs_val = _num(_first(chosen, "headshots", "hs_kills"))
            if k_val > 0:
                chosen["hs_percent"] = round((hs_val / k_val) * 100)
        stat_by_sid[sid] = chosen

    players_out = []
    for sid, person in player_rows.items():
        raw_agg = stat_by_sid.get(sid)
        aggregate = dict(raw_agg) if isinstance(raw_agg, dict) else None
        dtot = direct_player_totals.get(sid)
        if dtot and (not rounds or assigned_rows.get("kills", 0) == 0):
            aggregate = dict(aggregate) if aggregate else {"steamid": sid, "name": preferred_name_by_sid.get(sid) or (person["names_seen"][0] if person["names_seen"] else sid)}
            if not _num(aggregate.get("kills")) and dtot.get("kills"):
                aggregate["kills"] = int(dtot["kills"])
            if not _num(aggregate.get("deaths")) and dtot.get("deaths"):
                aggregate["deaths"] = int(dtot["deaths"])
            if not _num(aggregate.get("assists")) and dtot.get("assists"):
                aggregate["assists"] = int(dtot["assists"])
            if not _num(_first(aggregate, "headshots", "hs_kills")) and dtot.get("headshots"):
                aggregate["headshots"] = int(dtot["headshots"])
            if not _num(_first(aggregate, "dmg", "damage", "total_damage")) and dtot.get("dmg"):
                aggregate["dmg"] = int(round(dtot["dmg"]))
            if not _num(aggregate.get("utility_damage")) and dtot.get("utility_damage"):
                aggregate["utility_damage"] = int(round(dtot["utility_damage"]))
            if not _num(aggregate.get("enemies_flashed")) and dtot.get("enemies_flashed"):
                aggregate["enemies_flashed"] = int(dtot["enemies_flashed"])
            if not _num(aggregate.get("trade_kills")) and dtot.get("trade_kills"):
                aggregate["trade_kills"] = int(dtot["trade_kills"])
            if not _num(aggregate.get("flash_assists")) and dtot.get("flash_assists"):
                aggregate["flash_assists"] = int(dtot["flash_assists"])
            k_tot = _num(aggregate.get("kills"))
            hs_tot = _num(_first(aggregate, "headshots", "hs_kills"))
            if k_tot > 0 and not _num(aggregate.get("hs_percent")):
                aggregate["hs_percent"] = min(100, round((hs_tot / k_tot) * 100))
        players_out.append({"player_id": person["player_id"], "steamid": sid, "names_seen": person["names_seen"],
                            "display_name": preferred_name_by_sid.get(sid) or (person["names_seen"][0] if person["names_seen"] else None),
                            "sides_seen": person["sides_seen"], "site_player_id": None, "identity_match_status": "unmatched",
                            "rounds_played_from_decoder": aggregate.get("rounds_played") if aggregate else None,
                            "match_aggregate_from_decoder": aggregate,
                            "rounds": [{"round_number": r["round_number"], "side": next((p["side"] for p in r["players"] if p["steamid"] == sid), None),
                                        "stats": next((p["stats"] for p in r["players"] if p["steamid"] == sid), {})} for r in round_objects]})
    players_out.sort(key=lambda p: (p["names_seen"][0].casefold() if p["names_seen"] else "", p["steamid"]))

    side_score = Counter(_side(r.get("winner_side")) for r in rounds if r.get("winner_side") not in (None, ""))
    side_totals: dict[str, Counter] = defaultdict(Counter)
    for row in kills:
        attacker_side = _side(_first(row, "attacker_side"))
        victim_side = _side(_first(row, "victim_side"))
        attacker_id = _sid(row, "attacker_steamid")
        victim_id = _sid(row, "victim_steamid")
        if attacker_side and attacker_id and attacker_id != victim_id:
            side_totals[str(attacker_side)]["kills"] += 1
        if victim_side and attacker_id != victim_id:
            side_totals[str(victim_side)]["deaths"] += 1
    for row in damages:
        side = _side(_first(row, "attacker_side"))
        if side:
            side_totals[str(side)]["damage_dealt"] += _num(row.get("dmg_health"))
    for row in economy:
        side = _side(_first(row, "side"))
        if side:
            side_totals[str(side)]["equipment_value_sum"] += _num(row.get("equipment_value"))
            side_totals[str(side)]["economy_round_rows"] += 1
    side_summary = {}
    for side in ("CT", "T"):
        item = side_totals[side]
        side_summary[side] = {"rounds_won": side_score.get(side, 0), "kills": item.get("kills", 0),
                              "deaths": item.get("deaths", 0), "damage_dealt": item.get("damage_dealt", 0),
                              "average_equipment_value": (item["equipment_value_sum"] / item["economy_round_rows"] if item.get("economy_round_rows") else None)}
    timeline = []
    for round_obj in round_objects:
        for event in round_obj["timeline"]:
            timeline.append({"round_number": round_obj["round_number"], **event})
    source_files = extraction.get("source_files", [])
    return {
        "contract": "cs2-match-dossier", "contract_version": "2.0.0",
        "provenance": {"tool": extraction.get("tool"), "tool_version": extraction.get("tool_version"), "decoder": extraction.get("decoder"),
                       "decoder_version": extraction.get("decoder_version"), "extracted_at_utc": extraction.get("extracted_at_utc"),
                       "source_files": source_files, "raw_archive": {"file_name": raw_file, "sha256": raw_sha256, "file_size_bytes": raw_bytes},
                       "calculation_policy": "All derived counts are deterministic aggregations of decoder rows; unavailable values remain null or omitted."},
        "match": {"map_name": header.get("map_name"), "tick_rate": tick_rate, "playback_ticks": _first(header, "playback_ticks", "playback_frames"),
                  "playback_time_seconds": _first(header, "playback_time", "playback_time_seconds"), "round_count": len(rounds),
                  "rounds_won_by_round_end_side": {"CT": side_score.get("CT", 0), "T": side_score.get("T", 0)}, "team_identity": "unresolved_from_demo_alone", "team_score": None,
                  "site_match_id": None, "header": header},
        "summary": {"rounds_recorded": len(rounds), "rounds_with_winner": sum(side_score.values()), "rounds_without_winner": len(rounds) - sum(side_score.values()),
                    "score_by_side": {"CT": side_score.get("CT", 0), "T": side_score.get("T", 0)}, "team_performance_by_side": side_summary,
                    "player_count": len(players_out), "event_counts": {"kill_events": len(kills), "credited_player_kills": sum(s.get("kills", 0) for p in players_out for r in p["rounds"] for s in [r["stats"]]), "damage_records": len(damages), "bomb_events": len(bombs), "blind_events": len(blinds)}},
        "teams": [{"team_id": "side:CT", "display_name": "CT side (not a persistent team identity)", "site_team_id": None, "identity_match_status": "unresolved", **side_summary["CT"]},
                  {"team_id": "side:T", "display_name": "T side (not a persistent team identity)", "site_team_id": None, "identity_match_status": "unresolved", **side_summary["T"]}],
        "players": players_out,
        "rounds": round_objects,
        "event_timeline": timeline,
        "derived_metrics": {"player_round_stats": {"kills": "count of kill rows with a non-null attacker SteamID different from the victim SteamID", "deaths": "count of kill rows with a victim SteamID, excluding self-eliminations; environmental deaths are included",
                                                    "assists": "count of kills rows with assister SteamID", "headshot_kills": "count of credited player-kill rows marked headshot",
                                                    "damage_dealt": "sum of damages.dmg_health by attacker SteamID", "damage_received": "sum of damages.dmg_health by victim SteamID",
                                                    "opening_kill_or_death": "first credited player-kill row in a round by tick", "flash_assists": "count of Awpy kill_assists rows marked flash",
                                                    "trade_kills": "count of credited player-kill rows marked is_trade", "Nk_rounds": "count of rounds with exactly N credited player kills (for N=2..5)",
                                                    "shots": "count of shots rows"},
                            "team_side_stats": "Kills/deaths/damage are summed from event rows labeled CT or T; sides switch at halftime, so these are not persistent team totals.",
                            "time_conversion": "Live round duration is (official_end_tick - freeze_end_tick) / tick_rate when those fields are available.",
                            "limitations": ["Awpy aggregate stats are preserved as provided and may use decoder-specific definitions.", "A demo does not by itself map SteamIDs or CT/T sides to website player/team IDs.", "No conclusions about intent, mistakes, or coaching are generated."]},
        "coverage": {"dataset_record_counts": {name: len(value) if isinstance(value, list) else None for name, value in datasets.items()},
                     "generic_event_types": len(demo.get("events", {}).get("names", [])), "generic_event_rows": sum(v for v in demo.get("events", {}).get("counts", {}).values() if isinstance(v, (int, float))),
                     "grenade_trajectory_points": len(grenades), "grenade_throws_compacted": len(grenade_groups),
                     "round_assignment": {"assigned_rows_by_dataset": dict(assigned_rows), "unassigned_rows_by_dataset": dict(unassigned_rows),
                                           "unassigned_total_rows": sum(unassigned_rows.values())},
                     "snapshots_in_raw_archive": bool(demo.get("snapshots")), "warnings": extraction.get("warnings", []),
                     "unmapped_players": len(players_out), "unresolved_fields": ["site_match_id", "site_team_id", "team_score", "player-to-site identity links"]},
        "raw_archive_reference": {"file_name": raw_file, "sha256": raw_sha256},
    }
