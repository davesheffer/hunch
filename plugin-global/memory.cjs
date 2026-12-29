"use strict";
// Tells a project with Hunch memory from a folder that only holds records.
const F = require("fs"), P = require("path");
/** Hunch's own block in a project's instruction files, as src/integrations/claudemd.ts writes it. */
const told = (dir) => ["CLAUDE.md", "AGENTS.md"].some((f) => { try { return F.readFileSync(P.join(dir, f), "utf8").includes("<!-- HUNCH:START"); } catch { return false; } });
/** A project from before config.json has a manifest only, and so has the separate repository that keeps another
 *  project's memory. Only the project has Hunch's instructions, or a local.json that names such a repository.
 *  `has` says whether .hunch holds a file. A search index alone is a leftover. */
const marked = (dir, has) => has("config.json") || has("team.json") || (has("manifest.json") && (has("local.json") || told(dir)));
const memoryIn = (dir) => marked(dir, (f) => F.existsSync(P.join(dir, ".hunch", f)));
module.exports = { marked, memoryIn };
