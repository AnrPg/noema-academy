# NoemaBridge: manual test in real Autodesk Fusion (Windows 11 and macOS 15/26)

Fusion cannot run in CI (it supports Windows and macOS only), so this test is done by hand. Run it before a release, and
once a month after Fusion's monthly update (plan phase 6 §9 "Manual", risk 4). Write the results in the table at the end.

## You need

- Autodesk Fusion, signed in with your own licence (Personal Use, Education or commercial), updated to the current
  release. Note its version (Help › About) and its Python (step 3).
- Python 3.10 or newer on the same computer, to run `fakes/fake_companion.py`. It stands in for the Companion until the
  Companion's own build exists. With the Companion, use its install button instead (step 1b) and skip step 2.
- This repository's `companion/fusion-addin/` folder.

## 1. Install the add-in

a. **By hand:** copy the folder `companion/fusion-addin/NoemaBridge/` (the `.py` files and `NoemaBridge.manifest` only;
   no `__pycache__`, no `bridge.json`) into Fusion's add-in folder:
   - Windows: `%APPDATA%\Autodesk\Autodesk Fusion 360\API\AddIns\NoemaBridge\`
   - macOS: `~/Library/Application Support/Autodesk/Autodesk Fusion 360/API/AddIns/NoemaBridge/`
   - If Fusion does not list it in step 3, look for the newer `…/Autodesk Fusion/API/AddIns` folder and use that one.
     Write down which one Fusion reads (the Companion's detection depends on it, plan §3a).

b. **With the Companion:** press "Install the Fusion add-in" in the Companion's own window, and agree in the consent dialog.
   Check that the folder above now holds the add-in and `bridge.json`. On macOS, `ls -l` must show
   `-rw-------` for `bridge.json`.

## 2. Start the stand-in Companion (skip with the real Companion)

In a terminal:

```
python3 companion/fusion-addin/fakes/fake_companion.py --addin-dir "<the NoemaBridge folder of step 1>"
```

It writes `bridge.json` with a fresh secret and waits on `127.0.0.1:47617`. On Windows, a firewall prompt must **not**
appear, because the listener is loopback only. If one does appear, write it down; it is a bug.

## 3. Start the add-in in Fusion

- Restart Fusion, or open **Utilities › Add-Ins › Scripts and Add-Ins** (Shift+S), choose the **Add-Ins** tab, select
  **NoemaBridge** and press **Run**. Tick **Run on Startup** if it is not ticked already (the manifest asks for it).
- Expected: the terminal prints `add-in connected: {'hello': 'fusion', 'v': 1, 'fusion': '<Fusion's version>', …}` within
  about 30 s of the add-in's start.
- The Text Commands window (View › Show Text Commands) shows `NoemaBridge: started (Fusion …, Python 3.14.x)`. Write down
  the Python version.
- With the real Companion: the Companion shows Fusion as connected.

## 4. The bracket example: a snapshot of the open design

1. In Fusion, make a new design (or open your copy of the example's bracket) and build the bracket of
   `tools/activities_examples/fusion-first-bracket/`. The fixture `fakes/bracket-snapshot.json` describes it (and
   `tests/fixtures/fusion/first-bracket.json` is its copy): user parameters `width` 40 mm and `thickness` 5 mm; Base on XY
   (a 60 mm × `width` rectangle, fully constrained); Extrude1 (new body, `thickness`); Fillet1 (2 mm, the four vertical
   edges); HolePoint on the top face; Hole1 (Ø 6 mm, extent All). Material: Steel. Save it.
2. In the terminal, press **Enter**. Expected:
   - an answer in well under 8 s (write down the time), `nonce ok`, `partial None`;
   - `snapshot-1.json` with the keys app, components, document, features, joints, mass, parameters, sketches, timeline,
     timelineMarker;
   - compared with `fakes/bracket-snapshot.json`: the same user parameters, values and expressions, with lengths in mm
     even if the design's units are inches (try it); `Base.fullyConstrained: true`; the same timeline types in the same
     order; the feature settings (Extrude1 `distance: 5`, `distanceExpression: "thickness"`; Fillet1 `size: 2`; Hole1
     `diameter: 6`, `extent: "throughAll"`); the body's `volume` ≈ 11 841 mm³ and `mass` ≈ 93 g (±1 %, low accuracy),
     `bbox` 60 × 40 × 5 (axis order as in your design). The model parameters' names (d1, d2…), the area and the
     face/edge counts may differ from the fake; just write them down.
   - `document.name` is your document's name with its version ("Bracket v1"), `modified: false`, `version` = the cloud
     version, `savedAt` = the time of the save (UTC).
3. Change `width` to 45 mm and **do not save**. Press Enter. Expected: the new values, and `modified: true`.
4. Undo (Ctrl+Z / Cmd+Z). Check that undo still works and that **no undo entry was added by the add-in**: the
   Edit › Undo list shows only your own steps.
5. Type `parameters,sketches` and press Enter. Expected: only `app`, `parameters` and `sketches`.

## 5. Never interrupt the learner

1. Start **Extrude** (E) and leave its dialog open. Press Enter in the terminal. Expected: an answer at once with
   `partial: [{"key":"fusion","code":"fusion.busy"}]` and nothing else of the design. The Extrude dialog is still open
   and unchanged.
2. Open a modal dialog (Preferences) and press Enter. Expected: within the time box (8 s), `partial` is
   `[{"key":"fusion","code":"fusion.timeout"}]`. Close the dialog: Fusion carries on normally, with no error in Text
   Commands.
3. Drag the timeline marker back two steps, then press Enter. Expected: those items show `rolledBack: true` and
   `timelineMarker` is smaller. Fusion does not move the marker.

## 6. Other designs

- **Direct design:** in a new design, choose "Do not capture design history" (Direct). Expected: `designType: "direct"`,
  `timeline: []`, `features: []`, dimension expressions `null`. No error.
- **Timeline group:** group three features of the bracket (select them in the timeline › Group). Expected: write down
  whether `timeline` lists the group (`type: "TimelineGroup"`), its items, or both, and whether `features` still lists all
  five (README open item 4).
- **Assembly:** a design with two components and a revolute joint. Expected: `joints[0].type: "revolute"`, the two
  occurrence names, `document.intent: "assembly"` (or `null` if this Fusion lacks the preview API; write it down).
- **No design:** switch to a Drawing or the Manufacture workspace of a non-design document, or close every document.
  Expected: `partial: [{"key":"fusion","code":"fusion.no_design"}]`.
- **Big design (measure, plan §9):** a design with about 200 bodies (a rectangular pattern of 20 × 10 bodies). Expected:
  an answer within 8 s; write down the time. Note whether Fusion stuttered. Over 50 bodies, `mass` is `null` for each
  body, and `partial` lists `fusion.mass`.

## 7. Security checks

- `bridge.json` with a wrong secret (edit one character, restart the add-in): the terminal (or the Companion) refuses it.
  The secret never appears in the terminal's output (HMAC handshake only).
- Stop the stand-in Companion, start another program on the port (for example `python3 -m http.server 47617 --bind
  127.0.0.1`), and restart the add-in. Expected: the add-in connects, gets no challenge, hangs up, and retries
  every 30 s at most. Fusion is unaffected and the secret is never sent.
- `netstat -an` (Windows) or `lsof -iTCP -sTCP:LISTEN` (macOS): Fusion holds **no listening socket** for the add-in.

## 8. Stop and uninstall

- In Scripts and Add-Ins, **Stop** NoemaBridge. Expected: the terminal sees the connection close. Text Commands show no
  error. Run it again: it reconnects.
- Quit Fusion while connected. Expected: Fusion quits promptly (the worker is a daemon thread).
- Delete the `NoemaBridge` folder. Fusion no longer lists it after a restart.

## Results

| Date | OS | Fusion version | Python | Folder Fusion read | Bracket time (ms) | 200 bodies (ms) | Pass? | Notes |
|---|---|---|---|---|---|---|---|---|
| | Windows 11 | | | | | | | |
| | macOS 15 / 26 | | | | | | | |
