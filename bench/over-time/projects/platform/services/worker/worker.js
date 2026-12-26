import { setting } from "./setting.js";

const every = Number(setting("POLL_MS", "1000"));
let stopping = false;
process.on("SIGTERM", () => { stopping = true; });

while (!stopping) {
  // The queue client lives in a private package; here it only polls.
  await new Promise((done) => setTimeout(done, every));
}
