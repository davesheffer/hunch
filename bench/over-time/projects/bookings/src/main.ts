import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { log } from "./log.ts";
import { outbox } from "./mail.ts";
import { seed } from "./seed.ts";
import { memoryStore } from "./store.ts";

const store = memoryStore();
await seed(store);
const app = createApp({ store, clock: () => new Date(), mail: outbox(store) });
createServer(app).listen(config.port, () => log("info", `bookings-api listens on ${config.port}`));
