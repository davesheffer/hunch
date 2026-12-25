import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hunchCliArgs } from "./cli-invocation.js";

/** One programmer of a team: their clone, their home folder, their Git name. */
export interface Member { name: string; root: string; env: NodeJS.ProcessEnv }
export interface Team { base: string; memory: string; members: Member[] }

const git = (cwd: string, env: NodeJS.ProcessEnv, ...args: string[]): string =>
  execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Several clones of one project that share one bare memory repository, set up the way people do it. */
export function makeTeam(names: string[]): Team {
  const base = mkdtempSync(join(tmpdir(), "hunch-team-"));
  const envFor = (name: string): NodeJS.ProcessEnv => {
    const home = join(base, `home-${name}`);
    mkdirSync(home, { recursive: true });
    const env: NodeJS.ProcessEnv = {
      ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"),
      GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_ALLOW_PROTOCOL: "file",
      HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_EMBEDDINGS: "off", HUNCH_DAEMON: "0", NO_COLOR: "1",
    };
    for (const k of ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "HUNCH_PERSON_TOKEN", "CI"]) delete env[k];
    return env;
  };
  const code = join(base, "code.git"), memory = join(base, "memory.git");
  const env0 = envFor(names[0]!);
  for (const bare of [code, memory]) git(base, env0, "init", "-q", "--bare", "-b", "main", bare);
  const members = names.map((name, i): Member => {
    const env = i ? envFor(name) : env0, root = join(base, name);
    git(base, env, "clone", "-q", code, root);
    git(root, env, "config", "user.name", name);
    git(root, env, "config", "user.email", `${name.toLowerCase()}@team.test`);
    git(root, env, "config", "commit.gpgsign", "false");
    if (!i) {
      git(root, env, "checkout", "-q", "-B", "main");
      mkdirSync(join(root, "src"));
      writeFileSync(join(root, "src/pay.ts"), "export const pay = (n: number) => n;\n");
      writeFileSync(join(root, "src/mail.ts"), "export const mail = (s: string) => s;\n");
      writeFileSync(join(root, "package.json"), "{\"name\":\"team-demo\"}\n");
      git(root, env, "add", "-A"); git(root, env, "commit", "-qm", "start");
      cli({ name, root, env }, ["shared", "--repo", memory]);
      git(root, env, "add", ".gitignore", ".hunch/team.json"); git(root, env, "commit", "-qm", "connect memory");
      git(root, env, "push", "-q", "origin", "HEAD:main");
    } else cli({ name, root, env }, ["shared", "--trust"]);
    return { name, root, env };
  });
  return { base, memory, members };
}

export function cli(m: Member, args: string[], opts: { input?: string; status?: number; env?: NodeJS.ProcessEnv } = {}): string {
  const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd: m.root, env: { ...m.env, ...opts.env }, encoding: "utf8", input: opts.input ?? "", timeout: 90_000 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (r.error || r.status !== (opts.status ?? 0)) throw new Error(`${m.name}: hunch ${args.join(" ")} exited ${r.status}\n${r.error?.message ?? ""}\n${out}`);
  return out;
}

/** A Claude Code hook event; returns the text the assistant is given ("" when silent). */
export function hook(m: Member, event: Record<string, unknown>, env?: NodeJS.ProcessEnv): string {
  const out = cli(m, ["hook", "--provider", "claude"], { input: JSON.stringify({ cwd: m.root, ...event }), ...(env ? { env } : {}) });
  const line = out.split("\n").find((l) => l.startsWith("{"));
  return line ? String((JSON.parse(line) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? line) : "";
}

/** Run tool calls in one MCP server; returns each reply's text. */
export async function mcp(m: Member, calls: Array<[string, Record<string, unknown>]>): Promise<string[]> {
  const child = spawn(process.execPath, hunchCliArgs("mcp"), { cwd: m.root, env: m.env, stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map<number, (v: { result?: { content?: Array<{ text?: string }> } }) => void>();
  let buffer = "", id = 0;
  child.stdout.on("data", (d) => {
    buffer += d;
    for (let i; (i = buffer.indexOf("\n")) >= 0; buffer = buffer.slice(i + 1)) {
      const msg = JSON.parse(buffer.slice(0, i)) as { id: number };
      waiting.get(msg.id)?.(msg as never);
    }
  });
  const ask = (method: string, params: unknown) => new Promise<{ result?: { content?: Array<{ text?: string }> } }>((done, fail) => {
    const n = ++id;
    const timer = setTimeout(() => fail(new Error(`${method} timed out`)), 90_000);
    waiting.set(n, (v) => { clearTimeout(timer); done(v); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`);
  });
  try {
    await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "team-test", version: "1" } });
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const replies: string[] = [];
    for (const [name, args] of calls) replies.push((await ask("tools/call", { name, arguments: args })).result?.content?.map((c) => c.text ?? "").join("\n") ?? "");
    return replies;
  } finally {
    child.kill();
    await new Promise<void>((done) => { if (child.exitCode !== null || child.signalCode) done(); else child.once("close", () => done()); });
  }
}

/** Every byte the shared memory repository has ever held, in any commit. */
export const sharedHistory = (t: Team): string => git(t.memory, t.members[0]!.env, "log", "-p", "--all", "--format=%an%n%s%n%b");

/** Whether any file under `dir` holds `text`. */
export function anyFileHolds(dir: string, text: string): boolean {
  if (!existsSync(dir)) return false;
  return readdirSync(dir, { recursive: true, withFileTypes: true }).some((f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes(text));
}
