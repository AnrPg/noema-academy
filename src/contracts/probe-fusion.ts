/* noema-academy — fusion@1's probe (docs/adr/078, docs/TOOL_TASKS.md §24): what the Companion (docs/adr/077) reads of the
   design open in the learner's own Autodesk Fusion, through our read-only add-in NoemaBridge (companion/fusion-addin/):

     the page → POST /v1/observe {program:'fusion', nonce, parts, until} → the Companion → the add-in, on Fusion's main thread

   The add-in answers ONE line `NOEMA-PROBE <nonce> <json>` (at most FUSION_LIM.bytes) and the Companion hands it back
   unparsed. parseFusionProbe keeps of it what FUSION_SHAPE names (src/contracts/probe-common.ts): unknown keys dropped, texts
   and lists cut, numbers rounded to 4 decimals, lists sorted (the timeline keeps its order). The add-in normalises the units
   first: lengths in mm, areas in mm², volumes in mm³, masses in g, angles in degrees. The same parser runs on the device and on
   the server (learn.check_tool_task with probeLine), so a task's checks and the add-in never drift apart. Pure (no I/O). */
import type { Json } from './tool-task.ts';
import { probeLine, shapePaths, shaped, type Shape } from './probe-common.ts';

export const FUSION_LIM = Object.freeze({
  /** the probe line's size at most (the Companion refuses a longer answer of the add-in; the parsers refuse it too) */
  bytes: 1024 * 1024,
  parameters: 300,
  components: 100,
  /** the bodies of all the components together (the add-in stops listing at this many) */
  bodies: 200,
  sketches: 100,
  /** the dimensions listed for one sketch */
  dimensionValues: 50,
  timeline: 500,
  features: 300,
  joints: 100,
  /** what the add-in may take on Fusion's main thread (the request's `until`, capped) */
  ms: 8_000,
});

/** why a part of the design could not be read (the snapshot's `partial`): the learner is inside a command (busy; the add-in
    never interrupts it), the time ran out (timeout), the design is too big for the part (too-big), or no design is open */
export type FusionPartialCode = 'fusion.busy' | 'fusion.timeout' | 'fusion.too_big' | 'fusion.no_design';
export const FUSION_PARTIAL_CODES: readonly FusionPartialCode[] = ['fusion.busy', 'fusion.timeout', 'fusion.too_big', 'fusion.no_design'];

const parameter: Shape = {
  obj: { name: 'str', expression: 'str', value: 'num', unit: 'str', user: 'bool', comment: 'str', favorite: 'bool' },
};

const body: Shape = {
  obj: {
    name: 'str',
    solid: 'bool',
    visible: 'bool',
    material: 'str',
    appearance: 'str',
    volume: 'num',
    area: 'num',
    mass: 'num',
    faces: 'int',
    edges: 'int',
    bbox: { obj: { x: 'num', y: 'num', z: 'num' } },
  },
};

const component: Shape = {
  obj: {
    name: 'str',
    partNumber: 'str',
    material: 'str',
    occurrences: 'int',
    bodies: { list: body, max: FUSION_LIM.bodies, sortBy: 'name' },
  },
};

const sketch: Shape = {
  obj: {
    name: 'str',
    component: 'str',
    plane: 'str',
    profiles: 'int',
    curves: 'int',
    constraints: 'int',
    dimensions: 'int',
    fullyConstrained: 'bool',
    dimensionValues: { list: { obj: { expression: 'str', value: 'num' } }, max: FUSION_LIM.dimensionValues, ordered: true },
  },
};

/** one timeline item, in the timeline's order (index 0 first) */
const timelineItem: Shape = {
  obj: { index: 'int', name: 'str', type: 'str', suppressed: 'bool', health: 'str', rolledBack: 'bool' },
};

/** the main settings of the common features (an allow-list; a feature has only its own) */
const feature: Shape = {
  obj: {
    name: 'str',
    type: 'str',
    component: 'str',
    suppressed: 'bool',
    health: 'str',
    // Extrude
    operation: 'str',
    extent: 'str',
    distance: 'num',
    distanceExpression: 'str',
    taper: 'num',
    // Revolve
    angle: 'num',
    // Fillet, Chamfer
    size: 'num',
    sizeExpression: 'str',
    // Hole
    diameter: 'num',
    depth: 'num',
    // Shell
    thickness: 'num',
    // patterns
    count: 'int',
    spacing: 'num',
    // Mirror: its plane; Combine: operation (above)
    plane: 'str',
  },
};

const joint: Shape = { obj: { name: 'str', type: 'str', occurrenceOne: 'str', occurrenceTwo: 'str' } };

/** fusion@1's part `fusion` of the snapshot */
export const FUSION_SHAPE: Shape = {
  obj: {
    app: { obj: { version: 'str', os: 'str' } },
    document: {
      obj: {
        name: 'str',
        designType: 'str',
        intent: 'str',
        units: 'str',
        modified: 'bool',
        version: 'int',
        savedAt: 'str',
      },
    },
    parameters: { list: parameter, max: FUSION_LIM.parameters, sortBy: 'name' },
    components: { list: component, max: FUSION_LIM.components, sortBy: 'name' },
    sketches: { list: sketch, max: FUSION_LIM.sketches, sortBy: 'name' },
    timeline: { list: timelineItem, max: FUSION_LIM.timeline, ordered: true },
    timelineMarker: 'int',
    features: { list: feature, max: FUSION_LIM.features, sortBy: 'name' },
    joints: { list: joint, max: FUSION_LIM.joints, sortBy: 'name' },
    mass: { obj: { volume: 'num', mass: 'num', area: 'num' } },
  },
};

/** the key paths of fusion@1's snapshot (TOOL_CATALOG['fusion@1'].paths) */
export const FUSION_PATHS: readonly string[] = Object.freeze(shapePaths('fusion', FUSION_SHAPE));

/** what the add-in's line gives: the snapshot part `fusion` and the parts it could not read (`partial`), or why the line
    cannot be read (missing: no line of the nonce; twice: two such lines; unreadable: not JSON, or cut; shape: not an object;
    too-big: over FUSION_LIM.bytes) */
export type FusionRead =
  | {
      readonly ok: true;
      readonly value: { readonly [k: string]: Json };
      readonly partial?: readonly { readonly key: string; readonly code: FusionPartialCode }[];
    }
  | { readonly ok: false; readonly why: string };

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the add-in's output → the snapshot part `fusion` and its `partial`, or why it cannot be read */
export function parseFusionProbe(out: string, nonce: string): FusionRead {
  if (out.length > FUSION_LIM.bytes) return { ok: false, why: 'too-big' };
  const line = probeLine(out, nonce);
  if (!line.ok) return line;
  const v = shaped(line.value, FUSION_SHAPE);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, why: 'shape' };
  const raw = isObj(line.value) ? line.value['partial'] : undefined;
  const partial = Array.isArray(raw)
    ? (raw as unknown[])
        .filter(
          (p): p is { key: string; code: FusionPartialCode } =>
            isObj(p) &&
            typeof p['key'] === 'string' &&
            /^fusion(?:\.[a-zA-Z]{1,40})?$/.test(p['key']) &&
            (FUSION_PARTIAL_CODES as readonly unknown[]).includes(p['code']),
        )
        .slice(0, 16)
        .map(p => ({ key: p.key, code: p.code }))
    : [];
  return { ok: true, value: { fusion: v }, ...(partial.length ? { partial } : {}) };
}
