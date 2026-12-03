/**
 * In-memory sliding window rate limiter per socket / IP.
 * Protects Socket.IO events against spam and denial-of-service.
 */
export class RateLimiter {
  constructor(windowMs = 60000, maxRequests = 120) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.clients = new Map();
  }

  check(key, cost = 1) {
    const now = Date.now();
    let record = this.clients.get(key);

    if (!record || now - record.startTime > this.windowMs) {
      record = { startTime: now, count: 0 };
      this.clients.set(key, record);
    }

    record.count += cost;
    if (record.count > this.maxRequests) {
      return false; // Rate limit exceeded
    }
    return true;
  }

  cleanup() {
    const now = Date.now();
    for (const [key, record] of this.clients.entries()) {
      if (now - record.startTime > this.windowMs * 2) {
        this.clients.delete(key);
      }
    }
  }
}
