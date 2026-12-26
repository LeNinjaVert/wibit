"""Fabrique les sons de la visite (public/sounds/*.mp3).

  python3 scripts/sounds/build.py DOSSIER_DES_SOURCES

Les prises viennent de Freesound, par le jeu FSD50K, uniquement des extraits en CC0 1.0 (domaine public) : numéros
et auteurs dans CREDITS.md, à côté. Les manquantes sont téléchargées dans le dossier indiqué. Trois sons sont
calculés ici, faute de prise convenable : glisse sur bâche mouillée, rebond sur la toile, sifflet.
"""
import os
import subprocess
import sys
import urllib.request

import numpy as np

SR = 44100
SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '../../public/sounds')
BASE = 'https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/clips'
EVAL = {280219, 280220, 415026}
rng = np.random.default_rng(7)


def load(i, ch=1, af='anull'):
    f = os.path.join(SRC, f'{i}.wav')
    if not os.path.exists(f):
        urllib.request.urlretrieve(f"{BASE}/{'eval' if i in EVAL else 'dev'}/{i}.wav", f)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-af', af, '-ac', str(ch), '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, '<f4').astype(float)
    return a.reshape(-1, ch).T if ch > 1 else a


def band(x, lo=0, hi=SR, slope=2):
    """Filtre doux dans le spectre (pentes en puissance, sans déphasage)."""
    n = x.shape[-1]
    f = np.fft.rfftfreq(n, 1 / SR)
    g = np.ones_like(f)
    if lo:
        g *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-3)) ** (2 * slope))
    if hi < SR / 2:
        g *= 1 / np.sqrt(1 + (f / hi) ** (2 * slope))
    return np.fft.irfft(np.fft.rfft(x) * g, n)


def cut(x, a, b, inn=0.004, out=0.25):
    y = x[..., int(a * SR): int(b * SR)].copy()
    n = y.shape[-1]
    i, o = max(1, int(inn * SR)), min(n, int(out * SR))
    y[..., :i] *= np.linspace(0, 1, i)
    y[..., n - o:] *= np.cos(np.linspace(0, np.pi / 2, o)) ** 2
    return y


def onset(x, a, b, pre=0.012):
    """Cale le début sur l'attaque : le son doit partir au moment où l'on touche l'eau."""
    s = np.abs(x[int(a * SR): int(b * SR)])
    w = int(0.004 * SR)
    e = np.convolve(s, np.ones(w) / w, 'same')
    return a + max(0, np.argmax(e > e.max() * 0.22) / SR - pre)


def level(x, rms):
    """Niveau sur les 300 ms les plus fortes, puis crêtes adoucies."""
    m = x if x.ndim == 1 else x.mean(0)
    w = min(len(m), int(0.3 * SR))
    p = np.convolve(m ** 2, np.ones(w) / w, 'valid').max()
    y = x * (10 ** (rms / 20) / np.sqrt(p + 1e-12))
    return np.where(np.abs(y) > 0.7, np.sign(y) * (0.7 + 0.28 * np.tanh((np.abs(y) - 0.7) / 0.28)), y)


def thump(n, f0, f1, tau):
    t = np.arange(n) / SR
    f = f1 + (f0 - f1) * np.exp(-t / 0.045)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / tau) * np.minimum(1, t / 0.004)


def loop(x, sec, fade):
    """Boucle sans couture : la fin se fond dans le début ; 0,5 s de rab de part et d'autre pour le décodage mp3."""
    n, k = int(sec * SR), int(fade * SR)
    y = x[..., : n + k].copy()
    r = np.linspace(0, np.pi / 2, k)
    y[..., :k] = y[..., :k] * np.sin(r) + y[..., n: n + k] * np.cos(r)
    y = y[..., :n]
    h = SR // 2
    return np.concatenate([y[..., -h:], y, y[..., :h]], -1)


def save(name, x, kb):
    ch = 1 if x.ndim == 1 else x.shape[0]
    d = (x if ch == 1 else x.T.reshape(-1)).astype('<f4').tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', '-', '-map_metadata', '-1', '-b:a', f'{kb}k', os.path.join(OUT, name + '.mp3')], input=d, check=True)


os.makedirs(OUT, exist_ok=True)

# ---- entrées dans l'eau : grands sauts (avec le coup sourd du corps), puis petites
big = [(280220, 0.1, 0.6, 2.7), (320330, 1.9, 2.4, 2.9), (320330, 6.2, 6.7, 2.9), (243519, 0.9, 1.3, 2.2), (280219, 0, 0.5, 2.3)]
for k, (i, a, b, d) in enumerate(big, 1):
    x = band(load(i), 85, 13000)
    s = onset(x, a, b)
    y = level(cut(x, s, s + d, out=1.1), -15)
    y[: int(0.4 * SR)] += thump(int(0.4 * SR), 120, 52, 0.09) * 0.3
    save(f'plouf{k}', level(y, -14), 80)
for k, (i, d) in enumerate([(398039, 1.0), (398032, 1.15), (398038, 0.62), (9508, 1.9)], 1):
    x = band(load(i), 110)
    s = onset(x, 0, min(1.0, len(x) / SR))
    save(f'eclat{k}', level(cut(x, s, s + d, out=0.4), -18), 80)

# ---- brasses, sortie de l'eau, pas mouillés, prise sur la bâche
for k, i in enumerate([316568, 316570, 316571, 316574, 316577, 316579], 1):
    x = band(load(i), 120, 9000)
    save(f'brasse{k}', level(cut(x, 0, len(x) / SR, 0.05, 0.35), -22), 64)
save('sortie', level(cut(band(load(119923), 200), 0.12, 2.0, 0.03, 0.8), -22), 64)
x = band(load(335760), 60, 7000)
for k, a in enumerate([0.06, 0.74, 1.36, 1.96, 2.68, 3.44], 1):
    s = onset(x, a, a + 0.3)
    save(f'pas{k}', level(cut(x, s, s + 0.26, 0.002, 0.12), -22), 64)
x = band(load(330247), 150, 7000)
save('prise', level(cut(x, 0.35, 1.38, 0.05, 0.3), -26), 64)

# ---- voix : rires et cris de joie, sans paroles
voix = [('rire1', 371342, 0.12, 1.95), ('rire2', 371342, 1.98, 3.12), ('joie1', 162395, 0.05, 1.8), ('joie2', 184416, 0.9, 4.6), ('joie3', 353185, 0.3, 3.6), ('joie4', 184416, 9.4, 13.2), ('joie5', 353185, 6.6, 8.6)]
for n, i, a, b in voix:
    save(n, level(cut(band(load(i), 180), a, b, 0.03, 0.45 if b - a > 1.5 else 0.2), -20), 72)

# ---- sons calculés
n = int(4.0 * SR)
# le filet d'eau du toboggan (ruisseau vif), et la bâche qui frotte dessous, lente et sourde
eau = band(load(320480), 350, 6500)[:n]
filet = band(load(43152), 300, 6000)[:n]
frotte = band(rng.standard_normal(n), 260, 900, 1)
vague = np.convolve(rng.standard_normal(n), np.hanning(int(0.2 * SR)), 'same')
glisse = eau / eau.std() + 0.6 * filet / filet.std() + 0.35 * frotte / frotte.std() * np.clip(1 + 0.4 * vague / vague.std(), 0.2, 1.9)
save('glisse', level(loop(glisse, 3.0, 0.8), -20), 80)
for k, f in enumerate([1.0, 1.12, 0.9], 1):
    n = int(0.55 * SR)
    tt = np.arange(n) / SR
    # toile gonflée : l'air se comprime (attaque ronde), la membrane rend un « bom » grave qui remonte un peu
    air = band(rng.standard_normal(n), 120, 620, 1) * np.exp(-tt / 0.075) * np.sin(np.pi / 2 * np.minimum(1, tt / 0.03)) ** 2
    ton = np.sin(2 * np.pi * np.cumsum(f * (92 + 26 * np.minimum(1, tt / 0.2))) / SR) * np.exp(-tt / 0.1) * np.sin(np.pi / 2 * np.minimum(1, tt / 0.022)) ** 2
    y = ton + air * 1.5
    save(f'rebond{k}', level(cut(y, 0, 0.5, 0.001, 0.2), -17), 72)
for k, bursts in enumerate([[(0, 0.42)], [(0, 0.16), (0.24, 0.5)]], 1):
    y = np.zeros(int(1.4 * SR))
    for a, d in bursts:
        n = int(d * SR)
        tt = np.arange(n) / SR
        env = np.minimum(1, tt / 0.018) * np.minimum(1, (d - tt) / 0.05)
        trill = np.sin(2 * np.pi * 38 * tt + 0.6 * np.sin(2 * np.pi * 5.3 * tt))
        ph = 2 * np.pi * np.cumsum(2870 + 95 * trill + 60 * np.minimum(1, tt / 0.05)) / SR
        tone = (np.sin(ph) + 0.22 * np.sin(2 * ph) + 0.06 * np.sin(3 * ph)) * (0.72 + 0.28 * trill)
        breath = band(rng.standard_normal(n), 2300, 5200) * 0.16
        o = int(a * SR)
        y[o: o + n] += (tone + breath) * env
    # plein air : court retour de la berge
    for dl, g in [(0.071, 0.14), (0.113, 0.1), (0.187, 0.07), (0.29, 0.04)]:
        q = int(dl * SR)
        y[q:] += band(y, 0, 2600)[:-q] * g
    save(f'sifflet{k}', level(cut(y, 0, 1.3, 0.001, 0.3), -24), 72)

# ---- ambiances en boucle
clean = 'highpass=f=130,afftdn=nr=18:nf=-58:tn=1'
a, b = load(360449, 2, clean), load(360450, 2, clean)
n = int(17.4 * SR)
lap = level(band(a[:, :n], 160, 9000), -20) + 0.8 * level(band(b[:, :n], 160, 9000), -20)
save('clapotis', level(loop(lap, 16, 1.2), -24), 96)
shore = load(236952, 2, 'highpass=f=180')
save('rive', level(loop(band(shore, 220, 6000), 13.6, 1.6), -26), 80)
k1, k2, k3 = (level(band(load(i, 2), 200, 9000), -24) for i in (190894, 61503, 415026))
n = int(20.4 * SR)
jeux = 0.8 * k1[:, :n] + 0.75 * np.roll(k2, -int(6 * SR), 1)[:, :n] + 1.1 * k3[:, :n]
save('enfants', level(loop(jeux, 18.6, 1.6), -24), 112)
o1, o2 = level(band(load(427085, 2), 1400, 11000), -30), level(band(load(392635, 2), 1200, 11000), -28)
n = int(21 * SR)
save('oiseaux', level(loop(0.7 * o1[:, :n] + o2[:, :n], 19, 1.8), -28), 80)

s = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.endswith('.mp3'))
print(len([f for f in os.listdir(OUT) if f.endswith('.mp3')]), 'sons,', s // 1024, 'Ko')
