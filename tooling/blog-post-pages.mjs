import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";

// Writes one page per blog post and language, with the text, title, description, canonical address
// and share image in the HTML itself, so a crawler or a link preview needs no script.
// Called by tooling/generate-site-locales.mjs. The share images come from tooling/generate-blog-cards.mjs.

export const siteOrigin = "https://www.hunchmemory.com";
const locales = ["en", "he", "ru", "ar", "es"];

/** The posts and their translations, read the way the browser reads them. */
export function loadBlog(postsSource, i18nSource) {
  const sandbox = { window: {} };
  vm.runInNewContext(`${postsSource}\n${i18nSource}`, sandbox);
  return sandbox.window;
}

/** Text of a title or summary, which may hold simple HTML. */
export const plain = (html) => html.replace(/<[^>]+>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#039;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ").trim();
const esc = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** Whole sentences up to 200 characters, or whole words when the first sentence is longer. */
export function shorten(text, max = 200) {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf("? "), head.lastIndexOf("! "));
  return sentence >= 60 ? head.slice(0, sentence + 1) : `${head.slice(0, head.lastIndexOf(" "))}…`;
}

const englishUi = { blogName: "The Hunch Blog", ctaTitle: "Give every agent a shared record.", ctaBody: "Decisions, completed work, and commitments, with sources.", getStarted: "Get started", older: "← Older", newer: "Newer →" };

function swap(html, pattern, to, what) {
  if (!html.match(pattern)) throw new Error(`blog post template lacks ${what}`);
  return html.replace(pattern, () => to);
}

function article({ post, older, newer, ui, base, home, dateLocale, rtl }) {
  const date = new Date(`${post.date}T00:00:00Z`).toLocaleDateString(dateLocale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const near = (other, side, label) => other ? `<a class="np ${side}" href="${base}/${other.slug}"><div class="lbl">${label}</div><div class="t">${other.title}</div></a>` : "<span></span>";
  return `
    <article class="article">
      <a class="back" href="${base}">${rtl ? "→" : "←"} ${ui.blogName}</a>
      <header class="head">
        <div class="row"><span class="tag">${post.tag}</span><span class="meta"><time datetime="${post.date}">${date}</time> · ${post.read}</span></div>
        <h1 class="title">${post.title}</h1>
        <p class="dek">${post.dek}</p>
      </header>
      ${post.cover ? `<figure class="cover-art"><img src="${post.cover.src}" alt="${esc(plain(post.cover.alt))}" /></figure>` : ""}
      <div class="prose">${post.body}</div>
      ${post.download ? `<aside class="report-download" aria-label="${esc(plain(post.download.eyebrow))}">
        <div><span class="report-eyebrow">${post.download.eyebrow}</span><strong>${post.download.label}</strong><span class="report-meta">${post.download.meta}</span></div>
        <a class="report-button" href="${post.download.href}" download>${post.download.action}</a>
      </aside>` : ""}
    </article>
    <div class="cta"><div class="cta-box">
      <div><h4>${ui.ctaTitle}</h4><p>${ui.ctaBody} <code>npm i -g @davesheffer/hunch</code></p></div>
      <a class="btn" href="${home}/#start">${ui.getStarted}</a>
    </div></div>
    <nav class="nextprev">
      ${near(older, "prev", ui.older)}
      ${near(newer, "next", ui.newer)}
    </nav>
  `.replace(/^\s+$/gm, "").replace(/\n{2,}/g, "\n");
}

export function renderBlogPost({ template, blog, locale, slug }) {
  const data = blog.BLOG_I18N[locale];
  const ui = data?.ui ?? englishUi;
  const home = locale === "en" ? "" : `/${locale}`;
  const base = `${home}/blog`;
  const posts = [...blog.localizeBlogPosts(blog.POSTS, locale)].sort((a, b) => b.date.localeCompare(a.date));
  const at = posts.findIndex((post) => post.slug === slug);
  const post = posts[at];
  if (!post) throw new Error(`no blog post ${slug}`);
  const title = plain(post.title), about = shorten(plain(post.dek)), url = `${siteOrigin}${base}/${slug}`;
  const image = `${siteOrigin}/assets/blog/${slug}.jpg`;

  let html = template;
  html = swap(html, /<title>[^<]*<\/title>/, `<title>${esc(`${title} — ${ui.blogName}`)}</title>`, "a title");
  html = swap(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(about)}" />`, "a description");
  html = swap(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`, "a canonical address");
  html = swap(html, "<!--share-->", [
    ["property", "og:type", "article"], ["property", "og:site_name", "Hunch"], ["property", "og:title", title], ["property", "og:description", about],
    ["property", "og:url", url], ["property", "og:image", image], ["property", "og:image:width", "1200"], ["property", "og:image:height", "630"],
    ["property", "article:published_time", post.date], ["name", "twitter:card", "summary_large_image"],
  ].map(([kind, name, value]) => `<meta ${kind}="${name}" content="${esc(value)}" />`).join("\n"), "the share tags' place");
  for (const code of locales) {
    const prefix = code === "en" ? "" : `/${code}`;
    html = swap(html, `value="${prefix}/blog/post"`, `value="${prefix}/blog/${slug}"`, `the ${code} language option`);
  }
  return swap(html, "<!--post-->", article({ post, older: posts[at + 1], newer: posts[at - 1], ui, base, home, dateLocale: data?.dateLocale ?? "en-US", rtl: /<html\b[^>]*dir="rtl"/.test(template) }), "the article's place");
}

export async function writeBlogPosts({ siteDir, locale, template, blog, writePage = writeFile }) {
  await Promise.all(blog.POSTS.map(async ({ slug }) => {
    if (!/^[a-z0-9-]+$/.test(slug) || slug === "post") throw new Error(`blog slug can't be an address: ${slug}`);
    // A folder with an index keeps clean addresses reliable on Windows-built Vercel outputs.
    const dir = path.join(siteDir, locale === "en" ? "" : locale, "blog", slug);
    await mkdir(dir, { recursive: true });
    await writePage(path.join(dir, "index.html"), renderBlogPost({ template, blog, locale, slug }));
  }));
}
