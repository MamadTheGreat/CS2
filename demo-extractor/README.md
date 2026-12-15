# CS2 Demo Extractor

A standalone Windows-friendly tool that decodes Counter-Strike 2 `.dem` files with the open-source Awpy decoder. It creates a factual, structured match dossier for later analysis and preserves the complete decoded output in a separate raw archive. It does not generate coaching advice or infer events that are absent from the demo.

## Quick start on Windows

1. Install Python 3.11 or newer and enable **Add Python to PATH**.
2. Run `setup.bat` once to install the Python environment and dependencies.
3. Drag a `.dem` file or a folder of demos onto `run-extractor.bat`.
4. Open the generated files in the `exports` folder.

For command-line use:

```powershell
python extractor.py "C:\path\to\match.dem" --out exports --pretty
```

To process a folder, pass the folder path. Add `--recursive` to include subfolders. If one recording was split into several ordered demo files, list those files in order and add `--multipart`.

Optional player snapshots can greatly increase output size:

```powershell
python extractor.py "C:\path\to\match.dem" --out exports --snapshots-every-seconds 1
```

## Output files

Each demo creates two files, plus the run-level `extraction-report.json`:

- `<demo>-<id>.match.json` is the compact match dossier intended for a future analysis service. It contains match metadata, decoder provenance, unresolved identity links, side results, round-by-round player statistics, economy, and a normalized event timeline.
- `<demo>-<id>.raw.json` is the complete decoder archive. It preserves Awpy datasets, generic event tables, optional sampled snapshots, and extraction warnings. Use it when a detail is absent from the dossier or to audit a derived count.
- `extraction-report.json` lists output names, record counts, warnings, and extraction duration for every input demo.

The dossier follows `dossier.schema.json` (contract `cs2-match-dossier`, version `2.0.0`). The raw archive follows `schema.json` (contract `cs2-demo-extraction`, version `1.0.0`). The dossier references the raw archive by filename and SHA-256 so the pair can be checked and kept together.

## Dossier contents and data limits

The dossier has these main sections:

1. `provenance`: extractor/decoder versions, source demo hashes, and raw archive checksum.
2. `match`: map, tick rate, playback metadata, round count, and round wins labeled by the side that won each round (CT/T), not by persistent team.
3. `summary`: round totals, event counts, and aggregate CT/T performance.
4. `teams`: CT and T side totals. Demo data alone does not reliably establish which side corresponds to a site's named team, so site team IDs remain unresolved.
5. `players`: stable SteamID-based IDs, names and sides seen, decoder-provided match aggregates, and round-by-round stats. Site player IDs remain unmatched until an explicit mapping is supplied.
6. `rounds`: round timing, outcome, economy by side, and each player's round counters.
7. `event_timeline`: tick-sorted normalized combat, objective, blind, and compact utility events, grouped by round in `rounds` as well. Grenade trajectory rows are collapsed to one throw record with endpoints and point count.
8. `derived_metrics` and `coverage`: calculation definitions, limits, table row counts, warnings, and identity fields that still need mapping.

Per-round values such as kills, deaths, assists, headshot kills, damage, opening duel, trades, and shots are deterministic counts or sums from decoder records. Credited player kills require a known attacker who is not the victim; environmental eliminations and self-eliminations remain in the event timeline, while self-eliminations are excluded from player K/D. The match aggregate section preserves Awpy's own stats row as supplied. CT/T totals describe side performance across rounds; they cannot be treated as team totals because teams switch sides at halftime. Grenade trajectory point clouds, full shot records, generic events, inventory events, and sampled snapshots remain in the raw archive to avoid duplicating large low-level tables in the dossier. Missing or ambiguous data is left null, omitted, or marked unresolved; no player-to-site or team-to-site identity is guessed.

## Privacy and integration

Demo files and exports can contain player names and SteamIDs. Keep them with the same care as personal data and get consent before sharing. This tool only writes local files; it does not upload anything or modify the existing website. Website transport and analysis are separate future steps.
