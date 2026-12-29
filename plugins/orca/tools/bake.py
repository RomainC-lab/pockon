#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Orca's mascots and its logo (plugins/orca/art, MIT) as the gadget reads them: assets/faces.pack, whose format is in face.c.
Each mascot without its background, and its eyes shut too, for it to blink. Run: python3 plugins/orca/tools/bake.py. It takes
rsvg-convert and ImageMagick, and a minute."""
import pathlib
import re
import struct
import subprocess

HERE = pathlib.Path(__file__).resolve().parent.parent
SIDE = 230  # of the biggest one, on the round board
DEPTH = (5, 6, 5, 4)  # bits of red, green, blue and how much of it covers what is behind


def pixels(svg, w, h):
    png = subprocess.run(["rsvg-convert", "-w", str(w), "-h", str(h)], input=svg.encode(), check=True, capture_output=True).stdout
    raw = subprocess.run(["magick", "png:-", "-depth", "8", "rgba:-"], input=png, check=True, capture_output=True).stdout
    out = []
    for i in range(0, len(raw), 4):
        a = raw[i + 3]
        cover = (a * 15 + 127) // 255
        out.append((0, 0, 0, 0) if not cover else tuple((raw[i + k] * a // 255 * ((1 << DEPTH[k]) - 1) + 127) // 255 for k in range(3)) + (cover,))
    return out


def guess(w, n, nw):
    lo, hi = min(w, n), max(w, n)
    return lo if nw >= hi else hi if nw <= lo else w + n - nw


def code(px, w, h):
    """Where the three neighbors are the same, a bit says that this one is too. Else each channel's difference from its guess in a
    Rice code, as long as the neighbors differ."""
    bits = []
    zero = (0, 0, 0, 0)
    for y in range(h):
        for x in range(w):
            i = y * w + x
            p = px[i]
            west = px[i - 1] if x else zero
            north = px[i - w] if y else zero
            corner = px[i - w - 1] if x and y else zero
            if west == north == corner:
                bits.append("0" if p == west else "1")
                if p == west:
                    continue
            for c in range(4):
                a, b, d = west[c], north[c], corner[c]
                span = abs(a - d) + abs(b - d)
                k = 0 if span < 2 else 1 if span < 6 else 2 if span < 16 else 3
                e = p[c] - guess(a, b, d)
                v = 2 * e if e >= 0 else -2 * e - 1
                bits.append("1" * (v >> k) + "0" + (format(v & (1 << k) - 1, f"0{k}b") if k else ""))
    s = "".join(bits)
    s += "0" * (-len(s) % 8)
    return int(s, 2).to_bytes(len(s) // 8, "big")


def main():
    faces = []
    for f in sorted((HERE / "art/bots").glob("*.svg")):
        svg = re.sub(r'<g id="bg">.*?</g>', "", f.read_text(), count=1)
        svg = re.sub(r'<g id="rim".*?</g>', "", svg, count=1)  # Orca shows it on dark colors only
        shut = re.sub(r"scale\(1\.12\) (translate\(-[\d.]+ -[\d.]+\)\"><path d=\"[^\"]*\" fill=\"[^\"]*\"/>)<path d=\"[^\"]*\" fill=\"#ffffff\"/>", r"scale(1.2 .2) \1", svg)
        assert shut != svg, f
        a, b = pixels(svg, SIDE, SIDE), pixels(shut, SIDE, SIDE)
        differ = [i for i in range(SIDE * SIDE) if a[i] != b[i]]
        xs, ys = [i % SIDE for i in differ], [i // SIDE for i in differ]
        x, y, w, h = min(xs), min(ys), max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
        eyes = [b[(y + j) * SIDE + x + i] for j in range(h) for i in range(w)]
        faces.append((f.stem, (0, 0, SIDE, SIDE), code(a, SIDE, SIDE)))
        faces.append((f.stem + "-", (x, y, w, h), code(eyes, w, h)))
    w, h = 150, 95
    faces.append(("logo", (0, 0, w, h), code(pixels((HERE / "art/logo.svg").read_text(), w, h), w, h)))
    at = 8 + 24 * len(faces)
    head, body = struct.pack("<II", 0x31434650, len(faces)), b""
    for name, box, data in faces:
        head += struct.pack("<8s4HII", name.encode(), *box, at + len(body), len(data))
        body += data
    (HERE / "assets").mkdir(exist_ok=True)
    (HERE / "assets/faces.pack").write_bytes(head + body)
    print(len(faces), "pictures,", len(head + body), "bytes")


if __name__ == "__main__":
    main()
