# SharedFileReader

> God node · 41 connections · `demo-extractor/vendor/librapidarchive/src/filereader/Shared.hpp`

**Community:** [Community 52](Community_52.md)

## Connections by Relation

### contains
- Shared.hpp `EXTRACTED`
- AccessStatistics `EXTRACTED`
- FileLock `EXTRACTED`

### defines
- m_statistics `EXTRACTED`
- m_mutex `EXTRACTED`
- m_fileSizeBytes `EXTRACTED`
- m_currentPosition `EXTRACTED`
- m_fileDescriptor `EXTRACTED`
- m_sharedFile `EXTRACTED`
- m_usePread `EXTRACTED`

### inherits
- FileReader `EXTRACTED`

### method
- .size() `EXTRACTED`
- .read() `EXTRACTED`
- .getLock() `EXTRACTED`
- .seek() `EXTRACTED`
- .closed() `EXTRACTED`
- .fileno() `EXTRACTED`
- .shareOrTake() `EXTRACTED`
- .underlyingFile() `EXTRACTED`
- .fail() `EXTRACTED`
- .getUniqueLock() `EXTRACTED`
- .SharedFileReader() `EXTRACTED`
- .close() `EXTRACTED`
- .seekable() `EXTRACTED`
- .tell() `EXTRACTED`
- .initialFileDescriptor() `EXTRACTED`
- .cloneRaw() `EXTRACTED`
- .eof() `EXTRACTED`
- .clearerr() `EXTRACTED`
- .setStatisticsEnabled() `EXTRACTED`
- .setShowProfileOnDestruction() `EXTRACTED`
- *…and 2 more `method` connection(s) not listed (lowest-degree first to go)*

### references
- [ParallelBZ2Reader](ParallelBZ2Reader.md) `EXTRACTED`
- uintmax_t `EXTRACTED`
- ensureSharedFileReader() `EXTRACTED`
- mutex `EXTRACTED`
- .close() `INFERRED`
- shared_ptr `EXTRACTED`
- optional `EXTRACTED`
- atomic `EXTRACTED`

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*