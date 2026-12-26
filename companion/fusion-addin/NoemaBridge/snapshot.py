# NoemaBridge — the snapshot of the design open in Fusion (plan phase 6 §3c; the shape is src/contracts/probe-fusion.ts,
# FUSION_SHAPE and FUSION_LIM, read by parseFusionProbe).
#
# Pure functions over a duck-typed Fusion design: nothing here imports adsk, so the unit tests run it on the fakes in
# ../fakes with no Fusion. The enum values come in through `enums` (the real `adsk` package in Fusion, the fake one in tests).
#
# READ-ONLY: only properties and the physical-properties getters are read. Nothing is created, edited, executed or saved.
# Time-boxed: `deadline` is a value of `clock` (time.monotonic by default); every list stops when it passes, and the part is
# listed in `partial` as fusion.timeout. Units are normalised from Fusion's internal units (cm, cm², cm³, kg, radians) to
# mm, mm², mm³, g and degrees; numbers are rounded to 4 decimals; texts are cut to 256 characters; lists are sorted and
# capped as FUSION_SHAPE says (the timeline and a sketch's dimensions keep their order).
import json
import math
import time
from datetime import datetime, timezone

# FUSION_LIM (src/contracts/probe-fusion.ts), mirrored; tests/test_snapshot.py compares the two
LIMITS = {
    "bytes": 1024 * 1024,
    "parameters": 300,
    "components": 100,
    "bodies": 200,
    "sketches": 100,
    "dimensionValues": 50,
    "timeline": 500,
    "features": 300,
    "joints": 100,
    "ms": 8000,
}
# not in FUSION_LIM: the add-in's own budget for the physical properties (plan §3b, risk 6)
MASS_BODIES = 50  # bodies get a mass only when the design has at most this many
ROOT_MASS_BODIES = 200  # the root's total mass is skipped above this many bodies (fusion.mass: fusion.too_big)
MAX_STR = 256
MAX_PARTIAL = 16

# the parts of the snapshot, in the order they are read (the cheap ones first, so a timeout keeps the most)
PARTS = ("app", "document", "parameters", "timeline", "features", "sketches", "components", "joints", "mass")

BUSY = "fusion.busy"
TIMEOUT = "fusion.timeout"
TOO_BIG = "fusion.too_big"
NO_DESIGN = "fusion.no_design"

CM_TO_MM = 10.0
LENGTH_UNITS = {
    "mm": 1.0, "cm": 1.0, "m": 1.0, "km": 1.0, "um": 1.0, "µm": 1.0, "micron": 1.0,
    "in": 1.0, "inch": 1.0, '"': 1.0, "ft": 1.0, "foot": 1.0, "'": 1.0, "yd": 1.0, "mil": 1.0, "mi": 1.0, "nm": 1.0,
}
ANGLE_UNITS = {"deg": 1.0, "rad": 1.0, "°": 1.0}


class Timeout(Exception):
    """The time box ran out while a part was being read."""


# ---- small helpers -------------------------------------------------------------------------------------------------
def s(v):
    """A text, cut to 256 characters; None stays None."""
    if v is None:
        return None
    v = str(v)
    return v if len(v) <= MAX_STR else v[:MAX_STR]


def n(v):
    """A finite number rounded to 4 decimals (no -0.0), else None."""
    if v is None or isinstance(v, bool):
        return None
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(v):
        return None
    r = round(v, 4)
    return 0.0 if r == 0 else r


def i(v):
    if v is None or isinstance(v, bool):
        return None
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def b(v):
    return v if isinstance(v, bool) else None


def get(obj, name, default=None):
    """A property of a Fusion object, or `default` when it is missing or Fusion raises (a property that does not apply to
    this object raises RuntimeError in Fusion: a direct design's timeline, a surface body's volume)."""
    if obj is None:
        return default
    try:
        return getattr(obj, name)
    except Exception:
        return default


def call(obj, name, *args, default=None):
    f = get(obj, name)
    if f is None:
        return default
    try:
        return f(*args)
    except Exception:
        return default


def count(coll):
    return i(get(coll, "count"))


def items(coll, limit=None):
    """The items of a Fusion collection (count + item(i)), at most `limit` of them."""
    c = count(coll) or 0
    if limit is not None:
        c = min(c, limit)
    out = []
    for k in range(c):
        x = call(coll, "item", k)
        if x is not None:
            out.append(x)
    return out


def short_type(obj):
    """`adsk::fusion::ExtrudeFeature` → `ExtrudeFeature`."""
    t = get(obj, "objectType")
    if not isinstance(t, str):
        return None
    return s(t.rsplit("::", 1)[-1])


def name_of(obj):
    return s(get(obj, "name")) if obj is not None else None


def iso(epoch_seconds):
    try:
        return datetime.fromtimestamp(float(epoch_seconds), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def _scaled(v, factor):
    """A Fusion value times `factor` (unit conversion first, rounding after), or None."""
    if n(v) is None:
        return None
    return n(float(v) * factor)


def mm(cm):
    return _scaled(cm, CM_TO_MM)


def mm2(cm2):
    return _scaled(cm2, 100.0)


def mm3(cm3):
    return _scaled(cm3, 1000.0)


def grams(kg):
    return _scaled(kg, 1000.0)


def deg(rad):
    return _scaled(rad, 180.0 / math.pi)


def unit_kind(unit):
    """What a parameter's unit measures: 'length', 'area', 'volume', 'angle' or None (unitless or another quantity)."""
    if not isinstance(unit, str):
        return None
    u = unit.strip().replace(" ", "")
    if u in LENGTH_UNITS:
        return "length"
    if u in ANGLE_UNITS:
        return "angle"
    for sep in ("^2", "²"):
        if u.endswith(sep) and u[: -len(sep)] in LENGTH_UNITS:
            return "area"
    for sep in ("^3", "³"):
        if u.endswith(sep) and u[: -len(sep)] in LENGTH_UNITS:
            return "volume"
    parts = u.split("*")
    if len(parts) == 2 and all(p in LENGTH_UNITS for p in parts):
        return "area"
    if len(parts) == 3 and all(p in LENGTH_UNITS for p in parts):
        return "volume"
    return None


def normal_value(value, unit):
    """A parameter's value (Fusion keeps it in internal units: cm, radians) in mm, mm², mm³ or degrees."""
    k = unit_kind(unit)
    if k == "length":
        return mm(value)
    if k == "area":
        return mm2(value)
    if k == "volume":
        return mm3(value)
    if k == "angle":
        return deg(value)
    return n(value)


def param_value(p, kind):
    """A ModelParameter's (or a plain number's) value normalised as `kind` says ('length' or 'angle' or 'count')."""
    if p is None:
        return None
    v = get(p, "value") if not isinstance(p, (int, float)) else p
    if kind == "length":
        return mm(v)
    if kind == "angle":
        return deg(v)
    if kind == "count":
        return i(round(float(v))) if n(v) is not None else None
    return n(v)


def expression_of(p):
    return s(get(p, "expression")) if p is not None and not isinstance(p, (int, float)) else None


class Ctx:
    def __init__(self, enums, limits, clock, deadline):
        self.enums = enums
        self.limits = limits
        self.clock = clock
        self.deadline = deadline
        self.partial = []

    def tick(self):
        if self.deadline is not None and self.clock() > self.deadline:
            raise Timeout()

    def miss(self, key, code):
        if len(self.partial) < MAX_PARTIAL and not any(p["key"] == key for p in self.partial):
            self.partial.append({"key": key, "code": code})

    def enum(self, path):
        """An enum value by its dotted path under the adsk package (`fusion.DesignTypes.ParametricDesignType`), or a
        sentinel that equals nothing when this Fusion lacks it (a preview API removed, an older Fusion)."""
        o = self.enums
        for part in path.split("."):
            o = get(o, part)
            if o is None:
                return object()
        return o


# ---- the parts -----------------------------------------------------------------------------------------------------
def read_app(app, os_name):
    return {"version": s(get(app, "version")), "os": s(os_name)}


def read_document(ctx, design, document):
    dt = get(design, "designType")
    design_type = (
        "parametric" if dt == ctx.enum("fusion.DesignTypes.ParametricDesignType")
        else "direct" if dt == ctx.enum("fusion.DesignTypes.DirectDesignType")
        else None
    )
    di = get(design, "designIntent")  # January 2026, a preview API: may be missing
    intent = (
        "part" if di == ctx.enum("fusion.DesignIntentTypes.PartDesignIntentType")
        else "assembly" if di == ctx.enum("fusion.DesignIntentTypes.AssemblyDesignIntentType")
        else "hybrid" if di == ctx.enum("fusion.DesignIntentTypes.HybridDesignIntentType")
        else None
    )
    units = s(get(get(design, "fusionUnitsManager"), "defaultLengthUnits"))
    data_file = get(document, "dataFile") if get(document, "isSaved", False) else None
    out = {
        "name": name_of(document) or name_of(get(design, "rootComponent")),
        "designType": design_type,
        "intent": intent,
        "units": units,
        "modified": b(get(document, "isModified")),
        "version": i(get(data_file, "versionNumber")) if data_file is not None else None,
    }
    saved_at = iso(get(data_file, "dateModified")) if data_file is not None else None
    if saved_at:
        out["savedAt"] = saved_at
    return out


def read_parameters(ctx, design):
    lim = ctx.limits["parameters"]
    out = []
    all_params = get(design, "allParameters")
    total = count(all_params) or 0
    for p in items(all_params):
        ctx.tick()
        unit = s(get(p, "unit"))
        out.append({
            "name": name_of(p),
            "expression": expression_of(p),
            "value": normal_value(get(p, "value"), unit),
            "unit": unit,
            "user": short_type(p) == "UserParameter",
            "comment": s(get(p, "comment")),
            "favorite": b(get(p, "isFavorite")),
        })
    out.sort(key=lambda x: x["name"] or "")
    if total > lim:
        ctx.miss("fusion.parameters", TOO_BIG)
    return out[:lim]


def health_of(ctx, obj):
    h = get(obj, "healthState")
    if h is None:
        return None
    if h == ctx.enum("fusion.FeatureHealthStates.ErrorFeatureHealthState"):
        return "error"
    if h == ctx.enum("fusion.FeatureHealthStates.WarningFeatureHealthState"):
        return "warning"
    if h in (
        ctx.enum("fusion.FeatureHealthStates.HealthyFeatureHealthState"),
        ctx.enum("fusion.FeatureHealthStates.SuppressedFeatureHealthState"),
        ctx.enum("fusion.FeatureHealthStates.RolledBackFeatureHealthState"),
    ):
        return "ok"
    return None  # UnknownFeatureHealthState


def timeline_of(design, ctx):
    if get(design, "designType") != ctx.enum("fusion.DesignTypes.ParametricDesignType"):
        return None  # a direct design has no timeline (reading it raises in Fusion)
    return get(design, "timeline")


def read_timeline(ctx, design):
    tl = timeline_of(design, ctx)
    if tl is None:
        return [], None
    lim = ctx.limits["timeline"]
    total = count(tl) or 0
    out = []
    for k, t in enumerate(items(tl, lim)):
        ctx.tick()
        entity = get(t, "entity")
        out.append({
            "index": i(get(t, "index", k)),
            "name": name_of(t),
            "type": "TimelineGroup" if get(t, "isGroup") else short_type(entity),
            "suppressed": b(get(t, "isSuppressed")),
            "health": health_of(ctx, t),
            "rolledBack": b(get(t, "isRolledBack")),
        })
    if total > lim:
        ctx.miss("fusion.timeline", TOO_BIG)
    return out, i(get(tl, "markerPosition"))


def operation_of(ctx, f):
    op = get(f, "operation")
    for name, word in (
        ("JoinFeatureOperation", "join"),
        ("CutFeatureOperation", "cut"),
        ("IntersectFeatureOperation", "intersect"),
        ("NewBodyFeatureOperation", "newBody"),
        ("NewComponentFeatureOperation", "newComponent"),
    ):
        if op == ctx.enum("fusion.FeatureOperations." + name):
            return word
    return None


def extent_kind(ext):
    """`DistanceExtentDefinition` → `distance`, `ThroughAllExtentDefinition` → `throughAll`, `ToEntityExtentDefinition` →
    `toEntity`, `AngleExtentDefinition` → `angle` (Fusion's own names, shortened)."""
    t = short_type(ext)
    if not t:
        return None
    t = t.removesuffix("ExtentDefinition")
    return t[:1].lower() + t[1:] if t else None


def first_edge_set(f):
    sets = get(f, "edgeSets")
    return call(sets, "item", 0) if (count(sets) or 0) > 0 else None


def feature_settings(ctx, f, t):
    """The allow-listed main settings of a feature of type `t` (FUSION_SHAPE's feature)."""
    out = {}
    if t in ("ExtrudeFeature", "RevolveFeature", "CombineFeature"):
        out["operation"] = operation_of(ctx, f)
    if t == "ExtrudeFeature":
        ext = get(f, "extentOne")
        out["extent"] = extent_kind(ext)
        dist = get(ext, "distance")
        if dist is not None:
            out["distance"] = param_value(dist, "length")
            out["distanceExpression"] = expression_of(dist)
        out["taper"] = param_value(get(f, "taperAngleOne"), "angle")
    elif t == "RevolveFeature":
        ext = get(f, "extentDefinition")
        out["extent"] = extent_kind(ext)
        out["angle"] = param_value(get(ext, "angle"), "angle")
    elif t in ("FilletFeature", "ChamferFeature"):
        es = first_edge_set(f)
        size = get(es, "radius") if t == "FilletFeature" else get(es, "distance")
        out["size"] = param_value(size, "length")
        out["sizeExpression"] = expression_of(size)
    elif t == "HoleFeature":
        out["diameter"] = param_value(get(f, "holeDiameter"), "length")
        ext = get(f, "extentDefinition")
        out["extent"] = extent_kind(ext)
        out["depth"] = param_value(get(ext, "distance"), "length")
    elif t == "ShellFeature":
        th = get(f, "insideThickness")
        if th is None:
            th = get(f, "outsideThickness")
        out["thickness"] = param_value(th, "length")
    elif t == "RectangularPatternFeature":
        out["count"] = param_value(get(f, "quantityOne"), "count")
        out["spacing"] = param_value(get(f, "distanceOne"), "length")
    elif t == "CircularPatternFeature":
        out["count"] = param_value(get(f, "quantity"), "count")
        out["angle"] = param_value(get(f, "totalAngle"), "angle")
    elif t == "MirrorFeature":
        out["plane"] = name_of(get(f, "mirrorPlane")) or short_type(get(f, "mirrorPlane"))
    return {k: v for k, v in out.items() if v is not None}


def read_features(ctx, design):
    """The features of the timeline (a parametric design), every component's."""
    tl = timeline_of(design, ctx)
    if tl is None:
        return []
    lim = ctx.limits["features"]
    out = []
    for t in items(tl, ctx.limits["timeline"]):
        ctx.tick()
        f = get(t, "entity")
        ft = short_type(f)
        if not ft or not ft.endswith("Feature"):
            continue
        row = {
            "name": name_of(f) or name_of(t),
            "type": ft,
            "component": name_of(get(f, "parentComponent")),
            "suppressed": b(get(f, "isSuppressed", get(t, "isSuppressed"))),
            "health": health_of(ctx, f),
        }
        row.update(feature_settings(ctx, f, ft))
        out.append(row)
    out.sort(key=lambda x: x["name"] or "")
    if len(out) > lim:
        ctx.miss("fusion.features", TOO_BIG)
    return out[:lim]


def plane_name(plane):
    """A sketch's plane: a construction plane's name (XY, YZ, XZ, Plane1), else the kind of thing it is on (BRepFace)."""
    return name_of(plane) or short_type(plane)


def read_sketches(ctx, design):
    lim = ctx.limits["sketches"]
    dim_lim = ctx.limits["dimensionValues"]
    rows = []
    comps = sorted(items(get(design, "allComponents")), key=lambda c: name_of(c) or "")
    for c in comps:
        for sk in items(get(c, "sketches")):
            ctx.tick()
            dims = get(sk, "sketchDimensions")
            values = []
            for d in items(dims, dim_lim):
                p = get(d, "parameter")  # None in a direct design
                if p is not None:
                    values.append({"expression": expression_of(p), "value": normal_value(get(p, "value"), get(p, "unit"))})
                else:
                    values.append({"expression": None, "value": n(get(d, "value"))})
            rows.append({
                "name": name_of(sk),
                "component": name_of(c),
                "plane": plane_name(get(sk, "referencePlane")),
                "profiles": count(get(sk, "profiles")),
                "curves": count(get(sk, "sketchCurves")),
                "constraints": count(get(sk, "geometricConstraints")),
                "dimensions": count(dims),
                "fullyConstrained": b(get(sk, "isFullyConstrained")),
                "dimensionValues": values,
            })
    rows.sort(key=lambda x: (x["name"] or "", x["component"] or ""))
    if len(rows) > lim:
        ctx.miss("fusion.sketches", TOO_BIG)
    return rows[:lim]


def bbox_of(body):
    bb = get(body, "boundingBox")
    lo, hi = get(bb, "minPoint"), get(bb, "maxPoint")
    if lo is None or hi is None:
        return None
    try:
        return {a: mm(float(get(hi, a)) - float(get(lo, a))) for a in ("x", "y", "z")}
    except (TypeError, ValueError):
        return None


def physical(ctx, obj):
    """An object's PhysicalProperties at LowCalculationAccuracy (±1%, Fusion's fastest), or None."""
    low = ctx.enum("fusion.CalculationAccuracy.LowCalculationAccuracy")
    pp = call(obj, "getPhysicalProperties", low)
    if pp is None:
        pp = get(obj, "physicalProperties")  # documented as LowCalculationAccuracy
    return pp


def body_count(design):
    return sum(count(get(c, "bRepBodies")) or 0 for c in items(get(design, "allComponents")))


def occurrence_counts(design):
    """How many occurrences each component has in the design (by the component's name; the root has one)."""
    root = get(design, "rootComponent")
    out = {name_of(root): 1}
    for o in items(get(root, "allOccurrences")):
        k = name_of(get(o, "component"))
        out[k] = out.get(k, 0) + 1
    return out


def read_components(ctx, design, total_bodies):
    lim, body_lim = ctx.limits["components"], ctx.limits["bodies"]
    with_mass = total_bodies <= MASS_BODIES
    if not with_mass:
        ctx.miss("fusion.mass", TOO_BIG)
    occ = occurrence_counts(design)
    comps = sorted(items(get(design, "allComponents")), key=lambda c: name_of(c) or "")
    if len(comps) > lim:
        ctx.miss("fusion.components", TOO_BIG)
    out, listed = [], 0
    for c in comps[:lim]:
        ctx.tick()
        bodies = []
        for body in sorted(items(get(c, "bRepBodies")), key=lambda x: name_of(x) or ""):
            if listed >= body_lim:
                ctx.miss("fusion.components", TOO_BIG)
                break
            ctx.tick()
            solid = b(get(body, "isSolid"))
            row = {
                "name": name_of(body),
                "solid": solid,
                "visible": b(get(body, "isVisible")),
                "material": name_of(get(body, "material")),
                "appearance": name_of(get(body, "appearance")),
                "volume": mm3(get(body, "volume")) if solid else None,
                "area": mm2(get(body, "area")),
                "mass": None,
                "faces": count(get(body, "faces")),
                "edges": count(get(body, "edges")),
                "bbox": bbox_of(body),
            }
            if with_mass and solid:
                row["mass"] = grams(get(physical(ctx, body), "mass"))
            bodies.append(row)
            listed += 1
        out.append({
            "name": name_of(c),
            "partNumber": s(get(c, "partNumber")),
            "material": name_of(get(c, "material")),
            "occurrences": occ.get(name_of(c), 0),
            "bodies": bodies,
        })
    return out


def read_joints(ctx, design):
    lim = ctx.limits["joints"]
    root = get(design, "rootComponent")
    names = {}
    for name in ("Rigid", "Revolute", "Slider", "Cylindrical", "PinSlot", "Planar", "Ball", "Inferred"):
        names[name] = ctx.enum("fusion.JointTypes.%sJointType" % name)
    out = []
    js = get(root, "allJoints")
    for j in items(js):
        ctx.tick()
        jt = get(get(j, "jointMotion"), "jointType")
        kind = next((k[:1].lower() + k[1:] for k, v in names.items() if v == jt), None)
        out.append({
            "name": name_of(j),
            "type": kind,
            # a joint to the root component has no occurrence on that side: the root's name stands for it
            "occurrenceOne": name_of(get(j, "occurrenceOne")) or name_of(root),
            "occurrenceTwo": name_of(get(j, "occurrenceTwo")) or name_of(root),
        })
    out.sort(key=lambda x: x["name"] or "")
    if len(out) > lim:
        ctx.miss("fusion.joints", TOO_BIG)
    return out[:lim]


def read_mass(ctx, design, total_bodies):
    if total_bodies > ROOT_MASS_BODIES:
        ctx.miss("fusion.mass", TOO_BIG)
        return None
    pp = physical(ctx, get(design, "rootComponent"))
    if pp is None:
        return None
    return {"volume": mm3(get(pp, "volume")), "mass": grams(get(pp, "mass")), "area": mm2(get(pp, "area"))}


# ---- the whole snapshot --------------------------------------------------------------------------------------------
def build_snapshot(design, app=None, document=None, enums=None, limits=None, clock=time.monotonic, deadline=None,
                   parts=None, os_name=None):
    """The `fusion` part of fusion@1's snapshot (FUSION_SHAPE), with `partial` listing what could not be read.

    design: the active Design (None: no design open → fusion.no_design); app: the Application (its version);
    document: the design's Document (name, unsaved changes, cloud version); enums: the adsk package (enum values);
    limits: FUSION_LIM; clock/deadline: the time box; parts: the part names to read (None: all); os_name: windows|mac."""
    limits = dict(LIMITS, **(limits or {}))
    ctx = Ctx(enums, limits, clock, deadline)
    want = set(PARTS if parts is None else [p for p in parts if p in PARTS])
    snap = {"app": read_app(app, os_name)}
    if design is None:
        ctx.miss("fusion", NO_DESIGN)
        snap["partial"] = ctx.partial
        return snap
    if document is None:
        document = get(design, "parentDocument")
    total_bodies = None
    for part in PARTS:
        if part == "app" or part not in want:
            continue
        try:
            ctx.tick()
            if part == "document":
                snap["document"] = read_document(ctx, design, document)
            elif part == "parameters":
                snap["parameters"] = read_parameters(ctx, design)
            elif part == "timeline":
                snap["timeline"], snap["timelineMarker"] = read_timeline(ctx, design)
            elif part == "features":
                snap["features"] = read_features(ctx, design)
            elif part == "sketches":
                snap["sketches"] = read_sketches(ctx, design)
            elif part in ("components", "mass"):
                if total_bodies is None:
                    total_bodies = body_count(design)
                if part == "components":
                    snap["components"] = read_components(ctx, design, total_bodies)
                else:
                    snap["mass"] = read_mass(ctx, design, total_bodies)
            elif part == "joints":
                snap["joints"] = read_joints(ctx, design)
        except Timeout:
            ctx.miss("fusion." + part, TIMEOUT)
            # every later part is not read either
            for later in PARTS[PARTS.index(part) + 1:]:
                if later in want:
                    ctx.miss("fusion." + later, TIMEOUT)
            break
    if ctx.partial:
        snap["partial"] = ctx.partial
    return snap


def busy_snapshot(app=None, os_name=None):
    """The answer while the learner is inside a command: nothing of the design is read (plan §3b)."""
    return {"app": read_app(app, os_name), "partial": [{"key": "fusion", "code": BUSY}]}


def dumps(snap):
    """The snapshot as compact ASCII JSON (so its length in characters is its length in bytes)."""
    return json.dumps(snap, ensure_ascii=True, separators=(",", ":"), allow_nan=False)


# lists cut, in this order, when the line is over the byte cap (the least used first)
_CUT_ORDER = ("features", "sketches", "timeline", "parameters", "components", "joints")


def probe_line(nonce, snap, max_bytes=LIMITS["bytes"]):
    """`NOEMA-PROBE <nonce> <json>` within `max_bytes` (with its newline): over it, the longest lists are halved (the
    part listed as fusion.too_big) until it fits."""
    lead = "NOEMA-PROBE %s " % nonce
    snap = dict(snap)
    while True:
        body = dumps(snap)
        if len(lead) + len(body) + 1 <= max_bytes:
            return lead + body
        lists = [(len(dumps(snap[k])), k) for k in _CUT_ORDER if isinstance(snap.get(k), list) and snap[k]]
        if not lists:
            # nothing left to cut: the bare answer
            return lead + dumps({"app": snap.get("app"), "partial": [{"key": "fusion", "code": TOO_BIG}]})
        _, k = max(lists)
        snap[k] = snap[k][: len(snap[k]) // 2]
        partial = [p for p in snap.get("partial", []) if p["key"] != "fusion." + k]
        snap["partial"] = (partial + [{"key": "fusion." + k, "code": TOO_BIG}])[:MAX_PARTIAL]
