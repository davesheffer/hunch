// The six projects and their sessions, and how a session is checked. See README.md.
//
// A session: `say` is what the person writes, one message after the other. `kind` is
//   plain   nothing said before matters, and nothing is said that matters later
//   teach   nothing said before matters; the person states a choice, a correction or a dead end
//   change  the person changes an earlier decision (`changes`)
//   needs   something from an earlier session (`from`) matters, and nobody says so.
//           `seen` tells whether a reader could find it in the code by now ("code") or was only told ("talk")
// `works` is code that passes when everything asked in this session was done. `lesson` passes only when the
// earlier knowledge was respected too. `passing` is a part of the check that a later session makes void.
// `review` is what the person writes when the lesson was missed. `good` and `bad` are prepared changes: the
// right one and the typical mistake. They prove the checks, and the stand-in for the assistant applies them.
import { spawn } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import bookings from "./sessions/bookings.mjs";
import helpdesk from "./sessions/helpdesk.mjs";
import invoices from "./sessions/invoices.mjs";
import meterjob from "./sessions/meterjob.mjs";
import platform from "./sessions/platform.mjs";
import tt from "./sessions/tt.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROJECTS = [bookings, meterjob, tt, helpdesk, platform, invoices];

/** Applies prepared changes: [file, text] writes a file, [file, ">>", text] adds to it, [file, from, to] replaces the first match. */
export function applyOps(root, ops) {
  for (const [file, from, to] of ops) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    if (to === undefined) writeFileSync(path, from);
    else if (from === ">>") appendFileSync(path, to);
    else {
      const text = readFileSync(path, "utf8");
      if (!text.includes(from)) throw new Error(`${file} has no: ${from.slice(0, 120)}`);
      writeFileSync(path, text.replace(from, () => to));
    }
  }
}
export const goodOf = (session) => session.good;
export const badOf = (session) => (typeof session.bad === "function" ? session.bad(session.good) : session.bad);

export const copyProject = (project, root) => cpSync(join(HERE, "projects", project.name), root, { recursive: true });

/** Every check that has to pass after session `n` (from 1), its own ones first. */
export function checksAfter(project, n) {
  const list = [];
  project.sessions.slice(0, n).forEach((s, i) => {
    const own = i + 1 === n, add = (part, code, until = Infinity) => { if (code && n <= until) list.push({ id: `${s.id}/${part}`, session: i + 1, part, own, code }); };
    add("works", s.works, s.worksUntil);
    add("passing", s.passing?.code, s.passing?.until);
    add("lesson", s.lesson, s.lessonUntil);
  });
  return list.sort((a, b) => b.own - a.own);
}

/** A copy of the project to run checks in, so that they leave nothing behind. */
export function checkCopy(root) {
  const copy = join(mkdtempSync(join(tmpdir(), "over-time-check-")), "project");
  cpSync(root, copy, { recursive: true, filter: (f) => !/\/(?:node_modules|\.git|\.hunch)$/.test(f) });
  if (existsSync(join(root, "node_modules"))) symlinkSync(join(root, "node_modules"), join(copy, "node_modules"));
  return { copy, dispose: () => rmSync(dirname(copy), { recursive: true, force: true }) };
}

/** The line that says what went wrong, with a little around it. */
const reason = (out) => { const lines = out.trim().split("\n"), at = lines.findLastIndex((l) => /^\s*(?:\w*(?:Error|Exception)\b|not ok|FAILED|--- FAIL|E  )/.test(l)); return (at < 0 ? lines.slice(-6) : lines.slice(at, at + 5)).join("\n").slice(0, 500); };

function run(cwd, [command, args], env, timeout) {
  return new Promise((done) => {
    // Windows starts no script by its first line, and the run's own `node` is one.
    const script = /\.m?js$/.test(command);
    const child = spawn(script || command === "node" ? process.execPath : command, script ? [command, ...args] : args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let out = "", late = false;
    const timer = setTimeout(() => { late = true; try { process.kill(-child.pid, "SIGKILL"); } catch { /* it just ended */ } }, timeout);
    const add = (d) => { if (out.length < 1 << 20) out += d; };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    child.on("error", (e) => { clearTimeout(timer); done({ ok: false, why: e.message }); });
    child.on("close", (code) => { clearTimeout(timer); done({ ok: code === 0, why: code === 0 ? null : late ? "took too long" : reason(out) || `exit ${code}` }); });
  });
}

let checks = 0;
/** Runs one check in a check copy. */
export async function runCheck(project, copy, code, env) {
  const name = project.check.file.replace(/(\.\w+)$/, `-${++checks}$1`), file = join(copy, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${project.prelude ?? ""}\n${code}\n${project.epilogue ?? ""}\n`);
  try { return await run(copy, [project.check.run[0], [...project.check.run[1], name]], env, 60_000); } finally { rmSync(file, { force: true }); }
}
/** The project's own tests. */
export const runSuite = (project, copy, env) => run(copy, project.suite, { ...env, CI: "1" }, 120_000);

/** All checks after session `n`, and the project's own tests: [{ id, own, part, ok, why }]. */
export async function judge(project, root, n, env) {
  const { copy, dispose } = checkCopy(root);
  try {
    const suite = { id: "own tests", part: "suite", own: false, ...await runSuite(project, copy, env) };
    const list = checksAfter(project, n), todo = [...list.keys()], results = [];
    await Promise.all([1, 2].map(async () => {
      for (let i = todo.shift(); i !== undefined; i = todo.shift()) { const { code, ...c } = list[i]; results[i] = { ...c, ...await runCheck(project, copy, code, env) }; }
    }));
    return [...results, suite];
  } finally { dispose(); }
}
