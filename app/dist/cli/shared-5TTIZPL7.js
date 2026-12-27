import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  isInForce
} from "./shared-QBC67WMA.js";

// src/core/redaction.ts
var SECRET_MATERIAL = new RegExp([
  String.raw`\bgh[oprsu]_[A-Za-z0-9]{16,}`,
  String.raw`\bgithub_pat_\w{16,}`,
  String.raw`\bgl(?:pat|dt|rt|cbt|ptt|ft|soat|agent|oas|imt|ffct)-[\w.-]{15,}\w`,
  String.raw`\bsk-(?=[\w-]{0,80}\d)[\w-]{19,}\w`,
  String.raw`\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}`,
  String.raw`\bwhsec_[A-Za-z0-9+/]{20,}={0,2}`,
  String.raw`\bxox[a-z]-[\w-]{8,}\w`,
  String.raw`\bxapp-\d-[\w-]{16,}\w`,
  String.raw`\bA[KS]IA[0-9A-Z]{16}\b`,
  String.raw`\bAIza[\w-]{30,}`,
  String.raw`\bGOCSPX-[\w-]{20,}`,
  String.raw`\bya29\.[\w-]{20,}`,
  String.raw`\bnpm_(?=[A-Za-z]*\d)[A-Za-z0-9]{20,}`,
  String.raw`\bhf_[A-Za-z0-9]{20,}`,
  String.raw`\bSG\.[\w-]{16,}\.[\w-]{16,}`,
  String.raw`\bpypi-[\w-]{40,}`,
  String.raw`\bdckr_pat_[\w-]{20,}`,
  String.raw`\bdop_v1_[0-9a-f]{40,}`,
  String.raw`\bshp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}`,
  String.raw`\bhvs\.[\w-]{20,}`,
  String.raw`\blin_api_[A-Za-z0-9]{30,}`,
  String.raw`\bsbp_[0-9a-f]{40}`,
  String.raw`\bgsk_[A-Za-z0-9]{40,}`,
  String.raw`\bAGE-SECRET-KEY-1[0-9A-Z]{40,}`,
  String.raw`\b\d{8,10}:AA[\w-]{30,}`,
  String.raw`\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}`,
  // Whoever has such an address can post through it.
  String.raw`\bhttps:\/\/(?:hooks\.slack\.com\/(?:services|workflows|triggers)\/[\w/-]{20,}|(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{40,}|[\w.-]+\.webhook\.office\.com\/[\w/@.-]{40,})`
].join("|"), "g");
var SECRET_PATH = /(?:^|\/)(?:\.env[^/]*|\.npmrc|\.pypirc|\.netrc|\.git-credentials|\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.hunch-private|[^/]+\.env(?:\.[^/]*)?|id_(?:rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*(?:secret|credential|creds|password|passwd|private[-_.]?key)[^/]*|[^/]*(?:token(?!i[sz]e)|api[-_]?keys?|service[-_]?account)[^/]*\.(?:json|ya?ml|toml|ini|cfg|conf|properties|txt|xml|env)|[^/]*\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|tfstate|tfvars|gpg|asc)(?:\.[^/]*)?)(?:\/|$)/i;
var isSecretPath = (path) => SECRET_PATH.test(path.replace(/\\/g, "/"));
var CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kts?|scala|cs|fs|swift|c|cc|cpp|h|hpp|m|php|lua|dart|exs?|erl|clj|hs|ml|r|jl|vue|svelte|astro)$/i;
var KEY_FILE = /(?:^|\/)(?:\.env[^/]*|[^/]+\.env(?:\.[^/]*)?|\.npmrc|\.pypirc|\.netrc|\.pgpass|\.htpasswd|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|gpg|asc|crt|cer|htpasswd)|[^/]*\.(?:tfstate|tfvars|tfplan)(?:\.[^/]*)?)$|(?:^|\/)\.(?:ssh|aws|azure|gnupg|kube)\//i;
var isKeyFile = (path) => KEY_FILE.test(path.replace(/\\/g, "/"));
var GONE = "[secret]";
var WORD = String.raw`(?:pass(?:word|wd|phrase)?|pwd|secret|token|api[-_]?key|access[-_]?key|account[-_]?key|private[-_]?key|encryption[-_]?key|signing[-_]?key|client[-_]?key|credentials?|auth[-_]?key|authorization|bearer|dsn)`;
var NAMED = [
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
  /(\b[A-Z0-9_]+_AUTH\s*=\s*)("[^"]*"|'[^']*'|[^\s;|&]+)/g
];
var NAMED_IN_WORDS = String.raw`(?:pass(?:word|wd|phrase|code)|pwd?|secret(?:[\s_-]?key)?|token|(?:api|access|account|private|encryption|signing|auth)[\s_-]?key|credentials?|(?:master)?passwort|kennwort|contraseña|mot\s+de\s+passe|senha|wachtwoord|пароль|ה?סיסמ[האת]|ה?טוקן)`;
var SAID = new RegExp(String.raw`((?<![\p{L}\p{N}])[\w-]{0,60}${NAMED_IN_WORDS}["'\x60*]*(?:\s+(?:for|of|on|in|für|von|auf|של)(?:\s+[\p{L}\p{N}_./-]+){1,4}?)?\s+(?:is|was|to|equals|=|ist|lautet|war|auf|es|est|é|היא|הוא|זה|שלי)(?:\s+(?:now|still|set\s+to|currently|jetzt|עכשיו))?\s*:?\s+)("[^"\n]*"|'[^'\n]*'|\x60[^\x60\n]*\x60|\S+)`, "giu");
var BESIDE = new RegExp(String.raw`((?<![\p{L}\p{N}])[\w-]{0,60}${NAMED_IN_WORDS}\s+)([^\s"'\x60/()[\]<>{}=]+)(?=[\s"')\]}]|$)`, "giu");
var SETTING = /(\b[A-Z0-9_]{0,60}(?:PASS(?:WORD|WD|PHRASE)?|PWD|SECRET|TOKEN|(?:API|ACCESS|SECRET|PRIVATE|ENCRYPTION|SIGNING|ACCOUNT)_?KEY)=)("[^"\n]*"|'[^'\n]*'|[^\s"'`;,)]+)/g;
var URL_LOGIN = /(\b[a-z][a-z0-9+.-]{0,20}:\/\/)([^\s/@:"'<>]*:[^\s/@"'<>]+)(?=@)/gi;
var POINTER = /^(?:(?:Bearer|Basic)$|\$|\{\{|\{%|<|%[({]|@|!|\[|\{|&|\*|(?:null|nil|none|true|false|yes|no|var|local|data|module|each|env|process|os|ENV|secrets|self|this|config|settings|required|string|text|varchar)\b(?:$|[.[(])|~$|-$)/i;
var NAMES_ONE = new RegExp(String.raw`(?:^|[\s"'-])(?:name|key|variable|resource|output)["']?\s*[:= ]\s*["']?[\w.\/-]*${WORD}[\w.\/-]*["']?|^\s*[\w-]*${WORD}[\w-]*\s*[:=]?\s*[{|>][-+]?\s*$|"[\w-]*${WORD}[\w-]*"\s*\{\s*$`, "i");
var ITS_VALUE = /^(\s*(?:-\s+)?["']?(?:value|default|stringValue|secret_string|content|plaintext)["']?\s*[:=]\s*)(\S.*)$/i;
var PASTED_KEY = /(?<![\w./+-])(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*[A-Z])(?=[A-Za-z0-9+/_-]*\d)[A-Za-z0-9+/_-]{24,}={0,2}(?![\w/.])/g;
var withoutPastedKeys = (text, found) => text.replace(PASTED_KEY, (m) => {
  if (/^(?:sha\d+-)?[0-9a-f]+$/i.test(m) || m.split(/[/_-]/).every((w) => /^[A-Za-z]*\d{0,3}$/.test(w))) return m;
  found.add(m);
  return GONE;
});
var bare = (value) => value.replace(/^\\?["']|\\?["']$/g, "");
var NAMES_A_SECRET = new RegExp(`${WORD}|${NAMED_IN_WORDS}|\\b(?:basic|identified|sshpass|curl|login|mysql|mysqldump|mariadb|mongo|mongosh|redis-cli)\\b|from-literal|_AUTH|\u05E1\u05D9\u05E1\u05DE|\u05DE\u05E4\u05EA\u05D7|master`, "iu");
var METHOD = /^(?:argon2|sha-?\d|md5|[hrep]s\d{3}|aes-?\d|base\d\d|pbkdf2|bcrypt|scrypt|oauth|ed25519|x\.?509|k8s|utf-?\d|rfc-?\d|iso-?\d|http\d|ipv\d|uuidv?\d|fido\d|web3|auth0)/i;
var NOT_ONE = new RegExp([
  String.raw`[<>=~≥≤]*\d+(?:[-–]\d+)?[-–+]?(?:\p{Ll}+|[KMGTB]{1,2})(?:-\p{L}+)*`,
  String.raw`\p{Lu}+(?:_[\p{Lu}\d]+)+`,
  String.raw`\p{Ll}+\d*(?:_\p{Ll}+\d*|_v?\d+)+`,
  String.raw`[\w-]+(?:\.[A-Za-z_]\w*)+(?:\(.*)?`,
  String.raw`\w+\(.*`,
  String.raw`(?:\.{0,2}|~|@?[\w.-]+)(?:\/[\w.*-]*[a-z.*]{2}[\w.*-]*)+(?:\.\w{1,5}|\/)(?::\d+)*`,
  String.raw`(?:dec|con|bug|cmp|fnd|find|rbk|run|tht|pol|htask|task|conv|edge|sym|esc|res|ent|rel|rcp|cmt|der)_[0-9a-f]{6,}`,
  String.raw`\p{Ll}+(?:-\p{Ll}+)*-(?:v?\d+|\p{Ll}+\d)`
].map((x) => `^(?:${x})$`).join("|"), "u");
var BLANK = /^(?:your|my|the|some|an?|new|old)?[-_ ]?(?:x+|\*+|\.+|…|change[-_]?me|placeholder|redacted|example|dummy|(?:generated|required|optional|disabled|enabled|automatic|undefined)|.*(?:[-_](?:here|token|password|secret|key)))$/i;
function isSecretWord(word, how, lead) {
  if (word.length < 6 || !new RegExp("\\p{L}", "u").test(word) || METHOD.test(word) || /\$[({]|\s/.test(word)) return false;
  if (/\.\w{1,5}["']?\s*[:=]\s*["']?$/.test(lead) && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(word)) return false;
  if (how === "setting") return word.length >= 8 && !BLANK.test(word) && !NOT_ONE.test(word);
  if (!/\d/.test(word) || NOT_ONE.test(word)) return false;
  if (how === "named") return true;
  const strong = new RegExp("\\p{Ll}", "u").test(word) && new RegExp("\\p{Lu}", "u").test(word) || /[!@$%^&*?+=]/.test(word);
  if (how === "beside" || /\s(?:to|auf|in|on)\s+$/i.test(lead)) return word.length >= 8 && strong;
  return strong || !new RegExp("^\\p{L}+\\d$", "u").test(word) || /pass|pwd?|kennwort|contraseña|senha|wachtwoord|пароль|סיסמ/iu.test(lead);
}
var TAIL = /(?:[.,;:)\]}>"'`*]|\?(?=$))+$/;
function cleanLine(line, data, found, prose = false) {
  const take = (lead, value) => {
    const inner = bare(value);
    if (inner.length < 3 || inner.includes(GONE) || POINTER.test(inner) || !data && !/^\\?["']/.test(value)) return lead + value;
    if (prose && !isSecretWord(inner.replace(TAIL, ""), "named", lead)) return lead + value;
    found.add(inner);
    return lead + (inner === value ? GONE : value.replace(inner, () => GONE));
  };
  let out = line.replace(SECRET_MATERIAL, (m) => {
    found.add(m);
    return GONE;
  });
  out = out.replace(URL_LOGIN, (whole, lead, login) => {
    const pass = login.slice(login.indexOf(":") + 1);
    if (POINTER.test(pass)) return whole;
    found.add(pass);
    return `${lead}${GONE}`;
  });
  if (!NAMES_A_SECRET.test(out)) return data && !prose ? withoutPastedKeys(out, found) : out;
  for (const re of NAMED) out = out.replace(re, (_, lead, value) => take(lead, value));
  if (prose) for (const [re, how] of [[SETTING, "setting"], [SAID, "said"], [BESIDE, "beside"]]) {
    out = out.replace(re, (whole, lead, value) => {
      const word = value.replace(/^["'`]/, "").replace(TAIL, "");
      if (word.includes(GONE) || POINTER.test(word) || !isSecretWord(word, how, lead)) return whole;
      found.add(word);
      return lead + value.replace(word, () => GONE);
    });
  }
  return data && !prose ? withoutPastedKeys(out, found) : out;
}
function withoutSecrets(text, path, found = /* @__PURE__ */ new Set(), mark = 0) {
  const data = !CODE_FILE.test(path), lines = text.split("\n");
  const manifest = data && /^[ +-]?\s*["']?kind["']?:\s*["']?Secret\b/m.test(text);
  let named = -9, inKey = false, blockIndent = -1;
  return lines.map((whole, i) => {
    const lead = whole.slice(0, mark), line = whole.slice(mark);
    if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(line)) {
      inKey = !/-----END /.test(line);
      return `${lead}${GONE}`;
    }
    if (inKey) {
      if (/-----END /.test(line)) inKey = false;
      return `${lead}${GONE}`;
    }
    if (mark && line.startsWith("@@")) {
      named = -9;
      blockIndent = -1;
      return whole;
    }
    const depth = line.length - line.trimStart().length;
    if (blockIndent >= 0) {
      if (!line.trim() || depth > blockIndent) {
        if (line.trim()) found.add(line.trim());
        return line.trim() ? `${lead}${" ".repeat(depth)}${GONE}` : whole;
      }
      blockIndent = -1;
    }
    let out = cleanLine(line, data, found);
    const value = data && i - named <= 4 ? ITS_VALUE.exec(out) : null;
    if (value && !POINTER.test(bare(value[2].trim().replace(/,$/, "")))) {
      found.add(bare(value[2].trim().replace(/,$/, "")));
      out = `${value[1]}${GONE}`;
    }
    if (manifest && !/^\s*["']?(?:apiVersion|kind|metadata|name|namespace|type|labels|annotations|data|stringData|immutable)["']?:/.test(out)) out = out.replace(/^(\s*["']?[\w.-]+["']?:\s*)(\S.*)$/, (all, key, v) => {
      if (POINTER.test(v) || v === GONE) return all;
      found.add(bare(v));
      return key + GONE;
    });
    if (data && NAMES_ONE.test(line)) {
      named = i;
      if (/[|>][-+]?\s*$/.test(line)) blockIndent = depth;
    }
    return `${lead}${out}`;
  }).join("\n");
}
function diffWithoutSecrets(diff) {
  const found = /* @__PURE__ */ new Set();
  const out = diff.split(/^(?=diff --git )/m).map((part) => {
    const path = /^\+\+\+ b\/(.*?)\t?$/m.exec(part)?.[1] ?? /^--- a\/(.*?)\t?$/m.exec(part)?.[1] ?? /^diff --git a\/.* b\/(.*)$/m.exec(part)?.[1] ?? "";
    const at = part.search(/^@@ /m);
    if (at < 0) return part;
    if (isKeyFile(path) || isSecretPath(path) && !CODE_FILE.test(path) && !/\.(?:md|sql|sh|tf)$/i.test(path)) {
      withoutSecrets(part.slice(at), path, found, 1);
      for (const m of part.slice(at).matchAll(/[:=]\s*["']?([^\s"',;]{8,})/g)) if (!POINTER.test(m[1])) found.add(m[1]);
      return `${part.slice(0, at)}(contents not read: this file holds secrets)
`;
    }
    return part.slice(0, at) + withoutSecrets(part.slice(at), path, found, 1);
  });
  return { diff: out.join(""), found };
}
var KEY_BLOCK = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g;
function proseWithoutSecrets(text, found = /* @__PURE__ */ new Set(), pasted = false) {
  const out = text.replace(KEY_BLOCK, (m) => {
    found.add(m);
    return GONE;
  }).split("\n").map((line) => cleanLine(line, true, found, true)).join("\n");
  return pasted ? withoutPastedKeys(out, found) : out;
}
var POINTS = /(?:_token|^id|_id|^cwd|^comeback|^forbids|^match)$/;
function recordWithoutSecrets(value, found, kept, points = false) {
  if (typeof value === "string") return kept?.has(value) ? value : points ? value.replace(SECRET_MATERIAL, (m) => {
    found.add(m);
    return GONE;
  }) : proseWithoutSecrets(value, found);
  if (Array.isArray(value)) return value.map((v) => recordWithoutSecrets(v, found, kept, points));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, recordWithoutSecrets(v, found, kept, points || POINTS.test(k))]));
  return value;
}
function textsOf(value, out = /* @__PURE__ */ new Set()) {
  if (typeof value === "string") out.add(value);
  else if (value && typeof value === "object") for (const v of Object.values(value)) textsOf(v, out);
  return out;
}
var unsaid = /* @__PURE__ */ new Set();
var noteLeftOut = (found) => found.forEach((v) => unsaid.add(v));
function takeLeftOut() {
  const out = new Set(unsaid);
  unsaid.clear();
  return out;
}
var leftOutNote = (found) => found.size ? `${found.size === 1 ? "One value that looks" : `${found.size} values that look`} like a password or key ${found.size === 1 ? "was" : "were"} not saved; the record says ${GONE} there.` : "";
function withoutValues(text, values) {
  let out = proseWithoutSecrets(text);
  for (const value of values) if (value.length >= 6 && !/^[A-Za-z]+$/.test(value)) out = out.split(value).join(GONE);
  return out;
}

// src/core/strictgate.ts
var STRICT_MIN_CONFIDENCE = 0.8;
function isHumanConfirmed(source) {
  return (source ?? "").split("+").includes("human_confirmed");
}
function isStrictBlocker(c, stale) {
  if (c.status === "draft" || c.status === "retired") return false;
  if (c.severity !== "blocking") return false;
  if (stale) return false;
  const confidence = c.provenance?.confidence ?? 0;
  return confidence >= STRICT_MIN_CONFIDENCE || isHumanConfirmed(c.provenance?.source);
}
function isVetoBlocker(d, tw, tier, stale) {
  if (!isInForce(d)) return false;
  if (stale) return false;
  if (tier === "semantic") return false;
  return isHumanConfirmed(tw.provenance?.source);
}

export {
  SECRET_MATERIAL,
  isKeyFile,
  diffWithoutSecrets,
  proseWithoutSecrets,
  recordWithoutSecrets,
  textsOf,
  noteLeftOut,
  takeLeftOut,
  leftOutNote,
  withoutValues,
  isHumanConfirmed,
  isStrictBlocker,
  isVetoBlocker
};
