# Small fake Fusion designs, as the Fusion API would show them. Internal units, as Fusion's API gives them: cm, cm², cm³,
# kg, radians.
#
# bracket(): the finished bracket of the example task fusion-first-bracket (tools/activities_examples/): a steel plate,
# 60 × `width` × `thickness`, 2 mm fillets on its four vertical edges, a 6 mm hole through its middle. Its snapshot is
# fakes/bracket-snapshot.json, which make_fixture.py writes and copies to tests/fixtures/fusion/first-bracket.json (the
# fixture the web app's tests grade the task on).
#
#   Base (XY plane): the rectangle, 60 mm × `width`, fully constrained
#   Extrude1: New body, distance `thickness` = 5 mm
#   Fillet1: the four vertical edges, 2 mm
#   HolePoint (on the top face): one point, 30 mm and 20 mm from the edges
#   Hole1: Ø 6 mm, through all
#
# l_bracket(): an L-bracket with more kinds of features, for the snapshot's own tests:
#
#   Sketch1 (XY plane): the L profile, 80 × 60 mm legs, 5 mm thick, fully constrained
#   Extrude1: New body, distance `width` = 40 mm
#   Fillet1: the inside corner, `fillet_r` = 3 mm
#   Sketch2 (on a face of the long leg): one point for the hole
#   Hole1: Ø `hole_d` = 6.5 mm, 5 mm deep
#   RectangularPattern1: 2 holes, 40 mm apart
#   Chamfer1: the outer edge, 1 mm
#
# Also: direct_design(), empty_design(), many_bodies_design(n), assembly_design() for the tests.
import math

from adsk.core import RAISE, Coll, Obj
from adsk.fusion import (
    CalculationAccuracy,
    DesignIntentTypes,
    DesignTypes,
    FeatureHealthStates,
    FeatureOperations,
    JointTypes,
)

OK = FeatureHealthStates.HealthyFeatureHealthState
DEG = math.pi / 180.0


def param(name, expression, value, unit, user=False, comment="", favorite=False):
    return Obj("UserParameter" if user else "ModelParameter", name=name, expression=expression, value=value, unit=unit,
               comment=comment, isFavorite=favorite)


class Physical:
    """PhysicalProperties with the accuracy it was asked for (the tests check it is LowCalculationAccuracy)."""

    def __init__(self, volume, mass, area, accuracy):
        self.objectType = "adsk::fusion::PhysicalProperties"
        self.volume, self.mass, self.area, self.accuracy = volume, mass, area, accuracy


def phys_getter(volume, mass, area, calls):
    def getPhysicalProperties(accuracy=CalculationAccuracy.LowCalculationAccuracy):
        calls.append(accuracy)
        return Physical(volume, mass, area, accuracy)

    return getPhysicalProperties


def point(x, y, z):
    return Obj("Point3D", ns="core", x=x, y=y, z=z)


def body(name, volume, area, mass, size_cm, material="Aluminum 6061", appearance="Aluminum - Satin", faces=14, edges=36,
         solid=True, visible=True, calls=None):
    calls = [] if calls is None else calls
    return Obj(
        "BRepBody",
        name=name,
        isSolid=solid,
        isVisible=visible,
        material=Obj("Material", ns="core", name=material),
        appearance=Obj("Appearance", ns="core", name=appearance),
        volume=volume if solid else RAISE,
        area=area,
        faces=Coll([None] * faces),
        edges=Coll([None] * edges),
        boundingBox=Obj("BoundingBox3D", ns="core", minPoint=point(0, 0, 0), maxPoint=point(*size_cm)),
        getPhysicalProperties=phys_getter(volume, mass, area, calls),
        physicalProperties=Physical(volume, mass, area, CalculationAccuracy.LowCalculationAccuracy),
    )


def dim(p):
    return Obj("SketchLinearDimension", parameter=p, value=p.value)


def feature(kind, name, comp, **props):
    return Obj(kind, name=name, parentComponent=comp, isSuppressed=False, healthState=OK, **props)


def tl_item(index, entity, name=None, suppressed=False, rolled_back=False, health=OK, group=False):
    return Obj("TimelineObject", index=index, name=name or entity.name, entity=entity, isSuppressed=suppressed,
               isRolledBack=rolled_back, healthState=health, isGroup=group)


def document(name="Bracket", modified=False, version=3, date_modified=1798761600):
    # 1798761600 = 2027-01-01T00:00:00Z
    data_file = Obj("DataFile", ns="core", versionNumber=version, dateModified=date_modified)
    return Obj("FusionDocument", name="%s v%d" % (name, version), isModified=modified, isSaved=True, dataFile=data_file)


def design(root, comps, params, timeline, design_type=DesignTypes.ParametricDesignType,
           intent=DesignIntentTypes.PartDesignIntentType, units="mm", doc=None):
    return Obj(
        "Design",
        rootComponent=root,
        allComponents=Coll(comps),
        allParameters=Coll(params),
        userParameters=Coll([p for p in params if p.objectType.endswith("UserParameter")]),
        designType=design_type,
        designIntent=intent,
        fusionUnitsManager=Obj("FusionUnitsManager", defaultLengthUnits=units),
        timeline=timeline if timeline is not None else RAISE,
        parentDocument=doc or document(),
        isValid=True,
    )


def component(name, bodies=(), sketches=(), occurrences=(), joints=(), part_number=None, material="Aluminum 6061",
              calls=None, root_phys=None):
    calls = [] if calls is None else calls
    props = dict(
        name=name,
        partNumber=part_number or name,
        material=Obj("Material", ns="core", name=material),
        bRepBodies=Coll(bodies),
        sketches=Coll(sketches),
        allOccurrences=Coll(occurrences),
        allJoints=Coll(joints),
    )
    if root_phys is not None:
        props["getPhysicalProperties"] = phys_getter(*root_phys, calls)
    return Obj("Component", **props)


def bracket(modified=True, calls=None):
    """The example task's finished bracket (fusion-first-bracket): a parametric part design with one steel body, modified
    since its save of 2026-12-26 13:58:12 UTC. `calls` collects the accuracies asked for."""
    calls = [] if calls is None else calls
    r, hole_r, t = 0.2, 0.3, 0.5  # cm: the fillets, the hole, the thickness
    corner = r * r * (4 - math.pi) / 4  # cm²: what a fillet takes from a corner of the rectangle
    face = 6.0 * 4.0 - 4 * corner - math.pi * hole_r ** 2
    volume = face * t  # cm³
    perimeter = 2 * (6.0 - 2 * r) + 2 * (4.0 - 2 * r) + 2 * math.pi * r
    area = 2 * face + perimeter * t + 2 * math.pi * hole_r * t  # cm²
    mass = volume * 7.85 / 1000.0  # kg; steel 7.85 g/cm³
    p = {
        "width": param("width", "40 mm", 4.0, "mm", user=True),
        "thickness": param("thickness", "5 mm", 0.5, "mm", user=True, comment="plate", favorite=True),
        "d1": param("d1", "60 mm", 6.0, "mm"),
        "d2": param("d2", "width", 4.0, "mm"),
        "d3": param("d3", "thickness", 0.5, "mm"),
        "d4": param("d4", "0 deg", 0.0, "deg"),
        "d5": param("d5", "2 mm", 0.2, "mm"),
        "d6": param("d6", "30 mm", 3.0, "mm"),
        "d7": param("d7", "20 mm", 2.0, "mm"),
        "d8": param("d8", "6 mm", 0.6, "mm"),
    }
    b = body("Body1", volume, area, mass, (6.0, 4.0, 0.5), material="Steel", appearance="Steel - Satin", faces=11,
             edges=27, calls=calls)
    xy = Obj("ConstructionPlane", name="XY")
    top = Obj("BRepFace")
    base = Obj("Sketch", name="Base", referencePlane=xy, profiles=Coll([None]), sketchCurves=Coll([None] * 4),
               geometricConstraints=Coll([None] * 8), sketchDimensions=Coll([dim(p["d1"]), dim(p["d2"])]),
               isFullyConstrained=True)
    point_sk = Obj("Sketch", name="HolePoint", referencePlane=top, profiles=Coll([]), sketchCurves=Coll([]),
                   geometricConstraints=Coll([None] * 2), sketchDimensions=Coll([dim(p["d6"]), dim(p["d7"])]),
                   isFullyConstrained=True)
    root = component("Bracket", bodies=[b], sketches=[base, point_sk], material="Steel", calls=calls,
                     root_phys=(volume, mass, area))
    ext1 = feature("ExtrudeFeature", "Extrude1", root, operation=FeatureOperations.NewBodyFeatureOperation,
                   extentOne=Obj("DistanceExtentDefinition", distance=p["d3"]), taperAngleOne=p["d4"])
    fil1 = feature("FilletFeature", "Fillet1", root, edgeSets=Coll([Obj("ConstantRadiusFilletEdgeSet", radius=p["d5"])]))
    hole1 = feature("HoleFeature", "Hole1", root, holeDiameter=p["d8"], extentDefinition=Obj("ThroughAllExtentDefinition"))
    tl = [tl_item(0, base), tl_item(1, ext1), tl_item(2, fil1), tl_item(3, point_sk), tl_item(4, hole1)]
    timeline = Obj("Timeline", count=len(tl), item=lambda k: tl[k] if 0 <= k < len(tl) else None, markerPosition=len(tl))
    # 1798293492 = 2026-12-26T13:58:12Z
    doc = document(modified=modified, date_modified=1798293492)
    return design(root, [root], list(p.values()), timeline, doc=doc)


def l_bracket(modified=False, calls=None):
    """An L-bracket with a pattern, a chamfer, an angle and a unitless parameter: a parametric part design with one body.
    `calls` collects the accuracies asked for."""
    calls = [] if calls is None else calls
    # 675 mm² L section × 40 mm − 2 holes Ø6.5 × 5 mm; aluminium 2.7 g/cm³
    hole = math.pi * 0.325 ** 2 * 0.5
    volume = 6.75 * 4.0 - 2 * hole  # cm³
    area = 2 * 6.75 + 4.0 * (8.0 + 6.0 + 7.5 + 5.5 + 0.5 + 0.5) + 2 * (2 * math.pi * 0.325 * 0.5)  # cm², close enough
    mass = volume * 2.7 / 1000.0  # kg
    p = {
        "thickness": param("thickness", "5 mm", 0.5, "mm", user=True, comment="wall thickness", favorite=True),
        "width": param("width", "40 mm", 4.0, "mm", user=True, comment="depth of the bracket"),
        "leg_a": param("leg_a", "80 mm", 8.0, "mm", user=True),
        "leg_b": param("leg_b", "60 mm", 6.0, "mm", user=True),
        "hole_d": param("hole_d", "6.5 mm", 0.65, "mm", user=True, comment="M6 clearance"),
        "fillet_r": param("fillet_r", "3 mm", 0.3, "mm", user=True),
        "d1": param("d1", "leg_a", 8.0, "mm"),
        "d2": param("d2", "leg_b", 6.0, "mm"),
        "d3": param("d3", "thickness", 0.5, "mm"),
        "d4": param("d4", "thickness", 0.5, "mm"),
        "d5": param("d5", "width", 4.0, "mm"),
        "d6": param("d6", "0 deg", 0.0, "deg"),
        "d7": param("d7", "fillet_r", 0.3, "mm"),
        "d8": param("d8", "hole_d", 0.65, "mm"),
        "d9": param("d9", "thickness", 0.5, "mm"),
        "d10": param("d10", "2", 2.0, ""),
        "d11": param("d11", "width", 4.0, "mm"),
        "d12": param("d12", "1 mm", 0.1, "mm"),
        "d13": param("d13", "20 mm", 2.0, "mm"),
    }
    b = body("Bracket", volume, area, mass, (8.0, 4.0, 6.0), calls=calls)
    root_holder = {}
    xy = Obj("ConstructionPlane", name="XY")
    face = Obj("BRepFace")
    sk1 = Obj("Sketch", name="Sketch1", referencePlane=xy, profiles=Coll([None]), sketchCurves=Coll([None] * 6),
              geometricConstraints=Coll([None] * 8), sketchDimensions=Coll([dim(p[k]) for k in ("d1", "d2", "d3", "d4")]),
              isFullyConstrained=True)
    sk2 = Obj("Sketch", name="Sketch2", referencePlane=face, profiles=Coll([]), sketchCurves=Coll([]),
              geometricConstraints=Coll([None] * 2), sketchDimensions=Coll([dim(p["d13"])]), isFullyConstrained=False)
    root = component("Bracket", bodies=[b], sketches=[sk1, sk2], calls=calls, root_phys=(volume, mass, area))
    root_holder["root"] = root
    ext1 = feature("ExtrudeFeature", "Extrude1", root, operation=FeatureOperations.NewBodyFeatureOperation,
                   extentOne=Obj("DistanceExtentDefinition", distance=p["d5"]), taperAngleOne=p["d6"])
    fil1 = feature("FilletFeature", "Fillet1", root, edgeSets=Coll([Obj("ConstantRadiusFilletEdgeSet", radius=p["d7"])]))
    hole1 = feature("HoleFeature", "Hole1", root, holeDiameter=p["d8"],
                    extentDefinition=Obj("DistanceExtentDefinition", distance=p["d9"]))
    pat1 = feature("RectangularPatternFeature", "RectangularPattern1", root, quantityOne=p["d10"], distanceOne=p["d11"])
    cha1 = feature("ChamferFeature", "Chamfer1", root, edgeSets=Coll([Obj("EqualDistanceChamferEdgeSet", distance=p["d12"])]))
    tl = [tl_item(0, sk1), tl_item(1, ext1), tl_item(2, fil1), tl_item(3, sk2), tl_item(4, hole1), tl_item(5, pat1),
          tl_item(6, cha1)]
    timeline = Obj("Timeline", count=len(tl), item=lambda k: tl[k] if 0 <= k < len(tl) else None, markerPosition=len(tl))
    params = list(p.values())
    return design(root, [root], params, timeline, doc=document(modified=modified))


def direct_design():
    """A direct (non-parametric) design: no timeline (reading it raises), sketch dimensions without parameters."""
    calls = []
    b = body("Body1", 8.0, 24.0, 0.0216, (2.0, 2.0, 2.0), calls=calls)
    sk = Obj("Sketch", name="Sketch1", referencePlane=Obj("ConstructionPlane", name="XY"), profiles=Coll([None]),
             sketchCurves=Coll([None] * 4), geometricConstraints=Coll([]),
             sketchDimensions=Coll([Obj("SketchLinearDimension", parameter=None, value=2.0)]), isFullyConstrained=False)
    root = component("Block", bodies=[b], sketches=[sk], calls=calls, root_phys=(8.0, 0.0216, 24.0))
    d = design(root, [root], [], None, design_type=DesignTypes.DirectDesignType)
    return d


def empty_design():
    root = component("Untitled", root_phys=(0.0, 0.0, 0.0))
    tl = Obj("Timeline", count=0, item=lambda k: None, markerPosition=0)
    return design(root, [root], [], tl, doc=Obj("FusionDocument", name="Untitled", isModified=False, isSaved=False,
                                                    dataFile=None))


def many_bodies_design(n, calls=None):
    """One component with `n` cube bodies (for the caps and the mass budget)."""
    calls = [] if calls is None else calls
    bodies = [body("Body%04d" % k, 1.0, 6.0, 0.0027, (1.0, 1.0, 1.0), faces=6, edges=12, calls=calls) for k in range(n)]
    root = component("Many", bodies=bodies, calls=calls, root_phys=(float(n), 0.0027 * n, 6.0 * n))
    tl = Obj("Timeline", count=0, item=lambda k: None, markerPosition=0)
    return design(root, [root], [], tl)


def assembly_design():
    """A root with two components and a revolute joint between their occurrences (and a rigid one to the root)."""
    calls = []
    plate = component("Plate", bodies=[body("Plate", 4.0, 20.0, 0.0108, (4.0, 2.0, 0.5), calls=calls)])
    pin = component("Pin", bodies=[body("Pin", 0.5, 4.0, 0.0039, (0.6, 0.6, 2.0), material="Steel", calls=calls)])
    occ_plate = Obj("Occurrence", name="Plate:1", component=plate)
    occ_pin1 = Obj("Occurrence", name="Pin:1", component=pin)
    occ_pin2 = Obj("Occurrence", name="Pin:2", component=pin)
    rev = Obj("Joint", name="Rev1", jointMotion=Obj("RevoluteJointMotion", jointType=JointTypes.RevoluteJointType),
              occurrenceOne=occ_pin1, occurrenceTwo=occ_plate)
    rigid = Obj("Joint", name="Rigid1", jointMotion=Obj("RigidJointMotion", jointType=JointTypes.RigidJointType),
                occurrenceOne=occ_plate, occurrenceTwo=None)
    root = component("Hinge", occurrences=[occ_plate, occ_pin1, occ_pin2], joints=[rigid, rev], calls=calls,
                     root_phys=(5.0, 0.0186, 28.0))
    tl = Obj("Timeline", count=0, item=lambda k: None, markerPosition=0)
    return design(root, [root, plate, pin], [], tl, intent=DesignIntentTypes.AssemblyDesignIntentType)
