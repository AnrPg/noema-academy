/**
 * The options' error tags for the class's misconception map (docs/adr/047): they come from the packs on the teacher's
 * device, never from the server. A screen asks for them with a bubbling, composed `noema-inst-option-tags` event (the
 * context protocol, like the UI's services); the root that owns the device's library answers with `provideOptionTags`.
 * Nobody answers: the map counts the wrong options without tags.
 *
 *   provideOptionTags(host, subjects => …tags of the packs of these subjects…)   // the root, once
 *   await requestOptionTags(el, ['maths'])                                       // a screen
 *
 * `optionTagsOf(subject, chapters)` reads them from a pack's chapters (noema.chapter/v1: each exercise's `whyTags`, one
 * per option, and its exam trap): the choice is the option's index, as the learning log keeps it.
 */
import type { OptionTag } from '../../../contracts/insight.ts';

export const OPTION_TAGS_EVENT = 'noema-inst-option-tags';

export interface OptionTagsRequest {
  readonly subjects: readonly string[];
  tags: Promise<readonly OptionTag[]> | null;
}

/** the tags the device has for these subjects (none when nothing answers or it fails) */
export async function requestOptionTags(el: EventTarget, subjects: readonly string[]): Promise<readonly OptionTag[]> {
  const detail: OptionTagsRequest = { subjects, tags: null };
  el.dispatchEvent(new CustomEvent<OptionTagsRequest>(OPTION_TAGS_EVENT, { detail, bubbles: true, composed: true }));
  try {
    return ((await detail.tags) ?? []).slice(0, 2000);
  } catch {
    return [];
  }
}

/** answers every request for tags that bubbles up to `host`; → a function that stops answering */
export function provideOptionTags(host: EventTarget, read: (subjects: readonly string[]) => Promise<readonly OptionTag[]>): () => void {
  const answer = (e: Event): void => {
    const d = (e as CustomEvent<OptionTagsRequest>).detail;
    if (d.tags) return;
    d.tags = read(d.subjects);
    e.stopPropagation();
  };
  host.addEventListener(OPTION_TAGS_EVENT, answer);
  return () => {
    host.removeEventListener(OPTION_TAGS_EVENT, answer);
  };
}

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : {});
const str = (x: unknown): string | undefined => (typeof x === 'string' && x !== '' ? x : undefined);

/** the tags of a pack's options: per exercise and wrong option, its misconception and/or failure subtype */
export function optionTagsOf(subject: string, chapters: readonly unknown[]): OptionTag[] {
  const out = new Map<string, OptionTag>();
  for (const ch of chapters)
    for (const e of Array.isArray(obj(ch)['exercises']) ? (obj(ch)['exercises'] as unknown[]) : []) {
      const x = obj(e);
      const item = str(x['id']);
      if (!item) continue;
      const tags = Array.isArray(x['whyTags']) ? (x['whyTags'] as unknown[]) : [];
      tags.forEach((t, i) => {
        const misconception = str(obj(t)['misconception']),
          failure = str(obj(t)['failure']);
        if (misconception || failure)
          out.set(`${item}|${String(i)}`, {
            subject,
            item,
            choice: String(i),
            ...(misconception ? { misconception } : {}),
            ...(failure ? { failure } : {}),
          });
      });
      const trap = obj(x['trap']);
      if (typeof trap['option'] === 'number' && str(trap['misconception']) && !out.has(`${item}|${String(trap['option'])}`))
        out.set(`${item}|${String(trap['option'])}`, { subject, item, choice: String(trap['option']), misconception: `trap:${item}` });
    }
  return [...out.values()];
}
