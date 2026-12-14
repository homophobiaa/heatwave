"""Local glTF conventions used only by the opt-in vehicle baker."""
import re
import numpy as np


def material_groups(ob, mesh, vertices, materials):
    """Split a skinned render batch into rigid pieces by the dominant joint of each triangle."""
    groups = ob.vertex_groups
    if not groups:
        for index in np.unique(materials):
            yield index, '', materials == index
        return
    bones = ob.find_armature()
    paths = []
    for group in groups:
        bone = bones.data.bones.get(group.name) if bones else None
        parents = list(reversed(bone.parent_recursive)) if bone else []
        paths.append('/'.join([b.name for b in parents] + [group.name]))
    weights = np.array([max(((g.weight, g.group) for g in v.groups), default=(0, -1))
                        for v in mesh.vertices])
    corners = weights[vertices].reshape(-1, 3, 2)
    joints = corners[:, :, 1].astype(int)
    scores = ((joints[:, :, None] == joints[:, None, :]) * corners[:, None, :, 0]).sum(axis=2)
    primary = joints[np.arange(len(materials)), scores.argmax(axis=1)]
    for index in np.unique(materials):
        for group in np.unique(primary[materials == index]):
            yield index, paths[group] if group >= 0 else '', (materials == index) & (primary == group)


def source_name(ob, material, joint):
    obj = [ob.name, ob.data.name]
    parent = ob.parent
    while parent:
        obj.insert(0, parent.name)
        parent = parent.parent
    mat = [material.name, *(str(material.get(k, '')) for k in ('family', 'stand_in', 'shader'))] if material else []
    return '/'.join(obj + ([joint] if joint else [])) + '|' + ' '.join(mat)


# Specific evidence wins over parent names (notably the steering wheel and brake lights).
ROLES = [
    (r'collision|(?:^|[/_])colproxy|lod[_ .]?[1-9]\b|shadowproxy', 'drop'),
    (r'steer(?:ing)?[ _.-]?wheel|swheel', 'swheel'),
    (r'brake.?light|tail.?light|tail.?lamp|stop.?light|rear.?light', 'tail'),
    (r'head.?light|head.?lamp|drl|front.?light', 'head'),
    (r'revers(?:e|ing).?light', 'reverse'),
    (r'indicator|turn.?signal|blinker', 'indicator'),
    (r'cal[l]?iper', 'caliper'),
    (r'brake.?disc|rotor', 'disc'),
    (r'tyre|tire', 'tyre'),
    (r'(?<![a-z])(?:rim|wheel)(?!house|well|arch)', 'rim'),
    (r'windshield|windscreen|glass|window', 'glass'),
    (r'interior|seat|dashboard|cabin|doorcard|carpet', 'interior'),
    (r'chrome|reflector', 'chrome'),
    (r'paint|carshell|bodyshell|bodywork|(?:^|[/ _])body(?:$|[ _./])', 'paint'),
    (r'lights?|emissi(?:ve|on)', 'lamp'),
]


def role_for(name):
    obj, _, mat = name.rpartition('|')
    # Ignore generic ancestors like "body" on the root of a glass or trim mesh.
    if re.search(r'steer(?:ing)?[ _.-]?wheel|swheel', obj, re.I):
        return 'swheel'
    if re.search(r'(?:^|/)wheel[_ .-]?(?:lf|rf|lr|rr|fl|fr|rl)(?:$|[/_. ])', obj, re.I):
        for pattern, role in ROLES:
            if role in ('tyre', 'disc', 'caliper') and re.search(pattern, name, re.I):
                return role
        return 'rim'
    leaf = obj.rsplit('/', 1)[-1]
    for text in (leaf + ' ' + mat, obj):
        for pattern, role in ROLES:
            if re.search(pattern, text, re.I):
                return role
    return None


def components(chunks, recipe):
    """Use game coordinates to resolve door sides. Hand-written panels/bays take priority."""
    panels, bays = {}, {}
    custom = [(label, re.compile(pattern, re.I)) for label, pattern in recipe.get('customization', {}).items()]
    sources = []
    for c in chunks:
        name = c.name.split('|')[0].lower()
        lo, hi = c.P.min(axis=0), c.P.max(axis=0)
        part = ''
        if 'door' in name and 'doorstep' not in name:
            side = 'R' if lo[0] + hi[0] > 0 else 'L'
            rear = re.search(r'rear|back|[dp]side_r\b|door[_ .-]?(rr|rl|lr)\b|door[lr]2', name)
            part = 'door' + side + ('2' if rear else '')
        elif re.search(r'bonnet|(?:^|/)hood', name):
            part = 'hood'
        elif re.search(r'(?:^|/)(?:boot|trunk|tailgate)(?:$|[/_. ])', name):
            part = 'trunk'
        elif re.search(r'engine(?:block|_bay|_mesh)?(?:$|/)', name):
            part = 'bay'
        mod = re.search(r'(?:^|/)(?:mod_|extra_|spoiler|bumper|skirt|roofrack)[^/]*', name)
        option = next((label for label, pattern in custom if pattern.search(c.name)),
                      mod.group().strip('/') if mod else None)
        sources.append(dict(name=c.name, role=c.role, part=part, customization=option,
                            min=lo.round(4).tolist(), max=hi.round(4).tolist()))
        if part and not c.part:
            tag = '^auto_' + part + '/'
            if part == 'bay':
                bays[part] = tag
            else:
                panels[part] = {'names': tag}
            if ('bays' if part == 'bay' else 'panels') not in recipe:
                c.name = 'auto_' + part + '/' + c.name
    recipe.setdefault('panels', panels)
    recipe.setdefault('bays', bays)
    return sources
