import { setting } from "../setting.js";

console.log(`exporting yesterday's orders from ${new URL(setting("DATABASE_URL")).hostname}`);
