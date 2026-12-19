"""Rucks and carried gear.

    blender -b --python art/blender/build_gear.py

One ruck per pack-weight class (10/20/30/45 lb, 5/10/15/20 kg), each a
recognizable but unbranded take on a real rucking pack (art/STYLE.md, section 9):

  ruck_10  compact slab ruck, Ranger green   (GORUCK Rucker style)
  ruck_20  classic slab ruck, black          (GORUCK GR1 style)
  ruck_30  tall low-profile ruck, coyote     (YOMP style: laser-cut panel, hip belt, orange accents)
  ruck_45  medium ALICE pack on its frame    (the classic US military rucksack)

No brand marks: the only patch is the game's own, filled in by the renderer.

The ruck's contact face sits at the origin and it extends backwards (+Y in
Blender, -Z in the game), so the renderer can parent it straight onto a rucker's
socket_ruck. Each ruck has a 'mount_flag' empty (team flag pole). Its parts are
built with their own materials, then merged into one mesh with one material (one
draw call): colours become vertex colours, roughness the _MAT attribute, and the
patch's UVs point into the brand-mark canvas the renderer paints (every other
face samples the canvas's white band).
"""
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rr_common as C  # noqa: E402

# style, width, depth, height (m), body colour, centre drop below the socket
RUCKS = {
    'ruck_10': ('slab', 0.28, 0.12, 0.40, 'ruck_ranger', 0.07),
    'ruck_20': ('slab', 0.30, 0.14, 0.44, 'ruck_black', 0.075),
    'ruck_30': ('yomp', 0.29, 0.14, 0.46, 'ruck_coyote', 0.085),
    'ruck_45': ('alice', 0.36, 0.19, 0.40, 'alice_od', 0.15),
}


# The renderer's patch canvas (src/render/assets.ts), in Blender UV space (v up): the brand
# mark fills the top half, a band of the patch's dark ground is below it, white at the bottom.
PATCH_V = (0.5, 1.0)
DARK_UV = (0.02, 0.375)
WHITE_UV = (0.5, 0.125)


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


def padded_body(name, w, d, h, material, *, y0=0.0, bevel=0.04, bulge=0.12, taper=1.0):
    """Rounded pack body from y0 back to y0 + d; taper < 1 thins the top (a slab ruck's profile)."""
    o = box(name, (w, d, h), (0, y0 + d / 2, 0), material, bevel=bevel, segments=3)
    if taper != 1.0:
        # local coordinates: the contact face is at -d/2 and stays put, the outer face moves in
        for v in o.data.vertices:
            k = (v.co.z / h) + 0.5  # 0 bottom .. 1 top
            f = 1.0 + (taper - 1.0) * k
            v.co.y = -d / 2 + (v.co.y + d / 2) * f
    if bulge:
        cast = o.modifiers.new('bulge', 'CAST')
        cast.factor = bulge
        cast.use_x = True
        cast.use_y = True
        cast.use_z = False
    o.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = False
    return o


def mesh_obj(name, bm, material, parent, smooth=False, closed=True):
    if closed:  # outward normals: the game draws front faces only
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    # a UV map like the boxes have, so join() can merge every part that shares a material
    me.uv_layers.new(name='UVMap')
    o = C.link(bpy.data.objects.new(name, me))
    me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = smooth
    o.parent = parent
    return o


def handle(name, centre, half_span, rise, material, parent, *, down=False):
    """A flat webbing loop (grab handle) standing off a face."""
    bm = bmesh.new()
    seg = 10
    ring = []
    s = -1 if down else 1
    for i in range(seg + 1):
        a = math.pi * i / seg
        ring.append(Vector((centre.x + math.cos(a) * half_span, centre.y, centre.z + s * math.sin(a) * rise)))
    n = Vector((0, 1, 0))
    for i in range(seg):
        p0, p1 = ring[i], ring[i + 1]
        t = (p1 - p0).normalized()
        sv = t.cross(n).normalized() * 0.011
        vs = [bm.verts.new(p0 - n * 0.006 - sv), bm.verts.new(p0 - n * 0.006 + sv), bm.verts.new(p1 - n * 0.006 + sv), bm.verts.new(p1 - n * 0.006 - sv)]
        bm.faces.new(vs)
        vs2 = [bm.verts.new(v.co + n * 0.012) for v in vs]
        bm.faces.new(list(reversed(vs2)))
    return mesh_obj(name, bm, material, parent, closed=False)


def tube(name, pts, r, material, parent, seg=6):
    """Round tube along a polyline (frame rails)."""
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        if i == 0:
            t = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = ((pts[i + 1] - pts[i]).normalized() + (pts[i] - pts[i - 1]).normalized()).normalized()
        a = Vector((1, 0, 0)) if abs(t.x) < 0.9 else Vector((0, 1, 0))
        u = t.cross(a).normalized()
        v = t.cross(u).normalized()
        rings.append([bm.verts.new(p + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * r) for k in range(seg)])
    for ra, rb in zip(rings, rings[1:]):
        for k in range(seg):
            bm.faces.new((ra[k], ra[(k + 1) % seg], rb[(k + 1) % seg], rb[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return mesh_obj(name, bm, material, parent, smooth=True)


def band(name, pts, normals, height, thick, material, parent):
    """A padded strip along a curve (hip belt wings, kidney pad)."""
    bm = bmesh.new()
    up = Vector((0, 0, 1))
    cols = []
    for p, n in zip(pts, normals):
        lo, hi = p - up * height / 2, p + up * height / 2
        cols.append([bm.verts.new(lo), bm.verts.new(hi), bm.verts.new(hi + n * thick), bm.verts.new(lo + n * thick)])
    for ca, cb in zip(cols, cols[1:]):
        for k in range(4):
            bm.faces.new((ca[k], cb[k], cb[(k + 1) % 4], ca[(k + 1) % 4]))
    bm.faces.new(list(reversed(cols[0])))
    bm.faces.new(cols[-1])
    return mesh_obj(name, bm, material, parent, smooth=True)


def pals_rows(rid, root, w, y, z0, rows, webbing_m, *, col_w=0.038):
    """Sewn PALS webbing: 1-inch strips bar-tacked every 1.5 inches (the gaps read as the tacks)."""
    parts = []
    cols = max(3, int((w * 0.8) / col_w))
    x0 = -cols * col_w / 2
    for r in range(rows):
        z = z0 + r * 0.038
        for c in range(cols):
            parts.append(box(f'{rid}_pals{r}_{c}', (col_w - 0.005, 0.007, 0.025), (x0 + (c + 0.5) * col_w, y, z), webbing_m, parent=root))
    return parts


def patch(name, size, loc, material, parent):
    """The brand patch: its outer face (+Y) maps to the 3:2 brand mark on the canvas the game
    paints (PATCH_V), the other faces to the dark band below it. Keep it 3:2 (width:height)."""
    o = box(name, size, loc, material, parent=parent)
    me = o.data
    uv = me.uv_layers.active.data
    xs = [v.co.x for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    for p in me.polygons:
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            # seen from behind the rucker, -X is to the right: u runs from +X to -X
            # half a texel clear of the dark band, so the mark's lower edge never takes its colour
            v0 = PATCH_V[0] + 0.5 / 256
            uv[li].uv = ((x1 - co.x) / (x1 - x0), v0 + (co.z - z0) / (z1 - z0) * (PATCH_V[1] - v0)) if p.normal.y > 0.9 else DARK_UV
    return o


def yokes(rid, root, top_z, webbing_m):
    """Shoulder-strap roots at the top of the contact face (the straps are on the body)."""
    return [box(f'{rid}_yoke{sx}', (0.05, 0.03, 0.06), (sx * 0.085, 0.01, top_z - 0.02), webbing_m, bevel=0.008, parent=root) for sx in (-1, 1)]


def flag_mount(rid, root, loc):
    mount = bpy.data.objects.new(f'{rid}_mount_flag', None)
    C.link(mount)
    mount.parent = root
    mount.location = loc
    return mount


def shared_mats(rid, colour):
    # black-on-black webbing vanishes in game light: the black ruck gets charcoal webbing
    web = mat('ruck_webbing_charcoal', 'webbing_charcoal', rough=0.9, role='webbing') if colour == 'ruck_black' else mat('ruck_webbing', 'webbing', rough=0.9, role='webbing')
    return (
        mat(f'{rid}_fabric', colour, role='ruck_fabric'),
        web,
        mat('ruck_patch', 'brand_red', rough=0.7, role='ruck_patch'),
        mat('ruck_buckle', 'buckle', rough=0.5, role='buckle'),
    )


def build_slab(rid, w, d, h, colour, drop):
    """GORUCK-style slab ruck: boxy, rounded corners, a hook-and-loop field over rows of
    sewn PALS webbing, grab handles top and bottom. Slightly thinner at the top."""
    body_m, web_m, patch_m, _ = shared_mats(rid, colour)
    root = C.link(bpy.data.objects.new(rid, None))
    zc = -drop
    taper = 0.86
    body = padded_body(f'{rid}_body', w, d, h, body_m, bevel=0.03, bulge=0.06, taper=taper)
    body.location.z = zc
    body.parent = root
    parts = [body]

    def face(z):  # the outer face leans in towards the top
        return d * (1.0 + (taper - 1.0) * ((z - zc) / h + 0.5))

    # hook-and-loop field (raised fabric panel) with the patch on it
    vz = zc + h * 0.26
    parts.append(box(f'{rid}_velcro', (w * 0.6, 0.008, h * 0.2), (0, face(vz) + 0.001, vz), body_m, bevel=0.003, parent=root))
    parts.append(patch(f'{rid}_patch', (0.09, 0.006, 0.06), (0, face(vz) + 0.006, vz), patch_m, root))
    # three rows of PALS on the lower face
    z0 = zc - h * 0.30
    for r in range(3):
        z = z0 + r * 0.038
        parts += pals_rows(f'{rid}_r{r}', root, w, face(z) + 0.002, z, 1, web_m)
    # grab handles, top and bottom
    parts.append(handle(f'{rid}_handle', Vector((0, face(zc + h / 2) * 0.5, zc + h / 2)), 0.055, 0.028, web_m, root))
    parts.append(handle(f'{rid}_handle_low', Vector((0, d * 0.62, zc - h / 2)), 0.045, 0.018, web_m, root, down=True))
    parts += yokes(rid, root, zc + h / 2, web_m)
    mount = flag_mount(rid, root, (w / 2 + 0.01, d * 0.35, zc + h / 2 - 0.08))
    return root, parts + [mount]


def build_yomp(rid, w, d, h, colour, drop):
    """YOMP-style ruck: tall and low-profile, a laser-cut slot panel instead of sewn
    webbing, a full hook-and-loop field, a zip-down front with orange pulls, twin
    side compression straps and a removable padded hip belt."""
    body_m, web_m, patch_m, buckle_m = shared_mats(rid, colour)
    orange_m = mat('ruck_orange', 'yomp_orange', rough=0.6, role='ruck_accent')
    root = C.link(bpy.data.objects.new(rid, None))
    zc = -drop
    body = padded_body(f'{rid}_body', w, d, h, body_m, bevel=0.03, bulge=0.05)
    body.location.z = zc
    body.parent = root
    parts = [body]
    face = d + 0.001
    # zip-down front panel: a raised panel outlined by its zip
    pw, ph, pz = w * 0.84, h * 0.82, zc - h * 0.02
    parts.append(box(f'{rid}_front', (pw, 0.008, ph), (0, face, pz), body_m, bevel=0.01, parent=root))
    for sx in (-1, 1):
        parts.append(box(f'{rid}_zip{sx}', (0.006, 0.004, ph * 0.94), (sx * (pw / 2 - 0.004), face + 0.004, pz), web_m, parent=root))
    parts.append(box(f'{rid}_ziptop', (pw * 0.94, 0.004, 0.006), (0, face + 0.004, pz + ph / 2 - 0.004), web_m, parent=root))
    for sx in (-1, 1):  # orange zip pulls at the top corners
        parts.append(box(f'{rid}_pull{sx}', (0.012, 0.006, 0.026), (sx * (pw / 2 - 0.02), face + 0.008, pz + ph / 2 - 0.02), orange_m, parent=root))
    # full hook-and-loop field with the patch
    vz = pz + ph * 0.3
    parts.append(box(f'{rid}_velcro', (pw * 0.86, 0.004, ph * 0.26), (0, face + 0.005, vz), body_m, bevel=0.003, parent=root))
    parts.append(patch(f'{rid}_patch', (0.09, 0.006, 0.06), (0, face + 0.009, vz), patch_m, root))
    # laser-cut MOLLE: rows of slots cut into the panel
    for r in range(5):
        z = pz - ph * 0.36 + r * 0.032
        for c in range(4):
            x = -pw * 0.33 + c * (pw * 0.22)
            parts.append(box(f'{rid}_slot{r}_{c}', (0.046, 0.004, 0.007), (x, face + 0.0055, z), web_m, parent=root))
    # twin side compression straps with buckles
    for sx in (-1, 1):
        for zf in (-0.2, 0.16):
            z = zc + h * zf
            parts.append(box(f'{rid}_comp{sx}{zf}', (0.006, d * 0.86, 0.024), (sx * (w / 2 + 0.002), d * 0.5, z), web_m, parent=root))
            parts.append(box(f'{rid}_buckle{sx}{zf}', (0.01, 0.03, 0.03), (sx * (w / 2 + 0.006), d * 0.72, z), buckle_m, parent=root))
    parts.append(handle(f'{rid}_handle', Vector((0, d * 0.5, zc + h / 2)), 0.055, 0.03, web_m, root))
    # removable hip belt: short padded wings round the waist, orange piping on top
    bz = zc - h / 2 + 0.035
    for sx in (-1, 1):
        pts, ns = [], []
        for k in range(6):
            a = math.radians(18 + k * 9)  # 18..63 deg round from the spine
            pts.append(Vector((sx * 0.19 * math.sin(a), -0.15 + 0.15 * math.cos(a), bz)))
            ns.append(Vector((sx * math.sin(a), math.cos(a), 0)).normalized())
        parts.append(band(f'{rid}_hip{sx}', pts, ns, 0.07, 0.02, web_m, root))
        parts.append(band(f'{rid}_piping{sx}', [p + Vector((0, 0, 0.036)) for p in pts], ns, 0.006, 0.022, orange_m, root))
    parts += yokes(rid, root, zc + h / 2, web_m)
    mount = flag_mount(rid, root, (w / 2 + 0.01, d * 0.35, zc + h / 2 - 0.08))
    return root, parts + [mount]


def build_alice(rid, w, d, h, colour, drop):
    """Medium ALICE pack: olive-drab bag on an aluminium frame with a kidney pad, a top
    flap with two straps down the back, and three external pockets in a row."""
    body_m, web_m, patch_m, buckle_m = shared_mats(rid, colour)
    frame_m = mat('ruck_frame', 'alice_frame', rough=0.45, metal=0.6, role='ruck_frame')
    root = C.link(bpy.data.objects.new(rid, None))
    zc = -drop
    y0 = 0.05  # the frame holds the bag off the back
    top, bot = zc + h / 2, zc - h / 2
    # frame: two rails that curve back at the bottom into a shelf just under the bag, cross bars
    fx, fy = 0.16, 0.03
    f_top, f_bot = top + 0.03, bot - 0.035
    shelf_y = y0 + 0.06
    parts = []
    for sx in (-1, 1):
        parts.append(tube(f'{rid}_rail{sx}', [Vector((sx * fx, fy, f_top)), Vector((sx * fx, fy + 0.004, zc)), Vector((sx * fx, fy + 0.008, f_bot + 0.03)), Vector((sx * fx, (fy + shelf_y) / 2, f_bot)), Vector((sx * fx, shelf_y, f_bot - 0.004))], 0.011, frame_m, root))
    for i, z in enumerate((f_top, zc + 0.04, f_bot + 0.03)):
        parts.append(tube(f'{rid}_bar{i}', [Vector((-fx, fy + (0.008 if i == 2 else 0), z)), Vector((fx, fy + (0.008 if i == 2 else 0), z))], 0.009, frame_m, root))
    parts.append(tube(f'{rid}_shelf', [Vector((-fx, shelf_y, f_bot - 0.004)), Vector((fx, shelf_y, f_bot - 0.004))], 0.01, frame_m, root))
    # kidney pad across the lower frame, against the lower back
    kz = f_bot + 0.05
    pts, ns = [], []
    for k in range(7):
        x = -0.17 + k * (0.34 / 6)
        pts.append(Vector((x, 0.012 - 0.06 * (x / 0.17) ** 2, kz)))
        ns.append(Vector((0, 1, 0)))
    parts.append(band(f'{rid}_kidney', pts, ns, 0.085, 0.024, web_m, root))
    # the bag
    body = padded_body(f'{rid}_body', w, d, h, body_m, y0=y0, bevel=0.05, bulge=0.16)
    body.location.z = zc
    body.parent = root
    parts.append(body)
    back = y0 + d
    # top flap over the drawstring top, hanging down the back
    flap = box(f'{rid}_flap', (w * 1.02, d * 1.04, 0.05), (0, y0 + d / 2, top + 0.012), body_m, bevel=0.02, segments=2, parent=root)
    parts.append(flap)
    parts.append(box(f'{rid}_flapdrop', (w * 0.9, 0.03, 0.12), (0, back + 0.008, top - 0.05), body_m, bevel=0.012, parent=root))
    parts.append(patch(f'{rid}_patch', (0.084, 0.006, 0.056), (0, back + 0.026, top - 0.05), patch_m, root))
    # three external pockets in a row, each with its own flap, strap and buckle
    pz = bot + 0.1
    for i, x in enumerate((-0.118, 0.0, 0.118)):
        parts.append(box(f'{rid}_pocket{i}', (0.105, 0.065, 0.15), (x, back + 0.022, pz), body_m, bevel=0.022, segments=2, parent=root))
        parts.append(box(f'{rid}_pflap{i}', (0.112, 0.074, 0.03), (x, back + 0.026, pz + 0.075), body_m, bevel=0.01, parent=root))
        parts.append(box(f'{rid}_pstrap{i}', (0.018, 0.006, 0.07), (x, back + 0.058, pz + 0.035), web_m, parent=root))
        parts.append(box(f'{rid}_pbuckle{i}', (0.024, 0.008, 0.02), (x, back + 0.06, pz + 0.002), buckle_m, parent=root))
    # flap straps running down to the centre pocket
    for sx in (-1, 1):
        parts.append(box(f'{rid}_fstrap{sx}', (0.02, 0.006, 0.2), (sx * 0.06, back + 0.03, top - 0.12), web_m, parent=root))
    parts += yokes(rid, root, top, web_m)
    mount = flag_mount(rid, root, (fx + 0.012, fy, f_top - 0.02))
    return root, parts + [mount]


def merge_ruck(rid, root, parts, material):
    """All of a ruck's meshes as one mesh with one material: one draw call (see the module doc)."""
    meshes = [p for p in parts if p.type == 'MESH']
    for o in meshes:
        for mod in list(o.modifiers):
            with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
                bpy.ops.object.modifier_apply(modifier=mod.name)
        me = o.data
        for uv in list(me.uv_layers)[1:]:
            me.uv_layers.remove(uv)
        if not me.uv_layers:
            me.uv_layers.new(name='UVMap')
        me.uv_layers[0].name = 'UVMap'
        for ca in list(me.color_attributes):
            me.color_attributes.remove(ca)
        me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        me.attributes.new('_MAT', 'FLOAT_COLOR', 'CORNER')
        n = len(me.loops)
        uv = np.empty(n * 2, np.float32)
        me.uv_layers[0].data.foreach_get('uv', uv)
        uv = uv.reshape(n, 2)
        cols = np.empty((n, 4), np.float32)
        mats = np.empty((n, 4), np.float32)
        pmat = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get('material_index', pmat)
        ptot = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get('loop_total', ptot)
        lmat = np.repeat(pmat, ptot)
        for k, m in enumerate(me.materials):
            sel = lmat == k
            if not sel.any():
                continue
            b = m.node_tree.nodes['Principled BSDF']
            if m.get('rr_role') == 'ruck_patch':
                # patch() laid its UVs on the canvas already
                cols[sel] = (1.0, 1.0, 1.0, 1.0)
                # the patch the renderer used to draw was a little less rough than the fabric
                mats[sel] = (0.0, 0.75, 0.0, 0.0)
            else:
                uv[sel] = WHITE_UV
                cols[sel] = tuple(b.inputs['Base Color'].default_value)
                # what art/optimize.mjs made of the part's material: matte, not metallic
                mats[sel] = (0.0, max(float(b.inputs['Roughness'].default_value), 0.82), 0.0, 0.0)
        me.uv_layers[0].data.foreach_set('uv', uv.ravel())
        # look the attributes up again: adding one can leave older references stale
        col = me.color_attributes['Col']
        col.data.foreach_set('color', cols.ravel())
        me.attributes['_MAT'].data.foreach_set('color', mats.ravel())
        me.color_attributes.active_color = col
        me.color_attributes.render_color_index = me.color_attributes.find('Col')
    merged = C.join_objects(meshes, f'{rid}_mesh')
    merged.data.materials.clear()
    merged.data.materials.append(material)
    merged.data.polygons.foreach_set('material_index', np.zeros(len(merged.data.polygons), np.int32))
    merged.data.update()
    return merged


BUILDERS = {'slab': build_slab, 'yomp': build_yomp, 'alice': build_alice}


def main():
    C.reset_scene()
    out = os.path.join(C.ART, 'build', 'gear')
    os.makedirs(out, exist_ok=True)
    objs = []
    stats = {}
    # one material for every ruck: white, with the colours in the vertices and the patch canvas
    # painted on by the renderer
    ruck_m = C.principled('ruck', (1.0, 1.0, 1.0, 1.0), rough=0.85)
    C.set_role(ruck_m, 'ruck')
    for rid, (style, w, d, h, col, drop) in RUCKS.items():
        root, parts = BUILDERS[style](rid, w, d, h, col, drop)
        bpy.context.view_layer.update()
        stats[rid] = sum(C.tris(p) for p in parts if p.type == 'MESH')
        # the flag mount and other empties; the meshes are joined away by merge_ruck
        empties = [p for p in parts if p.type != 'MESH']
        objs += [root, merge_ruck(rid, root, parts, ruck_m)] + empties
    C.export_glb(os.path.join(out, 'gear.glb'), objs, attributes=True)
    with open(os.path.join(out, 'gear.json'), 'w') as f:
        json.dump({'tris': stats, 'rucks': {k: {'style': v[0], 'w': v[1], 'd': v[2], 'h': v[3]} for k, v in RUCKS.items()}}, f, indent=1)
    print('=== gear', stats)


main()
