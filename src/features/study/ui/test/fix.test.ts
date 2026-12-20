/* A fix (the corrected version of a "find the bug" or "spot the flaw" exercise) is shown as code, with its copy button, only
   when it reads like code: prose with "(e.g. …)" or a ";" in a sentence is text. */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksLikeCode } from '../exercise/basic.ts';

test('prose is not code, whatever its punctuation', () => {
  for (const t of [
    'Τα δισουλφίδια σταθεροποιούν μόνο ορισμένες πρωτεΐνες (π.χ. εξωκυττάριες)· ο πυρήνας κρατιέται από μη ομοιοπολικές αλληλεπιδράσεις.',
    'Only some proteins (e.g. secreted ones) have disulfides; the core is held by non-covalent forces.',
    'Line 3 is wrong: x = 2 only when the field is uniform, and the rest follows.\nLine 5 drops the units.',
  ])
    assert.equal(looksLikeCode(t), false, t);
});

test('code is code', () => {
  for (const t of [
    "df.write.mode('overwrite').saveAsTable('t')",
    'SELECT count(*) FROM t WHERE x = 1;',
    'if (n == 0) {\n  return 1;\n}',
    'total = price * qty',
    '# keep the key\nkey := hash(row)',
  ])
    assert.equal(looksLikeCode(t), true, t);
});
