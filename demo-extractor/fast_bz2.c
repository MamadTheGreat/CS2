/*
 * Multi-core parallel bzip2 (.bz2) decompressor powered by native libbz2.so.1.0.
 *
 * Scans independent 48-bit bzip2 block headers (0x314159265359) at any bit
 * offset across the mapped input file, handles concatenated BZh[1-9] streams
 * with exact EOS/per-block CRC re-wrapping, decodes blocks in parallel across
 * all available CPU cores via pthread + dlopen("libbz2.so.1.0"), and writes
 * output in strict sequential order with bounded memory and live PROGRESS JSON.
 *
 * Build:
 *   gcc -O3 -pthread fast_bz2.c -ldl -o fast_bz2_native
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define MAX_DECOMPRESSED_BYTES (1024ULL * 1024ULL * 1024ULL) /* 1 GB guard */
#define PARALLEL_THRESHOLD_BYTES (1024ULL * 1024ULL)         /* 1 MB */
#define BLOCK_MAGIC 0x314159265359ULL
#define EOS_MAGIC   0x177245385090ULL
#define MASK_48     0xFFFFFFFFFFFFULL
#define BZ_OK       0
#define BZ_STREAM_END 4
#define MAX_WORKERS 16
#define WRITE_BUF_BYTES (4 * 1024 * 1024)

typedef int (*fn_bz_buff_decomp)(
    char *dest, unsigned int *destLen,
    char *source, unsigned int sourceLen,
    int small, int verbosity
);
typedef void *(*fn_bz_read_open)(int *bzerror, FILE *f, int verbosity, int small, void *unused, int nUnused);
typedef int (*fn_bz_read)(int *bzerror, void *b, void *buf, int len);
typedef void (*fn_bz_read_close)(int *bzerror, void *b);

typedef struct {
    size_t byte_off;
    uint8_t bit_off;
    uint8_t level;      /* ASCII '1'..'9' */
    uint8_t is_concat;  /* 1 if preceded by a concatenated BZh[1-9] stream header */
} BlockStart;

typedef struct {
    BlockStart *items;
    size_t count;
    size_t cap;
} BlockVec;

static void vec_push(BlockVec *v, BlockStart b) {
    if (v->count == v->cap) {
        size_t ncap = v->cap ? v->cap * 2 : 128;
        BlockStart *n = (BlockStart *)realloc(v->items, ncap * sizeof(BlockStart));
        if (!n) {
            fprintf(stderr, "Out of memory allocating block table\n");
            exit(1);
        }
        v->items = n;
        v->cap = ncap;
    }
    v->items[v->count++] = b;
}

static double now_mono(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec + (double)ts.tv_nsec * 1e-9;
}

static void emit_progress(int pct, const char *detail) {
    if (pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    fprintf(stdout, "PROGRESS:{\"stage\":\"decompressing\",\"stagePct\":%d,\"detail\":\"%s\"}\n", pct, detail);
    fflush(stdout);
}

static inline uint64_t load_be64_safe(const uint8_t *data, size_t total, size_t pos) {
    uint64_t v = 0;
    size_t rem = (pos < total) ? (total - pos) : 0;
    if (rem >= 8) {
        memcpy(&v, data + pos, 8);
        return __builtin_bswap64(v);
    }
    for (size_t i = 0; i < rem; i++) {
        v = (v << 8) | data[pos + i];
    }
    v <<= (8 - rem) * 8;
    return v;
}

static void scan_blocks(const uint8_t *data, size_t total, uint8_t default_level, BlockVec *out) {
    /* For each shift s in 0..7, byte 1 of the 7-byte window has a unique value:
     * shifted_56 = BLOCK_MAGIC << (8 - s), byte 1 = (shifted_56 >> 40) & 0xFF. */
    uint8_t shift_mask_for_b1[256];
    memset(shift_mask_for_b1, 0, sizeof(shift_mask_for_b1));
    uint8_t b0_for_shift[8], b2_for_shift[8];
    for (int s = 0; s < 8; s++) {
        uint64_t sh = BLOCK_MAGIC << (8 - s);
        uint8_t b1 = (uint8_t)((sh >> 40) & 0xFFU);
        shift_mask_for_b1[b1] |= (uint8_t)(1U << s);
        b0_for_shift[s] = (uint8_t)((sh >> 48) & 0xFFU);
        b2_for_shift[s] = (uint8_t)((sh >> 32) & 0xFFU);
    }

    if (total < 11) return;

    /* Scan starting at byte 4 (where the first block magic resides). */
    size_t limit = total - 6;
    for (size_t i = 5; i <= limit; i++) {
        uint8_t mask = shift_mask_for_b1[data[i]];
        if (!mask) continue;
        size_t start = i - 1;
        uint64_t w = load_be64_safe(data, total, start);
        uint8_t cur_b0 = (uint8_t)(w >> 56);
        uint8_t cur_b2 = (uint8_t)((w >> 40) & 0xFFU);

        while (mask) {
            int s = __builtin_ctz(mask);
            mask &= (uint8_t)(mask - 1);
            /* Quick reject using byte 2 and top bits of byte 0 before full 48-bit check */
            if (cur_b2 != b2_for_shift[s]) continue;
            uint8_t top_mask = (uint8_t)(0xFFU >> s);
            if ((cur_b0 & top_mask) != (b0_for_shift[s] & top_mask)) continue;

            uint64_t val48 = (w >> (16 - s)) & MASK_48;
            if (val48 != BLOCK_MAGIC) continue;

            uint8_t lvl = default_level;
            uint8_t is_concat = 0;
            if (s == 0 && start >= 4) {
                const uint8_t *prev = data + start - 4;
                if (prev[0] == 'B' && prev[1] == 'Z' && prev[2] == 'h' && prev[3] >= '1' && prev[3] <= '9') {
                    lvl = prev[3];
                    if (start > 4) is_concat = 1;
                }
            }

            if (out->count == 0 || (start - out->items[out->count - 1].byte_off) >= 12) {
                BlockStart bs;
                bs.byte_off = start;
                bs.bit_off = (uint8_t)s;
                bs.level = lvl;
                bs.is_concat = is_concat;
                vec_push(out, bs);
            }
        }
    }
}

/* Locate the exact bit offset (relative to data + start) of EOS_MAGIC inside [start .. end_limit). */
static int find_eos_bit_pos(const uint8_t *data, size_t start, size_t start_bit, size_t end_limit, size_t *out_abs_bit) {
    if (end_limit < start + 11) return 0;
    size_t tail_start = (end_limit > 14 && (end_limit - 14) > start) ? (end_limit - 14) : start;
    size_t tail_len = end_limit - tail_start;
    if (tail_len < 11) return 0;
    size_t tail_bits = tail_len * 8;
    const uint8_t *tail = data + tail_start;

    for (int pad = 0; pad < 8; pad++) {
        size_t eos_from_end = 80 + (size_t)pad;
        if (eos_from_end > tail_bits) continue;
        size_t eos_bit_in_tail = tail_bits - eos_from_end;
        /* Read 48 bits starting at eos_bit_in_tail */
        size_t byte_idx = eos_bit_in_tail / 8;
        int bit_idx = (int)(eos_bit_in_tail % 8);
        uint64_t w = 0;
        for (size_t k = 0; k < 7; k++) {
            w = (w << 8) | ((byte_idx + k < tail_len) ? tail[byte_idx + k] : 0);
        }
        uint64_t cand = (w >> (8 - bit_idx)) & MASK_48;
        if (cand == EOS_MAGIC) {
            size_t abs_bit = (tail_start - start) * 8 + eos_bit_in_tail;
            if (abs_bit >= start_bit) {
                *out_abs_bit = abs_bit;
                return 1;
            }
        }
    }
    return 0;
}

/* Pack bits [start:bit_off .. start:bit_off+payload_bits) + EOS + block_crc into a valid standalone .bz2 stream. */
static size_t build_standalone_block(
    const uint8_t *data, size_t total,
    size_t start_byte, uint8_t bit_off, uint8_t level,
    size_t payload_bits,
    uint8_t *dst, size_t dst_cap
) {
    if (payload_bits < 80) return 0;
    size_t full_bits = payload_bits + 80;
    size_t payload_bytes_out = (full_bits + 7) / 8;
    size_t needed = 4 + payload_bytes_out + 1; /* +1 scratch byte */
    if (needed > dst_cap) return 0;

    /* Extract 32-bit block CRC right after the 48-bit magic */
    const uint8_t *p0 = data + start_byte;
    size_t crc_start_bit = (size_t)bit_off + 48;
    size_t cb = crc_start_bit / 8;
    int cs = (int)(crc_start_bit % 8);
    uint64_t cw = 0;
    for (int k = 0; k < 5; k++) {
        size_t pos = start_byte + cb + (size_t)k;
        cw = (cw << 8) | (pos < total ? data[pos] : 0);
    }
    uint32_t block_crc = (uint32_t)((cw >> (8 - cs)) & 0xFFFFFFFFULL);

    dst[0] = 'B';
    dst[1] = 'Z';
    dst[2] = 'h';
    dst[3] = level;

    size_t n_full = payload_bits / 8;
    int rem_bits = (int)(payload_bits % 8);
    uint8_t *out = dst + 4;

    if (bit_off == 0) {
        memcpy(out, p0, n_full + (rem_bits ? 1 : 0));
    } else {
        int rshift = 8 - bit_off;
        size_t copy_bytes = n_full + (rem_bits ? 1 : 0);
        for (size_t i = 0; i < copy_bytes; i++) {
            uint8_t lo = p0[i];
            uint8_t hi = (start_byte + i + 1 < total) ? p0[i + 1] : 0;
            out[i] = (uint8_t)((lo << bit_off) | (hi >> rshift));
        }
    }

    /* Append 80-bit EOS_MAGIC + block_crc starting at exact bit offset payload_bits */
    uint8_t trailer[10] = {
        0x17, 0x72, 0x45, 0x38, 0x50, 0x90,
        (uint8_t)(block_crc >> 24),
        (uint8_t)(block_crc >> 16),
        (uint8_t)(block_crc >> 8),
        (uint8_t)(block_crc)
    };

    if (rem_bits == 0) {
        memcpy(out + n_full, trailer, 10);
    } else {
        uint8_t top_mask = (uint8_t)(0xFFU << (8 - rem_bits));
        uint8_t carry = (uint8_t)(out[n_full] & top_mask);
        for (int k = 0; k < 10; k++) {
            out[n_full + k] = (uint8_t)(carry | (trailer[k] >> rem_bits));
            carry = (uint8_t)(trailer[k] << (8 - rem_bits));
        }
        out[n_full + 10] = carry;
    }

    return 4 + payload_bytes_out;
}

typedef struct {
    const uint8_t *data;
    size_t total;
    const BlockStart *blocks;
    size_t n_blocks;
    int workers;
    fn_bz_buff_decomp bz_decomp;

    size_t next_idx;
    size_t write_idx;
    int abort_flag;

    /* Sliding ring of window_size slots */
    size_t window;
    uint8_t **slot_buf;
    unsigned int *slot_len;
    size_t slot_cap;
    uint8_t *slot_state; /* 0 = free, 1 = filling, 2 = ready, 3 = error */

    pthread_mutex_t mu;
    pthread_cond_t cv_work;
    pthread_cond_t cv_done;
} Shared;

static void *worker_main(void *arg) {
    Shared *sh = (Shared *)arg;
    size_t in_cap = 2 * 1024 * 1024;
    uint8_t *in_buf = (uint8_t *)malloc(in_cap);
    if (!in_buf) {
        pthread_mutex_lock(&sh->mu);
        sh->abort_flag = 1;
        pthread_cond_broadcast(&sh->cv_done);
        pthread_cond_broadcast(&sh->cv_work);
        pthread_mutex_unlock(&sh->mu);
        return NULL;
    }

    for (;;) {
        size_t idx = 0;
        pthread_mutex_lock(&sh->mu);
        while (!sh->abort_flag && sh->next_idx < sh->n_blocks && (sh->next_idx - sh->write_idx) >= sh->window) {
            pthread_cond_wait(&sh->cv_work, &sh->mu);
        }
        if (sh->abort_flag || sh->next_idx >= sh->n_blocks) {
            pthread_mutex_unlock(&sh->mu);
            break;
        }
        idx = sh->next_idx++;
        size_t slot = idx % sh->window;
        sh->slot_state[slot] = 1;
        pthread_mutex_unlock(&sh->mu);

        BlockStart cur = sh->blocks[idx];
        size_t end_byte = sh->total;
        uint8_t end_bit = 0;
        int is_last_of_stream = 0;

        if (idx + 1 < sh->n_blocks) {
            BlockStart nxt = sh->blocks[idx + 1];
            if (nxt.is_concat && nxt.byte_off >= 4) {
                end_byte = nxt.byte_off - 4;
                end_bit = 0;
                is_last_of_stream = 1;
            } else {
                end_byte = nxt.byte_off;
                end_bit = nxt.bit_off;
            }
        } else {
            end_byte = sh->total;
            end_bit = 0;
            is_last_of_stream = 1;
        }

        size_t payload_bits = 0;
        int ok = 1;
        if (is_last_of_stream) {
            size_t eos_abs_bit = 0;
            if (!find_eos_bit_pos(sh->data, cur.byte_off, cur.bit_off, end_byte, &eos_abs_bit)) {
                ok = 0;
            } else {
                payload_bits = eos_abs_bit - cur.bit_off;
            }
        } else {
            if (end_byte < cur.byte_off) {
                ok = 0;
            } else {
                long long diff = (long long)(end_byte - cur.byte_off) * 8LL + (long long)end_bit - (long long)cur.bit_off;
                if (diff < 80) ok = 0;
                else payload_bits = (size_t)diff;
            }
        }

        unsigned int out_len = (unsigned int)sh->slot_cap;
        if (ok) {
            size_t need_in = 4 + (payload_bits + 80 + 7) / 8 + 16;
            if (need_in > in_cap) {
                uint8_t *nb = (uint8_t *)realloc(in_buf, need_in);
                if (!nb) {
                    ok = 0;
                } else {
                    in_buf = nb;
                    in_cap = need_in;
                }
            }
        }
        if (ok) {
            size_t st_len = build_standalone_block(
                sh->data, sh->total,
                cur.byte_off, cur.bit_off, cur.level,
                payload_bits, in_buf, in_cap
            );
            if (st_len == 0) {
                ok = 0;
            } else {
                int rc = sh->bz_decomp((char *)sh->slot_buf[slot], &out_len, (char *)in_buf, (unsigned int)st_len, 0, 0);
                if (rc != BZ_OK) {
                    ok = 0;
                }
            }
        }

        pthread_mutex_lock(&sh->mu);
        if (ok) {
            sh->slot_len[slot] = out_len;
            sh->slot_state[slot] = 2;
        } else {
            sh->slot_len[slot] = 0;
            sh->slot_state[slot] = 3;
            sh->abort_flag = 1;
            pthread_cond_broadcast(&sh->cv_work);
        }
        pthread_cond_broadcast(&sh->cv_done);
        pthread_mutex_unlock(&sh->mu);
    }

    free(in_buf);
    return NULL;
}

static int decompress_sequential_libbz2(
    const char *src_path, const char *dst_path,
    uint64_t total_size,
    fn_bz_read_open bz_open, fn_bz_read bz_read, fn_bz_read_close bz_close
) {
    FILE *fi = fopen(src_path, "rb");
    if (!fi) return -1;
    FILE *fo = fopen(dst_path, "wb");
    if (!fo) { fclose(fi); return -1; }
    setvbuf(fi, NULL, _IOFBF, WRITE_BUF_BYTES);
    setvbuf(fo, NULL, _IOFBF, WRITE_BUF_BYTES);

    uint8_t *buf = (uint8_t *)malloc(WRITE_BUF_BYTES);
    if (!buf) { fclose(fi); fclose(fo); return -1; }

    uint64_t written = 0;
    int last_pct = -1;
    double last_ts = 0.0;
    int ok = 1;

    while (!feof(fi)) {
        int bzerr = 0;
        void *bz = bz_open(&bzerr, fi, 0, 0, NULL, 0);
        if (!bz || bzerr != BZ_OK) {
            if (bz) bz_close(&bzerr, bz);
            ok = (written > 0 && feof(fi));
            break;
        }
        for (;;) {
            int n = bz_read(&bzerr, bz, buf, WRITE_BUF_BYTES);
            if (n > 0) {
                written += (uint64_t)n;
                if (written > MAX_DECOMPRESSED_BYTES) {
                    fprintf(stderr, "حجم فایل دمو پس از استخراج از حد مجاز (۱ گیگابایت) بیشتر است.\n");
                    bz_close(&bzerr, bz);
                    free(buf); fclose(fi); fclose(fo);
                    return -2;
                }
                if (fwrite(buf, 1, (size_t)n, fo) != (size_t)n) {
                    ok = 0;
                    break;
                }
                double t = now_mono();
                long pos = ftell(fi);
                int pct = (pos > 0 && total_size > 0) ? (int)((uint64_t)pos * 100ULL / total_size) : 50;
                if (pct > 99) pct = 99;
                if (pct >= last_pct + 2 || (t - last_ts) >= 0.25) {
                    last_pct = pct;
                    last_ts = t;
                    char msg[160];
                    snprintf(msg, sizeof(msg), "در حال استخراج فایل .dem از .bz2 (%.1f MB آزاد شد)", (double)written / 1048576.0);
                    emit_progress(pct, msg);
                }
            }
            if (bzerr == BZ_STREAM_END) {
                break;
            }
            if (bzerr != BZ_OK) {
                ok = 0;
                break;
            }
        }
        bz_close(&bzerr, bz);
        if (!ok) break;
        int c = fgetc(fi);
        if (c == EOF) break;
        ungetc(c, fi);
    }

    free(buf);
    fclose(fi);
    if (fclose(fo) != 0) ok = 0;
    if (!ok || written == 0) return -1;
    char msg[160];
    snprintf(msg, sizeof(msg), "استخراج فایل .dem کامل شد (%.1f MB)", (double)written / 1048576.0);
    emit_progress(100, msg);
    return 0;
}

int main(int argc, char **argv) {
    if (argc < 3) {
        fprintf(stderr, "Usage: fast_bz2_native <input.bz2> <output.dem>\n");
        return 2;
    }
    const char *src_path = argv[1];
    const char *dst_path = argv[2];

    void *lib = dlopen("libbz2.so.1.0", RTLD_LAZY);
    if (!lib) lib = dlopen("libbz2.so.1", RTLD_LAZY);
    if (!lib) lib = dlopen("libbz2.so", RTLD_LAZY);
    if (!lib) {
        fprintf(stderr, "Failed to load libbz2: %s\n", dlerror());
        return 10;
    }

    fn_bz_buff_decomp bz_decomp = (fn_bz_buff_decomp)dlsym(lib, "BZ2_bzBuffToBuffDecompress");
    fn_bz_read_open bz_open = (fn_bz_read_open)dlsym(lib, "BZ2_bzReadOpen");
    fn_bz_read bz_read = (fn_bz_read)dlsym(lib, "BZ2_bzRead");
    fn_bz_read_close bz_close = (fn_bz_read_close)dlsym(lib, "BZ2_bzReadClose");
    if (!bz_decomp || !bz_open || !bz_read || !bz_close) {
        fprintf(stderr, "Missing symbols in libbz2\n");
        return 10;
    }

    int fd = open(src_path, O_RDONLY);
    if (fd < 0) {
        fprintf(stderr, "Cannot open input: %s\n", strerror(errno));
        return 1;
    }
    struct stat st;
    if (fstat(fd, &st) != 0 || st.st_size < 10) {
        close(fd);
        fprintf(stderr, "فایل انتخاب‌شده یک آرشیو معتبر bzip2 (.bz2) نیست.\n");
        return 1;
    }
    size_t total = (size_t)st.st_size;

    uint8_t magic[4];
    if (pread(fd, magic, 4, 0) != 4 || magic[0] != 'B' || magic[1] != 'Z' || magic[2] != 'h' || magic[3] < '1' || magic[3] > '9') {
        close(fd);
        fprintf(stderr, "فایل انتخاب‌شده یک آرشیو معتبر bzip2 (.bz2) نیست.\n");
        return 1;
    }

    emit_progress(0, "شروع استخراج فوق‌سریع موازی (C / libbz2) فایل دمو از .bz2...");

    long cpus = sysconf(_SC_NPROCESSORS_ONLN);
    int workers = (cpus > 0) ? (int)cpus : 1;
    if (workers > MAX_WORKERS) workers = MAX_WORKERS;

    if (total < PARALLEL_THRESHOLD_BYTES || workers < 2) {
        close(fd);
        int sr = decompress_sequential_libbz2(src_path, dst_path, total, bz_open, bz_read, bz_close);
        dlclose(lib);
        return (sr == 0) ? 0 : 1;
    }

    void *mapped = mmap(NULL, total, PROT_READ, MAP_PRIVATE, fd, 0);
    close(fd);
    if (mapped == MAP_FAILED) {
        int sr = decompress_sequential_libbz2(src_path, dst_path, total, bz_open, bz_read, bz_close);
        dlclose(lib);
        return (sr == 0) ? 0 : 1;
    }
    const uint8_t *data = (const uint8_t *)mapped;

    BlockVec blocks = {0};
    scan_blocks(data, total, magic[3], &blocks);

    int parallel_ok = 0;
    uint64_t written = 0;

    if (blocks.count >= 2 && blocks.items[0].byte_off == 4 && blocks.items[0].bit_off == 0) {
        FILE *fo = fopen(dst_path, "wb");
        if (fo) {
            setvbuf(fo, NULL, _IOFBF, WRITE_BUF_BYTES);
            size_t slot_cap = 960 * 1024; /* Max bzip2 block size is 900,000 bytes */
            size_t window = (size_t)workers * 2;
            if (window > blocks.count) window = blocks.count;

            Shared sh;
            memset(&sh, 0, sizeof(sh));
            sh.data = data;
            sh.total = total;
            sh.blocks = blocks.items;
            sh.n_blocks = blocks.count;
            sh.workers = workers;
            sh.bz_decomp = bz_decomp;
            sh.window = window;
            sh.slot_cap = slot_cap;
            sh.slot_buf = (uint8_t **)calloc(window, sizeof(uint8_t *));
            sh.slot_len = (unsigned int *)calloc(window, sizeof(unsigned int));
            sh.slot_state = (uint8_t *)calloc(window, 1);
            int alloc_ok = (sh.slot_buf && sh.slot_len && sh.slot_state);
            if (alloc_ok) {
                for (size_t w = 0; w < window; w++) {
                    sh.slot_buf[w] = (uint8_t *)malloc(slot_cap);
                    if (!sh.slot_buf[w]) { alloc_ok = 0; break; }
                }
            }

            if (alloc_ok) {
                pthread_mutex_init(&sh.mu, NULL);
                pthread_cond_init(&sh.cv_work, NULL);
                pthread_cond_init(&sh.cv_done, NULL);

                pthread_t *threads = (pthread_t *)calloc((size_t)workers, sizeof(pthread_t));
                int started = 0;
                for (int t = 0; t < workers; t++) {
                    if (pthread_create(&threads[t], NULL, worker_main, &sh) == 0) started++;
                }

                parallel_ok = 1;
                int last_pct = -1;
                double last_ts = 0.0;
                size_t total_blocks = blocks.count;

                while (sh.write_idx < total_blocks) {
                    size_t slot = sh.write_idx % window;
                    pthread_mutex_lock(&sh.mu);
                    while (sh.slot_state[slot] != 2 && sh.slot_state[slot] != 3 && !sh.abort_flag) {
                        pthread_cond_wait(&sh.cv_done, &sh.mu);
                    }
                    uint8_t st_val = sh.slot_state[slot];
                    unsigned int out_len = sh.slot_len[slot];
                    pthread_mutex_unlock(&sh.mu);

                    if (st_val != 2) {
                        parallel_ok = 0;
                        break;
                    }
                    if (out_len > 0) {
                        written += out_len;
                        if (written > MAX_DECOMPRESSED_BYTES) {
                            pthread_mutex_lock(&sh.mu);
                            sh.abort_flag = 1;
                            pthread_cond_broadcast(&sh.cv_work);
                            pthread_mutex_unlock(&sh.mu);
                            for (int t = 0; t < started; t++) pthread_join(threads[t], NULL);
                            free(threads);
                            pthread_mutex_destroy(&sh.mu);
                            pthread_cond_destroy(&sh.cv_work);
                            pthread_cond_destroy(&sh.cv_done);
                            for (size_t w = 0; w < window; w++) free(sh.slot_buf[w]);
                            free(sh.slot_buf); free(sh.slot_len); free(sh.slot_state);
                            fclose(fo); unlink(dst_path);
                            free(blocks.items); munmap(mapped, total); dlclose(lib);
                            fprintf(stderr, "حجم فایل دمو پس از استخراج از حد مجاز (۱ گیگابایت) بیشتر است.\n");
                            return 1;
                        }
                        if (fwrite(sh.slot_buf[slot], 1, out_len, fo) != out_len) {
                            parallel_ok = 0;
                            break;
                        }
                    }

                    pthread_mutex_lock(&sh.mu);
                    sh.slot_state[slot] = 0;
                    sh.write_idx++;
                    pthread_cond_broadcast(&sh.cv_work);
                    pthread_mutex_unlock(&sh.mu);

                    int pct = (int)(sh.write_idx * 100ULL / total_blocks);
                    if (pct > 99) pct = 99;
                    double t = now_mono();
                    if (pct >= last_pct + 2 || (t - last_ts) >= 0.2) {
                        last_pct = pct;
                        last_ts = t;
                        char msg[180];
                        snprintf(
                            msg, sizeof(msg),
                            "استخراج فوق‌سریع موازی (%d هسته C/libbz2): %.1f MB آزاد شد",
                            workers, (double)written / 1048576.0
                        );
                        emit_progress(pct, msg);
                    }
                }

                pthread_mutex_lock(&sh.mu);
                sh.abort_flag = 1;
                pthread_cond_broadcast(&sh.cv_work);
                pthread_mutex_unlock(&sh.mu);
                for (int t = 0; t < started; t++) pthread_join(threads[t], NULL);
                free(threads);
                pthread_mutex_destroy(&sh.mu);
                pthread_cond_destroy(&sh.cv_work);
                pthread_cond_destroy(&sh.cv_done);
            }

            if (sh.slot_buf) {
                for (size_t w = 0; w < window; w++) free(sh.slot_buf[w]);
                free(sh.slot_buf);
            }
            free(sh.slot_len);
            free(sh.slot_state);
            if (fclose(fo) != 0) parallel_ok = 0;
        }
    }

    free(blocks.items);
    munmap(mapped, total);

    if (parallel_ok && written > 0) {
        char msg[180];
        snprintf(msg, sizeof(msg), "استخراج موازی فایل .dem کامل شد (%.1f MB)", (double)written / 1048576.0);
        emit_progress(100, msg);
        dlclose(lib);
        return 0;
    }

    /* Safe fallback to single-stream libbz2 */
    unlink(dst_path);
    int sr = decompress_sequential_libbz2(src_path, dst_path, total, bz_open, bz_read, bz_close);
    dlclose(lib);
    return (sr == 0) ? 0 : 1;
}
