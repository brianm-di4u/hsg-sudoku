# Central Avenue Sudoku (hsg-sudoku) — Blender 5.2 Cycles Skeuomorphic Hardware & Desk Props
# Run: "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --factory-startup --python press_hardware.py -- <outdir> [names...]
# Builds 100% procedural Cycles AgX physical assets:
#   1. typewriter-key-ivory   (256x256) — 1920s Royal/Underwood domed ivory enamel keycap in machined brushed-brass ring
#   2. typewriter-key-ebony   (256x256) — Vintage glossy dark-espresso ebony keycap in brushed-brass ring (Night / Action keys)
#   3. typewriter-key-active  (256x256) — Pressed/latched deep heritage-navy enamel keycap in glowing antique-gold brass ring
#   4. typewriter-key-gold    (256x256) — Brushed gilded-brass CTA / Notes-ON latched mechanical keycap
#   5. tray-frame-brass       (512x512) — 9-slice recessed oiled walnut & stepped antique-brass compositor's tray / drawer frame (slice=112)
#   6. broadsheet-clasp       (360x220) — Antique brushed-brass spring pressroom folio binder clip
#   7. prop-cedar-pencil      (1024x192) — Hexagonal golden-yellow #2 cedar pencil w/ sharpened wood cone, graphite tip, ridged brass ferrule & pink eraser
#   8. prop-bevel-eraser      (320x200) — Two-tone vulcanized pink & slate-blue bevel rubber eraser
#   9. prop-brass-loupe       (320x320) — 1920s antique brass copy-editor's magnifying loupe w/ convex glass lens & turned ebony handle
#  10. seal-wax-brass         (256x256) — Embossed vermilion-wax & scalloped antique-brass Master Archivist seal

import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, Euler

TRAY_FRAME_SLICE = 112

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0]) if argv else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'renders')
ONLY = set(argv[1:])
os.makedirs(OUT, exist_ok=True)


def enable_gpu(sc):
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for backend in ('OPTIX', 'CUDA'):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                devs = [d for d in prefs.devices if d.type == backend]
                if devs:
                    for d in prefs.devices:
                        d.use = (d.type == backend)
                    sc.cycles.device = 'GPU'
                    return backend
            except Exception:
                continue
    except Exception:
        pass
    sc.cycles.device = 'CPU'
    return 'CPU'


def reset(samples=96):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    enable_gpu(sc)
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    try:
        sc.view_settings.view_transform = 'AgX'
        sc.view_settings.look = 'AgX - Punchy'
    except Exception:
        try:
            sc.view_settings.view_transform = 'AgX'
        except Exception:
            sc.view_settings.view_transform = 'Filmic'
    sc.view_settings.exposure = 0.05
    w = bpy.data.worlds.new('studio_world')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes['Background']
    # Warm parchment-tinted studio dome for authentic antique metallic reflections
    bg.inputs[0].default_value = (0.36, 0.31, 0.24, 1.0)
    bg.inputs[1].default_value = 0.72
    return sc


def mat_brushed_brass(name='brass', col=(0.86, 0.65, 0.31), rough=0.24, bump_strength=0.06):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*col, 1.0)
    bsdf.inputs['Metallic'].default_value = 1.0
    bsdf.inputs['Roughness'].default_value = rough
    if 'Anisotropic' in bsdf.inputs:
        bsdf.inputs['Anisotropic'].default_value = 0.45
    # Subtle micro-brushed roughness & bump variation
    tex = nt.nodes.new('ShaderNodeTexNoise')
    tex.inputs['Scale'].default_value = 120.0
    tex.inputs['Detail'].default_value = 8.0
    tex.inputs['Roughness'].default_value = 0.65
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1.0, 14.0, 1.0)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    nt.links.new(mp.outputs['Vector'], tex.inputs['Vector'])
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = 0.25
    mr.inputs['From Max'].default_value = 0.75
    mr.inputs['To Min'].default_value = max(0.08, rough - 0.07)
    mr.inputs['To Max'].default_value = min(0.65, rough + 0.09)
    nt.links.new(tex.outputs['Fac'], mr.inputs['Value'])
    nt.links.new(mr.outputs['Result'], bsdf.inputs['Roughness'])
    if bump_strength > 0:
        bp = nt.nodes.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = bump_strength
        bp.inputs['Distance'].default_value = 0.004
        nt.links.new(tex.outputs['Fac'], bp.inputs['Height'])
        nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def mat_enamel(name, col, rough=0.16, coat=0.85, coat_rough=0.06, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*col, 1.0)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = rough
    if 'Coat Weight' in bsdf.inputs:
        bsdf.inputs['Coat Weight'].default_value = coat
        bsdf.inputs['Coat Roughness'].default_value = coat_rough
    elif 'Clearcoat' in bsdf.inputs:
        bsdf.inputs['Clearcoat'].default_value = coat
    return m


def mat_walnut(name='walnut', col_a=(0.115, 0.060, 0.028), col_b=(0.048, 0.022, 0.010), rough=0.30, coat=0.45):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (0.7, 3.8, 1.0)
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    wave = nt.nodes.new('ShaderNodeTexWave')
    wave.wave_type = 'BANDS'
    wave.bands_direction = 'Y'
    wave.inputs['Scale'].default_value = 1.8
    wave.inputs['Distortion'].default_value = 3.2
    wave.inputs['Detail'].default_value = 4.0
    wave.inputs['Detail Scale'].default_value = 1.4
    nt.links.new(mp.outputs['Vector'], wave.inputs['Vector'])
    cr = nt.nodes.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].position = 0.18
    cr.color_ramp.elements[0].color = (*col_b, 1.0)
    cr.color_ramp.elements[1].position = 0.85
    cr.color_ramp.elements[1].color = (*col_a, 1.0)
    nt.links.new(wave.outputs['Fac'], cr.inputs['Fac'])
    nt.links.new(cr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    if 'Coat Weight' in bsdf.inputs:
        bsdf.inputs['Coat Weight'].default_value = coat
        bsdf.inputs['Coat Roughness'].default_value = 0.14
    bp = nt.nodes.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = 0.035
    bp.inputs['Distance'].default_value = 0.004
    nt.links.new(wave.outputs['Fac'], bp.inputs['Height'])
    nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def mat_cedar_wood(name='cedar_raw'):
    return mat_walnut(name, col_a=(0.76, 0.56, 0.36), col_b=(0.56, 0.37, 0.21), rough=0.62, coat=0.0)


def mat_rubber(name, col, rough=0.78):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*col, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    tex = nt.nodes.new('ShaderNodeTexNoise')
    tex.inputs['Scale'].default_value = 260.0
    tex.inputs['Detail'].default_value = 10.0
    bp = nt.nodes.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = 0.08
    bp.inputs['Distance'].default_value = 0.003
    nt.links.new(tex.outputs['Fac'], bp.inputs['Height'])
    nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def mat_glass_lens(name='lens_glass'):
    """Crystal-clear transparent alpha optical lens with subtle curved glass glint (zero frosted studio fog)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    mix = nt.nodes.new('ShaderNodeMixShader')
    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    transp.inputs['Color'].default_value = (0.98, 0.99, 1.0, 1.0)
    glossy = nt.nodes.new('ShaderNodeBsdfGlossy')
    glossy.inputs['Color'].default_value = (1.0, 0.97, 0.90, 1.0)
    glossy.inputs['Roughness'].default_value = 0.045
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.14
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.04, 0.04, 0.04, 1.0)
    ramp.color_ramp.elements[1].position = 0.82
    ramp.color_ramp.elements[1].color = (0.28, 0.28, 0.28, 1.0)
    nt.links.new(lw.outputs['Facing'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], mix.inputs['Fac'])
    nt.links.new(transp.outputs['BSDF'], mix.inputs[1])
    nt.links.new(glossy.outputs['BSDF'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    return m


def add_shadow_catcher(size=24.0, z=-0.001):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, z))
    pl = bpy.context.object
    pl.name = 'shadow_catcher'
    pl.is_shadow_catcher = True
    return pl


def smooth_bevel(ob, bevel, mat, segs=3):
    if bevel > 0:
        md = ob.modifiers.new('bev', 'BEVEL')
        md.width = bevel
        md.segments = segs
        md.limit_method = 'ANGLE'
    if mat:
        ob.data.materials.append(mat)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def poly_obj(name, pts, depth, bevel, mat, z=0.0):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, z)) for x, y in pts]
    f = bm.faces.new(vs)
    bm.normal_update()
    if f.normal.z < 0:
        f.normal_flip()
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]:
        v.co.z += depth
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return smooth_bevel(ob, bevel, mat)


def rrect_pts(x0, y0, x1, y1, r, n=10):
    pts = []
    for cx, cy, a0 in [
        (x1 - r, y0 + r, -math.pi / 2),
        (x1 - r, y1 - r, 0),
        (x0 + r, y1 - r, math.pi / 2),
        (x0 + r, y0 + r, math.pi),
    ]:
        for i in range(n + 1):
            a = a0 + (math.pi / 2) * i / n
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def hollow_rrect(name, x0, y0, x1, y1, r_out, border, depth, bevel, mat, z=0.0, n=10):
    outer = rrect_pts(x0, y0, x1, y1, r_out, n)
    inner = rrect_pts(x0 + border, y0 + border, x1 - border, y1 - border, max(0.02, r_out - border), n)
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vo = [bm.verts.new((x, y, z)) for x, y in outer]
    vi = [bm.verts.new((x, y, z)) for x, y in inner]
    m_len = len(outer)
    for i in range(m_len):
        j = (i + 1) % m_len
        bm.faces.new((vo[i], vo[j], vi[j], vi[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    r2 = bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
    for v in [e for e in r2['geom'] if isinstance(e, bmesh.types.BMVert)]:
        v.co.z += depth
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return smooth_bevel(ob, bevel, mat)


def lathe_profile(name, profile_rz, mat, segs=96, z_off=0.0):
    """Revolve a list of (radius, z) points around the Z axis."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for r, z in profile_rz:
        if r <= 1e-5:
            rings.append([bm.verts.new((0.0, 0.0, z + z_off))])
        else:
            ring = [
                bm.verts.new((r * math.cos(2 * math.pi * i / segs), r * math.sin(2 * math.pi * i / segs), z + z_off))
                for i in range(segs)
            ]
            rings.append(ring)
    for k in range(len(rings) - 1):
        r0, r1 = rings[k], rings[k + 1]
        if len(r0) == 1 and len(r1) == segs:
            for i in range(segs):
                bm.faces.new((r0[0], r1[(i + 1) % segs], r1[i]))
        elif len(r0) == segs and len(r1) == 1:
            for i in range(segs):
                bm.faces.new((r0[i], r0[(i + 1) % segs], r1[0]))
        elif len(r0) == segs and len(r1) == segs:
            for i in range(segs):
                j = (i + 1) % segs
                bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if mat:
        ob.data.materials.append(mat)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def camera_lights(ortho_scale, center=(0, 0), key_energy=950, tilt_deg=0.0, crisp_shadow=False, top_glint_mult=0.22):
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    cam.ortho_scale = ortho_scale
    co = bpy.data.objects.new('cam', cam)
    bpy.context.collection.objects.link(co)
    if tilt_deg:
        rad = math.radians(tilt_deg)
        dist = 10.0
        co.location = (center[0], center[1] - dist * math.sin(rad), dist * math.cos(rad))
        d = Vector((center[0], center[1], 0)) - Vector(co.location)
        co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    else:
        co.location = (center[0], center[1], 10.0)
    bpy.context.scene.camera = co

    # Warm editorial studio softbox from top-left (-X, +Y), cool fill from bottom-right, golden rim
    k_sz = 1.45 if crisp_shadow else 4.2
    f_sz = 3.2 if crisp_shadow else 6.0
    rig = [
        ('key_softbox', (-4.2, 4.8, 7.2), key_energy, k_sz, (1.0, 0.94, 0.85)),
        ('fill_warm', (5.0, -3.2, 5.8), key_energy * 0.28, f_sz, (0.88, 0.92, 1.0)),
        ('rim_gold', (-1.5, -5.8, 2.8), key_energy * 0.32, 2.6, (1.0, 0.86, 0.62)),
    ]
    if top_glint_mult > 0:
        rig.append(('top_glint', (-2.0, 2.6, 8.5), key_energy * top_glint_mult, 1.5, (1.0, 0.98, 0.94)))
    for nm, loc, en, sz, col in rig:
        L = bpy.data.lights.new(nm, 'AREA')
        L.energy = en
        L.size = sz
        L.color = col
        o = bpy.data.objects.new(nm, L)
        bpy.context.collection.objects.link(o)
        o.location = (loc[0] + center[0], loc[1] + center[1], loc[2])
        d = Vector((center[0], center[1], 0)) - Vector(o.location)
        o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def render(name, px_w, px_h):
    sc = bpy.context.scene
    sc.render.resolution_x = px_w
    sc.render.resolution_y = px_h
    sc.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('SAVED', sc.render.filepath)


# ------------------------------------------------------------------ 1-4: 1920s Typewriter Keys
def build_typewriter_key(name, face_col, rim_col, dark_rim_col, face_rough=0.18, face_coat=0.88, coat_rough=0.07, face_metal=0.0, depressed=False, soft_dark=False):
    reset(samples=96)
    brass = mat_brushed_brass('brass', rim_col, rough=0.22, bump_strength=0.05)
    brass_dk = mat_brushed_brass('brass_dk', dark_rim_col, rough=0.34, bump_strength=0.04)
    face = mat_enamel('key_face', face_col, rough=face_rough, coat=face_coat, coat_rough=coat_rough, metallic=face_metal)
    plunger = mat_brushed_brass('stem', (0.14, 0.11, 0.08), rough=0.45, bump_strength=0.02)

    add_shadow_catcher(size=10.0, z=0.0)
    z_lift = 0.14 if depressed else 0.30

    # Recessed cylindrical dark-metal socket base underneath
    lathe_profile('socket', [
        (0.0, 0.0), (1.06, 0.0), (1.06, 0.09), (0.98, 0.13), (0.85, 0.13), (0.85, 0.04), (0.0, 0.04)
    ], plunger, segs=96, z_off=0.0)

    # Outer machined stepped brushed-brass bezel ring with raised beveled lip
    lathe_profile('brass_bezel', [
        (0.84, 0.0), (0.97, 0.0), (1.01, 0.06), (1.01, 0.24),
        (1.03, 0.28), (1.03, 0.34), (0.99, 0.39), (0.91, 0.405),
        (0.86, 0.385), (0.835, 0.34), (0.835, 0.22), (0.84, 0.0)
    ], brass, segs=128, z_off=z_lift)

    # Subtle inner recessed dark-brass shadow groove separating metal bezel from enamel cap
    lathe_profile('inner_groove', [
        (0.80, 0.31), (0.855, 0.31), (0.855, 0.365), (0.835, 0.375), (0.80, 0.355), (0.80, 0.31)
    ], brass_dk, segs=96, z_off=z_lift)

    # Gently concave/domed vintage celluloid enamel keycap face (slight rim swell + soft fingertip dish)
    cap_prof = [(0.0, 0.335)]
    steps = 18
    for i in range(1, steps + 1):
        t = i / steps
        r = 0.825 * t
        # Soft tactile shallow dish rising gently toward glass-rimmed outer collar
        z = 0.335 + 0.036 * (t ** 2.2) - 0.008 * (t ** 6)
        cap_prof.append((r, z))
    cap_prof.append((0.83, 0.30))
    cap_prof.append((0.0, 0.30))
    lathe_profile('enamel_cap', cap_prof, face, segs=128, z_off=z_lift)

    # Fine decorative knurling ticks around outer brass collar
    for i in range(48):
        a = 2 * math.pi * i / 48
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.014, depth=0.08,
                                            location=(1.022 * math.cos(a), 1.022 * math.sin(a), z_lift + 0.31))
        t_ob = bpy.context.object
        t_ob.data.materials.append(brass_dk)

    if soft_dark:
        camera_lights(2.42, (0.0, -0.02), key_energy=820, tilt_deg=9.0, top_glint_mult=0.0)
    else:
        camera_lights(2.42, (0.0, -0.02), key_energy=1050, tilt_deg=9.0)
    render(name, 256, 256)


def typewriter_key_ivory():
    build_typewriter_key('typewriter-key-ivory',
                         face_col=(0.94, 0.88, 0.76),
                         rim_col=(0.86, 0.66, 0.32),
                         dark_rim_col=(0.50, 0.35, 0.14),
                         face_rough=0.17, face_coat=0.90)


def typewriter_key_ebony():
    build_typewriter_key('typewriter-key-ebony',
                         face_col=(0.065, 0.052, 0.044),
                         rim_col=(0.84, 0.63, 0.29),
                         dark_rim_col=(0.45, 0.31, 0.12),
                         face_rough=0.16, face_coat=0.92)


def typewriter_key_active():
    build_typewriter_key('typewriter-key-active',
                         face_col=(0.022, 0.048, 0.135),
                         rim_col=(0.98, 0.80, 0.42),
                         dark_rim_col=(0.60, 0.43, 0.18),
                         face_rough=0.42, face_coat=0.15, coat_rough=0.42, depressed=True, soft_dark=True)


def typewriter_key_gold():
    build_typewriter_key('typewriter-key-gold',
                         face_col=(0.83, 0.63, 0.27),
                         rim_col=(0.95, 0.79, 0.44),
                         dark_rim_col=(0.55, 0.39, 0.15),
                         face_rough=0.22, face_coat=0.75, face_metal=0.88, depressed=True)


# ------------------------------------------------------------------ 5: 9-Slice Walnut & Brass Tray Frame
def tray_frame_brass():
    reset(samples=96)
    walnut = mat_walnut('tray_walnut', col_a=(0.11, 0.055, 0.026), col_b=(0.048, 0.022, 0.010), rough=0.30, coat=0.45)
    brass = mat_brushed_brass('tray_brass', (0.87, 0.66, 0.31), rough=0.23, bump_strength=0.05)
    brass_dk = mat_brushed_brass('tray_brass_dk', (0.48, 0.33, 0.14), rough=0.36, bump_strength=0.05)

    # Outer beveled oiled-walnut frame ring (transparent center so CSS 9-slice preserves inner fill!)
    hollow_rrect('walnut_outer', -2.0, -2.0, 2.0, 2.0, 0.22, 0.56, 0.26, 0.055, walnut, z=0.0, n=12)
    # Recessed inner brass inlay molding rail
    hollow_rrect('brass_inner_rail', -1.52, -1.52, 1.52, 1.52, 0.10, 0.09, 0.14, 0.018, brass, z=0.16, n=10)
    # Outer brushed-brass edge trim bead
    hollow_rrect('brass_outer_rail', -1.94, -1.94, 1.94, 1.94, 0.19, 0.065, 0.08, 0.015, brass, z=0.22, n=12)
    # Dark engraved channel between inner & outer brass strips
    hollow_rrect('channel_groove', -1.67, -1.67, 1.67, 1.67, 0.13, 0.04, 0.03, 0.006, brass_dk, z=0.245, n=10)

    # Stepped Art Deco brass corner gusset plates + domed brass corner rivets (4 corners)
    for sx in (-1, 1):
        for sy in (-1, 1):
            # L-shaped stepped corner bracket
            l_pts = [
                (sx * 1.98, sy * 1.98), (sx * 1.24, sy * 1.98), (sx * 1.24, sy * 1.80),
                (sx * 1.72, sy * 1.80), (sx * 1.80, sy * 1.72), (sx * 1.80, sy * 1.24),
                (sx * 1.98, sy * 1.24),
            ]
            if sx * sy < 0:
                l_pts.reverse()
            poly_obj(f'gusset_{sx}_{sy}', l_pts, 0.075, 0.014, brass, z=0.24)
            # Corner rivets
            for rx, ry in [(1.87, 1.87), (1.36, 1.89), (1.89, 1.36)]:
                bpy.ops.mesh.primitive_uv_sphere_add(radius=0.048, location=(sx * rx, sy * ry, 0.315))
                rv = bpy.context.object
                rv.scale.z = 0.55
                rv.data.materials.append(brass)
                bpy.ops.object.shade_smooth()

    camera_lights(4.24, (0, 0), key_energy=1000)
    render('tray-frame-brass', 512, 512)


# ------------------------------------------------------------------ 6: Antique Brass Broadsheet Clasp
def broadsheet_clasp():
    reset(samples=96)
    brass = mat_brushed_brass('clasp_brass', (0.91, 0.70, 0.31), rough=0.19, bump_strength=0.04)
    brass_hi = mat_brushed_brass('clasp_brass_hi', (0.96, 0.80, 0.44), rough=0.15, bump_strength=0.02)
    brass_dk = mat_brushed_brass('clasp_brass_dk', (0.44, 0.29, 0.11), rough=0.34, bump_strength=0.05)
    enamel = mat_enamel('clasp_oxblood', (0.34, 0.052, 0.045), rough=0.18, coat=0.86)
    add_shadow_catcher(size=10.0, z=0.0)

    # Main brushed-brass spring plate
    plate = rrect_pts(-1.55, -0.58, 1.55, 0.42, 0.12, n=10)
    poly_obj('clasp_base', plate, 0.14, 0.025, brass, z=0.03)
    # Recessed decorative pinstripe band
    band = rrect_pts(-1.35, -0.36, 1.35, 0.20, 0.06, n=8)
    poly_obj('clasp_inlay', band, 0.04, 0.008, brass_dk, z=0.15)
    # Center oxblood-enamel cartouche medallion + miniature brass press crest diamond
    med = rrect_pts(-0.78, -0.26, 0.78, 0.12, 0.09, n=8)
    poly_obj('clasp_medallion', med, 0.05, 0.010, enamel, z=0.175)
    crest = [(0.0, -0.17), (0.28, -0.07), (0.0, 0.03), (-0.28, -0.07)]
    poly_obj('clasp_crest', crest, 0.026, 0.005, brass_hi, z=0.222)
    # Top hinge barrel cylinder
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.16, depth=2.65,
                                        location=(0, 0.48, 0.19), rotation=(0, math.pi / 2, 0))
    bar = bpy.context.object
    bar.data.materials.append(brass)
    bpy.ops.object.shade_smooth()
    # Twin brass rivets + spring wire loop
    for sx in (-1.12, 1.12):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.078, location=(sx, -0.08, 0.185))
        rv = bpy.context.object
        rv.scale.z = 0.55
        rv.data.materials.append(brass_hi)
        bpy.ops.object.shade_smooth()
    # Spring finger-tab bow at top
    bow = hollow_rrect('spring_bow', -0.70, 0.46, 0.70, 0.96, 0.16, 0.10, 0.08, 0.02, brass, z=0.14, n=10)

    camera_lights(3.85, (0, 0.12), key_energy=1050, tilt_deg=8.0, crisp_shadow=True)
    render('broadsheet-clasp', 360, 220)


# ------------------------------------------------------------------ 7: Hexagonal Yellow #2 Cedar Pencil
def prop_cedar_pencil():
    reset(samples=112)
    lacquer = mat_enamel('yellow_lacquer', (0.83, 0.54, 0.06), rough=0.22, coat=0.78, coat_rough=0.09)
    cedar = mat_cedar_wood('raw_cedar')
    graphite = mat_enamel('graphite_tip', (0.045, 0.055, 0.075), rough=0.28, coat=0.45, metallic=0.65)
    brass = mat_brushed_brass('ferrule_brass', (0.88, 0.68, 0.32), rough=0.20, bump_strength=0.04)
    green_band = mat_enamel('ferrule_green', (0.04, 0.22, 0.12), rough=0.22, coat=0.82)
    eraser = mat_rubber('pink_eraser', (0.82, 0.44, 0.42), rough=0.80)
    gold_stamp = mat_brushed_brass('gold_stamp', (0.94, 0.78, 0.36), rough=0.18, bump_strength=0.02)

    add_shadow_catcher(size=24.0, z=0.0)
    R = 0.20
    zc = R + 0.01

    # Pencil lies along X axis: tip at x = -5.00, eraser end at x = +4.94 (~25:1 real #2 slenderness)
    # 1) Hexagonal lacquered yellow cedar shaft: x in [-3.73, +3.75], strictly horizontal along X!
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=R, depth=7.48,
                                        location=(0.01, 0.0, zc), rotation=(0, math.pi / 2, 0))
    shaft = bpy.context.object
    shaft.name = 'pencil_shaft'
    # Rotate around world X (roll the hex facets) AFTER laying horizontal along X!
    shaft.rotation_mode = 'YXZ'
    shaft.rotation_euler = (0.0, math.pi / 2, 0.0)
    # Roll 15 deg around X in mesh space so a crisp angled bevel catches key-light
    me = shaft.data
    for v in me.vertices:
        a = math.radians(15)
        x0, y0 = v.co.x, v.co.y
        v.co.x = x0 * math.cos(a) - y0 * math.sin(a)
        v.co.y = x0 * math.sin(a) + y0 * math.cos(a)
    me.update()
    smooth_bevel(shaft, 0.014, lacquer, segs=3)

    # Subtle stamped gold decorative trim lines along upper face of pencil
    for y_off in (-0.036, 0.036):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.55, y_off, zc + R * 0.87))
        st = bpy.context.object
        st.scale = (3.20, 0.008, 0.005)
        st.data.materials.append(gold_stamp)

    # 2) Sharpened raw cedar wood cone: x in [-4.58, -3.72]
    bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=R * 0.96, radius2=0.060, depth=0.88,
                                    location=(-4.15, 0.0, zc), rotation=(0, -math.pi / 2, 0))
    cone = bpy.context.object
    cone.name = 'cedar_cone'
    cone.data.materials.append(cedar)
    bpy.ops.object.shade_smooth()

    # 3) Sharp metallic-sheen #2 graphite core cone: x in [-5.00, -4.58]
    bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=0.062, radius2=0.012, depth=0.42,
                                    location=(-4.79, 0.0, zc), rotation=(0, -math.pi / 2, 0))
    tip = bpy.context.object
    tip.name = 'graphite_core'
    tip.data.materials.append(graphite)
    bpy.ops.object.shade_smooth()

    # 4) Crimped antique-brass ferrule: x in [+3.74, +4.46]
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=R * 0.99, depth=0.72,
                                        location=(4.10, 0.0, zc), rotation=(0, math.pi / 2, 0))
    fer = bpy.context.object
    fer.name = 'brass_ferrule'
    fer.data.materials.append(brass)
    bpy.ops.object.shade_smooth()

    # Twin raised brass crimp ridges + classic heritage-green ferrule band (Hot Springs mineral green!)
    for xr in (3.82, 3.90, 4.30, 4.38):
        bpy.ops.mesh.primitive_torus_add(major_radius=R * 0.99, minor_radius=0.014,
                                         location=(xr, 0.0, zc), rotation=(0, math.pi / 2, 0))
        rg = bpy.context.object
        rg.data.materials.append(brass)
        bpy.ops.object.shade_smooth()

    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=R * 1.006, depth=0.17,
                                        location=(4.10, 0.0, zc), rotation=(0, math.pi / 2, 0))
    gb = bpy.context.object
    gb.data.materials.append(green_band)
    bpy.ops.object.shade_smooth()

    # 5) Rounded matte coral-pink rubber eraser nub: x in [+4.45, +4.94]
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=R * 0.92, depth=0.36,
                                        location=(4.63, 0.0, zc), rotation=(0, math.pi / 2, 0))
    eb = bpy.context.object
    eb.data.materials.append(eraser)
    bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=R * 0.92,
                                         location=(4.81, 0.0, zc))
    ec = bpy.context.object
    ec.scale.x = 0.62
    ec.data.materials.append(eraser)
    bpy.ops.object.shade_smooth()

    camera_lights(10.6, (0.0, -0.02), key_energy=1150, tilt_deg=6.0, crisp_shadow=True)
    render('prop-cedar-pencil', 1024, 112)


# ------------------------------------------------------------------ 8: Two-Tone Vulcanized Bevel Eraser
def prop_bevel_eraser():
    reset(samples=96)
    pink = mat_rubber('eraser_pink', (0.78, 0.39, 0.36), rough=0.80)
    slate = mat_rubber('eraser_slate', (0.28, 0.36, 0.46), rough=0.82)
    band = mat_enamel('paper_sleeve', (0.88, 0.82, 0.68), rough=0.72, coat=0.04)
    ink_trim = mat_enamel('sleeve_ink', (0.14, 0.11, 0.08), rough=0.55, coat=0.08)
    brass_pin = mat_brushed_brass('sleeve_brass', (0.86, 0.65, 0.28), rough=0.22, bump_strength=0.03)
    add_shadow_catcher(size=10.0, z=0.0)

    # Classic parallelogram beveled eraser block split into pink (left) and slate-blue (right)
    pts_pink = [(-1.35, -0.52), (0.10, -0.52), (0.10, 0.52), (-1.05, 0.52)]
    pts_slate = [(0.10, -0.52), (1.05, -0.52), (1.35, 0.52), (0.10, 0.52)]
    poly_obj('er_pink', pts_pink, 0.36, 0.055, pink, z=0.02)
    poly_obj('er_slate', pts_slate, 0.36, 0.055, slate, z=0.02)
    # Vintage embossed cream paper cuff with letterpress double rule & diamond press emblem
    pts_band = [(-0.26, -0.545), (0.38, -0.545), (0.38, 0.545), (-0.26, 0.545)]
    poly_obj('er_band', pts_band, 0.39, 0.018, band, z=0.01)
    for bx in (-0.19, 0.31):
        pts_rule = [(bx - 0.016, -0.52), (bx + 0.016, -0.52), (bx + 0.016, 0.52), (bx - 0.016, 0.52)]
        poly_obj(f'er_rule_{bx}', pts_rule, 0.012, 0.002, ink_trim, z=0.396)
    pts_dia = [(0.06, -0.14), (0.16, 0.0), (0.06, 0.14), (-0.04, 0.0)]
    poly_obj('er_diamond', pts_dia, 0.016, 0.003, brass_pin, z=0.396)

    # Rotate gently for natural tabletop angle
    for ob in bpy.context.scene.objects:
        if ob.name.startswith('er_'):
            ob.rotation_euler.z = math.radians(-11)

    camera_lights(3.40, (0.0, 0.0), key_energy=950, tilt_deg=10.0, crisp_shadow=True)
    render('prop-bevel-eraser', 320, 200)


# ------------------------------------------------------------------ 9: Antique Brass Editor's Magnifying Loupe
def prop_brass_loupe():
    reset(samples=96)
    brass = mat_brushed_brass('loupe_brass', (0.87, 0.66, 0.31), rough=0.20, bump_strength=0.04)
    brass_dk = mat_brushed_brass('loupe_dk', (0.48, 0.33, 0.14), rough=0.35, bump_strength=0.04)
    ebony = mat_walnut('loupe_ebony', col_a=(0.055, 0.040, 0.032), col_b=(0.020, 0.015, 0.012), rough=0.22, coat=0.65)
    lens = mat_glass_lens('loupe_lens')
    add_shadow_catcher(size=10.0, z=0.0)

    # Turned brass bezel ring
    lathe_profile('loupe_bezel', [
        (0.76, 0.02), (0.94, 0.02), (0.98, 0.08), (0.98, 0.24),
        (0.93, 0.30), (0.81, 0.30), (0.76, 0.24), (0.76, 0.02)
    ], brass, segs=96, z_off=0.0)
    # Fine knurled grip ring around outside
    for i in range(44):
        a = 2 * math.pi * i / 44
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.018, depth=0.14,
                                            location=(0.98 * math.cos(a), 0.98 * math.sin(a), 0.16))
        bpy.context.object.data.materials.append(brass_dk)
    # Single thin upper dome meniscus for clean specular glint without double-surface white haze
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=0.77, location=(0, 0, 0.17))
    gl = bpy.context.object
    gl.scale.z = 0.09
    gl.data.materials.append(lens)
    gl.visible_shadow = False
    bpy.ops.object.shade_smooth()

    # Brass neck collar + turned ebony short editor's handle extending down-right (-40 deg)
    ang = math.radians(-42)
    cx, cy = math.cos(ang), math.sin(ang)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.12, depth=0.32,
                                        location=(1.08 * cx, 1.08 * cy, 0.16),
                                        rotation=(0, math.pi / 2, ang))
    nk = bpy.context.object
    nk.data.materials.append(brass)
    bpy.ops.object.shade_smooth()

    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=0.15, depth=0.98,
                                        location=(1.68 * cx, 1.68 * cy, 0.17),
                                        rotation=(0, math.pi / 2, ang))
    hd = bpy.context.object
    hd.data.materials.append(ebony)
    bpy.ops.object.shade_smooth()

    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.155, location=(2.18 * cx, 2.18 * cy, 0.17))
    cap = bpy.context.object
    cap.data.materials.append(brass)
    bpy.ops.object.shade_smooth()

    camera_lights(3.65, (0.42, -0.38), key_energy=1050, tilt_deg=8.0, crisp_shadow=True)
    render('prop-brass-loupe', 320, 320)


# ------------------------------------------------------------------ 10: Embossed Master Archivist Wax & Brass Seal
def seal_wax_brass():
    reset(samples=96)
    wax = mat_enamel('crimson_wax', (0.52, 0.085, 0.065), rough=0.30, coat=0.55, coat_rough=0.18)
    brass = mat_brushed_brass('seal_brass', (0.88, 0.67, 0.30), rough=0.22, bump_strength=0.05)
    add_shadow_catcher(size=8.0, z=0.0)

    # Scalloped brass star backing rosette
    pts = []
    n_teeth = 24
    for i in range(n_teeth * 2):
        a = math.pi * i / n_teeth
        r = 1.06 if i % 2 == 0 else 0.94
        pts.append((r * math.cos(a), r * math.sin(a)))
    poly_obj('rosette', pts, 0.09, 0.015, brass, z=0.02)

    # Organic poured crimson wax ring + recessed inner disc
    lathe_profile('wax_body', [
        (0.0, 0.10), (0.86, 0.10), (0.90, 0.16), (0.86, 0.26),
        (0.74, 0.28), (0.68, 0.21), (0.64, 0.18), (0.0, 0.18)
    ], wax, segs=96, z_off=0.0)

    # Raised inner brass filigree ring + 8-point Hot Springs compass star emblem
    lathe_profile('inner_ring', [
        (0.56, 0.18), (0.61, 0.18), (0.61, 0.23), (0.56, 0.23)
    ], brass, segs=64, z_off=0.0)
    s_pts = []
    for i in range(16):
        a = math.pi * i / 8
        r = 0.44 if i % 2 == 0 else 0.18
        s_pts.append((r * math.cos(a), r * math.sin(a)))
    poly_obj('star_emblem', s_pts, 0.06, 0.012, brass, z=0.18)

    camera_lights(2.50, (0, 0), key_energy=1050, tilt_deg=7.0)
    render('seal-wax-brass', 256, 256)


# ------------------------------------------------------------------ 11-13: 3D Rectangular Royal Typewriter Action/Tab Keys
def build_action_key(name, face_col, rim_col, dark_rim_col, face_rough=0.19, face_coat=0.84, face_metal=0.0,
                     coat_rough=0.24, soft_dark=False):
    reset(samples=96)
    brass = mat_brushed_brass('act_brass', rim_col, rough=0.22, bump_strength=0.05)
    brass_dk = mat_brushed_brass('act_brass_dk', dark_rim_col, rough=0.35, bump_strength=0.04)
    face = mat_enamel('act_face', face_col, rough=face_rough, coat=face_coat, coat_rough=coat_rough, metallic=face_metal)
    plunger = mat_brushed_brass('act_stem', (0.14, 0.11, 0.08), rough=0.45, bump_strength=0.02)

    add_shadow_catcher(size=10.0, z=0.0)
    # Recessed dark metal socket underneath
    sock = rrect_pts(-1.58, -0.94, 1.58, 0.94, 0.24, n=10)
    poly_obj('act_socket', sock, 0.12, 0.02, plunger, z=0.0)
    # Stepped brushed-brass outer bezel frame
    rim = hollow_rrect('act_bezel', -1.52, -0.88, 1.52, 0.88, 0.22, 0.14, 0.34, 0.032, brass, z=0.14, n=10)
    # Inner dark-brass fillet groove
    groove = hollow_rrect('act_groove', -1.39, -0.75, 1.39, 0.75, 0.13, 0.045, 0.06, 0.008, brass_dk, z=0.43, n=10)
    # Enamel top keycap plate (slightly below brass lip for authentic vintage shift-key recess)
    plate = rrect_pts(-1.35, -0.71, 1.35, 0.71, 0.11, n=10)
    poly_obj('act_plate', plate, 0.30, 0.028, face, z=0.16)

    if soft_dark:
        # W6-S4-03: Soft satin studio dome with zero direct top-left mirror glare across the dark enamel interior
        # so text/icon contrast clears >=4.5:1 across all 4 Machado 2009 CVD profiles while preserving 3D brass depth.
        camera_lights(3.38, (0.0, -0.02), key_energy=760, tilt_deg=8.0, crisp_shadow=False, top_glint_mult=0.0)
    else:
        camera_lights(3.38, (0.0, -0.02), key_energy=1050, tilt_deg=8.0, crisp_shadow=True)
    render(name, 256, 160)


def action_key_ivory():
    build_action_key('action-key-ivory',
                     face_col=(0.86, 0.81, 0.70), rim_col=(0.86, 0.66, 0.31), dark_rim_col=(0.42, 0.29, 0.12))


def action_key_ebony():
    build_action_key('action-key-ebony',
                     face_col=(0.030, 0.023, 0.019), rim_col=(0.90, 0.70, 0.34), dark_rim_col=(0.42, 0.29, 0.12),
                     face_rough=0.48, face_coat=0.12, coat_rough=0.45, soft_dark=True)


def action_key_gold():
    build_action_key('action-key-gold',
                     face_col=(0.84, 0.63, 0.21), rim_col=(0.94, 0.78, 0.38), dark_rim_col=(0.48, 0.34, 0.11),
                     face_rough=0.22, face_coat=0.72, face_metal=0.48)


def action_key_navy():
    build_action_key('action-key-navy',
                     face_col=(0.014, 0.034, 0.112), rim_col=(0.96, 0.80, 0.42), dark_rim_col=(0.54, 0.38, 0.15),
                     face_rough=0.46, face_coat=0.12, coat_rough=0.45, face_metal=0.0, soft_dark=True)


BUILDERS = {
    'typewriter-key-ivory': typewriter_key_ivory,
    'typewriter-key-ebony': typewriter_key_ebony,
    'typewriter-key-active': typewriter_key_active,
    'typewriter-key-gold': typewriter_key_gold,
    'action-key-ivory': action_key_ivory,
    'action-key-ebony': action_key_ebony,
    'action-key-gold': action_key_gold,
    'action-key-navy': action_key_navy,
    'tray-frame-brass': tray_frame_brass,
    'broadsheet-clasp': broadsheet_clasp,
    'prop-cedar-pencil': prop_cedar_pencil,
    'prop-bevel-eraser': prop_bevel_eraser,
    'prop-brass-loupe': prop_brass_loupe,
    'seal-wax-brass': seal_wax_brass,
}

if __name__ == '__main__':
    targets = [k for k in BUILDERS if not ONLY or k in ONLY]
    for name in targets:
        print('RENDERING', name)
        BUILDERS[name]()
    print('DONE ALL', len(targets), 'BLENDER CYCLES ASSETS')
