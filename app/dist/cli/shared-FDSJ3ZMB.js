import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  hookSwitch
} from "./shared-MP4WVL64.js";
import {
  HUNCH_VERSION
} from "./shared-KAUWAZWF.js";
import {
  findRoot
} from "./shared-RMPEXU5T.js";

// src/cli/hookDaemon.ts
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { appendFileSync, chmodSync, linkSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir, tmpdir, userInfo } from "node:os";
import { isAbsolute, join, posix, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
var PROTOCOL = 3;
var CONNECT_BUDGET_MS = 50;
var HANDSHAKE_BUDGET_MS = 200;
var QUEUE_BUDGET_MS = 1e3;
var GO_BUDGET_MS = 2e3;
var FLUSH_BUDGET_MS = 2e3;
var RUN_DEADLINE_MS = 11 * 6e4;
var IDLE_EXIT_MS = 2 * 6e4;
var TURN_OVER_EXIT_MS = 3e4;
var DAEMON_V8_FLAGS = ["--max-semi-space-size=1"];
var BUILD_POLL_MS = 5e3;
var SPAWN_BACKOFF_MS = 15e3;
var MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
var HELLO_BUDGET_MS = 500;
var HELLO_MAX_BYTES = 1024;
var BUSY_VERIFY_MS = 5e3;
var hookDaemonEnabled = (env = process.env, root) => hookSwitch("daemon", root, env).value === true;
var ENV_PREFIXES = ["HUNCH_", "CLAUDE_", "GIT_", "LC_", "XDG_", "SSH_", "CODEX_", "VSCODE_", "DEVIN_"];
var ENV_NAMES = /* @__PURE__ */ new Set([
  "TEMP",
  "TMP",
  "TMPDIR",
  "PATH",
  "PATHEXT",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "BUN_INSTALL",
  "LANG",
  "LANGUAGE",
  "CI",
  "NO_UPDATE_NOTIFIER",
  "NODE_OPTIONS",
  "NODE_TEST_CONTEXT",
  "TERM",
  "NO_COLOR",
  "FORCE_COLOR",
  "COLUMNS",
  "TERM_PROGRAM",
  "COLORTERM",
  "CLAUDECODE",
  "COMSPEC"
]);
var envKey = (name) => process.platform === "win32" ? name.toUpperCase() : name;
var allowListed = (name) => {
  const key = envKey(name);
  return ENV_NAMES.has(key) || ENV_PREFIXES.some((prefix) => key.startsWith(prefix));
};
var NotRun = class extends Error {
};
var bundleEntry = () => fileURLToPath(new URL("./hook.bundle.js", import.meta.url));
function buildId() {
  try {
    const st = statSync(bundleEntry());
    return `${HUNCH_VERSION}:${st.size}:${st.mtimeMs}`;
  } catch {
    return null;
  }
}
function canonicalRoot(root) {
  let real = root;
  try {
    real = realpathSync.native(root);
  } catch {
  }
  return process.platform === "win32" ? real.toLowerCase() : real;
}
function pipeSecret(dir, create) {
  const file = join(dir, "pipe.secret");
  const read = () => {
    try {
      const text = readFileSync(file, "utf8").trim();
      return /^[0-9a-f]{64}$/.test(text) ? text : null;
    } catch {
      return null;
    }
  };
  const existing = read();
  if (existing || !create) return existing;
  const temp = `${file}.${process.pid}`;
  try {
    writeFileSync(temp, randomBytes(32).toString("hex"), { mode: 384 });
    try {
      linkSync(temp, file);
    } catch {
    }
  } catch {
  } finally {
    try {
      rmSync(temp, { force: true });
    } catch {
    }
  }
  return read();
}
function endpointFor(root, build, createSecret = false) {
  let user = "";
  try {
    user = userInfo().username;
  } catch {
  }
  const uid = process.getuid?.() ?? user;
  const h = createHash("sha256").update(`${user}\0${uid}\0${canonicalRoot(root)}\0${build}`).digest("hex").slice(0, 32);
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA;
    const dir2 = join(local && isAbsolute(local) ? local : join(homedir(), "AppData", "Local"), "hunch", "hook-daemon");
    if (createSecret) {
      try {
        ensurePrivateDir(dir2);
      } catch {
      }
    }
    const secret = pipeSecret(dir2, createSecret);
    return { path: secret ? pipePath(secret, h) : "", dir: dir2, ...files(dir2, h) };
  }
  const tmp = tmpdir();
  const dir = posixEndpointDir(isAbsolute(tmp) ? tmp : "/tmp", uid, h);
  return { path: join(dir, `${h}.sock`), dir, ...files(dir, h) };
}
var files = (dir, h) => ({ id: h, token: join(dir, `${h}.token`), spawned: join(dir, `${h}.spawn`), busy: join(dir, `${h}.busy`) });
var pipePath = (secret, h) => `\\\\.\\pipe\\hunch-${createHash("sha256").update(`${secret}\0${h}`).digest("hex").slice(0, 32)}`;
function daemonBusy(file) {
  try {
    const age = Date.now() - statSync(file).mtimeMs;
    if (age > RUN_DEADLINE_MS) return "no";
    const pid = Number(readFileSync(file, "utf8"));
    if (!Number.isInteger(pid) || pid <= 0) return "no";
    try {
      process.kill(pid, 0);
    } catch (e) {
      if (e.code !== "EPERM") return "no";
    }
    return age > BUSY_VERIFY_MS ? "verify" : "yes";
  } catch {
    return "no";
  }
}
function posixEndpointDir(tmp, uid, h, platform = process.platform) {
  const dir = posix.join(tmp, `hunch-${uid}`);
  const max = platform === "linux" ? 107 : 103;
  return Buffer.byteLength(posix.join(dir, `${h}.sock`)) > max ? posix.join("/tmp", `hunch-${uid}`) : dir;
}
function ensurePrivateDir(dir) {
  if (mkdirSync(dir, { recursive: true, mode: 448 }) !== void 0 || process.platform === "win32") return;
  const st = lstatSync(dir);
  if (st.isDirectory() && !st.isSymbolicLink() && st.uid === process.getuid?.()) chmodSync(dir, 448);
}
function debugLog(line) {
  const file = process.env.HUNCH_HOOK_DAEMON_LOG;
  if (!file) return;
  try {
    appendFileSync(file, `${(/* @__PURE__ */ new Date()).toISOString()} ${process.pid} ${line}
`);
  } catch {
  }
}
function proofFor(token, nonce) {
  return createHmac("sha256", token).update(nonce).digest("hex");
}
function dirState(dir) {
  if (process.platform === "win32") return "ok";
  try {
    const st = lstatSync(dir);
    return st.isDirectory() && !st.isSymbolicLink() && st.uid === process.getuid?.() && (st.mode & 63) === 0 ? "ok" : "bad";
  } catch (e) {
    return e.code === "ENOENT" ? "missing" : "bad";
  }
}
function lineReader(socket, maxBytes = MAX_MESSAGE_BYTES) {
  let partial = [];
  let size = 0;
  const lines = [];
  let ended = false;
  let waiter = null;
  const pump = () => {
    if (!waiter) return;
    let line;
    if (lines.length) line = lines.shift();
    else if (ended) line = null;
    else return;
    const w = waiter;
    waiter = null;
    w(line);
  };
  const stop = () => {
    ended = true;
    pump();
  };
  const overflow = () => {
    partial = [];
    size = 0;
    lines.length = 0;
    socket.destroy();
    stop();
  };
  socket.on("data", (chunk) => {
    if (ended) return;
    let data = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    for (let at = data.indexOf(10); at >= 0; at = data.indexOf(10)) {
      if (size + at > reader.maxBytes) return overflow();
      partial.push(data.subarray(0, at));
      lines.push(Buffer.concat(partial, size + at).toString("utf8"));
      partial = [];
      size = 0;
      data = data.subarray(at + 1);
    }
    if (data.length) {
      size += data.length;
      if (size > reader.maxBytes) return overflow();
      partial.push(data);
    }
    pump();
  });
  socket.on("end", stop);
  socket.on("close", stop);
  socket.on("error", stop);
  const reader = {
    maxBytes,
    next(ms) {
      return new Promise((resolve2) => {
        const timer = ms === void 0 ? void 0 : setTimeout(() => {
          waiter = null;
          resolve2(null);
        }, ms);
        waiter = (line) => {
          if (timer) clearTimeout(timer);
          if (line === null) return resolve2(null);
          try {
            resolve2(JSON.parse(line));
          } catch {
            resolve2(null);
          }
        };
        pump();
      });
    }
  };
  return reader;
}
function connectWithin(path, ms) {
  return new Promise((resolve2) => {
    const socket = connect(path);
    const timer = setTimeout(() => {
      socket.destroy();
      resolve2({ code: "TIMEOUT" });
    }, ms);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve2({ socket });
    });
    socket.once("error", (e) => {
      clearTimeout(timer);
      resolve2({ code: e.code ?? "ERROR" });
    });
  });
}
function runHookDaemonHost(root) {
  const child = spawn(process.execPath, [...DAEMON_V8_FLAGS, bundleEntry(), "hook-daemon", root], { stdio: "ignore", windowsHide: true });
  child.on("exit", (code) => process.exit(code ?? 0));
  child.on("error", () => process.exit(0));
}
var PRELOAD_FLAGS = /* @__PURE__ */ new Set(["--require", "-r", "--import", "--loader", "--experimental-loader"]);
function anchorNodeOptions(options, cwd) {
  const tokens = [];
  let token = null, quoted = false;
  for (let i = 0; i < options.length; i++) {
    const c = options[i];
    if (quoted && c === "\\" && i + 1 < options.length) {
      token = (token ?? "") + options[++i];
      continue;
    }
    if (c === '"') {
      quoted = !quoted;
      token = token ?? "";
      continue;
    }
    if (!quoted && /\s/.test(c)) {
      if (token !== null) tokens.push(token);
      token = null;
      continue;
    }
    token = (token ?? "") + c;
  }
  if (token !== null) tokens.push(token);
  const anchor = (flag, value) => {
    if (!/^\.\.?[\\/]/.test(value)) return value;
    const abs = resolve(cwd, value);
    return flag === "--require" || flag === "-r" ? abs : pathToFileURL(abs).href;
  };
  let changed = false;
  const out = tokens.map((t, i) => {
    const prev = tokens[i - 1];
    let next = t;
    if (prev !== void 0 && PRELOAD_FLAGS.has(prev)) next = anchor(prev, t);
    else {
      const eq = t.indexOf("=");
      if (eq > 0 && PRELOAD_FLAGS.has(t.slice(0, eq))) next = `${t.slice(0, eq)}=${anchor(t.slice(0, eq), t.slice(eq + 1))}`;
    }
    if (next !== t) changed = true;
    return next;
  });
  if (!changed) return options;
  return out.map((t) => t === "" || /[\s"\\]/.test(t) ? `"${t.replace(/[\\"]/g, "\\$&")}"` : t).join(" ");
}
function claimSpawn(spawned) {
  for (let attempt2 = 0; attempt2 < 2; attempt2++) {
    try {
      writeFileSync(spawned, String(process.pid), { mode: 384, flag: "wx" });
      return true;
    } catch (e) {
      if (e.code !== "EEXIST") return false;
      try {
        if (Date.now() - statSync(spawned).mtimeMs < SPAWN_BACKOFF_MS) return false;
        rmSync(spawned, { force: true });
      } catch {
        return false;
      }
    }
  }
  return false;
}
function spawnDaemonAfterExit(root, endpoint) {
  process.once("exit", () => {
    try {
      ensurePrivateDir(endpoint.dir);
      if (dirState(endpoint.dir) !== "ok" || !claimSpawn(endpoint.spawned)) return;
      const entry = process.platform === "win32" ? "hook-daemon-host" : "hook-daemon";
      let here = endpoint.dir;
      try {
        here = process.cwd();
      } catch {
      }
      const env = { ...process.env };
      if (env.HUNCH_HOOK_DAEMON_LOG) env.HUNCH_HOOK_DAEMON_LOG = resolve(here, env.HUNCH_HOOK_DAEMON_LOG);
      if (env.NODE_OPTIONS) env.NODE_OPTIONS = anchorNodeOptions(env.NODE_OPTIONS, here);
      const child = spawn(process.execPath, [...DAEMON_V8_FLAGS, bundleEntry(), entry, root], {
        cwd: endpoint.dir,
        detached: true,
        stdio: "ignore",
        windowsHide: true,
        env
      });
      child.on("error", () => {
      });
      child.unref();
      debugLog(`spawn ${root}`);
    } catch {
    }
  });
}
async function tryHookDaemon(provider, payload) {
  const reply = await askHookDaemon(provider, payload, { cwd: process.cwd(), env: process.env, start: spawnDaemonAfterExit });
  if (!reply) return false;
  if (reply.stdout) process.stdout.write(reply.stdout);
  if (reply.stderr) process.stderr.write(reply.stderr);
  if (reply.exitCode !== 0) process.exitCode = reply.exitCode;
  return true;
}
async function askHookDaemon(provider, payload, caller) {
  try {
    return await attempt(provider, payload, caller);
  } catch (e) {
    debugLog(`client error ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
async function attempt(provider, payload, { cwd, env: from, start }) {
  const build = buildId();
  if (!build) return null;
  const root = findRoot(cwd);
  const endpoint = endpointFor(root, build);
  const fallback = (reason) => {
    debugLog(`fallback ${reason}`);
    return null;
  };
  const dir = dirState(endpoint.dir);
  if (dir !== "ok") {
    if (dir === "missing") start?.(root, endpoint);
    return fallback("dir");
  }
  if (!endpoint.path) {
    start?.(root, endpoint);
    return fallback("secret");
  }
  const busy = daemonBusy(endpoint.busy);
  if (busy === "yes") return fallback("busy");
  const { socket, code } = await connectWithin(endpoint.path, CONNECT_BUDGET_MS);
  if (!socket) {
    if (code === "ENOENT" || code === "ECONNREFUSED") start?.(root, endpoint);
    return fallback(`connect:${code}`);
  }
  if (busy === "verify") {
    socket.destroy();
    return fallback("busy");
  }
  let token;
  try {
    token = readFileSync(endpoint.token, "utf8").trim();
  } catch {
    socket.destroy();
    return fallback("token");
  }
  const reader = lineReader(socket);
  const nonce = randomBytes(16).toString("hex");
  socket.write(`${JSON.stringify({ v: PROTOCOL, hello: nonce })}
`);
  const hello = await reader.next(HANDSHAKE_BUDGET_MS);
  if (!hello) {
    socket.destroy();
    return fallback("handshake");
  }
  const want = Buffer.from(proofFor(token, nonce)), got = Buffer.from(typeof hello.proof === "string" ? hello.proof : "");
  if (want.length !== got.length || !timingSafeEqual(want, got)) {
    socket.destroy();
    return fallback("proof");
  }
  const env = {};
  for (const [name, value] of Object.entries(from)) if (value !== void 0 && allowListed(name)) env[name] = value;
  const request = { v: PROTOCOL, buildId: build, provider, cwd, root, env, token, payload };
  socket.write(`${JSON.stringify(request)}
`);
  const ready = await reader.next(QUEUE_BUDGET_MS);
  if (!ready || ready.ready !== true) {
    socket.destroy();
    return fallback(`queue:${ready?.error ?? "none"}`);
  }
  socket.write(`${JSON.stringify({ go: true })}
`);
  const reply = await reader.next();
  socket.destroy();
  if (reply?.ran === false) return fallback(`notrun:${reply.error ?? ""}`);
  if (!reply || reply.error !== void 0 || typeof reply.stdout !== "string" || typeof reply.stderr !== "string" || !Number.isInteger(reply.exitCode)) {
    debugLog(`lost reply:${reply?.error ?? "malformed"}`);
    return { stdout: "", stderr: "hunch: hook daemon lost the reply\n", exitCode: 0 };
  }
  debugLog("served");
  return reply;
}
function setEnv(target) {
  const keep = new Set(Object.keys(target).map(envKey));
  for (const name of Object.keys(process.env)) if (!keep.has(envKey(name))) delete process.env[name];
  for (const [name, value] of Object.entries(target)) if (process.env[name] !== value) process.env[name] = value;
}
function requestEnv(pristine, requested) {
  const env = {};
  for (const [name, value] of Object.entries(pristine)) if (!allowListed(name)) env[name] = value;
  for (const [name, value] of Object.entries(requested)) if (allowListed(name) && typeof value === "string") env[name] = value;
  return env;
}
function sameToken(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function listen(server, path) {
  return new Promise((resolve2) => {
    server.once("error", (e) => {
      debugLog(`listen ${e.code ?? "error"}`);
      resolve2(false);
    });
    server.listen(path, () => resolve2(true));
  });
}
function idleExitMs(payload) {
  try {
    return JSON.parse(payload)?.hook_event_name === "Stop" ? TURN_OVER_EXIT_MS : IDLE_EXIT_MS;
  } catch {
    return IDLE_EXIT_MS;
  }
}
async function runHookDaemon(root, handle, idleFor = idleExitMs, warmUp) {
  const build = buildId();
  if (!build) return;
  const endpoint = endpointFor(root, build, true);
  if (!endpoint.path) return;
  const served = canonicalRoot(root);
  const pristineEnv = {};
  for (const [name, value] of Object.entries(process.env)) if (value !== void 0) pristineEnv[name] = value;
  process.argv[1] = fileURLToPath(new URL("./index.js", import.meta.url));
  try {
    ensurePrivateDir(endpoint.dir);
  } catch {
    return;
  }
  if (dirState(endpoint.dir) !== "ok") return;
  const pristineCwd = endpoint.dir;
  try {
    process.chdir(pristineCwd);
  } catch {
    return;
  }
  const token = randomBytes(32).toString("hex");
  let queue = Promise.resolve();
  let idle;
  let idleMs = idleFor("");
  let closing = false;
  let pending = 0;
  let stopped;
  let crash;
  const execute = async (request) => {
    const stdout = [], stderr = [];
    const capture = (sink) => ((chunk, encoding, callback) => {
      sink.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString(typeof encoding === "string" ? encoding : "utf8"));
      const done = typeof encoding === "function" ? encoding : callback;
      if (typeof done === "function") queueMicrotask(() => done());
      return true;
    });
    const writeOut = process.stdout.write, writeErr = process.stderr.write;
    let exitCode = 0;
    try {
      process.chdir(request.cwd);
    } catch (e) {
      throw new NotRun(e instanceof Error ? e.message : String(e));
    }
    setEnv(requestEnv(pristineEnv, request.env));
    try {
      process.exitCode = void 0;
      process.stdout.write = capture(stdout);
      process.stderr.write = capture(stderr);
      const crashed = new Promise((resolve2) => {
        crash = resolve2;
      });
      const fatal = await Promise.race([handle(request.provider, request.payload).then(() => void 0), crashed]);
      if (fatal !== void 0) {
        stderr.push(`${fatal}
`);
        process.exitCode = 1;
      }
      exitCode = Number(process.exitCode ?? 0) || 0;
    } finally {
      crash = void 0;
      process.stdout.write = writeOut;
      process.stderr.write = writeErr;
      process.exitCode = void 0;
      setEnv(pristineEnv);
      try {
        process.chdir(pristineCwd);
      } catch {
      }
    }
    return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
  };
  let bound;
  const owned = () => {
    if (process.platform === "win32") {
      const secret = pipeSecret(endpoint.dir, false);
      return secret !== null && pipePath(secret, endpoint.id) === endpoint.path;
    }
    try {
      const st = lstatSync(endpoint.path);
      return bound !== void 0 && st.isSocket() && st.dev === bound.dev && st.ino === bound.ino;
    } catch {
      return false;
    }
  };
  const writeToken = () => {
    const temp = `${endpoint.token}.${process.pid}`;
    writeFileSync(temp, token, { mode: 384 });
    renameSync(temp, endpoint.token);
  };
  const shutdown = () => {
    if (stopped) return stopped;
    closing = true;
    if (process.platform !== "win32" && owned()) {
      try {
        rmSync(endpoint.path, { force: true });
      } catch {
      }
    }
    server.close();
    stopped = (async () => {
      do {
        await queue;
      } while (pending > 0);
      try {
        if (readFileSync(endpoint.token, "utf8").trim() === token) rmSync(endpoint.token, { force: true });
      } catch {
      }
      process.exit(0);
    })();
    return stopped;
  };
  const touch = () => {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (pending > 0) touch();
      else void shutdown();
    }, idleMs);
  };
  const onFatal = (kind) => (e) => {
    const text = e instanceof Error ? e.stack ?? e.message : String(e);
    debugLog(`${kind} ${text}`);
    crash?.(`hunch: ${kind}: ${text}`);
    void shutdown();
  };
  process.on("uncaughtException", onFatal("uncaughtException"));
  process.on("unhandledRejection", onFatal("unhandledRejection"));
  const finish = (socket, message) => socket.destroyed ? Promise.resolve() : new Promise((resolve2) => {
    const timer = setTimeout(resolve2, FLUSH_BUDGET_MS);
    socket.end(`${JSON.stringify(message)}
`, () => {
      clearTimeout(timer);
      resolve2();
    });
  });
  const serve = async (socket, reader, request) => {
    try {
      if (closing || socket.destroyed) {
        if (!socket.destroyed) socket.end(`${JSON.stringify({ error: "closing" })}
`);
        return;
      }
      socket.write(`${JSON.stringify({ ready: true })}
`);
      const go = await reader.next(GO_BUDGET_MS);
      if (!go || go.go !== true) {
        await finish(socket, { error: "go", ran: false });
        return;
      }
      let reply;
      const started = Date.now();
      const watchdog = setTimeout(() => {
        debugLog(`stuck ${RUN_DEADLINE_MS}ms`);
        process.exit(1);
      }, RUN_DEADLINE_MS);
      const mark = String(process.pid);
      try {
        writeFileSync(endpoint.busy, mark, { mode: 384 });
      } catch {
      }
      try {
        reply = await execute(request);
      } catch (e) {
        reply = { error: `run:${e instanceof Error ? e.message : String(e)}`, ...e instanceof NotRun ? { ran: false } : {} };
      } finally {
        clearTimeout(watchdog);
        try {
          if (readFileSync(endpoint.busy, "utf8") === mark) rmSync(endpoint.busy, { force: true });
        } catch {
        }
      }
      idleMs = idleFor(request.payload);
      debugLog(`run ${Date.now() - started}ms`);
      await finish(socket, reply);
    } finally {
      pending--;
      touch();
    }
  };
  const rootOf = (cwd) => {
    try {
      return canonicalRoot(findRoot(cwd));
    } catch {
      return null;
    }
  };
  const server = createServer((socket) => {
    socket.on("error", () => {
    });
    const reader = lineReader(socket, HELLO_MAX_BYTES);
    void (async () => {
      const hello = await reader.next(HELLO_BUDGET_MS);
      if (!hello || hello.v !== PROTOCOL || typeof hello.hello !== "string" || !/^[0-9a-f]{32}$/.test(hello.hello)) {
        socket.destroy();
        return;
      }
      reader.maxBytes = MAX_MESSAGE_BYTES;
      socket.write(`${JSON.stringify({ proof: proofFor(token, hello.hello) })}
`);
      const request = await reader.next(GO_BUDGET_MS);
      if (!request || request.v !== PROTOCOL || typeof request.token !== "string" || !sameToken(request.token, token)) {
        socket.destroy();
        return;
      }
      if (request.buildId !== build) {
        socket.end(`${JSON.stringify({ error: "build" })}
`);
        void shutdown();
        return;
      }
      if (typeof request.provider !== "string" || typeof request.cwd !== "string" || typeof request.payload !== "string" || !request.env || typeof request.env !== "object") {
        socket.end(`${JSON.stringify({ error: "malformed" })}
`);
        return;
      }
      if (rootOf(request.cwd) !== served) {
        socket.end(`${JSON.stringify({ error: "root" })}
`);
        return;
      }
      if (closing) {
        socket.end(`${JSON.stringify({ error: "closing" })}
`);
        return;
      }
      if (pending > 0) {
        socket.end(`${JSON.stringify({ error: "busy" })}
`);
        return;
      }
      pending++;
      touch();
      queue = queue.then(() => serve(socket, reader, request)).catch(() => {
      });
    })();
  });
  const from = Date.now();
  try {
    warmUp?.();
  } catch {
  }
  debugLog(`warm ${Date.now() - from}ms`);
  if (process.platform === "win32") {
    if (!await listen(server, endpoint.path)) return process.exit(0);
  } else {
    const own = join(endpoint.dir, `${randomBytes(8).toString("hex")}.sock`);
    if (!await listen(server, own)) return process.exit(0);
    try {
      chmodSync(own, 384);
      const st = lstatSync(own);
      bound = { dev: st.dev, ino: st.ino };
    } catch {
      server.close();
      return process.exit(0);
    }
    const probe = await connectWithin(endpoint.path, 200);
    probe.socket?.destroy();
    if (probe.socket || probe.code !== "ENOENT" && probe.code !== "ECONNREFUSED") {
      server.close();
      return process.exit(0);
    }
    try {
      renameSync(own, endpoint.path);
    } catch {
      server.close();
      return process.exit(0);
    }
  }
  writeToken();
  try {
    rmSync(endpoint.busy, { force: true });
  } catch {
  }
  debugLog("listening");
  touch();
  setInterval(() => {
    if (closing) return;
    if (buildId() !== build || !owned()) return void shutdown();
    if (pending === 0) {
      try {
        if (Date.now() - statSync(endpoint.busy).mtimeMs > BUSY_VERIFY_MS) rmSync(endpoint.busy, { force: true });
      } catch {
      }
    }
    let current = "";
    try {
      current = readFileSync(endpoint.token, "utf8").trim();
    } catch {
    }
    if (current !== token) {
      try {
        writeToken();
      } catch {
        void shutdown();
      }
    }
  }, BUILD_POLL_MS).unref();
}

export {
  hookDaemonEnabled,
  runHookDaemonHost,
  tryHookDaemon,
  askHookDaemon,
  runHookDaemon
};
