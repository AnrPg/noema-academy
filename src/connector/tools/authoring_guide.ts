/* noema_authoring_guide — the content contract (skill workflow, CONTENT_SPEC, VISUAL, INTERACTIVE, the language rules) */
import { promised } from '../../kernel/promise.ts';
import { guideIndex, guideSection, WHOLE_PART_MAX } from '../services/guide.ts';
import { argStr, fail, text, type Tool } from '../tool.ts';

export const tool: Tool = {
  definition: {
    name: 'noema_authoring_guide',
    description:
      'The noema-academy content contract. READ IT before creating or changing a subject pack: workflow, chapter/section/exercise schema, visual exercises & pictures (sources, web, function graphs), interactive activities (every new one an educational minigame driven by the engine library: in the theory and as graded sim exercises), the glossary with its acronym appendix and the ontology map (rule pack.glossary, Q11: cards researched online beyond the sources, an ontology that classifies the field in the style of its reference ontologies), quantities, pack format. Without arguments it returns the index of the contract (every section with its id and size); then fetch only the section the current step needs (section), or a whole part under 120k characters (part). Part "engines" is the full list of engines, each in its chapter\'s own words (rule pack.engines). Part "rules" is the content rules of every pack (docs/CONNECTOR_RULES.md), the same text noema_pipeline gives with detect and resume.',
    inputSchema: {
      type: 'object',
      properties: {
        part: {
          type: 'string',
          enum: ['workflow', 'content', 'visual', 'interactive', 'engines', 'rules', 'languages', 'all'],
          description:
            'Default: the index of every part (subject packs); a part bigger than 120k characters (interactive, all) is answered with its own index. "interactive": interactive activities — every new one an educational minigame (rule pack.games), the contract (docs/INTERACTIVE.md: tiers, the interactive block, the sim exercise, the window.noema API, sim-spec@1 specs and the checks grader, h5p@1 items (.h5p files beside the pack, h5pByLocale), limits, fallbacks), the authoring playbook, the expression language of sim-spec@1 and the H5P runtime. "languages": the binding rules for language courses (docs/LANGUAGE_RULES.md — D19 first: taught through the learner\'s native language, docs/language-packs.md — and how to answer a task)',
        },
        section: {
          type: 'string',
          description:
            'One section of the contract by its id from the index (e.g. "content/quality-rules-q0-q12-binding-for-every-chapter-claude-or-gem"): its text in full, as the doc has it',
        },
      },
    },
    annotations: {
      readOnlyHint: true,
    },
  },
  handler(args, ctx) {
    return promised(() => {
      const D = ctx.env.docs,
        part = argStr(args, 'part'),
        section = argStr(args, 'section');
      const parts: Record<string, string | undefined> = {
        workflow: D.workflow,
        content: D.content,
        visual: D.visual,
        ...(D.interactive ? { interactive: D.interactive } : {}),
        ...(D.engines ? { engines: D.engines } : {}), // the full list of engines, short (rule pack.engines)
        ...(D.rules ? { rules: D.rules } : {}), // the content rules of every pack (docs/CONNECTOR_RULES.md)
      };
      const all: Record<string, string> = Object.fromEntries(
        Object.entries({ ...parts, languages: D.languages }).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''),
      );
      if (section) {
        const s = guideSection(all, section);
        return s
          ? text(s.text)
          : fail(`No section "${section}" in the contract. Call noema_authoring_guide without arguments for the index.`);
      }
      if (part === 'languages') return text(D.languages || 'No language rules in this build.'); // language courses: the binding rules (D1–D21, D19 first) + docs/language-packs.md
      if (!part) return text(guideIndex(all)); // the index: clients cut a tool answer of the whole contract (≈ 1.1M characters) short
      const whole = part === 'all' ? Object.values(parts).join('\n\n---\n\n') : (parts[part] ?? '');
      if (!whole) return text(guideIndex(all));
      return text(whole.length <= WHOLE_PART_MAX ? whole : guideIndex(all, part === 'all' ? undefined : part));
    });
  },
};
