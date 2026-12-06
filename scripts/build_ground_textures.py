"""
Builds the ground texture layers in public/textures/ground from CC0 scans on ambientCG
(https://ambientcg.com, CC0 1.0). Each layer becomes two 1024 px JPEGs:
  <name>_c.jpg  colour (sRGB) with ambient occlusion partly baked in
  <name>_n.jpg  R, G = tangent-space normal X, Y (OpenGL convention), B = height
Usage: python scripts/build_ground_textures.py [workdir]   (needs Pillow and NumPy)
"""
import io, os, sys, urllib.request, zipfile
import numpy as np
from PIL import Image

LAYERS = [  # name, ambientCG asset
    ('grass', 'Grass004'), ('grassdirt', 'Ground037'), ('sand', 'Ground080'), ('sandfine', 'Ground054'),
    ('asphalt', 'Asphalt031'), ('asphaltdark', 'Asphalt025C'), ('concrete', 'Concrete034'), ('paving', 'PavingStones070'),
]
SIZE = 1024
here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, '..', 'public', 'textures', 'ground')
work = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '.cache')
os.makedirs(out, exist_ok=True); os.makedirs(work, exist_ok=True)

def fetch(asset):
    z = os.path.join(work, asset + '.zip')
    if not os.path.exists(z):
        req = urllib.request.Request(f'https://ambientcg.com/get?file={asset}_1K-JPG.zip', headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req) as r, open(z, 'wb') as f: f.write(r.read())
    return zipfile.ZipFile(z)

def part(zf, key):
    for n in zf.namelist():
        if n.endswith(f'_{key}.jpg'):
            return Image.open(io.BytesIO(zf.read(n)))
    return None

for name, asset in LAYERS:
    zf = fetch(asset)
    col = part(zf, 'Color').convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
    c = np.asarray(col, np.float32) / 255
    ao = part(zf, 'AmbientOcclusion')
    if ao is not None:
        a = np.asarray(ao.convert('L').resize((SIZE, SIZE), Image.LANCZOS), np.float32)[..., None] / 255
        c = c * (0.45 + 0.55 * a)
    Image.fromarray((np.clip(c, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, name + '_c.jpg'), quality=88, optimize=True)
    nrm = np.asarray(part(zf, 'NormalGL').convert('RGB').resize((SIZE, SIZE), Image.LANCZOS), np.uint8)
    disp = part(zf, 'Displacement')
    h = np.asarray(disp.convert('L').resize((SIZE, SIZE), Image.LANCZOS), np.float32) if disp is not None else np.full((SIZE, SIZE), 128.0)
    # stretch the height to the full range so layers blend by height consistently
    h = (h - np.percentile(h, 1)) / max(1, np.percentile(h, 99) - np.percentile(h, 1))
    packed = np.dstack([nrm[..., 0], nrm[..., 1], (np.clip(h, 0, 1) * 255 + 0.5).astype(np.uint8)])
    Image.fromarray(packed).save(os.path.join(out, name + '_n.jpg'), quality=90, optimize=True)
    print(name, asset, 'ok')
