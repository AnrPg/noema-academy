/**
 * The library (docs/CURRICULUM.md §9, docs/i18n.md §10, docs/SHARING.md): the subjects an account sees, loading a subject's
 * pack (the page's, this device's copy, the account's newer one) with the translation the learner reads, the learner's own
 * names and hiding, deleting a subject, importing a pack, a translation or a package, and saving a package.
 *
 * Failures reach the old callers as they always did: a promise rejected with an Error whose message is the learner's
 * words (a NoemaError: its code says what failed).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { importable, packCard } from '../domain/import.ts';
import { localizedSubject, packLocale } from '../domain/locale.ts';
import { isPack, isRecord, type Pack, type Rest, type SubjectEntry, type TranslationFile, type TranslationRef } from '../domain/model.ts';
import { trKey } from '../domain/pack-cache.ts';
import { countPack, listSubjects, nextHidden, nextOverride, shelfOf, stepOf, type StepRef } from '../domain/subjects.ts';
import { fileRef, isTranslationFile, isTranslationOf, otherVersion, packNaming, translationFile, withFile } from '../domain/translation.ts';
import { createPackCache, type PackCache } from './pack-cache.ts';
import type { LibraryDeps } from './ports.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Json = Record<string, unknown>;

/** what an import of a pack added: the subject as the lists show it */
export type Imported = SubjectEntry & { readonly origin: 'imported' };

export function createLibrary(d: LibraryDeps) {
  const cache: PackCache = createPackCache(d);
  const t = (k: string, p?: Readonly<Record<string, string | number>>): string => d.words.t(k, p);
  const fail = (
    code: 'input.invalid' | 'state.not_found' | 'dependency.unavailable',
    key: string,
    params?: Readonly<Record<string, string | number>>,
  ): NoemaError => new NoemaError(code, t(key, params), { params: { key } });
  const json = <T>(key: string, fallback: T): T => {
    const s = d.records.get(key);
    if (s == null) return fallback;
    try {
      return JSON.parse(s) as T;
    } catch {
      return fallback; // a record that is no JSON reads as missing (the next write replaces it)
    }
  };
  const settingsOf = (acc: string): Json => json<Json | null>(d.records.key('settings', acc), {}) ?? {};
  const cardKey = (acc: string, id: string): string => d.records.key('packmeta:' + id, acc);
  const overrideKey = (acc: string, id: string): string => d.records.key('subjoverride:' + id, acc);

  /** packs downloaded from the account in this session (acc|id → the card they were downloaded for, the pack). A device
      whose storage is full cannot keep the copy, and a pack whose card names a translation the pack does not carry looks
      stale every time: without this, each opening of the lesson downloaded the whole pack again — the account's egress. */
  const fetchedNow = new Map<string, { card: string; p: Pack }>();
  const cardOf = (meta: SubjectEntry): string => JSON.stringify([meta.version ?? null, meta.contentLocales ?? []]); // a new version or a new language on the card: downloaded again
  /** a subject changed here (imported again, a translation attached): what this session downloaded is not it any more */
  function forgetFetched(acc: string, id: string): void {
    fetchedNow.delete(acc + '|' + id);
    d.loaded.drop(id);
  }
  cache.onDropped(forgetFetched);

  /* ---------------- the subjects ---------------- */
  async function importedPacks(acc: string): Promise<Pack[]> {
    try {
      return (await d.db.entries(acc + '|')).map(([, v]) => v).filter(isPack);
    } catch (e) {
      d.report(e, 'loader.subjects.imported', 'warning');
      return [];
    }
  }
  /** system: also the library's own subjects that the app opens itself (subject.json "system": Today's micro-lessons) — open
      to every account whatever its list of subjects, listed by no picker, Shelf or list of subjects */
  async function subjectsFor(acc: string, { system = false }: { system?: boolean } = {}): Promise<SubjectEntry[]> {
    const settings = settingsOf(acc);
    const hidden = new Set(Array.isArray(settings['hiddenSubjects']) ? (settings['hiddenSubjects'] as string[]) : []);
    const prefix = d.records.key('packmeta:', acc);
    const cards = d.records
      .keys(prefix)
      .map(k => json<SubjectEntry | null>(k, null))
      .filter((m): m is SubjectEntry => !!m && typeof m.id === 'string');
    return listSubjects({
      account: acc,
      registry: d.registry().subjects,
      allow: d.allowed(acc),
      hidden,
      system,
      imported: await importedPacks(acc),
      card: id => json<SubjectEntry | null>(cardKey(acc, id), null),
      cards,
      override: id => json(overrideKey(acc, id), null),
      locale: d.words.locale(),
    });
  }
  /** the learner's own name / description for any subject (synced; the pack itself is not changed) */
  function setOverride(acc: string, id: string, change: Readonly<Record<string, string | null>>): void {
    const k = overrideKey(acc, id),
      next = nextOverride(json(k, null), change);
    if (next) d.records.set(k, JSON.stringify(next));
    else d.records.del(k);
  }
  const hasOverride = (acc: string, id: string): boolean => json<unknown>(overrideKey(acc, id), null) != null;
  const clearOverride = (acc: string, id: string): void => {
    d.records.del(overrideKey(acc, id));
  };
  function setHidden(acc: string, id: string, hide: boolean): void {
    const k = d.records.key('settings', acc),
      st = settingsOf(acc);
    st['hiddenSubjects'] = nextHidden(Array.isArray(st['hiddenSubjects']) ? (st['hiddenSubjects'] as string[]) : [], id, hide);
    d.records.set(k, JSON.stringify(st));
  }
  /** The subjects on the Shelf (language courses are never on it). */
  async function shelf(acc: string): Promise<SubjectEntry[]> {
    return shelfOf(await subjectsFor(acc), d.roadmaps(acc));
  }
  /** The Roadmap step a subject teaches (domain/subjects.ts stepOf). */
  function stepFor(acc: string, meta: SubjectEntry, pack: Pack | null): StepRef | null {
    return stepOf(acc, meta, pack, d.roadmaps(acc), d.viaStep());
  }

  /* ---------------- translations in their own files ---------------- */
  /** Fill pack.translations[loc].chapters from wherever the file is → true when the chapters are there: the library's
      tr.<locale>.js, this device (IndexedDB "packs", key tr|<account>|<subject>|<locale>) or the account's storage
      (packs/<subject>.tr.<locale>.json). */
  async function loadTranslation(acc: string, meta: Pick<SubjectEntry, 'trLocales'> | null, pack: Pack, loc: string): Promise<boolean> {
    const tr0 = pack.translations?.[loc];
    if (!tr0) return false;
    if (Array.isArray(tr0.chapters)) return true;
    const id = pack.subject.id,
      ok = (f: unknown): f is TranslationFile => isTranslationOf(f, id);
    let f: unknown = d.libraryTranslation(id, loc);
    const lib = meta?.trLocales?.[loc]?.path;
    if (!ok(f) && lib) {
      await d.loadScript(lib).catch((e: unknown) => {
        d.report(e, 'loader.translation.script', 'info');
      });
      f = d.libraryTranslation(id, loc);
    }
    if (!ok(f)) f = await d.db.get(trKey(acc, id, loc)).catch(() => null);
    if ((!ok(f) || otherVersion(pack, f)) && d.cloud.isAccount(acc)) {
      // none here, or made for another version: the account's copy
      const r = await d.cloud.downloadJson(`packs/${id}.tr.${loc}.json`).catch(() => null);
      if (ok(r)) {
        f = r;
        void cache.keepCopy(acc, id, r, loc, { fromCloud: true });
      }
    }
    if (!ok(f)) {
      d.report(new Error(`translation not found: ${id} ${loc}`), 'loader.translation.missing', 'info');
      return false;
    }
    (pack.translations as Record<string, TranslationRef>)[loc] = withFile(tr0, f);
    return true;
  }
  /** Keep a pack's translations in their own files (this device + the account); the pack only names them. */
  async function storeTranslations(acc: string, p: Pack): Promise<Pack> {
    const trs = p.translations as Record<string, TranslationRef> | undefined;
    for (const [loc, tr0] of Object.entries(trs ?? {})) {
      if (!Array.isArray(tr0.chapters)) continue;
      const f = translationFile(p, loc, tr0);
      await cache.keepCopy(acc, p.subject.id, f, loc, { fromCloud: false }).catch((e: unknown) => {
        d.report(e, 'loader.translation.cache', 'warning');
      });
      if (d.cloud.isAccount(acc))
        await d.cloud
          .uploadJson(`packs/${p.subject.id}.tr.${loc}.json`, f)
          .then(() => cache.markCopy(acc, p.subject.id, loc, true))
          .catch((e: unknown) => {
            d.report(e, 'loader.translation.upload', 'warning');
          });
      if (trs) trs[loc] = fileRef(tr0);
    }
    return p;
  }
  /** A copy of the pack with every translation inline (to share, publish or save as a package: it must stand alone). */
  async function inlineTranslations(acc: string, meta: Pick<SubjectEntry, 'trLocales'> | null, pack: Pack): Promise<Pack> {
    if (!pack.translations) return pack;
    const p: Mutable<Pack> = { ...pack, translations: { ...pack.translations } };
    for (const loc of Object.keys(p.translations ?? {}))
      if (!(await loadTranslation(acc, meta, p, loc))) Reflect.deleteProperty(p.translations as Record<string, unknown>, loc);
    if (!Object.keys(p.translations ?? {}).length) delete p.translations;
    return p;
  }
  /** A noema-translation file imported on its own (📥): checked against the subject it belongs to, then kept like the others. */
  async function attachTranslation(acc: string, f: TranslationFile): Promise<{ title: string; locale: string }> {
    const meta = (await subjectsFor(acc)).find(x => x.id === f.pack);
    if (!meta) throw fail('state.not_found', 'loader.tr.noSubject', { id: f.pack || '' });
    const pack = await getPack(acc, meta),
      r = await d.checkTranslation(f, pack);
    if (r.errors.length) throw fail('input.invalid', 'loader.tr.invalid', { list: r.errors.slice(0, 3).join('; ') }); // English diagnostics (src/features/content)
    await cache.keepCopy(acc, f.pack, f, f.locale, { fromCloud: false });
    forgetFetched(acc, f.pack);
    if (d.cloud.isAccount(acc))
      await d.cloud
        .uploadJson(`packs/${f.pack}.tr.${f.locale}.json`, f)
        .then(() => cache.markCopy(acc, f.pack, f.locale, true))
        .catch((e: unknown) => {
          d.report(e, 'loader.translation.upload', 'warning');
        });
    if (meta.origin === 'imported') {
      // the subject now names it, on every device (its name in that language too)
      const p = packNaming(pack, f);
      await cache.keepCopy(acc, p.subject.id, p, 'pack', { fromCloud: false });
      const pm = cardKey(acc, p.subject.id),
        cur = json<Json | null>(pm, null) ?? {};
      d.records.set(
        pm,
        JSON.stringify({ ...cur, contentLocales: Object.keys(p.translations ?? {}), ...(p.subject.i18n ? { i18n: p.subject.i18n } : {}) }),
      );
      if (d.cloud.isAccount(acc))
        await d.cloud
          .uploadPack(p)
          .then(() => cache.markCopy(acc, p.subject.id, 'pack', true))
          .catch((e: unknown) => {
            d.report(e, 'loader.pack.upload', 'warning');
          });
      forgetFetched(acc, p.subject.id);
    }
    return { title: meta.title || meta.id, locale: f.locale };
  }

  /* ---------------- loading a pack ---------------- */
  /** "fetch": "app" web pictures (docs/VISUAL.md §6): downloaded and embedded once, so the subject also works offline.
      Pictures that cannot be downloaded now stay as links (shown from the web) and are tried again next time. */
  const needsPictures = (p: Pack): boolean => Object.values(p.media ?? {}).some(m => m.fetch === 'app' && !m.data);
  async function embedWebPictures(acc: string, p: Pack, { wait = 20000 }: { wait?: number } = {}): Promise<Pack> {
    if (!needsPictures(p)) return p;
    const job = d.fillWebPictures(p)?.then(r => {
      if (r.embedded) void cache.keepCopy(acc, p.subject.id, p); // the same pack with its web pictures: whether it may leave does not change
    });
    if (!job) return p;
    await Promise.race([job, d.sleep(wait)]).catch((e: unknown) => {
      d.report(e, 'loader.pictures', 'warning');
    });
    return p;
  }
  async function getPack(acc: string, meta: SubjectEntry): Promise<Pack> {
    const here = d.loaded.get(meta.id);
    if (here) return here;
    const got = fetchedNow.get(acc + '|' + meta.id);
    if (got && got.card === cardOf(meta)) return got.p; // what this card names came down already: never twice a session
    let cached: Pack | null = null;
    if (meta.origin === 'imported') {
      const c = await d.db.get(acc + '|' + meta.id);
      cached = isPack(c) ? c : null;
      // a newer version, or a translation saved since this copy was kept (noema_save_translation rewrites the pack under the
      // same version and names the language in its card)
      const lacksTr = !!cached && (meta.contentLocales ?? []).some(l => !cached?.translations?.[l]);
      const stale = !!cached && ((!!meta.version && cached.version !== meta.version) || lacksTr) && d.cloud.signedIn();
      if (cached && !stale) {
        cache.touchCopy(acc, meta.id);
        if (needsPictures(cached)) void embedWebPictures(acc, cached, { wait: 0 });
        return cached;
      } // a newer version exists in the account (e.g. Claude updated it) → downloaded below
      if (stale) d.toast('⬇️ ' + t('loader.pack.gettingNew', { title: meta.title || meta.id }), 4000);
    }
    if (meta.path) {
      await d.loadScript(meta.path);
      const lib = d.loaded.get(meta.id);
      if (lib) return lib;
    }
    if (d.cloud.signedIn()) {
      let failure: unknown = null;
      const p = await d.cloud.downloadPack(meta.id).catch((e: unknown) => {
        failure = e;
        return null;
      });
      if (isPack(p)) {
        fetchedNow.set(acc + '|' + meta.id, { card: cardOf(meta), p });
        await cache.keepCopy(acc, meta.id, p, 'pack', { fromCloud: true });
        if (cached) d.toast('✨ ' + t('loader.pack.upToDate', { title: meta.title || meta.id }), 3000);
        return embedWebPictures(acc, p);
      }
      if (cached && failure) {
        d.report(failure, 'loader.pack.newFailed', 'warning');
        const e = failure as { message?: unknown; code?: unknown };
        const why = (e.message || e.code ? d.words.err(failure) : '') || t('loader.pack.network');
        d.toast('⚠️ ' + t('loader.pack.newFailed', { title: meta.title || meta.id, error: why }), 7000);
      }
    }
    if (cached) return cached;
    throw fail('dependency.unavailable', 'loader.pack.loadFailed', { title: meta.title || meta.id });
  }
  /** A subject's pack by its id (library, private or imported), e.g. one attached to a Roadmap step. */
  async function loadSubject(acc: string, id: string): Promise<Pack> {
    const meta = (await subjectsFor(acc, { system: true })).find(s => s.id === id);
    if (!meta) throw fail('state.not_found', 'loader.pack.notInLibrary');
    return getPack(acc, meta);
  }
  /** The chapters to show and the locale they are in (null: the pack's own words). */
  async function contentLocale(acc: string, meta: SubjectEntry, pack: Pack): Promise<string | null> {
    const own = pack.subject.language || 'en';
    const loc = packLocale(Object.keys(pack.translations ?? {}), own, d.words.locale()); // docs/i18n.md §10
    return loc && (await loadTranslation(acc, meta, pack, loc)) ? loc : null; // its own file could not be had: the pack's own texts
  }
  /** A subject as it opens: its words in the learner's language and their own name for it. */
  function openedSubject(acc: string, pack: Pack): Rest {
    return {
      tutor: {},
      hero: {},
      features: {},
      ...localizedSubject({ ...pack.subject, contentLocales: Object.keys(pack.translations ?? {}) }, d.words.locale()),
      ...ownOverride(acc, pack.subject.id),
    };
  }
  const ownOverride = (acc: string, id: string): Rest => {
    const o = json<Json | null>(overrideKey(acc, id), null);
    if (!o) return {};
    return {
      ...(o['title'] ? { title: o['title'] } : {}),
      ...(o['description'] != null ? { description: o['description'] } : {}),
      ...(o['emoji'] ? { emoji: o['emoji'] } : {}),
    };
  };

  /* ---------------- deleting a subject ---------------- */
  /** Delete a subject of the account (imported / made with Claude / shared with them / from Explore / a Roadmap step): this
      device, the account's copy, its card and source files. Progress is kept (it returns if the pack is imported again). */
  async function deleteSubject(acc: string, s: SubjectEntry): Promise<void> {
    const where = 'loader.subject.remove';
    const report = (e: unknown): void => {
      d.report(e, where, 'warning');
    };
    // this device's copy, or (a copy that made room for others) the account's: what goes with it is named there
    const here = await d.db.get(acc + '|' + s.id).catch(() => null);
    const stored = isPack(here) ? here : d.cloud.isAccount(acc) ? await d.cloud.downloadPack(s.id).catch(() => null) : null;
    const pack = isPack(stored) ? stored : null;
    const locs = Object.keys(pack?.translations ?? {}); // its translations go with it (docs/i18n.md §10)
    void cache.forget(acc, s.id);
    const SF = d.sourceFiles();
    if (pack && SF) await SF.removeActivityFiles(acc, pack).catch(report); // and its H5P activities' files
    await d.db.del(acc + '|' + s.id).catch(report);
    for (const l of locs) await d.db.del(trKey(acc, s.id, l)).catch(report);
    d.records.del(cardKey(acc, s.id));
    d.records.del(overrideKey(acc, s.id));
    const uid = d.cloud.userId();
    if (d.cloud.isAccount(acc) && uid)
      await d.cloud
        .deleteObjects('noema-private', [`${uid}/packs/${s.id}.json`, ...locs.map(l => `${uid}/packs/${s.id}.tr.${l}.json`)])
        .catch(report);
    if (SF) await SF.removeAll(acc, s.id).catch(report);
    const R = d.roadmaps(acc);
    if (R && s.curriculum && s.node && R.get(s.curriculum)?.nodes[s.node]) R.clearStep(s.curriculum, s.node);
    // 📦 every other step it teaches (attached to them): the step is planned and prepared the usual way again
    if (R)
      for (const { c, nid } of R.stepsOf(s.id))
        if (c.nodes[nid]?.pack?.assigned) R.detach(c.id, nid);
        else R.clearStep(c.id, nid);
    d.loaded.drop(s.id);
  }

  /* ---------------- importing ---------------- */
  /** Turn a pack object into one of the account's subjects (this device + the account). The pack object is changed in
      place (its counts, its translations moved to their own files, the files that came with a share set aside). */
  async function importPack(acc: string, p0: unknown, extra: Rest = {}): Promise<Imported> {
    const r = importable(p0, d.oldPackFormats);
    if (!r.ok) throw fail('input.invalid', 'loader.import.notPack');
    const p = r.value as Mutable<Pack>;
    p.counts ??= countPack(p);
    if (p['sharedFiles']) {
      Object.defineProperty(p, '_sharedFiles', { value: p['sharedFiles'], enumerable: false, configurable: true }); // fetched by the caller (attachShared), not stored
      delete (p as Json)['sharedFiles'];
    }
    await embedWebPictures(acc, p);
    await storeTranslations(acc, p); // translations in their own files (docs/i18n.md §10)
    await cache.keepCopy(acc, p.subject.id, p, 'pack', { fromCloud: false }); // pinned on this device until its upload succeeds
    forgetFetched(acc, p.subject.id);
    d.records.set(cardKey(acc, p.subject.id), JSON.stringify(packCard(p, p.counts, extra)));
    if (d.cloud.isAccount(acc))
      await d.cloud
        .uploadPack(p)
        .then(() => cache.markCopy(acc, p.subject.id, 'pack', true))
        .catch((e: unknown) => {
          d.report(e, 'loader.pack.upload', 'warning');
        });
    d.roadmaps(acc)?.refreshAssigned(p.subject.id, p); // 📦 a new version of a subject that teaches steps: those steps follow it
    return { ...p.subject, origin: 'imported', counts: p.counts, ...extra };
  }
  /** 📥 A file the learner chose: a package (.zip: the pack and its files), a translation, 文A language help, or a pack →
      the subject it added (null: a translation or language help, attached to a subject the learner has). */
  async function importPackFile(acc: string, file: Blob): Promise<Imported | null> {
    const SF = d.sourceFiles();
    if (SF && (await SF.isZip(file))) {
      d.toast('📦 ' + t('loader.import.opening'), 1500);
      const b = await SF.readBundle(file);
      const s = await importPack(acc, b.pack);
      const pack = b.pack as Pack;
      const r = await SF.attachPackaged(acc, pack, b.file);
      const ra = await SF.attachActivityFiles(acc, pack, b.file); // h5p@1: each activity's .h5p file beside the pack (docs/INTERACTIVE_H5P.md)
      const lost = [...r.missing, ...ra.missing, ...r.bad];
      const title = s.title ?? s.id;
      d.toast(
        '📥 ' +
          (r.attached.length ? t('loader.import.doneWithFiles', { title, n: r.attached.length }) : t('loader.import.done', { title })) +
          (lost.length ? ' · ⚠️ ' + t('loader.import.filesMissing', { n: lost.length, files: lost.join(', ') }) : ''),
        lost.length ? 6000 : 3500,
      );
      return s;
    }
    let p: unknown;
    try {
      p = JSON.parse(await file.text());
    } catch (e) {
      throw new NoemaError('input.invalid', t('loader.import.notPackOrPackage'), {
        cause: e,
        params: { key: 'loader.import.notPackOrPackage' },
      });
    }
    if (isRecord(p) && p['format'] === 'noema-translation') {
      // a translation of a subject the learner has (docs/i18n.md §10)
      if (!isTranslationFile(p)) throw fail('input.invalid', 'loader.import.notPackOrPackage');
      const r = await attachTranslation(acc, p);
      d.toast('🌐 ' + t('loader.tr.attached', { lang: d.words.langName(r.locale), title: r.title }), 4000);
      return null;
    }
    if (isRecord(p) && p['format'] === 'noema-bridge') {
      // 文A language help for a subject the learner has (docs/BRIDGE.md): attached, the pack is not changed
      const r = await d.attachBridge(acc, p);
      d.toast('文A ' + t('bridge.attached', { lang: d.words.langName(r.native), title: r.title }), 4000); // i18n-ignore (the icon)
      return null;
    }
    const s = await importPack(acc, p);
    const SFp = isPack(p) ? p : null;
    const want = SF && SFp ? SF.packaged(SFp).filter(x => !SF.index(acc, SFp.subject.id)[x.id]) : [];
    d.toast(
      '📥 ' +
        t('loader.import.done', { title: s.title ?? s.id }) +
        (want.length ? ' · 📎 ' + t('loader.import.jsonNoFiles', { n: want.length }) : ''),
      want.length ? 6500 : 2500,
    );
    return s;
  }

  /* ---------------- ⬇️ a package ---------------- */
  /** Save a subject as a package (the pack + every attached source file); without source files on the page, the pack. */
  async function exportPackage(acc: string, live: Pack): Promise<void> {
    const SF = d.sourceFiles();
    if (!SF) {
      d.saveJson(live.subject.id + '.json', live);
      return;
    }
    d.toast('📦 ' + t('loader.export.preparing'), 1500);
    const lib = d.registry().subjects.find(x => x.id === live.subject.id);
    const base = lib?.path && /\/pack\.js$/.test(lib.path) ? lib.path.replace(/pack\.js$/, '') : null; // h5p@1: the items' .h5p files come from what the app holds, or from beside the library pack
    // the pack as stored (the open subject's object is extended by the engine): this device's copy, or the library file
    let clean: unknown = await d.db.get(acc + '|' + live.subject.id).catch(() => null);
    if (!isPack(clean) && lib?.path) clean = await d.fetchJson(lib.path.replace(/pack\.js$/, 'pack.json')).catch(() => null);
    const pack = await inlineTranslations(acc, lib ?? null, isPack(clean) ? clean : live); // the package stands alone
    try {
      const { files: n, missing } = await SF.downloadBundle(acc, pack, { live, base });
      d.toast(`⬇️ ${pack.subject.id}.noema.zip` + (n ? ' ' + t('loader.export.withFiles', { n }) : ''), 3000); // i18n-ignore (a file name)
      if (missing.length) d.toast('⚠️ ' + t('loader.export.missingActivities', { n: missing.length, items: missing.join(', ') }), 8000);
    } catch (e) {
      d.toast('⚠️ ' + d.words.err(e), 4000);
    }
  }

  /** 📚 A subject made for a Roadmap step becomes a normal subject (its card no longer names the step: it is on the Shelf). The
      library owns the cards (a:packmeta:<id>); the map editor asks it. step: only when the card names that step (node null:
      any step of that Roadmap); none: whatever it names. */
  function unlinkFromStep(acc: string, id: string, step?: { readonly roadmap: string; readonly node: string | null }): void {
    const key = cardKey(acc, id),
      m = json<Json | null>(key, null);
    if (!isRecord(m) || (step && (m['curriculum'] !== step.roadmap || (!!step.node && m['node'] !== step.node)))) return;
    Reflect.deleteProperty(m, 'curriculum');
    Reflect.deleteProperty(m, 'node');
    d.records.set(key, JSON.stringify(m));
  }

  /** The account's subject cards (a:packmeta:*) as they are stored (null: a card that is no JSON), for the screens that read
      fields the library does not model (the public subjects' updates). */
  function cards(acc: string): (Json | null)[] {
    return d.records.keys(d.records.key('packmeta:', acc)).map(k => {
      const m = json<unknown>(k, null);
      return isRecord(m) ? m : null;
    });
  }
  /** ⭐ A public subject's update the learner keeps out (mark: the version or the date skipped). The library owns the
      cards; the community's updates ask it. Nothing happens without a card. */
  function markPublicSkip(acc: string, id: string, mark: string): void {
    const key = cardKey(acc, id),
      m = json<Json | null>(key, null);
    if (!isRecord(m)) return;
    d.records.set(key, JSON.stringify({ ...m, publicSkip: mark }));
  }

  return {
    cache,
    subjectsFor,
    cards,
    markPublicSkip,
    unlinkFromStep,
    importedPacks,
    setOverride,
    hasOverride,
    clearOverride,
    setHidden,
    shelf,
    stepFor,
    loadTranslation,
    storeTranslations,
    inlineTranslations,
    attachTranslation,
    embedWebPictures,
    getPack,
    loadSubject,
    contentLocale,
    openedSubject,
    deleteSubject,
    importPack,
    importPackFile,
    exportPackage,
    forgetFetched,
    countPack,
    isOwnCard: (acc: string, id: string): boolean => json<unknown>(cardKey(acc, id), null) != null,
  };
}
export type Library = ReturnType<typeof createLibrary>;
