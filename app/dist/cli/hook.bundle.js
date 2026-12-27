import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  runHookCommand,
  warmUp
} from "./shared-YXSGCQGO.js";
import "./shared-YL3MSFCS.js";
import "./shared-EY4XYOQT.js";
import "./shared-WT36MUCE.js";
import "./shared-VUYF57TF.js";
import "./shared-XEMRBDNP.js";
import {
  fastHookArgs
} from "./shared-WOAHTQ5E.js";
import {
  runHookDaemon,
  runHookDaemonHost
} from "./shared-FDSJ3ZMB.js";
import {
  traceFastHook
} from "./shared-4YQTXWSW.js";
import {
  markerFor
} from "./shared-XEMHMBZQ.js";
import "./shared-5DJM2IQG.js";
import "./shared-WFVW6SEB.js";
import "./shared-W4UX7Z6G.js";
import "./shared-WZFM333P.js";
import "./shared-AWNCZ52A.js";
import "./shared-2HKJKTNS.js";
import "./shared-4XCIRMXV.js";
import "./shared-LXRGFP7Q.js";
import "./shared-ILY4D322.js";
import "./shared-D6LIY247.js";
import "./shared-A52HG7PW.js";
import "./shared-NGL7W2XQ.js";
import {
  clearTrackedStore,
  trackedStore
} from "./shared-32WV7CIY.js";
import "./shared-INGGG5NU.js";
import "./shared-S7ZKK3Z2.js";
import "./shared-HQ6PNNIS.js";
import "./shared-TNMPZEHE.js";
import "./shared-D43OX3CA.js";
import "./shared-PIKYHWE6.js";
import "./shared-YYYU2BME.js";
import "./shared-RICVYU4C.js";
import "./shared-MP4WVL64.js";
import "./shared-MNOYAKP7.js";
import "./shared-QFQKZNRN.js";
import "./shared-5NCXN4AJ.js";
import "./shared-Z326DIVC.js";
import "./shared-KABMERLN.js";
import "./shared-VDWQ7ZAE.js";
import "./shared-SABKXKBF.js";
import "./shared-OWCY5A7A.js";
import {
  normalizeInitiator
} from "./shared-NIY4H23U.js";
import "./shared-FW3IB3MV.js";
import "./shared-PK2O4M3T.js";
import "./shared-HMA7YFDM.js";
import "./shared-KU7R27CX.js";
import "./shared-XYNG3PFX.js";
import "./shared-77NZ7UWF.js";
import "./shared-ZPSUSWVO.js";
import "./shared-KAUWAZWF.js";
import "./shared-6NCHS5IK.js";
import "./shared-TOJPP3YW.js";
import "./shared-5TTIZPL7.js";
import "./shared-QBC67WMA.js";
import "./shared-RMPEXU5T.js";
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
