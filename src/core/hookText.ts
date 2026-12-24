/** The UserPromptSubmit reminder `hunch hook` injects once per session (and with
 *  every correction). Lives in
 *  core so `hunch footprint` measures the exact text the hook sends. */
export const HOOK_REMINDER =
  "Hunch (engineering memory) is available for this repo. It shows a file's rules and past " +
  "decisions by itself when you first edit the file, so a small change needs no hunch_* call. Before you " +
  "plan a larger change, or one whose history matters, call hunch_context(file) once. Use hunch_why with view \"bugs\" " +
  "for a bug that may have come back. Record only what the human decides or corrects.";
