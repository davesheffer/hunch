<!-- follows 545812665e72 -->
# הגדרות

אפשר לעבוד עם Hunch בלי לשנות כאן כלום. ההגדרות נמצאות בארבעה מקומות:

- **בחירות בזמן ההתקנה**: האפשרויות של [`hunch init`](#choices-at-setup).
- **ההגדרות של הצוות**: [`.hunch/config.json`](#the-teams-settings-hunchconfigjson). עושים לקובץ הזה commit, וכולם עובדים עם אותן הגדרות.
- **ההגדרות של המחשב הזה**: [`.hunch/local.json`](#this-machines-settings-hunchlocaljson). הקובץ לא נכנס ל-Git.
- **משתני סביבה**: [לטרמינל אחד, למחשב אחד או ל-CI](#environment-variables).

משתנה סביבה גובר על הקובץ.

אם אי אפשר לקרוא את `.hunch/config.json`, למשל בגלל פסיק חסר, Hunch לא שומר כלום ולא עושה commit עד שמתקנים אותו. הפקודות `hunch` ו-`hunch sync` אומרות מה הבעיה.

יחד עם ה-commits שלכם Hunch מצרף רק את הרשומות שלו. שינוי בקובץ הזה, ידני או דרך `hunch firmness` או `hunch switches`, יחול על כולם אחרי שתעשו לו commit.

## בחירות בזמן ההתקנה

אפשר להריץ שוב את `hunch init` בכל רגע. מה שלא מציינים נשאר כמו שהיה.

| אפשרות | מה היא עושה |
| --- | --- |
| `--firmness <level>` | כמה Hunch תקיף לפני עריכה. ראו [`firmness`](#firmness) |
| `--enforce-strict`, `--no-enforce-strict` | האם לעצור commit ששובר כלל חוסם מאושר. בדרך כלל יש רק אזהרה |
| `--no-enforce` | לא לבדוק commits בכלל |
| `--no-auto-commit`, `--auto-commit` | האם מותר ל-Hunch לעשות commit לזיכרון במחשב הזה |
| `--all-assistants` | להגדיר את כל העוזרים ש-Hunch מכיר, גם כאלה שלא נמצאו במחשב הזה |
| `--no-providers` | להגדיר רק את Claude Code |
| `--memory-only` | רק תיקיית הזיכרון, בלי hooks: לפרויקט שמקבל את Hunch [מהתוסף](features/plugin.md) |
| `--no-agent-hooks` | לא להתחבר לאירועים של העוזר. העוזר יקבל זיכרון רק כשהוא מבקש |
| `--no-index` | לא לקרוא את הקוד עכשיו. מריצים `hunch index` אחר כך |
| `--private-sync`, `--shared-sync` | לשמור את מה שנלמד מ-commits בזיכרון שמחוץ ל-repository הזה. הפקודות `hunch private --repo <address>` ו-`hunch shared --repo <address>` מגדירות את זה בשבילכם |
| `--details` | להציג כל שלב |

```bash
hunch init --firmness firm --all-assistants
```

## ההגדרות של הצוות: `.hunch/config.json`

זה מה ש-`hunch init` כותב בפרויקט חדש:

```json
{
  "firmness": "advisory",
  "index": "local",
  "auto_commit": "next-commit"
}
```

### `firmness`

כמה Hunch תקיף לפני שהעוזר עורך קובץ. ברירת המחדל: `advisory`.

| ערך | מה קורה |
| --- | --- |
| `off` | שקט מצד Hunch לאורך כל השיחה. גם אישור בצ'אט לא עובד |
| `advisory` | הזיכרון מוצג. שום דבר לא נעצר |
| `firm` | גם הכללים שחלים על הקובץ מוזכרים בשמם, והעוזר מתבקש להריץ בדיקה לפני שהוא מסיים |
| `strict` | עריכה ששוברת כלל חוסם מאושר נדחית |

```bash
hunch firmness strict       # for the project
hunch firmness off --here   # only for your copy, on this machine
```

האפשרות `--here` עובדת עם כל רמה. כדי לחזור לרמה של הפרויקט, בוחרים אותה עם `--here`. כש-Hunch כבוי, `hunch` ו-`hunch sync` אומרים את זה.

### `approvers`

מי רשאי לאשר את מה שחל על כל הפרויקט: רשימה של כתובות מייל מ-Git. הכתובת `*@example.com` פירושה כל מי שבחברה הזאת. ברירת המחדל: אין רשימה, וכולם יכולים לאשר. קובעים אותה עם `hunch signoff --approvers`; ראו [מי רשאי לאשר](features/sign-off.md#who-may-sign).

```json
{
  "approvers": ["dana@example.com", "lior@example.com"]
}
```

אם אי אפשר לקרוא את הרשימה, אף אחד לא יכול לאשר עד שמתקנים אותה. אפשר להמשיך לשמור, לערוך ולעשות commit.

### `auto_commit`

האם ואיפה Hunch עושה commits משלו לזיכרון. ההגדרה הזאת אף פעם לא גורמת ל-Hunch לעשות push ל-repository של הקוד.

| ערך | מה קורה |
| --- | --- |
| `"next-commit"` | אין commits מצד Hunch. זיכרון חדש נכנס יחד עם ה-commit הבא שלכם. זה מה ש-`hunch init` בוחר בפרויקט חדש, וגם בפרויקט קיים שבו ההגדרה הזאת לא מצוינת |
| `"milestones"` | יש commit אחד כשחלק מהעבודה מסתיים, אף פעם לא על ה-branch של ברירת המחדל או על branch של deployment |
| `{ "milestones": ["main", "!release"] }` | אותו דבר, אבל מותר על `main` ואף פעם לא על `release` |
| `{ "branches": ["dev"] }` | יש commit אחרי כל שמירה, רק על ה-branches האלה |
| `true`, או כשלא מציינים | יש commit אחרי כל שמירה, על כל branch חוץ מה-branch של ברירת המחדל ומ-branches של deployment |
| `false` | אף פעם. אתם עושים commit ל-`.hunch/` בעצמכם |

שם או ערך עם שגיאת כתיב לא מתקבלים: Hunch לא עושה commits ואומר את זה. ראו [Git שקט](features/quiet-git.md).

### `index`

איפה נשמרת מפת הקוד. הערך `"local"` משאיר אותה מחוץ ל-Git, וכל עותק של הפרויקט בונה מפה משלו. פרויקט חדש מקבל `"local"`. כשלא מציינים, מפה ש-Git כבר עוקב אחריה ממשיכה להיכנס ל-commit יחד עם הזיכרון. מפה שעוד לא נמצאת ב-Git נשארת מחוץ לו, ו-`hunch index` כותב כאן `"local"`. שורה שלכם ב-`.gitignore` שמחזירה את המפה, למשל `!.hunch/symbols/`, נשמרת.

### `task_records`

הערך `"shared"` מכניס ל-commit רשומה קצרה על כל משימה שהסתיימה, כדי שגם שאר הצוות יקבל אותה. כשלא מציינים, כל מחשב שומר את שלו. ראו [משימות](features/tasks.md).

### `update`

הערך `"always"` מאפשר [לתוסף](features/plugin.md#keeping-hunch-up-to-date) לעדכן את Hunch בפרויקט הזה בלי לשאול. כשלא מציינים, העוזר שואל פעם אחת לכל גרסה.

### `memory`

איפה הרשומות נשמרות כשלפרויקט יש גם [זיכרון פרטי או משותף](features/team.md). הפקודות `hunch private --repo <address>` ו-`hunch shared --migrate` כותבות את זה בשבילכם.

| שם | מה הוא עושה | ברירת מחדל |
| --- | --- | --- |
| `home` | הערך `"repo"`: ב-repository הזה. הערך `"overlay"`: בזיכרון הפרטי או המשותף | `"repo"` |
| `public_kinds` | סוגי הרשומות שנשארים ב-repository הזה כש-`home` הוא `"overlay"` | `["constraints", "components"]` |
| `min_version` | הגרסה הישנה ביותר של Hunch שמותר לה לשמור כאן. גרסאות ישנות יותר מסרבות ומבקשות `hunch update`. הקריאה ממשיכה לעבוד. גרסאות לפני 2.3 לא מסתכלות על זה | אין |

```json
{ "memory": { "home": "overlay", "public_kinds": ["constraints"] } }
```

### `workspaces`

מה חברי הצוות רואים זה על המחשב של זה. ראו [צוות](features/team.md).

| שם | מה הוא עושה | ברירת מחדל |
| --- | --- | --- |
| `publish` | הערך `"branches"`: שמות ה-branches והמצב שלהם. הערך `"full"`: גם נתיבי תיקיות. הערך `"off"`: כלום | `"branches"` |
| `stale_after_days` | אחרי כמה ימים דיווח ממחשב אחר נחשב ישן | `7` |
| `publish_public` | לשמור את הדיווחים האלה גם כשלפרויקט אין זיכרון פרטי או משותף | `false` |

### `verify`

עבור [בדיקות חכמות](features/smart-testing.md).

| שם | מה הוא עושה | ברירת מחדל |
| --- | --- | --- |
| `tests` | אילו קבצים הם טסטים | `"test/**/*.test.ts"` |
| `command` | איך מריצים אותם. במקום `{files}` נכנסים הקבצים שנבחרו | `"node --test {files}"` |

```json
{ "verify": { "tests": "test/*.test.js", "command": "node --test {files}" } }
```

### `mcp_tools`

אילו כלים העוזר רואה. כשלא מציינים, הוא רואה את הכלים היומיומיים, ועוד את אלה שהפרויקט צריך.

| ערך | מה קורה |
| --- | --- |
| `"core"` | הכלים היומיומיים |
| `"all"` | כל הכלים. זה מאריך כל שיחה |
| `"core,policy"` | הכלים היומיומיים ועוד קבוצה. הקבוצות: `policy`, `nuryel` (מצב משותף) ו-`analysis` |

אחרי שינוי צריך להפעיל מחדש את העוזר.

### `hooks`

מתגים קטנים שקובעים מה Hunch עושה במהלך שיחה. משנים אותם בפקודה:

```console
$ hunch switches resume off
```

הבחירות הן `on`, `off` ו-`default`. בלי שם, `hunch switches` מציג את כולם.

| מתג | מה קורה כשהוא דלוק | ברירת מחדל |
| --- | --- | --- |
| `lean_grounding` | ההערה של Hunch ב-`CLAUDE.md` ובקבצים דומים קצרה. הערך `preserve` משאיר אותה בצורה שלה | דלוק בהערה חדשה; הערה ישנה שומרת על הצורה שלה |
| `quiet_empty` | כשאין מה להגיד, Hunch לא אומר כלום | דלוק |
| `daemon` | תוכנית רקע קטנה מזרזת את התשובות | דלוק |
| `loop` | כל שיחה מתחילה ברשימה של שלבי עבודה לעוזר | כבוי |
| `rule_files` | הכללים מונחים במקום ש-Claude Code קורא לבד. הקבצים האלה לא נכנסים ל-Git | דלוק |
| `chat_notes` | השיחה נרשמת במחשב הזה עד ה-commit הבא, כדי שההחלטה שנשמרת תדע את הסיבה | כבוי |
| `resume` | כשחוזרים ל-branch, העוזר מקבל תזכורת קצרה על מה שהוחלט שם | דלוק |
| `resume_private` | התזכורת הזאת כוללת גם רשומות פרטיות | דלוק |
| `save_nudge` | אחרי שיחה ארוכה שלא נשמר ממנה כלום, העוזר מתבקש פעם אחת לשמור סיכום | דלוק |
| `daily_check` | פעם ביום Hunch מחפש מסמכים וקבצים שעדיין הולכים לפי החלטה שהוחלפה, והעוזר מספר לכם פעם אחת | דלוק |

בקובץ זה נראה כך:

```json
{ "hooks": { "resume": false } }
```

החל מ-Claude Code 2.1.354, הבדיקות סביב פקודות עוברות דרך השרת של Hunch, וזה חוסך זמן בכל צעד. הפקודות `hunch init`, `hunch update` ו-`hunch sync` מגדירות את זה. במחשב שבו השרת לא רץ, Hunch שם לב וחוזר ל-hooks הרגילים שלו.

### `repo_id`

את זה Hunch כותב, כדי שכל עותק של הפרויקט ימצא את אותו זיכרון. לא משנים אותו.

## ההגדרות של המחשב הזה: `.hunch/local.json`

את הקובץ הזה כותבות הפקודות `hunch init`, `hunch private`, `hunch shared` ו-`hunch work`. כדאי להכיר שלושה ערכים:

| שם | מה הוא עושה |
| --- | --- |
| `autoCommit` | הערך `false`: אין commits של Hunch במחשב הזה. כמו `hunch init --no-auto-commit` |
| `firmness` | הרמה לעותק הזה בלבד. נכתב על ידי `hunch firmness <level> --here` |
| `autoCommitDefaultBranch` | הערך `true`: מותר ל-Hunch לעשות commit גם על ה-branch של ברירת המחדל. נחשב רק כשהצוות לא בחר `auto_commit` |

## מילים שלא צריכות להתפרסם

מה שנראה כמו סיסמה או מפתח לא נכנס לרשומה. כשהעוזר שומר רשומה שתיכנס ל-commit ויש בה נתיב מהמחשב שלכם, Hunch מזהיר. אפשר להוסיף מילים משלכם, כביטויים רגולריים, ב-`.hunch/publication.json`:

```json
{ "vocabulary": ["acquisition"] }
```

שמירה של החלטה עם המילה הזאת תציג:

```console
⚠ PUBLICATION RISK: this record would publish with the repo:
  market-vocabulary in title: "Wait with the acquisition"
  Re-record with private:true to route it to the overlay instead.
```

זאת אזהרה בלבד. הרשומה נשמרת. אם הרשימה עצמה רגישה, שמים אותה ב-`.hunch/publication.local.json`, שלא נכנס ל-Git.

## קבצים נוספים

| קובץ | מה הוא |
| --- | --- |
| `.hunch/team.json` | הכתובת של זיכרון הצוות. נכתב על ידי `hunch shared`; עושים לו commit |
| `.hunch-removed` | הסירו כאן את Hunch בכוונה, או שאמרתם לו לא. שום דבר לא יתקין אותו שוב מעצמו; `hunch init` כן |

## משתני סביבה

במתגים, `1`, `true` או `on` מדליקים, ו-`0`, `false` או `off` מכבים.

### עוזרים וכתיבת טיוטות

אפשר לתת למנוי של העוזר שלכם לכתוב טיוטות טובות יותר מתוך commits. מעצמו, Hunch אף פעם לא משתמש ב-API בתשלום.

| משתנה | מה הוא עושה |
| --- | --- |
| `HUNCH_SYNTH_PROVIDER` | מי כותב טיוטות: `claude-cli`, `codex-cli`, `cursor-agent`, `kimi-cli`, `openai-compat` או `deterministic` (בלי עוזר). הפקודה `hunch provider <name>` קובעת את אותו דבר באופן קבוע |
| `HUNCH_SYNTH_BASE_URL` | עבור `openai-compat`: הכתובת של מודל במחשב או ברשת שלכם |
| `HUNCH_SYNTH_MODEL` | עבור `openai-compat`: שם המודל |
| `HUNCH_SYNTH_API_KEY` | עבור `openai-compat`: המפתח שלו, אם צריך |
| `HUNCH_SYNTH_ALLOW_METERED` | הערך `1` מתיר כתובת שגובה תשלום לפי שימוש. בלעדיו Hunch מסרב |
| `HUNCH_SYNTH_TIMEOUT_MS` | כמה זמן לחכות לטיוטה. ברירת המחדל: `300000` |
| `HUNCH_SYNTH_MAX_TOKENS` | כמה ארוכה יכולה להיות טיוטה. ברירת המחדל: `2048` |
| `HUNCH_CODEX_MODEL`, `HUNCH_CURSOR_MODEL` | באיזה מודל העוזר הזה ישתמש |
| `HUNCH_INITIATOR` | איזה עוזר התחיל את העבודה, כדי להשתמש בחשבון שלו. כמו `--initiator` |
| `HUNCH_CLI_CONFIG` | קובץ שמתאר את שורת הפקודה של עוזר אחר. כמו `--cli-config` |
| `HUNCH_PR_CONTEXT` | הערך `0`: לא לקרוא את ה-pull request ששייך ל-commit |
| `HUNCH_SIG_MIN_LINES` | מכמה שורות שהשתנו שווה לשאול את העוזר על commit בלי הסבר. ברירת המחדל: `12` |

### זיכרון, Git ואנשים

| משתנה | מה הוא עושה |
| --- | --- |
| `HUNCH_PRIVATE_DIR` | להשתמש בתיקייה הזאת בתור הזיכרון הפרטי או המשותף |
| `HUNCH_AUTO_COMMIT_DEFAULT_BRANCH` | הערך `1`: כמו `autoCommitDefaultBranch` למעלה |
| `HUNCH_PERSON_TOKEN` | מאפשר ל-shell שלכם לפעול בשמכם. ראו [אישור](features/sign-off.md) |
| `HUNCH_PULL_GIT_TIMEOUT_MS` | כמה זמן לחכות לחדשות מזיכרון הצוות. ברירת המחדל: `5000` |
| `HUNCH_COMMIT_GIT_TIMEOUT_MS` | כמה זמן מותר ל-commit של זיכרון לקחת |
| `HUNCH_TEAM_CLONE_TIMEOUT_MS` | כמה זמן מותר להורדה הראשונה של זיכרון הצוות לקחת |
| `HUNCH_WORKSPACE_REFRESH` | הערך `0`: לא לרענן ברקע את רשימת ה-worktrees |

### שיחה

המשתנים האלה גוברים על המתגים ב-`hooks`: `HUNCH_LEAN_GROUNDING`, `HUNCH_QUIET_EMPTY`, `HUNCH_HOOK_DAEMON`, `HUNCH_LOOP`, `HUNCH_RULE_FILES`, `HUNCH_CHAT_NOTES`, `HUNCH_RESUME`, `HUNCH_RESUME_PRIVATE`, `HUNCH_SAVE_NUDGE`, `HUNCH_DAILY_CHECK`.

| משתנה | מה הוא עושה |
| --- | --- |
| `HUNCH_MCP_TOOLS` | כמו `mcp_tools` למעלה |
| `HUNCH_PIPELINE` | הערך `0`: לא לעקוב אחרי משימות ובדיקות |
| `HUNCH_TASK_SELECTION` | הערך `0`: לא לבחור זיכרון לפי המילים בבקשה שלכם |
| `HUNCH_HOOK_DEDUP` | הערך `0`: לחזור על זיכרון שכבר הוצג בשיחה הזאת |
| `HUNCH_WORKTREE_OVERLAP` | הערך `0`: לא להזכיר ש-worktree אחר משנה את אותו קובץ |
| `HUNCH_HOOK_NPX_TIMEOUT_MS` | כמה זמן לחכות כשצריך קודם להוריד את Hunch |
| `HUNCH_HOOK_DAEMON_LOG` | קובץ להודעות של תוכנית הרקע, כדי לאתר תקלה |
| `HUNCH_RUN_ID` | שם שתבחרו להרצה הזאת, שנרשם עם כללים חדשים |

### כל השאר

| משתנה | מה הוא עושה |
| --- | --- |
| `HUNCH_STATE_URL`, `HUNCH_STATE_TOKEN` | הכתובת של [שרת מצב](features/state-server.md), והטוקן שלכם |
| `HUNCH_EMBEDDER` | הערך `none`: לא לחפש לפי משמעות |
| `HUNCH_PARSE_CACHE` | הערך `0`: לקרוא את כל הקוד מחדש בכל פעם |
| `HUNCH_NO_UPDATE_CHECK`, `NO_UPDATE_NOTIFIER` | הערך `1`: לא לחפש גרסה חדשה פעם ביום |
| `NO_COLOR` | הערך `1`: בלי צבעים |
