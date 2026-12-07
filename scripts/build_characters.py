"""Build Heatwave's people: realistic MakeHuman characters as compact, game-ready assets.

Runs in headless Blender (the `bpy` module) with the MPFB 2 extension installed and the CC0 MakeHuman
asset packs (system assets, skins 01-03, CC0 community clothes and hair) in MPFB's user data. See
docs/ARCHITECTURE.md (Characters) for the one-time tool setup.

    <venv with bpy 4.5>/python scripts/build_characters.py [id ...]

For each character in ROSTER it generates the body (phenotype, skin, eyes, brows, lashes, hair,
clothes) on MPFB's `game_engine` skeleton (Unreal mannequin bone names), applies the clothes' body
masks, then merges everything into ONE skinned mesh whose textures are packed into one atlas:

    public/chars/<id>.glb      the skinned mesh (no images, no animation)
    public/chars/<id>.jpg      colour atlas (clothes recoloured to the outfit, hair to its colour)
    public/chars/<id>_n.jpg    normal atlas (half size)
    public/chars/<id>_m.png    mask atlas (half size): R alpha, G roughness, B skin

so every person costs one draw call. Everything used is CC0 (see docs/ASSET_CREDITS.md).
"""
import bpy, os, sys, math, json
import numpy as np
import addon_utils

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'chars')

C, H = 'clothes/', 'hair/'
# outfit pieces: mhclo path under MPFB data, then how to colour it: None keeps the texture,
# ('mul', rgb) multiplies, ('re', rgb) recolours (keeps the texture's shading, replaces its hue)
POLO = C + 'cc_male_polo_shirt/Polo_t-shirt.mhclo'
SHIRT = C + 'cc_bth_shirt_white/Shirt_White.mhclo'
TEE = C + 'cc_t_shirt_basic_tucked/t_shirt_basic_tucked.mhclo'
LOOSE_TEE = C + 'cc_loosed_t_shirt/laced.mhclo'
TANK = C + 'cc_keyhole_tank_top/tank_keyhole_neck.mhclo'
CAMI = C + 'cc_camisole_top/camisole_top.mhclo'
TIEDYE = C + 'cc_tie_dye_shirt_for_females/tie_dye_shirt_female.mhclo'
HALTER = C + 'cc_butterfly_halter/butterfly_halter.mhclo'
JOG_TOP = C + 'cc_jogging_shirt_2/Jogging_Shirt_2.mhclo'
SPORTS_BRA = C + 'cc_sports_bra/Light_Sports_Bra.mhclo'
JSHORTS = C + 'cc_jean_shorts/jean_shorts.mhclo'
CARGO = C + 'cc_cargo_pants/cargo_pants.mhclo'
CASUAL = C + 'cc_casual_pants/Casual_Pants.mhclo'
JOG_PANTS = C + 'cc_jogging_pants_2/Jogging_Pants_2.mhclo'
TIGHTS = C + 'cc_sports_tights_1/Sports_Tights_1.mhclo'
JAMMERS = C + 'cc_jammers_swimsuit_3/jammers3.mhclo'
JEANS = C + 'cc_bootcut_jeans/jeans.mhclo'
TIER_SKIRT = C + 'cc_tiered_skirt_mini/tier_skirt_mini.mhclo'
MINI = C + 'cc_mini_skirt_01/mini_skirt_01.mhclo'
SUMMER = C + 'cc_summer_dress_one/summerdress.mhclo'
SHIFT = C + 'cc_shift_dress/dress_shift.mhclo'
HALTER_DRESS = C + 'cc_knee_length_halter_dress/dress_knee_halter.mhclo'
BIKINI_TOP = C + 'cc_bikini_a1_bra/bikini_a1_bra.mhclo'
BIKINI_SLIP = C + 'cc_bikini_a1_slip/bikini_a1_slip.mhclo'
ONEPIECE = C + 'cc_female_one_piece_swimsuit_2/f_one_piece_swimsuit_2.mhclo'
TBAR = C + 'cc_t_bar/tbar.mhclo'
FLATS = C + 'cc_flats/flats.mhclo'
LOAFERS = C + 'cc_men_s_loafers/shoes_loafers.mhclo'
CLOTH_SHOES = C + 'cc_mj_cloth_shoes/mj_shoes.mhclo'
BALLET = C + 'cc_ballet_flats/flats_ballet.mhclo'
GLASSES = C + "cc_sagerfrog_s_glasses_01/Sagerfrog's_Glasses_01.mhclo"
WATCH = C + 'cc_wristwatch/Wristwatch.mhclo'
SUIT_M = C + 'male_elegantsuit01/male_elegantsuit01.mhclo'
SUIT_F = C + 'female_elegantsuit01/female_elegantsuit01.mhclo'
CASUAL_M2 = C + 'male_casualsuit02/male_casualsuit02.mhclo'
CASUAL_M4 = C + 'male_casualsuit04/male_casualsuit04.mhclo'
CASUAL_M6 = C + 'male_casualsuit06/male_casualsuit06.mhclo'
CASUAL_F1 = C + 'female_casualsuit01/female_casualsuit01.mhclo'
SPORT_F = C + 'female_sportsuit01/female_sportsuit01.mhclo'
WORK = C + 'male_worksuit01/male_worksuit01.mhclo'
SHOES = [C + f'shoes0{i}/shoes0{i}.mhclo' for i in range(1, 7)]

# how garments stack, innermost first: a piece is fitted outside every lower piece it overlaps.
# Tops hang over bottoms, except the tucked tee, which goes under the trousers. Unlisted pieces
# (shoes, glasses, watches, one-piece suits) are not fitted.
LAYER = {TEE: 0, SPORTS_BRA: 0, BIKINI_TOP: 0, BIKINI_SLIP: 0, ONEPIECE: 0, TIGHTS: 0, JAMMERS: 0,
         CARGO: 1, CASUAL: 1, JOG_PANTS: 1, JEANS: 1, JSHORTS: 1, TIER_SKIRT: 1, MINI: 1,
         SHIRT: 2, POLO: 2, LOOSE_TEE: 2, TANK: 2, CAMI: 2, TIEDYE: 2, HALTER: 2, JOG_TOP: 2}
# accessories keep their own geometry (no subdivision)
ACCESSORY = {GLASSES, WATCH, FLATS, LOAFERS, CLOTH_SHOES, BALLET, TBAR, *SHOES}

def hair(name):
    for d in ('', 'cc_'):
        p = os.path.join(DATA, 'hair', name)
        if os.path.isdir(p):
            f = [x for x in os.listdir(p) if x.endswith('.mhclo')][0]
            return H + name + '/' + f
    raise SystemExit('no hair ' + name)

BLACK, DARK, BROWN, AUBURN, BLONDE, GREY, WHITE_H = (0.03, 0.025, 0.02), (0.07, 0.045, 0.03), (0.16, 0.1, 0.06), (0.28, 0.11, 0.05), (0.62, 0.48, 0.3), (0.46, 0.45, 0.43), (0.78, 0.77, 0.74)

def M(gender, age, muscle, weight, height, race, prop=0.5):
    """phenotype: gender 0 female .. 1 male, age 0.5 = 25 y, 0.75 = ~50, 0.9 = ~70"""
    return {'gender': gender, 'age': age, 'muscle': muscle, 'weight': weight, 'height': height, 'proportions': prop}, race

LAT = {'caucasian': 0.55, 'african': 0.25, 'asian': 0.2}
AFR = {'caucasian': 0.1, 'african': 0.85, 'asian': 0.05}
CAU = {'caucasian': 0.9, 'african': 0.05, 'asian': 0.05}
ASI = {'caucasian': 0.1, 'african': 0.05, 'asian': 0.85}

# id: phenotype, skin, hair (name, colour), brows, eyes, outfit [(mhclo, colour)], sex for the game
ROSTER = {
    # the player: early thirties, athletic, the established pink shirt and cream trousers, shades
    'player': dict(p=M(1.0, 0.6, 0.68, 0.52, 0.55, LAT), skin='middleage_caucasian_male', tan=(1.0, 0.86, 0.72), hair=('short02', DARK), brows='eyebrow010', eyes='brown',
                   wear=[(SHIRT, ('re', (0.95, 0.32, 0.52))), (CARGO, ('re', (0.86, 0.82, 0.72))), (LOAFERS, ('re', (0.32, 0.2, 0.12))), (GLASSES, ('mul', (0.25, 0.25, 0.25))), (WATCH, None)], atlas=4096),
    'jogger_m': dict(p=M(1.0, 0.52, 0.75, 0.42, 0.56, AFR), skin='young_african_male', hair=('short04', BLACK), brows='eyebrow006', eyes='brown',
                     wear=[(JOG_TOP, ('re', (0.1, 0.45, 0.75))), (JOG_PANTS, ('re', (0.12, 0.12, 0.14))), (SHOES[0], None)]),
    'beach_f': dict(p=M(0.0, 0.5, 0.5, 0.45, 0.5, CAU), skin='young_caucasian_female', tan=(1.0, 0.9, 0.8), hair=('cc_messy_bun', BLONDE), brows='eyebrow002', eyes='blue',
                    wear=[(BIKINI_TOP, ('flat', (0.95, 0.35, 0.3))), (BIKINI_SLIP, ('flat', (0.95, 0.35, 0.3))), (FLATS, ('re', (0.9, 0.85, 0.75)))]),
    'dress_f': dict(p=M(0.0, 0.68, 0.45, 0.6, 0.52, AFR), skin='middleage_african_female', hair=('afro01', BLACK), brows='eyebrow003', eyes='brown',
                    wear=[(SUMMER, ('re', (0.98, 0.7, 0.2))), (BALLET, ('re', (0.75, 0.55, 0.35)))]),
    'retiree_m': dict(p=M(1.0, 0.9, 0.4, 0.62, 0.45, CAU), skin='old_caucasian_male', hair=('short02', WHITE_H), brows='eyebrow011', eyes='grey',
                      wear=[(POLO, ('re', (0.55, 0.78, 0.92))), (CARGO, ('re', (0.75, 0.68, 0.52))), (LOAFERS, ('re', (0.35, 0.22, 0.13))), (GLASSES, None), (WATCH, None)]),
    'casual_m': dict(p=M(1.0, 0.62, 0.55, 0.5, 0.5, ASI), skin='middleage_asian_male', hair=('short01', BLACK), brows='eyebrow007', eyes='brown',
                     wear=[(TEE, ('re', (0.92, 0.92, 0.9))), (JEANS, None), (CLOTH_SHOES, ('re', (0.85, 0.85, 0.85)))]),
    'skirt_f': dict(p=M(0.0, 0.5, 0.45, 0.4, 0.55, ASI), skin='young_asian_female', hair=('long01', BLACK), brows='eyebrow001', eyes='brown',
                    wear=[(CAMI, ('re', (0.98, 0.95, 0.9))), (TIER_SKIRT, ('re', (0.2, 0.55, 0.6))), (BALLET, ('re', (0.9, 0.85, 0.8)))]),
    'swimmer_m': dict(p=M(1.0, 0.5, 0.8, 0.4, 0.55, CAU), skin='young_caucasian_male2', tan=(1.0, 0.85, 0.7), hair=('cc_male_short_hair', BROWN), brows='eyebrow008', eyes='green',
                      wear=[(JAMMERS, ('re', (0.1, 0.55, 0.65)))]),
    'business_f': dict(p=M(0.0, 0.68, 0.5, 0.48, 0.55, CAU), skin='middleage_caucasian_female', hair=('bob01', AUBURN), brows='eyebrow004', eyes='green',
                       wear=[(SUIT_F, None), (SHOES[3], None)]),
    'business_m': dict(p=M(1.0, 0.7, 0.5, 0.58, 0.52, AFR), skin='middleage_african_male', hair=('short03', BLACK), brows='eyebrow009', eyes='brown',
                       wear=[(SUIT_M, None), (SHOES[1], None), (WATCH, None)]),
    'runner_f': dict(p=M(0.0, 0.52, 0.65, 0.35, 0.55, AFR), skin='young_african_female', hair=('ponytail01', BLACK), brows='eyebrow005', eyes='brown',
                     wear=[(SPORTS_BRA, ('re', (0.95, 0.3, 0.6))), (TIGHTS, ('re', (0.1, 0.1, 0.12))), (SHOES[4], None)]),
    'tee_m': dict(p=M(1.0, 0.55, 0.55, 0.55, 0.55, LAT), skin='young_caucasian_male', tan=(0.96, 0.8, 0.64), hair=('cc_mhair02', BLACK), brows='eyebrow012', eyes='brown',
                  wear=[(LOOSE_TEE, ('re', (0.15, 0.55, 0.62))), (CARGO, ('re', (0.35, 0.38, 0.3))), (CLOTH_SHOES, ('re', (0.15, 0.15, 0.15)))]),
    'granny_f': dict(p=M(0.0, 0.92, 0.35, 0.65, 0.38, CAU), skin='old_caucasian_female', hair=('bob02', GREY), brows='eyebrow001', eyes='blue',
                     wear=[(SHIFT, ('re', (0.6, 0.85, 0.75))), (FLATS, ('re', (0.92, 0.9, 0.85))), (GLASSES, None)]),
    'elder_m': dict(p=M(1.0, 0.88, 0.45, 0.55, 0.5, AFR), skin='old_african_male', hair=('short04', GREY), brows='eyebrow011', eyes='brown',
                    wear=[(SHIRT, ('re', (0.97, 0.95, 0.88))), (CASUAL, ('re', (0.55, 0.5, 0.42))), (LOAFERS, ('re', (0.25, 0.15, 0.1)))]),
    'tiedye_f': dict(p=M(0.0, 0.62, 0.45, 0.5, 0.56, ASI), skin='middleage_asian_female', hair=('cc_blunt_bob', BLACK), brows='eyebrow002', eyes='brown',
                     wear=[(TIEDYE, None), (JSHORTS, None), (TBAR, ('re', (0.85, 0.7, 0.5)))]),
    'heavy_m': dict(p=M(1.0, 0.66, 0.4, 0.85, 0.52, CAU), skin='middleage_caucasian_male', hair=('short03', BROWN), brows='eyebrow010', eyes='blue',
                    wear=[(TEE, ('re', (0.2, 0.3, 0.55))), (CARGO, ('re', (0.6, 0.55, 0.45))), (SHOES[1], None)]),
    'swim_f': dict(p=M(0.0, 0.55, 0.5, 0.5, 0.58, LAT), skin='young_caucasian_female2', tan=(0.95, 0.8, 0.65), hair=('cc_hair_05', DARK), brows='eyebrow003', eyes='brown',
                   wear=[(ONEPIECE, ('re', (0.15, 0.6, 0.7))), (FLATS, ('re', (0.95, 0.5, 0.4)))]),
    'worker_m': dict(p=M(1.0, 0.64, 0.7, 0.6, 0.52, LAT), skin='young_caucasian_male', tan=(0.92, 0.76, 0.6), hair=('short02', BLACK), brows='eyebrow006', eyes='brown',
                     wear=[(WORK, None), (SHOES[2], None)]),
}

KIND_ROUGH = {'body': 0.55, 'eyes': 0.12, 'brows': 0.8, 'lashes': 0.8, 'hair': 0.72, 'clothes': 0.82, 'teeth': 0.55, 'tongue': 0.5, 'cavity': 0.95}
# teeth, tongue and the mouth cavity share one atlas tile: (u, v, width, height) inside it
MOUTH_TILE = {'teeth': (0, 0.5, 1, 0.5), 'tongue': (0, 0, 0.5, 0.5), 'cavity': (0.5, 0, 0.5, 0.5)}

def init():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('bl_ext.user_default.mpfb', default_set=True)
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.locationservice import LocationService
    return HumanService, LocationService.get_user_data()

HS, DATA = init()

def make(spec):
    pheno, race = spec['p']
    info = HS._create_default_human_info_dict()
    info['phenotype'].update(pheno)
    info['phenotype']['race'] = race
    info['skin_mhmat'] = f"skins/{spec['skin']}/{spec['skin']}.mhmat"
    info['skin_material_type'] = 'MAKESKIN'
    info['eyes'] = 'eyes/low-poly/low-poly.mhclo'
    info['eyes_material_type'] = 'MAKESKIN'
    info['eyebrows'] = f"eyebrows/{spec['brows']}/{spec['brows']}.mhclo"
    info['eyelashes'] = 'eyelashes/eyelashes02/eyelashes02.mhclo'
    info['teeth'] = TEETH
    info['tongue'] = TONGUE
    info['hair'] = hair(spec['hair'][0])
    info['clothes'] = [w for w, _ in spec['wear']]
    info['proxy'] = ''
    info['rig'] = 'game_engine'
    info['alternative_materials'] = {}
    s = HS.get_default_deserialization_settings()
    s['subdiv_levels'] = 0
    s['override_skin_model'] = 'MAKESKIN'
    s['override_eyes_model'] = 'MAKESKIN'
    HS.deserialize_from_dict(info, s)

# face shapes from MakeHuman's expression units (summed when a shape lists several), exported as glTF
# morph targets: blinking, talking and the resting smile, plus what the game mixes into anger
# (brow_down, squint, snarl, press), fear (brow_inner, eyes_wide, stretch, jaw) and surprise
# (brow_up, eyes_wide, jaw)
FACE = {
    'blink_l': ['eye-left-closure'], 'blink_r': ['eye-right-closure'],
    'mouth': ['mouth-part-later'], 'smile': ['mouth-corner-puller'],
    'jaw': ['mouth-open'],
    'brow_down': ['eyebrows-left-down', 'eyebrows-right-down'],
    'brow_inner': ['eyebrows-left-inner-up', 'eyebrows-right-inner-up'],
    'brow_up': ['eyebrows-left-up', 'eyebrows-right-up'],
    'eyes_wide': ['eye-left-opened-up', 'eye-right-opened-up'],
    'squint': ['eye-left-slit', 'eye-right-slit'],
    'snarl': ['mouth-upward-retraction'],
    'stretch': ['mouth-retraction'],
    'frown': ['mouth-depression'],
    'press': ['mouth-compression'],
}
# the mouth: MakeHuman's teeth and tongue, fitted to the basemesh's mouth helpers (so the lower teeth
# and the tongue follow the jaw), and a dark cavity behind them so an open mouth is not see-through
TEETH, TONGUE = 'teeth/teeth_base/teeth_base.mhclo', 'tongue/tongue01/tongue01.mhclo'
CAVITY = (0.09, 0.02, 0.022)

def face_deltas(body):
    """each face shape's per-vertex offset on the base body, kept as a point attribute (masks and the
    join carry attributes along; shape keys would not survive the bake)"""
    import bl_ext.user_default.mpfb as mpfb
    from bl_ext.user_default.mpfb.services.targetservice import TargetService
    units = os.path.join(os.path.dirname(mpfb.__file__), 'data', 'targets', 'expression', 'units', 'caucasian')
    n = len(body.data.vertices)
    b = np.empty(n * 3, np.float32); body.data.shape_keys.key_blocks[0].data.foreach_get('co', b)
    for attr, names in FACE.items():
        d = np.zeros(n * 3, np.float32)
        for unit in names:
            k = TargetService.load_target(body, os.path.join(units, unit + '.target.gz'), weight=0.0, name='face_' + unit)
            c = np.empty(n * 3, np.float32); k.data.foreach_get('co', c)
            d += c - b
        body.data.attributes.new(attr, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', d)
        print('  face', attr, 'max offset', float(np.abs(d).max()))

def mhclo_weights(path):
    """a proxy's fitting: per proxy vertex, three basemesh vertices and their weights"""
    idx, w, on = [], [], False
    for line in open(path, encoding='utf-8', errors='replace'):
        t = line.split()
        if not t or t[0].startswith('#'): continue
        if t[0] == 'verts': on = True; continue
        if not on: continue
        if not t[0].isdigit(): break
        if len(t) == 1: idx.append((int(t[0]),) * 3); w.append((1, 0, 0))
        elif len(t) >= 6: idx.append(tuple(map(int, t[:3]))); w.append(tuple(map(float, t[3:6])))
        else: break
    return np.array(idx), np.array(w, np.float32)

def proxy_deltas(body, objs):
    """teeth and tongue: each vertex takes its fitting's blend of the basemesh's face offsets (the
    expression units move the mouth helpers, so the lower teeth and the tongue drop with the jaw)"""
    n = len(body.data.vertices)
    src = {a: np.empty(n * 3, np.float32) for a in FACE}
    for a in FACE: body.data.attributes[a].data.foreach_get('vector', src[a])
    for o in objs:
        idx, w = mhclo_weights(os.path.join(DATA, TEETH if kind(o) == 'teeth' else TONGUE))
        m = len(o.data.vertices)
        if len(idx) != m:
            print('  !! fitting of', o.name, 'has', len(idx), 'vertices, the mesh', m, ': it stays still')
            continue
        for a in FACE:
            d = (src[a].reshape(-1, 3)[idx] * w[..., None]).sum(1)
            o.data.attributes.new(a, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', d.ravel())
        j = np.empty(m * 3, np.float32); o.data.attributes['jaw'].data.foreach_get('vector', j)
        print('  mouth piece', o.name, m, 'vertices, jaw drop up to', round(float(np.abs(j).max()), 4))

def cavity(rig, teeth):
    """
    The inside of the mouth: a dark shell around the teeth arch, open at the front, weighted to the
    head, its faces turned inwards. It is no wider or deeper than the teeth arch, so it stays inside
    the head; its floor takes the nearest tooth's offsets, so it drops with the lower teeth.
    """
    import bmesh
    from mathutils.kdtree import KDTree
    mw = teeth.matrix_world
    co = np.array([tuple(mw @ v.co) for v in teeth.data.vertices])
    lo, hi = co.min(0), co.max(0)
    c, r = (lo + hi) / 2, (hi - lo) / 2
    me = bpy.data.meshes.new('cavity')
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=1.0)
    for v in bm.verts:
        v.co.x = c[0] + v.co.x * r[0] * 0.92
        v.co.y = c[1] + 0.1 * r[1] + v.co.y * r[1] * 0.95
        v.co.z = c[2] + v.co.z * r[2] * 1.15
    # the face looks down -Y: cut the shell open just behind the front teeth
    front = c[1] - r[1] * 0.55
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.co.y < front for v in f.verts)], context='FACES')
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    uv = bm.loops.layers.uv.new(teeth.data.uv_layers.active.name)   # the same name, or the join makes a second UV set
    for f in bm.faces:
        for l in f.loops: l[uv].uv = (0.5, 0.5)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('cavity', me)
    bpy.context.scene.collection.objects.link(o)
    o['MhObjectType'] = 'cavity'
    g = o.vertex_groups.new(name='head'); g.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
    o.modifiers.new('arm', 'ARMATURE').object = rig
    t = KDTree(len(co))
    for i, p in enumerate(co): t.insert(p, i)
    t.balance()
    near = np.array([t.find(v.co)[1] for v in me.vertices])
    for a in FACE:
        s = np.empty(len(co) * 3, np.float32); teeth.data.attributes[a].data.foreach_get('vector', s)
        me.attributes.new(a, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', s.reshape(-1, 3)[near].ravel())
    print('  cavity', len(me.vertices), 'vertices, teeth arch', np.round(r * 2, 3))
    return o

def eye_bones(rig, eyes):
    """two bones (eye_l, eye_r) at the eyeballs' centres, under the head, carrying the eye mesh, so the
    game can turn the eyes towards what a person looks at"""
    from mathutils import Vector
    mw = eyes.matrix_world
    co = np.array([tuple(mw @ v.co) for v in eyes.data.vertices])
    left = co[:, 0] > 0      # MakeHuman faces -Y: the body's left is +X
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    inv = rig.matrix_world.inverted()
    for name, sel in (('eye_l', left), ('eye_r', ~left)):
        p = co[sel]; ctr = (p.min(0) + p.max(0)) / 2
        b = eb.new(name)
        b.head = inv @ Vector(tuple(ctr)); b.tail = inv @ Vector(tuple(ctr + np.array([0, -0.02, 0])))
        b.roll = 0; b.parent = eb['head']; b.use_deform = True
    bpy.ops.object.mode_set(mode='OBJECT')
    for g in list(eyes.vertex_groups): eyes.vertex_groups.remove(g)
    gl, gr = eyes.vertex_groups.new(name='eye_l'), eyes.vertex_groups.new(name='eye_r')
    gl.add([i for i in range(len(co)) if left[i]], 1.0, 'REPLACE')
    gr.add([i for i in range(len(co)) if not left[i]], 1.0, 'REPLACE')
    print('  eye bones', np.round(co[left].mean(0), 3), np.round(co[~left].mean(0), 3))

def lash_deltas(body, lashes):
    """eyelashes ride on the lid: each takes the offset of the nearest skin vertex"""
    from mathutils.kdtree import KDTree
    mw = body.matrix_world
    n = len(body.data.vertices)
    tree = KDTree(n)
    for i, v in enumerate(body.data.vertices): tree.insert(mw @ v.co, i)
    tree.balance()
    src = {a: np.empty(n * 3, np.float32) for a in FACE}
    for a in FACE: body.data.attributes[a].data.foreach_get('vector', src[a])
    for o in lashes:
        m = len(o.data.vertices)
        near = np.array([tree.find(o.matrix_world @ v.co)[1] for v in o.data.vertices])
        for a in FACE:
            d = src[a].reshape(-1, 3)[near]
            o.data.attributes.new(a, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', d.ravel())

def face_keys(body):
    """after the join: the offsets become shape keys (zero where a piece had none)"""
    n = len(body.data.vertices)
    co = np.empty(n * 3, np.float32); body.data.vertices.foreach_get('co', co)
    body.shape_key_add(name='Basis', from_mix=False)
    for attr in FACE:
        d = np.zeros(n * 3, np.float32)
        a = body.data.attributes.get(attr)
        if a: a.data.foreach_get('vector', d); body.data.attributes.remove(body.data.attributes[attr])
        body.shape_key_add(name=attr, from_mix=False).data.foreach_set('co', co + d)

def kind(o):
    t = (o.get('MhObjectType') or '').lower()
    return {'basemesh': 'body', 'eyes': 'eyes', 'eyebrows': 'brows', 'eyelashes': 'lashes', 'hair': 'hair',
            'teeth': 'teeth', 'tongue': 'tongue', 'cavity': 'cavity'}.get(t, 'clothes')

def images(o):
    diff = norm = None
    for m in o.data.materials:
        if not (m and m.use_nodes): continue
        for n in m.node_tree.nodes:
            if n.type != 'TEX_IMAGE' or not n.image or not n.image.filepath: continue
            p = n.image.filepath.lower()
            base = os.path.basename(p)
            if any(k in base for k in ('norm', 'normal', '_nm', 'nrm')): norm = norm or n.image
            elif any(k in base for k in ('spec', 'rough', 'bump', 'height', 'disp', '_ao', 'occlusion', 'trans', 'litsphere')): continue
            else: diff = diff or n.image
    return diff, norm

def pixels(img, w, h):
    """image as float32 (h, w, 4), rows bottom-up (Blender's order), resampled to w x h"""
    im = img.copy()
    if im.size[0] != w or im.size[1] != h: im.scale(w, h)
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)

# Anatomy (the game is for adults): MakeHuman's skins paint the groin plain, and the body under a
# garment is cut away. For women the build paints the anatomy onto each body's own skin (outer
# lips, a darker centre line and hood, in tones taken from her skin) where the CC0 skins01 skins place
# it, and adds pubic hair from the CC0 "Alana" skin (skins01), tinted to her head hair and trimmed
# per GROOM: 'bare', 'strip' (default) or 'natural'. Under skirts and dresses (OPEN_BELOW) the body
# is kept from the crotch down, so a look up a skirt finds a body and not the inside of the clothes.
ANATOMY_SKIN = 'skins/spreadcore_alana_caucasian_female_with_genitals_skin/Alana_Caucasian_Female_with_Genitals_skin.png'
# the region in the shared MakeHuman UV layout: centre (u, v) and radii
ANATOMY_UV = (0.380, 0.432, 0.052, 0.062)
# the shape: centre line u, top and bottom v, outer half-width, centre line half-width (UV units)
SHAPE_UV = (0.381, 0.420, 0.386, 0.0085, 0.0019)
GROOM = {'business_f': 'bare', 'dress_f': 'bare', 'swim_f': 'bare'}
OPEN_BELOW = {SUIT_F, SHIFT, SUMMER, HALTER_DRESS, TIER_SKIRT, MINI}

def blur(a, r):
    """three box passes along each axis (close to a gaussian of radius ~r), edges clamped"""
    for ax in (0, 1):
        for _ in range(3):
            pad = [(0, 0)] * a.ndim; pad[ax] = (r + 1, r)
            c = np.cumsum(np.pad(a, pad, mode='edge'), axis=ax, dtype=np.float64)
            n = c.shape[ax]
            a = ((np.take(c, range(2 * r + 1, n), axis=ax) - np.take(c, range(0, n - 2 * r - 1), axis=ax)) / (2 * r + 1)).astype(np.float32)
    return a

def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)

def anatomy(px, spec, cid):
    """paint the groin of a female body's skin texture px (h, w, 4, rows bottom-up)"""
    path = os.path.join(DATA, ANATOMY_SKIN)
    if not os.path.exists(path): print('  !! no anatomy skin, skipped'); return px
    h, w = px.shape[:2]
    img = bpy.data.images.load(path)
    G = pixels(img, w, h)[..., :3]
    bpy.data.images.remove(img)
    cu, cv, ru, rv = ANATOMY_UV
    x0, x1 = int((cu - ru * 1.6) * w), int((cu + ru * 1.6) * w)
    y0, y1 = int((cv - rv * 1.6) * h), int((cv + rv * 1.6) * h)
    S, Gc = px[y0:y1, x0:x1, :3], G[y0:y1, x0:x1]
    r = max(4, w // 160)
    bs, bg = blur(S, r * 3), blur(Gc, r * 3)
    u = (np.mgrid[y0:y1, x0:x1][1].astype(np.float32) + 0.5) / w
    v = (np.mgrid[y0:y1, x0:x1][0].astype(np.float32) + 0.5) / h
    # the shape: t runs 0 at the top (towards the belly) to 1 at the bottom
    su, vt, vb, ow0, cw0 = SHAPE_UV
    t = (vt - v) / (vt - vb)
    du = np.abs(u - su)
    ow = ow0 * np.sqrt(np.clip(np.sin(np.pi * np.clip((t + 0.12) / 1.24, 0, 1)), 0, 1)) * (0.8 + 0.3 * np.clip(t, 0, 1))
    outer = smooth(ow, ow * 0.5, du) * (ow > 1e-5)
    cw = cw0 * np.sqrt(np.clip(np.sin(np.pi * np.clip(t, 0, 1)), 0, 1)) * (0.7 + 0.5 * np.clip(t, 0, 1))
    cleft = smooth(cw + 0.0013, cw * 0.4, du) * smooth(-0.05, 0.04, t) * smooth(1.05, 0.96, t)
    hood = np.exp(-(((u - su) / 0.0026) ** 2 + ((v - vt + 0.0015) / 0.0035) ** 2))
    crest = np.exp(-((du - ow * 0.45) / (ow * 0.25 + 1e-4)) ** 2) * outer
    crease = np.exp(-((du - ow * 0.95) / (ow * 0.28 + 1e-4)) ** 2) * (ow > 1e-5)
    lips = bs * np.array((0.88, 0.71, 0.69), np.float32)
    inner = bs * np.array((0.5, 0.31, 0.32), np.float32)
    out = S * (1 - outer[..., None]) + lips * outer[..., None]
    out = out * (1 + 0.12 * crest[..., None]) * (1 - 0.13 * crease[..., None])
    k = np.maximum(cleft, hood * 0.65)[..., None]
    out = out * (1 - k) + inner * k
    # pubic hair: the Alana skin's hair (texels well darker than the skin round them), trimmed
    lum = lambda a: a @ np.array([0.3, 0.59, 0.11], np.float32)
    hair = np.clip((1 - lum(Gc) / np.maximum(lum(bg), 1e-3) - 0.08) * 2.2, 0, 1)
    groom = GROOM.get(cid, 'strip')
    if groom == 'bare': hair = hair * 0
    elif groom == 'strip':
        # a strip narrowing down towards the top of the shape, feathered all round
        k = np.clip((v - vt) / 0.04, 0, 1)
        hw = 0.0028 + 0.0055 * k
        hair = hair * smooth(hw, hw * 0.35, du) * smooth(vt + 0.002, vt + 0.012, v) * 0.75
    else: hair = hair * smooth(vt - 0.004, vt + 0.006, v)
    shade = 0.55 + 0.45 * lum(Gc) / max(float(lum(Gc).max()), 1e-3)
    hc = np.array(spec['hair'][1], np.float32) * shade[..., None]
    out = out * (1 - hair[..., None]) + hc * hair[..., None]
    px = px.copy()
    # (sin(pi) comes out a hair below zero in float32: a NaN here once saved as a black patch)
    bad = int(np.isnan(out).sum())
    if bad: raise SystemExit(f'anatomy: {bad} NaN texels')
    px[y0:y1, x0:x1, :3] = np.clip(out, 0, 1)
    print('  anatomy painted', (x1 - x0), 'x', (y1 - y0), 'texels, hair', groom)
    return px

# pieces fitted partly to MakeHuman's groin helper, which stands out in front of a woman's body:
# shrink-wrapped onto the skin instead
SNUG = {BIKINI_SLIP}

def snug(body, meshes, spec, offset=0.003):
    """wrap SNUG pieces onto the body's surface (the whole body, before any garment cuts it away)"""
    pieces = [o for o in meshes if kind(o) == 'clothes' and garment(o, spec) in SNUG]
    if not pieces: return
    masks = [m for m in body.modifiers if m.type == 'MASK']
    was = [m.show_viewport for m in masks]
    for m in masks: m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get(); dg.update()
    skin = bpy.data.objects.new('skin_tmp', bpy.data.meshes.new_from_object(body.evaluated_get(dg)))
    skin.matrix_world = body.matrix_world.copy()
    bpy.context.scene.collection.objects.link(skin)
    for m, w in zip(masks, was): m.show_viewport = w
    for o in pieces:
        before = np.array([tuple(o.matrix_world @ v.co) for v in o.data.vertices])
        bpy.context.view_layer.objects.active = o
        sw = o.modifiers.new('snug', 'SHRINKWRAP')
        sw.target = skin; sw.wrap_method = 'NEAREST_SURFACEPOINT'; sw.wrap_mode = 'ABOVE_SURFACE'; sw.offset = offset
        bpy.ops.object.modifier_move_to_index(modifier='snug', index=0)
        bpy.ops.object.modifier_apply(modifier='snug')
        after = np.array([tuple(o.matrix_world @ v.co) for v in o.data.vertices])
        print('  snug', o.name, 'moved up to', round(float(np.linalg.norm(after - before, axis=1).max()), 4), 'm')
    bpy.data.objects.remove(skin)

def keep_below(body, meshes, spec):
    """under skirts and dresses, keep the body from the crotch down (their masks would cut it away)"""
    gi = body.vertex_groups.get('helper-genital')
    if gi is None: return
    z = [v.co.z for v in body.data.vertices if any(g.group == gi.index and g.weight > 0.5 for g in v.groups)]
    cut = max(z) + 0.03
    low = [v.index for v in body.data.vertices if v.co.z < cut]
    for o in meshes:
        if kind(o) != 'clothes' or garment(o, spec) not in OPEN_BELOW: continue
        for m in body.modifiers:
            if m.type == 'MASK' and m.vertex_group.startswith('Delete.') and m.vertex_group.split('.', 1)[1] in o.name:
                body.vertex_groups[m.vertex_group].remove(low)
                print('  kept the body below', round(cut, 3), 'm under', o.name)

def dilate(px):
    """fill fully transparent texels with the colour of their opaque neighbours (push-pull), so mips
    and filtering never bleed the garbage colour behind alpha-tested hair and lace"""
    a = px[..., 3:4]
    if a.min() > 0.99: return px
    levels = [np.concatenate([px[..., :3] * a, a], -1)]
    while min(levels[-1].shape[:2]) > 2:
        L = levels[-1]
        h, w = L.shape[0] // 2 * 2, L.shape[1] // 2 * 2
        L = L[:h, :w]
        levels.append((L[0::2, 0::2] + L[1::2, 0::2] + L[0::2, 1::2] + L[1::2, 1::2]) / 4)
    up = levels[-1]
    for L in reversed(levels[:-1]):
        u = np.repeat(np.repeat(up, 2, 0), 2, 1)
        u = np.pad(u, ((0, L.shape[0] - u.shape[0]), (0, L.shape[1] - u.shape[1]), (0, 0)), mode='edge')
        w = np.clip(L[..., 3:4], 0, 1)
        up = L + u * (1 - w)
    col = up[..., :3] / np.maximum(up[..., 3:4], 1e-5)
    out = px.copy()
    hole = px[..., 3] < 0.5
    out[hole, :3] = col[hole]
    return out

def recolor(px, how):
    if not how: return px
    mode, rgb = how
    rgb = np.array(rgb, np.float32)
    if mode == 'mul':
        px[..., :3] *= rgb
        return px
    lum = px[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    sel = px[..., 3] > 0.5
    ref = np.percentile(lum[sel], 80) if sel.any() else 1.0
    shade = np.clip(lum / max(ref, 1e-3), 0, 1.25)[..., None]
    # 'flat': one colour over a two-tone print (the bikini's black panels would go maroon), a hint of its shading kept
    px[..., :3] = np.clip(rgb * (0.88 + 0.12 * np.minimum(shade, 1)) if mode == 'flat' else rgb * shade, 0, 1)
    return px

def tiles(n, size):
    """atlas layout (image rows top-down): the body takes the top-left quarter, everything else a size/4 tile"""
    q = size // 4
    slots = [(x, y) for y in range(4) for x in range(4) if not (x < 2 and y < 2)]
    return q, slots

def garment(o, spec):
    """the outfit entry (mhclo path) a clothes object came from"""
    name = o.get('MPFB_GEN_asset_source') or o.name
    return next((w for w, _ in spec['wear'] if name.endswith(w.split('/', 2)[2]) or w.split('/')[1] in name), None)

def fit_layers(meshes, spec, gap=0.004, reach=0.03, tuck=0.04):
    """
    Settle garments that overlap (LAYER) in the rest pose, so a shirt hem and a trouser waistband do
    not sit at the same depth and tear through each other:
    - each vertex of an outer piece that is not at least `gap` outside an inner piece's surface
      (found by a ray along its normal from just inside) moves out to it;
    - each vertex of an inner piece the outer piece covers, closer than `gap` below it (or poking
      out past it: belt loops, waistband edges between the outer piece's vertices), is tucked in
      under it, by at most `tuck`. The body under clothes is already cut away, so tucked cloth
      cannot show through skin.
    """
    from mathutils.bvhtree import BVHTree
    def tree(o):
        return BVHTree.FromPolygons([o.matrix_world @ v.co for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons])
    def push(o, trees, sign):
        """move o's vertices along their normals: sign +1 out past the trees, -1 in under them"""
        o.data.update()
        mw = o.matrix_world; inv = mw.inverted(); rot = mw.to_3x3().normalized()
        moved = 0
        for v in o.data.vertices:
            if v.normal.length < 0.5: continue
            n = (rot @ v.normal).normalized()
            p = mw @ v.co
            best = None
            for t in trees:
                hit = t.ray_cast(p - n * reach, n, reach * 2) if sign > 0 else t.ray_cast(p - n * tuck, n, tuck + reach)
                if hit[0] is None: continue
                d = (hit[0] - p).dot(n)
                if sign > 0: best = d if best is None or d > best else best
                else: best = d if best is None or d < best else best
            if best is None: continue
            if sign > 0 and best > -gap: v.co = inv @ (p + n * (best + gap)); moved += 1
            elif sign < 0 and best < gap: v.co = inv @ (p + n * max(-tuck, best - gap)); moved += 1
        o.data.update()
        return moved
    worn = [(LAYER[g], o) for o in meshes if kind(o) == 'clothes' and (g := garment(o, spec)) in LAYER]
    for la, top in sorted(worn, key=lambda x: x[0]):
        under = [o for lb, o in worn if lb < la]
        if not under: continue
        out = push(top, [tree(o) for o in under], +1)
        t = tree(top)
        tucked = sum(push(o, [t], -1) for o in under)
        print(f'  fitted {top.name} over {len(under)} piece(s): {out} vertices out, {tucked} tucked under')

def build(cid, spec):
    make(spec)
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    face_deltas(next(o for o in meshes if kind(o) == 'body'))
    proxy_deltas(next(o for o in meshes if kind(o) == 'body'), [o for o in meshes if kind(o) in ('teeth', 'tongue')])
    snug(next(o for o in meshes if kind(o) == 'body'), meshes, spec)
    keep_below(next(o for o in meshes if kind(o) == 'body'), meshes, spec)
    # bake shape keys and the clothes' body masks, keep the armature deform
    for o in meshes:
        bpy.context.view_layer.objects.active = o
        if o.data.shape_keys:
            o.select_set(True)
            bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
        for m in list(o.modifiers):
            if m.type != 'ARMATURE':
                try: bpy.ops.object.modifier_apply(modifier=m.name)
                except Exception as e: print('  modifier', o.name, m.name, e); o.modifiers.remove(m)
    lash_deltas(next(o for o in meshes if kind(o) == 'body'), [o for o in meshes if kind(o) == 'lashes'])
    teeth = next((o for o in meshes if kind(o) == 'teeth'), None)
    if teeth:
        # MakeHuman's teeth are sculpted (3.9k vertices) for close-ups: a quarter reads the same in game
        n = len(teeth.data.vertices)
        bpy.context.view_layer.objects.active = teeth
        d = teeth.modifiers.new('dec', 'DECIMATE'); d.ratio = 1000 / n
        bpy.ops.object.modifier_move_to_index(modifier='dec', index=0)
        bpy.ops.object.modifier_apply(modifier='dec')
        j = np.empty(len(teeth.data.vertices) * 3, np.float32); teeth.data.attributes['jaw'].data.foreach_get('vector', j)
        print('  decimated teeth', n, '->', len(teeth.data.vertices), 'jaw drop still up to', round(float(np.abs(j).max()), 4))
        meshes.append(cavity(rig, teeth))
    eye_bones(rig, next(o for o in meshes if kind(o) == 'eyes'))
    # some community pieces are far denser than they need to be (flats at 29k vertices): decimate
    for o in meshes:
        n = len(o.data.vertices)
        if kind(o) == 'clothes' and n > 6000:
            bpy.context.view_layer.objects.active = o
            d = o.modifiers.new('dec', 'DECIMATE'); d.ratio = 2500 / n
            bpy.ops.object.modifier_move_to_index(modifier='dec', index=0)
            bpy.ops.object.modifier_apply(modifier='dec')
            print('  decimated', o.name, n, '->', len(o.data.vertices))
    # very coarse garments (cargo trousers: 211 vertices) fold into spikes at the knees and hips:
    # split their faces (simple subdivision keeps the shape; weights are interpolated)
    for o in meshes:
        n = len(o.data.vertices)
        if kind(o) != 'clothes' or garment(o, spec) in ACCESSORY or n >= 1000: continue
        bpy.context.view_layer.objects.active = o
        d = o.modifiers.new('sub', 'SUBSURF'); d.subdivision_type = 'SIMPLE'; d.levels = d.render_levels = 2 if n < 260 and max(o.dimensions) > 0.5 else 1
        bpy.ops.object.modifier_move_to_index(modifier='sub', index=0)
        bpy.ops.object.modifier_apply(modifier='sub')
        print('  subdivided', o.name, n, '->', len(o.data.vertices))
    # float clothes a few millimetres off the skin so the body never pokes through when it bends
    for o in meshes:
        if kind(o) != 'clothes': continue
        n = len(o.data.vertices)
        co = np.empty(n * 3, np.float32); o.data.vertices.foreach_get('co', co)
        nm = np.empty(n * 3, np.float32); o.data.vertices.foreach_get('normal', nm)
        o.data.vertices.foreach_set('co', co + nm * 0.004)
        o.data.update()
    fit_layers(meshes, spec)
    size = spec.get('atlas', 2048)
    q, slots = tiles(len(meshes), size)
    pad = max(4, size // 512)
    col = np.zeros((size, size, 4), np.float32); col[..., 3] = 1
    nrm = np.zeros((size, size, 3), np.float32); nrm[:] = (0.5, 0.5, 1.0)
    msk = np.zeros((size, size, 3), np.float32)
    si, mouth = 0, None
    for o in sorted(meshes, key=lambda o: kind(o) != 'body'):
        k = kind(o)
        diff, norm = images(o)
        name = (o.get('MPFB_GEN_asset_source') or o.name)
        if k in MOUTH_TILE:
            # teeth, tongue and cavity: their own corners of one shared tile
            if mouth is None: mouth = slots[si]; si += 1
            su, sv, sw, sh = MOUTH_TILE[k]
            rx, ry = mouth[0] * q + int(su * q), (3 - mouth[1]) * q + int(sv * q)
            w_, h_ = int(sw * q), int(sh * q)
            iw, ih = w_ - 2 * pad, h_ - 2 * pad
            if k == 'cavity' or not diff: px = np.ones((ih, iw, 4), np.float32); px[..., :3] = CAVITY if k == 'cavity' else 0.85
            else: px = dilate(pixels(diff, iw, ih))
            # the texture is a cool grey that the sky tints blue in the open: warm it to ivory
            if k == 'teeth' and diff: px[..., :3] = np.clip(px[..., :3] * np.array((1.1, 1.0, 0.82), np.float32), 0, 1)
            col[ry:ry + h_, rx:rx + w_] = np.pad(px, ((pad, pad), (pad, pad), (0, 0)), mode='edge')
            msk[ry:ry + h_, rx:rx + w_] = (1.0, KIND_ROUGH[k], 0.0)
            uv = o.data.uv_layers.active.data
            a2 = np.empty(len(uv) * 2, np.float32); uv.foreach_get('uv', a2)
            a2 = np.clip(a2.reshape(-1, 2), 0, 1)
            a2[:, 0] = (rx + pad + a2[:, 0] * iw) / size
            a2[:, 1] = (ry + pad + a2[:, 1] * ih) / size
            uv.foreach_set('uv', a2.ravel())
            print(f'  {k:8s} {name}  verts {len(o.data.vertices)}  in the mouth tile')
            continue
        if k == 'body': x0, y0, tw = 0, size // 2, size // 2
        else:
            sx, sy = slots[si]; si += 1
            x0, y0, tw = sx * q, (3 - sy) * q, q
        inner = tw - 2 * pad
        uv = o.data.uv_layers.active.data
        a2 = np.empty(len(uv) * 2, np.float32); uv.foreach_get('uv', a2)
        a2 = a2.reshape(-1, 2)
        # a tiling fabric (UVs far outside 0..1) or a missing texture: a plain tile in the piece's colour
        flat = not diff or a2.min() < -0.05 or a2.max() > 1.05
        if flat:
            print('  plain tile for', name)
            px = np.ones((inner, inner, 4), np.float32); px[..., :3] = 0.85
            # squeeze the UVs into the tile (not to one point: the normal map needs UV gradients)
            lo, hi = a2.min(0), a2.max(0)
            a2 = 0.1 + 0.8 * (a2 - lo) / np.maximum(hi - lo, 1e-6)
        else: px = pixels(diff, inner, inner)
        if k == 'body' and spec['p'][0]['gender'] < 0.5: px = anatomy(px, spec, cid)
        if k == 'body' and spec.get('tan'): px[..., :3] *= np.array(spec['tan'], np.float32)
        if k == 'hair': px = recolor(px, ('re', spec['hair'][1]))
        if k == 'brows': px = recolor(px, ('re', tuple(c * 0.8 for c in spec['hair'][1])))
        how = next((h for w, h in spec['wear'] if name.endswith(w.split('/', 2)[2]) or w.split('/')[1] in name), None) if k == 'clothes' else None
        if how: px = recolor(px, how)
        px = dilate(px)
        px = np.pad(px, ((pad, pad), (pad, pad), (0, 0)), mode='edge')
        col[y0:y0 + tw, x0:x0 + tw] = px
        if norm and not flat:
            n = pixels(norm, inner, inner)[..., :3]
            nrm[y0:y0 + tw, x0:x0 + tw] = np.pad(n, ((pad, pad), (pad, pad), (0, 0)), mode='edge')
        a = px[..., 3] if k in ('hair', 'brows', 'lashes', 'clothes', 'eyes') else np.ones(px.shape[:2], np.float32)
        msk[y0:y0 + tw, x0:x0 + tw, 0] = a
        rough = KIND_ROUGH[k]
        if 'glasses' in name.lower(): rough = 0.15
        if 'shoe' in name.lower() or 'loafer' in name.lower(): rough = 0.5
        msk[y0:y0 + tw, x0:x0 + tw, 1] = rough
        msk[y0:y0 + tw, x0:x0 + tw, 2] = 1.0 if k == 'body' else 0.0
        # UVs into the tile's inner rectangle
        a2 = np.clip(a2, 0, 1)
        a2[:, 0] = (x0 + pad + a2[:, 0] * inner) / size
        a2[:, 1] = (y0 + pad + a2[:, 1] * inner) / size
        uv.foreach_set('uv', a2.ravel())
        print(f'  {k:8s} {name}  verts {len(o.data.vertices)}  tile {tw}')
    # one mesh, no materials
    bpy.ops.object.select_all(action='DESELECT')
    body = next(o for o in meshes if kind(o) == 'body')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.data.materials.clear()
    body.name = cid
    face_keys(body)
    print('  merged verts', len(body.data.vertices), 'tris', sum(len(p.vertices) - 2 for p in body.data.polygons))
    os.makedirs(OUT, exist_ok=True)
    save(col, os.path.join(OUT, cid + '.jpg'), 'JPEG', 88)
    half = lambda a: (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
    save(np.concatenate([half(nrm), np.ones((size // 2, size // 2, 1), np.float32)], -1), os.path.join(OUT, cid + '_n.jpg'), 'JPEG', 90)
    save(np.concatenate([half(msk), np.ones((size // 2, size // 2, 1), np.float32)], -1), os.path.join(OUT, cid + '_m.png'), 'PNG', 0)
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True); rig.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, cid + '.glb'), export_format='GLB', use_selection=True,
        export_apply=False, export_animations=False, export_skins=True, export_morph=True, export_morph_normal=False, export_materials='NONE',
        export_texcoords=True, export_normals=True, export_yup=True)
    pheno, _ = spec['p']
    return {'id': cid, 'female': pheno['gender'] < 0.5, 'age': pheno['age'], 'verts': len(body.data.vertices)}

def save(arr, path, fmt, quality):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(os.path.basename(path), w, h, alpha=arr.shape[2] == 4)
    im.pixels.foreach_set(np.ascontiguousarray(arr, np.float32).ravel())
    im.filepath_raw = path
    im.file_format = fmt
    s = bpy.context.scene.render.image_settings
    s.file_format = fmt; s.color_mode = 'RGB'
    if fmt == 'JPEG': s.quality = quality
    else: s.compression = 90
    im.save_render(path)
    bpy.data.images.remove(im)

if __name__ == '__main__':
    want = [a for a in sys.argv[1:] if a in ROSTER] or list(ROSTER)
    manifest_path = os.path.join(OUT, 'people.json')
    manifest = json.load(open(manifest_path)) if os.path.exists(manifest_path) else {}
    for cid in want:
        print('building', cid)
        global_ = init()
        manifest[cid] = build(cid, ROSTER[cid])
    manifest = {k: manifest[k] for k in ROSTER if k in manifest}
    with open(manifest_path, 'w', newline='') as f: json.dump(manifest, f, indent=1)
    print('done', len(manifest))
