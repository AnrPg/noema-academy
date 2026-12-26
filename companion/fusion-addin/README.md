# NoemaBridge: Noema's read-only add-in for Autodesk Fusion

Plan phase 6 §3 (`fusion@1`, channel A), ADR 078. The Noema Companion installs this folder, with the learner's consent in
its own window, into Fusion's add-in folder. When a task's check asks, the add-in reads the design open in the learner's own
Fusion and answers with one line, `NOEMA-PROBE <nonce> <json>`. The JSON has the shape `FUSION_SHAPE` of
`src/contracts/probe-fusion.ts`, and `parseFusionProbe` reads it on the device and on the server.

```
companion/fusion-addin/
  NoemaBridge/                 what is installed (plain .py only, never .pyc: Python 3.12–3.14)
    NoemaBridge.manifest       Fusion's add-in manifest (runOnStartup, windows|mac)
    NoemaBridge.py             run()/stop(): the custom event `noema.snapshot` and the bridge thread (imports adsk)
    bridge_client.py           the socket side: dial out, authenticate, serve requests (standard library only)
    snapshot.py                pure functions: a duck-typed Design → the snapshot (no adsk import)
    bridge.json                written by the Companion at install, never shipped: {"port", "secret", "auth"?}
  fakes/                       a fake `adsk` package and fake designs (bracket.py) for the tests
    bracket-snapshot.json      what the add-in answers for the fake bracket (made by fakes/make_fixture.py)
  tests/                       python unittest: snapshot shape, units, caps, time box, the bridge, the add-in's threads
  MANUAL_TEST.md               the test in real Fusion on Windows and macOS
```

## Running the tests

```
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s companion/fusion-addin/tests
python3 companion/fusion-addin/fakes/make_fixture.py           # rewrite bracket-snapshot.json after a snapshot change
python3 companion/fusion-addin/fakes/make_fixture.py --check   # exit 1 when it is out of date (CI)
```

The tests pass on Python 3.12 and 3.13. 3.14 is Fusion's version, and the code uses nothing newer than 3.10. The contract
tests (`tests/test_snapshot.py`, class `Contract`) read `src/contracts/probe-fusion.ts`. They check that `FUSION_LIM` equals
`snapshot.LIMITS`, that every key the add-in writes is in `FUSION_SHAPE`, and that the partial codes are the contract's.
`PYTHONDONTWRITEBYTECODE` keeps `__pycache__` out of `NoemaBridge/`. The Companion should copy only `*.py` and the
manifest, never `__pycache__`.

## What it does, and what it never does

- **Reads only.** On Fusion's main thread it reads properties, plus physical properties at `LowCalculationAccuracy`. It
  never starts, ends or executes a command, never edits, never saves, and never rolls the timeline. The fake objects raise
  on any attribute write, and a test checks that no editing method was even looked up.
- **Never interrupts the learner.** If `ui.activeCommand != 'SelectCommand'`, the learner is inside a command. The add-in
  reads nothing and answers `partial: [{key: 'fusion', code: 'fusion.busy'}]`.
- **Time-boxed.** A request's `until` sets the box, capped at 8 s (`FUSION_LIM.ms`). Parts are read cheapest first: app,
  document, parameters, timeline, features, sketches, components, joints, mass. When the box runs out, the part being read
  and every later one go into `partial` with `fusion.timeout`. If the main thread does not run the event in time (a modal
  dialog, a long recompute), the worker answers with a line whose `partial` is `[{key:'fusion', code:'fusion.timeout'}]`,
  and the late event is dropped.
- **Bounded.** Lists are sorted and capped as `FUSION_LIM` says: parameters 300, components 100, bodies 200 in all,
  sketches 100, 50 dimensions per sketch, timeline 500, features 300, joints 100. Going over a cap adds `fusion.too_big` for
  that part. Per-body mass is computed only for designs with at most 50 bodies, and the root's mass only up to 200 bodies;
  above that, `fusion.mass` is `fusion.too_big`. The line is at most 1 MiB (ASCII JSON). Over that, the longest lists are
  halved, features first, until it fits.
- **Listens nowhere.** It dials out to `127.0.0.1` only, whatever `bridge.json` says, and uses no shell, no files other
  than `bridge.json`, and no network beyond loopback.
- **Units:** Fusion's internal units (cm, cm², cm³, kg, rad) are converted to mm, mm², mm³, g and degrees, then rounded to
  4 decimals. A parameter's `value` is converted by its `unit`: length → mm, length² → mm², length³ → mm³, deg/rad →
  degrees. Unitless and other units are left as they are. `expression` is kept as the learner typed it.

## Bridge protocol (as built here; companion/BRIDGE.md wins when it exists)

`companion/BRIDGE.md` did not exist when this was written. What follows is plan §3b, plus the HMAC handshake that §3b's
`hmac` import implies. The Companion's side so far (`companion/src-tauri/src/limits.rs`) has a 4 KiB hello cap, a 5 s hello
deadline and protocol version 1, all compatible with this.

- **Transport:** TCP to `127.0.0.1:<port>`. The port comes from `bridge.json`, which the add-in rereads before every
  connection, so the Companion may move the port (fallback 47617–47620) or rotate the secret. Messages are
  newline-delimited JSON, UTF-8 (the add-in writes ASCII). Requests are at most 64 KiB. An answer is at most 1 MiB plus
  its envelope.
- **`bridge.json`:** `{"port": 1024–65535, "secret": 16–512 chars, "auth"?: "hmac" | "secret" | "auto"}` (default
  `auto`). The Companion writes it at install (0600 on macOS, plan §1d).
- **Handshake, `auth: "hmac"`** (recommended; the secret never crosses the socket, and a program squatting the port
  learns nothing):
  1. Companion → `{"challenge": "<16–256 chars>"}`
  2. add-in → `{"hello":"fusion","v":1,"fusion":"<app.version>","addin":"1.0.0","proof":HMAC(secret,"noema-bridge/1 fusion <challenge>"),"challenge":"<32 hex>"}`
  3. Companion → `{"welcome": HMAC(secret, "noema-bridge/1 companion <add-in's challenge>")}`. The add-in checks it
     with `hmac.compare_digest` and hangs up if it is wrong.

  HMAC means HMAC-SHA256 with the UTF-8 secret as key, in lowercase hex.
- **Handshake, `auth: "secret"`** (plan §3b literally): add-in → `{"hello":"fusion","v":1,"fusion":…,"addin":…,"secret":"<secret>"}`,
  then Companion → `{"ok": true}`.
- **`auth: "auto"`:** if a challenge arrives within 1.5 s of connecting, the add-in uses `hmac`, otherwise `secret`. This
  lets the add-in work with either Companion until BRIDGE.md settles it. **Open item:** the Companion should send the
  challenge and write `"auth":"hmac"`.
- **Requests** (Companion → add-in, one at a time; the add-in answers each with the same `id`, `[A-Za-z0-9_.:-]{1,64}`):
  - `{"id","op":"ping"}` → `{"id","pong":true,"fusion","addin"}`
  - `{"id","op":"snapshot","nonce":"[A-Za-z0-9_-]{8,128}","until":<epoch ms, or a number of ms below 10^12>,"parts"?:["parameters",…]}`
    → `{"id","line":"NOEMA-PROBE <nonce> <json>"}`. `parts` limits what is read (app, document, parameters, timeline (with
    timelineMarker), features, sketches, components, joints, mass; unknown names are ignored; `app` always comes).
  - Errors: `{"id","error":"bad-request"|"bad-nonce"|"unknown-op"}`. The `id` is `null` when the request had no valid id.
- **Reconnect:** back-off of 1, 2, 4, 8, 15, 30 s. It goes back to 1 s after a session that authenticated.
  `BridgeClient.state` is one of idle, no-config, connecting, connected, refused or stopped.

## The snapshot ← the Fusion API

| Snapshot | Fusion API (all read-only) |
|---|---|
| `app.version`, `app.os` | `Application.version`; `sys.platform` → windows/mac |
| `document.name`, `modified`, `version`, `savedAt` | `Document.name`, `Document.isModified`, `Document.isSaved` → `Document.dataFile.versionNumber`, `DataFile.dateModified` (epoch s → ISO 8601 UTC) |
| `document.designType` | `Design.designType` = `DesignTypes.ParametricDesignType` / `DirectDesignType` |
| `document.intent` | `Design.designIntent` = `DesignIntentTypes.Part/Assembly/HybridDesignIntentType` (a preview API, Jan 2026; `null` if missing) |
| `document.units` | `Design.fusionUnitsManager.defaultLengthUnits` (a string: "mm", "in", …) |
| `parameters[]` | `Design.allParameters` → `Parameter.name/expression/value/unit/comment/isFavorite`; `user` = objectType `UserParameter` |
| `timeline[]`, `timelineMarker` | `Design.timeline` (parametric only) → `TimelineObject.index/name/isSuppressed/isRolledBack/healthState/isGroup/entity.objectType`; `Timeline.markerPosition` |
| `features[]` | the timeline's entities whose type ends in `Feature`: `name`, `parentComponent.name`, `isSuppressed`, `healthState`, and per type: Extrude `operation`, `extentOne` (`DistanceExtentDefinition.distance`), `taperAngleOne`; Revolve `extentDefinition.angle`; Fillet `edgeSets.item(0).radius`; Chamfer `edgeSets.item(0).distance`; Hole `holeDiameter`, `extentDefinition.distance`; Shell `insideThickness`/`outsideThickness`; RectangularPattern `quantityOne`, `distanceOne`; CircularPattern `quantity`, `totalAngle`; Mirror `mirrorPlane`; Combine `operation` |
| `sketches[]` | `Design.allComponents` → `Component.sketches` → `Sketch.name/referencePlane/profiles.count/sketchCurves.count/geometricConstraints.count/sketchDimensions/isFullyConstrained`; `SketchDimension.parameter` (null in a direct design: then `value`) |
| `components[]` | `Design.allComponents` → `Component.name/partNumber/material/bRepBodies`; occurrences counted over `rootComponent.allOccurrences` → `Occurrence.component` |
| `components[].bodies[]` | `BRepBody.name/isSolid/isVisible/material.name/appearance.name/volume/area/faces.count/edges.count/boundingBox`; mass `BRepBody.getPhysicalProperties(LowCalculationAccuracy).mass` |
| `joints[]` | `rootComponent.allJoints` → `Joint.name`, `jointMotion.jointType` (`JointTypes`), `occurrenceOne/Two.name` (none: the root's name) |
| `mass` | `rootComponent.getPhysicalProperties(LowCalculationAccuracy)` → `volume/mass/area` |

Enum values are compared through the `adsk` package (`enums=adsk`), never as hard-coded numbers. The fakes carry the
numbers from Autodesk's reference.

## API facts verified (Autodesk Fusion API reference, November 2026 help, read 2026-12-26)

- **`Sketch.isFullyConstrained` exists.** It is a read-only Boolean, "whether the sketch is fully constrained", available
  since January 2016. https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Sketch_isFullyConstrained.htm · the
  Sketch object https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Sketch.htm
- **Low-accuracy physical properties.** The setting is the enum `CalculationAccuracy`: `LowCalculationAccuracy` = 0
  (±1 %), Medium = 1, High = 2, VeryHigh = 3. https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/CalculationAccuracy.htm
  - `Component.getPhysicalProperties(accuracy)` defaults to `LowCalculationAccuracy`: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Component_getPhysicalProperties.htm
  - `Design.physicalProperties(inputs, accuracy)` (a method, not a property; it totals several bodies): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Design_physicalProperties.htm
  - `BRepBody.physicalProperties` (a property) always uses LowCalculationAccuracy. `BRepBody.getPhysicalProperties` also
    exists, and the add-in calls it with Low explicitly: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/BRepBody_physicalProperties.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/BRepBody.htm
  - `PhysicalProperties` units: area cm², volume cm³, mass kg, density kg/cm³. It has an `accuracy` property: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/PhysicalProperties.htm
- **Internal units** are SI except length in cm: angles in radians, mass in kg. `defaultLengthUnits` is a string ("cm",
  "in", …): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/FusionUnitsManager.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/FusionUnitsManager_defaultLengthUnits.htm
- **Design:** `designType`, `designIntent`, `fusionUnitsManager`, `allParameters`, `userParameters`, `allComponents`,
  `timeline` and `rootComponent` are properties, and `physicalProperties` is a method: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/fusion_Design.htm
  - `designType` (`DesignTypes`: `DirectDesignType`, `ParametricDesignType`). The page gives no numbers, and switching
    to direct deletes the history (we never set it): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/fusion_Design_designType.htm
  - `designIntent` (`DesignIntentTypes`: Part 0, Assembly 1, Hybrid 2; January 2026) is a **preview API**, "may change",
    so the add-in reads it defensively: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Design_designIntent.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/DesignIntentTypes.htm
- **Timeline:** `count`, `item`, `markerPosition`, `timelineGroups`: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Timeline.htm
  - `TimelineObject`: `entity`, `healthState`, `index`, `isGroup`, `isRolledBack`, `isSuppressed`, `name`, `errorOrWarningMessage`: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/TimelineObject.htm
  - `FeatureHealthStates`: Healthy 0, Warning 1, Error 2, Suppressed 3, RolledBack 4, Unknown 5: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/FeatureHealthStates.htm
- **Parameters:** `Parameter` has `name`, `expression`, `value`, `unit`, `comment` and `isFavorite`: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Parameter.htm
  - `SketchDimension.parameter` is null in direct designs: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/SketchDimension.htm
- **Components and bodies:** Component (`bRepBodies`, `sketches`, `allOccurrences`, `allJoints`, `partNumber`, `material`, `getPhysicalProperties`): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Component.htm · Occurrence (`component`, `name`): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Occurrence.htm
- **Features:**
  - Extrude (`operation`, `extentOne`, `taperAngleOne`, a ModelParameter): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/ExtrudeFeature.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/ExtrudeFeature_taperAngleOne.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/DistanceExtentDefinition.htm
  - `FeatureOperations`: Join 0, Cut 1, Intersect 2, NewBody 3, NewComponent 4: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/FeatureOperations.htm
  - Revolve (`extentDefinition`; `AngleExtentDefinition.angle`): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/RevolveFeature.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/AngleExtentDefinition.htm
  - Fillet (`edgeSets`; `ConstantRadiusFilletEdgeSet.radius`, a ModelParameter): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/FilletFeature.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/ConstantRadiusFilletEdgeSet.htm
  - Chamfer (`edgeSets`; `EqualDistanceChamferEdgeSet.distance`): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/ChamferFeature.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/EqualDistanceChamferEdgeSet.htm
  - Hole (`holeDiameter`, `extentDefinition`; there is **no** `depth` property): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/HoleFeature.htm
  - Shell (`insideThickness`, `outsideThickness`): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/ShellFeature.htm
  - Patterns (`quantityOne`, `distanceOne`; `quantity`, `totalAngle`): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/RectangularPatternFeature.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/CircularPatternFeature.htm
  - Mirror (`mirrorPlane`): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/MirrorFeature.htm · Combine (`operation`): https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/CombineFeature.htm
  - `Features` (the collection) has `count` but no `item(index)`. That is why the features are taken from the timeline: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Features.htm
- **Joints:** `Joint.jointMotion`, `occurrenceOne`, `occurrenceTwo`; `JointMotion.jointType`; `JointTypes`: Rigid 0,
  Revolute 1, Slider 2, Cylindrical 3, PinSlot 4, Planar 5, Ball 6, Inferred 7: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Joint.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/JointMotion.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/JointTypes.htm
- **Document:** `isModified`, `isSaved`, `dataFile`, `name`, `version`. `DataFile.versionNumber`, and
  `DataFile.dateModified` in epoch seconds: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Document.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/DataFile.htm
- **Threads and events:** the API is used only on the main thread, and a worker hands work over with
  `Application.fireCustomEvent(eventId, additionalInfo)`. That call returns True once the event is queued, and the handler
  runs when Fusion is idle. The pieces are `registerCustomEvent`, `CustomEvent.add/remove`, `CustomEventHandler.notify`,
  `args.additionalInfo` and `unregisterCustomEvent`. No `doEvents` loops. The `'SelectCommand'` check is Autodesk's own
  snippet: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Threading_UM.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Application_fireCustomEvent.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/CustomEventSample_Sample.htm · https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Application.htm
  - `UserInterface.activeCommand` is a read-only string, the id of the running command's definition: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/UserInterface_activeCommand.htm
- **Add-ins:** the manifest has the fields `autodeskProduct` ("Fusion"), `type`, `id` (unused), `author`, `description`,
  `version`, `runOnStartup`, `supportedOS`, `editEnabled` and `iconFilename`. The functions are `run(context)` and
  `stop(context)`. The folders are Windows `%APPDATA%\Autodesk\Autodesk Fusion 360\API\AddIns` and macOS
  `~/Library/Application Support/Autodesk/Autodesk Fusion 360/API/AddIns`; a user preference can change that path:
  https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/WritingDebugging_UM.htm
- **Python 3.14** since the January 2026 release (from 3.12). A `.pyc` works only on the minor version that made it, so
  `.py` is shipped: https://blog.autodesk.io/fusion-python-upgrade-and-more/

## Assumptions and open items

1. **Bridge protocol:** see above. BRIDGE.md, when written, wins: the Companion's side should send the HMAC challenge.
2. **The line's JSON is the `fusion` part itself**, with `partial` as one of its keys. This is what `parseFusionProbe`
   reads. The partial keys are `fusion` or `fusion.<part>`, and the codes are `fusion.busy`, `fusion.timeout`,
   `fusion.too_big` and `fusion.no_design`.
3. **`until`**: a value above 10¹² is a deadline in epoch ms. Anything else is a budget in ms. Both are capped at 8 s, and
   250 ms is the least.
4. **Features come from the timeline,** so a direct design lists none, and features inside a collapsed timeline group may
   not be listed (Timeline.item may return the group; to check in real Fusion, MANUAL_TEST step 6).
5. **`health`** is `ok` for Healthy, Suppressed and RolledBack, `warning`, `error`, or `null` for Unknown.
6. **Sketch `plane`** is a construction plane's name (XY, YZ, XZ, Plane1). A sketch on a face gives `BRepFace`, the
   type's name.
7. **Root occurrences**: the root component counts 1, and a joint side with no occurrence (the root) is named after the
   root component.
8. **Not checked against real Fusion:** everything above comes from the reference pages and the fakes. MANUAL_TEST.md is
   the check, and is to be run each month (plan risk 4).
