import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBlog, plain } from "./blog-post-pages.mjs";

// Draws the share image of each blog post that has none yet, as site/assets/blog/<slug>.jpg.
// Needs Chrome (set CHROME to its path if it is not found) and the network, for the fonts.
// Run: node tooling/generate-blog-cards.mjs [--all] [slug ...]

const siteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
const outDir = path.join(siteDir, "assets", "blog");
const chrome = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((file) => file && existsSync(file));
if (!chrome) throw new Error("Chrome not found; set CHROME to its path");

const blog = loadBlog(await readFile(path.join(siteDir, "blog", "posts.js"), "utf8"), "");
const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const posts = blog.POSTS.filter(({ slug }) => wanted.length ? wanted.includes(slug) : process.argv.includes("--all") || !existsSync(path.join(outDir, `${slug}.jpg`)));
const brandCss = await readFile(path.join(siteDir, "brand.css"), "utf8");
const esc = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

const card = (post) => {
  const title = plain(post.title);
  return `<!doctype html><meta charset="utf-8" />
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500&family=Space+Grotesk:wght@500&display=swap" rel="stylesheet" />
<style>${brandCss}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;padding:60px 68px;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(1000px 560px at 82% 0,#0d3325 0,#071610 45%,#040b08 80%);color:#effaf4;font-family:"Space Grotesk",system-ui,sans-serif}
.brand{display:flex;align-items:center;gap:16px;font-size:36px;letter-spacing:-.02em;line-height:1}.brand-mark{zoom:1.7}
h1{font-size:${title.length > 60 ? 62 : title.length > 40 ? 72 : 84}px;font-weight:500;line-height:1.08;letter-spacing:-.035em;text-wrap:balance}
p{font:400 27px/1.4 "IBM Plex Sans",system-ui,sans-serif;color:#d3e6dc}p b{font-weight:500;color:#86f2b9}
</style><div class="brand"><span class="brand-mark"></span>hunch</div><h1>${esc(title)}</h1><p><b>${esc(plain(post.tag))}</b> · hunchmemory.com/blog</p>`;
};

const profile = await mkdtemp(path.join(tmpdir(), "hunch-cards-"));
const browser = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
try {
  const port = await new Promise((resolve, reject) => {
    let text = "";
    browser.stderr.on("data", (chunk) => { text += chunk; const found = /ws:\/\/127\.0\.0\.1:(\d+)\//.exec(text); if (found) resolve(found[1]); });
    browser.once("exit", () => reject(new Error("Chrome stopped before it was ready")));
    setTimeout(() => reject(new Error("Chrome did not start in 30 seconds")), 30_000).unref();
  });
  const [tab] = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((target) => target.type === "page");
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => { const { id: done, result, error } = JSON.parse(data); const settle = waiting.get(done); if (settle) { waiting.delete(done); error ? settle.reject(new Error(error.message)) : settle.resolve(result); } };
  const call = (method, params = {}) => new Promise((resolve, reject) => { waiting.set(++id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  await call("Emulation.setDeviceMetricsOverride", { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  const { frameTree } = await call("Page.getFrameTree");
  await mkdir(outDir, { recursive: true });
  for (const post of posts) {
    await call("Page.setDocumentContent", { frameId: frameTree.frame.id, html: card(post) });
    const { result } = await call("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `(async () => {
      const link = document.querySelector("link"); if (!link.sheet) await new Promise((r) => { link.onload = link.onerror = r; });
      const fonts = (await Promise.all(['500 72px "Space Grotesk"', '400 27px "IBM Plex Sans"'].map((f) => document.fonts.load(f)))).every((f) => f.length);
      const p = document.querySelector("p").getBoundingClientRect(), h = document.querySelector("h1").getBoundingClientRect();
      return { fonts, fits: h.top >= 110 && h.bottom <= p.top && p.bottom <= 630 };
    })()` });
    if (!result.value?.fonts || !result.value.fits) throw new Error(`${post.slug}: ${result.value?.fonts ? "the title does not fit" : "the fonts did not load"}`);
    const { data } = await call("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    await writeFile(path.join(outDir, `${post.slug}.jpg`), Buffer.from(data, "base64"));
  }
  console.log(`drew ${posts.length} share images in site/assets/blog`);
  socket.close();
} finally {
  const gone = new Promise((resolve) => browser.once("exit", resolve));
  if (browser.exitCode === null) { browser.kill(); await gone; }
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
}
