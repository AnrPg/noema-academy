/**
 * Helpers for the tests of the institutions area's screens (docs/handoff/ui2-screens.md §Tests), Node only: the UI's
 * services over the area's real catalogs (i18n/inst/ and every i18n/inst-<area>/, English and the drafts), and mounting one
 * screen with an InstContext from the fake server (src/composition/inst-fake.ts). A unit test imports happy-dom first:
 *
 *   import '../ui/test/dom.ts';
 *   const fake = fakeInstitutions(), demo = await seedDemoSchool(fake);
 *   const el = await mountInstScreen('class.space', await fake.context(demo.people.teacher, demo.school.id, { params: { classId: demo.classId } }));
 *   await until(() => el.querySelector('.ia-list'));
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { manualClock } from '../adapters/memory/clock.ts';
import { catalogI18n } from '../adapters/memory/i18n.ts';
import { provideServices, type UiServices } from '../ui/core/services.ts';
import { defineInst, type InstContext } from '../ui/screens/inst/index.ts';
import { instScreens } from './inst-screens.ts';
import { INST_ELEMENTS } from './inst-elements.ts';

const I18N = fileURLToPath(new URL('../../i18n/', import.meta.url));
export const INST_LOCALES = ['en', 'el', 'ru', 'de', 'fr'] as const;

const messages = (path: string): Record<string, string> =>
  Object.fromEntries(
    Object.entries(JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>).filter(
      (e): e is [string, string] => !e[0].startsWith('@') && typeof e[1] === 'string',
    ),
  );

/** { locale: { key: message } } of i18n/inst and every i18n/inst-*, English and the drafts ("{n, number}" as "{n}" for the memory I18n) */
export function instCatalogs(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const comp of readdirSync(I18N).filter(d => d === 'inst' || d.startsWith('inst-'))) {
    for (const loc of INST_LOCALES) {
      const f = loc === 'en' ? `${I18N}${comp}/en.arb` : `${I18N}${comp}/drafts/${loc}.arb`;
      if (existsSync(f)) Object.assign((out[loc] ??= {}), messages(f));
    }
  }
  for (const m of Object.values(out)) for (const [k, v] of Object.entries(m)) m[k] = v.replace(/\{(\w+), number\}/g, '{$1}');
  return out;
}

export function instServices(locale = 'en'): UiServices & { readonly i18n: ReturnType<typeof catalogI18n> } {
  return {
    i18n: catalogI18n(instCatalogs(), locale),
    clock: manualClock(),
    locales: { list: () => [], use: tag => Promise.resolve(tag) },
  };
}

/** Mounts the screen `screenId` of the registry in the document with this context; → its element. */
export async function mountInstScreen(
  screenId: string,
  ctx: InstContext,
  services: UiServices = instServices(),
): Promise<HTMLElement & { ctx: InstContext | null; updateComplete?: Promise<unknown> }> {
  const registry = instScreens();
  defineInst(customElements, registry.screens, ...Object.values(INST_ELEMENTS));
  const def = registry.get(screenId);
  if (!def) throw new Error(`no institution screen ${screenId}`);
  const host = document.createElement('div');
  document.body.append(host);
  provideServices(host, services);
  const el = document.createElement(def.tag) as HTMLElement & { ctx: InstContext | null; updateComplete?: Promise<unknown> };
  host.append(el);
  el.ctx = ctx;
  await el.updateComplete;
  return el;
}

/** Waits (up to `ms`) until `f` gives something truthy; → it. Data arrives after the first draw. */
export async function until<T>(f: () => T | null | undefined | false, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const x = f();
    if (x) return x;
    if (Date.now() > end) throw new Error('timed out waiting for the screen');
    await new Promise(r => setTimeout(r, 10));
  }
}
