/**
 * Where everything is kept. In production all calls go to Redis; `memoryStore` behaves the same for tests
 * and local runs. Values are copied in and out, so changing a value you read changes nothing until you put it.
 */
export interface Store {
  get<T>(table: string, id: string): Promise<T | undefined>;
  put<T extends { id: string }>(table: string, value: T): Promise<void>;
  delete(table: string, id: string): Promise<boolean>;
  list<T>(table: string): Promise<T[]>;
  /** Adds one to a counter and returns the new value. */
  increment(key: string): Promise<number>;
}

export function memoryStore(): Store {
  const tables = new Map<string, Map<string, string>>();
  const counters = new Map<string, number>();
  const table = (name: string) => {
    let rows = tables.get(name);
    if (!rows) tables.set(name, (rows = new Map()));
    return rows;
  };
  return {
    async get<T>(name: string, id: string) {
      const text = table(name).get(id);
      return text === undefined ? undefined : (JSON.parse(text) as T);
    },
    async put(name, value) {
      table(name).set(value.id, JSON.stringify(value));
    },
    async delete(name, id) {
      return table(name).delete(id);
    },
    async list<T>(name: string) {
      return [...table(name).values()].map((text) => JSON.parse(text) as T);
    },
    async increment(key) {
      const n = (counters.get(key) ?? 0) + 1;
      counters.set(key, n);
      return n;
    },
  };
}
