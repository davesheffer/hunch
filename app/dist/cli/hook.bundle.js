import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  runHookCommand,
  warmUp
} from "./shared-VGPYYO6L.js";
import "./shared-4QHL5WER.js";
import "./shared-VXL4V4VZ.js";
import "./shared-RRYXMRNN.js";
import "./shared-UNSTC7FP.js";
import "./shared-WYD5KNGK.js";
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
import "./shared-NSP7UFHP.js";
import "./shared-G6EY5RX2.js";
import "./shared-FLCCQ3LE.js";
import "./shared-A54TX5XL.js";
import "./shared-FERM4BLC.js";
import "./shared-J435OLVR.js";
import "./shared-LXRGFP7Q.js";
import "./shared-37MCPIMU.js";
import "./shared-D6LIY247.js";
import "./shared-IXJZYLEF.js";
import {
  clearTrackedStore,
  trackedStore
} from "./shared-ASKKHYNL.js";
import "./shared-MAG6M62W.js";
import "./shared-B3HB2GBZ.js";
import "./shared-DKJH5257.js";
import "./shared-FDEP3WEQ.js";
import "./shared-VBI4RFF3.js";
import "./shared-V35NNO2Y.js";
import "./shared-ZD627AQI.js";
import "./shared-RHZMANYF.js";
import "./shared-RICVYU4C.js";
import "./shared-MP4WVL64.js";
import "./shared-W2V2XMCD.js";
import "./shared-DE3B3LZT.js";
import "./shared-5NCXN4AJ.js";
import "./shared-Y6B7FAW5.js";
import "./shared-FRKHFOPJ.js";
import "./shared-SABKXKBF.js";
import "./shared-VDWQ7ZAE.js";
import "./shared-SBNEF27G.js";
import {
  normalizeInitiator
} from "./shared-HWYFA3VJ.js";
import "./shared-OCEYVUZF.js";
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
