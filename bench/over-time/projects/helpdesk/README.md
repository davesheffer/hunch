# helpdesk-panel

The panel in which support agents read and answer tickets. React, bundled into one file that other sites load.

```bash
npm install
npm test
npm run typecheck
npm run build      # dist/panel.js
```

- `src/api.ts` is the only place that talks to the server. `App` gets it as a prop, so tests pass their own.
- `src/useTickets.ts` holds the tickets and everything that changes them.
- `src/components/` shows them. Components don't call the api themselves; they get functions.
- `src/format.ts` turns values into text.
- Styles are in `src/styles.css`, class names start with `hd-`.
