/* The app's script files the connector runs, in load order (= the order index.html loads them): the model calls, the picture
   library (the language courses' runtime is TypeScript: src/composition/connector.ts hands it to engineFrom as NoemaLang; the Roadmap builder and its services are typed code src/connector/engine/index.ts
   imports). tools/connector_bundle.mjs bundles each "legacy:<path>" import as its text (one copy: the app's own file). The data contracts and the engine library they read are ES modules
   (src/contracts, src/engines): src/composition/connector.ts hands them to these files as NoemaCore. */
import llm from 'legacy:engine/llm.js';
import imglib from 'legacy:engine/imglib.js';
import type { LegacySource } from './legacy.ts';

const S = (path: string, text: string): LegacySource => ({ path, text });

export const LEGACY_SOURCES: readonly LegacySource[] = [
  S('engine/llm.js', llm),
  S('engine/imglib.js', imglib),
];
