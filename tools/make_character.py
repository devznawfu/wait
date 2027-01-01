"""Generate character.glb (him), character_girl.glb (her), monitor.glb, room.glb and lab.glb for wait.dcism.org.

  pip install bpy scikit-image numpy pillow
  python make_character.py [folder] [name ...]      (default: web/public, everything)

Shapes are signed distance functions (soft blends, like clay), meshed with marching cubes,
then given flat unlit colors and an inverted-hull outline. Z is up, it faces -Y, and the
units below are tenths of its height; SCALE converts to meters on export.
"""
import json
import struct
import sys
from pathlib import Path

import bpy
import bmesh  # only importable after bpy
import numpy as np
from PIL import Image
from mathutils import Euler, Quaternion, Vector
from mathutils.bvhtree import BVHTree
from skimage.measure import marching_cubes

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "web" / "public")
SCALE = 0.13
HEAD_SIZE = 1.12

COLORS = {
    "line": "#1d1512", "fur": "#f6eedd", "tabby": "#a67c55", "stripe": "#6d4a32", "pink": "#e39a92",
    "shirt": "#cdcac6", "shirt_light": "#dfdcd8", "shirt_dark": "#aba7a5", "shirt_line": "#827e7d",
    "slacks": "#4b4c54", "slacks_dark": "#35363d", "slacks_light": "#686a73", "fur_dark": "#dccdb4",
    "tabby_dark": "#8b6443", "shoe": "#25211f", "shine": "#8b8684", "sole": "#57483c", "metal": "#b9bcbd", "lace": "#2f8350", "card": "#fdfbf4", "eye": "#c9d36a", "pupil": "#14100f",
    "mouth": "#7a2b2b", "throat": "#3a1212", "pot": "#8f9496", "soot": "#3d3b3a",
    "wood": "#b07a45", "wood_dark": "#8a5b31", "case": "#ddd3b6", "case_dark": "#b8ab88",
    "led": "#4fc26a", "note": "#f6e27a", "screen": "#16241f",
    "wall": "#eddcae", "wall_low": "#6f9a7b", "wall_line": "#5d8769", "tile_a": "#cdb893", "tile_b": "#bfa67e",
    "white": "#f7f1e1", "sky": "#9fd3e6", "sky_note": "#a9cfd8", "leaf": "#4f8f57", "red": "#c4553f", "cork": "#c08a55",
    "steel": "#93a39f", "steel_light": "#adbbb6", "steel_dark": "#6c7b78", "tube": "#fffdf0",
}

# A calico in the girls' uniform: same color names, different values
GIRL = {
    "tabby": "#dc8f4c", "tabby_dark": "#bd7336", "patch": "#3d3331", "patch_dark": "#2a2220",
    "shirt": "#f4f2ed", "shirt_light": "#fffefb", "shirt_dark": "#cfcbc8", "shirt_line": "#a39e9b",
    "check": "#d5d8c8", "check_line": "#a5af97", "check_cross": "#788769",
    "check_dark": "#b3b7a6", "check_line_dark": "#87917a", "check_cross_dark": "#5f6d52",
    "belt": "#ebe8dc", "eye": "#8fc7da",
}
palette = COLORS
SLOTS = []

# Other fur colors. Each one only changes a few colors of the cat it belongs to.
LOOKS = {
    "character": {
        "brown": {},
        "orange": {"tabby": "#e0954f", "tabby_dark": "#c0773a", "stripe": "#a85a2a", "eye": "#9ccf8a"},
        "gray": {"tabby": "#8f979c", "tabby_dark": "#747c82", "stripe": "#555c63", "eye": "#e3c35a"},
        "black": {"tabby": "#3f3a3c", "tabby_dark": "#2e292b", "stripe": "#231f21", "eye": "#e6cf57"},
        "cream": {"tabby": "#e6c795", "tabby_dark": "#cfab76", "stripe": "#bd935c", "eye": "#86bcd8"},
        "cocoa": {"tabby": "#6b4a3a", "tabby_dark": "#55392c", "stripe": "#3b2720", "eye": "#a7cf7c", "pink": "#c98078"},
    },
    "character_girl": {
        "calico": {},
        "tortie": {"tabby": "#b06a35", "tabby_dark": "#90532a", "patch": "#3a2c28", "patch_dark": "#281e1b",
                   "fur": "#e9cfa6", "fur_dark": "#d0b288", "eye": "#d8c552"},
        "silver": {"tabby": "#b9c0c6", "tabby_dark": "#9aa2a9", "patch": "#7b848c", "patch_dark": "#636c74", "eye": "#8ecf9c"},
        "peach": {"tabby": "#f0b78a", "tabby_dark": "#d99b6d", "patch": "#e39a62", "patch_dark": "#c77f4b", "eye": "#8fc7da"},
        "tuxedo": {"tabby": "#3d3538", "tabby_dark": "#2b2528", "patch": "#3d3538", "patch_dark": "#2b2528", "eye": "#b9d65f"},
        "snow": {"tabby": "#fbf6ea", "tabby_dark": "#e2d8c4", "patch": "#e8dcc6", "patch_dark": "#d2c4aa", "eye": "#7fb4e0"},
    },
}

# The cats are drawn many at a time on phones, so they get far fewer triangles than the furniture.
detail = 1
# ... except where it shows (more) or where nobody looks (less)
SHARE = {"eye": 1.45, "head_outline": 1.45, "head": 1.1, "nose": 1.2, "arm_": 0.7, "sleeve": 0.7, "shoe_": 0.62, "sole": 0.5,
         "cover": 0.8, "cuff": 0.75, "tail_ring": 0.6, "pot_ear": 0.45, "pot_rim": 0.55, "pot_soot": 0.7, "pot": 0.7,
         "ladle": 0.6, "card": 0.5, "lid": 0.65, "belt": 0.4, "clip": 0.5, "scream": 0.9, "leg_": 0.6, "skirt": 0.9, "slacks": 0.9}

def share(name):
    """How much of its triangles a part of the cat keeps."""
    return 1 if detail == 1 else detail * next((v for k, v in SHARE.items() if name.startswith(k)), 1)

# ---------- signed distance functions ----------

def ellipsoid(c, r):
    c, r = np.array(c), np.array(r)
    def f(p):
        k0 = np.linalg.norm((p - c) / r, axis=-1)
        k1 = np.linalg.norm((p - c) / (r * r), axis=-1)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
    return f

def capsule(a, b, ra, rb):
    a, b = np.array(a, float), np.array(b, float)
    def f(p):
        t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
        return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1) - (ra + (rb - ra) * t)
    return f

def blend(k, *fs):
    def f(p):
        d = fs[0](p)
        for g in fs[1:]:
            e = g(p)
            h = np.maximum(k - np.abs(d - e), 0) / k
            d = np.minimum(d, e) - h * h * k / 4
        return d
    return f

def above(f, point, normal):
    """Keep the part of f on the side of the plane that normal points to."""
    point, n = np.array(point), np.array(normal, float)
    n /= np.linalg.norm(n)
    return lambda p: np.maximum(f(p), -((p - point) @ n))

def grow(f, amount):
    return lambda p: f(p) - amount

# ---------- meshing ----------

materials = {}
atlas_file = None

def material(name):
    if name == "skin" and name not in materials:
        m = materials[name] = bpy.data.materials.new(name)
        m.use_nodes = True
        m.use_backface_culling = True
        picture = m.node_tree.nodes.new("ShaderNodeTexImage")
        picture.image = bpy.data.images.load(str(atlas_file))
        m.node_tree.links.new(picture.outputs["Color"], m.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    if name not in materials:
        h = palette[name].lstrip("#")
        srgb = np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])
        lin = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*lin, 1)
        m.use_backface_culling = True
        materials[name] = m
    return materials[name]

def add_object(name, verts, faces, color):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    mesh.update()
    mesh.materials.append(material(color))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj

def add_outline(obj, width):
    """A slightly larger, inside-out copy: only its far side shows, as a contour line."""
    mesh = obj.data
    n = len(mesh.vertices)
    co, no = np.empty(n * 3), np.empty(n * 3)
    mesh.vertices.foreach_get("co", co)
    mesh.vertex_normals.foreach_get("vector", no)
    verts = co.reshape(-1, 3) + no.reshape(-1, 3) * width
    faces = [tuple(reversed(p.vertices)) for p in mesh.polygons]
    add_object(obj.name + "_line", verts, faces, "line")

def solid(name, f, low, high, color, step=0.07, tris=1200, line=0.055):
    axes = [np.arange(a, b + step, step) for a, b in zip(low, high)]
    grid = np.stack(np.meshgrid(*axes, indexing="ij"), -1)
    v, faces, _, _ = marching_cubes(f(grid), 0, spacing=(step,) * 3)
    obj = add_object(name, v + np.array(low), faces, color)
    if sum_signed(v, faces) < 0:
        obj.data.flip_normals()
    for mod_type, settings in (("SMOOTH", {"iterations": 2, "factor": 0.5}),
                               ("DECIMATE", {"ratio": min(1, tris * share(name) / len(faces))})):
        mod = obj.modifiers.new(mod_type, mod_type)
        for key, value in settings.items():
            setattr(mod, key, value)
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    obj.modifiers.clear()
    mesh.validate()
    obj.data = mesh
    mesh.shade_smooth()
    if line:
        add_outline(obj, line)
    return obj

def sum_signed(v, f):
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    return np.einsum("ij,ij->i", a, np.cross(b, c)).sum()

# ---------- decals: flat shapes laid onto a surface ----------

def surface(*objs):
    verts, polys = [], []
    for o in objs:
        base = len(verts)
        verts += [v.co.copy() for v in o.data.vertices]
        polys += [[i + base for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(verts, polys)

def hit(tree, x, z, front=True):
    s = -1 if front else 1
    loc, normal, _, _ = tree.ray_cast(Vector((x, s * 20, z)), Vector((0, -s, 0)))
    return (None, None) if loc is None else (loc, normal)

def strip(name, tree, path, width, color, lift=0.03, front=True, line=0.05):
    """A ribbon along an (x, z) path."""
    pts = np.array(path, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
    t = np.linspace(0, d[-1], max(3, int(d[-1] / (0.1 if detail == 1 or d[-1] < 1.1 and len(pts) > 2 else 0.24))))
    pts = np.stack([np.interp(t, d, pts[:, i]) for i in (0, 1)], 1)
    tangent = np.gradient(pts, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    side = np.stack([-tangent[:, 1], tangent[:, 0]], 1)
    layers = [(width, color, lift)]
    if line:
        layers.append((width + 2 * line, "line", lift * 0.5))
    for w, col, up in layers:
        verts, faces = [], []
        across = 3 if detail == 1 or w > 0.15 else 2
        for p, s in zip(pts, side):
            for k in np.linspace(-0.5, 0.5, across):
                loc, normal = hit(tree, *(p + s * k * w), front)
                if loc is None:
                    verts.append(verts[-1] if verts else Vector((p[0], 0, p[1])))
                else:
                    verts.append(loc + normal * up)
        for i in range(len(pts) - 1):
            for j in range(across - 1):
                a = i * across + j
                faces.append((a, a + 1, a + across + 1, a + across))
        orient(add_object(f"{name}_{col}", verts, faces, col), front)

def patch(name, tree, outline, color, lift=0.03, front=True):
    """A filled star-convex shape from (x, z) points."""
    outline = np.array(outline, float)
    mid = outline.mean(0)
    if detail < 1 and len(outline) > 20:
        outline = outline[::3 if name.startswith("button") else 2]
    n, rings = len(outline), 4 if detail == 1 else 3 if name.startswith("pupil") else 2
    verts, faces = [], []
    for k in np.linspace(0.02, 1, rings):
        for p in mid + (outline - mid) * k:
            loc, normal = hit(tree, *p, front)
            verts.append(loc + normal * lift if loc else verts[-1])
    for r in range(rings - 1):
        for i in range(n):
            j = (i + 1) % n
            faces.append((r * n + i, r * n + j, r * n + n + j, r * n + n + i))
    faces.append(tuple(reversed(range(n))))
    orient(add_object(name, verts, faces, color), front)

def orient(obj, front):
    total = sum((p.normal * p.area for p in obj.data.polygons), Vector())
    if (total.y > 0) == front:
        obj.data.flip_normals()

def oval(cx, cz, rx, rz, angle=0, n=28, wobble=0):
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)
    k = 1 + wobble * (np.sin(3 * t + 1) + 0.6 * np.sin(5 * t))
    x, z = np.cos(t) * rx * k, np.sin(t) * rz * k
    c, s = np.cos(angle), np.sin(angle)
    return np.stack([cx + x * c - z * s, cz + x * s + z * c], 1)

def arc(cx, cz, rx, rz, a0, a1, n=16):
    t = np.radians(np.linspace(a0, a1, n))
    return np.stack([cx + np.cos(t) * rx, cz + np.sin(t) * rz], 1)

def line_up(points, n=8):
    """Polygon corners to an evenly sampled outline."""
    pts = np.array(points, float)
    return np.concatenate([a + (b - a) * np.linspace(0, 1, n, endpoint=False)[:, None]
                           for a, b in zip(pts, np.roll(pts, -1, axis=0))])

def badge(name, tree, outline, color, lift=0.03, line=0.045, front=True):
    """A patch with a dark border."""
    outline = np.array(outline, float)
    away = outline - outline.mean(0)
    away *= 1 + line / np.linalg.norm(away, axis=1)[:, None]
    patch(name + "_border", tree, outline.mean(0) + away, "line", lift * 0.6, front)
    patch(name, tree, outline, color, lift, front)

def between(f, z0, z1):
    return lambda p: np.maximum(f(p), np.maximum(z0 - p[..., 2], p[..., 2] - z1))

# ---------- the cat ----------

LIGHT = np.array((-0.34, -0.24, 0.3))

def paint(obj, f, colors):
    """Give the part of obj where f > 0 other colors: {old: new}. Triangles are cut exactly along
    the edge, so it stays clean, and nothing has to be drawn twice."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    names = [m.name for m in mesh.materials]
    co = [np.array(v.co) for v in mesh.vertices]
    value = f(np.array(co))
    cuts, faces, used = {}, [], []
    def cut(a, b):
        key = (min(a, b), max(a, b))
        if key not in cuts:
            lo, hi = (a, b) if value[a] <= 0 else (b, a)
            lo, hi = co[lo], co[hi]
            for _ in range(12):
                mid = (lo + hi) / 2
                lo, hi = (lo, mid) if f(mid[None])[0] > 0 else (mid, hi)
            cuts[key] = len(co)
            co.append(hi)
        return cuts[key]
    for tri in mesh.loop_triangles:
        color, corners = names[tri.material_index], list(tri.vertices)
        if color not in colors:
            faces.append(corners); used.append(color)
            continue
        for wanted, name in ((False, color), (True, colors[color])):
            ring = []
            for a, b in zip(corners, corners[1:] + corners[:1]):
                if (value[a] > 0) == wanted:
                    ring.append(a)
                if (value[a] > 0) != (value[b] > 0):
                    ring.append(cut(a, b))
            if len(ring) >= 3:
                faces.append(ring); used.append(name)
    new = bpy.data.meshes.new(obj.name)
    new.from_pydata([tuple(map(float, v)) for v in co], [], faces)
    kinds = sorted(set(used))
    for kind in kinds:
        new.materials.append(material(kind))
    new.polygons.foreach_set("material_index", [kinds.index(u) for u in used])
    new.update()
    obj.data = new

def shade(obj, f, amount, colors):
    """Cartoon shadow: the part of obj left uncovered when f is slid toward the light."""
    paint(obj, lambda p: f(p - LIGHT * amount), colors)

def level_line(obj, low, high, color, old):
    """A level line around obj. Painted in two cuts, so it may be thinner than a triangle."""
    spare = {c: f"{c}_" for c in old}
    for c in old:
        palette[spare[c]] = palette[c]
    paint(obj, lambda p: np.minimum(high - p[..., 2], 1), spare)
    paint(obj, lambda p: np.minimum(low - p[..., 2], 1), {v: k for k, v in spare.items()})
    paint(obj, lambda p: np.ones(len(p)), {v: color for v in spare.values()})

def outline_only(name, f, width, low, high, step, tris):
    solid(name, grow(f, width), low, high, "line", step=step, tris=tris, line=0).data.flip_normals()

def chain(name, points, radii, color, step=0.05, tris=900, line=0.055, k=0.12):
    """A smooth tube through several points."""
    parts = [capsule(a, b, ra, rb) for a, b, ra, rb in zip(points, points[1:], radii, radii[1:])]
    pad = max(radii) + 0.2
    return solid(name, blend(k, *parts), np.min(points, 0) - pad, np.max(points, 0) + pad, color, step, tris, line)

def build(girl=False):
    # Body: a round belly under an untucked polo
    body = blend(1.1, ellipsoid((0, -0.25, 3.35), (2.4, 2.15, 1.7)), ellipsoid((0, 0.02, 4.75), (1.45, 1.2, 1.15)))
    box = (-2.9, -2.8, 0.1), (2.9, 2.5, 6.4)
    shirt_f = above(body, (0, 0, 3.3 if girl else 2.4), (0, 0.03, 1))
    shirt = solid("shirt", shirt_f, *box, "shirt", tris=2400)
    shade(shirt, body, 1.15, {"shirt": "shirt_dark"})
    if not girl:
        level_line(shirt, 2.55, 2.6, "shirt_line", ("shirt", "shirt_dark"))
        legs = [capsule((s * 1.02, 0, 2.3), (s * 1.08, -0.03, 0.4), 0.94, 0.88) for s in (-1, 1)]
        slacks = blend(0.3, grow(body, -0.12), *legs)
        slacks_obj = solid("slacks", between(slacks, 0.42, 3.1), *box, "slacks", tris=2200)
        shade(slacks_obj, blend(0.3, *legs), 0.8, {"slacks": "slacks_dark"})
        pants = surface(slacks_obj)
        for s in (-1, 1):
            for front in (True, False):
                strip(f"crease_{s}_{front}", pants, [(s * 1.02, 2.3), (s * 1.1, 0.5)], 0.045, "slacks_light", 0.035, front=front, line=0)
            strip(f"fly_fold_{s}", pants, [(s * 0.28, 1.95), (s * 0.62, 2.12)], 0.05, "slacks_dark", 0.03, line=0)
    else:
        def tube(p):
            z = np.clip((p[..., 2] - 1.2) / 2.2, 0, 1)
            rx, ry = 2.38 - 0.16 * z, 2.06 - 0.12 * z
            return (np.hypot(p[..., 0] / rx, (p[..., 1] + 0.1) / ry) - 1) * ry
        skirt = lambda p: np.where(p[..., 2] > 3.2, grow(body, 0.05)(p), blend(0.5, grow(body, 0.05), tube)(p))
        skirt_obj = solid("skirt", between(skirt, 1.25, 3.56), *box, "check", step=0.06, tris=1800)
        shade(skirt_obj, skirt, 1.1, {"check": "check_dark"})
        belt = solid("belt", between(grow(body, 0.1), 3.36, 3.7), *box, "belt", step=0.05, tris=1300, line=0)
        level_line(belt, 3.3, 3.42, "line", ("belt",))
        level_line(belt, 3.64, 3.8, "line", ("belt",))

    for s, name in ((-1, "right"), (1, "left")):
        x = s * (0.95 if girl else 1.1)
        shoe = blend(0.3, ellipsoid((x + s * 0.05, -0.62, 0.3), (0.74, 0.95, 0.47)), ellipsoid((x, 0.05, 0.38), (0.74, 0.78, 0.4)))
        shoe_box = (x - 1.1, -1.9, -0.1), (x + 1.1, 1.1, 1.1)
        upper = between(shoe, 0.15, 2)
        if girl:    # flats: open on top, with bare furry legs
            leg = blend(0.3, capsule((x, 0, 1.9), (x, 0.02, 0.5), 0.62, 0.55), grow(shoe, -0.07))
            leg_obj = solid(f"leg_{name}", between(leg, 0.2, 1.7), (x - 1.1, -1.9, 0), (x + 1.1, 1.1, 2), "fur", tris=900)
            shade(leg_obj, leg, 0.7, {"fur": "fur_dark"})
            full = upper
            upper = lambda p, full=full: np.maximum(full(p), np.minimum(p[..., 2] - 0.4, p[..., 1] + 1.08))
        shoe_obj = solid(f"shoe_{name}", upper, *shoe_box, "shoe", step=0.05, tris=900)
        solid(f"sole_{name}", between(grow(shoe, 0.06), 0.0, 0.16), *shoe_box, "sole", step=0.045, tris=500)
        leather = surface(shoe_obj)
        if not girl:
            strip(f"shine_{name}", leather, [(x - 0.42, 0.5), (x - 0.24, 0.61), (x - 0.02, 0.64)], 0.07, "shine", 0.02, line=0)
            strip(f"toecap_{name}", leather, [(x - 0.5, 0.36), (x, 0.43), (x + 0.5, 0.36)], 0.03, "shine", 0.02, line=0)

        shoulder, elbow = np.array((s * 1.2, 0.05, 4.95)), np.array((s * 2.25, -0.08, 3.98))
        wrist = np.array((s * 2.66, -0.4, 3.25))
        lo, hi = sorted((s * 0.4, s * 3.5))
        arm_box = (lo, -1.4, 2.2), (hi, 1.2, 6)
        arm = blend(0.25, capsule(shoulder, elbow, 0.5, 0.5), capsule(elbow, wrist, 0.5, 0.45),
                    ellipsoid(wrist + (0, -0.05, -0.12), (0.5, 0.55, 0.5)))
        paw_obj = solid(f"arm_{name}", arm, *arm_box, "fur", tris=1300)
        paw = surface(paw_obj)
        for t in (-0.15, 0.15):
            strip(f"finger_{name}_{t}", paw, [(wrist[0] + t, 2.72), (wrist[0] + t, 2.98)], 0.045, "line", 0.04, line=0)
        down = elbow - shoulder
        end = shoulder + down * 0.72
        sleeve = capsule(shoulder + (-s * 0.1, 0, 0.05), elbow, 0.66, 0.74)
        sleeve_obj = solid(f"sleeve_{name}", above(sleeve, end, -down), *arm_box, "shirt", step=0.06, tris=1000)
        shade(sleeve_obj, sleeve, 0.7, {"shirt": "shirt_dark"})
        cuff = above(above(grow(sleeve, 0.05), end - down * 0.01, -down), end - down * 0.15, down)
        cuff_obj = solid(f"cuff_{name}", cuff, *arm_box, "check" if girl else "shirt_light", step=0.045, tris=700, line=0.04)
        if girl:
            shade(cuff_obj, sleeve, 0.7, {"check": "check_dark"})
        shade(paw_obj, arm, 0.6, {"fur": "fur_dark"})

    # Tail curling up beside him
    tail = [np.array(p) for p in ((0, 1.4, 2.3), (1.0, 2.1, 1.9), (2.2, 2.2, 2.1), (3.1, 2.1, 2.9), (3.3, 2.0, 3.9), (2.95, 1.95, 4.7))]
    if girl:
        tail = [t * (-1, 1, 1) for t in tail]
    chain("tail", tail, [0.4, 0.4, 0.4, 0.38, 0.36, 0.33], "fur" if girl else "tabby", tris=1200, k=0.3)
    chain("tail_tip", [tail[4] * 0.35 + tail[5] * 0.65, tail[5]], [0.38, 0.365] if detail == 1 else [0.42, 0.4], "patch" if girl else "stripe", tris=400, line=0)
    for i, t in ((2, 0.5), (3, 0.6)) if girl else ((2, 0.55), (3, 0.15), (3, 0.75)):
        p = tail[i] * (1 - t) + tail[i + 1] * t
        d = (tail[i + 1] - tail[i]) / np.linalg.norm(tail[i + 1] - tail[i])
        band = 0.3 if girl else 0.13
        ring = above(above(capsule(p - d, p + d, 0.46, 0.445), p - d * band, d), p + d * band, -d)
        solid(f"tail_ring_{i}_{t}", ring, p - 0.8, p + 0.8, "tabby" if girl else "stripe", step=0.045, tris=500, line=0)

    # Uniform: camp collar with lapels, placket, striped green lace; he also has a flap pocket.
    # The pocket crest is a made-up paw print, not the university seal.
    chest = surface(shirt)
    patch("chin_shadow", chest, oval(0, 5.45, 1.25, 0.42), "shirt_dark", 0.03)
    badge("neck", chest, line_up([(-0.42, 5.62), (0.42, 5.62), (0, 4.72)]), "fur", 0.035)
    patch("neck_shade", chest, line_up([(-0.4, 5.6), (0.4, 5.6), (0.2, 5.22), (-0.2, 5.22)]), "fur_dark", 0.045)
    for x in (-0.19, 0.19):
        strip(f"placket_{x}", chest, [(x, 4.7), (x, 3.68 if girl else 2.5)], 0.03, "shirt_line", 0.04, line=0)
    for z in ((4.5,) if girl else (4.42, 3.02, 2.72)):
        badge(f"button_{z}", chest, oval(0, z, 0.065, 0.065), "card", 0.045, 0.03)
    for s in (-1, 1):
        for i, pts in enumerate(([(s * 1.5, 4.3), (s * 1.2, 4.12)], [(s * 1.72, 3.35), (s * 1.3, 3.28)],
                                 [(s * 1.6, 2.95), (s * 1.28, 2.98)])[:1 if girl else 3]):
            strip(f"fold_{s}_{i}", chest, pts, 0.045, "shirt_line", 0.035, line=0)

    if not girl:
        badge("pocket", chest, line_up([(0.62, 4.5), (1.24, 4.5), (1.24, 3.9), (0.93, 3.76), (0.62, 3.9)]), "shirt", 0.04, 0.035)
        crest = np.concatenate([line_up([(0.76, 4.3), (1.1, 4.3), (1.1, 4.08), (0.93, 3.9), (0.76, 4.08)], 5)])
        patch("crest", chest, crest, "lace", 0.055)
        patch("crest_pad", chest, oval(0.93, 4.07, 0.065, 0.05, n=14), "card", 0.07)
        for dx, dz in ((-0.08, 0.1), (0.0, 0.14), (0.08, 0.1)):
            patch(f"crest_toe_{dx}", chest, oval(0.93 + dx, 4.07 + dz, 0.028, 0.034, n=10), "card", 0.07)
        badge("pocket_flap", chest, line_up([(0.58, 4.6), (1.28, 4.6), (1.28, 4.42), (0.58, 4.42)]), "shirt_light", 0.075, 0.035)
        loc, _ = hit(chest, 1.1, 4.62)
        solid("pen", capsule((1.1, loc.y - 0.13, 4.5), (1.1, loc.y - 0.09, 4.82), 0.045, 0.045),
              (0.8, loc.y - 0.5, 4.3), (1.4, loc.y + 0.2, 5.1), "lace", step=0.025, tris=200, line=0.03)
    else:
        buckle = surface(bpy.data.objects["belt"])
        badge("buckle", buckle, line_up([(-0.98, 3.68), (-0.6, 3.68), (-0.6, 3.38), (-0.98, 3.38)]), "metal", 0.04, 0.035)

    for s in (-1, 1):
        a, b, c = np.array((s * 0.85, 5.5)), np.array((s * 0.56, 4.9)), np.array((s * 0.05, 4.3 if girl else 4.02))
        strip(f"lace_{s}", chest, [a, b, c], 0.2, "lace", 0.06, line=0.04)
        for t in (0.1, 0.38, 0.66):
            strip(f"lace_mark_{s}_{t}", chest, [b + (c - b) * t, b + (c - b) * (t + 0.15)], 0.07, "card", 0.085, line=0)
        badge(f"lapel_{s}", chest, line_up([(s * 0.02, 4.68), (s * 0.34, 5.6), (s * 0.8, 5.35), (s * 0.66, 5.0)]), "shirt_light", 0.1)
        badge(f"collar_{s}", chest, line_up([(s * 0.3, 5.74), (s * 1.12, 5.66), (s * 1.28, 5.1), (s * 0.7, 5.3)]), "shirt_light", 0.13)
    strip("collar_back", chest, [(-1.0, 5.42), (0, 5.28), (1.0, 5.42)], 0.42, "shirt_light", 0.08, front=False)
    if not girl:
        strip("yoke", chest, [(-1.3, 4.72), (0, 4.62), (1.3, 4.72)], 0.04, "shirt_line", 0.04, front=False, line=0)
        for x in (-0.14, 0.14):
            strip(f"pleat_{x}", chest, [(x, 4.6), (x * 1.3, 2.5)], 0.04, "shirt_line", 0.04, front=False, line=0)

    loc, normal = hit(chest, 0.0, 3.8 if girl else 3.52)
    at, n = np.array(loc + normal * 0.09), np.array(normal)
    right = np.cross(n, (0, 0, 1.0))
    right *= np.sign(right[0]) / np.linalg.norm(right)
    up = np.cross(n, right)
    up *= np.sign(up[2])
    def card(p):
        q = np.abs(np.stack([(p - at) @ right, (p - at) @ up, (p - at) @ n], -1)) - (0.36, 0.46, 0.03)
        return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - 0.03
    front = surface(solid("card", card, at - 0.8, at + 0.8, "card", step=0.035, tris=500, line=0.045))
    cz = at[2]
    clip = at + up * 0.56
    solid("clip", ellipsoid(clip, (0.11, 0.08, 0.15)), clip - 0.4, clip + 0.4, "metal", step=0.03, tris=300, line=0.035)
    patch("card_photo", front, line_up([(-0.2, cz + 0.33), (0.2, cz + 0.33), (0.2, cz - 0.08), (-0.2, cz - 0.08)]), "lace", 0.012)
    patch("card_face", front, line_up([(-0.13, cz + 0.27), (-0.05, cz + 0.2), (0.05, cz + 0.2), (0.13, cz + 0.27),
                                       (0.13, cz + 0.02), (-0.13, cz + 0.02)], 4), "fur", 0.022)
    for i, w in enumerate((0.22, 0.15)):
        strip(f"card_text_{i}", front, [(-w, cz - 0.18 - i * 0.1), (w, cz - 0.18 - i * 0.1)], 0.045, "shirt_line", 0.012, line=0)

    before_head = set(bpy.data.objects)

    # Head: wide, with soft cheeks and a little muzzle
    skull = blend(0.5, ellipsoid((0, -0.05, 7.25), (2.05, 1.6, 1.4)),
                  ellipsoid((1.05, -0.2, 6.7), (1.05, 1.1, 0.78)), ellipsoid((-1.05, -0.2, 6.7), (1.05, 1.1, 0.78)))
    def ear(s):
        cone = capsule((s * 1.12, 0, 7.95), (s * 1.62, 0, 9.35), 0.72, 0.1)
        return lambda p: cone(p * (1, 1.7, 1)) * 0.75
    both = lambda p: np.minimum(ear(-1)(p), ear(1)(p))
    nip = ellipsoid((1.84, 0, 8.9), (0.3, 0.6, 0.17))     # an old ear nick
    ears = both if girl else lambda p: np.maximum(both(p), -nip(p))
    muzzle = [ellipsoid((s * 0.27, -1.52, 6.52), (0.42, 0.36, 0.3)) for s in (-1, 1)]
    shape = blend(0.4, blend(0.18, skull, ears), *muzzle)
    hbox = (-2.6, -2.3, 5.5), (2.6, 2, 9.9)
    head = solid("head", shape, *hbox, "fur", step=0.06, tris=3600, line=0)
    outline_only("head_outline", blend(0.18, skull, ears), 0.1, *hbox, 0.06, 2600)
    face = surface(head)

    # Brown tabby cap with a white blaze up the middle of the face
    blaze = capsule((0, -1.7, 6.3), (0, -1.45, 8.35), 0.62, 0.1)
    def cap(p):
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        edge = 7.3 - 0.28 * np.clip(x - 0.9, 0, 2) - 0.9 * np.clip(y + 0.3, 0, 1)
        return np.minimum((z - edge) * 0.9, blaze(p))
    paint(head, cap, {"fur": "tabby"})
    if girl:    # calico: orange on one side, black on the other, split by a wandering line
        paint(head, lambda p: p[..., 0] + 0.22 * np.sin(2.6 * p[..., 2] + 1) + 0.3 * np.sin(1.9 * p[..., 1]), {"tabby": "patch"})
    fur = surface(head)
    muzzle_room = ellipsoid((-0.2, -1.75, 6.95), (1.0, 0.7, 0.72))   # keep the mouth area light
    shade(head, lambda p: np.minimum(shape(p), muzzle_room(p)), 0.95, {"fur": "fur_dark"})
    shade(head, lambda p: np.minimum(skull(p), ears(p)), 0.95, {"tabby": "tabby_dark", "patch": "patch_dark"})
    for s in (-1, 1):
        patch(f"ear_in_{s}", fur, line_up([(s * 0.98, 8.5), (s * 1.57, 9.12), (s * 1.6, 8.32)]), "pink", 0.03 if detail == 1 else 0.055)
        if girl:
            continue
        strip(f"forehead_{s}", fur, [(s * 0.42, 8.12), (s * 0.36, 8.52)], 0.12, "stripe", 0.03, line=0)
        strip(f"cheek_{s}", fur, [(s * 1.5, 7.28), (s * 1.82, 7.42)], 0.1, "stripe", 0.03, line=0)
    if not girl:
        strip("forehead_0", fur, [(0, 8.3), (0, 8.6)], 0.12, "stripe", 0.03 if detail == 1 else 0.07, line=0)
        for i, z in enumerate((8.3, 7.85, 7.4)):
            strip(f"back_{i}", fur, [(-0.75 + 0.1 * i, z - 0.06), (0, z + 0.06), (0.75 - 0.1 * i, z - 0.06)], 0.15,
                  "stripe", 0.03, front=False, line=0)
    else:
        badge("hair_clip", fur, line_up([(-1.1, 8.1), (-0.67, 8.38), (-0.57, 8.23), (-1.0, 7.95)]), "lace", 0.07)

    # Eyes: huge, level, looking straight at you with nothing behind them
    for s, name in ((-1, "right"), (1, "left")):
        c, r, lid = np.array((s * 0.86, -1.62, 7.27)), np.array((0.53, 0.25, 0.57)), 7.66
        ball = surface(solid(f"eye_{name}", ellipsoid(c, r), c - 0.8, c + 0.8, "eye", step=0.04, tris=900, line=0.05))
        patch(f"pupil_{name}", ball, oval(c[0] - s * 0.05, 7.2, 0.27, 0.36), "pupil", 0.035)
        patch(f"glint_{name}", ball, oval(c[0] - s * 0.05 - 0.1, 7.36, 0.07, 0.08), "card", 0.05)
        solid(f"lid_{name}", above(ellipsoid(c, r + 0.05), (c[0], 0, lid), (0, 0, 1)),
              c - 0.85, c + 0.85, "patch" if girl and s > 0 else "tabby", step=0.035, tris=700, line=0.045)
        cover = solid(f"cover_{name}", ellipsoid(c, r + (0.065 if detail == 1 else 0.12)), c - 0.85, c + 0.85,
                      "patch" if girl and s > 0 else "tabby", step=0.045, tris=500, line=0.045)
        strip(f"cover_crease_{name}", surface(cover), arc(c[0], 7.3, 0.42, 0.24, 195, 345), 0.085,
              "line" if s < 0 or not girl else "fur_dark", 0.08, line=0)      # high enough to clear the flat facets
        strip(f"lid_edge_{name}", ball, [(c[0] + e, lid - 0.02) for e in np.linspace(-0.4, 0.4, 9)],
              0.055, "line", 0.06, line=0)
        if girl:
            for i, (dx, dz) in enumerate(((0.3, 0.1), (0.24, 0.26))):
                root = np.array((c[0] + s * 0.47, -1.72, 7.58 + 0.1 * i))
                chain(f"lash_{name}_{i}", [root, root + (s * dx, 0.06, dz)], [0.045, 0.025], "line", step=0.02, tris=80, line=0)

    solid("nose", ellipsoid((0, -1.86, 6.77), (0.19, 0.12, 0.13)), (-0.5, -2.2, 6.4), (0.5, -1.5, 7.1), "pink",
          step=0.03, tris=400, line=0.04)
    for s in (-1, 1):
        strip(f"mouth_{s}", face, [(0, 6.64), (s * 0.04, 6.46), (s * 0.2, 6.38), (s * 0.38, 6.38)], 0.05, "line", 0.045, line=0)
        for i, (z, dz) in enumerate(((6.72, 0.16), (6.58, 0.0), (6.44, -0.17))):
            loc, _ = hit(face, s * 1.15, z)
            chain(f"whisker_{s}_{i}", [np.array((s * 1.15, loc.y - 0.01, z)), np.array((s * 2.55, loc.y - 0.1, z + dz))],
                  [0.032, 0.018], "line", step=0.018, tris=60, line=0)
    shout = solid("scream", ellipsoid((0, -1.72, 6.2), (0.5, 0.24, 0.42)), (-0.9, -2.3, 5.5), (0.9, -1.2, 6.9),
                  "mouth", step=0.035, tris=700, line=0.05)
    inside = surface(shout)
    patch("scream_throat", inside, oval(0, 6.12, 0.3, 0.22), "throat", 0.02)
    for x in (-0.22, 0.22):
        patch(f"scream_fang_{x}", inside, line_up([(x - 0.09, 6.47), (x + 0.09, 6.47), (x, 6.25)], 5), "card", 0.03)

    if girl:
        badge("fang", face, line_up([(0.13, 6.4), (0.27, 6.38), (0.2, 6.24)], 5), "card", 0.06, 0.03)

    pivot = Vector((0, 0, 5.8))
    for obj in set(bpy.data.objects) - before_head:
        obj["part"] = "head"
        for v in obj.data.vertices:
            v.co = (v.co - pivot) * HEAD_SIZE + pivot
    build_props()
    return tail

# ---------- colors ----------
# All colors of a cat sit in one small picture: a row of flat squares, and the woven check of her
# uniform below it, once in light and once in shadow. Another fur color is just another picture.

CELL, ATLAS = 16, (1024, 256)
PLAID = {"check": (24, ("check", "check_line", "check_cross")),
         "check_dark": (140, ("check_dark", "check_line_dark", "check_cross_dark"))}
PLAID_HIGH = 108                    # pixels, for SKIRT_TALL units
SKIRT_LOW, SKIRT_TALL = 1.2, 2.4

def rgb(name, colors):
    h = colors[name].lstrip("#")
    return [int(h[i:i + 2], 16) for i in (0, 2, 4)]

def draw_atlas(file, colors):
    wide, high = ATLAS
    picture = np.zeros((high, wide, 3), np.uint8)
    for i, name in enumerate(SLOTS):
        picture[:CELL, i * CELL:(i + 1) * CELL] = rgb(name, colors)
    if "check" in colors:
        for top, names in PLAID.values():
            plain, line, cross = (np.array(rgb(n, colors), float) for n in names)
            soft = lambda d, half: np.clip(half - d + 0.5, 0, 1)        # one pixel of smoothing
            x, y = np.arange(wide) + 0.5, np.arange(PLAID_HIGH) + 0.5
            gap = wide / 30
            column = soft(np.abs((x % gap) - gap / 2), 3.6)[None, :, None]
            gap = PLAID_HIGH * 0.37 / SKIRT_TALL
            row = soft(np.abs((y % gap) - gap / 2), 2.3)[:, None, None]
            one = plain + (line - plain) * (column + row - column * row)
            one = one + (cross - one) * column * row
            picture[top:top + PLAID_HIGH, :] = one
    Image.fromarray(picture).save(file, optimize=True)

def color_in(obj):
    """Point every face at its color in the picture, and use one material for everything."""
    mesh = obj.data
    layer = mesh.uv_layers.new(name="colors")
    names = [m.name for m in mesh.materials]
    wide, high = ATLAS
    for face in mesh.polygons:
        name = names[face.material_index]
        for loop in face.loop_indices:
            if name in PLAID:
                p, c = mesh.vertices[mesh.loops[loop].vertex_index].co, face.center
                middle = np.arctan2(c.x, -c.y)
                turn = np.arctan2(p.x, -p.y)
                turn += 2 * np.pi * round((middle - turn) / (2 * np.pi))
                u = 0.5 + turn / (2 * np.pi)
                v = PLAID[name][0] + np.clip((p.z - SKIRT_LOW) / SKIRT_TALL, 0.02, 0.98) * PLAID_HIGH
                if obj.name.startswith("cuff"):     # the same cloth, cut small
                    u, v = 0.5 + (p.y + 0.5 * p.x) * 0.075, PLAID[name][0] + 8 + (p.z - 3.6) % 1.6 * 45
                layer.data[loop].uv = (u, 1 - v / high)
            elif name != "line":
                layer.data[loop].uv = ((SLOTS.index(name) + 0.5) * CELL / wide, 1 - CELL / 2 / high)
    lines = [n == "line" for n in names]
    kinds = [lines[f.material_index] for f in mesh.polygons]
    mesh.materials.clear()
    mesh.materials.append(material("skin"))
    mesh.materials.append(material("line"))
    mesh.polygons.foreach_set("material_index", [int(k) for k in kinds])

# ---------- skeleton ----------

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def on_head(x, y, z):
    """Where a point of the head section ends up after HEAD_SIZE."""
    return x * HEAD_SIZE, y * HEAD_SIZE, 5.8 + (z - 5.8) * HEAD_SIZE

def skeleton(tail):
    """name: (parent, position). Every bone points straight up, so all share the same axes."""
    bones = {"root": (None, (0, 0, 0)), "hips": ("root", (0, 0, 2.4)), "belly": ("hips", (0, 0, 3.2)),
             "chest": ("hips", (0, 0, 3.9)), "head": ("chest", (0, 0, 5.75))}
    for s, side in ((-1, "right"), (1, "left")):
        bones[f"leg_{side}"] = ("root", (s * 1.05, 0, 2.1))
        bones[f"arm_{side}"] = ("chest", (s * 1.25, 0.05, 4.95))
        bones[f"fore_{side}"] = (f"arm_{side}", (s * 2.25, -0.08, 3.98))
        bones[f"ear_{side}"] = ("head", on_head(s * 1.15, 0, 8.1))
        bones[f"pupil_{side}"] = ("head", on_head(s * 0.81, -1.89, 7.2))
        bones[f"lid_{side}"] = ("head", on_head(s * 0.86, -1.5, 7.88))
        bones[f"blink_{side}"] = ("head", on_head(s * 0.86, -1.5, 7.87))
    bones["scream"] = ("head", on_head(0, -1.5, 6.3))
    bones["pot"], bones["ladle"] = ("chest", tuple(POT)), ("chest", tuple(PAW))
    for i, point in enumerate(tail[:-1]):
        bones[f"tail_{i}"] = ("hips" if i == 0 else f"tail_{i - 1}", tuple(point))
    return bones

def weights(obj, p, tail):
    """How much each bone moves each vertex. Uses only position, so that lines, shadows
    and details always move exactly like the surface under them."""
    name = obj.name
    x, y, z = p.T
    side = "right" if "right" in name else "left"
    for prop in ("scream", "pot", "ladle"):
        if name.startswith(prop):
            return {prop: np.ones(len(p))}
    if obj.get("part") == "head":
        if name.startswith("cover"):
            return {f"blink_{side}": np.ones(len(p))}
        if name.startswith(("pupil", "glint")):
            return {f"pupil_{side}": np.ones(len(p))}
        if name.startswith("lid_"):
            return {f"lid_{side}": np.ones(len(p))}
        up = smooth(8.15, 8.75, (z - 5.8) / HEAD_SIZE + 5.8)
        return {"head": 1 - up, "ear_right": up * (x < 0), "ear_left": up * (x >= 0)}
    if name.startswith("tail"):
        best, u = np.full(len(p), np.inf), np.zeros(len(p))
        for i, (a, b) in enumerate(zip(tail, tail[1:])):
            t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
            d = np.linalg.norm(p - a - t[:, None] * (b - a), axis=1)
            u, best = np.where(d < best, i + t, u), np.minimum(d, best)
        out, n = {}, len(tail) - 1
        for i in range(n):
            start = smooth(i - 0.3, i + 0.3, u) if i else 1
            end = smooth(i + 0.7, i + 1.3, u) if i < n - 1 else 0
            out[f"tail_{i}"] = start - end
        return out
    if name.startswith(("arm_", "sleeve_", "cuff_", "finger_")):
        s = -1 if side == "right" else 1
        shoulder, elbow = np.array((s * 1.25, 0.05, 4.95)), np.array((s * 2.25, -0.08, 3.98))
        t = (p - shoulder) @ (elbow - shoulder) / ((elbow - shoulder) @ (elbow - shoulder))
        arm, fore = smooth(-0.15, 0.4, t), smooth(0.8, 1.25, t)
        return {"chest": 1 - arm, f"arm_{side}": arm - fore, f"fore_{side}": fore}
    if name.startswith(("shoe_", "sole_", "leg_", "shine_", "toecap_")):
        return {f"leg_{side}": np.ones(len(p))}
    leg = np.zeros(len(p))
    if name.startswith(("slacks", "crease", "fly_fold")):
        leg = smooth(2.3, 1.2, z)
    left = smooth(-0.15, 0.15, x)
    chest = smooth(2.9, 4.3, z)
    belly = 0.85 * np.exp(-((z - 3.35) / 0.75) ** 2) * (1 - leg)
    rest = 1 - leg - belly
    return {"leg_right": leg * (1 - left), "leg_left": leg * left, "belly": belly,
            "chest": rest * chest, "hips": rest * (1 - chest)}

def rig(tail):
    bones = skeleton(tail)
    objs = [o for o in bpy.context.collection.objects if o.type == "MESH"]
    for obj in objs:
        color_in(obj)
    for obj in objs:
        p = np.array([v.co for v in obj.data.vertices])
        if obj.name.startswith("cover"):    # parked as a dot behind the eyelid until a blink
            pivot = np.array(bones["blink_right" if "right" in obj.name else "blink_left"][1])
            p = pivot + (p - pivot) * OPEN
        for prop in ("scream", "pot", "ladle"):
            if obj.name.startswith(prop):
                p = np.array(bones[prop][1]) + (p - bones[prop][1]) * PARKED
        for bone, w in weights(obj, p, tail).items():
            group = obj.vertex_groups.new(name=bone)
            for i in np.flatnonzero(w > 0.004):
                group.add([int(i)], float(w[i]), "REPLACE")
        obj.data.vertices.foreach_set("co", (p * SCALE).ravel())

    # One mesh instead of hundreds, which is much lighter to draw
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = "cat"

    arm = bpy.data.objects.new("skeleton", bpy.data.armatures.new("skeleton"))
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (parent, at) in bones.items():
        bone = arm.data.edit_bones.new(name)
        bone.head = Vector(at) * SCALE
        bone.tail = bone.head + Vector((0, 0, 0.06))
        bone.roll = 0
        if parent:
            bone.parent = arm.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="POSE")
    for bone in arm.pose.bones:
        bone.rotation_mode = "QUATERNION"
    body.parent = arm
    body.modifiers.new("skeleton", "ARMATURE").object = arm
    return arm

# ---------- animation ----------
# A clip is a function of time (seconds) that returns {bone: {"turn", "nod", "tilt", "move",
# "scale", "aim"}}. turn: toward its left. nod: down. tilt: toward its left. Degrees.

FPS = 30
OPEN = 0.02         # eyelids wait as a dot behind the lid
PARKED = 0.001      # props and the open mouth wait as an invisible dot
TURN = 62           # how far it turns to face the monitor
TAU = 2 * np.pi

def bump(t, start, length):
    """0 to 1 and back, smoothly."""
    return np.sin(np.pi * np.clip((t - start) / length, 0, 1)) ** 2

def ease(t, a, b):
    return float(smooth(a, b, t))

def blink(t, start, close=0.16, hold=0.14, reopen=0.24):
    return ease(t, start, start + close) - ease(t, start + close + hold, start + close + hold + reopen)

def lid(amount):
    """Grow the eyelid down over the eye, as wide as the eye is at that height."""
    s = max(OPEN, amount)
    wide = 2 * np.sqrt(s * (1 - s)) if s < 0.5 else 1
    return {"scale": (max(wide, OPEN) / OPEN, s / OPEN, max(wide, OPEN) / OPEN)}

def lids(amount, left=None):
    return {"blink_right": lid(amount), "blink_left": lid(amount if left is None else left)}

def wide(amount, tiny=0.42):
    """Eyes wide open with pinprick pupils."""
    k = 1 - (1 - tiny) * amount
    return {**{f"pupil_{s}": {"scale": (k, k, 1), "move": (0, 0, 0.03 * amount)} for s in ("right", "left")},
            **{f"lid_{s}": {"scale": (1 - 0.3 * amount, 1 - 0.7 * amount, 1), "move": (0, 0.05 * amount, 0)}
               for s in ("right", "left")}}

def shown(amount):
    return (max(PARKED, amount) / PARKED,) * 3

def tail_sway(t, period, size, flick=0):
    return {f"tail_{i}": {"tilt": size * (0.5 + 0.25 * i) * np.sin(TAU * (t / period) - 0.7 * i)
                          + flick * (i >= 2) * (i - 1)} for i in range(5)}

def idle_stare(t):
    """6 s loop: breathes, blinks one eye late, flicks its tail, tilts its head a little."""
    breath = np.sin(TAU * t / 3)
    late = np.sin(TAU * t / 3 - 0.6)
    think = ease(t, 3.4, 3.9) - ease(t, 5.1, 5.6)
    return {
        "belly": {"scale": (1 + 0.022 * breath, 1, 1 + 0.035 * breath)},
        "chest": {"move": (0, 0.035 * breath, 0), "nod": -0.8 * breath},
        "head": {"move": (0, 0.02 * late, 0), "nod": 1.1 * late, "tilt": 9 * think},
        "arm_right": {"tilt": 1.6 * late}, "arm_left": {"tilt": -1.6 * late},
        **lids(blink(t, 1.5), blink(t, 1.78)),
        "ear_left": {"tilt": 11 * (bump(t, 4.3, 0.16) + bump(t, 4.5, 0.16))},
        **tail_sway(t, 3, 4, 13 * (bump(t, 2.5, 0.35) - 0.6 * bump(t, 2.8, 0.4))),
    }

def turn_to_monitor(t):
    """2.8 s, once: the head goes first, a beat, then the body shuffles around after it."""
    head = -5 * bump(t, 0, 0.3) + 46 * ease(t, 0.2, 0.55) + (TURN - 46) * ease(t, 1.3, 2.0)
    steps = [1.05, 1.4, 1.75]
    body = sum(TURN / 3 * ease(t, a, a + 0.28) for a in steps)
    hop = [bump(t, a, 0.3) for a in steps]
    settle = np.exp(-6 * max(0, t - 2.05)) * np.sin(16 * max(0, t - 2.05))
    sway = hop[0] - hop[1] + hop[2]
    lag = sum(bump(t, a + 0.05, 0.5) for a in steps)
    return {
        "root": {"turn": body, "move": (0, 0.07 * sum(hop), 0)},
        "hips": {"tilt": 3.5 * sway, "move": (0, -0.05 * settle, 0)},
        "belly": {"scale": (1 + 0.04 * settle, 1 - 0.03 * settle, 1 + 0.04 * settle)},
        "head": {"turn": head - body, "tilt": 5 * ease(t, 0.25, 0.6) * (1 - ease(t, 1.2, 1.8)) - 2 * sway,
                 "nod": 4 * ease(t, 1.9, 2.3) + 2 * settle},
        "leg_right": {"move": (0, 0.3 * (hop[0] + hop[2]), 0)}, "leg_left": {"move": (0, 0.3 * hop[1], 0)},
        "arm_right": {"tilt": -9 * lag + 4 * settle}, "arm_left": {"tilt": 9 * lag - 4 * settle},
        **lids(blink(t, 0.12, 0.1, 0.06, 0.14)),
        **{f"tail_{i}": {"turn": -5 * lag, "tilt": 2.5 * lag} for i in range(5)},
    }

def wait(t):
    """4 s loop at the monitor: breathing, and an impatient foot."""
    breath = np.sin(TAU * t / 4)
    tap = sum(bump(t, a, 0.2) for a in (0.5, 0.75, 1.0, 1.25, 2.5, 2.75, 3.0, 3.25))
    return {
        "root": {"turn": TURN},
        "hips": {"tilt": 1.5 * np.sin(TAU * t / 4 + 1)},
        "belly": {"scale": (1 + 0.022 * breath, 1, 1 + 0.035 * breath)},
        "chest": {"move": (0, 0.035 * breath, 0)},
        "head": {"nod": 4 + 1.2 * np.sin(TAU * t / 4 - 0.6), "tilt": 2 * np.sin(TAU * t / 4)},
        "leg_right": {"nod": -9 * tap, "move": (0, 0.06 * tap, 0)},
        **lids(blink(t, 1.9, 0.1, 0.06, 0.16)),
        **tail_sway(t, 2, 6),
    }

def wait_tired(t):
    """5 s loop: nods off on its feet, then jerks awake as if nothing happened."""
    sleep = ease(t, 0.3, 3.3) * (1 - ease(t, 3.45, 3.6))
    jerk = np.exp(-5 * max(0, t - 3.5)) * np.sin(20 * max(0, t - 3.5)) * (1 - ease(t, 4.5, 5))
    bob = np.sin(TAU * t / 1.25) * sleep
    return {
        "root": {"turn": TURN},
        "hips": {"nod": 3 * sleep, "tilt": 5 * sleep, "move": (0, -0.1 * sleep, 0)},
        "belly": {"scale": (1 + 0.03 * sleep, 1, 1 + 0.03 * sleep)},
        "chest": {"nod": 5 + 9 * sleep, "move": (0, -0.05 * sleep, 0)},
        "head": {"nod": 3 + 23 * sleep + 1.5 * bob - 9 * jerk, "tilt": 15 * sleep + 5 * jerk},
        "arm_right": {"nod": -3 - 10 * sleep}, "arm_left": {"nod": -3 - 10 * sleep},
        **lids(0.12 + 0.88 * ease(t, 0.9, 2.6) * (1 - ease(t, 3.45, 3.55)),
               0.2 + 0.8 * ease(t, 0.5, 2.2) * (1 - ease(t, 3.5, 3.9))),
        "ear_right": {"tilt": -14 * sleep}, "ear_left": {"tilt": 14 * sleep},
        **tail_sway(t, 5, 3, -5 * sleep),
    }

def wait_unhinged(t):
    """6 s loop: trembling. The head slowly comes around to look at you, then snaps back."""
    shake = np.sin(TAU * 9 * t) + 0.6 * np.sin(TAU * 13 * t + 1)
    look = ease(t, 0.8, 3.0) * (1 - ease(t, 5.0, 5.16))
    twitch = max(0, np.sin(TAU * 7 * t)) * (bump(t, 3.1, 0.6) + bump(t, 4.1, 0.7))
    return {
        "root": {"turn": TURN, "move": (0.014 * shake, 0, 0)},
        "hips": {"tilt": 0.5 * shake},
        "chest": {"nod": 7, "move": (0, 0.02 * shake, 0)},
        "head": {"turn": -(TURN + 4) * look, "tilt": 20 * look + 0.9 * shake, "nod": 6 - 4 * look},
        "arm_right": {"tilt": 7 + 1.5 * shake}, "arm_left": {"tilt": -7 - 1.5 * shake},
        **lids(0.02, 0.62 * twitch),
        **wide(0.35 + 0.65 * look, 0.36 + 0.03 * np.sin(TAU * 11 * t)),
        "ear_right": {"tilt": -16 - 2 * shake}, "ear_left": {"tilt": 16 + 2 * shake},
        **{f"tail_{i}": {"tilt": (5 if i % 2 else -5) + 1.2 * shake,
                         "scale": (1.3, 1, 1.3) if i == 0 else (1, 1, 1)} for i in range(5)},
    }

def check_failed(t):
    """3.2 s, once: a deep breath in, then the longest sigh, then back to waiting."""
    inhale = ease(t, 0.1, 0.75) * (1 - ease(t, 0.85, 1.5))
    slump = ease(t, 0.9, 1.9) * (1 - ease(t, 2.5, 3.2))
    no = np.sin(TAU * 1.6 * (t - 1.6)) * bump(t, 1.5, 1.3)
    return {
        "root": {"turn": TURN},
        "hips": {"move": (0, 0.06 * inhale - 0.16 * slump, 0), "nod": 4 * slump},
        "belly": {"scale": (1 + 0.1 * inhale - 0.03 * slump, 1, 1 + 0.12 * inhale - 0.03 * slump)},
        "chest": {"nod": -6 * inhale + 13 * slump, "move": (0, 0.1 * inhale - 0.08 * slump, 0)},
        "head": {"nod": 4 - 12 * inhale + 25 * slump, "turn": 9 * no},
        "arm_right": {"tilt": -8 * inhale, "nod": -17 * slump}, "arm_left": {"tilt": 8 * inhale, "nod": -17 * slump},
        **lids(0.02 + 0.98 * ease(t, 0.7, 1.1) * (1 - ease(t, 2.5, 2.8))),
        "ear_right": {"tilt": -24 * slump}, "ear_left": {"tilt": 24 * slump},
        **{f"tail_{i}": {"tilt": (9 if i < 2 else 15) * slump} for i in range(5)},
    }

# Celebration: arms are aimed by direction, and the ladle follows the right paw.
ARM = {s: (Vector((s * 1.25, 0.05, 4.95)), Vector((s * 1.0, -0.13, -0.97)), Vector((s * 0.41, -0.32, -0.73)))
       for s in (-1, 1)}
HOLD = Vector((0.25, -0.95, -0.12)), Vector((-0.3, -0.95, 0.15))            # left arm, holding the pot
STRIKE = Vector((-0.35, -0.92, -0.12)), Vector((0.1, -0.95, 0.2))
RAISED = Vector((-0.5, -0.85, 0.0)), Vector((-0.2, -0.75, 0.6))

def reach(s, upper, fore):
    """Rotations that point an arm along two directions, and where the paw ends up."""
    shoulder, rest_u, rest_f = ARM[s]
    ru = rest_u.rotation_difference(upper)
    rf = rest_f.rotation_difference(fore)
    return ru, ru.inverted() @ rf, rf, shoulder + ru @ rest_u + rf @ rest_f

PAW = reach(-1, *STRIKE)[3]         # the ladle is modeled in this paw, touching the pot
POT = Vector((0.36, -2.5, 4.8))

def celebrate_loop(t, power=1.0, show=1.0):
    """1.5 s loop: bouncing, screaming, and hitting the kaldero four times a second."""
    beat = (t * 4) % 1
    lift = np.sin(np.pi * beat) ** 0.8
    hit = np.exp(-7 * beat)
    hop = abs(np.sin(TAU * t))
    shake = np.sin(TAU * 2 * t)
    hold = [ARM[1][k + 1].normalized().lerp(v.normalized(), power) for k, v in enumerate(HOLD)]
    swing = [ARM[-1][k + 1].normalized().lerp(a.normalized().lerp(b.normalized(), lift), power)
             for k, (a, b) in enumerate(zip(STRIKE, RAISED))]
    lu, lf, _, _ = reach(1, *hold)
    ru, rf, _, paw = reach(-1, *swing)
    buzz = 0.06 * np.sin(TAU * 12 * t)
    return {
        "root": {"move": (0, 0.28 * hop * power, 0), "tilt": 3 * shake * power},
        "hips": {"tilt": -4 * shake * power},
        "belly": {"scale": (1 + 0.05 * (1 - hop) * power, 1 - 0.03 * (1 - hop) * power, 1 + 0.05 * (1 - hop) * power)},
        "head": {"nod": -10 * power, "tilt": 8 * shake * power, "turn": 4 * np.sin(TAU * 2 * t + 1) * power},
        "arm_left": {"aim": lu}, "fore_left": {"aim": lf},
        "arm_right": {"aim": ru}, "fore_right": {"aim": rf},
        "pot": {"scale": shown(show), "move": (0.1 * hit, 0.03 * hit, 0), "tilt": 7 * hit},
        "ladle": {"scale": shown(show), "offset": paw - PAW, "aim": Quaternion((0, 1, 0), np.radians(-72 * lift))},
        "scream": {"scale": tuple(v * k for v, k in zip(shown(show), (1 - buzz, 1 + buzz, 1)))},
        **wide(show),
        "ear_right": {"tilt": (-10 + 5 * shake) * power}, "ear_left": {"tilt": (10 + 5 * shake) * power},
        "leg_right": {"tilt": -7 * hop * power}, "leg_left": {"tilt": 7 * hop * power},
        **{f"tail_{i}": {"tilt": 7 * np.sin(TAU * 2 * t - 0.8 * i) * power,
                         "scale": (1 + 0.3 * power, 1, 1 + 0.3 * power) if i == 0 else (1, 1, 1)} for i in range(5)},
    }

def celebrate(t):
    """1.5 s, once: a beat of disbelief, a crouch, a spinning leap, then the noise starts."""
    crouch = ease(t, 0.35, 0.6) * (1 - ease(t, 0.6, 0.72))
    air = np.sin(np.pi * np.clip((t - 0.64) / 0.5, 0, 1))
    land = np.exp(-7 * max(0, t - 1.14)) * np.sin(18 * max(0, t - 1.14))
    power = ease(t, 0.75, 1.25)
    pose = celebrate_loop(t, power * ease(t, 0.9, 1.5) if t < 1.5 else 1, ease(t, 0.95, 1.15))
    arms = celebrate_loop(t, power, 1)
    for bone in ("arm_left", "fore_left", "arm_right", "fore_right", "ladle"):
        pose[bone] = {**arms[bone], **({"scale": pose[bone]["scale"]} if bone == "ladle" else {})}
    def add(bone, **extra):
        at = pose.setdefault(bone, {})
        for key, value in extra.items():
            at[key] = tuple(a + b for a, b in zip(at.get(key, (0, 0, 0)), value)) if key == "move" else at.get(key, 0) + value
    add("root", turn=TURN - (TURN + 360) * ease(t, 0.58, 1.16), move=(0, 1.5 * air, 0))
    add("hips", move=(0, -0.3 * crouch - 0.12 * land, 0), nod=7 * crouch)
    add("chest", nod=10 * crouch)
    add("head", nod=4 * (1 - ease(t, 0, 0.15)) - 7 * bump(t, 0.02, 0.5) + 6 * crouch)
    for s, side in ((-1, "right"), (1, "left")):
        add(f"ear_{side}", tilt=-s * 9 * bump(t, 0.0, 0.5))
        add(f"leg_{side}", tilt=s * 12 * air, move=(0, 0.25 * crouch, 0))
    return pose

def walk(t):
    """0.8 s loop: two steps of a waddle. It stays in place; the page moves it forward."""
    step = np.sin(TAU * t / 0.8)
    up = abs(np.cos(TAU * t / 0.8))
    lift = {"right": max(0, np.cos(TAU * t / 0.8)), "left": max(0, -np.cos(TAU * t / 0.8))}
    return {
        "root": {"tilt": 5 * np.cos(TAU * t / 0.8), "move": (0, 0.14 * up, 0)},
        "hips": {"turn": 7 * step},
        "belly": {"scale": (1 + 0.03 * up, 1 - 0.02 * up, 1 + 0.03 * up)},
        "chest": {"turn": -6 * step, "nod": 2},
        "head": {"tilt": -4 * np.cos(TAU * t / 0.8 - 0.4), "nod": -2 + 2 * up},
        "leg_right": {"nod": 24 * step, "move": (0, 0.28 * lift["right"], 0)},
        "leg_left": {"nod": -24 * step, "move": (0, 0.28 * lift["left"], 0)},
        "arm_right": {"nod": -20 * step}, "arm_left": {"nod": 20 * step},
        "ear_right": {"tilt": -4 * up}, "ear_left": {"tilt": 4 * up},
        **lids(0.02), **tail_sway(t, 0.8, 7),
    }

# Sitting: the stiff legs swing up in front. The page lifts or lowers the whole cat so that its
# bottom (SEAT units above the floor in this pose) rests on the chair, sofa or floor.
SEAT = 1.25

def seated(t, down=1.0, breath=1.0):
    air = np.sin(TAU * t / 4) * breath
    return {
        "leg_right": {"nod": -84 * down, "tilt": -7 * down, "move": (0, -0.1 * down, 0.55 * down)},
        "leg_left": {"nod": -84 * down, "tilt": 7 * down, "move": (0, -0.1 * down, 0.55 * down)},
        "belly": {"scale": (1 + 0.022 * air + 0.04 * down, 1 - 0.02 * down, 1 + 0.035 * air + 0.03 * down)},
        "chest": {"move": (0, 0.035 * air - 0.06 * down, 0)},
        **tail_sway(t, 4, 4),
    }

def sit_down(t):
    """0.8 s, once: standing to sitting. Played backwards to get up."""
    down = ease(t, 0.15, 0.6)
    flop = np.exp(-9 * max(0, t - 0.55)) * np.sin(22 * max(0, t - 0.55)) * (1 - ease(t, 0.7, 0.8))
    pose = seated(0, down)
    pose["root"] = {"move": (0, 0.35 * bump(t, 0.05, 0.5), 0)}
    pose["head"] = {"nod": 9 * bump(t, 0.0, 0.5) + 5 * flop}
    pose["arm_right"], pose["arm_left"] = {"tilt": 22 * bump(t, 0.1, 0.6)}, {"tilt": -22 * bump(t, 0.1, 0.6)}
    return {**pose, **lids(0.02 + 0.5 * bump(t, 0.3, 0.4))}

def sit(t):
    """4 s loop: sitting, kicking its feet a little."""
    pose = seated(t)
    kick = np.sin(TAU * t / 2)
    pose["leg_right"]["nod"] += 5 * max(0, kick)
    pose["leg_left"]["nod"] += 5 * max(0, -kick)
    pose["head"] = {"nod": 1.2 * np.sin(TAU * t / 4 - 0.6), "tilt": 4 * np.sin(TAU * t / 4)}
    return {**pose, **lids(blink(t, 2.2, 0.1, 0.06, 0.16))}

def toward(side, upper, fore, amount=1.0):
    """Aim an arm like celebrate_loop does, blended from hanging down."""
    s = -1 if side == "right" else 1
    aims = [ARM[s][k + 1].normalized().lerp(Vector((v[0] * s, v[1], v[2])).normalized(), amount) for k, v in enumerate((upper, fore))]
    u, f, _, _ = reach(s, *aims)
    return {f"arm_{side}": {"aim": u}, f"fore_{side}": {"aim": f}}

def sit_type(t):
    """2 s loop: hammering a keyboard it cannot see over its own belly."""
    pose = seated(t * 2, breath=0.5)
    for side, shift in (("right", 0), ("left", 0.5)):
        tap = abs(np.sin(TAU * (t * 2.5 + shift / 2))) * (0.6 + 0.4 * np.sin(TAU * (t / 2 + shift)))
        pose.update(toward(side, (0.55, -0.75, -0.45), (-0.2, -0.95, -0.15 + 0.3 * tap)))
    pose["head"] = {"nod": 9 + 1.5 * np.sin(TAU * t), "turn": 5 * np.sin(TAU * t / 2)}
    return {**pose, **lids(0.02 + 0.3 * bump(t, 0.9, 0.3))}

def sit_think(t):
    """6 s loop: one paw on its chin, staring at the board. No thoughts."""
    pose = seated(t * 2 / 3)
    hum = np.sin(TAU * t / 6)
    pose.update(toward("right", (0.45, -0.8, -0.3), (-0.35, -0.5, 0.95)))
    pose.update(toward("left", (0.5, -0.7, -0.55), (-0.75, -0.65, 0.0)))
    pose["head"] = {"nod": 11 + 2 * hum, "tilt": -7 + 3 * hum, "turn": 4 * hum}
    pose["ear_left"] = {"tilt": 10 * (bump(t, 4.0, 0.2) + bump(t, 4.3, 0.2))}
    return {**pose, **lids(0.3 + 0.7 * blink(t, 2.6), 0.02 + 0.98 * blink(t, 2.7))}

def nap(t):
    """5 s loop: asleep sitting up, a small boat in the sea."""
    swell = np.sin(TAU * t / 5)
    pose = seated(t * 0.8, breath=0)
    pose["belly"] = {"scale": (1.05 + 0.05 * swell, 0.98, 1.05 + 0.06 * swell)}
    pose["hips"] = {"tilt": 3 + 1.5 * swell}
    pose["chest"] = {"nod": 10 + 2 * swell, "move": (0, -0.06 + 0.05 * swell, 0)}
    pose["head"] = {"nod": 20 + 4 * swell, "tilt": 13 + 2 * swell}
    pose["ear_right"], pose["ear_left"] = {"tilt": -14}, {"tilt": 14 + 10 * bump(t, 3.0, 0.25)}
    return {**pose, **lids(1)}

def wave(t):
    """1.8 s, once: one paw up, hello, back down."""
    up = ease(t, 0.05, 0.35) * (1 - ease(t, 1.4, 1.75))
    swing = np.sin(TAU * 2.6 * (t - 0.3)) * ease(t, 0.25, 0.4) * (1 - ease(t, 1.25, 1.45))
    return {
        **toward("left", (0.9, -0.25, 0.25), (0.25 + 0.45 * swing, -0.2, 1.0), up),
        "hips": {"tilt": -3 * up}, "chest": {"tilt": -3 * up},
        "head": {"tilt": 9 * up + 2 * swing, "nod": -3 * up},
        "ear_right": {"tilt": -5 * swing}, "ear_left": {"tilt": 5 * swing},
        **lids(0.02), **tail_sway(t, 0.9, 7 * up),
    }

def shrug(t):
    """1.5 s, once: no idea. Nobody knows."""
    up = ease(t, 0.1, 0.4) * (1 - ease(t, 1.0, 1.4))
    pose = {**toward("right", (0.95, -0.3, -0.35), (0.7, -0.55, 0.55), up), **toward("left", (0.95, -0.3, -0.35), (0.7, -0.55, 0.55), up)}
    return {
        **pose, "chest": {"move": (0, 0.12 * up, 0)},
        "head": {"tilt": 12 * up, "move": (0, -0.1 * up, 0)},
        "ear_right": {"tilt": -12 * up}, "ear_left": {"tilt": 12 * up},
        **lids(0.02 + 0.45 * up), **tail_sway(t, 1.5, 3),
    }

CLIPS = {
    "walk": (walk, 0.8), "sit_down": (sit_down, 0.8), "sit": (sit, 4.0), "sit_type": (sit_type, 2.0),
    "sit_think": (sit_think, 6.0), "nap": (nap, 5.0), "wave": (wave, 1.8), "shrug": (shrug, 1.5),
    "idle_stare": (idle_stare, 6.0), "turn_to_monitor": (turn_to_monitor, 2.8), "wait": (wait, 4.0),
    "wait_tired": (wait_tired, 5.0), "wait_unhinged": (wait_unhinged, 6.0), "check_failed": (check_failed, 3.2),
    "celebrate": (celebrate, 1.5), "celebrate_loop": (celebrate_loop, 1.5),
}

def animate(arm):
    bpy.context.scene.render.fps = FPS
    arm.animation_data_create()
    for name, (clip, seconds) in CLIPS.items():
        action = bpy.data.actions.new(name)
        arm.animation_data.action = action
        before = {}
        for frame in range(round(seconds * FPS) + 1):
            for bone_name, pose in clip(frame / FPS).items():
                bone = arm.pose.bones[bone_name]
                # Bones point up: local Y is the vertical axis and local Z faces forward
                axes = bone.bone.matrix_local.to_3x3()
                if "aim" in pose:
                    turn = (axes.inverted() @ pose["aim"].to_matrix() @ axes).to_quaternion()
                else:
                    turn = Euler(np.radians((pose.get("nod", 0), pose.get("turn", 0), -pose.get("tilt", 0)))).to_quaternion()
                if bone_name in before and before[bone_name].dot(turn) < 0:
                    turn.negate()
                before[bone_name] = bone.rotation_quaternion = turn
                move = axes.inverted() @ pose["offset"] if "offset" in pose else Vector(pose.get("move", (0, 0, 0)))
                bone.location = move * SCALE
                bone.scale = pose.get("scale", (1, 1, 1))
                for channel in ("rotation_quaternion", "location", "scale"):
                    bone.keyframe_insert(channel, frame=frame)
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, action)
        arm.animation_data.action = None
        for bone in arm.pose.bones:
            bone.rotation_quaternion, bone.location, bone.scale = (1, 0, 0, 0), (0, 0, 0), (1, 1, 1)

# ---------- props ----------

def build_props():
    """The kaldero and ladle, modeled where the paws hold them."""
    c = np.array(POT)
    local = lambda f: lambda p: f((p - c) * (1, 1, 1))
    bowl = local(blend(0.25, ellipsoid((0, 0, -0.1), (0.72, 0.72, 0.52)),
                       lambda p: np.maximum(np.hypot(p[..., 0], p[..., 1]) - 0.68, np.abs(p[..., 2] - 0.15) - 0.3)))
    box = tuple(c - 1.25), tuple(c + 1.25)
    dent = ellipsoid(c + (-0.1, -0.8, 0.08), (0.2, 0.16, 0.17))
    hollow = ellipsoid(c + (0, 0, 0.45), (0.6, 0.6, 0.75))
    solid("pot", lambda p: np.maximum(np.maximum(bowl(p), -dent(p)), -hollow(p)), *box, "pot", step=0.05, tris=1300, line=0.05)
    solid("pot_soot", above(grow(bowl, 0.012), c + (0, 0, -0.3), (0.1, 0, -1)), *box, "soot", step=0.05, tris=500, line=0)
    rim = lambda p: np.hypot(np.hypot(p[..., 0] - c[0], p[..., 1] - c[1]) - 0.69, p[..., 2] - c[2] - 0.44) - 0.06
    solid("pot_rim", rim, *box, "metal", step=0.04, tris=800, line=0.04)
    for s in (-1, 1):
        at = c + (s * 0.8, 0, 0.2)
        ring = lambda p, at=at: np.hypot(np.hypot(p[..., 0] - at[0], p[..., 1] - at[1]) - 0.19, p[..., 2] - at[2]) - 0.06
        solid(f"pot_ear_{s}", ring, tuple(at - 0.5), tuple(at + 0.5), "metal", step=0.035, tris=400, line=0.04)
    a = np.array(PAW) + (0, -0.52, 0)
    b = c + (-0.86, -0.25, 0.2)
    back = a - (b - a) * 0.5
    chain("ladle", [back, a, b], [0.085, 0.075, 0.07], "wood", step=0.03, tris=300, line=0.04)
    solid("ladle_bowl", ellipsoid(b, (0.2, 0.3, 0.3)), tuple(b - 0.5), tuple(b + 0.5), "metal", step=0.035, tris=400, line=0.04)

def rounded_box(c, half, r):
    c, half = np.array(c), np.array(half) - r
    def f(p):
        q = np.abs(p - c) - half
        return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r
    return f

def build_monitor():
    """An old CRT on a small desk, facing -Y. The mesh called "screen" has UVs, so the page
    can put any picture on it."""
    top = 3.1
    solid("desk", rounded_box((0, 0.2, top - 0.12), (2.3, 1.7, 0.13), 0.06), (-2.5, -1.7, 2.7), (2.5, 2.1, 3.3), "wood", tris=500)
    for x in (-1, 1):
        for y in (-1.2, 1.6):
            solid(f"desk_leg_{x}_{y}", rounded_box((x * 2.0, y, 1.45), (0.13, 0.13, 1.46), 0.04),
                  (x * 2 - 0.4, y - 0.4, -0.1), (x * 2 + 0.4, y + 0.4, 3.1), "wood_dark", tris=150)
    solid("desk_apron", rounded_box((0, -1.2, 2.66), (1.95, 0.06, 0.25), 0.03), (-2.2, -1.5, 2.2), (2.2, -0.9, 3), "wood_dark", step=0.05, tris=200)
    z = top + 1.72
    solid("crt_stand", blend(0.1, ellipsoid((0, 0.3, top + 0.1), (1.0, 0.9, 0.16)), capsule((0, 0.3, top), (0, 0.3, top + 0.4), 0.45, 0.4)),
          (-1.3, -1, top - 0.1), (1.3, 1.5, top + 0.7), "case_dark", tris=500)
    solid("crt_tube", blend(0.4, rounded_box((0, 0.45, z), (1.45, 0.7, 1.1), 0.25), rounded_box((0, 1.2, z), (0.95, 0.7, 0.75), 0.25)),
          (-1.9, -0.6, z - 1.6), (1.9, 2.3, z + 1.6), "case_dark", tris=900)
    front = rounded_box((0, -0.45, z), (1.75, 0.45, 1.35), 0.14)
    solid("crt_front", lambda p: np.maximum(front(p), -rounded_box((0, -0.95, z + 0.1), (1.44, 0.3, 1.06), 0.12)(p)),
          (-2, -1.2, z - 1.6), (2, 0.3, z + 1.6), "case", step=0.06, tris=1800)
    face = surface(bpy.data.objects["crt_front"])
    badge("power", face, oval(1.5, z - 1.15, 0.07, 0.07), "led", 0.03, 0.03)
    for x in (0.9, 1.1, 1.3):
        badge(f"knob_{x}", face, oval(x, z - 1.15, 0.05, 0.05), "case_dark", 0.03, 0.03)
    strip("badge_plate", face, [(-1.35, z - 1.15), (-0.75, z - 1.15)], 0.12, "case_dark", 0.02, line=0)
    solid("sticky_note", rounded_box((-1.62, -0.98, z + 1.12), (0.27, 0.03, 0.27), 0.02), (-2, -1.2, z + 0.7), (-1.2, -0.8, z + 1.6),
          "note", step=0.03, tris=200, line=0.035)
    note = surface(bpy.data.objects["sticky_note"])
    for k in range(3):
        strip(f"note_line_{k}", note, [(-1.78, z + 1.24 - 0.11 * k), (-1.48 - 0.08 * (k == 2), z + 1.24 - 0.11 * k)], 0.035, "wood_dark", 0.015, line=0)
    solid("keyboard", rounded_box((-0.1, -1.05, top + 0.1), (1.35, 0.42, 0.1), 0.06), (-1.7, -1.7, top - 0.1), (1.5, -0.4, top + 0.4), "case", step=0.05, tris=400)
    solid("keys", rounded_box((-0.1, -1.05, top + 0.2), (1.2, 0.3, 0.05), 0.02), (-1.6, -1.6, top), (1.4, -0.5, top + 0.4), "case_dark", step=0.04, tris=300, line=0.02)
    solid("mouse", ellipsoid((1.65, -1.0, top + 0.05), (0.2, 0.3, 0.16)), (1.3, -1.5, top - 0.2), (2, -0.5, top + 0.4), "case", step=0.04, tris=300)

    # Screen: a slightly bulging 4:3 sheet
    nx, ny, verts, faces = 16, 12, [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx * 2 - 1, j / ny * 2 - 1
            verts.append((u * 1.46, -0.72 - 0.1 * (1 - u * u) * (1 - v * v), z + 0.1 + v * 1.09))
    for j in range(ny):
        for i in range(nx):
            k = j * (nx + 1) + i
            faces.append((k, k + 1, k + nx + 2, k + nx + 1))
    screen = add_object("screen", verts, faces, "screen")
    uv = screen.data.uv_layers.new(name="UVMap")
    for loop in screen.data.loops:
        k = loop.vertex_index
        uv.data[loop.index].uv = ((k % (nx + 1)) / nx, (k // (nx + 1)) / ny)
    objs = [o for o in bpy.context.collection.objects if o.type == "MESH"]
    for obj in objs:
        for v in obj.data.vertices:
            v.co *= SCALE
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(obj is not screen)
    bpy.context.view_layer.objects.active = bpy.data.objects["desk"]
    bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name = "monitor"

# ---------- the office ----------

def crate(name, c, half, front, side=None, top=None, line=0.07):
    """A box with flat cartoon shading: one color each for the front, the sides and the top."""
    c, half = np.array(c, float), np.array(half, float)
    v = [c + half * (x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    obj = add_object(name, v, [(0, 4, 5, 1), (2, 3, 7, 6), (0, 1, 3, 2), (4, 6, 7, 5), (1, 5, 7, 3), (0, 2, 6, 4)], front)
    if side or top:
        obj.data.materials.append(material(side or front))
        obj.data.materials.append(material(top or front))
        for poly, index in zip(obj.data.polygons, (0, 0, 1, 1, 2, 1)):
            poly.material_index = index
    if line:
        add_outline(obj, line * 1.5)
    return obj

def sheet(name, x0, x1, z0, z1, y, color, uv=False):
    """An upright rectangle facing the viewer."""
    obj = add_object(name, [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], [(0, 1, 2, 3)], color)
    if uv:
        layer = obj.data.uv_layers.new(name="UVMap")
        for loop, at in zip(layer.data, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop.uv = at
    return obj

def disc(name, x, z, r, y, color, n=40):
    t = np.linspace(0, TAU, n, endpoint=False)
    return add_object(name, [(x + np.cos(a) * r, y, z + np.sin(a) * r) for a in t], [tuple(range(n))], color)

def wall_clock(cx, cz, wall):
    """Returns where its two hands turn around."""
    pivots = {}
    disc("clock_rim_line", cx, cz, 1.33, wall - 0.05, "line")
    disc("clock_rim", cx, cz, 1.25, wall - 0.1, "case_dark")
    disc("clock_face", cx, cz, 1.05, wall - 0.14, "white")
    for k in range(12):
        a = k * TAU / 12
        disc(f"tick_{k}", cx + np.sin(a) * 0.87, cz + np.cos(a) * 0.87, 0.08 if k % 3 == 0 else 0.045, wall - 0.17, "line", 10)
    for name, w, length, y in (("hand_hour", 0.07, 0.5, 0.2), ("hand_minute", 0.045, 0.78, 0.23)):
        sheet(name, cx - w, cx + w, cz - 0.1, cz + length, wall - y, "line")
        pivots[name] = (cx, wall - y, cz)
    disc("clock_pin", cx, cz, 0.1, wall - 0.26, "red", 16)
    return pivots

def build_room():
    """Back wall at y = 9.6, floor at z = 0. Parts that the page animates stay separate
    objects: sky, tube_0, tube_1, blades, hand_hour, hand_minute and sign."""
    wall, pivots = 9.6, {}
    # Floor tiles and a two-tone painted wall
    size, tiles = 3.6, {"tile_a": [], "tile_b": []}
    for i in range(-18, 18):
        for j in range(28):
            tiles["tile_a" if (i + j) % 2 else "tile_b"].append((i * size, wall - j * size))
    for color, spots in tiles.items():
        verts, faces = [], []
        for x, y in spots:
            k = len(verts)
            verts += [(x, y - size, 0), (x + size, y - size, 0), (x + size, y, 0), (x, y, 0)]
            faces.append((k, k + 1, k + 2, k + 3))
        add_object(color, verts, faces, color)
    sheet("wall_top", -65, 65, 5.3, 60, wall, "wall")
    sheet("wall_low", -65, 65, 0, 5.3, wall, "wall_low")
    crate("rail", (0, wall - 0.1, 5.4), (65, 0.12, 0.16), "wood", top="case", line=0.05)
    crate("baseboard", (0, wall - 0.1, 0.4), (65, 0.12, 0.4), "wood_dark", top="wood", line=0.05)
    for x in range(-60, 61, 5):
        sheet(f"panel_{x}", x - 0.05, x + 0.05, 0.8, 5.25, wall - 0.02, "wall_line")

    # Window with crooked blinds
    wx, wz = -11.2, 11.2
    sheet("sky", wx - 3.5, wx + 3.5, wz - 3, wz + 3, wall - 0.05, "sky")
    for name, c, h in (("l", (wx - 3.6, wz), (0.2, 3.3)), ("r", (wx + 3.6, wz), (0.2, 3.3)), ("t", (wx, wz + 3.15), (3.8, 0.2)),
                       ("m", (wx, wz), (0.1, 3))):
        crate(f"frame_{name}", (c[0], wall - 0.2, c[1]), (h[0], 0.2, h[1]), "white", "case", "white")
    crate("sill", (wx, wall - 0.45, wz - 3.2), (4.1, 0.5, 0.17), "white", "case", "white")
    for k in range(6):
        slat = crate(f"slat_{k}", (0, 0, 0), (3.35, 0.06, 0.15), "white", "case", "white", line=0.03)
        drop = 0.28 if k == 5 else 0
        for o in (slat, bpy.data.objects[slat.name + "_line"]):
            for v in o.data.vertices:
                v.co = Vector((v.co.x + wx, v.co.y + wall - 0.5, v.co.z + wz + 2.65 - 0.52 * k - drop * (v.co.x + 3.35) / 3.35))
    solid("sill_pot", lambda p: np.maximum(capsule((wx + 2.6, wall - 0.6, wz - 3.1), (wx + 2.6, wall - 0.6, wz - 2.2), 0.3, 0.5)(p), np.abs(p[..., 2] - wz + 2.6) - 0.4),
          (wx + 1.8, wall - 1.4, wz - 3.3), (wx + 3.4, wall + 0.2, wz - 1.9), "red", step=0.05, tris=300)
    for k, (dx, h) in enumerate(((-0.35, 1.0), (0, 1.35), (0.35, 0.9))):
        solid(f"leaf_{k}", ellipsoid((wx + 2.6 + dx, wall - 0.65, wz - 2.2 + h / 2), (0.2, 0.12, h / 2)), (wx + 1.8, wall - 1, wz - 2.4),
              (wx + 3.4, wall - 0.3, wz - 0.6), "leaf", step=0.05, tris=200, line=0.045)

    pivots.update(wall_clock(0.9, 12.3, wall))

    # Queue number sign
    crate("sign_case", (6.6, wall - 0.3, 12.2), (3.1, 0.3, 1.35), "case_dark", "wood_dark", "case")
    sheet("sign", 3.75, 9.45, 11.1, 13.3, wall - 0.64, "screen", uv=True)

    # Notice board
    bx, bz = 14.4, 12
    crate("board", (bx, wall - 0.12, bz), (3.7, 0.14, 2.3), "cork", "wood_dark", "wood")
    for k, (x, z, w, h, color) in enumerate(((-2.4, 0.7, 0.75, 1.0, "white"), (-0.6, 0.9, 0.8, 0.7, "note"), (1.2, 0.5, 0.9, 1.25, "white"),
                                             (2.9, 1.0, 0.5, 0.5, "pink"), (-2.3, -1.3, 0.8, 0.55, "sky_note"), (-0.5, -0.9, 0.7, 0.9, "white"), (2.7, -0.9, 0.7, 0.85, "note"))):
        x, z = bx + x, bz + z
        sheet(f"paper_{k}_line", x - w - 0.05, x + w + 0.05, z - h - 0.05, z + h + 0.05, wall - 0.28, "line")
        sheet(f"paper_{k}", x - w, x + w, z - h, z + h, wall - 0.31, color)
        for m in range(int(h / 0.25)):
            sheet(f"paper_{k}_{m}", x - w * 0.7, x + w * (0.7 if m % 3 else 0.3), z + h * 0.45 - m * 0.3, z + h * 0.45 - m * 0.3 + 0.07, wall - 0.33, "case_dark")
        disc(f"pin_{k}", x, z + h - 0.14, 0.09, wall - 0.36, "red", 12)

    # Filing cabinet with a pile on top
    fx, fy = 13.2, 7.6
    crate("cabinet", (fx, fy, 3.9), (1.75, 1.7, 3.9), "steel", "steel_dark", "steel_light")
    for k in range(4):
        z = 1.05 + k * 1.9
        out = 0.5 if k == 2 else 0
        crate(f"drawer_{k}", (fx, fy - 1.74 - out / 2, z), (1.55, 0.1 + out / 2, 0.82), "steel_light", "steel_dark", "steel_dark", line=0.045)
        crate(f"pull_{k}", (fx, fy - 1.9 - out, z + 0.15), (0.45, 0.07, 0.08), "steel_dark", line=0.03)
        sheet(f"tag_{k}", fx - 0.35, fx + 0.35, z + 0.36, z + 0.6, fy - 1.86 - out, "white")
    for k, (dx, w, color) in enumerate(((0, 1.2, "white"), (0.1, 1.1, "note"), (-0.1, 1.25, "white"), (0.06, 1.05, "pink"), (-0.05, 1.15, "white"), (0.1, 1.2, "sky_note"))):
        crate(f"pile_{k}", (fx - 0.2 + dx, fy, 7.95 + 0.27 * k), (w, 1.0, 0.12), color, "case", "white", line=0.035)

    # Stand fan
    ax, ay, az = -13.6, 6.2, 6.6
    solid("fan_base", ellipsoid((ax, ay, 0.15), (1.4, 1.2, 0.3)), (ax - 1.7, ay - 1.5, -0.1), (ax + 1.7, ay + 1.5, 0.7), "steel_dark", step=0.08, tris=300)
    crate("fan_pole", (ax, ay + 0.3, 3.2), (0.13, 0.13, 3.1), "steel", "steel_dark")
    solid("fan_motor", ellipsoid((ax, ay + 0.4, az), (0.5, 0.7, 0.5)), (ax - 0.8, ay - 0.6, az - 0.8), (ax + 0.8, ay + 1.4, az + 0.8), "steel", step=0.08, tris=300)
    center = np.array((ax, ay - 0.45, az))
    def blades(p):
        x, y, z = (p - center).T if p.ndim == 2 else np.moveaxis(p - center, -1, 0)
        out = ellipsoid((0, 0, 0), (0.28, 0.2, 0.28))(p - center)
        for a in np.arange(3) * TAU / 3:
            u, v = x * np.cos(a) + z * np.sin(a), -x * np.sin(a) + z * np.cos(a)
            out = np.minimum(out, ellipsoid((0.85, 0, 0.12), (0.72, 0.1, 0.45))(np.stack([u, y, v], -1)))
        return out
    solid("blades", blades, tuple(center - (1.9, 0.5, 1.9)), tuple(center + (1.9, 0.5, 1.9)), "leaf", step=0.07, tris=900, line=0.05)
    pivots["blades"] = pivots["blades_line"] = tuple(center)
    for r in (0.7, 1.25, 1.8):
        ring = lambda p, r=r: np.hypot(np.hypot(p[..., 0] - ax, p[..., 2] - az) - r, p[..., 1] - center[1] + 0.35) - (0.09 if r > 1.5 else 0.045)
        solid(f"cage_{r}", ring, (ax - 2.1, ay - 1.2, az - 2.1), (ax + 2.1, ay - 0.4, az + 2.1), "steel_light" if r > 1.5 else "line",
              step=0.05 if r > 1.5 else 0.035, tris=900, line=0.04 if r > 1.5 else 0)

    # Waste bin that lost the fight
    tx, ty = 8.6, 1.6
    solid("bin", lambda p: np.maximum(np.hypot(p[..., 0] - tx, p[..., 1] - ty) - 0.75 - 0.12 * p[..., 2], np.abs(p[..., 2] - 1.0) - 1.0),
          (tx - 1.4, ty - 1.4, -0.2), (tx + 1.4, ty + 1.4, 2.3), "steel_dark", tris=500)
    for k, (dx, dy, z, r) in enumerate(((-0.35, -0.2, 2.1, 0.42), (0.35, 0.1, 2.2, 0.45), (0.05, -0.3, 2.55, 0.38), (1.5, -0.9, 0.36, 0.4), (2.3, 0.2, 0.3, 0.34), (-1.3, -0.9, 0.3, 0.33))):
        at = (tx + dx, ty + dy, z)
        lump = lambda p, at=at, r=r, k=k: np.linalg.norm(p - at, axis=-1) - r - 0.06 * np.sin(9 * p[..., 0] + k) * np.sin(8 * p[..., 2]) - 0.05 * np.sin(10 * p[..., 1])
        solid(f"crumple_{k}", lump, tuple(np.array(at) - 0.8), tuple(np.array(at) + 0.8), "white", step=0.07, tris=160, line=0.045)

    # Fluorescent fixture on two wires, over the desk
    lx, ly, lz = 1.2, 1.5, 15.0
    for s in (-1, 1):
        crate(f"wire_{s}", (lx + s * 3.6, ly, lz + 23), (0.035, 0.035, 22.8), "line", line=0)
    crate("fixture", (lx, ly, lz + 0.2), (4.6, 0.75, 0.2), "white", "case_dark", "case_dark")
    for k, y in enumerate((-0.32, 0.32)):
        crate(f"tube_{k}", (lx, ly + y, lz - 0.16), (4.2, 0.14, 0.14), "tube", line=0)
    for s in (-1, 1):
        crate(f"cap_{s}", (lx + s * 4.35, ly, lz - 0.12), (0.16, 0.6, 0.2), "case_dark", line=0.03)

    moving = {"sky", "tube_0", "tube_1", "sign", *pivots}
    for obj in [o for o in bpy.context.collection.objects if o.type == "MESH"]:
        pivot = Vector(pivots.get(obj.name, (0, 0, 0)))
        for v in obj.data.vertices:
            v.co = (v.co - pivot) * SCALE
        obj.location = pivot * SCALE
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.collection.objects:
        obj.select_set(obj.type == "MESH" and obj.name not in moving)
    bpy.context.view_layer.objects.active = bpy.data.objects["rail"]
    bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name = "room"

# ---------- the laboratory ----------

LAB = json.loads((Path(__file__).resolve().parent.parent / "web" / "src" / "rooms" / "lab.json").read_text())
LAB_COLORS = {**COLORS, "wall": "#f1e5c6", "side": "#e0d2ae", "plank_a": "#d9b98a", "plank_b": "#d0ae7d", "gap": "#b8966a",
              "skirting": "#4b3a34", "skirting_top": "#66524a", "desk": "#3a2f2e", "desk_side": "#2c2423", "desk_top": "#5a4844",
              "black": "#2b2b31", "black_side": "#1f1f24", "black_top": "#4a4b54", "glass": "#1b2a33", "pad": "#34343b",
              "door": "#6b4a35", "door_side": "#523727", "code_a": "#7fd6a0", "code_b": "#8fc7ea", "code_c": "#f0c674"}

def group(work, spots):
    """Build something around (0, 0) facing the viewer, then put a copy at each (x, z, turn), in meters."""
    before = set(bpy.data.objects)
    work()
    parts = [o for o in bpy.data.objects if o not in before]
    for k, (x, z, turn) in enumerate(spots):
        c, s = np.cos(turn), np.sin(turn)
        for part in parts:
            obj = part.copy()
            obj.data = part.data.copy()
            bpy.context.collection.objects.link(obj)
            for v in obj.data.vertices:
                a, b, up = v.co
                v.co = (a * c - b * s + x / SCALE, a * s + b * c - z / SCALE, up)
    for part in parts:
        bpy.data.objects.remove(part)

def lab_desk():
    w, d, h = (LAB["desk"][k] / SCALE / f for k, f in (("width", 2), ("depth", 2), ("height", 1)))
    crate("desk_top", (0, 0, h - 0.12), (w, d, 0.12), "desk", "desk_side", "desk_top")
    for s in (-1, 1):
        crate(f"desk_leg_{s}", (s * (w - 0.15), 0.1, h / 2 - 0.12), (0.1, d - 0.25, h / 2 - 0.12), "desk", "desk_side", line=0.05)
    crate("desk_back", (0, d - 0.25, h * 0.62), (w - 0.25, 0.06, h * 0.3), "desk_side", line=0.04)

def lab_pc():
    h, d = LAB["desk"]["height"] / SCALE, LAB["desk"]["depth"] / SCALE / 2
    crate("foot", (0, d - 0.85, h + 0.05), (0.75, 0.45, 0.05), "black", "black_side", "black_top", line=0.04)
    crate("neck", (0, d - 0.7, h + 0.45), (0.14, 0.1, 0.45), "black", "black_side", line=0.04)
    z = h + 1.75
    crate("monitor", (0, d - 0.85, z), (1.85, 0.12, 1.12), "black", "black_side", "black_top")
    sheet("glass", -1.7, 1.7, z - 0.92, z + 0.98, d - 1.0, "glass")
    for k, (x, length, color) in enumerate(((0, 1.3, "code_b"), (0.3, 1.9, "code_a"), (0.3, 1.1, "code_c"), (0.6, 1.6, "code_a"), (0.3, 0.7, "code_b"), (0, 0.9, "code_c"))):
        sheet(f"code_{k}", -1.45 + x, -1.45 + x + length, z + 0.66 - 0.27 * k, z + 0.77 - 0.27 * k, d - 1.03, color)
    crate("keyboard", (0, -d + 0.55, h + 0.06), (1.1, 0.34, 0.06), "black", "black_side", "black_top", line=0.035)
    solid("mouse", ellipsoid((1.55, -d + 0.55, h + 0.05), (0.17, 0.26, 0.13)), (1.2, -d, h - 0.2), (1.9, -d + 1.1, h + 0.4), "black_top", step=0.05, tris=90, line=0.035)
    crate("tower", (2.55, 0.5, 1.0), (0.42, 1.1, 1.0), "black", "black_side", "black_top", line=0.05)
    disc("tower_light", 2.55, 1.6, 0.09, -0.63, "led", 10)
    # Cables that nobody dares to untangle
    for k, points in enumerate((((0.2, d - 0.5, h - 0.1), (0.9, d, 1.6), (-0.6, d + 0.05, 0.5), (0.8, d - 0.2, 0.1), (2.2, d - 0.1, 0.1)),
                                ((-0.4, d - 0.5, h - 0.1), (-1.0, d, 1.2), (0.5, d + 0.1, 0.8), (-0.9, d - 0.3, 0.1), (-2.3, d - 0.2, 0.1)))):
        t = np.linspace(0, len(points) - 1, 12)
        path = [np.array([np.interp(u, range(len(points)), [p[i] for p in points]) for i in range(3)]) for u in t]
        chain(f"cable_{k}", path, [0.055] * len(path), "line", step=0.06, tris=260, line=0)

def lab_chair():
    """A padded chair. Its back is away from the viewer side, which is where the knees go."""
    top = LAB["chair"]["seat"] / SCALE
    solid("seat", rounded_box((0, 0.1, top - 0.22), (1.35, 1.25, 0.22), 0.2), (-1.8, -1.6, top - 0.9), (1.8, 1.8, top + 0.4), "pad", step=0.1, tris=260)
    solid("rest", rounded_box((0, 1.55, top + 2.5), (1.2, 0.2, 1.1), 0.2), (-1.7, 1.0, top + 1), (1.7, 2.1, top + 4), "pad", step=0.1, tris=240)
    crate("spine", (0, 1.62, top + 0.7), (0.16, 0.08, 0.9), "black", "black_side", line=0.04)
    crate("post", (0, 0.1, (top - 0.3) / 2), (0.14, 0.14, (top - 0.3) / 2), "black_top", "black", line=0.04)
    for k in range(5):
        a = k * TAU / 5 + 0.3
        chain(f"leg_{k}", [np.array((0, 0.1, 0.35)), np.array((np.sin(a) * 1.1, 0.1 - np.cos(a) * 1.1, 0.15))], [0.11, 0.13], "black", step=0.08, tris=60, line=0.045)

def build_lab():
    """Back wall, side walls and floor form a box that is open toward the viewer. Positions come from lab.json."""
    left, right, wall, near = LAB["left"] / SCALE, LAB["right"] / SCALE, -LAB["back"] / SCALE, -14 / SCALE
    sheet("back_wall", left, right, 0, 60, wall, "wall")
    for name, x, order in (("left", left, 1), ("right", right, -1)):
        corners = [(x, near, 0), (x, wall, 0), (x, wall, 60), (x, near, 60)]
        add_object(f"{name}_wall", corners[::order], [(0, 1, 2, 3)], "side")
        crate(f"{name}_skirting", (x, (wall + near) / 2, 0.45), (0.12, (wall - near) / 2, 0.45), "skirting", "skirting", "skirting_top", line=0.05)
    # Wooden floor: staggered planks in two tones
    planks, wide = {"plank_a": [], "plank_b": [], "gap": []}, 1.5
    rows = int((wall - near) / wide) + 1
    for j in range(rows):
        y = wall - j * wide
        edges = [left] + [x for x in np.arange(left - 9 + (j * 5) % 11, right, 11) if x > left] + [right]
        for i, (a, b) in enumerate(zip(edges, edges[1:])):
            planks["plank_a" if (i + j) % 2 else "plank_b"].append((a, b, y - wide, y, 0))
            planks["gap"].append((b - 0.05, b, y - wide, y, 0.012))
        planks["gap"].append((left, right, y - 0.05, y, 0.012))
    for color, spots in planks.items():
        verts = [v for a, b, y0, y1, z in spots for v in ((a, y0, z), (b, y0, z), (b, y1, z), (a, y1, z))]
        add_object(color, verts, [tuple(range(k, k + 4)) for k in range(0, len(verts), 4)], color)
    crate("skirting", (0, wall - 0.1, 0.45), (right, 0.12, 0.45), "skirting", top="skirting_top", line=0.05)

    # Door, with a sign the page writes on
    x, w, h = LAB["door"]["x"] / SCALE, LAB["door"]["width"] / SCALE / 2, LAB["door"]["height"] / SCALE
    crate("door_frame", (x, wall - 0.12, h / 2 + 0.15), (w + 0.35, 0.14, h / 2 + 0.15), "skirting", "desk_side", "skirting_top")
    crate("door", (x, wall - 0.3, h / 2), (w, 0.1, h / 2), "door", "door_side", line=0.04)
    sheet("door_window_line", x - 1.2, x + 1.2, h - 4.1, h - 1.0, wall - 0.43, "line")
    sheet("door_window", x - 1.1, x + 1.1, h - 4.0, h - 1.1, wall - 0.46, "sky_note")
    solid("handle", ellipsoid((x + w - 0.6, wall - 0.6, h * 0.45), (0.22, 0.22, 0.22)), (x + w - 1.1, wall - 1.1, h * 0.45 - 0.5), (x + w - 0.1, wall - 0.1, h * 0.45 + 0.5), "metal", step=0.07, tris=90, line=0.04)
    crate("sign_plate", (x, wall - 0.25, h + 1.25), (w + 0.1, 0.1, 0.62), "white", "case_dark", line=0.05)
    sheet("door_sign", x - w, x + w, h + 0.72, h + 1.78, wall - 0.38, "white", uv=True)

    # Whiteboards: blank here, the page scribbles on them
    for k, board in enumerate(LAB["boards"]):
        x, w = board["x"] / SCALE, board["width"] / SCALE / 2
        crate(f"board_frame_{k}", (x, wall - 0.15, 13.6), (w, 0.15, 3.6), "metal", "steel_dark", "white")
        sheet(f"board_{k}", x - w + 0.25, x + w - 0.25, 10.25, 16.95, wall - 0.33, "white", uv=True)
        crate(f"tray_{k}", (x, wall - 0.5, 9.85), (w * 0.5, 0.25, 0.08), "metal", "steel_dark", "white", line=0.04)
        for i, color in enumerate(("red", "code_b", "leaf")):
            crate(f"marker_{k}_{i}", (x - 1.5 + i * 1.3, wall - 0.55, 10.02), (0.4, 0.08, 0.08), color, line=0.03)

    # One long row against the wall that nobody uses, then three computers for the cats
    row = [(x, LAB["row"]["z"], 0) for x in LAB["row"]["seats"]]
    turn, reach = LAB["turn"], LAB["reach"]
    seats = [(s["x"], s["z"], turn) for s in LAB["stations"]]
    desks = [(x + reach, z, -turn) for x, z, _ in seats]
    group(lab_desk, row + desks)
    group(lab_pc, row + desks)
    group(lab_chair, [(x + 0.1 * (-1) ** k, z + 0.42, np.pi + 0.35 * (-1) ** k) for k, (x, z, _) in enumerate(row)] + seats)

    # TV for the status, between the boards, and a clock with the visitor's own time
    x, w = LAB["tv"]["x"] / SCALE, LAB["tv"]["width"] / SCALE / 2
    h = w * 9 / 16
    crate("tv_frame", (x, wall - 0.25, 14), (w + 0.2, 0.25, h + 0.2), "black", "black_side", "black_top")
    sheet("tv", x - w, x + w, 14 - h, 14 + h, wall - 0.54, "glass", uv=True)
    pivots = wall_clock(LAB["clock"]["x"] / SCALE, 14.2, wall)

    # Ceiling light, high enough to clear the boards and far enough right to clear the page title
    x, z = LAB["lamp"]["x"] / SCALE, 21.5
    for side in (-1, 1):
        crate(f"wire_{side}", (x + side * 4, 8, z + 19), (0.035, 0.035, 19), "line", line=0)
    crate("fixture", (x, 8, z), (5.2, 0.9, 0.2), "white", "case_dark", "case_dark")
    crate("tube", (x, 8, z - 0.34), (4.8, 0.45, 0.14), "tube", line=0)

    alone = {"door_sign", "tv", *pivots, *(f"board_{k}" for k in range(len(LAB["boards"])))}
    for obj in [o for o in bpy.context.collection.objects if o.type == "MESH"]:
        pivot = Vector(pivots.get(obj.name, (0, 0, 0)))
        for v in obj.data.vertices:
            v.co = (v.co - pivot) * SCALE
        obj.location = pivot * SCALE
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.collection.objects:
        obj.select_set(obj.type == "MESH" and obj.name not in alone)
    bpy.context.view_layer.objects.active = bpy.data.objects["back_wall"]
    bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name = "lab"

# ---------- export ----------

def export(out):
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_normals=False,
                              export_texcoords=True, export_animations=True,
                              export_animation_mode="NLA_TRACKS", export_force_sampling=True,
                              export_optimize_animation_size=True, export_skins=True)
    # Mark every material unlit, so colors stay flat in any viewer.
    data = out.read_bytes()
    size = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + size])
    for m in gltf["materials"]:
        m["extensions"] = {"KHR_materials_unlit": {}}
    gltf["extensionsUsed"] = sorted({*gltf.get("extensionsUsed", []), "KHR_materials_unlit"})
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    rest = data[20 + size:]
    out.write_bytes(struct.pack("<4sII", b"glTF", 2, 20 + len(text) + len(rest))
                    + struct.pack("<I4s", len(text), b"JSON") + text + rest)

def make(name, colors, work):
    global palette
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials.clear()
    palette = colors
    work()
    export(OUT / name)
    tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
    print(f"{name}: {tris} triangles, {(OUT / name).stat().st_size / 1e6:.2f} MB")

def make_cat(stem, colors, girl=False):
    """The cat, and one small picture for each of its fur colors."""
    global detail, atlas_file, SLOTS
    SLOTS = [n for n in colors if n != "line"]
    for look, changes in LOOKS[stem].items():
        draw_atlas(OUT / f"{stem}_{look}.png", {**colors, **changes})
    atlas_file = OUT / f"{stem}_{next(iter(LOOKS[stem]))}.png"       # the first look is the default
    detail = 0.18
    make(f"{stem}.glb", colors, lambda: animate(rig(build(girl=girl))))
    detail = 1

CAT_COLORS = {k: v for k, v in COLORS.items() if k not in (
    "wood_dark", "case", "case_dark", "led", "note", "screen", "wall", "wall_low", "wall_line", "tile_a", "tile_b",
    "white", "sky", "sky_note", "leaf", "red", "cork", "steel", "steel_light", "steel_dark", "tube")}

if __name__ == "__main__":
    wanted = sys.argv[2:]
    for name, build_it in {
        "character": lambda: make_cat("character", CAT_COLORS),
        "character_girl": lambda: make_cat("character_girl", {**CAT_COLORS, **GIRL}, girl=True),
        "monitor": lambda: make("monitor.glb", COLORS, build_monitor),
        "room": lambda: make("room.glb", COLORS, build_room),
        "lab": lambda: make("lab.glb", LAB_COLORS, build_lab),
    }.items():
        if not wanted or name in wanted:
            build_it()
