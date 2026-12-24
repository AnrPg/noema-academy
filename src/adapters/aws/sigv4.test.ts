/// <reference types="node" />
/** SigV4 against the AWS test suite's vectors (get-vanilla, get-vanilla-query-order-key-case, post-x-www-form-urlencoded) and
    signatures botocore 1.35 made for the same requests (S3 with an encoded key, DynamoDB with a session token). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amzDate, sign, uriEncode } from './sigv4.ts';

const KEYS = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' };
const NOW = Date.UTC(2015, 7, 30, 12, 36, 0);
const sig = (h: Record<string, string>): string => (/Signature=([0-9a-f]{64})/.exec(h.authorization ?? '') ?? [])[1] ?? '';

test('the date and RFC 3986 encoding', () => {
  assert.equal(amzDate(NOW), '20150830T123600Z');
  assert.equal(uriEncode('a b/ü~*'), 'a%20b%2F%C3%BC~%2A');
  assert.equal(uriEncode('a b/c', true), 'a%20b/c');
});

test('the AWS test suite: get-vanilla, query order, a form post', () => {
  const base = { region: 'us-east-1', service: 'service', now: NOW };
  const v = sign({ ...base, method: 'GET', url: 'https://example.amazonaws.com/' }, KEYS);
  assert.equal(
    v.authorization,
    'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
  );
  assert.equal(
    sig(sign({ ...base, method: 'GET', url: 'https://example.amazonaws.com/?Param2=value2&Param1=value1' }, KEYS)),
    'b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500',
  );
  const f = sign(
    {
      ...base,
      method: 'POST',
      url: 'https://example.amazonaws.com/',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'Param1=value1',
    },
    KEYS,
  );
  assert.match(f.authorization ?? '', /SignedHeaders=content-type;host;x-amz-date,/);
  assert.equal(sig(f), 'ff11897932ad3f4e8b18135d722051e5ac45fc38421b1da7b9d196a0fe09473a');
  assert.equal(v.host, undefined, 'fetch sets the host');
});

test('as botocore signs them: S3 (payload hash, an encoded key) and DynamoDB with a session token', () => {
  const s3 = sign(
    {
      method: 'GET',
      url: 'https://my-bucket.s3.eu-central-1.amazonaws.com/a%20b/c.txt?list-type=2&prefix=x%2Fy',
      region: 'eu-central-1',
      service: 's3',
      now: NOW,
    },
    KEYS,
  );
  assert.equal(s3['x-amz-content-sha256'], 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sig(s3), 'ce1c1d2357056e5ab2163d2ac1336cfc1337898ff220d7b52f0180fd7d3e5b94');
  const ddb = sign(
    {
      method: 'POST',
      url: 'https://dynamodb.eu-central-1.amazonaws.com/',
      headers: { 'Content-Type': 'application/x-amz-json-1.0', 'X-Amz-Target': 'DynamoDB_20120810.ListTables' },
      body: '{}',
      region: 'eu-central-1',
      service: 'dynamodb',
      now: NOW,
    },
    { ...KEYS, sessionToken: 'SESSIONTOKEN' },
  );
  assert.equal(ddb['x-amz-security-token'], 'SESSIONTOKEN');
  assert.match(ddb.authorization ?? '', /SignedHeaders=content-type;host;x-amz-date;x-amz-security-token;x-amz-target,/);
  assert.equal(sig(ddb), '34cba9c4bae685fd460f1760c9f42e515ecee90a903befec0537877dbce96194');
});
