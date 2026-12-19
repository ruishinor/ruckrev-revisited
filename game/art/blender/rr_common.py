"""Shared helpers for the Ruck Rush Blender asset scripts.

Everything here runs inside Blender (bpy + bundled numpy). Scripts are
deterministic: same inputs, same GLBs. See art/README.md for how to run them.
"""
import glob
import json
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ART = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAME = os.path.dirname(ART)
MH = os.environ.get('RR_MH', '/opt/mh')
TMP = os.environ.get('RR_TMP', os.path.join('/tmp', 'rr-art'))
os.makedirs(TMP, exist_ok=True)


def load_json(name):
    with open(os.path.join(ART, name)) as f:
        return json.load(f)


PALETTE = load_json('palette.json')


def color(name_or_hex):
    """Linear RGBA from a palette name or #rrggbb."""
    h = PALETTE['colors'].get(name_or_hex, name_or_hex)
    h = h.lstrip('#')
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, 1.0)


def reset_scene():
    bpy.ops.wm.read_homefile(use_empty=True)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures, bpy.data.objects):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def find_asset(name, kinds, exts=('.mhclo', '.proxy', '.mhmat')):
    roots = [os.path.join(MH, 'system_assets')] + sorted(glob.glob(os.path.join(MH, 'packs', '*')))
    for root in roots:
        for kind in kinds:
            d = os.path.join(root, kind, name)
            if os.path.isdir(d):
                for ext in exts:
                    files = sorted(glob.glob(os.path.join(d, '*' + ext)))
                    if files:
                        return files[0]
    raise FileNotFoundError(f'MakeHuman asset {name} ({kinds}) not found under {MH}')


def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def tris(obj):
    deps = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(deps)
    me = ev.to_mesh()
    n = sum(len(p.vertices) - 2 for p in me.polygons)
    ev.to_mesh_clear()
    return n


# ---------------------------------------------------------------------------
# Images


def image_of(mat, slot='Base Color'):
    if not mat or not mat.node_tree:
        return None
    bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf:
        return None
    sock = bsdf.inputs.get(slot)
    if not sock or not sock.is_linked:
        return None
    node = sock.links[0].from_node
    # normal maps go through a Normal Map node
    if node.type == 'NORMAL_MAP':
        inp = node.inputs.get('Color')
        node = inp.links[0].from_node if inp and inp.is_linked else None
    return node.image if node is not None and node.type == 'TEX_IMAGE' else None


def process_image(img, size, *, gray=False, brighten=None, key=None):
    """Resize (and optionally neutralise) an image, save it as PNG in TMP and point the image at it."""
    if img is None:
        return None
    if img.size[0] == 0:
        img.reload()
    w, h = img.size
    if max(w, h) > size:
        img.scale(size, size) if w == h else img.scale(size, max(1, round(h * size / w)))
    if gray or brighten:
        px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
        if gray:
            lum = px[:, 0] * 0.2126 + px[:, 1] * 0.7152 + px[:, 2] * 0.0722
            # normalise so the fabric reads near-white and tints predictably
            hi = np.percentile(lum[px[:, 3] > 0.5] if (px[:, 3] > 0.5).any() else lum, 92)
            lum = np.clip(lum / max(hi, 1e-3) * 0.92, 0, 1)
            px[:, 0] = px[:, 1] = px[:, 2] = lum
        if brighten:
            px[:, :3] = np.clip(px[:, :3] * brighten, 0, 1)
        img.pixels.foreach_set(px.ravel())
    name = key or bpy.path.clean_name(img.name)
    path = os.path.join(TMP, f'{name}.png')
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    return img


# ---------------------------------------------------------------------------
# Materials


def principled(name, base=(0.8, 0.8, 0.8, 1.0), rough=0.8, metal=0.0, double=False, emission=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = base
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emission:
        b.inputs['Emission Color'].default_value = emission[0]
        b.inputs['Emission Strength'].default_value = emission[1]
    m.use_backface_culling = not double
    return m


def set_role(mat, role, **extras):
    mat['rr_role'] = role
    for k, v in extras.items():
        mat['rr_' + k] = v


def drop_texture(mat):
    """Remove the base colour texture link (keeps normal maps)."""
    b = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    for sock in ('Base Color', 'Alpha'):
        for l in list(b.inputs[sock].links):
            mat.node_tree.links.remove(l)
    b.inputs['Alpha'].default_value = 1.0


def apply_modifiers(obj, kind):
    """Apply every modifier of `kind` (e.g. 'SUBSURF') on obj, keeping the rest of the stack."""
    for mod in [m for m in obj.modifiers if m.type == kind]:
        mod.show_viewport = True
        if kind == 'SUBSURF':
            mod.levels = max(mod.levels, mod.render_levels)
        with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj]):
            bpy.ops.object.modifier_apply(modifier=mod.name)


def set_base_factor(mat, rgba):
    b = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    # with a texture linked, Blender's exporter reads the factor from a Mix/RGB multiply; we
    # instead record it as an extra and apply it in art/optimize.mjs
    mat['rr_factor'] = [round(c, 5) for c in rgba]
    if not b.inputs['Base Color'].is_linked:
        b.inputs['Base Color'].default_value = rgba


# ---------------------------------------------------------------------------
# Geometry helpers


def add_decimate(obj, ratio):
    if ratio >= 0.999:
        return
    mod = obj.modifiers.new('rr_decimate', 'DECIMATE')
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    # decimate before the armature
    while obj.modifiers.find(mod.name) > 0:
        obj.modifiers.move(obj.modifiers.find(mod.name), obj.modifiers.find(mod.name) - 1)


def world_verts(obj):
    mw = obj.matrix_world
    return [mw @ v.co for v in obj.data.vertices]


def dominant_groups(obj):
    names = {g.index: g.name for g in obj.vertex_groups}
    out = []
    for v in obj.data.vertices:
        best, bw = None, 0.0
        for g in v.groups:
            if g.weight > bw:
                best, bw = names.get(g.group), g.weight
        out.append(best)
    return out


def bone_world(rig, name):
    b = rig.data.bones[name]
    return rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local


def add_socket(rig, name, bone, world_pos, coll=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.05
    link(e, coll)
    e.parent = rig
    e.parent_type = 'BONE'
    e.parent_bone = bone
    bpy.context.view_layer.update()
    e.matrix_world = Matrix.Translation(world_pos)
    return e


def copy_weights_from(target, source, k=3):
    """Skin `target` by inverse-distance blending the k nearest `source` vertex weights."""
    from mathutils.kdtree import KDTree
    sv = world_verts(source)
    kd = KDTree(len(sv))
    for i, co in enumerate(sv):
        kd.insert(co, i)
    kd.balance()
    snames = {g.index: g.name for g in source.vertex_groups}
    groups = {}
    for name in snames.values():
        groups[name] = target.vertex_groups.get(name) or target.vertex_groups.new(name=name)
    mw = target.matrix_world
    for v in target.data.vertices:
        near = kd.find_n(mw @ v.co, k)
        acc = {}
        tot = 0.0
        for co, idx, dist in near:
            w = 1.0 / max(dist, 1e-4)
            tot += w
            for g in source.data.vertices[idx].groups:
                n = snames[g.group]
                acc[n] = acc.get(n, 0.0) + g.weight * w
        for n, val in acc.items():
            if val / tot > 0.01:
                groups[n].add([v.index], val / tot, 'REPLACE')


def join_objects(objs, name):
    """Join mesh objects into the first one and rename it (materials with the same name share a slot)."""
    target = objs[0]
    with bpy.context.temp_override(active_object=target, object=target, selected_objects=list(objs),
                                   selected_editable_objects=list(objs)):
        bpy.ops.object.join()
    target.name = name
    target.data.name = name
    return target


def skin_to(obj, rig):
    obj.parent = rig
    obj.parent_type = 'OBJECT'
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig


def export_glb(path, objects, *, animations=False, attributes=False):
    """attributes: also export mesh attributes whose names start with an underscore (e.g. _MAT)."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_image_format='WEBP',
        export_image_quality=86,
        export_skins=True,
        export_def_bones=False,
        export_all_influences=False,
        export_morph=False,
        export_animations=animations,
        export_extras=True,
        export_cameras=False,
        export_lights=False,
        export_vertex_color='ACTIVE',
        export_attributes=attributes,
        export_rest_position_armature=True,
    )
