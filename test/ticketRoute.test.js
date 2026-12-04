import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { verifyTicket } from '../src/lib/ticketToken.js';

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

  // An organizer publishes an event, Ada books it, and pays if asked to.
  async function booking(pay) {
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
    if (pay) await call('POST', `/api/bookings/${reference}/pay`, { token: ada, body: {} });
    return { reference, ada };
  }

  return { call, signup, booking, close: () => server.close() };
}

test('ticket route: the owner of a paid booking gets a code that staff can scan', async () => {
  const { call, signup, booking, close } = await start();
  try {
    const { reference, ada } = await booking(true);
    const res = await call('GET', `/api/bookings/${reference}/ticket`, { token: ada });
    assert.equal(res.status, 200);
    assert.equal(res.json.ticket.reference, reference);
    assert.equal(verifyTicket(res.json.ticket.code, { secret: TICKET_SECRET }).reference, reference);

    const staff = await signup('staff@example.com', 'staff');
    const scan = await call('POST', '/api/checkin', { token: staff, body: { code: res.json.ticket.code } });
    assert.equal(scan.status, 200);
  } finally {
    close();
  }
});

test('ticket route: another attendee gets 403', async () => {
  const { call, signup, booking, close } = await start();
  try {
    const { reference } = await booking(true);
    const bob = await signup('bob@example.com', 'attendee');
    const res = await call('GET', `/api/bookings/${reference}/ticket`, { token: bob });
    assert.equal(res.status, 403);
  } finally {
    close();
  }
});

test('ticket route: an unpaid booking has no code (409)', async () => {
  const { call, booking, close } = await start();
  try {
    const { reference, ada } = await booking(false);
    const res = await call('GET', `/api/bookings/${reference}/ticket`, { token: ada });
    assert.equal(res.status, 409);
    assert.equal(res.json.error.code, 'INVALID_STATE');
  } finally {
    close();
  }
});

test('ticket route: no token is 401', async () => {
  const { call, close } = await start();
  try {
    const res = await call('GET', '/api/bookings/ANYTHING/ticket');
    assert.equal(res.status, 401);
  } finally {
    close();
  }
});
