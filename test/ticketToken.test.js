import test from 'node:test';
import assert from 'node:assert/strict';
import { signTicket, verifyTicket } from '../src/lib/ticketToken.js';

const secret = 'ticket-secret-for-tests-1234';
const now = 1_800_000_000_000;

test('ticket: a good code verifies and gives the reference and issue time', () => {
  const code = signTicket('BK-100', { secret, now });
  assert.deepEqual(verifyTicket(code, { secret }), { reference: 'BK-100', issuedAt: 1_800_000_000 });
});

test('ticket: the payload holds only the reference and the issue time', () => {
  const code = signTicket('BK-100', { secret, now });
  const payload = JSON.parse(Buffer.from(code.split('.')[0], 'base64url').toString('utf8'));
  assert.deepEqual(Object.keys(payload).sort(), ['iat', 'ref']);
});

test('ticket: a forged payload with the old signature is rejected', () => {
  const [, sig] = signTicket('BK-100', { secret, now }).split('.');
  const forgedBody = Buffer.from(JSON.stringify({ ref: 'BK-999', iat: 1_800_000_000 })).toString('base64url');
  assert.throws(() => verifyTicket(`${forgedBody}.${sig}`, { secret }), { code: 'INVALID_TICKET' });
});

test('ticket: a code signed with another secret is rejected', () => {
  const code = signTicket('BK-100', { secret: 'another-secret-1234567', now });
  assert.throws(() => verifyTicket(code, { secret }), { code: 'INVALID_TICKET' });
});

test('ticket: garbage, empty and missing codes are rejected', () => {
  for (const bad of ['', 'abc', 'a.b.c', undefined, null, 42]) {
    assert.throws(() => verifyTicket(bad, { secret }), { code: 'INVALID_TICKET' });
  }
});

test('ticket: a short secret is refused', () => {
  assert.throws(() => signTicket('BK-100', { secret: 'short' }), /at least 16/);
});
