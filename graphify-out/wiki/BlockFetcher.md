# BlockFetcher

> God node · 49 connections · `demo-extractor/vendor/librapidarchive/src/core/BlockFetcher.hpp`

**Community:** [Community 25](Community_25.md)

## Connections by Relation

### contains
- Statistics `EXTRACTED`
- BlockFetcher.hpp `EXTRACTED`

### defines
- m_statistics `EXTRACTED`
- m_statisticsEnabled `EXTRACTED`
- m_analyticsMutex `EXTRACTED`
- m_parallelization `EXTRACTED`
- m_fetchingStrategy `EXTRACTED`
- m_showProfileOnDestruction `EXTRACTED`
- m_blockFinder `EXTRACTED`
- m_cache `EXTRACTED`
- m_prefetchCache `EXTRACTED`
- m_failedPrefetchCache `EXTRACTED`
- m_failedPrefetchCacheMutex `EXTRACTED`
- m_prefetching `EXTRACTED`
- m_threadPool `EXTRACTED`
- m_exceptionBeingRethrown `EXTRACTED`

### imports
- BZ2BlockFetcher.hpp `EXTRACTED`

### method
- .get() `EXTRACTED`
- .prefetchNewBlocks() `EXTRACTED`
- .getFromCaches() `EXTRACTED`
- .submitOnDemandTask() `EXTRACTED`
- .decodeAndMeasureBlock() `EXTRACTED`
- .insertIntoCache() `EXTRACTED`
- .BlockFetcher() `EXTRACTED`
- .statistics() `EXTRACTED`
- .takeFromPrefetchQueue() `EXTRACTED`
- .clearCache() `EXTRACTED`
- .isFailedPrefetch() `EXTRACTED`
- .processReadyPrefetches() `EXTRACTED`
- .joinThreads() `EXTRACTED`
- .test() `EXTRACTED`
- .isInCacheOrQueue() `EXTRACTED`
- .decodeBlock() `EXTRACTED`
- .stopThreadPool() `EXTRACTED`
- .setStatisticsEnabled() `EXTRACTED`
- .statisticsEnabled() `EXTRACTED`
- .setShowProfileOnDestruction() `EXTRACTED`

### references
- [ThreadPool](ThreadPool.md) `EXTRACTED`
- [ParallelBZ2Reader](ParallelBZ2Reader.md) `EXTRACTED`
- BlockFinder `EXTRACTED`
- Cache `EXTRACTED`
- BlockData `EXTRACTED`
- mutex `EXTRACTED`
- future `EXTRACTED`
- atomic `EXTRACTED`
- map `EXTRACTED`
- shared_ptr `EXTRACTED`
- BlockCache `EXTRACTED`
- exception_ptr `EXTRACTED`

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*