/** Per-invocation memo for the hook.
 *
 * One hook event runs several lookups that ask git the same question (HEAD,
 * the dirty tree). Answers are kept here for the duration of ONE hook
 * invocation only: `beginHookInvocation()` clears them and switches memoizing
 * on, so a process that serves many requests (changing cwd/env between them)
 * never reads an answer from an earlier request. Outside a hook invocation
 * nothing is memoized. Keys always carry the repository root. */
let active = false;
const store = new Map<string, unknown>();

/** Start a hook invocation: drop every memoized answer and enable memoizing. */
export function beginHookInvocation(): void {
  store.clear();
  active = true;
}

/** Memoize `compute` under `ns` + `root` (+ `key`) for the current invocation. */
export function memoized<T>(ns: string, root: string, key: string, compute: () => T): T {
  if (!active) return compute();
  const k = `${ns}\u0000${root}\u0000${key}`;
  if (store.has(k)) return store.get(k) as T;
  const value = compute();
  store.set(k, value);
  return value;
}

/** Memoized value for `ns`/`root`/`key`, or undefined. */
export function recall<T>(ns: string, root: string, key = ""): T | undefined {
  return active ? (store.get(`${ns}\u0000${root}\u0000${key}`) as T | undefined) : undefined;
}

/** Remember `value` for the current invocation (no-op outside one). */
export function remember<T>(ns: string, root: string, key: string, value: T): void {
  if (active) store.set(`${ns}\u0000${root}\u0000${key}`, value);
}

/** End the invocation: drop every answer and stop memoizing. */
export function endHookInvocation(): void {
  store.clear();
  active = false;
}
