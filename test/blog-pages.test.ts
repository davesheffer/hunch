import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Each blog post is a page of its own: its text, title, description, canonical address and share
// image are in the HTML as served. Until December 2026 all posts shared one page, and so one title.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = join(ROOT, "site");
const ORIGIN = "https://www.hunchmemory.com";
const LOCALES = ["en", "he", "ru", "ar", "es"];
const lf = (file: string): string => readFileSync(file, "utf8").replace(/\r\n?/g, "\n");

type Blog = { POSTS: Array<{ slug: string }> };
type Pages = {
  loadBlog(posts: string, i18n: string): Blog;
  renderBlogPost(input: { template: string; blog: Blog; locale: string; slug: string }): string;
  shorten(text: string, max?: number): string;
};
const { loadBlog, renderBlogPost, shorten } = await import("../tooling/blog-post-pages.mjs") as Pages;
const blog = loadBlog(lf(join(SITE, "blog/posts.js")), lf(join(SITE, "blog/i18n.js")));
const slugs = blog.POSTS.map((post) => post.slug);

const blogDir = (locale: string): string => join(SITE, locale === "en" ? "" : locale, "blog");
const pick = (html: string, pattern: RegExp): string => pattern.exec(html)?.[1] ?? "";
const headOf = (html: string) => ({
  title: pick(html, /<title>([^<]*)<\/title>/),
  description: pick(html, /<meta name="description" content="([^"]*)"/),
  canonical: pick(html, /<link rel="canonical" href="([^"]*)"/),
  image: pick(html, /<meta property="og:image" content="([^"]*)"/),
  shareTitle: pick(html, /<meta property="og:title" content="([^"]*)"/),
  shareUrl: pick(html, /<meta property="og:url" content="([^"]*)"/),
});

/** Every post page there is on disk, not only those the list names. */
const pages = LOCALES.flatMap((locale) => readdirSync(blogDir(locale), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name: slug }) => ({ locale, slug, html: lf(join(blogDir(locale), slug, "index.html")) })));

const repeated = (values: string[]): string[] => [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];

test("there is one page per blog post and language, and no page without a post", () => {
  assert.ok(slugs.length >= 24);
  for (const locale of LOCALES) assert.deepEqual(pages.filter((page) => page.locale === locale).map((page) => page.slug).sort(), [...slugs].sort(), locale);
});

test("no two blog pages share a title, a description or a canonical address", () => {
  const heads = pages.map(({ html }) => headOf(html));
  for (const key of ["title", "description", "canonical"] as const) {
    assert.ok(heads.every((head) => head[key]), `every page has a ${key}`);
    assert.deepEqual(repeated(heads.map((head) => head[key])), [], `repeated ${key}`);
  }
});

test("every blog page names itself, its own share image and its text without scripts", () => {
  for (const { locale, slug, html } of pages) {
    const head = headOf(html), at = `${locale}/${slug}`;
    const url = `${ORIGIN}${locale === "en" ? "" : `/${locale}`}/blog/${slug}`;
    assert.equal(head.canonical, url, at);
    assert.equal(head.shareUrl, url, at);
    assert.equal(head.image, `${ORIGIN}/assets/blog/${slug}.jpg`, at);
    assert.ok(statSync(join(SITE, "assets/blog", `${slug}.jpg`)).size > 10_000, `${slug} has no share image: run \`node tooling/generate-blog-cards.mjs\``);
    assert.ok(head.title.startsWith(head.shareTitle), at);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image"/, at);
    assert.match(html, /<h1 class="title">[^<]/, at);
    assert.ok(pick(html, /<div class="prose">([\s\S]*?)<\/article>/).length > 300, `${at} has no text`);
  }
});

test("the English blog pages match the posts and the template", () => {
  const template = lf(join(ROOT, "tooling/blog-post.html"));
  for (const { slug, html } of pages.filter((page) => page.locale === "en")) {
    assert.ok(renderBlogPost({ template, blog, locale: "en", slug }) === html, `site/blog/${slug} is out of date: run \`node tooling/generate-site-locales.mjs\``);
  }
});

test("the sitemap lists every blog page, and nothing links to the old addresses", () => {
  const sitemap = lf(join(SITE, "sitemap.xml"));
  for (const { html } of pages) assert.ok(sitemap.includes(`<loc>${headOf(html).canonical}</loc>`), `${headOf(html).canonical}: run \`npm run site:sitemap\``);
  for (const text of [sitemap, ...pages.map(({ html }) => html), ...LOCALES.map((locale) => lf(join(blogDir(locale), "index.html")))]) assert.doesNotMatch(text, /blog\/post\b(?!\.css)/);
});

test("a long description ends at a sentence, or at a word", () => {
  assert.equal(shorten("Short."), "Short.");
  assert.equal(shorten(`${"a".repeat(70)}. ${"b ".repeat(100)}`), `${"a".repeat(70)}.`);
  assert.equal(shorten(`${"word ".repeat(60)}`, 22), "word word word word…");
});
