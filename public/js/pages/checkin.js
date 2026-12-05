// Door check-in page for staff. Data comes only from api.js. No fetch here.

import { checkIn } from '../api.js';
import { getSession } from '../session.js';

const input = document.getElementById('code');
const button = document.getElementById('scan');
const result = document.getElementById('result');

const MESSAGES = {
  ALREADY_CHECKED_IN: 'Already used. Do not admit.',
  TICKET_CANCELLED: 'This booking was cancelled. Do not admit.',
  NOT_PAID: 'This booking is not paid. Do not admit.',
  INVALID_TICKET: 'Not a valid ticket code.',
  NOT_FOUND: 'No booking found for this code.',
  FORBIDDEN: 'Only staff accounts can check people in.',
  UNAUTHENTICATED: 'Please log in as a staff account first.',
};

async function scan() {
  const code = input.value.trim();
  if (!code) {
    result.textContent = 'Enter a ticket code first.';
    return;
  }
  button.disabled = true;
  result.textContent = 'Checking...';
  try {
    const checkin = await checkIn(code);
    result.textContent = `Admitted: ${checkin.quantity} ticket(s), reference ${checkin.reference}.`;
    input.value = '';
  } catch (error) {
    result.textContent = MESSAGES[error.code] ?? `Something went wrong: ${error.message}`;
  } finally {
    button.disabled = false;
    input.focus();
  }
}

if (!getSession()) {
  result.textContent = 'Please log in as a staff account first.';
}
button.addEventListener('click', scan);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') scan();
});
