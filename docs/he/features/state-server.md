<!-- follows 11bf72f74079 -->
# שרת המצב

מאפשר לכמה סוכנים לחלוק רשומות גם כשהם לא עובדים באותו repository. לדוגמה: סוכן תמיכה רושם הבטחה ללקוח, וסוכן אחר רואה שהיא עדיין פתוחה.

אם אתם רוצים רק זיכרון לפרויקט קוד, אתם לא צריכים את זה. ראו [צוות](team.md).

## הפעלה

```console
$ hunch serve init --partition organization:acme --root ./acme --principal support-agent
token for support-agent (shown once — only its sha256 is stored): …
$ hunch serve
hunch 2.4.1 serving nuryel.state/1 on http://127.0.0.1:7474 — organization/acme (1 principal(s))
Shared state view: http://127.0.0.1:7474/operator
```

האפשרות `--partition` אומרת של מי הרשומות: `organization`, `team`, `user` או `repository`, ושם. האפשרות `--principal` היא הסוכן שמקבל את ה-token.

כדי לראות את הרשומות, פותחים את `/operator` בדפדפן. העמוד הוא לקריאה בלבד.

## כתיבה וקריאה

```bash
export HUNCH_STATE_TOKEN=<the token>
```

הקובץ `promise.json`:

```json
{
  "scope": { "kind": "organization", "id": "acme" },
  "facet": "commitments",
  "idempotency_key": "northwind-export-1",
  "record": {
    "schema": "nuryel.commitment/1",
    "scope": { "kind": "organization", "id": "acme" },
    "subject": "customer:northwind",
    "title": "Send Northwind the export",
    "owner": "support-agent",
    "due": "2027-01-15",
    "status": "open",
    "valid_from": "2026-12-25T10:00:00Z",
    "valid_to": null,
    "provenance": { "source": "agent_recorded", "confidence": 0.8, "evidence": [] }
  }
}
```

```console
$ hunch state write --input promise.json
{"schema":"nuryel.state.write/1","record_id":"ncm_f0dd16313e5e3ae15986d615", … "outcome":"created", …}

$ hunch state --pretty read --scope organization:acme --subject customer:northwind
  "in_force": [ { "facet": "commitments", "id": "ncm_f0dd16313e5e3ae15986d615", … } ]
```

השדה `idempotency_key` הוא שם שאתם בוחרים לכתיבה הזאת. אם אותה כתיבה נשלחת פעמיים, היא נשמרת פעם אחת.

| פקודה | מה היא עושה |
| --- | --- |
| `hunch state subscribe --scope organization:acme --after 0` | מראה מה השתנה מנקודה מסוימת |
| `hunch state records --scope organization:acme --ids <id>` | מביאה רשומות לפי מזהה |
| `hunch serve revoke --principal support-agent` | מבטלת את הגישה של סוכן |

סוכנים מגיעים לאותן רשומות דרך MCP, בכתובת `/nuryel/v1/mcp`, ותוכנות דרך לקוח ה-TypeScript `@davesheffer/hunch/state`.

## סוגי רשומות

הסוגים הם `decisions`, `constraints`, `bugs`, `findings`, `receipts` (עבודה שנעשתה), `commitments` (הבטחות), `derived` (סיכומים), `entities`, `relationships` ו-`conventions`.

## מגבלות

- השרת מאזין רק במכונה שהוא רץ עליה. כדי להגיע אליו ממקום אחר, אתם שמים לפניו חיבור מאובטח.
- אתם מריצים אותו ואתם אחראים לגיבויים. אין גרסה מתארחת.
- הוא שומר מה שסוכנים כותבים. הוא לא בודק אם זה נכון.
