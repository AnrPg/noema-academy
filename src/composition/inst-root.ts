/**
 * THE ROOT OF THE INSTITUTIONS AREA (build/inst.js, a lazy piece on build/ui.js's Lit and kit: docs/adr/054). It wires the
 * typed client of noema-api (src/contracts/generated/ops-sdk.ts createClient) to the HTTP transport
 * (src/adapters/http-ops/transport.ts) with the page's fetch and the session's token, defines the area's elements and the
 * screens of every area (src/composition/inst-screens.ts), and hands the door (src/composition/inst-door.ts) its mount.
 */
import { BODY_QUERIES, createClient, type NoemaOpsClient, type Transport } from '../contracts/generated/ops-sdk.ts';
import { kindOfOp, withAgreedOps } from './inst-agreed.ts';
import { httpOpsTransport } from '../adapters/http-ops/transport.ts';
import { noemaI18n } from '../adapters/browser/i18n.ts';
import { systemClock } from '../adapters/browser/clock.ts';
import { provideServices, type UiServices } from '../ui/core/services.ts';
import { defineInst, type InstArea, type InstAreaDeps, type InstElements, type NoemaInstArea } from '../ui/screens/inst/index.ts';
import type { InstChrome, InstPageDeps, InstPiece } from './inst-door.ts';
import { instScreens } from './inst-screens.ts';

export interface InstRootOptions {
  readonly win?: Window;
  readonly services?: UiServices;
  /** another transport (a test's); default: HTTP to deps.apiUrl with the page's fetch */
  readonly transport?: (deps: InstPageDeps) => Transport;
  /** the elements of an area's screens; default: its lazy piece (InstPageDeps.loadArea) */
  readonly loadArea?: (area: InstArea) => Promise<InstElements>;
}

/** The HTTP transport of the page: one per address of the API. */
export function pageTransport(deps: InstPageDeps, win: Window): Transport & { clear?(): void } {
  return httpOpsTransport({
    baseUrl: deps.apiUrl ?? '',
    fetch: req => win.fetch(req),
    token: () => deps.token(),
    who: () => deps.person(),
    kindOf: kindOfOp,
    inBody: op => BODY_QUERIES.has(op),
    newKey: () => win.crypto.randomUUID(),
    locale: () => deps.locale(),
  });
}

export function instRoot(o: InstRootOptions = {}): InstPiece {
  const win = o.win ?? window;
  const registry = instScreens();
  defineInst(win.customElements, registry.screens);
  const services: UiServices = o.services ?? {
    i18n: noemaI18n(),
    clock: systemClock(),
    locales: { list: () => [], use: () => Promise.resolve('en') },
  };
  let area: NoemaInstArea | null = null;
  let client: { readonly url: string | null; readonly ops: NoemaOpsClient; readonly transport: Transport & { clear?(): void } } | null =
    null;
  let areaDeps: InstAreaDeps | null = null;
  let person: string | null = null;
  return {
    mount(hash: string, host: HTMLElement, deps: InstPageDeps): InstChrome {
      if (!area) {
        area = win.document.createElement('noema-inst-area') as NoemaInstArea;
        provideServices(area, services);
      }
      if (deps.apiUrl && client?.url !== deps.apiUrl) {
        const transport: Transport & { clear?(): void } = (o.transport ?? (d => pageTransport(d, win)))(deps);
        client = { url: deps.apiUrl, ops: withAgreedOps(createClient(transport), transport), transport };
      }
      const who = deps.person();
      // a new account (or a new sign-in): the area reads the memberships again, and no answer kept for the last one is reused
      if (!areaDeps || who !== person || areaDeps.ops !== (client?.ops ?? null)) {
        if (areaDeps && who !== person) client?.transport.clear?.();
        person = who;
        areaDeps = {
          ops: deps.apiUrl ? (client?.ops ?? null) : null,
          person: who,
          registry,
          recall: () => deps.recall(),
          remember: id => {
            deps.remember(id);
          },
          go: h => {
            deps.go(h);
          },
          toast: t => {
            deps.toast(t);
          },
          signIn: () => {
            deps.signIn();
          },
          loadArea: o.loadArea ?? (area => deps.loadArea(area) as Promise<InstElements>),
        };
        area.deps = areaDeps;
      }
      area.hash = hash;
      host.replaceChildren(area);
      const T = (k: string): string => services.i18n.t(k);
      const m = registry.match(hash);
      const crumbs: { label: string; href?: string }[] = [{ label: T('inst.tab'), href: '#/inst' }];
      const chain: string[] = [];
      for (let s = m?.screen; s && s.area !== 'home'; s = s.parent ? registry.get(s.parent) : undefined) chain.unshift(s.id);
      chain.forEach((id, i) => {
        const s = registry.get(id);
        if (!s) return;
        crumbs.push(i === chain.length - 1 ? { label: T(s.title) } : { label: T(s.title), href: registry.href(id, m?.params) });
      });
      if (crumbs.length === 1) crumbs[0] = { label: T('inst.tab') };
      return {
        crumbs,
        ...(m && m.screen.area !== 'home' ? { back: m.screen.parent ? registry.href(m.screen.parent, m.params) : '#/inst' } : {}),
      };
    },
  };
}
