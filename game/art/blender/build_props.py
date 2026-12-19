"""Environment and event props for Ruck Rush, generated procedurally in Blender.

    blender -b --python art/blender/build_props.py -- [--out art/build/props]

No external assets: every shape is built here from code. Each prop is ONE mesh with
per-vertex colours on one shared matte material (role 'prop'), so the game can draw
hundreds of them with a single InstancedMesh per prop. Parts that show a runtime
texture (brand banners, flags) are child meshes with UVs and a 'banner_*' role.
Grass uses its own double-sided material (role 'grass').

Trees also get a '_lod' twin (about a quarter of the triangles) for distant instances.
Blender is Z-up; the exporter converts to glTF Y-up (Blender -Y becomes game +Z).
"""
import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rr_common as C  # noqa: E402

V = Vector
TAU = math.pi * 2


def parse_args():
    import argparse
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument('--out', default=os.path.join(C.ART, 'build', 'props'))
    p.add_argument('--only', default='')
    return p.parse_args(argv)


def col(name):
    return V(C.color(name)[:3])


def rgba(c, k=1.0):
    return (max(0.0, c[0] * k), max(0.0, c[1] * k), max(0.0, c[2] * k), 1.0)


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return a * (1 - t) + b * t


class Part:
    """One bmesh with a point-domain float colour layer ('Col') and optional UVs."""

    def __init__(self, uv=False):
        self.bm = bmesh.new()
        self.col = self.bm.verts.layers.float_color.new('Col')
        self.uv = self.bm.loops.layers.uv.new('UVMap') if uv else None

    def v(self, co, c):
        vert = self.bm.verts.new(co)
        vert[self.col] = rgba(c) if isinstance(c, Vector) else c
        return vert

    def f(self, verts, smooth=True, uvs=None):
        face = self.bm.faces.new(verts)
        face.smooth = smooth
        if uvs and self.uv is not None:
            for loop, uv in zip(face.loops, uvs):
                loop[self.uv].uv = uv
        return face

    def tris(self):
        return sum(len(f.verts) - 2 for f in self.bm.faces)

    def to_object(self, name, mat):
        me = bpy.data.meshes.new(name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        me.materials.append(mat)
        ob = bpy.data.objects.new(name, me)
        C.link(ob)
        ca = me.color_attributes.get('Col')
        if ca is not None:
            me.color_attributes.active_color = ca
            try:
                me.color_attributes.render_color_index = me.color_attributes.find('Col')
            except AttributeError:
                pass
        return ob


# ---------------------------------------------------------------------------
# shape helpers


def frame(axis):
    ax = axis.normalized()
    up = V((0, 0, 1)) if abs(ax.z) < 0.9 else V((1, 0, 0))
    u = ax.cross(up).normalized()
    w = ax.cross(u).normalized()
    return ax, u, w


def tube(P, p0, p1, r0, r1, sides, color_fn, rings=1, cap_top=False, cap_bottom=False, smooth=True):
    axis = p1 - p0
    _ax, u, w = frame(axis)
    rows = []
    for i in range(rings + 1):
        t = i / rings
        c = p0 + axis * t
        r = r0 + (r1 - r0) * t
        row = []
        for k in range(sides):
            a = TAU * k / sides
            co = c + (u * math.cos(a) + w * math.sin(a)) * r
            row.append(P.v(co, color_fn(t, a, co)))
        rows.append(row)
    for i in range(rings):
        for k in range(sides):
            P.f([rows[i][k], rows[i][(k + 1) % sides], rows[i + 1][(k + 1) % sides], rows[i + 1][k]], smooth)
    if cap_top:
        c = P.v(p1, color_fn(1.0, 0.0, p1))
        for k in range(sides):
            P.f([c, rows[-1][k], rows[-1][(k + 1) % sides]], smooth)
    if cap_bottom:
        c = P.v(p0, color_fn(0.0, 0.0, p0))
        for k in range(sides):
            P.f([c, rows[0][(k + 1) % sides], rows[0][k]], smooth)
    return rows


def box(P, center, size, c, smooth=False):
    cx, cy, cz = center
    sx, sy, sz = (s / 2 for s in size)
    vs = [P.v(V((cx + x * sx, cy + y * sy, cz + z * sz)), c) for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)]
    for q in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)):
        P.f([vs[i] for i in q], smooth)


def blob(P, center, radius, subdiv, seed, amp, color_fn, squash=(1, 1, 1), floor=None, freq=1.6, smooth=True):
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdiv, radius=1.0)
    off = V((seed * 1.7, seed * 0.9, seed * 2.3))
    out = {}
    for vt in tmp.verts:
        d = vt.co.normalized()
        n = noise.noise(d * freq + off) + 0.45 * noise.noise(d * freq * 2.3 + off * 1.9)
        rr = radius * (1 + amp * n)
        co = V((d.x * rr * squash[0], d.y * rr * squash[1], d.z * rr * squash[2])) + center
        if floor is not None and co.z < floor:
            co.z = floor + (co.z - floor) * 0.12
        out[vt] = P.v(co, color_fn(co, d, n))
    for fc in tmp.faces:
        P.f([out[x] for x in fc.verts], smooth)
    tmp.free()


def lathe(P, profile, sides, color_fn, smooth=True):
    """Revolve [(r, z), ...] (bottom to top) around Z. r == 0 points become poles."""
    rows = []
    for i, (r, z) in enumerate(profile):
        if r == 0:
            rows.append([P.v(V((0, 0, z)), color_fn(i, z, 0.0))])
            continue
        rows.append([P.v(V((r * math.cos(TAU * k / sides), r * math.sin(TAU * k / sides), z)), color_fn(i, z, TAU * k / sides)) for k in range(sides)])
    for a, b in zip(rows, rows[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            for k in range(sides):
                P.f([a[0], b[(k + 1) % sides], b[k]], smooth)
        elif len(b) == 1:
            for k in range(sides):
                P.f([a[k], a[(k + 1) % sides], b[0]], smooth)
        else:
            for k in range(sides):
                P.f([a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]], smooth)


# ---------------------------------------------------------------------------
# vegetation


def pine(seed, height, base_r, tiers, points, lod=False):
    rnd = random.Random(seed)
    P = Part()
    bark = col('bark')
    trunk_h = height * 0.5
    tube(P, V((0, 0, -0.35)), V((0, 0, trunk_h)), 0.03 * height, 0.012 * height, 5 if lod else 7,
         lambda t, a, co: bark * (0.75 + 0.35 * t + 0.08 * math.sin(a * 3)))
    green, dark, light = col('pine'), col('pine_dark'), col('pine_light')
    hue = 0.92 + 0.16 * rnd.random()
    for t in range(tiers):
        k = t / max(1, tiers - 1)
        y0 = height * (0.17 + 0.69 * k)
        r = base_r * (1 - 0.8 * k) * (0.9 + 0.2 * rnd.random())
        h = height * (0.3 if not lod else 0.36) * (1 - 0.42 * k)
        p = max(5, points - int(round(4 * k)))
        n = 2 * p
        droop = r * 0.3
        apex = P.v(V((0, 0, y0 + h)), mix(green, light, 0.35 + 0.3 * k) * hue)
        mid, outer = [], []
        for i in range(n):
            a = TAU * i / n + rnd.random() * 0.12
            tip = i % 2 == 0
            ro = r * (1.0 if tip else 0.74) * (0.9 + 0.2 * rnd.random())
            zo = y0 - (droop * (0.7 + 0.5 * rnd.random()) if tip else -droop * 0.15)
            rm = r * 0.5 * (1.0 if tip else 0.9)
            zm = y0 + h * 0.42
            cm = mix(dark, green, 0.75) * hue
            co_ = (mix(green, light, 0.45 + 0.35 * k) if tip else mix(dark, green, 0.55)) * hue * (0.93 + 0.14 * rnd.random())
            if not lod:
                mid.append(P.v(V((math.cos(a) * rm, math.sin(a) * rm, zm)), cm))
            outer.append(P.v(V((math.cos(a) * ro, math.sin(a) * ro, zo)), co_))
        if lod:
            for i in range(n):
                P.f([apex, outer[i], outer[(i + 1) % n]])
        else:
            for i in range(n):
                P.f([apex, mid[i], mid[(i + 1) % n]])
                P.f([mid[i], outer[i], outer[(i + 1) % n], mid[(i + 1) % n]])
        under = P.v(V((0, 0, y0 + h * 0.12)), dark * 0.55)
        for i in range(n):
            P.f([under, outer[(i + 1) % n], outer[i]])
    return P


def pine_far(seed, height, base_r):
    """Past ~230 m a pine is a few pixels: two stacked five-sided cones in its average colours."""
    rnd = random.Random(seed)
    P = Part()
    green, dark, light = col('pine'), col('pine_dark'), col('pine_light')
    hue = 0.92 + 0.16 * rnd.random()
    for z0, z1, r, c in ((0.1, 0.64, 0.95, mix(dark, green, 0.7)), (0.46, 1.0, 0.6, mix(green, light, 0.4))):
        apex = P.v(V((0, 0, height * z1)), c * hue * 1.05)
        ring = [P.v(V((math.cos(TAU * i / 5) * base_r * r, math.sin(TAU * i / 5) * base_r * r, height * z0)), c * hue * 0.9) for i in range(5)]
        for i in range(5):
            P.f([apex, ring[i], ring[(i + 1) % 5]])
    return P


def birch_far(seed, height):
    """Distant birch: one low-poly canopy on a three-sided trunk."""
    P = Part()
    white = col('birch')
    leaf, leaf_dark, leaf_light = col('leaf'), col('leaf_dark'), col('leaf_light')
    tube(P, V((0, 0, -0.25)), V((0, 0, height * 0.62)), 0.13 + 0.01 * height, 0.06, 3, lambda t, a, co: white * 0.9, rings=1)
    cz = height * 0.74
    blob(P, V((0, 0, cz)), 1.75, 1, seed * 7, 0.15,
         lambda co, d, n: mix(leaf_dark, mix(leaf, leaf_light, max(0.0, d.z)), 0.55 + 0.4 * d.z),
         squash=(1, 1, 0.9))
    return P


def birch(seed, height, lod=False):
    rnd = random.Random(seed)
    P = Part()
    white, mark = col('birch'), col('birch_mark')
    marks = [rnd.random() < 0.35 for _ in range(12)]
    rings = 3 if lod else 8
    tube(P, V((0, 0, -0.25)), V((0, 0, height * 0.66)), 0.11 + 0.01 * height, 0.05, 5 if lod else 6,
         lambda t, a, co: mix(white, mark, 0.75 if marks[int(t * 11)] and math.sin(a * 2 + t * 9) > -0.2 else 0.0) * (0.9 + 0.1 * t),
         rings=rings)
    leaf, leaf_dark, leaf_light = col('leaf'), col('leaf_dark'), col('leaf_light')
    cz = height * 0.7
    n_blobs = 3 if lod else 5
    centres = []
    for i in range(n_blobs):
        a = TAU * i / n_blobs + rnd.random() * 0.7
        rr = 0.0 if i == 0 else 0.85 + 0.4 * rnd.random()
        centres.append((V((math.cos(a) * rr, math.sin(a) * rr, cz + (0.9 if i == 0 else rnd.uniform(-0.4, 0.5)))), (1.35 if i == 0 else 1.0 + 0.35 * rnd.random())))
    if not lod:
        for c, _r in centres[1:4]:
            base = V((0, 0, height * (0.42 + 0.12 * rnd.random())))
            tube(P, base, c * 0.75 + V((0, 0, cz * 0.25)) - V((0, 0, 0.3)), 0.045, 0.018, 4, lambda t, a, co: mix(white, mark, 0.3))
    top = cz + 2.2
    # faceted leafy clumps (not smooth balls), slightly taller than wide like a birch crown
    for i, (c, r) in enumerate(centres):
        blob(P, c, r, 1 if lod else 2, seed * 7 + i, 0.34,
             lambda co, d, n: mix(leaf_dark, mix(leaf, leaf_light, max(0.0, d.z)), 0.4 + 0.55 * (co.z - (cz - 1.4)) / (top - cz + 1.4) + 0.22 * n) * (0.88 + 0.2 * rnd.random()),
             squash=(0.94, 0.94, 1.0), freq=2.2, smooth=False)
    return P


def bush(seed, lod=False):
    rnd = random.Random(seed)
    P = Part()
    leaf, dark = mix(col('leaf'), col('grass'), 0.5), col('leaf_dark')
    # faceted leafy lobes (like the pines), darker underneath and in the hollows
    for i in range(3):
        a = TAU * i / 3 + rnd.random()
        c = V((math.cos(a) * 0.36, math.sin(a) * 0.36, 0.4 + rnd.random() * 0.2))
        blob(P, c, 0.52 + 0.16 * rnd.random(), 1 if lod else 2, seed * 5 + i, 0.36,
             lambda co, d, n: mix(dark, leaf, 0.25 + 0.6 * max(0.0, d.z) + 0.3 * n) * (0.84 + 0.26 * rnd.random()),
             squash=(1.05, 1.0, 0.86), floor=0.02, freq=2.3, smooth=False)
    return P


def rock(seed, mossy=False, lod=False):
    rnd = random.Random(seed)
    P = Part()
    stone, moss = col('rock'), col('moss')
    blob(P, V((0, 0, 0.32)), 0.75, 2 if lod else 3, seed, 0.28,
         lambda co, d, n: mix(stone * (0.68 + 0.32 * (n + 1) / 2) * (0.92 + 0.12 * rnd.random()), moss, (d.z - 0.45) * 1.6 if mossy else 0.0),
         squash=(1.25, 1.0, 0.72), floor=0.0, freq=1.25)
    return P


def grass(seed, blades=7):
    rnd = random.Random(seed)
    P = Part()
    base, mid, tip = col('grass_base'), col('grass'), col('grass_tip')
    for _ in range(blades):
        a = rnd.random() * TAU
        lean = 0.25 + rnd.random() * 0.45
        h = 0.3 + rnd.random() * 0.34
        # wide enough to read at a few metres (a real clump is many thin blades; we draw it as a few broad ones)
        w = 0.042 + rnd.random() * 0.03
        ox, oy = rnd.uniform(-0.13, 0.13), rnd.uniform(-0.13, 0.13)
        d = V((math.cos(a), math.sin(a), 0))
        side = V((-d.y, d.x, 0)) * w
        o = V((ox, oy, 0))
        m = o + d * lean * h * 0.35 + V((0, 0, h * 0.55))
        t = o + d * lean * h + V((0, 0, h))
        bl, br = P.v(o - side, base), P.v(o + side, base)
        ml, mr = P.v(m - side * 0.6, mid), P.v(m + side * 0.6, mid)
        tp = P.v(t, mix(mid, tip, 0.6 + 0.4 * rnd.random()))
        P.f([bl, br, mr, ml])
        P.f([ml, mr, tp])
    return P


# ---------------------------------------------------------------------------
# event and course props


def tent():
    P = Part()
    metal, red = col('metal'), col('tent_red')
    s, h_eave, h_peak = 1.5, 2.1, 2.85
    corners = [V((x * s, y * s, 0)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for c in corners:
        tube(P, c, c + V((0, 0, h_eave)), 0.026, 0.026, 4, lambda t, a, co: metal, smooth=False)
        box(P, (c.x, c.y, 0.01), (0.16, 0.16, 0.02), metal * 0.6)
    for i in range(4):
        a, b = corners[i] + V((0, 0, h_eave)), corners[(i + 1) % 4] + V((0, 0, h_eave))
        tube(P, a, b, 0.02, 0.02, 4, lambda t, a_, co: metal, smooth=False)
    peak = V((0, 0, h_peak))
    eave = [c + V((0, 0, h_eave + 0.02)) for c in corners]
    for i in range(4):
        a, b = eave[i], eave[(i + 1) % 4]
        top = [P.v(peak, red * 1.05), P.v(a, red), P.v(b, red)]
        P.f([top[1], top[2], top[0]], smooth=False)
        under = [P.v(peak - V((0, 0, 0.02)), red * 0.55), P.v(a - V((0, 0, 0.02)), red * 0.6), P.v(b - V((0, 0, 0.02)), red * 0.6)]
        P.f([under[2], under[1], under[0]], smooth=False)
    # valance (runtime banner texture), outside and inside faces
    B = Part(uv=True)
    white = col('tent_white')
    for i in range(4):
        a, b = eave[i], eave[(i + 1) % 4]
        n = (a + b) / 2
        n.z = 0
        n = n.normalized() * 0.012
        q = [a + n, b + n, b + n - V((0, 0, 0.3)), a + n - V((0, 0, 0.3))]
        vs = [B.v(x, white) for x in q]
        B.f([vs[3], vs[2], vs[1], vs[0]], smooth=False, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
        vi = [B.v(x - n * 2, white) for x in q]
        B.f([vi[0], vi[1], vi[2], vi[3]], smooth=False, uvs=[(1, 1), (0, 1), (0, 0), (1, 0)])
    return P, B


def table():
    P = Part()
    top, metal = col('table_top'), col('metal')
    box(P, (0, 0, 0.73), (1.8, 0.76, 0.04), top)
    for x in (-0.8, 0.8):
        for y in (-0.3, 0.3):
            tube(P, V((x, y, 0)), V((x, y, 0.71)), 0.018, 0.018, 4, lambda t, a, co: metal, smooth=False)
    return P


def jug():
    P = Part()
    orange, white = col('cooler'), col('tent_white')
    prof = [(0, 0), (0.15, 0), (0.17, 0.02), (0.17, 0.36), (0.16, 0.38), (0.16, 0.4), (0.12, 0.43), (0, 0.44)]
    lathe(P, prof, 12, lambda i, z, a: white if z >= 0.375 else orange * (0.92 + 0.08 * math.cos(a)))
    box(P, (0, -0.175, 0.07), (0.05, 0.04, 0.04), white * 0.8)
    return P


def feather_flag():
    P = Part()
    metal, dark = col('tent_white'), col('arch')
    tube(P, V((0, 0, 0)), V((0, 0, 3.45)), 0.02, 0.016, 6, lambda t, a, co: metal)
    box(P, (0, 0, 0.03), (0.8, 0.08, 0.06), dark)
    box(P, (0, 0, 0.03), (0.08, 0.8, 0.06), dark)
    B = Part(uv=True)
    white = col('tent_white')
    rows, cols_ = 8, 3
    grid = []
    for i in range(rows + 1):
        t = i / rows
        z = 0.85 + t * 2.55
        w = 0.7 * (0.5 + 0.5 * t)
        if t > 0.8:
            w *= math.sqrt(max(0.0, 1 - ((t - 0.8) / 0.2) ** 2)) * 0.9 + 0.1
        row = []
        for j in range(cols_ + 1):
            u = j / cols_
            x = 0.03 + u * w
            y = 0.06 * math.sin(math.pi * u) * (0.6 + 0.4 * t)
            row.append((V((x, y, z - (0.18 * u * u if t > 0.95 else 0))), (u, t)))
        grid.append(row)
    for i in range(rows):
        for j in range(cols_):
            q = [grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]]
            front = [B.v(c - V((0, 0.004, 0)), white) for c, _ in q]
            B.f(front, smooth=True, uvs=[uv for _, uv in q])
            back = [B.v(c + V((0, 0.004, 0)), white) for c, _ in reversed(q)]
            B.f(back, smooth=True, uvs=[(1 - uv[0], uv[1]) for _, uv in reversed(q)])
    return P, B


def arch(span, height, r=0.45, corner=1.25):
    """Inflatable start/checkpoint arch: a tube swept along a rounded inverted U."""
    P = Part()
    dark, red = col('arch'), col('brand_red')
    x0 = span / 2 - r
    ztop = height - r
    left = [V((-x0, 0, i / 4 * (ztop - corner))) for i in range(5)]
    for i in range(1, 7):
        a = math.pi - i / 6 * (math.pi / 2)
        left.append(V((-x0 + corner + math.cos(a) * corner, 0, ztop - corner + math.sin(a) * corner)))
    for i in range(1, 3):
        left.append(V(((-x0 + corner) * (1 - i / 2), 0, ztop)))
    path = left + [V((-p.x, 0, p.z)) for p in reversed(left[:-1])]
    sides = 10
    rows = []
    for i, p in enumerate(path):
        t_ = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        nrm = t_.cross(V((0, 1, 0))).normalized()
        row = []
        for k in range(sides):
            a = TAU * k / sides
            d = nrm * math.cos(a) - V((0, 1, 0)) * math.sin(a)  # (nrm, -Y, t) right-handed: faces point out
            co = p + d * r
            c = dark if p.z < 0.9 else red * (0.88 + 0.2 * max(0.0, d.z))
            row.append(P.v(co, c))
        rows.append(row)
    for a_, b_ in zip(rows, rows[1:]):
        for k in range(sides):
            P.f([a_[k], a_[(k + 1) % sides], b_[(k + 1) % sides], b_[k]])
    for x in (-x0, x0):
        box(P, (x, 0, 0.12), (1.1, 1.1, 0.24), dark * 0.7)
    B = Part(uv=True)
    white = col('tent_white')
    bw = 2 * x0 - 0.5
    bh = bw / 6.4  # the game's banner texture is 1024 x 160
    zc = ztop
    for side in (-1, 1):
        y = side * (r + 0.03)
        q = [V((-bw / 2, y, zc - bh / 2)), V((bw / 2, y, zc - bh / 2)), V((bw / 2, y, zc + bh / 2)), V((-bw / 2, y, zc + bh / 2))]
        vs = [B.v(x, white) for x in q]
        if side < 0:  # faces -Y (game +Z): reads left to right from the front
            B.f(vs, smooth=False, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
        else:
            B.f(list(reversed(vs)), smooth=False, uvs=[(1, 1), (0, 1), (0, 0), (1, 0)])
    return P, B


def stake():
    P = Part()
    wood, tape = col('wood'), col('flag_tape')
    h = 1.15
    tube(P, V((0, 0, -0.1)), V((0, 0, h)), 0.035, 0.028, 4, lambda t, a, co: tape if co.z > h - 0.14 else wood * (0.85 + 0.15 * t), rings=3, cap_top=True, smooth=False)
    for i, (a, L) in enumerate(((0.4, 0.42), (2.2, 0.36))):
        d = V((math.cos(a), math.sin(a), 0))
        top = V((0, 0, h - 0.08)) + d * 0.03
        bot = top + d * 0.12 + V((0, 0, -L))
        side = V((-d.y, d.x, 0)) * 0.02
        q = [top - side, top + side, bot + side, bot - side]
        P.f([P.v(x, tape) for x in q], smooth=False)
        P.f([P.v(x, tape * 0.8) for x in reversed(q)], smooth=False)
    return P


# ---------------------------------------------------------------------------
# pickups


def pickup_water():
    P = Part()
    blue, white = V(C.color('#3aa9ec')[:3]), col('tent_white')
    prof = [(0, 0), (0.19, 0), (0.2, 0.03), (0.2, 0.2), (0.185, 0.26), (0.2, 0.32), (0.2, 0.46), (0.16, 0.52), (0.12, 0.54), (0.12, 0.6), (0.06, 0.64), (0, 0.65)]
    lathe(P, prof, 14, lambda i, z, a: white if (0.25 < z < 0.33 or z > 0.53) else blue * (0.9 + 0.1 * math.cos(a)))
    return P


def pickup_electro():
    P = Part()
    orange, white = V(C.color('#ff8e1f')[:3]), col('tent_white')
    prof = [(0, 0), (0.15, 0), (0.17, 0.03), (0.17, 0.38), (0.12, 0.47), (0.08, 0.5), (0.08, 0.55), (0, 0.57)]
    lathe(P, prof, 12, lambda i, z, a: white if (0.17 < z < 0.25 or z > 0.49) else orange * (0.9 + 0.1 * math.cos(a)))
    return P


def pickup_plate():
    P = Part()
    gold, dark = V(C.color('#f2be32')[:3]), V(C.color('#5a430f')[:3])
    # profile of a bumper plate, revolved about Z then laid flat on its side by the game
    prof = [(0.0, -0.1), (0.13, -0.1), (0.13, -0.06), (0.5, -0.06), (0.62, -0.08), (0.64, -0.06), (0.64, 0.06), (0.62, 0.08), (0.5, 0.06), (0.13, 0.06), (0.13, 0.1), (0, 0.1)]
    lathe(P, prof, 24, lambda i, z, a: dark if i <= 2 or i >= 9 else gold * (0.85 + 0.15 * math.cos(a)), smooth=False)
    return P


# ---------------------------------------------------------------------------


def build(only):
    C.reset_scene()
    prop_mat = C.principled('prop', (1, 1, 1, 1), rough=0.9)
    C.set_role(prop_mat, 'prop')
    grass_mat = C.principled('grass', (1, 1, 1, 1), rough=0.95, double=True)
    C.set_role(grass_mat, 'grass')
    banner_mat = {k: C.principled(f'banner_{k}', (1, 1, 1, 1), rough=0.8, double=False) for k in ('tent', 'flag', 'arch')}
    for k, m in banner_mat.items():
        C.set_role(m, f'banner_{k}')
    makers = {
        'pine_a': lambda: pine(11, 8.0, 2.3, 5, 12), 'pine_a_lod': lambda: pine(11, 8.0, 2.3, 3, 6, lod=True), 'pine_a_far': lambda: pine_far(11, 8.0, 2.3),
        'pine_b': lambda: pine(23, 10.5, 2.6, 6, 12), 'pine_b_lod': lambda: pine(23, 10.5, 2.6, 3, 6, lod=True), 'pine_b_far': lambda: pine_far(23, 10.5, 2.6),
        'pine_c': lambda: pine(37, 6.2, 2.0, 4, 11), 'pine_c_lod': lambda: pine(37, 6.2, 2.0, 3, 6, lod=True), 'pine_c_far': lambda: pine_far(37, 6.2, 2.0),
        'birch_a': lambda: birch(5, 6.5), 'birch_a_lod': lambda: birch(5, 6.5, lod=True), 'birch_a_far': lambda: birch_far(5, 6.5),
        'birch_b': lambda: birch(9, 5.6), 'birch_b_lod': lambda: birch(9, 5.6, lod=True), 'birch_b_far': lambda: birch_far(9, 5.6),
        'bush_a': lambda: bush(3), 'bush_a_lod': lambda: bush(3, lod=True), 'bush_b': lambda: bush(8), 'bush_b_lod': lambda: bush(8, lod=True),
        'rock_a': lambda: rock(2), 'rock_b': lambda: rock(6, mossy=True), 'rock_c': lambda: rock(13),
        'rock_a_lod': lambda: rock(2, lod=True), 'rock_b_lod': lambda: rock(6, mossy=True, lod=True), 'rock_c_lod': lambda: rock(13, lod=True),
        'grass_a': lambda: grass(4, 11), 'grass_b': lambda: grass(19, 13),
        'table': table, 'jug': jug, 'stake': stake,
        'pickup_water': pickup_water, 'pickup_electro': pickup_electro, 'pickup_plate': pickup_plate,
    }
    with_banner = {
        'tent': (tent, 'tent'), 'feather_flag': (feather_flag, 'flag'),
        'arch_start': (lambda: arch(11.6, 6.6, r=0.6, corner=1.4), 'arch'), 'arch_cp': (lambda: arch(10.0, 5.2, r=0.52, corner=1.2), 'arch'),
    }
    objs, stats = [], {}
    for name, fn in makers.items():
        if only and name not in only:
            continue
        P = fn()
        stats[name] = P.tris()
        ob = P.to_object(name, grass_mat if name.startswith('grass') else prop_mat)
        objs.append(ob)
    for name, (fn, kind) in with_banner.items():
        if only and name not in only:
            continue
        P, B = fn()
        stats[name] = P.tris() + B.tris()
        ob = P.to_object(name, prop_mat)
        bo = B.to_object(f'{name}_banner', banner_mat[kind])
        bo.parent = ob
        objs += [ob, bo]
    return objs, stats


def main():
    args = parse_args()
    only = set(filter(None, args.only.split(',')))
    objs, stats = build(only)
    os.makedirs(args.out, exist_ok=True)
    with open(os.path.join(args.out, 'props.json'), 'w') as f:
        json.dump({'id': 'props', 'tris': stats, 'tris_total': sum(stats.values())}, f, indent=1)
    C.export_glb(os.path.join(args.out, 'props.glb'), objs)
    print('=== props', stats, 'total', sum(stats.values()))


main()
