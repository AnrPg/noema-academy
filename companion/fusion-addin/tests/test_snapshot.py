# snapshot.py on the fake designs (plan phase 6 §9 "Add-in"): the shape of src/contracts/probe-fusion.ts, units, caps,
# sorting, read-only, the time box and the byte cap. Run: python3 -m unittest discover -s companion/fusion-addin/tests
import json
import math
import os
import re
import sys
import unittest

sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
ADDIN = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(ADDIN))
sys.path.insert(0, os.path.join(ADDIN, "fakes"))
sys.path.insert(0, os.path.join(ADDIN, "NoemaBridge"))

import adsk
import bracket
import make_fixture
import snapshot

TS = os.path.join(REPO, "src", "contracts", "probe-fusion.ts")

# FUSION_SHAPE's keys (src/contracts/probe-fusion.ts), per object; test_keys_match_contract checks them against the file
SHAPE = {
    "": {"app", "document", "parameters", "components", "sketches", "timeline", "timelineMarker", "features", "joints",
         "mass", "partial"},
    "app": {"version", "os"},
    "document": {"name", "designType", "intent", "units", "modified", "version", "savedAt"},
    "parameters": {"name", "expression", "value", "unit", "user", "comment", "favorite"},
    "components": {"name", "partNumber", "material", "occurrences", "bodies"},
    "bodies": {"name", "solid", "visible", "material", "appearance", "volume", "area", "mass", "faces", "edges", "bbox"},
    "bbox": {"x", "y", "z"},
    "sketches": {"name", "component", "plane", "profiles", "curves", "constraints", "dimensions", "fullyConstrained",
                 "dimensionValues"},
    "dimensionValues": {"expression", "value"},
    "timeline": {"index", "name", "type", "suppressed", "health", "rolledBack"},
    "features": {"name", "type", "component", "suppressed", "health", "operation", "extent", "distance",
                 "distanceExpression", "taper", "angle", "size", "sizeExpression", "diameter", "depth", "thickness",
                 "count", "spacing", "plane"},
    "joints": {"name", "type", "occurrenceOne", "occurrenceTwo"},
    "mass": {"volume", "mass", "area"},
    "partial": {"key", "code"},
}
PARTIAL_CODES = {"fusion.busy", "fusion.timeout", "fusion.too_big", "fusion.no_design"}
PARTIAL_KEY = re.compile(r"^fusion(?:\.[a-zA-Z]{1,40})?$")


def snap_of(design, **kw):
    app = adsk.core.Application(version="2.0.24518")
    kw.setdefault("os_name", "mac")
    return snapshot.build_snapshot(design, app=app, enums=adsk, **kw)


def check_shape(t, v, where=""):
    """Every key is one FUSION_SHAPE names; numbers are finite and rounded to 4 decimals; texts ≤ 256."""
    if isinstance(v, dict):
        allowed = SHAPE.get(where.rsplit(".", 1)[-1] if where else "")
        t.assertIsNotNone(allowed, where)
        for k, x in v.items():
            t.assertIn(k, allowed, "%s.%s" % (where, k))
            check_shape(t, x, k)
    elif isinstance(v, list):
        for x in v:
            check_shape(t, x, where)
    elif isinstance(v, float):
        t.assertTrue(math.isfinite(v))
        t.assertEqual(v, round(v, 4))
    elif isinstance(v, str):
        t.assertLessEqual(len(v), 256)


class ReadOnlyReads(unittest.TestCase):
    """Names an add-in that writes would read: none may be touched."""

    FORBIDDEN = {"deleteMe", "execute", "saveAs", "save", "rollTo", "moveToEnd", "deleteAllAfterMarker", "modifyParameters",
                 "computeAll", "createInput", "add", "setSuppressed"}

    def walk(self, obj, seen):
        if id(obj) in seen or not isinstance(obj, adsk.core.Obj):
            return
        seen.add(id(obj))
        self.assertFalse(set(obj.reads) & self.FORBIDDEN, (obj.objectType, obj.reads))
        for v in object.__getattribute__(obj, "_props").values():
            if isinstance(v, adsk.core.Obj):
                self.walk(v, seen)
            elif isinstance(v, adsk.core.Coll):
                for x in v._items:
                    self.walk(x, seen)

    def test_reads_only(self):
        calls = []
        d = bracket.l_bracket(calls=calls)
        snap_of(d)
        self.walk(d, set())


class Bracket(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.d = bracket.l_bracket(calls=self.calls)
        self.s = snap_of(self.d, document=self.d.parentDocument)

    def test_shape(self):
        check_shape(self, self.s)
        self.assertNotIn("partial", self.s)
        json.loads(snapshot.dumps(self.s))  # plain JSON (no NaN)

    def test_app_and_document(self):
        self.assertEqual(self.s["app"], {"version": "2.0.24518", "os": "mac"})
        self.assertEqual(self.s["document"], {
            "name": "Bracket v3", "designType": "parametric", "intent": "part", "units": "mm", "modified": False,
            "version": 3, "savedAt": "2027-01-01T00:00:00Z"})

    def test_parameters_in_mm_sorted(self):
        ps = self.s["parameters"]
        self.assertEqual([p["name"] for p in ps], sorted(p["name"] for p in ps))
        by = {p["name"]: p for p in ps}
        self.assertEqual(by["width"], {"name": "width", "expression": "40 mm", "value": 40.0, "unit": "mm", "user": True,
                                       "comment": "depth of the bracket", "favorite": False})
        self.assertEqual(by["hole_d"]["value"], 6.5)
        self.assertFalse(by["d1"]["user"])
        self.assertEqual(by["d6"]["value"], 0.0)  # an angle, in degrees
        self.assertEqual(by["d10"]["value"], 2.0)  # unitless, as it is

    def test_timeline_in_order(self):
        tl = self.s["timeline"]
        self.assertEqual([t["index"] for t in tl], list(range(7)))
        self.assertEqual([t["type"] for t in tl], ["Sketch", "ExtrudeFeature", "FilletFeature", "Sketch", "HoleFeature",
                                                   "RectangularPatternFeature", "ChamferFeature"])
        self.assertTrue(all(t["health"] == "ok" and t["suppressed"] is False for t in tl))
        self.assertEqual(self.s["timelineMarker"], 7)

    def test_features_allow_list(self):
        f = {x["name"]: x for x in self.s["features"]}
        self.assertEqual(sorted(f), ["Chamfer1", "Extrude1", "Fillet1", "Hole1", "RectangularPattern1"])
        self.assertEqual(f["Extrude1"]["operation"], "newBody")
        self.assertEqual(f["Extrude1"]["extent"], "distance")
        self.assertEqual(f["Extrude1"]["distance"], 40.0)
        self.assertEqual(f["Extrude1"]["distanceExpression"], "width")
        self.assertEqual(f["Extrude1"]["taper"], 0.0)
        self.assertEqual((f["Fillet1"]["size"], f["Fillet1"]["sizeExpression"]), (3.0, "fillet_r"))
        self.assertEqual(f["Chamfer1"]["size"], 1.0)
        self.assertEqual((f["Hole1"]["diameter"], f["Hole1"]["depth"]), (6.5, 5.0))
        self.assertEqual((f["RectangularPattern1"]["count"], f["RectangularPattern1"]["spacing"]), (2, 40.0))
        self.assertNotIn("diameter", f["Extrude1"])  # a feature has only its own settings

    def test_sketches(self):
        sk = {x["name"]: x for x in self.s["sketches"]}
        self.assertTrue(sk["Sketch1"]["fullyConstrained"])
        self.assertFalse(sk["Sketch2"]["fullyConstrained"])
        self.assertEqual(sk["Sketch1"]["plane"], "XY")
        self.assertEqual(sk["Sketch2"]["plane"], "BRepFace")
        self.assertEqual((sk["Sketch1"]["profiles"], sk["Sketch1"]["curves"], sk["Sketch1"]["constraints"],
                          sk["Sketch1"]["dimensions"]), (1, 6, 8, 4))
        self.assertEqual([v["value"] for v in sk["Sketch1"]["dimensionValues"]], [80.0, 60.0, 5.0, 5.0])  # in order

    def test_bodies_units_and_mass(self):
        c = self.s["components"][0]
        self.assertEqual((c["name"], c["occurrences"], c["material"]), ("Bracket", 1, "Aluminum 6061"))
        body = c["bodies"][0]
        hole = math.pi * 3.25 ** 2 * 5
        self.assertAlmostEqual(body["volume"], 27000 - 2 * hole, places=3)  # mm³
        self.assertAlmostEqual(body["mass"], (27000 - 2 * hole) / 1000 * 2.7, places=3)  # g
        self.assertEqual(body["bbox"], {"x": 80.0, "y": 40.0, "z": 60.0})
        self.assertEqual(self.s["mass"]["volume"], body["volume"])

    def test_low_accuracy_only(self):
        low = adsk.fusion.CalculationAccuracy.LowCalculationAccuracy
        self.assertTrue(self.calls)
        self.assertEqual(set(self.calls), {low})

    def test_unsaved_changes(self):
        d = bracket.l_bracket(modified=True)
        self.assertTrue(snap_of(d)["document"]["modified"])

    def test_fixture_is_current(self):
        # bracket-snapshot.json is the source; tests/fixtures/fusion/first-bracket.json (the web app's) is its copy
        text = make_fixture.build()
        for path in make_fixture.targets():
            with open(path, encoding="utf-8") as f:
                self.assertEqual(f.read(), text, "%s: run fakes/make_fixture.py" % path)

    def test_the_example_task_s_bracket(self):
        # what tools/activities_examples/fusion-first-bracket/task.json checks
        s = snap_of(bracket.bracket())
        par = {p["name"]: p for p in s["parameters"]}
        self.assertEqual((par["width"]["value"], par["thickness"]["value"]), (40.0, 5.0))
        self.assertTrue(par["width"]["user"] and par["thickness"]["user"])
        sk = {k["name"]: k for k in s["sketches"]}
        self.assertTrue(sk["Base"]["fullyConstrained"])
        f = {x["name"]: x for x in s["features"]}
        self.assertEqual(f["Extrude1"]["distanceExpression"], "thickness")
        self.assertEqual((f["Fillet1"]["size"], f["Hole1"]["diameter"], f["Hole1"]["extent"]), (2.0, 6.0, "throughAll"))
        self.assertNotIn("depth", f["Hole1"])
        self.assertTrue(11700 <= s["mass"]["volume"] <= 12000)
        self.assertFalse([t for t in s["timeline"] if t["health"] == "error"])

    def test_parts_subset(self):
        s = snap_of(self.d, parts=["parameters", "nonsense"])
        self.assertEqual(set(s), {"app", "parameters"})


class Other(unittest.TestCase):
    def test_direct_design(self):
        s = snap_of(bracket.direct_design())
        check_shape(self, s)
        self.assertEqual(s["document"]["designType"], "direct")
        self.assertEqual((s["timeline"], s["timelineMarker"], s["features"]), ([], None, []))
        self.assertEqual(s["sketches"][0]["dimensionValues"], [{"expression": None, "value": 2.0}])
        self.assertNotIn("partial", s)

    def test_empty_design(self):
        s = snap_of(bracket.empty_design())
        check_shape(self, s)
        self.assertEqual(s["document"]["version"], None)
        self.assertNotIn("savedAt", s["document"])
        self.assertEqual(s["components"], [{"name": "Untitled", "partNumber": "Untitled", "material": "Aluminum 6061",
                                            "occurrences": 1, "bodies": []}])
        self.assertEqual(s["mass"], {"volume": 0.0, "mass": 0.0, "area": 0.0})

    def test_no_design(self):
        s = snap_of(None)
        self.assertEqual(s["partial"], [{"key": "fusion", "code": "fusion.no_design"}])
        self.assertEqual(set(s), {"app", "partial"})

    def test_busy(self):
        s = snapshot.busy_snapshot(adsk.core.Application(version="2.0.1"), "windows")
        self.assertEqual(s, {"app": {"version": "2.0.1", "os": "windows"},
                             "partial": [{"key": "fusion", "code": "fusion.busy"}]})

    def test_joints(self):
        s = snap_of(bracket.assembly_design())
        check_shape(self, s)
        self.assertEqual(s["document"]["intent"], "assembly")
        self.assertEqual(s["joints"], [
            {"name": "Rev1", "type": "revolute", "occurrenceOne": "Pin:1", "occurrenceTwo": "Plate:1"},
            {"name": "Rigid1", "type": "rigid", "occurrenceOne": "Plate:1", "occurrenceTwo": "Hinge"},
        ])
        occ = {c["name"]: c["occurrences"] for c in s["components"]}
        self.assertEqual(occ, {"Hinge": 1, "Pin": 2, "Plate": 1})

    def test_thousand_bodies_capped(self):
        calls = []
        s = snap_of(bracket.many_bodies_design(1000, calls=calls))
        check_shape(self, s)
        bodies = s["components"][0]["bodies"]
        self.assertEqual(len(bodies), 200)
        self.assertEqual(bodies[0]["name"], "Body0000")
        self.assertTrue(all(b["mass"] is None for b in bodies))  # over MASS_BODIES
        self.assertIsNone(s["mass"])  # over ROOT_MASS_BODIES
        self.assertEqual(calls, [])  # no physical properties computed at all
        self.assertIn({"key": "fusion.components", "code": "fusion.too_big"}, s["partial"])
        self.assertIn({"key": "fusion.mass", "code": "fusion.too_big"}, s["partial"])
        for p in s["partial"]:
            self.assertRegex(p["key"], PARTIAL_KEY)
            self.assertIn(p["code"], PARTIAL_CODES)
        self.assertLessEqual(len(snapshot.probe_line("n0nce-0001", s)), 1024 * 1024)

    def test_mass_budget(self):
        s = snap_of(bracket.many_bodies_design(50))
        self.assertTrue(all(b["mass"] is not None for b in s["components"][0]["bodies"]))
        s = snap_of(bracket.many_bodies_design(51))
        self.assertTrue(all(b["mass"] is None for b in s["components"][0]["bodies"]))
        self.assertIsNotNone(s["mass"])

    def test_timeout_mid_way(self):
        t = [0.0]

        def clock():
            t[0] += 1.0
            return t[0]

        s = snap_of(bracket.l_bracket(), clock=clock, deadline=12.0)
        check_shape(self, s)
        self.assertIn("document", s)
        codes = {p["key"]: p["code"] for p in s["partial"]}
        self.assertTrue(codes)
        self.assertTrue(all(c == "fusion.timeout" for c in codes.values()))
        self.assertIn("fusion.mass", codes)  # the last part is never reached
        for key in codes:
            self.assertNotIn(key.split(".", 1)[1], s)

    def test_timeout_before_start(self):
        s = snap_of(bracket.l_bracket(), clock=lambda: 10.0, deadline=5.0)
        self.assertEqual(set(s), {"app", "partial"})
        self.assertEqual(len(s["partial"]), 8)

    def test_surface_body(self):
        b = bracket.body("Surface1", 1.0, 2.0, 0.0, (1, 1, 0), solid=False)
        root = bracket.component("S", bodies=[b], root_phys=(0.0, 0.0, 2.0))
        s = snap_of(bracket.design(root, [root], [], None))
        body = s["components"][0]["bodies"][0]
        self.assertEqual((body["solid"], body["volume"], body["mass"], body["area"]), (False, None, None, 200.0))


class Units(unittest.TestCase):
    def test_kinds(self):
        self.assertEqual(snapshot.normal_value(2.54, "in"), 25.4)
        self.assertEqual(snapshot.normal_value(math.pi / 2, "rad"), 90.0)
        self.assertEqual(snapshot.normal_value(math.pi, "deg"), 180.0)
        self.assertEqual(snapshot.normal_value(1.0, "mm^2"), 100.0)
        self.assertEqual(snapshot.normal_value(1.0, "cm^3"), 1000.0)
        self.assertEqual(snapshot.normal_value(1.0, "mm * mm"), 100.0)
        self.assertEqual(snapshot.normal_value(3.0, ""), 3.0)
        self.assertEqual(snapshot.normal_value(0.5, "kg"), 0.5)
        self.assertIsNone(snapshot.normal_value(float("nan"), "mm"))
        self.assertEqual(snapshot.n(-0.00001), 0.0)
        self.assertEqual(str(snapshot.n(-0.00001)), "0.0")

    def test_text_cut(self):
        self.assertEqual(len(snapshot.s("x" * 1000)), 256)


class Line(unittest.TestCase):
    def test_format(self):
        line = snapshot.probe_line("fixture-nonce-0001", snap_of(bracket.l_bracket()))
        self.assertTrue(line.startswith("NOEMA-PROBE fixture-nonce-0001 {"))
        self.assertNotIn("\n", line)
        line.encode("ascii")
        json.loads(line.split(" ", 2)[2])

    def test_byte_cap_cuts_lists(self):
        s = snap_of(bracket.l_bracket())
        line = snapshot.probe_line("n0nce-0001", s, max_bytes=3000)
        self.assertLessEqual(len(line) + 1, 3000)
        v = json.loads(line.split(" ", 2)[2])
        self.assertTrue(any(p["code"] == "fusion.too_big" for p in v["partial"]))
        self.assertEqual(v["document"], s["document"])

    def test_byte_cap_bare(self):
        line = snapshot.probe_line("n0nce-0001", snap_of(bracket.l_bracket()), max_bytes=300)
        v = json.loads(line.split(" ", 2)[2])
        self.assertEqual(v["partial"], [{"key": "fusion", "code": "fusion.too_big"}])


@unittest.skipUnless(os.path.exists(TS), "src/contracts/probe-fusion.ts is not in this checkout")
class Contract(unittest.TestCase):
    """The add-in and src/contracts/probe-fusion.ts agree: limits, keys, partial codes."""

    @classmethod
    def setUpClass(cls):
        with open(TS, encoding="utf-8") as f:
            cls.ts = f.read()

    def test_limits_match(self):
        block = re.search(r"FUSION_LIM = Object\.freeze\(\{(.*?)\}\);", self.ts, re.DOTALL).group(1)
        ts = {}
        for k, v in re.findall(r"^\s*(\w+):\s*([0-9_ *]+),", block, re.MULTILINE):
            ts[k] = eval(v.replace("_", ""), {})
        self.assertEqual(ts, snapshot.LIMITS)

    def test_keys_match_contract(self):
        for keys in SHAPE.values():
            for k in keys:
                if k == "partial":
                    continue
                self.assertRegex(self.ts, r"\b%s:" % re.escape(k), k)

    def test_partial_codes(self):
        for code in PARTIAL_CODES:
            self.assertIn("'%s'" % code, self.ts)


if __name__ == "__main__":
    unittest.main()
