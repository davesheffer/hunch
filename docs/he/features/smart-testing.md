<!-- follows 7f27d36bbfcc -->
# בדיקות חכמות

מריץ את הבדיקות ששינוי יכול להשפיע עליהן, והופך כישלונות לזיכרון.

## להריץ פחות בדיקות

קודם אומרים ל-Hunch איפה הבדיקות שלכם, ב-`.hunch/config.json`:

```json
{ "verify": { "tests": "test/*.test.js", "command": "node --test {files}" } }
```

נותנים לו ללמוד פעם אחת איזו בדיקה נוגעת באיזה קובץ. זה מריץ את כל הבדיקות:

```console
$ hunch verify --refresh-map
▶ refreshing impact map: 2 test file(s) under V8 coverage
  ✓ test/checkout.test.js  (3 files)
  ✓ test/price.test.js  (1 files)
```

ואז, אחרי שינוי:

```console
$ hunch verify --list
▶ 1 of 2 tests selected:
  test/checkout.test.js  ← covers src/session.js (impact map); imports src/session.js

$ hunch verify
```

האפשרות `--list` רק מראה מה נבחר. כש-Hunch לא בטוח, הוא מריץ הכול ואומר למה:

```console
▶ FULL suite (2 tests): selection too broad (2 of 2 > 60%)
```

| פקודה | מה היא עושה |
| --- | --- |
| `hunch verify --base main` | בוחרת בדיקות ל-branch שלם |
| `hunch verify --full` | מריצה הכול |

## לזכור כישלונות

שמים `hunch test` לפני פקודת הבדיקות שלכם:

```console
$ hunch test npm test
✗ bug_8d67c6c8e4 "Test failure: shows two decimals" [medium] …
✗ suite failed — 1 bug(s) captured
```

בפעם הבאה שמישהו נוגע בקוד הזה, העוזר שלו כבר יודע. כשהבדיקה שוב עוברת, הבאג מסומן כמתוקן:

```console
$ hunch test npm test
✓ bug_8d67c6c8e4 → fixed (test passing)
```

כדי לרשום באג בעצמכם:

```bash
hunch record-bug --test "shows two decimals" --message "expected €5.00, got €5.0"
```

בצ'אט: "כבר ראינו את הכישלון הזה?"

## בצוות

באגים משותפים כמו כל זיכרון אחר. נתיבים בתוך הפרויקט נשמרים בלי התיקייה שבה הוא נמצא במחשב שלכם. ועדיין, הודעה יכולה להכיל משהו פרטי אחר: קראו אותה לפני ה-commit, או הוסיפו `--private`.

מפת הבדיקות נשארת במחשב שלכם. ב-CI מריצים את כל הבדיקות. ההרצה הקצרה היא בשבילכם, בזמן העבודה.

## מגבלות

- המפה מיועדת לבדיקות שרצות עם Node. בשפות אחרות `hunch verify` לא יכולה לבחור, ומריצה הכול.
- בדיקה שנכשלה נזכרת כסימפטום. את הסיבה מוסיפים אתם.

## בעיות נפוצות

**מופיע "Found no test files".** הבדיקות נמצאות במקום אחר מזה ש-Hunch חיפש בו. הגדירו את `verify.tests` ואת `verify.command`, כמו למעלה.

**תמיד רצות כל הבדיקות.** קובץ ששונה ואינו קוד, כמו קובץ הגדרות או עמוד ב-`docs/`, נחשב "לא בטוח". הרשומות של Hunch עצמו וקובצי Markdown בשורש הפרויקט לא נחשבים כך. עשו קודם commit לקובץ הזה, ואז הריצו שוב.
