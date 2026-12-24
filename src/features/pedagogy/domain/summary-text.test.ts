import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { PedagogyRelease } from '../../../contracts/pedagogy.ts';
import { compareVersions } from './catalog.ts';
import { firstLine, LINE_MAX, markedRuns, stripMarks } from './summary-text.ts';

test('a summary’s markdown: **strong** and *emphasis* as runs, or stripped', () => {
  assert.deepEqual(markedRuns('You show **how a sound is made** in *The Lexical Approach*.'), [
    { text: 'You show ' },
    { text: 'how a sound is made', mark: 'strong' },
    { text: ' in ' },
    { text: 'The Lexical Approach', mark: 'em' },
    { text: '.' },
  ]);
  assert.equal(stripMarks('**engage**, **explore** and 2 * 3 * 4'), 'engage, explore and 2 * 3 * 4');
  assert.equal(stripMarks('snake_case_word stays'), 'snake_case_word stays');
});

test('a term’s line: its first sentence, never cut at ; or inside a quotation, abbreviation or initial', () => {
  assert.equal(firstLine('One thing. Another thing.'), 'One thing.');
  assert.equal(firstLine('  No   stop at all  '), 'No stop at all');
  assert.equal(firstLine('A short phrase ("Sorry? What?") so she repeats. More.'), 'A short phrase ("Sorry? What?") so she repeats.');
  assert.equal(firstLine('Eine Wendung („Wie bitte? Was?“) hilft. Mehr.', LINE_MAX, 'de'), 'Eine Wendung („Wie bitte? Was?“) hilft.');
  assert.equal(firstLine('Une formule (« Pardon ? ») aide. Plus.', LINE_MAX, 'fr'), 'Une formule (« Pardon ? ») aide.');
  assert.equal(firstLine('Translate it; later, rewrite it. Then compare.'), 'Translate it; later, rewrite it.');
  assert.equal(firstLine('Use cues (e.g. Pictures) often, e.g. Cards. Next.'), 'Use cues (e.g. Pictures) often, e.g. Cards.');
  assert.equal(firstLine('After B. F. Skinner, drills spread. Then.'), 'After B. F. Skinner, drills spread.');
  assert.equal(firstLine('Wait until 5 p.m. then go. Next.'), 'Wait until 5 p.m. then go.');
  assert.equal(firstLine('He said “Stop.” Then he left.'), 'He said “Stop.”');
  assert.equal(firstLine('Ask **why** first. Then **how**.'), 'Ask why first.');
  // the Greek question mark ends a sentence in Greek only
  assert.equal(firstLine('Τι ξέρεις; Πες το.', LINE_MAX, 'el'), 'Τι ξέρεις;');
  assert.equal(firstLine('Do this; Then that.', LINE_MAX, 'en'), 'Do this; Then that.');
  // too long: a soft break past SOFT_MIN, else a word, with …; never inside an open quotation
  const soft = firstLine('x'.repeat(70) + '; ' + 'word '.repeat(40), 120);
  assert.equal(soft, 'x'.repeat(70) + '…');
  const long = firstLine('word '.repeat(80), 40);
  assert.ok(long.length <= 40 && long.endsWith('…'), long);
  const quoted = firstLine('word '.repeat(14) + '(«one two three four five six seven eight»)', 100);
  assert.ok(!quoted.includes('«') && quoted.endsWith('…'), quoted);
});

/** the newest release shipped in library/pedagogy/ */
function newestRelease(): PedagogyRelease {
  const dir = new URL('../../../../library/pedagogy/', import.meta.url);
  const versions = readdirSync(dir)
    .filter(f => /^\d+\.\d+\.\d+\.json$/.test(f))
    .map(f => f.slice(0, -5))
    .sort(compareVersions);
  const newest = versions[versions.length - 1];
  assert.ok(newest, 'a release is shipped');
  return JSON.parse(readFileSync(new URL(newest + '.json', dir), 'utf8')) as PedagogyRelease;
}

/** the quotations and brackets of a line are balanced */
function balanced(s: string): boolean {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '«': '»', '“': '”', '„': '“' };
  const stack: string[] = [];
  for (const ch of s) {
    if (stack[stack.length - 1] === ch) stack.pop();
    else if (pairs[ch]) stack.push(pairs[ch]);
    else if (')]»”'.includes(ch)) return false;
  }
  return !stack.length && (s.match(/"/g) ?? []).length % 2 === 0;
}

test('every term of the newest release: its line is a whole first sentence (or cut with …), without markdown', () => {
  const r = newestRelease();
  let lines = 0;
  for (const t of r.terms)
    for (const [lang, text] of Object.entries(t.summary ?? {})) {
      if (typeof text !== 'string' || !text.trim()) continue;
      lines++;
      const line = firstLine(text, LINE_MAX, lang);
      const flat = stripMarks(text).replace(/\s+/g, ' ').trim();
      const where = `${t.id} (${lang}): ${line}`;
      assert.ok(line.length <= LINE_MAX, where);
      assert.ok(!/\*\*|(^|\s)\*\S|\S\*(\s|$)/u.test(line), 'no markdown: ' + where);
      assert.ok(balanced(line), 'quotations and brackets closed: ' + where);
      if (line.endsWith('…') && !flat.startsWith(line)) {
        // cut: what is kept is the start of the text
        assert.ok(flat.startsWith(line.slice(0, -1)), 'a start of the text: ' + where);
        continue;
      }
      assert.ok(flat.startsWith(line), 'a start of the text: ' + where);
      const rest = flat.slice(line.length);
      // a whole sentence: the text ends there, or the next sentence starts with a capital, a digit or a quotation
      assert.ok(rest === '' || /^\s+["«“„(]*[\p{Lu}\p{Lt}\p{N}]/u.test(rest), 'ends a sentence: ' + where);
      assert.ok(rest === '' || /[.!?…;»”“")]$/u.test(line), 'ends with its mark: ' + where);
      assert.ok(!(rest !== '' && line.endsWith(';') && lang !== 'el'), 'never at a ; : ' + where);
    }
  assert.ok(lines >= r.terms.length, `${String(lines)} lines`);
});
