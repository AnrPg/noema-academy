# The Blender probe (`/opt/noema/probe/blender`)

What a `blender@1` check reads from the learner's desktop (plan phase 5 §2c). The parser is `parseBlenderProbe` in
`src/contracts/probe-blender.ts`; the recorded outputs `tests/fixtures/blender/probe-starter.json` and `probe-done.json`
(nonce `fixture-nonce-0001`, made by `tools/make_blender_fixtures.py`) are this shape.

## Call

```
/opt/noema/probe/blender <nonce> <file.blend>...
```

- Run by `Workspaces.exec` as 65532 in the learner's home (the working folder; the paths are relative to it).
- `<nonce>`: `[A-Za-z0-9_-]{8,128}`. Targets: home-relative paths, at most 8 are read (more are ignored). The first is
  `main`. A path that is absolute, has a `..` segment or resolves outside the home is an entry with `error: "outside-home"`.
- Phase 5, review 1: no target at all is allowed (the probe prints `main: null` and no files, and still lists the renders);
  a .blend over 128 MB is an entry with `error: "too-big"` without being opened; Blender runs under `ulimit -v 2097152` and
  `nice -n 10`, so one large scene cannot take the desktop's memory or CPU from the learner's session.
- Phase 5, review 2 (Q4): a small compressed .blend can expand past the 2 GB (`tests/fixtures/blender/expands.blend`: about
  190 KB on disk, 150 million vertices, 1.8 GB open) and stop the probe's Blender. When Blender fails with files named, the
  probe opens each file alone (while it is within 20 s of its start), then runs once more with the ones that failed alone
  left out (`NOEMA_PROBE_SKIP=<index>=<error>,…`): each of those is an entry with `error: "too-big"` (Blender ran out of
  memory: "Malloc returns null" and the like in its log), `"unreadable"` (it failed otherwise) or `"noTime"` (no time was
  left to try it alone), with its `savedAt` and `size`; the other files are read as usual and the exit is 0. Measured
  under gVisor beside the learner's live Blender: `done-mug.blend expands.blend` answers in about 4.3 s, and the live
  Blender keeps running.
- It runs `/opt/blender/blender -b --factory-startup --disable-autoexec --offline-mode --python-exit-code 3 --python
  /opt/noema/probe/blender_probe.py -- <nonce> <file.blend>...` with a HOME of its own under /tmp (deleted after), so the
  learner's home is left as it was (the image test mounts it read-only). Each file is opened with
  `wm.open_mainfile(load_ui=False, use_scripts=False)` and never saved. Only the saved file is read, never the live session.
- stdout: exactly one line, `NOEMA-PROBE <nonce> <json>\n`. Blender's own output goes to /dev/null (the probe writes to fd 3).
- Exit: 0 the line was printed (an unreadable file is an entry with `ok: false`, not a failure); 2 bad arguments (no line);
  3 the probe failed (no line; the last 2000 bytes of Blender's stderr on stderr).
- Time (gVisor, 3 CPUs): about 1.5–2 s for the two small fixtures, most of it Blender's start.

## JSON

The probe already sorts lists (by `name`, renders and files by `path`), caps them and rounds numbers to 4 decimals; the
parser bounds it again. Blender's identifiers are kept as they are (`"MESH"`, `"CYCLES"`, `"PNG"`, `"SUBSURF"`).
A value that does not apply is `null`.

```jsonc
{
  "main": "done-mug.blend",                 // the first target, as given
  "files": [                                // the targets in argv order, at most 8
    {
      "path": "done-mug.blend",
      "savedAt": "2026-12-24T22:42:19Z",    // mtime, UTC, seconds; null when missing
      "size": 114594,                       // bytes; null when missing
      "version": "5.2",                     // the Blender version that saved it (major.minor); null unless ok
      "ok": true,
      "error": null,                        // null | "missing" | "not-a-file" | "outside-home" | "too-big" (> 128 MB) | "unreadable"
      // the rest only when ok:
      "scenes": [{                          // ≤ 20
        "name": "Scene", "frameStart": 1, "frameEnd": 250, "frameCurrent": 1,
        "fps": 24.0,                        // fps / fps_base
        "camera": "Camera", "world": "World",   // names or null
        "unit": { "system": "METRIC", "scaleLength": 1.0, "length": "METERS" },
        "render": {
          "engine": "CYCLES",               // BLENDER_EEVEE | BLENDER_WORKBENCH | CYCLES
          "resolutionX": 640, "resolutionY": 360, "percentage": 100,
          "samples": 16,                    // cycles.samples (Cycles), eevee.taa_render_samples (EEVEE), null (Workbench)
          "fileFormat": "PNG", "filepath": "//renders/mug.png", "colorMode": "RGBA", "filmTransparent": true
        }
      }],
      "objects": [{                         // ≤ 200
        "name": "Mug", "type": "MESH",
        "parent": null,                     // name or null
        "collection": "Collection",         // the first of its collections by name, or null
        "location": [0, 0, 0.5],
        "rotationDeg": [0, 0, 0],           // matrix_basis as XYZ Euler, degrees (also for quaternion objects)
        "scale": [1, 1, 1],
        "dimensions": [0.8, 0.8, 1.0],      // Object.dimensions as stored (the base mesh, modifiers not evaluated)
        "hidden": false,                    // hidden in the view layer (eye) or disabled in viewports
        "materials": ["Glaze"],             // slot order; an empty slot is null; ≤ 200
        "modifiers": [                      // stack order; ≤ 200
          { "name": "Solidify", "type": "SOLIDIFY", "show": true, "thickness": 0.05, "offset": -1.0 },
          { "name": "Subdivision", "type": "SUBSURF", "show": true, "levels": 2, "renderLevels": 2 }
        ],
        "mesh": { "vertices": 64, "edges": 96, "faces": 33, "uvLayers": 1, "shadeSmooth": true }
        // a LIGHT has "light": { "type": "POINT", "energy": 1000.0, "color": [1, 1, 1] }
        // a CAMERA has "camera": { "lens": 50.0, "type": "PERSP" }
      }],
      "materials": [{                       // every material in the file, used or not (users 0); ≤ 200
        "name": "Glaze", "users": 2,
        "useNodes": true,                   // Blender 5: true whenever the material has a node tree
        "principled": {                     // the Principled BSDF that feeds the active Material Output, else the first
                                            // by name; null when there is none. A linked input is null.
          "baseColor": [0.8, 0.05, 0.05, 1.0], "metallic": 0.0, "roughness": 0.3, "emissionStrength": 0.0, "alpha": 1.0
        },
        "nodes": ["BSDF_PRINCIPLED", "OUTPUT_MATERIAL"],   // node.type of every node, sorted, duplicates kept
        "images": []                        // names of the images of Image Texture nodes, sorted, unique
      }],
      "collections": [{ "name": "Collection", "objects": 4, "hidden": false }]   // objects: how many; hidden: hide_viewport; ≤ 200
    }
  ],
  "renders": [                              // image files under ~/renders/ (3 levels deep, no symlinks), by path; ≤ 50
    { "path": "renders/mug.png", "width": 640, "height": 360, "format": "PNG", "size": 70515, "savedAt": "2026-12-24T22:42:19Z" }
  ]
}
```

Modifier settings (an allow-list; each modifier has only its own keys):

| type | keys |
|---|---|
| SUBSURF | `levels`, `renderLevels` |
| BEVEL | `width`, `segments`, `angle` (angle limit, degrees) |
| ARRAY | `count`, `relativeOffset` ([x, y, z]) |
| SOLIDIFY | `thickness`, `offset` |
| MIRROR | `axes` ([x, y, z] booleans), `bisect` ([x, y, z] booleans) |
| BOOLEAN | `operation`, `object` (name or null), `solver` |
| DECIMATE | `ratio` |

Render image formats, read from the file's own header (not its extension, except TGA): `PNG`, `JPEG`, `OPEN_EXR`,
`BMP`, `WEBP`, `TIFF`, `HDR`, `TARGA`; an unknown one has `format`, `width` and `height` null.
