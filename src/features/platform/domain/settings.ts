/**
 * The settings resolver (docs/adr/016): the effective value of a setting for a scope, with its provenance.
 *
 * Assignments are applied from the widest level to the narrowest (units in the order of the tree path). Each one is
 * IGNORED, with its reason, when:
 *   level        — the setting may not be set at that level (platform included: the platform's value is the default);
 *   invalid      — the value does not match the setting's schema;
 *   locked       — a wider level locked the value;
 *   out_of_range — a number outside the range in force (the descriptor's, narrowed by wider levels);
 *   not_allowed  — not in the list a wider level allows;
 *   direction    — a lower level moved it the way the setting forbids (higher when only lower is allowed, on when only off;
 *                  a value that is not a number compares by its place in the descriptor's `order`, such as an agent's power).
 * Otherwise it becomes the value, and its lock, range and allowed list bind the levels below it.
 * Pure: same assignments, same answer.
 */
import { checkValue } from '../../../contracts/operations/schema-check.ts';
import type { SettingDescriptor, SettingLevel } from '../../../contracts/settings/descriptor.ts';
import { SETTING_LEVELS } from '../../../contracts/settings/descriptor.ts';

export interface SettingAssignment {
  readonly key: string;
  readonly level: SettingLevel;
  /** whose setting: the tenant, unit, programme, section, group or person id (none for platform) */
  readonly target?: string;
  readonly value: unknown;
  readonly lock?: boolean;
  /** narrows the range for the levels below */
  readonly range?: { readonly min: number; readonly max: number };
  /** restricts the values the levels below may choose */
  readonly allowed?: readonly unknown[];
  readonly setBy?: string;
  readonly setAt?: string;
}

/** Where a value is asked for: the ids along the scope's path (units from the root down). */
export interface SettingScope {
  readonly tenant?: string;
  readonly unit?: readonly string[];
  readonly programme?: string;
  readonly section?: string;
  readonly group?: string;
  readonly person?: string;
}

export type IgnoreReason = 'level' | 'invalid' | 'locked' | 'out_of_range' | 'not_allowed' | 'direction';

export interface EffectiveSetting {
  readonly key: string;
  readonly value: unknown;
  /** the level the value comes from ('platform' with no setBy: the app's default) */
  readonly level: SettingLevel;
  readonly target?: string;
  readonly setBy?: string;
  readonly setAt?: string;
  /** is it locked for the levels below the scope's narrowest */
  readonly locked: boolean;
  readonly range?: { readonly min: number; readonly max: number };
  readonly allowed?: readonly unknown[];
  readonly ignored: readonly { readonly level: SettingLevel; readonly target?: string; readonly reason: IgnoreReason }[];
}

const rank = (l: SettingLevel): number => SETTING_LEVELS.indexOf(l);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** Where a value stands for `direction`: a number itself, else its place in the descriptor's `order` (null: not comparable). */
function orderOf(d: SettingDescriptor, v: unknown): number | null {
  if (typeof v === 'number') return v;
  const i = d.order ? d.order.findIndex(x => same(x, v)) : -1;
  return i < 0 ? null : i;
}

/** Does an assignment apply to the scope, and at which position along it (for ordering units). */
function position(a: SettingAssignment, scope: SettingScope): number | null {
  const base = rank(a.level) * 1000;
  switch (a.level) {
    case 'platform':
      return base;
    case 'unit': {
      const i = (scope.unit ?? []).indexOf(a.target ?? '');
      return i < 0 ? null : base + i;
    }
    default:
      return a.target !== undefined && scope[a.level] === a.target ? base : null;
  }
}

export function resolveSetting(
  d: SettingDescriptor,
  assignments: readonly SettingAssignment[],
  scope: SettingScope = {},
): EffectiveSetting {
  const applicable = assignments
    .filter(a => a.key === d.key)
    .map(a => [position(a, scope), a] as const)
    .filter((x): x is readonly [number, SettingAssignment] => x[0] !== null)
    .sort((x, y) => x[0] - y[0] || (x[1].setAt ?? '').localeCompare(y[1].setAt ?? ''));
  let value: unknown = d.default;
  let from: Pick<EffectiveSetting, 'level' | 'target' | 'setBy' | 'setAt'> = { level: 'platform' };
  let locked = false;
  let range = d.range;
  let allowed: readonly unknown[] | undefined;
  const ignored: Array<EffectiveSetting['ignored'][number]> = [];
  const ignore = (a: SettingAssignment, reason: IgnoreReason): void => {
    ignored.push({ level: a.level, ...(a.target !== undefined ? { target: a.target } : {}), reason });
  };
  for (const [, a] of applicable) {
    if (!d.levels.includes(a.level)) {
      ignore(a, 'level');
      continue;
    }
    if (locked) {
      ignore(a, 'locked');
      continue;
    }
    if (typeof a.value === 'number' && range && (a.value < range.min || a.value > range.max)) {
      ignore(a, 'out_of_range');
      continue;
    }
    if (checkValue(d.schema, a.value).length) {
      ignore(a, 'invalid');
      continue;
    }
    if (allowed && !allowed.some(x => same(x, a.value))) {
      ignore(a, 'not_allowed');
      continue;
    }
    if (rank(a.level) >= rank(d.directionFrom ?? 'tenant')) {
      const next = orderOf(d, a.value),
        now = orderOf(d, value);
      if (d.direction === 'lower' && next !== null && now !== null && next > now) {
        ignore(a, 'direction');
        continue;
      }
      if (d.direction === 'higher' && next !== null && now !== null && next < now) {
        ignore(a, 'direction');
        continue;
      }
      if (d.direction === 'off_only' && a.value === true && value === false) {
        ignore(a, 'direction');
        continue;
      }
    }
    value = a.value;
    from = {
      level: a.level,
      ...(a.target !== undefined ? { target: a.target } : {}),
      ...(a.setBy ? { setBy: a.setBy } : {}),
      ...(a.setAt ? { setAt: a.setAt } : {}),
    };
    if (a.lock && d.lockable) locked = true;
    if (a.range) range = range ? { min: Math.max(range.min, a.range.min), max: Math.min(range.max, a.range.max) } : a.range;
    if (a.allowed) allowed = allowed ? allowed.filter(x => a.allowed?.some(y => same(x, y))) : a.allowed;
  }
  return Object.freeze({
    key: d.key,
    value,
    ...from,
    locked,
    ...(range ? { range } : {}),
    ...(allowed ? { allowed } : {}),
    ignored: Object.freeze(ignored),
  });
}

/** Why a new assignment would not take effect for its own target (the command refuses it before writing), or null. */
export function refusal(
  d: SettingDescriptor,
  a: SettingAssignment,
  existing: readonly SettingAssignment[],
  scope: SettingScope,
): IgnoreReason | null {
  const r = resolveSetting(d, [...existing.filter(x => !(x.level === a.level && x.target === a.target)), a], scope);
  const mine = r.ignored.find(i => i.level === a.level && i.target === a.target);
  return mine ? mine.reason : null;
}
