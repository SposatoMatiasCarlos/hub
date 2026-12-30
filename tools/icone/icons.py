import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
FONT = "C:/Windows/Fonts/segoeuib.ttf"
WHITE, SNOW = "#f7f8fa", "#e9edf3"

def coin(root, sign, loc, r=0.62, rot=(0, 0, 0), color="#ffc83d", d=0.2):
    g = bpy.data.objects.new("coin", None); bpy.context.scene.collection.objects.link(g); g.parent = root; g.location = loc; g.rotation_euler = tuple(math.radians(a) for a in rot)
    gold = mat("metal", color, r=0.24); pale = mat("metal", "#ffdf8a", r=0.3)
    circle = lambda R: [(R*math.cos(2*math.pi*i/120), R*math.sin(2*math.pi*i/120)) for i in range(120)]
    add(outline(circle(r), d, 0.05, holes=[circle(r*0.8)[::-1]]), gold, g)
    add(outline(circle(r*0.83), d*0.62, 0.01), pale, g)
    ink = mat("metal", "#a8700c", r=0.34); z = d*0.34
    if sign == "€":
        # Disegnato a mano: il carattere di sistema, a questa misura, è troppo sottile.
        R0, R1, a0 = 0.36*r, 0.56*r, 48
        arc = [(R1*math.cos(math.radians(a)), R1*math.sin(math.radians(a))) for a in range(a0, 361-a0, 4)] + [(R0*math.cos(math.radians(a)), R0*math.sin(math.radians(a))) for a in range(360-a0, a0-1, -4)]
        add(outline(arc, 0.09, 0.02), ink, g, (0.08*r, 0, z))
        for y in (0.115, -0.115): add(box(0.66*r, 0.125*r, 0.1, 0.03, 0.015), ink, g, (-0.24*r, y*r, z+0.004))
    elif sign: add(text(sign, r*1.9, 0.035, 0.02, FONT), ink, g, (0, -0.02*r, z))
    return g

def calendario():
    r = reset()
    add(box(2.36, 2.3, 0.42, 0.46, 0.09), mat("porcelain", WHITE), r, (0, -0.1, 0))
    # La testata: metà superiore della stessa sagoma, appena più spessa.
    w, h, rad = 2.4, 0.74, 0.47
    top = [(p[0], p[1]) for p in rr_points(w, 1.6, rad)]; top = [p for p in top if p[1] > 0]; top = [(w/2, 0.8-h)] + top + [(-w/2, 0.8-h)]
    add(outline(top, 0.5, 0.07), mat("porcelain", "#ff5a4f"), r, (0, 0.27, 0))
    steel = mat("metal", "#e8edf4", r=0.16)
    for x in (-0.58, 0.58): add(tube([(x, 0.72, 0.16), (x, 1.02, 0.34), (x, 1.3, 0.1), (x, 1.02, -0.2)], 0.075, True), steel, r)
    grey, blue = mat("satin", "#c3ccd9"), mat("porcelain", "#2f7bff")
    for j in range(3):
        for i in range(4):
            if j == 2 and i == 3: continue
            hot = j == 1 and i == 2
            add(box(0.36 if hot else 0.3, 0.36 if hot else 0.3, 0.16 if hot else 0.1, 0.1, 0.03), blue if hot else grey, r, (-0.72 + i*0.48, 0.02 - j*0.45, 0.24))
    shoot(r, "calendario", (-10, -20, 0), 0.92, (0, -0.06, 0))

def bracciale():
    r = reset()
    # Superfici satinate: le lampade schiariscono ma non si specchiano.
    for n in ("key", "fill", "rim", "low"): bpy.data.objects[n].visible_glossy = False
    def soft(color, rough):
        m = mat("satin", color); b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Roughness"].default_value = rough; b.inputs["Coat Weight"].default_value = 0; return m
    # Il cinturino è un nastro che passa dietro il polso: una sezione larga e sottile lungo un anello schiacciato.
    n, half, thick, vs, fs = 96, 0.43, 0.075, [], []
    for i in range(n):
        a = 2 * math.pi * i / n; c, q = math.cos(a), math.sin(a)
        y = 1.3 * math.copysign(abs(q) ** 0.8, q); z = 0.92 * math.copysign(abs(c) ** 0.8, c) - 0.9
        ny, nz = q / 1.3, c / 0.92; k = math.hypot(ny, nz); ny, nz = ny / k, nz / k
        for j in range(16):
            t = 2 * math.pi * j / 16; w = half * math.copysign(abs(math.cos(t)) ** 0.35, math.cos(t)); d = thick * math.copysign(abs(math.sin(t)) ** 0.7, math.sin(t)); vs.append((w, y + ny * d, z + nz * d))
    for i in range(n):
        for j in range(16): fs.append((i * 16 + j, i * 16 + (j + 1) % 16, (i + 1) % n * 16 + (j + 1) % 16, (i + 1) % n * 16 + j))
    m = bpy.data.meshes.new("strap"); m.from_pydata(vs, [], fs); m.update(); strap = smooth(bpy.data.objects.new("strap", m)); add(strap, soft("#ff6d5f", 0.6), r)
    add(box(1.16, 2.12, 0.36, 0.56, 0.13), soft("#28324a", 0.4), r, (0, 0, 0.1)); add(box(0.98, 1.94, 0.05, 0.48, 0.02), soft("#0b1120", 0.25), r, (0, 0, 0.28))
    pulse = [(-1.02, 0), (-0.5, 0), (-0.32, 0.22), (-0.1, -0.5), (0.16, 0.66), (0.36, -0.2), (0.48, 0), (1.02, 0)]
    add(tube([(x * 0.4, y * 0.72 + 0.12, 0.325) for x, y in pulse], 0.042, handles="VECTOR"), mat("glow", "#ff6470", e=1.9), r)
    for i, w in enumerate((0.42, 0.26)): add(box(w, 0.07, 0.03, 0.034, 0.01), mat("glow", ("#ff6470", "#ffb54a")[i], e=1.3), r, ((w - 0.42) / 2, -0.5 - 0.15 * i, 0.32))
    shoot(r, "bracciale", (-12, -32, 10), 0.98, (0, 0, 0.35))

def finanza():
    r = reset()
    for i, (h, c) in enumerate(((1.0, "#6fd0ff"), (1.62, "#3f8dff"), (2.3, "#4b50ff"))):
        add(box(0.64, h, 0.64, 0.22, 0.13), mat("gel", c, t=0.22), r, (-0.92 + i*0.76, -1.16 + h/2, -0.1))
    coin(r, "€", (0.62, -0.62, 0.72), 0.78, (0, 12, -6))
    shoot(r, "finanza", (-12, -20, 0), 0.95, (0.08, 0.02, 0))

def studio():
    r = reset()
    ink, gold = mat("porcelain", "#3a3f8f"), mat("metal", "#ffc83d", r=0.26)
    g = bpy.data.objects.new("cap", None); bpy.context.scene.collection.objects.link(g); g.parent = r
    # Asse Y in alto: la tavola è un quadrato visto di spigolo, sotto c'è la calotta.
    add(lathe(arc_profile([(0, -0.95), (0.78, -0.95, 0.1), (0.82, -0.2, 0.05), (0, -0.2)])), mat("satin", "#2b2f73"), g)
    add(outline(rounded([(-1.12, -1.12), (1.12, -1.12), (1.12, 1.12), (-1.12, 1.12)], 0.2), 0.17, 0.05), ink, g, (0, 0, 0), (90, 0, 0))
    g.rotation_euler = (0, math.radians(45), 0)
    add(sphere(0.12), gold, r, (0, 0.13, 0), scale=(1, 0.7, 1))
    add(tube([(0, 0.15, 0), (0.62, 0.15, 0.46), (0.98, 0.04, 0.78), (1.04, -0.5, 0.84)], 0.038), gold, r)
    add(lathe(arc_profile([(0, 0.16), (0.085, 0.12, 0.05), (0.075, 0.02, 0.03), (0.17, -0.5, 0.04), (0, -0.5)]), 48), gold, r, (1.04, -0.6, 0.84))
    shoot(r, "studio", (27, 0, 0), 0.98, (-0.02, 0.16, 0))

def impostazioni():
    r = reset(); pts = []; teeth = 9; R0, R1 = 1.02, 1.36
    for i in range(teeth):
        a = 2*math.pi*i/teeth; w = 2*math.pi/teeth
        for f, rad in ((-0.27, R0), (-0.18, R1), (0.18, R1), (0.27, R0)): pts.append((rad*math.sin(a+f*w), rad*math.cos(a+f*w)))
    body = rounded(pts, 0.11, 8)[::-1]; circle = lambda R: [(R*math.cos(2*math.pi*i/140), R*math.sin(2*math.pi*i/140)) for i in range(140)]
    add(outline(body, 0.52, 0.1, holes=[circle(0.62)[::-1]]), mat("porcelain", "#8f9bb0"), r)
    add(outline(circle(0.74), 0.6, 0.07, holes=[circle(0.4)[::-1]]), mat("porcelain", WHITE), r)
    add(sphere(0.33), mat("gel", "#2f8dff", t=0.3), r, (0, 0, 0.1), scale=(1, 1, 0.75))
    shoot(r, "impostazioni", (-14, -24, 0), 0.94)

def casa():
    r = reset()
    wall, roof = mat("porcelain", WHITE), mat("porcelain", "#ff6a3d")
    add(outline(rounded([(-0.86, -1.02), (0.86, -1.02), (0.86, 0.12), (0, 0.86), (-0.86, 0.12)], [0.14, 0.14, 0.05, 0.05, 0.05]), 1.3, 0.05), wall, r)
    for s in (1, -1):
        add(box(1.72, 0.26, 1.72, 0.12, 0.08), roof, r, (s*0.585, 0.52, 0), (0, 0, -s*40.5))
    add(box(0.3, 0.62, 0.34, 0.06, 0.04), mat("porcelain", "#d9dee7"), r, (0.62, 0.88, -0.2))
    add(outline(rounded([(-0.23, -0.4), (0.23, -0.4), (0.23, 0.28), (0, 0.42), (-0.23, 0.28)], [0.02, 0.02, 0.2, 0.2, 0.2]), 0.16, 0.03), mat("porcelain", "#2f7bff"), r, (-0.3, -0.6, 0.66))
    add(sphere(0.035), mat("metal", "#ffd25e"), r, (-0.15, -0.62, 0.76))
    add(box(0.56, 0.5, 0.12, 0.1, 0.03), mat("porcelain", "#dfe5ee"), r, (0.38, -0.32, 0.64)); add(box(0.42, 0.36, 0.14, 0.05, 0.02), mat("glow", "#ffc56b", e=1.3), r, (0.38, -0.32, 0.65))
    green = mat("satin", "#35b36b")
    for x, y, z, q in ((1.02, -0.8, 0.62, 0.32), (1.24, -0.9, 0.3, 0.24), (-1.1, -0.86, 0.42, 0.26)): add(sphere(q), green, r, (x, y, z))
    shoot(r, "casa", (8, -26, 0), 0.94, (0, 0.02, 0))

def folder(r, front, back):
    b = rounded([(-1.28, -0.92), (1.28, -0.92), (1.28, 0.7), (-0.1, 0.7), (-0.36, 0.98), (-1.28, 0.98)], [0.2, 0.2, 0.2, 0.12, 0.14, 0.2])
    add(outline(b, 0.16, 0.05), back, r, (0, 0.06, -0.2))
    f = add(box(2.62, 1.52, 0.18, 0.24, 0.06), front, r, (0, -0.28, 0.24), (9, 0, 0)); return f

def archivio():
    r = reset(); folder(r, mat("gel", "#3f8dff", t=0.16), mat("porcelain", "#2558d8"))
    for y, c, z, a in ((0.36, "#ffcf4a", -0.08, 3), (0.24, WHITE, 0.02, -2)): add(box(2.14, 1.5, 0.05, 0.14, 0.02), mat("porcelain", c), r, (0, y, z), (0, 0, a))
    shoot(r, "archivio", (-8, -20, 0), 0.95, (0, -0.06, 0))

def cartella():
    r = reset(); folder(r, mat("porcelain", "#f4f5f7"), mat("porcelain", "#aab2bd")); add(box(2.2, 1.44, 0.05, 0.14, 0.02), mat("porcelain", "#ffffff"), r, (0, 0.14, 0.0))
    shoot(r, "cartella", (-6, -14, 0), 0.97, (0, -0.03, 0))

def tinta():
    """Solo le due ante della cartella: è la maschera su cui la pagina stende il colore del tema."""
    r = reset(); folder(r, mat("porcelain", "#f4f5f7"), mat("porcelain", "#aab2bd")); add(box(2.2, 1.44, 0.05, 0.14, 0.02), mat("porcelain", "#ffffff"), r, (0, 0.14, 0.0)).is_holdout = True
    shoot(r, "cartella-tinta", (-6, -14, 0), 0.97, (0, -0.03, 0))

def sheet(r, w=1.86, h=2.42, color=WHITE, fold=0.52, d=0.16):
    add(outline(rounded([(-w/2, -h/2), (w/2, -h/2), (w/2, h/2-fold), (w/2-fold, h/2), (-w/2, h/2)], [0.2, 0.2, 0.05, 0.05, 0.2]), d, 0.05), mat("porcelain", color), r)
    add(outline(rounded([(w/2-fold+0.02, h/2-0.04), (w/2-0.04, h/2-fold+0.02), (w/2-fold+0.02, h/2-fold+0.02)], [0.04, 0.04, 0.16]), 0.07, 0.025), mat("porcelain", "#cfd7e3"), r, (0, 0, 0.09))

def documento():
    r = reset(); sheet(r); shoot(r, "documento", (-8, -16, 0), 0.96)

def documenti():
    r = reset(); sheet(r)
    for i, (w, c) in enumerate(((0.7, "#2f7bff"), (1.3, "#b9c3d1"), (1.3, "#b9c3d1"), (0.92, "#b9c3d1"))): add(box(w, 0.13, 0.1, 0.06, 0.03), mat("porcelain", c), r, (-0.65 + w/2, 0.62 - i*0.4, 0.1))
    shoot(r, "documenti", (-10, -20, 0), 0.94)

def nota():
    r = reset()
    add(box(1.96, 2.2, 0.3, 0.26, 0.08), mat("porcelain", "#ffd34f"), r); add(box(1.72, 1.72, 0.1, 0.14, 0.03), mat("porcelain", "#fff8e2"), r, (0, -0.14, 0.15))
    for i, w in enumerate((1.2, 1.2, 0.7)): add(box(w, 0.09, 0.05, 0.04, 0.02), mat("satin", "#d6c58f"), r, (-0.6 + w/2, 0.28 - i*0.34, 0.21))
    p = bpy.data.objects.new("p", None); bpy.context.scene.collection.objects.link(p); p.parent = r; p.location = (0.72, -0.5, 0.5); p.rotation_euler = (0, 0, math.radians(-36))
    add(lathe(arc_profile([(0, -0.62), (0.15, -0.62), (0.15, 0.68), (0, 0.68)]), 48), mat("porcelain", "#2f7bff"), p); add(lathe([(0, -0.96), (0.035, -0.9), (0.15, -0.62), (0, -0.62)], 48), mat("satin", "#ffe0b8"), p); add(lathe([(0, -0.97), (0.05, -0.86), (0, -0.86)], 32), mat("satin", "#2a2f3a"), p)
    add(lathe(arc_profile([(0, 0.66), (0.16, 0.66, 0.02), (0.16, 0.82, 0.02), (0, 0.82)]), 48), mat("metal", "#dfe5ee"), p); add(lathe(arc_profile([(0, 0.8), (0.15, 0.8, 0.02), (0.15, 1.0, 0.1), (0, 1.0)]), 48), mat("porcelain", "#ff6f7f"), p)
    shoot(r, "nota", (-10, -20, 0), 0.94, (-0.06, 0.02, 0))

def zip():
    r = reset(); add(box(2.1, 1.96, 0.86, 0.26, 0.1), mat("porcelain", "#e8a869"), r); add(box(0.46, 2.0, 0.92, 0.04, 0.02), mat("porcelain", "#fff3df"), r)
    steel = mat("metal", "#dfe5ee")
    for i in range(7): add(box(0.15, 0.085, 0.1, 0.03, 0.02), steel, r, (-0.07 if i % 2 else 0.07, 0.86 - i*0.15, 0.48))
    add(box(0.26, 0.5, 0.14, 0.1, 0.04), steel, r, (0, -0.36, 0.5)); shoot(r, "zip", (14, -26, 0), 0.92)

def audio():
    r = reset(); m = mat("gel", "#a24bff", t=0.16)
    for x, y in ((-0.72, -0.86), (0.7, -0.62)): add(sphere(0.4), m, r, (x, y, 0), (0, 0, 24), (1.12, 0.84, 0.8))
    add(box(0.17, 1.72, 0.2, 0.08, 0.07), m, r, (-0.36, 0.06, 0)); add(box(0.17, 1.72, 0.2, 0.08, 0.07), m, r, (1.06, 0.3, 0))
    add(outline(rounded([(-0.445, 0.62), (1.145, 0.86), (1.145, 1.32), (-0.445, 1.08)], 0.1), 0.24, 0.07), m, r); shoot(r, "audio", (-10, -22, 0), 0.94, (-0.12, -0.12, 0))

def video():
    r = reset(); add(box(2.42, 1.84, 0.46, 0.44, 0.12), mat("porcelain", "#ff4a6b"), r)
    add(outline(rounded([(-0.34, -0.5), (0.52, 0), (-0.34, 0.5)][::1], 0.14), 0.22, 0.07), mat("porcelain", WHITE), r, (0, 0, 0.27)); shoot(r, "video", (-10, -22, 0), 0.94)

def progetti():
    r = reset(); g = bpy.data.objects.new("g", None); bpy.context.scene.collection.objects.link(g); g.parent = r; g.rotation_euler = (0, 0, math.radians(-38))
    body = [(0.3, -0.92)] + [(0.52*math.sin(math.pi*(0.18+0.82*(1-t))**0.9) if False else 0.54*math.cos(t*1.5)**0.62, -0.92 + 2.3*t) for t in [i/40 for i in range(41)]]
    prof = [(0, -0.95), (0.34, -0.95), (0.48, -0.7), (0.55, -0.35), (0.56, 0.0), (0.53, 0.35), (0.46, 0.7), (0.36, 1.0), (0.22, 1.27), (0.08, 1.45), (0, 1.5)]
    def fine(p, n=6):
        out = []
        for i in range(len(p)-1):
            a, b = p[max(i-1, 0)], p[i]; c, d = p[i+1], p[min(i+2, len(p)-1)]
            for j in range(n):
                t = j/n; out.append(tuple(max(0, 0.5*((2*b[k])+(-a[k]+c[k])*t+(2*a[k]-5*b[k]+4*c[k]-d[k])*t*t+(-a[k]+3*b[k]-3*c[k]+d[k])*t**3)) if k == 0 else 0.5*((2*b[k])+(-a[k]+c[k])*t+(2*a[k]-5*b[k]+4*c[k]-d[k])*t*t+(-a[k]+3*b[k]-3*c[k]+d[k])*t**3) for k in (0, 1)))
        return out + [p[-1]]
    f = fine(prof[1:]); lo = [(0, -0.95)] + [q for q in f if q[1] <= 0.82]; hi = [q for q in f if q[1] >= 0.80]
    add(lathe(lo + [(0, lo[-1][1])]), mat("porcelain", WHITE), g); add(lathe([(0, hi[0][1])] + [(x*1.03, y) for x, y in hi]), mat("porcelain", "#ff4a4f"), g)
    red = mat("porcelain", "#ff4a4f")
    for a in (90, 210, 330):
        h = bpy.data.objects.new("h", None); bpy.context.scene.collection.objects.link(h); h.parent = g; h.rotation_euler = (0, math.radians(a), 0)
        add(outline(rounded([(0.4, -0.1), (0.98, -0.72), (0.98, -1.22), (0.36, -0.82)], [0.1, 0.22, 0.12, 0.05]), 0.15, 0.05), red, h)
    steel = mat("metal", "#dfe5ee"); circle = lambda R: [(R*math.cos(2*math.pi*i/90), R*math.sin(2*math.pi*i/90)) for i in range(90)]
    add(outline(circle(0.31), 0.16, 0.05, holes=[circle(0.2)[::-1]]), steel, g, (0, 0.32, 0.5), (-4, 0, 0)); add(sphere(0.23), mat("gel", "#37a6ff", t=0.3), g, (0, 0.32, 0.46), scale=(1, 1, 0.5))
    add(lathe(arc_profile([(0, -1.12), (0.3, -1.1, 0.04), (0.36, -0.9, 0.04), (0, -0.9)])), steel, g)
    add(lathe(fine([(0.02, -1.08), (0.24, -1.12), (0.27, -1.34), (0.16, -1.62), (0.0, -1.95)])), mat("glow", "#ff9a2e", e=1.5), g)
    shoot(r, "progetti", (-8, -14, 0), 0.86, (-0.02, 0.04, 0))

def tasse():
    r = reset(); w, h, n = 1.72, 2.4, 6; zig = [(-w/2 + w*i/(2*n), -h/2 + (0.16 if i % 2 else 0)) for i in range(2*n+1)]
    add(outline(rounded(zig + [(w/2, h/2), (-w/2, h/2)], [0.05]*(2*n+1) + [0.2, 0.2]), 0.18, 0.045), mat("porcelain", WHITE), r)
    for i, (l, c) in enumerate(((0.8, "#2f7bff"), (1.2, "#b9c3d1"), (1.2, "#b9c3d1"), (0.6, "#b9c3d1"))): add(box(l, 0.12, 0.1, 0.055, 0.03), mat("porcelain", c), r, (-0.6 + l/2, 0.8 - i*0.36, 0.1))
    coin(r, "%", (0.66, -0.66, 0.4), 0.62, (0, 10, -6)); shoot(r, "tasse", (-10, -20, 0), 0.92, (-0.1, 0, 0))

def cestino():
    r = reset(); body = mat("porcelain", "#e6eaf0"); dark = mat("porcelain", "#8f9bb0")
    add(lathe(arc_profile([(0, -1.2), (0.72, -1.2, 0.16), (0.93, 0.62, 0.04), (0.84, 0.62, 0.02), (0, 0.5)])), body, r)
    for i in range(12):
        a = 2*math.pi*i/12 + 0.13; add(tube([(0.86*math.sin(a), 0.34, 0.86*math.cos(a)), (0.755*math.sin(a), -0.88, 0.755*math.cos(a))], 0.045, handles="VECTOR"), dark, r)
    add(lathe(arc_profile([(0, 0.66), (1.06, 0.66, 0.06), (1.06, 0.84, 0.08), (0.3, 0.98, 0.1), (0, 0.98)])), dark, r); add(tube([(-0.28, 0.94, 0), (-0.22, 1.2, 0), (0.22, 1.2, 0), (0.28, 0.94, 0)], 0.065), body, r)
    shoot(r, "cestino", (14, 0, 0), 0.94)

def bolla():
    r = reset(); pts = []
    for i in range(10):
        a = math.pi*i/5; R = 1.32 if i % 2 == 0 else 0.7; pts.append((-R*math.sin(a), R*math.cos(a)))
    add(puffy(rounded(pts, 0.34, 14), 0.5, soft=14), mat("gel", "#ffb72e", t=0.12), r); shoot(r, "stella", (-8, -18, 0), 0.98, (0, -0.02, 0))

def fulmine():
    r = reset(); pts = [(0.52, 1.36), (-0.98, -0.3), (-0.12, -0.3), (-0.5, -1.36), (0.98, 0.34), (0.14, 0.34)]
    o = outline(rounded(pts, [0.2, 0.2, 0.05, 0.2, 0.2, 0.05]), 0.6, 0.08); s = bpy.context.scene; s.collection.objects.link(o); bpy.context.view_layer.update()
    m = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    b = bpy.data.objects.new("bolt", m); w = b.modifiers.new("w", "WELD"); w.merge_threshold = 0.0008
    v = b.modifiers.new("v", "REMESH"); v.mode = "VOXEL"; v.voxel_size = 0.024; v.use_smooth_shade = True
    k = b.modifiers.new("k", "SMOOTH"); k.factor = 0.5; k.iterations = 12
    u = b.modifiers.new("u", "SUBSURF"); u.levels = u.render_levels = 1
    add(b, mat("gel", "#ffab1f", t=0.1), r); shoot(r, "fulmine", (-8, -24, 0), 0.94)

def manubrio():
    r = reset(); steel = mat("metal", "#dfe5ee", r=0.22); g = bpy.data.objects.new("g", None); bpy.context.scene.collection.objects.link(g); g.parent = r; g.rotation_euler = (0, 0, math.radians(-62))
    add(lathe(arc_profile([(0, -1.4), (0.13, -1.4, 0.05), (0.13, 1.4, 0.05), (0, 1.4)])), steel, g)
    for s in (1, -1):
        for y, R, w, c in ((0.62, 0.74, 0.3, "#3f7dff"), (0.98, 0.56, 0.26, "#2b3350")): add(lathe(arc_profile([(0, s*y-w/2), (R, s*y-w/2, 0.09), (R, s*y+w/2, 0.09), (0, s*y+w/2)])), mat("porcelain", c), g)
    shoot(r, "manubrio", (-22, -28, 0), 0.9)

def corda():
    r = reset(); rope = mat("porcelain", "#ff5f7a"); grip = mat("porcelain", "#2b3350")
    add(tube([(-0.95, 0.32, 0.1), (-1.2, -0.5, 0.05), (-0.5, -1.22, -0.05), (0.32, -0.86, 0.0), (0.2, -0.12, 0.22), (-0.42, -0.2, 0.3), (-0.34, -0.96, 0.32), (0.56, -1.2, 0.2), (1.2, -0.5, 0.1), (0.95, 0.32, 0.1)], 0.085), rope, r)
    for x, a in ((-0.95, 7), (0.95, -7)): add(lathe(arc_profile([(0, 0), (0.14, 0, 0.05), (0.19, 0.4, 0.1), (0.17, 1.02, 0.12), (0, 1.02)])), grip, r, (x, 0.26, 0.1), (0, 0, a)); add(lathe(arc_profile([(0, 0.82), (0.185, 0.82, 0.02), (0.185, 0.92, 0.02), (0, 0.92)])), mat("porcelain", "#ffd34f"), r, (x, 0.26, 0.1), (0, 0, a))
    shoot(r, "corda", (-8, -16, 0), 0.95, (0, 0.02, 0))

def tapis():
    r = reset(); dark, w = mat("porcelain", "#2b3350"), mat("porcelain", WHITE)
    add(box(2.5, 0.3, 1.2, 0.14, 0.07), w, r, (-0.02, -0.98, 0), (0, 0, 4)); add(box(2.2, 0.08, 0.86, 0.04, 0.02), dark, r, (-0.06, -0.81, 0), (0, 0, 4))
    for z in (0.5, -0.5): add(tube([(0.95, -0.9, z), (1.12, 0.1, z), (1.0, 0.86, z)], 0.085, handles="VECTOR"), w, r); add(tube([(1.02, 0.62, z), (0.4, 0.5, z)], 0.07, handles="VECTOR"), dark, r)
    add(box(0.3, 0.74, 1.24, 0.12, 0.06), dark, r, (0.98, 0.96, 0), (0, 0, 24)); add(box(0.06, 0.46, 0.8, 0.04, 0.02), mat("glow", "#5fd0ff", e=1.4), r, (0.83, 0.91, 0), (0, 0, 24))
    shoot(r, "tapis", (18, 34, 0), 0.9, (0, 0.06, 0))

ALL = [calendario, bracciale, finanza, studio, impostazioni, casa, archivio, cartella, tinta, documento, documenti, nota, zip, audio, video, progetti, tasse, cestino, bolla, fulmine, manubrio, corda, tapis]
wanted = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if __name__ == "__main__":
    for f in ALL:
        if not wanted or f.__name__ in wanted:
            try: f(); print("FATTO", f.__name__)
            except Exception as e: import traceback; traceback.print_exc(); print("ERRORE", f.__name__)
