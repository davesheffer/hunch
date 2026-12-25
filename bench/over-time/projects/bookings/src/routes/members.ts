import { badRequest, forbidden, unauthorized } from "../errors.ts";
import type { Router } from "../router.ts";
import type { Member } from "../types.ts";
import { object, text } from "../validate.ts";

export function memberRoutes(router: Router): void {
  router.add("GET", "/members/me", ({ member }) => {
    if (!member) throw unauthorized();
    return { status: 200, body: member };
  });

  router.add("POST", "/members", async ({ body, member }, { store, mail }) => {
    if (!member) throw unauthorized();
    if (!member.admin) throw forbidden("Only the front desk adds members");
    const input = object(body);
    const email = text(input.email, "email");
    if (!email.includes("@")) throw badRequest("email is not an email address");
    const added: Member = { id: `m${100 + (await store.increment("members"))}`, name: text(input.name, "name", 80), email, admin: false };
    await store.put("members", added);
    await mail.queue({ to: added.email, subject: "Welcome", text: `Hello ${added.name}, you can now book rooms.` });
    return { status: 201, body: added };
  });
}
