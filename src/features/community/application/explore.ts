/**
 * 🌍 Explore (docs/SHARING.md): every public subject — the library's own and those learners published — and how to study one:
 * a library subject opens; a public one is downloaded the first time (a new version again), then opens.
 */
import type { CommunityDeps, PublicListRow } from './ports.ts';

/** A subject of the library or of the account, as Explore needs it. */
export interface KnownSubject {
  readonly id: string;
  readonly title?: string;
  readonly emoji?: string;
  readonly description?: string;
  readonly language?: string;
  readonly contentLang?: string;
  readonly group?: string;
  readonly counts?: unknown;
  readonly chapters?: unknown;
  readonly sources?: unknown;
  readonly origin?: string;
  readonly version?: string | null;
  readonly owner?: string;
  readonly system?: boolean;
}
export interface ExploreItem {
  readonly kind: 'library' | 'public';
  readonly id: string;
  readonly title: string | undefined;
  readonly emoji: string | undefined;
  readonly description: string | undefined;
  readonly language: string | null | undefined;
  readonly contentLang: string | undefined;
  readonly counts: unknown;
  readonly meta: { readonly [key: string]: unknown };
  readonly owner?: string;
  readonly owner_name?: string | null | undefined;
  readonly updated_at?: string | undefined;
  readonly domain: string;
}
export interface ExploreDeps extends CommunityDeps {
  /** the library's subjects (library/registry.js), in the learner's language */
  librarySubjects(): readonly KnownSubject[];
  /** the account's subjects */
  subjectsOf(acc: string): Promise<readonly KnownSubject[]>;
  /** a public subject's words in the learner's language */
  localize(r: {
    title?: string | undefined;
    description?: string | undefined;
    language?: string | undefined;
    i18n?: unknown;
    contentLocales?: unknown;
  }): {
    title?: string;
    description?: string;
    contentLang?: string;
  };
  /** the field of a subject (NoemaCurriculum.domainOf), 'other' when none */
  domainOf(s: { group?: string | undefined; title?: string | undefined; description?: string | undefined }): string;
  /** the cloud's answer is not waited for longer than this */
  readonly cloudWaitMs: number;
  /** rejects after `ms` */
  timeout(ms: number): Promise<never>;
}

export function createExplore(d: ExploreDeps) {
  async function publicSubjects(
    acc: string,
  ): Promise<{ all: ExploreItem[]; study: (s: ExploreItem, choose: (s: unknown) => unknown) => Promise<unknown> }> {
    let pub: readonly PublicListRow[] = [];
    try {
      // a cloud that does not answer never holds the library's own subjects back
      if (d.cloud.available()) pub = (await Promise.race([d.cloud.listPublic(), d.timeout(d.cloudWaitMs)])) ?? [];
    } catch (e) {
      d.report(e, 'explore.public', 'info');
    }
    const mine = new Map((await d.subjectsOf(acc)).map(s => [s.id, s] as const));
    const libs = d.librarySubjects();
    const lib = libs
      .filter(s => !s.owner && !s.system)
      .map((s): Omit<ExploreItem, 'domain'> => ({
        kind: 'library',
        id: s.id,
        title: s.title,
        emoji: s.emoji,
        description: s.description,
        language: s.language,
        contentLang: s.contentLang,
        counts: s.counts,
        meta: { counts: s.counts, chapters: s.chapters, sources: s.sources, language: s.language },
      }));
    const users = pub.map((r): Omit<ExploreItem, 'domain'> => {
      const meta = r.meta ?? {};
      const L = d.localize({
        title: r.title,
        description: r.description,
        language: r.language ?? undefined,
        i18n: meta['i18n'],
        contentLocales: meta['contentLocales'],
      });
      return {
        kind: 'public',
        id: r.subject_id,
        owner: r.owner,
        owner_name: r.owner_name,
        title: L.title,
        emoji: r.emoji,
        description: L.description,
        language: r.language,
        contentLang: L.contentLang,
        counts: meta['counts'] ?? {},
        meta,
        updated_at: r.updated_at,
      };
    });
    const groupOf = (s: Omit<ExploreItem, 'domain'>): string | undefined =>
      (typeof s.meta['group'] === 'string' ? s.meta['group'] : undefined) ?? libs.find(x => x.id === s.id)?.group;
    const all: ExploreItem[] = [...lib, ...users].map(s => ({
      ...s,
      domain: d.domainOf({ group: groupOf(s), title: s.title, description: s.description }),
    }));
    const study = async (s: ExploreItem, choose: (s: unknown) => unknown): Promise<unknown> => {
      if (s.kind === 'library') return choose(s);
      const have = mine.get(s.id);
      if (have && have.origin !== 'library' && (have.version ?? null) === ((s.meta['version'] as string | null | undefined) ?? null))
        return choose(have);
      d.toast('⬇️ ' + d.t('loader.explore.getting', { title: s.title ?? s.id }));
      const owner = s.owner ?? '';
      const p = (await d.cloud.publicPack(owner, s.id)) as { subject: { id: string; title?: string } };
      if (d.library.takenId(p.subject.id)) p.subject.id = p.subject.id + '-' + d.slug(s.owner_name || 'shared');
      const added = await d.library.importPack(acc, p, {
        publicFrom: owner,
        publicOwner: s.owner_name || '',
        publicId: s.id,
        publicAt: s.updated_at ?? null,
      });
      const failed = await d.library.attachSharedFiles(acc, p, 'noema-public');
      if (failed?.length) d.toast('⚠️ ' + d.t('loader.files.failed', { n: failed.length, files: failed.join(', ') }), 6000);
      d.toast('📥 ' + d.t('loader.explore.added', { title: p.subject.title ?? p.subject.id }));
      return choose(added);
    };
    return { all, study };
  }
  return { publicSubjects };
}
