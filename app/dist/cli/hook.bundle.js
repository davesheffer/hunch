import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  runHookCommand,
  warmUp
} from "./shared-J5466SMF.js";
import "./shared-ZMOV7XZX.js";
import "./shared-LR2YM7E7.js";
import "./shared-EEA5UNME.js";
import "./shared-LDKRNRXV.js";
import "./shared-Q6Y45XWJ.js";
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
import "./shared-S66YN7B6.js";
import "./shared-UN3YKUMY.js";
import "./shared-ZWDJUACH.js";
import "./shared-LEVBNXBN.js";
import "./shared-RQ66X5P3.js";
import "./shared-N62PSH7D.js";
import "./shared-5UA4XLXF.js";
import "./shared-LXRGFP7Q.js";
import "./shared-2ZJLGWTN.js";
import "./shared-D6LIY247.js";
import "./shared-TVE6NPCH.js";
import {
  clearTrackedStore,
  trackedStore
} from "./shared-AJQMJIDV.js";
import "./shared-YRMQK4WN.js";
import "./shared-BHSJTXZE.js";
import "./shared-3JUSFTJH.js";
import "./shared-GPIGIWGS.js";
import "./shared-GG6D6SCB.js";
import "./shared-OWIFZUAA.js";
import "./shared-SVFQPB2O.js";
import "./shared-RHZMANYF.js";
import "./shared-RICVYU4C.js";
import "./shared-MP4WVL64.js";
import "./shared-JQ7LE4GJ.js";
import "./shared-EVSZWU4K.js";
import "./shared-OJKYAPVP.js";
import "./shared-5SGODUDD.js";
import "./shared-LDTYJRQR.js";
import "./shared-LO3XR676.js";
import "./shared-VDWQ7ZAE.js";
import "./shared-CNHXLZWO.js";
import {
  normalizeInitiator
} from "./shared-IY3PERCQ.js";
import "./shared-OCEYVUZF.js";
import "./shared-PK2O4M3T.js";
import "./shared-HMA7YFDM.js";
import "./shared-KU7R27CX.js";
import "./shared-R6AXVSNL.js";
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
