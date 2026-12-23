/* The app's script files the connector runs, in load order (= the order index.html loads them): the curriculum code, the picture library, the language courses' core. tools/connector_bundle.mjs bundles each "legacy:<path>"
   import as its text (one copy: the app's own file). The data contracts and the engine library they read are ES modules
   (src/contracts, src/engines): src/composition/connector.ts hands them to these files as NoemaCore. */
import llm from 'legacy:engine/llm.js';
import curriculum from 'legacy:engine/curriculum.js';
import imglib from 'legacy:engine/imglib.js';
import langcore from 'legacy:engine/langcore.js';
import type { LegacySource } from './legacy.ts';

const S = (path: string, text: string): LegacySource => ({ path, text });

export const LEGACY_SOURCES: readonly LegacySource[] = [
  S('engine/llm.js', llm),
  S('engine/curriculum.js', curriculum),
  S('engine/imglib.js', imglib),
  S('engine/langcore.js', langcore),
];
