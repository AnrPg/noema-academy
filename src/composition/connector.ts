/* Composition root of the Claude connector: the Netlify function dist/functions/mcp.mjs (docs/CLAUDE_CONNECTOR.md).
   tools/connector_bundle.mjs bundles this file with esbuild; it provides `virtual:noema-connector-data` (the public
   configuration and the documents tools/build.py collects), the `legacy:…` texts of the files it reads as text and the
   engines' Worker bundles (`noema-worker:`, tools/esbuild.mjs noemaWorkers), and appends the function's Netlify config (its
   paths) as a literal `export const config`, which Netlify reads statically. */
import data from 'virtual:noema-connector-data';
import roadmapsEn from 'legacy:i18n/roadmaps/en.arb';
import messageFormat from 'legacy:engine/vendor/intl-messageformat.iife.js';
import * as contracts from '../contracts/index.ts';
import { nodeEngines } from '../engines/node.ts';
import { engineFrom } from '../connector/engine/index.ts';
import { imageLibrary } from './images.ts';
import { noemaLang } from './langcore-api.ts';
import { createConnector, type ConnectorData, type ConnectorSecrets, type Router } from '../connector/index.ts';
import { bridgesDomain, roadmapsDomain } from './roadmaps.ts';
import { connectorWords } from './connector-words.ts';

/** Wire the connector: the app's typed engine (src/connector/engine/index.ts) with what it reads as `NoemaCore` — the data
    contracts, the engine library with every engine in hand (the pack checks run synchronously),
    the Roadmaps domain and the bridges' lookup —,
    the data, the network. */
/** The server's secrets from the function's environment (Netlify: Site configuration › Environment variables). */
function secretsFromEnv(): ConnectorSecrets {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  const key = (env['NOEMA_GEMINI_API_KEY'] ?? '').trim(),
    model = (env['NOEMA_EMBED_MODEL'] ?? '').trim(),
    paywall = /^(1|true|on|yes)$/i.test((env['NOEMA_TUTOR_PAYWALL'] ?? '').trim());
  return { ...(key ? { geminiKey: key } : {}), ...(model ? { embedModel: model } : {}), ...(paywall ? { tutorPaywall: true } : {}) };
}

/** The address the connector is served at: NOEMA_SITE_URL when set (one image for staging and production, served by
    src/composition/web-node.ts), else the build's siteUrl. */
function withSite(d: ConnectorData): ConnectorData {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  const site = (env['NOEMA_SITE_URL'] ?? '').trim().replace(/\/+$/, '');
  return site ? { ...d, config: { ...d.config, siteUrl: site } } : d;
}

export function register(d: ConnectorData = withSite(data), o: { fetch?: typeof fetch; secrets?: ConnectorSecrets } = {}): Router {
  // the picture finder (noema_image_search, noema_image_fetch) on the function's fetch
  const engine = engineFrom(
    imageLibrary(),
    Object.freeze({ version: 1, contracts, engines: nodeEngines(), roadmaps: roadmapsDomain, bridges: bridgesDomain }),
    noemaLang(), // the language courses' runtime; its words: the keys' last segments, as in the old file (the prompts and checks are English)
    { words: connectorWords(roadmapsEn, messageFormat) },
  );
  return createConnector({ ...d, engine, secrets: o.secrets ?? secretsFromEnv(), fetch: o.fetch ?? ((input, init) => fetch(input, init)) });
}

let connector: Router | null = null;
export default function handler(req: Request): Promise<Response> {
  connector ??= register();
  return connector.handler(req);
}
