"""
Cut real exhaust backfires out of field recordings (Freesound, CC0 / CC-BY, see
docs/ASSET_CREDITS.md) into the banks the game plays on the overrun:

    bf_pop     light single pops           (anti-lag and overrun pops)
    bf_crack   sharp, bright cracks        (crackle-map pass-by, loud anti-lag shots)
    bf_bang    deep single bangs           (isolated backfires, some with their outdoor echo)
    bf_burble  rolling runs of pops, as recorded; the manifest lists each pop's time so the
               flames can follow them

Nothing here is synthesised: every slot is a slice of a recording, high-passed at 35 Hz, given a
4 dB low shelf (small open-air microphones lose the weight of a bang), faded at the ends and
peak-levelled, so the game can play them without any equaliser of its own. The raw files are fetched into scripts/.cache/backfire/raw/<id>.mp3
(gitignored) from the Freesound previews:

    python scripts/build_backfire.py --fetch     # download the sources, then build
    python scripts/build_backfire.py             # build from the cache

It only adds its own keys to public/audio/manifest.json.
"""
import os, sys, json, subprocess, urllib.request
import numpy as np
from scipy.signal import butter, sosfiltfilt, lfilter
from build_audio import load, encode, OUT, SR, HERE

RAW = os.path.join(HERE, '.cache', 'backfire', 'raw')

# Freesound id -> preview path (cdn.freesound.org/previews/<path>-hq.mp3), author and licence
SOURCES = {
    '797835': ('Car Antilag (No cleanup, 32float)', None),
    '457733': ('Audi R8 Idling Reving Backfire', None),
    '873008': ('car pass by - afterfire crackle-tune', None),
    '675723': ('S41-25 Car backfires; reverberant', None),
    '105351': ('BACKFIRE', None),
    '446101': ('Backfire', None),
    '577252': ('Car Pop', None),
    '719206': ('Boosted Bang', None),
    '385935': ('S012_Engine_Backfire_Mono', None),
    '564375': ('Lamborghini Sounds', None),
}

# single events: (source, time of the onset in seconds, longest slice to keep)
POPS = [('797835', t, 0.19) for t in (1.225, 1.978, 2.387, 2.947, 4.640, 6.738, 6.910, 7.110, 7.512, 7.709)] + \
       [('457733', t, 0.2) for t in (3.181, 6.207, 60.118, 61.822, 66.706, 68.436, 75.836)] + \
       [('577252', 0.001, 0.06)]
CRACKS = [('797835', t, 0.2) for t in (1.576, 1.775, 2.182, 5.282)] + \
         [('873008', 4.300, 0.28), ('873008', 4.589, 0.4), ('873008', 5.202, 0.4)] + \
         [('457733', t, 0.22) for t in (66.543, 72.014, 79.574, 73.896)] + \
         [('446101', 0.0, 0.4)]
BANGS = [('675723', t, 0.9) for t in (0.030, 1.826, 4.009)] + \
        [('105351', None, 0.9), ('577252', 0.065, 0.6), ('719206', None, 0.7), ('385935', 0.210, 0.3), ('564375', 5.479, 0.5)]
# rolling runs: (source, start, end)
BURBLES = [('797835', 1.08, 3.12), ('797835', 4.41, 5.62), ('797835', 6.72, 8.02),
           ('457733', 66.29, 67.0), ('457733', 68.19, 68.62), ('457733', 75.35, 76.05), ('457733', 79.25, 79.75),
           ('873008', 4.15, 5.6)]

_cache = {}
HP = butter(2, 35, 'hp', fs=SR, output='sos')


def shelf(a, f0=150.0, db=4.0):
    """RBJ low shelf"""
    A = 10 ** (db / 40); w = 2 * np.pi * f0 / SR; cs, sn = np.cos(w), np.sin(w)
    al = sn / 2 * np.sqrt(2); k = 2 * np.sqrt(A) * al
    b = [A * ((A + 1) - (A - 1) * cs + k), 2 * A * ((A - 1) - (A + 1) * cs), A * ((A + 1) - (A - 1) * cs - k)]
    d = [(A + 1) + (A - 1) * cs + k, -2 * ((A - 1) + (A + 1) * cs), (A + 1) + (A - 1) * cs - k]
    return lfilter(np.array(b) / d[0], np.array(d) / d[0], a).astype(np.float32)


def src(sid):
    if sid not in _cache:
        a = load(os.path.join(RAW, sid + '.mp3'))
        a = shelf(sosfiltfilt(HP, a).astype(np.float32))
        _cache[sid] = a / (np.abs(a).max() + 1e-9)
    return _cache[sid]


def onset(a, t):
    """the sample where the bang near t starts: the first to reach a fifth of its peak, less 2 ms"""
    if t is None:
        p = int(np.argmax(np.abs(a)))
    else:
        i = int(t * SR)
        lo, hi = max(0, i - int(0.02 * SR)), min(len(a), i + int(0.03 * SR))
        p = lo + int(np.argmax(np.abs(a[lo:hi])))
    lo = max(0, p - int(0.012 * SR))
    seg = np.abs(a[lo:p + 1])
    k = int(np.nonzero(seg > 0.2 * seg.max())[0][0])
    return max(0, lo + k - int(0.002 * SR)), p


def next_onset(a, start, peak, limit):
    """where the next separate bang begins inside `limit` seconds, so a slice holds one event"""
    n = int(SR * 0.002)
    seg = np.abs(a[start:start + int(limit * SR)])
    e = np.convolve(seg, np.ones(n) / n, mode='same')
    pk = abs(a[peak])
    skip = int(0.045 * SR)
    floor = e[skip:skip + int(0.02 * SR)].mean() if len(e) > skip + 900 else 0
    hit = np.nonzero(e[skip:] > max(0.3 * pk, 4 * floor))[0]
    return (skip + int(hit[0]) - int(0.004 * SR)) if len(hit) else len(seg)


def single(sid, t, longest):
    a = src(sid)
    s, p = onset(a, t)
    n = min(int(longest * SR), next_onset(a, s, p, longest), len(a) - s)
    c = a[s:s + n].copy()
    c[:int(0.0015 * SR)] *= np.linspace(0, 1, int(0.0015 * SR))
    # the tail fades over its last 45 %: the bang's own decay stays, the engine behind it goes
    k = int(n * 0.45)
    c[-k:] *= np.linspace(1, 0, k) ** 1.5
    return c / np.abs(c).max() * 0.89


def run(sid, t0, t1):
    a = src(sid)
    c = a[int(t0 * SR):int(t1 * SR)].copy()
    f = int(0.012 * SR)
    c[:f] *= np.linspace(0, 1, f)
    k = int(0.09 * SR)
    c[-k:] *= np.linspace(1, 0, k)
    c = c / np.abs(c).max() * 0.89
    # the pops inside it, for the flames: [seconds, strength 0..1]
    n = int(SR * 0.002)
    e = np.convolve(np.abs(c), np.ones(n) / n, mode='same')
    n60 = int(SR * 0.06)
    slow = np.convolve(np.abs(c), np.ones(n60) / n60, mode='full')[:len(c)]
    slow = np.concatenate([np.full(200, slow[200]), slow[:-200]])
    idx = np.nonzero((e > 2.5 * (slow + 1e-3)) & (e > 0.12 * e.max()))[0]
    ev, last = [], -10 ** 9
    for i in idx:
        if i - last > int(0.05 * SR):
            ev.append([round(float(i / SR), 3), round(float(min(1, np.abs(c[i:i + 900]).max() / 0.89)), 2)])
        last = i
    return c, ev


def bank(name, clips, slot):
    n = int(slot * SR)
    buf = np.zeros(n * len(clips), dtype=np.float32)
    for i, c in enumerate(clips):
        c = c[:n]
        buf[i * n:i * n + len(c)] = c
    size = encode(buf, name, q=6)
    return {'file': name + '.ogg', 'slot': slot, 'count': len(clips), 'bytes': size}


def fetch():
    os.makedirs(RAW, exist_ok=True)
    for sid in SOURCES:
        dest = os.path.join(RAW, sid + '.mp3')
        if os.path.exists(dest) and os.path.getsize(dest) > 1000:
            continue
        page = urllib.request.urlopen(urllib.request.Request(f'https://freesound.org/s/{sid}/', headers={'User-Agent': 'Mozilla/5.0'})).read().decode('utf-8', 'ignore')
        i = page.find('-lq.mp3')
        url = page[page.rfind('"', 0, i) + 1:i] + '-hq.mp3'
        subprocess.run(['curl', '-s', '-f', '-A', 'Mozilla/5.0', url, '-o', dest], check=True)
        print('fetched', sid)


def main():
    if '--fetch' in sys.argv:
        fetch()
    M = {}
    M['bf_pop'] = bank('bf_pop', [single(*e) for e in POPS], 0.2)
    M['bf_crack'] = bank('bf_crack', [single(*e) for e in CRACKS], 0.4)
    M['bf_bang'] = bank('bf_bang', [single(*e) for e in BANGS], 0.9)
    runs = [run(*e) for e in BURBLES]
    slot = round(max(len(c) for c, _ in runs) / SR + 0.02, 2)
    M['bf_burble'] = bank('bf_burble', [c for c, _ in runs], slot)
    M['bf_burble']['events'] = [ev for _, ev in runs]
    M['bf_burble']['lengths'] = [round(len(c) / SR, 3) for c, _ in runs]
    path = os.path.join(OUT, 'manifest.json')
    full = json.load(open(path))
    full.update(M)
    with open(path, 'w') as f:
        json.dump(full, f, indent=1)
    for k, v in M.items():
        print(f"{k:10s} {v['count']:3d} x {v['slot']:.2f}s {v['bytes'] / 1024:7.1f} KB")
    for ev in M['bf_burble']['events']:
        print('  run:', len(ev), 'pops', ev[:6])


if __name__ == '__main__':
    main()
