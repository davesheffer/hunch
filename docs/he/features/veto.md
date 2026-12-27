<!-- follows 2db490c344a4 -->
# הווטו

כשפרויקט דוחה משהו, Hunch זוכר את זה. אם שינוי מאוחר יותר מחזיר אותו, אתם שומעים על זה.

## מתי משתמשים בזה

לא צריך לעשות כלום. זה עובד לכל החלטה שכתוב בה מה נדחה. זה שימושי כשאנשים ועוזרים מתחלפים הרבה, כי רעיון טוב שכבר ניסו נראה חדש לכל מי שלא היה שם.

## בצ'אט

כששומרים החלטה, אומרים מה דחיתם:

> תשמור כהחלטה: התור נשאר ב-Postgres. דחינו את Redis, כי זה עוד שירות אחד שצריך לדאוג לו בלילה.

בתשובה Hunch אומר על מה הוא ישמור:

```console
Hunch warns when a change brings back "Redis for the queue"
(the container image redis, ... or the package redis, ioredis, ... or the command redis-server, redis-cli,
anywhere in the repository).
```

אחר כך, כששינוי מוסיף את זה:

```console
$ hunch check --working
Brings back 1 approach(es) this project decided against:

  ⚠ “One Postgres, no Redis” (dec_f5b7209041) (a warning)
      rejected: Redis for the queue
      chosen:   The shop keeps its queue in Postgres.
      seen in:  image redis:7, compose.yaml
      decided:  written down by an assistant, not confirmed by a person, 2026-12-25

  If this is on purpose, record a new decision that supersedes the old one.
```

רואים את זה כשהעוזר עומד לעשות את השינוי, כשעושים commit, וב-pull request.

אפשר לדחות דבר רק לשימוש אחד. "Redis sessions" ו-"JWT in localStorage" מזהירים כשהשינוי קשור ל-sessions או ל-localStorage. השימוש ב-Redis בתור cache נשאר חופשי.

## בטרמינל

| פקודה | מה היא עושה |
| --- | --- |
| `hunch veto` | בודקת את מה שב-staging |
| `hunch veto --base main` | בודקת branch שלם |
| `hunch veto backfill` | מראה על מה Hunch שומר, ומה הוא לא יכול לבדוק |

```console
$ hunch veto backfill
Hunch notices when a change brings back 1 of 1 rejected alternative(s) in 1 decision(s);
0 can't be checked automatically …
These warn. To make one block, a person confirms it: hunch review --accept <decision-id>
```

## להפוך אותו לחוסם

הווטו מזהיר. כדי לתת לו לעצור שינוי, אדם מקבל את ההחלטה עם `hunch review --accept <id>`, או עונה "apply as blocking" ב[אישור](sign-off.md). לפני כן Hunch מראה מה היה נעצר.

## בצוות

כולם מקבלים אזהרה, לא משנה מי קיבל את ההחלטה. [הבדיקה של ה-pull request](hunch-guard.md) מכסה גם אנשים שלא משתמשים ב-Hunch.

## מגבלות

- אפשר לשמור על דברים ש-Hunch יודע לזהות: חבילה, container image, פקודה, שם בקוד. "לעגל כל פריט" הוא רעיון. זוכרים אותו ומציגים אותו, אבל אי אפשר לבדוק אותו. אז התשובה אומרת "can't be checked automatically".
- הרבה פעמים `hunch new decision` לא יכול לדעת על מה לשמור. בצ'אט העוזר מציין את החבילות ואת ה-images, וזה עובד טוב יותר.

## בעיות נפוצות

**האזהרה נכונה, אבל שינינו את דעתנו.** שומרים החלטה חדשה ונותנים לה להחליף את הישנה: `hunch supersede <old> --by <new>`. האזהרה נפסקת.
