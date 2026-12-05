import { createApp } from './http/app.js';
import { randomBytes } from 'node:crypto';
import { config } from './config.js';
import { openDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createMaintenance } from './jobs/maintenance.js';
import { createWaitlistService } from './services/waitlistService.js';

// The server now keeps its data in a file, so it survives a restart.
const db = openDatabase(config.dbFile);
const repository = createSqliteRepository(db);
// The token secret comes from the environment. It is never written in the code.
let tokenSecret = process.env.TOKEN_SECRET;
if (!tokenSecret) {
  tokenSecret = randomBytes(32).toString('hex');
  console.log('TOKEN_SECRET is not set. Using a temporary one: everyone must log in again after a restart.');
}
// The ticket secret is separate from the login secret and also comes from the environment.
let ticketSecret = process.env.TICKET_SECRET;
if (!ticketSecret) {
  ticketSecret = randomBytes(32).toString('hex');
  console.log('TICKET_SECRET is not set. Using a temporary one: old ticket codes stop working after a restart.');
}
const server = createApp({ repository, tokenSecret, ticketSecret, trustProxy: process.env.TRUST_PROXY === 'true' });

// Every 30 seconds: cancel unpaid bookings that ran out of time.
const waitlist = createWaitlistService(repository);
const maintenance = createMaintenance({ repository, waitlist });
setInterval(() => {
  maintenance.run().catch((error) => console.error('maintenance failed', error));
}, 30_000).unref();

server.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
  console.log(`Database file: ${config.dbFile}`);
});