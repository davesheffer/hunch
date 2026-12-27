import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  clearTrackedStore,
  runHookCommand,
  trackedStore,
  warmUp
} from "./shared-WNV6LDSN.js";
import "./shared-HJYOH3UB.js";
import "./shared-DTS2ND4M.js";
import "./shared-76XZAMFC.js";
import "./shared-P5LFNQBA.js";
import {
  fastHookArgs
} from "./shared-WOAHTQ5E.js";
import {
  runHookDaemon,
  runHookDaemonHost
} from "./shared-QJGMFMZI.js";
import {
  traceFastHook
} from "./shared-4YQTXWSW.js";
import {
  markerFor
} from "./shared-IKR3W7DK.js";
import "./shared-M3QR2L42.js";
import "./shared-XNM56ZO4.js";
import "./shared-EJMSL5WO.js";
import {
  normalizeInitiator
} from "./shared-RWKPHUUC.js";
import "./shared-HPYIBHL7.js";
import "./shared-KU7R27CX.js";
import "./shared-EL72JZ4B.js";
import "./shared-WKMBDISR.js";

// src/cli/hookMain.ts
function prepare(provider) {
  process.env.HUNCH_INITIATOR = ["claude", "cursor"].includes(provider) ? normalizeInitiator(provider) : "unknown";
  return !markerFor(process.cwd());
}
var HANDED_INPUT = /* @__PURE__ */ Symbol.for("hunch.hook.input");
function readInput() {
  return new Promise((resolve) => {
    const handed = globalThis[HANDED_INPUT];
    if (typeof handed === "string") return resolve(handed);
    if (process.stdin.isTTY) return resolve("");
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => data += c);
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(data));
  });
}
function failed(e) {
  try {
    trackedStore()?.close();
  } catch {
  }
  const msg = e instanceof Error ? e.message : String(e);
  console.error(`hunch: ${msg}`);
}
async function main(provider) {
  if (!prepare(provider)) process.exit(0);
  await runHookCommand({ provider }, readInput);
}
async function serve(provider, payload) {
  try {
    if (!prepare(provider)) return;
    await runHookCommand({ provider }, async () => payload);
  } catch (e) {
    failed(e);
    process.exitCode = 1;
  } finally {
    try {
      trackedStore()?.close();
    } catch {
    }
    clearTrackedStore();
  }
}
var argv = process.argv.slice(2);
var fast = fastHookArgs(argv);
if (fast) {
  traceFastHook(argv);
  main(fast.provider).catch((e) => {
    failed(e);
    process.exit(1);
  });
} else if (argv.length === 2 && argv[0] === "hook-daemon") {
  runHookDaemon(argv[1], serve, void 0, () => warmUp(argv[1])).catch(() => process.exit(0));
} else if (argv.length === 2 && argv[0] === "hook-daemon-host") {
  runHookDaemonHost(argv[1]);
}
export {
  fastHookArgs
};
