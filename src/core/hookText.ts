/** The UserPromptSubmit reminder `hunch hook` injects once per session (and with
 *  every correction). Lives in
 *  core so `hunch footprint` measures the exact text the hook sends. */
export const HOOK_REMINDER =
  "Hunch (engineering memory) is available for this repo. A file's rules and past decisions arrive by " +
  "themselves when you work on it: never look them up, and a small change needs no hunch_* call. Before a larger " +
  "change, or one whose history matters, call hunch_context(file) once; for a bug that may have come back, " +
  "hunch_why(symptom, view \"bugs\"). Record only what the human decides or corrects.";
