export class TtlCache {
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
    this.items = new Map();
  }

  set(key, value) {
    this.items.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  get(key) {
    const item = this.items.get(key);
    return item && item.expiresAt > Date.now() ? item.value : undefined;
  }
}
