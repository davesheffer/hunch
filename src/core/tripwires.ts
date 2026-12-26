/** What would bring a rejected approach back, in plain data.
 *
 *  A tripwire holds, for one rejected option:
 *   - things a project pulls in (`forbids.deps`), written `kind:name`: `npm:moment`,
 *     `pypi:celery`, `image:redis`, `action:docker/login-action`, `tf:aws_sqs*`, `kind:cronjob`,
 *     `cmd:helm`, `file:Jenkinsfile`; `pkg:redis` is the name in any language. These count in the
 *     whole repository. A name without a kind is the older form: an import, inside `scope` only.
 *   - identifiers and line patterns, inside `scope`.
 *
 *  Who writes it: the assistant that records the decision may; otherwise it is read from the
 *  rejected option's own words here, each time it is needed. Nothing drafted is stored, so a
 *  draft can't go stale when the words change, and every record has one however it got here.
 *  Only a tripwire the assistant gave or a person signed is part of the record.
 *
 *  Unsure means none: a wrong warning costs more than a missing one. What the decision chose is
 *  never forbidden. */
import type { Decision, RejectedTripwire } from "./types.js";
import { imageFact, OFFICIAL, type Fact, type FactKind } from "./codeFacts.js";
import { IDIOMS, SHELLS } from "./rejectedIdioms.js";
import { libraryNamed, longestName, type NameEntry } from "./libraryNames.js";
import { isHumanConfirmed } from "./strictgate.js";
import { pathMatchesGlob } from "./glob.js";
import { safeRepoScope, toPosixTarget } from "./paths.js";

type Told = Pick<Decision, "title" | "decision" | "alternatives_rejected" | "related_files" | "rejected_tripwires">;
export type Forbidden = RejectedTripwire["forbids"];

// ---- names against facts ---------------------------------------------------------

const KINDS: ReadonlySet<string> = new Set(["pkg", "npm", "pypi", "go", "composer", "php", "java", "maven", "gem", "crate", "nuget", "hex", "pub", "swift", "c", "image", "action", "tf", "chart", "kind", "cmd", "sys", "file", "packagemanager"]);
/** What people call the kinds. */
const KIND_ALIASES: Record<string, string> = {
  package: "pkg", node: "npm", js: "npm", python: "pypi", pip: "pypi", golang: "go", packagist: "composer", rubygems: "gem", ruby: "gem", cargo: "crate", rust: "crate", dotnet: "nuget", csharp: "nuget",
  docker: "image", container: "image", actions: "action", uses: "action", terraform: "tf", provider: "tf", module: "tf", resource: "tf", helm: "chart", k8s: "kind", command: "cmd", apt: "sys", brew: "sys",
};
/** Import names and package names of one language are the same thing to whoever names them. */
const FAMILY: Record<string, readonly FactKind[]> = { java: ["java", "maven"], maven: ["maven", "java"], php: ["php", "composer"], composer: ["composer", "php"] };
const FILEISH: ReadonlySet<string> = new Set(["image", "tf", "kind", "cmd", "file", "packagemanager", "chart", "sys", "action"]);

export interface Spec { kind: string; name: string; qual?: string }
const specs = new Map<string, Spec | null>();
/** `npm:moment` as data; null for a name without a kind (the older form). */
export function parseSpec(raw: string): Spec | null {
  let s = specs.get(raw);
  if (s === undefined) {
    const at = raw.indexOf(":");
    const k = at > 0 ? raw.slice(0, at).toLowerCase() : "";
    const kind = KINDS.has(k) ? k : KIND_ALIASES[k];
    s = kind && raw.length > at + 1 ? { kind, name: raw.slice(at + 1).trim().toLowerCase() } : null;
    if (s && (s.kind === "image" || s.kind === "kind") && s.name.includes(":")) { const i = s.name.indexOf(":"); s = { kind: s.kind, name: s.name.slice(0, i), qual: s.name.slice(i + 1) }; }
    if (specs.size > 20_000) specs.clear();
    specs.set(raw, s);
  }
  return s;
}

const globs = new Map<string, RegExp>();
function like(text: string, glob: string): boolean {
  if (!glob.includes("*")) return text === glob;
  let re = globs.get(glob);
  if (!re) globs.set(glob, (re = new RegExp(`^${glob.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`)));
  return re.test(text);
}
/** `a` itself or something below it (`lodash` covers `lodash/debounce`). */
const under = (text: string, name: string, sep: string): boolean => like(text, name) || (!name.endsWith("*") && text.startsWith(name + sep));

/** One group for many libraries. */
const WIDE_GROUP = /^(?:org\.(?:springframework|apache|eclipse|jetbrains)|com\.(?:google|amazonaws|github|microsoft|azure)|software\.amazon\.awssdk|io\.quarkus|io\.micronaut|jakarta|javax|androidx(?:\.\w+)*)(?:\.\w+)?$/;
/** Who only packs what others make: `bitnami/redis` is turned down for who packs it. */
const PACKERS = /^(?:bitnami\w*|library|linuxserver|docker|amd64|arm64v8|cimg|circleci|ubuntu|rapidfort|chainguard|public)$/;
/** `nickfedor/watchtower` is Watchtower too, when `containrrr/watchtower` is turned down. */
const forked = (name: string, want: string): boolean => { const w = want.split("/"), n = name.split("/"); return w.length === 2 && !want.includes("*") && n.length > 1 && !PACKERS.test(w[0]!) && w[1]!.length > 4 && !PLAIN.has(w[1]!) && n.at(-1) === w[1]; };

/** Does this fact bring in what the tripwire names? `itself`: only the thing, not something made
 *  around it. A choice for Rails doesn't choose `rspec-rails`. */
export function factMatches(spec: Spec, fact: Fact, itself = false): boolean {
  const name = fact.name.toLowerCase();
  if (fact.kind === "host") { // `https://api.mapbox.com/…` is Mapbox without its package
    const own = spec.name.replace(/^@/, "").split(/[/:]/)[0]!;
    return (spec.kind === "pkg" || spec.kind === "npm" || spec.kind === "pypi") && own.length > 3 && !spec.name.includes("*") && !PLAIN.has(own) && !HOMONYMS.has(own) && name.split(".").at(-2) === own;
  }
  if (name.startsWith("docker.io/") && !spec.name.startsWith("docker.io/")) return false; // the same image a second time, for who pulls from there
  if (!itself && LIBRARY.has(spec.kind) && !spec.name.includes("*") && inside(spec, fact, name)) return true;
  if (spec.kind === "pkg") return FILEISH.has(fact.kind) ? named(fact, name, spec.name) : named(fact, name, spec.name);
  if (!(FAMILY[spec.kind] ?? [spec.kind]).includes(fact.kind)) return false;
  switch (fact.kind) {
    case "image": {
      const last = name.slice(name.lastIndexOf("/") + 1);
      if (!(like(last, spec.name) || like(name, spec.name) || name.endsWith(`/${spec.name}`) || forked(name, spec.name))) return false;
      if (!spec.qual) return true;
      const tag = fact.qual ?? "latest";
      return like(tag, spec.qual) || tag.startsWith(`${spec.qual}-`) || tag.startsWith(`${spec.qual}.`) || name.split("/").includes(spec.qual);
    }
    case "kind": return like(name, spec.name) && (!spec.qual || !!fact.qual?.includes(spec.qual));
    case "file": { const last = name.slice(name.lastIndexOf("/") + 1); return spec.name.includes("/") ? like(name, spec.name) || name.endsWith(`/${spec.name}`) : like(last, spec.name) || (spec.name === "dockerfile" && last.startsWith("dockerfile.")); }
    case "action": return under(name, spec.name, "/") || (!spec.name.includes("/") && named(fact, name, spec.name));
    case "tf": return tfNamed(name, spec.name);
    case "go": return under(name, spec.name, "/");
    case "pypi": return under(dist(name), dist(spec.name), ".");
    case "crate": return like(dist(name), dist(spec.name));
    case "java": { // `org.json:json` brings org.json.JSONObject; `org.springframework:spring-webflux` not all of Spring
      const [group = "", artifact = ""] = spec.name.split(":");
      return under(name, group, ".") && (!artifact || !WIDE_GROUP.test(group) || artifact.split("-").filter((w) => !group.includes(w) && !/^(?:core|api|all|impl|clients?|boot|starter)$/.test(w)).every((w) => name.includes(w)));
    }
    case "nuget": case "hex": return under(name, spec.name, ".");
    case "maven": return mavenNamed(name, spec.name);
    case "php": return under(name.replace(/\//g, "\\"), spec.name.replace(/\//g, "\\"), "\\");
    default: return under(name, spec.name, "/");
  }
}
/** Kinds of a library, which can come back inside something else. */
const LIBRARY: ReadonlySet<string> = new Set(["pkg", "npm", "pypi", "composer", "maven", "gem", "crate", "nuget"]);
/** A package about a library that doesn't bring it: a lint rule against it, a way off it. */
const ABOUT = /(?:^|[-_.])(?:eslint|no|not|dont|without|from|to|vs|replace|migrate|migration|codemod|mock|fake)(?:[-_.]|$)/;
/** Part of every shell: Go's Echo or Ruby's `test` is not meant. */
const BUILTIN: ReadonlySet<string> = new Set(["echo", "test", "time", "set", "read", "wait", "source", "export", "exit", "cd", "printf", "true", "false", "eval", "exec", "command", "date", "find", "sort", "cut", "join", "split", "make", "install", "watch", "clear", "env"]);
const RUNS_AS = /^(?:cp|docker)-|-(?:server|stack|stack-server|cluster|sentinel|ha|broker|community|enterprise|oss)$/g;
/** Does the library come in by a side door: its own config file, a setting that switches it on,
 *  or a package made around it (`react-hotjar`, `Mvc.NewtonsoftJson`, the image `cp-kafka`)?
 *  The name has to be the whole last part, so `jest-dom` and `redis-exporter` bring nothing. */
function inside(spec: Spec, fact: Fact, name: string): boolean {
  if (fact.kind === "cmd" && BUILTIN.has(name)) return false;
  if (spec.name.startsWith("@") || spec.name === "npm") return false;
  const own = spec.name.split(/[/:\\]/).pop()!, flat = own.replace(/[^a-z0-9]/g, "");
  if (flat.length < 3) return false;
  if (fact.kind === "cmd") return name === own; // `prettier --write` runs the package of that name
  if (fact.kind === "setting") return dist(name) === dist(own) || name.replace(/\d+$/, "") === own;
  if (fact.kind === "file") {
    const last = name.slice(name.lastIndexOf("/") + 1), dot = `.${own}`;
    if (last === dot || last === `${dot}rc` || [`${dot}.`, `${dot}rc.`].some((s) => last.startsWith(s) && !last.slice(s.length).includes("."))) return true;
    return last.startsWith(`${own}.config.`) || (!name.includes("/") && [".yml", ".yaml", ".toml", ".ini", ".neon", ".json"].some((e) => last === own + e));
  }
  if (fact.kind === "image") return spec.kind === "pkg" && name.slice(name.lastIndexOf("/") + 1).replace(RUNS_AS, "") === own;
  if (flat.length < 5 || PLAIN.has(own) || HOMONYMS.has(own) || !["npm", "gem", "composer", "crate", "nuget", "maven", "pypi"].includes(fact.kind)) return false;
  if (spec.kind !== "pkg" && !(FAMILY[spec.kind] ?? [spec.kind]).includes(fact.kind)) return false;
  const part = name.split(/[/:]/).pop()!;
  if (ABOUT.test(part) || (fact.kind === "pypi" && !part.includes("-"))) return false;
  const bits = part.split(/[-_.]/);
  return bits.some((_, i) => i > 0 && bits.slice(i).join("") === flat);
}
const dist = (s: string): string => s.replace(/_/g, "-");

function mavenNamed(name: string, want: string): boolean {
  const [group = "", artifact = ""] = name.includes(":") ? name.split(":") : ["", name];
  if (want.includes(":")) return like(name, want);
  return (group !== "" && under(group, want, ".")) || like(artifact, want) || (!name.includes(":") && under(name, want, "."));
}
function tfNamed(name: string, want: string): boolean {
  if (want.includes("*") || want.includes("/")) return like(name, want) || name.startsWith(`${want}/`) || name.includes(`/${want}/`);
  return name === want || name.startsWith(`${want}_`) || name.split(/[/:]+/).some((seg) => seg === want || seg === `terraform-aws-${want}` || seg === `${want}.git`);
}

/** The same name, in whatever language or file it turns up: `redis` is npm `redis`, the image
 *  `redis:7`, Go `github.com/redis/go-redis` and Java `redis.clients`. */
function named(fact: Fact, name: string, want: string): boolean {
  if (want.includes("*")) return like(name, want) || like(dist(name), dist(want));
  const bare = /^[\w-]+$/.test(want);
  switch (fact.kind) {
    case "npm": return under(name, want, "/") || (bare && (name.startsWith(`@${want}/`) || name.startsWith(`${want}-`) || name.startsWith(`${want}.`)));
    case "pypi": return under(dist(name), dist(want), ".");
    case "go": { if (under(name, want, "/")) return true; if (!bare) return false; const seg = name.split("/"); return (seg[0]!.includes(".") && seg.slice(1, 3).some((s) => s.replace(/\.v\d+$/, "") === want || s === `go-${want}` || s === `${want}-go`)); }
    case "composer": return under(name, want, "/") || (bare && name.split("/").includes(want));
    case "php": { const n = name.split("\\"); return under(name, want.replace(/\//g, "\\"), "\\") || (bare && n[0] === want); }
    case "java": { if (under(name, want, ".")) return true; if (!bare) return false; const n = name.split("."); return n.length > 2 && (n[1] === want || (/^(?:apache|springframework|google|amazonaws|jetbrains|eclipse|github)$/.test(n[1]!) && n[2] === want)); }
    case "maven": { const [g = "", a = ""] = name.includes(":") ? name.split(":") : ["", name]; const own = g.split("."); return mavenNamed(name, want) || (bare && (a.startsWith(`${want}-`) || own[1] === want || (own.length > 2 && own.at(-1) === want))); }
    case "nuget": case "hex": return under(name, want, ".");
    case "gem": return name === want || dist(name) === dist(want) || name.startsWith(`${want}/`) || (bare && name.startsWith(`${want}-`));
    case "crate": return dist(name) === dist(want) || (bare && dist(name).startsWith(`${dist(want)}-`));
    case "pub": case "swift": return name === want || name.startsWith(`${want}/`) || (bare && name.startsWith(`${want}_`));
    case "c": return name.split("/")[0] === want || name === `${want}.h`;
    case "image": { const seg = name.split("/"); return name === want || (bare && (seg.at(-1) === want || (seg.length > 1 && seg.at(-2) === want))); }
    case "action": { const [owner = "", repo = ""] = name.split("/"); return under(name, want, "/") || (bare && (owner === want || [want, `${want}-action`, `setup-${want}`, `action-${want}`, `gh-${want}`, `install-${want}`].includes(repo))); }
    case "tf": return tfNamed(name, want);
    case "cmd": return name === want && !BUILTIN.has(name);
    case "chart": case "packagemanager": return name === want;
    case "sys": return name === want || (bare && name.startsWith(`${want}-`));
    default: return false; // a file or Kubernetes kind named like it says nothing
  }
}

// ---- reading the rejected option ---------------------------------------------------

/** Words that look like a name on their own but are no library anybody rejects by that word, or
 *  are part of a language's own library, where the import would be everywhere. */
const PLAIN = new Set(("a also outline about abstract access account action actions active actor actors adapter admin advisory agent aggregate ajax alert alias all always amd analysis annotation annotations any api apis app apps application approach archive array arrays assert assertions async atomic attribute audit auth authentication authorization auto automatic background backend backup base bash batch big binary block blocking blog bot both branch branches browser buffer build builds builtin bundle bus button bytes c cache caches caching call callback callbacks catalog central certificate chain channel channels char chat check checks child choice chunk class classes cli client clients clock cloud cluster code codegen collection collections column columns command commands comment comments common compiler complete component components composition concurrency conf config configs configuration connection connections console constant constants constraint constraints container containers content context contexts contract controller controllers convention cookie cookies copy core cors count counter coverage cpu cqrs crash cron cross css csv current custom daemon daily dashboard data database databases dataclass dataclasses date dates datetime debug decimal decorator decorators default defaults defer delete deploy deployment design desktop dev development device dict dictionary diff digest direct directory disable disk dispatch distributed dns do doc document documents docs domain dom dotenv double draft driver drivers dry dto dynamic each eager early edge editor either element email embedded empty encoding encryption endpoint endpoints engine enum enums environment error errors event events exception exceptions exec execution existing exit expires export exports expression extension external factory fallback false fast feature features fetch field fields file files filter fix flag flags flat float folder folders fork form format forms framework frontend full function functions gateway general generated generator generators generic generics getters git github global globals go goroutine goroutines graph grid group guard guards guid handler handlers hash header headers health helper helpers history hook hooks host hosting html http https hybrid icon id ids image images immutable implicit import imports in-memory index indexes info inheritance init inline inner input instance instances int integer integration interface interfaces internal io iterator java javascript job jobs join json key keys kind kotlin language layer layers layout lazy lib library limit line link linear linter list lists live loader local locale localization lock locks log logger logging logic login logs long loop loops macro macros mail main manager manual map maps mapper mapping markdown math memory menu merge message messages messaging metadata method methods metrics micro microfrontend microfrontends microservice microservices middleware migration migrations mixin mixins mobile mock mocks modal model models module modules monad monitoring monolith monorepo mount multi mutable mutex mvc mvp naming native nested network networking new nightly node none normal nosql notification null nullable number object objects observer offline offset old one online open operator optimistic option optional options os other override own package packages page pages pagination parallel parser partial partitioning password passwords path paths pattern patterns pdf per performance permission persistent pipeline pipelines plain platform plugin plugins pod pods pointer policy polling polymorphism pool pooling port ports private process processes production profile program project promise promises properties property protocol prototype provider providers proxy proxies public pull push python query querying queue queues quick random rate raw read reader reading readme rebase record records recursion recursive reducer ref reference reflection regex region registry relational relative release remote render rendering repo repos repository repositories request requests-per response rest result results retry retries return reverse review rich role roles root route router routers routes routing row rpc ruby rule rules runner runners runtime rust saga scalar schedule scheduled scheduler schema schemas scope script scripts sdk search secret secrets security select self separate sequence serial serialization server servers service services session sessions setter setters shadow shard sharding shared shell sidecar sidecars signal signals simple single singleton singletons site size slice snapshot snapshots soap-style socket sockets source space spec speed split spreadsheet sql ssr standard state stateful stateless static statistics status step storage store stored stream streaming streams strict string strings struct structs style styles subclass subdomain submodule submodules subprocess subscription suite swagger-only switch symbol sync synchronous syntax syslog system systems tab table tables tag tags target task tasks team template templates tenant terminal test testing tests text theme thread threading-model threads three throw time timeout timer timers timestamps timezone token tokens tool tools total trace tracing traffic transaction transactions transfer tree trigger triggers true trunk try tuple two type types typescript ui unicode union unique unit unit-tests universal update upload uploads url urls user users util utility utilities utils uuid uuids validation validator value values var variable variables vendor version versions video view views virtual volume volumes wait warning web webhook webhooks weekly widget window windows worker workers workflow workflows workspace workspaces wrapper wrappers write writer xml yaml zero zip nothing something everything anything status-quo bff ddd tdd bdd etl elt cdn dsl orm odm spa pwa vpn vm vms iac ide mfa sso oidc oauth oauth2 saml rbac abac utc gmt ssh ftp sftp tcp udp http2 http3 grpc-web-like json-schema css-modules in-house homegrown home-grown build-time run-time copy-paste hand-written handwritten hand-rolled off-the-shelf third-party open-source closed-source server-side client-side event-driven event-sourcing blue-green trunk-based long-lived short-lived multi-tenant single-tenant multi-region single-region read-only write-only top-level low-level high-level per-request per-user per-tenant key-value real-time realtime").split(" "));

const VERBS = /^(?:(?:keep(?:ing)?|continu\w+|stay(?:ing)?|stick(?:ing)?)\s+(?:on\s+|with\s+|to\s+)?(?:using\s+)?|(?:us(?:e|ing)|adopt(?:ing)?|add(?:ing)?|introduc\w+|pull(?:ing)?\s+in|bring(?:ing)?\s+in|install(?:ing)?|try(?:ing)?|go(?:ing)?\s+(?:with|for)|rely(?:ing)?\s+on|depend(?:ing)?\s+on|run(?:ning)?(?:\s+on)?|deploy(?:ing)?|host(?:ing)?|pick(?:ing)?|choos\w+|import(?:ing)?|considered?|evaluated?|switch(?:ing)?\s+to|mov(?:e|ing)\s+to|migrat(?:e|ing)\s+to|build(?:ing)?\s+on|set(?:ting)?\s+up|spin(?:ning)?\s+up|writ(?:e|ing)|call(?:ing)?|plain|a|an|the|another|full|self-hosted|managed|hosted|standalone|vanilla|pure|just|only|simply|something\s+like)\s+)/i;
/** The option is about doing without the thing, changing it, or building one ourselves: naming it
 *  is no sign that using it was rejected. */
const REFUSAL = /^(?:not|no|don'?t|do not|never|stop\w*|avoid\w*|remov\w+|drop(?!down|box)\w*|delet\w+|ban\w*|without|disabl\w+|get(?:ting)? rid|(?:mov|migrat|switch)\w*\s+(?:away|off))(?![\w-])/i;
const REWORK = /^(?:upgrad\w+|downgrad\w+|updat\w+|bump\w*|pin(?:ning|ned)?|patch\w*|fork\w*|wrap\w*|extend\w*|vendor\w*|configur\w+|tun(?:e|ing)|fix\w*|refactor\w*|renam\w+|split\w*|limit\w*)(?![\w-])/i;
const OWN_BUILD = /(?:^|\s)(?:our own|my own|its own|own|custom(?:-built)?|hand-?written|hand[- ]?rolled|home-?grown|in-house|from scratch|bespoke|thin wrapper|(?:small|shared|common)?\s*wrapper|clone of|alternative to|replacement for|abstraction over|adapter for)(?=\s|$)/i;
/** Where the option ends and its reason, or what it was compared with, begins. */
const REASON = /\s+[-–—]+\s+|\s*[;–—]\s*|:\s+|\.(?=\s+\S)|\.\s*$|\s*,\s*(?=(?:it|its|it's|we|they|which|because|since|as|but|so|too|not|no|would|does|doesn't|needs?|adds?|has|is|was|were|and\s+(?:it|we|the))\b)|\s+(?=(?:because|since|as\s+(?:it|they|we)|but|so\s+that|due\s+to|given|until|unless|if|when|while|where|which|that|is|was|were|are|would|will|needs?|adds?|makes?|brings?|costs?|requires?|gave|had|has|have|does|doesn't|can't|cannot|couldn't|won't)\s)|\s+(?=(?:כי|מפני|משום|בגלל)(?:\s|$))/i;
const COMPARED = /[\s(]+(?:instead\s+of|rather\s+than|in\s+place\s+of|on\s+top\s+of|as\s+opposed\s+to|over(?!\s+(?:http|https|tcp|udp|the\s+wire)\b)|versus|vs\.?|compared\s+(?:to|with)|around|alongside|next\s+to|besides|behind|under|against|without|before|after|במקום|לצד|ליד)(?=\s|$)|\s*[,(]\s*not\s+/i;
/** The name of a thing served, not used: "a dashboard for Kafka". */
const SERVES = /\s+(?:for|of|from|per|between|inside|within|across|until|during|at)\s+/i;
const LIST = /\s*(?:,|\/(?=\s)|(?<=\s)\/|\||\+|&|\s(?:and|or|plus|with|via|using|through|on|in|to|by|like|e\.g\.|such as|ו|או)\s)\s*/i;

const clean = (t: string): string => t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|["“”]/g, "").replace(/\s+/g, " ").trim()
  .replace(/^(?:option\s+\w+|alternative\s+\w+|rejected|considered|ruled out|\d+|[a-z])\s*[.:)]\s+/i, "").replace(/^rejected\s+/i, "");
const token = (t: string): string => t.replace(/^[`'(\[]+|[`')\],.:;!?]+$/g, "").replace(/['’]s$/, "").replace(/(?<=\w)-(?:encrypted|based|backed|managed|style|powered|driven)$/i, "");
/** Hebrew writes "in", "to", "the" onto the word: ב-dayjs. */
const unprefix = (t: string): string => t.replace(/^[֐-׿]+-(?=[A-Za-z@])/, "");
const wordsOf = (t: string): string[] => t.replace(/,(?=\s|$)/g, " , ").split(/\s+/).map((w) => (JOINS.test(w) ? w : token(unprefix(w)))).filter(Boolean);
/** What stands between the entries of a list. */
const JOINS = /^(?:[,/+&|]|and|or|plus|with|via|using|ו|או)$/i;

interface Found { entry?: NameEntry; name: string; at: number; words: number }
/** Listed names in these words, the longest first at each place. */
function listed(words: readonly string[]): Found[] {
  const out: Found[] = [];
  for (let i = 0; i < words.length;) {
    let hit: Found | null = null;
    for (let n = Math.min(longestName(), words.length - i); n > 0 && !hit; n--) {
      const name = words.slice(i, i + n).join(" ").toLowerCase();
      const entry = libraryNamed(name) ?? (n === 1 && name.endsWith(".js") ? libraryNamed(name.slice(0, -3)) : undefined);
      if (name === "apache" && /^[A-Z]/.test(words[i + 1] ?? "")) continue; // Apache HttpClient is not the web server
      if (entry && !homonym(words, i, n)) hit = { entry, name, at: i, words: n };
    }
    if (!hit && words[i]!.includes("/") && !/^[@.]|\.\w+\//.test(words[i]!)) {
      for (const part of words[i]!.split("/")) { const entry = libraryNamed(part.toLowerCase()); if (entry) out.push({ entry, name: part.toLowerCase(), at: i, words: 1 }); }
    }
    if (hit) out.push(hit);
    i += hit?.words ?? 1;
  }
  return out;
}
/** Names that are also ordinary words: only read as the tool when written as a name. */
const HOMONYMS = new Set("got debug warp just make black next relay echo chi wire rocket clap puma sequel solid turbo atlas goose ent fx drone chef puppet salt sam lambda helm envoy flux argo consul vault nomad packer spark dask motor less emotion angular compose supervisor heritage agenda standard carbon twig blade pest guard swarm hapi sharp realm expo devise express requests attrs nose tox fly apollo aurora snowflake prefect temporal kong caddy yarn bun uv ava chai enzyme immer reactor dagger wire unicorn oban quartz stimulus astro remix electron rest pony huey viper cobra zap gin fiber iris beam pulsar nats serverless apache maven sinon karma ember mustache pug jade parcel buffalo sass gulp grunt babel nox luigi rq got ky joi moment underscore blade doctrine".split(" "));
function homonym(words: readonly string[], i: number, n: number): boolean {
  if (n > 1 || !HOMONYMS.has(words[i]!.toLowerCase())) return false;
  if (i === 0 && words.length > 2 && /^[a-z]{2,}$/.test(words[1]!) && !JOINS.test(words[1]!)) return true; // "Make all names …"
  if (words.length === 1 || i === 0 || JOINS.test(words[i - 1]!)) return false; // the option, or an entry of it, starts with it
  return words[i] === words[i]!.toLowerCase(); // "Vault" and "Got" are names; "vault" may not be
}

const NEGATORS = /^(?:not|no|never|without|instead|than|over|dropp?(?:ed|ing)?|drops|remov\w+|replac\w+|retir\w+|avoid\w*|away|off|from|ban\w*|stop\w*|reject\w*|deprecat\w*|ditch\w*|rid|versus|vs|against|beats|don't|isn't|aren't|ו?(?:במקום|בלי|לא|ללא))$/i;
/** "Guzzle and raw curl calls are out": turned down after the name. */
const TURNED_DOWN = /^(?:(?:is|are|was|were|stays?|has|have)\s+(?:been\s+)?(?:now\s+|also\s+)?(?:out|not|no|never|gone|banned|forbidden|rejected|dropped|removed|retired|ruled|excluded|deprecated)|isn't|aren't|wasn't|(?:must|may|should|will|can)\s+not)(?![\w-])/i;
const PICKED = /^(?:us(?:e|es|ing)|adopt(?:s|ed|ing)?|need(?:s|ed)?|requires?|chose|chosen|pick(?:ed|s)?|keep(?:s|ing)?|kept|on|via|by|through)$/i;
/** What the decision chose, by name: named in its title or text, and not as what it turns down.
 *  The text after its first sentence often tells why something else was not chosen ("Prisma was
 *  pleasant to write but…"), so there a name that a rejected option has too needs to be picked. */
export function chosenNames(d: Pick<Decision, "title" | "decision"> & Partial<Pick<Decision, "alternatives_rejected">>): { entries: Set<NameEntry>; words: Set<string>; text: string } {
  const entries = new Set<NameEntry>(), words = new Set<string>();
  const kept: string[] = [];
  const turned = new Set((d.alternatives_rejected ?? []).flatMap((a) => wordsOf(clean(a)).map((w) => w.toLowerCase())));
  const decided = clean(d.decision ?? ""), lead = /^.*?[.!?](?=\s|$)/.exec(decided)?.[0] ?? decided;
  const clauses = (t: string, first: boolean): Array<{ clause: string; first: boolean }> => t.split(/[.;:!?](?=\s|$)|\s[-–—]\s|[()]/).map((clause) => ({ clause, first }));
  for (const { clause, first } of [...clauses(`${clean(d.title ?? "")}. ${lead}`, true), ...clauses(decided.slice(lead.length), false)]) {
    const ws = clause.split(/\s+/).filter(Boolean);
    const told = (i: number): boolean => turned.has(token(unprefix(ws[i]!)).toLowerCase()) && (/^(?:used|had)$/i.test(ws[i - 1] ?? "") || TURNED_DOWN.test(ws.slice(i + 1).join(" ").replace(/^(?:(?:and|or|,|\/)\s+(?:\S+\s+){1,4}?)*(?=(?:is|are|was|were|isn't|aren't)\s)/i, ""))
      || (!first && !ws.slice(Math.max(0, i - 2), i).some((w) => PICKED.test(token(w)))));
    const negated = ws.map((_, i) => told(i) || ws.slice(Math.max(0, i - 4), i).some((w, k, before) => NEGATORS.test(token(w)) && !before.slice(k + 1).some((x, j) => /,$/.test(x) || /^(?:to|with|by|and|but|use|using)$/i.test(x) && !(j === 0 && /^us/i.test(x)) && /^(?:from|replac\w+|remov\w+|dropp?\w*|not|no)$/i.test(token(w)))));
    const plain = ws.map((w) => token(unprefix(w)));
    for (const f of listed(plain)) if (!negated[f.at]) entries.add(f.entry!);
    plain.forEach((w, i) => { if (!negated[i] && w) words.add(w.toLowerCase()); });
    kept.push(plain.filter((_, i) => !negated[i]).join(" "));
  }
  return { entries, words, text: kept.join(". ") };
}

const names = (e: NameEntry): string[] => e.names.filter((n) => !n.includes(" "));
const toSpec = (n: string): string => (parseSpec(n) ? n : `pkg:${n}`);
const specsOf = (e: NameEntry): string[] => [...names(e), ...e.also].map(toSpec);

/** The part of the rejected option that says what it is. */
function subjects(alternative: string): { subject: string; examples: string } {
  const text = clean(alternative);
  const swap = /\b(?:replac(?:e|ing)\s+.+?\s+(?:with|by)|(?:mov|migrat|switch)(?:e|ing)?\s+from\s+.+?\s+to)\s+(.+)$/i.exec(text);
  const parts = (swap ? swap[1]! : text).split(REASON).map((p) => p?.trim()).filter(Boolean) as string[];
  let subject = (parts[0] ?? "").split(COMPARED)[0]!;
  const paren = /\(([^)]*)\)/.exec(subject);
  const examples = paren && paren[1]!.split(/,|\/|\bor\b|\band\b|\be\.g\.|\blike\b/).every((p) => { const w = wordsOf(p); return !w.length || (w.length <= 2 && (listed(w).length > 0 || /[`]|\w_\w/.test(p))); }) ? paren[1]! : "";
  subject = subject.replace(/\([^)]*\)?/g, " ").replace(/\s+/g, " ").trim();
  // "Queue: RabbitMQ" names the option after its label.
  if (parts[1] && !listed(wordsOf(subject)).length && wordsOf(subject).length <= 3 && /^\S[^:]*:\s/.test(text) && listed(wordsOf(parts[1]).slice(0, 3)).some((f) => f.at === 0)) subject = parts[1].split(COMPARED)[0]!;
  return { subject, examples };
}

const IMAGES = /\b(?:server|docker|container|base)?\s*images?$/i;
const stripped = (s: string): string => { for (let was = ""; was !== s;) { was = s; s = s.replace(VERBS, ""); } return s.trim(); };

/** Files an option names that are there for nothing else: "asdf (.tool-versions)", "Task (Taskfile.yml)",
 *  "notebooks (.ipynb)". Not `index.ts` or `config.yml`, which everybody has. */
function filesNamed(alternative: string): string[] {
  const out: string[] = [];
  for (const m of alternative.matchAll(/(?:^|[\s(`"',/])(\.[a-z][\w-]{2,}(?:\.\w+)?)(?=$|[\s)`"',.;:])/g)) {
    const end = /^\.(ipynb|mdx|cjs|scss|sass|less|coffee|jsp|haml|pug|ejs|hbs|proto|tfstate|pem)$/.exec(m[1]!);
    if (end) out.push(`*.${end[1]}`);
    else if (/^\.(?:[a-z][\w-]*rc|[\w-]+-versions?|[\w-]+file|[\w-]+ignore|env)(?:\.\w+)?$/.test(m[1]!)) out.push(m[1]!);
  }
  const given = /\(\s*`?([\w-]+\.(?:ya?ml|toml|json|js|ts|cjs|mjs|xml|ini|cfg|rb|py))`?\s*\)/.exec(alternative)?.[1];
  if (given && !/^(?:index|main|app|config|settings|package|tsconfig|setup|server|client|values|chart|pom|types?|utils?|constants|global|styles?|theme|routes?|schema|composer|pyproject|manifest|docker-compose|compose)\./i.test(given)) out.push(given.toLowerCase());
  return out;
}

/** Images an option names with their tag: `node:22-alpine`. Not `node:fs` or `npm:redis`. */
const imagesNamed = (subject: string): string[] => [...subject.matchAll(/(?:^|[\s(`"',])((?:[\w.-]+(?::\d+)?\/)*[\w.-]+:\w[\w.-]*\w)(?=$|[\s)`"',;:])/g)].map((m) => imageFact(m[1]!)).filter((f): f is Fact => !!f?.qual
  && /\d|^(?:latest|stable|edge|lts|alpine|slim|bookworm|bullseye|buster|trixie|jammy|noble)\b/.test(f.qual) && (OFFICIAL.test(f.name) || (f.name.includes("/") && !/\.\w{1,5}$/.test(f.name)))).map((f) => `${f.name}:${f.qual}`);

/** What would bring this rejected option back, read from its own words; null when Hunch can't tell. */
export function draftTripwire(alternative: string, d: Pick<Decision, "title" | "decision" | "related_files"> & Partial<Pick<Decision, "alternatives_rejected">>): RejectedTripwire | null {
  const { subject, examples } = subjects(alternative);
  if (!subject && !examples) return null;
  let read: ReturnType<typeof chosenNames> | undefined;
  const chosen = { get entries() { return (read ??= chosenNames(d)).entries; }, get words() { return (read ??= chosenNames(d)).words; }, get text() { return (read ??= chosenNames(d)).text; } };
  const deps = new Set<string>(), symbols = new Set<string>(), patterns = new Set<string>(), scope = new Set<string>();
  const areas = areaOf(d.related_files);
  const bare = stripped(subject);
  const refused = REFUSAL.test(subject);
  if (!refused && !REWORK.test(subject)) for (const f of filesNamed(alternative)) if (!chosen.text.includes(f.replace(/^\*/, ""))) deps.add(`file:${f}`);

  if (!refused && !REWORK.test(subject)) for (const i of imagesNamed(subject)) if (!chosen.words.has(i)) deps.add(`image:${i}`);

  let idiomatic = false;
  const ways: RegExp[] = [];
  if (!refused) for (const i of IDIOMS) {
    if (!i.when.test(subject) || i.when.test(chosen.text)) continue;
    idiomatic = true;
    ways.push(i.when);
    if (i.patterns) {
      const where = i.where ?? areas.map((a) => (i.in && a.endsWith("/**") ? `${a}/*.${i.in.includes(",") ? `{${i.in}}` : i.in}` : a));
      if (!where.length) continue; // a way of writing is rejected somewhere, and nobody said where
      where.forEach((w) => scope.add(w));
      i.patterns.forEach((p) => patterns.add(p));
    }
    i.deps?.forEach((x) => deps.add(x));
  }

  if (!refused && !REWORK.test(subject) && !OWN_BUILD.test(subject)) {
    // "Kafka for events, SNS for fan-out": what each serves is not what is rejected.
    const served = bare.split(/,\s+/).map((p) => stripped(p).split(SERVES)[0]!).filter((p, i) => i === 0 || listed(wordsOf(p)).some((f) => f.at === 0) || wordsOf(p).length === 1).join(" , ");
    const words = wordsOf(served);
    let found = [...listed(words), ...listed(wordsOf(examples))];
    if (found.some((f) => f.entry!.names.length)) found = found.filter((f) => f.entry!.names.length); // "SQLAlchemy ORM" is one ORM, not every ORM
    const rest = found.reduce((s, f) => s.replace(new RegExp(`(^|\\s)[\`]?${escape(f.name)}[\`]?(?=$|[\\s,/+])`, "i"), " "), ` ${served} `).replace(/\b(?:and|or|with|directly|everywhere|itself|library|framework|only|both|classic|workspaces?|ו|או)\b|[\s,/+&]/gi, "");
    for (const f of found) {
      const e = f.entry!;
      if (chosen.entries.has(e) || names(e).some((n) => chosen.words.has(n))) continue;
      if (e.inPassing && rest) continue;
      // "Laravel facades": the way of using it is rejected, not Laravel.
      if (idiomatic && served.split(LIST).some((p) => p && listed(wordsOf(p)).some((x) => x.entry === e) && ways.some((w) => w.test(p)) && !ways.some((w) => w.test(f.name)))) continue;
      // "Redis server images": the server is rejected, not the client library.
      (IMAGES.test(bare) ? specsOf(e).filter((s) => /^(?:pkg|image|chart|tf|sys):[^/]*$/.test(s)).map((s) => s.replace(/^pkg:/, "image:")) : specsOf(e)).forEach((s) => deps.add(s));
    }
    // A name nobody listed: `typedi`, "knip", @acme/logger.
    if (!idiomatic) for (const part of [...served.split(LIST), ...(examples ? examples.split(LIST) : [])]) {
      const raw = part?.trim();
      if (!raw || found.some((f) => raw.toLowerCase().includes(f.name))) continue;
      const own = stripped(raw).replace(/\s+(?:library|package|crate|gem|module|sdk|directly|everywhere)$/i, "");
      const quoted = /^`([^`]+)`$/.exec(own)?.[1];
      const n = token(unprefix(quoted ?? own));
      const couple = /^([A-Z][a-z]\w+) ([A-Z]\w+)$/.exec(n);
      if (couple && served.trim() === raw && !couple.slice(1).every((w) => PLAIN.has(w!.toLowerCase())) && !couple.slice(1).some((w) => chosen.words.has(w!.toLowerCase()))) { const [a, b] = [couple[1]!.toLowerCase(), couple[2]!.toLowerCase()]; deps.add(`pkg:${a}-${b}`); deps.add(`pkg:${a}${b}`); continue; }
      if (/\s/.test(n) || !unlistedName(n, !!quoted, served.trim() === raw || (found.length > 0 && served.split(LIST).every((p) => !/\s/.test(p.trim()))))) continue;
      const low = n.toLowerCase().replace(/(?<=\w)\.js$/, "");
      if (chosen.words.has(low) || chosen.words.has(n.toLowerCase()) || [...chosen.words].some((w) => low.length > 3 && w.includes(low))) continue;
      // `fetchHelper` and `convert_to_local_time` are identifiers, not packages.
      if (quoted && /^[a-z]\w*[A-Z]\w*$|^[A-Z]\w*[a-z]\w*[A-Z]\w*$|^\w+_\w+_\w+$/.test(n)) { if (areas.length) { symbols.add(n); areas.forEach((a) => scope.add(a)); } continue; }
      deps.add(`pkg:${low}`);
    }
  }

  if (!refused && !idiomatic) {
    // Code in backticks says it outright: `--no-verify`, `SELECT … FOR UPDATE`, `fetch`.
    const code = [...(subject + " " + examples).matchAll(/`([^`]+)`/g)].map((m) => m[1]!.trim()).filter((c) => !chosen.text.includes(c));
    // `time.sleep` and mysqli_* are code without the backticks too.
    if (!code.length) for (const w of wordsOf(bare)) if (/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+(?:\(\))?$/.test(w) && w.length > 6 && !/\.(?:js|io|net|ai|dev|com|org|py|go|rb|ts|sh|md|json|ya?ml|toml|sql|txt|env)$/i.test(w) && !chosen.words.has(w.toLowerCase())) code.push(w);
    for (const c of code) {
      if (/^--[a-z][\w-]+(?:=\S+)?$/.test(c)) { patterns.add(`(?:^|\\s)${escape(c)}(?![\\w-])`); scope.add("**"); }
      else if (/^[a-z]\w{2,}_\*$/.test(c) && areas.length) { patterns.add(`(?<![\\w$>.])${escape(c.slice(0, -1))}\\w+\\s*\\(`); areas.forEach((a) => scope.add(a)); }
      else if (/^[A-Za-z_$][\w$]*(?:\(\))?$/.test(c) && !deps.size && areas.length) {
        const id = c.replace(/\(\)$/, "");
        if (checkableSymbol(id)) { symbols.add(id); areas.forEach((a) => scope.add(a)); }
      } else if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+(?:\(\))?$/.test(c) && !deps.size && areas.length && !libraryNamed(c.toLowerCase())) { const id = c.replace(/\(\)$/, ""), py = /^([a-z_]\w*)\.([a-z_]\w*)$/.exec(id); patterns.add(`(?<![\\w$.])${escape(id)}\\b`); if (py) patterns.add(`^\\s*from\\s+${py[1]}\\s+import\\b.*\\b${py[2]}\\b`); areas.forEach((a) => scope.add(a)); }
    }
  }
  if (!deps.size && !symbols.size && !patterns.size) return null;
  return {
    alternative, scope: [...scope],
    forbids: { deps: [...deps], symbols: [...symbols], patterns: [...patterns] },
    provenance: { source: "llm_draft", confidence: 0.5, evidence: [] },
  };
}

/** Is this one word the name of something a project pulls in? */
function unlistedName(n: string, quoted: boolean, alone: boolean): boolean {
  if (n.length < 3 || !/^@?[A-Za-z][\w.@/-]*$/.test(n) || PLAIN.has(n.toLowerCase()) || (!quoted && CODEY.has(n.toLowerCase()))) return false;
  if (/\.(?:tsx?|jsx?|py|go|rb|php|java|md|ya?ml|json|sql|sh|toml|cfg|ini|txt|html|css)$/i.test(n) || /\/$/.test(n)) return false;
  if (/^@[\w-]+\/[\w.-]+$/.test(n) || /^(?:github\.com|golang\.org|gopkg\.in)\//.test(n)) return true;
  if (/^[\w-]+\/[\w-]+$/.test(n)) return quoted || /^[a-z][\w-]*\/[a-z][\w-]*$/.test(n) && !n.split("/").every((p) => PLAIN.has(p)) && n.includes("-");
  if (/^(?:window|document|console|process|os|sys|math|json|object|array|time|system|self|this)\./i.test(n)) return false;
  if (/^\w+\.\w+$/.test(n) && !/\.(?:js|io|net|ai|dev|py)$/i.test(n)) return false; // user.home
  if (/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(n)) return true;
  if (quoted) return /^[a-z][a-z0-9]*(?:[-._][a-z0-9]+)*$/.test(n) && (n.includes("-") || !CODEY.has(n));
  // Alone, or shaped like a name (typedi is only a name when nothing else is said).
  if (alone) return !/(?:ing|tion|tions|ment|ments|ness|ity|ities|ism|ance|ence|ship|able|ible|ful|less|ous|ive|ward|wise|ically|ly)$/i.test(n) && !/^[A-Z]{2,5}s?$/.test(n);
  return false;
}
/** Quoted lone words that are code, not packages. */
const CODEY = new Set("fetch any null undefined void this self super static final private public protected const let var async await goto unsafe unwrap panic defer select switch print require import export default eval exec with global class enum interface abstract sealed virtual new delete typeof instanceof yield lambda pass assert true false nil none some ok err error string number object".split(" "));
/** A language's own words and names used everywhere say nothing about one approach. */
export const checkableSymbol = (s: string): boolean =>
  s.length > 2 && (!CODEY.has(s) || s === "fetch" || s === "unwrap" || s === "panic") && !COMMON_IDS.has(s);
const COMMON_IDS = new Set("get set data value values key keys name id ids item items list map user users type types index result results props state config options args params event events node file files path url text count length size status message date time day week month year main init run start stop open close read write add remove update create find filter sort push pop app server client request response req res ctx context session token public private internal logger log and not for the of int str bool float char byte long short double string package namespace using static return while break continue try catch throw throws raise except finally else elif then end begin def func function struct trait impl type module include extends implements override readonly get_ set_".split(" "));

/** The folders a decision is about. A file at the top of the repository stands for itself. */
export function areaOf(files: readonly string[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    if (/[*?{]/.test(f)) { out.add(f); continue; }
    const i = f.lastIndexOf("/");
    if (/^(?:docs?|adrs?|decisions)\//i.test(f) || /\.(?:md|mdx|rst|txt|adoc)$/i.test(f)) continue; // the text that tells it, not the code it is about
    out.add(i > 0 ? `${f.slice(0, i)}/**` : f);
  }
  return [...out];
}
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---- the tripwires of a record -------------------------------------------------------

export const isEmpty = (f: Forbidden): boolean => !f.deps.length && !f.symbols.length && !f.patterns.length;
/** A draft an earlier version stored: read from the words then, so it is read again now. */
const machineDraft = (tw: RejectedTripwire): boolean => tw.provenance.source === "llm_draft" && tw.provenance.confidence === 0.5 && !tw.provenance.evidence.length;
const same = (a: string, b: string): boolean => a.trim() === b.trim();

const drafts = new Map<string, RejectedTripwire | null>();
function cachedDraft(alternative: string, d: Told): RejectedTripwire | null {
  const key = [alternative, d.title, d.decision, ...d.related_files, "", ...d.alternatives_rejected].join("\0");
  let tw = drafts.get(key);
  if (tw === undefined) {
    if (drafts.size > 5000) drafts.clear();
    drafts.set(key, (tw = draftTripwire(alternative, d)));
  }
  return tw;
}

/** Could a draft of this option have anything to say about a change? Reading an option properly
 *  takes a while, and with a thousand decisions nearly none is about the change at hand. */
export function draftGate(facts: readonly Fact[], files: readonly string[]): (alternative: string, d: Told) => boolean {
  const pieces = [...new Set(facts.flatMap((f) => `${f.name} ${f.qual ?? ""}`.toLowerCase().split(/[^a-z0-9]+/)).filter((p) => p.length > 2))];
  const ways = IDIOMS.filter((i) => (facts.length > 0 && i.deps) || i.where?.some((g) => files.some((f) => pathMatchesGlob(f, g))));
  const about = new Map<NameEntry, boolean>();
  const mayName = (e: NameEntry): boolean => {
    let yes = about.get(e);
    if (yes === undefined) about.set(e, (yes = specsOf(e).some((s) => { const spec = parseSpec(s)!; return facts.some((f) => factMatches(spec, f)); })));
    return yes;
  };
  const near = (related: string): boolean => {
    if (/[*?{]/.test(related)) return files.some((f) => pathMatchesGlob(f, related));
    const at = related.lastIndexOf("/");
    return files.some((f) => (at > 0 ? f.startsWith(related.slice(0, at + 1)) : f === related));
  };
  return (alternative, d) => {
    if (d.related_files.some(near) || alternative.includes("`--")) return true;
    const low = alternative.toLowerCase();
    if (pieces.some((p) => low.includes(p)) || ways.some((i) => i.when.test(alternative))) return true;
    return facts.length > 0 && listedIn(alternative).some(mayName);
  };
}
const listedNames = new Map<string, NameEntry[]>();
function listedIn(text: string): NameEntry[] {
  let l = listedNames.get(text);
  if (!l) {
    if (listedNames.size > 5000) listedNames.clear();
    listedNames.set(text, (l = listed(wordsOf(clean(text).replace(/[():]/g, " "))).map((f) => f.entry!)));
  }
  return l;
}

/** Every tripwire in force for a decision: what a person signed, what the assistant gave for an
 *  option that is still rejected, and for the other options a draft from their own words (`gate`:
 *  only where it can matter). */
export function tripwiresOf(d: Told, gate?: (alternative: string, d: Told) => boolean): RejectedTripwire[] {
  const stored = (d.rejected_tripwires ?? []).filter((tw) => isHumanConfirmed(tw.provenance.source) ? !isEmpty(tw.forbids) : !machineDraft(tw) && !isEmpty(tw.forbids) && (d.alternatives_rejected.length === 0 || d.alternatives_rejected.some((a) => same(a, tw.alternative)))).map((tw) => (isHumanConfirmed(tw.provenance.source) ? tw : reread(tw)));
  const out = [...stored];
  for (const a of d.alternatives_rejected) {
    const signed = stored.some((tw) => same(tw.alternative, a) && isHumanConfirmed(tw.provenance.source));
    if (signed || (gate && !gate(a, d))) continue;
    const tw = cachedDraft(a, d), at = stored.findIndex((x) => same(x.alternative, a));
    if (at >= 0 && stored[at]!.forbids.patterns.length) {
      const words = chosenNames(d).words, named = stored[at]!.forbids.patterns.flatMap(packagesIn).filter((n) => !words.has(n.toLowerCase())).map((n) => `pkg:${n}`);
      if (named.length) out[at] = stored[at] = { ...stored[at]!, forbids: { ...stored[at]!.forbids, deps: [...new Set([...stored[at]!.forbids.deps, ...named])] } };
    }
    if (tw) { if (at < 0) out.push(tw); else out[at] = joined(stored[at]!, tw); }
  }
  return out;
}
/** The names of a family of which the option turns down one part only. */
function onePartOf(alternative: string): Set<string> {
  const words = clean(alternative.replace(/\([^)]*\)/g, " , ")).split(/\s+/), out = new Set<string>();
  for (const f of listed(words.map((w) => token(w)))) {
    const last = words[f.at + f.words - 1] ?? "", next = words[f.at + f.words] ?? "";
    const owned = /['’]s$/.test(last) && !!next;
    if (/[,;:.)]$/.test(last) || !(owned || PART.test(next) || /^built$|^bundled$|^embedded$/.test(next))) continue;
    specsOf(f.entry!).forEach((s) => out.add(s));
  }
  return out;
}
const PART = /^(?:streams?|pub\/?sub|modules?|plugins?|extensions?|operators?|connect|triggers?|macros?|helpers?|mixins?|facades?|signals?|hooks?|replay|collections?|scripts?|scripting|dashboards?|ui|console|studio|cloud|enterprise|actors?|workflows?|layers?)[,;.]?$/i;

/** What the assistant gave and what the option's own words say, together: either may name what the
 *  other left out. The draft's identifiers and patterns only where none were given. */
function joined(given: RejectedTripwire, wide: RejectedTripwire): RejectedTripwire {
  // "Laravel Octane", given as `laravel/octane`: all of Laravel is not meant.
  const makers = new Set(given.forbids.deps.map(parseSpec).flatMap((s) => (s && /^[a-z][\w-]*\/[\w-]/.test(s.name) && new RegExp(`\\b${escape(s.name.split("/")[0]!)}\\s+\\S`, "i").test(given.alternative) ? [s.name.split("/")[0]!] : [])));
  const all = makers.size ? new Set([...makers].flatMap((m) => { const e = libraryNamed(m); return e ? specsOf(e) : [`pkg:${m}`, `pkg:${m}/*`]; })) : null;
  // "Redis streams", "Guava's CacheBuilder", "the Kubernetes built into Docker Desktop": one part of
  // it, and what was given says which. The files the option names count all the same.
  const part = onePartOf(given.alternative);
  const draft = all || part.size ? { ...wide, forbids: { ...wide.forbids, deps: wide.forbids.deps.filter((x) => !all?.has(x) && !part.has(x)) } } : wide;
  const code = given.forbids.symbols.length || given.forbids.patterns.length ? given : draft;
  // What everybody means by the words holds too: the assistant thought of `curl … | bash`, not of `bash <(curl …)`.
  if (code === given && given.forbids.patterns.length && draft.forbids.patterns.length && draft.scope.every((g) => g.startsWith("**/") || g.startsWith("."))) return { ...given, scope: given.scope.length ? [...new Set([...given.scope, ...draft.scope])] : [], forbids: { ...given.forbids, deps: [...new Set([...given.forbids.deps, ...draft.forbids.deps])], patterns: [...new Set([...given.forbids.patterns, ...draft.forbids.patterns])] } };
  return { ...given, scope: code.scope, forbids: { deps: [...new Set([...given.forbids.deps, ...draft.forbids.deps])], symbols: code.forbids.symbols, patterns: code.forbids.patterns } };
}
/** The rejected options nothing can be checked for. */
export function uncheckable(d: Told): string[] {
  const tws = tripwiresOf(d);
  return d.alternatives_rejected.filter((a) => !tws.some((tw) => same(tw.alternative, a)));
}

// ---- what the assistant gives ----------------------------------------------------------

/** A folder, a glob, or a file by its name (`Dockerfile`, `Gemfile`), wherever it is. */
const scopeOf = (s: string): string => /[*]|\.\w+$/.test(s) ? s : /^[A-Z][a-z]*file$/.test(s) ? `**/${s}*` : `${s.replace(/\/$/, "")}/**`;

/** The packages a line pattern spells out (`github\.com/spf13/viper`, `org\.powermock`). A package
 *  is a package wherever it is brought in: a manifest, an import, another folder. */
function packagesIn(pattern: string): string[] {
  // `^\s*(import|from) argparse\b`: a module is a module in every folder.
  const py = /^\^?(?:\\s\*)?\(\??:?(?:import\|from|from\|import)\)(?:\\s\+| )([a-z_]\w*)(?:\\b)?$/.exec(pattern);
  if (py) return [py[1]!];
  return pattern.replace(/\\([./@-])/g, "$1").split(/[|()]/).map((p) => p.replace(/\\[bs][*+]?|\[["'\]+[\]]|["'^$]/g, " ").trim().split(/\s+/).at(-1)!.replace(/[/.]+$/, ""))
    .filter((p) => /^(?:@[a-z][\w-]*\/[\w./-]+|[a-z][\w-]*\.(?:com|org|io|in|dev|net|sh)(?:\/[\w.-]+)*|(?:com|org|net|io|dev)\.[a-z]\w*(?:\.\w+)*)$/i.test(p) && !/^(?:(?:github|gitlab|bitbucket)\.(?:com|org)|docker\.io|(?:ghcr|quay|gcr)\.io|index\.docker\.io)$/i.test(p));
}

/** `^eval in src/formula src/reports/columns.ts`: a pattern with the places it was given for. Folders
 *  parted by spaces count like those parted by commas, and a second pattern is a second one. */
function placed(text: string): Array<{ pattern: string; scope: string[] }> {
  return text.split(/\s+pattern:\s*/).filter(Boolean).map((part) => {
    const where = /\s+in\s+((?:[\w@.*{}/-]+(?:\s*,\s*|\s+|$))+)$/.exec(part);
    const said = where?.[1]!.split(/[\s,]+/).filter(Boolean) ?? [];
    const plain = said.length > 0 && said.every((s) => said.length === 1 || /[/*]|\.\w+$/.test(s));
    const safe = plain ? said.map((s) => safeRepoScope(toPosixTarget(s))) : [];
    return safe.length && safe.every(Boolean) ? { pattern: part.slice(0, where!.index), scope: (safe as string[]).map(scopeOf) } : { pattern: part, scope: [] };
  });
}
const UNREAD = /\sin\s+[\w@.*{}/,-]+(?:\s+[\w@.*{}/,-]+)+$|\spattern:/;
/** A line recorded before `placed` knew those forms holds folders inside its pattern. */
function reread(tw: RejectedTripwire): RejectedTripwire {
  if (!tw.forbids.patterns.some((p) => UNREAD.test(p))) return tw;
  const read = tw.forbids.patterns.flatMap((p) => (UNREAD.test(p) ? placed(p) : [{ pattern: p, scope: [] }]));
  return { ...tw, scope: [...new Set([...tw.scope, ...read.flatMap((r) => r.scope)])], forbids: { ...tw.forbids, patterns: [...new Set(read.map((r) => r.pattern))] } };
}

/** One line per rejected option, in order: `npm:moment npm:moment-timezone`, `image:redis`,
 *  `symbol:localStorage in src/auth`, `pattern:^export default in src/ui`. */
export function givenTripwires(lines: readonly string[] | undefined, d: Told): { tripwires: RejectedTripwire[]; problems: string[] } {
  const tripwires: RejectedTripwire[] = [], problems: string[] = [];
  const chosen = chosenNames(d);
  (lines ?? []).slice(0, d.alternatives_rejected.length).forEach((line, n) => {
    const alternative = d.alternatives_rejected[n]!;
    let text = (line ?? "").trim();
    if (!text) return;
    const bad = (why: string): void => { problems.push(`"${clip(alternative)}": ${why}`); };
    let scope: string[] = [];
    // "pattern:hotjar\\.com in public npm:@hotjar/browser": the packages after the folder are their own.
    const more = /^(.*\bpattern:.*\sin\s+\S+(?:\s*,\s*\S+)*?)((?:\s+\w+:\S+)+)$/.exec(text);
    if (more) text = `${more[2]!.trim()} ${more[1]!}`;
    const pats = /(?:^|\s)pattern:\s*(.+)$/.exec(text);
    const several = pats && UNREAD.test(text) ? placed(pats[1]!) : null;
    if (several) { scope = [...new Set(several.flatMap((s) => s.scope))]; text = text.slice(0, pats!.index); }
    const where = several ? null : /\s+in\s+(\S+(?:\s*,\s*\S+)*)$/.exec(text);
    if (where) {
      const safe = where[1]!.split(/\s*,\s*/).map((s) => safeRepoScope(toPosixTarget(s)));
      if (safe.every(Boolean)) { scope = (safe as string[]).map(scopeOf); text = text.slice(0, where.index); }
    }
    const deps: string[] = [], symbols: string[] = [], patterns: string[] = [];
    const pat = /(?:^|\s)pattern:\s*(.+)$/.exec(text);
    if (pat) text = text.slice(0, pat.index);
    for (const one of several?.map((s) => s.pattern) ?? (pat ? [pat[1]!] : [])) {
      const p = one.trim().replace(/^\/(.*)\/$/, "$1");
      let re: RegExp | null = null;
      try { re = new RegExp(p); } catch { bad(`/${p}/ is not a valid pattern`); }
      if (re && (re.test("") || p.replace(/\\[bBswd]|[\\^$.*+?()[\]{}|]/g, "").length < 3 || p.length > 300 || /\([^)]*[+*][^)]*\)[+*]/.test(p))) bad(`/${p}/ would match nearly anything`);
      else if (re) {
        patterns.push(p);
        for (const name of packagesIn(p)) if (!chosen.words.has(name.toLowerCase())) deps.push(`pkg:${name}`);
      }
    }
    for (const item of text.split(/[\s,]+/).filter(Boolean)) {
      const sym = /^symbol:([A-Za-z_$][\w$]*)(?:\(\))?$/.exec(item);
      if (sym) { if (checkableSymbol(sym[1]!)) symbols.push(sym[1]!); else bad(`${sym[1]} is too common a word`); continue; }
      const spec = parseSpec(item);
      if (!spec) { bad(`"${item}" needs a kind, like npm:${item} or symbol:${item}`); continue; }
      if (/^\*?$/.test(spec.name) || (spec.name.replace(/[*@/]/g, "").length < 2)) { bad(`"${item}" would match nearly anything`); continue; }
      const root = spec.name.replace(/\/?\*$/, "");
      if (chosen.words.has(root) || [...chosen.entries].some((e) => names(e).includes(root))) { bad(`${item} is what the decision chose`); continue; }
      deps.push(`${spec.kind}:${item.slice(item.indexOf(":") + 1)}`);
    }
    if ((symbols.length || patterns.length) && !scope.length) scope = areaOf(d.related_files);
    if ((symbols.length || patterns.length) && !scope.length) { bad("name the folder an identifier or pattern applies to (… in src/ui)"); symbols.length = patterns.length = 0; }
    if (deps.length || symbols.length || patterns.length) tripwires.push({ alternative, scope: symbols.length || patterns.length ? scope : [], forbids: { deps: [...new Set(deps)], symbols: [...new Set(symbols)], patterns }, provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] } });
  });
  return { tripwires, problems };
}

/** The tripwires a record keeps when it is written again: signed ones always, given ones while
 *  their option is still rejected and nothing newer was given. */
export function keptTripwires(before: Told | undefined, given: readonly RejectedTripwire[], alternatives: readonly string[]): RejectedTripwire[] {
  const old = (before?.rejected_tripwires ?? []).filter((tw) => isHumanConfirmed(tw.provenance.source)
    || (!machineDraft(tw) && !isEmpty(tw.forbids) && alternatives.some((a) => same(a, tw.alternative)) && !given.some((g) => same(g.alternative, tw.alternative))));
  return [...old, ...given.filter((g) => !old.some((o) => same(o.alternative, g.alternative)))];
}

/** The record once a person agreed that these block: exactly what they were shown, drafts
 *  written down as they stood. */
export function armTripwires<T extends Told>(d: T, now: string): T {
  return { ...d, rejected_tripwires: tripwiresOf(d).map((tw) => (isHumanConfirmed(tw.provenance.source) ? tw : {
    ...tw, provenance: { ...tw.provenance, source: tw.provenance.source === "llm_draft" ? "llm_draft+human_confirmed" : "human_confirmed", last_verified: now },
  })) };
}

// ---- in words ---------------------------------------------------------------------------

const clip = (s: string, n = 80): string => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const KIND_WORDS: Record<string, string> = { image: "the container image", action: "the CI action", tf: "Terraform", kind: "Kubernetes", cmd: "the command", file: "the file", chart: "the Helm chart", sys: "the system package", packagemanager: "the package manager" };

/** What a tripwire watches for, for a person: "the package moment (or moment-timezone) anywhere;
 *  `localStorage` in src/auth". */
export function tripwireWords(tw: RejectedTripwire): string {
  const parts: string[] = [];
  const older = tw.forbids.deps.filter((d) => !parseSpec(d));
  const kinds = new Map<string, string[]>();
  for (const s of tw.forbids.deps.map(parseSpec)) if (s) { const k = KIND_WORDS[s.kind] ? s.kind : "pkg"; kinds.set(k, [...(kinds.get(k) ?? []), s.qual ? `${s.name}:${s.qual}` : s.name]); }
  const some = (all: string[]): string => { const u = [...new Set(all)]; return u.length > 4 ? `${u.slice(0, 3).join(", ")} and ${u.length - 3} related names` : u.join(", "); };
  for (const [k, all] of kinds) parts.push(`${k === "pkg" ? "the package" : KIND_WORDS[k]} ${some(all)}`);
  const anywhere = parts.length ? `${parts.join(" or ")}, anywhere in the repository` : "";
  const scope = tw.scope.length ? ` in ${some(tw.scope)}` : "";
  const here: string[] = [];
  if (older.length) here.push(`importing ${some(older)}`);
  if (tw.forbids.symbols.length) here.push(some(tw.forbids.symbols));
  const idioms = [...new Set(tw.forbids.patterns.map((p) => IDIOMS.find((i) => i.patterns?.includes(p))?.words ?? `a line matching /${p}/`))];
  here.push(...idioms);
  const words = [anywhere, here.length ? `${here.join(" or ")}${scope}` : ""].filter(Boolean).join("; ");
  const one = isHumanConfirmed(tw.provenance.source) ? null : oneUse(tw.alternative);
  return one ? `${words}, where the change has to do with ${one.use}` : words;
}

/** What Hunch can and can't notice about a decision, one line per rejected option. */
export function watchLines(d: Told): string[] {
  const all = tripwiresOf(d), blind = uncheckable(d);
  return [...all.map((tw) => `"${clip(tw.alternative)}": ${tripwireWords(tw)}`), ...blind.map((a) => `"${clip(a)}": can't be checked automatically`)];
}
/** The same in a sentence or two, for the answer when a decision is recorded. */
export function watchNote(d: Told, problems: readonly string[] = []): string {
  if (!d.alternatives_rejected.length) return "";
  const quoted = (l: readonly string[]): string => `${l.slice(0, 3).map((a) => `"${clip(a, 60)}"`).join(", ")}${l.length > 3 ? ` and ${l.length - 3} more` : ""}`;
  const seen = tripwiresOf(d), blind = uncheckable(d);
  return `\n\n${[
    seen.length ? `Hunch warns when a change brings back ${seen.length === 1 ? `"${clip(seen[0]!.alternative, 60)}" (${tripwireWords(seen[0]!)})` : quoted(seen.map((t) => t.alternative))}.` : "",
    blind.length ? `Can't be checked automatically: ${quoted(blind)}. If something in code or config would bring it back, record again with \`comeback\`.` : "",
    problems.length ? `Not used from \`comeback\`: ${problems.join("; ")}.` : "",
  ].filter(Boolean).join(" ")}`;
}

/** Where the lines of an unsigned tripwire are looked for. An assistant names the folder of the file it
 *  had open, but "no md5 for passwords" holds in the import script too. Only a decision that speaks of
 *  the folder itself ("in the UI components …") is about that folder alone. */
export function reach(d: Told, tw: RejectedTripwire): RejectedTripwire["scope"] {
  if (isHumanConfirmed(tw.provenance.source) || !tw.scope.length || !tw.forbids.patterns.length || tw.forbids.symbols.length) return tw.scope;
  // A command is that command in any script: `kubectl apply` in a workflow, a Makefile or deploy.sh.
  if (tw.forbids.patterns.every((p) => COMMAND.test(p))) return [...tw.scope, ...SHELLS];
  // `.split(",")` is done everywhere: only there it is what was turned down.
  if (tw.forbids.patterns.some((p) => /^(?:\\b)?\\\.(?:split|replace|replaceAll|join|map|filter|reduce|forEach|slice|concat|sort|find|includes|indexOf|match|push|toString|format|strip)\b/.test(p))) return tw.scope;
  const area = new Set(areaOf(d.related_files).flatMap((a) => a.split("/").slice(0, -1)).concat(d.related_files.map((f) => f.split("/").at(-1)!)));
  const folders = tw.scope.flatMap((g) => g.split("/").filter((s) => s && !/[*{?]/.test(s)));
  if (!folders.length || folders.some((f) => !area.has(f))) return tw.scope;
  if (/[^\u0000-\u024F\u2000-\u2BFF]/.test(tw.alternative.replace(/\p{Emoji}/gu, ""))) return tw.scope; // folder names can't be found in another script
  const said = ` ${[d.title, d.decision, tw.alternative].join(" ").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const told = (f: string): boolean => f.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length > 1 && !EVERYWHERE.has(w) && said.includes(` ${w.replace(/s$/, "")}`));
  return folders.some(told) ? tw.scope : [];
}
const COMMAND = /^(?:\\b|\^|\\s\*|\(\?:\^\|\\s\))*(?:kubectl|helm|docker|podman|terraform|tofu|pulumi|ansible|npm|npx|yarn|pnpm|pip3?|poetry|make|aws|gcloud|az|gh|git|curl|wget|ssh|scp|rsync|sed)(?:\\s| |\[)/;
/** Functions that are fine for most uses and rejected for one: what that use is mostly called. */
const FOR_ONE_USE: ReadonlyArray<[RegExp, RegExp]> = [
  [/\bparseFloat\b|toFixed|\bfloat(?:val)?\b/i, /price|amount|total|money|cost|cent|tax|fee|balance|currency|invoice|refund|vat/],
  [/Math\\?\.random|\bm?t?_?rand(?:om|int)?\b/i, /\bid\b|[a-z]id\b|uuid|token|code|key|secret|password|nonce|salt|coupon|invite/],
  [/\b(?:md5|sha1)\b/i, /passw|secret|token|login|credential|plain|\bsalt|signature|auth/],
  [/\bDate\\?\.now|\btime\(\)/i, /\bid\b|[a-z]id\b|token|code|key|date|day/],
  [/\\\.Result\b/, /async|task<|\btask\b|await/],
  [/\bsleep\b|setTimeout/i, /retry|retri|attempt|backoff|\btries\b/],
  [/lru_?cache|functools/i, /^\b$/],
];
const FILLER = new Set("also always another anything because before being between both code calls called every everything file files from function goes have inside instead into itself just keep like line lines made make makes method more most must need never none number once only other over same should some such than that their them then there these they thing things this those through time under used uses using value values were what when where which while will with without would your return string export const class public static import".split(" "));
/** Is this text about what the option was rejected for? "Never md5 for passwords" says nothing
 *  about an etag, "cents, not parseFloat" nothing about a weight. */
export function aboutIt(d: Told, tw: RejectedTripwire, text: string): boolean {
  const uses = FOR_ONE_USE.filter(([fn]) => tw.forbids.patterns.some((p) => fn.test(p)));
  if (!uses.length || uses.length > 2) return true;
  const low = text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  if (uses.some(([, use]) => use.test(low))) return true;
  if (uses.some(([fn, use]) => /sleep/i.test(fn.source) && use.test(tw.alternative.toLowerCase()))) return false; // a pause that repeats nothing
  const itself = tw.forbids.patterns.join(" ").toLowerCase();
  const told = new Set(`${d.title} ${tw.alternative} ${d.decision}`.replace(/\S*[.(_]\S*/g, " ").toLowerCase().match(/[a-z]{4,}/g)?.filter((w) => !FILLER.has(w)).map((w) => w.replace(/(?:ies|es|s)$/, "")).filter((w) => w.length > 3 && !itself.includes(w)));
  return low.split(/[^a-z]+/).some((w) => told.has(w) || told.has(w.replace(/(?:ies|es|s)$/, "")));
}
/** One use of a thing: "Redis sessions", "JWT in localStorage". Only when the words end there:
 *  "Hotjar session recording" is all that Hotjar does. */
const ONE_USE: ReadonlyArray<[RegExp, RegExp]> = [
  [/^sessions?(?: stor(?:e|age))?$/i, /session|\bsess\b|connect-redis/i],
  [/^(?:local|session)storage$/i, /(?:local|session)storage/i],
  [/^(?:https?[- ]?only )?cookies?$/i, /cookie/i],
  [/^(?:edge )?(?:tls|ssl|https)\b.*/i, /ssl|tls|https|\b443\b|certificat|letsencrypt|acme/i],
  [/^primary keys?\b.*/i, /primary.?key|\binsert\b|create table|migration|schema|column|entity|model|default|\bsql|repositor/i],
];
function oneUse(alternative: string): { thing: string; use: string; seen: RegExp } | null {
  const said = /^\s*`?([\w.@/-]+)`?\s+(?:(?:in|for|as)\s+(?:the\s+|an?\s+)?)?`?([a-z][a-z -]*?)`?\s*(?:$|[:;,.(–—]|\s-\s)/i.exec(alternative);
  const use = said && ONE_USE.find(([name]) => name.test(said[2]!));
  return use ? { thing: said[1]!, use: said[2]!, seen: use[1] } : null;
}
/** The option turns down one use of a thing, and this text has nothing to do with that use. */
export function otherUse(tw: RejectedTripwire, text: string): boolean {
  const one = oneUse(tw.alternative);
  if (!one) return false;
  // What is kept there counts as well: a theme in localStorage is no token.
  return !one.seen.test(text) || (/^(?:jwts?|tokens?)$/i.test(one.thing) && !/jwt|token|bearer|auth|login/i.test(text));
}
/** Folders a decision names as the place where the rejected thing belongs: "env() only inside
 *  config/", "the binary in cli/ only prints errors, so there anyhow is welcome". */
export function allowedIn(d: Told, alternative: string): string[] {
  const words = (t: string): string[] => (t.toLowerCase().match(/[a-z][a-z0-9]{2,}/g) ?? []).filter((w) => !FILLER.has(w));
  const about = new Set(words(alternative)), chosen = new Set(words(d.title));
  const text = `${d.title}. ${d.decision}`;
  // "Named exports only in src/" says where the choice holds, not where default exports may be.
  const only = [...text.matchAll(/([^.;:\n]*)\bonly\s+(?:(?:be\s+)?(?:used|read|called|allowed|written|made|done|live[sd]?)\s+)?(?:inside|in|under|within|from|through|via)\s+(?:the\s+)?`?([\w@.-]+(?:\/[\w@.*-]*)+)`?/gi)]
    .filter((m) => !words(m[1]!).some((w) => chosen.has(w) && !about.has(w))).map((m) => m[2]!);
  const welcome = text.split(/(?<=[.;!?])\s+/).filter((s) => FINE.test(s) && !/\b(?:not|never|no longer)\s+(?:fine|ok|okay|allowed|welcome)\b/i.test(s) && [...about].some((w) => new RegExp(`\\b${escape(w)}\\b`, "i").test(s))).flatMap((s) => [...s.matchAll(/(?:^|[\s(`])((?:[\w@.-]+\/)+[\w@.*-]*)/g)].map((m) => m[1]!));
  return [...only, ...welcome].map((f) => f.replace(/\/?\*.*$/, "").replace(/[.\/]+$/, "")).filter(Boolean);
}
/** Words that let something be, in a decision against it. */
const FINE = /\b(?:(?:is|are) (?:still |perfectly |also )?(?:fine|ok|okay|allowed|welcome|permitted|acceptable)|(?:may|can) (?:still |stay|keep|remain|use))\b/i;

/** Files where the thing is named but not brought back: a Dockerfile that is root while it installs
 *  and ends on another user, a database image that only runs its client, code that clears out what
 *  an older version left in the browser. */
export function passing(alternative: string, evidence: readonly string[], file: string, text: string): boolean {
  if (!text) return false;
  const said = evidence.join(" ");
  // "time.Sleep outside a synctest bubble", "fetch without a timeout": here it has one.
  const lacks = /\b(?:outside|without)\s+(?:of\s+)?(?:an?\s+|the\s+|any\s+)?`?([a-z][\w.-]{4,})/i.exec(alternative)?.[1]?.toLowerCase();
  if (lacks && !FILLER.has(lacks) && text.toLowerCase().includes(lacks)) return true;
  // A table nobody has used yet can take a plain index.
  if (/\bexist|\blive\b|\blarge\b|\bbig\b/i.test(alternative)) { const on = /\bcreate\s+(?:unique\s+)?index\b.*?\bon\s+(?:only\s+)?([\w."]+)/i.exec(said)?.[1]; if (on && new RegExp(`\\bcreate\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?${escape(on)}(?![\\w.])`, "i").test(text)) return true; }
  // The tables without the rows are no backup.
  if (/back.?ups?\b/i.test(alternative) && /pg_dump|mysqldump/i.test(said)) return /\b(?:pg_dump|mysqldump)\b[^\n;|]*?\s(?:--schema-only|-s|--no-data|-d)\s/.test(text);
  if (/\bUSER\s+(?:root|0)\b/.test(said) && /(?:docker|container)file/i.test(file)) { const last = [...text.matchAll(/^\s*USER\s+(\S+)/gim)].at(-1)?.[1] ?? "root"; return !/^(?:root|0)(?::|$)/.test(last); }
  if (/postgres|mysql|mariadb|mongo|redis/i.test(said)) return /(?:\b(?:command|entrypoint|args|run|script)\b|\bdocker run\b)[^#]*?\b(?:psql|pg_dump|pg_restore|pg_isready|mysql|mysqldump|redis-cli|mongosh|mongodump|mongorestore)\b/i.test(text.replace(/\n\s*(?:-\s*)?/g, " ")) && !/statefulset|volumeclaim|\bports?:|containerPort|POSTGRES_(?:PASSWORD|DB|USER)|MYSQL_ROOT|\bservices:/i.test(text);
  if (/^\+?(?:local|session)Storage$/i.test(said.trim())) return /storage\.(?:removeItem|clear)\(/i.test(text) && !/storage(?:\.setItem\(|\s*\[[^\]]+\]\s*=[^=]|\.(?!removeItem|clear|getItem|length|key\b)\w+\s*=[^=])/i.test(text);
  return false;
}
/** Folder names that say nothing about what is in them. */
const EVERYWHERE = new Set("src lib app apps packages internal pkg cmd main source code index js ts py go rb php java tf yml yaml sh css".split(" "));

/** Does any of these files fall where the tripwire's identifiers and patterns apply? */
export const inScope = (tw: RejectedTripwire, file: string): boolean => !tw.scope.length || tw.scope.some((g) => pathMatchesGlob(file, g));
