"""Build rucker and staff characters from CC0 MakeHuman assets with MPFB.

    blender -b --python art/blender/build_ruckers.py -- [--only r1,r2]

For each variant in art/ruckers.json:
  1. MakeHuman body from macro settings (gender, age, muscle, weight, height...).
  2. game_engine rig (53 bones), then a low-poly body proxy and the skin.
  3. CC0 garments fitted by MakeHuman's own proxy fitting, then recoloured in
     code: the tee is neutralised to near-white so the renderer can tint it to
     the team colour; bottoms are neutralised and tinted to the kit colour.
  4. Programmed gear that has to fit this body: a cap sized to the head and
     hair, ruck shoulder straps and a sternum strap laid over the tee.
  5. Sockets (empties parented to bones) where the renderer attaches the ruck,
     flag and hand-held items.
Raw GLBs and a stats JSON land in art/build/ruckers/; art/optimize.mjs makes the
shipped files.
"""
import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rr_common as C  # noqa: E402

from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402

PROXY = {'male': 'male1591', 'female': 'female1605'}
# Per-part triangle targets (see STYLE.md "Budgets").
TRI_TARGET = {'hair': 2400, 'top': 2200, 'under': 1500, 'bottom': 1700, 'shoes': 1300}
# Outer layers are pushed out along their normals so the layer below never pokes through.
INFLATE = {'top': 0.0045, 'under': 0.0015, 'bottom': 0.0028, 'shoes': 0.0015}
TEX = {'skin': 1024, 'hair': 512, 'top': 512, 'under': 256, 'bottom': 512, 'shoes': 512, 'eyes': 128, 'brows': 256}
LOW_POLY_GARMENTS = {'cortu_jeans_shorts', 'cortu_cargo_pants'}


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument('--only', default='')
    p.add_argument('--out', default=os.path.join(C.ART, 'build', 'ruckers'))
    return p.parse_args(argv)


def macro_for(v):
    m = {'gender': 1.0 if v['sex'] == 'male' else 0.0, 'age': 0.5, 'muscle': 0.5, 'weight': 0.5,
         'proportions': 0.5, 'height': 0.5, 'cupsize': 0.5, 'firmness': 0.5,
         'race': {'asian': 0.33, 'caucasian': 0.34, 'african': 0.33}}
    for k, val in v['macro'].items():
        m[k] = val
    return m


def add_part(bm, name, kind, *, subdiv=0):
    folder = {'Eyes': ['eyes'], 'Eyebrows': ['eyebrows'], 'Hair': ['hair'], 'Clothes': ['clothes']}[kind]
    path = C.find_asset(name, folder, ('.mhclo',))
    return HumanService.add_mhclo_asset(path, bm, asset_type=kind, subdiv_levels=subdiv, material_type='GAMEENGINE')


def eval_mesh_world(obj):
    deps = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(deps)
    me = ev.to_mesh()
    mw = obj.matrix_world
    verts = [mw @ v.co for v in me.vertices]
    polys = [tuple(p.vertices) for p in me.polygons]
    ev.to_mesh_clear()
    return verts, polys


def bvh_of(obj):
    verts, polys = eval_mesh_world(obj)
    return BVHTree.FromPolygons(verts, polys), verts


def ray_hit(bvh, origin, direction):
    loc, normal, _i, _d = bvh.ray_cast(Vector(origin), Vector(direction).normalized(), 5.0)
    return (loc, normal) if loc is not None else (None, None)


def catmull(points, samples):
    out = []
    n = len(points)
    for i in range(n - 1):
        p0, p1, p2, p3 = points[max(i - 1, 0)], points[i], points[i + 1], points[min(i + 2, n - 1)]
        for j in range(samples):
            t = j / samples
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(points[-1])
    return out


def ribbon(name, centre_line, bvh, width, thickness, mat, offset=0.007):
    """Strap laid on a surface: project each sample, offset along the normal, extrude to a flat band."""
    pts, nrm = [], []
    for p in centre_line:
        loc, n, _i, _d = bvh.find_nearest(p)
        pts.append(loc + n * offset)
        nrm.append(n)
    me = bpy.data.meshes.new(name)
    obj = C.link(bpy.data.objects.new(name, me))
    bmx = bmesh.new()
    rows = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = t.cross(nrm[i]).normalized()
        outer = [bmx.verts.new(p - side * width / 2), bmx.verts.new(p + side * width / 2)]
        inner = [bmx.verts.new(v.co - nrm[i] * thickness) for v in outer]
        rows.append(outer + inner)
    for i in range(len(rows) - 1):
        a, b = rows[i], rows[i + 1]
        bmx.faces.new((a[0], a[1], b[1], b[0]))  # outside
        bmx.faces.new((a[2], b[2], b[3], a[3]))  # inside
        bmx.faces.new((a[0], b[0], b[2], a[2]))  # edges
        bmx.faces.new((a[1], a[3], b[3], b[1]))
    bmesh.ops.recalc_face_normals(bmx, faces=bmx.faces)
    bmx.to_mesh(me)
    bmx.free()
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = False
    return obj


def make_cap(name, head_top, head_w, head_d, rim_z, mat_cap, mat_dark, tilt=0.018):
    """Six-panel style cap: an ellipsoid crown cut at a rim tilted back, plus a curved bill.

    Forward is -Y. The rim is `tilt` higher at the front than at rim_z and lower at the back,
    which keeps the bill above the eyes like a cap worn for rucking."""
    me = bpy.data.meshes.new(name)
    obj = C.link(bpy.data.objects.new(name, me))
    bmx = bmesh.new()
    seg, rings = 20, 7
    cx, cy = head_top.x, head_top.y
    rx, ry, rz = head_w * 0.54, head_d * 0.55, max(0.06, head_top.z - rim_z + 0.012)
    grid = []
    for r in range(rings + 1):
        phi = (r / rings) * (math.pi / 2)  # 0 at rim, pi/2 at top
        row = []
        for s in range(seg):
            th = 2 * math.pi * s / seg
            k = math.cos(phi)
            rim = rim_z - tilt * math.sin(th)
            zz = rim + (rim_z + rz - rim) * math.sin(phi)
            row.append(bmx.verts.new((cx + math.cos(th) * rx * k, cy + math.sin(th) * ry * k, zz)))
        grid.append(row)
    for r in range(rings):
        for s in range(seg):
            a, b = grid[r][s], grid[r][(s + 1) % seg]
            c, d = grid[r + 1][(s + 1) % seg], grid[r + 1][s]
            bmx.faces.new((a, b, c, d))
    top = bmx.verts.new((cx, cy, rim_z + rz + 0.004))
    for s in range(seg):
        bmx.faces.new((grid[rings][s], grid[rings][(s + 1) % seg], top))
    # bill: forward is -Y
    bill_rows = []
    nb, depth = 9, head_d * 0.62
    for j in range(3):
        f = j / 2
        row = []
        for i in range(nb):
            u = (i / (nb - 1)) * 2 - 1
            ang = u * 1.05
            ex, ey = math.sin(ang) * rx * 0.98, -math.cos(ang) * ry * 0.98
            x = cx + ex * (1 + f * 0.05)
            y = cy + ey - f * depth * (1 - 0.35 * u * u)
            z = rim_z + tilt * math.cos(ang) + 0.004 - f * 0.014 - f * abs(u) * 0.01
            row.append(bmx.verts.new((x, y, z)))
        bill_rows.append(row)
    bill_faces = []
    for j in range(2):
        for i in range(nb - 1):
            bill_faces.append(bmx.faces.new((bill_rows[j][i], bill_rows[j][i + 1], bill_rows[j + 1][i + 1], bill_rows[j + 1][i])))
    bmesh.ops.recalc_face_normals(bmx, faces=bmx.faces)
    bmx.to_mesh(me)
    bmx.free()
    me.materials.append(mat_cap)
    me.materials.append(mat_dark)
    nbill = len(bill_faces)
    for p in me.polygons[-nbill:]:
        p.material_index = 0
    for p in me.polygons:
        p.use_smooth = True
    sol = obj.modifiers.new('thick', 'SOLIDIFY')
    sol.thickness = 0.005
    sol.offset = 1
    sol.material_offset = 1  # inside of the cap uses the dark lining
    return obj


def add_inflate(obj, amount):
    mod = obj.modifiers.new('rr_inflate', 'DISPLACE')
    mod.direction = 'NORMAL'
    mod.mid_level = 0.0
    mod.strength = amount
    arm = obj.modifiers.find('Armature')
    if arm >= 0:
        obj.modifiers.move(obj.modifiers.find(mod.name), arm)


def remove_covered(target, occluders, max_dist):
    """Delete faces of `target` hidden under the `occluders` (hidden-surface removal for layered clothes).

    A vertex is covered when a ray along its normal hits an occluder from the inside within
    max_dist. The covered set is eroded by one ring so borders never open a gap.
    """
    bvhs = [bvh_of(o)[0] for o in occluders]
    mw = target.matrix_world
    n3 = mw.to_3x3()
    me = target.data
    covered = []
    for v in me.vertices:
        co = mw @ v.co
        n = (n3 @ v.normal).normalized()
        hit = False
        for bvh in bvhs:
            loc, hn, _i, _d = bvh.ray_cast(co + n * 0.0005, n, max_dist)
            if loc is not None and hn.dot(n) > 0.2:
                hit = True
                break
        covered.append(hit)
    bmx = bmesh.new()
    bmx.from_mesh(me)
    bmx.verts.ensure_lookup_table()
    eroded = [covered[v.index] and all(covered[e.other_vert(v).index] for e in v.link_edges) for v in bmx.verts]
    faces = [f for f in bmx.faces if all(eroded[v.index] for v in f.verts)]
    removed = len(faces)
    bmesh.ops.delete(bmx, geom=faces, context='FACES_ONLY')
    loose = [v for v in bmx.verts if not v.link_faces]
    bmesh.ops.delete(bmx, geom=loose, context='VERTS')
    bmx.to_mesh(me)
    bmx.free()
    me.update()
    return removed


def stripe_vest(obj, z_bands, mat_reflective):
    """Cut reflective bands into a hi-vis top at fixed heights (world z)."""
    me = obj.data
    mw = obj.matrix_world
    inv = mw.inverted()
    bmx = bmesh.new()
    bmx.from_mesh(me)
    for z0, z1 in z_bands:
        for z in (z0, z1):
            co = inv @ Vector((0, 0, z))
            no = (inv.to_3x3() @ Vector((0, 0, 1))).normalized()
            geom = list(bmx.verts) + list(bmx.edges) + list(bmx.faces)
            bmesh.ops.bisect_plane(bmx, geom=geom, plane_co=co, plane_no=no)
    me.materials.append(mat_reflective)
    slot = len(me.materials) - 1
    for f in bmx.faces:
        zc = (mw @ f.calc_center_median()).z
        if any(z0 < zc < z1 for z0, z1 in z_bands):
            f.material_index = slot
    bmx.to_mesh(me)
    bmx.free()


def build(v, out_dir):
    C.reset_scene()
    vid = v['id']
    print(f'=== building {vid}')
    bm = HumanService.create_human(mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True,
                                   feet_on_ground=True, scale=0.1, macro_detail_dict=macro_for(v))
    rig = HumanService.add_builtin_rig(bm, 'game_engine', import_weights=True)
    rig.name = vid
    rig.data.name = vid + '_armature'
    proxy_path = C.find_asset(PROXY[v['sex']], ['proxymeshes'], ('.proxy',))
    body = HumanService.add_mhclo_asset(proxy_path, bm, asset_type='Proxymeshes', subdiv_levels=0, material_type='NONE')
    skin = C.find_asset(v['skin'], ['skins'], ('.mhmat',))
    HumanService.set_character_skin(skin, bm, bodyproxy=body, skin_type='GAMEENGINE')

    parts = {'body': body}
    parts['eyes'] = add_part(bm, 'low-poly', 'Eyes')
    parts['brows'] = add_part(bm, v['brows'], 'Eyebrows')
    parts['hair'] = add_part(bm, v['hair'], 'Hair')
    if v.get('under'):
        parts['under'] = add_part(bm, v['under'], 'Clothes')
    parts['top'] = add_part(bm, v['top'], 'Clothes')
    parts['bottom'] = add_part(bm, v['bottom'], 'Clothes', subdiv=1 if v['bottom'] in LOW_POLY_GARMENTS else 0)
    parts['shoes'] = add_part(bm, v['shoes'], 'Clothes')

    # The full-resolution basemesh only served for fitting.
    bpy.data.objects.remove(bm, do_unlink=True)
    bpy.context.view_layer.update()

    for key, obj in parts.items():
        obj.name = f'{vid}_{key}'
        C.apply_modifiers(obj, 'SUBSURF')
        if key in TRI_TARGET:
            n = C.tris(obj)
            if n > TRI_TARGET[key]:
                C.add_decimate(obj, TRI_TARGET[key] / n)
        if key in INFLATE:
            add_inflate(obj, INFLATE[key])
    bpy.context.view_layer.update()
    # hidden-surface removal, inner layers first
    garments = [parts[k] for k in ('top', 'under', 'bottom', 'shoes') if k in parts]
    culled = {'body': remove_covered(body, garments, 0.045)}
    if 'under' in parts:
        culled['under'] = remove_covered(parts['under'], [parts['top']], 0.03)
    culled['bottom'] = remove_covered(parts['bottom'], [parts['top']], 0.035)
    print(f'=== {vid}: hidden faces removed {culled}')

    # ---- materials -------------------------------------------------------
    def mat_of(obj):
        return obj.data.materials[0] if obj.data.materials else None

    m = mat_of(body)
    m.name = f'{vid}_skin'
    C.set_role(m, 'skin')
    C.process_image(C.image_of(m), TEX['skin'], key=f'{vid}_skin')

    m = mat_of(parts['eyes'])
    m.name = f'{vid}_eyes'
    C.set_role(m, 'eyes')
    eye_img = C.image_of(m)
    eye_png = os.path.join(C.MH, 'system_assets', 'eyes', 'materials', f"{v['eyes']}_eye.png")
    if eye_img and os.path.exists(eye_png):
        eye_img.filepath = eye_png
        eye_img.reload()
    C.process_image(eye_img, TEX['eyes'], key=f"eyes_{v['eyes']}")

    m = mat_of(parts['brows'])
    m.name = f'{vid}_brows'
    C.set_role(m, 'brows', alpha='mask')
    C.process_image(C.image_of(m), TEX['brows'], key=f"brows_{v['brows']}")

    m = mat_of(parts['hair'])
    m.name = f'{vid}_hair'
    C.set_role(m, 'hair', alpha='mask')
    C.set_base_factor(m, C.color(v.get('hairTint', '#ffffff')))
    C.process_image(C.image_of(m), TEX['hair'], key=f"hair_{v['hair']}")
    C.process_image(C.image_of(m, 'Normal'), TEX['hair'], key=f"hair_{v['hair']}_n")

    top_role = 'kit_vest' if v.get('topHiVis') else 'kit_top'
    m = mat_of(parts['top'])
    m.name = f'{vid}_{top_role}'
    C.set_role(m, top_role)
    C.process_image(C.image_of(m), TEX['top'], gray=True, key=f"top_{v['top']}_g")
    if v.get('topHiVis'):
        C.drop_texture(m)
        C.set_base_factor(m, C.color('hivis'))
        C.set_role(m, top_role, emissive=0.18)

    if 'under' in parts:
        m = mat_of(parts['under'])
        m.name = f'{vid}_kit_under'
        C.set_role(m, 'kit_under')
        C.set_base_factor(m, C.color(v.get('underColor', 'kit_ranger')))
        C.process_image(C.image_of(m), TEX['under'], gray=True, key=f"under_{v['under']}_g")

    m = mat_of(parts['bottom'])
    m.name = f'{vid}_kit_bottom'
    C.set_role(m, 'kit_bottom')
    C.set_base_factor(m, C.color(v['bottomColor']))
    C.process_image(C.image_of(m), TEX['bottom'], gray=True, key=f"bottom_{v['bottom']}_g")
    C.process_image(C.image_of(m, 'Normal'), TEX['bottom'], key=f"bottom_{v['bottom']}_n")

    m = mat_of(parts['shoes'])
    m.name = f'{vid}_shoes'
    C.set_role(m, 'shoes')
    C.process_image(C.image_of(m), TEX['shoes'], key=f"shoes_{v['shoes']}")
    C.process_image(C.image_of(m, 'Normal'), TEX['shoes'], key=f"shoes_{v['shoes']}_n")

    bpy.context.view_layer.update()

    # ---- landmarks (rest pose, world space, Blender axes: front is -Y) ------
    W = lambda b: C.bone_world(rig, b)  # noqa: E731
    neck_h, _ = W('neck_01')
    sp3_h, _ = W('spine_03')
    up_l, _ = W('upperarm_l')
    head_h, head_t = W('head')
    outer = parts['top']
    bvh_top, top_verts = bvh_of(outer)
    bvh_body, body_verts = bvh_of(body)
    z_chest = sp3_h.z + 0.07
    z_ruck = sp3_h.z + 0.10

    def back_y(z, x=0.0):
        loc, _n = ray_hit(bvh_top, (x, 1.5, z), (0, -1, 0))
        return loc.y if loc else 0.12

    def front_y(z, x):
        loc, _n = ray_hit(bvh_top, (x, -1.5, z), (0, 1, 0))
        return loc.y if loc else -0.12

    def top_z(x, y=None):
        y = sp3_h.y if y is None else y
        loc, _n = ray_hit(bvh_top, (x, y, 3.0), (0, 0, -1))
        return loc.z if loc else neck_h.z

    sockets = []
    sockets.append(C.add_socket(rig, 'socket_ruck', 'spine_03', Vector((0.0, back_y(z_ruck) + 0.004, z_ruck))))
    # original (unmasked) vertices: evaluated ones lose the faces hidden under clothes, which shifts indices
    head_verts = [co for co, g in zip(C.world_verts(body), C.dominant_groups(body)) if g == 'head']
    hz = max(co.z for co in head_verts)
    hx0, hx1 = min(co.x for co in head_verts), max(co.x for co in head_verts)
    hy0, hy1 = min(co.y for co in head_verts), max(co.y for co in head_verts)
    sockets.append(C.add_socket(rig, 'socket_head', 'head', Vector(((hx0 + hx1) / 2, hy0 + 0.01, hz - 0.06))))
    for side in ('l', 'r'):
        hh, ht = W('hand_' + side)
        mid, _ = W('middle_01_' + side)
        sockets.append(C.add_socket(rig, 'socket_hand_' + side, 'hand_' + side, (hh + mid) / 2))

    # ---- programmed gear -------------------------------------------------
    webbing = C.principled(f'{vid}_webbing', C.color('webbing'), rough=0.9, double=True)
    C.set_role(webbing, 'webbing')
    gear = []
    shoulder_x = up_l.x
    for s in (1, -1):
        xt = s * (0.055 + 0.42 * (shoulder_x - 0.055))
        zt = top_z(xt)
        zf = z_chest - 0.02
        zb = z_ruck + 0.02
        ctrl = [
            Vector((s * 0.128, front_y(zf, s * 0.128), zf)),
            Vector((s * 0.12, front_y((zf + zt) / 2 + 0.03, s * 0.12), (zf + zt) / 2 + 0.03)),
            Vector((xt, sp3_h.y - 0.01, zt)),
            Vector((s * 0.112, back_y((zt + zb) / 2 + 0.03, s * 0.112), (zt + zb) / 2 + 0.03)),
            Vector((s * 0.105, back_y(zb, s * 0.105), zb)),
        ]
        line = catmull(ctrl, 5)
        gear.append(ribbon(f'{vid}_strap_{"l" if s > 0 else "r"}', line, bvh_top, 0.05, 0.008, webbing))
    zs = z_chest + 0.05
    xs = [i / 6 * 0.25 - 0.125 for i in range(7)]
    st_line = [Vector((x, front_y(zs, x), zs)) for x in xs]
    gear.append(ribbon(f'{vid}_sternum', st_line, bvh_top, 0.022, 0.006, webbing, offset=0.016))
    # all webbing shares one material: one mesh, one draw call
    gear = [C.join_objects(gear, f'{vid}_straps')]
    for g in gear:
        C.copy_weights_from(g, outer)
        C.skin_to(g, rig)

    if v.get('cap'):
        cap_mat = C.principled(f'{vid}_kit_cap', C.color(v.get('capColor', 'kit_ranger')), rough=0.85)
        C.set_role(cap_mat, 'kit_cap')
        lining = C.principled(f'{vid}_cap_lining', C.color('kit_black'), rough=0.9)
        C.set_role(lining, 'kit_cap_lining')
        hair_verts, _p = eval_mesh_world(parts['hair'])
        rim_z = hz - 0.072
        above = [co for co in hair_verts if co.z > rim_z] + [co for co in head_verts if co.z > rim_z]
        w = max(hx1 - hx0, max(co.x for co in above) - min(co.x for co in above))
        d = max(hy1 - hy0, max(co.y for co in above) - min(co.y for co in above))
        top_pt = Vector(((hx0 + hx1) / 2, (hy0 + hy1) / 2 + 0.006, max(co.z for co in above)))
        cap = make_cap(f'{vid}_cap', top_pt, w * 1.04, d * 1.03, rim_z, cap_mat, lining)
        cap.parent = rig
        cap.parent_type = 'BONE'
        cap.parent_bone = 'head'
        bpy.context.view_layer.update()
        cap.matrix_world = Matrix.Identity(4)
        gear.append(cap)

    if v.get('topHiVis'):
        refl = C.principled(f'{vid}_reflective', C.color('reflective'), rough=0.35, metal=0.4)
        C.set_role(refl, 'reflective', emissive=0.25)
        stripe_vest(parts['top'], [(z_chest - 0.11, z_chest - 0.075), (z_chest - 0.29, z_chest - 0.255)], refl)

    # ---- stats + export --------------------------------------------------
    bpy.context.view_layer.update()
    export_objs = [rig] + list(parts.values()) + gear + sockets
    meshes = [o for o in export_objs if o.type == 'MESH']
    stats = {
        'id': vid, 'role': v.get('role', 'rucker'), 'sex': v['sex'],
        'height': round(max(co.z for co in body_verts), 3),
        'tris': {o.name.replace(vid + '_', ''): C.tris(o) for o in meshes},
        'bones': len(rig.data.bones),
        'sockets': {s.name: [round(c, 4) for c in s.matrix_world.translation] for s in sockets},
    }
    stats['tris_total'] = sum(stats['tris'].values())
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, f'{vid}.json'), 'w') as f:
        json.dump(stats, f, indent=1)
    C.export_glb(os.path.join(out_dir, f'{vid}.glb'), export_objs)
    print(f"=== {vid}: {stats['tris_total']} tris, height {stats['height']} m")
    return stats


def main():
    a = parse_args()
    spec = C.load_json('ruckers.json')
    only = {s for s in a.only.split(',') if s}
    done = []
    for v in spec['variants']:
        if only and v['id'] not in only:
            continue
        done.append(build(v, a.out))
    print('=== built', [d['id'] for d in done])


main()
