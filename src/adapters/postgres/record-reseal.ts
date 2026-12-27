/**
 * Rotation of the records' key ring (NOEMA_RECORD_KEYS, S1-ENR; phase-4 review S1-18). Every column the FieldCipher seals
 * (`fe1.<key id>.…`), with the context its value was sealed for; how many values each key id seals; and the re-sealing
 * of every value a key other than the ring's first sealed, with the first. A key may leave the ring once it seals
 * nothing (tools/reseal_records.mjs, docs/API_SERVER.md).
 *
 * Runs as the database's owner (every tenant's rows; row-level security does not apply to the owner). A value is changed
 * only if it is still the one read (compare and set), so a write meanwhile wins; a value that no key of the ring opens is
 * counted and left as it is.
 */
import { recordContext } from '../../contracts/enrolment.ts';
import type { FieldCipher } from '../../ports/field-cipher.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Row = Readonly<Record<string, string>>;

/** A sealed column: its table, the columns that find its row, and the context its value was sealed for. */
export interface SealedColumn {
  readonly table: string;
  readonly column: string;
  readonly key: readonly string[];
  readonly context: (row: Row) => string;
}

/** Every column of cloud/sql/institutions sealed by the FieldCipher (tests/erasure_columns.py keeps the list whole). */
export const SEALED_COLUMNS: readonly SealedColumn[] = Object.freeze([
  {
    table: 'applications',
    column: 'details_sealed',
    key: ['id'],
    context: r => recordContext(r['tenant_id'] ?? '', r['id'] ?? '', 'application'),
  },
  {
    table: 'applications',
    column: 'decision_sealed',
    key: ['id'],
    context: r => recordContext(r['tenant_id'] ?? '', r['id'] ?? '', 'decision'),
  },
  {
    table: 'enrolment_changes',
    column: 'reason_sealed',
    key: ['id'],
    context: r => recordContext(r['tenant_id'] ?? '', r['id'] ?? '', 'reason'),
  },
  {
    table: 'student_records',
    column: 'details_sealed',
    key: ['tenant_id', 'person_id'],
    context: r => recordContext(r['tenant_id'] ?? '', r['person_id'] ?? '', 'details'),
  },
  {
    table: 'accommodations',
    column: 'sealed',
    key: ['tenant_id', 'person_id'],
    context: r => recordContext(r['tenant_id'] ?? '', r['person_id'] ?? '', 'accommodations'),
  },
  {
    table: 'individual_plans',
    column: 'sealed',
    key: ['tenant_id', 'person_id'],
    context: r => recordContext(r['tenant_id'] ?? '', r['person_id'] ?? '', 'plan'),
  },
  {
    table: 'guardian_links',
    column: 'contact_sealed',
    key: ['id'],
    context: r => recordContext(r['tenant_id'] ?? '', r['id'] ?? '', 'contact'),
  },
  {
    table: 'exam_sittings',
    column: 'accommodations_sealed',
    key: ['tenant_id', 'exam_id', 'learner_id'],
    context: r => `${r['tenant_id'] ?? ''}|${r['exam_id'] ?? ''}|${r['learner_id'] ?? ''}|applied`,
  },
]);

const where = (c: SealedColumn): string => `inst.${c.table}`;

/** How many values each key id seals, by `table.column` and in all. */
export async function sealedKeyCounts(sql: SqlClient): Promise<{
  readonly total: Readonly<Record<string, number>>;
  readonly byColumn: Readonly<Record<string, Readonly<Record<string, number>>>>;
}> {
  const total: Record<string, number> = {};
  const byColumn: Record<string, Record<string, number>> = {};
  for (const c of SEALED_COLUMNS) {
    const rows = await sql.query<{ id: string; n: number | string }>(
      `select split_part(${c.column}, '.', 2) as id, count(*) as n from ${where(c)} where ${c.column} is not null group by 1 order by 1`,
    );
    const mine: Record<string, number> = {};
    for (const r of rows) {
      mine[r.id] = Number(r.n);
      total[r.id] = (total[r.id] ?? 0) + Number(r.n);
    }
    byColumn[`${c.table}.${c.column}`] = mine;
  }
  return { total, byColumn };
}

export interface ResealOutcome {
  /** values sealed again with the ring's first key */
  readonly resealed: number;
  /** values no key of the ring opens (left as they are) */
  readonly unreadable: number;
  /** values another write changed meanwhile (left to it) */
  readonly moved: number;
}

/**
 * Seal again, with the ring's first key, every value another key sealed, `batch` rows at a time in short transactions.
 * dryRun: count only what would be sealed again.
 */
export async function resealRecords(
  sql: SqlClient,
  cipher: FieldCipher,
  options: { readonly batch?: number; readonly dryRun?: boolean } = {},
): Promise<ResealOutcome> {
  const batch = Math.max(1, Math.min(options.batch ?? 500, 10_000));
  let resealed = 0;
  let unreadable = 0;
  let moved = 0;
  for (const c of SEALED_COLUMNS) {
    const keys = c.key.join(', ');
    const cols = [...new Set([...c.key, 'tenant_id'])].join(', ');
    let after: readonly string[] | null = null;
    for (;;) {
      const params: unknown[] = [cipher.keyId, batch];
      let past = '';
      if (after) {
        past = ` and (${keys}) > (${c.key.map((_, i) => `$${String(i + 3)}`).join(', ')})`;
        params.push(...after);
      }
      const rows = await sql.query<Row>(
        `select ${cols}, ${c.column} as v from ${where(c)}
          where ${c.column} is not null and split_part(${c.column}, '.', 2) <> $1${past}
          order by ${keys} limit $2`,
        params,
      );
      if (!rows.length) break;
      await sql.transaction(async tx => {
        for (const r of rows) {
          const old = r['v'] ?? '';
          const ctx = c.context(r);
          let plain: string;
          try {
            plain = await cipher.open(old, ctx);
          } catch {
            unreadable++;
            continue;
          }
          if (options.dryRun) {
            resealed++;
            continue;
          }
          const next = await cipher.seal(plain, ctx);
          const set = await tx.query<{ ok: number }>(
            `update ${where(c)} set ${c.column} = $1 where ${c.key.map((k, i) => `${k} = $${String(i + 3)}`).join(' and ')} and ${c.column} = $2 returning 1 as ok`,
            [next, old, ...c.key.map(k => r[k] ?? '')],
          );
          if (set.length) resealed++;
          else moved++;
        }
      });
      const last = rows[rows.length - 1] as Row;
      after = c.key.map(k => last[k] ?? '');
      if (rows.length < batch) break;
    }
  }
  return { resealed, unreadable, moved };
}

/**
 * Every value the SecretBox seals (NOEMA_SECRETS_KEY; phase-4 review S1-R2-09): an expression that reads it, the columns
 * that find its row, and the assignment that writes it (`$1` the new value). The LRS's pseudonym key is sealed again
 * unchanged, so the learners' pseudonyms stay what they were.
 */
export interface SecretColumn {
  readonly name: string;
  readonly table: string;
  readonly read: string;
  readonly key: readonly string[];
  readonly write: string;
}

export const SECRET_COLUMNS: readonly SecretColumn[] = Object.freeze([
  { name: 'roster_sources.secret_sealed', table: 'roster_sources', read: 'secret_sealed', key: ['id'], write: 'secret_sealed = $1' },
  {
    name: 'sso_connections.settings.secretSealed',
    table: 'sso_connections',
    read: "settings ->> 'secretSealed'",
    key: ['id'],
    write: "settings = jsonb_set(settings, '{secretSealed}', to_jsonb($1::text))",
  },
  { name: 'lrs_configs.credentials', table: 'lrs_configs', read: 'credentials', key: ['tenant_id'], write: 'credentials = $1' },
  { name: 'lrs_configs.pseudonym_key', table: 'lrs_configs', read: 'pseudonym_key', key: ['tenant_id'], write: 'pseudonym_key = $1' },
]);

/** the id of the key that sealed a value, in SQL (secret-box.ts: "v1." the first key's, "v2.<id>." another's) */
const secretKeyIdSql = (read: string): string => `case when ${read} like 'v2.%' then split_part(${read}, '.', 2) else 'v1' end`;

/** How many values each key id of NOEMA_SECRETS_KEY seals, by column and in all. */
export async function secretKeyCounts(sql: SqlClient): Promise<{
  readonly total: Readonly<Record<string, number>>;
  readonly byColumn: Readonly<Record<string, Readonly<Record<string, number>>>>;
}> {
  const total: Record<string, number> = {};
  const byColumn: Record<string, Record<string, number>> = {};
  for (const c of SECRET_COLUMNS) {
    const rows = await sql.query<{ id: string; n: number | string }>(
      `select ${secretKeyIdSql(c.read)} as id, count(*) as n from inst.${c.table} where ${c.read} is not null group by 1 order by 1`,
    );
    const mine: Record<string, number> = {};
    for (const r of rows) {
      mine[r.id] = Number(r.n);
      total[r.id] = (total[r.id] ?? 0) + Number(r.n);
    }
    byColumn[c.name] = mine;
  }
  return { total, byColumn };
}

/** A SecretBox with the id of its sealing key (secret-box.ts). */
export interface ResealBox {
  readonly keyId: string;
  seal(secret: string): Promise<string>;
  open(sealed: string): Promise<string | null>;
}

/**
 * Seal again, with the ring's first key, every secret another key of NOEMA_SECRETS_KEY sealed, `batch` rows at a time; a
 * value is changed only if it is still the one read. dryRun: count only.
 */
export async function resealSecrets(
  sql: SqlClient,
  box: ResealBox,
  options: { readonly batch?: number; readonly dryRun?: boolean } = {},
): Promise<ResealOutcome> {
  const batch = Math.max(1, Math.min(options.batch ?? 500, 10_000));
  let resealed = 0;
  let unreadable = 0;
  let moved = 0;
  for (const c of SECRET_COLUMNS) {
    const keys = c.key.join(', ');
    let after: readonly string[] | null = null;
    for (;;) {
      const params: unknown[] = [box.keyId, batch];
      let past = '';
      if (after) {
        past = ` and (${keys}) > (${c.key.map((_, i) => `$${String(i + 3)}`).join(', ')})`;
        params.push(...after);
      }
      const rows = await sql.query<Row>(
        `select ${keys}, ${c.read} as v from inst.${c.table}
          where ${c.read} is not null and ${secretKeyIdSql(c.read)} <> $1${past}
          order by ${keys} limit $2`,
        params,
      );
      if (!rows.length) break;
      await sql.transaction(async tx => {
        for (const r of rows) {
          const old = r['v'] ?? '';
          const plain = await box.open(old);
          if (plain === null) {
            unreadable++;
            continue;
          }
          if (options.dryRun) {
            resealed++;
            continue;
          }
          const set = await tx.query<{ ok: number }>(
            `update inst.${c.table} set ${c.write}
              where ${c.key.map((k, i) => `${k} = $${String(i + 3)}`).join(' and ')} and ${c.read} = $2 returning 1 as ok`,
            [await box.seal(plain), old, ...c.key.map(k => r[k] ?? '')],
          );
          if (set.length) resealed++;
          else moved++;
        }
      });
      const last = rows[rows.length - 1] as Row;
      after = c.key.map(k => last[k] ?? '');
      if (rows.length < batch) break;
    }
  }
  return { resealed, unreadable, moved };
}
