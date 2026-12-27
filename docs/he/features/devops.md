<!-- follows 99ab85d084ef -->
# קבצי DevOps

החלטות על איך התוכנה שלכם רצה נשמרות כמו כל החלטה אחרת: קונטיינרים, pipelines, תשתית ושינויים במסד הנתונים.

## מתי משתמשים בזה

- מישהו שואל בלילה למה נבחר דווקא ה-base image הזה.
- העוזר רוצה להוסיף שירות שהחלטתם לוותר עליו.
- יש ל-pipeline כלל שאי אפשר לראות מתוך הקובץ.
- אתם אומרים לעוזר לעשות deploy. עוד לפני שהוא מתחיל, הוא שומע מה רשמתם על deploy.

## בצ'אט

> תשמור כהחלטה: התור נשאר ב-Postgres ואנחנו לא מריצים Redis. שירות אחד פחות לטפל בו בלילה.

> כל action מקבעים לגרסה שיצאה, אף פעם לא ל-branch. תזכור את זה.

## דוגמה

הודעת commit שמסבירה את עצמה מספיקה כדי להתחיל:

```console
$ hunch why Dockerfile
DECISIONS:
  • dec_1fc24ef10e [accepted] Run the shop in containers

$ hunch why dec_1fc24ef10e
  context: We use Alpine images because the registry quota is small. Debian images were turned down for their size.
  files: .github/workflows/deploy.yml, Dockerfile, compose.yaml, infra/main.tf, migrations/001_cents.sql
```

שירות חדש שמחזיר משהו שנדחה:

```console
$ hunch check --working
  ⚠ “One Postgres, no Redis” (dec_f5b7209041) (a warning)
      rejected: Redis for the queue
      seen in:  image redis:7, compose.yaml
```

והכלל של ה-pipeline:

```console
$ hunch why .github/workflows/deploy.yml
CONSTRAINTS (must not break):
  • con_29042c8a63 [warning · draft, not in force] Pin every action to a released version, never to a branch
```

לפני שהעוזר מריץ פקודה כמו `terraform apply` או `docker compose up`, הוא שומע מה רשום על הקבצים שהפקודה משתמשת בהם:

```console
Hunch: what is recorded for the files this command uses.
- Decided: We stay on one db.t3.small. Rejected: Redis for the queue. (dec_c7d5e4fed3)
```

## איך עושים את זה

הכול עובד כמו בעמודים האחרים: [שומרים](memory.md), [שואלים](ask-hunch.md), [מאשרים](sign-off.md), [בודקים](hunch-guard.md). נותנים לכלל את הקבצים שהוא עוסק בהם, למשל `--scope "infra/**"` או `--scope ".github/workflows/**"`.

כדי לשמור את השלבים של release או של שחזור, שומרים [runbook](ask-hunch.md#recurring-work).

## מגבלות

- החלטות, כללים ובדיקות עובדים לכל קובץ. ב-Dockerfiles, ב-SQL וב-Terraform Hunch לא יודע מה תלוי במה. ב-YAML הוא יודע יותר. הפקודה `hunch index` מציגה את הקבצים שהוא לא יכול לקרוא.
- רק על קבצים Hunch מסתכל. הוא לא רואה את השרתים שלכם, את חשבון הענן או את מה שנמצא ב-deploy.
- אף פעם לא שמים סיסמה או מפתח ברשומה. מה שנראה כמו סוד Hunch משמיט, וכותב במקומו `[secret]`, אבל הוא עלול לפספס.
