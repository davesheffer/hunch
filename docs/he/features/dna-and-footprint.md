<!-- follows a876eab62b4e -->
# ה-DNA של הפרויקט וטביעת הרגל

כרטיס אחד לכל מי שחדש כאן: למה הפרויקט נראה כמו שהוא נראה, איך הצוות כותב, וכמה מקום Hunch עצמו תופס.

```console
$ hunch dna
🧬 shop

  Why          12 decisions, 3 rules, 5 ideas turned down
               · Prices are whole cents
               · Sessions live in Postgres
               · Dates are formatted with Intl

  How          the latest commits read like this
               · cart: round the total once, at the end
               · checkout: keep the address when payment fails
               · docs: how to run the tests on Windows
               tests live in files like test/cart.test.js

  Covered      14 of the 20 files your team changes most have a reason written down
               missing: src/pay.js, src/tax.js, deploy/k8s/web.yaml

  Footprint    about 3.8k tokens a conversation, and 43 with each further message
```

| חלק | מה הוא מספר |
| --- | --- |
| הסיבות (Why) | מה הוחלט, אילו כללים בתוקף וכמה רעיונות נדחו, עם ההחלטות החדשות ביותר |
| הסגנון (How) | דוגמאות אמיתיות לאיך הצוות כותב, מ-90 הימים האחרונים |
| הכיסוי (Covered) | לאילו מהקבצים שמשתנים הכי הרבה יש סיבה כתובה, ולאילו אין. עליהם הכי כדאי לדבר עכשיו |
| טביעת הרגל (Footprint) | כמה טקסט Hunch מוסיף לשיחה של העוזר |

הכרטיס מיועד לאנשים. העוזר לא מקבל אותו: הוא קורא את היסטוריית ה-Git בעצמו, ובמבחן שלנו הוא לא כתב טוב יותר כשהדוגמאות האלה היו לפניו.

## ההרגלים בפירוט

לסקריפטים, ולהשוואה בין שתי גרסאות, אפשר לקרוא אחד אחד את ההרגלים שרואים בכותרות של commits ובקובצי ההוראות:

| פקודה | מה היא עושה |
| --- | --- |
| `hunch dna inspect` | מציגה את ההרגלים |
| `hunch dna match --kind commit --title "Round the total"` | נותנת לכותרת ציון לפיהם |
| `hunch dna diff v1.0 v2.0` | מראה איך הם השתנו |

הרגל הוא תצפית. הוא אף פעם לא הופך לכלל מעצמו. בפרויקט צעיר לא מופיעים הרגלים.

## טביעת הרגל

כל מה ש-Hunch אומר לעוזר תופס מקום בשיחה. כך מודדים כמה:

```console
$ hunch footprint
mcp.tools_list             13955  ~3489
mcp.hunch_context           1041  ~261
grounding.block              757  ~190
hook.prompt.reminder         331  ~83
```

המספר הראשון הוא תווים, השני הוא הערכה בטוקנים. כאן רשימת הכלים היא בערך 3,500 טוקנים, פעם אחת בשיחה, ותקציר על קובץ אחד הוא 260. המספרים שלכם תלויים בזיכרון ובגרסה שלכם.

כדי לראות מה הגיע לעוזר לאורך זמן, ומה אף פעם לא הגיע:

```bash
hunch served
```

## להקטין אותה

| צעד | מה זה נותן |
| --- | --- |
| להשאיר את `mcp_tools` בברירת המחדל | העוזר רואה רק את הכלים היומיומיים |
| להשאיר את `quiet_empty` דלוק | כשאין מה להגיד, לא נאמר כלום |
| להסיר כללים שאף אחד לא צריך, עם `hunch remove <id>` | פחות טקסט מגיע עם כל קובץ |
| לתת לכלל היקף צר | הוא מגיע רק איפה שהוא חשוב |

ההגדרות האלה מוסברות [בהגדרות](../settings.md).
