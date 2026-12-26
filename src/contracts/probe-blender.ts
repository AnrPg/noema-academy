/* noema-academy — blender@1's probe (docs/adr/072 "Phase 5", cloud/runner/images/blender/PROBE.md): what the runner reads of
   the probe that Blender itself runs in the learner's desktop,

     /opt/blender/blender -b --factory-startup --disable-autoexec --offline-mode --python-exit-code 3 \
       --python /opt/noema/probe/blender_probe.py -- <nonce> <file.blend>…

   which opens each target .blend (load_ui=False, never saved) and lists the image files under renders/, then prints one
   line `NOEMA-PROBE <nonce> <json>`. Only the saved files are read, never the live session. parseBlenderProbe keeps of it
   what BLENDER_SHAPE names (src/contracts/probe-common.ts), so the snapshot is bounded and stable. Pure (no I/O). */
import type { Json } from './tool-task.ts';
import { probeLine, shapePaths, shaped, type Shape } from './probe-common.ts';

export const BLENDER_LIM = Object.freeze({
  files: 8,
  scenes: 20,
  objects: 200,
  materials: 200,
  collections: 200,
  modifiers: 200,
  /** the materials of one object, a material's nodes and images */
  slots: 200,
  nodes: 100,
  images: 32,
  renders: 50,
});

const modifier: Shape = {
  obj: {
    name: 'str',
    type: 'str',
    show: 'bool',
    // the main settings of the common modifiers (an allow-list; a modifier has only its own)
    levels: 'int',
    renderLevels: 'int',
    width: 'num',
    segments: 'int',
    count: 'int',
    relativeOffset: 'nums',
    thickness: 'num',
    offset: 'num',
    axes: 'bools',
    bisect: 'bools',
    operation: 'str',
    object: 'str',
    solver: 'str',
    angle: 'num',
    ratio: 'num',
  },
};

const object: Shape = {
  obj: {
    name: 'str',
    type: 'str',
    parent: 'str',
    collection: 'str',
    location: 'nums',
    rotationDeg: 'nums',
    scale: 'nums',
    dimensions: 'nums',
    hidden: 'bool',
    // the material slots in their order (slot 0 first: review P18)
    materials: { list: 'str', max: BLENDER_LIM.slots, ordered: true },
    modifiers: { list: modifier, max: BLENDER_LIM.modifiers },
    mesh: { obj: { vertices: 'int', edges: 'int', faces: 'int', uvLayers: 'int', shadeSmooth: 'bool' } },
    light: { obj: { type: 'str', energy: 'num', color: 'nums' } },
    camera: { obj: { lens: 'num', type: 'str' } },
  },
};

const material: Shape = {
  obj: {
    name: 'str',
    users: 'int',
    useNodes: 'bool',
    principled: { obj: { baseColor: 'nums', metallic: 'num', roughness: 'num', emissionStrength: 'num', alpha: 'num' } },
    nodes: { list: 'str', max: BLENDER_LIM.nodes },
    images: { list: 'str', max: BLENDER_LIM.images },
  },
};

const scene: Shape = {
  obj: {
    name: 'str',
    frameStart: 'int',
    frameEnd: 'int',
    frameCurrent: 'int',
    fps: 'num',
    camera: 'str',
    world: 'str',
    unit: { obj: { system: 'str', scaleLength: 'num', length: 'str' } },
    render: {
      obj: {
        engine: 'str',
        resolutionX: 'int',
        resolutionY: 'int',
        percentage: 'int',
        samples: 'int',
        fileFormat: 'str',
        filepath: 'str',
        colorMode: 'str',
        filmTransparent: 'bool',
      },
    },
  },
};

/** one .blend file as the probe read it (ok false: it could not be opened, error says why) */
const file: Shape = {
  obj: {
    path: 'str',
    ok: 'bool',
    error: 'str',
    savedAt: 'str',
    size: 'int',
    version: 'str',
    scenes: { list: scene, max: BLENDER_LIM.scenes, sortBy: 'name' },
    objects: { list: object, max: BLENDER_LIM.objects, sortBy: 'name' },
    materials: { list: material, max: BLENDER_LIM.materials, sortBy: 'name' },
    collections: { list: { obj: { name: 'str', objects: 'int', hidden: 'bool' } }, max: BLENDER_LIM.collections, sortBy: 'name' },
  },
};

/** blender@1's part `blender` of the snapshot: main is the first target (so paths can be short: blender.files[path=…]) */
export const BLENDER_SHAPE: Shape = {
  obj: {
    main: 'str',
    files: { list: file, max: BLENDER_LIM.files, sortBy: 'path' },
    renders: {
      list: { obj: { path: 'str', width: 'int', height: 'int', format: 'str', size: 'int', savedAt: 'str' } },
      max: BLENDER_LIM.renders,
      sortBy: 'path',
    },
  },
};

/** the key paths of blender@1's snapshot part (TOOL_CATALOG['blender@1'].paths) */
export const BLENDER_PATHS: readonly string[] = Object.freeze(shapePaths('blender', BLENDER_SHAPE));

/** what an image probe gives the snapshot: its parts by key (blender; wireshark and captures), or why it cannot be read
    (missing: no line of the nonce; twice: two such lines; unreadable: not JSON; shape: not an object) */
export type ProbeRead =
  { readonly ok: true; readonly value: { readonly [k: string]: Json } } | { readonly ok: false; readonly why: string };

/** the probe's stdout → the snapshot part `blender`, or why it cannot be read */
export function parseBlenderProbe(out: string, nonce: string): ProbeRead {
  const line = probeLine(out, nonce);
  if (!line.ok) return line;
  const v = shaped(line.value, BLENDER_SHAPE);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, why: 'shape' };
  return { ok: true, value: { blender: v } };
}
