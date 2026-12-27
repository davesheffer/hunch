// Puts a built plugin (tooling/build-plugin.mjs) on a branch of its own, where Claude and its plugin directory read it.
// `node tooling/plugin-branch.mjs <built folder> <git address> [branch]`. One commit per version. The same version again
// changes nothing, and an older one never takes the place of a newer one.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [built, address, branch = "plugin"] = process.argv.slice(2);
if (!built || !address) { console.error("plugin-branch: name the built folder and the git address"); process.exit(1); }
const dir = mkdtempSync(join(tmpdir(), "hunch-plugin-branch-"));
const run = (...a) => spawnSync("git", ["-c", "core.autocrlf=false", "-C", dir, ...a], { encoding: "utf8" });
const git = (...a) => { const r = run(...a); if (r.status !== 0) throw new Error(`git ${a[0]}: ${r.stderr.trim()}`); return r.stdout.trim(); };
const manifest = (from) => JSON.parse(readFileSync(join(from, ".claude-plugin", "plugin.json"), "utf8"));
const older = (a, b) => { const [x, y] = [a, b].map((v) => v.split(".").map(Number)), at = x.findIndex((n, i) => n !== y[i]); return at >= 0 && x[at] < y[at]; };

function publish() {
  const { name, version, description, author } = manifest(built);
  if (!/^\d+\.\d+\.\d+$/.test(version)) return `${version} is not a finished release; nothing was published`;
  git("init", "-q", "-b", branch);
  // Told apart from a failure to read it, which must not start the branch anew.
  if (git("ls-remote", "--heads", address, `refs/heads/${branch}`)) {
    git("fetch", "-q", "--depth=1", address, `refs/heads/${branch}`);
    git("reset", "-q", "--hard", "FETCH_HEAD");
    const there = manifest(dir).version;
    if (older(version, there)) return `${branch} already has ${there}, which is newer than ${version}; nothing was published`;
    for (const f of readdirSync(dir)) if (f !== ".git") rmSync(join(dir, f), { recursive: true });
  }
  cpSync(resolve(built), dir, { recursive: true });
  // Its own name: "hunch" is the marketplace on the main branch, and one person can have both.
  writeFileSync(join(dir, ".claude-plugin", "marketplace.json"), `${JSON.stringify({ name: "hunch-account", description: "Hunch for your Claude account: one install for all your projects", owner: author, plugins: [{ name, source: "./", description }] }, null, 2)}\n`);
  git("add", "--all", "--force", ".");
  if (run("diff", "--cached", "--quiet").status === 0) return `${branch} already has ${version}`;
  git("-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com", "commit", "-q", "-m", `Hunch ${version}`);
  // Without force: somebody else's push in between stops this one.
  git("push", "-q", address, `HEAD:refs/heads/${branch}`);
  return `${branch} has ${version} now`;
}
try { console.log(publish()); } catch (e) { console.error(`plugin-branch: ${e.message}`); process.exitCode = 1; } finally { rmSync(dir, { recursive: true, force: true }); }
