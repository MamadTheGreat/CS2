# ThreadPool

> God node · 40 connections · `demo-extractor/vendor/librapidarchive/src/core/ThreadPool.hpp`

**Community:** [Community 27](Community_27.md)

## Connections by Relation

### contains
- ThreadPool.hpp `EXTRACTED`
- PackagedTaskWrapper `EXTRACTED`

### defines
- m_threadPoolRunning `EXTRACTED`
- m_completionMutex `EXTRACTED`
- m_completionCondition `EXTRACTED`
- m_completedTaskCount `EXTRACTED`
- m_threadCount `EXTRACTED`
- m_threadPinning `EXTRACTED`
- m_threadBusyNanoseconds `EXTRACTED`
- m_idleThreadCount `EXTRACTED`
- m_tasks `EXTRACTED`
- m_mutex `EXTRACTED`
- m_pingWorkers `EXTRACTED`
- m_threads `EXTRACTED`

### imports
- BlockFetcher.hpp `EXTRACTED`

### method
- .stop() `EXTRACTED`
- .workerMain() `EXTRACTED`
- .capacity() `EXTRACTED`
- .busyTimesInSeconds() `EXTRACTED`
- .completedTaskCount() `EXTRACTED`
- .waitForAnyCompletion() `EXTRACTED`
- .spawnThread() `EXTRACTED`
- .ThreadPool() `EXTRACTED`
- .unprocessedTasksCount() `EXTRACTED`
- .notifyTaskCompletion() `EXTRACTED`
- .hasUnprocessedTasks() `EXTRACTED`

### references
- [BlockFetcher](BlockFetcher.md) `EXTRACTED`
- ParallelBitStringFinder `EXTRACTED`
- JoiningThread `EXTRACTED`
- .prefetchNewBlocks() `INFERRED`
- .submitOnDemandTask() `INFERRED`
- ParallelBitStringFinder<bitStringSize>::find() `INFERRED`
- submitTaskWithHighPriority() `INFERRED`
- vector `EXTRACTED`
- atomic `EXTRACTED`
- mutex `EXTRACTED`
- condition_variable `EXTRACTED`
- ThreadPinning `EXTRACTED`
- map `EXTRACTED`
- deque `EXTRACTED`

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*