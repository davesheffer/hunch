// Compares workflows, Dockerfiles and compose files by what they say: not by order of keys, comments, names of steps or
// spacing. A task of this kind is right when everything the real commit took away is gone and everything it added is there.
const lines = (text) => text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l && !l.startsWith("#"));

/** A file as a list of plain statements, such as `.jobs.test.steps[].with.node-version=22`. */
export function statements(file, text, yaml) {
  if (!/\.ya?ml$/i.test(file)) return lines(text.replace(/^\s*#.*\n/gm, "").replace(/\\\n/g, " "));
  const out = [];
  const walk = (value, path) => {
    if (Array.isArray(value)) for (const v of value) walk(v, `${path}[]`);
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { if (k !== "name") walk(v, `${path}.${k}`); }
    else for (const l of value === null || value === "" ? [String(value)] : lines(String(value))) out.push(`${path}=${l}`);
  };
  walk(yaml.parse(text), "");
  // `on: [push]`, `on: push` and `on: { push: }` say the same.
  return out.map((s) => s.replace(/^\.on(?:\[\])?=(\w+)$/, ".on.$1=null"));
}
const minus = (a, b) => { const n = new Map(); for (const x of b) n.set(x, (n.get(x) ?? 0) + 1); return a.filter((x) => { const k = n.get(x) ?? 0; if (k) n.set(x, k - 1); return !k; }); };

/** What a change added and took away, over its files: { path: [before, after] }. */
export function changeOf(files, yaml) {
  const added = [], removed = [];
  for (const [file, [before, after]] of Object.entries(files)) {
    const a = statements(file, before, yaml), b = statements(file, after, yaml);
    added.push(...minus(b, a).map((s) => `${file}: ${s}`));
    removed.push(...minus(a, b).map((s) => `${file}: ${s}`));
  }
  return { added, removed };
}
/** What of the wanted change is missing. Anything more is allowed only as an addition. */
export function missing(wanted, got) {
  return [...minus(wanted.added, got.added).map((s) => `not added: ${s}`), ...minus(wanted.removed, got.removed).map((s) => `still there: ${s}`), ...minus(got.removed, wanted.removed).map((s) => `taken away as well: ${s}`)];
}
/** Can the change be known from the request? Every word it adds is in the commit's message or in the files already. */
export function tellable({ added, removed }, message, before) {
  const known = `${message}\n${before}`;
  return added.length + removed.length > 0 && added.length + removed.length <= 8 && added.every((s) => s.slice(s.indexOf(": ") + 2).replace(/^\.[^=]*=/, "").split(" ").every((w) => known.includes(w)));
}
