# BitReader

> God node · 61 connections · `demo-extractor/vendor/librapidarchive/src/filereader/BitReader.hpp`

**Community:** [Community 37](Community_37.md)

## Connections by Relation

### contains
- BitReader.hpp `EXTRACTED`
- Statistics `EXTRACTED`
- BitReaderException `EXTRACTED`
- BufferNeedsToBeRefilled `EXTRACTED`

### defines
- DEFAULT_BUFFER_REFILL_SIZE `EXTRACTED`
- NO_FILE `EXTRACTED`
- MAX_BIT_BUFFER_SIZE `EXTRACTED`
- m_file `EXTRACTED`
- m_bufferRefillSize `EXTRACTED`
- m_inputBuffer `EXTRACTED`
- m_inputBufferPosition `EXTRACTED`
- m_statistics `EXTRACTED`
- m_bitBuffer `EXTRACTED`
- m_bitBufferFree `EXTRACTED`
- m_originalBitBufferSize `EXTRACTED`

### imports
- bzip2.hpp `EXTRACTED`

### inherits
- FileReader `EXTRACTED`

### method
- .size() `EXTRACTED`
- .read() `EXTRACTED`
- .tell() `EXTRACTED`
- .bitBufferSize() `EXTRACTED`
- .read2() `EXTRACTED`
- .peek2() `EXTRACTED`
- .seekable() `EXTRACTED`
- .peekUnsafe() `EXTRACTED`
- .seekAfterPeek() `EXTRACTED`
- .peek() `EXTRACTED`
- .fillBitBuffer() `EXTRACTED`
- .clearBitBuffer() `EXTRACTED`
- .eof() `EXTRACTED`
- .refillBuffer() `EXTRACTED`
- .refillBitBuffer() `EXTRACTED`
- .seek() `EXTRACTED`
- .seekInsideBuffer() `EXTRACTED`
- .shrinkBitBuffer() `EXTRACTED`
- .BitReader() `EXTRACTED`
- .close() `EXTRACTED`
- *…and 11 more `method` connection(s) not listed (lowest-degree first to go)*

### references
- [Block](Block.md) `EXTRACTED`
- [UniqueFileReader](UniqueFileReader.md) `EXTRACTED`
- [ParallelBZ2Reader](ParallelBZ2Reader.md) `EXTRACTED`
- BZ2BlockFetcher `EXTRACTED`
- .readBlockHeader() `EXTRACTED`
- .reset() `EXTRACTED`
- .decodeBlock() `INFERRED`
- Block::readSelectors() `INFERRED`
- .BZ2BlockFetcher() `EXTRACTED`
- .Block() `EXTRACTED`
- readBzip2Header() `EXTRACTED`
- decode() `INFERRED`
- vector `EXTRACTED`

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*