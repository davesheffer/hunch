import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  Client
} from "./shared-KDQU6Y33.js";
import "./shared-34L37O4J.js";
import {
  ReadBuffer,
  serializeMessage
} from "./shared-W3ZUM7KQ.js";
import "./shared-B5XIZWQ5.js";
import "./shared-KNJQ2CU7.js";
import "./shared-YZMJK7OE.js";
import {
  require_cross_spawn
} from "./shared-2EWG6IOQ.js";
import {
  HARNESSES,
  readLauncher
} from "./shared-GG6D6SCB.js";
import "./shared-RHZMANYF.js";
import "./shared-5SGODUDD.js";
import "./shared-VDWQ7ZAE.js";
import {
  sameFilesystemEntry
} from "./shared-IY3PERCQ.js";
import "./shared-OCEYVUZF.js";
import "./shared-HMA7YFDM.js";
import "./shared-KU7R27CX.js";
import "./shared-R6AXVSNL.js";
import "./shared-XYNG3PFX.js";
import "./shared-77NZ7UWF.js";
import "./shared-ZPSUSWVO.js";
import "./shared-KAUWAZWF.js";
import "./shared-TOJPP3YW.js";
import "./shared-5TTIZPL7.js";
import "./shared-QBC67WMA.js";
import "./shared-RMPEXU5T.js";
import {
  __toESM
} from "./shared-WKMBDISR.js";

// node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js
var import_cross_spawn = __toESM(require_cross_spawn(), 1);
import process2 from "node:process";
import { PassThrough } from "node:stream";
var DEFAULT_INHERITED_ENV_VARS = process2.platform === "win32" ? [
  "APPDATA",
  "HOMEDRIVE",
  "HOMEPATH",
  "LOCALAPPDATA",
  "PATH",
  "PROCESSOR_ARCHITECTURE",
  "SYSTEMDRIVE",
  "SYSTEMROOT",
  "TEMP",
  "USERNAME",
  "USERPROFILE",
  "PROGRAMFILES"
] : (
  /* list inspired by the default env inheritance of sudo */
  ["HOME", "LOGNAME", "PATH", "SHELL", "TERM", "USER"]
);
function getDefaultEnvironment() {
  const env = {};
  for (const key of DEFAULT_INHERITED_ENV_VARS) {
    const value = process2.env[key];
    if (value === void 0) {
      continue;
    }
    if (value.startsWith("()")) {
      continue;
    }
    env[key] = value;
  }
  return env;
}
var StdioClientTransport = class {
  constructor(server) {
    this._stderrStream = null;
    this._serverParams = server;
    this._readBuffer = new ReadBuffer({ maxBufferSize: server.maxBufferSize });
    if (server.stderr === "pipe" || server.stderr === "overlapped") {
      this._stderrStream = new PassThrough();
    }
  }
  /**
   * Starts the server process and prepares to communicate with it.
   */
  async start() {
    if (this._process) {
      throw new Error("StdioClientTransport already started! If using Client class, note that connect() calls start() automatically.");
    }
    return new Promise((resolve, reject) => {
      this._process = (0, import_cross_spawn.default)(this._serverParams.command, this._serverParams.args ?? [], {
        // merge default env with server env because mcp server needs some env vars
        env: {
          ...getDefaultEnvironment(),
          ...this._serverParams.env
        },
        stdio: ["pipe", "pipe", this._serverParams.stderr ?? "inherit"],
        shell: false,
        windowsHide: process2.platform === "win32",
        cwd: this._serverParams.cwd
      });
      this._process.on("error", (error) => {
        reject(error);
        this.onerror?.(error);
      });
      this._process.on("spawn", () => {
        resolve();
      });
      this._process.on("close", (_code) => {
        this._process = void 0;
        this.onclose?.();
      });
      this._process.stdin?.on("error", (error) => {
        this.onerror?.(error);
      });
      this._process.stdout?.on("data", (chunk) => {
        try {
          this._readBuffer.append(chunk);
          this.processReadBuffer();
        } catch (error) {
          this.onerror?.(error);
          this.close().catch(() => {
          });
        }
      });
      this._process.stdout?.on("error", (error) => {
        this.onerror?.(error);
      });
      if (this._stderrStream && this._process.stderr) {
        this._process.stderr.pipe(this._stderrStream);
      }
    });
  }
  /**
   * The stderr stream of the child process, if `StdioServerParameters.stderr` was set to "pipe" or "overlapped".
   *
   * If stderr piping was requested, a PassThrough stream is returned _immediately_, allowing callers to
   * attach listeners before the start method is invoked. This prevents loss of any early
   * error output emitted by the child process.
   */
  get stderr() {
    if (this._stderrStream) {
      return this._stderrStream;
    }
    return this._process?.stderr ?? null;
  }
  /**
   * The child process pid spawned by this transport.
   *
   * This is only available after the transport has been started.
   */
  get pid() {
    return this._process?.pid ?? null;
  }
  processReadBuffer() {
    while (true) {
      try {
        const message = this._readBuffer.readMessage();
        if (message === null) {
          break;
        }
        this.onmessage?.(message);
      } catch (error) {
        this.onerror?.(error);
      }
    }
  }
  async close() {
    if (this._process) {
      const processToClose = this._process;
      this._process = void 0;
      const closePromise = new Promise((resolve) => {
        processToClose.once("close", () => {
          resolve();
        });
      });
      try {
        processToClose.stdin?.end();
      } catch {
      }
      await Promise.race([closePromise, new Promise((resolve) => setTimeout(resolve, 2e3).unref())]);
      if (processToClose.exitCode === null) {
        try {
          processToClose.kill("SIGTERM");
        } catch {
        }
        await Promise.race([closePromise, new Promise((resolve) => setTimeout(resolve, 2e3).unref())]);
      }
      if (processToClose.exitCode === null) {
        try {
          processToClose.kill("SIGKILL");
        } catch {
        }
      }
    }
    this._readBuffer.clear();
  }
  send(message) {
    return new Promise((resolve) => {
      if (!this._process?.stdin) {
        throw new Error("Not connected");
      }
      const json = serializeMessage(message);
      if (this._process.stdin.write(json)) {
        resolve();
      } else {
        this._process.stdin.once("drain", resolve);
      }
    });
  }
};

// src/integrations/probe.ts
import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
function isSelfLauncher(launcher, entry = fileURLToPath(new URL("../cli/index.js", import.meta.url))) {
  const bareNode = /^node(?:\.exe)?$/i.test(launcher.command);
  const node = bareNode || isAbsolute(launcher.command) && existsSync(launcher.command) && sameFilesystemEntry(launcher.command, process.execPath);
  if (!node || launcher.args.length !== 2 || launcher.args[1] !== "mcp") return false;
  const script = launcher.args[0];
  return isAbsolute(script) && existsSync(script) && existsSync(entry) && sameFilesystemEntry(script, entry);
}
async function probeIntegration(root, harness, report, timeoutMs = 15e3) {
  const health = report.harnesses.find((h) => h.harness === harness);
  if (!health) throw new Error(`missing ${harness} inspection`);
  const client = new Client({ name: "hunch-integration-probe", version: "1" });
  let transport;
  let timer;
  try {
    const launcher = readLauncher(root, harness);
    if (launcher.customEnvironment) throw new Error("custom MCP environment or working directory requires a host-side probe; no settings were ignored");
    const generated = /^npx(?:\.cmd)?$/.test(launcher.command) && JSON.stringify(launcher.args) === JSON.stringify([
      "-y",
      `--package=hunch-exact@npm:@davesheffer/hunch@${report.expectedVersion}`,
      "hunch",
      "mcp"
    ]);
    const self = !generated && isSelfLauncher(launcher);
    if (!generated && !self) throw new Error("probe requires the generated exact-version npx launcher, or a `node <build>/cli/index.js mcp` launcher probed by that same build; repair stale pins first; other custom launchers remain untested");
    transport = new StdioClientTransport({ ...launcher, ...self ? { command: process.execPath } : {}, cwd: root, stderr: "pipe" });
    transport.stderr?.on("data", () => {
    });
    await Promise.race([
      (async () => {
        await client.connect(transport);
        const server = client.getServerVersion();
        if (server?.name !== "hunch" || server.version !== report.expectedVersion) throw new Error("MCP server identity/version does not match the repository dependency");
        const { tools } = await client.listTools();
        if (!tools.some((t) => t.name === "hunch_context") || !tools.some((t) => t.name === "hunch_structure")) throw new Error("required Hunch memory tools are missing");
        const result = await client.callTool({ name: "hunch_structure", arguments: {} });
        if (result.isError || !Array.isArray(result.content) || !result.content.some((c) => c.type === "text" && c.text)) throw new Error("Hunch memory read failed");
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("MCP probe timed out")), timeoutMs);
      })
    ]);
    health.capabilities.mcp = { status: "verified", detail: `Fresh MCP process reports ${report.expectedVersion}; memory tool read succeeded. Existing host sessions were not probed` };
  } catch (e) {
    report.issues.push({ file: HARNESSES[harness].mcp, code: "mcp-probe", detail: e.message });
  } finally {
    if (timer) clearTimeout(timer);
    await client.close().catch(() => {
    });
    await transport?.close().catch(() => {
    });
  }
}
export {
  isSelfLauncher,
  probeIntegration
};
