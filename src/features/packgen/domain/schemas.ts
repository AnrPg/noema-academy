/**
 * The JSON shapes the AI answers in when it makes a pack in the browser (engine/packgen.js before): the subject's identity
 * and one chapter.
 */
export type JsonSchema = Readonly<Record<string, unknown>>;

/* i18n-ignore-start — the schemas (for the AI) */
export const S_META: JsonSchema = {
  type: 'object',
  required: ['title', 'emoji', 'description', 'headline', 'mantra', 'searchExamples', 'math', 'code', 'tutor'],
  properties: {
    title: { type: 'string', minLength: 2, maxLength: 80 },
    emoji: { type: 'string', minLength: 1, maxLength: 8 },
    description: { type: 'string', minLength: 10, maxLength: 200 },
    headline: { type: 'string', minLength: 5, maxLength: 120 },
    mantra: { type: 'string', minLength: 5, maxLength: 200 },
    searchExamples: { type: 'string', maxLength: 120 },
    math: { type: 'boolean' },
    code: { type: 'boolean' },
    tutor: {
      type: 'object',
      required: ['name', 'avatar', 'domain', 'examples', 'interviewer', 'simulation', 'terminology', 'examinerRole'],
      properties: {
        name: { type: 'string' },
        avatar: { type: 'string' },
        domain: { type: 'string' },
        examples: { type: 'string' },
        interviewer: { type: 'string' },
        simulation: { type: 'string' },
        terminology: { type: 'string' },
        examinerRole: { type: 'string' },
      },
    },
  },
};
export const S_CHAPTER: JsonSchema = {
  type: 'object',
  required: [
    'id',
    'num',
    'title',
    'subtitle',
    'emoji',
    'mantra',
    'objectives',
    'sections',
    'debug',
    'pitfalls',
    'flashcards',
    'exercises',
    'diagrams',
  ],
  properties: {
    id: { type: 'string', pattern: '^ch\\d\\d$' },
    num: { type: 'integer', minimum: 1 },
    title: { type: 'string', minLength: 2 },
    subtitle: { type: 'string' },
    emoji: { type: 'string' },
    mantra: { type: 'string' },
    objectives: { type: 'array', minItems: 3, maxItems: 8, items: { type: 'string', minLength: 3 } },
    sections: {
      type: 'array',
      minItems: 3,
      maxItems: 10,
      items: {
        type: 'object',
        required: ['id', 'title', 'hook', 'blocks'],
        properties: {
          id: { type: 'string', pattern: '^ch\\d\\d-s\\d\\d$' },
          title: { type: 'string', minLength: 2 },
          hook: { type: 'string' },
          blocks: { type: 'array', minItems: 3, maxItems: 24, items: { type: 'object', required: ['t'] } },
        },
      },
    },
    debug: {
      type: 'array',
      maxItems: 6,
      items: { type: 'object', required: ['id', 'title', 'section', 'symptom', 'askYourself', 'steps', 'rootCauses', 'fix'] },
    },
    pitfalls: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'object', required: ['title', 'text', 'fix'] } },
    flashcards: { type: 'array', minItems: 8, maxItems: 40, items: { type: 'object', required: ['q', 'a', 'section'] } },
    exercises: {
      type: 'array',
      minItems: 12,
      maxItems: 140,
      items: { type: 'object', required: ['id', 'type', 'section', 'difficulty', 'tags', 'explain'] },
    },
    diagrams: {
      type: 'array',
      minItems: 0,
      maxItems: 3,
      items: {
        type: 'object',
        required: ['id', 'kind', 'title', 'alt', 'items'],
        properties: {
          id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{1,30}$' },
          kind: { type: 'string', enum: ['flow', 'cycle', 'hub', 'layers', 'tree', 'compare'] },
          items: {
            type: 'array',
            minItems: 3,
            maxItems: 12,
            items: {
              type: 'object',
              required: ['id', 'label'],
              properties: { id: { type: 'string', pattern: '^[a-z0-9_-]{1,30}$' }, label: { type: 'string', minLength: 1, maxLength: 60 } },
            },
          },
        },
      },
    },
  },
};
/* i18n-ignore-end */
