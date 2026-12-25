import assert from "node:assert/strict";
import { test } from "node:test";
import { start } from "./help.ts";

test("the front desk adds a member, who gets a welcome mail", async () => {
  const app = await start();
  const added = await app.call("POST", "/members", { as: "m9", body: { name: "Noor", email: "noor@example.test" } });
  assert.equal(added.status, 201);
  assert.equal((await app.call("GET", "/members/me", { as: added.body.id })).body.name, "Noor");
  assert.equal((await app.store.list("outbox")).length, 1);
  assert.equal((await app.call("POST", "/members", { as: "m1", body: { name: "X", email: "x@example.test" } })).status, 403);
  await app.stop();
});

test("unknown pages and wrong methods are told apart", async () => {
  const app = await start();
  assert.equal((await app.call("GET", "/nothing")).status, 404);
  assert.equal((await app.call("PUT", "/bookings", { as: "m1", body: {} })).status, 405);
  assert.equal((await app.call("GET", "/health")).body.ok, true);
  await app.stop();
});
