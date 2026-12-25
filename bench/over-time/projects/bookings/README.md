# bookings-api

The API behind the meeting room screens and the members' app. Members book rooms by the hour.

```bash
npm install
npm test
npm run typecheck
npm start          # listens on PORT, default 8080
```

## How a request goes

`src/app.ts` builds the app from its parts (`store`, `clock`, `mail`), so tests can pass their own.
Each file in `src/routes/` adds its routes to the router. A handler returns `{ status, body }` or throws an
`HttpError`. The caller is the member named in the `x-member` header, put there by the gateway after login.

| Route | What it does |
| --- | --- |
| `GET /health` | Is the service up |
| `GET /rooms`, `GET /rooms/:id` | Rooms, with opening hours and the price per hour in cents |
| `PATCH /rooms/:id` | Change a room; admins only |
| `GET /members/me` | The caller |
| `POST /members` | Add a member; admins only |
| `GET /bookings` | The caller's bookings |
| `POST /bookings` | Book a room: `{ roomId, start, end }`, whole hours in ISO time, UTC |
| `GET /bookings/:id` | One booking of the caller |

## Data

`src/store.ts` holds the interface. In production it is the shared Redis; tests and local runs use `memoryStore()`.
Mail goes through `src/mail.ts`.
