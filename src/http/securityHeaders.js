// Headers added to every response.
// The CSP allows scripts only from our own files, so an inline script
// (or one injected into a page) will not run.
export const securityHeaders = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
    "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

// The API docs page loads the Scalar viewer from one CDN and Scalar adds its
// own styles, so only that page gets a wider policy. Still no inline scripts.
const docsCsp =
  "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; " +
  "object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

export function withSecurityHeaders(headers = {}) {
  return { ...securityHeaders, ...headers };
}

export function headersFor(pathname, contentType) {
  const base = withSecurityHeaders({ 'Content-Type': contentType });
  if (pathname === '/docs.html') base['Content-Security-Policy'] = docsCsp;
  return base;
}
