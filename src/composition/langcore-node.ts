/**
 * build/langcore-node.cjs — the language runtime for Node (CommonJS: `require('…/langcore-node.cjs')` is the NoemaLang object,
 * as `require('engine/langcore.js')` was, the file it replaces): the golden test (tools/lang_golden.mjs), the node suites, the
 * tools and the skill's scripts (scripts/langcore.js).
 * Its words are English, from tools/i18n/node.js — found next to this file's folder in the repository (build/ → ../tools/i18n)
 * or beside it in the skill (scripts/i18n/node.js), as the old file found it.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { setLangTexts, type TextParams } from '../features/languages/domain/lang-text.ts';
import { noemaLang } from './langcore-api.ts';
import { englishFormatter, englishLangTexts, type MessageFormatCtor } from './langcore-texts.ts';

interface NodeEnglish {
  english(): { messages: Record<string, string>; IntlMessageFormat: MessageFormatCtor };
}

/** The English catalog of tools/i18n/node.js, or null (then a key reads as its last segment). */
function nodeEnglish(dir: string): ((key: string, params: TextParams) => string) | null {
  const req = createRequire(path.join(dir, 'langcore-node.cjs'));
  for (const rel of [
    ['..', 'tools', 'i18n', 'node.js'],
    ['i18n', 'node.js'],
  ]) {
    try {
      const E = (req(path.join(dir, ...rel)) as NodeEnglish).english();
      return englishFormatter(E.messages, E.IntlMessageFormat);
    } catch {
      continue; // not in this layout: try the next one
    }
  }
  return null;
}

const here = typeof __dirname === 'string' ? __dirname : process.cwd();
const en = nodeEnglish(here);
if (en) setLangTexts(englishLangTexts(en));

/** The NoemaLang object; the bundle's footer (tools/esbuild.mjs, entry langcore-node) makes it module.exports itself. */
export default noemaLang();
