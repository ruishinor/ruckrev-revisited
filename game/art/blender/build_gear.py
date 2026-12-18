"""Rucks and carried gear.

    blender -b --python art/blender/build_gear.py

One ruck per pack-weight class (10/20/30/45 lb, 5/10/15/20 kg). The ruck's
contact face sits at the origin and it extends backwards (+Y in Blender, -Z in
the game), so the renderer can parent it straight onto a rucker's socket_ruck.
Each ruck has a 'mount_flag' empty (team flag pole) and a 'ruck_patch'
material the renderer fills with the brand mark.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rr_common as C  # noqa: E402

# width, depth, height (m), colour, centre drop below the socket
RUCKS = {
    'ruck_10': (0.285, 0.13, 0.40, 'ruck_coyote', 0.07),
    'ruck_20': (0.30, 0.15, 0.43, 'ruck_ranger', 0.075),
    'ruck_30': (0.315, 0.17, 0.46, 'ruck_multicam', 0.08),
    'ruck_45': (0.33, 0.195, 0.49, 'ruck_black', 0.085),
}


def mat(name, col, rough=0.85, metal=0.0, role=None):
    m = bpy.data.materials.get(name) or C.principled(name, C.color(col), rough=rough, metal=metal)
    C.set_role(m, role or name)
    return m


def box(name, size, loc, material, bevel=0.0, segments=2, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = bevel
        b.segments = segments
        b.limit_method = 'NONE'
    o.data.materials.append(material)
    for p in o.data.polygons:
        p.use_smooth = bevel > 0
    if parent:
        o.parent = parent
    return o


def padded_body(name, w, d, h, material):
    """Rounded, slightly bulging pack body."""
    o = box(name, (w, d, h), (0, d / 2, 0), material, bevel=0.04, segments=3)
    cast = o.modifiers.new('bulge', 'CAST')
    cast.factor = 0.12
    cast.use_x = True
    cast.use_y = True
    cast.use_z = False
    o.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = False
    return o


def build_ruck(rid, w, d, h, colour, drop):
    body_m = mat(f'{rid}_fabric', colour, role='ruck_fabric')
    dark_m = mat('ruck_webbing', 'webbing', rough=0.9, role='webbing')
    patch_m = mat('ruck_patch', 'brand_red', rough=0.7, role='ruck_patch')
    buckle_m = mat('ruck_buckle', 'buckle', rough=0.5, role='buckle')
    root = bpy.data.objects.new(rid, None)
    C.link(root)
    body = padded_body(f'{rid}_body', w, d, h, body_m)
    body.location.z = -drop
    body.parent = root
    parts = [body]
    zc = -drop
    # MOLLE-style webbing rows on the outer face
    rows = 4 if h < 0.45 else 5
    for i in range(rows):
        z = zc - h * 0.30 + i * (h * 0.5 / max(rows - 1, 1))
        parts.append(box(f'{rid}_molle{i}', (w * 0.74, 0.008, 0.022), (0, d + 0.002, z), dark_m, parent=root))
    # patch above the webbing (brand mark at runtime)
    p = box(f'{rid}_patch', (0.095, 0.006, 0.062), (0, d + 0.006, zc + h * 0.31), patch_m, parent=root)
    parts.append(p)
    # top carry handle
    bm = bmesh.new()
    seg = 10
    ring = []
    for i in range(seg + 1):
        a = math.pi * i / seg
        ring.append(Vector((math.cos(a) * 0.055, d * 0.55, zc + h / 2 + math.sin(a) * 0.028)))
    for i in range(seg):
        p0, p1 = ring[i], ring[i + 1]
        t = (p1 - p0).normalized()
        n = Vector((0, 1, 0))
        s = t.cross(n).normalized() * 0.011
        vs = [bm.verts.new(p0 - n * 0.006 - s), bm.verts.new(p0 - n * 0.006 + s), bm.verts.new(p1 - n * 0.006 + s), bm.verts.new(p1 - n * 0.006 - s)]
        bm.faces.new(vs)
        vs2 = [bm.verts.new(v.co + n * 0.012) for v in vs]
        bm.faces.new(list(reversed(vs2)))
    me = bpy.data.meshes.new(f'{rid}_handle')
    bm.to_mesh(me)
    bm.free()
    handle = C.link(bpy.data.objects.new(f'{rid}_handle', me))
    me.materials.append(dark_m)
    handle.parent = root
    parts.append(handle)
    # side compression straps with buckles
    for sx in (-1, 1):
        for zf in (-0.18, 0.16):
            z = zc + h * zf
            parts.append(box(f'{rid}_comp{sx}{zf}', (0.006, d * 0.86, 0.024), (sx * (w / 2 + 0.002), d * 0.5, z), dark_m, parent=root))
            parts.append(box(f'{rid}_buckle{sx}{zf}', (0.01, 0.03, 0.03), (sx * (w / 2 + 0.006), d * 0.72, z), buckle_m, parent=root))
    # shoulder-strap roots at the top of the contact face
    for sx in (-1, 1):
        parts.append(box(f'{rid}_yoke{sx}', (0.05, 0.03, 0.06), (sx * 0.085, 0.01, zc + h / 2 - 0.02), dark_m, bevel=0.008, parent=root))
    # heavier rucks get a sternum-height hip belt stub and a bottom plate shadow
    if rid == 'ruck_45':
        parts.append(box(f'{rid}_base', (w * 0.92, d * 0.9, 0.03), (0, d * 0.5, zc - h / 2 - 0.006), dark_m, bevel=0.01, parent=root))
    # team flag mount: left side pocket, top
    mount = bpy.data.objects.new(f'{rid}_mount_flag', None)
    C.link(mount)
    mount.parent = root
    mount.location = (w / 2 + 0.01, d * 0.35, zc + h / 2 - 0.08)
    return root, parts + [mount]


def main():
    C.reset_scene()
    out = os.path.join(C.ART, 'build', 'gear')
    os.makedirs(out, exist_ok=True)
    objs = []
    stats = {}
    for i, (rid, (w, d, h, col, drop)) in enumerate(RUCKS.items()):
        root, parts = build_ruck(rid, w, d, h, col, drop)
        objs += [root] + parts
        bpy.context.view_layer.update()
        stats[rid] = sum(C.tris(p) for p in parts if p.type == 'MESH')
    C.export_glb(os.path.join(out, 'gear.glb'), objs)
    import json
    with open(os.path.join(out, 'gear.json'), 'w') as f:
        json.dump({'tris': stats, 'rucks': {k: {'w': v[0], 'd': v[1], 'h': v[2]} for k, v in RUCKS.items()}}, f, indent=1)
    print('=== gear', stats)


main()
