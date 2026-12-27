// Turns docs/ into the documentation pages of the website, so the site and the repository say the same.
// docs/README.md gives the menu: its headings are the groups, its tables the pages.
// docs/he/ holds the same pages in Hebrew, heading for heading; a page that isn't there leads to the English one.
// Run: npm run docs:site. After a translation was brought up to date: npm run docs:site -- --translated
import { createHash } from "node:crypto";
import { existsSync,  mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lf = (text) => text.replace(/\r\n?/g, "\n");
const read = (file) => lf(readFileSync(path.join(root, file), "utf8"));
const origin = "https://www.hunchmemory.com";
const version = JSON.parse(read("package.json")).version;
const esc = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
/** In Hebrew, code in a heading or a search result keeps its own direction. */
let isolate = false;
const plain = (text) => text.replace(/`([^`]*)`/g, isolate ? "\u2066$1\u2069" : "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*?/g, "").replace(/\\\|/g, "|").replace(/\s+/g, " ").trim();
/** The anchor GitHub gives a heading, so a link works in both places. */
const slug = (text) => plain(text).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
const cells = (row) => row.replace(/^\s*\||\|\s*$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll("\\|", "|"));

const files = ["README.md", "start.md", "how-it-fits.md", "settings.md", "reference.md", "person-actions.md", "rule-lifecycle.md", "privacy.md", ...readdirSync(path.join(root, "docs", "features")).filter((f) => f.endsWith(".md")).sort().map((f) => `features/${f}`)];
const english = new Map(files.map((file) => [file, read(`docs/${file}`)]));
/** Which English text a translation follows: its first line says so, and an older one is said on the page. */
const stamp = (file) => `<!-- follows ${createHash("sha256").update(english.get(file)).digest("hex").slice(0, 12)} -->\n`;
if (process.argv.includes("--translated")) for (const file of files) if (existsSync(path.join(root, "docs/he", file))) writeFileSync(path.join(root, "docs/he", file), stamp(file) + read(`docs/he/${file}`).replace(/^<!-- follows \w+ -->\n/, ""));

const EN = { lang: "en", folder: "docs", base: "/docs", home: "/", dir: "", title: "Hunch documentation", tail: "Hunch docs", masthead: "What each part does and how you use it.", about: "What Hunch does and how to use it, part by part: memory, sign-off, guards, teams, settings and every command.",
  search: "Search the docs", version: "For version", overview: "Overview", before: "Before", next: "Next", pages: "Documentation", more: "More pages", toc: "On this page", copy: "Copy", linkTo: "Link to", skip: "Skip to content", main: "Main",
  how: "How it works", signoff: "Sign-off", docs: "Docs", blog: "Blog", changelog: "Changelog", start: "Get started", foot: "Hunch. Your project’s memory.", homeLink: "Home", compare: "Compare", privacy: "Privacy", github: "This page on GitHub", other: ["he", "עברית"] };
const HE = { lang: "he", folder: "docs/he", base: "/he/docs", home: "/he", dir: ' dir="rtl"', title: "התיעוד של Hunch", tail: "התיעוד של Hunch", masthead: "מה עושה כל חלק ואיך משתמשים בו.", about: "מה Hunch עושה ואיך משתמשים בו, חלק אחר חלק: זיכרון, אישורים, שמירה על כללים, צוותים, הגדרות וכל הפקודות.",
  search: "חיפוש בתיעוד", version: "לגרסה", overview: "סקירה", before: "הקודם", next: "הבא", pages: "התיעוד", more: "עוד עמודים", toc: "בעמוד הזה", copy: "העתקה", linkTo: "קישור אל", skip: "מעבר לתוכן", main: "ראשי",
  how: "איך זה עובד", signoff: "אישורים", docs: "תיעוד", blog: "בלוג", changelog: "יומן שינויים", start: "מתחילים", foot: "Hunch. הזיכרון של הפרויקט שלכם.", homeLink: "דף הבית", compare: "השוואה", privacy: "פרטיות", github: "העמוד ב-GitHub", other: ["en", "English"],
  behind: (to) => `<p class="behind">העמוד באנגלית עודכן מאז התרגום. <a href="${to}">לעמוד באנגלית</a></p>` };

function build(L) {
isolate = L === HE;
const translated = new Set(files.filter((file) => L === EN || existsSync(path.join(root, L.folder, file))));
const sources = new Map(files.map((file) => [file, translated.has(file) ? read(`${L.folder}/${file}`) : english.get(file)]));
const under = (file, base) => (file === "README.md" ? base : `${base}/${path.posix.basename(file, ".md")}`), route = (file) => under(file, translated.has(file) ? L.base : EN.base);
const current = (file) => L === EN || sources.get(file).startsWith(stamp(file));

const menu = [];
for (const line of sources.get("README.md").split("\n")) {
  if (line.startsWith("## ")) menu.push({ title: line.slice(3).trim(), pages: [] });
  const row = /^\| \[([^\]]+)\]\(([^)]+)\) \| (.+) \|$/.exec(line);
  if (row && menu.length) menu.at(-1).pages.push({ title: row[1], file: row[2], what: row[3] });
}
const pages = menu.flatMap((group) => group.pages.map((page) => ({ ...page, group: group.title })));
const unlisted = files.filter((file) => file !== "README.md" && !pages.some((page) => page.file === file));
if (unlisted.length) throw new Error(`docs/README.md does not list ${unlisted.join(", ")}`);

/** Heading anchors of one file, a repeated heading numbered as GitHub does. */
function anchorsOf(file) {
  const seen = new Map(), all = []; let fence = false;
  for (const line of sources.get(file).split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    const heading = !fence && /^(#{1,4}) (.+)$/.exec(line); if (!heading) continue;
    const base = slug(heading[2]), n = seen.get(base) ?? 0; seen.set(base, n + 1);
    all.push({ level: heading[1].length, text: plain(heading[2]), id: n ? `${base}-${n}` : base });
  }
  return all;
}
/** A translated page keeps the English anchors, so that a link leads to the same place in both. */
function sameAnchors(file, all) {
  if (L === EN || !translated.has(file)) return all;
  const own = EN.anchors.get(file);
  if (!current(file) && all.map((a) => a.level).join() !== own.map((a) => a.level).join()) return all;
  all.forEach((a, i) => { if (a.level !== own[i]?.level) throw new Error(`${L.folder}/${file}: the heading "${a.text}" stands where docs/${file} has "${own[i]?.text ?? "none"}"`); a.id = own[i].id; });
  if (all.length !== own.length) throw new Error(`${L.folder}/${file} lacks the heading "${own[all.length].text}"`);
  return all;
}
const anchors = L.anchors = new Map(files.map((file) => [file, sameAnchors(file, anchorsOf(file))]));

function link(target, from) {
  if (/^https?:/.test(target)) return target;
  const [where, hash] = target.split("#"), file = where ? path.posix.normalize(path.posix.join(path.posix.dirname(from), where)) : from;
  if (!sources.has(file)) {
    if (file.startsWith("../")) return `https://github.com/davesheffer/hunch/blob/main/${file.slice(3)}`;
    throw new Error(`${L.folder}/${from} links to ${target}, which is not a page`);
  }
  if (hash && !anchors.get(file).some((a) => a.id === hash)) throw new Error(`${L.folder}/${from} links to ${target}, and there is no such heading`);
  return `${where ? route(file) : ""}${hash ? `#${hash}` : ""}`;
}
function inline(text, from) {
  const kept = [], keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  const out = esc(text.replace(/(`+)(.+?)\1/g, (_, __, code) => keep(`<code>${esc(code)}</code>`)).replace(/\\([\\`*_{}[\]()#+.!|<>-])/g, (_, char) => keep(esc(char))))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, target) => `<a href="${link(target.replaceAll("&amp;", "&"), from)}">${label}</a>`)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  let html = out; while (/\u0000\d+\u0000/.test(html)) html = html.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n]);
  return html;
}
const chat = (lines, from) => `<blockquote>${lines.join("\n").split(/\n\s*\n/).map((p) => `<p>${inline(p.replace(/\n/g, " "), from)}</p>`).join("")}</blockquote>`;

/** The Markdown that docs/ uses; anything else in there stops the build. */
function render(text, from) {
  const lines = text.split("\n"), out = [], heads = [...anchors.get(from)]; let i = 0;
  const list = (indent) => {
    const ordered = /^\s*\d+\. /.test(lines[i]), items = [];
    while (i < lines.length) {
      const item = /^(\s*)(?:[-*]|\d+\.) (.*)$/.exec(lines[i]); if (!item || item[1].length < indent) break;
      if (item[1].length > indent) { items[items.length - 1] += list(item[1].length); continue; }
      let words = item[2]; i++;
      while (i < lines.length && /^\s+\S/.test(lines[i]) && !/^\s*(?:[-*]|\d+\.) |^\s*```/.test(lines[i])) words += ` ${lines[i++].trim()}`;
      let html = inline(words, from);
      for (;;) {
        // A block that belongs to the item: indented under it, perhaps after a blank line.
        let j = i; while (j < lines.length && !lines[j].trim()) j++;
        if (j < lines.length && /^\s+```/.test(lines[j])) { i = j; html += code(); } else if (j > i && j < lines.length && /^\s+\S/.test(lines[j]) && !/^\s*(?:[-*]|\d+\.) /.test(lines[j])) { i = j; html += `<p>${inline(lines[i++].trim(), from)}</p>`; } else break;
      }
      items.push(html);
      let j = i; while (j < lines.length && !lines[j].trim()) j++;
      const next = /^(\s*)(?:[-*]|\d+\.) /.exec(lines[j] ?? ""); if (j > i && next && next[1].length >= indent) i = j;
    }
    return `<${ordered ? "ol" : "ul"}>${items.map((item) => `<li>${item}</li>`).join("")}</${ordered ? "ol" : "ul"}>`;
  };
  const code = () => {
    const [, indent, tag] = /^(\s*)```(\w*)/.exec(lines[i++]), body = [];
    while (!/^\s*```\s*$/.test(lines[i])) { if (i >= lines.length) throw new Error(`docs/${from}: a code block never ends`); body.push(lines[i++].slice(Math.min(indent.length, /^\s*/.exec(lines[i - 1])[0].length))); }
    i++; const shell = tag === "bash" || tag === "console";
    // In a session only what the reader types is copied.
    const typed = tag === "console" ? body.filter((l) => l.startsWith("$ ")).map((l) => l.slice(2)).join("\n") : "";
    const html = body.map((l) => (shell && l.startsWith("$ ") ? `<i>$</i> <b>${esc(l.slice(2))}</b>` : shell && /^\s*# /.test(l) ? `<i>${esc(l)}</i>` : shell && /\s# /.test(l) ? esc(l).replace(/(\s)(# .*)$/, "$1<i>$2</i>") : esc(l))).join("\n");
    return `<div class="code"><button type="button" class="copy"${typed ? ` data-copy="${esc(typed)}"` : ""}>${L.copy}</button><pre tabindex="0"><code>${html}</code></pre></div>`;
  };
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith("<!--")) { while (!lines[i].includes("-->")) i++; i++; continue; }
    if (/^```/.test(line)) { out.push(code()); continue; }
    const heading = /^(#{1,4}) (.+)$/.exec(line);
    if (heading) { const { id, text: words } = heads.shift(), n = heading[1].length; out.push(`<h${n} id="${esc(id)}">${inline(heading[2], from)}<a class="anchor" href="#${esc(id)}" aria-label="${L.linkTo} ${esc(words)}">#</a></h${n}>`); i++; continue; }
    if (line.startsWith("|")) {
      const rows = []; while (lines[i]?.startsWith("|")) rows.push(lines[i++]);
      const [head, , ...body] = rows.map(cells);
      if (from === "README.md") { out.push(`<div class="cards">${body.map(([title, what]) => { const [, name, to] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(title); return `<a class="card" href="${link(to, from)}"${L === EN || translated.has(to) ? "" : ' hreflang="en"'}><strong>${esc(name)}</strong><span>${inline(what, from)}</span></a>`; }).join("")}</div>`); continue; }
      out.push(`<div class="tbl" tabindex="0" role="region" aria-label="${esc(plain(head.filter(Boolean).join(", ")))}"><table><thead><tr>${head.map((c) => `<th scope="col">${inline(c, from)}</th>`).join("")}</tr></thead><tbody>${body.map((row) => `<tr>${row.map((c) => `<td>${inline(c, from)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`); continue;
    }
    if (line.startsWith(">")) { const quote = []; while (lines[i]?.startsWith(">")) quote.push(lines[i++].replace(/^> ?/, "")); out.push(chat(quote, from)); continue; }
    if (/^(?:[-*]|\d+\.) /.test(line)) { out.push(list(0)); continue; }
    if (/^(?: {4}|<|---|!\[)/.test(line)) throw new Error(`docs/${from}:${i + 1} uses Markdown the website doesn't draw: ${line.slice(0, 60)}`);
    const words = []; while (lines[i]?.trim() && !/^(?:#{1,4} |```|\||>|[-*] |\d+\. |<!--)/.test(lines[i])) words.push(lines[i++]);
    out.push(`<p>${inline(words.join(" "), from)}</p>`);
  }
  return out.join("\n");
}

/** What the search box looks through: every heading with the first words under it. */
function searchable(file, title) {
  const out = [], heads = [...anchors.get(file)]; let fence = false, now = null;
  for (const line of sources.get(file).split("\n")) {
    if (/^\s*```/.test(line)) { fence = !fence; continue; }
    if (!fence && /^#{1,4} /.test(line)) { const h = heads.shift(); now = { p: title, t: h.text, u: `${route(file)}${h.level === 1 && !out.length ? "" : `#${h.id}`}`, x: "" }; out.push(now); continue; }
    if (now && line.trim() && !line.startsWith("<!--") && !/^\|[ -|]*\|$/.test(line) && now.x.length < 700) now.x = `${now.x} ${plain(line.replace(/^\s*(?:[-*>]|\d+\.|\||\$)\s?/, "").replaceAll("|", " "))}`.trim().slice(0, 700);
  }
  return out;
}

const nav = (file) => menu.map((group) => `<div class="group"><h2>${esc(group.title)}</h2>${group.pages.map((page) => `<a href="${route(page.file)}"${page.file === file ? ' aria-current="page"' : ""}>${esc(page.title)}</a>`).join("")}</div>`).join("\n");
function page(file) {
  const at = pages.findIndex((p) => p.file === file), me = pages[at], home = file === "README.md", heads = anchors.get(file), title = home ? L.title : heads[0].text;
  const text = sources.get(file), about = home ? L.about : `${plain(me.what)}.`.replace(/\.\.$/, ".");
  const before = home ? null : pages[at - 1] ?? { title: L.overview, file: "README.md" }, after = home ? null : pages[at + 1];
  const toc = heads.filter((h) => (file === "reference.md" ? h.level <= 2 : h.level === 2)).slice(file === "reference.md" ? 1 : 0);
  const body = render(home ? text.replace(/^# .+\n/m, "") : text, file);
  return `<!DOCTYPE html>
<!-- Written by \`npm run docs:site\` from ${L.folder}/${file}. Change that file and run it again. -->
<html lang="${L.lang}"${L.dir}>
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(home ? title : `${title} — ${L.tail}`)}</title>
<meta name="description" content="${esc(about)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(about)}" />
<meta property="og:image" content="${origin}/hunch-og.png" />
<link rel="canonical" href="${origin}${route(file)}" />${HE.has?.has(file) ? `\n<link rel="alternate" hreflang="en" href="${origin}${under(file, EN.base)}" />\n<link rel="alternate" hreflang="he" href="${origin}${under(file, HE.base)}" />` : ""}
<link rel="icon" href="/hunch-mark.svg" type="image/svg+xml" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&family=Space+Grotesk:wght@400;500;600&display=swap" rel="stylesheet" />${L === HE ? '\n<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Hebrew:wght@400;500;600&display=swap" rel="stylesheet" />' : ""}
<link rel="stylesheet" href="/brand.css" />
<link rel="stylesheet" href="/navigation.css" />
<link rel="stylesheet" href="/night.css" />
<link rel="stylesheet" href="/docs.css" />
<script defer src="/navigation.js"></script>
<script defer src="/docs.js"></script>${home ? '\n<script defer src="/dna-hero.js?v=night-2"></script>' : ""}
</head>
<body class="docs${home ? " docs-home" : ""}">
<a class="skip" href="#main">${L.skip}</a>
<nav class="nav" aria-label="${L.main}">
  <div class="wrap nav-in">
    <a class="brand" href="${L.home}"><span class="brand-mark" aria-hidden="true"></span>hunch</a>
    <div class="nav-links">
      <a href="${L.home}#how" class="hide-s">${L.how}</a>
      <a href="${L.home}#signoff" class="hide-s">${L.signoff}</a>
      <a href="${L.base}" class="hide-xs"${home ? ' aria-current="page"' : ' aria-current="true"'}>${L.docs}</a>
      <a href="${L === EN ? "" : L.home}/blog" class="hide-xs">${L.blog}</a>
      <a href="${L === EN ? "" : L.home}/changelog" class="hide-s">${L.changelog}</a>
      <a href="https://github.com/davesheffer/hunch" class="hide-s">GitHub</a>
${HE.has?.has(file) ? `      <a href="${under(file, L === EN ? HE.base : EN.base)}" lang="${L.other[0]}" hreflang="${L.other[0]}">${L.other[1]}</a>\n` : ""}      <a class="btn" href="${L.home}#start">${L.start}</a>
    </div>
  </div>
</nav>
${home ? `<header class="masthead" data-pose="hero"><canvas id="dna" data-hold="hero" aria-hidden="true"></canvas><div class="wrap"><h1>${L.title}</h1><p>${L.masthead}</p><button type="button" class="find"><span>${L.search}</span><kbd>/</kbd></button><p class="ver">${L.version} ${esc(version)}</p></div></header>
` : ""}<div class="shell">
${home ? "" : `<aside class="side"><button type="button" class="find"><span>${L.search}</span><kbd>/</kbd></button>
<details class="menu"><summary>${esc(me.title)}</summary><nav aria-label="${L.pages}">
<a class="top" href="${L.base}">${L.overview}</a>
${nav(file)}
</nav></details></aside>
`}<main id="main" tabindex="-1">
${home ? "" : `<p class="where">${esc(me.group)}</p>\n`}${current(file) ? "" : L.behind(under(file, EN.base))}${body}
${home ? "" : `<nav class="turn" aria-label="${L.more}">${before ? `<a href="${route(before.file)}"><span>${L.before}</span>${esc(before.title)}</a>` : ""}${after ? `<a class="next" href="${route(after.file)}"><span>${L.next}</span>${esc(after.title)}</a>` : ""}</nav>\n<p class="edit">${L.version} ${esc(version)}. <a href="https://github.com/davesheffer/hunch/blob/main/${L.folder}/${file}">${L.github}</a></p>\n`}</main>
${!home && toc.length > 1 ? `<nav class="toc" aria-label="${L.toc}"><h2>${L.toc}</h2>${toc.map((h) => `<a href="#${esc(h.id)}">${esc(h.text)}</a>`).join("")}</nav>` : ""}
</div>
<footer><div class="wrap"><span>© ${L.foot}</span><span><a href="${L.home}">${L.homeLink}</a> · <a href="${L === EN ? "" : L.home}/changelog">${L.changelog}</a> · <a href="/compare">${L.compare}</a> · <a href="${route("privacy.md")}">${L.privacy}</a> · <a href="https://www.npmjs.com/package/@davesheffer/hunch">npm</a></span></div></footer>
<script defer src="/_vercel/insights/script.js"></script>
<script defer src="/_vercel/speed-insights/script.js"></script>
</body>
</html>
`;
}

const site = path.join(root, "site"), dir = path.join(site, L === EN ? "docs" : "he/docs"), mine = files.filter((file) => translated.has(file));
if (!mine.length) return;
mkdirSync(dir, { recursive: true });
const written = new Set(["index.json"]);
for (const file of mine) {
  const name = `${path.posix.basename(file, ".md")}.html`;
  if (file === "README.md") writeFileSync(`${dir}.html`, page(file)); else { writeFileSync(path.join(dir, name), page(file)); written.add(name); }
}
writeFileSync(path.join(dir, "index.json"), `${JSON.stringify(files.flatMap((file) => searchable(file, file === "README.md" ? L.overview : pages.find((p) => p.file === file).title)))}\n`);
for (const old of readdirSync(dir)) if (!written.has(old)) rmSync(path.join(dir, old));
const behind = mine.filter((file) => !current(file));
console.log(`site/${L === EN ? "docs" : "he/docs"}: ${mine.length} pages for ${version}${behind.length ? `; behind the English: ${behind.join(", ")}` : ""}`);
}

HE.has = new Set(files.filter((file) => existsSync(path.join(root, HE.folder, file))));
if (!HE.has.has("README.md")) HE.has.clear();
build(EN);
if (HE.has.size) build(HE);
