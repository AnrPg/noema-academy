/* The Companion's API, Rust side vs TypeScript side (plan phase 6 §1e, §8): companion/schema/companion-api.v1.json (emitted by
   companion/src-tauri/src/schema.rs from the very types serde reads and writes; a Rust test keeps the file current) against
   companionSchema() and the constants of src/contracts/companion.ts. Same constants, same error codes and statuses, same
   bodies: the same fields, the same required ones, closed objects, the same enums and base types.
   Run: node --test --experimental-strip-types --no-warnings companion/tests/schema.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const rust = JSON.parse(readFileSync(`${here}../schema/companion-api.v1.json`, 'utf8'));
const c = await import('../../src/contracts/companion.ts');
const ts = c.companionSchema();

test('the constants', () => {
  assert.equal(rust['x-app'], c.COMPANION_APP);
  assert.equal(rust['x-api'], c.COMPANION_API);
  assert.deepEqual(rust['x-ports'], [...c.COMPANION_PORTS]);
  assert.deepEqual(rust['x-origins'], [...c.COMPANION_ORIGINS]);
  assert.equal(rust['x-scheme'], c.COMPANION_SCHEME);
  for (const [k, v] of Object.entries(rust['x-limits'])) assert.equal(v, c.COMPANION_LIM[k], `COMPANION_LIM.${k}`);
  assert.deepEqual(rust['x-file-exts'], [...c.COMPANION_FILE_EXTS], 'the starting files /v1/files writes');
  assert.equal(rust['x-hello-domain'], c.COMPANION_HELLO_DOMAIN);
  assert.equal(rust['x-token-check-domain'], c.COMPANION_TOKEN_CHECK_DOMAIN);
  assert.deepEqual(rust['x-grant-purposes'], [...c.COMPANION_GRANT_PURPOSES], 'the folder purposes the Helper translates');
});

test('the signed hello: the same text and fingerprint on both sides (identity.rs tests use the same values)', () => {
  const nonce = 'a'.repeat(32);
  assert.equal(
    c.companionHelloMessage({ app: 'noema-companion', api: 1, version: '0.2.0', os: 'linux', paired: false }, 'https://noema.anr.4kq.net', 47613, nonce),
    `noema-companion/1 hello\nhttps://noema.anr.4kq.net\n47613\n${nonce}\nnoema-companion\n1\n0.2.0\nlinux\nfalse`,
  );
  // 32 zero bytes, base64url
  assert.equal(c.companionKeyFingerprint('A'.repeat(43)), '6668 7AAD F862 BD77');
  assert.equal(c.companionKeyFingerprint('not a key'), null);
  // the same value in token.rs (the_token_check_is_the_pages)
  assert.equal(c.companionTokenCheck('A'.repeat(43)), '96f2174756e9fa0b4b3f874ed380c0e6ef02030c441f58caea2292846124caa9');
  assert.ok(c.companionFileExtOk('tex/wood.PNG') && !c.companionFileExtOk('run.command') && !c.companionFileExtOk('.blend'));
});

test('the error codes and their statuses: every code the Companion sends is in the contract, and the page maps each', () => {
  assert.deepEqual(rust['x-errors'], { ...c.COMPANION_WIRE_ERRORS });
  assert.equal(rust['x-errors-extra'], undefined, 'no code outside COMPANION_WIRE_ERRORS');
  for (const code of Object.keys(c.COMPANION_WIRE_ERRORS)) assert.ok(c.companionWireError(code).code, code);
});

test('the patterns the Rust checks follow', () => {
  for (const [name, source] of Object.entries(rust['x-patterns'])) assert.equal(c[name].source, source, name);
});

/** a Rust (schemars) property in the contract's plain form: an Option<T> is {anyOf: [T, {type: "null"}]} → T; an enum
    whose variants have doc comments is {oneOf: [{const, type}, …]} → {type, enum} */
const flat = p => {
  const alt = p?.anyOf ?? p?.oneOf;
  if (!Array.isArray(alt)) return p;
  const real = alt.map(flat).filter(x => !(x.type === 'null' || x.const === null));
  const { anyOf, oneOf, ...rest } = p;
  if (real.length > 0 && real.every(x => 'const' in x))
    return { ...rest, type: [...new Set(real.map(x => x.type))], enum: real.map(x => x.const) };
  return real.length === 1 ? { ...rest, ...real[0] } : p;
};
/** a property's base types without null (an Option in Rust is "type": [T, "null"]) */
const types = p => {
  const t = p?.type;
  return t === undefined ? null : [].concat(t).filter(x => x !== 'null').sort();
};
const enumOf = p => (Array.isArray(p?.enum) ? p.enum.filter(x => x !== null).sort() : null);

function sameObject(where, r, t) {
  assert.equal(t.type, 'object', where);
  assert.deepEqual(types(r), ['object'], `${where}: Rust`);
  assert.equal(r.additionalProperties, false, `${where}: Rust closed`);
  assert.equal(t.additionalProperties, false, `${where}: TS closed`);
  assert.deepEqual(Object.keys(r.properties ?? {}).sort(), Object.keys(t.properties ?? {}).sort(), `${where}: fields`);
  assert.deepEqual([...(r.required ?? [])].sort(), [...(t.required ?? [])].sort(), `${where}: required fields`);
  for (const [k, tp] of Object.entries(t.properties ?? {})) {
    const rp = flat(r.properties[k]);
    if ('const' in tp) {
      assert.deepEqual(types(rp), [typeof tp.const === 'number' ? 'integer' : 'string'], `${where}.${k}`);
      continue;
    }
    if (types(tp)) assert.deepEqual(types(rp), types(tp), `${where}.${k}: type`);
    if (enumOf(tp)) assert.deepEqual(enumOf(rp), enumOf(tp), `${where}.${k}: enum`);
    if (tp.type === 'object') sameObject(`${where}.${k}`, rp, tp);
    if (tp.type === 'array' && tp.items) {
      const ri = flat(rp.items);
      assert.deepEqual(types(ri), types(tp.items), `${where}.${k}[]`);
      if (enumOf(tp.items)) assert.deepEqual(enumOf(ri), enumOf(tp.items), `${where}.${k}[]: enum`);
    }
  }
}

test('every body: the same closed objects', () => {
  const rd = rust.$defs, td = ts.$defs;
  for (const name of Object.keys(td)) {
    assert.ok(rd[name], `Rust has no $defs.${name}`);
    sameObject(name, rd[name], td[name]);
  }
  // the Rust side's own extras are its query strings
  assert.deepEqual(Object.keys(rd).filter(k => !(k in td)).sort(), ['eventsQuery', 'helloQuery']);
});
