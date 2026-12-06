"""
Download the CC0 recordings Heatwave's audio is built from (all from OpenGameArt, each marked
CC0 on its page) into scripts/.cache/audio/<pack>/. Zips are extracted in place with paths
sanitised. Nothing here is executed from the downloads; build_audio.py then cuts and encodes the
parts the game uses into public/audio/.

    python scripts/fetch_audio.py
"""
import os, sys, zipfile, urllib.request, urllib.parse

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.cache', 'audio')
F = 'https://opengameart.org/sites/default/files/'

# pack -> (source page, [files]). Gunshots stay synthesised: the one gunshot pack considered ships
# a licence file (CC-BY 3.0) that contradicts its page's CC0 tag, so it is not used.
PACKS = {
    'steps': ('different-steps-on-wood-stone-leaves-gravel-and-mud', ['%5Bkdd%5DDifferentSteps_0.zip']),
    'woodsteps': ('steps-in-wood-floor', ['steps%20in%20wood%20floor.wav']),
    'sandsteps': ('water-splash-and-sand-footsteps', ['sand_footsteps_0.mp3', 'splash1_0.wav', 'splash2_0.wav']),
    'breaking': ('75-cc0-breaking-falling-hit-sfx', ['sfx_breaking_and_falling.zip']),
    'metalwood': ('100-cc0-metal-and-wood-sfx', ['100-CC0-wood-metal-SFX.zip']),
    'glass': ('glass-break', ['glass_breaking.wav']),
    'scrapes': ('scrapes', [f'scrape-{i}.ogg' for i in range(1, 9)]),
    'metalhits': ('metal-impact-sounds', ['bing1.wav', 'bong1.wav', 'clink1_0.wav', 'clink2.wav', 'clink3.wav', 'thud2.wav', 'thud3.wav']),
    'waves': ('beach-ocean-waves', [f'wave_0{i}_cc0-18363__jasinski__alkaibeach.flac' for i in range(1, 5)]),
    'crickets': ('crickets-ambient-noise-loopable', ['crickets_1.mp3']),
    'traffic': ('high-traffic-road-sounds', ['gatve%20Varniu_3.ogg', 'gatve%20Varniu_2.ogg']),
    'park': ('park-ambiences', ['park_ambience_birds.wav']),
    'morning': ('amb-morning-sounds-perfect-loop', ['amb_morning.wav']),
    'start1': ('car-engine-start-01', ['generic_car_startengine.wav', 'generic_car_startengine_1.wav']),
    'start2': ('car-engine-start-up-02', ['engine_start_up_01.wav']),
    'cardoor': ('cardoorsfx', ['door_opening.wav', 'door_closing.wav']),
    'explosion': ('explosion-0', ['explosion.wav']),
    'chunky': ('chunky-explosion', ['Chunky%20Explosion.mp3']),
}


def fetch(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (heatwave asset build)'})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest + '.part', 'wb') as f:
        f.write(r.read())
    os.replace(dest + '.part', dest)


def unzip(path, into):
    with zipfile.ZipFile(path) as z:
        for m in z.infolist():
            name = os.path.normpath(m.filename).lstrip('\\/')
            if name.startswith('..') or m.is_dir():
                continue
            out = os.path.join(into, name)
            if not os.path.abspath(out).startswith(os.path.abspath(into)):
                continue
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with z.open(m) as src, open(out, 'wb') as dst:
                dst.write(src.read())


def main():
    for pack, (page, files) in PACKS.items():
        d = os.path.join(ROOT, pack)
        os.makedirs(d, exist_ok=True)
        for fn in files:
            dest = os.path.join(d, urllib.parse.unquote(fn))
            try:
                fetch(F + fn, dest)
                if dest.endswith('.zip'):
                    unzip(dest, d)
                print('ok', pack, os.path.basename(dest))
            except Exception as e:  # a missing file only loses that sound; the game synthesises a fallback
                print('FAILED', pack, fn, e, file=sys.stderr)


if __name__ == '__main__':
    main()
