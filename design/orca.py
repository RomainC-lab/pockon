#!/usr/bin/env python3
"""The Orca plugin's screens, on both boards. Run: python3 design/orca.py. Output in design/out/orca/, and the two boards in
design/preview/. They wait for the owner's yes. The look is Orca's own: black and white, and its bots' mascots on their sky
(plugins/orca/assets, from github.com/stablyai/orca, MIT)."""
import base64
import functools
import math
import pathlib
import shutil
import subprocess

import icons
from build import C, OUT, status_bar
from chat import render
from draw import Svg
from layout import REFERENCE, board

ROUND = board("waveshare/esp32-s3-touch-amoled-1.75c")
ART = pathlib.Path(__file__).resolve().parent.parent / "plugins" / "orca" / "assets"
SKY, WHITE, WAIT, DONE, BAD = "#B3DBF3", "#F0F0F0", "#F5B544", "#4ADE80", "#FF6568"
G, D, P, R = C["graphite"], C["lead"], C["paper"], C["raised"]
S, DIM = C["silver"], C["dim"]


@functools.cache
def art(name, w):
    png = subprocess.run(["rsvg-convert", "-w", str(w), str(ART / name)], check=True, capture_output=True).stdout
    return base64.b64encode(png).decode()


class Screen(Svg):
    def __init__(self, L):
        super().__init__(L.w, L.h, layout=L)
        self.cx = L.w // 2

    def at(self, square, round_):
        return round_ if self.L.round else square

    def line(self, text, x, y, size, color=P, weight=500, anchor="middle"):
        self.text(text, x, y, self.L.font(size), color, weight, anchor)

    def middle(self, text, square, round_, size, color=P, weight=500):
        self.line(text, self.cx, self.at(square, round_), size, color, weight)

    def status(self):
        if not self.L.round:
            return status_bar(self, bt=None)
        d = self.L.dot(2)
        self.ptext("09:41", self.cx - 74, 40, d)
        self.pixels(icons.SYSTEM["wifi"], self.cx + 12, 38, d)
        self.pixels(icons.SYSTEM["battery-full"], self.cx + 46, 38, d)

    def image(self, name, x, y, w, h):
        self.raw(f'<image x="{x}" y="{y}" width="{w}" height="{h}" href="data:image/png;base64,{art(name, w * 2)}"/>')

    def bot(self, who, x, y, side, live=SKY):
        """A mascot in its window of sky, with stepped corners like all of Pockon."""
        i = f"c{len(self.svg())}"
        n = self.L.dot(3)
        a, b, c, d = x, y, x + side, y + side
        pts = [(a + 2*n, b), (c - 2*n, b), (c - 2*n, b + n), (c - n, b + n), (c - n, b + 2*n), (c, b + 2*n), (c, d - 2*n), (c - n, d - 2*n), (c - n, d - n), (c - 2*n, d - n),
               (c - 2*n, d), (a + 2*n, d), (a + 2*n, d - n), (a + n, d - n), (a + n, d - 2*n), (a, d - 2*n), (a, b + 2*n), (a + n, b + 2*n), (a + n, b + n), (a + 2*n, b + n)]
        self.raw(f'<clipPath id="{i}"><polygon points="{" ".join(f"{px},{py}" for px, py in pts)}"/></clipPath><g clip-path="url(#{i})"><rect x="{x}" y="{y}" width="{side}" height="{side}" fill="{live}"/>'
                 f'<image x="{x}" y="{y}" width="{side}" height="{side}" href="data:image/png;base64,{art(f"bots/{who}.svg", side * 2)}"/></g>')

    def dot(self, x, y, color, n=3):
        d = self.L.dot(3)
        self.rect(x, y, n * d, n * d, color)

    def area(self, y, h):
        return self.L.span(y, y + h, 4) if self.L.round else (self.L.m, self.L.w - 2 * self.L.m)

    def button(self, x, y, w, label, main=False):
        L = self.L
        self.notched(x, y, w, L.touch, WHITE if main else G, 6)
        self.line(label, x + w // 2, y + L.touch // 2 + L.px(7), 18, D if main else P, 650)

    def buttons(self, left, right=None, main=True):
        y = self.at(167, 318)
        x, w = self.area(y, self.L.touch)
        if not right:
            return self.button(x, y, w, left, main)
        bw = (w - self.L.gap) // 2
        self.button(x, y, bw, left)
        self.button(x + w - bw, y, bw, right, main)

    def tabs(self, first):
        """The two halves of the plugin; a swipe or a tap changes them."""
        L, y, h = self.L, self.at(30, 74), self.L.px(30)
        w = self.at(216, 250)
        x = self.cx - w // 2
        self.notched(x, y, w, h, G, 3)
        self.notched(x if first else self.cx, y, w // 2, h, WHITE, 3)
        for i, t in enumerate(("Agentes", "Bots")):
            on = first == (i == 0)
            self.line(t, x + w // 4 + i * w // 2, y + h // 2 + L.px(5), 15, D if on else S, 650)

    def who(self, state, title, note):
        """Which work asks: its name as in Orca, and who works in it."""
        L, y = self.L, self.at(24, 74)
        x = self.at(L.m, 122)
        self.dot(x, y - L.px(9), state)
        self.line(title, x + L.px(18), y, 16, P, 700, "start")
        self.line(note, x + L.px(18), y + L.px(18), 14, S, 500, "start")


def row(s, y, state, title, note, h):
    L = s.L
    x, w = s.area(y, h)
    s.notched(x, y, w, h, G, 6)
    s.dot(x + L.px(12), y + h // 2 - L.px(4), state)
    s.line(title, x + L.px(32), y + h // 2 - L.px(4), 16, P, 650, "start")
    s.line(note, x + L.px(32), y + h // 2 + L.px(15), 14, WAIT if state == WAIT else S, 500, "start")


def agents(L):
    s = Screen(L)
    s.status()
    s.tabs(True)
    h, y = L.touch, s.at(68, 122)
    for i, r in enumerate(((WAIT, "login-google", "Espera você"), (SKY, "corrigir-testes", "Trabalhando, 4 min"), (DONE, "tela-de-preços", "Pronto"))):
        row(s, y + i * (h + L.px(6)), *r, h)
    return s


def work(L):
    s = Screen(L)
    s.who(SKY, "corrigir-testes", "Claude, 4 min")
    y, h = s.at(54, 124), s.at(102, 176)
    x, w = s.area(y, h)
    s.notched(x, y, w, h, G, 6)
    for i, t in enumerate(("Achei a causa: o teste", "usa a data de hoje.", "Vou fixar a data e", "rodar todos de novo.")):
        s.line(t, x + L.px(14), y + L.px(25) + i * L.px(21), 16, P, 500, "start")
    s.buttons("Parar", "Falar")
    return s


def approve(L):
    s = Screen(L)
    s.who(WAIT, "login-google", "Claude quer rodar:")
    y, h = s.at(54, 124), s.at(80, 134)
    x, w = s.area(y, h)
    s.notched(x, y, w, h, G, 6)
    for i, t in enumerate(("npm install", "google-auth-library")):
        s.line(t, x + L.px(14), y + L.px(33) + i * L.px(24), 18, P, 650, "start")
    s.middle("Toque para ver tudo", 153, 290, 14, DIM)
    s.buttons("Negar", "Permitir")
    return s


def question(L):
    s = Screen(L)
    s.who(WAIT, "tela-de-preços", "Codex pergunta:")
    s.middle("Qual moeda primeiro?", 72, 146, 18, P, 700)
    h, y = L.touch, s.at(88, 168)
    for i, t in enumerate(("Real", "Dólar")):
        x, w = s.area(y + i * (h + L.px(6)), h)
        s.notched(x, y + i * (h + L.px(6)), w, h, G, 6)
        s.line(t, x + L.px(16), y + i * (h + L.px(6)) + h // 2 + L.px(6), 18, P, 650, "start")
    s.middle("Ou segure e fale", s.at(231, 0), 384, 14, DIM)
    return s


def many(L):
    s = Screen(L)
    s.status()
    s.middle("3 esperam você", 56, 100, 21, P, 700)
    h, y = L.touch, s.at(72, 122)
    for i, r in enumerate((("login-google", "Rodar um comando"), ("tela-de-preços", "Uma pergunta"))):
        row(s, y + i * (h + L.px(6)), WAIT, *r, h)
    s.middle("Mais 1", 222, 354, 15, S)
    return s


def done(L):
    s = Screen(L)
    s.who(DONE, "corrigir-testes", "Claude terminou, 12 min")
    y, h = s.at(54, 124), s.at(102, 176)
    x, w = s.area(y, h)
    s.notched(x, y, w, h, G, 6)
    for i, t in enumerate(("Os 48 testes passam.", "Mudei 2 arquivos. Falta", "você revisar no Orca.")):
        s.line(t, x + L.px(14), y + L.px(29) + i * L.px(23), 16, P, 500, "start")
    s.buttons("Fechar", "Falar")
    return s


def bot_home(L, who="A1", name="Orquinha", note="Segure e fale", n=0):
    s = Screen(L)
    s.status()
    s.tabs(False)
    side = s.at(104, 184)
    s.bot(who, s.cx - side // 2, s.at(68, 126), side)
    s.middle(name, 194, 344, 20, P, 700)
    s.middle(note, 213, 370, 15, WAIT if "Espera" in note else S)
    d = L.dot(3) * 2
    for i in range(4):
        s.rect(s.cx + (2 * i - 4) * d + d // 2, s.at(225, 396), d, d, SKY if i == n else R)
    return s


def bot_talk(L, state):
    """The mascot takes the whole width while it listens, thinks and speaks."""
    s = Screen(L)
    s.status()
    side = s.at(132, 230)
    s.bot("A1", s.cx - side // 2, s.at(30, 72), side)
    d = L.dot(3) * 2
    y = s.at(184, 336)
    if state == "listen":
        for i in range(13):
            tall = max(d, round(abs(math.sin(i * 1.9 + .8)) * math.cos((i - 6) / 13 * 2.4) * L.px(30) / d) * d)
            s.rect(s.cx + round((i - 6.5) * d * 1.75), y - tall // 2, d, tall, SKY)
        s.middle("Ouvindo", 219, 386, 16, P, 650)
    elif state == "think":
        for i in range(3):
            s.rect(s.cx + (i - 1) * 3 * d - d, y - d - (L.px(5) if i == 1 else 0), 2 * d, 2 * d, SKY if i == 1 else R)
        s.middle("Pensando", 219, 386, 16, P, 650)
    else:
        s.middle("O site está no ar.", 188, 334, 17, P, 600)
        s.middle("Nenhum erro hoje.", 211, 360, 17, P, 600)
    return s


def bot_ask(L):
    s = Screen(L)
    side = s.at(48, 74)
    x, y = s.at(L.m, 124), s.at(10, 44)
    s.bot("H1", x, y, side)
    s.line("Boto", x + side + L.px(10), y + side // 2 - L.px(2), 16, P, 700, "start")
    s.line("quer enviar:", x + side + L.px(10), y + side // 2 + L.px(16), 14, S, 500, "start")
    y, h = s.at(66, 130), s.at(88, 172)
    x, w = s.area(y, h)
    s.notched(x, y, w, h, G, 6)
    for i, t in enumerate(("Resumo da semana para", "o canal #produto, no", "Slack")):
        s.line(t, x + L.px(14), y + L.px(27) + i * L.px(22), 16, P, 500, "start")
    s.buttons("Negar", "Permitir")
    return s


def new(L):
    s = Screen(L)
    s.status()
    s.middle("Nova tarefa", 56, 100, 21, P, 700)
    h, y = L.touch, s.at(72, 122)
    for i, (t, note) in enumerate((("loja-web", "Claude"), ("app-mobile", "Codex"))):
        row(s, y + i * (h + L.px(6)), WHITE, t, note, h)
    s.middle("Toque em um e fale", 226, 358, 15, S)
    return s


def away(L):
    s = Screen(L)
    s.status()
    w = s.at(92, 150)
    s.image("logo.svg", s.cx - w // 2, s.at(42, 96), w, round(w * .636))
    s.middle("O Orca não responde", 134, 232, 18, P, 700)
    s.middle("Ligue o computador e", 158, 262, 15, S)
    s.middle("deixe o Orca aberto.", 176, 286, 15, S)
    y = s.at(188, 318)
    s.middle("Tento de novo sozinho", 214, 344, 14, DIM)
    return s


SCREENS = [("1-agents", agents), ("2-approve", approve), ("3-question", question), ("4-many", many), ("5-work", work), ("6-done", done),
           ("7-new", new), ("8-bots", bot_home), ("9-listen", lambda L: bot_talk(L, "listen")), ("10-think", lambda L: bot_talk(L, "think")),
           ("11-speak", lambda L: bot_talk(L, "speak")), ("12-other-bot", lambda L: bot_home(L, "I1", "Tina", "Espera você", 2)), ("13-bot-asks", bot_ask), ("14-away", away)]


def main():
    out = OUT / "orca"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    for shape, L, zoom in (("square", REFERENCE, 200), ("round", ROUND, 100)):
        tiles = []
        for name, draw in SCREENS:
            path = out / f"{shape}-{name}.png"
            render(L, draw(L).svg(), path)
            tiles.append(str(path))
        sheet = out / f"board-{shape}.png"
        subprocess.run(["magick", "montage", *tiles, "-tile", "4x", "-geometry", "+16+16", "-background", "#3A3D44", "-filter", "point", "-strip", str(sheet)], check=True)
        if zoom != 100:
            subprocess.run(["magick", str(sheet), "-filter", "point", "-resize", f"{zoom}%", str(sheet)], check=True)
        shutil.copy(sheet, OUT.parent / "preview" / f"orca-{shape}.png")


if __name__ == "__main__":
    main()
