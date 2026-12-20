#ifndef BELKA_CMIO_SINK_H
#define BELKA_CMIO_SINK_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
int belka_cmio_open(int fps, char *error, size_t capacity);
// 1 = queued, 0 = bounded backpressure drop, -1 = error. Enqueue does not prove a consumer displayed it.
int belka_cmio_send(const uint8_t *bgra, size_t length, int width, int height, char *error, size_t capacity);
const char *belka_cmio_stats_json(void);
void belka_cmio_close(void);
#ifdef __cplusplus
}
#endif
#endif
