/**
 * The institutions area (docs/adr/054): its frame, home, registry and shared kit. The lazy piece's root
 * (src/composition/inst-root.ts) defines the elements and lists the areas' screen modules (src/composition/inst-screens.ts).
 */
import { NoemaInstArea } from './area.ts';
import { NoemaInstHome } from './home.ts';
import type { InstElements, InstScreenDef } from './registry.ts';

export { NoemaInstArea, type InstAreaDeps, type InstOrigin } from './area.ts';
export { NoemaInstHome } from './home.ts';
export * from './kit.ts';
export * from './registry.ts';

/** The area's own screens: its home (#/inst), first in the nav of every role. */
export const HOME_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'home.overview',
    area: 'home',
    path: '',
    tag: 'noema-inst-home',
    element: NoemaInstHome,
    title: 'inst.nav.home',
    roles: ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'],
    nav: { label: 'inst.nav.home', icon: 'map', order: 0 },
  },
];

/**
 * Defines the area's frame and the elements build/inst.js carries (once per registry of elements); `elements`: an area's
 * elements (its lazy piece's, or a test's).
 */
export function defineInst(registry: CustomElementRegistry, screens: readonly InstScreenDef[], ...elements: readonly InstElements[]): void {
  if (!registry.get('noema-inst-area')) registry.define('noema-inst-area', NoemaInstArea);
  for (const s of screens) if (s.element && !registry.get(s.tag)) registry.define(s.tag, s.element);
  for (const els of elements) for (const [tag, el] of Object.entries(els)) if (!registry.get(tag)) registry.define(tag, el);
}
