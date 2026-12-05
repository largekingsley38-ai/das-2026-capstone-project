import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { DomainError } from '../domain/errors.js';
import { createRouter } from './router.js';
import { registerApiRoutes } from './apiRoutes.js';
import { createMemoryRepository } from '../repositories/memory.js';
import { createMockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { createEventService } from '../services/eventService.js';
import { createBookingService } from '../services/bookingService.js';
import { createWaitlistService } from '../services/waitlistService.js';
import { createAuthService } from '../services/authService.js';
import { createCheckinService } from '../services/checkinService.js';
import { randomBytes } from 'node:crypto';
import { createClock } from '../lib/clock.js';
import { config } from '../config.js';
import { openApiDocument } from './openapi.js';
import { withSecurityHeaders, headersFor } from './securityHeaders.js';
import { createRateLimiter } from './rateLimit.js';

// Kept here so older imports of readJsonBody still work.
export { readJsonBody } from './body.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// Every error leaves the server in this one shape: { error: { code, message } }
function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, withSecurityHeaders({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  }));
  res.end(text);
}

function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code, message } });
}

// One place that turns a DomainError code into an HTTP status.
const STATUS_BY_CODE = {
  VALIDATION: 400,
  BAD_JSON: 400,
  UNAUTHENTICATED: 401,
  PAYMENT_DECLINED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  SOLD_OUT: 409,
  INVALID_STATE: 409,
  INVALID_TRANSITION: 409,
  EVENT_STARTED: 409,
  BOOKING_EXPIRED: 409,
  NOT_SOLD_OUT: 409,
  ALREADY_ON_WAITLIST: 409,
  OFFER_EXPIRED: 409,
  EMAIL_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
  INVALID_TICKET: 400,
  ALREADY_CHECKED_IN: 409,
  TICKET_CANCELLED: 409,
  NOT_PAID: 409,
  RATE_LIMITED: 429,
};

async function serveStatic(res, pathname) {
  const publicRoot = fileURLToPath(config.publicDir);
  const relative = pathname === '/' ? 'index.html' : pathname;

  let decoded;
  try {
    decoded = decodeURIComponent(relative);
  } catch {
    return sendError(res, 400, 'VALIDATION', 'Bad path');
  }

  // Never let a path escape the public folder.
  const target = path.resolve(publicRoot, '.' + path.sep + decoded);
  if (target !== publicRoot.replace(/[\\/]$/, '') && !target.startsWith(publicRoot)) {
    return sendError(res, 404, 'NOT_FOUND', 'Not found');
  }

  try {
    const data = await readFile(target);
    const type = MIME_TYPES[path.extname(target)] ?? 'application/octet-stream';
    res.writeHead(200, { ...headersFor(pathname, type), 'Content-Length': data.length });
    res.end(data);
  } catch {
    sendError(res, 404, 'NOT_FOUND', 'Not found');
  }
}

// This is the one place that wires the layers together.
// Tests can pass in their own repository or payment gateway.
export function createApp({
  repository = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
  clock = createClock(),
  tokenSecret = randomBytes(32).toString('hex'),
  ticketSecret = randomBytes(32).toString('hex'),
  trustProxy = false,
  loginLimit = { max: 10, windowMs: 60_000 },
  checkinLimit = { max: 120, windowMs: 60_000 },
} = {}) {
  const router = createRouter();

  router.get('/health', () => ({ status: 200, body: { status: 'ok' } }));
  router.get('/openapi.json', () => ({ status: 200, body: openApiDocument }));

  const eventService = createEventService(repository);
  const waitlistService = createWaitlistService(repository, clock);
  const bookingService = createBookingService(repository, paymentGateway, clock, undefined, async (tierId) => {
    try {
      await waitlistService.offerFreedSeats(tierId);
    } catch (error) {
      console.error('waitlist offer failed', error);
    }
  });
  const authService = createAuthService(repository, { secret: tokenSecret });
  const checkinService = createCheckinService(repository, { ticketSecret });

  // Limits per IP address: login and check-in attempts.
  const limiters = {
    'POST /api/auth/login': createRateLimiter(loginLimit),
    'POST /api/checkin': createRateLimiter(checkinLimit),
  };
  function clientIp(req) {
    // Behind a hosting proxy the real caller is in x-forwarded-for (the proxy adds the last entry).
    if (trustProxy) {
      const forwarded = req.headers['x-forwarded-for'];
      if (typeof forwarded === 'string' && forwarded) return forwarded.split(',').pop().trim();
    }
    return req.socket.remoteAddress ?? 'unknown';
  }
  registerApiRoutes(router, { eventService, bookingService, waitlistService, authService, checkinService, tokenSecret, ticketSecret });

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;

      let found = null;
      try {
        found = router.match(req.method, pathname);
      } catch {
        return sendError(res, 400, 'VALIDATION', 'Bad path');
      }

      if (found) {
        const limiter = limiters[`${req.method} ${pathname}`];
        if (limiter) {
          const verdict = limiter.check(clientIp(req));
          if (!verdict.allowed) {
            throw new DomainError('RATE_LIMITED', `Too many attempts. Try again in ${verdict.retryAfterSeconds} seconds.`);
          }
        }
        const result = await found.handler({ req, params: found.params, url });
        return sendJson(res, result.status ?? 200, result.body);
      }

      if (pathname.startsWith('/api')) {
        return sendError(res, 404, 'NOT_FOUND', 'No such API path');
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        return await serveStatic(res, pathname);
      }
      return sendError(res, 404, 'NOT_FOUND', 'Not found');
    } catch (error) {
      if (error instanceof DomainError) {
        const status = STATUS_BY_CODE[error.code] ?? 400;
        return sendError(res, status, error.code, error.message);
      }
      // Never send a stack trace to the client.
      console.error(error);
      return sendError(res, 500, 'INTERNAL', 'Something went wrong');
    }
  });

  return server;
}