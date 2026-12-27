#!/usr/bin/env node
// Gate of plan PD1-CAT (docs/adr/055): the pedagogy catalogue, imported from Little Kenling's ontology through an
// anti-corruption layer. The committed release (library/pedagogy/) is sound: exactly 20 axes, the objective taxonomies
// (revised Bloom, SOLO, Webb's DOK, Fink, Marzano) a sub-axis inside the planning model, every term's item dimensions
// valid, the added terms there (cognitive conflict and predict–observe–explain, Robinson's task complexity, 4C/ID, DeFT),
// no difficulty dimension, no graph of relations. The ACL maps a source-shaped snapshot deterministically and lets none
// of the source's shape through; each release names its source commit and sha256, the ACL on the committed snapshot of
// the source (a one-off copy) gives every release's bytes again, and when a local checkout is there a fresh import from
// that commit does too. Over the
// operation bus: importing the same release twice is idempotent (one PedagogyCatalogReleased), only a platform operator
// imports, other content under a kept version is refused, reading and search work in every language, and a proposed
// correction is announced (CorrectionProposed, ids only) and changes nothing until it is approved into a new release.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0,
  passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else {
    fails++;
    console.log('  ❌ ' + what);
  }
};

/** a small snapshot in the source's own shape (what read_source.mts returns) */
function snapshot() {
  const fam = i => (i < 5 ? 'foundations' : i < 12 ? 'design' : i < 15 ? 'teacher' : 'learner');
  const AX = ['learning-theory', 'subject-theory', 'principle', 'learner-factor', 'myth', 'approach', 'planning-model', 'reference-framework', 'syllabus-type', 'lesson-framework', 'delivery-mode', 'teacher-role', 'instructional-strategy', 'technique', 'assessment-type', 'activity-type', 'interaction-pattern', 'learner-strategy', 'engagement-element', 'material-type'];
  const t = (id, axis, en, extra = {}) => ({ id, axis, name: { el: 'ελ ' + en, en, ru: 'ру ' + en }, aliases: [], scope: 'general', subcategory: null, idea: 'Ιδέα', evidence: null, relations: [{ type: 'related', target: 'x' }], ...extra });
  return {
    axes: AX.map((id, i) => ({ id, number: i + 1, family: fam(i), selection: id === 'myth' ? 'never' : 'required', name: { el: id, en: id, ru: id }, question: { el: '?', en: 'Why ' + id + '?', ru: '?' } })),
    scopes: [{ id: 'general', parent: null, name: { el: 'Γενική', en: 'General', ru: 'Общая' } }, { id: 'languages', parent: 'general', name: { el: 'Γλώσσες', en: 'Languages', ru: 'Языки' } }],
    terms: [
      t('bloom-taxonomy', 'planning-model', "Bloom's revised taxonomy", { evidence: 'moderate', subcategory: 'instructional' }),
      t('testing-effect', 'principle', 'Testing effect', { evidence: 'strong' }),
      t('debate', 'activity-type', 'Debate', { activityKind: 'task' }),
      t('debate-task', 'activity-type', 'Debate', { activityKind: 'task', scope: 'languages' }),
      t('lost-axis', 'method', 'Old method'),
      t('retrieval-based', 'instructional-strategy', 'Retrieval-based learning'),
    ],
    templates: [{ id: 'tpr', name: { el: 'TPR', en: 'Total Physical Response', ru: 'TPR' }, aliases: ['Asher'], family: 'language-method', scope: 'languages', summary: 'Κινήσεις.', people: 'Asher 1969', evidence: 'moderate', rules: { technique: undefined, 'activity-type': { mode: 'restricted', terms: ['debate', 'missing'] }, myth: undefined }, mergedIds: ['method-tpr'], levels: ['A1'], note: 'n' }],
    units: { 'testing-effect': { summary: { el: 'Ελ', en: 'Retrieval strengthens memory.', ru: 'Ру' } } },
    axisUnits: { 'planning-model': { summary: { en: 'How you plan.' } } },
  };
}

(async () => {
  const { AXIS_IDS, OBJECTIVE_TAXONOMY } = await src('contracts/pedagogy.ts');
  const { releaseProblems, releaseHash, itemSchema } = await src('features/pedagogy/domain/catalog.ts');
  const { releaseWarnings } = await src('features/pedagogy/domain/release-warnings.ts');
  const { handlePedagogyOperations } = await src('features/pedagogy/application/catalog.ts');
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryPedagogyCatalog, memoryPedagogyTx } = await src('adapters/memory/pedagogy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { aclRelease, slug, translate } = await import(path.join(ROOT, 'tools/pedagogy_import/acl.mts'));
  const { translationsFor } = await import(path.join(ROOT, 'tools/pedagogy_import/import.mts'));
  const { SELF_STUDY_POLICY } = await src('features/agents/domain/policy.ts');
  const additions = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/pedagogy_import/noema.json'), 'utf8'));

  // 1. the committed release
  const dir = path.join(ROOT, 'library/pedagogy');
  const files = fs.readdirSync(dir).filter(f => /^\d+\.\d+\.\d+\.json$/.test(f));
  ok(files.length >= 1, 'library/pedagogy has at least one release');
  const latestFile = [...files].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop(); // a copy: files keeps the newest, so every release below is checked
  const text = fs.readFileSync(path.join(dir, latestFile), 'utf8');
  const release = JSON.parse(text);
  ok(release.version + '.json' === latestFile, 'the file is named by its version');
  const problems = releaseProblems(release);
  ok(problems.length === 0, 'the release is sound: ' + problems.slice(0, 5).join('; '));
  const { MAX_RELEASE_BODY } = await src('contracts/pedagogy.ts');
  ok(Buffer.byteLength(JSON.stringify({ release })) < MAX_RELEASE_BODY, 'the release fits in one call of pedagogy.import_release (docs/adr/029, "Body limits")');
  ok(release.axes.length === 20 && release.axes.every((a, i) => a.id === AXIS_IDS[i]), 'exactly the 20 axes, in order');
  const pm = release.axes.find(a => a.id === 'planning-model');
  ok(pm.subAxes.some(s => s.id === OBJECTIVE_TAXONOMY), 'objective-taxonomy is a sub-axis of planning-model');
  ok(release.axes.filter(a => a.subAxes.some(s => s.id === OBJECTIVE_TAXONOMY)).length === 1, 'and of no other axis');
  const byId = new Map(release.terms.map(t => [t.id, t]));
  for (const id of ['revised-bloom-taxonomy', 'solo-taxonomy', 'webb-depth-of-knowledge', 'fink-significant-learning', 'marzano-new-taxonomy']) {
    const t = byId.get(id);
    ok(t && t.axis === 'planning-model' && t.subAxis === OBJECTIVE_TAXONOMY, `${id}: an objective taxonomy inside the planning model`);
    ok(t && t.itemDimensions.some(u => u.required), `${id}: needs a level from every item`);
  }
  for (const [id, axis] of [
    ['cognitive-conflict', 'instructional-strategy'],
    ['predict-observe-explain', 'technique'],
    ['robinson-task-complexity', 'planning-model'],
    ['four-component-instructional-design', 'planning-model'],
    ['deft-multiple-representations', 'planning-model'],
  ])
    ok(byId.get(id)?.axis === axis && byId.get(id).itemDimensions.length > 0, `the added term ${id} is on ${axis} with its item dimensions`);
  const dims = new Map(release.dimensions.map(d => [d.id, new Set(d.values.map(v => v.id))]));
  let uses = 0,
    badUse = 0;
  for (const t of release.terms)
    for (const u of t.itemDimensions) {
      uses++;
      const vals = dims.get(u.dimension);
      if (!vals || !['every_item', 'each_value', 'any_item'].includes(u.coverage.rule) || typeof u.required !== 'boolean' || (u.values ?? []).some(v => !vals.has(v))) badUse++;
    }
  ok(uses >= 15 && badUse === 0, `every term's item dimensions are valid (${uses} uses)`);
  ok(!release.dimensions.some(d => /difficult/.test(d.id)), 'no difficulty dimension: the engine measures it');
  ok(release.terms.every(t => !('relations' in t) && !('scope' in t) && !('subcategory' in t) && !('idea' in t)), 'no graph of relations and none of the source’s term fields');
  ok(release.templates.every(t => Array.isArray(t.rules) && !('mergedIds' in t) && !('levels' in t)), 'templates in noema-academy’s shape');
  ok(release.bindings.length >= 5 && release.bindings.every(b => byId.has(b.term) && byId.get(b.term).axis !== 'myth'), 'bindings name catalogue terms, never a myth');
  const bloomRules = SELF_STUDY_POLICY.bindings.find(b => b.term === 'retrieval').rules;
  ok(release.bindings.some(b => b.rules.join() === bloomRules.join()), 'a binding carries the run-time policy’s rules');
  // every reader has a name in their language and a summary (review S2-06): en, el, ru, de and fr for every field, axis,
  // question, template, term, dimension and value, and an English summary for every term
  const warnings = releaseWarnings(release);
  ok(warnings.length === 0, 'the newest release has every name in the five languages and an English summary for every term: ' + warnings.join('; '));
  const cp = release.dimensions.find(d => d.id === 'cognitive-process');
  ok(cp && cp.name.el && cp.name.ru && cp.name.de && cp.name.fr && cp.values.every(v => v.name.el && v.name.de), 'dimension and value names are translated (no English inside a Greek check message)');
  const greekOnly = release.terms.find(t => t.id === 'odd-one-out');
  ok(greekOnly && greekOnly.summary.el && greekOnly.summary.en && greekOnly.summary.ru && greekOnly.summary.de && greekOnly.summary.fr, 'a term whose source summary is Greek only has it in every language');
  const schema = itemSchema(release, ['revised-bloom-taxonomy', 'predict-observe-explain']);
  ok(schema.conflicts.length === 0 && schema.dimensions.map(d => d.dimension).join() === ['cognitive-process', 'knowledge-type', 'poe-phase'].filter(d => schema.dimensions.some(x => x.dimension === d)).join() && schema.dimensions.length === 3, 'the chosen terms produce the item schema');

  // 2. the ACL on a snapshot in the source's shape
  const opts = { version: '0.1.0', source: 'test', additions, policy: SELF_STUDY_POLICY.bindings };
  const a1 = aclRelease(snapshot(), opts);
  const a2 = aclRelease(snapshot(), opts);
  ok(JSON.stringify(a1.release) === JSON.stringify(a2.release), 'the ACL is deterministic');
  const shuffled = snapshot();
  shuffled.terms.reverse();
  ok(JSON.stringify(aclRelease(shuffled, opts).idmap) === JSON.stringify(a1.idmap), 'ids do not depend on the source’s order');
  ok(releaseProblems(a1.release).length === 0, 'the mapped snapshot is sound: ' + releaseProblems(a1.release).slice(0, 3).join('; '));
  const ids = a1.release.terms.map(t => t.id);
  ok(ids.includes('revised-bloom-taxonomy') && !ids.includes('bloom-taxonomy'), 'the source’s ids become noema-academy’s (bloom-taxonomy → revised-bloom-taxonomy)');
  ok(a1.release.terms.find(t => t.id === 'revised-bloom-taxonomy').subAxis === OBJECTIVE_TAXONOMY, 'revised Bloom moves into the objective-taxonomy sub-axis');
  ok(ids.includes('debate') && ids.includes('debate-activity-type'), 'two terms of one name get distinct ids');
  ok(!ids.some(i => i.includes('old-method')) && a1.notes.some(n => n.includes('lost-axis')), 'a term on an unknown axis is left out, with a note');
  const tpr = a1.release.templates.find(t => t.id === 'total-physical-response');
  ok(tpr && tpr.rules.length === 1 && tpr.rules[0].terms.join() === 'debate' && a1.notes.some(n => n.includes('lost 1')), 'a template’s rules become a list of known terms of their axis');
  const leaked = JSON.stringify(a1.release);
  ok(!/relations|mergedIds|subcategory|"scope"|"levels"|method-tpr|"note"/.test(leaked), 'none of the source’s shape passes the ACL');
  ok(a1.release.terms.find(t => t.id === 'testing-effect').summary.en === 'Retrieval strengthens memory.', 'a learning unit’s summary comes with its term');
  ok(slug('Bloom’s revised taxonomy') === 'blooms-revised-taxonomy' && slug('Ταξινομία') === 'term', 'ids are slugs of the English name');
  // translations fill only the languages a text lacks: the source's wording stays; an unknown id is noted
  const trNotes = [];
  const tr = translate(a1.release, { from: '0.1.0', terms: { debate: { de: 'Debatte', en: 'NOT USED' }, nope: { de: 'x' } }, summaries: { 'testing-effect': { ru: 'Ру', en: 'NOT USED' } }, dimensions: { 'cognitive-process': { el: 'Γνωστική διεργασία' } } }, trNotes);
  const deb = tr.terms.find(t => t.id === 'debate');
  ok(deb.name.de === 'Debatte' && deb.name.en === 'Debate', 'a translation adds a missing language and keeps the source’s own');
  ok(tr.terms.find(t => t.id === 'testing-effect').summary.en === 'Retrieval strengthens memory.' && tr.terms.find(t => t.id === 'testing-effect').summary.ru === 'Ру', 'a summary’s translation fills only what it lacks');
  ok(tr.dimensions.find(d => d.id === 'cognitive-process').name.el === 'Γνωστική διεργασία' && trNotes.some(n => n.includes('nope')), 'dimension names are translated; an unknown id is noted');
  ok(translationsFor('1.0.0', { from: '1.1.0' }) === undefined && translationsFor('1.1.0', { from: '1.1.0' }) !== undefined, 'a release older than the translations is made without them (it stays byte for byte)');
  { // layers (round 2 S2-R2-08): a later layer corrects an earlier one's text from its release on, older releases keep theirs
    const file = { layers: [{ from: '1.1.0', terms: { essay: { de: 'Aufsatz', fr: 'Dissertation' } } }, { from: '1.2.0', terms: { essay: { fr: 'Rédaction' } }, summaries: { essay: { el: 'Έκθεση' } } }] };
    const at11 = translationsFor('1.1.0', file), at12 = translationsFor('1.2.0', file), at13 = translationsFor('1.3.0', file);
    ok(translationsFor('1.0.0', file) === undefined && at11.terms.essay.fr === 'Dissertation' && at11.summaries === undefined, 'a layer belongs to its release on: 1.1.0 is made without 1.2.0’s');
    ok(at12.terms.essay.fr === 'Rédaction' && at12.terms.essay.de === 'Aufsatz' && at12.summaries.essay.el === 'Έκθεση' && JSON.stringify(at13) === JSON.stringify(at12), 'a later layer replaces a text in its language and keeps the others');
  }
  const kept = aclRelease(snapshot(), { ...opts, idmap: { terms: { debate: 'debate-kept' }, templates: {} } });
  ok(kept.release.terms.some(t => t.id === 'debate-kept'), 'an id kept in idmap.json stays');

  // 3. every release records the source commit it was made from and its sha256. The source is a one-off copy (the owner,
  // 2026-12-24): tools/pedagogy_import/source-snapshot.json holds what the ACL reads from Little Kenling at that commit, so
  // CI makes every release again from it and compares the bytes, with no checkout of Little Kenling. Only a local
  // checkout (local development) adds the fresh import from the commit itself; its absence never fails a run.
  const commits = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/pedagogy_import/sources.json'), 'utf8')).releases;
  ok(files.every(f => /^[0-9a-f]{40}$/.test(commits[f.replace(/\.json$/, '')]?.commit ?? '')), 'every release names the source commit it was made from');
  for (const f of files) {
    const v = f.replace(/\.json$/, '');
    const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    ok(r.version === v && releaseProblems(r).length === 0, `release ${v} is sound and named by its version`);
    ok(commits[v]?.sha256 === releaseHash(r), `release ${v} has the sha256 sources.json records (${String(commits[v]?.sha256).slice(0, 12)}…)`);
  }
  const importer = (...args) =>
    require('child_process').spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', path.join(ROOT, 'tools/pedagogy_import/import.mts'), ...args], {
      encoding: 'utf8',
    });
  const snapshotFile = path.join(ROOT, 'tools/pedagogy_import/source-snapshot.json');
  const snapshotCommit = fs.existsSync(snapshotFile) ? JSON.parse(fs.readFileSync(snapshotFile, 'utf8')).commit : null;
  ok(snapshotCommit !== null, 'the committed snapshot of the source is there');
  // every release made from the snapshot's commit, not only the newest: a new release's inputs (translations.json,
  // corrections with their `from`) never change an older one
  const fromSnapshot = files.map(f => f.replace(/\.json$/, '')).filter(v => commits[v]?.commit === snapshotCommit);
  ok(fromSnapshot.length >= 1, 'at least one release is made from the committed snapshot');
  for (const version of fromSnapshot) {
    const r = importer('--version', version, '--check');
    ok(r.status === 0, `the ACL on the committed snapshot gives the committed release ${version} byte for byte: ` + (r.stderr || r.stdout).trim());
  }
  const { correctionsFor } = await import(path.join(ROOT, 'tools/pedagogy_import/import.mts'));
  {
    const all = [{ target: 'term', id: 'a', field: 'evidence', value: 'strong' }, { target: 'term', id: 'b', field: 'evidence', value: 'weak', from: '1.2.0' }];
    ok(correctionsFor('1.1.0', all).length === 1 && correctionsFor('1.2.0', all).length === 2 && correctionsFor('1.10.0', all).length === 2, 'a correction belongs to its release on (by number, not text)');
  }
  // release 1.3.0 (phase-3 review S2-3-06, -07, -13; the owner, 2026-12-24: "Rewrite them, el and en only"): made from the
  // snapshot like the others, its en and el summaries speak to any teacher of any subject, not to a Greek tutor of Russian
  // speakers, in the informal register; ru, de and fr keep 1.2.0's drafts (docs/TECH_DEBT.md TD-16)
  ok(fromSnapshot.includes('1.3.0'), 'release 1.3.0 is made from the committed snapshot and checked byte for byte');
  if (files.includes('1.3.0.json')) {
    const r12 = JSON.parse(fs.readFileSync(path.join(dir, '1.2.0.json'), 'utf8'));
    const r13 = JSON.parse(fs.readFileSync(path.join(dir, '1.3.0.json'), 'utf8'));
    /** the setting's words: the languages, the countries, their scripts, the pair written RU / EL, the app */
    const SETTING = {
      en: /\b(?:Russian|Russia|Greek|Greece|Cyrillic|Kenling|RU|EL)\b|[\u0400-\u04FF]|[\u0370-\u03FF\u1F00-\u1FFF]/u,
      el: /(?<!\p{L})(?:ρωσ|ελληνικ|ελλάδ|Kenling)|[\u0400-\u04FF]|\b(?:RU|EL)\b/iu,
    };
    /** terms about the Greek certificate itself, and the field that holds them, may name Greek; none names Russian */
    const ABOUT_GREEK = new Set(['term certificate-of-attainment-in-greek', 'term mock-greek-certificate-exam', 'field languages/greek']);
    const RUSSIAN = { en: /\bRussia|[\u0400-\u04FF]|\bRU\b/u, el: /(?<!\p{L})ρωσ|[\u0400-\u04FF]|\bRU\b/iu };
    // every en and el text of the release (review round 4, R4-03): names, questions and summaries of fields, axes and their
    // sub-axes, dimensions and their values, templates and terms
    /** @type {[string, string, object | undefined][]} what, which text, its languages */
    const texts = [
      ...r13.fields.map(f => [`field ${f.id}`, 'name', f.name]),
      ...r13.axes.flatMap(a => [
        [`axis ${a.id}`, 'name', a.name],
        [`axis ${a.id}`, 'question', a.question],
        [`axis ${a.id}`, 'summary', a.summary],
        ...(a.subAxes ?? []).flatMap(s => [[`sub-axis ${s.id}`, 'name', s.name], [`sub-axis ${s.id}`, 'summary', s.summary]]),
      ]),
      ...r13.dimensions.flatMap(d => [[`dimension ${d.id}`, 'name', d.name], ...d.values.map(v => [`value ${d.id}.${v.id}`, 'name', v.name])]),
      ...r13.templates.flatMap(x => [[`template ${x.id}`, 'name', x.name], [`template ${x.id}`, 'summary', x.summary]]),
      ...r13.terms.flatMap(x => [[`term ${x.id}`, 'name', x.name], [`term ${x.id}`, 'summary', x.summary]]),
    ];
    const setting = [];
    for (const [what, field, text] of texts)
      for (const lang of ['en', 'el']) {
        const m = (text?.[lang] ?? '').match((ABOUT_GREEK.has(what) ? RUSSIAN : SETTING)[lang]);
        if (m) setting.push(`${what} ${field} (${lang}): ${m[0]}`);
      }
    ok(texts.length > 1400 && setting.length === 0, `no en or el text of 1.3.0 is written for a Greek tutor of Russian speakers (${texts.length} texts): ` + setting.slice(0, 5).join('; '));
    ok(!r13.fields.some(f => f.id === 'languages/greek/ru-speakers') && r12.fields.some(f => f.id === 'languages/greek/ru-speakers'), 'the field “Greek for Russian speakers” is gone from 1.3.0 (its terms are general language teaching), 1.2.0 keeps it');
    const was = new Map(r12.terms.map(t => [t.id, t]));
    const rewritten = r13.terms.filter(t => JSON.stringify(t.summary) !== JSON.stringify(was.get(t.id)?.summary));
    ok(rewritten.length >= 250, `1.3.0 rewrites the summaries of the setting's terms (${rewritten.length})`);
    ok(rewritten.every(t => ['ru', 'de', 'fr'].every(l => t.summary[l] === was.get(t.id).summary[l])), 'ru, de and fr keep 1.2.0’s texts (TD-16)');
    // advice that was right for one language pair only (R4-04): reduced or "clear" vowels, Greek accents and the aorist as
    // universal examples, "its traps" without a referent
    const PAIR_ADVICE = { en: /unstressed vowels|clear vowels|\baorist\b|capitals without accents|its traps/iu, el: /καθαρά (?:άτονα )?φωνήεντα|αόριστ|κεφαλαία χωρίς τόνους|στις παγίδες τους/iu };
    const pairAdvice = texts.flatMap(([what, field, text]) => ['en', 'el'].filter(l => PAIR_ADVICE[l].test(text?.[l] ?? '')).map(l => `${what} ${field} (${l})`));
    ok(pairAdvice.length === 0, 'no advice for one language pair passes for general advice (R4-04): ' + pairAdvice.slice(0, 5).join('; '));
    // the source's lesson format (R4-06): a summary does not start its advice with "In 1:1 lessons", "For adults" or speak
    // of a tutor, unless age is the point (the critical period)
    const FORMAT = {
      en: /(?:^|[.;:] )(?:In (?:a )?1:1|For adults\b|With adults\b|For adult learners\b)|1:1 (?:online )?lessons? with (?:an )?adults?|\btutors?\b/u,
      el: /(?:^|[.·;:] )(?:Σε ατομικά (?:διαδικτυακά )?μαθήματα|Στα ατομικά (?:διαδικτυακά )?μαθήματα|Για ενήλικες(?! μαθητές, οι στόχοι)|Με ενήλικες)/u,
    };
    const AGE_IS_THE_POINT = new Set(['term critical-period-hypothesis']);
    const format = texts.flatMap(([what, field, text]) =>
      field !== 'summary' || AGE_IS_THE_POINT.has(what) || what.startsWith('axis teacher-role') ? [] : ['en', 'el'].filter(l => FORMAT[l].test(text?.[l] ?? '')).map(l => `${what} (${l})`),
    );
    ok(format.length === 0, 'no summary is written for one-to-one online lessons with adults where that is not the point (R4-06): ' + format.slice(0, 5).join('; '));
    // the informal register (S2-3-07, R4-05), in every el summary of 1.3.0: no reader addressed as σας / εσείς / εσάς or
    // with a verb in the 2nd person plural (found by its ending); a quotation («…») is someone's speech, and a plural that
    // means "you and the learners together" is fine where it is listed
    const PLURAL = /(?:ετε|έτε|άτε|είτε|ατε|άστε|ήστε|ίστε|ύστε|έστε|ξτε|ψτε|ντε|στε)$/u;
    const NOT_A_VERB = new Set(['ώστε', 'ούτε', 'ποτέ', 'όποτε', 'τότε', 'πότε', 'κάποτε', 'μήτε', 'είτε', 'άντε', 'πέντε', 'δεκαπέντε']);
    const TOGETHER = { chants: ['απαγγέλλετε'], 'co-construction': ['χτίζετε'], 'semantic-mapping': ['συζητάτε'], 'tongue-twisters': ['γελάτε'], 'ai-role-play': ['βλέπετε'], 'collaborative-writing': ['γράφετε'], 'consensus-task': ['συμφωνήσετε'] };
    const formal = [];
    for (const [what, field, text] of texts) {
      if (field !== 'summary') continue;
      const id = what.replace(/^\S+ /, '');
      const words = (text?.el ?? '').replace(/«[^»]*»/gu, ' ').match(/\p{L}+/gu) ?? [];
      const hits = words
        .map(w => w.toLowerCase())
        .filter(w => ['σας', 'εσείς', 'εσάς'].includes(w) || (PLURAL.test(w) && !w.endsWith('μαστε') && !NOT_A_VERB.has(w)))
        .filter(w => !(what.startsWith('term ') && (TOGETHER[id] ?? []).includes(w)));
      if (hits.length) formal.push(`${what}: ${hits.slice(0, 3).join(', ')}`);
    }
    ok(formal.length === 0, 'every el summary of 1.3.0 addresses the reader informally (εσύ): ' + formal.slice(0, 5).join('; '));
    const hum = r13.fields.find(f => f.id === 'humanities');
    ok(hum.name.en === 'Humanities' && hum.name.el === 'Ανθρωπιστικές επιστήμες' && hum.name.ru === 'Гуманитарные науки', 'the field humanities is named for what it holds (S2-3-13)');
    ok(r12.fields.find(f => f.id === 'humanities').name.en === 'Philology', '1.2.0 keeps its own name for it');
  }
  const source = process.env.PEDAGOGY_SOURCE || path.join(ROOT, '..', 'lil_greekling');
  if (fs.existsSync(path.join(source, 'src/domain/ontology/catalog.ts'))) {
    for (const version of files.map(f => f.replace(/\.json$/, ''))) {
      const r = importer('--source', source, '--version', version, '--check');
      ok(r.status === 0, `a fresh import of the source at ${commits[version]?.commit} gives the committed release ${version}: ` + (r.stderr || r.stdout).trim());
    }
    const snap = importer('--source', source, '--write-snapshot', '--check');
    ok(snap.status === 0, 'the committed snapshot is what the source gives at its commit: ' + (snap.stderr || snap.stdout).trim());
  } else console.log('  (no Little Kenling checkout: the fresh import from the source itself is skipped; the committed snapshot was checked)');

  // 4. over the operation bus
  let n = 0;
  let now = Date.UTC(2026, 11, 23, 9);
  const clock = () => now;
  const outbox = memoryOutbox(clock);
  const store = memoryPedagogyCatalog();
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handlePedagogyOperations(bus, { transact: memoryPedagogyTx(store, outbox), now: clock, newId: () => `id${String(++n).padStart(6, '0')}` });
  const person = id => ({ principal: { id, kind: 'learner', scopes: PERSON_SCOPES }, correlationId: 'c-' + id });
  const operator = { principal: { id: 'svc-ops', kind: 'service', scopes: ['*'] }, correlationId: 'c-svc' };
  const code = r => (r.ok ? 'ok' : r.error.code);
  const events = async type => (await outbox.pending(1000)).map(r => r.event).filter(e => e.type === `noema.pedagogy.${type}.v1`);

  ok(code(await bus.call('pedagogy.get_axis', { axis: 'myth' }, person('t'))) === 'state.not_found', 'nothing imported yet: not found');
  ok(!PERSON_SCOPES.includes('pedagogy:import') && PERSON_SCOPES.includes('pedagogy:read') && PERSON_SCOPES.includes('pedagogy:write'), 'persons read and propose; they never import');
  const denied = await bus.call('pedagogy.import_release', { release }, person('t'));
  ok(!denied.ok && /^auth\./.test(denied.error.code), 'a person may not import a release: ' + code(denied));
  const first = await bus.call('pedagogy.import_release', { release }, operator);
  ok(first.ok && first.value.data.status === 'released' && first.value.data.hash === releaseHash(release), 'the operator imports it: released, named by its hash');
  ok((await events('PedagogyCatalogReleased')).length === 1, 'announced once');
  const again = await bus.call('pedagogy.import_release', { release: JSON.parse(text) }, operator);
  ok(again.ok && again.value.data.status === 'unchanged', 'importing the same release again: unchanged ' + JSON.stringify(again.ok ? again.value.data : again.error));
  ok((await events('PedagogyCatalogReleased')).length === 1 && (await store.releases()).length === 1, 'idempotent: no second event, nothing new kept');
  const changed = { ...release, source: release.source + ' (edited)' };
  const taken = await bus.call('pedagogy.import_release', { release: changed }, operator);
  ok(!taken.ok && taken.error.params.rule === 'version_taken', 'other content under a kept version is refused (a release never changes)');
  const broken = { ...release, version: '0.0.1', axes: release.axes.map(a => (a.id === 'technique' ? { ...a, subAxes: [{ id: OBJECTIVE_TAXONOMY, name: { en: 'x' } }] } : a)) };
  const refused = await bus.call('pedagogy.import_release', { release: broken }, operator);
  ok(!refused.ok && refused.error.params.rule === 'release', 'an unsound release is refused');

  const axis = await bus.call('pedagogy.get_axis', { axis: 'planning-model', subAxis: OBJECTIVE_TAXONOMY }, person('t'));
  ok(axis.ok && axis.value.data.terms.length === 5 && axis.value.data.axis.subAxes[0].id === OBJECTIVE_TAXONOMY, 'pedagogy.get_axis: the five objective taxonomies');
  const term = await bus.call('pedagogy.get_term', { term: 'revised-bloom-taxonomy' }, person('t'));
  ok(term.ok && term.value.data.dimensions.some(d => d.id === 'cognitive-process'), 'pedagogy.get_term: the term with the dimensions it needs');
  const bound = await bus.call('pedagogy.get_term', { term: release.bindings[0].term }, person('t'));
  ok(bound.ok && bound.value.data.binding.rules.length > 0, 'pedagogy.get_term: what a bound term makes the app do');
  const search = async (q, extra = {}) => {
    const r = await bus.call('pedagogy.search_terms', { q, ...extra }, person('t'));
    return r.ok ? r.value.data.hits.map(h => h.term.id) : [code(r)];
  };
  ok((await search('POE'))[0] === 'predict-observe-explain', 'search: an alias');
  ok((await search('4C/ID'))[0] === 'four-component-instructional-design', 'search: 4C/ID');
  ok((await search('ταξινομια bloom')).includes('revised-bloom-taxonomy'), 'search: Greek, without accents');
  ok((await search('Таксономия Блума')).includes('revised-bloom-taxonomy'), 'search: Russian');
  ok((await search('conflict', { axis: 'instructional-strategy' }))[0] === 'cognitive-conflict', 'search: on one axis');
  ok((await search('zzzqqq')).length === 0, 'search: nothing for nonsense');
  // the catalogue's home and the search's filters (UI-3): the axes with their counts, and a search by filters alone
  const home = await bus.call('pedagogy.list_axes', {}, person('t'));
  ok(
    home.ok && home.value.data.axes.length === 20 && home.value.data.axes.reduce((s, a) => s + a.terms, 0) === release.terms.length && home.value.data.fields.length === release.fields.length,
    'pedagogy.list_axes: the 20 axes, their terms adding up to the release’s, and its fields',
  );
  ok(axis.ok && axis.value.data.terms.every(t => typeof t.needs === 'number') && axis.value.data.terms.some(t => t.line?.en && t.line.en.length <= 200), 'pedagogy.get_axis: each term with its line and what it needs from items');
  const filtered = await bus.call('pedagogy.search_terms', { family: 'teacher', evidence: 'strong', limit: 50 }, person('t'));
  const famOf = id => release.axes.find(a => a.id === release.terms.find(t => t.id === id)?.axis)?.family;
  ok(
    filtered.ok && filtered.value.data.total > 0 && filtered.value.data.hits.every(h => famOf(h.term.id) === 'teacher' && h.term.evidence === 'strong'),
    `search by filters alone: ${filtered.ok ? filtered.value.data.total : code(filtered)} teacher moves with strong evidence`,
  );
  const unrated = await bus.call('pedagogy.search_terms', { q: 'retrieval', evidence: 'unrated' }, person('t'));
  ok(unrated.ok && unrated.value.data.hits.every(h => h.term.evidence === undefined), 'search: evidence not rated');

  // 5. a correction: proposed, announced with ids only, nothing changes until it is approved into a new release
  const before = JSON.stringify((await bus.call('pedagogy.get_term', { term: 'cognitive-conflict' }, person('t'))).value.data.term);
  const prop = await bus.call(
    'pedagogy.propose_correction',
    { target: 'term', id: 'cognitive-conflict', field: 'name', lang: 'en', proposed: 'Cognitive conflict (conceptual change)', reason: 'the usual name in science education' },
    person('t'),
  );
  ok(prop.ok && prop.value.data.status === 'proposed', 'a teacher proposes a correction');
  const proposed = await events('CorrectionProposed');
  ok(proposed.length === 1 && proposed[0].data.targetId === 'cognitive-conflict' && !JSON.stringify(proposed[0].data).includes('Cognitive conflict (') && !JSON.stringify(proposed[0].data).includes('"t"'), 'CorrectionProposed is emitted with ids only');
  const after = JSON.stringify((await bus.call('pedagogy.get_term', { term: 'cognitive-conflict' }, person('t'))).value.data.term);
  ok(after === before && (await store.releases()).length === 1, 'the catalogue does not change until a person approves');
  ok(code(await bus.call('pedagogy.propose_correction', { target: 'axis', id: 'myth', field: 'aliases', proposed: 'x', reason: 'y' }, person('t'))) === 'input.constraint', 'a field the entry has not: refused');
  ok(code(await bus.call('pedagogy.propose_correction', { target: 'term', id: 'no-such-term', field: 'name', proposed: 'x', reason: 'y' }, person('t'))) === 'state.not_found', 'an unknown term: not found');
  for (let i = 0; i < 19; i++) await bus.call('pedagogy.propose_correction', { target: 'axis', id: 'myth', field: 'name', proposed: 'Myth ' + i, reason: 'r' }, person('spam'));
  const cap = await bus.call('pedagogy.propose_correction', { target: 'axis', id: 'myth', field: 'name', proposed: 'Myth again', reason: 'r' }, person('spam'));
  ok(cap.ok, 'twenty open proposals each');
  const over = await bus.call('pedagogy.propose_correction', { target: 'axis', id: 'myth', field: 'name', proposed: 'One more', reason: 'r' }, person('spam'));
  ok(!over.ok && over.error.params.rule === 'max_open', 'the twenty-first is refused');
  // approved: the importer applies it after the ACL; the result is a new version, imported and announced like any other
  const { applyCorrection } = await import(path.join(ROOT, 'tools/pedagogy_import/acl.mts'));
  const approved = { target: 'term', id: 'cognitive-conflict', field: 'name', lang: 'en', value: 'Cognitive conflict (conceptual change)', proposal: prop.value.data.id };
  const next = { ...applyCorrection(release, approved), version: '99.0.0' };
  const renamed = applyCorrection(release, { target: 'field', id: 'humanities', field: 'name', lang: 'fr', value: 'Sciences humaines' });
  ok(renamed.fields.find(f => f.id === 'humanities').name.fr === 'Sciences humaines' && renamed.fields.find(f => f.id === 'humanities').name.en === release.fields.find(f => f.id === 'humanities').name.en, 'a correction renames a field in one language (S2-3-13)');
  // R4-03: a term or a template moves to another field, and a field nothing uses any more leaves the tree
  const throws = f => {
    try {
      f();
      return false;
    } catch {
      return true;
    }
  };
  const tpl = release.templates[0];
  const moved = applyCorrection(release, { target: 'template', id: tpl.id, field: 'field', value: 'mathematics' });
  ok(moved.templates.find(x => x.id === tpl.id).field === 'mathematics' && releaseProblems(moved).length === 0, 'a correction moves a template to another field');
  ok(throws(() => applyCorrection(release, { target: 'field', id: 'languages/greek', field: 'remove', value: '' })) && throws(() => applyCorrection(release, { target: 'field', id: 'sciences', field: 'remove', value: '' })), 'a field still used by a term or a field is not removed');
  const greekTerms = release.terms.filter(x => x.field === 'languages/greek');
  const emptied = greekTerms.reduce((r, x) => applyCorrection(r, { target: 'term', id: x.id, field: 'field', value: 'languages' }), release);
  const removed = applyCorrection(emptied, { target: 'field', id: 'languages/greek', field: 'remove', value: '' });
  ok(greekTerms.length > 0 && !removed.fields.some(f => f.id === 'languages/greek') && releaseProblems(removed).length === 0, 'a field nothing uses is removed');
  ok(releaseProblems(next).length === 0 && releaseHash(next) !== releaseHash(release), 'the approved correction makes a new release');
  // the author reads their proposals back; nobody else's (S2-26)
  const mineBefore = await bus.call('pedagogy.list_my_corrections', {}, person('t'));
  ok(mineBefore.ok && mineBefore.value.data.items.length === 1 && mineBefore.value.data.items[0].status === 'proposed' && mineBefore.value.data.items[0].proposed === 'Cognitive conflict (conceptual change)', 't reads their proposal back, proposed');
  ok((await bus.call('pedagogy.list_my_corrections', {}, person('spam'))).value.data.items.every(c => c.id !== prop.value.data.id), 'nobody reads another person’s proposals');
  // the import carries the decisions: the correction's proposal approved, one of spam's rejected
  const { decisionsOf } = await import(path.join(ROOT, 'tools/pedagogy_import/import.mts'));
  const spamOne = (await bus.call('pedagogy.list_my_corrections', { status: 'proposed', limit: 1 }, person('spam'))).value.data.items[0].id;
  const decisions = decisionsOf({ corrections: [approved], rejected: [spamOne] });
  ok(JSON.stringify(decisions) === JSON.stringify([{ id: prop.value.data.id, status: 'approved' }, { id: spamOne, status: 'rejected' }]), 'the importer lists the decisions from corrections.json');
  ok(code(await bus.call('pedagogy.import_release', { release: next, decisions: [decisions[0], decisions[0]] }, operator)) === 'input.constraint', 'a proposal is decided once per import');
  now += 60_000;
  const imported = await bus.call('pedagogy.import_release', { release: next, decisions }, operator);
  ok(imported.ok && imported.value.data.status === 'released' && imported.value.data.decided === 2 && (await events('PedagogyCatalogReleased')).length === 2, 'the new release is announced, with two proposals decided');
  const mineAfter = (await bus.call('pedagogy.list_my_corrections', {}, person('t'))).value.data.items[0];
  ok(mineAfter.status === 'approved' && typeof mineAfter.decidedAt === 'string', 't reads that their proposal was approved into the release');
  ok((await bus.call('pedagogy.list_my_corrections', { status: 'rejected' }, person('spam'))).value.data.items.map(c => c.id).join() === spamOne, 'spam reads the one rejected');
  const replay = await bus.call('pedagogy.import_release', { release: next, decisions: [{ id: prop.value.data.id, status: 'rejected' }] }, operator);
  ok(replay.ok && replay.value.data.status === 'unchanged' && replay.value.data.decided === 0, 'a decision stands: the same release again decides nothing anew');
  ok((await bus.call('pedagogy.propose_correction', { target: 'axis', id: 'myth', field: 'name', proposed: 'Room again', reason: 'r' }, person('spam'))).ok, 'a rejected proposal is no longer open: room for one more');
  const latest = await bus.call('pedagogy.get_term', { term: 'cognitive-conflict' }, person('t'));
  ok(latest.ok && latest.value.data.term.name.en === 'Cognitive conflict (conceptual change)' && latest.value.data.release.version === '99.0.0', 'reading follows the newest release');
  const old = await bus.call('pedagogy.get_term', { term: 'cognitive-conflict', release: release.version }, person('t'));
  ok(old.ok && JSON.stringify(old.value.data.term) === before, 'the older release is still there, unchanged');

  console.log(`pedagogy_import: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
