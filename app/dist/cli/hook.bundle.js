import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  runHookCommand,
  warmUp
} from "./shared-CVCK4R4G.js";
import "./shared-7YGKKTDS.js";
import "./shared-MQMIGVR4.js";
import "./shared-EX2JI4OJ.js";
import "./shared-2TO4DYHZ.js";
import "./shared-FNOQPQ3X.js";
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
import "./shared-4ZUGMPRK.js";
import "./shared-ZQKX2TBS.js";
import "./shared-XWUH4VNQ.js";
import "./shared-ZTS53Z5N.js";
import "./shared-22WB4ZCY.js";
import "./shared-OBWRX67J.js";
import "./shared-LXRGFP7Q.js";
import "./shared-CPKXQUIC.js";
import "./shared-D6LIY247.js";
import "./shared-5P5VKGZ7.js";
import {
  clearTrackedStore,
  trackedStore
} from "./shared-PZD2KZNQ.js";
import "./shared-OQMNP3V2.js";
import "./shared-B3HB2GBZ.js";
import "./shared-5ZEG4VDU.js";
import "./shared-72E6SGAB.js";
import "./shared-VBI4RFF3.js";
import "./shared-O2ZQAVMB.js";
import "./shared-OJK33KTY.js";
import "./shared-RHZMANYF.js";
import "./shared-RICVYU4C.js";
import "./shared-MP4WVL64.js";
import "./shared-GYDDFVFT.js";
import "./shared-EVSZWU4K.js";
import "./shared-5NCXN4AJ.js";
import "./shared-Y6B7FAW5.js";
import "./shared-FRKHFOPJ.js";
import "./shared-SABKXKBF.js";
import "./shared-VDWQ7ZAE.js";
import "./shared-YSRVULDB.js";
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
