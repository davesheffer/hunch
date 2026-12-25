/** The UserPromptSubmit reminder `hunch hook` injects once per session (and with
 *  every correction). Lives in
 *  core so `hunch footprint` measures the exact text the hook sends. */
export const HOOK_REMINDER =
  "Hunch (engineering memory): a file's rules, decisions and past bugs arrive by themselves when you work on it; " +
  "never look them up. Before a larger change call hunch_context(file) once; for a bug that may have come back, " +
  "hunch_why(symptom, view \"bugs\"). Record only what the human decides or corrects, or is still weighing (hunch_record_finding with thinking).";
