/* Shared by the noema_tutor_* tools (docs/TUTOR_MODE.md): the skill's core rules as the connector hands them to any LLM. */
import type { ToolContext } from '../tool.ts';
import { TUTOR_VERSION } from '../services/tutor.ts';

/** The core rules of tutor mode: skill/noema-tutor/SKILL.md without its front matter (bundled as docs.tutor), so an agent
    that has no skill installed — ChatGPT, Gemini, a claude.ai account without it — gets the same rules from the tools. */
export function coreRules(ctx: ToolContext): string {
  const md = ctx.env.docs.tutor ?? '';
  const body = md.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  return body
    ? `# THE TUTOR'S RULES (${TUTOR_VERSION}) — follow them in every reply of this chat\n\n${body}`
    : `# THE TUTOR'S RULES (${TUTOR_VERSION})\nThe questionnaire first; ≥ 3 new hard exercises (no recall) after every teaching reply, checked by noema_tutor_turn before you send, answered without typing (think, Reveal, tick the rubric points; or tap options); never a solution before the learner tried; a verdict on every answer; cite the sources; nothing used before it is taught; never invent a citation, number or URL.`;
}
