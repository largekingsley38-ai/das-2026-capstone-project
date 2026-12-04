// My tickets page. Data comes only from api.js. No fetch here.

import { getMyBookings, getTicket } from '../api.js';
import { getSession } from '../session.js';
import { el, clear, formatPrice } from '../ui.js';

const statusLine = document.getElementById('status');
const list = document.getElementById('bookings');

// A paid booking gets a button that shows its signed ticket code.
function ticketBox(booking) {
  if (booking.status !== 'paid') return null;
  const box = el('div', { className: 'ticket-code' });
  const button = el('button', {
    type: 'button',
    text: 'Show ticket code',
    onClick: async () => {
      button.disabled = true;
      try {
        const ticket = await getTicket(booking.reference);
        clear(box);
        box.append(
          el('p', { className: 'muted', text: 'Show this code to staff at the door.' }),
          el('input', { type: 'text', readonly: true, value: ticket.code, 'aria-label': 'Ticket code', onFocus: (event) => event.target.select() }),
        );
      } catch (error) {
        button.disabled = false;
        statusLine.textContent = `Could not get the ticket code: ${error.message}`;
      }
    },
  });
  box.append(button);
  return box;
}

async function load() {
  if (!getSession()) {
    statusLine.textContent = 'Please log in to see your tickets.';
    list.append(el('a', { href: '/login.html', text: 'Log in' }));
    return;
  }
  statusLine.textContent = 'Loading your tickets...';
  try {
    const { bookings } = await getMyBookings();
    clear(list);
    statusLine.textContent = bookings.length === 0 ? 'You have no bookings yet.' : '';
    for (const booking of bookings) {
      list.append(
        el('div', { className: 'card' }, [
          el('h3', { text: `Reference ${booking.reference}` }),
          el('p', { text: `${booking.quantity} ticket(s) - ${formatPrice(booking.amountCents)}` }),
          el('p', { className: 'muted', text: `Status: ${booking.status}` }),
          ticketBox(booking),
        ]),
      );
    }
  } catch (error) {
    clear(list);
    statusLine.textContent = `Something went wrong: ${error.message}`;
  }
}

load();