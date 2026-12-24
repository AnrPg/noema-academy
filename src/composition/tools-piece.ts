/**
 * The device's tools for tool-task@1, in build/runtimes.js (docs/adr/057, docs/TOOL_TASKS.md §16): one set per page, made the
 * first time it is needed — the learner's secrets (DeviceSecrets: IndexedDB + AES-GCM under a non-extractable key; in memory
 * where the page has neither), the gateway with the AWS adapter at the learner's LocalStack, the check through our API
 * (learn.check_tool_task with the key in the Noema-Tool-Credential header, the deployment's NOEMA_CONFIG.apiUrl) and the
 * learner's linked tools. Handed to the runtime (RuntimeHost.tools and toolLinks) and to Settings › Linked tools
 * (window.__noemaToolsPiece.settings, mounted by src/composition/shell/tools-page.ts).
 */
import { OPERATION_KINDS, BODY_QUERIES } from '../contracts/generated/ops-sdk.ts';
import { httpOpsTransport, type HttpOpsTransport } from '../adapters/http-ops/transport.ts';
import { browserDeviceSecrets } from '../adapters/browser/device-secrets.ts';
import { memoryDeviceSecrets } from '../adapters/memory/device-secrets.ts';
import type { DeviceSecrets } from '../ports/device-secrets.ts';
import type { Tool } from '../ports/tool.ts';
import type { RuntimeHost, RuntimeModule, RuntimePlugin } from '../runtimes/types.ts';
import { mountToolSettings, type ToolSettingsDeps } from '../runtimes/tool-task/settings.ts';
import { createDeviceTools, type DeviceTools } from './tool-tasks-device.ts';

interface PageGlobals {
  NOEMA_CONFIG?: { apiUrl?: unknown };
  Noema?: { account?: { id?: string } | null };
  NoemaCloud?: { token?: () => Promise<string | null> };
  NoemaI18n?: { locale?: string };
}
const G = (): PageGlobals => globalThis as unknown as PageGlobals;

/** the account settings a choice is kept in (the engine's copy in a lesson, the frame's on Settings): the last to ask wins */
export interface SettingsAccess {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

export interface ToolsPiece {
  /** the device's tools (made once) */
  tools(o?: { readonly extra?: readonly Tool[] }): DeviceTools;
  /** where the course's choices are read and written now */
  useSettings(s: SettingsAccess): void;
  /** Settings › Linked tools: draws into box; → what to call when the page goes */
  settings(box: HTMLElement, d: Omit<ToolSettingsDeps, 'links'>): () => void;
}

let made: DeviceTools | null = null;
let settings: SettingsAccess = { get: () => undefined, set: () => undefined };
let transport: { url: string; t: HttpOpsTransport } | null = null;

function secrets(): DeviceSecrets {
  const g = globalThis as { indexedDB?: IDBFactory; crypto?: Crypto };
  return g.indexedDB && g.crypto?.subtle ? browserDeviceSecrets() : memoryDeviceSecrets();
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
        token: () => G().NoemaCloud?.token?.() ?? Promise.resolve(null),
        kindOf: op => OPERATION_KINDS[op],
        inBody: op => BODY_QUERIES.has(op),
        newKey: () => crypto.randomUUID(),
        locale: () => G().NoemaI18n?.locale ?? 'en',
        retries: 1,
      }),
    };
  return transport.t;
}

const piece: ToolsPiece = {
  tools(o = {}) {
    made ??= createDeviceTools({
      fetch: (url, init) => fetch(url, init),
      now: () => Date.now(),
      secrets: secrets(),
      account: () => G().Noema?.account?.id ?? 'local',
      settings: {
        get: k => settings.get(k),
        set: (k, v) => {
          settings.set(k, v);
        },
      },
      call: G().NOEMA_CONFIG?.apiUrl
        ? (input, headers) => {
            const t = api();
            return t ? t.callWith('learn.check_tool_task', input, { headers }) : Promise.reject(new Error('no API'));
          }
        : null,
      manage: tool => {
        location.hash = '#/me/tools' + (tool ? '/' + encodeURIComponent(tool) : '');
      },
      ...(o.extra ? { extra: o.extra } : {}),
    });
    return made;
  },
  useSettings(s) {
    settings = s;
  },
  settings(box, d) {
    return mountToolSettings(box, { ...d, links: piece.tools().links });
  },
};
export const toolsPiece: ToolsPiece = Object.freeze(piece);

/** tool-task@1's plugin, its host given the device's tools */
export function withDeviceTools(p: RuntimePlugin): RuntimePlugin {
  return Object.freeze({
    ...p,
    entry: () =>
      p.entry().then((m): RuntimeModule => ({
        create: (host: RuntimeHost) => {
          toolsPiece.useSettings({
            get: k => host.setting(k),
            set: (k, v) => {
              host.setSetting(k, v);
            },
          });
          const { gateway, links } = toolsPiece.tools();
          return m.create({ ...host, tools: gateway, toolLinks: links });
        },
      })),
  });
}
