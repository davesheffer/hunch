import { test } from "node:test";
import assert from "node:assert/strict";
import { hookBootstrap, hookBootstrapV3, renderHookLauncher } from "../src/integrations/hookLauncher.js";

// P4 (security remediation): when the npx fallback must run through a shell
// (npx-cli.js not found), the user is told. The frozen V1 bootstrap shape is
// matched verbatim by installed hooks, so it must NOT gain the notice.

test("V3 fallback announces the shell path", () => {
  assert.match(hookBootstrapV3("1.2.3"), /running the pinned npx package through the shell/);
  assert.match(renderHookLauncher("1.2.3"), /running the pinned npx package through the shell/);
});

test("frozen V1 bootstrap shape is unchanged by the notice", () => {
  assert.doesNotMatch(hookBootstrap("1.2.3"), /through the shell/);
});

test("notice text obeys the frozen-text rules (no $, backtick, !, %, backslash, double quote)", () => {
  const m = hookBootstrapV3("1.2.3").match(/hunch hook: npx-cli\.js not found[^']*/);
  assert.ok(m, "notice present");
  assert.doesNotMatch(m[0], /[$`!%\\"]/);
});
