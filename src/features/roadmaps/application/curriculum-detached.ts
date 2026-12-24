/* noema-academy — the Roadmap builder without the app around it: the connector (its tools read, check and change Roadmap
   records; the app on the learner's device stores and prepares them) and the Node tools. The pure surface works (graphs,
   plans, translations, the agents' answers applied to a record); a call that needs the app's stores, the AI or the files
   refuses with an internal error (a bug: it is never called there). Words are the caller's (the connector hands the app's
   English, src/composition/connector-words.ts), else their keys. */
import { NoemaError } from '../../../kernel/errors.ts';
import { accountRecordKey } from '../../../ports/storage.ts';
import type { CurriculumDeps } from './curriculum-ports.ts';

const refuse = (what: string) => (): never => {
  throw new NoemaError('invariant.failed', `the Roadmap builder has no ${what} here (it runs in the app)`);
};
const none = (): false => false;

/** The ports for a builder that only computes. now / random: the caller's clock and random numbers. */
export function detachedCurriculumDeps(o: {
  now: () => number;
  random: () => number;
  /** the words (the connector's English); none: their keys */
  words?: { t(key: string, params?: Readonly<Record<string, unknown>>): string } | undefined;
}): CurriculumDeps {
  const t = o.words;
  const noTimers = refuse('timers');
  return {
    kv: { accountKey: accountRecordKey, get: () => null, set: refuse('store'), delete: refuse('store'), keys: () => [] },
    device: { get: () => null, set: refuse('device store') },
    words: { t: (k, p) => (t ? t.t(k, p) : k), err: e => (e instanceof Error ? e.message : String(e)) },
    reporter: { report: () => undefined },
    clock: {
      now: o.now,
      setTimeout: noTimers,
      clearTimeout: () => undefined,
      setInterval: noTimers,
      clearInterval: () => undefined,
    },
    random: o.random,
    llm: { pick: () => null, json: refuse('AI'), replyLang: () => null, sameLang: (a, b) => a === b },
    claude: {
      available: none,
      key: refuse('Claude'),
      models: refuse('Claude'),
      defaultModel: refuse('Claude'),
      jobs: refuse('Claude'),
      create: refuse('Claude'),
      run: refuse('Claude'),
      answer: refuse('Claude'),
      deleteJob: refuse('Claude'),
      saveJob: refuse('Claude'),
      cost: refuse('Claude'),
    },
    files: {
      available: none,
      get: refuse('files'),
      put: refuse('files'),
      remove: refuse('files'),
      removeAll: refuse('files'),
      sha256: refuse('files'),
      packaged: () => [],
      attachPackaged: refuse('files'),
      attachActivityFiles: refuse('files'),
      link: refuse('files'),
    },
    viewer: { available: none, extract: refuse('viewer') },
    library: {
      available: none,
      importPack: refuse('library'),
      loadSubject: refuse('library'),
      subjectsFor: () => Promise.resolve([]),
      deleteSubject: refuse('library'),
      unlinkFromStep: () => undefined,
      notice: () => undefined,
      toast: () => undefined,
      progressOf: () => null,
    },
    cloud: { push: () => undefined },
    packGen: { generate: refuse('pack generator') },
    share: {
      available: none,
      taken: none,
      isMember: none,
      claim: refuse('sharing'),
      ensureNodeFiles: refuse('sharing'),
      renew: () => undefined,
      release: () => undefined,
      contribute: refuse('sharing'),
      start: () => undefined,
    },
    locale: () => null,
    onVisible: () => () => undefined,
  };
}
