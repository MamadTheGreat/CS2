/*
 * Ultra-fast vectorized multi-core bzip2 (.bz2) decompressor powered by
 * mxmlnkn/librapidarchive (indexed_bzip2 / ibzip2, dual-licensed Apache-2.0 / MIT).
 *
 * Uses runtime SIMD dispatch (SSE2 / SSE4.1 / AVX2 / AVX-512), LUT Huffman decoding,
 * cache-optimized BWT inversion, and multi-core block prefetching with live JSON
 * PROGRESS output and a 1 GB decompression bomb guard.
 *
 * Build (portable x86_64):
 *   g++ -O3 -std=c++17 -pthread -DLIBRAPIDARCHIVE_BZIP2_CRC_SLICES=8 \
 *     -Ivendor/librapidarchive/src ibzip2_fast.cpp -o ibzip2_fast
 */
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <sys/stat.h>
#include <thread>
#include <unistd.h>
#include <vector>

#include <filereader/Standard.hpp>
#include <indexed_bzip2/ParallelBZ2Reader.hpp>

namespace {

constexpr uint64_t MAX_DECOMPRESSED_DEM_BYTES = 1024ULL * 1024ULL * 1024ULL; // 1 GB guard
constexpr size_t IO_BUFFER_BYTES = 4 * 1024 * 1024;
constexpr unsigned int MAX_WORKERS = 16U;

void emitProgress(int pct, const char* detail) {
    if (pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    std::fprintf(
        stdout,
        "PROGRESS:{\"stage\":\"decompressing\",\"stagePct\":%d,\"detail\":\"%s\"}\n",
        pct,
        detail
    );
    std::fflush(stdout);
}

double nowMono() {
    using Clock = std::chrono::steady_clock;
    return std::chrono::duration<double>(Clock::now().time_since_epoch()).count();
}

} // namespace

int main(int argc, char** argv) {
    if (argc < 3) {
        std::fprintf(stderr, "Usage: ibzip2_fast <input.bz2> <output.dem>\n");
        return 2;
    }
    const char* srcPath = argv[1];
    const char* dstPath = argv[2];

    struct stat st {};
    if (stat(srcPath, &st) != 0 || st.st_size < 10) {
        std::fprintf(stderr, "فایل انتخاب‌شده یک آرشیو معتبر bzip2 (.bz2) نیست.\n");
        return 1;
    }
    const uint64_t totalCompressedBytes = static_cast<uint64_t>(st.st_size);

    {
        FILE* check = std::fopen(srcPath, "rb");
        if (!check) {
            std::fprintf(stderr, "خطا در باز کردن فایل فشرده .bz2.\n");
            return 1;
        }
        unsigned char magic[4] = {};
        const size_t got = std::fread(magic, 1, 4, check);
        std::fclose(check);
        if (got < 4 || magic[0] != 'B' || magic[1] != 'Z' || magic[2] != 'h' || magic[3] < '1' || magic[3] > '9') {
            std::fprintf(stderr, "فایل انتخاب‌شده یک آرشیو معتبر bzip2 (.bz2) نیست.\n");
            return 1;
        }
    }

    const unsigned int hw = std::thread::hardware_concurrency();
    const unsigned int workers = std::max(1U, std::min(MAX_WORKERS, hw ? hw : 1U));

    {
        char msg[192];
        std::snprintf(
            msg,
            sizeof(msg),
            "شروع استخراج فوق‌سریع برداری (%u هسته SIMD / ibzip2)...",
            workers
        );
        emitProgress(0, msg);
    }

    FILE* fo = std::fopen(dstPath, "wb");
    if (!fo) {
        std::fprintf(stderr, "خطا در ایجاد فایل خروجی .dem.\n");
        return 1;
    }
    std::setvbuf(fo, nullptr, _IOFBF, IO_BUFFER_BYTES);

    try {
        auto fileReader = std::make_unique<rapidgzip::StandardFileReader>(srcPath);
        indexed_bzip2::ParallelBZ2Reader reader(std::move(fileReader), workers);

        std::vector<char> buf(IO_BUFFER_BYTES);
        uint64_t writtenBytes = 0;
        int lastPct = -1;
        double lastEmitTs = 0.0;

        while (true) {
            const size_t n = reader.read(-1, buf.data(), buf.size());
            if (n == 0) break;

            writtenBytes += static_cast<uint64_t>(n);
            if (writtenBytes > MAX_DECOMPRESSED_DEM_BYTES) {
                std::fclose(fo);
                unlink(dstPath);
                std::fprintf(stderr, "حجم فایل دمو پس از استخراج از حد مجاز (۱ گیگابایت) بیشتر است.\n");
                return 1;
            }
            if (std::fwrite(buf.data(), 1, n, fo) != n) {
                std::fclose(fo);
                unlink(dstPath);
                std::fprintf(stderr, "خطا در نوشتن فایل خروجی .dem روی دیسک.\n");
                return 1;
            }

            const uint64_t compBytes = reader.tellCompressed() / 8ULL;
            int pct = 0;
            if (totalCompressedBytes > 0 && compBytes > 0) {
                pct = static_cast<int>((compBytes * 100ULL) / totalCompressedBytes);
            } else if (totalCompressedBytes > 0) {
                pct = static_cast<int>((writtenBytes * 45ULL) / (totalCompressedBytes * 100ULL));
            }
            if (pct > 99) pct = 99;
            const double t = nowMono();
            if (pct >= lastPct + 3 || (t - lastEmitTs) >= 0.2) {
                lastPct = pct;
                lastEmitTs = t;
                char msg[192];
                std::snprintf(
                    msg,
                    sizeof(msg),
                    "استخراج فوق‌سریع برداری (%u هسته ibzip2): %.1f MB آزاد شد",
                    workers,
                    static_cast<double>(writtenBytes) / 1048576.0
                );
                emitProgress(pct, msg);
            }
        }

        if (std::fclose(fo) != 0) {
            unlink(dstPath);
            std::fprintf(stderr, "خطا در نهایی‌سازی فایل خروجی .dem.\n");
            return 1;
        }
        if (writtenBytes == 0) {
            unlink(dstPath);
            std::fprintf(stderr, "فایل .bz2 خالی است یا فایل دموی معتبری در آن یافت نشد.\n");
            return 1;
        }

        char doneMsg[192];
        std::snprintf(
            doneMsg,
            sizeof(doneMsg),
            "استخراج برداری فایل .dem کامل شد (%.1f MB)",
            static_cast<double>(writtenBytes) / 1048576.0
        );
        emitProgress(100, doneMsg);
        return 0;
    } catch (const std::exception& exc) {
        std::fclose(fo);
        unlink(dstPath);
        std::fprintf(stderr, "خطا در استخراج .bz2 با ibzip2: %s\n", exc.what());
        return 1;
    }
}
