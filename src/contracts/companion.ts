/* noema-academy — the Noema Companion's local API, version 1 (docs/adr/083, docs/TOOL_TASKS.md §23): the shapes, limits and
   pure readers that the page (src/adapters/companion-http), the memory Companion (src/adapters/memory/companion.ts) and the
   Companion itself (companion/src-tauri, Rust, which mirrors this module) share. CI compares the JSON schema of this module
   (companionSchema below) with the one the Rust side emits (schema.rs), so the two never drift apart.

   The Companion is a small app on the learner's own computer. It runs the fixed, read-only probes of the programs there
   (Blender's probe file, our Fusion add-in NoemaBridge) and answers the probe's one line `NOEMA-PROBE <nonce> <json>`
   unparsed: the page parses it with the same parsers as the server (src/contracts/probe-blender.ts, probe-fusion.ts).

     GET    /v1/hello?nonce=…&accountTag=… no token  {app, api, version, os, paired, key, sig}  (signed: companionHelloMessage)
     POST   /v1/pair/start                no token   {deviceLabel?} → {pairingId, expiresAt}   (the Companion shows a 6-digit code)
     POST   /v1/pair/finish               the code   {pairingId, code, accountTag} → {token}   (shown once)
     DELETE /v1/pair                      token      forgets this origin's and account's token on both sides
     GET    /v1/programs                  token      [{id, found, version?, label?, bridge?}]
     POST   /v1/programs/fusion/addin     token      asks the learner, in the Companion, to install NoemaBridge → {state}
     GET    /v1/grants                    token      [{id, purpose, label}]
     POST   /v1/grants                    token      {purpose, suggest?} → {state:'pending'} (the native folder picker)
     POST   /v1/observe                   token      LocalProbeRequest → {line}
     POST   /v1/files                     token      LocalFileRequest → {} (a published blob, sha256 checked, into the grant)
     POST   /v1/open                      token      LocalOpenRequest → {}
     GET    /v1/events?after=<seq>        token      [CompanionEvent]

   Every answer is JSON; a refusal is {error: {code, message}} with one of COMPANION_WIRE_ERRORS and its status. The token
   goes in `Authorization: Bearer <token>`; the browser's `Origin` must be one of COMPANION_ORIGINS (exact), the `Host` one of
   the loopback names with the Companion's port (else 421: DNS rebinding). Pure (no I/O). */
import { fromBase64, sha256Hex } from '../kernel/bytes.ts';
import { NoemaError } from '../kernel/errors.ts';
import { parseBlenderProbe } from './probe-blender.ts';
import { FUSION_LIM, parseFusionProbe } from './probe-fusion.ts';
import type { Json } from './tool-task.ts';
import { SHA256_RE, WORKSPACE_IMAGES, WORKSPACE_LIM, WORKSPACE_PATH_RE } from './workspaces.ts';

/** the app's id in /v1/hello (the product's name in the UI waits for the owner: O1 of the phase 6 plan) */
export const COMPANION_APP = 'noema-companion';
/** the local API's version: an answer of another major is `outdated` (the page or the Companion is older) */
export const COMPANION_API = 1;
/** the loopback ports the Companion binds, in the order the page tries them (127.0.0.1 and [::1] only, never 0.0.0.0) */
export const COMPANION_PORTS: readonly number[] = Object.freeze([47613, 47614, 47615, 47616]);
/** the custom URL scheme: it only brings the Companion's window forward (noema-companion://pair?pairingId=…), never data */
export const COMPANION_SCHEME = 'noema-companion';
/** the sites the Companion answers (exact match of the Origin header); a debug build adds COMPANION_DEBUG_ORIGIN_RE */
export const COMPANION_ORIGINS: readonly string[] = Object.freeze(['https://noema.anr.4kq.net', 'https://noema-staging.anr.4kq.net']);
export const COMPANION_DEBUG_ORIGIN_RE = /^http:\/\/(?:localhost|127\.0\.0\.1):[0-9]{1,5}$/;
/** the Host headers the Companion takes (with its own port): anything else is a DNS rebinding and gets 421 */
export const COMPANION_HOST_RE = /^(?:127\.0\.0\.1|\[::1\]|localhost):([0-9]{1,5})$/;

export const COMPANION_LIM = Object.freeze({
  /** a request's body at most */
  bodyBytes: 64 * 1024,
  /** a probe line at most: Fusion's add-in (1 MB); Blender's probe has the phase 5 cap (WORKSPACE_IMAGES.blender) */
  lineBytes: FUSION_LIM.bytes,
  blenderLineBytes: WORKSPACE_IMAGES['blender']?.probe?.bytes ?? 512 * 1024,
  /** what one observation may take: Fusion's main thread (≤ 8 s), Blender's run (30 s) */
  fusionMs: FUSION_LIM.ms,
  blenderMs: 30_000,
  /** what one observation may take, at least: the Companion clamps `ms` to probeMinMs..the program's (companionProbeMs) */
  probeMinMs: 1_000,
  /** how much longer than Fusion's time box (the bridge's `until`, a budget in ms: companion/BRIDGE.md) the Companion waits */
  bridgeSlackMs: 1_500,
  /** the pairing code: digits, tries, how long a pairing id lives */
  pairCodeDigits: 6,
  pairTries: 5,
  pairMs: 120_000,
  /** rates of the Companion: calls per token and minute, pairings per hour */
  callsPerMinute: 60,
  pairsPerHour: 10,
  /** a pairing token: 32 random bytes in base64url */
  tokenBytes: 32,
  deviceLabel: 64,
  purpose: 64,
  label: 200,
  grants: 32,
  /** the events one answer of /v1/events holds at most */
  events: 100,
  /** the targets of one observation (as a workspace task's probe targets) */
  targets: WORKSPACE_LIM.probeTargets,
  pathChars: WORKSPACE_LIM.pathChars,
  /** a starting file the Companion downloads (as a workspace blob) */
  blobBytes: WORKSPACE_LIM.blobBytes,
  /** how long the page waits for a call that runs no probe, and for /v1/hello on one port */
  callMs: 10_000,
  helloMs: 1_500,
  /** how long the gateway keeps the Companion's status (available() is synchronous) */
  statusCacheMs: 10_000,
  /** a published task's probe line kept offline and re-graded by the server when online: its age at most */
  offlineLineMs: 7 * 24 * 60 * 60_000,
});

/** learn.check_tool_task's own body limit (docs/adr/029): a probe line of COMPANION_LIM.lineBytes, every character escaped
    (×2), the task's checks and the rest with a margin */
export const CHECK_BODY_BYTES = 3 * 1024 * 1024;

/** the programs the Companion drives (phase 6: Fusion through our add-in, Blender by its probe file) */
export type LocalProgramId = 'fusion' | 'blender';
export const LOCAL_PROGRAM_IDS: readonly LocalProgramId[] = ['fusion', 'blender'];
/** the systems a local program runs on (TOOL_CATALOG local.os) */
export type LocalOs = 'windows' | 'mac' | 'linux';
export const LOCAL_OSES: readonly LocalOs[] = ['windows', 'mac', 'linux'];
/** Fusion's add-in: connected to the Companion now, installed but not connected (Fusion closed, or not restarted since the
    install), absent, or older than the Companion's */
export type BridgeState = 'connected' | 'installed' | 'absent' | 'outdated';
export const BRIDGE_STATES: readonly BridgeState[] = ['connected', 'installed', 'absent', 'outdated'];
/** the oldest local Blender whose probe the Companion runs (O6 of the phase 6 plan: 4.2 LTS) */
export const MIN_LOCAL_BLENDER = '4.2';

/** /v1/hello: who answers (no user data, no path). Asked with a fresh `nonce` (32 hex), the Companion signs its answer with
    its own Ed25519 key, made at its first start (review C4): `sig` covers companionHelloMessage — the page's nonce, the
    origin, the port the Companion listens on and the fields here — so a program squatting a Companion port can neither answer
    as the Companion (no key) nor relay the real one from another port (the port is signed). A page that paired pins the
    key and sends its token only to a port that signed with it; at the first pairing the learner compares
    companionKeyFingerprint(key) on the page with the one in the Helper's pairing dialog */
export interface CompanionHello {
  readonly app: typeof COMPANION_APP;
  readonly api: number;
  readonly version: string;
  readonly os?: LocalOs;
  /** is this origin, with the query's accountTag, paired */
  readonly paired: boolean;
  /** the Companion's Ed25519 public key, base64url (43 characters) */
  readonly key?: string;
  /** its signature of companionHelloMessage, base64url (86 characters); only when the query had a nonce */
  readonly sig?: string;
}

/** a program on the learner's computer as /v1/programs lists it: never its full path (`label` is what the learner may be
    shown, such as "Blender 4.2 in Applications") */
export interface LocalProgram {
  readonly id: LocalProgramId;
  readonly found: boolean;
  readonly version?: string;
  readonly label?: string;
  /** Fusion only: its add-in */
  readonly bridge?: BridgeState;
}

/** a folder the learner picked in the Companion's native dialog (a grant): the Companion reads and writes only inside one */
export interface CompanionGrant {
  readonly id: string;
  /** why it was asked (the page's words: "tasks", "blender") */
  readonly purpose: string;
  /** how it may be shown ("~/Noema") */
  readonly label: string;
}

/** POST /v1/observe: run the program's fixed probe. Fusion reads the design open in Fusion (no targets, no grant); Blender
    opens the targets, relative to the task folder `<grant>/<folder>`, with NOEMA_PROBE_HOME set to it (so the line's paths are
    task-folder-relative, as a workspace's are home-relative) */
export interface LocalProbeRequest {
  readonly program: LocalProgramId;
  /** the server's (learn.tool_nonce, a published task) or the page's random one: 32 hex */
  readonly nonce: string;
  /** the snapshot's top-level keys the checks read (none: all) */
  readonly parts?: readonly string[];
  readonly targets?: readonly string[];
  readonly grant?: string;
  /** the task folder inside the grant: "<subject>/<activity folder>" (localTaskFolder) */
  readonly folder?: string;
  /** how long it may take, in ms (capped by the program's: COMPANION_LIM.fusionMs, blenderMs) */
  readonly ms: number;
}
export interface LocalProbeAnswer {
  /** the probe's output, unparsed (one line `NOEMA-PROBE <nonce> <json>`) */
  readonly line: string;
}

/** POST /v1/files: download a PUBLISHED starting file (<NOEMA_PACKS_URL>/<publisher>/<subject>/tool-files/<sha256>; the host
    is fixed in the Companion's build) into `<grant>/<folder>/<path>`; a file there already stays unless `replace` */
export interface LocalFileRequest {
  readonly grant: string;
  readonly folder: string;
  readonly path: string;
  readonly publisher: string;
  readonly subject: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly replace?: boolean;
}

/** POST /v1/open: open a file of the task folder in the program (Blender: `blender <file>`; Fusion: phase 6b) */
export interface LocalOpenRequest {
  readonly program: LocalProgramId;
  readonly grant: string;
  readonly folder: string;
  readonly path: string;
}

/** what /v1/events tells, in order (`seq` grows by one): the learner's answer in the Companion's window (consent: install the
    add-in, pick a folder), an add-in that connected or left, a grant made, this pairing ended, an update ready */
export type CompanionEvent =
  | {
      readonly seq: number;
      readonly at: number;
      readonly kind: 'consent';
      readonly about: 'addin' | 'grant';
      /** failed: the learner allowed it, and it could not be done (the add-in's folder held open by Fusion: close Fusion
          and try again) */
      readonly outcome: 'allowed' | 'denied' | 'failed';
      readonly grant?: CompanionGrant;
    }
  | { readonly seq: number; readonly at: number; readonly kind: 'bridge'; readonly program: LocalProgramId; readonly state: BridgeState }
  | { readonly seq: number; readonly at: number; readonly kind: 'unpaired' }
  | { readonly seq: number; readonly at: number; readonly kind: 'update'; readonly version: string };
export const COMPANION_EVENT_KINDS: readonly CompanionEvent['kind'][] = ['consent', 'bridge', 'unpaired', 'update'];

/** the Companion's refusals: {error: {code, message}} with this status */
export const COMPANION_WIRE_ERRORS = Object.freeze({
  /** the Origin is not one of the Companion's sites (no CORS headers either) */
  origin: 403,
  /** the Host is not a loopback name with the Companion's port (DNS rebinding) */
  host: 421,
  /** no token, or one the Companion does not know (never paired, or unpaired) */
  unpaired: 401,
  /** a wrong pairing code (`left`: tries left) */
  pair_code: 400,
  /** the pairing id is unknown, expired (2 min) or locked (5 wrong codes) */
  pair_expired: 410,
  /** too many calls (60 a minute per token) or pairings (10 an hour) */
  rate: 429,
  too_large: 413,
  bad_request: 400,
  /** the learner said no in the Companion's window */
  denied: 403,
  /** a path that leaves its grant (after `..` and links are resolved), or a grant that is not there */
  outside_grant: 403,
  /** the file (or the task folder) to open or read is not there: the learner can put it there (phase 6 review 2, D6) */
  not_found: 404,
  no_grant: 404,
  program_missing: 404,
  /** Fusion's add-in is not connected */
  bridge_missing: 409,
  /** one probe at a time per program */
  busy: 409,
  timeout: 504,
  /** a download whose sha256 or size is not the pack's (nothing is left behind) */
  sha256: 422,
  /** a file there already (send replace) */
  exists: 409,
  /** the program's probe failed (exit, no line) */
  probe: 502,
  /** the Companion cannot do this (a build without the packs host; opening a file in Fusion waits for phase 6b) */
  unsupported: 501,
  /** the packs host did not give the file (the network, an HTTP status) */
  unavailable: 502,
  /** anything else that went wrong inside the Companion */
  internal: 500,
} as const);
export type CompanionWireCode = keyof typeof COMPANION_WIRE_ERRORS;

/* ---------- ids and names ---------- */

/** a pairing token: 32 bytes in base64url */
export const COMPANION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const PAIRING_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
export const PAIR_CODE_RE = /^[0-9]{6}$/;
export const GRANT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** the probe's nonce (as the runner's: 32 hex) */
export const LOCAL_NONCE_RE = /^[0-9a-f]{32}$/;
/** the Companion's Ed25519 public key and a signature, base64url without padding (32 and 64 bytes) */
export const COMPANION_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
export const COMPANION_SIG_RE = /^[A-Za-z0-9_-]{86}$/;
/** the first line of the text a hello's signature covers (a change of the text changes it) */
export const COMPANION_HELLO_DOMAIN = 'noema-companion/1 hello';
/** the starting files /v1/files writes (a page cannot make the Companion write a script, a shortcut or an app: review C16):
    Blender's scenes and textures, meshes and scenes with their side files (.mtl, .bin), Fusion and CAD exchange files, vector
    drawings, data. Every local program's `blobExtensions` is here (review D2), and a pack's local.blobs may name only these. */
export const COMPANION_FILE_EXTS: readonly string[] = Object.freeze([
  'blend',
  'png',
  'jpg',
  'jpeg',
  'exr',
  'hdr',
  'tif',
  'tiff',
  'webp',
  'tga',
  'obj',
  'mtl',
  'fbx',
  'stl',
  'ply',
  'glb',
  'gltf',
  'bin',
  'dae',
  'abc',
  'usd',
  'usda',
  'usdc',
  'usdz',
  '3mf',
  'f3d',
  'f3z',
  'step',
  'stp',
  'iges',
  'igs',
  'dxf',
  'svg',
  'txt',
  'csv',
  'json',
]);
/** the purposes a page asks a folder for (POST /v1/grants): the Helper's window translates each one
    (helper.grant.purpose.<purpose>), so the list is one, here, and CI compares it with the Helper's (x-grant-purposes;
    phase 6 review 1 C14, review 2 D13). blender-tasks: the folder of the Blender tasks of every course */
export const COMPANION_GRANT_PURPOSES: readonly string[] = Object.freeze(['blender-tasks']);
/** pairings of one site and account (its browsers and profiles) the Helper keeps at most: past it, the one used least
    recently goes; and pairings that may wait per site (a third replaces the oldest). The Rust Helper's limits.rs
    (PAIRS_PER_ACCOUNT, PAIR_PENDING_PER_ORIGIN) say the same (phase 6 review 1 C18, review 2 D11) */
export const COMPANION_PAIRS_PER_ACCOUNT = 4;
export const COMPANION_PAIRS_PENDING_PER_ORIGIN = 2;
/** the account's tag the Companion keeps (never an e-mail or the account id): companionAccountTag */
export const ACCOUNT_TAG_RE = /^[0-9a-f]{64}$/;
const VERSION_RE = /^[0-9A-Za-z.+-]{1,40}$/;
/** a publisher's id (a published pack's: its owner's UUID); the page names a published course by it (review 2, D13) */
export const PUBLISHER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SUBJECT_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
const PART_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

/** the tag of a Noema account for the Companion: a hash of the account id with the site's origin, so the Companion keeps
    grants per account without learning who it is */
export const companionAccountTag = (account: string, origin: string): string => sha256Hex(`noema-companion|${origin}|${account}`);

/** the name a page keeps its pairing token under in DeviceSecrets */
export const companionSecretName = (account: string, origin: string): string => `${account}|companion:${origin}`;

/** the text a hello's `sig` covers: one field per line (os "-" when absent); the port is the one the page called */
export const companionHelloMessage = (
  h: Pick<CompanionHello, 'app' | 'api' | 'version' | 'os' | 'paired'>,
  origin: string,
  port: number,
  nonce: string,
): string =>
  [COMPANION_HELLO_DOMAIN, origin, String(port), nonce, h.app, String(h.api), h.version, h.os ?? '-', String(h.paired)].join('\n');

/** base64url (no padding) → bytes, or null */
export function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return fromBase64(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
}

/** the first line of the text companionTokenCheck hashes (the Helper's token.rs TOKEN_CHECK_DOMAIN; x-token-check-domain) */
export const COMPANION_TOKEN_CHECK_DOMAIN = 'noema-companion/1 token-check';
/** what a page sends as hello's `tokenCheck` to ask about ITS OWN pairing (phase 6 review 1 C18): hex(SHA-256(domain + "\n"
    + hex(SHA-256(token)))). The Helper makes it from the hash it keeps; it lets no one call the API, so it may go to a port
    before the hello's signature is checked. */
export const companionTokenCheck = (token: string): string => sha256Hex(`${COMPANION_TOKEN_CHECK_DOMAIN}\n${sha256Hex(token)}`);

/** what the learner compares on the page and in the Helper's pairing dialog: the first 8 bytes of the SHA-256 of the raw
    public key, as 4 groups of 4 upper-case hex digits ("3F2A 91C0 7B1E 0D44"); null when the key is not one */
export function companionKeyFingerprint(key: string): string | null {
  const raw = COMPANION_KEY_RE.test(key) ? fromBase64Url(key) : null;
  if (!raw || raw.length !== 32) return null;
  const h = sha256Hex(raw).slice(0, 16).toUpperCase();
  return [0, 4, 8, 12].map(i => h.slice(i, i + 4)).join(' ');
}

/** does /v1/files write a file of this name (its extension is one of COMPANION_FILE_EXTS, case-insensitive) */
export function companionFileExtOk(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && COMPANION_FILE_EXTS.includes(name.slice(dot + 1).toLowerCase());
}

/** the task folder inside a grant: "<subject>/<folder or activity id>" */
export const localTaskFolder = (subject: string, activity: string, folder?: string): string => `${subject}/${folder ?? activity}`;

const safePath = (p: unknown): p is string =>
  typeof p === 'string' && p.length > 0 && p.length <= COMPANION_LIM.pathChars && WORKSPACE_PATH_RE.test(p) && !p.startsWith('-');

/** is the origin one the Companion answers (debug: a local test page too) */
export const companionOriginAllowed = (origin: string, debug = false): boolean =>
  COMPANION_ORIGINS.includes(origin) || (debug && COMPANION_DEBUG_ORIGIN_RE.test(origin));

/** the port of a Host header the Companion takes, or null (any other name: 421) */
export function companionHostPort(host: string): number | null {
  const m = COMPANION_HOST_RE.exec(host);
  if (!m) return null;
  const port = Number(m[1]);
  return COMPANION_PORTS.includes(port) ? port : null;
}

/* ---------- requests: the problems (null: none) ---------- */

/** why a pairing's finish is refused before the code is looked at */
export function pairFinishProblem(v: unknown): string | null {
  if (!isObj(v)) return 'the body is {pairingId, code, accountTag}';
  if (!(typeof v.pairingId === 'string' && PAIRING_ID_RE.test(v.pairingId))) return 'pairingId';
  if (!(typeof v.code === 'string' && PAIR_CODE_RE.test(v.code))) return 'the code is 6 digits';
  if (!(typeof v.accountTag === 'string' && ACCOUNT_TAG_RE.test(v.accountTag))) return 'accountTag';
  return null;
}

/** why an observation is refused before it runs */
export function localProbeRequestProblem(v: unknown): string | null {
  if (!isObj(v)) return 'the body is {program, nonce, ms, …}';
  for (const k of Object.keys(v))
    if (!['program', 'nonce', 'parts', 'targets', 'grant', 'folder', 'ms'].includes(k)) return `unknown field ${k}`;
  if (!(LOCAL_PROGRAM_IDS as readonly unknown[]).includes(v.program)) return `program is one of ${LOCAL_PROGRAM_IDS.join(', ')}`;
  if (!(typeof v.nonce === 'string' && LOCAL_NONCE_RE.test(v.nonce))) return 'the nonce is 32 hex';
  if (!(typeof v.ms === 'number' && Number.isInteger(v.ms) && v.ms > 0)) return 'ms is a whole number of milliseconds';
  if (
    v.parts !== undefined &&
    !(Array.isArray(v.parts) && v.parts.length <= 16 && v.parts.every(p => typeof p === 'string' && PART_RE.test(p)))
  )
    return 'parts is a list of at most 16 snapshot keys';
  if (v.program === 'fusion') {
    // Fusion's add-in reads the design open in Fusion: no files, no folder
    if (v.targets !== undefined || v.grant !== undefined || v.folder !== undefined)
      return 'Fusion reads the open design: no targets, grant or folder';
    return null;
  }
  if (v.targets !== undefined) {
    if (!(Array.isArray(v.targets) && v.targets.length <= COMPANION_LIM.targets))
      return `targets: at most ${String(COMPANION_LIM.targets)}`;
    for (const t of v.targets as unknown[])
      if (!safePath(t)) return `the target ${JSON.stringify(String(t).slice(0, 80))} is not a safe path`;
    if (new Set(v.targets).size !== v.targets.length) return 'a target is there twice';
  }
  if (v.targets !== undefined || v.folder !== undefined || v.grant !== undefined) {
    if (!(typeof v.grant === 'string' && GRANT_ID_RE.test(v.grant))) return 'grant: the id of a folder the learner picked';
    if (!safePath(v.folder)) return 'folder: the task folder inside the grant';
  }
  return null;
}

/** why a download is refused before it starts */
export function localFileRequestProblem(v: unknown): string | null {
  if (!isObj(v)) return 'the body is {grant, folder, path, publisher, subject, sha256, bytes, replace?}';
  for (const k of Object.keys(v))
    if (!['grant', 'folder', 'path', 'publisher', 'subject', 'sha256', 'bytes', 'replace'].includes(k)) return `unknown field ${k}`;
  if (!(typeof v.grant === 'string' && GRANT_ID_RE.test(v.grant))) return 'grant';
  if (!safePath(v.folder)) return 'folder';
  if (!safePath(v.path)) return 'path';
  if (!companionFileExtOk(v.path)) return `path: a starting file (${COMPANION_FILE_EXTS.join(', ')})`;
  if (!(typeof v.publisher === 'string' && PUBLISHER_RE.test(v.publisher))) return 'publisher';
  if (!(typeof v.subject === 'string' && SUBJECT_RE.test(v.subject))) return 'subject';
  if (!(typeof v.sha256 === 'string' && SHA256_RE.test(v.sha256))) return 'sha256';
  if (!(typeof v.bytes === 'number' && Number.isInteger(v.bytes) && v.bytes >= 0 && v.bytes <= COMPANION_LIM.blobBytes))
    return `bytes: at most ${String(COMPANION_LIM.blobBytes)}`;
  if (v.replace !== undefined && typeof v.replace !== 'boolean') return 'replace is true or false';
  return null;
}

/** why an open is refused before it runs */
export function localOpenRequestProblem(v: unknown): string | null {
  if (!isObj(v)) return 'the body is {program, grant, folder, path}';
  for (const k of Object.keys(v)) if (!['program', 'grant', 'folder', 'path'].includes(k)) return `unknown field ${k}`;
  if (!(LOCAL_PROGRAM_IDS as readonly unknown[]).includes(v.program)) return 'program';
  if (!(typeof v.grant === 'string' && GRANT_ID_RE.test(v.grant))) return 'grant';
  if (!safePath(v.folder)) return 'folder';
  if (!safePath(v.path)) return 'path';
  return null;
}

/* ---------- answers: the readers (undefined / null: not one) ---------- */

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

export function readHello(v: unknown): CompanionHello | null {
  if (!isObj(v) || v.app !== COMPANION_APP || !(typeof v.api === 'number' && Number.isInteger(v.api) && v.api > 0)) return null;
  if (!(typeof v.version === 'string' && VERSION_RE.test(v.version)) || typeof v.paired !== 'boolean') return null;
  return {
    app: COMPANION_APP,
    api: v.api,
    version: v.version,
    paired: v.paired,
    ...((LOCAL_OSES as readonly unknown[]).includes(v.os) ? { os: v.os as LocalOs } : {}),
    ...(typeof v.key === 'string' && COMPANION_KEY_RE.test(v.key) ? { key: v.key } : {}),
    ...(typeof v.sig === 'string' && COMPANION_SIG_RE.test(v.sig) ? { sig: v.sig } : {}),
  };
}

export function readPrograms(v: unknown): LocalProgram[] | null {
  if (!Array.isArray(v)) return null;
  const out: LocalProgram[] = [];
  for (const p of (v as unknown[]).slice(0, LOCAL_PROGRAM_IDS.length * 2)) {
    if (!isObj(p) || !(LOCAL_PROGRAM_IDS as readonly unknown[]).includes(p.id) || typeof p.found !== 'boolean') continue;
    out.push({
      id: p.id as LocalProgramId,
      found: p.found,
      ...(typeof p.version === 'string' && VERSION_RE.test(p.version) ? { version: p.version } : {}),
      ...(text(p.label, COMPANION_LIM.label) ? { label: p.label } : {}),
      ...((BRIDGE_STATES as readonly unknown[]).includes(p.bridge) ? { bridge: p.bridge as BridgeState } : {}),
    });
  }
  return out;
}

export function readGrant(g: unknown): CompanionGrant | null {
  return isObj(g) &&
    typeof g.id === 'string' &&
    GRANT_ID_RE.test(g.id) &&
    text(g.purpose, COMPANION_LIM.purpose) &&
    text(g.label, COMPANION_LIM.label)
    ? { id: g.id, purpose: g.purpose, label: g.label }
    : null;
}

export function readGrants(v: unknown): CompanionGrant[] | null {
  if (!Array.isArray(v)) return null;
  return (v as unknown[])
    .slice(0, COMPANION_LIM.grants)
    .map(readGrant)
    .filter((g): g is CompanionGrant => g !== null);
}

export function readEvents(v: unknown): CompanionEvent[] | null {
  if (!Array.isArray(v)) return null;
  const out: CompanionEvent[] = [];
  for (const e of (v as unknown[]).slice(0, COMPANION_LIM.events)) {
    if (!isObj(e) || !(typeof e.seq === 'number' && Number.isInteger(e.seq) && e.seq > 0) || typeof e.at !== 'number') continue;
    const base = { seq: e.seq, at: e.at };
    if (
      e.kind === 'consent' &&
      (e.about === 'addin' || e.about === 'grant') &&
      (e.outcome === 'allowed' || e.outcome === 'denied' || e.outcome === 'failed')
    ) {
      const grant = readGrant(e.grant);
      out.push({ ...base, kind: 'consent', about: e.about, outcome: e.outcome, ...(grant ? { grant } : {}) });
    } else if (
      e.kind === 'bridge' &&
      (LOCAL_PROGRAM_IDS as readonly unknown[]).includes(e.program) &&
      (BRIDGE_STATES as readonly unknown[]).includes(e.state)
    )
      out.push({ ...base, kind: 'bridge', program: e.program as LocalProgramId, state: e.state as BridgeState });
    else if (e.kind === 'unpaired') out.push({ ...base, kind: 'unpaired' });
    else if (e.kind === 'update' && typeof e.version === 'string' && VERSION_RE.test(e.version))
      out.push({ ...base, kind: 'update', version: e.version });
  }
  return out;
}

/** the time box the Companion gives a probe for the `ms` a page asks (its probe.rs `budget`): at least probeMinMs, at most
    the program's own; for Fusion this is the bridge's `until`, a budget in ms */
export function companionProbeMs(program: LocalProgramId, ms: number): number {
  const max = program === 'fusion' ? COMPANION_LIM.fusionMs : COMPANION_LIM.blenderMs;
  return Math.min(max, Math.max(COMPANION_LIM.probeMinMs, Math.floor(ms)));
}

/** a refusal's wire code, or null when the body is not one */
export function readWireError(v: unknown): { readonly code: CompanionWireCode; readonly left?: number } | null {
  const e = isObj(v) ? v.error : undefined;
  if (!isObj(e) || typeof e.code !== 'string' || !Object.prototype.hasOwnProperty.call(COMPANION_WIRE_ERRORS, e.code)) return null;
  return { code: e.code as CompanionWireCode, ...(typeof e.left === 'number' && Number.isInteger(e.left) ? { left: e.left } : {}) };
}

/** the page's error for a refusal of the Companion (every adapter of the Companion port maps them alike) */
export function companionWireError(code: CompanionWireCode, left?: number, message?: string): NoemaError {
  const m = message ?? `the Companion refused: ${code}`;
  switch (code) {
    case 'unpaired':
      return new NoemaError('companion.unpaired', m);
    case 'pair_code':
      return new NoemaError('companion.pair_code', m, { params: { left: left ?? 0 } });
    case 'pair_expired':
      return new NoemaError('companion.pair_expired', m);
    case 'denied':
      return new NoemaError('companion.denied', m);
    case 'program_missing':
      return new NoemaError('companion.program_missing', m);
    case 'bridge_missing':
      return new NoemaError('companion.bridge_missing', m);
    case 'origin':
    case 'host':
      // the Companion does not serve this site (an older build without this origin), or the address was not loopback
      return new NoemaError('companion.blocked', m, { params: { rule: code } });
    case 'rate':
    case 'busy':
      return new NoemaError('rate.limited', m, { retryable: true, params: { retryAfterMs: code === 'busy' ? 2_000 : 10_000 } });
    case 'timeout':
      return new NoemaError('dependency.timeout', m, { retryable: true });
    case 'outside_grant':
    case 'no_grant':
      return new NoemaError('input.invalid', m, { params: { path: '/grant', rule: 'companion.grant' } });
    case 'not_found':
      // the learner can put the file there (the page says where: phase 6 review 2, D6)
      return new NoemaError('input.invalid', m, { params: { path: '/path', rule: 'companion.missing' } });
    case 'too_large':
      return new NoemaError('input.invalid', m, { params: { path: '/line', rule: 'companion.too_large' } });
    case 'sha256':
      return new NoemaError('input.invalid', m, { params: { path: '/sha256', rule: 'companion.sha256' } });
    case 'exists':
      return new NoemaError('input.constraint', m, { params: { rule: 'companion.exists' } });
    case 'probe':
      return new NoemaError('tool.unreachable', m, { retryable: true, params: { rule: 'companion.probe' } });
    case 'bad_request':
      return new NoemaError('input.invalid', m, { params: { path: '/' } });
    case 'unsupported':
      // this Companion cannot do it yet: a newer one can
      return new NoemaError('companion.outdated', m, { params: { rule: 'companion.unsupported' } });
    case 'unavailable':
      return new NoemaError('dependency.unavailable', m, { retryable: true, params: { rule: 'companion.unavailable' } });
    case 'internal':
      return new NoemaError('internal.unexpected', m, { params: { rule: 'companion.internal' } });
  }
}

/* ---------- the programs' probes: one parser per tool, the same on the device and the server ---------- */

/** what a local probe's line gives: the snapshot's parts, and the parts it could not read */
export type LocalProbeRead =
  | {
      readonly ok: true;
      readonly value: { readonly [k: string]: Json };
      readonly partial?: readonly { readonly key: string; readonly code: string }[];
    }
  | { readonly ok: false; readonly why: string };

/** the tools observed by the Companion (environment `companion`): their program, the line's cap and its parser */
export const LOCAL_PROBES: Readonly<
  Record<
    string,
    {
      readonly program: LocalProgramId;
      readonly bytes: number;
      readonly ms: number;
      readonly parse: (out: string, nonce: string) => LocalProbeRead;
    }
  >
> = Object.freeze({
  'fusion@1': Object.freeze({
    program: 'fusion' as const,
    bytes: COMPANION_LIM.lineBytes,
    ms: COMPANION_LIM.fusionMs,
    parse: parseFusionProbe,
  }),
  'blender@1': Object.freeze({
    program: 'blender' as const,
    bytes: COMPANION_LIM.blenderLineBytes,
    ms: COMPANION_LIM.blenderMs,
    parse: (out: string, nonce: string): LocalProbeRead =>
      out.length > COMPANION_LIM.blenderLineBytes ? { ok: false, why: 'too-big' } : parseBlenderProbe(out, nonce),
  }),
});

/** a version "4.2.3" or "2026.11" as numbers to compare (missing parts are 0) */
export function versionAtLeast(have: string, min: string): boolean {
  const a = have.split(/[.+-]/).map(x => Number.parseInt(x, 10));
  const b = min.split('.').map(x => Number.parseInt(x, 10));
  for (let i = 0; i < b.length; i++) {
    const x = Number.isFinite(a[i]) ? (a[i] as number) : 0;
    const y = Number.isFinite(b[i]) ? (b[i] as number) : 0;
    if (x !== y) return x > y;
  }
  return true;
}

/* ---------- the schema the Rust side's is compared with ---------- */

const s = (pattern?: RegExp, maxLength?: number): Json => ({
  type: 'string',
  ...(pattern ? { pattern: pattern.source } : {}),
  ...(maxLength ? { maxLength } : {}),
});
const o = (properties: Record<string, Json>, required: readonly string[]): Json => ({
  type: 'object',
  properties,
  required: [...required],
  additionalProperties: false,
});
const enumOf = (xs: readonly string[]): Json => ({ type: 'string', enum: [...xs] });

/** the local API's JSON Schema (2020-12): its constants, limits and every body. The Rust side emits the same document from its
    types (schema.rs); CI compares the two */
export function companionSchema(): Json {
  const grant = o({ id: s(GRANT_ID_RE), purpose: s(undefined, COMPANION_LIM.purpose), label: s(undefined, COMPANION_LIM.label) }, [
    'id',
    'purpose',
    'label',
  ]);
  const path = s(WORKSPACE_PATH_RE, COMPANION_LIM.pathChars);
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://noema-academy.com/schemas/companion/v1.json',
    title: 'The Noema Companion local API v1 (docs/adr/083)',
    'x-app': COMPANION_APP,
    'x-api': COMPANION_API,
    'x-ports': [...COMPANION_PORTS],
    'x-origins': [...COMPANION_ORIGINS],
    'x-limits': { ...COMPANION_LIM },
    'x-errors': { ...COMPANION_WIRE_ERRORS },
    'x-file-exts': [...COMPANION_FILE_EXTS],
    'x-grant-purposes': [...COMPANION_GRANT_PURPOSES],
    'x-hello-domain': COMPANION_HELLO_DOMAIN,
    'x-token-check-domain': COMPANION_TOKEN_CHECK_DOMAIN,
    $defs: {
      hello: o(
        {
          app: { const: COMPANION_APP },
          api: { type: 'integer', minimum: 1 },
          version: s(VERSION_RE),
          os: enumOf(LOCAL_OSES),
          paired: { type: 'boolean' },
          key: s(COMPANION_KEY_RE),
          sig: s(COMPANION_SIG_RE),
        },
        ['app', 'api', 'version', 'paired'],
      ),
      pairStart: o({ deviceLabel: s(undefined, COMPANION_LIM.deviceLabel) }, []),
      pairStarted: o({ pairingId: s(PAIRING_ID_RE), expiresAt: { type: 'integer' } }, ['pairingId']),
      pairFinish: o({ pairingId: s(PAIRING_ID_RE), code: s(PAIR_CODE_RE), accountTag: s(ACCOUNT_TAG_RE) }, [
        'pairingId',
        'code',
        'accountTag',
      ]),
      paired: o({ token: s(COMPANION_TOKEN_RE) }, ['token']),
      program: o(
        {
          id: enumOf(LOCAL_PROGRAM_IDS),
          found: { type: 'boolean' },
          version: s(VERSION_RE),
          label: s(undefined, COMPANION_LIM.label),
          bridge: enumOf(BRIDGE_STATES),
        },
        ['id', 'found'],
      ),
      addin: o({ state: enumOf(['pending', 'installed']) }, ['state']),
      grant,
      grantRequest: o({ purpose: s(undefined, COMPANION_LIM.purpose), suggest: s(undefined, COMPANION_LIM.label) }, ['purpose']),
      observe: o(
        {
          program: enumOf(LOCAL_PROGRAM_IDS),
          nonce: s(LOCAL_NONCE_RE),
          parts: { type: 'array', items: s(PART_RE), maxItems: 16 },
          targets: { type: 'array', items: path, maxItems: COMPANION_LIM.targets },
          grant: s(GRANT_ID_RE),
          folder: path,
          ms: { type: 'integer', minimum: 1 },
        },
        ['program', 'nonce', 'ms'],
      ),
      observed: o({ line: s(undefined, COMPANION_LIM.lineBytes) }, ['line']),
      file: o(
        {
          grant: s(GRANT_ID_RE),
          folder: path,
          path,
          publisher: s(PUBLISHER_RE),
          subject: s(SUBJECT_RE),
          sha256: s(SHA256_RE),
          bytes: { type: 'integer', minimum: 0, maximum: COMPANION_LIM.blobBytes },
          replace: { type: 'boolean' },
        },
        ['grant', 'folder', 'path', 'publisher', 'subject', 'sha256', 'bytes'],
      ),
      open: o({ program: enumOf(LOCAL_PROGRAM_IDS), grant: s(GRANT_ID_RE), folder: path, path }, ['program', 'grant', 'folder', 'path']),
      event: o(
        {
          seq: { type: 'integer', minimum: 1 },
          at: { type: 'integer' },
          kind: enumOf(COMPANION_EVENT_KINDS),
          about: enumOf(['addin', 'grant']),
          outcome: enumOf(['allowed', 'denied', 'failed']),
          grant,
          program: enumOf(LOCAL_PROGRAM_IDS),
          state: enumOf(BRIDGE_STATES),
          version: s(VERSION_RE),
        },
        ['seq', 'at', 'kind'],
      ),
      error: o(
        {
          error: o(
            { code: enumOf(Object.keys(COMPANION_WIRE_ERRORS)), message: s(undefined, 500), left: { type: 'integer', minimum: 0 } },
            ['code', 'message'],
          ),
        },
        ['error'],
      ),
    },
  };
}
