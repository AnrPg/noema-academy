/**
 * 🔔 The bell's list (docs/SHARING.md): shares and invitations from the cloud, the updates that wait for the learner (shared
 * Roadmaps and their steps, subjects taken from 🌍 Explore, 💬→📖 lesson updates) and the news kept on this device. The
 * object keeps the shape the frame and the community screens read (window.Noema.notes: pending, listeners, on, acc …).
 */
import { publicCards, rowIds, subjectUpdates, type SubjectUpdate } from '../domain/updates.ts';
import type { CommunityDeps, Note } from './ports.ts';

const REFRESH_MS = 120e3;
const str = (x: unknown): string => (typeof x === 'string' ? x : '');

/** ⬆️ A new version of a subject taken from Explore: take it, or keep mine. */
export function createSubjectUpdates(d: CommunityDeps) {
  return {
    list: [] as SubjectUpdate[],
    async check(acc: string): Promise<SubjectUpdate[]> {
      const cards = publicCards(d.library.publicCards(acc));
      if (!cards.length) return (this.list = []);
      const rows = await d.cloud.publicRows(rowIds(cards)).catch(() => null);
      if (!rows) return this.list;
      const R = d.sharedRoadmaps();
      this.list = subjectUpdates(cards, rows, id => R?.assignedSteps(acc, id) ?? 0);
      return this.list;
    },
    /** ⬆️ The new version: the same subject id, so progress, notes and conversations stay; steps it teaches are re-planned. */
    async apply(acc: string, u: SubjectUpdate): Promise<{ readonly id: string }> {
      const p = (await d.cloud.publicPack(u.owner, u.publicId)) as { subject: { id: string } };
      p.subject.id = u.subject;
      const s = await d.library.importPack(acc, p, {
        publicFrom: u.owner,
        publicOwner: u.from_name || '',
        publicId: u.publicId,
        publicAt: u.at,
      });
      await attachSharedFiles(d, acc, p, 'noema-public');
      this.list = this.list.filter(x => x.id !== u.id);
      return s;
    },
    keep(acc: string, u: SubjectUpdate): void {
      d.library.keepMine(acc, u.subject, u.mark);
      this.list = this.list.filter(x => x.id !== u.id);
    },
  };
}
export type SubjectUpdates = ReturnType<typeof createSubjectUpdates>;

/** The source files that came with a shared or public subject → this account; the learner hears what failed. */
export async function attachSharedFiles(d: CommunityDeps, acc: string, p: unknown, bucket: string): Promise<void> {
  const failed = await d.library.attachSharedFiles(acc, p, bucket);
  if (failed?.length) d.toast('⚠️ ' + d.t('loader.files.failed', { n: failed.length, files: failed.join(', ') }), 6000);
}

/** The bell's list (window.Noema.notes). */
export function createNotes(d: CommunityDeps, updates: SubjectUpdates) {
  let stopTimer: (() => void) | null = null;
  let curOn = false,
    visibleOn = false;
  const notes = {
    pending: [] as Note[],
    remote: [] as Note[],
    listeners: [] as ((list: readonly Note[]) => void)[],
    acc: null as string | null,
    on(f: (list: readonly Note[]) => void): void {
      this.listeners.push(f);
      f(this.pending);
    },
    /** An answered share or invitation leaves the list and the cloud's copy kept here (else local() would bring it back). */
    drop(id: string): void {
      this.remote = this.remote.filter(x => x.id !== id);
      this.pending = this.pending.filter(x => x.id !== id);
      this.emit();
    },
    emit(): void {
      for (const f of this.listeners)
        try {
          f(this.pending);
        } catch (e) {
          d.report(e, 'loader.notes.listener', 'error');
        }
    },
    /** 🔔 = shares and invitations (from the cloud) + updates that wait for the learner + news kept here. */
    local(): Note[] {
      let lessons: readonly Note[] = [];
      try {
        lessons = d.lessonUpdates()?.bell(this.acc ?? '') ?? [];
      } catch (e) {
        d.report(e, 'loader.notes.lessonup', 'warning');
      }
      this.pending = [
        ...this.remote,
        ...(d.sharedRoadmaps()?.updates(this.acc ?? '') ?? []),
        ...updates.list,
        ...lessons,
        ...d.news(this.acc),
      ];
      this.emit();
      return this.pending;
    },
    async refresh(): Promise<Note[]> {
      const acc = this.acc;
      if (!acc || !d.cloud.isAccount(acc)) return this.pending;
      try {
        const subs = (await d.cloud.incomingShares()) ?? [];
        // 👥 invitations to Roadmaps (src/features/roadmaps/application/share.ts), in the same bell and banner
        const R = d.sharedRoadmaps();
        const curs = R
          ? (
              (await R.invites().catch((e: unknown) => {
                d.report(e, 'loader.notes.curricula', 'info');
                return [];
              })) ?? []
            ).map(i => {
              const meta = (i['meta'] ?? {}) as Record<string, unknown>;
              return {
                ...i,
                id: 'cur:' + str(i['curriculum']),
                kind: 'curriculum',
                from_name: str(i['owner_name']),
                meta: { ...meta, counts: meta['counts'] ?? {} },
              };
            })
          : [];
        await updates.check(acc).catch((e: unknown) => {
          d.report(e, 'loader.notes.updates', 'info');
        });
        this.remote = [...subs, ...curs];
        this.local();
      } catch (e) {
        d.report(e, 'loader.notes', 'info');
      }
      return this.pending;
    },
    start(acc: string): void {
      this.acc = acc;
      this.local(); // 🔔 news kept on this device shows at once, for every kind of account
      if (!d.cloud.isAccount(acc)) return;
      void this.refresh();
      stopTimer?.();
      stopTimer = d.every(REFRESH_MS, () => void this.refresh());
      if (!visibleOn) {
        visibleOn = true;
        d.onVisible(() => void this.refresh());
      }
      const R = d.sharedRoadmaps();
      if (!curOn && R) {
        curOn = true;
        R.onChange(() => this.local());
      }
    },
    /** An update: take it (true) or keep mine (false). A shared map's changes open their review (you tick what you take). */
    async update(sh: Note, take: boolean): Promise<void> {
      const acc = this.acc ?? '',
        done = (): void => {
          this.local();
        },
        R = d.sharedRoadmaps();
      if (sh.kind === 'curupdate') {
        if (take) {
          await R?.reviewChanges(acc, str(sh['curriculum']), done);
          return;
        }
        await R?.takeChanges(acc, str(sh['curriculum']), []);
        done();
        return;
      }
      if (sh.kind === 'stepupdate') {
        if (take) await R?.download(acc, str(sh['curriculum']), str(sh['node']));
        else R?.keepStep(acc, str(sh['curriculum']), str(sh['node']));
        done();
        return;
      }
      if (sh.kind === 'subjupdate') {
        const u = updates.list.find(x => x.id === sh.id) ?? (sh as unknown as SubjectUpdate);
        if (take) await updates.apply(acc, u);
        else updates.keep(acc, u);
        done();
        return;
      }
      if (sh.kind === 'lessonupdate') {
        // 💬→📖 Claude's changes to a lesson (docs/LESSON_UPDATES.md): Review opens them
        if (take) d.lessonUpdates()?.review(sh['request']);
        else await d.lessonUpdates()?.decline(sh['request']);
        done();
      }
    },
    async accept(sh: Note): Promise<Readonly<Record<string, unknown>>> {
      const acc = this.acc ?? '';
      if (sh.kind === 'curriculum') {
        // 👥 join a shared Roadmap: my own progress, the steps prepared together
        const R = d.sharedRoadmaps();
        if (!R) throw new Error('no shared Roadmaps on this page');
        const c = await R.join(acc, str(sh['curriculum']));
        this.drop(sh.id);
        return { kind: 'curriculum', curriculum: c.id, title: c.title || c.goal };
      }
      const p = (await d.cloud.downloadShared(sh.id)) as { subject: { id: string } };
      const who = str(sh['from_name']);
      if (d.library.takenId(p.subject.id)) p.subject.id = p.subject.id + '-' + d.slug(who || 'shared');
      const added = await d.library.importPack(acc, p, { sharedBy: who || str(sh['from_email']), sharedAt: d.now() });
      await attachSharedFiles(d, acc, p, 'noema-shared');
      await d.cloud.answerShare(sh.id, true);
      this.drop(sh.id);
      return added;
    },
    async reject(sh: Note): Promise<void> {
      if (sh.kind === 'curriculum') await d.sharedRoadmaps()?.decline(str(sh['curriculum']));
      else await d.cloud.answerShare(sh.id, false);
      this.drop(sh.id);
    },
  };
  return notes;
}
export type Notes = ReturnType<typeof createNotes>;
