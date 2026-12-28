<!-- follows 19d7a7e9d54e -->
# צוות

העוזרים של כולם עובדים מאותו זיכרון.

## שתי דרכים

| | זיכרון ב-repository של הקוד | זיכרון משותף אחד |
| --- | --- | --- |
| איפה הוא נמצא | בתוך `.hunch/`, ליד הקוד | ב-repository פרטי משלו |
| מתי הוא מגיע לחבר צוות | כשה-branch שלכם מגיע אליו | תוך כדקה |
| מי יכול לקרוא אותו | כל מי שיכול לקרוא את הקוד | כל מי שיכול לקרוא את ה-repository הזה |
| הגדרה | אין צורך | פקודה אחת לכל אדם |

מתחילים בדרך הראשונה. בוחרים בשנייה כשהקוד ציבורי, כשעובדים על הרבה branches במקביל, או כשהחלטות צריכות להיות ידועות לפני המיזוג.

## הקמת זיכרון משותף

יוצרים repository פרטי וריק. אחר כך, בתוך הפרויקט ולפני שמריצים `hunch init`:

```bash
hunch shared --repo git@github.com:acme/shop-memory.git
hunch init
git add -A
git commit -m "Set up Hunch with a shared memory"
git push
```

אם כבר יש לפרויקט זיכרון, הפקודה `hunch shared --repo <address> --migrate` מעבירה אותו לשם.

משתמשים ב-repository אחד לכל פרויקט. Hunch מסרב לחבר פרויקט שני לאותו זיכרון, כי העוזר שם היה מקבל את הסיבות של הפרויקט הראשון.

כל חבר צוות, פעם אחת בכל מכונה:

```console
$ hunch shared --trust
✓ trusted the team memory store on this machine
✓ connected …
$ hunch init
```

החיבור של Hunch ל-repository שמצוין בפרויקט נעשה רק אחרי שאמרתם זאת עם `--trust`. עד אז לא רואים שום דבר מהזיכרון של הצוות. אחרי שעשיתם commit בפרויקט, העוזר אומר לכם זאת פעם אחת. אז מפעילים את העוזר מחדש.

## ביום-יום

אין מה לעשות. מה שאדם אחד שומר נדחף לזיכרון המשותף, והעוזרים של האחרים מקבלים אותו כשמתחילה שיחה, או אחרי כדקה בשיחה שכבר רצה. אם לא הייתם מחוברים לרשת, זה יוצא עם השמירה הבאה, ו-`hunch sync` שולחת את זה עכשיו. הפקודה `hunch sync` גם אומרת אם אי אפשר להגיע לזיכרון המשותף.

```console
from your team … "Should the cart survive signing out?" (dana, just now; being considered, not agreed)
```

## מודולי משנה (submodules) ו-repositories בתוך פרויקט

על submodule שיש לו זיכרון Hunch משלו עונים מאותו זיכרון, גם כשעובדים מהפרויקט הראשי. הכללים שלו מגיעים כשעורכים את הקבצים שלו או מריצים בו פקודה, כלל חוסם במצב strict עוצר את העריכה, ו-`hunch why vendor/lib/src/date.ts` מראה גם מה הפרויקט הראשי אומר וגם מה ה-submodule אומר. אותו דבר לגבי repository אחר בתוך תיקיית הפרויקט שאתם עצמכם משתמשים בו ב-Hunch; ב-clone של מישהו אחר שנמצא שם לא מתחשבים. אין מה להגדיר.

## עבודה עם sparse checkout

אם עושים checkout רק לכמה תיקיות מתוך repository גדול, Git משמיט גם את `.hunch/`. Hunch אומר אז שהזיכרון קיים אבל הושמט. הפקודה `hunch init` מוסיפה את הזיכרון ואת התיקיות של העוזרים ל-sparse checkout שלכם, ומשאירה את ההגדרות של הצוות כמו שהן. כדי לעשות זאת בעצמכם: `git sparse-checkout add .hunch .claude`.

## עותקי עבודה (worktrees) ו-branches

אם עובדים בכמה עותקים של הפרויקט, נותנים ל-Hunch ליצור אותם:

```console
$ hunch worktree ../shop-fix -b fix/count
✓ worktree created → ../shop-fix (new branch fix/count)
  ✓ memory shared via the git common dir — this worktree sees the same decisions / bugs / constraints
```

כשהזיכרון נמצא ב-repository של הקוד, בעותק החדש יש את מה שנכנס ל-commit ב-branch שלו.

### להסיר עותק

```bash
hunch worktree remove ../shop-fix
```

Git מסרב להסיר worktree שיש בו רשומה שאף אחד לא הכניס ל-commit, ו-`git worktree remove --force` מוחק אותה. הפקודה הזאת קודם שומרת רשומות כאלה בתיקייה של Git בפרויקט שלכם, בודקת כל עותק, ורק אז נותנת ל-Git להסיר את ה-worktree. ה-branch נשאר.

- היא מראה מה יימחק לפני שמשהו נמחק. עם `--dry-run` היא רק מראה.
- קבצים שלכם ש-git מתעלם מהם, כמו `.env`, `dist` או `data`, לא נשמרים. היא מציגה אותם וצריכה אישור של אדם. ל-`node_modules` לא צריך אישור, כי התקנה מחזירה אותה.
- אם Hunch שינה שם קבצים שנכנסו ל-commit, כמו הקטע שלו ב-`CLAUDE.md`, היא שומרת את הגרסה ששונתה, וגם אז צריכה אישור.
- היא מסרבת כשיש שם עבודה שלכם: שינויים שלא נכנסו ל-commit, קבצים חדשים, שורה שכתבתם ב-`CLAUDE.md`, worktree נעול, commit שאין באף branch, קישור לתיקייה שמחוץ לו, או repository או worktree אחר שנמצא בתוכו, גם בתיקייה ש-git מתעלם ממנה.
- אם משהו משתנה בזמן שהיא רצה, או שב-Windows יש תוכנה שקובץ משם פתוח אצלה, ה-worktree נשאר.
- בזמן שהיא רצה, שם התיקייה הוא `../shop-fix.hunch-removing`. אם היא נקטעה באמצע, מריצים שוב את אותה פקודה.

הפקודה `hunch worktree records` מציגה מה נשמר, עם ה-branch וה-commit. `--show <id>` מדפיסה רשומה אחת, ו-`--restore <id>` מחזירה אותה לעותק שאתם נמצאים בו, ואף פעם לא במקום גרסה אחרת. רשומות שנשמרו לא נמחקות מעצמן; `--forget <id>` מוחקת אותן, ורק אדם יכול לאשר את זה.

ב-macOS וב-Linux נשאר פער אחד: תוכנה שכבר עובדת בתוך התיקייה יכולה לכתוב שם קובץ ברגע שבין הבדיקה האחרונה להסרה, ו-Git מוחק אותו יחד עם התיקייה. סגרו קודם את העוזר ואת הטרמינלים שפתוחים ב-worktree הזה. Windows לא נותן להסיר את התיקייה כל עוד תוכנה משתמשת בה.

| פקודה | מה היא עושה |
| --- | --- |
| `hunch workspaces` | אילו worktrees פתוחים, בכל המכונות |
| `hunch branches` | אילו branches מוזגו, נדחפו או שיש בהם שינויים שלא נשמרו |
| `hunch workspaces prune` | אילו מהם אפשר למחוק בבטחה. היא רק מציגה רשימה, עד שמוסיפים `--apply` |
| `hunch workspaces label laptop` | נותנת שם למכונה הזאת |

```console
$ hunch workspaces
MACHINE        WORKTREE        BRANCH  DIRTY  CHANGED   LAST COMMIT  SEEN
laptop (this)  /work/shop      main    -      0         7m ago       live
laptop (this)  /work/shop-fix  fix     -      0 (here)  7m ago       live
```

בצ'אט: "אילו branches אפשר למחוק?"

אם אתם ו-worktree אחר משנים את אותו קובץ, העוזר מקבל על כך הודעה.

## הגדרות

ההגדרות `workspaces` ו-`memory` נמצאות בעמוד [הגדרות](../settings.md#memory).

## מגבלות

- גישה לזיכרון המשותף היא גישה ל-repository שלו. אין ל-Hunch רשימת משתמשים משלו. אפשר להגביל מי מאשר כללים: ראו [מי רשאי לאשר](sign-off.md#who-may-sign).
- [הבדיקה של ה-pull request](hunch-guard.md#in-a-team) לא קוראת את הזיכרון המשותף, ולכן לא רואה מי אישר שם. היא כן שומרת על הרשימה של מי שרשאי לאשר. באותו חלק מוסבר איך להשאיר את הכללים ב-repository של הקוד.

## בעיות נפוצות

**חבר צוות רואה "memory isn't connected".** מריצים אצלו `hunch shared --trust` ואז `hunch init`. הפקודה `hunch init` לבדה מגדירה את העותק שלו, אבל לא מחברת את הזיכרון.

**מופיע "This is the memory of another project".** צרו repository ריק לפרויקט הזה והשתמשו בכתובת שלו.

**מופיע "This repository already has a shared memory".** הרצתם `hunch shared` בלי `--trust`. הוסיפו אותו.

**מופיע "Your team's memory has a new address".** מישהו חיבר את הפרויקט ל-repository אחר. שאלו אותו אם זה נכון. אם כן, שנו את שם התיקייה שמצוינת בהודעה והריצו `hunch shared --trust`. השאירו את התיקייה ששיניתם את שמה אם בהודעה כתוב שמשהו בה לא הגיע לצוות, ואחרת מחקו אותה.

**מופיע "Store is unavailable or tracks a different remote".** התיקייה עם הזיכרון המשותף היא לא זו שהפרויקט הזה מציין. בדקו מה יש בתיקייה `.hunch-private` בפרויקט. אם אין בה שום דבר שאתם צריכים, מחקו אותה והריצו `hunch shared --trust`.

**הקבצים `CLAUDE.md` ו-`AGENTS.md` משתנים בכל מכונה.** מישהו חיבר את הזיכרון המשותף ולא צירף את הקבצים האלה ל-commit. הריצו `hunch grounding --refresh` פעם אחת ועשו commit לשניהם.
