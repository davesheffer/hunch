import type { Status } from "./types";

export const statusText = (status: Status): string => (status === "open" ? "Open" : "Closed");

/** The start of a text, cut at a word. */
export function excerpt(text: string, max = 80): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : max)}…`;
}
