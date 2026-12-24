/**
 * The entry of build/authoring.js (tools/esbuild.mjs, kind "lazy"): the content contract's texts, bundled from their sources
 * at build time (no generated file). NoemaCore.authoring.spec() (src/composition/authoring-door.ts) runs it the first time.
 * The only module with a side effect on import.
 */
import content from '../../tools/CONTENT_SPEC.md';
import visual from '../../docs/VISUAL.md';
import { AUTHORING_PIECE_KEY, type AuthoringSpec } from './authoring-door.ts';

(globalThis as Record<string, unknown>)[AUTHORING_PIECE_KEY] = Object.freeze({ content, visual } satisfies AuthoringSpec);
