"""
Cut, level and encode the CC0 recordings fetched by fetch_audio.py into the banks the game plays,
in public/audio/: each bank is one mono Ogg Vorbis file of equal-length slots (one variation per
slot) and manifest.json lists them. Loops are crossfaded at the seam. Needs numpy, scipy and the
ffmpeg from imageio-ffmpeg.

    python scripts/fetch_audio.py && python scripts/build_audio.py
"""
import os, sys, json, glob, subprocess
import numpy as np
import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '.cache', 'audio')
OUT = os.path.join(HERE, '..', 'public', 'audio')
SR = 44100


def load(path, stereo=False):
    ch = 2 if stereo else 1
    r = subprocess.run([FF, '-v', 'error', '-i', path, '-f', 'f32le', '-ac', str(ch), '-ar', str(SR), '-'], capture_output=True, check=True)
    a = np.frombuffer(r.stdout, dtype=np.float32).copy()
    return a.reshape(-1, 2) if stereo else a


def encode(a, name, q=4):
    a = np.clip(a, -1, 1).astype(np.float32)
    ch = 2 if a.ndim == 2 else 1
    dest = os.path.join(OUT, name + '.ogg')
    subprocess.run([FF, '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', '-', '-c:a', 'libvorbis', '-q:a', str(q), dest], input=a.tobytes(), check=True)
    return os.path.getsize(dest)


def env(a, win=256):
    m = np.abs(a if a.ndim == 1 else a.mean(1))
    k = np.ones(win) / win
    return np.convolve(m, k, mode='same')


def trim(a, thr=0.02, pre=0.004):
    e = env(a)
    on = np.nonzero(e > thr * e.max())[0]
    if not len(on):
        return a
    s = max(0, on[0] - int(pre * SR))
    end = min(len(a), on[-1] + int(0.02 * SR))
    return a[s:end]


def onsets(a, min_gap=0.25, thr=0.25):
    """step-like events: rises of the envelope above a fraction of the loudest"""
    e = env(a, 512)
    t = thr * e.max()
    out, last = [], -1e9
    for i in range(1, len(e)):
        if e[i] > t and e[i - 1] <= t and i - last > min_gap * SR:
            out.append(i); last = i
    return out


def fade(a, fin=0.002, fout=0.03):
    a = a.copy()
    n1, n2 = int(fin * SR), min(len(a) // 2, int(fout * SR))
    if n1: a[:n1] *= np.linspace(0, 1, n1)
    if n2: a[-n2:] *= np.linspace(1, 0, n2)
    return a


def rms(a):
    return float(np.sqrt(np.mean(a.astype(np.float64) ** 2)) + 1e-9)


def level(clips, target_rms=0.12, peak=0.89):
    """match loudness inside a bank, then keep every peak under -1 dBFS"""
    out = []
    for c in clips:
        g = target_rms / rms(c)
        c = c * g
        p = np.abs(c).max()
        if p > peak: c = c * (peak / p)
        out.append(c)
    return out


def pitched(a, f):
    """resample to shift pitch (and length) by factor f: cheap variation for small banks"""
    n = int(len(a) / f)
    return np.interp(np.arange(n) * f, np.arange(len(a)), a).astype(np.float32)


def bank(name, clips, slot, target_rms=0.12):
    clips = level([fade(trim(c)[: int(slot * SR)]) for c in clips], target_rms)
    n = int(slot * SR)
    buf = np.zeros(n * len(clips), dtype=np.float32)
    for i, c in enumerate(clips):
        buf[i * n: i * n + len(c)] = c
    size = encode(buf, name)
    return {'file': name + '.ogg', 'slot': slot, 'count': len(clips), 'bytes': size}


def loop(name, a, seconds, xf=1.5, start=0.0, gain_rms=0.1):
    s = int(start * SR)
    n, x = int(seconds * SR), int(xf * SR)
    a = a[s: s + n + x]
    if len(a) < n + x:
        n = len(a) - x
    body = a[:n].copy()
    w = np.linspace(0, 1, x)
    if a.ndim == 2: w = w[:, None]
    # the tail beyond the loop point fades into the head so the seam is continuous
    body[:x] = body[:x] * w + a[n:n + x] * (1 - w)
    body *= gain_rms / rms(body)
    p = np.abs(body).max()
    if p > 0.89: body *= 0.89 / p
    size = encode(body, name, q=3)
    return {'file': name + '.ogg', 'loop': True, 'seconds': round(len(body) / SR, 3), 'bytes': size}


def S(*p):
    return os.path.join(SRC, *p)


def slices(path, n=8, length=0.45, thr=0.25, gap=0.3):
    a = load(path)
    return [a[max(0, o - int(0.01 * SR)): o + int(length * SR)] for o in onsets(a, gap, thr)][:n]


def main():
    os.makedirs(OUT, exist_ok=True)
    M = {}
    # ---- footsteps by surface ----
    stone = load(S('steps', 'stone01.ogg'))
    M['step_concrete'] = bank('step_concrete', [pitched(stone, f) for f in (0.92, 0.97, 1.0, 1.04, 1.09, 1.13)], 0.4)
    gravel = load(S('steps', 'gravel.ogg'))
    M['step_gravel'] = bank('step_gravel', [pitched(gravel, f) for f in (0.94, 1.0, 1.07)], 0.75)
    grass = [load(S('steps', f)) for f in ('leaves01.ogg', 'leaves02.ogg', 'mud02.ogg')]
    M['step_grass'] = bank('step_grass', [pitched(g, f) for g in grass for f in (0.95, 1.06)], 0.5, 0.09)
    wood = [load(S('steps', f'wood0{i}.ogg')) for i in (1, 2, 3)] + slices(S('woodsteps', 'steps in wood floor.wav'), 5, 0.4)
    M['step_wood'] = bank('step_wood', wood, 0.4)
    M['step_sand'] = bank('step_sand', slices(S('sandsteps', 'sand_footsteps_0.mp3'), 8, 0.45, 0.3, 0.35), 0.45, 0.09)
    # ---- impacts by material ----
    br = lambda *n: [load(S('breaking', f'bfh1_{x}.ogg')) for x in n]
    mw = lambda *n: [load(S('metalwood', f'{x}.ogg')) for x in n]
    M['hit_metal'] = bank('hit_metal', br('metal_hit_01', 'metal_hit_02', 'metal_hit_03', 'metal_hit_04', 'metal_hit_05', 'metal_hit_06') + mw('metal_hit_01', 'metal_hit_02', 'metal_hit_03'), 1.0)
    M['crash_metal'] = bank('crash_metal', mw('metal_sheet_01', 'metal_sheet_02', 'metal_sheet_03', 'metal_sheet_04', 'metal_slam_01') + br('breaking_01', 'breaking_02', 'breaking_03', 'metal_falling_01'), 1.6, 0.16)
    M['glass'] = bank('glass', br('glass_breaking_01', 'glass_breaking_02', 'glass_breaking_03', 'glass_breaking_04') + [load(S('glass', 'glass_breaking.wav'))], 1.4)
    M['glass_hit'] = bank('glass_hit', br('glass_hit_01', 'glass_hit_02'), 0.8)
    M['hit_wood'] = bank('hit_wood', mw('wood_hit_01', 'wood_hit_02', 'wood_hit_03', 'wood_hit_04', 'wood_hit_05', 'wood_hit_06'), 0.8)
    M['hit_generic'] = bank('hit_generic', br(*[f'hit_{i:02d}' for i in range(1, 14)]), 0.8)
    M['debris'] = bank('debris', br('falling_01', 'falling_02', 'falling_03', 'rock_falling_01', 'rock_falling_02', 'metal_falling_02'), 1.6, 0.08)
    M['scrape'] = bank('scrape', [load(S('scrapes', f'scrape-{i}.ogg')) for i in range(1, 9)], 1.2)
    M['clink'] = bank('clink', [load(S('metalhits', f)) for f in ('clink1_0.wav', 'clink2.wav', 'clink3.wav', 'bing1.wav')], 0.75, 0.08)
    # ---- vehicles ----
    M['starter'] = bank('starter', [load(S('start1', 'generic_car_startengine.wav')), load(S('start2', 'engine_start_up_01.wav'))], 1.9, 0.13)
    M['door_open'] = bank('door_open', [load(S('cardoor', 'door_opening.wav'))], 1.0)
    M['door_close'] = bank('door_close', [load(S('cardoor', 'door_closing.wav'))], 0.75, 0.14)
    M['explosion'] = bank('explosion', [load(S('chunky', 'Chunky Explosion.mp3')), load(S('explosion', 'explosion.wav'))], 5.7, 0.2)
    M['splash'] = bank('splash', [load(S('sandsteps', 'splash1_0.wav')), load(S('sandsteps', 'splash2_0.wav'))], 2.6)
    # ---- ambience ----
    M['waves'] = bank('waves', [load(S('waves', f'wave_0{i}_cc0-18363__jasinski__alkaibeach.flac')) for i in (1, 2, 3, 4)], 4.0, 0.1)
    M['amb_traffic'] = loop('amb_traffic', load(S('traffic', 'gatve Varniu_3.ogg')), 40, 2.0, 5.0)
    M['amb_crickets'] = loop('amb_crickets', load(S('crickets', 'crickets_1.mp3'), True), 9.0, 1.5)
    M['amb_birds'] = loop('amb_birds', load(S('park', 'park_ambience_birds.wav'), True), 36, 2.0, 30.0, 0.08)
    # keep the banks other scripts own (build_backfire.py)
    try:
        M = {**{k: v for k, v in json.load(open(os.path.join(OUT, 'manifest.json'))).items() if k not in M}, **M}
    except (OSError, ValueError):
        pass
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(M, f, indent=1)
    total = sum(v['bytes'] for v in M.values())
    for k, v in M.items(): print(f"{k:14s} {v.get('count', 'loop')!s:5s} {v['bytes'] / 1024:7.1f} KB")
    print(f'total {total / 1024 / 1024:.2f} MB')


if __name__ == '__main__':
    main()
