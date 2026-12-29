// SPDX-License-Identifier: Apache-2.0
// assets/faces.pack, that tools/bake.py writes: "PFC1", how many, and for each its name (8 letters), its box in the picture of
// 230 x 230 (x, y, w, h), where its bits start and how many bytes they are. The bits are in bake.py's code().
#include "face.h"

#include <stdio.h>
#include <string.h>

typedef struct { char name[8]; uint16_t x, y, w, h; uint32_t at, len; } one_t;
typedef struct { uint32_t magic, count; one_t one[]; } pack_t;
#define MAGIC 0x31434650u
#define WIDEST 230

typedef struct {
  const one_t *one;
  const uint8_t *p, *end;
  uint32_t bits;
  int have, y;
  uint8_t rows[2][WIDEST + 1][4];  // the one above and this one, each with an empty point before it
} read_t;
typedef struct {
  read_t all, eyes;
  int y;                             // rows of the source already read
  int out;                           // rows of the picture already written
  uint32_t sum[2][WIDEST][4];        // of the row being made, with the eyes open and shut
  int left;                          // of the row being made, in 1/side of a source row
} work_t;

static const pack_t *pack(void) {
  size_t size;
  const pack_t *p = api->asset("faces.pack", &size);
  return p && p->magic == MAGIC ? p : NULL;
}
static const one_t *one_of(const char *name, bool shut) {
  const pack_t *p = pack();
  size_t n = strlen(name);
  if (!n || n > 6) return NULL;
  for (uint32_t i = 0; p && i < p->count; i++) {
    const char *is = p->one[i].name;
    if (!memcmp(is, name, n) && (shut ? is[n] == '-' && !is[n + 1] : !is[n])) return &p->one[i];
  }
  return NULL;
}
bool face_known(const char *name) { return one_of(name, false) != NULL; }

static void read_open(read_t *r, const one_t *one) {
  memset(r, 0, sizeof *r);
  r->one = one;
  if (one) r->p = (const uint8_t *)pack() + one->at, r->end = r->p + one->len;
}
static inline int bit(read_t *r) {
  if (!r->have) r->bits = r->p < r->end ? *r->p++ : 0, r->have = 8;
  return r->bits >> --r->have & 1;
}
static inline int guess(int w, int n, int nw) {
  int lo = w < n ? w : n, hi = w < n ? n : w;
  return nw >= hi ? lo : nw <= lo ? hi : w + n - nw;
}
static const uint8_t (*read_row(read_t *r))[4] {
  uint8_t (*up)[4] = r->rows[r->y & 1], (*here)[4] = r->rows[~r->y & 1];
  int w = r->one->w;
  for (int x = 1; x <= w; x++) {
    const uint8_t *a = here[x - 1], *b = up[x], *d = up[x - 1];
    if (!memcmp(a, b, 4) && !memcmp(b, d, 4) && !bit(r)) {
      memcpy(here[x], a, 4);
      continue;
    }
    for (int c = 0; c < 4; c++) {
      int s1 = a[c] - d[c], s2 = b[c] - d[c], span = (s1 < 0 ? -s1 : s1) + (s2 < 0 ? -s2 : s2);
      int k = span < 2 ? 0 : span < 6 ? 1 : span < 16 ? 2 : 3, v = 0;
      while (v < 255 && bit(r)) v++;  // 126 at most, but for a broken file
      for (int i = 0; i < k; i++) v = v << 1 | bit(r);
      here[x][c] = (uint8_t)(guess(a[c], b[c], d[c]) + (v & 1 ? -(v + 1) / 2 : v / 2));
    }
  }
  r->y++;
  return (const uint8_t (*)[4])(here + 1);
}

void face_drop(face_t *f) {
  api->free(f->open), api->free(f->shut), api->free(f->work);
  memset(f, 0, sizeof *f);
}

bool face_is(face_t *f, const char *name, int side, uint32_t ground) {
  pk_color_t color = color_of(ground);
  if (f->open && f->side == side && f->ground == color && !strcmp(f->name, name)) return true;
  face_drop(f);
  f->side = side, f->ground = color;
  snprintf(f->name, sizeof f->name, "%s", name);
  if (!(f->open = api->alloc((size_t)(side * side) * 2))) return false;
  const one_t *all = one_of(name, false), *eyes = one_of(name, true);
  if (!all || all->w > WIDEST || side > all->w || (eyes && eyes->x + eyes->w > all->w)) {
    for (int i = 0; i < side * side; i++) f->open[i] = color;
    return f->ready = true;
  }
  if (eyes) {
    f->shut_y = eyes->y * side / all->h, f->shut_h = (eyes->y + eyes->h) * side / all->h + 1 - f->shut_y;
    if (f->shut_y + f->shut_h > side) f->shut_h = side - f->shut_y;
    f->shut = api->alloc((size_t)(side * f->shut_h) * 2);  // without it, it does not blink
  }
  work_t *w = f->work = api->alloc(sizeof *w);
  if (!w) return face_drop(f), false;
  read_open(&w->all, all), read_open(&w->eyes, f->shut ? eyes : NULL);
  w->left = all->h;
  return true;
}

static uint32_t mix(uint32_t sum, uint32_t bare, uint32_t all, uint32_t ground, uint32_t most) {
  uint32_t v = (sum * 15 + bare * ground + 15 * all / 2) / (15 * all);
  return v > most ? most : v;
}
static uint16_t over(const uint32_t s[4], uint32_t all, pk_color_t g) {
  uint32_t bare = 15 * all - s[3];
  return (uint16_t)(mix(s[0], bare, all, g >> 11, 31) << 11 | mix(s[1], bare, all, g >> 5 & 63, 63) << 5 | mix(s[2], bare, all, g & 31, 31));
}
// A row of the source, `part` of it, into the row being made: each point of it takes its share of the ones it covers.
static void add_row(uint32_t (*sum)[4], const uint8_t (*row)[4], int from, int side, uint32_t part) {
  int x = 0, edge = from;
  for (int i = 0, room = side; i < from; i++, room = side) {
    while (room) {
      int take = room < edge ? room : edge;
      uint32_t k = (uint32_t)take * part;
      for (int c = 0; c < 4; c++) sum[x][c] += row[i][c] * k;
      room -= take, edge -= take;
      if (!edge) x++, edge = from;
    }
  }
}

bool face_read(face_t *f, int ms) {
  work_t *w = f->work;
  if (f->ready || !w) return f->ready;
  int64_t until = api->now_ms() + ms;
  int from = w->all.one->w, high = w->all.one->h, side = f->side;
  static uint8_t shut[WIDEST][4];
  do {
    const uint8_t (*row)[4] = read_row(&w->all);
    const one_t *e = w->eyes.one;
    memcpy(shut, row, (size_t)from * 4);
    if (e && w->y >= e->y && w->y < e->y + e->h) memcpy(shut + e->x, read_row(&w->eyes), (size_t)e->w * 4);
    w->y++;
    for (int room = side; room;) {
      int take = room < w->left ? room : w->left;
      add_row(w->sum[0], row, from, side, (uint32_t)take);
      bool closes = f->shut && w->out >= f->shut_y && w->out < f->shut_y + f->shut_h;
      if (closes) add_row(w->sum[1], (const uint8_t (*)[4])shut, from, side, (uint32_t)take);
      room -= take, w->left -= take;
      if (w->left) continue;
      uint32_t all = (uint32_t)(from * high);
      for (int x = 0; x < side; x++) f->open[w->out * side + x] = over(w->sum[0][x], all, f->ground);
      if (closes)
        for (int x = 0; x < side; x++) f->shut[(w->out - f->shut_y) * side + x] = over(w->sum[1][x], all, f->ground);
      memset(w->sum, 0, sizeof w->sum), w->left = high, w->out++;
    }
    if (w->y == high) return api->free(w), f->work = NULL, f->ready = true;
  } while (api->now_ms() < until);
  return false;
}

void face_paint(const face_t *f, const pic_t *to, int x, int y, float tall, bool blinks) {
  int side = f->side, n = dot(3);
  uint32_t step = (uint32_t)(65536 / (tall < .5f ? .5f : tall));
  if (!f->ready || !to->w) return;
  for (int j = 0; j < side; j++) {
    int in = j < side / 2 ? j : side - 1 - j;  // the corners are cut in two steps
    in = in < n ? 2 * n : in < 2 * n ? n : 0;
    int row = y + j - to->y, x0 = x + in, x1 = x + side - in;
    if (row < 0 || row >= to->h) continue;
    if (x0 < to->x) x0 = to->x;
    if (x1 > to->x + to->w) x1 = to->x + to->w;
    if (x1 <= x0) continue;
    uint16_t *out = to->px + row * to->w + (x0 - to->x);
    int from = side - 1 - (int)(((uint32_t)(side - 1 - j) * step + 32768) >> 16);
    if (from < 0) {
      for (int i = 0; i < x1 - x0; i++) out[i] = f->ground;
      continue;
    }
    const uint16_t *in_ = blinks && f->shut && from >= f->shut_y && from < f->shut_y + f->shut_h ? f->shut + (from - f->shut_y) * side : f->open + from * side;
    memcpy(out, in_ + (x0 - x), (size_t)(x1 - x0) * 2);
  }
}

bool face_logo(pic_t *to, const char *name, int x, int y, int w, pk_color_t ground) {
  const one_t *one = one_of(name, false);
  if (!one || w > one->w) return false;
  int h = one->h * w / one->w;
  read_t *r = api->alloc(sizeof *r);
  uint32_t(*sum)[4] = api->alloc(sizeof(uint32_t[WIDEST][4]));
  bool ok = r && sum && pic_room(to, w + 4, h + 4) && pic_at(to, x, y, w, h, ground);
  if (ok) {
    read_open(r, one);
    int out = 0, left = one->h;
    for (int j = 0; j < one->h; j++) {
      const uint8_t (*row)[4] = read_row(r);
      for (int room = h; room;) {
        int take = room < left ? room : left;
        add_row(sum, row, one->w, w, (uint32_t)take), room -= take, left -= take;
        if (left) continue;
        for (int i = 0; i < w && y + out - to->y < to->h && x + i - to->x < to->w; i++)
          to->px[(y + out - to->y) * to->w + x + i - to->x] = over(sum[i], (uint32_t)(one->w * one->h), ground);
        memset(sum, 0, sizeof(uint32_t[WIDEST][4])), left = one->h, out++;
      }
    }
  }
  api->free(r), api->free(sum);
  return ok;
}
