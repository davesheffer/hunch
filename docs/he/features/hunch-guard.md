<!-- follows 202f64c69d4a -->
# Hunch Guard

בודק שינוי מול הכללים שלכם, ומול מה שדחיתם. הוא רץ כשעושים commit, ועל כל pull request.

## מתי משתמשים בזה

- רוצים לתפוס כלל שנשבר לפני המיזוג.
- חלק מהאנשים בצוות לא עובדים עם עוזר, או שאין להם Hunch.

## בזמן ה-commit

הפקודה `hunch init` מגדירה את זה. הבדיקה מזהירה ונותנת ל-commit לעבור. כשאף כלל לא קשור לשינוי, לא רואים כלום. כלל שחל על קובץ שהשתנה אבל אי אפשר לבדוק אותו מקבל שורה אחת. כדי לעצור commit ששובר כלל חוסם מאושר:

```bash
hunch init --enforce-strict
```

כדי לבדוק לפני ה-commit:

```bash
hunch check --working          # everything not committed yet
hunch check --base main        # a whole branch
hunch check --working --strict # fails when a signed blocking rule is broken
```

לבדה, `hunch check` בודקת את מה שנמצא ב-staging.

בצ'אט שואלים: "אפשר למזג את זה?"

## על pull requests

```bash
hunch ci
git add .github/workflows/hunch-guard.yml
```

הפקודה כותבת workflow של GitHub. הוא רץ על pull requests שמוכנים ל-review, ומגיב רק כשמשהו לא בסדר. הוא בודק שוב כשעושים push, כשה-pull request מקבל branch יעד אחר, וב-merge queue. כדי שהבדיקה תחייב, מסמנים את `hunch-guard` כבדיקת חובה (required) בהגדרות ה-repository ב-GitHub.

### בלי GitHub Actions

ב-GitLab, ב-Bitbucket, ב-Jenkins או בכל מקום אחר, מריצים פקודה אחת ב-job של ה-merge request. היא מכשילה את ה-job כשכלל חוסם מאושר נשבר. זה ה-job ל-GitLab:

```yaml
hunch-guard:
  image: node:22
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  variables:
    GIT_DEPTH: "0"
  script:
    - git fetch origin "+refs/heads/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME:refs/remotes/origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"
    - npx -y @davesheffer/hunch check --base "origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME" --strict --public-only
```

הפקודה צריכה את branch היעד ואת ההיסטוריה המשותפת לשני ה-branches. כשמשהו חסר, היא אומרת מה צריך להביא ונכשלת.

## דוגמה

כלל שאדם אישר כחוסם, ושינוי ששובר אותו:

```console
$ hunch check --working --strict
⛔ [blocking] All JSON writes to .hunch/ must be atomic …
   ✗ breaks it — src/store/notes.ts
✗ 1 high-confidence blocking invariant(s) broken
```

הפקודה מסתיימת בשגיאה, ולכן ה-CI נכשל. ה-pull request מקבל את התגובה הזאת:

```console
## ⛔ Hunch: 1 thing to fix before merging
```

שינוי שרק מחזיר משהו שנדחה, ושאף אחד לא אישר, מקבל הערה:

```console
## Hunch: 1 thing worth a look
- Goes back to an approach that was turned down: …
```

## מה מכשיל ומה רק מזהיר

| מצב | תוצאה |
| --- | --- |
| כלל חוסם מאושר נשבר, ו-Hunch יכול לראות את זה בשינוי | נכשל עם `--strict` ועל ה-pull request |
| השינוי שובר משהו שאדם אישר, וגם מוציא אותו מתוקף | נכשל עם `--strict` ועל ה-pull request |
| מי [שלא רשאי לאשר](#who-may-sign) מאשר, משנה או מסיר כלל חוסם, או משנה את רשימת הרשאים | נכשל עם `--strict` ועל ה-pull request |
| אותו דבר בכלל שרק מזהיר | מוזכר |
| כלל מאושר חל על קובץ שהשתנה, אבל אי אפשר לבדוק אותו | מוזכר |
| כלל בטיוטה נשבר | מוזכר, עם הסימון "nobody signed it yet" |
| גישה שנדחתה חוזרת | מוזכר. נכשל רק כשאדם קיבל את ההחלטה כחוסמת |

אומרים לעוזר כלל בצ'אט והוא שומר אותו, או כותבים כלל לבד בטרמינל עם `hunch record-constraint`. אפשר לבדוק כלל כשהוא מציין מה אסור: `--forbid-dep` לחבילות, `--forbid-symbol` לשמות בקוד, `--match` לקטע טקסט.

## מי רשאי לאשר

כשהפרויקט [קובע מי רשאי לאשר](sign-off.md#who-may-sign), הבדיקה משווה את השינוי לרשימה שב-branch שהוא נכנס אליו. שינוי לא יכול להוסיף לרשימה את מי שכתב אותו. השם מגיע מהרשומה, או מה-commit כשמוחקים כלל או משנים את הרשימה.

- שינויים שנעשו באתר של GitHub נושאים את הכתובת ש-GitHub משתמש בה עבורכם, למשל `123+dana@users.noreply.github.com`. מוסיפים גם אותה לרשימה.
- השמות הם מה ש-Git אומר, ו-Git מאמין לכולם. כדי להיות בטוחים, הופכים את הבדיקה הזאת לחובה ב-branch הראשי, ודורשים review מאותם אנשים עבור `.hunch/` עם קובץ `CODEOWNERS`.

## הגדרות

הפקודה `hunch firmness strict` עושה את אותו דבר צעד אחד קודם: השינוי של העוזר נדחה לפני שהוא נעשה. ראו [עזרה לעוזר](assistant-help.md#how-firm-hunch-is).

## בצוות

הבדיקה על ה-pull request רואה רק מה שנמצא ב-commit בתוך ה-repository. אם הזיכרון שלכם נמצא ב-repository אחר, הבדיקה אומרת את זה:

```console
⚠ This project keeps its memory in another repository. Rules kept there were not checked.
```

כדי שהכללים ייבדקו שם, שומרים אותם ב-repository של הקוד. מוסיפים ל-`.hunch/config.json`:

```json
{ "memory": { "home": "overlay", "public_kinds": ["constraints"] } }
```

כללים שתשמרו מעכשיו ייכנסו ל-commit עם הקוד, וכל השאר ילך ל-repository האחר.

## בעיות נפוצות

**הבדיקה על ה-pull request עוברת למרות שכלל נשבר.** מסתכלים על הכלל עם `hunch rules`. טיוטה רק מזהירה. כלל בלי משהו לחפש אפשר רק להזכיר.
