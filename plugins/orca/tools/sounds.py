#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""The plugin's sounds, made here: whistles that glide as an orca's, in deep water. None is Orca's own. Run: python3
plugins/orca/tools/sounds.py. Output in assets/, 24 kHz, mono, 16 bits."""
import math
import pathlib
import struct
import wave

OUT = pathlib.Path(__file__).resolve().parent.parent / "assets"
RATE = 24000


def whistle(out, at, long, f0, f1, loud=.5, bend=1.0, shake=0.0):
    """From f0 to f1 Hz, with a softer one an octave over it."""
    phase, n = 0.0, int(long * RATE)
    for i in range(n):
        u = i / n
        f = f0 * (f1 / f0) ** (u ** bend) * (1 + shake * math.sin(2 * math.pi * 7 * i / RATE))
        phase += 2 * math.pi * f / RATE
        shape = min(1, i / (.018 * RATE)) * (1 - u) ** 1.6
        k = int(at * RATE) + i
        if k < len(out):
            out[k] += loud * shape * (math.sin(phase) + .22 * math.sin(2 * phase) + .08 * math.sin(3 * phase))


def make(name, long, parts, echo=.28):
    dry = [0.0] * int(long * RATE)
    for p in parts:
        whistle(dry, **p)
    wet = dry[:]
    for delay, back in ((.061, echo), (.113, echo * .6), (.187, echo * .35)):  # the water around it
        d = int(delay * RATE)
        for i in range(d, len(dry)):
            wet[i] += dry[i - d] * back
    top = max(map(abs, wet))
    fade = int(.03 * RATE)
    data = b"".join(struct.pack("<h", int(v / top * .62 * 32767 * min(1, (len(wet) - i) / fade))) for i, v in enumerate(wet))
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(RATE), w.writeframes(data)


make("call", .85, [dict(at=0, long=.34, f0=620, f1=980, shake=.012), dict(at=.27, long=.5, f0=880, f1=1320, loud=.6, shake=.016)])
make("done", .8, [dict(at=0, long=.26, f0=660, f1=784), dict(at=.15, long=.6, f0=988, f1=1175, loud=.55, bend=.5)])
make("error", .6, [dict(at=0, long=.28, f0=520, f1=390), dict(at=.2, long=.38, f0=392, f1=262, loud=.6)])
make("record", .16, [dict(at=0, long=.14, f0=700, f1=1050)], .12)
make("send", .24, [dict(at=0, long=.2, f0=780, f1=1560, bend=1.6)], .16)
make("stop", .22, [dict(at=0, long=.18, f0=880, f1=520)], .14)
make("discard", .2, [dict(at=0, long=.16, f0=560, f1=360, loud=.4)], .12)
