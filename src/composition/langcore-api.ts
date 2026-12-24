/**
 * The NoemaLang object (engine/langcore.js's root.NoemaLang) built from the TypeScript language runtime
 * (src/features/languages/domain/lang-api.ts): the same names, the same values; dayNumber() reads the device's clock when no
 * moment is given. A plain object (not the module's namespace), so callers may extend it as they extended the old one.
 */
import * as API from '../features/languages/domain/lang-api.ts';
import { setLangClock } from '../features/languages/domain/lang-claude.ts';

export type NoemaLang = Omit<typeof API, 'dayNumber'> & { dayNumber(d?: Date): number };

export function noemaLang(): NoemaLang {
  setLangClock({ now: () => Date.now(), random: () => Math.random() }); // P8: the device's clock and random source (account courses, the queue, inbox keys)
  return { ...API, dayNumber: (d: Date = new Date()) => API.dayNumber(d) };
}
