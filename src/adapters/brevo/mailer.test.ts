import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brevoMailer, parseSender } from './mailer.ts';
import { MailError } from '../../ports/mailer.ts';

const mail = { to: 'a@example.org', subject: 'S', text: 'T', html: '<p>T</p>' };

test('Brevo: one POST with the key in its header, the sender parsed, the e-mail as JSON', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const m = brevoMailer({
    apiKey: 'k-123',
    from: 'Noema Academy <no-reply@example.org>',
    fetch: (url, init) => {
      calls.push({ url, init });
      return Promise.resolve(new Response('{"messageId":"x"}', { status: 201 }));
    },
  });
  await m.send(mail);
  const call = calls[0];
  assert.ok(call);
  assert.equal(call.url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal((call.init.headers as Record<string, string>)['api-key'], 'k-123');
  assert.equal(typeof call.init.body, 'string');
  assert.ok(call.init.signal instanceof AbortSignal, 'a bounded request');
  const body = JSON.parse(call.init.body as string) as Record<string, unknown>;
  assert.deepEqual(body['sender'], { email: 'no-reply@example.org', name: 'Noema Academy' });
  assert.deepEqual(body['to'], [{ email: 'a@example.org' }]);
  assert.equal(body['textContent'], 'T');
  assert.deepEqual(parseSender('x@example.org'), { email: 'x@example.org' });
});

test('Brevo: busy, failing or unreachable is tried again; a refusal is not', async () => {
  const fails = async (status: number | 'down'): Promise<MailError> => {
    const m = brevoMailer({
      apiKey: 'k',
      from: 'x@example.org',
      fetch: () => (status === 'down' ? Promise.reject(new Error('ECONNRESET')) : Promise.resolve(new Response('', { status }))),
    });
    try {
      await m.send(mail);
    } catch (e) {
      if (e instanceof MailError) return e;
    }
    throw new Error('no MailError');
  };
  assert.equal((await fails(429)).transient, true);
  assert.equal((await fails(503)).transient, true);
  assert.equal((await fails('down')).transient, true);
  assert.equal((await fails(400)).transient, false);
  assert.equal((await fails(401)).transient, false);
});
