/** The UserPromptSubmit reminder `hunch hook` injects once per session (and with
 *  every correction). Lives in
 *  core so `hunch footprint` measures the exact text the hook sends. */
export const HOOK_REMINDER =
  "Hunch, this project's memory, brings a file's rules, decisions and past bugs by itself when you work on it: start with no hunch_* call. " +
  "For a bug that may have come back, hunch_why(symptom, view \"bugs\"). Record only what the human decides, corrects or still weighs (hunch_record_finding with thinking).";
