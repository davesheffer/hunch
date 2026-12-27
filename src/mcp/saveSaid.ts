/** Saves the rules of a closing message through hunch_record_correction itself, so every check, home
 *  and commit rule of that tool holds here too. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { leftOutNote, recordWithoutSecrets } from "../core/redaction.js";
import type { SaidRule } from "../core/saidRules.js";
import { closeRules } from "../core/closeRules.js";
import { sameRule } from "../core/correction.js";
import { hunchPaths } from "../core/paths.js";
import { HunchStore } from "../store/hunchStore.js";
import { buildServerWithRootControl } from "./server.js";

/** What the person should hear: a rule was saved beside another one that may say the opposite. */
function besideNote(root: string, saved: readonly string[]): string {
  const store = new HunchStore(hunchPaths(root));
  try {
    const rules = store.allRecs("constraints");
    return saved.flatMap((text) => {
      const rule = sameRule(rules, text), other = rule && closeRules(rule, rules)[0];
      return other ? [`"${text.slice(0, 160)}" was saved beside a rule for the same files: "${other.statement.slice(0, 160)}" (${other.id}). If only one of them holds, say which.`] : [];
    }).slice(0, 2).join("\n");
  } catch { return ""; } finally { store.close(); }
}

/** The refusals, in the tool's words (empty when all were saved), and what the person should hear about a password left out or a rule that stands beside another. */
export async function saveSaidRules(root: string, said: readonly SaidRule[], taskId?: string | null, startFolder?: string): Promise<{ refused: string[]; leftOut: string }> {
  const secrets = new Set<string>(), rules = recordWithoutSecrets(said, secrets);
  const { server } = buildServerWithRootControl(root, { pinned: true, deferStartupSync: true, startFolder });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "hunch-stop-hook", version: "1" });
  try {
    await Promise.all([server.connect(st), client.connect(ct)]);
    const refused: string[] = [], saved: string[] = [];
    for (const { also_in, unread, ...rule } of rules) {
      const said = `"${rule.rule.slice(0, 80)}":`;
      if (unread) { refused.push(`${said} the place "${unread.slice(0, 120)}" can't be read. Name files or folders separated by commas, or everywhere.`); continue; }
      const save = async (args: Omit<SaidRule, "also_in" | "unread">): Promise<string | null> => {
        const answer = await client.callTool({ name: "hunch_record_correction", arguments: { ...args, ...(taskId ? { task_id: taskId } : {}) } });
        return answer.isError ? (answer.content as { text?: string }[])[0]?.text ?? "unknown reason" : null;
      };
      let why = await save(rule);
      // Said again about another file, a draft covers that file too.
      const { supersedes: _, ...again } = rule;
      if (!rule.applies_to_all) for (const file of also_in ?? []) why ??= await save({ ...again, scope_hint_file: file });
      if (why) refused.push(`${said} ${why}`);
      else if (!rule.supersedes?.length) saved.push(rule.rule);
    }
    return { refused, leftOut: [leftOutNote(secrets), saved.length ? besideNote(root, saved) : ""].filter(Boolean).join("\n") };
  } finally { await client.close(); await server.close(); }
}
