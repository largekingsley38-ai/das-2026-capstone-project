import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { securityHeaders, withSecurityHeaders } from '../src/http/securityHeaders.js';

async function get(path) {
  const server = createApp({ tokenSecret: 'test-secret-at-least-16-chars' });
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    return await fetch(`http://localhost:${server.address().port}${path}`);
  } finally {
    server.close();
  }
}

test('security headers: the CSP allows no inline scripts', () => {
  const csp = securityHeaders['Content-Security-Policy'];
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.doesNotMatch(csp, /unsafe-eval/);
});

test('security headers: nosniff and a referrer policy are set', () => {
  assert.equal(securityHeaders['X-Content-Type-Options'], 'nosniff');
  assert.equal(securityHeaders['Referrer-Policy'], 'no-referrer');
});

test('security headers: withSecurityHeaders keeps the other headers', () => {
  const merged = withSecurityHeaders({ 'Content-Type': 'text/plain' });
  assert.equal(merged['Content-Type'], 'text/plain');
  assert.equal(merged['X-Content-Type-Options'], 'nosniff');
});

test('security headers: a JSON response carries them', async () => {
  const res = await get('/health');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
});

test('security headers: a normal page has the strict CSP', async () => {
  const res = await get('/index.html');
  const csp = res.headers.get('content-security-policy');
  assert.doesNotMatch(csp, /jsdelivr/);
  assert.doesNotMatch(csp, /unsafe-inline/);
});

test('security headers: the docs page allows only the one CDN, still no inline scripts', async () => {
  const res = await get('/docs.html');
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' https:\/\/cdn\.jsdelivr\.net;/);
  assert.doesNotMatch(csp.split('style-src')[0], /unsafe-inline/);
});
