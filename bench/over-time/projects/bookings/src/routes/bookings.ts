import { config } from "../config.ts";
import { badRequest, conflict, forbidden, notFound, unauthorized } from "../errors.ts";
import type { Router } from "../router.ts";
import type { Store } from "../store.ts";
import type { Booking, Room } from "../types.ts";
import { HOUR, hour, object, text } from "../validate.ts";

export const hoursOf = (booking: Pick<Booking, "start" | "end">) => (Date.parse(booking.end) - Date.parse(booking.start)) / HOUR;

/** What a member sees of a booking. */
export function view(booking: Booking) {
  const { id, roomId, start, end } = booking;
  return { id, roomId, start, end };
}

/** Throws when the room can't be booked for this time. `ignore` is a booking that may overlap: the one that moves. */
export async function checkFree(store: Store, room: Room, start: Date, end: Date, now: Date, ignore?: string): Promise<void> {
  if (end <= start) throw badRequest("end is not after start");
  if (start < now) throw badRequest("start is in the past");
  if (start.getTime() - now.getTime() > config.maxDaysAhead * 24 * HOUR) throw badRequest(`Book at most ${config.maxDaysAhead} days ahead`);
  const hours = (end.getTime() - start.getTime()) / HOUR;
  if (hours > config.maxHours) throw badRequest(`Book at most ${config.maxHours} hours`);
  const opens = start.getUTCHours();
  if (opens < room.opens || opens + hours > room.closes) throw badRequest(`${room.name} is open from ${room.opens}:00 to ${room.closes}:00`);
  const all = await store.list<Booking>("bookings");
  const taken = all.some((b) => b.id !== ignore && b.roomId === room.id && Date.parse(b.start) < end.getTime() && Date.parse(b.end) > start.getTime());
  if (taken) throw conflict(`${room.name} is taken at that time`);
}

export function bookingRoutes(router: Router): void {
  router.add("GET", "/bookings", async ({ member }, { store }) => {
    if (!member) throw unauthorized();
    const all = await store.list<Booking>("bookings");
    const mine = all.filter((b) => b.memberId === member.id).sort((a, b) => a.start.localeCompare(b.start));
    return { status: 200, body: { bookings: mine.map(view) } };
  });

  router.add("POST", "/bookings", async ({ body, member }, { store, clock, mail }) => {
    if (!member) throw unauthorized();
    const input = object(body);
    const room = await store.get<Room>("rooms", text(input.roomId, "roomId"));
    if (!room) throw notFound("room");
    const start = hour(input.start, "start");
    const end = hour(input.end, "end");
    await checkFree(store, room, start, end, clock());
    const booking: Booking = {
      id: `b${await store.increment("bookings")}`,
      roomId: room.id,
      memberId: member.id,
      start: start.toISOString(),
      end: end.toISOString(),
      createdAt: clock().toISOString(),
    };
    await store.put("bookings", booking);
    await mail.queue({ to: member.email, subject: `${room.name} is booked`, text: `${room.name}, from ${booking.start} to ${booking.end}.` });
    return { status: 201, body: view(booking) };
  });

  router.add("GET", "/bookings/:id", async ({ params, member }, { store }) => {
    if (!member) throw unauthorized();
    const booking = await store.get<Booking>("bookings", params.id);
    if (!booking) throw notFound("booking");
    if (booking.memberId !== member.id) throw forbidden("This is not your booking");
    return { status: 200, body: view(booking) };
  });
}
