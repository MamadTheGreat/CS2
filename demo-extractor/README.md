# CS2 Demo Extractor

Windows-friendly command-line extractor for Counter-Strike 2 `.dem` files using Awpy. Running `run-extractor.bat` or `extractor.py` produces two factual AI source files for each demo, including deterministic aggregate coaching metrics but no AI-generated coaching conclusions.

## Run

Install Python 3.11 or newer, run `setup.bat` once, then drag a `.dem` file onto `run-extractor.bat`. Command-line use:

```powershell
python extractor.py "C:\path\to\match.dem" --out exports
```

Optional player snapshots can be requested with `--snapshots-every-seconds 1`; snapshots increase output size. Multipart recordings require listing their files in order with `--multipart`.

## Outputs

Each demo produces:

- `<demo>-<id>.overview.json`, contract `cs2-ai-overview` v1.1.0. This compact file serves match-level questions, stores each player's derived aggregate metrics with formulas, numerator/denominator, sample size, eligibility, and calculator version, and links to the deep file by filename and SHA-256.
- `<demo>-<id>.deep.json`, contract `cs2-ai-deep` v1.0.0. It stores round-indexed events, optional sampled player states, and quantized grenade paths.
- `extraction-report.json`, with source, output filenames, row counts, and decoder warnings.

The overview and deep files share a `match_id` and source SHA-256. Demos do not contain website team/player IDs; synthetic in-demo team IDs are anchored to the first observed side, and unresolved facts remain null. Round boundary and coverage issues are reported under `quality` and `coverage`.

The contracts and AI use guidance are in `Schema for AI/`. JSON schema checks are combined with semantic checks because a schema cannot verify event-to-round assignment, temporal consistency, or aggregate reconciliation. Both the local Python extractor and website Node.js demo pipeline write the versioned overview/deep contracts.

The tool writes locally and does not upload files or modify website records. Exports may contain player names and SteamIDs.
