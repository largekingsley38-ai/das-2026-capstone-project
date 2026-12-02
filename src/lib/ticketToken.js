import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

// Ticket (QR) tokens. HMAC-SHA256 over the payload, with a secret that is
// separate from the login-token secret. The payload holds only the booking
// reference and the time it was issued. No name, email or price.

const toB64 = (value) => Buffer.from(value).toString('base64url');

function checkSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 16) {
    throw new Error('A ticket secret of at least 16 characters is required');
  }
}

function signature(data, secret) {
  return createHmac('sha256', secret).update(data).digest();
}

function invalid() {
  return new DomainError('INVALID_TICKET', 'This ticket code is not valid');
}

export function signTicket(reference, { secret, now = Date.now() } = {}) {
  checkSecret(secret);
  if (typeof reference !== 'string' || reference.length === 0) {
    throw new Error('A booking reference is required');
  }
  const body = toB64(JSON.stringify({ ref: reference, iat: Math.floor(now / 1000) }));
  return `${body}.${signature(body, secret).toString('base64url')}`;
}

export function verifyTicket(token, { secret } = {}) {
  checkSecret(secret);
  if (typeof token !== 'string') throw invalid();
  const parts = token.split('.');
  if (parts.length !== 2) throw invalid();

  const expected = signature(parts[0], secret);
  const given = Buffer.from(parts[1], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw invalid();

  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (!payload || typeof payload.ref !== 'string' || typeof payload.iat !== 'number') {
    throw invalid();
  }
  return { reference: payload.ref, issuedAt: payload.iat };
}
