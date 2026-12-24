/** The UserPromptSubmit reminder `hunch hook` injects once per session (and with
 *  every correction). Lives in
 *  core so `hunch footprint` measures the exact text the hook sends. */
export const HOOK_REMINDER =
  "Hunch (engineering memory) is available for this repo. It shows a file's rules and past " +
  "decisions by itself when you first edit the file, so don't look those up one by one. To have " +
  "them before you plan a change, one hunch_context(file) call is enough. Use hunch_why with view \"bugs\" " +
  "for a bug that may have come back. Record only what the human decides or corrects.";
