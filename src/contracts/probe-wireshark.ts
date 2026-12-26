/* noema-academy — wireshark@1's probe (docs/adr/072 "Phase 5", cloud/runner/images/wireshark/PROBE.md): what the runner reads
   of the probe the Wireshark image runs in the learner's desktop,

     /opt/noema/probe/wireshark <nonce> <capture>… [--queries <json>]

   which reads the learner's Wireshark profiles (columns, filter buttons, saved display filters, colouring rules, an
   allow-list of preferences; the recent state that Wireshark writes only on exit), every capture under the home (at most 20
   files of at most 50 MB, by a pure-Python pcap/pcapng reader: format, frames, times, link type, comments and a digest, the
   sha256 over the sorted sha256 of each frame) and the task's dissections (CaptureQuery: `tshark -n -r <capture> -Y <filter>
   -T fields -e …`, no Lua, no extcap), then prints one line `NOEMA-PROBE <nonce> <json>`. The applied display filter of the
   live window cannot be read (Wireshark's Lua get_filter, issue #17188): a task checks what it produced instead.
   parseWiresharkProbe keeps of it what the shapes name. Pure (no I/O). */
import { WORKSPACE_PATH_RE, type CaptureQueryShape } from './workspaces.ts';
import { probeLine, shapePaths, shaped, type Shape } from './probe-common.ts';
import type { ProbeRead } from './probe-blender.ts';

export const WIRESHARK_LIM = Object.freeze({
  profiles: 21,
  columns: 64,
  buttons: 64,
  filters: 64,
  colorRules: 128,
  prefs: 64,
  recentFilters: 32,
  /** a profile's Decode As entries */
  decodeAs: 64,
  captures: 20,
  /** a capture larger than this is listed without being read (the probe's own cap) */
  captureBytes: 50 * 1024 * 1024,
  comments: 20,
  /** a task's dissections, the fields of one, the rows it keeps, a filter's characters */
  queries: 5,
  fields: 8,
  rows: 50,
  filterChars: 200,
});

/** a dissection a task asks of a capture: the rows of `capture` that `filter` keeps, the `fields` of each */
export type CaptureQuery = CaptureQueryShape;
export const CAPTURE_QUERY_ID_RE = /^[a-z][a-z0-9-]{0,39}$/;
/** a tshark field name (http.host, frame.number, _ws.col.info) */
export const CAPTURE_FIELD_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
/** the capture files the probe reads (PROBE.md): .pcapng .pcap .cap .ntar and a gzipped .pcapng or .pcap */
export const CAPTURE_EXT_RE = /\.(?:pcapng|pcap|cap|ntar|pcapng\.gz|pcap\.gz)$/i;

/** the problems of a task's dissections (workspace.probe.queries): at most WIRESHARK_LIM.queries {id, capture, filter, fields}
    with a capture under the home, a display filter of printable ASCII without macros (no $ at all) or a newline, and tshark field
    names. They reach the probe as one JSON argument, never a script or a shell */
export function wiresharkQueriesProblem(qs: unknown): string | null {
  if (qs === undefined) return null;
  if (!Array.isArray(qs) || qs.length < 1 || qs.length > WIRESHARK_LIM.queries)
    return `queries is a list of 1–${String(WIRESHARK_LIM.queries)} {id, capture, filter, fields}`;
  const ids = new Set<string>();
  for (const [i, q] of (qs as unknown[]).entries()) {
    const w = `queries[${String(i)}]`;
    if (!q || typeof q !== 'object' || Array.isArray(q)) return `${w} is {id, capture, filter, fields}`;
    const o = q as Record<string, unknown>;
    for (const k of Object.keys(o)) if (!['id', 'capture', 'filter', 'fields'].includes(k)) return `${w}: unknown field ${k}`;
    if (!(typeof o.id === 'string' && CAPTURE_QUERY_ID_RE.test(o.id)))
      return `${w}.id is lower-case letters, digits and - (a letter first)`;
    if (ids.has(o.id)) return `${w}: id ${o.id} is used twice`;
    ids.add(o.id);
    if (!(
      typeof o.capture === 'string' &&
      WORKSPACE_PATH_RE.test(o.capture) &&
      !o.capture.startsWith('-') &&
      CAPTURE_EXT_RE.test(o.capture)
    ))
      return `${w}.capture is a capture file (.pcapng, .pcap, .cap, .ntar, .pcapng.gz, .pcap.gz) under the home`;
    if (typeof o.filter !== 'string' || o.filter.length > WIRESHARK_LIM.filterChars || !/^[\x20-\x7e]*$/.test(o.filter))
      return `${w}.filter is a display filter of at most ${String(WIRESHARK_LIM.filterChars)} printable ASCII characters`;
    if (o.filter.includes('$')) return `${w}.filter: display filter macros ($) are not allowed`;
    if (
      !Array.isArray(o.fields) ||
      o.fields.length < 1 ||
      o.fields.length > WIRESHARK_LIM.fields ||
      !(o.fields as unknown[]).every(f => typeof f === 'string' && CAPTURE_FIELD_RE.test(f))
    )
      return `${w}.fields is a list of 1–${String(WIRESHARK_LIM.fields)} tshark field names (http.host, frame.number…)`;
  }
  return null;
}

/** the queries as the probe takes them (the valid ones; call wiresharkQueriesProblem first) */
export function readCaptureQueries(qs: unknown): CaptureQuery[] {
  if (!Array.isArray(qs)) return [];
  return (qs as unknown[]).flatMap(q => {
    if (!q || typeof q !== 'object') return [];
    const o = q as Record<string, unknown>;
    return typeof o.id === 'string' && typeof o.capture === 'string' && typeof o.filter === 'string' && Array.isArray(o.fields)
      ? [
          {
            id: o.id,
            capture: o.capture,
            filter: o.filter,
            fields: (o.fields as unknown[]).filter((f): f is string => typeof f === 'string'),
          },
        ]
      : [];
  });
}

const profile: Shape = {
  obj: {
    name: 'str',
    columns: {
      list: { obj: { title: 'str', format: 'str', field: 'str', occurrence: 'int', resolved: 'bool', hidden: 'bool' } },
      max: WIRESHARK_LIM.columns,
    },
    filterButtons: {
      list: { obj: { label: 'str', filter: 'str', comment: 'str', enabled: 'bool' } },
      max: WIRESHARK_LIM.buttons,
    },
    displayFilters: { list: { obj: { name: 'str', filter: 'str' } }, max: WIRESHARK_LIM.filters },
    colorRules: {
      list: { obj: { name: 'str', filter: 'str', foreground: 'str', background: 'str', disabled: 'bool' } },
      max: WIRESHARK_LIM.colorRules,
    },
    prefs: { list: { obj: { name: 'str', value: 'str' } }, max: WIRESHARK_LIM.prefs, sortBy: 'name' },
    // review P18: what PROBE.md lists as extra, now checkable (Decode As tcp.port 8080 → HTTP; whether the profile has its own
    // columns and colouring rules)
    columnsSource: 'str',
    colorRulesSource: 'str',
    decodeAs: { list: { obj: { table: 'str', value: 'str', protocol: 'str' } }, max: WIRESHARK_LIM.decodeAs, sortBy: 'table' },
  },
};

/** wireshark@1's part `wireshark`: the profiles, the recent state (written on exit only: tasks must not depend on it), and the
    task's dissections (dissected[id=…]: the rows the filter kept, as columns) */
export const WIRESHARK_SHAPE: Shape = {
  obj: {
    profiles: { list: profile, max: WIRESHARK_LIM.profiles, sortBy: 'name' },
    lastProfile: 'str',
    // most recent first (review P18: its order is what it says)
    recentFilters: { list: 'str', max: WIRESHARK_LIM.recentFilters, ordered: true },
    dissected: {
      list: {
        obj: {
          id: 'str',
          capture: 'str',
          ok: 'bool',
          error: 'str',
          count: 'int',
          truncated: 'bool',
          columns: { list: { obj: { field: 'str', values: 'strs' } }, max: WIRESHARK_LIM.fields },
        },
      },
      max: WIRESHARK_LIM.queries,
      sortBy: 'id',
    },
  },
};

/** wireshark@1's part `captures`: each capture file under the home */
export const CAPTURES_SHAPE: Shape = {
  list: {
    obj: {
      path: 'str',
      ok: 'bool',
      error: 'str',
      format: 'str',
      size: 'int',
      frames: 'int',
      firstTime: 'num',
      lastTime: 'num',
      linkType: 'str',
      comments: { list: 'str', max: WIRESHARK_LIM.comments },
      digest: 'str',
      // the file's mtime, seconds since the epoch (review P18; the check's "as saved at" line, Q2 A)
      savedAt: 'num',
    },
  },
  max: WIRESHARK_LIM.captures,
  sortBy: 'path',
};

/** the key paths of wireshark@1's snapshot parts (TOOL_CATALOG['wireshark@1'].paths, beside files) */
export const WIRESHARK_PATHS: readonly string[] = Object.freeze([
  ...shapePaths('wireshark', WIRESHARK_SHAPE),
  ...shapePaths('captures', CAPTURES_SHAPE),
]);

/** the probe's stdout → the snapshot parts `wireshark` and `captures`, or why it cannot be read */
export function parseWiresharkProbe(out: string, nonce: string): ProbeRead {
  const line = probeLine(out, nonce);
  if (!line.ok) return line;
  // the line is {wireshark, captures, problems, ms} (PROBE.md); problems and ms are the probe's own, not graded
  const root = line.value && typeof line.value === 'object' && !Array.isArray(line.value) ? (line.value as Record<string, unknown>) : null;
  if (!root) return { ok: false, why: 'shape' };
  const w = shaped(root['wireshark'] ?? {}, WIRESHARK_SHAPE);
  const c = shaped(root['captures'] ?? [], CAPTURES_SHAPE);
  if (!w || typeof w !== 'object' || Array.isArray(w)) return { ok: false, why: 'shape' };
  return { ok: true, value: { wireshark: w, captures: c ?? [] } };
}
