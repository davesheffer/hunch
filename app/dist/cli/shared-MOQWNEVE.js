import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  InMemoryTransport
} from "./shared-EW5DJKKS.js";
import {
  Client
} from "./shared-KDQU6Y33.js";
import {
  buildServerWithRootControl
} from "./shared-VGCGGE45.js";
import "./shared-7CL45IGQ.js";
import "./shared-34L37O4J.js";
import "./shared-RLMEAMX6.js";
import "./shared-W3ZUM7KQ.js";
import "./shared-B5XIZWQ5.js";
import "./shared-KNJQ2CU7.js";
import "./shared-YZMJK7OE.js";
import "./shared-KM53MEDZ.js";
import "./shared-JU3UHNCK.js";
import "./shared-H6BV7JVJ.js";
import "./shared-MTRI6C7I.js";
import "./shared-NK7UI62S.js";
import "./shared-4REZ3AWK.js";
import "./shared-Y2T23TCN.js";
import "./shared-EY4XYOQT.js";
import "./shared-WT36MUCE.js";
import "./shared-VUYF57TF.js";
import "./shared-XEMRBDNP.js";
import "./shared-FDSJ3ZMB.js";
import "./shared-XEMHMBZQ.js";
import "./shared-WFVW6SEB.js";
import "./shared-W4UX7Z6G.js";
import "./shared-2HKJKTNS.js";
import "./shared-LXRGFP7Q.js";
import "./shared-5DLN7UK3.js";
import "./shared-P6SZQJSB.js";
import "./shared-ILY4D322.js";
import "./shared-D6LIY247.js";
import "./shared-A52HG7PW.js";
import "./shared-NGL7W2XQ.js";
import "./shared-S7ZKK3Z2.js";
import "./shared-HQ6PNNIS.js";
import "./shared-TNMPZEHE.js";
import "./shared-D43OX3CA.js";
import "./shared-PIKYHWE6.js";
import "./shared-YYYU2BME.js";
import "./shared-RICVYU4C.js";
import "./shared-MP4WVL64.js";
import {
  HunchStore
} from "./shared-MNOYAKP7.js";
import "./shared-QFQKZNRN.js";
import {
  sameRule
} from "./shared-5NCXN4AJ.js";
import "./shared-Z326DIVC.js";
import "./shared-KABMERLN.js";
import "./shared-VDWQ7ZAE.js";
import {
  lexicalTokens
} from "./shared-SABKXKBF.js";
import "./shared-OWCY5A7A.js";
import "./shared-NIY4H23U.js";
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
import {
  leftOutNote,
  recordWithoutSecrets
} from "./shared-5TTIZPL7.js";
import "./shared-QBC67WMA.js";
import {
  hunchPaths,
  pathMatchesGlob
} from "./shared-RMPEXU5T.js";
import "./shared-WKMBDISR.js";

// src/core/closeRules.ts
var meet = (a, b) => a.some((x) => b.some((y) => x === y || pathMatchesGlob(x, y) || pathMatchesGlob(y, x)));
function closeRules(rule, rules) {
  const words = (c) => lexicalTokens(`${c.statement} ${c.english ?? ""}`), own = words(rule);
  return rules.filter((c) => c.id !== rule.id && c.status !== "retired" && !c.challenge && c.id !== rule.replaces && meet(rule.scope, c.scope)).map((c) => {
    const other = words(c), shared = [...other].filter((w) => own.has(w)).length;
    return { c, shared, share: shared / Math.max(1, Math.min(own.size, other.size)) };
  }).filter((x) => x.shared > 1 && x.share >= 0.5).sort((a, b) => b.share - a.share || a.c.id.localeCompare(b.c.id)).map((x) => x.c);
}

// src/mcp/saveSaid.ts
function besideNote(root, saved) {
  const store = new HunchStore(hunchPaths(root));
  try {
    const rules = store.allRecs("constraints");
    return saved.flatMap((text) => {
      const rule = sameRule(rules, text), other = rule && closeRules(rule, rules)[0];
      return other ? [`"${text.slice(0, 160)}" was saved beside a rule for the same files: "${other.statement.slice(0, 160)}" (${other.id}). If only one of them holds, say which.`] : [];
    }).slice(0, 2).join("\n");
  } catch {
    return "";
  } finally {
    store.close();
  }
}
async function saveSaidRules(root, said, taskId, startFolder) {
  const secrets = /* @__PURE__ */ new Set(), rules = recordWithoutSecrets(said, secrets);
  const { server } = buildServerWithRootControl(root, { pinned: true, deferStartupSync: true, startFolder });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "hunch-stop-hook", version: "1" });
  try {
    await Promise.all([server.connect(st), client.connect(ct)]);
    const refused = [], saved = [];
    for (const { also_in, unread, ...rule } of rules) {
      const said2 = `"${rule.rule.slice(0, 80)}":`;
      if (unread) {
        refused.push(`${said2} the place "${unread.slice(0, 120)}" can't be read. Name files or folders separated by commas, or everywhere.`);
        continue;
      }
      const save = async (args) => {
        const answer = await client.callTool({ name: "hunch_record_correction", arguments: { ...args, ...taskId ? { task_id: taskId } : {} } });
        return answer.isError ? answer.content[0]?.text ?? "unknown reason" : null;
      };
      let why = await save(rule);
      const { supersedes: _, ...again } = rule;
      if (!rule.applies_to_all) for (const file of also_in ?? []) why ??= await save({ ...again, scope_hint_file: file });
      if (why) refused.push(`${said2} ${why}`);
      else if (!rule.supersedes?.length) saved.push(rule.rule);
    }
    return { refused, leftOut: [leftOutNote(secrets), saved.length ? besideNote(root, saved) : ""].filter(Boolean).join("\n") };
  } finally {
    await client.close();
    await server.close();
  }
}
export {
  saveSaidRules
};
