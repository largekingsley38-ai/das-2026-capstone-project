// A simple per-key limiter (the key is the caller's IP address).
// Each key may make `max` attempts in every `windowMs` window.
export function createRateLimiter({ max, windowMs, now = () => Date.now() }) {
  const hits = new Map();

  function check(key) {
    const time = now();
    // Forget windows that have ended, so the map does not grow forever.
    for (const [k, entry] of hits) {
      if (entry.resetAt <= time) hits.delete(k);
    }
    let entry = hits.get(key);
    if (!entry) {
      entry = { count: 0, resetAt: time + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      return { allowed: false, retryAfterSeconds: Math.ceil((entry.resetAt - time) / 1000) };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  return { check };
}
