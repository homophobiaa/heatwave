"""
Heatwave vehicle build: any source car (blend, glb, gltf, fbx, obj) -> public/cars/<id>.glb + <id>.json

    python -I scripts/build_vehicles.py <id> [<id> ...]      (bpy 4.x python; see docs/ARCHITECTURE.md)

A car is described by a recipe, scripts/vehicles/<id>.json:

    source   path under scripts/.cache/vehicles/src (never committed), or an absolute path
    front/up source axes of the car's nose and roof, e.g. "-X", "+Z"
    length   the real car's overall length in metres (everything is scaled to it)
    rules    [[regex, role, {options}], ...] matched against "object|material", first match wins
    drop     regex of "object|material" to leave out (badges, floors, rigs, lens covers)
    erase    [{names, x, y, z}] boxes in game space: whole connected pieces inside one are removed (raised lettering)
    recolour [{names, x, y, z, above, color}] boxes in game space: bright corners inside one take the colour (lettering in a texture)
    bounds   optional [[x0,x1],[y0,y1],[z0,z1]] in source space: instances whose origin is outside are ignored
    credit   {name, author, licence, url, notes} copied into the manifest
    panels.hood/trunk: inner  optional true: a dark skin under a lid that is a bare outer shell
    panels.door*: clean/floor/top   optional: split triangles along the door's inner plane and keep only what lies
                           between floor and top (for a coarse welded cabin that would leave shards)
    panels.trunkR/trunkL   a van's two cargo doors instead of a boot lid (each swings round its outer edge);
    slide                  optional true: the second pair of side doors (doorR2/doorL2) slides back instead of swinging
    panels.door*: cut/side/xmin/cutNames   optional: for a welded shell whose shut lines are only grooves, the door
                           is cut out along an outline [[z, y], ...] drawn on the car's side
    tyreRing               optional: wheel pieces wholly outside this fraction of the wheel radius are the tyre
                           (for sources whose tyre shares the rim's material and name)
    plates   [{x, y, z, color}] flat pieces of cabin floor at height y, where the source's own is missing
    hubCap                 optional radius (m): the centre cap's face inside it is replaced by a plain cap (a pressed-in emblem)
    hubCapColor            optional colour of that cap (default: what it replaces)
    press    [{names, x, y, z, to}] corners inside a box move to depth z = to (an emblem's socket in a flat rear panel)
    farInner               optional false: the dark inner skins of opening panels are left out of the far levels
    budget                 optional {layer: triangles}: the near level's budget for a layer, for a car with many opening parts
    seat, outlets, engine  optional, copied into the manifest (game space)

Roles become the layers the game renders with its own materials, so every car shares the paint
shader, the light shader, damage and colours:

    paint glass trim chrome interior                 body layers (trim/interior keep a flat colour)
    head tail indicator reverse                      lamps, colour coded for the light shader
    tyre rim disc                                    the wheel (one is kept, centred, axle along X)
    caliper                                          brake caliper of that wheel: its own mesh, which does not spin
    swheel                                           steering wheel (own mesh, pivot in the manifest)
    drop

Output space is the game's: metres, Y up, +Z forward, origin on the ground under the body centre.
Each layer is written at three levels of detail (mesh names <layer>_lod<n>, or <part>.<layer>_lod<n>
for an opening part named by a rule's {"part": ...}). The manifest carries the measured dimensions
(length, width, axles, track, wheel radius, cabin outline), triangle counts and the source credit.
"""
import bpy, json, math, os, re, struct, sys
import numpy as np

# source names are not always ASCII: never let the console's code page stop a build
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'scripts', '.cache', 'vehicles', 'src')
RECIPES = os.path.join(ROOT, 'scripts', 'vehicles')
OUT = os.path.join(ROOT, 'public', 'cars')

LOCAL = '--local' in sys.argv
if LOCAL:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import local_vehicle
    RECIPES = os.path.join(ROOT, 'scripts', '.cache', 'local', 'staging')
    OUT = os.path.join(RECIPES, 'built')

BODY_LAYERS = ['body', 'glass', 'trim', 'chrome', 'lights', 'interior', 'swheel']
ROLE_LAYER = {'paint': 'body', 'glass': 'glass', 'trim': 'trim', 'chrome': 'chrome', 'interior': 'interior', 'swheel': 'swheel',
              'head': 'lights', 'lamp': 'lights', 'tail': 'lights', 'indicator': 'lights', 'reverse': 'lights',
              'tyre': 'wheel', 'rim': 'wheel', 'disc': 'wheel', 'caliper': 'wheel'}
# the light shaders tell lamps apart by (linear) vertex colour: see CarVisual.lightMat and Traffic
LAMP = {'head': (1, 1, 1), 'indicator': (1, 0.6, 0), 'tail': (1, 0, 0), 'reverse': (0, 0.4, 0)}
FLAT = {'paint': (1, 1, 1), 'tyre': (0.012, 0.012, 0.014), 'rim': (0.33, 0.34, 0.36), 'disc': (0.2, 0.2, 0.21), 'chrome': (1, 1, 1)}
# triangle budgets per level of detail; interior and steering wheel exist only at lod 0
BUDGET = [
    {'body': 90000, 'glass': 8000, 'trim': 50000, 'chrome': 16000, 'lights': 12000, 'interior': 40000, 'swheel': 6000, 'wheel': 16000},
    {'body': 16000, 'glass': 1200, 'trim': 6000, 'chrome': 1500, 'lights': 1000, 'wheel': 2600},
    {'body': 2400, 'glass': 260, 'trim': 600, 'chrome': 150, 'lights': 200, 'wheel': 160},
]
# source pieces smaller than this (bounding diagonal, m) are left out of a level
MIN_PIECE = [0, 0.07, 0.22]

GUESS = [
    (r'glass|window|windshield|windscreen', 'glass'), (r'tire|tyre|rubber', 'tyre'), (r'call?iper', 'caliper'),
    (r'brake|disc|rotor', 'disc'), (r'rim|wheel|alloy', 'rim'), (r'chrome', 'chrome'),
    (r'head.?light|drl', 'head'), (r'tail.?light|brake.?light', 'tail'), (r'indicator|turn.?signal|blinker', 'indicator'),
    (r'reverse', 'reverse'), (r'interior|seat|dash|leather|carpet|cabin', 'interior'),
    (r'paint|carshell|body|shell', 'paint'),
]


def r3(v):
    return round(float(v), 3)


def log(*a):
    print('[vehicles]', *a, flush=True)


def axis(s):
    v = {'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[s[-1].upper()]
    return np.array(v, float) * (-1 if s[0] == '-' else 1)


def open_source(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == '.blend':
        bpy.ops.wm.open_mainfile(filepath=path)
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if ext in ('.glb', '.gltf'):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == '.fbx':
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == '.obj':
        bpy.ops.wm.obj_import(filepath=path)
    else:
        raise SystemExit(f'unsupported source {path}')


def mat_colour(m):
    """a material's flat colour (linear rgb), from whatever shader it is built with"""
    if m is None:
        return (0.5, 0.5, 0.5)
    if m.use_nodes and m.node_tree:
        best = None
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                return tuple(n.inputs['Base Color'].default_value[:3])
            for key in ('Color', 'Base Color'):
                if key in n.inputs and n.type.startswith(('BSDF', 'EMISSION')) and not n.inputs[key].is_linked:
                    c = tuple(n.inputs[key].default_value[:3])
                    if n.type in ('BSDF_DIFFUSE', 'BSDF_GLOSSY') or best is None:
                        best = c
        if best:
            return best
    return tuple(m.diffuse_color[:3])


def hexcol(s):
    s = s.lstrip('#')
    c = [int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


class Chunk:
    """triangles of one source object and material: corner positions, corner normals, a role"""
    __slots__ = ('name', 'P', 'N', 'C', 'role', 'part', 'opts')

    def take(self, sel3):
        k = Chunk()
        k.name, k.role, k.part, k.opts = self.name, self.role, self.part, self.opts
        k.P, k.N, k.C = self.P[sel3], self.N[sel3], self.C[sel3]
        return k


_images = {}


def base_texture(m):
    """the image behind a material's base colour, as float pixels (h, w, 3) in linear rgb, or None"""
    if m is None or not m.use_nodes:
        return None
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED' and n.inputs['Base Color'].is_linked:
            src = n.inputs['Base Color'].links[0].from_node
            hops = 0
            while src.type != 'TEX_IMAGE' and hops < 4:
                nxt = [i for i in src.inputs if i.is_linked and i.name in ('Color', 'Color1', 'A', 'Base Color', 'Image')]
                if not nxt:
                    return None
                src = nxt[0].links[0].from_node
                hops += 1
            img = src.image if src.type == 'TEX_IMAGE' else None
            if img is None or not img.size[0]:
                return None
            if img.name not in _images:
                w, h = img.size
                px = np.empty(w * h * 4, np.float32)
                img.pixels.foreach_get(px)
                px = px.reshape(h, w, 4)[:, :, :3]
                if img.colorspace_settings.name == 'sRGB':
                    px = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)
                # a small copy is enough: colours end up on vertices
                step = max(1, max(w, h) // 512)
                _images[img.name] = px[::step, ::step].astype(np.float32)
            return _images[img.name]
    return None


def glow_texture(m):
    """the image behind a material's emission colour, as float pixels (h, w, 3) in linear rgb, or None"""
    if m is None or not m.use_nodes:
        return None
    for n in m.node_tree.nodes:
        if n.type != 'BSDF_PRINCIPLED':
            continue
        sock = n.inputs.get('Emission Color') or n.inputs.get('Emission')
        if not sock or not sock.is_linked:
            return None
        src = sock.links[0].from_node
        img = src.image if src.type == 'TEX_IMAGE' else None
        if img is None or not img.size[0]:
            return None
        key = 'glow:' + img.name
        if key not in _images:
            w, h = img.size
            px = np.empty(w * h * 4, np.float32)
            img.pixels.foreach_get(px)
            px = px.reshape(h, w, 4)[:, :, :3]
            if img.colorspace_settings.name == 'sRGB':
                px = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)
            _images[key] = px.astype(np.float32)
        return _images[key]
    return None


def split_by_glow(ch, glow, uvc, above=0.16, plain=False):
    """a lamp unit drawn with one material and a glow map: the triangles that light up become lamps, told
    apart by the colour they glow (white, amber, red); the rest stays as the housing, in its own colours"""
    h, w = glow.shape[:2]
    tri = uvc.reshape(-1, 3, 2)
    pts = np.concatenate([tri, tri.mean(axis=1, keepdims=True)], axis=1).reshape(-1, 2)
    ix = np.clip((np.mod(pts[:, 0], 1) * w).astype(int), 0, w - 1)
    iy = np.clip((np.mod(pts[:, 1], 1) * h).astype(int), 0, h - 1)
    g = glow[iy, ix].reshape(-1, 4, 3)
    g = g[np.arange(len(g)), g.max(axis=2).argmax(axis=1)]  # the brightest of the corners and the middle
    lum = g.max(axis=1)
    r, gr, b = g[:, 0], g[:, 1], g[:, 2]
    lit = lum > above
    white = lit & (gr > 0.6 * r) & (b > 0.45 * r)
    amber = lit & ~white & (gr > 0.18 * r)
    red = lit & ~white & ~amber
    out = []
    if plain:
        # a grey lamp atlas says what is lit, not in which colour: the place on the car decides (front white, rear red)
        white, amber, red = lit, lit & False, lit & False
    for sel, role in ((~lit, 'trim'), (white, 'lamp' if plain else 'white'), (amber, 'indicator'), (red, 'tail')):
        if not sel.any():
            continue
        k = ch.take(np.repeat(sel, 3))
        k.role = role
        if role in LAMP:
            k.C = np.tile(np.array(LAMP[role], float), (len(k.P), 1))
        out.append(k)
    return out


def mat_props(m):
    """alpha and emission strength of a material (1 and 0 when unknown)"""
    if m is None or not m.use_nodes:
        return 1.0, 0.0
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            a = n.inputs['Alpha']
            e = n.inputs.get('Emission Strength')
            return (1.0 if a.is_linked else float(a.default_value)), (float(e.default_value) if e and not e.is_linked else 0.0)
    return 1.0, 0.0


def gather(recipe):
    """every rendered mesh instance in the source, split by material, in source space"""
    rules = [(re.compile(r[0], re.I), r[1], r[2] if len(r) > 2 else {}) for r in recipe.get('rules', [])]
    drop = re.compile(recipe['drop'], re.I) if recipe.get('drop') else None
    box = recipe.get('bounds')
    dg = bpy.context.evaluated_depsgraph_get()
    chunks, seen = [], {}
    for inst in dg.object_instances:
        ob = inst.object
        if ob.type != 'MESH' or ob.hide_render:
            continue
        M = np.array(inst.matrix_world)
        c = M[:3, 3]
        if box and not all(box[i][0] <= c[i] <= box[i][1] for i in range(3)):
            continue
        me = ob.to_mesh()
        if not me.polygons:
            ob.to_mesh_clear()
            continue
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3).astype(np.float64)
        tv = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('vertices', tv)
        tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('loops', tl)
        tm = np.empty(nt, np.int32); me.loop_triangles.foreach_get('material_index', tm)
        cn = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', cn); cn = cn.reshape(-1, 3)
        vertex_rgb = None
        if LOCAL and me.color_attributes.active_color:
            attr = me.color_attributes.active_color
            rgba = np.empty(len(attr.data) * 4, np.float32)
            attr.data.foreach_get('color', rgba)
            vertex_rgb = rgba.reshape(-1, 4)[tv if attr.domain == 'POINT' else tl, :3]
        UV = None
        if me.uv_layers.active:
            uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv)
            UV = uv.reshape(-1, 2)[tl]
        R = M[:3, :3]
        P = co[tv] @ R.T + c
        N = cn[tl].astype(np.float64) @ np.linalg.inv(R)
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
        flip = np.linalg.det(R) < 0
        mats = [s.material for s in ob.material_slots] or [None]
        batches = (local_vehicle.material_groups(ob, me, tv, tm) if LOCAL else
                   ((mi, '', tm == mi) for mi in np.unique(tm)))
        for mi, joint, faces in batches:
            m = mats[mi] if mi < len(mats) else None
            # glTF exports often keep the telling name on the parent node, so rules see that too
            name = f'{ob.parent.name + "/" if ob.parent else ""}{ob.name}|{m.name if m else ""}'
            if LOCAL:
                name = local_vehicle.source_name(ob, m, joint)
            sel = np.repeat(faces, 3)
            p, n = P[sel].reshape(-1, 3, 3), N[sel].reshape(-1, 3, 3)
            if flip:
                p, n = p[:, ::-1], n[:, ::-1]
            role, opts = None, {}
            if drop and drop.search(name):
                role = 'drop'
            else:
                for rx, r, o in rules:
                    if rx.search(name):
                        role, opts = r, o
                        break
            alpha, emit = mat_props(m)
            flat = mat_colour(m)
            if role is None and LOCAL:
                role = local_vehicle.role_for(name)
            if role is None and not LOCAL:
                for rx, r in GUESS:
                    if re.search(rx, name, re.I):
                        role = r
                        break
            if role is None and emit > 0.3:
                # a glowing material is a lamp: its colour says which
                role = 'head' if flat[1] > 0.6 and flat[2] > 0.5 else 'indicator' if flat[1] > 0.25 else 'tail'
            if role is None and alpha < 0.9:
                role = 'glass'
            role = role or 'trim'
            seen.setdefault(name, [role, 0])[1] += len(p)
            if role == 'drop':
                continue
            ch = Chunk()
            ch.name, ch.P, ch.N, ch.role, ch.opts = name, p.reshape(-1, 3), n.reshape(-1, 3), role, opts
            ch.part = opts.get('part', '')
            fixed = hexcol(opts['color']) if 'color' in opts else LAMP.get(role) or (FLAT.get(role) if role in ('paint', 'tyre', 'chrome') else None)
            tex = None if fixed else base_texture(m)
            if tex is not None and UV is not None:
                uvc = UV[sel].reshape(-1, 3, 2)
                if flip:
                    uvc = uvc[:, ::-1]
                uvc = uvc.reshape(-1, 2)
                h, w = tex.shape[:2]
                ix = np.clip((np.mod(uvc[:, 0], 1) * w).astype(int), 0, w - 1)
                iy = np.clip((np.mod(uvc[:, 1], 1) * h).astype(int), 0, h - 1)
                ch.C = tex[iy, ix].astype(np.float64) * np.array(flat if max(flat) <= 1 else (1, 1, 1))
                if opts.get('grey'):
                    # a livery colour in the texture (wheels, cage, stitching) becomes its own brightness
                    ch.C = np.repeat(ch.C @ np.array([[0.3], [0.59], [0.11]]), 3, axis=1)
                if 'gain' in opts:
                    ch.C = np.clip(ch.C * opts['gain'], 0, 1)
            else:
                ch.C = np.tile(np.array(fixed or flat, float), (len(ch.P), 1))
            if vertex_rgb is not None and not fixed:
                rgb = vertex_rgb[sel].reshape(-1, 3, 3)
                ch.C *= (rgb[:, ::-1] if flip else rgb).reshape(-1, 3)
            base = opts.get('glow') == 'base'  # no glow map: the bright parts of the base texture are the lamps
            glow = (base_texture(m) if base else glow_texture(m)) if opts.get('glow') and UV is not None else None
            if glow is not None:
                uvc = UV[sel].reshape(-1, 3, 2)
                if flip:
                    uvc = uvc[:, ::-1]
                chunks.extend(split_by_glow(ch, glow, uvc, opts.get('above', 0.16), base))
                continue
            chunks.append(ch)
        ob.to_mesh_clear()
    for name, (role, n) in sorted(seen.items()):
        log(f'  {role:9} {n:7} tris  {name}')
    return chunks


def to_game_space(chunks, recipe):
    """rotate to Y up / +Z forward, scale to the real length, sit the tyres on the ground"""
    f, u = axis(recipe['front']), axis(recipe['up'])
    R = np.stack([np.cross(u, f), u, f])  # rows: game x, y, z in source axes
    for c in chunks:
        c.P = c.P @ R.T
        c.N = c.N @ R.T
    # a 'lamp' is whichever lamp its end of the car has: head at the front, tail at the back
    out = []
    for c in chunks:
        if c.role not in ('lamp', 'white'):
            out.append(c)
            continue
        zs = np.concatenate([k.P[:, 2] for k in chunks])
        z = c.P.reshape(-1, 3, 3).mean(axis=1)[:, 2] - (zs.max() + zs.min()) / 2
        mid = np.abs(z) < (zs.max() - zs.min()) * 0.2  # side repeaters and cabin lights are not lamps
        for sel, role in ((~mid & (z > 0), 'head'), (~mid & (z < 0), 'reverse' if c.role == 'white' else 'tail'), (mid, 'trim')):
            if sel.any():
                k = c.take(np.repeat(sel, 3))
                k.role = role
                if role != 'trim':
                    k.C = np.tile(np.array(LAMP[role], float), (len(k.P), 1))
                out.append(k)
    chunks[:] = out
    # the length is the painted body's, plus any piece a rule marks {"extent": true} (an unpainted bumper lip)
    paint = np.concatenate([c.P for c in chunks if c.role == 'paint' or c.opts.get('extent')])
    s = recipe['length'] / (paint[:, 2].max() - paint[:, 2].min())
    wheels = [c for c in chunks if ROLE_LAYER[c.role] == 'wheel']
    if not wheels:
        raise SystemExit('no wheel pieces: give the tyres and rims roles')
    tyres = np.concatenate([c.P for c in wheels if c.role == 'tyre'] or [c.P for c in wheels])
    off = np.array([(tyres[:, 0].max() + tyres[:, 0].min()) / 2, tyres[:, 1].min(), (paint[:, 2].max() + paint[:, 2].min()) / 2])
    for c in chunks:
        c.P = (c.P - off) * s
        if recipe.get('mirror'):
            # a right-hand-drive source: flipped left to right (and each triangle turned back to face out)
            c.P[:, 0] *= -1
            c.N[:, 0] *= -1
            for a in (c.P, c.N, c.C):
                a.reshape(-1, 3, a.shape[1])[:] = a.reshape(-1, 3, a.shape[1])[:, ::-1].copy()
    return s


def adopt_wheel_parts(chunks):
    """pieces that sit wholly inside a tyre's cylinder (rims, hubs, discs that share a material with the
    body) become part of the wheel; needs the tyres to have a role already"""
    tyres = [c for c in chunks if c.role == 'tyre']
    if not tyres:
        return
    T = np.concatenate([c.P for c in tyres])
    zmid = (T[:, 2].max() + T[:, 2].min()) / 2
    cyl = []
    for fx in (1, -1):
        for fz in (1, -1):
            t = T[((T[:, 0] > 0) == (fx > 0)) & ((T[:, 2] > zmid) == (fz > 0))]
            lo, hi = t.min(axis=0), t.max(axis=0)
            cyl.append(((lo + hi) / 2, ((hi[1] - lo[1]) + (hi[2] - lo[2])) / 4, (hi[0] - lo[0]) / 2))
    out = []
    for c in chunks:
        if ROLE_LAYER[c.role] == 'wheel' or c.role in LAMP or c.opts.get('keep'):
            out.append(c)
            continue
        tc = c.P.reshape(-1, 3, 3).mean(axis=1)
        inside = np.zeros(len(tc), bool)
        for ctr, r, hw in cyl:
            inside |= (np.abs(tc[:, 0] - ctr[0]) < hw + 0.03) & (np.hypot(tc[:, 1] - ctr[1], tc[:, 2] - ctr[2]) < r * 0.93)
        if inside.all():
            c.role = 'rim'
            out.append(c)
        elif inside.mean() > 0.02 and c.role != 'paint':
            a, b = c.take(np.repeat(inside, 3)), c.take(np.repeat(~inside, 3))
            a.role = 'rim'
            out += [a, b]
        else:
            out.append(c)
    chunks[:] = out


def ring_tyres(chunks, frac):
    """for sources whose tyre shares the rim's material and name: connected wheel pieces lying wholly
    outside `frac` of the wheel's radius (sidewalls, tread segments) become the tyre"""
    wheels = [c for c in chunks if ROLE_LAYER[c.role] == 'wheel']
    W = np.concatenate([c.P for c in wheels])
    zmid = (W[:, 2].max() + W[:, 2].min()) / 2
    quads = {}
    for fx in (1, -1):
        for fz in (1, -1):
            w = W[((W[:, 0] > 0) == (fx > 0)) & ((W[:, 2] > zmid) == (fz > 0))]
            lo, hi = w.min(axis=0), w.max(axis=0)
            quads[(fx, fz)] = ((lo + hi) / 2, ((hi[1] - lo[1]) + (hi[2] - lo[2])) / 4)
    for c in wheels:
        if c.role != 'rim':
            continue
        tc = c.P.reshape(-1, 3, 3).mean(axis=1)
        ids = islands(c.P)
        tyre = np.zeros(len(tc), bool)
        for i in np.unique(ids):
            m = tc[ids == i]
            ctr, r = quads[(1 if m[0, 0] > 0 else -1, 1 if m[0, 2] > zmid else -1)]
            if np.hypot(m[:, 1] - ctr[1], m[:, 2] - ctr[2]).min() > frac * r:
                tyre |= ids == i
        if not tyre.any():
            continue
        k = c if tyre.all() else c.take(np.repeat(tyre, 3))
        if k is not c:
            keep = np.repeat(~tyre, 3)
            c.P, c.N, c.C = c.P[keep], c.N[keep], c.C[keep]
            chunks.append(k)
        k.role, k.opts = 'tyre', {}
        k.C = np.tile(np.array(FLAT['tyre'], k.C.dtype), (len(k.P), 1))


def split_wheels(chunks):
    """the four wheels by quadrant; keeps the front +X one, centred, and measures them all"""
    adopt_wheel_parts(chunks)
    wheels = [c for c in chunks if ROLE_LAYER[c.role] == 'wheel']
    rest = [c for c in chunks if ROLE_LAYER[c.role] != 'wheel']
    tyre = np.concatenate([c.P for c in wheels if c.role == 'tyre'] or [c.P for c in wheels])
    zmid = (tyre[:, 2].max() + tyre[:, 2].min()) / 2
    quad = {}
    for c in wheels:
        # a piece may hold one wheel or all four (joined meshes): split its triangles by quadrant
        tc = c.P.reshape(-1, 3, 3).mean(axis=1)
        for fx in (1, -1):
            for fz in (1, -1):
                sel = ((tc[:, 0] > 0) == (fx > 0)) & ((tc[:, 2] > zmid) == (fz > 0))
                if sel.any():
                    k = c.take(np.repeat(sel, 3))
                    k.part = ''
                    quad.setdefault((fx, fz), []).append(k)
    if len(quad) != 4:
        raise SystemExit(f'expected wheels in four quadrants, found {sorted(quad)}')
    info = {}
    for key, cs in quad.items():
        t = np.concatenate([c.P for c in cs if c.role == 'tyre'] or [c.P for c in cs])
        lo, hi = t.min(axis=0), t.max(axis=0)
        info[key] = {'c': (lo + hi) / 2, 'r': ((hi[1] - lo[1]) + (hi[2] - lo[2])) / 4, 'w': hi[0] - lo[0]}
    # the +X wheel that is not steered in the source (the narrower bounding box)
    kk = min([(1, 1), (1, -1)], key=lambda k: info[k]['w'])
    keep = quad[kk]
    c0 = info[kk]['c']
    for c in keep:
        c.P = c.P - c0
    true_wheel(keep)
    return rest, keep, info


def hub_cap(keep, r, colour=None):
    """recipe "hubCap": radius (m). A maker's emblem pressed into the wheel's centre cap: the outer face inside
    that radius is taken out and a plain, slightly domed cap put in its place, level with what surrounds it."""
    for c in keep:
        if c.role != 'rim' or not len(c.P):
            continue
        rad = np.hypot(c.P[:, 1], c.P[:, 2])
        if not (rad < r).any():
            continue
        top = c.P[rad < r, 0].max()
        ring = (rad > r * 0.95) & (rad < r * 1.3) & (c.P[:, 0] > top - 0.03)
        xe = float(np.median(c.P[ring, 0])) if ring.any() else float(top)
        gone = ((rad < r) & (c.P[:, 0] > top - 0.03)).reshape(-1, 3).all(axis=1)
        keep3 = np.repeat(~gone, 3)
        col = c.C[np.repeat(gone, 3)].mean(axis=0) if gone.any() else c.C.mean(axis=0)
        if colour:
            col = np.array(hexcol(colour))
        seg, rings, dome = 32, [r / 3, 2 * r / 3, r], 0.002
        at = lambda q, a: (xe + 0.0008 + dome * (1 - (q / r) ** 2), q * np.cos(a), q * np.sin(a))
        nor = lambda q, a: (1.0, 2 * dome * q / r ** 2 * np.cos(a), 2 * dome * q / r ** 2 * np.sin(a))
        P, N = [], []
        for k in range(seg):
            a0, a1 = 2 * np.pi * k / seg, 2 * np.pi * (k + 1) / seg
            tri = [((0, 0), (rings[0], a0), (rings[0], a1))]
            for q0, q1 in zip(rings[:-1], rings[1:]):
                tri += [((q0, a0), (q1, a0), (q1, a1)), ((q0, a0), (q1, a1), (q0, a1))]
            for t in tri:
                P += [at(*v) for v in t]
                N += [nor(*v) for v in t]
        N = np.array(N)
        c.P = np.concatenate([c.P[keep3], np.array(P)])
        c.N = np.concatenate([c.N[keep3], N / np.linalg.norm(N, axis=1, keepdims=True)])
        c.C = np.concatenate([c.C[keep3], np.tile(col, (len(P), 1))])
        log(f'  hub cap: {int(gone.sum())} tris replaced by a plain cap of radius {r} m')


def press(chunks, recipe):
    """recipe "press": [{"names": regex, "x": .., "y": .., "z": .., "to": z}, ...] (game space). An emblem's socket in
    a flat panel across the car (a van's cargo doors): corners inside the box are moved to the panel's own depth
    "to" and face straight out."""
    for box in recipe.get('press', []):
        rx = re.compile(box['names'], re.I) if box.get('names') else None
        lo = np.array([box.get(a, [-1e9, 1e9])[0] for a in 'xyz'])
        hi = np.array([box.get(a, [-1e9, 1e9])[1] for a in 'xyz'])
        n = 0
        for c in chunks:
            if (rx and not rx.search(c.name)) or not len(c.P):
                continue
            sel = ((c.P >= lo) & (c.P <= hi)).all(axis=1)
            c.P[sel, 2] = box['to']
            c.N[sel] = (0, 0, np.sign(box['to']))
            n += int(sel.sum())
        log(f'  pressed {n} corners flat in {box}')


def true_wheel(keep):
    """a source wheel carries camber and toe, and its bounding box is not its axle: spun as it is, it wobbles.
    Turn it so the tyre's own axis lies along X and put the axle through the centre of the tread circle."""
    tp = np.concatenate([c.P for c in keep if c.role == 'tyre'] or [c.P for c in keep]).reshape(-1, 3, 3)
    area = np.linalg.norm(np.cross(tp[:, 1] - tp[:, 0], tp[:, 2] - tp[:, 0]), axis=1)
    cen = tp.mean(axis=1)
    mean = (cen * area[:, None]).sum(axis=0) / area.sum()
    d = cen - mean
    cov = (d[:, :, None] * d[:, None, :] * area[:, None, None]).sum(axis=0) / area.sum()
    w, v = np.linalg.eigh(cov)
    ax = v[:, 0] * (1 if v[0, 0] > 0 else -1)
    # smallest rotation taking the axis onto +X
    x = np.array([1.0, 0, 0])
    k = np.cross(ax, x)
    sn, cs = np.linalg.norm(k), float(ax @ x)
    R = np.eye(3)
    if sn > 1e-6:
        k = k / sn
        K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
        R = np.eye(3) + sn * K + (1 - cs) * (K @ K)
    for c in keep:
        c.P = c.P @ R.T
        c.N = c.N @ R.T
    # axle: the centre about which the tread's outline runs true (largest radius in each direction)
    t = np.concatenate([c.P for c in keep if c.role == 'tyre'] or [c.P for c in keep])
    yz = t[:, 1:].copy()
    cen = (yz.max(axis=0) + yz.min(axis=0)) / 2
    edges = np.linspace(-np.pi, np.pi, 49)
    for _ in range(6):
        q = yz - cen
        ang, rad = np.arctan2(q[:, 0], q[:, 1]), np.hypot(q[:, 0], q[:, 1])
        b = np.clip(np.digitize(ang, edges) - 1, 0, 47)
        rm = np.zeros(48)
        np.maximum.at(rm, b, rad)
        mid = (edges[:-1] + edges[1:]) / 2
        ok = rm > 0
        A = np.c_[np.ones(ok.sum()), np.sin(mid[ok]), np.cos(mid[ok])]
        sol = np.linalg.lstsq(A, rm[ok], rcond=None)[0]
        cen = cen + sol[1:]
    off = np.array([(t[:, 0].max() + t[:, 0].min()) / 2, cen[0], cen[1]])
    for c in keep:
        c.P = c.P - off
    R0 = np.hypot(t[:, 1] - cen[0], t[:, 2] - cen[1]).max()
    # everything of one material that, taken together, sits to one side of the axle is a brake caliper,
    # whatever it was called: it must not spin (spokes and nuts modelled one by one balance out and stay)
    groups = {}
    for c in keep:
        if c.role != 'caliper':
            groups.setdefault(c.name.split('|')[-1], []).append(c)
    for mat, cs in groups.items():
        q = np.concatenate([c.P for c in cs]).reshape(-1, 3, 3)
        ar = np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) + 1e-12
        g = (q.mean(axis=1) * ar[:, None]).sum(axis=0) / ar.sum()
        if np.hypot(g[1], g[2]) > 0.1 * R0 and np.linalg.norm(q.max(axis=(0, 1)) - q.min(axis=(0, 1))) > 0.3 * R0:
            log(f'  wheel pieces off the axle taken as a caliper: {mat[-60:]} ({len(q)} tris)')
            for c in cs:
                c.role = 'caliper'
    log(f'  wheel trued: axis off by {np.degrees(np.arcsin(min(1, sn))):.2f} deg, centre off by {np.linalg.norm(off[1:]) * 1000:.1f} mm')


def clip_soup(c, axis, v):
    """cut the triangles of a piece that cross the plane axis = v, so each lies wholly on one side
    (a panel cut by whole triangles leaves a saw-toothed edge where they are large)"""
    T = c.P.reshape(-1, 3, 3)
    d = (T[:, :, axis] if isinstance(axis, int) else T @ np.asarray(axis, float)) - v    # an axis, or any plane normal
    cross = (d.max(axis=1) > 1e-5) & (d.min(axis=1) < -1e-5)
    if not cross.any():
        return
    A = [x.reshape(-1, 3, 3) for x in (c.P, c.N, c.C)]
    out = [[], [], []]
    for t in np.nonzero(cross)[0]:
        dd = d[t]
        sg = dd > 0
        lone = int(np.nonzero(sg == (sg.sum() == 1))[0][0])
        i, j, k = lone, (lone + 1) % 3, (lone + 2) % 3
        tj, tk = dd[i] / (dd[i] - dd[j]), dd[i] / (dd[i] - dd[k])
        for n, X in enumerate(A):
            a_, b_, c_ = X[t, i], X[t, j], X[t, k]
            ab, ac = a_ + (b_ - a_) * tj, a_ + (c_ - a_) * tk
            out[n].extend([a_, ab, ac, ab, b_, c_, ab, c_, ac])
    keep = np.repeat(~cross, 3)
    c.P = np.concatenate([c.P[keep], np.array(out[0])])
    c.N = np.concatenate([c.N[keep], np.array(out[1])])
    c.C = np.concatenate([c.C[keep], np.array(out[2])])


def islands(P, N=None):
    """for each triangle of a corner soup, the id of the connected piece of mesh it belongs to.
    With normals, corners join only where the surface is smooth across them: a shut line modelled as a
    crease in one welded shell (a bonnet that is part of the body mesh) then separates the panels."""
    key = np.round(P / 2e-4).astype(np.int64)
    if N is not None:
        key = np.concatenate([key, np.round(N * 20).astype(np.int64)], axis=1)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.ravel().reshape(-1, 3)
    parent = list(range(int(inv.max()) + 1))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for i, j, k in inv.tolist():
        ri, rj, rk = find(i), find(j), find(k)
        m = min(ri, rj, rk)
        parent[ri] = parent[rj] = parent[rk] = m
    return np.array([find(i) for i in inv[:, 0].tolist()])


def erase(chunks, recipe):
    """recipe "erase": [{"names": regex, "x": [a, b], "y": [a, b], "z": [a, b], "fill": 0}, ...] (game space). Whole
    connected pieces lying inside a box are removed: raised lettering and badges modelled on a panel."""
    for box in recipe.get('erase', []):
        rx = re.compile(box['names'], re.I) if box.get('names') else None
        lo = np.array([box.get(a, [-1e9, 1e9])[0] for a in 'xyz'])
        hi = np.array([box.get(a, [-1e9, 1e9])[1] for a in 'xyz'])
        gone = 0
        for c in chunks:
            if (rx and not rx.search(c.name)) or not len(c.P):
                continue
            if (c.P.max(axis=0) < lo).any() or (c.P.min(axis=0) > hi).any():
                continue
            T = c.P.reshape(-1, 3, 3)
            keep = np.ones(len(T), bool)
            if box.get('cut'):
                # "cut": every triangle wholly inside the box goes, whatever it is joined to (an emblem welded into a grille)
                keep = ~((T >= lo) & (T <= hi)).all(axis=(1, 2))
            else:
                ids = islands(c.P)
                for i in np.unique(ids):
                    q = T[ids == i].reshape(-1, 3)
                    if (q.min(axis=0) >= lo).all() and (q.max(axis=0) <= hi).all() and ((q.max(axis=0) - q.min(axis=0)) >= box.get('fill', 0) * (hi - lo)).all():
                        keep[ids == i] = False
            if not keep.all():
                gone += int((~keep).sum())
                k3 = np.repeat(keep, 3)
                c.P, c.N, c.C = c.P[k3], c.N[k3], c.C[k3]
        log(f'  erased {gone} tris in {box}')
    chunks[:] = [c for c in chunks if len(c.P)]


def assign(chunks, recipe):
    """recipe "assign": [{"names": regex, "x": .., "y": .., "z": .., "role": "head", "mirror": true, "facing": 0.6}, ...] (game
    space). Whole connected pieces inside a box take a role: the lit modules of a lamp unit that has no glow map.
    With "part" instead of (or as well as) "role" they join an opening panel: a vent that sits in a bonnet.
    With "tag" their name gains "/tag", for a panel's "not" to match."""
    boxes = []
    for b in recipe.get('assign', []):
        boxes.append(b)
        if b.get('mirror'):
            boxes.append({**b, 'x': [-b['x'][1], -b['x'][0]]})
    for box in boxes:
        rx = re.compile(box['names'], re.I) if box.get('names') else None
        lo = np.array([box.get(a, [-1e9, 1e9])[0] for a in 'xyz'])
        hi = np.array([box.get(a, [-1e9, 1e9])[1] for a in 'xyz'])
        role, n = box.get('role'), 0
        for c in list(chunks):
            if (rx and not rx.search(c.name)) or not len(c.P) or c.role == role or c.part:
                continue
            if (c.P.max(axis=0) < lo).any() or (c.P.min(axis=0) > hi).any():
                continue
            ids = islands(c.P)
            T = c.P.reshape(-1, 3, 3)
            pick = np.zeros(len(T), bool)
            for i in np.unique(ids):
                q = T[ids == i].reshape(-1, 3)
                if (q.min(axis=0) >= lo).all() and (q.max(axis=0) <= hi).all():
                    pick[ids == i] = True
            if 'facing' in box:
                # of those pieces, only the faces that look along the car (lenses), not the bodies behind them
                nz = c.N.reshape(-1, 3, 3)[:, :, 2].mean(axis=1)
                pick &= (nz * np.sign(lo[2] + hi[2]) >= box['facing'])
            if pick.any():
                k = c.take(np.repeat(pick, 3))
                k.role = role or c.role
                k.part = box.get('part', k.part)
                if box.get('tag'):
                    k.name += '/' + box['tag']  # so a panel's "not" can leave these pieces out
                if role in LAMP:
                    k.C = np.tile(np.array(LAMP[role], float), (len(k.P), 1))
                k3 = np.repeat(~pick, 3)
                c.P, c.N, c.C = c.P[k3], c.N[k3], c.C[k3]
                chunks.append(k)
                n += int(pick.sum())
        log(f'  assigned {n} tris to {role or box.get("part")} in {box}')


def plates(recipe):
    """recipe "plates": [{"x": [a, b], "y": h, "z": [c, d], "color": "#rrggbb"}, ...] (game space). A flat piece of
    cabin floor where the source's own is missing or torn: a van's load floor."""
    out = []
    for i, b in enumerate(recipe.get('plates', [])):
        (x0, x1) = b['x']
        c = Chunk()
        c.name, c.role, c.part, c.opts = f'plate{i}', b.get('role', 'interior'), b.get('part', ''), {}
        if isinstance(b['z'], (int, float)):  # upright, across the car: the step up to a load floor ("y": [bottom, top])
            (y0, y1), z = b['y'], b['z']
            c.P = np.array([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y0, z), (x1, y1, z), (x0, y1, z)], float)
            c.N = np.tile(np.array((0.0, 0.0, -1.0)), (6, 1))
            if b.get('face', -1) > 0:  # facing forward: a blanking plate in a grille
                c.N = -c.N  # the corners above already wind that way
        elif isinstance(b['y'], (int, float)):
            y, (z0, z1) = b['y'], b['z']
            c.P = np.array([(x0, y, z0), (x0, y, z1), (x1, y, z1), (x0, y, z0), (x1, y, z1), (x1, y, z0)], float)
            c.N = np.tile(np.array((0.0, 1.0, 0.0)), (6, 1))
        else:  # sloped, facing up: a cover over a badge recess in a lid ("y": [height at z0, height at z1])
            (y0, y1), (z0, z1) = b['y'], b['z']
            c.P = np.array([(x0, y0, z0), (x0, y1, z1), (x1, y1, z1), (x0, y0, z0), (x1, y1, z1), (x1, y0, z0)], float)
            n = np.array((0.0, z1 - z0, y0 - y1))
            c.N = np.tile(n / np.linalg.norm(n), (6, 1))
        c.C = np.tile(np.array(hexcol(b.get('color', '#2a2b2d'))), (6, 1))
        out.append(c)
    return out


def flatten(chunks, recipe):
    """recipe "flatten": [{"names": regex, "x": .., "y": .., "z": ..}, ...] (game space). Lettering pressed into
    a panel shows only in its normals: inside a box they are replaced by a smooth fit across the box."""
    for box in recipe.get('flatten', []):
        rx = re.compile(box['names'], re.I) if box.get('names') else None
        lo = np.array([box.get(a, [-1e9, 1e9])[0] for a in 'xyz'])
        hi = np.array([box.get(a, [-1e9, 1e9])[1] for a in 'xyz'])
        n = 0
        for c in chunks:
            if (rx and not rx.search(c.name)) or not len(c.P):
                continue
            sel = ((c.P >= lo) & (c.P <= hi)).all(axis=1)
            if sel.sum() < 12:
                continue
            A = np.column_stack([np.ones(sel.sum()), c.P[sel, 0], c.P[sel, 1], c.P[sel, 0] ** 2, c.P[sel, 1] ** 2])
            fit = A @ np.linalg.lstsq(A, c.N[sel], rcond=None)[0]
            c.N[sel] = fit / np.maximum(np.linalg.norm(fit, axis=1, keepdims=True), 1e-9)
            n += int(sel.sum())
        log(f'  flattened {n} corners in {box}')


def recolour(chunks, recipe):
    """recipe "recolour": [{"names": regex, "x": .., "y": .., "z": .., "above": 0.4, "color": "#rrggbb"}, ...]
    (game space). Corners inside a box whose colour is brighter than "above" take the colour: lettering that
    exists only in a texture (an engine cover, a sill plate) is painted out."""
    for box in recipe.get('recolour', []):
        rx = re.compile(box['names'], re.I) if box.get('names') else None
        lo = np.array([box.get(a, [-1e9, 1e9])[0] for a in 'xyz'])
        hi = np.array([box.get(a, [-1e9, 1e9])[1] for a in 'xyz'])
        col, n = np.array(hexcol(box.get('color', '#0b0b0c'))), 0
        for c in chunks:
            if (rx and not rx.search(c.name)) or c.role in LAMP or c.role == 'paint':
                continue
            sel = ((c.P >= lo) & (c.P <= hi)).all(axis=1) & (c.C.min(axis=1) > box.get('above', 0.4))
            c.C[sel] = col
            n += int(sel.sum())
        log(f'  recoloured {n} corners in {box}')


def assign_panels(rest, recipe):
    """opening panels and the bays behind them, from the recipe's "panels" and "bays".
    A panel takes the pieces its "names" match, whole. Pieces that span the car (door glass, door
    cards, handles, lamps on a boot lid) are cut by triangle: those inside the box of the panel's
    own paint join it when their role is in "roles" (or their name matches "also").
    A bay ("bays": name -> pattern) is what shows with a panel open: it is kept out of the far levels.
    Returns each panel's hinge point: rear edge of a bonnet, front edge of a boot lid, front edge of a door."""
    pivots = {}
    panels, bays = recipe.get('panels', {}), recipe.get('bays', {})
    for c in rest:
        for part, rx in bays.items():
            if re.search(rx, c.name):
                c.part = part
    for part, spec in panels.items():
        rx = re.compile(spec['names'])
        own = [c for c in rest if not c.part and rx.search(c.name)]
        cut = []
        if spec.get('cut'):
            # a welded shell whose shut lines are only grooves: the panel is cut out of the named pieces along
            # an outline drawn on the car's side, "cut": [[z, y], ...], on the side "side" (1 is +X), outside "xmin"
            # ("cutNames": which of the named pieces are cut; the rest are picked whole or by "within")
            poly, side, xmin = np.array(spec['cut'], float), spec.get('side', 1), spec.get('xmin', 0.5)
            zlo, ylo, zhi, yhi = *poly.min(axis=0), *poly.max(axis=0)
            for c in own:
                if spec.get('cutNames') and not re.search(spec['cutNames'], c.name):
                    continue
                T = c.P.reshape(-1, 3, 3)
                near = ((T[:, :, 0] * side > xmin).all(axis=1) & (T[:, :, 2].max(axis=1) > zlo) & (T[:, :, 2].min(axis=1) < zhi)
                        & (T[:, :, 1].max(axis=1) > ylo) & (T[:, :, 1].min(axis=1) < yhi))
                if not near.any():
                    continue
                k = c.take(np.repeat(near, 3))
                keep = np.repeat(~near, 3)
                c.P, c.N, c.C = c.P[keep], c.N[keep], c.C[keep]
                for i in range(len(poly)):
                    (z0, y0), (z1, y1) = poly[i], poly[(i + 1) % len(poly)]
                    n = np.array([0, z1 - z0, -(y1 - y0)])
                    # only across the edge itself, not along the whole line it lies on
                    m = k.P.reshape(-1, 3, 3)
                    t = ((m[:, :, 2] - z0) * (z1 - z0) + (m[:, :, 1] - y0) * (y1 - y0)) / ((z1 - z0) ** 2 + (y1 - y0) ** 2)
                    seg = (t.max(axis=1) > -0.02) & (t.min(axis=1) < 1.02)
                    if seg.all():
                        clip_soup(k, n, n[1] * y0 + n[2] * z0)
                    elif seg.any():
                        e = k.take(np.repeat(seg, 3))
                        kp = np.repeat(~seg, 3)
                        k.P, k.N, k.C = k.P[kp], k.N[kp], k.C[kp]
                        clip_soup(e, n, n[1] * y0 + n[2] * z0)
                        k.P, k.N, k.C = np.concatenate([k.P, e.P]), np.concatenate([k.N, e.N]), np.concatenate([k.C, e.C])
                m = k.P.reshape(-1, 3, 3).mean(axis=1)
                z, y = m[:, 2], m[:, 1]
                ins = np.zeros(len(m), bool)
                for i in range(len(poly)):
                    (z0, y0), (z1, y1) = poly[i], poly[(i + 1) % len(poly)]
                    if y0 != y1:
                        ins ^= ((y0 > y) != (y1 > y)) & (z < (z1 - z0) * (y - y0) / (y1 - y0) + z0)
                out = k.take(np.repeat(~ins, 3))
                keep = np.repeat(ins, 3)
                k.P, k.N, k.C = k.P[keep], k.N[keep], k.C[keep]
                c.P, c.N, c.C = np.concatenate([c.P, out.P]), np.concatenate([c.N, out.N]), np.concatenate([c.C, out.C])
                if len(k.P):
                    rest.append(k)
                    cut.append(k)
        if spec.get('within'):
            # a merged shell: of the named pieces, only the separate islands of mesh that lie inside the box
            box, picked = spec['within'], []
            for c in own:
                if box.get('names') and not re.search(box['names'], c.name):
                    continue    # with a "cut", the box may name which of the pieces it picks islands from
                isl = islands(c.P, c.N if spec.get('smooth') else None)
                T = c.P.reshape(-1, 3, 3)
                ok = np.zeros(len(T), bool)
                for i in np.unique(isl):
                    q = T[isl == i].reshape(-1, 3)
                    lo, hi = q.min(axis=0), q.max(axis=0)
                    if 'x' in box and hi[0] - lo[0] < spec.get('fill', 0) * (box['x'][1] - box['x'][0]):
                        continue    # "fill": the panel spans this much of the box's width; smaller pieces inside it stay
                    if all(lo[k] >= box[ax][0] and hi[k] <= box[ax][1] for k, ax in enumerate('xyz') if ax in box):
                        ok |= isl == i
                if not ok.any():
                    continue
                if ok.all():
                    picked.append(c)
                    continue
                k = c.take(np.repeat(ok, 3))
                keep = np.repeat(~ok, 3)
                c.P, c.N, c.C = c.P[keep], c.N[keep], c.C[keep]
                rest.append(k)
                picked.append(k)
            own = picked + cut
        elif cut:
            own = cut
        skin = [c for c in (cut or own) if c.role == 'paint'] or own
        if not skin:
            log(f'  panel {part}: nothing matches')
            continue
        for c in own:
            c.part = part
            if os.environ.get('HW_DOORDBG'):
                log(f'    {part} owns {len(c.P)//3} {c.role} {c.name[-50:]} z {c.P[:,2].min():.2f}..{c.P[:,2].max():.2f} y {c.P[:,1].min():.2f}..{c.P[:,1].max():.2f}')
        P = np.concatenate([c.P for c in skin])
        lo, hi = P.min(axis=0), P.max(axis=0)
        door = part.startswith('door')
        roles, also, skip = set(spec.get('roles', [])), spec.get('also'), spec.get('not')
        if roles or also:
            side = 1 if lo[0] + hi[0] > 0 else -1
            inner = min(abs(lo[0]), abs(hi[0])) - spec.get('depth', 0.13)
            top = spec.get('top', hi[1])
            # along the car a panel takes what lies between its own ends; a van's cargo door is a slab across the
            # car, and takes everything through its thickness (its glass sits proud of the skin)
            zl, zh = (lo[2] - 0.06, hi[2] + 0.02) if part in ('trunkR', 'trunkL') else (lo[2] + 0.015, hi[2] - 0.015)
            if door and spec.get('profile'):
                nb = int((hi[1] - lo[1]) / 0.05) + 1
                prof = np.tile([np.inf, -np.inf], (nb, 1))
                pb = np.clip(((P[:, 1] - lo[1]) / 0.05).astype(int), 0, nb - 1)
                for i in range(nb):
                    z = P[pb == i, 2]
                    if len(z) > 1:
                        prof[i] = z.min(), z.max()
                # the notch is at the foot of the door: further up it is never narrower than below (a flat skin has
                # few vertices in a band, which would read as a narrow door)
                prof[:, 0], prof[:, 1] = np.minimum.accumulate(prof[:, 0]), np.maximum.accumulate(prof[:, 1])
                first = prof[np.isfinite(prof[:, 0])][0]
                prof[~np.isfinite(prof[:, 0])] = first
                if os.environ.get('HW_DOORDBG'):
                    log(f'    {part} profile from y {lo[1]:.2f}: ' + ' '.join(f'{a:.2f}' for a in prof[:, 0]))
            for c in list(rest):
                if c.part or (skip and re.search(skip, c.name)) or not (c.role in roles or (also and re.search(also, c.name))):
                    continue
                # only pieces that reach into the panel's box are cut, and cut cleanly along its edges
                clo, chi = c.P.min(axis=0), c.P.max(axis=0)
                if chi[2] < zl or clo[2] > zh or chi[1] < lo[1] or clo[1] > top or chi[0] < lo[0] - 0.3 or clo[0] > hi[0] + 0.3:
                    continue
                clip_soup(c, 2, zl)
                clip_soup(c, 2, zh)
                if door and spec.get('clean'):
                    # "clean": split triangles along the door's inner plane and its floor and top, so a coarse
                    # welded cabin does not leave shards on the open door
                    for yy in (spec.get('floor'), spec.get('top'), spec.get('belt')):
                        if yy is not None:
                            clip_soup(c, 1, yy)
                    # the inner plane leans in above the belt: shear it upright, cut, shear back
                    shear = lambda: np.maximum(0, c.P[:, 1] - spec.get('belt', hi[1])) * spec.get('lean', 0.55) * side
                    c.P[:, 0] += shear()
                    clip_soup(c, 0, side * inner)
                    c.P[:, 0] -= shear()
                if not door:
                    clip_soup(c, 0, lo[0] + spec.get('inset', 0))
                    clip_soup(c, 0, hi[0] - spec.get('inset', 0))
                m = c.P.reshape(-1, 3, 3).mean(axis=1)
                ok = (m[:, 2] > zl) & (m[:, 2] < zh) & (m[:, 1] > max(lo[1] + 0.03, spec.get('floor', -1e9))) & (m[:, 1] < top)
                if door:
                    # the glass leans in above the belt line: so does the box ("belt": where that starts, when the skin includes the window frame)
                    ok &= m[:, 0] * side > inner - np.maximum(0, m[:, 1] - spec.get('belt', hi[1])) * spec.get('lean', 0.55)
                    if spec.get('profile'):
                        # "profile": a rear door is notched round the wheel arch, so at each height it only takes
                        # what lies between the ends of its own skin there (or the arch lining swings with it)
                        band = np.clip(((m[:, 1] - lo[1]) / 0.05).astype(int), 0, len(prof) - 1)
                        ok &= (m[:, 2] > prof[band, 0] - 0.01) & (m[:, 2] < prof[band, 1] + 0.01)
                else:
                    ok &= (m[:, 0] > lo[0] + spec.get('inset', 0)) & (m[:, 0] < hi[0] - spec.get('inset', 0))
                    if spec.get('behind'):
                        # a sloping hatch: its box would swallow the load bay, so only what lies behind this
                        # line ([y, z] points, low to high) goes with it
                        ln = np.array(spec['behind'], float)
                        ok &= m[:, 2] < np.interp(m[:, 1], ln[:, 0], ln[:, 1])
                if not ok.any():
                    continue
                if ok.all():
                    c.part = part
                    continue
                k = c.take(np.repeat(ok, 3))
                k.part = part
                if os.environ.get('HW_DOORDBG'):
                    log(f'    {part} takes {int(ok.sum())} of {c.role} {c.name[-50:]} z {k.P[:,2].min():.2f}..{k.P[:,2].max():.2f} y {k.P[:,1].min():.2f}..{k.P[:,1].max():.2f}')
                keep = np.repeat(~ok, 3)
                c.P, c.N, c.C = c.P[keep], c.N[keep], c.C[keep]
                rest.append(k)
        if spec.get('inner', door):
            # a dark inner skin just inside the outer one, so the open door has a back ("inner": false for
            # a model whose doors are whole, with their own inner panels; "inner": true on a bonnet or boot
            # lid that is a bare outer skin, which would vanish seen from below)
            side = 1 if lo[0] + hi[0] > 0 else -1
            for c in skin:
                if spec.get('inner') == 'up':
                    # a lid that has its own inner frame: only its outer skin (the faces that look up) gets a back,
                    # or the frame's copy would come up through the skin
                    up = np.repeat(c.N.reshape(-1, 3, 3)[:, :, 1].mean(axis=1) > 0.25, 3)
                    if not up.any():
                        continue
                    c = c.take(up) if not up.all() else c
                    c.name = c.name.split('/take')[0]
                k = c.take(np.arange(len(c.P)).reshape(-1, 3)[:, ::-1].ravel())
                k.P = k.P - (np.array([side * 0.006, 0, 0]) if door else k.N * 0.006)
                k.N, k.C, k.role, k.part = -k.N, np.tile(np.array([0.004, 0.004, 0.005]), (len(k.P), 1)), 'trim', part
                k.name = c.name + '/inner'
                rest.append(k)
        if door:
            front = P[P[:, 2] > hi[2] - 0.06]
            pivots[part] = [round(float(np.median(front[:, 0])), 3), round(float((lo[1] + hi[1]) / 2), 3), round(float(hi[2]), 3)]
        elif part in ('trunkR', 'trunkL'):
            # one of a van's two cargo doors: hinged on its outer edge, at the corner of the body
            x = hi[0] if part == 'trunkR' else lo[0]
            edge = P[np.abs(P[:, 0] - x) < 0.06]
            pivots[part] = [round(float(x), 3), round(float((lo[1] + hi[1]) / 2), 3), round(float(np.median(edge[:, 2])), 3)]
        elif part == 'hood' and recipe.get('hoodHinge') == 'front':
            # a front lid hinged at the nose, opening from the windscreen side
            edge = P[P[:, 2] > hi[2] - 0.06]
            pivots[part] = [0, round(float(edge[:, 1].max()), 3), round(float(hi[2]), 3)]
        elif part == 'hood':
            edge = P[P[:, 2] < lo[2] + 0.06]
            pivots[part] = [0, round(float(edge[:, 1].max()), 3), round(float(lo[2]), 3)]
        else:
            edge = P[P[:, 2] > hi[2] - 0.06]
            pivots[part] = [0, round(float(edge[:, 1].max()), 3), round(float(hi[2]), 3)]
        if os.environ.get('HW_PARTS'):
            for c in rest:
                if c.part == part:
                    log(f'    {part} {c.role:9} {len(c.P) // 3:6} rgb {np.round(c.C.mean(axis=0), 2)} {c.name[:60]}')
        n = sum(len(c.P) // 3 for c in rest if c.part == part)
        log(f'  panel {part}: {n} tris, hinge {pivots[part]}')
    for part in bays:
        log(f'  bay {part}: {sum(len(c.P) // 3 for c in rest if c.part == part)} tris')
    return pivots


def tub(rest, panel, name, info):
    """a model with nothing under its bonnet or boot lid: a dark lined well under the opening (the recipe's "tubs"),
    narrower than the wheel wells so the lid does not open onto the arches and the road"""
    P = [c.P for c in rest if c.part == panel and c.role == 'paint']
    if not P:
        return None
    P = np.concatenate(P)
    lo, hi = P.min(axis=0), P.max(axis=0)
    well = min(abs(w['c'][0]) - 0.27 for w in info.values())
    hx = min((hi[0] - lo[0]) / 2 - 0.07, well)
    z0, z1, top, y0 = lo[2] + 0.07, hi[2] - 0.07, lo[1] - 0.02, max(0.24, lo[1] - 0.42)
    tris, nors, cols = [], [], []

    def quad(a, b, c, d, n, col):
        tris.extend((a, b, c, a, c, d, c, b, a, d, c, a))
        nors.extend([n] * 6 + [tuple(-x for x in n)] * 6)
        cols.extend([col] * 12)

    felt, dark = (0.018, 0.018, 0.02), (0.006, 0.006, 0.007)
    quad((-hx, y0, z0), (hx, y0, z0), (hx, y0, z1), (-hx, y0, z1), (0, 1, 0), felt)
    for sx in (-1, 1):
        quad((sx * hx, y0, z0), (sx * hx, top, z0), (sx * hx, top, z1), (sx * hx, y0, z1), (-sx, 0, 0), dark)
    for z, n in ((z0, 1), (z1, -1)):
        quad((-hx, y0, z), (hx, y0, z), (hx, top, z), (-hx, top, z), (0, 0, n), dark)
    # ribs pressed into the floor, so it does not read as a bare sheet
    for i in range(1, 6):
        z = z0 + (z1 - z0) * i / 6
        quad((-hx * 0.86, y0 + 0.012, z - 0.02), (hx * 0.86, y0 + 0.012, z - 0.02), (hx * 0.86, y0 + 0.012, z + 0.02), (-hx * 0.86, y0 + 0.012, z + 0.02), (0, 1, 0), (0.03, 0.03, 0.033))
    c = Chunk()
    c.name, c.role, c.part, c.opts = name + '/tub', 'trim', name, {}
    c.P, c.N, c.C = np.array(tris, float), np.array(nors, float), np.array(cols, float)
    return c


def liners(info, dims):
    """what a show model leaves open: dark wheel-well liners and a flat underbody, so nothing shows through the arches"""
    tris, nors = [], []

    def quad(a, b, c, d, n):
        for t in ((a, b, c), (a, c, d), (c, b, a), (d, c, a)):  # both faces
            tris.extend(t)
        nors.extend([n] * 6 + [tuple(-x for x in n)] * 6)

    for (fx, fz), w in info.items():
        cx, cy, cz = w['c']
        r = w['r'] + 0.055
        x0, x1 = fx * (abs(cx) - 0.24), fx * (abs(cx) + w['w'] * 0.28)
        seg = 14
        ang = [math.radians(-12 + 204 * i / seg) for i in range(seg + 1)]
        for i in range(seg):
            a0, a1 = ang[i], ang[i + 1]
            p0 = (cy + r * math.sin(a0), cz + r * math.cos(a0)); p1 = (cy + r * math.sin(a1), cz + r * math.cos(a1))
            am = (a0 + a1) / 2
            quad((x0, *p0), (x1, *p0), (x1, *p1), (x0, *p1), (0, -math.sin(am), -math.cos(am)))
            # inboard wall of the well
            quad((x0, cy, cz), (x0, *p0), (x0, *p1), (x0, cy, cz), (fx * -1.0, 0, 0))
    # underbody between the wheels
    hw = dims['track'] / 2 - 0.2
    y, hl = dims['sill'] + 0.035, dims['length'] / 2 - 0.22
    quad((-hw, y, -hl), (hw, y, -hl), (hw, y, hl), (-hw, y, hl), (0, -1, 0))
    c = Chunk()
    c.name, c.role, c.part, c.opts = 'liners', 'trim', '', {}
    c.P, c.N = np.array(tris, float), np.array(nors, float)
    c.C = np.tile(np.array((0.004, 0.004, 0.005)), (len(c.P), 1))
    return c


def far_wheel(r, w, rim=0.66):
    """the wheel far away: a plain drum with a rim-coloured face (a decimated spoked wheel is only shards)"""
    P, N, C = [], [], []
    seg, hw, rr = 14, w / 2, r * rim
    tyre, face = FLAT['tyre'], FLAT['rim']

    def tri(a, b, c, n, col):
        P.extend((a, b, c)); N.extend((n, n, n)); C.extend((col, col, col))

    for i in range(seg):
        a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
        c0, s0, c1, s1 = math.cos(a0), math.sin(a0), math.cos(a1), math.sin(a1)
        am = (a0 + a1) / 2
        n = (0, math.cos(am), math.sin(am))
        # tread
        tri((-hw, r * c0, r * s0), (hw, r * c1, r * s1), (hw, r * c0, r * s0), n, tyre)
        tri((-hw, r * c0, r * s0), (-hw, r * c1, r * s1), (hw, r * c1, r * s1), n, tyre)
        for sx in (1, -1):
            x = sx * hw
            ring = [(x, r * c0, r * s0), (x, r * c1, r * s1), (x, rr * c1, rr * s1), (x, rr * c0, rr * s0)]
            disc = [(x, rr * c0, rr * s0), (x, rr * c1, rr * s1), (x, 0, 0)]
            if sx < 0:
                ring, disc = ring[::-1], disc[::-1]
            tri(ring[0], ring[2], ring[1], (sx, 0, 0), tyre); tri(ring[0], ring[3], ring[2], (sx, 0, 0), tyre)
            tri(disc[0], disc[2], disc[1], (sx, 0, 0), face if sx > 0 else tyre)
    return np.array(P, float), np.array(N, float), np.array(C, float)


def weld(P, C):
    """corner soup -> unique positions and faces (for decimation)"""
    q = np.round(P / 2e-4).astype(np.int64)
    _, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    F = inv.reshape(-1, 3)
    ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])
    return P[first], F[ok], C.reshape(-1, 3, 3)[ok]


def decimate(P, C, target, angle=38):
    """reduce a corner soup to about `target` triangles in Blender; returns soup with fresh normals"""
    V, F, FC = weld(P, C)
    # faces stored twice (a game's two-sided panels) cannot be collapsed: thin one copy, and if the copies
    # faced opposite ways give the result its back faces again
    two = False
    key = np.sort(F, axis=1)
    _, first, inv, cnt = np.unique(key, axis=0, return_index=True, return_inverse=True, return_counts=True)
    if len(first) < 0.9 * len(F):
        def parity(f):
            a = np.argmin(f, axis=1)
            return np.take_along_axis(f, ((a + 1) % 3)[:, None], axis=1)[:, 0] < np.take_along_axis(f, ((a + 2) % 3)[:, None], axis=1)[:, 0]
        par = parity(F)
        two = np.mean(par != par[first][inv.ravel()]) > 0.15
        keep = np.sort(first)
        F, FC = F[keep], FC[keep]
        if two:
            target = max(12, target // 2)
    me = bpy.data.meshes.new('tmp')
    me.vertices.add(len(V)); me.vertices.foreach_set('co', V.astype(np.float32).ravel())
    me.loops.add(len(F) * 3); me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel())
    me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(0, len(F) * 3, 3, dtype=np.int32))
    me.polygons.foreach_set('loop_total', np.full(len(F), 3, np.int32))
    me.update(calc_edges=True)
    ca = me.color_attributes.new('col', 'FLOAT_COLOR', 'CORNER')
    rgba = np.concatenate([FC.reshape(-1, 3), np.ones((len(F) * 3, 1))], axis=1).astype(np.float32)
    ca.data.foreach_set('color', rgba.ravel())
    ob = bpy.data.objects.new('tmp', me)
    bpy.context.scene.collection.objects.link(ob)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    ratio = target / max(1, len(F))
    if ratio < 1:
        # edges shared by three or more faces (stacked or intersecting sheets) stall the collapse: part them first
        import bmesh
        bm = bmesh.new(); bm.from_mesh(me)
        bad = [e for e in bm.edges if len(e.link_faces) > 2]
        if bad:
            bmesh.ops.split_edges(bm, edges=bad)
            bm.to_mesh(me); me.update()
        bm.free()
        md = ob.modifiers.new('d', 'DECIMATE')
        md.ratio = max(ratio, 0.002)
        md.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='d')
    me = ob.data
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.set_sharp_from_angle(angle=math.radians(angle))
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3).astype(np.float64)
    tv = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('vertices', tv)
    tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('loops', tl)
    cn = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', cn); cn = cn.reshape(-1, 3)
    cc = np.empty(len(me.loops) * 4, np.float32); me.color_attributes['col'].data.foreach_get('color', cc); cc = cc.reshape(-1, 4)
    out = co[tv], cn[tl].astype(np.float64), cc[tl][:, :3].astype(np.float64)
    if two:
        flip = np.arange(nt * 3).reshape(-1, 3)[:, ::-1].ravel()
        out = tuple(np.concatenate([a, (-a if i == 1 else a)[flip]]) for i, a in enumerate(out))
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return out


def area(P):
    t = P.reshape(-1, 3, 3)
    return float(np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1).sum() / 2)


def build_layer(chunks, budget, min_piece):
    """merge chunks into one corner soup (P, N, C) within a triangle budget.
    Each piece is thinned on its own, to a share of the budget set by its surface area: a roof panel
    keeps its shape however many triangles a headlamp's insides have, and colours do not bleed
    between pieces."""
    use = []
    for c in chunks:
        d = np.linalg.norm(c.P.max(axis=0) - c.P.min(axis=0))
        if d >= min_piece or c.role in LAMP:
            use.append((c, d))
    if not use:
        return None
    total = sum(len(c.P) // 3 for c, _ in use)
    parts = []
    if total <= budget:
        for c, _ in use:
            cap = c.opts.get('max')
            parts.append(decimate(c.P, c.C, cap) if cap and len(c.P) // 3 > cap else (c.P, c.N, c.C))
    else:
        areas = [area(c.P) for c, _ in use]
        # a piece's worth: its area, but no more than a flat sheet of its bounding size would have
        # (folded-up detail like a grille mesh or a lamp's insides should not outweigh a door)
        worth = [min(a, 2.5 * d * d) for a, (c, d) in zip(areas, use)]
        left, wsum = budget, sum(worth) or 1.0
        for (c, d), w in sorted(zip(use, worth), key=lambda x: -x[1]):
            n = len(c.P) // 3
            share = int(left * w / wsum) if wsum > 0 else 0
            cap = c.opts.get('max')
            if cap:
                share = min(share, cap)
            wsum -= w
            if n <= share:
                parts.append((c.P, c.N, c.C))
                left -= n
                continue
            if share < 12:
                if d < 0.5 and c.role not in LAMP:
                    continue  # too small to be worth a handful of triangles here
                share = 12
            r = decimate(c.P, c.C, share)
            parts.append(r)
            left = max(0, left - len(r[0]) // 3)
    if not parts:
        return None
    return tuple(np.concatenate([q[i] for q in parts]) for i in range(3))


def index(P, N, C):
    """corner soup -> indexed vertices (position, int8 normal, 8-bit sRGB colour)"""
    n8 = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    srgb = np.where(C <= 0.0031308, C * 12.92, 1.055 * np.power(np.maximum(C, 1e-9), 1 / 2.4) - 0.055)
    c8 = np.clip(np.round(srgb * 255), 0, 255).astype(np.uint8)
    key = np.concatenate([np.round(P / 1e-4).astype(np.int64), n8.astype(np.int64), c8.astype(np.int64)], axis=1)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return P[first].astype(np.float32), n8[first], c8[first], inv.astype(np.uint32).ravel()


def write_glb(path, meshes, extras):
    """meshes: [(name, P, n8, c8, idx)] -> a GLB with one node per mesh and no materials.
    Normals are int8 and colours sRGB bytes; the game's loader turns both into float attributes."""
    buf = bytearray()
    views, accs, gm, nodes = [], [], [], []

    def view(data, target):
        while len(buf) % 4:
            buf.append(0)
        views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(data), 'target': target})
        buf.extend(data)
        return len(views) - 1

    for name, P, n8, c8, idx in meshes:
        n4 = np.zeros((len(n8), 4), np.int8); n4[:, :3] = n8
        c4 = np.full((len(c8), 4), 255, np.uint8); c4[:, :3] = c8
        small = len(P) < 65536
        iv = view(idx.astype(np.uint16 if small else np.uint32).tobytes(), 34963)
        pv, nv, cv = view(P.tobytes(), 34962), view(n4.tobytes(), 34962), view(c4.tobytes(), 34962)
        views[nv]['byteStride'] = 4
        a = len(accs)
        accs += [
            {'bufferView': iv, 'componentType': 5123 if small else 5125, 'count': int(len(idx)), 'type': 'SCALAR'},
            {'bufferView': pv, 'componentType': 5126, 'count': len(P), 'type': 'VEC3', 'min': P.min(axis=0).tolist(), 'max': P.max(axis=0).tolist()},
            {'bufferView': nv, 'componentType': 5120, 'normalized': True, 'count': len(P), 'type': 'VEC3'},
            {'bufferView': cv, 'componentType': 5121, 'normalized': True, 'count': len(P), 'type': 'VEC4'},
        ]
        gm.append({'name': name, 'primitives': [{'attributes': {'POSITION': a + 1, 'NORMAL': a + 2, 'COLOR_0': a + 3}, 'indices': a}]})
        nodes.append({'name': name, 'mesh': len(gm) - 1})
    while len(buf) % 4:
        buf.append(0)
    doc = {'asset': {'version': '2.0', 'generator': 'heatwave build_vehicles'}, 'extensionsUsed': ['KHR_mesh_quantization'],
           'extensionsRequired': ['KHR_mesh_quantization'], 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes))), 'extras': extras}],
           'nodes': nodes, 'meshes': gm, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(buf)}]}
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(buf)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack('<II', len(buf), 0x004E4942))
        f.write(buf)


def measure(rest, info):
    """the dimensions the game needs (CarShape), read off the mesh"""
    paint = np.concatenate([c.P for c in rest if c.role == 'paint'])
    glass = [c.P for c in rest if c.role == 'glass']
    glass = np.concatenate(glass) if glass else paint[paint[:, 1] > np.percentile(paint[:, 1], 80)]
    r3 = lambda v: round(float(v), 3)
    top = paint[:, 1].max()
    cab = glass[glass[:, 1] > top * 0.6]  # lamp covers are glass too, and sit lower
    glass = cab if len(cab) > 30 else glass
    roof = max(top, float(cab[:, 1].max())) if len(cab) > 30 else top  # a glass canopy is the roof
    ext = np.concatenate([c.P[:, 2] for c in rest if c.role == 'paint' or c.opts.get('extent')])
    L = ext.max() - ext.min()
    low = paint[paint[:, 1] < top * 0.62]  # under the mirrors
    width = 2 * np.percentile(np.abs(low[:, 0]), 99.8)

    def top_at(z, half=0.06, xmax=0.35):
        sel = (np.abs(paint[:, 2] - z) < half) & (np.abs(paint[:, 0]) < xmax)
        return float(paint[sel, 1].max()) if sel.any() else float(top * 0.6)

    fa = (info[(1, 1)]['c'][2] + info[(-1, 1)]['c'][2]) / 2
    ra = (info[(1, -1)]['c'][2] + info[(-1, -1)]['c'][2]) / 2
    tf = info[(1, 1)]['c'][0] - info[(-1, 1)]['c'][0]
    tr = info[(1, -1)]['c'][0] - info[(-1, -1)]['c'][0]
    gz1, gz0 = glass[:, 2].max(), glass[:, 2].min()
    high = glass[glass[:, 1] > glass[:, 1].max() - 0.06]
    side = glass[np.abs(glass[:, 0]) > np.percentile(np.abs(glass[:, 0]), 70)]
    mid = np.abs(paint[:, 2]) < 0.3
    return {
        'length': r3(L), 'width': r3(width), 'height': r3(roof),
        'frontAxle': r3(fa), 'rearAxle': r3(ra), 'track': r3((tf + tr) / 2), 'trackFront': r3(tf), 'trackRear': r3(tr),
        'wheelR': r3(np.mean([i['r'] for i in info.values()])), 'wheelRFront': r3(info[(1, 1)]['r']), 'wheelRRear': r3(info[(1, -1)]['r']),
        'tyreWidth': r3(info[(1, 1)]['w']), 'tyreWidthRear': r3(info[(1, -1)]['w']),
        'roof': r3(roof), 'belt': r3(np.percentile(side[:, 1], 4)), 'sill': r3(paint[mid, 1].min()),
        'hood': r3(top_at(fa)), 'deck': r3(top_at(ra)),
        'nose': r3(top_at(paint[:, 2].max() - 0.12, 0.12)), 'tail': r3(top_at(paint[:, 2].min() + 0.12, 0.12)),
        'cabinFront': r3(gz1), 'cabinRear': r3(gz0),
        'windshield': r3(gz1 - high[:, 2].max()), 'fastback': r3(high[:, 2].min() - gz0),
        'roofWidth': r3(min(0.9, 2 * np.percentile(np.abs(high[:, 0]), 98) / width)),
    }


def lamps(rest):
    """centre of each lamp group on the +X side, for the headlight beam and effects"""
    out = {}
    for role in ('head', 'tail'):
        ps = [c.P for c in rest if c.role == role]
        if ps:
            p = np.concatenate(ps)
            p = p[p[:, 0] > 0]
            if len(p):
                out[role] = [round(float(v), 3) for v in (p.min(axis=0) + p.max(axis=0)) / 2]
    return out


def steering(rest):
    """steering wheel pivot and the rim's axis (pointing at the driver), from the rim's own plane"""
    ps = [c.P for c in rest if c.role == 'swheel']
    if not ps:
        return None
    p = np.concatenate(ps)
    c = (p.min(axis=0) + p.max(axis=0)) / 2
    w, v = np.linalg.eigh(np.cov((p - c).T))
    ax = v[:, 0] * (1 if v[2, 0] < 0 else -1)
    return {'pos': [round(float(x), 3) for x in c], 'axis': [round(float(x), 4) for x in ax]}


def screen_patch(rest, recipe):
    """the centre display, from the recipe's "screen", as a small grid of points lying on the cabin's own surface.
    Either "names" (pieces that are the display: the rectangle is their outline) or "at" [x, y, z] with "width",
    "height", "turn" (towards the driver, rad) and "lean" (tilted back, rad). Each grid point is dropped onto the
    modelled dashboard along the display's normal, so the image follows the real panel instead of floating near it."""
    spec = recipe.get('screen')
    if not spec:
        return None
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    solid = [c for c in rest if c.role in ('interior', 'trim', 'chrome') and not c.part]
    if spec.get('names'):
        rx = re.compile(spec['names'])
        pts = np.concatenate([c.P for c in rest if rx.search(c.name)])
        mean = pts.mean(axis=0)
        w, v = np.linalg.eigh(np.cov((pts - mean).T))
        n = v[:, 0] * (-1 if v[2, 0] > 0 else 1)  # facing the cabin (-Z)
    else:
        turn, lean = spec.get('turn', 0), spec.get('lean', 0)
        n = np.array([np.sin(turn) * np.cos(lean), np.sin(lean), -np.cos(turn) * np.cos(lean)])
        mean = np.array(spec['at'], dtype=float)
    right = np.cross([0, 1, 0], n)  # the viewer's right (towards -X for a display facing straight back)
    right /= np.linalg.norm(right)
    up = np.cross(n, right)
    if spec.get('names'):
        a, b = (pts - mean) @ right, (pts - mean) @ up
        ins = spec.get('inset', 0)
        a0, a1, b0, b1 = a.min() + ins, a.max() - ins, b.min() + ins, b.max() - ins
        if 'span' in spec:  # part of the outline, as fractions [left, right] of its width
            a0, a1 = a0 + (a1 - a0) * spec['span'][0], a0 + (a1 - a0) * spec['span'][1]
    else:
        a0, a1, b0, b1 = -spec['width'] / 2, spec['width'] / 2, -spec['height'] / 2, spec['height'] / 2
    P = np.concatenate([c.P for c in solid])
    tree = BVHTree.FromPolygons([Vector(q) for q in P], [(i, i + 1, i + 2) for i in range(0, len(P), 3)])
    cols, rows, reach, lift = 13, 7, spec.get('reach', 0.05), 0.0015
    out, hits, depth = [], 0, []
    for j in range(rows):
        for i in range(cols):
            q = mean + right * (a0 + (a1 - a0) * i / (cols - 1)) + up * (b0 + (b1 - b0) * j / (rows - 1))
            h = tree.ray_cast(Vector(q + n * reach), Vector(-n), reach * 2)
            d = (reach - h[3]) if h[0] is not None else None
            depth.append(d)
            hits += d is not None
    # a point that missed, or fell through a gap to something far behind, takes the middle depth of the rest
    known = sorted(d for d in depth if d is not None)
    mid = known[len(known) // 2] if known else 0.0
    k = 0
    for j in range(rows):
        for i in range(cols):
            q = mean + right * (a0 + (a1 - a0) * i / (cols - 1)) + up * (b0 + (b1 - b0) * j / (rows - 1))
            d = depth[k]
            k += 1
            if d is None or abs(d - mid) > spec.get('relief', 0.012):
                d = mid
            out.extend(r3(x) for x in (q + n * (d + lift)))
    log(f'  screen: {a1 - a0:.3f} x {b1 - b0:.3f} m at {[r3(x) for x in mean]}, normal {[r3(x) for x in n]}, {hits}/{cols * rows} points on the panel, surface {mid * 1000:+.1f} mm from the given plane')
    return {'cols': cols, 'rows': rows, 'points': out, 'aspect': r3((a1 - a0) / (b1 - b0))}


def build(cid):
    recipe = json.load(open(os.path.join(RECIPES, cid + '.json'), encoding='utf-8'))
    src = recipe['source'] if os.path.isabs(recipe['source']) else os.path.join(SRC, recipe['source'])
    if not os.path.exists(src):
        log(f'{cid}: source missing ({src}); skipped')
        return False
    log(f'{cid}: {src}')
    open_source(src)
    chunks = gather(recipe)
    scale = to_game_space(chunks, recipe)
    erase(chunks, recipe)
    assign(chunks, recipe)
    chunks = [c for c in chunks if len(c.P)]  # an erase or assign box can take a whole chunk
    press(chunks, recipe)
    chunks += plates(recipe)
    flatten(chunks, recipe)
    recolour(chunks, recipe)
    if recipe.get('tyreRing'):
        ring_tyres(chunks, recipe['tyreRing'])
    rest, wheel, info = split_wheels(chunks)
    if recipe.get('hubCap'):
        hub_cap(wheel, recipe['hubCap'], recipe.get('hubCapColor'))
    dims = measure(rest, info)
    for c in rest:
        if c.role in LAMP:
            log(f'  lamp {c.role:9} z {c.P[:, 2].min():6.2f}..{c.P[:, 2].max():5.2f}  {c.name}')
    if LOCAL:
        sources = local_vehicle.components(rest, recipe)
    pivots = assign_panels(rest, recipe)
    bays = set(recipe.get('bays', {})) | set(recipe.get('tubs', []))
    for name in recipe.get('tubs', []):
        t = tub(rest, 'hood' if name == 'bay' else 'trunk', name, info)
        if t:
            rest.append(t)
    if recipe.get('liners', True):
        rest.append(liners(info, dims))
    sw = steering(rest)
    if sw:
        for c in rest:
            if c.role == 'swheel':
                c.P = c.P - np.array(sw['pos'])
    meshes, tris = [], [dict(), dict(), dict()]
    parts = sorted({c.part for c in rest})
    for lod in range(3):
        for part in parts:
            if part and lod > 0:
                continue  # opening parts exist only up close; further out they are part of the body
            for layer in BODY_LAYERS:
                if layer not in BUDGET[lod]:
                    continue
                cs = [c for c in rest if ROLE_LAYER[c.role] == layer and (c.part == part or (lod > 0 and c.part not in bays)) and not (lod == 2 and c.name == 'liners')
                      and not (lod > 0 and recipe.get('farInner') is False and c.name.endswith('/inner'))]
                if not cs:
                    continue
                base = recipe.get('budget', {}).get(layer, BUDGET[lod][layer]) if lod == 0 else BUDGET[lod][layer]
                share = base if not part else recipe.get('partBudget', {}).get(part, {}).get(layer, max(600, base // 6))
                r = build_layer(cs, share, MIN_PIECE[lod])
                if r is None:
                    continue
                if part in pivots:
                    r = (r[0] - np.array(pivots[part]), r[1], r[2])  # a panel's mesh is relative to its hinge
                P, n8, c8, idx = index(*r)
                name = f'{part + "." if part else ""}{layer}_lod{lod}'
                meshes.append((name, P, n8, c8, idx))
                tris[lod][name.split('_lod')[0]] = int(len(idx) // 3)
        cal = [c for c in wheel if c.role == 'caliper']
        if cal and lod == 0:
            P, n8, c8, idx = index(*build_layer(cal, 2500, 0))
            meshes.append(('caliper_lod0', P, n8, c8, idx))
            tris[0]['caliper'] = int(len(idx) // 3)
        spun = [c for c in wheel if c.role != 'caliper']
        if lod == 2:
            soup = far_wheel(dims['wheelR'], min(dims['tyreWidth'], dims['tyreWidthRear']))
        else:
            # the tyre keeps its own share, or a busy rim would take the budget and leave it lopsided
            tyre, metal = [c for c in spun if c.role == 'tyre'], [c for c in spun if c.role != 'tyre']
            n, mp = BUDGET[lod]['wheel'], MIN_PIECE[lod] * 0.4
            if tyre and metal:
                a, b = build_layer(tyre, int(n * 0.35), 0), build_layer(metal, int(n * 0.65), mp)
                soup = tuple(np.concatenate([a[i], b[i]]) for i in range(3)) if b else a
            else:
                soup = build_layer(spun, n, mp)
        P, n8, c8, idx = index(*soup)
        meshes.append((f'wheel_lod{lod}', P, n8, c8, idx))
        tris[lod]['wheel'] = int(len(idx) // 3)
    total = [sum(v for k, v in t.items() if k not in ('wheel', 'caliper')) + 4 * (t['wheel'] + t.get('caliper', 0)) for t in tris]
    manifest = {'id': cid, 'version': 1, 'dims': dims, 'scale': round(scale, 5), 'lamps': lamps(rest), 'steering': sw,
                'parts': [p for p in parts if p], 'tris': tris, 'trisTotal': total,
                'hasInterior': any(c.role == 'interior' for c in rest), 'credit': recipe.get('credit', {})}
    for k in ('seat', 'eye', 'dihedral', 'slide', 'outlets', 'engine', 'pivots', 'local', 'hoodHinge'):
        if k in recipe:
            manifest[k] = recipe[k]
    scr = screen_patch(rest, recipe)
    if scr:
        manifest['screen'] = scr
    if pivots:
        manifest['pivots'] = {**pivots, **recipe.get('pivots', {})}
        manifest['bays'] = sorted(bays)
    os.makedirs(OUT, exist_ok=True)
    if LOCAL:
        manifest['local'] = True
        manifest['wheelCentres'] = {('front' if z > 0 else 'rear') + ('R' if x > 0 else 'L'):
                                    v['c'].round(4).tolist() for (x, z), v in info.items()}
        report = os.path.join(ROOT, 'scripts', 'local', 'reports', 'cars')
        os.makedirs(report, exist_ok=True)
        with open(os.path.join(report, cid + '.components.json'), 'w', encoding='utf-8') as fp:
            json.dump(sources, fp, indent=1)
    write_glb(os.path.join(OUT, cid + '.glb'), meshes, {'id': cid})
    json.dump(manifest, open(os.path.join(OUT, cid + '.json'), 'w', encoding='utf-8'), indent=1)
    log(f'{cid}: {dims["length"]} x {dims["width"]} x {dims["height"]} m, wheelbase {round(dims["frontAxle"] - dims["rearAxle"], 3)}, '
        f'tris {total}, {os.path.getsize(os.path.join(OUT, cid + ".glb")) / 1e6:.2f} MB')
    return True


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    ids = [a for a in args if not a.startswith('-') and not a.endswith('.py')]
    if LOCAL and (not ids or not all(re.fullmatch('[a-z][a-z0-9_-]*', i) for i in ids)):
        raise SystemExit('Specify local car ids or run npm run assets:local')
    if not ids:
        ids = sorted(f[:-5] for f in os.listdir(RECIPES) if f.endswith('.json'))
    done = [i for i in ids if build(i)]
    log('built', done)
    sys.stdout.flush()
    os._exit(1 if LOCAL and len(done) != len(ids) else 0)  # bpy can crash on interpreter teardown after everything is written
