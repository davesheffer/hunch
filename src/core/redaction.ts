/** Which files and lines hold a secret, and text without them. One check for everything Hunch reads out of a repository. */
import { SECRET_MATERIAL } from "./publication.js";

/** Paths that look like they hold a secret. Errs toward holding back: the screen names what it held. */
const SECRET_PATH = /(?:^|\/)(?:\.env[^/]*|\.npmrc|\.pypirc|\.netrc|\.git-credentials|\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.hunch-private|[^/]+\.env(?:\.[^/]*)?|id_(?:rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*(?:secret|credential|creds|password|passwd|private[-_.]?key)[^/]*|[^/]*(?:token(?!i[sz]e)|api[-_]?keys?|service[-_]?account)[^/]*\.(?:json|ya?ml|toml|ini|cfg|conf|properties|txt|xml|env)|[^/]*\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|tfstate|tfvars|gpg|asc)(?:\.[^/]*)?)(?:\/|$)/i;
export const PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;

export const isSecretPath = (path: string): boolean => SECRET_PATH.test(path.replace(/\\/g, "/"));
export const hasSecret = (text: string): boolean => text.search(SECRET_MATERIAL) >= 0;
/** A key that names a credential, then `:` or `=`. */
const CREDENTIAL_KEY = /(?:password|passwd|pwd|secret|token(?!s|i[sz]e|[-_.]?(?:ttl|type|count|limit|len|length|budget|usage|expir|lifetime|age|seconds|minutes|hours))|api[-_]?key|access[-_]?key|private[-_]?key|credential|auth[-_]?key|authorization|bearer)[A-Za-z0-9_.-]*["']?\s*(?::|=>?)\s*/gi;
/** A value that is only a reference or a blank to fill, not the credential itself. */
const NOT_A_VALUE = /^(?:\$|\{\{|<|%\(|(?:null|nil|none|true|false)$|~$|\*+$)/i;
/** Code, where a bare word after `key:` is a variable or a type. Everything else (config, shell, Dockerfile, Makefile, docs, templates) takes a bare value as a value. */
export const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kts?|scala|cs|fs|swift|c|cc|cpp|h|hpp|m|php|lua|dart|exs?|erl|clj|hs|ml|r|jl|vue|svelte|astro)$/i;

/** A line that sets a credential to a value: `password: hunter2`, `"api_key": "AIza..."`, `token = "x"`. */
export function setsCredential(line: string, data: boolean): boolean {
  CREDENTIAL_KEY.lastIndex = 0;
  for (let m = CREDENTIAL_KEY.exec(line); m; m = CREDENTIAL_KEY.exec(line)) {
    const rest = line.slice(m.index + m[0].length);
    // A literal is closed and stands alone: `"Bearer " + token` builds one, `"Invalid token: " + why` is a message.
    const quoted = /^(?:"([^"]*)"|'([^']*)'|`([^`]*)`)(?!\s*\+)/.exec(rest);
    const value = quoted ? (quoted[1] ?? quoted[2] ?? quoted[3])! : data ? /^["'`]?([^\s#;,"'`]*)/.exec(rest)![1]! : "";
    if (value.length >= 3 && !NOT_A_VALUE.test(value) && !value.includes("${")) return true;
  }
  return false;
}

/** Files that hold nothing but keys, settings with keys in them, or a tool's state: never read for a record. */
const KEY_FILE = /(?:^|\/)(?:\.env[^/]*|[^/]+\.env(?:\.[^/]*)?|\.npmrc|\.pypirc|\.netrc|\.pgpass|\.htpasswd|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|gpg|asc|crt|cer|htpasswd)|[^/]*\.(?:tfstate|tfvars|tfplan)(?:\.[^/]*)?)$|(?:^|\/)\.(?:ssh|aws|azure|gnupg|kube)\//i;
export const isKeyFile = (path: string): boolean => KEY_FILE.test(path.replace(/\\/g, "/"));

const GONE = "[secret]";
const WORD = String.raw`(?:pass(?:word|wd|phrase)?|pwd|secret|token|api[-_]?key|access[-_]?key|account[-_]?key|private[-_]?key|encryption[-_]?key|signing[-_]?key|client[-_]?key|credentials?|auth[-_]?key|authorization|bearer|dsn)`;
/** A name for a credential with its value: `DB_PASSWORD=x`, `"apiKey": "x"`, `ENV DB_PASSWORD x`, `--password x`, `<password>x</password>`. */
const NAMED = [
  /(\b(?:Bearer|Basic)\s+)([A-Za-z0-9._~+/=-]{8,})/g,
  new RegExp(String.raw`([\w.-]*${WORD}(?![-_.]?(?:ttl|type|count|limit|len|length|budget|usage|expir|lifetime|age|seconds|minutes|hours|policy|name|file|path|url))(?:[-_.][\w.-]*|\d*)\\?["']?\s*(?::=|=>|[:=])\s*)(\\?"(?:[^"\\]|\\[^"])*\\?"|'[^']*'|[^\s#;,"'<>)]+)`, "gi"),
  new RegExp(String.raw`(\bENV\s+\w*${WORD}\w*\s+)("[^"]*"|'[^']*'|\S+)`, "gi"),
  new RegExp(String.raw`(--?[\w-]*${WORD}[\w-]*[\s=]+)("[^"]*"|'[^']*'|[^\s;|&]+)`, "gi"),
  new RegExp(String.raw`(<[\w:.-]*${WORD}[\w.-]*(?:\s[^>]*)?>)([^<]+)(?=<)`, "gi"),
  new RegExp(String.raw`((?:key|name)\s*=\s*["'][^"']*${WORD}[^"']*["']\s+value\s*=\s*)("[^"]*"|'[^']*')`, "gi"),
  /(\b(?:IDENTIFIED\s+(?:WITH\s+\S+\s+)?(?:BY|AS)|(?:ENCRYPTED\s+)?PASSWORD|MASTER\s+KEY\s+ENCRYPTION\s+BY\s+PASSWORD\s*=|SECRET)\s+)('(?:[^']|'')*'|"[^"]*")/gi,
  /(\bsshpass\s+-p\s*|\bcurl\b[^|;]*?\s(?:-u|--user)\s+)("[^"]*"|'[^']*'|\S+)/g,
  /(\b(?:docker|podman|nerdctl|buildah|skopeo|helm|oras|crane|az|oc)\b[^|;]*?\blogin\b[^|;]*?\s-p[\s=]*)("[^"]*"|'[^']*'|\S+)/g,
  /((?:סיסמ[האת]\S*|סיסמאות|טוקן|מפתח\s+(?:API|סודי|גישה))\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/g,
  /(\b(?:mysql|mysqldump|mariadb|mongo|mongosh)\b[^|;]*?\s-p)([^\s'"]+|"[^"]*"|'[^']*')/g,
];
/** A user and password inside an address. */
const URL_LOGIN = /(\b[a-z][a-z0-9+.-]*:\/\/)([^\s/@:"'<>]*:[^\s/@"'<>]+)(?=@)/gi;
/** What only points at a secret, or is a blank to fill. */
const POINTER = /^(?:(?:Bearer|Basic)$|\$|\{\{|\{%|<|%[({]|@|!|\[|\{|&|\*|(?:null|nil|none|true|false|yes|no|var|local|data|module|each|env|process|os|ENV|secrets|self|this|config|settings|required|string|text|varchar)\b(?:$|[.[(])|~$|-$)/i;
/** The next line's `value:` or `default =` belongs to the credential this line names. */
const NAMES_ONE = new RegExp(String.raw`(?:^|[\s"'-])(?:name|key|variable|resource|output)["']?\s*[:= ]\s*["']?[\w.\/-]*${WORD}[\w.\/-]*["']?|^\s*[\w-]*${WORD}[\w-]*\s*[:=]?\s*[{|>][-+]?\s*$|"[\w-]*${WORD}[\w-]*"\s*\{\s*$`, "i");
const ITS_VALUE = /^(\s*(?:-\s+)?["']?(?:value|default|stringValue|secret_string|content|plaintext)["']?\s*[:=]\s*)(\S.*)$/i;
/** Letters of both cases and digits with no words in them: a key someone pasted. */
const PASTED_KEY = /(?<![\w./+-])(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*[A-Z])(?=[A-Za-z0-9+/_-]*\d)[A-Za-z0-9+/_-]{24,}={0,2}(?![\w/.])/g;

const bare = (value: string): string => value.replace(/^\\?["']|\\?["']$/g, "");
/** One line, its secret values taken out; `found` collects them. In code only a written-out string is a value. */
function cleanLine(line: string, data: boolean, found: Set<string>): string {
  const take = (lead: string, value: string): string => {
    const inner = bare(value);
    if (inner.length < 3 || inner.includes(GONE) || POINTER.test(inner) || (!data && !/^\\?["']/.test(value))) return lead + value;
    found.add(inner);
    return lead + (inner === value ? GONE : value.replace(inner, () => GONE));
  };
  let out = line.replace(SECRET_MATERIAL, (m) => { found.add(m); return GONE; });
  out = out.replace(URL_LOGIN, (whole, lead: string, login: string) => { const pass = login.slice(login.indexOf(":") + 1); if (POINTER.test(pass)) return whole; found.add(pass); return `${lead}${GONE}`; });
  for (const re of NAMED) out = out.replace(re, (_, lead: string, value: string) => take(lead, value));
  return data ? out.replace(PASTED_KEY, (m) => { if (/^(?:sha\d+-)?[0-9a-f]+$/i.test(m) || m.split(/[/_-]/).every((w) => /^[A-Za-z]*\d{0,3}$/.test(w))) return m; found.add(m); return GONE; }) : out;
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

/** Prose without these values and without any known credential shape or login in an address. */
export function withoutValues(text: string, values: ReadonlySet<string>): string {
  let out = text.replace(SECRET_MATERIAL, GONE).replace(URL_LOGIN, (whole, lead: string, login: string) => (POINTER.test(login.slice(login.indexOf(":") + 1)) ? whole : `${lead}${GONE}`));
  for (const value of values) if (value.length >= 6 && !/^[A-Za-z]+$/.test(value)) out = out.split(value).join(GONE);
  return out;
}
