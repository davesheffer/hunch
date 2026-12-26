export const config = {
  port: Number(process.env.PORT ?? 8080),
  logLevel: process.env.LOG_LEVEL ?? "info",
  /** Largest request body we read, in bytes. */
  maxBody: 64 * 1024,
  /** A booking can be made at most this many days ahead. */
  maxDaysAhead: 90,
  /** Longest booking, in hours. */
  maxHours: 8,
};
