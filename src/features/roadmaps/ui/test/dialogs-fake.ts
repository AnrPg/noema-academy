/** A fake of the dialogs' port (dialogs/port.ts): overlays in the page, the Roadmap in memory, every call recorded. */
import type { SubjectChoice } from '../../domain/dialogs.ts';
import type { Roadmap } from '../../domain/model.ts';
import type { DialogsPort, ParsedMap } from '../dialogs/port.ts';

export interface DialogsFake extends DialogsPort {
  /** the learner's subjects · what confirm() answers · the AI keys on the device · what the parser reads */
  subjectList: SubjectChoice[];
  answer: boolean;
  keys: Set<string>;
  /** the learner's settings (prefs) */
  settings: Record<string, unknown>;
  parsed: ParsedMap | null;
  saved: Roadmap[];
}

export function fakeDialogs(get: () => Roadmap, calls: string[], notes: string[]): DialogsFake {
  const listeners = new Set<(a: string, c: Roadmap | null) => void>();
  const f: DialogsFake = {
    subjectList: [],
    answer: true,
    keys: new Set(),
    settings: {},
    parsed: null,
    saved: [],
    overlay(build, o) {
      const ov = document.createElement('div'),
        box = document.createElement('div');
      ov.className = 'noema-overlay';
      box.className = 'noema-ovbox';
      if (o?.closable === false) ov.dataset['fixed'] = '1';
      ov.append(box);
      const close = (): void => {
        ov.remove();
      };
      build(box, close);
      document.body.append(ov);
      return close;
    },
    openLibrary: () => calls.push('openLibrary'),
    openMap: (cid, o) => calls.push(`openMap ${cid}${o?.app ? ' app' : ''}`),
    claudeSetup: () => {
      const d = document.createElement('div');
      d.className = 'setup';
      return d;
    },
    toast: text => notes.push(text),
    confirm: text => {
      calls.push('confirm ' + text);
      return f.answer;
    },
    wakeLock: () => Promise.resolve(null),
    download: (_b, name) => calls.push('download ' + name),
    view: o => calls.push('view ' + o.title),
    blank: o => ({
      id: 'new1',
      goal: o.goal,
      language: o.language,
      provider: o.provider,
      stage: 'dag',
      status: 'building',
      nodes: {},
      edges: [],
    }),
    save: (_a, c) => {
      f.saved.push(c);
      calls.push('save ' + c.id);
      for (const l of listeners) l('me', c);
    },
    remove: (_a, id) => calls.push('remove ' + id),
    build: (_a, c) => {
      calls.push('build ' + c.id);
      return Promise.resolve({ ...c, status: 'ready', stage: 'done' });
    },
    onSaved: l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    stepsOf: () => [],
    nodeStatus: () => undefined,
    materialFile: () => Promise.resolve(null),
    edit: {
      possibleParents: (c, id) => Object.keys(c.nodes).filter(x => x !== id),
      possibleChildren: (c, id) => Object.keys(c.nodes).filter(x => x !== id),
      update: (_a, _c, id, patch) => {
        calls.push(`update ${id} ${String(patch.title)}`);
        return patch.title === '' ? { error: 'Give the step a name.' } : { ok: true };
      },
      add: (_a, _c, o) => {
        calls.push('add ' + o.title);
        return { ok: true, id: 'x1' };
      },
      remove: (_a, _c, id) => {
        calls.push('removeStep ' + id);
        return Promise.resolve({ ok: true });
      },
      plan: (_a, _c, ids) => {
        calls.push('plan ' + ids.join(','));
        return Promise.resolve({ queued: true });
      },
      replanAll: () => Promise.resolve({ ok: true, count: 2 }),
      assign: (_a, _c, nid, sid) => {
        calls.push(`assign ${nid} ${sid}`);
        const n = get().nodes[nid];
        if (n) n.pack = { id: sid, title: sid, assigned: true, status: 'ready' };
        return Promise.resolve({ ok: true, replan: false });
      },
      detach: (_a, _c, nid) => {
        calls.push('detach ' + nid);
        return { ok: true };
      },
      addMaterial: () => Promise.resolve({ ok: true, added: [1] }),
      removeMaterial: () => Promise.resolve(null),
      setMaterialRange: () => ({ ok: true }),
    },
    importer: {
      parse: () => {
        if (!f.parsed) throw new Error('nothing to read');
        return f.parsed;
      },
      aiRead: () => Promise.reject(new Error('no AI')),
      matchFiles: (_p, files) => files.map(file => ({ file, targets: [], confidence: 'none' })),
      unzip: () => Promise.resolve([]),
      create: (_a, p, o) => {
        calls.push(`import ${o.title} ${String(Object.keys(p.nodes).length)}`);
        return Promise.resolve({
          id: 'imp1',
          title: o.title,
          provider: o.provider,
          status: 'ready',
          stage: 'done',
          nodes: p.nodes,
          edges: p.edges,
        });
      },
    },
    kick: () => calls.push('kick'),
    request: (_c, id) => calls.push('request ' + id),
    paused: () => false,
    setPaused: on => calls.push('paused ' + String(on)),
    leave: (_a, cid) => {
      calls.push('leave ' + cid);
      return Promise.resolve();
    },
    pick: (_a, p) => (f.keys.has(p) || (p === 'auto' && f.keys.size) ? 'claude' : null),
    prefs: () => f.settings,
    claudeKey: { looksValid: k => k.startsWith('sk-ant-'), check: () => Promise.resolve(), set: () => calls.push('key set') },
    push: () => calls.push('push'),
    subjects: () => Promise.resolve(f.subjectList),
    loadSubject: () => Promise.resolve(null),
    sourceAvailable: () => null,
    sourceFile: () => Promise.resolve(null),
    maxFileSize: () => 2147483648,
  };
  return f;
}
