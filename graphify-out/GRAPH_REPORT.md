# Graph Report - CS2-latest  (2026-12-17)

## Corpus Check
- 20 files · ~124,289 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: .bat 2, .ico 2, .example 1)

## Summary
- 328 nodes · 783 edges · 18 communities (17 shown, 1 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 2 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `bb4ddea7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- extractor.py
- server.js
- sheetsFetch
- node_pipeline.mjs
- clean
- package.json
- build_dossier
- createError
- CS2 Demo JSON Production and Analysis Master Prompt
- README.md
- وضعیت و نقشه راه پروژه CS2 Lobby & Personal Steam Workspace
- برنامهٔ انتقال داده‌های قدیمی Google Drive
- CS2 Demo Extractor
- sw.js
- prepareAndUploadDemoArchive
- processDemoJobInBackground
- lobbyAction
- getDemoArchivesList

## God Nodes (most connected - your core abstractions)
1. `createError()` - 45 edges
2. `clean()` - 30 edges
3. `num()` - 24 edges
4. `sheetsFetch()` - 18 edges
5. `build_ai_pair()` - 16 edges
6. `decode_and_generate()` - 16 edges
7. `prepareAndUploadDemoArchive()` - 15 edges
8. `computeDossierCoachingInsights()` - 14 edges
9. `getAppDataFromSheets()` - 12 edges
10. `syncScopesToMedalsSheet()` - 12 edges

## Surprising Connections (you probably didn't know these)
- `۴. آخرین تغییرات اعمال‌شده در پروژه (Recent Key Updates)` --references--> `extractPersonalDemoTacticalSummary()`  [INFERRED]
  STATUS.md → server.js
- `decode_and_generate()` --calls--> `dataset_value()`  [EXTRACTED]
  demo-extractor/web_pipeline.py → demo-extractor/extractor.py
- `decode_and_generate()` --calls--> `json_safe()`  [EXTRACTED]
  demo-extractor/web_pipeline.py → demo-extractor/extractor.py
- `main()` --calls--> `build_ai_pair()`  [EXTRACTED]
  demo-extractor/extractor.py → demo-extractor/ai_export_builder.py
- `decode_and_generate()` --calls--> `build_ai_pair()`  [EXTRACTED]
  demo-extractor/web_pipeline.py → demo-extractor/ai_export_builder.py

## Import Cycles
- None detected.

## Communities (18 total, 1 thin omitted)

### Community 0 - "extractor.py"
Cohesion: 0.09
Nodes (27): _availability(), build_ai_pair(), add_event(), round_for(), _deep_availability(), _num(), _rows(), _side() (+19 more)

### Community 1 - "server.js"
Cohesion: 0.05
Nodes (30): aiCache, aiInFlight, aiRateBuckets, app, authRateBuckets, base64Url(), BO3_MAP_NAMES, cachedServiceToken (+22 more)

### Community 2 - "sheetsFetch"
Cohesion: 0.16
Nodes (31): applyPlayerAccountSheetMutation(), commitDemoArchiveRecord(), deleteFromSheet(), ensureTabsAndSetup(), getAppDataFromSheets(), getMemoryAppData(), getServiceAccessToken(), getSpreadsheetMeta() (+23 more)

### Community 3 - "node_pipeline.mjs"
Cohesion: 0.16
Nodes (18): bitIterator, buildAiPairFromParsed(), bz2Codec, computeDemoDossierAndRaw(), decompressBz2WithProgress(), demoparser2, emitProgress(), isKnifeWeapon() (+10 more)

### Community 4 - "clean"
Cohesion: 0.12
Nodes (40): aggregateWeeklyStats(), buildChatbotSiteContext(), buildDossierPlayerLookup(), buildMatchPreviewFromExtraction(), buildPersonalDemoArchivesList(), classifyHitgroupBucket(), classifyUtilityWeapon(), clean() (+32 more)

### Community 5 - "package.json"
Cohesion: 0.13
Nodes (18): dependencies, express@^4.21.2, @google/genai@^3.9.0, @laihoe/demoparser2@^0.42.3, unbzip2-stream@^1.4.3, name, private, scripts (+10 more)

### Community 6 - "build_dossier"
Cohesion: 0.29
Nodes (9): build_dossier(), round_for_tick(), round_num_for(), _first(), _num(), _plain_counter(), _rows(), _sid() (+1 more)

### Community 7 - "createError"
Cohesion: 0.13
Nodes (23): assertDemoJobAccess(), canonicalUsername(), checkAiRateLimit(), checkAuthRateLimit(), checkToolsRateLimit(), createError(), downloadDriveJsonFile(), fetchDemoUrlFollowingSafeRedirects() (+15 more)

### Community 8 - "CS2 Demo JSON Production and Analysis Master Prompt"
Cohesion: 0.14
Nodes (13): 1. Verify and identify the source recording, 2. Decode and normalize observations, 3. Reconstruct round boundaries before assigning events, 4. Produce the deep file first, 5. Keep the overview compact, CS2 Demo JSON Production and Analysis Master Prompt, Evidence and analysis rules, Instructions for the CS2 analysis AI (+5 more)

### Community 9 - "README.md"
Cohesion: 0.22
Nodes (8): CS2 Lobby, Data and configuration notes, Google Sheets and Drive, Requirements, Run locally, Setup, Tech stack, What it does

### Community 10 - "وضعیت و نقشه راه پروژه CS2 Lobby & Personal Steam Workspace"
Cohesion: 0.22
Nodes (8): اصول محرمانگی و دسترسی:, ساختار پوشه `CS2 Data` در گوگل درایو بازیکن:, وضعیت و نقشه راه پروژه CS2 Lobby & Personal Steam Workspace, ۱. اهداف بنیادین پروژه (Project Mission & Core Vision), ۲. معماری، تفکیک داده‌ها و امنیت (Architecture & Data Boundary), ۳. جدول وضعیت گام‌های اجرایی (Implementation Checklist), ۴. آخرین تغییرات اعمال‌شده در پروژه (Recent Key Updates), ۵. نقشه راه اقدامات بعدی (Immediate Next Steps)

### Community 11 - "برنامهٔ انتقال داده‌های قدیمی Google Drive"
Cohesion: 0.33
Nodes (5): برنامهٔ انتقال داده‌های قدیمی Google Drive, حفاظت از داده, روش انتقال پیشنهادی, شرایط اجرای انتقال, مدل مقصد

### Community 12 - "CS2 Demo Extractor"
Cohesion: 0.50
Nodes (3): CS2 Demo Extractor, Outputs, Run

### Community 14 - "prepareAndUploadDemoArchive"
Cohesion: 0.16
Nodes (14): cleanupExpiredDemoJobs(), cleanUserDriveToken(), demoJobMatchesOwner(), finalizeDemoJobForMatch(), findLatestReadyDemoJob(), findOrCreateDriveFolder(), getDirSizeBytes(), getOrRestoreDemoJob() (+6 more)

### Community 15 - "processDemoJobInBackground"
Cohesion: 0.29
Nodes (11): bootstrapDemoVenv(), computeDemoOverallPct(), downloadAndProcessDemoFromUrl(), persistDemoJobMeta(), processDemoJobInBackground(), resolveDemoPython(), runDemoPipeline(), runDemoPipelineNode() (+3 more)

### Community 16 - "lobbyAction"
Cohesion: 0.40
Nodes (5): createInitialLobby(), lobbyAction(), resolveBo3Lobby(), resolveLobby(), weightedDraw()

### Community 17 - "getDemoArchivesList"
Cohesion: 0.50
Nodes (4): escapeDriveQueryValue(), getDemoArchivesList(), listDriveDemoArchives(), resolveDemoArchiveByFolder()

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `express` connect `package.json` to `server.js`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Should `extractor.py` be split into smaller, more focused modules?**
  _Cohesion score 0.09147869674185463 - nodes in this community are weakly interconnected._
- **Why does `@google/genai` connect `package.json` to `server.js`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.0524390243902439 - nodes in this community are weakly interconnected._
- **Why does `@laihoe/demoparser2` connect `package.json` to `node_pipeline.mjs`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **Should `clean` be split into smaller, more focused modules?**
  _Cohesion score 0.11794871794871795 - nodes in this community are weakly interconnected._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.1286549707602339 - nodes in this community are weakly interconnected._