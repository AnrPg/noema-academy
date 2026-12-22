/**
 * The settings registry (docs/adr/016, the contracts catalogue §3): every setting declared once, as data.
 *
 * Levels, widest first: platform › tenant › unit (as many as the tree has) › programme › section › group › person.
 * A higher level may lock a value, narrow its range or restrict it to a list; `direction` says how a LOWER level may move
 * the value (only lower, only higher, only off). Flags are settings whose value is a rollout mode.
 */
import type { JsonSchema } from '../operations/descriptor.ts';

export type SettingLevel = 'platform' | 'tenant' | 'unit' | 'programme' | 'section' | 'group' | 'person';
export const SETTING_LEVELS: readonly SettingLevel[] = ['platform', 'tenant', 'unit', 'programme', 'section', 'group', 'person'];
export type RolloutMode = 'disabled' | 'observe_only' | 'soft_block' | 'hard_block';
export const ROLLOUT_MODES: readonly RolloutMode[] = ['disabled', 'observe_only', 'soft_block', 'hard_block'];
/** How a lower level may change the value: any way, only to a lower number, only to a higher one, only switch it off. */
export type Direction = 'any' | 'lower' | 'higher' | 'off_only';

export interface SettingDescriptor {
  readonly key: string;
  readonly schema: JsonSchema;
  readonly default: unknown;
  readonly levels: readonly SettingLevel[];
  /** may a level lock it for the levels below */
  readonly lockable: boolean;
  readonly direction: Direction;
  /** the widest level the direction binds (it and every narrower one); default tenant */
  readonly directionFrom?: SettingLevel;
  /** for a value that is not a number: its values from lowest to highest, so `direction` can compare them (a power, a mode) */
  readonly order?: readonly unknown[];
  /** the widest range a number may take (a higher level can narrow it) */
  readonly range?: { readonly min: number; readonly max: number };
  /** a flag: its value is a rollout mode */
  readonly flag?: boolean;
  /** the i18n key of its label (engine catalogue) */
  readonly labelKey: string;
  /** the date it was added (YYYY-MM-DD) */
  readonly added: string;
  /** the feature codes it serves (Ξ1 …) */
  readonly codes: readonly string[];
}

export const SETTING_KEY_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;
