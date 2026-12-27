/**
 * Best-effort refusal of rule-lifecycle commands typed from an agent's shell.
 * Only a person approves a draft, clears a challenge, replaces or retires a rule.
 * Scripts and indirection can still bypass this; it is an early warning, not a sandbox.
 * The CLI itself enforces the same rule (src/core/personGate.ts); this only fails fast.
 */

/** Drop heredoc bodies (lines after `<<WORD` up to the WORD line): they are data, not commands. */
function stripHeredocs(command: string): string {
  const lines = command.split(/\r?\n/);
  const out: string[] = [];
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!;
    out.push(line);
    const words = heredocWords(line);
    for (const w of words) {
      while (n + 1 < lines.length) {
        n++;
        if (lines[n]!.trim() === w) break;
      }
    }
  }
  return out.join("\n");
}

/** Heredoc delimiters opened on one line, ignoring `<<` inside quotes and here-strings (`<<<`). */
function heredocWords(line: string): string[] {
  const words: string[] = [];
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === "\\") { i++; continue; }
    if (c === "<" && line[i + 1] === "<" && line[i + 2] !== "<") {
      const m = /^<<-?\s*(?:"([^"]*)"|'([^']*)'|([^\s;&|()<>]+))/.exec(line.slice(i));
      if (m) { words.push((m[1] ?? m[2] ?? m[3])!); i += m[0].length - 1; }
    }
  }
  return words;
}

/** A segment's tokens, and its text from one token on as it was typed. */
type Segment = string[] & { typedFrom?: (token: number) => string };

/** Split a command into quote-aware segments (on newlines ; & | ( ) { } backtick), each a token list. */
function segments(command: string): Segment[] {
  const out: Segment[] = [];
  let toks: Segment = [];
  let starts: number[] = [];
  let start = -1;
  let cur = "";
  let has = false;
  let quote: string | null = null;
  const endTok = () => { if (has) { toks.push(cur); starts.push(start); } cur = ""; has = false; start = -1; };
  const endSeg = (end: number) => {
    endTok();
    const at = starts;
    toks.typedFrom = (token) => text.slice(at[token], end).replace(/\s*\d*>+\s*$/, "").trim();
    if (toks.length) out.push(toks);
    toks = []; starts = [];
  };
  const text = stripHeredocs(command);
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (start < 0 && !quote && !/[\s;|&(){}`]/.test(c)) start = i;
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < text.length) cur += text[++i]!;
      else cur += c;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; has = true; continue; }
    if (c === "\\" && i + 1 < text.length) {
      // A Windows path separator inside a path-like token (a dot-relative or drive path) stays
      // literal; every other backslash is a bash escape.
      if (/[A-Za-z0-9._-]/.test(text[i + 1]!) && (/[\\/:]/.test(cur) || cur.startsWith("."))) cur += c;
      else cur += text[++i]!;
      has = true; continue;
    }
    if (";|&\n\r(){}`".includes(c)) { endSeg(i); continue; }
    if (c === " " || c === "\t") { endTok(); continue; }
    cur += c; has = true;
  }
  endSeg(text.length);
  return out;
}

const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "pwsh", "powershell", "cmd"]);
const DATA_HEADS = new Set(["echo", "printf", "grep", "egrep", "fgrep", "rg", "cat", "man", "which", "where", "type", "head", "tail"]);
const VALUE_OPTS = new Set(["--reason", "-r", "--by", "--note", "--cwd", "--root", "--message", "-m"]);
const norm = (t: string) => t.split(String.fromCharCode(92)).join("/");
const baseName = (t: string | undefined) => norm(t ?? "").replace(/^.*\//, "").replace(/\.(cmd|exe|ps1)$/i, "").toLowerCase();

/** True when this token invokes the Hunch CLI. */
function isInvocation(t: string): boolean {
  if (baseName(t) === "hunch") return true;
  if (t === "@davesheffer/hunch" || /^@davesheffer\/hunch@[^/]+$/.test(t)) return true;
  const p = norm(t);
  const m = /(?:^|\/)(?:dist\/cli\/index(?:\.bundle)?\.js|src\/cli\/index\.ts)$/.exec(p);
  if (!m) return false;
  const before = p.slice(0, m.index).split("/").filter((s) => s && s !== "." && s !== "..");
  const hasDir = p.slice(0, m.index).split("/").some((s) => s && s !== ".");
  return !hasDir || before.some((s) => /hunch/i.test(s));
}

function lifecycleSubcommand(args: string[]): boolean {
  const pos: string[] = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k]!;
    if (a.startsWith("-")) {
      if (VALUE_OPTS.has(a)) k++;
      continue;
    }
    pos.push(a);
  }
  const sub = pos[0];
  if (sub === "replace" || sub === "retire-constraint") return true;
  if (sub === "challenge") return pos.slice(1).includes("clear");
  if (sub === "record-constraint") return true;
  if (sub === "edit" || sub === "link") return pos.slice(1).some((a) => a.startsWith("con_"));
  if (sub === "review") return args.some((a) => a === "--confirm" || a.startsWith("--confirm=") || a === "--unconfirm" || a.startsWith("--unconfirm="));
  if (sub === "signoff") return args.some((a, i) => a.startsWith("--approvers=") || (a === "--approvers" && !!args[i + 1] && !args[i + 1]!.startsWith("-")));
  if (sub === "remove" || sub === "restore") return pos.slice(1).some((a) => a.startsWith("con_"));
  return false;
}

const AGENT_CLIS = new Set(["claude", "codex", "cursor-agent", "gemini", "copilot"]);
const HOOK_ENTRY = new Set(["hookmain.js", "hookmain.ts", "hunch-hook-launch.cjs"]);
const HOOK_REFUSED = "`hunch hook` is run by the host, not from a shell: it carries the user's own prompts and answers. Use `hunch integrations check` to test the setup.";

/** A nested agent whose prompt answers a sign-off question: its hook would take the prompt
 *  for the person's. Ordinary nested runs are left alone. */
function nestedAnswer(command: string, segs: string[][]): boolean {
  const agent = segs.find((s) => s.some((t, i) => AGENT_CLIS.has(baseName(t)) && !DATA_HEADS.has(baseName(s[i - 1]))) && !DATA_HEADS.has(baseName(s[0])));
  if (!agent || !/\b(apply|discard|archive)\b/i.test(command)) return false;
  return /\b(?:con|dec)_\w+/.test(command) || agent.some((t) => /^(-c|--continue|-r|--resume|resume)(=|$)/.test(t));
}

/** The reason to refuse `command`, or null when it is allowed. */
export function refusedLifecycleCommand(command: string, depth = 0): string | null {
  const reason = (shown: string) => `Only a person can approve a draft, clear a challenge, replace, retire, edit or re-link a rule. Ask the user to run: ${shown} (use the Nuryel UI or a human terminal; the hunch CLI will refuse this too when it is not run by a person)`;
  const byHand = (shown: string) => `\`hunch record-constraint\` is for a person at a terminal. To save a rule the user gave you, call hunch_record_correction with their words, or end your answer with a \`Hunch rule:\` line where Hunch asked for one. To write exactly this rule themselves, the user can run: ${shown}`;
  const segs = segments(command);
  if (nestedAnswer(command, segs)) return "Only the user can answer a sign-off question, in their own message. Don't send the answer through another agent.";
  for (const tokens of segs) {
    let h = 0;
    while (h < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[h]!)) h++;
    if (DATA_HEADS.has(baseName(tokens[h]))) continue;
    if (depth < 3) {
      for (let k = 0; k < tokens.length; k++) {
        if (!SHELLS.has(baseName(tokens[k]))) continue;
        const c = tokens.findIndex((t, j) => j > k && (/^-[a-z]*c[a-z]*$/i.test(t) || /^\/c$/i.test(t)));
        if (c >= 0 && tokens[c + 1] !== undefined) {
          const inner = refusedLifecycleCommand(tokens[c + 1]!, depth + 1);
          if (inner) return inner;
        }
        break;
      }
    }
    if (tokens.some((t) => HOOK_ENTRY.has(baseName(t))) && /^(node|bun|tsx|npx)$/.test(baseName(tokens[h]))) return HOOK_REFUSED;
    if (tokens.includes("run") && tokens.some((t) => t === "hunch" || t === "dev") && tokens[tokens.indexOf("--") + 1] === "hook") return HOOK_REFUSED;
    let i = tokens.findIndex(isInvocation);
    if (i < 0) continue;
    while (i + 1 < tokens.length && isInvocation(tokens[i + 1]!)) i++;
    // `hunch hook` reports what the person did in the host; only the host may say that.
    if (tokens.slice(i + 1).find((t) => !t.startsWith("-")) === "hook") return HOOK_REFUSED;
    if (lifecycleSubcommand(tokens.slice(i + 1))) {
      const shown = tokens.typedFrom?.(i) || tokens.slice(i).join(" ");
      return tokens.slice(i + 1).find((t) => !t.startsWith("-")) === "record-constraint" ? byHand(shown) : reason(shown);
    }
  }
  return null;
}
