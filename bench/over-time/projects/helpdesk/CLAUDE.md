# helpdesk-panel

React 19 with TypeScript. No state library, no component library, no date library; please keep it that way.

- After a change: `npm test` and `npm run typecheck`.
- Tests use Testing Library and look for things the way a person does: by role, label and text.
- Every input has a label, every button a text.
- `App` takes `api` and `now` (a function that returns the current Date) as props. Don't call `new Date()` in components.
- I commit myself, after looking at it.
