import { setting } from "../setting.js";

console.log(`removing carts older than ${setting("CART_DAYS", "30")} days from ${new URL(setting("DATABASE_URL")).hostname}`);
