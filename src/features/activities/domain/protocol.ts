/**
 * The activity protocol's anti-corruption layer (docs/INTERACTIVE.md §8, docs/adr/001): the only code that reads what an
 * activity sends. Everything an activity says is untrusted: checked by shape and size, rate-limited by the session, never run,
 * never put in the page as HTML. Pure: no DOM, no clock.
 */
/* i18n-ignore-start */ // protocol names and limits, not text

export const PROTOCOL = 'noema.activity';
export const PROTOCOL_VERSION = 1;

/** the protocol's limits (bytes of JSON, counts) */
export const LIMITS = Object.freeze({
  msg: 64 * 1024,
  state: 256 * 1024,
  eventData: 4096,
  eventsPerSec: 50,
  eventsPerAttempt: 2000,
  strikes: 5,
  text: 300,
  detail: 500,
});

type Payload = Readonly<Record<string, unknown>>;

/** a message in its envelope, as the app sends it */
export interface OutMessage {
  readonly p: string;
  readonly v: number;
  readonly type: string;
  readonly payload: Payload;
  readonly [extra: string]: unknown;
}

/** a message the layer accepted */
export interface InMessage {
  readonly type: string;
  readonly id?: string;
  readonly re?: string;
  readonly payload: Payload;
}

/** the verdict on a message: ignore = an unknown type (counted, not a strike); version = a newer protocol */
export type Verdict =
  | { readonly ok: true; readonly msg: InMessage }
  | { readonly ok: false; readonly why: string; readonly ignore?: boolean; readonly version?: boolean };

const isObj = (v: unknown): v is Payload => v != null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const NAME = /^[a-z][a-z0-9_.:-]{0,63}$/;
const CODE = /^[a-z0-9_.-]{1,40}$/;
const seed = (v: unknown): boolean => v == null || (isInt(v) && v >= 0 && v <= 4294967295);

/** the length of a value's JSON (Infinity when it has none: undefined, a function, a cycle, a BigInt) */
export function size(v: unknown): number {
  try {
    const s = JSON.stringify(v) as string | undefined;
    return s === undefined ? Infinity : s.length;
  } catch {
    return Infinity; // not JSON: too big by definition
  }
}

/** the payload rules per message type an activity may send (docs/INTERACTIVE.md §8) */
const IN: Readonly<Record<string, (p: Payload) => boolean>> = {
  ready: p =>
    (p['protocols'] == null || (Array.isArray(p['protocols']) && p['protocols'].length <= 8 && p['protocols'].every(isInt))) &&
    (p['wants'] == null || (Array.isArray(p['wants']) && p['wants'].length <= 16 && p['wants'].every(w => str(w, 40)))),
  resize: p => {
    const h = p['h'];
    return typeof h === 'number' && Number.isFinite(h) && h >= 0 && h <= 20000;
  },
  state: p => {
    const v = p['version'];
    return isInt(v) && v >= 1 && v <= 1e6 && 'data' in p && size(p['data']) <= LIMITS.state;
  },
  event: p => NAME.test(typeof p['name'] === 'string' ? p['name'] : '') && (p['data'] === undefined || size(p['data']) <= LIMITS.eventData),
  result: p => {
    const s = p['score'];
    return (
      typeof s === 'number' &&
      s >= 0 &&
      s <= 1 &&
      typeof p['passed'] === 'boolean' &&
      (p['detail'] == null || str(p['detail'], LIMITS.detail))
    );
  },
  'hint:request': () => true,
  'a11y:announce': p => str(p['text'], LIMITS.text) && p['text'].trim().length > 0,
  error: p => CODE.test(typeof p['code'] === 'string' ? p['code'] : '') && (p['message'] == null || str(p['message'], LIMITS.detail)),
  pong: () => true,
  ack: () => true,
  nack: () => true,
  // py-module@1 (src/runtimes/py-module): the runner's own messages, checked in full by its pyCheck before they get here
  'py:out': p => {
    const e = p['error'];
    return (
      (p['outputs'] == null || isObj(p['outputs'])) &&
      (e == null || (isObj(e) && CODE.test(typeof e['code'] === 'string' ? e['code'] : '')))
    );
  },
  'py:status': p => typeof p['phase'] === 'string' && p['phase'].length <= 20,
  // html-app@1: a mini-app asks for an engine of the library (src/runtimes/html-app/bridge.ts checks the rest)
  'engine:check': p => str(p['engine'], 40) && isObj(p['spec']),
  'engine:run': p => str(p['engine'], 40) && isObj(p['spec']) && (p['inputs'] == null || isObj(p['inputs'])) && seed(p['seed']),
  // html-app@1: several engines of the library in one spec (docs/INTERACTIVE.md §12.8), noema.sim(spec).run(inputs)
  'sim:run': p => isObj(p['spec']) && (p['inputs'] == null || isObj(p['inputs'])) && seed(p['seed']),
};

/** Checks a message an activity sent. */
export function check(data: unknown): Verdict {
  if (!isObj(data)) return { ok: false, why: 'not an object' };
  if (data['p'] !== PROTOCOL) return { ok: false, why: 'not this protocol' };
  if (data['v'] !== PROTOCOL_VERSION) return { ok: false, why: 'protocol version ' + String(data['v']), version: true };
  if (size(data) > LIMITS.msg + (data['type'] === 'state' ? LIMITS.state : 0)) return { ok: false, why: 'message too big' };
  const type = data['type'];
  if (!str(type, 40)) return { ok: false, why: 'no type' };
  const id = data['id'],
    re = data['re'];
  if (id != null && !str(id, 64)) return { ok: false, why: 'bad id' };
  if (re != null && !str(re, 64)) return { ok: false, why: 'bad re' };
  const payload = data['payload'] ?? {};
  if (!isObj(payload)) return { ok: false, why: 'payload is not an object' };
  const rule = Object.prototype.hasOwnProperty.call(IN, type) ? IN[type] : undefined;
  if (!rule) return { ok: false, why: 'unknown type ' + type, ignore: true };
  if (!rule(payload)) return { ok: false, why: 'bad ' + type };
  return { ok: true, msg: { type, ...(id != null ? { id } : {}), ...(re != null ? { re } : {}), payload } };
}

/** A message of the app in its envelope. */
export const out = (type: string, payload?: Payload | null, extra?: Payload | null): OutMessage => ({
  p: PROTOCOL,
  v: PROTOCOL_VERSION,
  type,
  payload: payload ?? {},
  ...(extra ?? {}),
});

/** the layer as one object (the activity core, the harness, the node suites) */
export const ACTIVITY_PROTOCOL = Object.freeze({ P: PROTOCOL, V: PROTOCOL_VERSION, LIM: LIMITS, check, out, size });
/* i18n-ignore-end */
