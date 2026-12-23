# UI-2 screens — how to add a screen to the institutions area

The foundation is ADR 054 (read it first). This page is the exact recipe for the five areas built on it. Each area owns
**its own files only**; nothing here asks you to edit a shared file.

| Area | Screens module (yours) | i18n component (yours) | Key prefix | Path prefix | Server ADRs |
|---|---|---|---|---|---|
| tutor | `src/features/tutoring/ui/inst.ts` | `i18n/inst-tutor/` | `inst.tutor.` | `tutor` | 042–044 |
| class | `src/features/classroom/ui/inst.ts` | `i18n/inst-class/` | `inst.class.` | `class` | 018, 047, 048 |
| assign | `src/features/assignments/ui/inst.ts` | `i18n/inst-assign/` | `inst.assign.` | `assign` | 035–041, 046 |
| grades | `src/features/gradebook/ui/inst.ts` | `i18n/inst-grades/` | `inst.grades.` | `grades` | 045, 046, dashboards |
| admin | `src/features/org/ui/inst.ts` | `i18n/inst-admin/` | `inst.admin.` | `admin` | 014–016, 023, 033, 034, org settings |
| notify | `src/features/communication/ui/inst.ts` | `i18n/inst-notify/` | `inst.notify.` | `notify` | 033 (notifications, push), 034 (webhooks) |

The modules are already listed in `src/composition/inst-screens.ts` and the catalogs exist (empty): do not edit
`inst-screens.ts`, `src/ui/screens/inst/*`, `i18n/inst/` or another area's files. If you need something shared, say so
in your report instead.

## 1 · File layout of an area

```
src/features/<feature>/ui/inst.ts           the list <AREA>_SCREENS (the only export the area needs)
src/features/<feature>/ui/inst-<name>.ts    one file per screen (an InstScreen element), plus its styles if any
src/composition/inst-<area>.test.ts         unit tests (happy-dom, the fake server)
tests/inst_<area>.js                        the browser test (320 px, axe, five languages)
i18n/inst-<area>/en.arb, drafts/{el,ru,de,fr}.arb, dynamic_keys.txt (if you build keys at run time)
```

A feature's `ui/` may import the kit (`src/ui/…`), the contracts (the typed client's types) and its own feature's domain
(eslint's boundaries rule). It may not import `src/composition` or adapters.

## 2 · Register a route and a nav item

In your module, add entries (a screen without `nav` is reached from another screen; `parent` gives the crumbs and ←):

```ts
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';
import { TutorClients } from './inst-clients.ts';
import { TutorClient } from './inst-client.ts';

export const TUTOR_SCREENS: readonly InstScreenDef[] = [
  { id: 'tutor.clients', area: 'tutor', path: 'tutor', tag: 'noema-inst-tutor-clients', element: TutorClients,
    title: 'inst.tutor.clients.title', roles: ['owner', 'admin', 'teacher'],
    nav: { label: 'inst.tutor.nav', icon: 'user', order: 10, sub: 'inst.tutor.navSub' } },
  { id: 'tutor.client', area: 'tutor', path: 'tutor/client/:clientId', tag: 'noema-inst-tutor-client', element: TutorClient,
    title: 'inst.tutor.client.title', roles: ['owner', 'admin', 'teacher'], parent: 'tutor.clients' },
];
```

Rules (the registry refuses the rest): `id` starts with the area (`tutor.`), `tag` is `noema-inst-…` and unique, paths
start with your area's prefix. Nav `order`: tutor 10–19, class 20–29, assign 30–39, grades 40–49, admin 50–59. Icons are
the kit's line icons (`src/ui/kit/icons.ts`; ask before adding one). `roles` hides the entry and the screen from other
roles; the server checks every call anyway. A learner's or a guardian's screen is a separate entry with their roles.

## 3 · Write a screen and call the server

```ts
import { html, type TemplateResult } from 'lit';
import { InstLoad, InstScreen } from '../../../ui/screens/inst/kit.ts';

export class TutorClients extends InstScreen {
  // loads when ctx arrives and again when the person switches tenant
  #data = new InstLoad(this, ctx => ctx.ops.tutorGetClient({ tenantId: ctx.tenant.id }));

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page">
      <h1>${this.t('inst.tutor.clients.title')}</h1>
      ${this.#data.render(this.i18n, d => html`…`, { when: d => !d.client, text: this.t('inst.tutor.clients.empty') })}
    </section>`;
  }
}
```

* `this.ctx` (InstContext): `ops` — the typed client, one camelCase method per operation (`report.get_pending_work` →
  `ops.reportGetPendingWork(input)`), input and output typed from the registry; `tenant` (`id`, `name`, `kind`,
  `roles`); `person`; `params` and `query` of the route; `can(...roles)`; `href(screenId, params?, query?)`; `go(hash)`;
  `toast(text)`.
* **Commands**: pass an idempotency key you keep while the person retries the same action, e.g.
  `ops.assignPublish(input, { idempotencyKey: this.#key ??= crypto.randomUUID() })`, and forget it on success. Without
  one, the transport makes one per call (safe for its own retries only).
* **Errors** are `NoemaError`s with the server's code: show them with `instError(this.i18n, e, retry)` or
  `errorText(this.i18n, e)` — never `e.message`. A code your screen explains better gets your own key, but the general
  ones are in `inst.err.*` already.
* After a command, `this.#data.reload()`.
* Dates and numbers through `this.i18n.format` (date, number, percent, relative, list); words only through `this.t(key)`.

## 4 · Shared kit pieces

From `src/ui/screens/inst/kit.ts`: `InstScreen`, `InstLoad`, `instLoading`, `instError`, `instEmpty`, `errorText`,
`adoptInstCss(doc, name, css)` (your screen's own sheet, every rule under your own class, e.g. `.ia-tutor`), and the
classes of `INST_CSS`: `.ia-page` (the screen's root), `.ia-head`, `.ia-row`, `.ia-actions`, `.ia-list` / `.ia-item`
(rows; an `<a class="ia-item">` is a link row), `.ia-card`, `.ia-pill`, `.ia-muted`, `.ia-btn` (44 px). The kit's
components (`noema-button`, `noema-card`, `noema-chip`, forms, `noema-list`, `noema-menu`, `noema-progress`, `noema-tabs`,
`noema-tip` for ⓘ tooltips, dialogs) are shared with build/ui.js: import them from `src/ui/kit/…` as usual.
Owner's UI rules: pale and minimal, few subtle animations (respect reduced motion), buttons in one row when they fit else
one under the other, succinct text with details in ⓘ tooltips, line icons and no emoji on buttons, **everything fits at
320 px and nothing scrolls sideways** (tables become rows that wrap), WCAG 2.2 AA.

## 5 · Words

Add every key to `i18n/inst-<area>/en.arb` with an `@key` description, and the same keys to
`drafts/el.arb`, `drafts/ru.arb`, `drafts/de.arb`, `drafts/fr.arb` in natural wording (el εσύ, ru ты, fr tu, de du; the word
"Roadmap" stays one word). ICU plurals (`{n, plural, one {# lesson} other {# lessons}}`; ru one/few/many/other), ’ not ',
no sentence glued from pieces. Keys built at run time go to `i18n/inst-<area>/dynamic_keys.txt`. Check with
`node tools/i18n/check.js`.

## 6 · Tests

**Unit** (`src/composition/inst-<area>.test.ts`, run by `npm run test:unit`):

```ts
import '../ui/test/dom.ts';
import { fakeInstitutions, seedDemoSchool, DEMO } from './inst-fake.ts';
import { mountInstScreen, instServices, until } from './inst-test-kit.ts';

const fake = fakeInstitutions(), demo = await seedDemoSchool(fake);
const el = await mountInstScreen('tutor.clients', await fake.context(DEMO.teacher, demo.practice.id), instServices('el'));
await until(() => el.querySelector('.ia-list'));
```

`fake.client(person)` is the typed client as anyone (to prepare more data or check what a command did);
`fake.setNow(t)` moves the server's clock. The demo (`seedDemoSchool`): `demo.school` (owner `DEMO.owner`, teacher
`DEMO.teacher`, guardian `DEMO.guardian` of `DEMO.learners[0]`, six learners in `demo.classId`), `demo.assignmentId`
(published, due in two days, handed in by the first two learners), the gradebook of the class (`homework` 30,
`tests` 70, a test grade per learner), `demo.practice` (the teacher's tutoring practice: `demo.clientId` for the first
learner, `demo.bookingId` tomorrow). `DEMO.outsider` belongs nowhere.

**Browser** (`tests/inst_<area>.js`, modelled on `tests/inst_shell.js`): `const { instFake, openInst } =
require('./inst_harness')`, then `openInst(ctx, url, { fake, person, hash, lang })` gives a page with the area on, signed
in as that person, every call answered by the fake. Check at 320 px (no sideways scroll), axe (wait ~1.2 s for the
page's fade first), and every visible label in en, el, ru, de, fr. Register it in `tests/run_e2e.sh` and
`tests/e2e_timings.json`.

## 7 · Before you hand in

`npm run typecheck && npm run lint && npx prettier --check src && npm run test:unit && npm run build` (build/inst.js
within its budget), `node tools/i18n/check.js`, `python3 tools/doc_directives.py --check`, your browser test and
`node tests/inst_shell.js`.
