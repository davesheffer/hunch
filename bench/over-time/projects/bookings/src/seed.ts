import type { Store } from "./store.ts";
import type { Member, Room } from "./types.ts";

export const ROOMS: Room[] = [
  { id: "oak", name: "Oak", seats: 4, opens: 8, closes: 18, centsPerHour: 1250 },
  { id: "birch", name: "Birch", seats: 8, opens: 8, closes: 20, centsPerHour: 2000 },
  { id: "attic", name: "Attic", seats: 20, opens: 9, closes: 23, centsPerHour: 4575 },
];

export const MEMBERS: Member[] = [
  { id: "m1", name: "Iris", email: "iris@example.test", admin: false },
  { id: "m2", name: "Tom", email: "tom@example.test", admin: false },
  { id: "m9", name: "Front desk", email: "desk@example.test", admin: true },
];

export async function seed(store: Store): Promise<void> {
  for (const room of ROOMS) await store.put("rooms", room);
  for (const member of MEMBERS) await store.put("members", member);
}
