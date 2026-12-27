import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  fastHookArgs
} from "./shared-WOAHTQ5E.js";
import {
  hookDaemonEnabled,
  tryHookDaemon
} from "./shared-FDSJ3ZMB.js";
import {
  traceFastHook
} from "./shared-4YQTXWSW.js";
import {
  markerFor
} from "./shared-XEMHMBZQ.js";
import "./shared-RICVYU4C.js";
import "./shared-MP4WVL64.js";
import "./shared-KAUWAZWF.js";
import {
  findRoot,
  realpathNorm
} from "./shared-RMPEXU5T.js";
import "./shared-WKMBDISR.js";

// src/cli/hookClient.ts
var HANDED_INPUT = /* @__PURE__ */ Symbol.for("hunch.hook.input");
function readInput() {
  const handed = globalThis[HANDED_INPUT];
  if (typeof handed === "string") return Promise.resolve(handed);
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => data += c);
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(data));
  });
}
async function run() {
  const fast = fastHookArgs(process.argv.slice(2));
  if (fast && (!process.stdin.isTTY || HANDED_INPUT in globalThis)) {
    try {
      if (markerFor(process.cwd())) process.exit(0);
      const input = await readInput();
      globalThis[HANDED_INPUT] = input;
      if (hookDaemonEnabled(process.env, findRoot(realpathNorm(process.cwd()))) && await tryHookDaemon(fast.provider, input)) {
        traceFastHook(process.argv.slice(2));
        return;
      }
    } catch {
    }
  }
  const handler = "./hook.bundle.js";
  await import(handler);
}
run().catch((e) => {
  console.error(`hunch: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
