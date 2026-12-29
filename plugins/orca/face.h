// SPDX-License-Identifier: Apache-2.0
// Orca's mascots: read from the package once for each size, on their tile of color, and then only copied, row by row. They
// breathe by stretching from the bottom up, and blink with a picture of their eyes shut.
#pragma once
#include "scene.h"

typedef struct {
  char name[8];         // of the picture in the package; one that is not there is its color alone
  int side;             // pixels
  pk_color_t ground;
  uint16_t *open;       // side x side
  uint16_t *shut;       // the rows from shut_y on, with the eyes shut
  int shut_y, shut_h;
  void *work;           // while it is being read
  bool ready;
} face_t;

bool face_known(const char *name);
// Makes it be this one. False when there is no memory for it.
bool face_is(face_t *f, const char *name, int side, uint32_t ground);
bool face_read(face_t *f, int ms);  // goes on reading for about that long; true once it is ready
void face_drop(face_t *f);
// On `to`, at x, y, in a window with stepped corners. `tall` is how much it is stretched, 1 for as it is.
void face_paint(const face_t *f, const pic_t *to, int x, int y, float tall, bool blinks);
// A picture of any shape, whole and at once, over `ground`: the logo.
bool face_logo(pic_t *to, const char *name, int x, int y, int w, pk_color_t ground);
