<!-- follows a1323b70f4fa -->
# מתחילים בחמש דקות

צריך [Node](https://nodejs.org) בגרסה 22.13 ומעלה, ופרויקט ב-git.

**עובדים עם Claude Code?** [התוסף](features/plugin.md#get-it) עושה את השלב הזה בשבילכם: הוא שואל פעם אחת בכל פרויקט אם להוסיף את Hunch, ו"כן" אחד מגדיר הכול, גם בענן.

## 1. מגדירים

```bash
npm i -g @davesheffer/hunch
cd your-project
hunch init
```

```console
🧠 Hunch is set up in /home/dana/shop
  ✓ memory: .hunch/
  ✓ code index: indexed committed HEAD (5 files, 5 symbols)
  ✓ git hooks: post-commit, post-merge, post-checkout, pre-commit guard (advisory)
  ✓ assistants: Claude Code, any tool that reads AGENTS.md
    not found here, so not configured: Cursor, VS Code (Copilot), Codex CLI, Windsurf, Google Antigravity (add with --all-assistants)
```

מוגדרים העוזרים ש-Hunch מוצא. ההגדרות הקיימות שלכם נשארות. בפרויקט חדש שום דבר לא נעצר ולא נחסם: Hunch רק מיידע.

אם הטרמינל לא מוצא את `hunch`, מריצים בפרויקט `npx -y @davesheffer/hunch@latest init`.

אחר כך **מפעילים את העוזר מחדש**, כדי שיראה את Hunch. ב-Codex פותחים את `/hooks`, עוברים על הפקודות החדשות ומאשרים שסומכים עליהן.

אם Claude Code שואל אם להשתמש בשרת `hunch`, עונים כן: ככה הוא עונה מהר יותר.

## 2. שומרים משהו

אומרים לעוזר, במילים שלכם ובכל שפה:

> את ה-sessions אנחנו מחזיקים בשרת. אנחנו לא רוצים טוקנים חתומים בדפדפן, כי הם תקפים עד שפג התוקף שלהם. תשמור את זה כהחלטה.

או רושמים לבד:

```console
$ hunch new decision --title "Sessions stay on the server" \
    --text "A session lives on the server and is ended there. The browser only keeps its id." \
    --rejected "Signed tokens in the browser: they stay valid until they expire" \
    --file src/session.js
✓ added decision dec_4729ea9f4a (unconfirmed).
```

## 3. רואים שהעוזר יודע

פותחים שיחה חדשה ושואלים:

> למה אנחנו מחזיקים את ה-sessions בשרת, ועל מה צריך לשים לב כשמשנים את זה?

העוזר עונה לפי ההחלטה. אפשר לשאול אותו דבר גם בטרמינל:

```console
$ hunch why src/session.js
DECISIONS:
  • dec_4729ea9f4a [accepted] Sessions stay on the server
      A session lives on the server and is ended there. The browser only keeps its id.
```

## 4. עושים commit

```bash
git add -A
git commit -m "Set up Hunch"
```

קודם מסתכלים ב-`git status`. אמורים להופיע שם `.hunch/`, `.gitignore`, `.gitattributes`, קובצי ההוראות `AGENTS.md` ו-`CLAUDE.md`, וההגדרות של העוזר שלכם, למשל `.claude/` ו-`.mcp.json`.

מעכשיו זיכרון חדש נכנס יחד עם ה-commits שלכם. אין commits ש-Hunch עושה על דעת עצמו, אלא אם [בחרתם בזה](features/quiet-git.md).

## הפקודות שצריך

את השאר עושה העוזר. בטרמינל מספיקות אלה:

| פקודה | מה היא עושה |
| --- | --- |
| `hunch` | מראה מה הוא זוכר, מה הוא עשה השבוע ומה מחכה לכם |
| `hunch sync` | עושה סדר בזיכרון, במסמכים ובצוות |
| `hunch why <file>` | אומר למה קובץ נראה כמו שהוא נראה |

```console
$ hunch
🧠 Hunch in shop

  Remembers    14 decisions, 3 rules
  This week    4 saved, 9 shown to your assistant in 6 conversations, 1 change stopped
  Needs you    1 rule and 1 decision to sign: tell your assistant "what needs my sign-off?"

  hunch sync         put everything in order
  hunch why <file>   why it is the way it is
```

## לפרויקט כבר יש היסטוריה?

אפשר לתת ל-Hunch לנסח ממנה טיוטות של החלטות:

```console
$ hunch backfill --since 90d
Backfilling from 3 commit(s) since 90d…
  ✓ 10a4a733 fix: show a comma in prices
  ✓ 6714d502 Free shipping from 50 euro
  ✓ 71c6ef3b Small shop: sessions, prices, checkout
Done: 3 decision(s) seeded (0 via LLM, 3 heuristic), 0 skipped.
```

אלה טיוטות ברמת ודאות נמוכה. הן טובות בדיוק כמו הודעות ה-commit שלכם. אם יש במחשב הזה עוזר קוד עם מנוי, Hunch יכול להיעזר בו כדי לכתוב טיוטות טובות יותר: ראו `hunch provider`.

## בפרויקט ציבורי

הזיכרון הוא חלק מה-repository, ולכן כולם יכולים לקרוא אותו. הרבה פעמים זה בדיוק מה שרוצים. שני דברים שכדאי לדעת:

- מה שנראה כמו סיסמה או מפתח נשאר בחוץ, ועל נתיב מהמחשב שלכם מופיעה אזהרה. מה רגיש מבחינה עסקית, Hunch לא יכול לדעת.
- כדי שהזיכרון לא ייכנס ל-repository הציבורי, נותנים לו [מקום משלו](features/private-work.md#keep-the-whole-memory-elsewhere): `hunch private --repo <address of a private repository>`. גם מה שכבר נרשם עובר לשם.

## בצוות

**הדרך הפשוטה:** עושים commit לקבצים משלב 4 ו-push. שאר הצוות צריך רק לעשות pull. בעותק חדש של הפרויקט, השיחה הראשונה עם העוזר מוסיפה את ה-Git hooks לבד. הזיכרון עובר עם הקוד, branch אחרי branch.

**זיכרון אחד לכולם, מיד:** שמים את הזיכרון ב-repository פרטי משלו. כך החלטה מגיעה לאחרים בלי לחכות למיזוג. מי שמתחיל מחבר אותו, לפני `hunch init`:

```bash
hunch shared --repo git@github.com:acme/shop-memory.git
hunch init
git add -A
git commit -m "Set up Hunch with a shared memory"
git push
```

כל אחד ואחת בצוות עושים את זה פעם אחת בכל מחשב:

```bash
hunch shared --trust
hunch init
```

עוד על זה בעמוד [צוות](features/team.md).

## ב-Claude Code בדפדפן

שיחה בדפדפן עובדת על עותק טרי של ה-repository. כדי ש-Hunch יעבוד שם צריך שני דברים:

1. **לעשות commit לקבצים משלב 4**, כולל `.claude/` ו-`.mcp.json`. אז השיחה מוצאת את Hunch לבד ומורידה אותו מ-npm. הרשאות הרשת של השיחה צריכות לאפשר גישה ל-npm.
2. **בשביל החלק של git, מוסיפים את זה ל-setup script** של סביבת הענן שלכם, עם שם התיקייה של הפרויקט במקום `shop`:

```bash
npm i -g @davesheffer/hunch
if [ -d shop ]; then (cd shop && hunch init); fi
```

בלי השלב השני העוזר עדיין מקבל את הזיכרון ויכול להוסיף לו, אבל commits שנעשים בשיחה לא נבדקים ולא לוקחים איתם זיכרון שמחכה.

אם הזיכרון של הפרויקט נמצא ב-[repository משותף](features/team.md), ה-setup script מחבר אותו קודם. השיחה צריכה גישה גם ל-repository הזה:

```bash
npm i -g @davesheffer/hunch
if [ -d shop ]; then (cd shop && hunch shared --trust && hunch init); fi
```

בלי `--trust`, הפקודה `hunch init` עדיין מגדירה את השיחה, אבל לא מראה שום דבר מהזיכרון של הצוות.

זיכרון שנשמר בשיחה בדפדפן צריך commit ו-push בדיוק כמו הקוד, אחרת הוא נעלם כשהשיחה נגמרת. זיכרון משותף עולה לבד.

## בודקים שזה עובד

```bash
hunch doctor
```

כשהכול תקין, מקבלים כמה שורות. אחרת מופיע רק מה שלא בסדר, מהחמור לקל, ולכל דבר הפעולה האחת שצריך לעשות. הפקודה `hunch doctor --details` מדפיסה את כל הבדיקות. כדי לראות את זה לפי עוזר:

```bash
hunch integrations check
```

עוזר נחשב "verified" רק אחרי ש-Hunch ראה אותו עובד, אז קודם משתמשים בו פעם אחת.

| מה רואים | מה עושים |
| --- | --- |
| העוזר Claude Code לא קורא אף הגדרה של הפרויקט, כולל הרשאות | הגרסה שלו ישנה מדי בשביל זה, והשרת של Hunch אומר את זה. מריצים `claude update` |
| העוזר לא מכיר את Hunch | מפעילים אותו מחדש. ב-Codex מאשרים את הפקודות ב-`/hooks` |
| ההודעה "Hunch's Git hooks don't run at your commits" | מריצים `hunch init`. ה-Git hooks לא מועתקים ב-clone. אם husky או כלי אחר מריץ את ה-hooks שלכם, הפקודה מדפיסה את השורות שצריך להוסיף |
| העוזר שלכם מופיע תחת "not configured" | מריצים `hunch init --all-assistants` |
| ההודעה "Hunch is off" בתחילת שיחה | גרסת ה-Node שלכם ישנה מ-22.13. מעדכנים ופותחים שיחה חדשה |
| הפקודה `npm publish` הייתה מכניסה את הזיכרון לחבילה | רושמים מה מפרסמים תחת `"files"` ב-`package.json`, או קובעים `"private": true` אם אף פעם לא מפרסמים אותה |
| לא נמצא כלום על קובץ | עוד לא נרשם עליו כלום. שומרים החלטה או מריצים `hunch backfill` |

## מעדכנים

בכל פרויקט שמשתמש ב-Hunch:

```bash
hunch update
```

זה מעדכן את Hunch ואת כל מה שהוא הגדיר בפרויקט. אם הגרסה החדשה מקשיבה ליותר אירועים בעוזר שכבר עובד אצלכם עם Hunch, גם זה מתווסף. בעוזרים אחרים לא נוגעים, וההגדרות שלכם נשארות. עושים commit לקבצים שהשתנו ומפעילים את העוזר מחדש. הפקודה `hunch update --dry-run` אומרת מה היה מתעדכן. אפשר גם לבקש מהעוזר "תעדכן את Hunch".

## מסירים

```bash
hunch uninstall --dry-run   # shows what would go
hunch uninstall             # removes Hunch, keeps your memory in .hunch/
hunch uninstall --purge     # removes the memory too
```

הטקסט שלכם בקבצים משותפים נשאר. עם `--details` רואים את כל הקבצים. הפקודה משאירה קובץ קטן, `.hunch-removed`, כדי ששום דבר לא יגדיר כאן שוב את Hunch. עושים לו commit. כדי לחזור מריצים `hunch init`: הזיכרון עדיין שם. עם [התוסף](features/plugin.md) אפשר גם לבקש מהעוזר להחזיר את Hunch.

הלאה: [איך הכול מתחבר](how-it-fits.md).
