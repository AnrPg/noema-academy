/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalEntry, GENESIS, type AuditEntry } from './audit.ts';

const base: Omit<AuditEntry, 'hash'> = {
  tenantId: 'tn_1',
  seq: 1,
  at: 1,
  actorId: 'p',
  actorKind: 'person',
  action: 'org.update_tenant',
  target: null,
  outcome: 'ok',
  reasons: [],
  correlationId: null,
  prevHash: GENESIS,
};

test('canonicalEntry keeps array boundaries and nullness apart', () => {
  const texts = [
    canonicalEntry({ ...base, reasons: ['name', 'country'] }),
    canonicalEntry({ ...base, reasons: ['name,country'] }),
    canonicalEntry({ ...base, reasons: ['name', '', 'country'] }),
    canonicalEntry(base),
    canonicalEntry({ ...base, target: '' }),
    canonicalEntry({ ...base, correlationId: '' }),
    canonicalEntry({ ...base, target: 'a', correlationId: null }),
    canonicalEntry({ ...base, target: null, correlationId: 'a' }),
    canonicalEntry({ ...base, reasons: [''] }),
  ];
  assert.equal(new Set(texts).size, texts.length);
});

test('canonicalEntry counts UTF-8 bytes, as PostgreSQL octet_length does', () => {
  assert.ok(canonicalEntry({ ...base, target: 'σ' }).includes('2:σ'));
  assert.ok(canonicalEntry({ ...base, target: '𝔸' }).includes('4:𝔸'));
});
