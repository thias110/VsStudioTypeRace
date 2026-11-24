// Test doubles for window.localStorage (Vitest runs in Node, without a browser).

/** In-memory stand-in for window.localStorage. */
export class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

/** Storage that refuses writes larger than `limit` characters, like a full localStorage. */
export class QuotaStorage extends MemoryStorage {
  private limit: number;
  constructor(limit: number) {
    super();
    this.limit = limit;
  }
  setItem(key: string, value: string) {
    if (value.length > this.limit) throw new DOMException('quota', 'QuotaExceededError');
    super.setItem(key, value);
  }
}
