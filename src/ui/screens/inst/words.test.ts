import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialCap, undouble } from './words.ts';

test('S3-R2-10: a bracket that repeats the noun before it goes; the institution’s own word stays', () => {
  assert.equal(
    undouble('Fang mit der Schule selbst an; jede andere Einheit (Einheit) kommt darunter.'),
    'Fang mit der Schule selbst an; jede andere Einheit kommt darunter.',
  );
  assert.equal(undouble('κάθε άλλη μονάδα (μονάδα) μπαίνει'), 'κάθε άλλη μονάδα μπαίνει');
  assert.equal(undouble('toute autre unité (unité) va en dessous'), 'toute autre unité va en dessous');
  assert.equal(undouble('любое другое подразделение (подразделение) идёт'), 'любое другое подразделение идёт');
  assert.equal(undouble('Такого подразделения (подразделение) нет'), 'Такого подразделения нет');
  assert.equal(undouble('αυτού του τμήματος (τμήμα).'), 'αυτού του τμήματος.');
  assert.equal(undouble('jede andere Einheit (Abteilung) kommt darunter'), 'jede andere Einheit (Abteilung) kommt darunter');
  assert.equal(undouble('Diese Einheit (Klassengruppe) gibt es nicht'), 'Diese Einheit (Klassengruppe) gibt es nicht');
  assert.equal(undouble('Klasse (Klassengruppe)'), 'Klasse (Klassengruppe)');
  assert.equal(undouble('In 2 of 3 classes (Homeroom)'), 'In 2 of 3 classes (Homeroom)');
});

test('S3-R2-10: a word at the start of a sentence is capitalised in its language', () => {
  assert.equal(initialCap('classe', 'fr'), 'Classe');
  assert.equal(initialCap('τμήμα', 'el'), 'Τμήμα');
  assert.equal(initialCap('класс', 'ru'), 'Класс');
  assert.equal(initialCap(''), '');
});
