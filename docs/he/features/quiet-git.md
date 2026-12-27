<!-- follows 7fbaf5cf962d -->
# Git שקט

הזיכרון נמצא ב-Git. העמוד הזה מסביר איך הוא מגיע לשם בלי למלא לכם את ההיסטוריה.

## מה המצב אצלכם

```console
$ hunch quiet
Hunch in this repository's git history:
  commits, last 30 days: 0 of 3 non-merge commits were made by Hunch
  separate commits:      no, memory rides your next commit
  derived code graph:    not committed
```

אם Hunch מוסיף יותר ממה שנוח לכם, הוא אומר זאת ומציע דרך טובה יותר.

## בוחרים דרך

| דרך | מה קורה | מתאים ל |
| --- | --- | --- |
| **עם ה-commit הבא שלכם** | אין commits של Hunch. זיכרון חדש מצטרף ל-commit הבא שלכם | רוב הפרויקטים. פרויקט חדש מתחיל כך |
| **אחד לכל אבן דרך** | נוצר commit אחד כשחלק מהעבודה מסתיים, אף פעם לא ב-branch הראשי או ב-branch של פריסה | מי שרוצה קוד וזיכרון ב-commits נפרדים |
| **אחרי כל שמירה** | נוצר commit לכל רשומה, אף פעם לא ב-branch הראשי | צוותים שרוצים כל צעד בנפרד |
| **אף פעם** | אתם עושים commit ל-`.hunch/` בעצמכם. רשומה שנשארה בלי commit ב-worktree מקושר עוברת ל-checkout הראשי אחרי שממזגים שם את ה-branch, כך שאפשר להסיר את ה-worktree | שליטה מלאה |

```console
$ hunch quiet --apply --style milestones
✓ Hunch makes one commit when an operation is finished, never on the default or a deployment branch
✓ derived code graph is local
Review and commit: git add .gitignore .hunch/config.json …
```

לדרך הראשונה משתמשים ב-`--style next-commit`. את האחרות קובעים עם [`auto_commit`](../settings.md#auto_commit).

בצ'אט: "Hunch עושה יותר מדי commits. אפשר להשקיט את זה?"

## דוגמאות

בדרך הראשונה, קובצי הזיכרון פשוט מצטרפים ל-commit הבא:

```console
$ git commit -m "Move the session to the server"
 5 files changed, …
 create mode 100644 .hunch/decisions/dec_4729ea9f4a.json
```

כשעושים commit בלי שום שינוי משלכם, הוא נשאר ריק: `git commit --allow-empty`, שיש צוותים שמפעילים איתו פריסה, לא לוקח איתו זיכרון.

עם אבני דרך אפשר גם לומר מתי:

```console
$ hunch milestone coupon
memory committed at this milestone (1 decisions); not pushed
```

שם ה-commit הוא `hunch: milestone - coupon (1 decisions)`.

## בצוות

הבחירה נמצאת ב-`.hunch/config.json`, ולכן היא תקפה לכולם ברגע שעושים לה commit. כדי לעצור את ה-commits של Hunch רק במחשב שלכם, מריצים `hunch init --no-auto-commit`.

עם [זיכרון משותף](team.md), הרשומות לא נוגעות בכלל ב-repository של הקוד. ה-commit וה-push שלהן נעשים ב-repository של הזיכרון עצמו.

## מגבלות

- אין ניקוי של commits ש-Hunch כבר עשה בעבר.
- הפקודה `hunch push` דוחפת את ה-branch שלכם, קוד וזיכרון. Hunch אף פעם לא דוחף את הקוד שלכם מעצמו.

## בעיות נפוצות

**בדיקת review דוחה commit בשם `hunch: …`.** Hunch עשה את ה-commit הזה אחרי שלכם, ולכן אף אחד לא עבר עליו, ו-Hunch לא חותם על ה-commits שלו. מריצים שוב `hunch init`, או `hunch quiet --apply --style next-commit`, ועושים commit ל-`.hunch/config.json`. מכאן והלאה הזיכרון הוא חלק מה-commit שלכם, ועובר איתו review וחתימה. הגדרה שמישהו בחר נשארת כמו שהיא גם אחרי `hunch init`.

**מופיע "goes along with your next commit".** זו הדרך הראשונה בפעולה. הכול תקין.

**מופיע ".hunch/… was changed after Hunch saved it".** אתם או תוכנה כלשהי שיניתם את הרשומה בין השמירה ל-commit. היא תצטרף ל-commit שאחרי הנוכחי. אין מה לעשות.

**השינוי שלי ב-`.hunch/config.json` לא נמצא ב-commit.** Hunch מצרף רק רשומות. הגדרה ששיניתם מחכה עד שתעשו לה commit בעצמכם.

**נשארו לי קבצים ב-`.hunch/` אחרי commit.** Hunch למד משהו מאותו commit. זה יצטרף ל-commit הבא, או שמריצים `git add .hunch` ועושים commit עכשיו. אם עוברים קודם ל-branch אחר, הקובץ מונח בצד וחוזר עם ה-commit הבא ב-branch שלו.
