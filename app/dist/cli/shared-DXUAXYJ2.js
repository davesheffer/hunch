import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  ConstitutionService
} from "./shared-3HSI3TKB.js";
import {
  openTeamStore
} from "./shared-AJQMJIDV.js";
import {
  commitMoves,
  followMoves,
  movedWhole,
  stagedMoves,
  under
} from "./shared-YRMQK4WN.js";
import {
  replacedHistoryNote
} from "./shared-BHSJTXZE.js";
import {
  commitsSomething,
  flushMemoryHome,
  flushMemoryHomes,
  foldHeldCaptures,
  foldsMemory,
  heldNotice,
  holdsOnDefaultBranch,
  isPrivateRecord,
  recordHeldCaptures,
  signerHere,
  signerName
} from "./shared-3JUSFTJH.js";
import {
  dim,
  findingsWait,
  settleWaiting
} from "./shared-OWIFZUAA.js";
import {
  HunchStore,
  cameAlong,
  committedAt,
  follower,
  footing,
  planRepair,
  repairAffected,
  repairConstraint,
  repairDecision
} from "./shared-JQ7LE4GJ.js";
import {
  foreignRepoEnv,
  mainWorktreeRoot,
  parallelLastChange,
  unpushedMemory
} from "./shared-IY3PERCQ.js";
import {
  signAs
} from "./shared-OCEYVUZF.js";
import {
  ENTITY_KINDS,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  findRoot,
  hunchPaths,
  realpathNorm
} from "./shared-RMPEXU5T.js";

// src/cli/plainError.ts
import { dirname, isAbsolute, relative } from "node:path";
function shown(path) {
  for (const from of isAbsolute(path) ? [process.cwd(), findRoot()] : []) {
    const near = relative(from, path);
    if (near && !near.startsWith("..") && !isAbsolute(near)) return near;
  }
  return path;
}
function plainWords(message) {
  return message.replace(/ENOENT: no such file or directory, \w+ '([^']+)'(?: -> '[^']+')?/g, (_, path) => `there is no ${shown(path)} here`).replace(/EISDIR: illegal operation on a directory, \w+(?: '([^']+)')?/g, (_, path) => `${path ? shown(path) : "that"} is a folder, and a file is needed`).replace(/ENOTDIR: not a directory, \w+ '([^']+)'/g, (_, path) => `${shown(path)} is not a folder, or lies below a file`).replace(/\bspawn(?:Sync)? (\S+) ENOENT\b/g, "$1 can't be found on this computer");
}
function plainError(e) {
  const io = e, refused = (io?.code === "EROFS" || io?.code === "EACCES") && io.path;
  if (refused) return `not done: ${dirname(refused)} can't be written to (${io.code === "EROFS" ? "it is read-only" : "no permission"})`;
  return plainWords(e instanceof Error ? e.message : String(e));
}

// src/core/personGate.ts
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
var EXIT_PERSON_REQUIRED = 4;
function personTokenHome() {
  return userInfo().homedir;
}
var heldToken;
function takePersonToken() {
  const fromEnv = process.env.HUNCH_PERSON_TOKEN;
  if (fromEnv !== void 0) heldToken = fromEnv || void 0;
  for (const key of Object.keys(process.env)) if (/^HUNCH_PERSON_TOKEN$/i.test(key)) delete process.env[key];
  return heldToken;
}
function personTokenFile(home) {
  return join(home, ".hunch", "person-token.json");
}
function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
function checkToken(token, home) {
  const file = personTokenFile(home);
  const refuse = (why) => `HUNCH_PERSON_TOKEN is set but ${why}. Refusing; no terminal fallback is used when a token is supplied.`;
  let st;
  try {
    st = lstatSync(file);
  } catch {
    return refuse("no person token is registered on this machine (run `hunch person-token init` in your own terminal)");
  }
  if (st.isSymbolicLink()) return refuse("the person token file is a symlink");
  if (!st.isFile()) return refuse("the person token file is not a regular file");
  let stored;
  try {
    stored = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return refuse("the person token file is unreadable");
  }
  const hex = stored?.sha256;
  if (typeof hex !== "string" || !/^[0-9a-f]{64}$/i.test(hex)) return refuse("the person token file is malformed");
  const a = Buffer.from(hashToken(token), "hex");
  const b = Buffer.from(hex, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return refuse("the token does not match");
  return null;
}
function personTokenVerified(io = {}) {
  const token = io.env ? io.env.HUNCH_PERSON_TOKEN : takePersonToken();
  return !!token && checkToken(token, io.home ?? personTokenHome()) === null;
}
async function requirePerson(action, ruleId, io = {}) {
  const token = io.env ? io.env.HUNCH_PERSON_TOKEN : takePersonToken();
  if (token) {
    const err = checkToken(token, io.home ?? personTokenHome());
    return err ? { ok: false, message: err } : { ok: true, via: "token" };
  }
  const tty = (io.stdinIsTTY ?? process.stdin.isTTY) === true && (io.stdoutIsTTY ?? process.stdout.isTTY) === true;
  if (tty) {
    const prompt = `Type ${ruleId} to confirm: ${action}: `;
    let answer;
    if (io.readLine) answer = await io.readLine(prompt);
    else {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        answer = await rl.question(prompt);
      } finally {
        rl.close();
      }
    }
    if (answer.trim() === ruleId) return { ok: true, via: "tty" };
    return { ok: false, message: `Not confirmed: typed text did not match ${ruleId}; nothing was changed. (To skip typing ids: hunch person-token init.)` };
  }
  return { ok: false, message: `Only a person can ${action}. Run this in your own terminal, or from the Nuryel control plane (it sends a person token). To skip typing ids, a person can set up a token once: hunch person-token init. Agents: ask the user to run it.` };
}
function initPersonToken(home, rotate, now = /* @__PURE__ */ new Date()) {
  const dir = join(home, ".hunch");
  const file = personTokenFile(home);
  const lst = (p) => {
    try {
      return lstatSync(p);
    } catch {
      return null;
    }
  };
  const dst = lst(dir);
  if (dst?.isSymbolicLink()) return { ok: false, message: `${dir} is a symlink; refusing to write a person token through it.` };
  if (dst && !dst.isDirectory()) return { ok: false, message: `${dir} is not a directory.` };
  const fst = lst(file);
  if (fst?.isSymbolicLink()) return { ok: false, message: `${file} is a symlink; refusing to replace it.` };
  if (fst && !rotate) return { ok: false, message: `A person token already exists at ${file}. Use --rotate to replace it (the old token stops working).` };
  if (fst && !fst.isFile()) return { ok: false, message: `${file} is not a regular file.` };
  if (!dst) mkdirSync(dir, { recursive: true, mode: 448 });
  const token = randomBytes(32).toString("base64url");
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify({ v: 1, sha256: hashToken(token), created: now.toISOString() })}
`, { mode: 384, flag: "wx" });
    renameSync(tmp, file);
  } catch (e) {
    try {
      unlinkSync(tmp);
    } catch {
    }
    return { ok: false, message: `could not write ${file}: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { ok: true, token, file };
}

// src/cli/commandShared.ts
import { existsSync as existsSync2, readFileSync as readFileSync3 } from "node:fs";
import { spawnSync } from "node:child_process";
import { join as join3, dirname as dirname2, basename, resolve } from "node:path";

// src/constitution/repairPolicies.ts
function repairSelector(raw, map) {
  if (!raw.startsWith("symbol:")) return raw;
  const target = raw.slice("symbol:".length);
  const split = target.lastIndexOf(":");
  if (split <= 0) return raw;
  const file = target.slice(0, split);
  const to = map.get(file);
  return to ? `symbol:${to}:${target.slice(split + 1)}` : raw;
}
function planPolicyRepair(renames, policies, movedWhole2) {
  const map = new Map(renames.map((r) => [r.before, r.after])), follow = follower(renames, movedWhole2);
  const rewrites = [];
  if (!map.size) return rewrites;
  for (const p of policies) {
    if (p.state === "superseded" || p.state === "retired" || p.state === "rejected") continue;
    for (const path of p.scope.paths) {
      const to = follow(path);
      if (to) rewrites.push({ id: p.id, field: "scope.paths", from: path, to });
    }
    if (p.assertion.kind !== "executable-behavior") {
      const selectors = p.assertion.kind === "exists" ? [p.assertion.subject.selector] : p.assertion.kind === "must-pass-through" ? [p.assertion.subject.selector, p.assertion.via.selector, p.assertion.object.selector] : [p.assertion.subject.selector, p.assertion.object.selector];
      for (const raw of selectors) {
        const healed = repairSelector(raw, map);
        if (healed !== raw) rewrites.push({ id: p.id, field: "assertion.selector", from: raw, to: healed });
      }
    }
  }
  return rewrites;
}
function repairPolicySpec(policy, rewrites, at) {
  const mine = rewrites.filter((r) => r.id === policy.id);
  if (!mine.length) return policy;
  const subPath = (value) => mine.find((r) => r.field === "scope.paths" && r.from === value)?.to ?? value;
  const subSelector = (value) => mine.find((r) => r.field === "assertion.selector" && r.from === value)?.to ?? value;
  const assertion = policy.assertion.kind === "executable-behavior" ? policy.assertion : policy.assertion.kind === "exists" ? { ...policy.assertion, subject: { selector: subSelector(policy.assertion.subject.selector) } } : policy.assertion.kind === "must-pass-through" ? {
    ...policy.assertion,
    subject: { selector: subSelector(policy.assertion.subject.selector) },
    via: { selector: subSelector(policy.assertion.via.selector) },
    object: { selector: subSelector(policy.assertion.object.selector) }
  } : {
    ...policy.assertion,
    subject: { selector: subSelector(policy.assertion.subject.selector) },
    object: { selector: subSelector(policy.assertion.object.selector) }
  };
  return {
    ...policy,
    revision: policy.revision + 1,
    scope: { ...policy.scope, paths: policy.scope.paths.map(subPath) },
    assertion,
    updated_at: at,
    audit: [...policy.audit, {
      action: "repaired",
      actor_kind: "system",
      actor: "system:repair",
      at,
      reason: mine.map((r) => `${r.field}: ${r.from} -> ${r.to}`).join("; "),
      proof: policy.proof
    }]
  };
}

// src/integrations/claudeConfig.ts
import { homedir } from "node:os";
import { join as join2 } from "node:path";
import { existsSync, readFileSync as readFileSync2, copyFileSync } from "node:fs";
function claudeConfigPath() {
  return join2(homedir(), ".claude.json");
}
function normalizeProjectKey(key) {
  return key.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_m, d) => `${d.toLowerCase()}:`);
}
function isPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function asStringArray(v) {
  return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
}
function unionConfig(blocks) {
  const servers = {};
  const enabled = /* @__PURE__ */ new Set();
  const disabled = /* @__PURE__ */ new Set();
  for (const b of blocks) {
    if (isPlainObject(b.mcpServers)) {
      for (const [name, cfg] of Object.entries(b.mcpServers)) if (!(name in servers)) servers[name] = cfg;
    }
    for (const s of asStringArray(b.enabledMcpjsonServers)) enabled.add(s);
    for (const s of asStringArray(b.disabledMcpjsonServers)) disabled.add(s);
  }
  return { servers, enabled: [...enabled], disabled: [...disabled] };
}
function applyUnion(block, u) {
  let changed = false;
  if (!isPlainObject(block.mcpServers)) {
    block.mcpServers = {};
    if (Object.keys(u.servers).length) changed = true;
  }
  for (const [name, cfg] of Object.entries(u.servers)) {
    if (!(name in block.mcpServers)) {
      block.mcpServers[name] = cfg;
      changed = true;
    }
  }
  const mergeList = (key, extra) => {
    if (!extra.length) return;
    const cur = asStringArray(block[key]);
    const merged = [.../* @__PURE__ */ new Set([...cur, ...extra])];
    if (merged.length !== cur.length) {
      block[key] = merged;
      changed = true;
    }
  };
  mergeList("enabledMcpjsonServers", u.enabled);
  mergeList("disabledMcpjsonServers", u.disabled);
  return changed;
}
function backupStamp() {
  return (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
}
function healClaudeConfigCaseSplit(opts = {}) {
  const platform = opts.platform ?? process.platform;
  const file = opts.file ?? claudeConfigPath();
  const base = { platform, applicable: platform === "win32", file, changed: false, groups: [] };
  if (platform !== "win32") return base;
  if (!existsSync(file)) return base;
  const raw = readFileSync2(file, "utf8");
  if (!raw.trim()) return base;
  let root;
  try {
    const v = JSON.parse(raw);
    if (!isPlainObject(v)) throw new Error("not a JSON object");
    root = v;
  } catch (e) {
    throw new Error(`refusing to modify ${file}: could not parse it (${e.message}). Fix or remove it, then re-run.`);
  }
  const projects = root.projects;
  if (!isPlainObject(projects)) return base;
  const buckets = /* @__PURE__ */ new Map();
  for (const key of Object.keys(projects)) {
    const norm = normalizeProjectKey(key);
    const arr = buckets.get(norm) ?? [];
    arr.push(key);
    buckets.set(norm, arr);
  }
  const groups = [];
  let changed = false;
  for (const [norm, keys] of buckets) {
    if (keys.length < 2) continue;
    keys.sort();
    for (const key of keys) {
      const block = projects[key];
      if (!isPlainObject(block)) {
        throw new Error(`refusing to modify ${file}: project ${key} is not an object; fix it, then re-run.`);
      }
      const mcp = block.mcpServers;
      if (mcp !== void 0 && !isPlainObject(mcp)) {
        throw new Error(`refusing to modify ${file}: project ${key}.mcpServers must be an object; fix it, then re-run.`);
      }
      for (const listKey of ["enabledMcpjsonServers", "disabledMcpjsonServers"]) {
        const list = block[listKey];
        if (list !== void 0 && (!Array.isArray(list) || !list.every((value) => typeof value === "string"))) {
          throw new Error(`refusing to modify ${file}: project ${key}.${listKey} must be a string array; fix it, then re-run.`);
        }
      }
    }
    const blocks = keys.map((k) => projects[k]);
    const u = unionConfig(blocks);
    let groupChanged = false;
    for (const k of keys) {
      if (applyUnion(projects[k], u)) groupChanged = true;
    }
    if (groupChanged) {
      changed = true;
      groups.push({ realPath: norm, casings: keys, servers: Object.keys(u.servers) });
    }
  }
  if (!changed) return { ...base, groups };
  const backup = `${file}.hunch-bak-${backupStamp()}`;
  copyFileSync(file, backup);
  writeFileAtomic(file, JSON.stringify(root, null, 2) + "\n");
  return { ...base, changed: true, backup, groups };
}

// src/cli/commandShared.ts
function overlayAnchor(root) {
  return mainWorktreeRoot(root);
}
var publicOnly = false;
function setPublicOnly(on) {
  publicOnly = on;
}
async function staleBatched(store, root, only) {
  const b = parallelLastChange(root);
  await b.prefetch(store.stalenessFiles(only));
  const found = store.changedSince(b.lastChange, only);
  await b.prefetch(found.map(committedAt));
  return found.filter((s) => !cameAlong(s, b.lastChange));
}
function storeFor(opts = {}) {
  const root = findRoot();
  const { store, teamPullStatus, teamPullDetail } = openTeamStore(root, { publicOnly, ...opts });
  let said = false;
  store.onIndexBusy = () => {
    if (said) return;
    said = true;
    console.error("\u26A0 another Hunch process is using this project's index. Records and rules are read from their files; search and dependents come from the last index and may miss the newest changes.");
  };
  return { store, root, teamPullStatus, teamPullDetail };
}
function publicFlushCommitsGrounding(store, root) {
  return store.autoCommit && !holdsOnDefaultBranch(hunchPaths(root).hunch);
}
var heldNoticePrinted = false;
function noteHeld(publicHunchDir) {
  if (heldNoticePrinted) return;
  heldNoticePrinted = true;
  console.error(`  \u21B3 ${heldNotice(publicHunchDir)}`);
}
function pumpMemoryHome(store, root, home, message) {
  const flush = flushMemoryHome(store, hunchPaths(root).hunch, home, message);
  if (flush === "held") noteHeld(hunchPaths(root).hunch);
  return flush;
}
function pumpMemoryHomes(store, root, homes, message) {
  const flushes = flushMemoryHomes(store, hunchPaths(root).hunch, homes, message);
  if (flushes.public === "held") noteHeld(hunchPaths(root).hunch);
}
function parseSamples(v) {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? Math.trunc(n) : void 0;
}
function foldHeld(root, quiet) {
  try {
    if (foldsMemory(hunchPaths(root).hunch)) {
      if (!commitsSomething(hunchPaths(root).hunch)) return;
      correctStagedMoves(root);
      settleEarlierFixes(root);
    }
    const folded = foldHeldCaptures(hunchPaths(root).hunch);
    if (folded.notice) console.error(`hunch: ${folded.notice}`);
    if (folded.reason) console.error(`hunch: ${folded.reason}`);
    else if (folded.staged.length && !quiet) console.log(`hunch: staged ${folded.staged.length} held .hunch/ file(s) into this commit`);
  } catch {
  }
}
function correctStagedMoves(root) {
  const moves = stagedMoves(root);
  if (!moves.renames.length) return;
  const { store } = storeFor();
  try {
    if (!store.workingPrivately && runRepair(store, root, moves, true, { commitMode: "deferred", publicOnly: true })?.publicTouched) recordHeldCaptures(hunchPaths(root).hunch);
  } finally {
    store.close();
  }
}
function settleEarlierFixes(root) {
  if (!findingsWait(root)) return;
  const { store } = storeFor();
  try {
    if (settleWaiting(store, root)) recordHeldCaptures(hunchPaths(root).hunch);
  } finally {
    store.close();
  }
}
function readOverlaySetupLocal(file) {
  if (!existsSync2(file)) return {};
  const parsed = JSON.parse(readFileSync3(file, "utf8"));
  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("not an object");
  return parsed;
}
function brokenRecords(store) {
  return store.damagedFiles().map(({ file, why, loads }) => {
    const dir = dirname2(file), name = basename(file);
    const git = (...args) => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env: foreignRepoEnv(process.env) }).stdout ?? "";
    const good = ["HEAD", ...git("log", "-n", "50", "--format=%h", "--", name).split("\n").filter(Boolean)].find((rev) => loads(git("show", `${rev}:./${name}`)));
    return { what: `${file} can't be read, so Hunch doesn't use it (${why})`, todo: good ? `Correct it, or get the last good copy back: git -C ${JSON.stringify(dir)} checkout ${good} -- ${name}` : "Git has no good copy of it: repair the JSON by hand" };
  });
}
function unpushedLine(store) {
  const replaced = store.privateDir ? replacedHistoryNote(store.privateDir, store.mode) : "";
  if (replaced) return replaced;
  const n = store.privateDir ? unpushedMemory(store.privateDir) : 0;
  return n ? `${n} memory commit(s) on this machine only, not pushed yet. ${store.privateAutoCommit ? "Hunch keeps trying; to" : "To"} try now: hunch ${store.mode === "shared" ? "shared" : "private"} --sync` : "";
}
var heldByAll = (store, kind, id) => store.workingPrivately && !store.isPersonal(kind, id) && !!store.sharedRec(kind, id);
function decisionMemoryHome(store, id) {
  return store.getPrivateRec("decisions", id) ? "private" : "public";
}
function putDecisionInHome(store, d, home) {
  if (home === "private") store.putPrivate("decisions", d);
  else store.json.put("decisions", d);
}
function runRepair(store, root, moves, apply, options = {}) {
  const only = options.only && [...options.only].map(footing);
  const renames = moves.renames.filter((r) => !only || only.some((p) => r.before === p || r.before.startsWith(`${p}/`)));
  if (!renames.length) return null;
  const whole = movedWhole(moves, root);
  const from = (kind) => options.publicOnly ? store.recsInHome(kind, "public") : store.recs(kind);
  const plan = planRepair(renames, from("decisions"), from("constraints"), { bugs: from("bugs"), findings: from("findings"), movedWhole: whole, under: under(moves, root), mayGrow: (c) => !options.mayGrow || options.mayGrow.has(c.id) });
  let service = null;
  let policyRewrites = [];
  try {
    service = new ConstitutionService(store, root);
    policyRewrites = planPolicyRepair(renames, service.list({ publicOnly: !!options.publicOnly }), whole);
  } catch {
    service = null;
  }
  if (!plan.rewrites.length && !policyRewrites.length) return null;
  if (!apply) return { plan, policyRewrites, applied: false, publicTouched: false, privateTouched: false };
  let privateTouched = false, publicTouched = false;
  const touchedHomes = /* @__PURE__ */ new Set();
  const heal = (kind, fix) => {
    for (const r of from(kind)) {
      const healed = fix(r);
      if (healed === r) continue;
      const home = !options.publicOnly && store.getPrivateRec(kind, r.id) ? "private" : "public";
      if (options.publicOnly) store.json.put(kind, healed);
      else store.putWhereItLives(kind, healed);
      touchedHomes.add(home);
      if (home === "private") privateTouched = true;
      else publicTouched = true;
    }
  };
  heal("decisions", (d) => repairDecision(d, plan));
  heal("constraints", (c) => repairConstraint(c, plan));
  heal("bugs", (b) => repairAffected("bugs", b, plan));
  heal("findings", (f) => repairAffected("findings", f, plan));
  if (service && policyRewrites.length) {
    const at = (/* @__PURE__ */ new Date()).toISOString();
    for (const p of service.list({ publicOnly: !!options.publicOnly })) {
      const healed = repairPolicySpec(p, policyRewrites, at);
      if (healed === p) continue;
      const home = service.repository.homeOfPolicy(p.id);
      if (!home) throw new Error(`policy ${p.id} has no exact storage home during repair`);
      service.repository.putPolicy(healed);
      touchedHomes.add(home);
      if (home === "public") publicTouched = true;
      else privateTouched = true;
    }
  }
  store.reindex();
  if (store.autoCommit && options.commitMode !== "deferred") {
    const total = plan.rewrites.length + policyRewrites.length;
    const message = `hunch: repair ${total} binding(s) after rename (${moves.after?.slice(0, 7) ?? "staged"})`;
    pumpMemoryHomes(store, root, touchedHomes, message);
  }
  return { plan, policyRewrites, applied: true, publicTouched, privateTouched };
}
function catchUpMoves(store, root) {
  const homes = /* @__PURE__ */ new Set();
  const count = followMoves(store, root, (commit, only, mayGrow) => {
    const r = runRepair(store, root, commitMoves(commit, root), true, { commitMode: "deferred", only, mayGrow });
    if (r?.publicTouched) homes.add("public");
    if (r?.privateTouched) homes.add("private");
    return r?.applied ? r.plan.rewrites.length + r.policyRewrites.length : 0;
  });
  return { count, homes };
}
function rel(root, p) {
  return p.startsWith(root) ? p.slice(root.length + 1) : p;
}
var NO_OVERLAY_POLICY_LINE = "memory policy: \u26D4 requires an overlay but none is configured \u2014 captures are REFUSED (nothing is written public). Fix: hunch private <dir> | hunch shared --repo <url> | HUNCH_PRIVATE_DIR";
function unreadablePolicyLine(problem) {
  return `memory policy: \u26D4 ${problem} \u2014 captures are REFUSED (their home is unknown; nothing is written public). Fix the file, then re-run hunch doctor`;
}
function unknownPublicKindsWarning(names) {
  return `memory policy: \u26A0 unknown kind(s) in public_kinds: ${names.join(", ")} \u2014 ignored, so those names stay overlay-homed (policies are always public). Known kinds: ${ENTITY_KINDS.join(", ")}`;
}
function samePathLoose(a, b) {
  const norm = (p) => resolve(p).replace(/[\\/]+$/, "");
  if (norm(a) === norm(b)) return true;
  return norm(realpathNorm(a)) === norm(realpathNorm(b));
}
function reportClaudeConfigHeal(say = (text) => console.log(text)) {
  let res;
  try {
    res = healClaudeConfigCaseSplit();
  } catch (e) {
    say(`  \u26A0 Claude config: ${e.message}`);
    return;
  }
  if (!res.applicable) return;
  if (!res.changed) {
    say(dim(`Claude config: no drive-letter project split (${res.file})`));
    return;
  }
  for (const g of res.groups) {
    say(`\u2713 healed Claude Code project case-split: mirrored [${g.servers.join(", ")}] across ${g.casings.join("  \xB7  ")}`);
  }
  say(dim(`  \u21B3 backup: ${res.backup}`));
}
function keepLifecycle(prev) {
  if (!prev) return {};
  const keep = { status: prev.status, valid_to: prev.valid_to };
  if (prev.challenge !== void 0) keep.challenge = prev.challenge;
  if (prev.retired_from !== void 0) keep.retired_from = prev.retired_from;
  if (prev.replaces !== void 0) keep.replaces = prev.replaces;
  if (prev.source_session !== void 0) keep.source_session = prev.source_session;
  if (prev.source_run !== void 0) keep.source_run = prev.source_run;
  return keep;
}
function allPrivate(ids) {
  const store = new HunchStore(hunchPaths(findRoot()));
  const privatePolicy = (id) => !store.unified && !!store.privateDir && existsSync2(join3(store.privateDir, "policies", `${id}.json`));
  try {
    return ids.length > 0 && ids.every((id) => isPrivateRecord(store, id) || privatePolicy(id));
  } finally {
    store.close();
  }
}
function signsOwn(store, kind, isPrivate) {
  const here = signerHere(findRoot());
  return here.may || store.keepsPersonal(kind, isPrivate) || !store.unified && store.captureHome(!!isPrivate, kind) === "private" ? null : here.why;
}
async function signsNew(store, kind, isPrivate, action, id) {
  const others = signsOwn(store, kind, isPrivate);
  if (others) {
    console.error(`\xB7 ${others}: this is kept as a draft and waits for them`);
    return false;
  }
  const person = (await requirePerson(action, id)).ok;
  if (person) signAs(signerName(findRoot()));
  return person;
}
function tokenSigns(store, isPrivate) {
  if (!personTokenVerified() || signsOwn(store, "constraints", isPrivate)) return false;
  signAs(signerName(findRoot()));
  return true;
}
async function gatePerson(action, ruleId, touches = [ruleId]) {
  const here = signerHere(findRoot());
  if (!here.may && !allPrivate(touches)) {
    console.error(`error: ${here.why}; nothing was changed, and it waits for them`);
    process.exitCode = EXIT_PERSON_REQUIRED;
    return false;
  }
  const r = await requirePerson(action, ruleId);
  if (here.may && r.ok) signAs(here.email);
  if (r.ok) return true;
  console.error(`error: ${r.message}`);
  process.exitCode = EXIT_PERSON_REQUIRED;
  return false;
}
function fail(msg) {
  console.error(`error: ${plainWords(msg)}`);
  process.exitCode = 1;
}

export {
  plainError,
  EXIT_PERSON_REQUIRED,
  personTokenHome,
  takePersonToken,
  personTokenVerified,
  requirePerson,
  initPersonToken,
  overlayAnchor,
  setPublicOnly,
  staleBatched,
  storeFor,
  publicFlushCommitsGrounding,
  pumpMemoryHome,
  pumpMemoryHomes,
  parseSamples,
  foldHeld,
  readOverlaySetupLocal,
  brokenRecords,
  unpushedLine,
  heldByAll,
  decisionMemoryHome,
  putDecisionInHome,
  runRepair,
  catchUpMoves,
  rel,
  NO_OVERLAY_POLICY_LINE,
  unreadablePolicyLine,
  unknownPublicKindsWarning,
  samePathLoose,
  reportClaudeConfigHeal,
  keepLifecycle,
  signsNew,
  tokenSigns,
  gatePerson,
  fail
};
