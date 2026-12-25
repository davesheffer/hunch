# bookings-api

REST API for room bookings. TypeScript on Node, no framework, no runtime dependencies.

- Run `npm test` and `npm run typecheck` after a change.
- Only erasable TypeScript: no enums, no parameter properties. Import with the `.ts` ending.
- New routes go in the matching file in `src/routes/` and get a test.
- Times are ISO strings in UTC. Get the current time from `clock`, never from `Date.now()`.
- Keep the route table in README.md up to date.
- Don't commit; I look at the change and commit it myself.
