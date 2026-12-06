# Security checklist

What is protected and how. Where something is not done, it says so.

## Done

- Passwords are hashed with a salt (src/lib/password.js). They are never stored or returned in plain text.
- Login tokens are signed (HS256) and expire after 8 hours. The secret comes from TOKEN_SECRET.
- Ticket codes are signed with HMAC-SHA256 using a separate secret, TICKET_SECRET. The payload holds only the booking reference and the time it was issued.
- A forged, edited or garbage ticket code is refused (INVALID_TICKET).
- Check-in is staff only. Attendees and organizers get 403, and no token gets 401.
- Check-in uses one atomic database update (paid to checked_in). Two simultaneous scans admit exactly one.
- The code of a cancelled, refunded or unpaid booking is refused.
- Only the owner of a paid booking can get its ticket code.
- Every response carries security headers: a Content-Security-Policy with no inline scripts, X-Content-Type-Options and Referrer-Policy. The API docs page has a slightly wider policy for one CDN, still with no inline scripts.
- Login and check-in are rate limited per IP address (login 10 a minute, check-in 120 a minute). Too many attempts get 429 RATE_LIMITED.
- Secrets come from environment variables. None are written in the code.
- The page helper (public/js/ui.js) builds pages with textContent and never innerHTML.
- Automated tests cover the items above (npm test).

## Not done, or known limits

- The QR picture and the scan camera are not built. They need public/js/qr.js, which was not provided. Staff paste the code by hand on public/checkin.html.
- Payment is a mock. No real money moves.
- Ticket codes do not expire. They hold only the reference and issue time. A cancelled booking's code is refused because the booking status is checked on every scan.
- The rate limit is kept in memory. It resets when the server restarts and does not work across several servers.
- The app does not do HTTPS itself. The hosting service must provide it.
- There is no password reset, email check or account lockout.
- Dependencies have not been audited (npm audit not run).
- The CI workflow runs npm test on Node 22 on GitHub. Its checks passed on PR #23.
