import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, fakeApi, fireEvent, screen, show, ticket, waitFor } from "./help";

afterEach(cleanup);
const rows = () => screen.getAllByRole("listitem").map((row) => row.textContent);

test("shows the tickets, newest first", async () => {
  await show(fakeApi([ticket("1"), ticket("2", { updatedAt: "2026-05-04T11:00:00Z", status: "closed" })]));
  assert.match(rows()[0]!, /Subject 2.*Closed/);
  assert.match(rows()[1]!, /Subject 1.*Open/);
});

test("an agent answers and closes a ticket", async () => {
  const api = fakeApi([ticket("1")]);
  await show(api);
  fireEvent.click(screen.getByRole("button", { name: /Subject 1/ }));
  fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "Try again now" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await screen.findByText("Try again now");
  fireEvent.click(screen.getByRole("button", { name: "Close ticket" }));
  await screen.findByRole("button", { name: "Open again" });
  assert.deepEqual(api.calls, ["list()", 'reply("1", "Try again now")', 'setStatus("1", "closed")']);
});

test("a new ticket opens after it was made", async () => {
  await show(fakeApi([]));
  fireEvent.click(screen.getByRole("button", { name: "New ticket" }));
  fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "No invoice" } });
  fireEvent.change(screen.getByLabelText("Question"), { target: { value: "Where is it?" } });
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  await screen.findByRole("heading", { name: "No invoice" });
});

test("says so when something fails", async () => {
  await show(fakeApi([], { list: async () => { throw new Error("down"); } }));
  await waitFor(() => assert.match(screen.getByRole("alert").textContent!, /could not be loaded/));
});
