# ParallelBZ2Reader

> God node · 39 connections · `demo-extractor/vendor/librapidarchive/src/indexed_bzip2/ParallelBZ2Reader.hpp`

**Community:** [Community 20](Community_20.md)

## Connections by Relation

### contains
- ParallelBZ2Reader.hpp `EXTRACTED`

### defines
- m_sharedFileReader `EXTRACTED`
- m_bitReader `EXTRACTED`
- m_currentPosition `EXTRACTED`
- m_atEndOfFile `EXTRACTED`
- m_streamCRCVerifier `EXTRACTED`
- m_fetcherParallelization `EXTRACTED`
- m_startBlockFinder `EXTRACTED`
- m_blockFinder `EXTRACTED`
- m_blockFetcher `EXTRACTED`

### inherits
- BZ2ReaderInterface `EXTRACTED`

### method
- .read() `EXTRACTED`
- .seek() `EXTRACTED`
- .tell() `EXTRACTED`
- .blockOffsets() `EXTRACTED`
- .setBlockOffsets() `EXTRACTED`
- .validateStreamWithoutBlocks() `EXTRACTED`
- .closed() `EXTRACTED`
- .setBlockFinderOffsets() `EXTRACTED`
- .close() `EXTRACTED`
- .joinThreads() `EXTRACTED`
- .ParallelBZ2Reader() `EXTRACTED`
- .seekable() `EXTRACTED`
- .eof() `EXTRACTED`
- .clearerr() `EXTRACTED`
- .tellCompressed() `EXTRACTED`
- .fileno() `EXTRACTED`
- .fail() `EXTRACTED`

### references
- [BitReader](BitReader.md) `EXTRACTED`
- [BlockFetcher](BlockFetcher.md) `EXTRACTED`
- [SharedFileReader](SharedFileReader.md) `EXTRACTED`
- BlockFinder `EXTRACTED`
- StreamCRCVerifier `EXTRACTED`
- uintmax_t `EXTRACTED`
- unique_ptr `EXTRACTED`
- shared_ptr `EXTRACTED`
- function `EXTRACTED`
- string `EXTRACTED`
- PyObject `EXTRACTED`

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*