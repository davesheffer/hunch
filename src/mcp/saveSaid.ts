/** Saves the rules of a closing message through hunch_record_correction itself, so every check, home
 *  and commit rule of that tool holds here too. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { leftOutNote, recordWithoutSecrets } from "../core/redaction.js";
import type { SaidRule } from "../core/saidRules.js";
import { buildServerWithRootControl } from "./server.js";

/** The refusals, in the tool's words (empty when all were saved), and what the person should hear about a password left out. */
export async function saveSaidRules(root: string, said: readonly SaidRule[], taskId?: string | null, startFolder?: string): Promise<{ refused: string[]; leftOut: string }> {
  const secrets = new Set<string>(), rules = recordWithoutSecrets(said, secrets);
  const { server } = buildServerWithRootControl(root, { pinned: true, deferStartupSync: true, startFolder });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "hunch-stop-hook", version: "1" });
  try {
    await Promise.all([server.connect(st), client.connect(ct)]);
    const refused: string[] = [];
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
    }
    return { refused, leftOut: leftOutNote(secrets) };
  } finally { await client.close(); await server.close(); }
}
