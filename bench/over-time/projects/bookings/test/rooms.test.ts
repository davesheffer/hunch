import assert from "node:assert/strict";
import { test } from "node:test";
import { start } from "./help.ts";

test("rooms are listed by name", async () => {
  const app = await start();
  const { body } = await app.call("GET", "/rooms");
  assert.deepEqual(body.rooms.map((r: { name: string }) => r.name), ["Attic", "Birch", "Oak"]);
  assert.equal((await app.call("GET", "/rooms/cellar")).status, 404);
  await app.stop();
});

test("only the front desk changes a room", async () => {
  const app = await start();
  assert.equal((await app.call("PATCH", "/rooms/oak", { as: "m1", body: { seats: 6 } })).status, 403);
  assert.equal((await app.call("PATCH", "/rooms/oak", { as: "m9", body: { seats: 6 } })).body.seats, 6);
  assert.equal((await app.call("PATCH", "/rooms/oak", { as: "m9", body: { seats: 0 } })).status, 400);
  await app.stop();
});
