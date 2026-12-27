<!-- follows 56584c65c41d -->
# מדיניות

מדיניות שומרת על מבנה הקוד כמו שהחלטתם: איזה חלק רשאי לקרוא לאיזה. לפני שמפעילים אותה, Hunch בודק אותה על ההיסטוריה שלכם.

## מה מתאים לי?

| מה רוצים להגיד | במה משתמשים |
| --- | --- |
| "לא להשתמש בחבילה הזאת" או "לא לכתוב את זה" | [כלל](memory.md) |
| "הפונקציה הזאת אף פעם לא מגיעה לפונקציה ההיא" | בדיקת מבנה, בהמשך |
| אותו דבר, אבל חוסם, לצוות גדול, ואחרי ניסוי | מדיניות |

ברוב הפרויקטים לא צריך מדיניות.

## בדיקת מבנה

```console
$ hunch conform --add "formatPrice never reads a session" \
    --assert not-calls --subject formatPrice --object readSession --transitive
```

הערך של `--subject` הוא שם של פונקציה, או `file:name`. הערך של `--assert` יכול להיות `calls`, `not-calls`, `imports`, `not-imports` או `exists`. האפשרות `--transitive` מחשיבה גם דרכים עקיפות.

אחרי זה `hunch conform` בודק את כולן. בדיקה חדשה היא טיוטה. היא לא מכשילה כלום עד שאדם מקבל אותה עם `hunch review --accept <id>`. מאז, `hunch conform --strict` נכשל כשהיא נשברת.

## מבדיקה למדיניות

| שלב | פקודה | מי |
| --- | --- | --- |
| יוצרים טיוטה מתוך ההחלטה | `hunch policy compile <decision-id>` | כל אחד |
| מנסים אותה על ההיסטוריה שלכם, ועל עותקים שבורים של הקוד | `hunch policy prove <policy-id>` | כל אחד |
| קוראים מה היא אומרת ואיך הלך הניסוי | `hunch policy card <policy-id>` | כל אחד |
| מפעילים אותה | `hunch policy accept <policy-id> --advisory --actor human:dana` | אדם |
| בודקים את הקוד | `hunch policy evaluate --strict` | כל אחד, או CI |

האפשרות `--actor` רושמת מי החליט. בכל זאת, Hunch יבקש מכם להראות שאתם בני אדם.

כדי שהמדיניות תוכל לעצור שינוי, כותבים `--blocking` במקום `--advisory`. זה מותר רק אחרי ניסוי טוב מספיק.

בצ'אט: "איזו מדיניות מחכה לי?" או, בטרמינל, `hunch escalations`.

## לשנות או לסיים מדיניות

גם כאן צריך אדם. עוזר שמנסה אחת מהפקודות האלה, או מנסה להפעיל מדיניות, נתקל בסירוב.

| פקודה | מה היא עושה |
| --- | --- |
| `hunch policy demote <id> --actor human:dana --reason "..."` | מדיניות חוסמת רק מזהירה מעכשיו |
| `hunch policy withdraw <id> --actor human:dana --reason "..."` | לוקחים בחזרה את האישור שלכם למדיניות שמזהירה |
| `hunch policy retire <id> --actor human:dana --reason "..."` | מסיימים אותה |
| `hunch policy exception <id> --parent <id> --actor human:dana --reason "..."` | מתירים חריגה צרה ממדיניות רחבה יותר |

לא עוזר להוריד מדיניות, או החלטה שאדם אישר, באותו שינוי ששובר אותה: `hunch check --strict` עדיין נכשל.

## מגבלות

- הניסוי עובד ב-JavaScript וב-TypeScript.
- קריאות שאפשר לראות בקוד, Hunch עוקב אחריהן. קריאה שנקבעת רק בזמן ריצה עלולה להתפספס.
- שם שלא קיים בקוד שלכם מתקבל, כי אולי תכתבו אותו בהמשך. הפקודה `hunch conform --add` מזהירה אתכם. במקרה כזה כדאי לחפש שגיאת כתיב.
