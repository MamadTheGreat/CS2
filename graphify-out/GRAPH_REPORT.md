# Graph Report - CS2  (2026-12-16)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 235 nodes · 578 edges · 14 communities (13 shown, 1 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `9dd3caf7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13

## God Nodes (most connected - your core abstractions)
1. `createError()` - 37 edges
2. `clean()` - 25 edges
3. `sheetsFetch()` - 16 edges
4. `num()` - 16 edges
5. `decode_and_generate()` - 15 edges
6. `build_dossier()` - 15 edges
7. `prepareAndUploadDemoArchive()` - 14 edges
8. `getAppDataFromSheets()` - 12 edges
9. `syncScopesToMedalsSheet()` - 12 edges
10. `json_safe()` - 11 edges

## Surprising Connections (you probably didn't know these)
- `main()` --calls--> `build_dossier()`  [EXTRACTED]
  demo-extractor/extractor.py → demo-extractor/dossier_builder.py
- `decode_and_generate()` --calls--> `build_dossier()`  [EXTRACTED]
  demo-extractor/web_pipeline.py → demo-extractor/dossier_builder.py
- `decode_and_generate()` --calls--> `dataset_value()`  [EXTRACTED]
  demo-extractor/web_pipeline.py → demo-extractor/extractor.py
- `decode_and_generate()` --calls--> `json_safe()`  [EXTRACTED]
  demo-extractor/web_pipeline.py → demo-extractor/extractor.py
- `decode_and_generate()` --calls--> `dataframe_rows()`  [EXTRACTED]
  demo-extractor/web_pipeline.py → demo-extractor/extractor.py

## Import Cycles
- None detected.

## Communities (14 total, 1 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.13
Nodes (16): collect_inputs(), dataframe_rows(), dataset_category(), dataset_value(), extract_one(), import_decoder(), json_safe(), main() (+8 more)

### Community 1 - "Community 1"
Cohesion: 0.07
Nodes (22): aiCache, aiInFlight, aiRateBuckets, app, authRateBuckets, BO3_MAP_NAMES, cachedServiceToken, DEFAULT_MAPS (+14 more)

### Community 2 - "Community 2"
Cohesion: 0.16
Nodes (25): base64Url(), commitDemoArchiveRecord(), computeWeeklyMedalRecords(), deleteFromSheet(), ensureTabsAndSetup(), getAppDataFromSheets(), getMemoryAppData(), getServiceAccessToken() (+17 more)

### Community 3 - "Community 3"
Cohesion: 0.15
Nodes (17): bitIterator, bz2Codec, computeDemoDossierAndRaw(), decompressBz2WithProgress(), demoparser2, emitProgress(), isKnifeWeapon(), mainCli() (+9 more)

### Community 4 - "Community 4"
Cohesion: 0.18
Nodes (21): aggregateWeeklyStats(), buildChatbotSiteContext(), buildDossierPlayerLookup(), buildMatchPreviewFromExtraction(), clean(), computeMatchMedalRecords(), computePlayerTacticalProfile(), downloadDriveJsonFile() (+13 more)

### Community 5 - "Community 5"
Cohesion: 0.13
Nodes (18): dependencies, express@^4.21.2, @google/genai@^3.9.0, @laihoe/demoparser2@^0.42.3, unbzip2-stream@^1.4.3, name, private, scripts (+10 more)

### Community 6 - "Community 6"
Cohesion: 0.29
Nodes (9): build_dossier(), round_for_tick(), round_num_for(), _first(), _num(), _plain_counter(), _rows(), _sid() (+1 more)

### Community 7 - "Community 7"
Cohesion: 0.16
Nodes (14): checkAiRateLimit(), checkAuthRateLimit(), createError(), createInitialLobby(), getGeminiClient(), lobbyAction(), mapGeminiError(), requireAdmin() (+6 more)

### Community 8 - "Community 8"
Cohesion: 0.24
Nodes (13): applyPlayerAccountSheetMutation(), canonicalUsername(), hashPassword(), normalizeUsername(), persistPlayerPasswordUpdate(), resolveAccountMutation(), savePlayerAccountInMemory(), savePlayerAccountToSheet() (+5 more)

### Community 9 - "Community 9"
Cohesion: 0.20
Nodes (11): cleanupExpiredDemoJobs(), cleanUserDriveToken(), finalizeDemoJobForMatch(), findLatestReadyDemoJob(), getDirSizeBytes(), getOrRestoreDemoJob(), isDriveAuthOrQuotaError(), isPathInsideDir() (+3 more)

### Community 10 - "Community 10"
Cohesion: 0.29
Nodes (10): bootstrapDemoVenv(), computeDemoOverallPct(), persistDemoJobMeta(), processDemoJobInBackground(), resolveDemoPython(), runDemoPipeline(), runDemoPipelineNode(), spawnPipelineProcess() (+2 more)

### Community 11 - "Community 11"
Cohesion: 0.33
Nodes (7): escapeDriveQueryValue(), findOrCreateDriveFolder(), getDemoArchivesList(), googleApiFetch(), listDriveDemoArchives(), resolveDemoArchiveByFolder(), sanitizeDriveFolderName()

### Community 12 - "Community 12"
Cohesion: 0.50
Nodes (5): saveCategoryInMemory(), saveMatchInMemory(), syncMedalsInMemory(), uid(), upsertMedalsScope()

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `express` connect `Community 5` to `Community 1`?**
  _High betweenness centrality (0.100) - this node is a cross-community bridge._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.12564102564102564 - nodes in this community are weakly interconnected._
- **Why does `@google/genai` connect `Community 5` to `Community 1`?**
  _High betweenness centrality (0.100) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.06896551724137931 - nodes in this community are weakly interconnected._
- **Why does `@laihoe/demoparser2` connect `Community 5` to `Community 3`?**
  _High betweenness centrality (0.066) - this node is a cross-community bridge._
- **Should `Community 5` be split into smaller, more focused modules?**
  _Cohesion score 0.1286549707602339 - nodes in this community are weakly interconnected._