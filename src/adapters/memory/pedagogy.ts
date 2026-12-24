/** The pedagogy catalogue's store in memory (src/ports/pedagogy.ts): the tests' adapter and a server run without a database. */
import type { Correction, PedagogyRelease, ReleaseInfo } from '../../contracts/pedagogy.ts';
import type { ServerOutbox } from '../../ports/dispatch.ts';
import type { PedagogyCatalogStore, PedagogyUnitOfWork } from '../../ports/pedagogy.ts';

const cmp = (a: string, b: string): number => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
};

export function memoryPedagogyCatalog(): PedagogyCatalogStore {
  const releases = new Map<string, { info: ReleaseInfo; body: string }>();
  const corrections: Correction[] = [];
  return {
    put(release, info) {
      const had = releases.get(info.version);
      if (had) return Promise.resolve(had.info.hash === info.hash ? 'unchanged' : 'conflict');
      // a copy: what the caller holds later never changes what is kept
      releases.set(info.version, { info: { ...info }, body: JSON.stringify(release) });
      return Promise.resolve('created');
    },
    releases: () => Promise.resolve([...releases.values()].map(r => r.info).sort((a, b) => cmp(a.version, b.version))),
    release(version) {
      const r = releases.get(version);
      return Promise.resolve(r ? (JSON.parse(r.body) as PedagogyRelease) : null);
    },
    propose(c) {
      if (corrections.some(x => x.id === c.id)) return Promise.reject(new Error(`correction ${c.id} exists`));
      corrections.push({ ...c });
      return Promise.resolve();
    },
    corrections({ by, status, limit }) {
      return Promise.resolve(
        corrections
          .filter(c => (by === undefined || c.proposedBy === by) && (status === undefined || c.status === status))
          .sort((a, b) => b.proposedAt - a.proposedAt || (a.id < b.id ? 1 : -1))
          .slice(0, limit),
      );
    },
    decide(decisions, at, by) {
      let n = 0;
      for (const d of decisions) {
        const i = corrections.findIndex(c => c.id === d.id && c.status === 'proposed');
        const c = corrections[i];
        if (!c) continue;
        corrections[i] = { ...c, status: d.status, decidedBy: by, decidedAt: at };
        n++;
      }
      return Promise.resolve(n);
    },
  };
}

/** The unit of work over a memory store and outbox (one process, nothing to roll back to). */
export const memoryPedagogyTx =
  (catalog: PedagogyCatalogStore, outbox: ServerOutbox): PedagogyUnitOfWork =>
  work =>
    work({ catalog, outbox });
