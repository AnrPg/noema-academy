/**
 * The words the generator sends to the AI (engine/packgen.js before): the research, the subject's identity, each chapter
 * and each translation. English on purpose: they are prompts, never shown to the learner.
 */
/* i18n-ignore-start — prompts for the AI */
import type { AuthoringSpec, ChapterPlan, MaterialText } from './pack.ts';

/** How the AI describes a diagram the app draws (src/features/packgen/domain/diagram.ts). */
export const DIAGRAM_KIT = `## Diagrams you draw (the app renders them; DO NOT write SVG)
Each chapter has "diagrams": 0–2 objects — only a diagram with real teaching value (how parts connect, an order, a cycle, a comparison the text alone cannot show); none is better than a decorative one — { "id": "lowercase-id", "kind": "flow|cycle|hub|layers|tree|compare", "title": "short", "alt": "what the picture shows", "caption": "one line", "items": [ { "id": "lowercase_id", "label": "2–5 words", "note": "one teaching sentence" , "parent": "item id (tree only)", "group": 0 or 1 (compare only) } ], "groups": ["left heading", "right heading"] (compare only), "links": [["from item id", "to item id", "optional label"]] (hub/layers/compare only) }.
- flow = a process left→right (3–8 steps, in order); cycle = a loop (3–7); hub = items[0] in the centre and 3–7 parts around it; layers = stacked levels top→bottom (3–7); tree = hierarchy via "parent" (4–12); compare = two columns (group 0 / group 1, 2–6 each).
- Every item becomes a clickable region of the picture whose id is the item id and whose label is the item label.
- Use the diagram in a {"t":"figure","media":"<diagram id>"} block of the section that teaches it, and in ≥ 3 picture exercises of ≥ 2 kinds, e.g.
  {"type":"img_hotspot","media":"<id>","answer":["item_id"],"q":"Click the part that …"}, {"type":"img_sequence","media":"<id>","answer":["a","b","c"],"q":"Trace …"} (flow/cycle),
  {"type":"img_drag","media":"<id>","distractors":["a wrong label"],"q":"Drag the labels…"}, {"type":"img_label","media":"<id>","targets":["a","b"],"q":"Name the covered parts"},
  {"type":"img_select","media":"<id>","q":"Pick the right label for each part"}, {"type":"img_occlusion","media":"<id>","q":"Recall each covered part"}.`;

export const RESEARCH_SYSTEM =
  'You are a meticulous subject-matter researcher. Use Google Search. Prefer official documentation, standards bodies, university courses, open textbooks, reference works and review articles. Be precise and current; never invent facts.';

export const researchPrompt = (brief: string, lang: string): string =>
  `${brief}\n\nWrite a dense research brief (in ${lang}) for a teacher who will write this course: for EVERY planned chapter give the key definitions, principles, facts and numbers, formulas or procedures, worked examples, common misconceptions and pitfalls, typical errors and how to diagnose them, and current best practice. Cite sources inline as [n].`;

export const META_SYSTEM = 'You design study apps. Answer in JSON only.';

export const metaPrompt = (brief: string, lang: string): string =>
  `${brief}\n\nCreate the identity of this subject in ${lang}: title (the node title), one emoji, a one-line description, hero headline (may use **bold**), one-sentence mantra (the mental model), searchExamples (3–5 comma-separated concepts), math (true if formulas matter), code (true if code matters), and a Socratic tutor persona: name, avatar (one emoji), domain, examples (concrete examples to use), interviewer, simulation, terminology (key terms in quotes), examinerRole.`;

export interface ChapterPromptInput {
  readonly brief: string;
  readonly mt: MaterialText | null;
  readonly research: string | undefined;
  readonly i: number;
  readonly plan: readonly ChapterPlan[];
  readonly ch: ChapterPlan;
  readonly id: string;
  readonly lang: string;
  readonly S: AuthoringSpec;
}

export function chapterPrompt(p: ChapterPromptInput): string {
  const { brief, mt, research, i, plan, ch, id, lang, S } = p;
  return (
    `${brief}\n\n` +
    (mt
      ? `## The learner's material for this chapter (THE source — teach from it and stay faithful to it; do not add theory it does not contain beyond brief connecting explanations; page markers are in [brackets])\n${mt.text}`
      : `## Research brief (from Google Search; cite nothing, but stay faithful to it)\n${(research || '').slice(0, 24000)}`) +
    `\n\n## Write chapter ${i + 1} of ${plan.length} now: “${ch.title}”\nTeaching goals: ${(ch.goals || []).join('; ')}\nMust cover: ${(ch.coverage || []).join('; ')}\nEarlier chapters of this node: ${
      plan
        .slice(0, i)
        .map(x => x.title)
        .join('; ') || '(none)'
    } — do not repeat them.\n\nFIRST RULE, before every other one (Q0, gradual introduction): nothing is used before it is taught — no term, quantity, unit, symbol or acronym appears in a section, an exercise (question, options, explanation, answer unit), a card or a playbook before the section that introduces it, and no concept before the ones it is built on (never ampere-hours before current, never amperes before saying what current is); one focus per page: each section teaches one idea (section.focus) with at most 3 new concepts; depth: ≥ 400 words of teaching text per section in short blocks (definition in bold, mechanism, real sizes, a worked example, what it is confused with, a think-first reveal); the knowledge map lists the concept ladder first (map.concepts: terms, units, symbols, in = its section, def, needs; map.known: what it uses from earlier chapters, earlier Roadmap steps @id or everyday life) and the checker refuses any text that uses a concept too early.\n\nRules: language ${lang}. Chapter id "${id}", num ${i + 1}. 3–8 sections with ids "${id}-s01"…; 4–14 blocks each, varied (p, list, table, compare, flow, callout, reveal, ask, terms, code/diagram when useful, a figure only for a diagram that teaches). ≥ 4 exercises per section with ids "${id}-e001"…; in the chapter every exercise type that makes sense for it ≥ 3 times (from mcq, tf, odd, order, match, bucket, cloze, scenario, free; spotbug and write when the subject has code, calc when it has math; the picture types img_hotspot, img_sequence, img_reveal, img_drag, img_label, img_select, img_occlusion on your diagrams — no type forced where it does not fit); every picture exercise decided by what stays visible: for each answer the visible cue that leads to it (cues), never names dragged onto boxes placed to fit, never numbered steps whose flow is not drawn, graphs with axis titles and units, every focus tag that makes sense (concept, pitfall, debug, exam, interview, compare; syntax with code, calc with math) ≥ 3 times, every exam exercise a real exam trap — the counts are a guide, not a target; ≥ 25 % tagged pitfall/debug/exam; every explanation teaches why the right answer is right and why the tempting one is wrong. 8–25 flashcards, ≥ 1 pitfall, debug playbooks where the topic has failure modes. Quality rules Q1–Q8 of the contract: the [page markers] are for you only — no text the learner sees mentions a page, a question number, "the source" or the order the material lists things in; write any question or example of the material out in full and put its origin in "cite" {"src","loc"}. Every exercise, question or problem of the material becomes an exercise, written out in full: when the material gives the solution, take its result as correct but write a more detailed, insightful explanation in your own words; when it does not, solve it twice and check. Never drop one of them to meet the mix (difficulty, recall/apply, types, focus): add your own exercises on top, or lightly adjust some of them into the needed type, focus or difficulty, keeping their substance, answer and cite. The theory has all three kinds of table, each a table block with "kind": "compare" (a comparative matrix: confusable concepts side by side against the same criteria, ≥ 3 columns), "summary" (categorises or sums up the chapter's concepts, ≥ 3 rows) and "breakdown" (related concepts, one row each, broken down across ≥ 3 parameter columns). Exercises test the idea, never the specifics of a lesson's example: never point at "the example above"; an exercise that uses an example writes it out in full (data, code, table — it is also shown alone in drills and the Mistakes gym) and asks a question that needs thinking about it (only an interesting case in itself may be tested as such); no trivial look-ups. Every diagram is explained in detail right after it in a paragraph: what it shows, how to read it, what it teaches. Every exercise has "lr" (a short id of the learnable it tests; several exercises of different types per learnable are wanted), "think" (recall | explain | apply | discriminate | analyze | evaluate | create — recall ≤ 25 %, apply or higher ≥ 40 %) and "mode" where a paradigm of the contract fits; difficulty 1 / 2 / 3 ≈ 20 / 25 / 55 %, each label earned (1: the lesson states the answer; 2: one step beyond; 3: two or more steps, listed in "beyond"); the tag exam only for a real exam trap with its "trap" {option, misconception, evidence}, easy → hard inside each section; no trivial items; every explanation ≥ 2 sentences and "why" for every mcq option. Use the critical-thinking types where they fit: "flaw" (find the wrong line of a worked solution and why), "case" (one situation, 2–4 parts), "predict" (commit, then "outcome"), "tree" (decision tree), "inquiry" (which question or test tells the most, "scores" 0–3) and "debate" (any side, then its strongest objection) — schemas in the contract. ${S.content ? '' : 'Follow the noema-academy content format.'}`
  );
}

export const chapterSystem = (S: AuthoringSpec): string =>
  `You are an expert teacher and instructional designer writing one chapter of a noema-academy subject pack as JSON. Follow the content contract exactly.\n\n${S.content || ''}\n\n${S.visual ? S.visual.split('## 5.')[0] : ''}\n\n${DIAGRAM_KIT}`;

export const translationSystem = (lang: string, loc: string, name: string): string =>
  `You are a professional translator of course material. Translate one chapter of a study pack from ${lang} into ${loc} (${name}), naturally and precisely, with the subject's established terms in ${loc}. Answer in JSON only.`;

export const translationPrompt = (loc: string, src: unknown): string =>
  `Translate every text the learner reads in this chapter (titles, theory, questions, options, explanations, feedback, cards, playbooks, pitfalls) into ${loc}. Keep EXACTLY: every "id", "type", "section", "media", "t", "kind", "answer", "ok", "bucket", "to", numbers, the order and length of every list, every code block and inline code, formulas and LaTeX, and the [[…]] gaps of cloze texts (translate the words inside them). Return the whole chapter.\n\n${JSON.stringify(src)}`;
/* i18n-ignore-end */
