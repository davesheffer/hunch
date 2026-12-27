/** Rejected approaches that are a way of writing code, not a library: "default exports", "database
 *  triggers", "the `latest` tag". Each says what people call it and what a line of it looks like.
 *  Only ways that one line shows for certain are here; "microservices" or "polling a queue in
 *  Python" have no such line, and then Hunch says it can't check. */

export interface Idiom {
  /** What the rejected option is called. */
  when: RegExp;
  patterns?: string[];
  deps?: string[];
  /** What it looks like, for the person who signs it. */
  words: string;
  /** File endings it can appear in, within the decision's own folders. */
  in?: string;
  /** Where it applies whatever the decision's files are: the kind of file says enough. */
  where?: string[];
}

/** Case-insensitive, spelled out: the pattern is stored as plain text without flags. */
const ci = (p: string): string => p.replace(/\\.|\(\?[:=!]|\[[^\]]*\]|[a-z]/g, (m) => (m.length === 1 ? `[${m.toUpperCase()}${m}]` : m));

const TS = "ts,tsx,mts,cts", JS = `js,jsx,mjs,cjs,vue,svelte,${TS}`;
const SQL = ["**/*.sql", "**/migrations/**", "**/migrate/**", "**/changelog/**"];
const DOCKER = ["**/Dockerfile*", "**/*.Dockerfile", "**/*.dockerfile", "**/Containerfile*"];
const YAML = ["**/*.{yml,yaml,tpl}"];
const WORKFLOWS = [".github/**", "**/.github/**", "**/action.{yml,yaml}"];
const TF = ["**/*.{tf,tofu,hcl}"];
export const SHELLS = ["**/*.{sh,bash,yml,yaml}", "**/Makefile", "**/package.json", ...DOCKER];

export const IDIOMS: readonly Idiom[] = [
  { when: /\b(?:star|wildcard)[- ]imports?\b|\bfrom\s+\S+\s+import\s+\*/i, patterns: ["^\\s*from\\s+[\\w.]+\\s+import\\s+\\*"], words: "`from x import *`", where: ["**/*.py"] },
  { when: /\bwpf\b/i, patterns: ["<UseWPF>\\s*true"], words: "`<UseWPF>true`", where: ["**/*.csproj", "**/Directory.Build.props"] },
  { when: /\bwin(?:dows )?forms\b/i, patterns: ["<UseWindowsForms>\\s*true"], words: "`<UseWindowsForms>true`", where: ["**/*.csproj", "**/Directory.Build.props"] },
  { when: /\bmaui\b/i, patterns: ["<UseMaui>\\s*true"], deps: ["nuget:Microsoft.Maui"], words: "`<UseMaui>true`", where: ["**/*.csproj", "**/Directory.Build.props"] },
  { when: /\bgit[- ]lfs\b/i, patterns: ["\\bfilter=lfs\\b", "\\bgit\\s+lfs\\s", "^\\s*lfs:\\s*true\\b"], words: "`filter=lfs`, `git lfs`", where: ["**/.gitattributes", "**/.lfsconfig", "**/.github/**", "**/.gitlab-ci.yml", "**/*.sh"] },
  { when: /\bpre-commit framework\b/i, deps: ["file:.pre-commit-config.yaml", "pypi:pre-commit", "action:pre-commit/action"], words: "the pre-commit framework" },
  { when: /\bdocker ?hub\b/i, deps: ["image:docker.io/*"], words: "an image from Docker Hub" },
  // JavaScript, TypeScript, React
  { when: /\bdefault[- ]exports?\b|\bexport default\b/i, patterns: ["^\\s*export\\s+default\\b", "^\\s*export\\s*\\{[^}]*\\bas\\s+default\\b"], words: "`export default`", in: JS },
  { when: /\bclass(?:-based)?[- ]components?\b/i, patterns: ["\\bextends\\s+(?:React\\.)?(?:Pure)?Component\\b"], words: "`class … extends Component`", in: JS },
  { when: /^(?!.*\b(?:postgres|sql|database|db|column|z\.enum)\b).*\b(?:typescript|ts|const|numeric|string|native)\s+enums?\b|^`?enums?`?(?:$|\s+(?:for|in|and)\b)/i, patterns: ["^\\s*(?:export\\s+)?(?:declare\\s+)?(?:const\\s+)?enum\\s+\\w+"], words: "an `enum`", in: TS },
  { when: /`any`|\bany[- ]types?\b|\bas any\b|\btyp(?:e|ed|ing)\b.*\bany\b/i, patterns: [":\\s*any\\b(?!\\w*\\s+\\w)", "\\bas\\s+any\\b", "<any\\b[^\\w]", "\\bany\\[\\]"], words: "the type `any`", in: TS },
  { when: /@ts-(?:ignore|nocheck|expect-error)/i, patterns: ["@ts-(?:ignore|nocheck)\\b"], words: "`@ts-ignore`", in: JS },
  { when: /\bconsole\.(?:log|info|error|warn|\*)|\bconsole (?:logging|logs|statements)\b/i, patterns: ["\\bconsole\\.(?:log|info|debug)\\s*\\("], words: "`console.log(` and its like", in: JS },
  { when: /\blocal ?storage\b/i, patterns: ["\\blocalStorage\\s*(?:\\.\\s*setItem\\b|\\[|\\.(?!getItem|removeItem|clear|setItem|key|length)\\w+\\s*=[^=])"], words: "writing to `localStorage`", in: JS },
  { when: /\bsession ?storage\b/i, patterns: ["\\bsessionStorage[\"']?\\]?\\s*(?:\\.\\s*setItem\\b|\\[|\\.(?!getItem|removeItem|clear|setItem|key|length)\\w+\\s*=[^=])"], words: "writing to `sessionStorage`", in: JS },
  { when: /\bcommonjs\b|\bcjs\b|`require`|\brequire\(\)/i, patterns: ["^(?:[^\"'`]*[^\"'`\\w.])?require\\(\\s*[\"']", "\\bmodule\\.exports\\b"], words: "`require(` and `module.exports`", in: JS },
  { when: /\bbarrel (?:files?|exports?|imports?)\b/i, patterns: ["^\\s*export\\s+\\*\\s+from\\b"], words: "`export * from`", in: JS },
  { when: /\bpolling\b|\bsetInterval\b/i, patterns: ["\\bsetInterval\\s*\\(", "\\b(?:refetchInterval|refreshInterval|pollInterval|pollingInterval)\\s*[:=]\\s*(?!false|0\\b)"], words: "`setInterval(` or a refetch interval", in: JS },
  { when: /\breact(?:'s)? context\b|\bcontext (?:api|providers?)\b|`?\bcreateContext\b/i, patterns: ["\\bcreateContext\\s*[(<]"], words: "`createContext(`", in: JS },
  { when: /\bweb ?sockets?\b/i, patterns: ["\\bnew\\s+WebSocket\\s*\\("], words: "`new WebSocket(`", in: JS },
  { when: /\b(?:server[- ]sent[- ]events|sse|eventsource)\b/i, patterns: ["\\bnew\\s+EventSource\\s*\\(", "text/event-stream"], words: "`EventSource` or `text/event-stream`" },
  { when: /\binline[- ]styles?\b/i, patterns: ["\\bstyle=\\{\\{", "\\sstyle=\""], words: "a `style=` attribute" },
  { when: /\bdangerouslySetInnerHTML\b/i, patterns: ["\\bdangerouslySetInnerHTML\\b"], words: "`dangerouslySetInnerHTML`", in: JS },
  { when: /\binnerHTML\b/, patterns: ["\\.innerHTML\\s*\\+?=[^=]"], words: "setting `innerHTML`", in: JS },
  { when: /\beval\b/i, patterns: ["(?<![\\w.])eval\\s*\\("], words: "`eval(`" },
  { when: /\bXMLHttpRequest\b|\bxhr\b/i, patterns: ["\\bXMLHttpRequest\\b"], words: "`XMLHttpRequest`", in: JS },
  { when: /\b(?:tslint|eslint)[- ]disable\b/i, patterns: ["eslint-disable"], words: "`eslint-disable`", in: JS },
  // Python
  { when: /\bprint(?:\(\)| statements?| calls?|ing to stdout)\b|`print`|^print\(\)/i, patterns: ["^\\s*print\\s*\\("], words: "`print(`", in: "py" },
  { when: /\bbare except\b/i, patterns: ["^\\s*except\\s*:"], words: "`except:`", in: "py" },
  { when: /\bshell=True\b/, patterns: ["\\bshell\\s*=\\s*True\\b"], words: "`shell=True`", in: "py" },
  { when: /\bos\.system\b/, patterns: ["\\bos\\.system\\s*\\("], words: "`os.system(`", in: "py" },
  { when: /\bpickl(?:e|ed|ing)\b/i, deps: ["pypi:pickle", "pypi:cloudpickle", "pypi:dill"], words: "`import pickle`" },
  { when: /\bdjango signals\b/i, deps: ["pypi:django.dispatch", "pypi:django.db.models.signals"], words: "`django.dispatch`" },
  // Go
  { when: /\bpanic(?:s|king|\(\))?\b/i, patterns: ["(?<![\\w.])panic\\s*\\("], words: "`panic(`", in: "go" },
  { when: /\blog\.Fatal\w*\b/, patterns: ["\\blog\\.Fatal(?:f|ln)?\\s*\\("], words: "`log.Fatal(`", in: "go" },
  { when: /\binit\(\)(?: functions?)?|\binit functions?\b/i, patterns: ["^func\\s+init\\s*\\(\\s*\\)"], words: "`func init()`", in: "go" },
  { when: /\binterface\{\}|\bempty interfaces?\b/i, patterns: ["\\binterface\\s*\\{\\s*\\}"], words: "`interface{}`", in: "go" },
  { when: /\bglobal (?:variables?|vars?|db|database|state|handles?|pool)\b|\bpackage[- ]level (?:variables?|vars?|state)\b/i, patterns: ["^var\\s+\\w+\\s+\\*\\w"], words: "a package-level `var x *T`", in: "go" },
  // Java, C#, Rust, Ruby, PHP
  { when: /\bfield injection\b|@Autowired\b/i, patterns: ["^\\s*@(?:Autowired|Inject)\\s*$", "@(?:Autowired|Inject)\\s+(?:private|protected)\\b"], words: "`@Autowired` on a field", in: "java,kt" },
  { when: /\bSystem\.out\b/, patterns: ["\\bSystem\\.(?:out|err)\\.print"], words: "`System.out.print`", in: "java,kt,scala" },
  { when: /\bwildcard imports?\b|\bstar imports?\b/i, patterns: ["^\\s*import\\s+[\\w.]+\\.\\*", "^\\s*from\\s+\\S+\\s+import\\s+\\*"], words: "`import x.*`" },
  { when: /\basync void\b/i, patterns: ["\\basync\\s+void\\b"], words: "`async void`", in: "cs" },
  { when: /\bunwrap\b/i, patterns: ["\\.unwrap\\(\\)"], words: "`.unwrap()`", in: "rs" },
  { when: /^`?unsafe`?(?: (?:code|blocks?|rust))?$/i, patterns: ["\\bunsafe\\s*(?:\\{|fn\\b|impl\\b)"], words: "`unsafe`", in: "rs" },
  { when: /\b(?:active ?record|model|rails) callbacks\b/i, patterns: ["^\\s*(?:before|after|around)_(?:save|create|update|destroy|commit|validation|create_commit|update_commit)\\b"], words: "`after_save` and its like", in: "rb" },
  { when: /\bdefault_scope\b/, patterns: ["^\\s*default_scope\\b"], words: "`default_scope`", in: "rb" },
  { when: /\bmd5\b/i, patterns: ["\\b(?:md5|MD5)\\s*(?:\\(|\\.)", "(?:createHash|\\bhash)\\(\\s*[\"']md5", "hashlib\\.md5\\b", "[\"']crypto/md5[\"']", "DigestUtils\\.md5"], words: "hashing with md5" },
  { when: /\bsha-?1\b/i, patterns: ["\\b(?:sha1|SHA1)\\s*(?:\\(|\\.)", "(?:createHash|\\bhash)\\(\\s*[\"']sha1", "hashlib\\.sha1\\b", "[\"']crypto/sha1[\"']"], words: "hashing with sha1" },
  { when: /\bbcrypt\b/i, patterns: ["\\bPASSWORD_BCRYPT\\b"], words: "`PASSWORD_BCRYPT`", in: "php" },
  { when: /\blaravel facades\b|\bfacades\b/i, deps: ["php:Illuminate\\Support\\Facades"], words: "`use Illuminate\\Support\\Facades`" },
  { when: /\$_SESSION\b|\bphp sessions?\b|\bnative sessions?\b/i, patterns: ["\\$_SESSION\\b", "\\bsession_start\\s*\\("], words: "`$_SESSION`", in: "php" },
  { when: /\bmysqli?_\*|\bmysqli\b/i, patterns: ["(?<![\\w$>])mysqli?_\\w+\\s*\\(", "\\bnew\\s+\\\\?mysqli\\b"], deps: ["php:mysqli"], words: "`mysqli_…(`", in: "php" },
  // SQL and migrations
  { when: /\btriggers?\b(?=.*\b(?:postgres|database|db|sql|table|audit|column|updated_at)\b)|\b(?:database|db|sql|postgres(?:ql)?|mysql)\s+triggers?\b|^triggers?\b/i, patterns: [ci("\\bcreate\\s+(?:or\\s+replace\\s+)?(?:constraint\\s+)?trigger\\b")], words: "`CREATE TRIGGER`", where: SQL },
  { when: /\bstored (?:procedures?|functions?)\b|\bstored procs?\b|\bpl\/?pgsql\b/i, patterns: [ci("\\bcreate\\s+(?:or\\s+replace\\s+|or\\s+alter\\s+)?(?:procedure|function)\\b")], words: "`CREATE PROCEDURE` or `CREATE FUNCTION`", where: SQL },
  { when: /\bmaterialized views?\b/i, patterns: [ci("\\bcreate\\s+materialized\\s+view\\b")], words: "`CREATE MATERIALIZED VIEW`", where: SQL },
  { when: /\b(?:postgres(?:ql)?|sql|database|db|native|mysql|column)\s+enums?\b|\benum (?:columns?|types? in)\b/i, patterns: [ci("\\bas\\s+enum\\b"), ci("\\benum\\s*\\(")], words: "an `ENUM` column type", where: SQL },
  { when: /\b(?:auto[- ]?increment(?:ing|ed)?|serial|bigserial|sequential|integer)\s*(?:primary keys?|ids?|keys?|columns?)?\b.*|\bidentity columns?\b/i, patterns: [ci("\\b(?:big|small)?serial\\b"), ci("\\bauto_?increment\\b"), ci("\\bas\\s+identity\\b")], words: "a `SERIAL`, `AUTO_INCREMENT` or identity column", where: SQL },
  { when: /\buuids?(?:v4)? (?:primary )?(?:keys?|ids?)\b|\buuids? as (?:the )?(?:primary )?(?:keys?|ids?)\b/i, patterns: [ci("\\buuid\\b[^,;]*\\bprimary\\s+key\\b"), ci("\\b(?:gen_random_uuid|uuid_generate_v\\d)\\s*\\(")], words: "a `UUID PRIMARY KEY`", where: SQL },
  { when: /\b(?:cascad(?:e|ing) deletes?|on delete cascade|delete cascades?)\b/i, patterns: [ci("\\bon\\s+delete\\s+cascade\\b")], words: "`ON DELETE CASCADE`", where: SQL },
  { when: /\bsoft[- ]delet(?:e|es|ed|ion|ing)\b/i, patterns: ["\\b(?:deleted_at|deletedAt|is_deleted|acts_as_paranoid|SoftDeletes)\\b"], words: "a `deleted_at` or `is_deleted` column" },
  { when: /\bjsonb?\s+(?:columns?|blobs?|fields?)\b|\b(?:in|as) (?:a )?jsonb?\s*(?:columns?)?$/i, patterns: [ci("^\\s*(?:add\\s+column\\s+)?(?:if\\s+not\\s+exists\\s+)?\"?\\w+\"?\\s+jsonb?\\b"), ci("\\badd\\s+(?:column\\s+)?(?:if\\s+not\\s+exists\\s+)?\"?\\w+\"?\\s+jsonb?\\b")], words: "a `JSONB` column", where: SQL },
  { when: /\bfloats?\b.*\b(?:money|amounts?|prices?|currency)\b|\b(?:money|amounts?|prices?)\b.*\bfloats?\b/i, patterns: [ci("^\\s*\"?\\w*(?:amount|price|total|cost|balance|fee)\\w*\"?\\s+(?:float|real|double)\\b")], words: "a `FLOAT` amount", where: SQL },
  { when: /\bschema[- ]per[- ]tenant\b|\b(?:one|a|separate) schemas? (?:per|for each)\b/i, patterns: [ci("\\bcreate\\s+schema\\b")], words: "`CREATE SCHEMA`", where: SQL },
  { when: /\brow[- ]level[- ]security\b|\brls\b/i, patterns: [ci("\\brow\\s+level\\s+security\\b"), ci("\\bcreate\\s+policy\\b")], words: "`ROW LEVEL SECURITY`", where: SQL },
  { when: /\bselect \*/i, patterns: [ci("\\bselect\\s+(?:\\w+\\.)?\\*")], words: "`SELECT *`" },
  { when: /\b(?:raw|inline|handwritten|hand[- ]written|plain) sql\b|\bsql strings?\b/i, patterns: [ci("[\"'`]\\s*(?:select\\s[^\"'`]*\\bfrom|insert\\s+into|update\\s+\\w+\\s+set|delete\\s+from)\\b"), "^\\s*(?:SELECT\\s+[\\w*\"(].*|INSERT\\s+INTO\\s.*|DELETE\\s+FROM\\s.*)$", "\\.\\$?(?:queryRaw\\w*|executeRaw\\w*|exec_driver_sql)\\s*[(`<]"], words: "SQL text in code" },
  // Docker, Compose, Kubernetes
  { when: /`?:?\blatest`?(?:\s+(?:image|docker|container))?\s+(?:image\s+)?tags?\b|\btags?\b.*`:?latest`|(?:^|\s)`?:latest\b|\bfloating (?:image )?tags?\b(?!.*\baction)|תגית latest/i, deps: ["image:*:latest"], words: "an image tagged `latest`" },
  { when: /\b(?:run(?:ning)?|containers?)\b.*\bas root\b|\broot user\b|^root containers?\b/i, patterns: ["^\\s*USER\\s+(?:root|0)\\b", "\\brunAsUser:\\s*0\\b", "\\brunAsNonRoot:\\s*false\\b"], words: "`USER root` or `runAsUser: 0`", where: [...DOCKER, ...YAML] },
  { when: /\bprivileged\b/i, patterns: ["\\bprivileged:\\s*true\\b", "\\s--privileged\\b"], words: "`privileged: true`", where: SHELLS },
  { when: /\bhost[- ]?network(?:ing)?\b/i, patterns: ["\\bhostNetwork:\\s*true\\b", "\\bnetwork_mode:\\s*[\"']?host\\b", "--net(?:work)?[= ]host\\b"], words: "`hostNetwork: true`", where: SHELLS },
  { when: /\bhost ?path\b/i, patterns: ["\\bhostPath:"], words: "`hostPath:`", where: YAML },
  { when: /\bnode ?ports?\b/i, patterns: ["\\btype:\\s*[\"']?NodePort\\b"], words: "`type: NodePort`", where: YAML },
  { when: /\bload ?balancer (?:services?|per service)\b|\btype:? LoadBalancer\b|\bservices? of type load ?balancer\b/i, patterns: ["\\btype:\\s*[\"']?LoadBalancer\\b"], words: "`type: LoadBalancer`", where: YAML },
  { when: /\bstateful ?sets?\b/i, deps: ["kind:statefulset"], words: "`kind: StatefulSet`" },
  { when: /\bdaemon ?sets?\b/i, deps: ["kind:daemonset"], words: "`kind: DaemonSet`" },
  { when: /\b(?:kubernetes|k8s) cron ?jobs?\b|\bcronjobs?\b/i, deps: ["kind:cronjob"], words: "`kind: CronJob`" },
  { when: /\bhorizontal pod autoscal\w+\b|\bhpa\b/i, deps: ["kind:horizontalpodautoscaler"], words: "`kind: HorizontalPodAutoscaler`" },
  { when: /\binit ?containers?\b/i, patterns: ["\\binitContainers:"], words: "`initContainers:`", where: YAML },
  { when: /\bkubectl apply\b/i, patterns: ["\\bkubectl\\s+(?:\\S+\\s+)*apply\\b"], words: "`kubectl apply`", where: SHELLS },
  { when: /\bdocker[- ]in[- ]docker\b|\bdind\b/i, patterns: ["\\bdocker:(?:[\\w.]+-)?dind\\b"], words: "the `docker:dind` image", where: YAML },
  { when: /\bdocker(?:'s)? sock(?:et)?\b/i, patterns: ["/var/run/docker\\.sock"], words: "`/var/run/docker.sock`", where: SHELLS },
  { when: /\bADD\b(?=.*\b(?:COPY|dockerfile|remote|url|instruction)\b)|\bdockerfile ADD\b|`ADD`/, patterns: ["^\\s*ADD\\s"], words: "`ADD` in a Dockerfile", where: DOCKER },
  { when: /\bcurl\b.*(?:\||pipe)[^.]*\b(?:ba|z)?sh\b|\bpiping (?:a )?(?:download|curl|script)s? (?:in)?to (?:a |the )?(?:ba)?sh(?:ell)?\b|\bcurl[- ]?(?:pipe|\|)[- ]?bash\b|\bpip(?:e|ing) (?:curl|install scripts?|scripts?) (?:in)?to (?:ba)?sh\b/i, patterns: ["\\b(?:curl|wget)\\b[^|#]*\\|\\s*(?:sudo\\s+)?(?:-E\\s+)?(?:ba|z|da)?sh\\b", "\\b(?:ba|z)?sh\\s+(?:-c\\s+[\"']?\\$|<)\\((?:curl|wget)\\b"], words: "`curl … | sh`", where: SHELLS },
  { when: /\bnpm (?:install|i)\b(?=.*\b(?:ci|docker\w*|pipeline|build|image|workflow)\b)|^`?npm install`?$/i, patterns: ["\\bnpm\\s+(?:install|i)\\s*(?:$|&&|;|--(?!global|save))"], words: "`npm install`", where: [...DOCKER, ...WORKFLOWS, "**/*.sh"] },
  { when: /\bsystemd timers?\b/i, patterns: ["^\\s*On(?:Calendar|BootSec|UnitActiveSec)\\s*="], words: "a systemd timer", where: ["**/*.timer"] },
  { when: /\bcreate index\b(?!\s+concurrently)|\b(?:plain|blocking|non[- ]concurrent|regular) index(?:es| builds?| creation)?\b/i, patterns: [ci("\\bcreate\\s+(?:unique\\s+)?index\\s+(?!concurrently\\b)")], words: "`CREATE INDEX` without `CONCURRENTLY`", where: SQL },
  // CI
  { when: /\bself[- ]hosted (?:github )?(?:actions )?runners?\b|\bour own runners?\b/i, patterns: ["\\bruns-on:.*\\bself-hosted\\b", "^\\s*-\\s*self-hosted\\s*$"], words: "`runs-on: self-hosted`", where: WORKFLOWS },
  { when: /\bpull_request_target\b/i, patterns: ["\\bpull_request_target\\b"], words: "`pull_request_target`", where: WORKFLOWS },
  { when: /\bcontinue-on-error\b/i, patterns: ["\\bcontinue-on-error:\\s*true\\b"], words: "`continue-on-error: true`", where: WORKFLOWS },
  { when: /\bactions?\b.*\b(?:by|to|with|on|at|via)\s+(?:a\s+|their\s+|major\s+|version\s+|floating\s+|mutable\s+)*(?:tags?|versions?|branch(?:es)?|@?v\d)\b|\b(?:tag|version)[- ]pinned actions\b|\bfloating (?:major )?(?:version )?tags?\b.*\bactions?\b/i, patterns: ["\\buses:\\s*[\"']?(?!\\.{1,2}/|docker:)[\\w./-]+@(?![0-9a-f]{40}\\b)"], words: "`uses: action@v1` without a commit id", where: WORKFLOWS },
  { when: /\b(?:long[- ]lived|static|permanent)\b.*\b(?:keys?|credentials?|tokens?|secrets?)\b|\baws access keys?\b|\biam users?(?: keys?)?\b/i, patterns: ["\\baws-(?:access-key-id|secret-access-key):", "\\bAWS_(?:ACCESS_KEY_ID|SECRET_ACCESS_KEY)\\s*[:=]"], deps: ["tf:aws_iam_access_key"], words: "`aws-access-key-id:` or an `aws_iam_access_key`", where: [...WORKFLOWS, ...YAML] },
  // Terraform
  { when: /\bprovisioners?\b|\blocal-exec\b|\bremote-exec\b/i, patterns: ["^\\s*provisioner\\s+\""], words: "a `provisioner` block", where: TF },
  { when: /\bterraform workspaces?\b|^workspaces\b/i, patterns: ["\\bterraform\\.workspace\\b", "\\bterraform\\s+workspace\\s"], words: "`terraform.workspace`", where: [...TF, ...SHELLS] },
  { when: /\bs3 (?:state )?backend\b|\b(?:terraform )?state in (?:an? )?s3\b/i, patterns: ["^\\s*backend\\s+\"s3\""], words: "`backend \"s3\"`", where: TF },
  { when: /\blocal (?:terraform )?(?:state|backend)\b|\bstate (?:files? )?(?:committed )?(?:(?:in|to) git|locally|on disk)\b/i, patterns: ["^\\s*backend\\s+\"local\""], deps: ["file:*.tfstate"], words: "`backend \"local\"`", where: TF },
  { when: /\bnat gateways?\b/i, deps: ["tf:nat_gateway", "tf:aws_nat_gateway", "tf:google_compute_router_nat", "tf:azurerm_nat_gateway"], patterns: ["\\benable_nat_gateway\\s*=\\s*true\\b"], words: "a NAT gateway", where: TF },
  { when: /\bterraform cloud\b|\bhcp terraform\b/i, patterns: ["^\\s*cloud\\s*\\{", "^\\s*backend\\s+\"remote\"", "\\bapp\\.terraform\\.io\\b"], words: "a `cloud {` block", where: TF },
  { when: /\bcount\b(?=.*\b(?:for_each|terraform|resources?|meta-argument|instances)\b)|`count`/i, patterns: ["^\\s*count\\s*=\\s*(?!var\\.\\w+\\s*\\?|local\\.\\w+\\s*\\?)"], words: "`count =`", where: TF },
  { when: /\bpublic(?:ly readable)?(?:[- ]read)? (?:s3 )?buckets?\b/i, patterns: ["\\bacl\\s*=\\s*\"public-read", "\\bblock_public_(?:acls|policy)\\s*=\\s*false\\b"], words: "a public bucket", where: TF },
  { when: /\bwildcard (?:iam )?(?:permissions?|actions?|polic(?:y|ies)|principals?)\b/i, patterns: ["\\b(?:[Aa]ctions?|[Rr]esources?|NotAction)[\"']?\\s*[=:]\\s*\\[?\\s*[\"']\\*[\"']"], words: "`Action: \"*\"`", where: [...TF, "**/*.{json,yml,yaml}"] },
  { when: /\b0\.0\.0\.0\/0\b|\bopen(?:ing)? .*\bto the (?:world|internet)\b/i, patterns: ["0\\.0\\.0\\.0/0"], words: "`0.0.0.0/0`", where: [...TF, ...YAML] },
];
