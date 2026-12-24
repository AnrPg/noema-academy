/**
 * The entry of build/ai.js (tools/esbuild.mjs, kind "lazy"): the AI providers' adapters (src/adapters/claude,
 * src/adapters/gemini), which the app's AI port loads the first time an AI is asked something (src/composition/ai-door.ts).
 * It hands them over on self.__noemaAiPiece.
 */
import { claudeAI } from '../adapters/claude/index.ts';
import { geminiAI } from '../adapters/gemini/index.ts';
import { AI_PIECE_KEY, type AiPiece } from './ai-door.ts';

const piece: AiPiece = { claude: claudeAI, gemini: geminiAI };
(globalThis as Record<string, unknown>)[AI_PIECE_KEY] = piece;
