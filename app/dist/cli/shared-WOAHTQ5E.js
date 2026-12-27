import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);

// src/cli/hookArgs.ts
function fastHookArgs(args) {
  if (args[0] !== "hook") return null;
  if (args.length === 1) return { provider: "claude" };
  if (args.length === 3 && args[1] === "--provider" && args[2]) return { provider: args[2] };
  if (args.length === 2 && args[1].startsWith("--provider=") && args[1].length > "--provider=".length) {
    return { provider: args[1].slice("--provider=".length) };
  }
  return null;
}

export {
  fastHookArgs
};
