#!/usr/bin/env python3
"""Make the Blender fixtures (plan phase 5 §1a, cloud/runner/images/blender/PROBE.md) with the image's own Blender.

    python3 tools/make_blender_fixtures.py [--image noema-run-blender:dev] [--runtime runsc]

On the host it runs this same file inside the image (no network, read-only root, user 65532, under gVisor by default):

    blender -b --factory-startup --python tools/make_blender_fixtures.py -- <out> [--render]

which writes starter-mug.blend (a plain cylinder "Mug" in the factory scene, render 640x360) and done-mug.blend (the
mug with a Solidify and a Subdivision Surface of level 2, the red material "Glaze", a "Handle" parented to it, Cycles at
16 samples and a PNG output to //renders/mug.png), expands.blend (an empty scene whose one mesh "Z" has 150 million
vertices: about 190 KB compressed, 1.8 GB open, past the probe's address space; review 2 Q4) and, with --render, renders/mug.png from done-mug.blend. Then it runs
the image's probe (/opt/noema/probe/blender) on each in a home of its own, mounted read-only (the probe writes nothing
there), and records the JSON of its line: tests/fixtures/blender/probe-starter.json and probe-done.json (the done home
holds renders/mug.png too, which is not kept as a fixture). The nonce of the recordings is NONCE below.
"""
import math
import os
import sys

NONCE = "fixture-nonce-0001"
EXPANDS_VERTICES = 150_000_000


# ---- inside Blender -------------------------------------------------------------------------------------------------
def make(out, render):
    import bpy

    def mug_scene():
        bpy.ops.wm.read_factory_settings(use_empty=False)
        for ob in list(bpy.data.objects):
            if ob.type == "MESH":
                bpy.data.objects.remove(ob, do_unlink=True)
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.4, depth=1.0, location=(0, 0, 0.5))
        mug = bpy.context.active_object
        mug.name = mug.data.name = "Mug"
        sc = bpy.context.scene
        sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 640, 360, 100
        return mug

    def save(name):
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, name), compress=True, check_existing=False)

    mug_scene()
    save("starter-mug.blend")

    mug = mug_scene()
    # an open top: the mug is a cup, not a tin
    me = mug.data
    top = max(me.polygons, key=lambda p: p.center.z)
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[top.index]], context="FACES_ONLY")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    sol = mug.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.05
    sub = mug.modifiers.new("Subdivision", "SUBSURF")
    sub.levels = 2
    sub.render_levels = 2
    glaze = bpy.data.materials.new("Glaze")
    # Blender 5: a new material has its node tree already (Material.use_nodes is deprecated)
    bsdf = next(nd for nd in glaze.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.8, 0.05, 0.05, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.3
    mug.data.materials.append(glaze)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.22, minor_radius=0.05, location=(0.45, 0, 0.5), rotation=(math.pi / 2, 0, 0))
    handle = bpy.context.active_object
    handle.name = handle.data.name = "Handle"
    handle.parent = mug
    handle.matrix_parent_inverse = mug.matrix_world.inverted()
    handle.data.materials.append(glaze)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 16
    sc.cycles.device = "CPU"
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.film_transparent = True
    sc.render.filepath = "//renders/mug.png"
    save("done-mug.blend")

    if render:
        sc.cycles.samples = 4
        sc.cycles.use_denoising = False
        sc.render.filepath = os.path.join(out, "renders", "mug.png")
        bpy.ops.render.render(write_still=True)

    # review 2 Q4: a small compressed file (about 190 KB) whose one mesh holds 150 million vertices (1.8 GB): opening it
    # passes the probe's 2 GB of address space, so the probe's Blender stops, and the probe reads the other files alone
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new("Z")
    me.vertices.add(EXPANDS_VERTICES)
    zero = bpy.data.objects.new("Zero", me)
    bpy.context.scene.collection.objects.link(zero)
    save("expands.blend")


# ---- on the host ----------------------------------------------------------------------------------------------------
def host(argv):
    import argparse
    import json
    import shutil
    import subprocess
    import tempfile
    import time

    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--image", default="noema-run-blender:dev")
    ap.add_argument("--runtime", default=os.environ.get("NOEMA_RUN_RUNTIME", "runsc"))
    a = ap.parse_args(argv)
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    dest = os.path.join(root, "tests", "fixtures", "blender")
    os.makedirs(dest, exist_ok=True)
    rt = ["--runtime", a.runtime] if a.runtime and a.runtime != "runc" else []
    seal = ["--network", "none", "--read-only", "--user", "65532:65532", "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges", "--cpus", "3", "--memory", "4g",
            "--tmpfs", "/tmp:rw,exec,nosuid,nodev,size=512m,mode=1777", "-e", "HOME=/tmp/h"]
    with tempfile.TemporaryDirectory(prefix="noema-blender-fixtures.") as work:
        out = os.path.join(work, "out")
        os.makedirs(out)
        os.chmod(out, 0o777)
        t0 = time.time()
        subprocess.run(["docker", "run", "--rm", *rt, *seal, "-v", os.path.dirname(os.path.abspath(__file__)) + ":/src:ro",
                        "-v", out + ":/out", "--entrypoint", "/opt/blender/blender", a.image,
                        "-b", "--factory-startup", "--offline-mode", "--python-exit-code", "3",
                        "--python", "/src/make_blender_fixtures.py", "--", "/out", "--render"],
                       check=True, stdout=subprocess.DEVNULL)
        print("made the fixtures and the render in %.1f s" % (time.time() - t0))
        for f in ("starter-mug.blend", "done-mug.blend", "expands.blend"):
            shutil.copyfile(os.path.join(out, f), os.path.join(dest, f))
            print("  tests/fixtures/blender/%s  %d bytes" % (f, os.path.getsize(os.path.join(dest, f))))
        for kind, files in (("starter", ["starter-mug.blend"]), ("done", ["done-mug.blend", "renders/mug.png"])):
            h = os.path.join(work, "home-" + kind)
            for f in files:
                os.makedirs(os.path.dirname(os.path.join(h, f)), exist_ok=True)
                shutil.copyfile(os.path.join(out, f), os.path.join(h, f))
            subprocess.run(["chmod", "-R", "a+rX", h], check=True)
            t0 = time.time()
            p = subprocess.run(["docker", "run", "--rm", *rt, *seal, "-e", "HOME=/home/learner", "-w", "/home/learner",
                                "-v", h + ":/home/learner:ro", "--entrypoint", "/opt/noema/probe/blender", a.image,
                                NONCE, files[0]], capture_output=True, text=True)
            ms = (time.time() - t0) * 1000
            lines = [l for l in p.stdout.splitlines() if l.startswith("NOEMA-PROBE %s " % NONCE)]
            if p.returncode != 0 or len(lines) != 1 or p.stdout.count("\n") != 1:
                sys.exit("the probe failed (exit %d): %s %s" % (p.returncode, p.stdout[-2000:], p.stderr[-2000:]))
            doc = lines[0][len("NOEMA-PROBE %s " % NONCE):]
            json.loads(doc)
            with open(os.path.join(dest, "probe-%s.json" % kind), "w", encoding="utf-8") as f:
                f.write(doc + "\n")
            print("  tests/fixtures/blender/probe-%s.json  %d bytes, probe %.0f ms (with the container's start)" % (kind, len(doc), ms))


if __name__ == "__main__":
    try:
        import bpy  # noqa: F401
    except ImportError:
        host(sys.argv[1:])
    else:
        args = sys.argv[sys.argv.index("--") + 1:]
        make(args[0], "--render" in args[1:])
