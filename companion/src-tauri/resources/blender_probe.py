# The Blender probe (plan phase 5 §2c; the output's shape: cloud/runner/images/blender/PROBE.md). Run by
# /opt/noema/probe/blender inside Blender:
#
#   blender -b --factory-startup --disable-autoexec --offline-mode --python-exit-code 3 \
#     --python /opt/noema/probe/blender_probe.py -- <nonce> <file.blend>...
#
# It opens each SAVED file without its UI (load_ui=False, scripts off), never saves, reads the scenes, objects, materials
# and collections, lists the images under renders/, and writes ONE line to fd 3: `NOEMA-PROBE <nonce> <json>`. The paths
# are home-relative (the home is NOEMA_PROBE_HOME, else the working folder). Everything is bounded here as well as in the
# parser (src/contracts/probe-blender.ts): counts, string lengths, numbers rounded to 4 decimals.
import json
import math
import os
import struct
import sys
from datetime import datetime, timezone

import bpy

MAX_FILES = 8
MAX_OBJECTS = 200
MAX_MATERIALS = 200
MAX_COLLECTIONS = 200
MAX_SCENES = 20
MAX_LIST = 200  # names in one list (a collection's objects, an object's materials, a material's nodes)
MAX_RENDERS = 50
MAX_STR = 256
MAX_BLEND_BYTES = 128 * 1024 * 1024  # larger files are not opened (too-big): the probe shares the learner's 4 GB
IMAGE_EXT = (".png", ".jpg", ".jpeg", ".exr", ".bmp", ".webp", ".tif", ".tiff", ".tga", ".hdr")


def s(v):
    """A string, capped; None stays None."""
    if v is None:
        return None
    v = str(v)
    return v if len(v) <= MAX_STR else v[:MAX_STR]


def n(v):
    """A number rounded to 4 decimals (a finite float), or an int as it is."""
    if isinstance(v, bool):
        return v
    if isinstance(v, int):
        return v
    v = float(v)
    if not math.isfinite(v):
        return None
    r = round(v, 4)
    return 0.0 if r == 0 else r


def vec(v):
    return [n(x) for x in v]


def name_of(idblock):
    return s(idblock.name) if idblock is not None else None


def home():
    return os.path.realpath(os.environ.get("NOEMA_PROBE_HOME") or os.getcwd())


def slashed(rel):
    """A path with "/" between its parts, whatever the system's separator (on POSIX: the path itself)."""
    for sep in (os.sep, os.altsep):
        if sep and sep != "/":
            rel = rel.replace(sep, "/")
    return rel


def resolve(h, rel):
    """The absolute path of a home-relative path, or None when it leaves the home. On Windows (the Companion runs this
    file on the learner's computer) "\\" separates parts too, a drive ("C:") is absolute, and case does not matter."""
    if not rel or "\x00" in rel:
        return None
    norm = slashed(rel)
    if norm.startswith("/") or os.path.isabs(rel) or os.path.splitdrive(rel)[0] or ".." in norm.split("/"):
        return None
    p = os.path.realpath(os.path.join(h, rel))
    hc, pc = os.path.normcase(h), os.path.normcase(p)
    return p if pc == hc or pc.startswith(hc + os.sep) else None


def iso(ts):
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ---- a scene --------------------------------------------------------------------------------------------------------
def render_of(scene):
    r = scene.render
    engine = r.engine
    samples = None
    if engine == "CYCLES" and hasattr(scene, "cycles"):
        samples = scene.cycles.samples
    elif engine.startswith("BLENDER_EEVEE"):
        samples = scene.eevee.taa_render_samples
    img = r.image_settings
    return {
        "engine": s(engine),
        "resolutionX": r.resolution_x,
        "resolutionY": r.resolution_y,
        "percentage": r.resolution_percentage,
        "samples": samples,
        "fileFormat": s(img.file_format),
        "filepath": s(r.filepath),
        "colorMode": s(img.color_mode),
        "filmTransparent": bool(r.film_transparent),
    }


def scene_of(scene):
    u = scene.unit_settings
    return {
        "name": s(scene.name),
        "frameStart": scene.frame_start,
        "frameEnd": scene.frame_end,
        "frameCurrent": scene.frame_current,
        "fps": n(scene.render.fps / (scene.render.fps_base or 1.0)),
        "camera": name_of(scene.camera),
        "world": name_of(scene.world),
        "unit": {"system": s(u.system), "scaleLength": n(u.scale_length), "length": s(u.length_unit)},
        "render": render_of(scene),
    }


# ---- an object ------------------------------------------------------------------------------------------------------
def modifier_of(m):
    out = {"name": s(m.name), "type": s(m.type), "show": bool(m.show_viewport)}
    t = m.type
    if t == "SUBSURF":
        out["levels"] = m.levels
        out["renderLevels"] = m.render_levels
    elif t == "BEVEL":
        out["width"] = n(m.width)
        out["segments"] = m.segments
        out["angle"] = n(math.degrees(m.angle_limit))
    elif t == "ARRAY":
        out["count"] = m.count
        out["relativeOffset"] = vec(m.relative_offset_displace)
    elif t == "SOLIDIFY":
        out["thickness"] = n(m.thickness)
        out["offset"] = n(m.offset)
    elif t == "MIRROR":
        out["axes"] = [bool(a) for a in m.use_axis]
        out["bisect"] = [bool(a) for a in m.use_bisect_axis]
    elif t == "BOOLEAN":
        out["operation"] = s(m.operation)
        out["object"] = name_of(m.object)
        out["solver"] = s(m.solver)
    elif t == "DECIMATE":
        out["ratio"] = n(m.ratio)
    return out


def mesh_of(me):
    faces = len(me.polygons)
    smooth = faces > 0 and all(p.use_smooth for p in me.polygons)
    return {
        "vertices": len(me.vertices),
        "edges": len(me.edges),
        "faces": faces,
        "uvLayers": len(me.uv_layers),
        "shadeSmooth": bool(smooth),
    }


def object_of(ob, view_layer):
    try:
        hidden = bool(ob.hide_get(view_layer=view_layer)) if view_layer is not None else bool(ob.hide_viewport)
    except (RuntimeError, TypeError):
        hidden = bool(ob.hide_viewport)
    hidden = hidden or bool(ob.hide_viewport)
    cols = sorted(c.name for c in ob.users_collection)
    out = {
        "name": s(ob.name),
        "type": s(ob.type),
        "parent": name_of(ob.parent),
        "collection": s(cols[0]) if cols else None,
        "location": vec(ob.location),
        "rotationDeg": vec(math.degrees(a) for a in ob.matrix_basis.to_euler("XYZ")),
        "scale": vec(ob.scale),
        "dimensions": vec(ob.dimensions),
        "hidden": hidden,
        "materials": [name_of(sl.material) for sl in ob.material_slots][:MAX_LIST],
        "modifiers": [modifier_of(m) for m in ob.modifiers][:MAX_LIST],
    }
    if ob.type == "MESH" and ob.data is not None:
        out["mesh"] = mesh_of(ob.data)
    elif ob.type == "LIGHT" and ob.data is not None:
        out["light"] = {"type": s(ob.data.type), "energy": n(ob.data.energy), "color": vec(ob.data.color)}
    elif ob.type == "CAMERA" and ob.data is not None:
        out["camera"] = {"lens": n(ob.data.lens), "type": s(ob.data.type)}
    return out


# ---- a material -----------------------------------------------------------------------------------------------------
def principled_of(tree):
    nodes = [nd for nd in tree.nodes if nd.type == "BSDF_PRINCIPLED"]
    if not nodes:
        return None
    # the one that reaches the active material output, else the first by name
    out = next((nd for nd in tree.nodes if nd.type == "OUTPUT_MATERIAL" and nd.is_active_output), None)
    chosen = None
    if out is not None:
        sock = out.inputs.get("Surface")
        if sock is not None and sock.is_linked and sock.links[0].from_node.type == "BSDF_PRINCIPLED":
            chosen = sock.links[0].from_node
    if chosen is None:
        chosen = sorted(nodes, key=lambda nd: nd.name)[0]

    def val(name):
        sock = chosen.inputs.get(name)
        if sock is None or sock.is_linked:
            return None
        v = sock.default_value
        return vec(v) if hasattr(v, "__len__") else n(v)

    return {
        "baseColor": val("Base Color"),
        "metallic": val("Metallic"),
        "roughness": val("Roughness"),
        "emissionStrength": val("Emission Strength"),
        "alpha": val("Alpha"),
    }


def material_of(mat):
    tree = mat.node_tree
    # Blender 5 always uses a material's nodes (Material.use_nodes is deprecated and reads True); before 5, the switch
    use_nodes = tree is not None and (bpy.app.version >= (5, 0, 0) or bool(mat.use_nodes))
    out = {"name": s(mat.name), "users": mat.users, "useNodes": use_nodes, "principled": None, "nodes": [], "images": []}
    if use_nodes:
        out["principled"] = principled_of(tree)
        out["nodes"] = sorted(s(nd.type) for nd in tree.nodes)[:MAX_LIST]
        out["images"] = sorted({s(nd.image.name) for nd in tree.nodes if nd.type == "TEX_IMAGE" and nd.image})[:MAX_LIST]
    return out


def collection_of(col):
    return {"name": s(col.name), "objects": len(col.objects), "hidden": bool(col.hide_viewport)}


# ---- a file ---------------------------------------------------------------------------------------------------------
def skipped():
    """The targets the wrapper found to stop Blender when opened alone (review 2 Q4), by their index: NOEMA_PROBE_SKIP is
    `<index>=<error>,...` with the errors too-big (Blender ran out of its memory), unreadable (it failed otherwise) and
    noTime (no time was left to try it alone)."""
    out = {}
    for part in (os.environ.get("NOEMA_PROBE_SKIP") or "").split(","):
        i, _, why = part.partition("=")
        if i.isdigit() and why in ("too-big", "unreadable", "noTime"):
            out[int(i)] = why
    return out


def file_of(h, rel, skip=None):
    out = {"path": s(rel), "savedAt": None, "size": None, "version": None, "ok": False, "error": None}
    p = resolve(h, rel)
    if p is None:
        out["error"] = "outside-home"
        return out
    try:
        st = os.stat(p)
    except OSError:
        out["error"] = "missing"
        return out
    if not os.path.isfile(p):
        out["error"] = "not-a-file"
        return out
    out["savedAt"] = iso(st.st_mtime)
    out["size"] = st.st_size
    if st.st_size > MAX_BLEND_BYTES:
        out["error"] = "too-big"
        return out
    if skip:
        out["error"] = skip
        return out
    try:
        res = bpy.ops.wm.open_mainfile(filepath=p, load_ui=False, use_scripts=False)
    except (RuntimeError, TypeError):
        out["error"] = "unreadable"
        return out
    if "FINISHED" not in res:
        out["error"] = "unreadable"
        return out
    d = bpy.data
    out["version"] = "%d.%d" % (d.version[0], d.version[1])
    out["ok"] = True
    scenes = sorted(d.scenes, key=lambda sc: sc.name)[:MAX_SCENES]
    out["scenes"] = [scene_of(sc) for sc in scenes]
    vl = bpy.context.view_layer
    objs = sorted(d.objects, key=lambda o: o.name)
    out["objects"] = [object_of(o, vl) for o in objs[:MAX_OBJECTS]]
    mats = sorted(d.materials, key=lambda m: m.name)
    out["materials"] = [material_of(m) for m in mats[:MAX_MATERIALS]]
    cols = sorted(d.collections, key=lambda c: c.name)
    out["collections"] = [collection_of(c) for c in cols[:MAX_COLLECTIONS]]
    return out


# ---- the images under renders/ --------------------------------------------------------------------------------------
def image_header(path):
    """(format, width, height) from the file's own header, without decoding it; (None, None, None) when unknown."""
    try:
        with open(path, "rb") as f:
            b = f.read(65536)
    except OSError:
        return None, None, None
    try:
        if b[:8] == b"\x89PNG\r\n\x1a\n" and b[12:16] == b"IHDR":
            w, hh = struct.unpack(">II", b[16:24])
            return "PNG", w, hh
        if b[:2] == b"\xff\xd8":
            i = 2
            while i + 9 < len(b):
                if b[i] != 0xFF:
                    i += 1
                    continue
                m = b[i + 1]
                if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                    hh, w = struct.unpack(">HH", b[i + 5 : i + 9])
                    return "JPEG", w, hh
                if m in (0xD8, 0x01) or 0xD0 <= m <= 0xD7:
                    i += 2
                    continue
                i += 2 + struct.unpack(">H", b[i + 2 : i + 4])[0]
            return "JPEG", None, None
        if b[:2] == b"BM" and len(b) >= 26:
            w, hh = struct.unpack("<ii", b[18:26])
            return "BMP", w, abs(hh)
        if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
            c = b[12:16]
            if c == b"VP8 ":
                w, hh = struct.unpack("<HH", b[26:30])
                return "WEBP", w & 0x3FFF, hh & 0x3FFF
            if c == b"VP8L":
                v = int.from_bytes(b[21:25], "little")
                return "WEBP", (v & 0x3FFF) + 1, ((v >> 14) & 0x3FFF) + 1
            if c == b"VP8X":
                return "WEBP", int.from_bytes(b[24:27], "little") + 1, int.from_bytes(b[27:30], "little") + 1
            return "WEBP", None, None
        if b[:4] == b"\x76\x2f\x31\x01":
            i = 8
            while i < len(b) and b[i] != 0:
                e = b.index(b"\x00", i)
                name = b[i:e]
                e2 = b.index(b"\x00", e + 1)
                size = struct.unpack("<i", b[e2 + 1 : e2 + 5])[0]
                v = b[e2 + 5 : e2 + 5 + size]
                if name == b"dataWindow" and size == 16:
                    x0, y0, x1, y1 = struct.unpack("<iiii", v)
                    return "OPEN_EXR", x1 - x0 + 1, y1 - y0 + 1
                i = e2 + 5 + size
            return "OPEN_EXR", None, None
        if b[:4] in (b"II*\x00", b"MM\x00*"):
            e = "<" if b[:2] == b"II" else ">"
            off = struct.unpack(e + "I", b[4:8])[0]
            cnt = struct.unpack(e + "H", b[off : off + 2])[0]
            w = hh = None
            for k in range(cnt):
                ent = b[off + 2 + 12 * k : off + 14 + 12 * k]
                tag, typ = struct.unpack(e + "HH", ent[:4])
                val = struct.unpack(e + "H", ent[8:10])[0] if typ == 3 else struct.unpack(e + "I", ent[8:12])[0]
                if tag == 256:
                    w = val
                elif tag == 257:
                    hh = val
            return "TIFF", w, hh
        if b[:2] == b"#?":
            for line in b.split(b"\n")[1:64]:
                parts = line.split()
                if len(parts) == 4 and parts[0] in (b"-Y", b"+Y") and parts[2] in (b"+X", b"-X"):
                    return "HDR", int(parts[3]), int(parts[1])
            return "HDR", None, None
        if path.lower().endswith(".tga") and len(b) >= 18:
            w, hh = struct.unpack("<HH", b[12:16])
            return "TARGA", w, hh
    except (struct.error, ValueError, IndexError):
        pass
    return None, None, None


def renders_of(h):
    root = os.path.join(h, "renders")
    out = []
    if not os.path.isdir(root) or os.path.islink(root):
        return out
    found = []
    for dirpath, dirnames, filenames in os.walk(root):
        depth = os.path.relpath(dirpath, root).count(os.sep)
        dirnames[:] = sorted(dn for dn in dirnames if not os.path.islink(os.path.join(dirpath, dn)))[:20] if depth < 3 else []
        for fn in filenames:
            if fn.lower().endswith(IMAGE_EXT):
                found.append(slashed(os.path.relpath(os.path.join(dirpath, fn), h)))
    for rel in sorted(found)[:MAX_RENDERS]:
        p = os.path.join(h, rel)
        if os.path.islink(p) or not os.path.isfile(p):
            continue
        fmt, w, hh = image_header(p)
        st = os.stat(p)
        out.append({"path": s(rel), "width": w, "height": hh, "format": fmt, "size": st.st_size, "savedAt": iso(st.st_mtime)})
    return out


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if len(argv) < 1:
        print("usage: -- <nonce> [<file.blend>...]", file=sys.stderr)
        sys.exit(2)
    nonce, targets = argv[0], argv[1 : 1 + MAX_FILES]
    h = home()
    skip = skipped()
    files = [file_of(h, t, skip.get(i)) for i, t in enumerate(targets)]
    # no target (a task that names none: review P3): the renders only, and no main file
    result = {"main": s(targets[0]) if targets else None, "files": files, "renders": renders_of(h)}
    line = "NOEMA-PROBE %s %s\n" % (nonce, json.dumps(result, separators=(",", ":"), ensure_ascii=False, allow_nan=False))
    try:
        out = os.fdopen(3, "w", encoding="utf-8")
    except OSError:
        out = sys.stdout
    out.write(line)
    out.flush()


main()
