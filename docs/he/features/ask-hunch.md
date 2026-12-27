<!-- follows b61d74e2c424 -->
# לשאול את Hunch

שואלים על הקוד ועל ההיסטוריה שלו, ומקבלים את התשובה שנרשמה, עם המקור שלה.

## בצ'אט

> למה ה-session נשמר בשרת?

> מה תלוי ב-`formatPrice`? מה יכול להישבר אם אשנה אותו?

> כבר ראינו פעם את שגיאת העיגול הזאת?

> מה החלטנו השבוע?

> אילו פערים ידועים לנו בתשלום?

## בטרמינל

| שאלה | פקודה |
| --- | --- |
| למה הקובץ, הפונקציה או הרשומה האלה נראים ככה? | `hunch why src/session.js` |
| מה תקף עכשיו בנושא מסוים? | `hunch why cart-life` |
| איפה כתוב משהו על זה? | `hunch query "how do people sign out"` |
| מה כדאי לדעת לפני שמתחילים? | `hunch context src/session.js` |
| מה יש בפרויקט, בתיקייה או בקובץ הזה? | `hunch structure src/session.js` |
| איך חלק אחד מגיע לאחר? | `hunch path checkout formatPrice` |
| במה ה-branch שלי נוגע? | `hunch impact main` |
| מה חדש, ומה מתוכנן? | `hunch now` |
| מה השתנה בזיכרון? | `hunch log` |
| איך הגענו לכאן? | `hunch timeline src/checkout.js` |
| אילו פערים ידועים? | `hunch findings` |
| אילו כללים יש? | `hunch rules` |

## דוגמה

```console
$ hunch structure src/session.js
# src/session.js — outline (3 symbol(s))
- readSession [function] loc 3, fan-in 1, fan-out 0
    called by: checkout @ src/checkout.js
- endSession [function] loc 3, fan-in 0, fan-out 0
- startSession [function] loc 5, fan-in 0, fan-out 0
```

הערך "fan-in" אומר כמה מקומות משתמשים בזה, ו-"fan-out" אומר בכמה דברים זה משתמש בעצמו.

```console
$ hunch timeline src/checkout.js
  • dec_a97788f0df [accepted] (2026-12-25 → now)
      Cart kept for a week
  • dec_e290237499 [superseded] (2026-12-25 → 2026-12-25) ↦ superseded by dec_a97788f0df
      Cart kept for a day
```

כשיש טעות הקלדה בנתיב, `hunch why` אומר שאין קובץ כזה ומציע את הקרוב ביותר. כששואלים אותו שאלה, הוא מחפש בזיכרון:

```console
$ hunch why src/sesion.js
There is no src/sesion.js here. Did you mean src/session.js?
```

כדי לשאול מה חשבו פעם, מוסיפים commit, tag או branch: `hunch why src/session.js --as-of v1.4.0`.

## מתכננים קדימה

החלטה עם `--status proposed` היא תוכנית. הפקודה `hunch now` מציגה תוכניות תחת "Roadmap", בנפרד ממה שכבר סגור.

```bash
hunch new decision --title "Gift cards" --text "Sell gift cards from May." --status proposed
```

## עבודה שחוזרת על עצמה

שומרים את הצעדים של משימה שעשיתם, ומוצאים אותם בפעם הבאה:

```bash
hunch runbook main~3..main --task "add a price rule"
hunch runbook --find "price rule"
```

העוזר מסתכל כאן לפני שהוא ממציא משהו מחדש.

## חיפוש לפי משמעות

חיפוש רגיל הולך לפי מילים. כדי למצוא גם רשומות שאומרות אותו דבר במילים אחרות, מתקינים פעם אחת את החבילה הנוספת ומכינים את החיפוש. הוא רץ על המחשב שלכם.

```bash
npm i -g @huggingface/transformers
hunch embed
hunch query "how do people sign out" --semantic
```

## מגבלות

- התשובות של Hunch באות ממה שנרשם. גם "לא נרשם כלום" היא תשובה.
- מה תלוי במה ידוע רק לגבי קוד ש-Hunch יודע לקרוא: TypeScript, JavaScript, Python, Go, PHP, Elixir ו-YAML. בקבצים אחרים החלטות וכללים עובדים, אבל לא ידוע מה תלוי בהם. הפקודה `hunch index` מונה את הקבצים שהוא לא יודע לקרוא.
- קריאות דרך מתודות של אובייקט עלולות להיות חסרות ברשימת התלויים.
