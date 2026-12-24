/* The Roadmaps' English words in the Claude connector (bundled by tools/connector_bundle.mjs: its `legacy:` imports are the
   text of the app's own files). The connector stores some records itself — a Roadmap made by noema_create_roadmap, with
   its first log line — and hands Claude the tasks' labels: with this they read as the app's English words, not as keys
   (i18n/roadmaps/en.arb, formatted by the app's vendored intl-messageformat, as src/features/i18n formats them). Only the
   connector's composition root (src/composition/connector.ts) hands the two texts: its `legacy:` imports. */
import type { ServiceTexts } from '../features/roadmaps/application/services.ts';
import { plainErr } from '../features/roadmaps/application/services.ts';
import { runLegacy } from '../connector/engine/legacy.ts';
import { englishFormatter, type MessageFormatCtor } from './langcore-texts.ts';

/** The English messages of an .arb catalog (its @metadata left out). */
export function arbMessages(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(JSON.parse(text) as Record<string, unknown>))
    if (!k.startsWith('@') && typeof v === 'string') out[k] = v;
  return out;
}

/** The connector's words: English, as the app says them. catalog: i18n/roadmaps/en.arb · formatter: the text of
    engine/vendor/intl-messageformat.iife.js. */
export function connectorWords(catalog: string, formatter: string): ServiceTexts {
  // the vendored formatter is a classic script (var IntlMessageFormat = …): run in a scope of its own, nothing global
  const scope = runLegacy([
    { path: 'engine/vendor/intl-messageformat.iife.js', text: formatter + '\nwindow.IntlMessageFormat = IntlMessageFormat;' },
  ]);
  const M = scope['IntlMessageFormat'] as MessageFormatCtor | { IntlMessageFormat?: MessageFormatCtor; default?: MessageFormatCtor };
  const ctor = typeof M === 'function' ? M : (M.IntlMessageFormat ?? M.default);
  if (!ctor) throw new Error('the vendored intl-messageformat has no constructor');
  const en = englishFormatter(arbMessages(catalog), ctor);
  return { t: (k, p) => en(k, p ?? {}), err: plainErr };
}
