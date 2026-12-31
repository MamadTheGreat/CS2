# SinglePassFileReader

> God node · 51 connections · `demo-extractor/vendor/librapidarchive/src/filereader/SinglePass.hpp`

**Community:** [Community 21](Community_21.md)

## Connections by Relation

### contains
- SinglePass.hpp `EXTRACTED`

### defines
- CHUNK_SIZE `EXTRACTED`
- m_file `EXTRACTED`
- m_fileno `EXTRACTED`
- m_currentPosition `EXTRACTED`
- m_bufferUntilOffset `EXTRACTED`
- m_bufferUntilOffsetMutex `EXTRACTED`
- m_underlyingFileEOF `EXTRACTED`
- m_numberOfBytesRead `EXTRACTED`
- m_releasedChunkCount `EXTRACTED`
- m_buffer `EXTRACTED`
- m_bufferMutex `EXTRACTED`
- m_bufferChanged `EXTRACTED`
- m_maxReusableChunkCount `EXTRACTED`
- m_reusableChunks `EXTRACTED`
- m_cancelReaderThread `EXTRACTED`
- m_readerThreadException `EXTRACTED`
- m_readerThreadFailed `EXTRACTED`
- m_notifyReaderThread `EXTRACTED`
- m_readerThread `EXTRACTED`

### inherits
- FileReader `EXTRACTED`

### method
- .size() `EXTRACTED`
- .read() `EXTRACTED`
- .seek() `EXTRACTED`
- .bufferUpTo() `EXTRACTED`
- .getChunkIndexUnsafe() `EXTRACTED`
- .closed() `EXTRACTED`
- .SinglePassFileReader() `EXTRACTED`
- .close() `EXTRACTED`
- .releaseUpTo() `EXTRACTED`
- .readerThreadMain() `EXTRACTED`
- .getFileno() `EXTRACTED`
- .setMaxReusableChunkCount() `EXTRACTED`
- .cloneRaw() `EXTRACTED`
- .tell() `EXTRACTED`
- .rethrowReaderThreadException() `EXTRACTED`
- .eof() `EXTRACTED`
- .fail() `EXTRACTED`
- .fileno() `EXTRACTED`
- .seekable() `EXTRACTED`
- .clearerr() `EXTRACTED`

### references
- [UniqueFileReader](UniqueFileReader.md) `EXTRACTED`
- JoiningThread `EXTRACTED`
- uintmax_t `EXTRACTED`
- atomic `EXTRACTED`
- mutex `EXTRACTED`
- deque `EXTRACTED`
- Chunk `EXTRACTED`
- condition_variable `EXTRACTED`
- exception_ptr `EXTRACTED`
- unique_ptr `EXTRACTED`

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*