/* The LTI Advantage services' small wire rules (plan U1-LTI, docs/adr/098): a line item's scores URL (AGS 2.0 §3.4,
   its query kept) and the next page of an NRPS membership (RFC 8288 Link, rel="next"). The services themselves run
   against a fake platform in tests/lti_conformance.js. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { nextLink, scoresUrl } from './advantage.ts';

describe('the AGS and NRPS addresses', () => {
  test('a line item’s scores', () => {
    assert.equal(scoresUrl('https://lms.test/li/7'), 'https://lms.test/li/7/scores');
    assert.equal(scoresUrl('https://lms.test/li/7/?type_id=1'), 'https://lms.test/li/7/scores?type_id=1');
  });
  test('the next page', () => {
    assert.equal(nextLink(null), null);
    assert.equal(nextLink('<https://lms.test/m?p=2>; rel="next"'), 'https://lms.test/m?p=2');
    assert.equal(nextLink('<https://lms.test/m?p=1>; rel="prev", <https://lms.test/m?p=3>; rel="next"'), 'https://lms.test/m?p=3');
    assert.equal(nextLink('<https://lms.test/m?p=9>; rel="last"'), null);
  });
});
