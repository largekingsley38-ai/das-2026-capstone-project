import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { signTicket } from '../src/lib/ticketToken.js';

const TOKEN_SECRET = 'test-secret-at-least-16-chars';
const TICKET_SECRET = 'ticket-secret-for-tests-1234';

async function start() {
  const server = createApp({ tokenSecret: TOKEN_SECRET, ticketSecret: TICKET_SECRET });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}`;

  async function call(method, path, { token, body } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  }

  async function signup(email, role) {
    const res = await call('POST', '/api/auth/signup', { body: { email, password: 'password123', role } });
    return res.json.token;
  }

  // An organizer publishes an event, an attendee books and pays. Returns the booking reference.
  async function paidBooking() {
    const org = await signup('org@example.com', 'organizer');
    const ada = await signup('ada@example.com', 'attendee');
    const created = await call('POST', '/api/events', {
      token: org,
      body: { title: 'Show', city: 'Lagos', venue: 'Hall', startsAt: '2030-12-05T18:00:00Z' },
    });
    const eventId = created.json.event.id;
    const tier = await call('POST', `/api/events/${eventId}/tiers`, {
      token: org,
      body: { name: 'Regular', priceCents: 5000, capacity: 5 },
    });
    await call('POST', `/api/events/${eventId}/publish`, { token: org });
    const booked = await call('POST', '/api/bookings', {
      token: ada,
      body: { tierId: tier.json.tier.id, quantity: 1 },
    });
    const reference = booked.json.booking.reference;
    await call('POST', `/api/bookings/${reference}/pay`, { token: ada, body: {} });
    return { reference, ada };
  }

  return { call, signup, paidBooking, close: () => server.close() };
}

const codeFor = (reference) => signTicket(reference, { secret: TICKET_SECRET });

test('checkin http: no token is 401', async () => {
  const { call, close } = await start();
  try {
    const res = await call('POST', '/api/checkin', { body: { code: 'x' } });
    assert.equal(res.status, 401);
  } finally {
    close();
  }
});

test('checkin http: an attendee is refused with 403', async () => {
  const { call, signup, paidBooking, close } = await start();
  try {
    const { reference, ada } = await paidBooking();
    const res = await call('POST', '/api/checkin', { token: ada, body: { code: codeFor(reference) } });
    assert.equal(res.status, 403);
    assert.equal(res.json.error.code, 'FORBIDDEN');
  } finally {
    close();
  }
});

test('checkin http: staff scan a real code, then the same code is 409', async () => {
  const { call, signup, paidBooking, close } = await start();
  try {
    const { reference } = await paidBooking();
    const staff = await signup('staff@example.com', 'staff');
    const first = await call('POST', '/api/checkin', { token: staff, body: { code: codeFor(reference) } });
    assert.equal(first.status, 200);
    assert.equal(first.json.checkin.status, 'checked_in');
    const second = await call('POST', '/api/checkin', { token: staff, body: { code: codeFor(reference) } });
    assert.equal(second.status, 409);
    assert.equal(second.json.error.code, 'ALREADY_CHECKED_IN');
  } finally {
    close();
  }
});

test('checkin http: a forged code is 400 INVALID_TICKET', async () => {
  const { call, signup, paidBooking, close } = await start();
  try {
    const { reference } = await paidBooking();
    const staff = await signup('staff@example.com', 'staff');
    const forged = signTicket(reference, { secret: 'another-secret-1234567' });
    const res = await call('POST', '/api/checkin', { token: staff, body: { code: forged } });
    assert.equal(res.status, 400);
    assert.equal(res.json.error.code, 'INVALID_TICKET');
  } finally {
    close();
  }
});

test('checkin http: the code of a cancelled booking is refused with 409', async () => {
  const { call, signup, paidBooking, close } = await start();
  try {
    const { reference, ada } = await paidBooking();
    await call('POST', `/api/bookings/${reference}/cancel`, { token: ada });
    const staff = await signup('staff@example.com', 'staff');
    const res = await call('POST', '/api/checkin', { token: staff, body: { code: codeFor(reference) } });
    assert.equal(res.status, 409);
    assert.equal(res.json.error.code, 'TICKET_CANCELLED');
  } finally {
    close();
  }
});

test('checkin http: two simultaneous scans admit exactly one', async () => {
  const { call, signup, paidBooking, close } = await start();
  try {
    const { reference } = await paidBooking();
    const staff = await signup('staff@example.com', 'staff');
    const scan = () => call('POST', '/api/checkin', { token: staff, body: { code: codeFor(reference) } });
    const [a, b] = await Promise.all([scan(), scan()]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  } finally {
    close();
  }
});
