// The twelve micro-lessons of learning how to learn (plan task LX-META; library/subjects/learn-how-to-learn): chapter k is
// the k-th of MICRO_LESSONS (src/features/study/domain/learner/l3/metacog.ts), which Today's micro-lesson step opens; the
// English text keeps every Q0 rule as a pack with authoring.rules 3 would; Greek, Russian, German and French translate
// every chapter and use no concept before it is taught (depth counts English words, so it is checked on the source only).
//   node tests/learn_how_to_learn.js
'use strict';
const fs = require('fs'), path = require('path');
const P = require('./engines.cjs').content();
let n = 0; const ok = (c, m) => { if (!c) { console.error('✗ ' + m); process.exit(1); } n++; console.log('✓ ' + m); };
const DIR = path.join(__dirname, '..', 'library', 'subjects', 'learn-how-to-learn');
const read = d => fs.readdirSync(d).filter(f => /^ch\d\d\.json$/.test(f)).sort().map(f => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')));
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'study', 'domain', 'learner', 'l3', 'metacog.ts'), 'utf8');
const LESSONS = [...(/MICRO_LESSONS = \[([^\]]+)\]/.exec(src) || [, ''])[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
const chs = read(path.join(DIR, 'chapters'));
ok(LESSONS.length === 12 && chs.length === 12, '12 micro-lessons, 12 chapters');
ok(chs.every((c, i) => c.lesson === LESSONS[i] && c.id === `ch${String(i + 1).padStart(2, '0')}` && c.sections.length === 1 && c.sections[0].id === `${c.id}-s01`), 'chapter k is lesson k, one section chNN-s01 (the place Today opens)');
const Q0 = new Set(P.QUALITY.checks.filter(c => c.minRules === P.QUALITY.gradual.rules).map(c => c.id));
const SJ = { authoring: { rules: 3, by: 'claude' }, features: {} };
const q0 = (list, skip) => list.flatMap((ch, i) => P.checkQuality(ch, SJ, { before: list.slice(0, i), after: list.slice(i + 1) }).filter(x => Q0.has(x.rule) && !skip.has(x.rule)).map(x => `${ch.id} ${x.rule}: ${x.msg}`));
const en = q0(chs, new Set());
ok(en.length === 0, 'English: no Q0 issue (nothing used before it is taught, one focus, depth, a reveal, terms in bold)' + (en.length ? '\n  ' + en.join('\n  ') : ''));
const subject = JSON.parse(fs.readFileSync(path.join(DIR, 'subject.json'), 'utf8'));
for (const loc of ['el', 'ru', 'de', 'fr']) {
  const tr = read(path.join(DIR, 'translations', loc));
  ok(tr.length === 12 && tr.every((c, i) => c.id === chs[i].id && c.exercises.length === chs[i].exercises.length && c.exercises.every((e, k) => JSON.stringify(e.answer) === JSON.stringify(chs[i].exercises[k].answer))), `${loc}: every chapter, the same exercises and answers`);
  const iss = q0(tr, new Set(['theory.depth']));
  ok(iss.length === 0, `${loc}: no concept used before it is taught` + (iss.length ? '\n  ' + iss.join('\n  ') : ''));
  ok(subject.i18n?.[loc]?.title && subject.i18n[loc].description, `${loc}: the subject's name and description`);
}
console.log(`\n${n} checks passed`);
