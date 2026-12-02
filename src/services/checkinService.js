import { DomainError } from '../domain/errors.js';
import { verifyTicket } from '../lib/ticketToken.js';

// Staff scan a ticket code at the door. The code is checked first, then the
// booking, then ONE atomic update (paid -> checked_in) decides who wins.

export function createCheckinService(repository, { ticketSecret }) {
  async function checkIn(code) {
    const { reference } = verifyTicket(code, { secret: ticketSecret });
    const booking = await repository.getBookingByReference(reference);
    if (!booking) throw new DomainError('NOT_FOUND', 'No booking for this ticket');

    if (booking.status === 'checked_in') {
      throw new DomainError('ALREADY_CHECKED_IN', 'This ticket was already used');
    }
    if (booking.status === 'cancelled' || booking.status === 'refunded') {
      throw new DomainError('TICKET_CANCELLED', 'This booking was cancelled');
    }
    if (booking.status !== 'paid') {
      throw new DomainError('NOT_PAID', 'This booking is not paid');
    }

    // Only one of two simultaneous scans changes the row.
    const won = await repository.changeBookingStatus(reference, 'paid', 'checked_in');
    if (!won) throw new DomainError('ALREADY_CHECKED_IN', 'This ticket was already used');

    return { reference, quantity: booking.quantity, status: 'checked_in' };
  }

  return { checkIn };
}
