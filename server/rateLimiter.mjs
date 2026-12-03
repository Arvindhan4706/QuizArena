/**
 * In-memory sliding window rate limiter per socket / IP / identity.
 * Protects Socket.IO and HTTP events against spam and denial-of-service
 * while preserving active user and violator records under key-flood attacks.
 */
export class RateLimiter {
  constructor(windowMs = 60000, maxRequests = 120, maxKeys = 20000) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.maxKeys = maxKeys;
    this.clients = new Map();
  }

  check(key, cost = 1) {
    const now = Date.now();
    let record = this.clients.get(key);

    if (!record || now - record.startTime > this.windowMs) {
      if (!record && this.clients.size >= this.maxKeys) {
        this.cleanup(now);
        // Safe failure mode: if still at capacity with active non-expired keys,
        // do not evict active legitimate or throttled records.
        if (this.clients.size >= this.maxKeys) {
          return false;
        }
      }
      record = { startTime: now, count: 0 };
      this.clients.set(key, record);
    }

    record.count += cost;
    if (record.count > this.maxRequests) {
      return false; // Rate limit exceeded
    }
    return true;
  }

  cleanup(now = Date.now()) {
    for (const [key, record] of this.clients.entries()) {
      if (now - record.startTime > this.windowMs * 2 && record.count <= this.maxRequests) {
        this.clients.delete(key);
      } else if (now - record.startTime > this.windowMs * 4) {
        this.clients.delete(key);
      }
    }
  }
}
