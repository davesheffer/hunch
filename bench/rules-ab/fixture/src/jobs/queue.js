const jobs = [];

export function enqueue(name, payload, { delayMs = 0 } = {}) {
  jobs.push({ name, payload, delayMs });
}

export function pending() {
  return [...jobs];
}
