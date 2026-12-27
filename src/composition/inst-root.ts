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
import {
  defineInst,
  type InstArea,
  type InstAreaDeps,
  type InstElements,
  type InstOrigin,
  type NoemaInstArea,
} from '../ui/screens/inst/index.ts';
import type { InstChrome, InstPageDeps, InstPiece, InstSpaceInfo } from './inst-door.ts';
import { instScreens } from './inst-screens.ts';
import { ROLES, type Role } from '../contracts/tenancy.ts';
import { sectionOf, spaceKindOf, spaceSections, termWord } from '../ui/screens/inst/spaces.ts';
import { NoemaInstWhere, type WhereSpace } from '../ui/screens/inst/where.ts';
import type { InstTenant } from '../ui/screens/inst/registry.ts';
import { CRED_CHECK_TAG, CRED_WALLET_TAG } from '../features/credentials/ui/cred-inst.ts';
import { kindOfIssuer, lmsBrand } from '../features/integrations/ui/lms-kind.ts';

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
  if (!win.customElements.get('noema-inst-where')) win.customElements.define('noema-inst-where', NoemaInstWhere);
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
  const isRole = (r: unknown): r is Role => (ROLES as readonly unknown[]).includes(r);
  const ensureClient = (deps: InstPageDeps): NoemaOpsClient | null => {
    if (deps.apiUrl && client?.url !== deps.apiUrl) {
      const transport: Transport & { clear?(): void } = (o.transport ?? (d => pageTransport(d, win)))(deps);
      client = { url: deps.apiUrl, ops: withAgreedOps(createClient(transport), transport), transport };
    }
    return deps.apiUrl ? (client?.ops ?? null) : null;
  };
  /** a tenant's space as the frame draws it before the area opens (the kind's words; its own come when it opens) */
  const info = (t: InstTenant): InstSpaceInfo | null => {
    const kind = spaceKindOf(t);
    if (!kind) return null;
    const T = (k: string): string => services.i18n.t(k);
    const sections = spaceSections(registry, t, registry.nav(t.roles, t.kind));
    return {
      tenantId: t.id,
      name: t.name,
      kind,
      role: t.roles.map(r => T('inst.role.' + r)).join(', '),
      tabs: sections.map(x => {
        const label =
          'term' in x.def.label ? termWord(services.i18n, x.def.label.term, t.kind, services.i18n.locale()) : T(x.def.label.key);
        return { key: 'inst:' + x.def.key, href: registry.href(x.first.id), icon: x.def.icon, label, title: label };
      }),
    };
  };
  return {
    async spaces(deps: InstPageDeps): Promise<readonly InstSpaceInfo[]> {
      const ops = ensureClient(deps);
      if (!ops || !deps.person()) return [];
      const out = await ops.iamListMyMemberships({});
      return out.memberships
        .filter(m => m.status === 'active')
        .map(m => info({ id: m.tenantId, name: m.tenantName ?? '', kind: m.tenantKind ?? null, roles: m.roles.filter(isRole) }))
        .filter((x): x is InstSpaceInfo => !!x);
    },
    where(host: HTMLElement, spaces: readonly WhereSpace[], pick: (key: string, remember: boolean) => void): void {
      const el = win.document.createElement('noema-inst-where') as NoemaInstWhere;
      provideServices(el, services);
      el.spaces = spaces;
      el.pick = pick;
      host.replaceChildren(el);
    },
    async page(key: 'check' | 'credentials', args: readonly string[], host: HTMLElement, deps: InstPageDeps): Promise<void> {
      const els = await (o.loadArea ?? (a => deps.loadArea(a) as Promise<InstElements>))('cred');
      for (const [tag, el] of Object.entries(els)) if (!win.customElements.get(tag)) win.customElements.define(tag, el);
      const ops = ensureClient(deps);
      const el = win.document.createElement(key === 'check' ? CRED_CHECK_TAG : CRED_WALLET_TAG) as HTMLElement & Record<string, unknown>;
      provideServices(el, services);
      el['ops'] = key === 'check' || deps.person() ? ops : null;
      if (key === 'check') el['code'] = decodeURIComponent(args[0] ?? '');
      else {
        el['signIn'] = () => {
          deps.signIn();
        };
        el['say'] = (t: string) => {
          deps.toast(t);
        };
      }
      host.replaceChildren(el);
    },
    mount(hash: string, host: HTMLElement, deps: InstPageDeps): InstChrome {
      if (!area) {
        area = win.document.createElement('noema-inst-area') as NoemaInstArea;
        provideServices(area, services);
      }
      ensureClient(deps);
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
          space: s => {
            deps.space?.(s);
          },
        };
        area.deps = areaDeps;
      }
      // the space chosen in the frame's switcher (docs/adr/073) is the tenant this device remembers
      const want = deps.recall();
      if (want && area.tenant && area.tenant.id !== want) void area.switchTo(want);
      area.origin = originOf(win, hash);
      area.hash = hash;
      host.replaceChildren(area);
      const T = (k: string): string => services.i18n.t(k);
      const m = registry.match(hash);
      // the space's name leads the top bar (the switcher, docs/adr/073): the crumbs start at the screen's section
      const crumbs: { label: string; href?: string }[] = [{ label: T('inst.space.sec.today'), href: '#/inst' }];
      const chain: string[] = [];
      for (let s = m?.screen; s && s.area !== 'home'; s = s.parent ? registry.get(s.parent) : undefined) chain.unshift(s.id);
      chain.forEach((id, i) => {
        const s = registry.get(id);
        if (!s) return;
        crumbs.push(i === chain.length - 1 ? { label: T(s.title) } : { label: T(s.title), href: registry.href(id, m?.params) });
      });
      if (crumbs.length > 1) crumbs.shift();
      else crumbs[0] = { label: T('inst.space.sec.today') };
      // the frame's tab is the section the area resolves for this screen (docs/adr/073: its own, else its parent's), never
      // a guess from the addresses of the sections' first screens (review 1 S2-04); unknown until the memberships are read
      const tenant = area.tenant;
      const kind = tenant ? spaceKindOf(tenant) : null;
      const tab = tenant && kind ? 'inst:' + sectionOf(registry, kind, m?.screen, tenant.roles).key : undefined;
      return {
        crumbs,
        ...(tab ? { tab } : {}),
        ...(m && m.screen.area !== 'home' ? { back: m.screen.parent ? registry.href(m.screen.parent, m.params) : '#/inst' } : {}),
      };
    },
  };
}

const ORIGIN_KEY = 'noema-lti:from';

/**
 * The learning platform this tab came from (review 1 S2-12): a launch that opens Noema in its own tab carries the
 * platform's return address as ?from= (a new tab shares no storage with the platform's frame), kept for this tab's
 * session; only an https address is taken. Null: the tab came from none.
 */
function originOf(win: Window, hash: string): InstOrigin | null {
  const q = hash.indexOf('?');
  const from = httpsUrl(q < 0 ? null : new URLSearchParams(hash.slice(q + 1)).get('from'));
  let url = from;
  try {
    const store = win.sessionStorage;
    if (from) store.setItem(ORIGIN_KEY, from.href);
    else url = httpsUrl(store.getItem(ORIGIN_KEY));
  } catch (e) {
    if (!(e instanceof DOMException)) throw e; // no storage, or full: the line shows while the address carries it
  }
  return url ? { lms: lmsBrand(kindOfIssuer(url.href)), url: url.href } : null;
}

/** an https address, else null */
function httpsUrl(s: string | null): URL | null {
  try {
    const u = new URL(s ?? '');
    return u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}
