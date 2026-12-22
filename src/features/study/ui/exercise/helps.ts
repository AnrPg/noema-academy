/**
 * The round's helps on an exercise card (docs/UI_MAP.md, the round): hints one level at a time and "what
 * happened?" after a wrong answer, over the host's learning loop (host.loop). The ladder is the domain's (H1 notice,
 * H2 the element that matters, H3 the principle, H4 a worked example like it, H5 the solution); the words of each level
 * come from the pack itself, never from an AI: the section the exercise is in, its hook or first paragraph, a flashcard or
 * another exercise of that section with its explanation. The solution is the card's own reveal (the answer then counts
 * as not known).
 */
import type { Exercise } from '../../domain/pack.ts';
import type { StudyApp } from '../app.ts';
import type { HintForm } from '../host.ts';

/** one hint as the card shows it: its label (a key's text) and its body (pack text, drawn with F) */
export interface HintView {
  readonly level: number;
  readonly form: HintForm;
  readonly label: string;
  readonly body: string;
  /** a second line (a worked example's answer) */
  readonly more?: string;
}

const plain = (x: unknown): string => (typeof x === 'string' || typeof x === 'number' ? String(x) : '');

/** The words of hint `form` on `ex` (null: the solution, which is the card's reveal). */
export function hintView(app: StudyApp, ex: Exercise, level: number, form: HintForm): HintView | null {
  if (form === 'solution') return null;
  const sec = app.course.section(ex.section);
  if (form === 'notice') return { level, form, label: app.t('engine.hint.notice'), body: app.t('engine.hint.noticeBody') };
  if (form === 'element')
    return sec
      ? { level, form, label: app.t('engine.hint.element'), body: app.t('engine.hint.elementBody', { section: sec.title }) }
      : { level, form, label: app.t('engine.hint.element'), body: app.t('engine.hint.noticeBody') };
  if (form === 'principle') {
    const first = sec?.blocks.find(b => b.t === 'p' && plain(b.text).trim())?.text;
    const body = plain(sec?.hook).trim() || plain(first).trim();
    return {
      level,
      form,
      label: app.t('engine.hint.principle'),
      body: body || app.t('engine.hint.elementBody', { section: sec?.title ?? '' }),
    };
  }
  // a worked example like it: a flashcard of the same section, else another exercise of it with its explanation
  const ch = app.course.chapterOf(ex);
  const card = ch?.flashcards.find(f => f.section === ex.section && plain(f.q).trim() && plain(f.a).trim());
  if (card) return { level, form, label: app.t('engine.hint.example'), body: plain(card.q), more: plain(card.a) };
  const other = ch?.exercises.find(e => e.id !== ex.id && e.section === ex.section && e.q && e.explain);
  if (other) return { level, form, label: app.t('engine.hint.example'), body: other.q ?? '', more: other.explain ?? '' };
  return { level, form, label: app.t('engine.hint.example'), body: app.t('engine.hint.noExample') };
}
