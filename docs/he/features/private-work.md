<!-- follows 99a3cf38d646 -->
# עבודה פרטית

שומרים את הזיכרון לעצמכם: לזמן מה, לרשומה אחת, או לכל הפרויקט.

## עבודה פרטית לזמן מה

מתאים כשמנסים משהו ועוד לא רוצים להטריד את הצוות.

בצ'אט: "מכאן נעבוד בפרטיות."

```console
$ hunch work private
✓ Working privately in this clone and its worktrees. New records stay on this machine;
  what was already shared stays shared. Back to shared: hunch work shared
```

| פקודה | מה היא עושה |
| --- | --- |
| `hunch work` | מראה אם עובדים בפרטיות, ומה פרטי |
| `hunch work share <id>` | משתפת רשומה אחת |
| `hunch work shared` | מפסיקה את העבודה הפרטית |

העוזר יכול להפעיל עבודה פרטית. רק אתם יכולים לכבות אותה או לשתף רשומה: מריצים את הפקודה בטרמינל שלכם.

## רשומה פרטית אחת

בצ'אט: "תשמור את זה כהחלטה פרטית." הרשומה הולכת אז ל[זיכרון שמחוץ ל-repository](#keep-the-whole-memory-elsewhere), אם יש לפרויקט כזה.

פקודות ששומרות משהו, כמו `hunch record-constraint` ו-`hunch record-bug`, מקבלות `--private`.

## כל הזיכרון במקום אחר

מתאים ל-repository ציבורי שהסיבות שמאחוריו לא אמורות להיות ציבוריות.

```console
$ hunch private --repo git@github.com:acme/shop-private.git
  ✓ migrated public memory → overlay (1 components, 2 edges, 5 symbols, 1 decisions); public store emptied
  ✓ every new record goes to the overlay from now on
  ⚠ what was already committed here stays readable in this repository's git history; Hunch does not rewrite history
```

המילה "overlay" היא השם של Hunch לזיכרון השני הזה. עברו על השינויים ועשו להם commit.

פרטי זה פרטי: מה שכבר נרשם עובר לשם, ושום דבר חדש לא נכנס ל-commit ב-repository הזה. בלי `--repo`, הזיכרון נשמר בתיקייה במחשב שלכם.

תנו לכל פרויקט repository או תיקייה משלו. Hunch מסרב לחבר פרויקט שני לאותו מקום.

כדי להשאיר את הזיכרון ב-repository הזה ולהוציא רק את מה ש-Hunch לומד מ-commits ואת הרשומות שסומנו כפרטיות, מוסיפים `--keep-public`. פרויקט שכבר כתוב ב-`.hunch/config.json` שלו [אילו סוגים נשארים ציבוריים](../settings.md#memory) שומר על הבחירה הזאת. כדי להוציא גם אותם, משתמשים במקום זה ב-`--migrate`.

אם הפרויקט כבר פרטי, `--keep-public` מחזיר רשומות חדשות ל-repository הזה. מה שיצא נשאר במקומו, והעוזר עדיין קורא אותו.

אם ממזגים branch מלפני המעבר, הרשומות שלו חוזרות איתו. Hunch מוציא אותן שוב ואומר לכם לאילו קבצים לעשות commit.

אם ייצאתם מסמכי החלטות או עיצוב, הם נכתבים מחדש בלי מה שעבר. מסמך שערכתם ביד מצוין בשמו, כדי שתוכלו לנקות אותו לפני ה-commit.

## במחשב אחר

בפרויקט לא כתוב איפה הזיכרון הפרטי שלו, ולכן מחשב אחר, שיחה בענן או חבר צוות לא מוצאים אותו. Hunch אומר שם שזה המצב, ולא שומר כלום עד שמחברים אותו:

```bash
hunch private --repo git@github.com:acme/shop-private.git
```

הפקודה `hunch private` לבדה רק מראה מה המצב ומה היא הייתה מגדירה. אם מאשרים לה כאן, נפתח זיכרון שני, ריק.

מה ששומרים במחשב אחד מגיע לאחר כשמתחילה שם שיחה, או אחרי כדקה. חבר צוות שהזיכרון היה אצלו ב-repository של הקוד מאבד אותו עם ה-pull שמביא את המעבר, עד שגם הוא מתחבר.

העוזר והטרמינל שלכם עדיין רואים הכול, כזיכרון אחד.

## פרטי או משותף?

הפקודות `hunch private` ו-`hunch shared` הן אותו רעיון. עם `shared` הכתובת נכתבת בפרויקט, כדי שחברי צוות יוכלו להתחבר. עם `private` רק אתם יודעים אותה. ראו [צוות](team.md).

בלי תיקייה ובלי אפשרות, שתי הפקודות מראות מה מחובר עכשיו ומה הן היו משנות, ואז צריך אישור של אדם. סקריפט שמריץ אותן כך נעצר עם קוד יציאה 4, ושום דבר לא משתנה. כשכותבים מה רוצים, למשל `--repo <address>`, הן פועלות מיד.

## הגדרות

| הגדרה | השפעה |
| --- | --- |
| `hunch switches resume_private off` | משאירה רשומות פרטיות מחוץ לתזכורת שמופיעה כשחוזרים ל-branch |
| `HUNCH_PRIVATE_DIR` | משתמשת בתיקייה אחרת בטרמינל הזה |
| `memory` בקובץ `.hunch/config.json` | אילו סוגי רשומות נשארים ב-repository. ראו [הגדרות](../settings.md#memory) |

הפקודה `hunch memory-policy status` מראה לאן הולכות הרשומות עכשיו.

## מגבלות

- "פרטי" פירושו ש-Hunch לא מפרסם את זה. העוזר עדיין קורא את זה, ואיתו גם החברה שמאחורי העוזר.
- עבודה פרטית בלי repository פרטי קיימת במחשב אחד בלבד. אם היא חשובה, עשו גיבוי.
- מה שנכנס פעם ל-commit נשאר בהיסטוריה של Git.
