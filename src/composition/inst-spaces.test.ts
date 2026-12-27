/* The spaces of model Γ (docs/adr/073): the kind of space per role and kind of institution, the words that follow the kind
   and the institution's own, the section a screen belongs to, and the whole list "Edit Ontology terms" saves. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { termsChange } from '../features/org/ui/inst-terms.ts';
import { instScreens } from './inst-screens.ts';
import { SECTIONS, sectionOf, spaceKindOf, termWord, type TermWords } from '../ui/screens/inst/spaces.ts';

const words = (m: Record<string, string>): TermWords => ({ t: k => m[k] ?? k, has: k => k in m });

describe('the spaces (docs/adr/073)', () => {
  test('the kind of space follows the roles first, then the kind of institution', () => {
    assert.equal(spaceKindOf({ roles: ['teacher'], kind: 'school' }), 'work');
    assert.equal(spaceKindOf({ roles: ['owner'], kind: 'tutor' }), 'tutor');
    assert.equal(spaceKindOf({ roles: ['staff', 'learner'], kind: 'centre' }), 'work');
    assert.equal(spaceKindOf({ roles: ['learner'], kind: 'tutor' }), 'school');
    assert.equal(spaceKindOf({ roles: ['guardian'], kind: 'school' }), 'family');
    assert.equal(spaceKindOf({ roles: [], kind: 'school' }), null);
  });

  test("a term's word: the institution's own (its language, then the base language), else its kind's, else the general one", () => {
    const w = words({ 'inst.term.classes': 'Classes', 'inst.term.classes.university': 'Courses' });
    assert.equal(termWord(w, 'classes', 'school', 'en'), 'Classes');
    assert.equal(termWord(w, 'classes', 'university', 'en'), 'Courses');
    assert.equal(termWord(w, 'classes', null, 'en'), 'Classes');
    const own = [{ term: 'classes', locale: 'el' as const, word: 'Ομίλους' }];
    assert.equal(termWord(w, 'classes', 'university', 'el-GR', own), 'Ομίλους');
    assert.equal(termWord(w, 'classes', 'university', 'en', own), 'Courses');
    assert.equal(termWord(w, 'classes', 'school', 'el', [{ term: 'classes', locale: 'el', word: '  ' }]), 'Classes');
  });

  test('every screen of the registry is in a section of each kind it opens in; Teaching is a main section of the workspace', () => {
    const reg = instScreens();
    assert.ok(SECTIONS.work.some(s => s.key === 'teaching'));
    assert.equal(sectionOf(reg, 'work', reg.get('plan.home') ?? reg.get('teach.home')).key, 'teaching');
    assert.equal(sectionOf(reg, 'work', reg.get('admin.terms')).key, 'org');
    assert.equal(sectionOf(reg, 'tutor', reg.get('admin.terms')).key, 'practice');
    assert.equal(sectionOf(reg, 'work', reg.get('grades.dashboard')).key, 'grades');
    assert.equal(sectionOf(reg, 'work', undefined).key, 'today');
  });

  test('review 1 S2-16: a teacher’s catalogue sits under Teaching, a manager’s in Organisation', () => {
    const reg = instScreens();
    const cat = reg.get('prog.catalogue');
    assert.equal(sectionOf(reg, 'work', cat, ['teacher']).key, 'teaching');
    assert.equal(sectionOf(reg, 'work', cat, ['teacher', 'staff']).key, 'org');
    assert.equal(sectionOf(reg, 'work', cat, ['owner']).key, 'org');
    assert.equal(sectionOf(reg, 'work', cat).key, 'org');
    const groups = SECTIONS.school.find(s => s.key === 'grades')?.groups?.map(g => g.key);
    assert.deepEqual(groups, ['marks', 'registration', 'degree']);
  });

  test('Edit Ontology terms keeps the other languages, leaves out empty words and the kind’s own', () => {
    const kept = [
      { term: 'classes' as const, locale: 'de' as const, word: 'Kurse' },
      { term: 'classes' as const, locale: 'en' as const, word: 'Sets' },
    ];
    const out = termsChange(kept, 'en', { classes: ' Forms ', learners: '', teachers: 'Teachers', lesson: 'Session' }, t =>
      t === 'teachers' ? 'Teachers' : null,
    );
    assert.deepEqual(out, [
      { term: 'classes', locale: 'de', word: 'Kurse' },
      { term: 'classes', locale: 'en', word: 'Forms' },
      { term: 'lesson', locale: 'en', word: 'Session' },
    ]);
  });
});
