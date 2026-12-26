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
    for (const rule of rules) {
      const answer = await client.callTool({ name: "hunch_record_correction", arguments: { ...rule, ...(taskId ? { task_id: taskId } : {}) } });
      if (answer.isError) refused.push(`"${rule.rule.slice(0, 80)}": ${(answer.content as { text?: string }[])[0]?.text ?? "unknown reason"}`);
    }
    return { refused, leftOut: leftOutNote(secrets) };
  } finally { await client.close(); await server.close(); }
}
