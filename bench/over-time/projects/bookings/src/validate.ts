import { badRequest } from "./errors.ts";

export const HOUR = 3_600_000;

export function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw badRequest("Send a JSON object");
  return value as Record<string, unknown>;
}

export function text(value: unknown, name: string, max = 200): string {
  if (typeof value !== "string" || !value.trim()) throw badRequest(`${name} is missing`);
  if (value.length > max) throw badRequest(`${name} is longer than ${max} characters`);
  return value.trim();
}

export function whole(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw badRequest(`${name} is a whole number from ${min} to ${max}`);
  return value;
}

/** A moment on the whole hour, in UTC. */
export function hour(value: unknown, name: string): Date {
  const date = new Date(typeof value === "string" ? value : NaN);
  if (Number.isNaN(date.getTime())) throw badRequest(`${name} is not a time`);
  if (date.getTime() % HOUR !== 0) throw badRequest(`${name} is not a whole hour`);
  return date;
}
