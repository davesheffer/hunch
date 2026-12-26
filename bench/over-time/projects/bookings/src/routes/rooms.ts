import { forbidden, notFound, unauthorized } from "../errors.ts";
import type { Router } from "../router.ts";
import type { Room } from "../types.ts";
import { object, text, whole } from "../validate.ts";

export function roomRoutes(router: Router): void {
  router.add("GET", "/rooms", async (_request, { store }) => {
    const rooms = await store.list<Room>("rooms");
    return { status: 200, body: { rooms: rooms.sort((a, b) => a.name.localeCompare(b.name)) } };
  });

  router.add("GET", "/rooms/:id", async ({ params }, { store }) => {
    const room = await store.get<Room>("rooms", params.id);
    if (!room) throw notFound("room");
    return { status: 200, body: room };
  });

  router.add("PATCH", "/rooms/:id", async ({ params, body, member }, { store }) => {
    if (!member) throw unauthorized();
    if (!member.admin) throw forbidden("Only the front desk changes rooms");
    const room = await store.get<Room>("rooms", params.id);
    if (!room) throw notFound("room");
    const change = object(body);
    if ("name" in change) room.name = text(change.name, "name", 60);
    if ("seats" in change) room.seats = whole(change.seats, "seats", 1, 200);
    if ("centsPerHour" in change) room.centsPerHour = whole(change.centsPerHour, "centsPerHour", 0, 100_000);
    await store.put("rooms", room);
    return { status: 200, body: room };
  });
}
