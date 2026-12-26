/**
 * The entry of build/tools.js (tools/esbuild.mjs, kind "lazy"; review T22): tool-task@1 and the device's tools, loaded only
 * when a tool task first needs its runtime or Settings › Accounts opens (src/composition/tools-door.ts, from
 * build/runtimes.js). Nothing of it is on the path of the other activities. It holds (docs/adr/057, docs/TOOL_TASKS.md §16):
 *   · the runtime's code (src/runtimes/tool-task) and its styles, put into the page once as a <style> (they are not in
 *     engine.css);
 *   · the learner's secrets (DeviceSecrets: IndexedDB + AES-GCM under a non-extractable key; in memory where the page has
 *     neither), each record named by the open account (no shared fallback name: with no account, nothing is kept);
 *   · the courses' choices (ToolPlaces) in the account's settings, read and written in one step on the account's store
 *     (Noema.kv), the open lesson's copy (S.settings) told at once (review T30); a page without that store (a test page) gives
 *     its own with useSettings;
 *   · the gateway with the AWS adapter at the learner's LocalStack, and the check through our API (learn.check_tool_task with
 *     the key in the Noema-Tool-Credential header, the deployment's NOEMA_CONFIG.apiUrl), naming the published pack the open
 *     course comes from (Noema.subjectMeta's publicFrom and publicId, review T3) and the version of the device's copy (Noema.pack's
 *     "version", review 2 U6).
 * A terminal task (terminal@1, docs/adr/072 "Phase 4b") gets the device's TerminalGateway (code.open_workspace and the
 * terminal's WebSocket through our API, src/adapters/device/terminal-gateway.ts) and the terminal on the screen, build/terminal.js
 * (xterm.js, the file next to this one), run the first time a terminal task opens its terminal.
 * A desktop task (desktop@1, docs/TOOL_TASKS.md §20) gets the device's StreamGateway (src/adapters/device/stream-gateway.ts) and the
 * streams' clients: Selkies (WebRTC, src/adapters/stream/selkies.ts) is here; KasmVNC's noVNC is build/vnc.js, an ES module
 * next to this file loaded with import() the first time it is needed. Settings › Advanced (#/me/advanced) is drawn here too
 * (src/runtimes/tool-task/stream-settings.ts), with Test my connection.
 * It hands itself over on globalThis.__noemaToolsPiece.
 */
import css from '../runtimes/tool-task/css/tool-task.css' with { type: 'text' };
import { OPERATION_KINDS, BODY_QUERIES } from '../contracts/generated/ops-sdk.ts';
import { httpOpsTransport, type HttpOpsTransport } from '../adapters/http-ops/transport.ts';
import { browserDeviceSecrets } from '../adapters/browser/device-secrets.ts';
import { settingsToolPlaces, type SettingsKv } from '../adapters/browser/tool-places.ts';
import { memoryDeviceSecrets } from '../adapters/memory/device-secrets.ts';
import type { DeviceSecrets } from '../ports/device-secrets.ts';
import type { Tool } from '../ports/tool.ts';
import type { ToolPlaces } from '../ports/tool-places.ts';
import { readToolPlaces, withToolPlace } from '../adapters/memory/tool-places.ts';
import type { RuntimeHost, RuntimeModule } from '../runtimes/types.ts';
import { createToolTaskRuntime } from '../runtimes/tool-task/runtime.ts';
import { mountToolSettings, type ToolSettingsDeps } from '../runtimes/tool-task/settings.ts';
import { createDeviceTools, type DeviceTools, type PublishedRef } from './tool-tasks-device.ts';
import { companionHttp } from '../adapters/companion-http/companion.ts';
import { deviceTerminals } from '../adapters/device/terminal-gateway.ts';
import { deviceStreams } from '../adapters/device/stream-gateway.ts';
import { selkiesClient } from '../adapters/stream/selkies.ts';
import { mountStreamSettings } from '../runtimes/tool-task/stream-settings.ts';
import { mountDevices } from '../runtimes/tool-task/devices.ts';
import type { HelperDownloads } from '../runtimes/tool-task/helper.ts';
import { LOCAL_OSES, type LocalOs } from '../contracts/companion.ts';
import { STREAM_MODE_KEY, readStreamMode, type StreamKind } from '../contracts/streams.ts';
import type { StreamClient, StreamGateway } from '../ports/stream.ts';
import type { TerminalScreen } from '../runtimes/types.ts';
import type { TerminalGateway } from '../ports/terminal.ts';

interface PageGlobals {
  NOEMA_CONFIG?: { apiUrl?: unknown; tools?: { helper?: { releases?: unknown; download?: Partial<Record<LocalOs, unknown>> } } };
  Noema?: {
    account?: { id?: string } | null;
    kv?: (SettingsKv & { accountKey?(name: string): string }) | null;
    subject?: { id?: unknown } | null;
    subjectMeta?: { id?: unknown; publicFrom?: unknown; publicId?: unknown } | null;
    /** the open course's pack (its own "version": a text or a number) */
    pack?: { version?: unknown } | null;
  };
  NoemaCore?: {
    cloud?: { token?: () => Promise<string | null> };
    i18nRuntime?: { locale?: string };
  };
  /** the open lesson's copy of the account's settings (engine/src/10_core.js) */
  S?: { settings?: Record<string, unknown> } | null;
}
const G = (): PageGlobals => globalThis as unknown as PageGlobals;

/** a page's own settings (a test page without the account's store) */
export interface SettingsAccess {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

export interface ToolsPiece {
  /** tool-task@1 as the runtimes' registry loads it: its host given the device's tools */
  readonly module: RuntimeModule;
  /** the device's tools (made once) */
  tools(o?: { readonly extra?: readonly Tool[] }): DeviceTools;
  /** where the courses' choices are kept on a page without the account's store (Noema.kv): a test page */
  useSettings(s: SettingsAccess): void;
  /** Settings › Accounts: draws into box; → what to call when the page goes */
  settings(box: HTMLElement, d: Omit<ToolSettingsDeps, 'links'>): () => void;
  /** Settings › Advanced (streamed programs, Test my connection): draws into box; → what to call when the page goes */
  advanced(
    box: HTMLElement,
    d: { readonly t: ToolSettingsDeps['t']; readonly num?: (n: number) => string; readonly settings?: SettingsAccess },
  ): () => void;
  /** Settings › Devices (the Noema Helper on this computer, docs/adr/077): draws into box; → what to call when the page goes */
  devices(box: HTMLElement, d: { readonly t: ToolSettingsDeps['t']; readonly subjectName: (id: string) => string }): () => void;
}

const STYLE_ID = 'noema-tool-task-css';
/** tool-task@1's styles, once per document */
function style(doc: Document | undefined): void {
  if (!doc?.head || doc.getElementById(STYLE_ID)) return;
  const el = doc.createElement('style');
  el.id = STYLE_ID;
  el.textContent = css;
  doc.head.append(el);
}

let made: DeviceTools | null = null;
let own: SettingsAccess | null = null;
let transport: { url: string; t: HttpOpsTransport } | null = null;

function secrets(): DeviceSecrets {
  const g = globalThis as { indexedDB?: IDBFactory; crypto?: Crypto };
  return g.indexedDB && g.crypto?.subtle ? browserDeviceSecrets() : memoryDeviceSecrets();
}

const account = (): string | null => {
  const id = G().Noema?.account?.id;
  return typeof id === 'string' && id ? id : null;
};

/** the courses' choices: in the account's settings on the app's store; else the page's own (useSettings) */
function places(): ToolPlaces {
  const page: ToolPlaces = {
    all: () => readToolPlaces(own?.get('toolPlaces')),
    set(subject, tool, place) {
      own?.set('toolPlaces', withToolPlace(readToolPlaces(own.get('toolPlaces')), subject, tool, place));
    },
  };
  const app = (): ToolPlaces | null => {
    const kv = G().Noema?.kv;
    if (!kv?.accountKey || !account()) return null;
    const accountKey = kv.accountKey.bind(kv);
    return settingsToolPlaces({
      kv,
      key: () => (account() ? accountKey('settings') : null),
      mirror: v => {
        const s = G().S?.settings;
        if (s) s.toolPlaces = v;
      },
    });
  };
  return {
    all: () => (app() ?? page).all(),
    set: (subject, tool, place) => {
      (app() ?? page).set(subject, tool, place);
    },
  };
}

/** a pack's own version as the server reads it (src/adapters/storage/public-tool-tasks.ts versionOf): a text or a number */
const versionOf = (v: unknown): string | undefined =>
  typeof v === 'string' && v && v.length <= 64 ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined;

/** the published pack the open course comes from: a course added from Explore (Noema.subjectMeta, src/composition/library-area.ts),
    with the version of the device's copy (Noema.pack's "version"), so the server can say when the published one is newer (review
    2 U6) */
function published(): PublishedRef | null {
  const N = G().Noema;
  const m = N?.subjectMeta;
  const open = N?.subject?.id;
  if (!m || typeof m.publicFrom !== 'string' || typeof m.publicId !== 'string') return null;
  if (typeof open === 'string' && typeof m.id === 'string' && m.id !== open) return null; // the meta of another subject
  const version = versionOf(N.pack?.version);
  return { publisher: m.publicFrom, subject: m.publicId, ...(version !== undefined ? { version } : {}) };
}

/** our API's transport, made for the address the page has */
function api(): HttpOpsTransport | null {
  const url = G().NOEMA_CONFIG?.apiUrl;
  if (typeof url !== 'string' || !url) return null;
  if (transport?.url !== url)
    transport = {
      url,
      t: httpOpsTransport({
        baseUrl: url,
        fetch: req => fetch(req),
        token: () => G().NoemaCore?.cloud?.token?.() ?? Promise.resolve(null),
        // the desktop workspaces' operations until the generated catalogue has them (src/adapters/device/stream-gateway.ts)
        kindOf: op => OPERATION_KINDS[op],
        inBody: op => BODY_QUERIES.has(op),
        newKey: () => crypto.randomUUID(),
        locale: () => G().NoemaCore?.i18nRuntime?.locale ?? 'en',
        retries: 1,
      }),
    };
  return transport.t;
}

/** where build/terminal.js is: next to this file (build/tools.js), read while it runs */
const SELF: string | null = (() => {
  const s = (globalThis as { document?: Document }).document?.currentScript;
  return s instanceof HTMLScriptElement && /tools\.js(\?.*)?$/.test(s.src) ? s.src : null;
})();
export const TERMINAL_PIECE_KEY = '__noemaTerminalPiece';
let terminalLoading: Promise<TerminalScreen> | null = null;
/** runs build/terminal.js once → the terminal on the screen (a failed load may be tried again) */
function terminalScreen(): Promise<TerminalScreen> {
  return (terminalLoading ??= new Promise<TerminalScreen>((resolve, reject) => {
    const left = (): TerminalScreen | undefined =>
      (globalThis as Record<string, unknown>)[TERMINAL_PIECE_KEY] as TerminalScreen | undefined;
    const have = left();
    if (have) {
      resolve(have);
      return;
    }
    const doc = (globalThis as { document?: Document }).document;
    const url = SELF ? SELF.replace(/tools\.js(\?.*)?$/, 'terminal.js$1') : null;
    if (!doc || !url) {
      reject(new Error('build/terminal.js cannot be located'));
      return;
    }
    const s = doc.createElement('script');
    s.src = url;
    s.onload = () => {
      const m = left();
      if (m) resolve(m);
      else reject(new Error('build/terminal.js did not load'));
    };
    s.onerror = () => {
      reject(new Error('build/terminal.js could not be loaded'));
    };
    doc.head.append(s);
  }).catch((e: unknown) => {
    terminalLoading = null;
    throw e;
  }));
}
let terminals: TerminalGateway | null = null;
const terminalGateway = (): TerminalGateway | null => {
  const url = G().NOEMA_CONFIG?.apiUrl;
  if (typeof url !== 'string' || !url) return null;
  terminals ??= deviceTerminals({
    api: api,
    // a published course's task: the server opens what its pack names (review R7)
    published,
    apiUrl: () => {
      const u = G().NOEMA_CONFIG?.apiUrl;
      return typeof u === 'string' && u ? u : null;
    },
  });
  return terminals;
};

let streams: StreamGateway | null = null;
const streamGateway = (): StreamGateway | null => {
  const url = G().NOEMA_CONFIG?.apiUrl;
  if (typeof url !== 'string' || !url) return null;
  streams ??= deviceStreams({
    api: api,
    published,
    apiUrl: () => {
      const u = G().NOEMA_CONFIG?.apiUrl;
      return typeof u === 'string' && u ? u : null;
    },
  });
  return streams;
};
export const VNC_PIECE_KEY = '__noemaVncPiece';
let vncLoading: Promise<StreamClient> | null = null;
let selkies: StreamClient | null = null;
/** a stream's client: Selkies is here; KasmVNC's is build/vnc.js (an ES module, imported once; a failed load may be tried again) */
function streamClient(kind: StreamKind): Promise<StreamClient> {
  if (kind === 'selkies') return Promise.resolve((selkies ??= selkiesClient()));
  return (vncLoading ??= (async () => {
    const have = (globalThis as Record<string, unknown>)[VNC_PIECE_KEY] as { client?: StreamClient } | undefined;
    if (have?.client) return have.client;
    const url = SELF ? SELF.replace(/tools\.js(\?.*)?$/, 'vnc.js$1') : null;
    if (!url) throw new Error('build/vnc.js cannot be located');
    const m = (await import(/* @vite-ignore */ url)) as { default?: { client?: StreamClient } };
    const c =
      m.default?.client ?? ((globalThis as Record<string, unknown>)[VNC_PIECE_KEY] as { client?: StreamClient } | undefined)?.client;
    if (!c) throw new Error('build/vnc.js did not load');
    return c;
  })().catch((e: unknown) => {
    vncLoading = null;
    throw e;
  }));
}

/** Settings › Advanced (#/me/advanced), from a stream's ⋮ or its overlay */
const advanced = (): void => {
  location.hash = '#/me/advanced';
};

/** Settings › Devices (#/me/devices), from the ⋮ of a task on the learner's computer */
const devicesPage = (): void => {
  location.hash = '#/me/devices';
};

/* i18n-ignore-start */ // where the Noema Helper's installers are published (the draft releases of .github/workflows/companion.yml)
const HELPER_RELEASES = 'https://github.com/AnrPg/noema-lite/releases';
/* i18n-ignore-end */
const httpsUrl = (v: unknown): string | null => (typeof v === 'string' && /^https:\/\//.test(v) ? v : null);
/** the Helper's installers: config.js NOEMA_CONFIG.tools.helper {releases, download: {windows, mac, linux}}, else the releases */
function downloads(): HelperDownloads {
  const c = G().NOEMA_CONFIG?.tools?.helper;
  const all = httpsUrl(c?.releases) ?? HELPER_RELEASES;
  const one: Partial<Record<LocalOs, string>> = {};
  for (const os of LOCAL_OSES) {
    const u = httpsUrl(c?.download?.[os]);
    if (u) one[os] = u;
  }
  return { url: os => one[os] ?? all, all };
}

/** Settings › Accounts at one tool's page (#/me/tools/<tool>): the runtime's own option, not the port's (review T15) */
const manage = (tool: string): void => {
  location.hash = '#/me/tools/' + encodeURIComponent(tool);
};

const piece: ToolsPiece = {
  module: {
    create: (host: RuntimeHost) => {
      style((globalThis as { document?: Document }).document);
      const { gateway, links, local } = piece.tools();
      return createToolTaskRuntime(
        {
          ...host,
          tools: gateway,
          toolLinks: links,
          terminals: host.terminals ?? terminalGateway(),
          terminalScreen: host.terminalScreen ?? terminalScreen,
          streams: host.streams ?? streamGateway(),
          streamClient: host.streamClient ?? streamClient,
        },
        { manage, advanced, local, downloads: downloads(), devices: devicesPage },
      );
    },
  },
  tools(o = {}) {
    if (made) return made;
    const kept = secrets();
    // the Noema Companion on this computer (docs/adr/077): reached over loopback only after the browser may (its status is
    // `unasked` until the learner's click; the screens of phase 6 ask)
    const origin = (globalThis as { location?: { origin?: string } }).location?.origin;
    const companion =
      typeof origin === 'string' && origin.startsWith('http')
        ? companionHttp({
            fetch: (url, init) => fetch(url, init),
            secrets: kept,
            account,
            origin,
            now: () => Date.now(),
          })
        : null;
    made ??= createDeviceTools({
      fetch: (url, init) => fetch(url, init),
      now: () => Date.now(),
      secrets: kept,
      companion,
      account,
      places: places(),
      published,
      // anything answering at all: an opaque answer without CORS is enough (LocalStack running, but refusing this origin)
      reachable: url =>
        fetch(url, { mode: 'no-cors', cache: 'no-store' }).then(
          () => true,
          () => false,
        ),
      call: G().NOEMA_CONFIG?.apiUrl
        ? (input, headers) => {
            const t = api();
            return t ? t.callWith('learn.check_tool_task', input, { headers }) : Promise.reject(new Error('no API'));
          }
        : null,
      nonceCall: G().NOEMA_CONFIG?.apiUrl
        ? input => {
            const t = api();
            return t ? t.callWith('learn.tool_nonce', input, { headers: {} }) : Promise.reject(new Error('no API'));
          }
        : null,
      ...(o.extra ? { extra: o.extra } : {}),
    });
    return made;
  },
  useSettings(s) {
    own = s;
  },
  settings(box, d) {
    style(box.ownerDocument);
    return mountToolSettings(box, { ...d, links: piece.tools().links });
  },
  devices(box, d) {
    style(box.ownerDocument);
    const { links, local } = piece.tools();
    return mountDevices(box, { t: d.t, helper: local, downloads: downloads(), links, subjectName: d.subjectName });
  },
  advanced(box, d) {
    style(box.ownerDocument);
    // the account's settings as the frame gives them (its put keeps the open lesson's copy and the sync in step); else the page's own
    const s: SettingsAccess | null = d.settings ?? own;
    return mountStreamSettings(box, {
      t: d.t,
      num: d.num ?? (n => String(n)),
      value: () => readStreamMode(s?.get(STREAM_MODE_KEY)),
      set: v => {
        s?.set(STREAM_MODE_KEY, v === 'auto' ? undefined : v);
      },
      gateway: streamGateway(),
      client: streamClient,
      now: () => Date.now(),
    });
  },
};
export const toolsPiece: ToolsPiece = Object.freeze(piece);
(globalThis as { __noemaToolsPiece?: ToolsPiece }).__noemaToolsPiece = toolsPiece;
