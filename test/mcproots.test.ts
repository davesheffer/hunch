import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ListRootsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { decisionId, findingId } from "../src/core/ids.js";
import { resolveActiveRoot } from "../src/mcp/roots.js";
import { buildServerWithRootControl, wireClientRoots } from "../src/mcp/server.js";
import { startHookReport } from "../src/core/taskReportHook.js";

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function repo(prefix = "hunch-roots-"): string {
  // canonicalRootPath() realpaths every root (issue #54), so the fixture must be
  // canonical too: on macOS tmpdir() is the /var -> /private/var symlink, and a raw
  // path would compare unequal to the resolved root the server legitimately returns.
  // Native: only that turns a Windows short name (RUNNER~1) into the name Git prints.
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), prefix));
  git(root, "init", "-q");
  git(root, "config", "user.email", "mcp-roots@example.invalid");
  git(root, "config", "user.name", "MCP Roots Test");
  mkdirSync(join(root, ".hunch"), { recursive: true });
  writeFileSync(join(root, ".hunch", "seed.json"), "{}\n");
  writeFileSync(join(root, "app.ts"), "export const value = 1;\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "fixture");
  return root;
}

function repoWithWorktree(): { root: string; worktree: string; cleanup: () => void } {
  const root = repo();
  const worktree = `${root}-wt`;
  git(root, "worktree", "add", "-q", "-b", "feature-roots", worktree);
  return {
    root,
    worktree,
    cleanup: () => {
      try { git(root, "worktree", "remove", "--force", worktree); } catch { /* best effort */ }
      try { cleanupDir(worktree); } catch { /* temp only */ }
      try { cleanupDir(root); } catch { /* temp only */ }
    },
  };
}

async function until(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for MCP root change");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function rootsClient(initial: string[]) {
  const client = new Client(
    { name: "mcp-roots-test", version: "0.0.0" },
    { capabilities: { roots: { listChanged: true } } },
  );
  const state = { roots: initial, gate: null as Promise<void> | null };
  client.setRequestHandler(ListRootsRequestSchema, async () => {
    const snapshot = [...state.roots];
    if (state.gate) await state.gate;
    return { roots: snapshot.map((path) => ({ uri: pathToFileURL(path).href, name: "workspace" })) };
  });
  return { client, state };
}

test("resolveActiveRoot follows one advertised worktree and falls back when none are advertised", () => {
  const fixture = repoWithWorktree();
  try {
    assert.equal(resolveActiveRoot([], fixture.root), fixture.root);
    assert.equal(resolveActiveRoot([pathToFileURL(fixture.worktree).href], fixture.root), fixture.worktree);
  } finally {
    fixture.cleanup();
  }
});

test("case-variant spellings of ONE repo resolve to one canonical root, not an ambiguous pair (issue #54)", () => {
  const root = repo("hunch-roots-case-");
  try {
    // VS Code advertises file:///c%3A/… (lowercase drive) while the spawn cwd
    // says C:\… — same repo, two spellings. Both single-root resolution and the
    // multi-candidate dedup must collapse them.
    const swapped = process.platform === "win32" && /^[A-Za-z]:/.test(root)
      ? (root[0] === root[0]!.toLowerCase() ? root[0]!.toUpperCase() : root[0]!.toLowerCase()) + root.slice(1)
      : root; // POSIX is case-sensitive: same spelling, test degenerates to dedup-of-identical
    const resolved = resolveActiveRoot([pathToFileURL(root).href, pathToFileURL(swapped).href], root);
    assert.notEqual(resolved, null, "one repo in two spellings must never read as ambiguous");
    assert.equal(resolveActiveRoot([pathToFileURL(swapped).href], root), resolved, "either spelling resolves to the same canonical root");
  } finally {
    cleanupDir(root);
  }
});

test("resolveActiveRoot refuses an ambiguous multi-repo list instead of choosing the wrong store", () => {
  const first = repo("hunch-roots-first-");
  const second = repo("hunch-roots-second-");
  try {
    assert.equal(
      resolveActiveRoot([pathToFileURL(first).href, pathToFileURL(second).href], first),
      null,
      "two valid Hunch stores have no protocol-level active marker",
    );
  } finally {
    cleanupDir(first);
    cleanupDir(second);
  }
});

test("resolveActiveRoot accepts a valid file root by resolving its containing repository", () => {
  const root = repo();
  try {
    assert.equal(resolveActiveRoot([pathToFileURL(join(root, "app.ts")).href], root), root);
  } finally {
    cleanupDir(root);
  }
});

test("root control closes the previous SQLite store and closes the active store on shutdown", async (t) => {
  const fixture = repoWithWorktree();
  const originalClose = HunchStore.prototype.close;
  let closes = 0;
  HunchStore.prototype.close = function patchedClose(): void {
    closes++;
    return originalClose.call(this);
  };
  t.after(() => {
    HunchStore.prototype.close = originalClose;
    fixture.cleanup();
  });

  const control = buildServerWithRootControl(fixture.root);
  control.setRoot(fixture.worktree);
  assert.equal(closes, 1, "the superseded store is closed after an idle root swap");

  await control.server.close();
  assert.equal(closes, 2, "server shutdown closes the currently active store");
});

test("a failed root activation leaves the previous root and store active", async (t) => {
  const fixture = repoWithWorktree();
  const invalid = repo("hunch-roots-invalid-team-");
  writeFileSync(join(invalid, ".hunch", "team.json"), "{ not-json");
  const control = buildServerWithRootControl(fixture.root);
  t.after(async () => {
    await control.server.close().catch(() => {});
    fixture.cleanup();
    cleanupDir(invalid);
  });

  assert.throws(
    () => control.setRoot(invalid),
    /team\.json is invalid or unsafe/,
  );
  assert.equal(control.getRoot(), fixture.root, "the original root remains active");
});

test("initialize and roots/list_changed re-home the live MCP server", async (t) => {
  const fixture = repoWithWorktree();
  const second = `${fixture.root}-wt2`;
  git(fixture.root, "worktree", "add", "-q", "-b", "feature-roots-2", second);
  const { client, state } = rootsClient([fixture.worktree]);
  const control = buildServerWithRootControl(fixture.root);
  wireClientRoots(control, fixture.root);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    try { git(fixture.root, "worktree", "remove", "--force", second); } catch { /* best effort */ }
    try { cleanupDir(second); } catch { /* temp only */ }
    fixture.cleanup();
  });

  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);
  await until(() => control.getRoot() === fixture.worktree);

  state.roots = [second];
  await client.sendRootsListChanged();
  await until(() => control.getRoot() === second);
  assert.equal(control.getRoot(), second);
});

test("a capture after initialization lands in the advertised worktree, not the spawn checkout", async (t) => {
  const fixture = repoWithWorktree();
  writeFileSync(
    join(fixture.worktree, ".hunch", "local.json"),
    `${JSON.stringify({ autoCommit: false })}\n`,
  );
  const { client } = rootsClient([fixture.worktree]);
  const control = buildServerWithRootControl(fixture.root);
  wireClientRoots(control, fixture.root);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    fixture.cleanup();
  });

  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);
  await until(() => control.getRoot() === fixture.worktree);

  const title = "worktree-rooted capture";
  const result = await client.callTool({
    name: "hunch_record_decision",
    arguments: {
      decision: {
        title,
        topic: "worktree-rooted-capture",
        context: "root routing regression",
        decision: "Write beside the active work",
      },
    },
  }) as { isError?: boolean };
  assert.equal(!!result.isError, false);

  const filename = `${decisionId(`manual:${title}`)}.json`;
  assert.equal(existsSync(join(fixture.worktree, ".hunch", "decisions", filename)), true);
  assert.equal(existsSync(join(fixture.root, ".hunch", "decisions", filename)), false);
});

test("a root swap waits for an in-flight tool request before closing its store", async (t) => {
  const fixture = repoWithWorktree();
  const second = `${fixture.root}-wt2`;
  git(fixture.root, "worktree", "add", "-q", "-b", "feature-roots-2", second);
  const { client, state } = rootsClient([fixture.worktree]);
  const originalSearch = HunchStore.prototype.hybridSearch;
  let releaseSearch = () => {};
  let markStarted = () => {};
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const gate = new Promise<void>((resolve) => { releaseSearch = resolve; });
  HunchStore.prototype.hybridSearch = async function delayedSearch(query, limit, options) {
    markStarted();
    await gate;
    return originalSearch.call(this, query, limit, options);
  };

  const control = buildServerWithRootControl(fixture.root);
  wireClientRoots(control, fixture.root);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    HunchStore.prototype.hybridSearch = originalSearch;
    releaseSearch();
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    try { git(fixture.root, "worktree", "remove", "--force", second); } catch { /* best effort */ }
    try { cleanupDir(second); } catch { /* temp only */ }
    fixture.cleanup();
  });

  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);
  await until(() => control.getRoot() === fixture.worktree);

  const query = client.callTool({ name: "hunch_query", arguments: { query: "anything" } });
  await started;
  state.roots = [second];
  await client.sendRootsListChanged();
  assert.equal(control.getRoot(), fixture.worktree, "the current request keeps its root epoch");

  releaseSearch();
  await query;
  await until(() => control.getRoot() === second);
});

test("a stale roots/list response cannot overwrite a newer workspace", async (t) => {
  const fixture = repoWithWorktree();
  const second = `${fixture.root}-wt2`;
  git(fixture.root, "worktree", "add", "-q", "-b", "feature-roots-2", second);
  const { client, state } = rootsClient([fixture.worktree]);
  const control = buildServerWithRootControl(fixture.root);
  wireClientRoots(control, fixture.root);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    try { git(fixture.root, "worktree", "remove", "--force", second); } catch { /* best effort */ }
    try { cleanupDir(second); } catch { /* temp only */ }
    fixture.cleanup();
  });

  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);
  await until(() => control.getRoot() === fixture.worktree);

  let release = () => {};
  state.gate = new Promise<void>((resolve) => { release = resolve; });
  state.roots = [fixture.worktree];
  await client.sendRootsListChanged();
  await new Promise((resolve) => setTimeout(resolve, 25));

  state.gate = null;
  state.roots = [second];
  await client.sendRootsListChanged();
  await until(() => control.getRoot() === second);

  release();
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(control.getRoot(), second);
});

// The Claude Code CLI never advertises roots for an agent `cd` / worktree entry
// (issue #20), so these tests exercise the server-side fallback: an explicit `cwd`
// argument on write tools, resolved per call.
test("an explicit cwd argument re-homes a capture to the worktree with no roots protocol", async (t) => {
  const fixture = repoWithWorktree();
  writeFileSync(join(fixture.worktree, ".hunch", "local.json"), `${JSON.stringify({ autoCommit: false })}\n`);
  const control = buildServerWithRootControl(fixture.root);
  const client = new Client({ name: "cwd-hint-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    fixture.cleanup();
  });
  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);
  assert.equal(control.getRoot(), fixture.root);

  const title = "Route captures by cwd hint";
  const result = await client.callTool({
    name: "hunch_record_decision",
    arguments: {
      decision: { title, topic: "cwd-hint", context: "Roots never fire for worktree entry.", decision: "Accept an explicit cwd." },
      cwd: fixture.worktree,
    },
  }) as { isError?: boolean };
  assert.equal(!!result.isError, false);
  assert.equal(control.getRoot(), fixture.root, "the hint holds for its own call only");
  const filename = `${decisionId("manual:" + title)}.json`;
  assert.equal(existsSync(join(fixture.worktree, ".hunch", "decisions", filename)), true);
  assert.equal(existsSync(join(fixture.root, ".hunch", "decisions", filename)), false);
});

test("a cwd holds for its own call: later and parallel calls without one stay at home", async (t) => {
  const fixture = repoWithWorktree();
  for (const dir of [fixture.root, fixture.worktree]) writeFileSync(join(dir, ".hunch", "local.json"), `${JSON.stringify({ autoCommit: false })}\n`);
  const control = buildServerWithRootControl(fixture.root);
  const client = new Client({ name: "cwd-one-call-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    fixture.cleanup();
  });
  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);
  const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const result = await client.callTool({ name, arguments: args }) as { content: Array<{ text?: string }> };
    return result.content.map((c) => c.text ?? "").join("\n");
  };
  const record = (title: string, cwd?: string) => call("hunch_record_decision", { decision: { title, topic: title, decision: `${title} text` }, ...(cwd ? { cwd } : {}) });
  const at = (dir: string, title: string) => existsSync(join(dir, ".hunch", "decisions", `${decisionId("manual:" + title)}.json`));

  await record("home-topic");
  await call("hunch_context", { target: "README.md", cwd: fixture.worktree });
  assert.match(await call("hunch_why", { target: "home-topic", view: "current" }), /home-topic text/);
  // Tools that only read take the hint too: a file that lies in the worktree alone.
  mkdirSync(join(fixture.worktree, ".hunch", "decisions"), { recursive: true });
  const kept = JSON.parse(readFileSync(join(fixture.root, ".hunch", "decisions", `${decisionId("manual:home-topic")}.json`), "utf8")) as Record<string, unknown>;
  writeFileSync(join(fixture.worktree, ".hunch", "decisions", "dec_0000000abc.json"), JSON.stringify({ ...kept, id: "dec_0000000abc", topic: "tree-only", title: "tree-only", decision: "tree-only text" }));
  assert.match(await call("hunch_why", { target: "tree-only", view: "current", cwd: fixture.worktree }), /tree-only text/);
  assert.doesNotMatch(await call("hunch_why", { target: "tree-only", view: "current" }), /tree-only text/);
  await record("after-hint");
  assert.deepEqual([at(fixture.root, "after-hint"), at(fixture.worktree, "after-hint")], [true, false]);

  await Promise.all([...Array(6)].flatMap((_, i) => [record(`home-${i}`), record(`tree-${i}`, fixture.worktree)]));
  for (let i = 0; i < 6; i++) {
    assert.deepEqual([at(fixture.root, `home-${i}`), at(fixture.worktree, `home-${i}`)], [true, false], `home-${i}`);
    assert.deepEqual([at(fixture.root, `tree-${i}`), at(fixture.worktree, `tree-${i}`)], [false, true], `tree-${i}`);
  }
});

test("a native prompt hook supplies the exact cwd that re-homes a stale MCP session before task writes", async (t) => {
  const fixture = repoWithWorktree();
  writeFileSync(
    join(fixture.worktree, ".hunch", "local.json"),
    `${JSON.stringify({ autoCommit: false })}\n`,
  );
  const hookText = startHookReport(fixture.worktree, "codex", {
    hook_event_name: "UserPromptSubmit",
    session_id: "thread-native-cwd",
    prompt_id: "turn-native-cwd",
    cwd: fixture.worktree,
  });
  assert.ok(hookText);
  const cwdLiteral = /cwd:\s*("(?:\\.|[^"])*")/.exec(hookText)?.[1];
  assert.ok(cwdLiteral, `the native instruction must carry a machine-copyable cwd: ${hookText}`);
  const routedCwd = JSON.parse(cwdLiteral) as string;
  assert.equal(routedCwd, realpathSync.native(fixture.worktree), "the hook routes by canonical physical worktree");

  const control = buildServerWithRootControl(fixture.root);
  const client = new Client({ name: "native-hook-cwd-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    fixture.cleanup();
  });
  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);

  const taskId = /htask_[a-f0-9]+/.exec(hookText)?.[0];
  assert.ok(taskId);
  // Follow the instruction exactly as printed. The hook already opened the task, so
  // the normal text forbids a start call and the capture below is the FIRST instructed
  // call; only the fail-open fallback (no launcher) asks for start, with its exact title.
  const titleLiteral = /title:\s*("(?:\\.|[^"])*")/.exec(hookText)?.[1];
  if (titleLiteral) {
    const task = await client.callTool({
      name: "hunch_task",
      arguments: { action: "start", task_id: taskId, title: JSON.parse(titleLiteral), cwd: routedCwd },
    }) as { isError?: boolean };
    assert.equal(!!task.isError, false);
  } else {
    assert.match(hookText, /Never call hunch_task start/, `an instruction without start arguments must forbid the start call: ${hookText}`);
  }

  const title = "Native prompt worktree routing";
  const capture = await client.callTool({
    name: "hunch_record_finding",
    arguments: {
      task_id: taskId,
      cwd: routedCwd,
      finding: { title, observation: "The native prompt routed this capture to its physical worktree.", evidence: ["native hook cwd"] },
    },
  }) as { isError?: boolean };
  assert.equal(!!capture.isError, false);
  assert.equal(control.getRoot(), fixture.root, "the routed call moves nobody else");
  const filename = `${findingId(title)}.json`;
  assert.equal(existsSync(join(fixture.worktree, ".hunch", "findings", filename)), true);
  assert.equal(existsSync(join(fixture.root, ".hunch", "findings", filename)), false);
});

test("a write tool reports where the capture actually landed", async (t) => {
  const fixture = repoWithWorktree();
  const control = buildServerWithRootControl(fixture.root);
  const client = new Client({ name: "dest-report-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    fixture.cleanup();
  });
  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);

  const result = await client.callTool({
    name: "hunch_record_decision",
    arguments: {
      decision: { title: "Report destination", topic: "dest-report", context: "Silent misroutes are undiscoverable.", decision: "Always show root and branch." },
      cwd: fixture.worktree,
    },
  }) as { isError?: boolean; content: Array<{ text?: string }> };
  assert.equal(!!result.isError, false);
  const text = result.content.map((c) => c.text ?? "").join("\n");
  assert.ok(text.includes(fixture.worktree), `response names the worktree: ${text}`);
  assert.ok(text.includes("feature-roots"), `response names the branch: ${text}`);
  assert.equal(git(fixture.root, "log", "-1", "--format=%s"), "fixture");
  assert.match(git(fixture.worktree, "log", "-1", "--format=%s"), /^hunch: capture /);
});

test("a cwd hint that would change roots is refused while another request is in flight", async (t) => {
  const fixture = repoWithWorktree();
  const originalSearch = HunchStore.prototype.hybridSearch;
  let signalStarted = () => {};
  const started = new Promise<void>((resolve) => { signalStarted = resolve; });
  let releaseSearch = () => {};
  const gate = new Promise<void>((resolve) => { releaseSearch = resolve; });
  HunchStore.prototype.hybridSearch = async function (this: HunchStore, query, limit, options) {
    signalStarted();
    await gate;
    return originalSearch.call(this, query, limit, options);
  };
  const control = buildServerWithRootControl(fixture.root);
  const client = new Client({ name: "cwd-inflight-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    HunchStore.prototype.hybridSearch = originalSearch;
    releaseSearch();
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    fixture.cleanup();
  });
  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);

  const query = client.callTool({ name: "hunch_query", arguments: { query: "anything" } });
  await started;
  const refused = await client.callTool({
    name: "hunch_record_decision",
    arguments: {
      decision: { title: "Refused mid-flight", topic: "inflight", context: "c", decision: "d" },
      cwd: fixture.worktree,
    },
  }) as { isError?: boolean; content: Array<{ text?: string }> };
  assert.equal(refused.isError, true);
  assert.match(refused.content.map((c) => c.text ?? "").join("\n"), /in flight|retry/i);
  assert.equal(control.getRoot(), fixture.root);

  releaseSearch();
  await query;
});

test("a cwd hint that fails to activate reports the error and keeps the previous root", async (t) => {
  const fixture = repoWithWorktree();
  const invalid = repo("hunch-roots-invalid-");
  writeFileSync(join(invalid, ".hunch", "team.json"), "{ not json");
  const control = buildServerWithRootControl(fixture.root);
  const client = new Client({ name: "cwd-invalid-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close().catch(() => {});
    await control.server.close().catch(() => {});
    fixture.cleanup();
    cleanupDir(invalid);
  });
  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);

  const result = await client.callTool({
    name: "hunch_record_decision",
    arguments: {
      decision: { title: "Invalid target", topic: "invalid", context: "c", decision: "d" },
      cwd: invalid,
    },
  }) as { isError?: boolean; content: Array<{ text?: string }> };
  assert.equal(result.isError, true);
  assert.match(result.content.map((c) => c.text ?? "").join("\n"), /team\.json is invalid or unsafe/);
  assert.equal(control.getRoot(), fixture.root);
});

test("a pinned root (hunch mcp --root) ignores setRoot from client roots and per-call cwd hints", async (t) => {
  const fixture = repoWithWorktree();
  const control = buildServerWithRootControl(fixture.root, { pinned: true });
  t.after(async () => {
    await control.server.close().catch(() => {});
    fixture.cleanup();
  });
  assert.equal(control.pinned, true);
  control.setRoot(fixture.worktree);
  assert.equal(control.getRoot(), fixture.root, "client roots cannot re-home a pinned server");

  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "pinned-test", version: "1.0.0" });
  await Promise.all([control.server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(async () => { await client.close().catch(() => {}); });
  const result = await client.callTool({ name: "nuryel_capabilities", arguments: {} });
  assert.ok(!result.isError);
  // A cwd hint naming the worktree would normally re-home a non-pinned server.
  await client.callTool({ name: "hunch_record_finding", arguments: { finding: { title: "pinned probe", observation: "cwd hint must be ignored" }, cwd: fixture.worktree } });
  assert.equal(control.getRoot(), fixture.root, "the cwd hint is ignored on a pinned server");
});
