/* The game kits of a mini-app (html-app@1 "kits", docs/INTERACTIVE_GAMEKIT.md): the app's own pinned scripts, put inline in the
   mini-app's frame before the author's scripts and allowed there by their hashes (doc.ts) — never run in the app's page. Each file
   engine/vendor/gamekit/<V>/kit-<file>.js (tools/fetch_gamekit.py) defines window.NoemaGameKits[<file>] = {name, version, js}, where
   js is the kit's code as a string; a page that already has one uses it, otherwise each is loaded once by a script tag
   (host.asset). physics3d is cannon-es (the fallback, always there) and Jolt Physics, a
   WebAssembly build the frame may then compile ('wasm-unsafe-eval'): a Jolt file that does not load leaves cannon-es alone. */
import type { RuntimeHost } from '../types.ts';

/* i18n-ignore-start */ // code

export const KIT_VERSION = '1';
/** the files of each kit, in the order they run in the frame; jolt is optional (NoemaGame.physics3d falls back to cannon-es) */
const FILES: Readonly<Record<string, readonly string[]>> = {
  physics2d: ['physics2d'],
  three: ['three'],
  physics3d: ['physics3d', 'jolt'],
  game: ['game'],
};
const ORDER = ['physics2d', 'three', 'physics3d', 'game'];
const OPTIONAL = new Set(['jolt']);

interface Kit {
  readonly name: string;
  readonly version: string;
  readonly js: string;
}
const pageScope = globalThis as { NoemaGameKits?: Record<string, unknown> };
const isKit = (k: unknown): k is Kit =>
  !!k && typeof k === 'object' && typeof (k as Kit).js === 'string' && typeof (k as Kit).name === 'string';
const loads = new Map<string, Promise<Kit | null>>();

/** one kit file: the one the page has, else its script loaded once (null when it does not load) */
function file(host: RuntimeHost, f: string): Promise<Kit | null> {
  const have = pageScope.NoemaGameKits?.[f];
  if (isKit(have)) return Promise.resolve(have);
  let p = loads.get(f);
  if (!p) {
    p = new Promise<Kit | null>(res => {
      const s = document.createElement('script');
      s.src = host.asset(`vendor/gamekit/${KIT_VERSION}/kit-${f}.js`);
      s.async = true;
      s.onload = () => {
        const k = pageScope.NoemaGameKits?.[f];
        res(isKit(k) ? k : null);
      };
      s.onerror = () => {
        res(null);
      };
      document.head.append(s);
    }).then(k => {
      if (!k) loads.delete(f); // try again next time
      return k;
    });
    loads.set(f, p);
  }
  return p;
}

/** an Error naming the kit that did not load */
export class KitError extends Error {
  readonly kit: string;
  constructor(kit: string) {
    super('kit ' + kit);
    this.kit = kit;
  }
}

/** kitScripts(host, names) → the kits' code in the order they run in the frame, and whether the frame may compile WebAssembly
    (Jolt loaded); throws a KitError when a kit that is not optional does not load */
export async function kitScripts(host: RuntimeHost, names: readonly string[]): Promise<{ scripts: string[]; wasm: boolean }> {
  const want = ORDER.filter(n => names.includes(n)).flatMap(n => FILES[n] ?? []);
  const got = await Promise.all(want.map(f => file(host, f)));
  const scripts: string[] = [];
  let wasm = false;
  want.forEach((f, i) => {
    const k = got[i];
    if (!k) {
      if (!OPTIONAL.has(f)) throw new KitError(f);
      host.warn('[noema] html-app: the kit file', f, 'did not load; NoemaGame.physics3d uses cannon-es');
      return;
    }
    scripts.push(k.js);
    if (f === 'jolt') wasm = true;
  });
  return { scripts, wasm };
}

/* i18n-ignore-end */
