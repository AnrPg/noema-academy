/**
 * NoemaShell's door to the institutions area (docs/adr/054): build/ui.js holds only this — the flag, the tab and the page
 * #/inst/… — and runs the lazy piece build/inst.js (src/composition/inst-piece.ts) the first time the page opens.
 *
 * The flag is the site's setting `institutions` in config.js (window.NOEMA_CONFIG; noema-web writes it from
 * NOEMA_INSTITUTIONS, with `apiUrl` from NOEMA_API_URL: src/composition/web-node.ts). Off (the default): no tab, no page
 * (#/inst/… opens Today), the piece is never loaded — no trace of the area. On: the tab "Institutions" before Progress
 * and the page, which signs its calls to noema-api with the Supabase session (NoemaCloud.token()).
 */
import { pieceLoader } from './pieces.ts';
import { shareTable } from './shared-stamps.ts';
import { UI_SHARED, UI_SHARED_KEY } from './ui-shared.ts';

/** Where build/inst.js leaves its module (src/composition/inst-piece.ts). */
export const INST_PIECE_KEY = '__noemaInstPiece';
/** the device key of the tenant an account chose last (per account) */
export const INST_TENANT_KEY = 'noema-inst:tenant:';
/** the device key of the person's spaces of institutions, kept for the frame (docs/adr/073) */
export const INST_SPACES_KEY = 'noema-inst:spaces:';
/** the device key of the space to open at a start: absent = ask (#/spaces), `learn` = My learning, else a tenant's id */
export const SPACES_START_KEY = 'noema-spaces:start:';
/** this tab already chose where to start (sessionStorage) */
const ASKED_KEY = 'noema-spaces:asked';
/** a person with no spaces is asked the server again at most once a day */
const NONE_TTL = 86_400_000;

/** A space of an institution as the frame draws it (docs/adr/073): its sections are the tabs. */
export interface InstSpaceInfo {
  readonly tenantId: string;
  readonly name: string;
  /** work · tutor · school · family */
  readonly kind: string;
  /** the person's roles there, in words */
  readonly role: string;
  readonly tabs: readonly InstTab[];
}
export interface InstTab {
  readonly key: string;
  readonly href: string;
  readonly icon: string;
  readonly label: string;
  /** a shorter name for the narrow foot bar (phase-4 review S3-15), its full name stays the accessible one */
  readonly short?: string;
  readonly title: string;
  readonly badge?: number;
}
/** What the open area tells the frame: its space now, the section shown and every tenant the person is in. */
export interface InstSpaceReport extends InstSpaceInfo {
  readonly tab: string | null;
  readonly tenants: readonly { readonly id: string }[];
}
/** a space on the "Where to?" page */
export interface InstWhereSpace {
  readonly key: string;
  readonly name: string;
  readonly sub: string;
  readonly icon: 'user' | 'school' | 'people';
}

/** What the page hands the piece. */
export interface InstPageDeps {
  /** noema-api's address (config apiUrl); null: none set */
  readonly apiUrl: string | null;
  token(): Promise<string | null>;
  /** the signed-in person (the cloud session's user id), or null */
  person(): string | null;
  recall(): string | null;
  remember(tenantId: string): void;
  go(hash: string): void;
  toast(text: string): void;
  signIn(): void;
  locale(): string;
  /** runs the lazy piece of an area's screens, build/inst-<area>.js (next to build/inst.js), once; → its elements */
  loadArea(area: string): Promise<unknown>;
  /** the open area's space (docs/adr/073): the frame's switcher and tabs follow it */
  space?(s: InstSpaceReport): void;
}
export interface InstChrome {
  /** the frame's tab of the screen: its section as the area resolves it (docs/adr/073); absent until the area knows the tenant */
  readonly tab?: string;
  readonly crumbs: readonly { readonly label: string; readonly href?: string }[];
  readonly back?: string;
}
/** What build/inst.js hands over. */
export interface InstPiece {
  mount(hash: string, host: HTMLElement, deps: InstPageDeps): InstChrome;
  /** the person's spaces of institutions, each with its sections (docs/adr/073); [] when signed out or no API */
  spaces(deps: InstPageDeps): Promise<readonly InstSpaceInfo[]>;
  /** draws "Where to?" (#/spaces) */
  where(host: HTMLElement, spaces: readonly InstWhereSpace[], pick: (key: string, remember: boolean) => void): void;
  /** draws a page outside any institution (docs/adr/103): the public check (#/check/<code>) or the person's credentials (#/credentials) */
  page(key: 'check' | 'credentials', args: readonly string[], host: HTMLElement, deps: InstPageDeps): Promise<void>;
}

/** The part of the frame the door uses (src/composition/shell/host.ts). */
export interface InstShell {
  registerPage(key: string, fn: (args: readonly string[]) => unknown, o?: { open?: boolean; firstRun?: boolean }): void;
  registerSpaces(p: {
    here(hash: string): { readonly name: string; readonly role: string; readonly tabs: readonly InstTab[] } | null;
    key(hash: string): string | null;
    any(): boolean;
    /** does the person already teach (a staff role in some institution)? */
    teaches(): boolean;
    menu(hash: string): readonly ({ label: string; sub?: string; icon?: string; href?: string; run?: () => void; cls?: string } | '-')[];
  }): void;
  setTab(key: string | null): void;
  drawTabs(): void;
  page(c: { tab?: string; crumbs?: readonly (readonly [string, (string | null)?])[]; back?: string | null }): HTMLElement;
  chrome(c: { tab?: string; crumbs?: readonly (readonly [string, (string | null)?])[]; back?: string | null }): void;
  go(hash: string): void;
}

interface InstWindow {
  NOEMA_CONFIG?: { institutions?: unknown; apiUrl?: unknown };
  NoemaCore?: {
    cloud?: {
      token?: () => Promise<string | null>;
      session?: () => { user?: { id?: string } } | null;
      adoptSession?: (refreshToken: string) => Promise<void>;
    };
    i18nRuntime?: { t(key: string, vars?: Record<string, unknown> | null): string; locale?: string };
  };
  Noema?: { toast?: (t: string, ms?: number) => void; openAccountPicker?: () => unknown };
  localStorage?: Storage;
}

/** Is the area on for this site? */
export const instOn = (cfg: InstWindow['NOEMA_CONFIG']): boolean => cfg?.institutions === true || cfg?.institutions === 'on';

export function instDoor(win: InstWindow & Window, script: string | undefined, shell: InstShell): boolean {
  if (!instOn(win.NOEMA_CONFIG)) return false;
  shareTable(UI_SHARED_KEY, UI_SHARED);
  const load = pieceLoader<InstPiece>(script, 'inst', INST_PIECE_KEY);
  const T = (k: string, v?: Record<string, unknown>): string => win.NoemaCore?.i18nRuntime?.t(k, v ?? null) ?? k;
  const person = (): string | null => win.NoemaCore?.cloud?.session?.()?.user?.id ?? null;
  const store = (): Storage | null => {
    try {
      return win.localStorage;
    } catch {
      return null; // storage switched off: the choice is not kept
    }
  };
  const api = win.NOEMA_CONFIG?.apiUrl;
  const areas: Record<string, () => Promise<unknown>> = {};
  const deps: InstPageDeps = {
    apiUrl: typeof api === 'string' && api ? api : null,
    token: () => win.NoemaCore?.cloud?.token?.() ?? Promise.resolve(null),
    person,
    recall: () => store()?.getItem(INST_TENANT_KEY + (person() ?? '')) ?? null,
    remember: id => store()?.setItem(INST_TENANT_KEY + (person() ?? ''), id),
    go: h => {
      shell.go(h);
    },
    toast: t => win.Noema?.toast?.(t, 4000),
    signIn: () => void win.Noema?.openAccountPicker?.(),
    locale: () => win.NoemaCore?.i18nRuntime?.locale ?? 'en',
    loadArea: area => (areas[area] ??= pieceLoader<unknown>(script, 'inst-' + area, '__noemaInstArea:' + area))(),
  };
  /* ---------- the spaces (docs/adr/073) ---------- */
  interface Kept {
    readonly at: number;
    readonly spaces: readonly InstSpaceInfo[];
  }
  const kept = (): Kept => {
    try {
      const v = JSON.parse(store()?.getItem(INST_SPACES_KEY + (person() ?? '')) ?? 'null') as Kept | null;
      return v && Array.isArray(v.spaces) ? v : { at: 0, spaces: [] };
    } catch {
      return { at: 0, spaces: [] };
    }
  };
  const keep = (spaces: readonly InstSpaceInfo[]): void => {
    try {
      store()?.setItem(INST_SPACES_KEY + (person() ?? ''), JSON.stringify({ at: Date.now(), spaces }));
    } catch (e) {
      console.warn('[inst] spaces not kept', e); // full or switched off: the frame asks again next time
    }
  };
  const inInst = (hash: string): boolean => /^#\/inst(\/|$|\?)/.test(hash);
  const current = (): InstSpaceInfo | null => {
    const all = kept().spaces;
    const want = deps.recall();
    return all.find(x => x.tenantId === want) ?? all[0] ?? null;
  };
  const start = {
    get: (): string | null => store()?.getItem(SPACES_START_KEY + (person() ?? '')) ?? null,
    set: (v: string | null): void => {
      const k = SPACES_START_KEY + (person() ?? '');
      if (v === null) store()?.removeItem(k);
      else store()?.setItem(k, v);
    },
  };
  const kindWord = (s: InstSpaceInfo): string => T('inst.space.kind.' + s.kind);
  const open = (key: string): void => {
    if (key === 'learn') shell.go('#/');
    else {
      deps.remember(key);
      shell.drawTabs();
      shell.go('#/inst');
    }
  };
  deps.space = r => {
    const all = kept().spaces;
    const info: InstSpaceInfo = { tenantId: r.tenantId, name: r.name, kind: r.kind, role: r.role, tabs: r.tabs };
    const same = all.length === r.tenants.length && r.tenants.every(t => all.some(x => x.tenantId === t.id));
    keep(all.some(x => x.tenantId === r.tenantId) ? all.map(x => (x.tenantId === r.tenantId ? info : x)) : [...all, info]);
    tabNow = r.tab;
    shell.drawTabs();
    shell.setTab(r.tab);
    if (!same) void refresh();
  };
  let tabNow: string | null = null;
  /**
   * the section of an address before the piece is loaded, from the kept tabs (the longest address that leads it); an
   * address that no section's address leads (#/inst/school/rooms in Organisation) keeps the section open now, not Today:
   * a move inside a section keeps its tab lit (S3-01); with none open, none: the piece's own resolution (InstChrome.tab)
   * follows at once, and a wrong guess would light another section meanwhile (review 1 S2-04)
   */
  const tabOf = (hash: string): string | null => {
    const tabs = current()?.tabs ?? [];
    const path = hash.split('?')[0] ?? hash;
    let best: InstTab | null = null;
    // the area's own address (Today's) leads only itself: every address of the area starts with it
    const leads = (t: InstTab): boolean => path === t.href || (t.href !== '#/inst' && path.startsWith(t.href + '/'));
    for (const t of tabs) if (leads(t) && (!best || t.href.length > best.href.length)) best = t;
    if (best) return best.key;
    return tabs.some(t => t.key === tabNow) ? tabNow : null;
  };
  let refreshing: Promise<void> | null = null;
  const refresh = (): Promise<void> =>
    (refreshing ??= load()
      .then(p => p.spaces(deps))
      .then(
        list => {
          // the open area's own words (its terms, badges) stay until it reports again; the space open now keeps its
          // report even when its tabs differ in number (a section shown once its data is in): the area reports again on
          // every change, and a plain list here would wipe its badges until then (the Messages tab's unread count)
          const old = kept().spaces;
          const open = inInst(location.hash) ? deps.recall() : null;
          keep(
            list.map(
              x =>
                old.find(o => o.tenantId === x.tenantId && o.name === x.name && (o.tabs.length === x.tabs.length || o.tenantId === open)) ??
                x,
            ),
          );
          shell.drawTabs();
        },
        (e: unknown) => {
          console.warn('[inst] spaces', e);
        },
      )
      .finally(() => {
        refreshing = null;
      }));
  shell.registerSpaces({
    here: hash => (inInst(hash) ? current() : null),
    key: hash => (inInst(hash) ? (current()?.tenantId ?? null) : null),
    any: () => kept().spaces.length > 0,
    teaches: () => kept().spaces.some(x => x.kind === 'tutor' || x.kind === 'work'),
    menu: hash => {
      const all = kept().spaces;
      const here = inInst(hash) ? current() : null;
      const pref = start.get();
      return [
        {
          label: T('inst.space.learn'),
          icon: 'user',
          ...(here ? {} : { cls: 'on' }),
          run: () => {
            open('learn');
          },
        },
        ...all.map(x => ({
          label: x.name,
          sub: kindWord(x) + (x.role ? ' · ' + x.role : ''),
          icon: x.kind === 'family' ? 'people' : 'school',
          ...(here?.tenantId === x.tenantId ? { cls: 'on' } : {}),
          run: () => {
            open(x.tenantId);
          },
        })),
        '-',
        pref
          ? {
              label: T('inst.space.askStart'),
              icon: 'help',
              run: () => {
                start.set(null);
                deps.toast(T('inst.space.askStartDone'));
              },
            }
          : {
              label: T('inst.space.keepStart'),
              icon: 'pin',
              run: () => {
                start.set(here?.tenantId ?? 'learn');
                deps.toast(T('inst.space.keepStartDone'));
              },
            },
        ...(here ? [{ label: T('inst.space.myData', { name: here.name }), icon: 'lock', href: '#/inst/admin/me' }] : []),
        // a learner opens their own tutoring practice beside their school (docs/adr/107)
        ...(all.some(x => x.kind === 'tutor' || x.kind === 'work')
          ? []
          : [{ label: T('inst.space.startTeaching'), icon: 'school', href: '#/inst/admin/start' }]),
      ];
    },
  });
  shell.registerPage(
    'spaces',
    () => {
      const host = shell.page({ crumbs: [[T('inst.space.where.title')]] });
      const hash = location.hash;
      const list: InstWhereSpace[] = [
        { key: 'learn', name: T('inst.space.learn'), sub: T('inst.space.learnSub'), icon: 'user' },
        ...kept().spaces.map(x => ({
          key: x.tenantId,
          name: x.name,
          sub: kindWord(x) + (x.role ? ' · ' + x.role : ''),
          icon: x.kind === 'family' ? ('people' as const) : ('school' as const),
        })),
      ];
      load().then(
        p => {
          if (location.hash !== hash) return;
          p.where(host, list, (key, remember) => {
            if (remember) start.set(key);
            open(key);
          });
        },
        (e: unknown) => {
          console.error('[inst]', e);
          host.textContent = T('inst.err.other');
        },
      );
    },
    { firstRun: false },
  );
  // #/lti?tenant&launch&access_token&refresh_token… — noema-api's answer to a launch from a learning platform
  // (src/features/integrations/application/lti/endpoints.ts, docs/adr/103): the tokens leave the address at once (the
  // history keeps only tenant and launch), the session becomes this device's, then the launch's page opens
  shell.registerPage(
    'lti',
    () => {
      const q = new URLSearchParams(location.hash.replace(/^#\/lti\/?\??/, ''));
      const tenant = q.get('tenant') ?? '';
      const launch = q.get('launch') ?? '';
      const refresh = q.get('refresh_token') ?? '';
      const host = shell.page({ crumbs: [[T('inst.lti.door.title')]] });
      const say = (key: string): void => {
        const p = host.ownerDocument.createElement('p');
        p.className = 'ns-muted';
        p.setAttribute('role', 'status');
        p.textContent = T(key);
        host.replaceChildren(p);
      };
      const onward = (): void => {
        if (tenant) deps.remember(tenant);
        location.replace('#/inst/lms/launch?launch=' + encodeURIComponent(launch));
      };
      if (refresh)
        history.replaceState(history.state, '', `#/lti?tenant=${encodeURIComponent(tenant)}&launch=${encodeURIComponent(launch)}`);
      const adopt = win.NoemaCore?.cloud?.adoptSession;
      if (!refresh && launch && person()) {
        onward(); // a reload: the session was adopted already
        return;
      }
      if (!launch || !refresh || !adopt) {
        say('inst.lti.door.failed');
        return;
      }
      say('inst.lti.door.signing');
      adopt(refresh).then(onward, (e: unknown) => {
        console.error('[inst] lti', e);
        say('inst.lti.door.failed');
      });
    },
    { open: true },
  );
  // the public check of a credential (#/check/<code>, signed in or not) and the person's credentials for life in My
  // learning (#/credentials, from Progress): elements of the area "cred", outside any institution (docs/adr/103)
  for (const [key, title, back] of [
    ['check', 'inst.creds.check.title', null],
    ['credentials', 'inst.creds.wallet.pageTitle', '#/progress'],
  ] as const)
    shell.registerPage(
      key,
      args => {
        const host = shell.page({
          ...(back ? { tab: 'progress', back } : {}),
          crumbs: back ? [[T('sh.progress'), back], [T(title)]] : [[T(title)]],
        });
        load()
          .then(p => p.page(key, args, host, deps))
          .catch((e: unknown) => {
            console.error('[inst]', e);
            host.textContent = T('inst.err.other');
          });
      },
      // the check is a page for anyone (a QR code's reader): the answer, with the app's name alone above it (review 1 S2-01)
      { open: key === 'check' },
    );
  shell.registerPage(
    'inst',
    () => {
      const hash = location.hash;
      tabNow = tabOf(hash);
      const host = shell.page({ tab: tabNow ?? 'inst', crumbs: [[T('inst.space.sec.today')]] });
      load().then(
        p => {
          if (location.hash !== hash) return; // the learner went elsewhere meanwhile
          const c = p.mount(hash, host, deps);
          if (c.tab) tabNow = c.tab;
          let crumbs = c.crumbs;
          const draw = (): void => {
            shell.chrome({ tab: tabNow ?? 'inst', crumbs: crumbs.map(x => [x.label, x.href ?? null] as const), back: c.back ?? null });
          };
          draw();
          // a screen names a crumb after its item (the exam's title, not "Exam": phase-4 review S3-18)
          host.addEventListener('inst-crumb', e => {
            const d = (e as CustomEvent<{ href?: string; label: string }>).detail;
            if (location.hash !== hash || !d.label) return;
            const last = crumbs.length - 1;
            const next = crumbs.map((x, i) => ((d.href ? x.href === d.href : i === last && !x.href) ? { ...x, label: d.label } : x));
            if (next.some((x, i) => x.label !== crumbs[i]?.label)) {
              crumbs = next;
              draw();
            }
          });
        },
        (e: unknown) => {
          console.error('[inst]', e);
          host.textContent = T('inst.err.other');
        },
      );
    },
    { firstRun: false },
  );
  // at a start (on #/ and once in this tab): the remembered space, or "Where to?" when the person has two spaces or more
  const at = location.hash;
  let asked = false;
  try {
    asked = sessionStorage.getItem(ASKED_KEY) === '1';
    sessionStorage.setItem(ASKED_KEY, '1');
  } catch {
    asked = true; // no storage: never send the person elsewhere on every page
  }
  if (!asked && (at === '' || at === '#' || at === '#/') && person()) {
    const all = kept().spaces;
    const pref = start.get();
    if (pref && pref !== 'learn' && all.some(x => x.tenantId === pref)) {
      deps.remember(pref);
      location.replace('#/inst');
    } else if (!pref && all.length > 0) location.replace('#/spaces');
  }
  // the spaces are asked of the server again when the person has some, else once a day
  const k = kept();
  if (person() && deps.apiUrl && (k.spaces.length > 0 || Date.now() - k.at > NONE_TTL)) {
    const later = (f: () => void): void => {
      const idle = (win as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
      if (idle) idle.call(win, f, { timeout: 4000 });
      else setTimeout(f, 1500);
    };
    later(() => void refresh());
  }
  return true;
}
