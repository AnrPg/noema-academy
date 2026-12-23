/**
 * Everything another learner wants to know before choosing a subject (kept with public packs and shares: docs/SHARING.md).
 */
import type { Pack } from './model.ts';

export interface PackInfo {
  readonly counts: {
    readonly chapters: number;
    readonly sections: number;
    readonly exercises: number;
    readonly visual: number;
    readonly flashcards: number;
    readonly playbooks: number;
    readonly pictures: number;
  };
  readonly chapters: readonly { num: number | undefined; title: string | undefined; emoji: string; sections: number; exercises: number }[];
  readonly sources: readonly { title: unknown; subtitle: unknown; pages: unknown; url: string }[];
  /** pictures and embedded videos, audio, animations that may not be shared further */
  readonly restricted: number;
  readonly language: string;
  readonly version: string | null;
  readonly sizeKB: number;
  readonly ownerName: string;
  readonly math: boolean;
  readonly code: boolean;
  readonly i18n?: unknown;
  readonly contentLocales?: readonly string[];
}

const web = (x: unknown): string => (typeof x === 'string' && /^https?:/.test(x) ? x : '');

export function packInfo(p: Pack, ownerName: string): PackInfo {
  const ch = p.chapters,
    media = p.media ?? {};
  const sum = (f: (c: Pack['chapters'][number]) => number): number => ch.reduce((a, c) => a + f(c), 0);
  return {
    counts: {
      chapters: ch.length,
      sections: sum(c => (c.sections ?? []).length),
      exercises: sum(c => (c.exercises ?? []).length),
      visual: sum(c => (c.exercises ?? []).filter(e => /^img_/.test(e.type ?? '')).length),
      flashcards: sum(c => (c.flashcards ?? []).length),
      playbooks: sum(c => (c.debug ?? []).length),
      pictures: Object.keys(media).length,
    },
    chapters: ch.map(c => ({
      num: c.num,
      title: c.title,
      emoji: c.emoji ?? '',
      sections: (c.sections ?? []).length,
      exercises: (c.exercises ?? []).length,
    })),
    sources: (p.sources?.sources ?? []).map(s => ({
      title: s['title'],
      subtitle: s['subtitle'] ?? '',
      pages: s['pages'] ?? '',
      url: web(s['url']) || web(s['file']),
    })),
    restricted: [...Object.values(media), ...Object.values(p.multimedia ?? {})].filter(m => !!m['restricted']).length,
    language: p.subject.language ?? '',
    version: p.version ?? null,
    sizeKB: Math.round(JSON.stringify(p).length / 1024),
    ownerName,
    math: !!p.subject.features?.['math'],
    code: !!p.subject.features?.['code'],
    ...(p.subject.i18n ? { i18n: p.subject.i18n } : {}), // docs/i18n.md §10
    ...(p.translations ? { contentLocales: Object.keys(p.translations) } : {}),
  };
}
