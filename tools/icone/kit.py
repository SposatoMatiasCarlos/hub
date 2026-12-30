# Officina delle icone: tutto è costruito sul piano XY e guarda verso +Z, dove sta la camera.
import bpy, math, os, sys
from mathutils import Vector, Matrix, Euler

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            for d in prefs.devices: d.use = d.type == kind
            if any(d.use for d in prefs.devices):
                s.cycles.device = "GPU"
                break
        except Exception as e: print("gpu", kind, e)
    s.cycles.samples = 220
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 14
    s.cycles.transmission_bounces = 12
    s.cycles.caustics_refractive = False
    s.cycles.caustics_reflective = False
    s.cycles.film_transparent_glass = False
    s.render.film_transparent = True
    s.render.resolution_x = s.render.resolution_y = 720
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA"
    s.view_settings.view_transform = "Khronos PBR Neutral"
    s.view_settings.look = "None"
    s.view_settings.exposure = 0
    world = bpy.data.worlds.new("w"); s.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background") or nt.nodes.new("ShaderNodeBackground")
    # Un cielo da studio: chiaro in alto, grigio caldo in basso.
    tex = nt.nodes.new("ShaderNodeTexGradient"); mp = nt.nodes.new("ShaderNodeMapping"); co = nt.nodes.new("ShaderNodeTexCoord")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    mp.inputs["Rotation"].default_value = (0, 0, math.radians(-90)); mp.inputs["Location"].default_value = (0.5, 0.5, 0); mp.inputs["Scale"].default_value = (0.5, 0.5, 0.5)
    nt.links.new(co.outputs["Generated"], mp.inputs["Vector"]); nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"]); nt.links.new(tex.outputs["Color"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    ramp.color_ramp.elements[0].color = (0.34, 0.37, 0.44, 1); ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
    bg.inputs["Strength"].default_value = 0.62
    cam = bpy.data.cameras.new("cam"); cam.lens = 95; co_ = bpy.data.objects.new("cam", cam); co_.location = (0, 0, 9.4); s.collection.objects.link(co_); s.camera = co_
    light("key", (-3.4, 4.2, 5.2), 4.2, 330, (1, 0.985, 0.96))
    light("fill", (4.6, 0.4, 4.4), 3.6, 90, (0.86, 0.92, 1))
    light("rim", (2.6, 3.4, -3.6), 3.0, 150, (0.9, 0.95, 1))
    light("low", (-1.2, -4.6, 2.6), 3.2, 46, (1, 0.93, 0.88))
    root = bpy.data.objects.new("root", None); s.collection.objects.link(root)
    return root

def light(name, loc, size, power, color):
    d = bpy.data.lights.new(name, "AREA"); d.shape = "DISK"; d.size = size; d.energy = power; d.color = color
    o = bpy.data.objects.new(name, d); o.location = loc
    o.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)

def srgb(h):
    h = h.lstrip("#"); v = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v) + (1,)

_m = {}
def mat(kind, color="#ffffff", **kw):
    m = bpy.data.materials.new(f"{kind}{color}"); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    def put(name, value):
        if name in b.inputs: b.inputs[name].default_value = value
        else: print("manca", name)
    put("Base Color", srgb(color))
    if kind == "porcelain": put("Roughness", 0.34); put("Coat Weight", 0.7); put("Coat Roughness", 0.06); put("Subsurface Weight", 0.12); put("Subsurface Radius", (0.12, 0.1, 0.1))
    if kind == "satin": put("Roughness", 0.42); put("Coat Weight", 0.25); put("Coat Roughness", 0.22)
    if kind == "gel": put("Roughness", 0.1); put("Transmission Weight", kw.get("t", 0.55)); put("IOR", 1.36); put("Coat Weight", 1.0); put("Coat Roughness", 0.03); put("Subsurface Weight", 0.25); put("Subsurface Radius", (0.3, 0.2, 0.2))
    if kind == "metal": put("Metallic", 1.0); put("Roughness", kw.get("r", 0.2))
    if kind == "glow": put("Emission Color", srgb(color)); put("Emission Strength", kw.get("e", 2.2))
    return m

def add(obj, material, root, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    if obj.name not in bpy.context.scene.collection.objects: bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.clear(); obj.data.materials.append(material)
    obj.location = loc; obj.rotation_euler = tuple(math.radians(a) for a in rot); obj.scale = scale; obj.parent = root
    return obj

def smooth(obj):
    for p in obj.data.polygons: p.use_smooth = True
    return obj

def rr_points(w, h, r, n=10):
    pts = []
    for cx, cy, a0 in ((w/2-r, h/2-r, 0), (-w/2+r, h/2-r, 90), (-w/2+r, -h/2+r, 180), (w/2-r, -h/2+r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n); pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts

def outline(points, depth, bevel=0.06, holes=(), res=6):
    """Una sagoma piana con spessore e spigoli arrotondati."""
    c = bpy.data.curves.new("shape", "CURVE"); c.dimensions = "2D"; c.fill_mode = "BOTH"
    c.extrude = max(depth / 2 - bevel, 0.001); c.bevel_depth = bevel; c.bevel_resolution = res; c.offset = -bevel
    for pts in (points, *holes):
        s = c.splines.new("POLY"); s.points.add(len(pts) - 1); s.use_cyclic_u = True
        for p, (x, y) in zip(s.points, pts): p.co = (x, y, 0, 1)
    return bpy.data.objects.new("shape", c)

def box(w, h, d, r=0.2, bevel=0.06): return outline(rr_points(w, h, min(r, w/2-0.001, h/2-0.001)), d, bevel)

def rounded(points, r, n=8):
    """Smussa gli angoli di un poligono qualsiasi."""
    out = []; k = len(points)
    for i in range(k):
        p0, p1, p2 = Vector(points[i-1]), Vector(points[i]), Vector(points[(i+1) % k])
        rr = r[i] if isinstance(r, (list, tuple)) else r
        a, b = (p0 - p1), (p2 - p1); d = min(rr, a.length/2.02, b.length/2.02)
        s, e = p1 + a.normalized() * d, p1 + b.normalized() * d
        for j in range(n + 1):
            t = j / n; q = s * (1-t)**2 + p1 * 2*t*(1-t) + e * t*t; out.append((q.x, q.y))
    return out

def tube(points, radius, cyclic=False, handles="AUTO"):
    c = bpy.data.curves.new("tube", "CURVE"); c.dimensions = "3D"; c.bevel_depth = radius; c.bevel_resolution = 8; c.resolution_u = 24; c.use_fill_caps = True
    s = c.splines.new("BEZIER"); s.bezier_points.add(len(points) - 1); s.use_cyclic_u = cyclic
    for p, co in zip(s.bezier_points, points): p.co = co; p.handle_left_type = p.handle_right_type = handles
    return bpy.data.objects.new("tube", c)

def lathe(profile, n=96):
    """Gira un profilo (raggio, altezza) attorno all'asse Y."""
    vs, fs = [], []
    for r, y in profile:
        for i in range(n):
            a = 2 * math.pi * i / n; vs.append((r * math.cos(a), y, r * math.sin(a)))
    for j in range(len(profile) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n; fs.append((a, a + n, b + n, b))
    fs.append(tuple(range(n))); fs.append(tuple(reversed(range((len(profile) - 1) * n, len(profile) * n))))
    m = bpy.data.meshes.new("lathe"); m.from_pydata(vs, [], fs); m.update(); o = smooth(bpy.data.objects.new("lathe", m))
    m.normals_split_custom_set_from_vertices if False else None
    return o

def arc_profile(pts, n=10):
    """Profilo con spigoli ammorbiditi, da pochi punti (raggio, altezza, raggio dello smusso)."""
    base = [(p[0], p[1]) for p in pts]; out = [base[0]]
    for i in range(1, len(base) - 1):
        p0, p1, p2 = Vector(base[i-1]), Vector(base[i]), Vector(base[i+1]); d = pts[i][2] if len(pts[i]) > 2 else 0
        if d <= 0: out.append(base[i]); continue
        a, b = p0 - p1, p2 - p1; d = min(d, a.length/2.02, b.length/2.02); s, e = p1 + a.normalized()*d, p1 + b.normalized()*d
        for j in range(n + 1):
            t = j / n; q = s*(1-t)**2 + p1*2*t*(1-t) + e*t*t; out.append((q.x, q.y))
    out.append(base[-1]); return out

def sphere(r, seg=64):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=r); o = bpy.context.object; bpy.context.scene.collection.objects.unlink(o) if False else None
    return smooth(o)

def puffy(points, depth, center=(0, 0), power=0.62, rings=28, soft=0):
    """Una sagoma gonfiata come un palloncino, su tutti e due i lati."""
    cx, cy = center; n = len(points); vs, fs = [], []
    for side in (1, -1):
        for j in range(rings):
            f = math.pi / 2 * j / rings; k = math.cos(f) ** power; z = side * depth * math.sin(f)
            for x, y in points: vs.append((cx + (x-cx)*k, cy + (y-cy)*k, z))
        vs.append((cx, cy, side * depth))
    half = rings * n + 1
    for s, base in ((1, 0), (-1, half)):
        for j in range(rings - 1):
            for i in range(n):
                a, b = base + j*n + i, base + j*n + (i+1) % n; f = (a, b, b + n, a + n); fs.append(f if s > 0 else f[::-1])
        top = base + rings * n
        for i in range(n):
            a, b = base + (rings-1)*n + i, base + (rings-1)*n + (i+1) % n; fs.append((a, b, top) if s > 0 else (b, a, top))
    m = bpy.data.meshes.new("puffy"); m.from_pydata(vs, [], fs); m.update(); o = bpy.data.objects.new("puffy", m)
    w = o.modifiers.new("w", "WELD"); w.merge_threshold = 0.0005
    if soft:
        v = o.modifiers.new("v", "REMESH"); v.mode = "VOXEL"; v.voxel_size = 0.028; v.use_smooth_shade = True
        s = o.modifiers.new("s", "SMOOTH"); s.factor = 0.5; s.iterations = soft
        u = o.modifiers.new("u", "SUBSURF"); u.levels = u.render_levels = 1
    return smooth(o)

def text(body, size, depth=0.05, bevel=0.012, font=None):
    c = bpy.data.curves.new("text", "FONT"); c.body = body; c.size = size; c.extrude = depth; c.bevel_depth = bevel; c.bevel_resolution = 4; c.align_x = "CENTER"; c.align_y = "CENTER"
    if font: c.font = bpy.data.fonts.load(font)
    return bpy.data.objects.new("text", c)

def shoot(root, name, rot=(-14, -20, 0), scale=1.0, loc=(0, 0, 0), out="out"):
    root.rotation_euler = tuple(math.radians(a) for a in rot); root.scale = (scale,) * 3; root.location = loc
    s = bpy.context.scene; s.render.filepath = os.path.join(os.path.dirname(os.path.abspath(__file__)), out, name + ".png"); bpy.ops.render.render(write_still=True)
