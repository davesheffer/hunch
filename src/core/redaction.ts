/** Which files and lines hold a secret, and text without them. One check for everything Hunch reads out of a repository. */

/** Keys and tokens that tell what they are by their shape. The one list, for everything Hunch reads or saves.
 *  A bare `VSCE_PAT` or `AUTH_TOKEN` is a variable's name, not a secret. */
export const SECRET_MATERIAL = new RegExp([
  String.raw`\bgh[oprsu]_[A-Za-z0-9]{16,}`,
  String.raw`\bgithub_pat_\w{16,}`,
  String.raw`\bgl(?:pat|dt|rt|cbt|ptt|ft|soat|agent|oas|imt|ffct)-[\w.-]{15,}\w`,
  String.raw`\bsk-(?=[\w-]{0,80}\d)[\w-]{19,}\w`,
  String.raw`\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}`,
  String.raw`\bwhsec_[A-Za-z0-9+/]{20,}={0,2}`,
  String.raw`\bxox[a-z]-[\w-]{8,}\w`, String.raw`\bxapp-\d-[\w-]{16,}\w`,
  String.raw`\bA[KS]IA[0-9A-Z]{16}\b`,
  String.raw`\bAIza[\w-]{30,}`, String.raw`\bGOCSPX-[\w-]{20,}`, String.raw`\bya29\.[\w-]{20,}`,
  String.raw`\bnpm_(?=[A-Za-z]*\d)[A-Za-z0-9]{20,}`,
  String.raw`\bhf_[A-Za-z0-9]{20,}`,
  String.raw`\bSG\.[\w-]{16,}\.[\w-]{16,}`,
  String.raw`\bpypi-[\w-]{40,}`, String.raw`\bdckr_pat_[\w-]{20,}`, String.raw`\bdop_v1_[0-9a-f]{40,}`,
  String.raw`\bshp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}`, String.raw`\bhvs\.[\w-]{20,}`, String.raw`\blin_api_[A-Za-z0-9]{30,}`,
  String.raw`\bsbp_[0-9a-f]{40}`, String.raw`\bgsk_[A-Za-z0-9]{40,}`, String.raw`\bAGE-SECRET-KEY-1[0-9A-Z]{40,}`,
  String.raw`\b\d{8,10}:AA[\w-]{30,}`,
  String.raw`\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}`,
  // Whoever has such an address can post through it.
  String.raw`\bhttps:\/\/(?:hooks\.slack\.com\/(?:services|workflows|triggers)\/[\w/-]{20,}|(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{40,}|[\w.-]+\.webhook\.office\.com\/[\w/@.-]{40,})`,
].join("|"), "g");

/** Paths that look like they hold a secret. Errs toward holding back: the screen names what it held. */
const SECRET_PATH = /(?:^|\/)(?:\.env[^/]*|\.npmrc|\.pypirc|\.netrc|\.git-credentials|\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.hunch-private|[^/]+\.env(?:\.[^/]*)?|id_(?:rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*(?:secret|credential|creds|password|passwd|private[-_.]?key)[^/]*|[^/]*(?:token(?!i[sz]e)|api[-_]?keys?|service[-_]?account)[^/]*\.(?:json|ya?ml|toml|ini|cfg|conf|properties|txt|xml|env)|[^/]*\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|tfstate|tfvars|gpg|asc)(?:\.[^/]*)?)(?:\/|$)/i;

const isSecretPath = (path: string): boolean => SECRET_PATH.test(path.replace(/\\/g, "/"));
/** Code, where a bare word after `key:` is a variable or a type. Everything else (config, shell, Dockerfile, Makefile, docs, templates) takes a bare value as a value. */
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kts?|scala|cs|fs|swift|c|cc|cpp|h|hpp|m|php|lua|dart|exs?|erl|clj|hs|ml|r|jl|vue|svelte|astro)$/i;

/** Files that hold nothing but keys, settings with keys in them, or a tool's state: never read for a record. */
const KEY_FILE = /(?:^|\/)(?:\.env[^/]*|[^/]+\.env(?:\.[^/]*)?|\.npmrc|\.pypirc|\.netrc|\.pgpass|\.htpasswd|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|gpg|asc|crt|cer|htpasswd)|[^/]*\.(?:tfstate|tfvars|tfplan)(?:\.[^/]*)?)$|(?:^|\/)\.(?:ssh|aws|azure|gnupg|kube)\//i;
export const isKeyFile = (path: string): boolean => KEY_FILE.test(path.replace(/\\/g, "/"));

const GONE = "[secret]";
const WORD = String.raw`(?:pass(?:word|wd|phrase)?|pwd|secret|token|api[-_]?key|access[-_]?key|account[-_]?key|private[-_]?key|encryption[-_]?key|signing[-_]?key|client[-_]?key|credentials?|auth[-_]?key|authorization|bearer|dsn)`;
/** A name for a credential with its value: `DB_PASSWORD=x`, `"apiKey": "x"`, `ENV DB_PASSWORD x`, `--password x`, `<password>x</password>`. */
const NAMED = [
  /(\b(?:Bearer|Basic)\s+)([A-Za-z0-9._~+/=-]{8,})/g,
  new RegExp(String.raw`([\w.-]{0,60}${WORD}(?![-_.]?(?:ttl|type|count|limit|len|length|budget|usage|expir|lifetime|age|seconds|minutes|hours|policy|name|file|path|url))(?:[-_.][\w.-]*|\d*)\\?["']?\s*(?::=|=>|[:=])\s*)(\\?"(?:[^"\\]|\\[^"])*\\?"|'[^']*'|[^\s#;,"'<>)]+)`, "gi"),
  new RegExp(String.raw`(\bENV\s+\w{0,60}${WORD}\w*\s+)("[^"]*"|'[^']*'|\S+)`, "gi"),
  new RegExp(String.raw`(--?[\w-]{0,60}${WORD}[\w-]*[\s=]+)("[^"]*"|'[^']*'|[^\s;|&]+)`, "gi"),
  new RegExp(String.raw`(<[\w:.-]{0,60}${WORD}[\w.-]*(?:\s[^>]*)?>)([^<]+)(?=<)`, "gi"),
  new RegExp(String.raw`((?:key|name)\s*=\s*["'][^"']*${WORD}[^"']*["']\s+value\s*=\s*)("[^"]*"|'[^']*')`, "gi"),
  /(\b(?:IDENTIFIED\s+(?:WITH\s+\S+\s+)?(?:BY|AS)|(?:ENCRYPTED\s+)?PASSWORD|MASTER\s+KEY\s+ENCRYPTION\s+BY\s+PASSWORD\s*=|SECRET)\s+)('(?:[^']|'')*'|"[^"]*")/gi,
  /(\bsshpass\s+-p\s*|\bcurl\b[^|;]*?\s(?:-u|--user)\s+)("[^"]*"|'[^']*'|\S+)/g,
  /(\b(?:docker|podman|nerdctl|buildah|skopeo|helm|oras|crane|az|oc)\b[^|;]*?\blogin\b[^|;]*?\s-p[\s=]*)("[^"]*"|'[^']*'|\S+)/g,
  /((?:סיסמ[האת]\S*|סיסמאות|טוקן|מפתח\s+(?:API|סודי|גישה))\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/g,
  /(\b(?:mysql|mysqldump|mariadb|mongo|mongosh)\b[^|;]*?\s-p)([^\s'"]+|"[^"]*"|'[^']*')/g,
  /(\bredis-cli\b[^|;]*?\s(?:-a|--pass)\s+)("[^"]*"|'[^']*'|\S+)/g,
  /(--from-literal[= ][\w.-]+=)("[^"]*"|'[^']*'|[^\s;|&]+)/g,
  // A name and its value side by side: `{ name: DB_PASSWORD, value: x }`, `["--token", "x"]`, `('smtp_password', 'x')`, `set $token "x"`, `aws configure set aws_secret_access_key x`.
  new RegExp(String.raw`(\b(?:name|key)["']?\s*:\s*["']?[\w.-]{0,60}${WORD}[\w.-]*["']?\s*,\s*["']?value["']?\s*:\s*)("[^"]*"|'[^']*'|[^\s,}]+)`, "gi"),
  new RegExp(String.raw`(["']--?[\w-]{0,60}${WORD}[\w-]*["']\s*,\s*)("[^"]*"|'[^']*')`, "gi"),
  new RegExp(String.raw`(\(\s*'[\w.-]{0,60}${WORD}[\w.-]*'\s*,\s*)('(?=[^']*[^A-Za-z_'])[^']*')`, "gi"),
  new RegExp(String.raw`(\b(?:set\s+\$|config(?:ure)?\s+set\s+)[\w./:-]{0,60}${WORD}[\w.-]*\s+)("[^"]*"|'[^']*'|[^\s;|&]+)`, "gi"),
  /(\b[A-Z0-9_]+_AUTH\s*=\s*)("[^"]*"|'[^']*'|[^\s;|&]+)/g,
];
const NAMED_IN_WORDS = String.raw`(?:pass(?:word|wd|phrase|code)|pwd?|secret(?:[\s_-]?key)?|token|(?:api|access|account|private|encryption|signing|auth)[\s_-]?key|credentials?|(?:master)?passwort|kennwort|contraseña|mot\s+de\s+passe|senha|wachtwoord|пароль|ה?סיסמ[האת]|ה?טוקן)`;
/** `the admin password is x`, `set the API key for staging to x`, `die Passphrase lautet x`, `הסיסמה היא x`. */
const SAID = new RegExp(String.raw`((?<![\p{L}\p{N}])[\w-]{0,60}${NAMED_IN_WORDS}["'\x60*]*(?:\s+(?:for|of|on|in|für|von|auf|של)(?:\s+[\p{L}\p{N}_./-]+){1,4}?)?\s+(?:is|was|to|equals|=|ist|lautet|war|auf|es|est|é|היא|הוא|זה|שלי)(?:\s+(?:now|still|set\s+to|currently|jetzt|עכשיו))?\s*:?\s+)("[^"\n]*"|'[^'\n]*'|\x60[^\x60\n]*\x60|\S+)`, "giu");
/** `with the password x`: only a word nobody writes otherwise. */
const BESIDE = new RegExp(String.raw`((?<![\p{L}\p{N}])[\w-]{0,60}${NAMED_IN_WORDS}\s+)([^\s"'\x60/()[\]<>{}=]+)(?=[\s"')\]}]|$)`, "giu");
/** `DATABASE_PASSWORD=x`: a setting's name in capitals makes any value one. */
const SETTING = /(\b[A-Z0-9_]{0,60}(?:PASS(?:WORD|WD|PHRASE)?|PWD|SECRET|TOKEN|(?:API|ACCESS|SECRET|PRIVATE|ENCRYPTION|SIGNING|ACCOUNT)_?KEY)=)("[^"\n]*"|'[^'\n]*'|[^\s"'`;,)]+)/g;
/** A user and password inside an address. */
const URL_LOGIN = /(\b[a-z][a-z0-9+.-]{0,20}:\/\/)([^\s/@:"'<>]*:[^\s/@"'<>]+)(?=@)/gi;
/** What only points at a secret, or is a blank to fill. */
const POINTER = /^(?:(?:Bearer|Basic)$|\$|\{\{|\{%|<|%[({]|@|!|\[|\{|&|\*|(?:null|nil|none|true|false|yes|no|var|local|data|module|each|env|process|os|ENV|secrets|self|this|config|settings|required|string|text|varchar)\b(?:$|[.[(])|~$|-$)/i;
/** The next line's `value:` or `default =` belongs to the credential this line names. */
const NAMES_ONE = new RegExp(String.raw`(?:^|[\s"'-])(?:name|key|variable|resource|output)["']?\s*[:= ]\s*["']?[\w.\/-]*${WORD}[\w.\/-]*["']?|^\s*[\w-]*${WORD}[\w-]*\s*[:=]?\s*[{|>][-+]?\s*$|"[\w-]*${WORD}[\w-]*"\s*\{\s*$`, "i");
const ITS_VALUE = /^(\s*(?:-\s+)?["']?(?:value|default|stringValue|secret_string|content|plaintext)["']?\s*[:=]\s*)(\S.*)$/i;
/** Letters of both cases and digits with no words in them: a key someone pasted. */
const PASTED_KEY = /(?<![\w./+-])(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*[A-Z])(?=[A-Za-z0-9+/_-]*\d)[A-Za-z0-9+/_-]{24,}={0,2}(?![\w/.])/g;

const withoutPastedKeys = (text: string, found: Set<string>): string => text.replace(PASTED_KEY, (m) => { if (/^(?:sha\d+-)?[0-9a-f]+$/i.test(m) || m.split(/[/_-]/).every((w) => /^[A-Za-z]*\d{0,3}$/.test(w))) return m; found.add(m); return GONE; });

const bare = (value: string): string => value.replace(/^\\?["']|\\?["']$/g, "");
/** Most lines name no credential, and need none of the patterns that look for its value. */
const NAMES_A_SECRET = new RegExp(`${WORD}|${NAMED_IN_WORDS}|\\b(?:basic|identified|sshpass|curl|login|mysql|mysqldump|mariadb|mongo|mongosh|redis-cli)\\b|from-literal|_AUTH|סיסמ|מפתח|master`, "iu");
/** What stands after "password:" in a sentence without being one: a method, a length, a name in code, a path, a record's id. */
const METHOD = /^(?:argon2|sha-?\d|md5|[hrep]s\d{3}|aes-?\d|base\d\d|pbkdf2|bcrypt|scrypt|oauth|ed25519|x\.?509|k8s|utf-?\d|rfc-?\d|iso-?\d|http\d|ipv\d|uuidv?\d|fido\d|web3|auth0)/i;
const NOT_ONE = new RegExp([
  String.raw`[<>=~≥≤]*\d+(?:[-–]\d+)?[-–+]?(?:\p{Ll}+|[KMGTB]{1,2})(?:-\p{L}+)*`,
  String.raw`\p{Lu}+(?:_[\p{Lu}\d]+)+`, String.raw`\p{Ll}+\d*(?:_\p{Ll}+\d*|_v?\d+)+`,
  String.raw`[\w-]+(?:\.[A-Za-z_]\w*)+(?:\(.*)?`, String.raw`\w+\(.*`, String.raw`(?:\.{0,2}|~|@?[\w.-]+)(?:\/[\w.*-]*[a-z.*]{2}[\w.*-]*)+(?:\.\w{1,5}|\/)(?::\d+)*`,
  String.raw`(?:dec|con|bug|cmp|fnd|find|rbk|run|tht|pol|htask|task|conv|edge|sym|esc|res|ent|rel|rcp|cmt|der)_[0-9a-f]{6,}`,
  String.raw`\p{Ll}+(?:-\p{Ll}+)*-(?:v?\d+|\p{Ll}+\d)`,
].map((x) => `^(?:${x})$`).join("|"), "u");
const BLANK = /^(?:your|my|the|some|an?|new|old)?[-_ ]?(?:x+|\*+|\.+|…|change[-_]?me|placeholder|redacted|example|dummy|(?:generated|required|optional|disabled|enabled|automatic|undefined)|.*(?:[-_](?:here|token|password|secret|key)))$/i;
/** Whether a word in a sentence is a password and no other word. `how`: what stands before it. */
function isSecretWord(word: string, how: "named" | "said" | "beside" | "setting", lead: string): boolean {
  if (word.length < 6 || !/\p{L}/u.test(word) || METHOD.test(word) || /\$[({]|\s/.test(word)) return false;
  // A list of files with their hashes: `"src/token.ts": "5f35…"`.
  if (/\.\w{1,5}["']?\s*[:=]\s*["']?$/.test(lead) && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(word)) return false;
  if (how === "setting") return word.length >= 8 && !BLANK.test(word) && !NOT_ONE.test(word);
  if (!/\d/.test(word) || NOT_ONE.test(word)) return false;
  if (how === "named") return true;
  const strong = /\p{Ll}/u.test(word) && /\p{Lu}/u.test(word) || /[!@$%^&*?+=]/.test(word);
  if (how === "beside" || /\s(?:to|auf|in|on)\s+$/i.test(lead)) return word.length >= 8 && strong;
  // "the token is phase2" names a step; "the password is hunter2" is one.
  return strong || !/^\p{L}+\d$/u.test(word) || /pass|pwd?|kennwort|contraseña|senha|wachtwoord|пароль|סיסמ/iu.test(lead);
}
/** The end of the sentence a word closes. */
const TAIL = /(?:[.,;:)\]}>"'`*]|\?(?=$))+$/;
/** One line, its secret values taken out; `found` collects them. In code only a written-out string is a value.
 *  `prose`: someone's sentence, where only a value with letters and digits is taken for a secret. */
function cleanLine(line: string, data: boolean, found: Set<string>, prose = false): string {
  const take = (lead: string, value: string): string => {
    const inner = bare(value);
    if (inner.length < 3 || inner.includes(GONE) || POINTER.test(inner) || (!data && !/^\\?["']/.test(value))) return lead + value;
    if (prose && !isSecretWord(inner.replace(TAIL, ""), "named", lead)) return lead + value;
    found.add(inner);
    return lead + (inner === value ? GONE : value.replace(inner, () => GONE));
  };
  let out = line.replace(SECRET_MATERIAL, (m) => { found.add(m); return GONE; });
  out = out.replace(URL_LOGIN, (whole, lead: string, login: string) => { const pass = login.slice(login.indexOf(":") + 1); if (POINTER.test(pass)) return whole; found.add(pass); return `${lead}${GONE}`; });
  if (!NAMES_A_SECRET.test(out)) return data && !prose ? withoutPastedKeys(out, found) : out;
  for (const re of NAMED) out = out.replace(re, (_, lead: string, value: string) => take(lead, value));
  if (prose) for (const [re, how] of [[SETTING, "setting"], [SAID, "said"], [BESIDE, "beside"]] as const) {
    out = out.replace(re, (whole, lead: string, value: string) => {
      const word = value.replace(/^["'`]/, "").replace(TAIL, "");
      if (word.includes(GONE) || POINTER.test(word) || !isSecretWord(word, how, lead)) return whole;
      found.add(word);
      return lead + value.replace(word, () => GONE);
    });
  }
  return data && !prose ? withoutPastedKeys(out, found) : out;
}

/** Text of one file without its secret values. `mark` is how many leading characters are not the file's (a diff's `+`). */
export function withoutSecrets(text: string, path: string, found: Set<string> = new Set(), mark = 0): string {
  const data = !CODE_FILE.test(path), lines = text.split("\n");
  const manifest = data && /^[ +-]?\s*["']?kind["']?:\s*["']?Secret\b/m.test(text);
  let named = -9, inKey = false, blockIndent = -1;
  return lines.map((whole, i) => {
    const lead = whole.slice(0, mark), line = whole.slice(mark);
    if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(line)) { inKey = !/-----END /.test(line); return `${lead}${GONE}`; }
    if (inKey) { if (/-----END /.test(line)) inKey = false; return `${lead}${GONE}`; }
    if (mark && line.startsWith("@@")) { named = -9; blockIndent = -1; return whole; }
    const depth = line.length - line.trimStart().length;
    // `password: |` and what stands under it.
    if (blockIndent >= 0) { if (!line.trim() || depth > blockIndent) { if (line.trim()) found.add(line.trim()); return line.trim() ? `${lead}${" ".repeat(depth)}${GONE}` : whole; } blockIndent = -1; }
    let out = cleanLine(line, data, found);
    const value = data && i - named <= 4 ? ITS_VALUE.exec(out) : null;
    if (value && !POINTER.test(bare(value[2]!.trim().replace(/,$/, "")))) { found.add(bare(value[2]!.trim().replace(/,$/, ""))); out = `${value[1]}${GONE}`; }
    if (manifest && !/^\s*["']?(?:apiVersion|kind|metadata|name|namespace|type|labels|annotations|data|stringData|immutable)["']?:/.test(out)) out = out.replace(/^(\s*["']?[\w.-]+["']?:\s*)(\S.*)$/, (all, key: string, v: string) => { if (POINTER.test(v) || v === GONE) return all; found.add(bare(v)); return key + GONE; });
    if (data && NAMES_ONE.test(line)) { named = i; if (/[|>][-+]?\s*$/.test(line)) blockIndent = depth; }
    return `${lead}${out}`;
  }).join("\n");
}

/** A commit's diff without secret values, and the values taken out of it. A key file keeps its name only. */
export function diffWithoutSecrets(diff: string): { diff: string; found: Set<string> } {
  const found = new Set<string>();
  const out = diff.split(/^(?=diff --git )/m).map((part) => {
    const path = /^\+\+\+ b\/(.*?)\t?$/m.exec(part)?.[1] ?? /^--- a\/(.*?)\t?$/m.exec(part)?.[1] ?? /^diff --git a\/.* b\/(.*)$/m.exec(part)?.[1] ?? "";
    const at = part.search(/^@@ /m);
    if (at < 0) return part;
    if (isKeyFile(path) || (isSecretPath(path) && !CODE_FILE.test(path) && !/\.(?:md|sql|sh|tf)$/i.test(path))) {
      withoutSecrets(part.slice(at), path, found, 1);
      for (const m of part.slice(at).matchAll(/[:=]\s*["']?([^\s"',;]{8,})/g)) if (!POINTER.test(m[1]!)) found.add(m[1]!);
      return `${part.slice(0, at)}(contents not read: this file holds secrets)\n`;
    }
    return part.slice(0, at) + withoutSecrets(part.slice(at), path, found, 1);
  });
  return { diff: out.join(""), found };
}

const KEY_BLOCK = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g;
/** Someone's words without the keys and passwords in them. `pasted` also takes a long key without a name. */
export function proseWithoutSecrets(text: string, found: Set<string> = new Set(), pasted = false): string {
  const out = text.replace(KEY_BLOCK, (m) => { found.add(m); return GONE; }).split("\n").map((line) => cleanLine(line, true, found, true)).join("\n");
  return pasted ? withoutPastedKeys(out, found) : out;
}

/** Fields that point at something: only a key known by its shape is taken out of one. */
const POINTS = /(?:_token|^id|_id|^cwd|^comeback|^forbids|^match)$/;
/** What an assistant or a person hands in to be saved (evidence is often a command and its output),
 *  every text in it without its secret values. `kept`: texts already saved, which stay as they are. */
export function recordWithoutSecrets<T>(value: T, found: Set<string>, kept?: ReadonlySet<string>, points = false): T {
  if (typeof value === "string") return (kept?.has(value) ? value : points ? value.replace(SECRET_MATERIAL, (m) => { found.add(m); return GONE; }) : proseWithoutSecrets(value, found)) as T;
  if (Array.isArray(value)) return value.map((v) => recordWithoutSecrets(v, found, kept, points)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, recordWithoutSecrets(v, found, kept, points || POINTS.test(k))])) as T;
  return value;
}
/** Every text in a saved record. */
export function textsOf(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof value === "string") out.add(value);
  else if (value && typeof value === "object") for (const v of Object.values(value)) textsOf(v, out);
  return out;
}

/** What the store left out of records since the last call, for the command or tool that saved them to say. */
const unsaid = new Set<string>();
export const noteLeftOut = (found: ReadonlySet<string>): void => found.forEach((v) => unsaid.add(v));
export function takeLeftOut(): Set<string> {
  const out = new Set(unsaid);
  unsaid.clear();
  return out;
}

/** Said to whoever handed it in. */
export const leftOutNote = (found: ReadonlySet<string>): string => found.size ? `${found.size === 1 ? "One value that looks" : `${found.size} values that look`} like a password or key ${found.size === 1 ? "was" : "were"} not saved; the record says ${GONE} there.` : "";

/** Prose without these values and without anything else in it that is a password or key. */
export function withoutValues(text: string, values: ReadonlySet<string>): string {
  let out = proseWithoutSecrets(text);
  for (const value of values) if (value.length >= 6 && !/^[A-Za-z]+$/.test(value)) out = out.split(value).join(GONE);
  return out;
}
