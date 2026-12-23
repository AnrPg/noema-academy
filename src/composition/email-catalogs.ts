/** The reviewed e-mail catalogues (i18n/email/<locale>.arb, never the drafts: docs/i18n.md §6.4), for the worker. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Catalogs } from '../features/communication/application/deliver.ts';

export function loadEmailCatalogs(dir: string): Catalogs {
  const out: Record<string, Record<string, string>> = {};
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.arb')) continue;
    const raw = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>;
    const messages: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) if (!k.startsWith('@') && typeof v === 'string') messages[k] = v;
    out[f.slice(0, -'.arb'.length)] = messages;
  }
  return out;
}
