/**
 * TenancyStore in memory (tests, and noema-api without a database). The row-level rules of
 * cloud/sql/institutions/002_tenancy.sql are kept in code: a person sees only the tenants they belong to and their own
 * memberships. A unit of work that throws leaves nothing behind (its changes and its events are dropped).
 */
import { holds, MANAGERS, type Membership, type Tenant } from '../../contracts/tenancy.ts';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import type { ServerOutbox } from '../../ports/dispatch.ts';
import type { TenancyStore, TenancyUnitOfWork } from '../../ports/tenancy.ts';

interface Tables {
  tenants: Map<string, Tenant>;
  /** key: tenant|person */
  members: Map<string, Membership>;
  active: Map<string, string>;
}

const key = (tenant: string, person: string): string => `${tenant}|${person}`;
const copy = (t: Tables): Tables => ({ tenants: new Map(t.tenants), members: new Map(t.members), active: new Map(t.active) });

function storeFor(db: { t: Tables }, person: string): TenancyStore {
  const mine = (tenant: string): Membership | null => {
    const m = db.t.members.get(key(tenant, person));
    return m && m.status === 'active' ? m : null;
  };
  return {
    createTenant(tenant, owner) {
      if (db.t.tenants.has(tenant.id)) return Promise.reject(new Error(`tenant ${tenant.id} exists`));
      if (owner.personId !== person || tenant.createdBy !== person) return Promise.reject(new Error('a tenant is created by its owner'));
      db.t.tenants.set(tenant.id, tenant);
      db.t.members.set(key(tenant.id, person), owner);
      return Promise.resolve();
    },
    getTenant(id) {
      return Promise.resolve(mine(id) ? (db.t.tenants.get(id) ?? null) : null);
    },
    saveTenant(tenant, expected) {
      const now = db.t.tenants.get(tenant.id);
      if (!now || now.revision !== expected || !holds(mine(tenant.id), MANAGERS)) return Promise.resolve(false);
      db.t.tenants.set(tenant.id, tenant);
      return Promise.resolve(true);
    },
    myMemberships() {
      const list = [...db.t.members.values()]
        .filter(m => m.personId === person)
        .sort((a, b) => b.createdAt - a.createdAt || a.tenantId.localeCompare(b.tenantId))
        .map(m => {
          // as in Postgres: the tenant is readable only through an active membership
          const t = m.status === 'active' ? db.t.tenants.get(m.tenantId) : undefined;
          return t ? { ...m, tenantName: t.name, tenantKind: t.kind } : { ...m };
        });
      return Promise.resolve(list);
    },
    myMembership(tenantId) {
      return Promise.resolve(db.t.members.get(key(tenantId, person)) ?? null);
    },
    countMembers(tenantId) {
      if (!holds(mine(tenantId), MANAGERS)) return Promise.resolve(0);
      return Promise.resolve([...db.t.members.values()].filter(m => m.tenantId === tenantId && m.status !== 'ended').length);
    },
    activeTenant() {
      return Promise.resolve(db.t.active.get(person) ?? null);
    },
    setActiveTenant(tenantId) {
      if (!mine(tenantId)) return Promise.reject(new Error(`no active membership in ${tenantId}`));
      db.t.active.set(person, tenantId);
      return Promise.resolve();
    },
  };
}

export interface MemoryTenancy {
  readonly transact: TenancyUnitOfWork;
  /** a store for one person outside a transaction (tests) */
  as(person: string): TenancyStore;
}

export function memoryTenancy(outbox: ServerOutbox): MemoryTenancy {
  const empty: Tables = { tenants: new Map(), members: new Map(), active: new Map() };
  const db = { t: empty };
  let queue: Promise<unknown> = Promise.resolve();
  return {
    as: person => storeFor(db, person),
    // One unit of work at a time (as a serializable transaction would), so a rollback can never undo another's commit;
    // its events reach the outbox only when it commits.
    transact(person, work) {
      const run = async () => {
        const before = copy(db.t);
        const pending: CloudEvent[] = [];
        const buffered: ServerOutbox = {
          ...outbox,
          append: events => {
            pending.push(...events);
            return Promise.resolve();
          },
        };
        try {
          const out = await work({ tenancy: storeFor(db, person), outbox: buffered });
          if (pending.length) await outbox.append(pending);
          return out;
        } catch (e) {
          db.t = before;
          throw e;
        }
      };
      const done = queue.then(run, run);
      queue = done.then(
        () => undefined,
        () => undefined,
      );
      return done;
    },
  };
}
