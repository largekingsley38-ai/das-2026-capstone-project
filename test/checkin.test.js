import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createCheckinService } from '../src/services/checkinService.js';
import { signTicket } from '../src/lib/ticketToken.js';

const ticketSecret = 'ticket-secret-for-tests-1234';

async function setup(status = 'paid', reference = 'BK-1') {
  const repository = createMemoryRepository();
  await repository.saveBooking({
    id: 'b-' + reference,
    reference,
    userId: 'u1',
    tierId: 't1',
    quantity: 2,
    amountCents: 5000,
    status,
    createdAt: new Date().toISOString(),
    paidAt: null,
    chargeId: null,
  });
  const service = createCheckinService(repository, { ticketSecret });
  return { repository, service, code: signTicket(reference, { secret: ticketSecret }) };
}

test('checkin: a paid booking is admitted and becomes checked_in', async () => {
  const { repository, service, code } = await setup('paid');
  const result = await service.checkIn(code);
  assert.deepEqual(result, { reference: 'BK-1', quantity: 2, status: 'checked_in' });
  assert.equal((await repository.getBookingByReference('BK-1')).status, 'checked_in');
});

test('checkin: scanning the same code twice gives ALREADY_CHECKED_IN', async () => {
  const { service, code } = await setup('paid');
  await service.checkIn(code);
  await assert.rejects(service.checkIn(code), { code: 'ALREADY_CHECKED_IN' });
});

test('checkin: the code of a cancelled or refunded booking is refused', async () => {
  for (const status of ['cancelled', 'refunded']) {
    const { service, code } = await setup(status);
    await assert.rejects(service.checkIn(code), { code: 'TICKET_CANCELLED' });
  }
});

test('checkin: an unpaid booking is refused with NOT_PAID', async () => {
  const { service, code } = await setup('pending');
  await assert.rejects(service.checkIn(code), { code: 'NOT_PAID' });
});

test('checkin: a forged or garbage code is INVALID_TICKET', async () => {
  const { service } = await setup('paid');
  const forged = signTicket('BK-1', { secret: 'another-secret-1234567' });
  await assert.rejects(service.checkIn(forged), { code: 'INVALID_TICKET' });
  await assert.rejects(service.checkIn('garbage'), { code: 'INVALID_TICKET' });
});

test('checkin: a correctly signed code for an unknown booking is NOT_FOUND', async () => {
  const { service } = await setup('paid');
  const code = signTicket('BK-404', { secret: ticketSecret });
  await assert.rejects(service.checkIn(code), { code: 'NOT_FOUND' });
});

test('checkin: two simultaneous scans admit exactly one', async () => {
  const { service, code } = await setup('paid');
  const results = await Promise.allSettled([service.checkIn(code), service.checkIn(code)]);
  const admitted = results.filter((r) => r.status === 'fulfilled');
  const refused = results.filter((r) => r.status === 'rejected');
  assert.equal(admitted.length, 1);
  assert.equal(refused.length, 1);
  assert.equal(refused[0].reason.code, 'ALREADY_CHECKED_IN');
});
