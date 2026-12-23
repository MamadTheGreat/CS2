# Graph Report - CS2-github  (2026-12-19)

## Corpus Check
- 65 files · ~300,170 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 11 file(s) not represented in the graph (top: (none) 4, .bat 2, .ico 2)

## Summary
- 1782 nodes · 3743 edges · 98 communities (80 shown, 18 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 202 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a16cf9b1`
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
- Instructions for the extractor and file generator
- README.md
- سند جامع ارتقای عملکرد، دقت، استخراج دمو و تجربهٔ کاربری هوش مصنوعی (CS2 Lobby AI)
- برنامهٔ انتقال داده‌های قدیمی Google Drive
- CS2 Demo Extractor
- sw.js
- FasterVector
- ReusableBufferPool
- common.hpp
- Cache
- ۶. لاگ اجرا و تغییرات (Execution & Changelog)
- ParallelBZ2Reader
- SinglePassFileReader
- FetchNextAdaptive
- FileUtils.hpp
- fast_bz2.py
- BlockFetcher
- Statistics
- ThreadPool
- Block
- Histogram
- BitStringFinder.hpp
- bzip2.hpp
- StandardFileReader
- BlockFinder
- ai_export_builder.py
- smoke_contract_test.mjs
- SpliceVault
- BitReader
- FileReader
- Bzip2Crc32.hpp
- FasterVector.hpp
- ParallelBitStringFinder
- StreamedResults
- .read
- .get
- BurrowsWheelerTransformData
- SymbolTable
- BitStringFinder
- SimdKernel
- BlockMap
- .size
- BZ2ReaderInterface
- SharedFileReader
- OutputFile
- .size
- Bzip2SymbolDecoder.hpp
- .getLock
- Chain
- InverseBWT
- .tell
- map_callouts.mjs
- Durations
- UniqueFileReader
- BlockInfo
- .fp
- PackagedTaskWrapper
- AccessStatistics
- web_pipeline.py
- make_unique_file_ptr
- ThreadSafeOutput
- FileLock
- SymbolDecoderState
- BZ2BlockFetcher
- Block::readBlockHeader
- Block::readBlockData
- BlockFinderInterface
- GetReturnCode
- BlockOffsetsView
- unique_file_descriptor
- JoiningThread
- BlockHeaderData
- decodeSymbolGroup
- SymbolDecoderStatus
- چک‌لیست استاندارد تست دقت و خط مبنای فعلی (فاز ۰ — گام ۰.۲)
- availableCores
- string
- IndexFileFormat.hpp
- Endian
- moveToFront
- SymbolDecoderStatus
LIBRAPIDARCHIVE_BZIP2_KERNEL_NAME
- parseLine
- FinallyNotify
- now

## God Nodes (most connected - your core abstractions)
1. `BitReader` - 61 edges
2. `SinglePassFileReader` - 51 edges
3. `BlockFetcher` - 49 edges
4. `createError()` - 48 edges
5. `Block` - 45 edges
6. `SharedFileReader` - 41 edges
7. `ThreadPool` - 40 edges
8. `clean()` - 40 edges
9. `UniqueFileReader` - 39 edges
10. `ParallelBZ2Reader` - 39 edges

## Surprising Connections (you probably didn't know these)
- `گام ۱.۴ — آمار تفکیک‌شدهٔ اسلحه، شلیک و مناطق مپ (`✅ تکمیل شده`)` --references--> `buildAiPairFromParsed()`  [INFERRED]
  STATUS.md → demo-extractor/node_pipeline.mjs
- `۳. خط مبنای ثبت‌شدهٔ فعلی (Baseline Snapshot — پیش از فاز ۱)` --references--> `computeDossierCoachingInsights()`  [INFERRED]
  demo-extractor/tests/ACCURACY_CHECKLIST_AND_BASELINE.md → server.js
- `۶. لاگ اجرا و تغییرات (Execution & Changelog)` --references--> `computeDemoDossierAndRaw()`  [INFERRED]
  STATUS.md → demo-extractor/node_pipeline.mjs
- `۶. لاگ اجرا و تغییرات (Execution & Changelog)` --references--> `buildPlayerCoachingMetrics()`  [INFERRED]
  STATUS.md → demo-extractor/node_pipeline.mjs
- `۶. لاگ اجرا و تغییرات (Execution & Changelog)` --references--> `buildAiPairFromParsed()`  [INFERRED]
  STATUS.md → demo-extractor/node_pipeline.mjs

## Import Cycles
- None detected.

## Communities (98 total, 18 thin omitted)

### Community 0 - "extractor.py"
Cohesion: 0.21
Nodes (13): validate_ai_pair(), collect_inputs(), dataframe_rows(), dataset_category(), dataset_value(), extract_one(), import_decoder(), json_safe() (+5 more)

### Community 1 - "server.js"
Cohesion: 0.04
Nodes (63): aiCache, aiInFlight, aiRateBuckets, app, authRateBuckets, base64Url(), BO3_MAP_NAMES, cachedServiceToken (+55 more)

### Community 2 - "sheetsFetch"
Cohesion: 0.14
Nodes (39): applyPlayerAccountSheetMutation(), canonicalUsername(), commitDemoArchiveRecord(), deleteFromSheet(), ensureTabsAndSetup(), getAppDataFromSheets(), getServiceAccessToken(), getServiceAccountCreds() (+31 more)

### Community 3 - "node_pipeline.mjs"
Cohesion: 0.12
Nodes (22): bitIterator, buildAiPairFromParsed(), buildPlayerCoachingMetrics(), bz2Codec, computeDemoDossierAndRaw(), decompressBz2WithProgress(), demoparser2, emitProgress() (+14 more)

### Community 4 - "clean"
Cohesion: 0.16
Nodes (32): aggregateWeeklyStats(), buildChatbotSiteContext(), buildDualComparisonMetricRow(), buildMatchPreviewFromExtraction(), buildPersonalDemoArchivesList(), buildProactiveChatOpener(), classifyPlayerRoleFromStats(), classifySampleConfidence() (+24 more)

### Community 5 - "package.json"
Cohesion: 0.13
Nodes (18): dependencies, express@^4.21.2, @google/genai@^3.9.0, @laihoe/demoparser2@^0.42.3, unbzip2-stream@^1.4.3, name, private, scripts (+10 more)

### Community 6 - "build_dossier"
Cohesion: 0.32
Nodes (9): build_dossier(), round_for_tick(), round_num_for(), _first(), _num(), _plain_counter(), _rows(), _sid() (+1 more)

### Community 7 - "createError"
Cohesion: 0.08
Nodes (36): assertDemoJobAccess(), bootstrapDemoVenv(), checkAiRateLimit(), checkAuthRateLimit(), checkToolsRateLimit(), computeDemoOverallPct(), createError(), createInitialLobby() (+28 more)

### Community 8 - "Instructions for the extractor and file generator"
Cohesion: 0.12
Nodes (15): 1. Verify and identify the source recording, 2. Decode and normalize observations, 3. Reconstruct round boundaries before assigning events, 4. Produce the deep file first (`cs2-ai-deep` v1.1.0), 5. Keep the overview compact (`cs2-ai-overview` v1.2.0), 6. Backward compatibility rules (`v1.1.0` / `v1.0.0` vs `v1.2.0` / `v1.1.0`), CS2 Demo JSON Production and Analysis Master Prompt, Evidence and analysis rules (+7 more)

### Community 9 - "README.md"
Cohesion: 0.22
Nodes (8): CS2 Lobby, Data and configuration notes, Google Sheets and Drive, Requirements, Run locally, Setup, Tech stack, What it does

### Community 10 - "سند جامع ارتقای عملکرد، دقت، استخراج دمو و تجربهٔ کاربری هوش مصنوعی (CS2 Lobby AI)"
Cohesion: 0.07
Nodes (28): سطح ۱: جدول کلان پیشرفت فازهای اصلی, سطح ۲ و ۳: تفکیک کامل گام‌های اصلی و اقدامات عملی, سند جامع ارتقای عملکرد، دقت، استخراج دمو و تجربهٔ کاربری هوش مصنوعی (CS2 Lobby AI), فاز اصلی ۰: استاندارد قرارداد جدید داده و خط مبنای دقت (`✅ تکمیل شده`), فاز اصلی ۱: ارتقای استخراج‌گر دمو و تولید شاخص‌های قطعی (`✅ تکمیل شده`), فاز اصلی ۲: ارتقای موتور تحلیل، روندها و پرامپت‌های سرور (`✅ تکمیل شده`), فاز اصلی ۳: بازطراحی رابط کاربری و هدایت هوشمند کاربر (`✅ تکمیل شده`), فاز اصلی ۴: هدف بازی بعدی (Next-Match Goal)، تست جامع و نهایی‌سازی (`✅ تکمیل شده`) (+20 more)

### Community 11 - "برنامهٔ انتقال داده‌های قدیمی Google Drive"
Cohesion: 0.33
Nodes (5): برنامهٔ انتقال داده‌های قدیمی Google Drive, حفاظت از داده, روش انتقال پیشنهادی, شرایط اجرای انتقال, مدل مقصد

### Community 12 - "CS2 Demo Extractor"
Cohesion: 0.50
Nodes (3): CS2 Demo Extractor, Outputs, Run

### Community 14 - "FasterVector"
Cohesion: 0.05
Nodes (19): build_standalone_block(), emit_progress(), main(), decompress_sequential_libbz2(), find_eos_bit_pos(), load_be64_safe(), now_mono(), scan_blocks() (+11 more)

### Community 15 - "ReusableBufferPool"
Cohesion: 0.05
Nodes (27): ReusableBuffer, capacity, data, ReusableBufferPool, m_free, m_mutex, m_showProfileOnDestruction, m_statistics (+19 more)

### Community 17 - "common.hpp"
Cohesion: 0.06
Nodes (24): and_then(), checkedAddition(), checkedMultiply(), count(), countAVX2(), countAVX512(), countNEON(), countNewlines() (+16 more)

### Community 18 - "Cache"
Cohesion: 0.07
Nodes (17): Cache, m_accesses, m_cache, m_cacheStrategy, m_maxCacheSize, m_statistics, CacheStrategy, LeastRecentlyUsed (+9 more)

### Community 19 - "۶. لاگ اجرا و تغییرات (Execution & Changelog)"
Cohesion: 0.10
Nodes (42): aggregateCalloutHotspots(), buildAdaptiveChatPolicyInstructions(), buildChatAvailableDataFlags(), buildDossierPlayerLookup(), buildPlayerCoachingSignals(), buildResponseStyleInstruction(), classifyHitgroupBucket(), classifyUtilityWeapon() (+34 more)

### Community 20 - "ParallelBZ2Reader"
Cohesion: 0.07
Nodes (14): ParallelBZ2Reader, m_atEndOfFile, m_bitReader, m_blockFetcher, m_blockFinder, m_currentPosition, m_fetcherParallelization, m_sharedFileReader (+6 more)

### Community 21 - "SinglePassFileReader"
Cohesion: 0.06
Nodes (20): SinglePassFileReader, CHUNK_SIZE, m_buffer, m_bufferChanged, m_bufferMutex, m_bufferUntilOffset, m_bufferUntilOffsetMutex, m_cancelReaderThread (+12 more)

### Community 22 - "FetchNextAdaptive"
Cohesion: 0.08
Nodes (13): countAdjacentIf(), Finally, m_cleanup, findAdjacentIf(), extrapolate(), FetchingStrategy, m_lastFetched, FetchMultiStream (+5 more)

### Community 23 - "FileUtils.hpp"
Cohesion: 0.09
Nodes (4): BrokenPipeException, toSeekdir(), writeAll(), writeAllToFd()

### Community 24 - "fast_bz2.py"
Cohesion: 0.10
Nodes (13): _build_shift_patterns(), _decode_last_block(), _decompress_block_exact_bit(), decompress_bz2_fast(), submit_one(), _decompress_sequential(), _decompress_single_block(), _extract_block_crc() (+5 more)

### Community 25 - "BlockFetcher"
Cohesion: 0.08
Nodes (15): BlockFetcher, m_analyticsMutex, m_blockFinder, m_cache, m_exceptionBeingRethrown, m_failedPrefetchCache, m_failedPrefetchCacheMutex, m_fetchingStrategy (+7 more)

### Community 26 - "Statistics"
Cohesion: 0.07
Nodes (24): Statistics, backwardBlockAccesses, blockCount, blockCountFinalized, cache, chunkScheduleUpdateCount, decodeBlockEndTime, decodeBlockStartTime (+16 more)

### Community 27 - "ThreadPool"
Cohesion: 0.08
Nodes (14): submit(), ThreadPool, m_completedTaskCount, m_completionCondition, m_completionMutex, m_idleThreadCount, m_mutex, m_pingWorkers (+6 more)

### Community 28 - "Block"
Cohesion: 0.08
Nodes (20): Block, bwdata, encodedOffsetInBits, encodedSizeInBits, groupCount, isRandomized, m_atEndOfFile, m_atEndOfStream (+12 more)

### Community 29 - "Histogram"
Cohesion: 0.10
Nodes (12): formatStatisticValue(), Histogram, m_barWidth, m_bins, m_statistics, m_unit, Statistics, count (+4 more)

### Community 30 - "BitStringFinder.hpp"
Cohesion: 0.21
Nodes (20): appendMatchingCandidates(), appendMatchingShiftsAt(), BitStringFinder<bitStringSize>::findBitStrings(), BitStringFinderKernel, BitStringSearchPattern, bitString, firstByteOfShift, mask (+12 more)

### Community 31 - "bzip2.hpp"
Cohesion: 0.11
Nodes (11): byteSwap(), createReversedBitsLUT(), lowestSetBit(), reverseBits(), reverseBitsWithoutLUT(), trailingZeroCount(), exportIndex(), importIndex() (+3 more)

### Community 32 - "StandardFileReader"
Cohesion: 0.10
Nodes (10): openFileOrStdin(), StandardFileReader, m_currentPosition, m_file, m_fileDescriptor, m_filePath, m_fileSizeBytes, m_initialPosition (+2 more)

### Community 33 - "BlockFinder"
Cohesion: 0.12
Nodes (10): BlockFinder, m_blockFinder, m_blockOffsets, m_cancelThread, m_changed, m_exception, m_highestRequestedBlockNumber, m_mutex (+2 more)

### Community 34 - "ai_export_builder.py"
Cohesion: 0.18
Nodes (12): _availability(), build_ai_pair(), add_event(), round_for(), _build_player_coaching_metrics(), add(), _deep_availability(), _num() (+4 more)

### Community 35 - "smoke_contract_test.mjs"
Cohesion: 0.12
Nodes (19): assert(), assertTarget(), checkSchemaIntegrity(), DEEP_SCHEMA_PATH, __dirname, __filename, fixtures, INFERNO_FIXTURE_PATH (+11 more)

### Community 36 - "SpliceVault"
Cohesion: 0.14
Nodes (14): deduplicateFileDescriptors(), retain(), splice(), SpliceResult, bytesWritten, errorCode, SpliceVault, m_bytesWritten (+6 more)

### Community 37 - "BitReader"
Cohesion: 0.10
Nodes (17): BitReader, DEFAULT_BUFFER_REFILL_SIZE, m_bitBuffer, m_bitBufferFree, m_bufferRefillSize, m_file, m_inputBuffer, m_inputBufferPosition (+9 more)

### Community 39 - "Bzip2Crc32.hpp"
Cohesion: 0.19
Nodes (13): crc32Bzip2Fold(), crc32Bzip2Fold256(), crc32Bzip2LoadBlock(), crc32Bzip2LoadBlocks256(), CRC32LookupTable, createCRC32LookupTable(), createCRC32SliceTables(), hasPCLMULCRC32() (+5 more)

### Community 40 - "FasterVector.hpp"
Cohesion: 0.12
Nodes (6): emitProgress(), main(), nowMono(), RequireInputIterator, RpmallocInit, RpmallocThreadInit

### Community 41 - "ParallelBitStringFinder"
Cohesion: 0.11
Nodes (10): bitStringSize, ParallelBitStringFinder, ParallelBitStringFinder<bitStringSize>::find(), m_requestedBytes, m_threadPool, m_threadResults, ThreadResults, changed (+2 more)

### Community 42 - "StreamedResults"
Cohesion: 0.14
Nodes (8): ResultsView, m_lock, m_results, StreamedResults, m_changed, m_finalized, m_mutex, m_results

### Community 43 - ".read"
Cohesion: 0.27
Nodes (3): ceilDiv(), peek(), EndOfFileReached

### Community 44 - ".get"
Cohesion: 0.17
Nodes (6): submitTaskWithHighPriority(), future, BlockData, calculatedCRC, data, nextBlockHeader

### Community 45 - "BurrowsWheelerTransformData"
Cohesion: 0.11
Nodes (14): BurrowsWheelerTransformData, bwtData, dataCRC, headerCRC, inverseBWT, inverter, lastToFirstMapping, origPtr (+6 more)

### Community 46 - "SymbolTable"
Cohesion: 0.11
Nodes (15): SymbolTable, END_OF_BLOCK, INVALID_ENTRY, INVALID_SYMBOL, LENGTH_BITS, LENGTH_MASK, LUT_BITS, m_bound (+7 more)

### Community 47 - "BitStringFinder"
Cohesion: 0.14
Nodes (11): BitStringFinder, BitStringFinder<bitStringSize>::find(), m_bitStringToFind, m_buffer, m_bufferBitsRead, m_bufferStartByte, m_fileChunksInBytes, m_fileReader (+3 more)

### Community 48 - "SimdKernel"
Cohesion: 0.15
Nodes (15): automaticKernel(), isSupported(), selectedKernel(), kernelFromEnvironment(), SimdKernel, AUTOMATIC, AVX2, AVX512 (+7 more)

### Community 49 - "BlockMap"
Cohesion: 0.18
Nodes (9): BlockMap, m_blockOffsetCallback, m_blockToDataOffsets, m_eosBlocks, m_finalized, m_lastBlockDecodedSize, m_lastBlockEncodedSize, m_mutex (+1 more)

### Community 50 - ".size"
Cohesion: 0.18
Nodes (6): saturatingAddition(), saturatingMultiply(), saturatingSubtraction(), BitReader<MOST_SIGNIFICANT_BITS_FIRST, BitBuffer>::fullSeek(), BitReader<MOST_SIGNIFICANT_BITS_FIRST, BitBuffer>::seek(), read()

### Community 51 - "BZ2ReaderInterface"
Cohesion: 0.16
Nodes (4): BZ2ReaderInterface, m_blockMap, m_showProfileOnDestruction, readBzip2Index()

### Community 52 - "SharedFileReader"
Cohesion: 0.15
Nodes (8): SharedFileReader, m_currentPosition, m_fileDescriptor, m_fileSizeBytes, m_mutex, m_sharedFile, m_statistics, m_usePread

### Community 53 - "OutputFile"
Cohesion: 0.19
Nodes (8): fileSize(), OutputFile, m_fileDescriptor, m_oldOutputFileSize, m_outputFile, m_ownedFd, m_writingToStandardStream, m_writingToStdout

### Community 55 - "Bzip2SymbolDecoder.hpp"
Cohesion: 0.22
Nodes (10): , toString(), Block::readTrees(), computeNearTailWeight(), createLastToFirstMapping(), createLastToFirstMappingAVX2(), createLastToFirstMappingAVX512(), createLastToFirstMappingNEON() (+2 more)

### Community 57 - "Chain"
Cohesion: 0.15
Nodes (10): Block::BurrowsWheelerTransformData::prepare(), Chain, data, firstEntry, length, overflowData, overflowLength, startIndex (+2 more)

### Community 58 - "InverseBWT"
Cohesion: 0.14
Nodes (13): InverseBWT, ARENA_SIZE, CHAIN_START, FEW_LANES, FEW_LANES_STRIDE, m_chains, m_order, m_overflow (+5 more)

### Community 59 - ".tell"
Cohesion: 0.24
Nodes (4): readBzip2Header(), isBzip2StreamHeader(), isEmptyBzip2BlockMap(), validateBzip2BlockOffsets()

### Community 60 - "map_callouts.mjs"
Cohesion: 0.27
Nodes (11): CALLOUT_MAPPING_VERSION, isMapSupportedForCallouts(), MAP_ALIASES, MAP_CALLOUT_ZONES, MAP_RADAR_META, normalizeMapName(), resolveAreaCallout(), resolveCalloutFromEvent() (+3 more)

### Community 61 - "Durations"
Cohesion: 0.18
Nodes (10): Durations, burrowsWheelerPreparation, createHuffmanTable, decodeBlock, readBlockHeader, readSelectors, readSymbolMaps, readTrees (+2 more)

### Community 63 - "BlockInfo"
Cohesion: 0.22
Nodes (6): BlockInfo, blockIndex, decodedOffsetInBytes, decodedSizeInBytes, encodedOffsetInBits, encodedSizeInBits

### Community 64 - ".fp"
Cohesion: 0.24
Nodes (3): filePosition(), fileSeek(), originToString()

### Community 65 - "PackagedTaskWrapper"
Cohesion: 0.20
Nodes (5): BaseFunctor, PackagedTaskWrapper, m_impl, SpecializedFunctor, m_functor

### Community 66 - "AccessStatistics"
Cohesion: 0.18
Nodes (9): AccessStatistics, enabled, lastAccessOffset, locks, mutex, readingTime, seekBack, seekForward (+1 more)

### Community 67 - "web_pipeline.py"
Cohesion: 0.27
Nodes (4): parse_args(), decompress_bz2_with_progress(), emit_progress(), main()

### Community 68 - "make_unique_file_ptr"
Cohesion: 0.38
Nodes (7): findParentFolderContaining(), make_unique_file_ptr(), pathContainsNullByte(), pathToUtf8(), readFile(), throwingOpen(), unique_file_ptr

### Community 69 - "ThreadSafeOutput"
Cohesion: 0.20
Nodes (5): formatBits(), formatBytes(), ThreadSafeOutput, m_out, toString()

### Community 70 - "FileLock"
Cohesion: 0.27
Nodes (3): ensureSharedFileReader(), FileLock, m_fileLock

### Community 71 - "SymbolDecoderState"
Cohesion: 0.20
Nodes (10): SymbolDecoderState, length, mtf, record, recordLimit, runWeight, selector, selectorEnd (+2 more)

### Community 72 - "BZ2BlockFetcher"
Cohesion: 0.28
Nodes (3): BZ2BlockFetcher, m_bitReader, m_bufferPool

### Community 74 - "Block::readBlockData"
Cohesion: 0.25
Nodes (7): Block::readBlockData(), decodeSymbols(), isSymbolKernelOverridden(), prefersPortableKernel(), setSymbolKernel(), SymbolKernel, symbolKernel()

### Community 77 - "GetReturnCode"
Cohesion: 0.29
Nodes (4): GetReturnCode, FAILURE, SUCCESS, TIMEOUT

### Community 78 - "BlockOffsetsView"
Cohesion: 0.29
Nodes (4): BlockOffsetsView, lastBlockDecodedSizeInBytes, lastBlockEncodedSizeInBits, lock

### Community 82 - "BlockHeaderData"
Cohesion: 0.33
Nodes (6): BlockHeaderData, encodedOffsetInBits, encodedSizeInBits, expectedCRC, isEndOfFile, isEndOfStreamBlock

### Community 83 - "decodeSymbolGroup"
Cohesion: 0.33
Nodes (4): decode(), decodeSymbolGroup(), loadBigEndian64(), splitLongRecord()

### Community 84 - "SymbolDecoderStatus"
Cohesion: 0.33
Nodes (6): SymbolDecoderStatus, BLOCK_TOO_LARGE, END_OF_BLOCK, INVALID_CODE, NEED_INPUT, OUT_OF_SELECTORS

### Community 85 - "چک‌لیست استاندارد تست دقت و خط مبنای فعلی (فاز ۰ — گام ۰.۲)"
Cohesion: 0.40
Nodes (4): چک‌لیست استاندارد تست دقت و خط مبنای فعلی (فاز ۰ — گام ۰.۲), ۱. چک‌لیست استاندارد تست دقت (Deterministic Accuracy Checklist), ۲. مجموعه دموها و داده‌های مرجع تست, ۳. خط مبنای ثبت‌شدهٔ فعلی (Baseline Snapshot — پیش از فاز ۱)

### Community 86 - "availableCores"
Cohesion: 0.40
Nodes (4): availableCores(), availablePhysicalCores(), getRequiredBitMaskSize(), pinThreadToLogicalCore()

### Community 87 - "string"
Cohesion: 0.50
Nodes (3): fdFilePath(), pathFromString(), pathToWide()

### Community 88 - "IndexFileFormat.hpp"
Cohesion: 0.90
Nodes (3): CheckedWrite, writeBzip2Index(), writeBzip2IndexEntry()

### Community 91 - "Endian"
Cohesion: 0.50
Nodes (4): Endian, BIG, LITTLE, UNKNOWN

### Community 92 - "moveToFront"
Cohesion: 0.50
Nodes (3): createPackedMTF(), moveToFront(), PackedMTF

### Community 94 - "parseLine"
Cohesion: 1.00
Nodes (3): parseLine(), parseOffset(), trim()

## Knowledge Gaps
- **344 isolated node(s):** `bitString`, `mask`, `needleSize`, `firstByteOfShift`, `shiftsByFirstByte` (+339 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 733 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `BitReader` connect `BitReader` to `FileReader`, `BZ2BlockFetcher`, `Block::readBlockHeader`, `.read`, `.get`, `.size`, `decodeSymbolGroup`, `ParallelBZ2Reader`, `FileUtils.hpp`, `.tell`, `Block`, `UniqueFileReader`, `bzip2.hpp`?**
  _High betweenness centrality (0.062) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `BitReader` (e.g. with `.decodeBlock()` and `Block::readSelectors()`) actually correct?**
  _`BitReader` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `bitString`, `mask`, `needleSize` to the rest of the system?**
  _344 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.03824561403508772 - nodes in this community are weakly interconnected._
- **Why does `Block` connect `Block` to `.eob`, `BitReader`, `Block::readBlockHeader`, `Block::readBlockData`, `BurrowsWheelerTransformData`, `SymbolTable`, `Bzip2SymbolDecoder.hpp`, `Durations`, `bzip2.hpp`?**
  _High betweenness centrality (0.056) - this node is a cross-community bridge._
- **Should `sheetsFetch` be split into smaller, more focused modules?**
  _Cohesion score 0.13765182186234817 - nodes in this community are weakly interconnected._
- **Why does `BlockFetcher` connect `BlockFetcher` to `BlockFinder`, `.get`, `ParallelBZ2Reader.hpp`, `.stop`, `Cache`, `ParallelBZ2Reader`, `Statistics`, `ThreadPool`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._