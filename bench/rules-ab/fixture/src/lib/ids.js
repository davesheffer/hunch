let last = 0;

export function newId(prefix) {
  last = Math.max(last + 1, Date.now());
  return `${prefix}_${last.toString(36)}`;
}
