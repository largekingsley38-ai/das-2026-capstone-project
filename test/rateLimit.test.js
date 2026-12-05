import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../src/http/rateLimit.js';
import { createApp } from '../src/http/app.js';

test('rate limit: attempts up to the maximum are allowed, the next is refused', () => {
  const limiter = createRateLimiter({ max: 3, windowMs: 60_000, now: () => 1000 });
  for (let i = 0; i < 3; i += 1) assert.equal(limiter.check('1.1.1.1').allowed, true);
  const refused = limiter.check('1.1.1.1');
  assert.equal(refused.allowed, false);
  assert.equal(refused.retryAfterSeconds, 60);
});

test('rate limit: each IP has its own count', () => {
  const limiter = createRateLimiter({ max: 1, windowMs: 60_000, now: () => 1000 });
  assert.equal(limiter.check('1.1.1.1').allowed, true);
  assert.equal(limiter.check('1.1.1.1').allowed, false);
  assert.equal(limiter.check('2.2.2.2').allowed, true);
});

test('rate limit: the count resets when the window ends', () => {
  let time = 1000;
  const limiter = createRateLimiter({ max: 1, windowMs: 60_000, now: () => time });
  assert.equal(limiter.check('1.1.1.1').allowed, true);
  assert.equal(limiter.check('1.1.1.1').allowed, false);
  time += 60_001;
  assert.equal(limiter.check('1.1.1.1').allowed, true);
});

async function post(options, path, body) {
  const server = createApp({ tokenSecret: 'test-secret-at-least-16-chars', ...options });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}`;
  const send = async () => {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  return { send, close: () => server.close() };
}

test('rate limit: the third login in a window is refused with 429', async () => {
  const { send, close } = await post(
    { loginLimit: { max: 2, windowMs: 60_000 } },
    '/api/auth/login',
    { email: 'nobody@example.com', password: 'wrong-password' },
  );
  try {
    assert.equal((await send()).status, 401);
    assert.equal((await send()).status, 401);
    const third = await send();
    assert.equal(third.status, 429);
    assert.equal(third.json.error.code, 'RATE_LIMITED');
  } finally {
    close();
  }
});

test('rate limit: check-in attempts are limited too', async () => {
  const { send, close } = await post(
    { checkinLimit: { max: 2, windowMs: 60_000 } },
    '/api/checkin',
    { code: 'x' },
  );
  try {
    assert.equal((await send()).status, 401);
    assert.equal((await send()).status, 401);
    assert.equal((await send()).status, 429);
  } finally {
    close();
  }
});
