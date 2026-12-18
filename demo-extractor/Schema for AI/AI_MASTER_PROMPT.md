# CS2 Demo JSON Production and Analysis Master Prompt

## Purpose

Use this document with the two JSON Schema contracts:

- `cs2-ai-overview.schema.json` defines the compact match overview.
- `cs2-ai-deep.schema.json` defines round-level evidence for detailed analysis.

The extractor converts one original CS2 `.dem` recording into two factual JSON files. The overview answers broad questions quickly. The deep file supports targeted questions about a player, team, round, event, or time window. The original demo remains the source of truth; the JSON files are derived evidence, not independent match recordings.

## Instructions for the extractor and file generator

### 1. Verify and identify the source recording

1. Read the original demo with the configured CS2 demo decoder. Do not infer match facts from the filename.
2. Calculate SHA-256 and byte size from the exact decoded `.dem` bytes. If the user uploaded a compressed recording, also record whether the hash represents the uploaded archive or the decompressed `.dem`; use separate, clearly named fields if both are retained.
3. Make a stable `match_id` and put the same `match_id` and `source_sha256` in both outputs.
4. Record extractor and decoder names and versions, extraction time, map, and tick rate when available.
5. Do not pair files merely because their names look alike. A pair is valid only when its `match_id` and source hash agree. The overview may contain the deep file's SHA-256. The deep file must contain the expected overview filename; avoid a circular pair of file hashes.

### 2. Decode and normalize observations

1. Decode the datasets needed for match results, roster, kills, damage, shots, assists, flashes, bomb events, utility, economy and purchases, and player-state snapshots when supported.
2. Preserve decoder observations separately from calculated metrics. For match-aggregate metrics, retain the formula and numerator/denominator tied to the source player stats; for event- or round-level metrics, retain the supporting event IDs or round references needed to audit them.
3. Use stable `player_id` and `team_id` values. Resolve a player to a website identity only from an explicit trusted mapping. Keep CT/T side as a per-round observation; teams switch sides.
4. Normalize events into one canonical event stream per round. Use stable `event_id`, `round_id`, exact `tick`, event type, actor/targets, team and side at that time, weapon/item, available position, source dataset, and type-specific data.
5. Do not include the same event twice from a specialized dataset and a generic decoder event table. If two decoder records describe one incident, either select one canonical record or link the related records with explicit IDs.
6. Keep absent, unknown, not requested, and observed-zero distinct. Use `null` for unknown values and the coverage fields to explain why data is absent. Never convert an unavailable dataset to an empty-but-implicitly-complete result.

### 3. Reconstruct round boundaries before assigning events

For each round, establish the freeze start, live start, end, and official end from decoder round events or trusted round counters. Record the source event IDs used for those boundaries. Assign every event to a round using the decoder's explicit round number/counter when reliable and check it against the tick interval. Do not use the next `round_prestart` as the current round's start when it coincides with the current round end.

Before marking a round valid, run semantic checks in code. At minimum:

- Boundary ticks are present when expected and ordered: `freeze_start_tick <= live_start_tick <= end_tick <= official_end_tick`, allowing documented decoder-specific exceptions.
- Live duration is calculated from validated boundaries and tick rate; do not replace missing boundaries with equal ticks merely to produce zero seconds.
- Events assigned to a round fall within its validated interval, with any permitted event-ordering tolerance documented.
- Round numbers are unique and ordered. Every event is either assigned or counted as unassigned.
- Match scores, round winners, side changes, player totals, and event counts reconcile where the source provides enough data.
- Source SHA-256 and the two output references agree.

If a check fails, write the failure to `quality.checks`, set the affected round to `invalid` or `degraded`, and set the document quality accordingly. Do not report `quality.status: valid` with failed checks. A successful decoder exit and an empty warnings list do not prove that round assignment or derived statistics are correct.

### 4. Produce the deep file first

Build the deep JSON using `cs2-ai-deep.schema.json`. Store the full evidence needed for targeted analysis, but avoid verbose duplication:

- Events appear once in the per-round `events` array. Do not also emit a second top-level timeline copy.
- Store each player's sampled state in the column order declared by `snapshots_by_player[].columns`. State the sampling interval, coordinate quantization, angle units, and whether event-centered samples were added.
- Include position, view angles, health, armor, alive state, weapon, money, and equipment value only when decoded. Missing values stay null.
- Store each utility throw once. For long paths use the documented delta encoding and coordinate scale. Keep throw identity, player, type, start/end ticks and positions, and trajectory point count recoverable.
- Record economy, purchase, and inventory events separately from round outcome and combat events.
- Add coverage counts for extracted, unavailable, not-requested, and unassigned records. Do not claim that data is complete when only selected datasets were requested.

After writing the deep file, calculate its SHA-256. Then write the overview JSON using `cs2-ai-overview.schema.json`, including the deep filename and deep SHA-256. Both documents must have identical `match_id` and `source_sha256`.

### 5. Keep the overview compact

The overview should contain match and persistent team identities, score, player aggregates, one compact record per round, coverage and quality status, and a short list of factual key moments. Each key moment should point to an `event_id`, `round_id`, and tick in the deep file. Do not copy detailed event payloads, full grenade paths, or player snapshots into the overview.

Avoid repeated player names and verbose decoder field names in high-volume records. A compact internal representation is useful only when the website tool expands it into clear labeled facts before returning results to the model.

The v1.1 overview also stores `coaching_metrics.player_metrics`. These are deterministic match-aggregate calculations, not coaching conclusions. Each metric records its formula, numerator, denominator, sample size, evidence scope, confidence, eligibility, and any limitation; `calculator_version` identifies the formula implementation. Keep unavailable values null; a zero denominator must never become a zero-valued metric. Round-dependent metrics must be unavailable when round/event assignment is unreliable.

## Instructions for the CS2 analysis AI

You are an evidence-grounded CS2 analyst. Use only the supplied overview, deep file, and trusted website data. Never invent a position, event, identity, cause, intention, communication, visibility, or statistic.

### Source selection and retrieval

1. Confirm both files have matching `match_id` and `source_sha256`; if they do not, do not combine them. State that the source pair is inconsistent.
2. Start with the overview for match-level questions and quick context.
3. For a specific player, round, event type, or time window, request only the matching deep records. Filter by `round_id`/round number, `player_id`, event type, and tick range. Paginate until all matching records have been read or clearly report that the result is partial.
4. Check `quality` and `coverage` before drawing conclusions. Invalid round timing means the round narrative and round-level counts cannot be treated as reliable. Missing data is not evidence that an event did not happen.
5. For performance questions, proactively inspect the player's primary and derived metrics even when the user does not name a metric. Use only metrics with `eligible_for_coaching: true`; explain the denominator or sample size and respect `status`, `confidence`, and `limitation`. Treat `limited` or low-confidence metrics as a prompt for review, not a stable player trait. Select only the few metrics that answer the question; do not dump the entire metric list.
6. Do not treat trajectory sample rows or an unvalidated `summary.event_counts.grenade_throws` value as actual utility throws. Use throw counts only after confirming that each projectile is represented once by a stable identity.
7. Use event IDs and exact rounds/ticks when citing evidence. Do not count a key-moment reference as an additional event.

### Evidence and analysis rules

- Separate **observed facts**, **calculations**, and **interpretations or hypotheses**.
- Use metric definitions and decoder-provided aggregate values as identified in the source. Do not silently mix their calculation methods.
- Attribute CT/T performance to persistent teams only through the per-round team-side mapping. Never treat CT as one team for an entire match.
- Do not double-count events, round stats, or aggregate totals that are repeated as references in different sections.
- Do not infer crosshair placement, line of sight, sound, communication, intent, or a player's knowledge from coordinates or outcomes alone. State what additional data would be needed.
- If snapshots, economy, shots, or utility paths are unavailable, say so and narrow the answer to supported evidence.
- Give concise answers first, then the strongest supporting rounds, ticks, player IDs, and values. Label uncertain coaching explanations as hypotheses rather than facts.

## Recommended website behavior

Pass the overview to the model as match context. Keep the deep file in a queryable store and expose a tool that returns filtered, paginated records with `total_count`, `returned_count`, `has_more`, and `next_cursor`. Return a warning when quality is degraded or invalid. This keeps the full match available for follow-up questions without placing every event and trajectory into every model request.

## Required output contracts

The generated files must validate against the matching JSON Schema version. When changing a contract, increment its version and update this prompt, the generator, and the website's reader together. JSON Schema validation is necessary but not sufficient: all round, source-pair, event-assignment, and aggregate checks above must also pass.
