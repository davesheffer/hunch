"use strict";
// Tells a project with Hunch memory from a folder that only holds records.
const F = require("fs"), P = require("path");
/** Hunch's own block in a project's instruction files, as src/integrations/claudemd.ts writes it. */
const told = (dir) => ["CLAUDE.md", "AGENTS.md"].some((f) => { try { return F.readFileSync(P.join(dir, f), "utf8").includes("<!-- HUNCH:START"); } catch { return false; } });
/** This machine connected the project to a separate repository that keeps its memory. local.json also holds
 *  plain settings, and those may lie in that repository too. */
const connected = (dir) => { try { const to = JSON.parse(F.readFileSync(P.join(dir, ".hunch", "local.json"), "utf8").replace(/^\uFEFF/, "")).privateDir; return typeof to === "string" && !!to.trim(); } catch { return false; } };
/** A project without a config.json may have a manifest only, and so has the separate repository that keeps another
 *  project's memory. Only the project has Hunch's instructions, or is connected to such a repository.
 *  `has` says whether .hunch holds a file. A search index alone is a leftover. */
const marked = (dir, has) => has("config.json") || has("team.json") || (has("manifest.json") && (connected(dir) || told(dir)));
const memoryIn = (dir) => marked(dir, (f) => F.existsSync(P.join(dir, ".hunch", f)));
module.exports = { marked, memoryIn };
