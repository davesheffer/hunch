<!-- follows 657d08fcb081 -->
# תכנונים ומסמכים

החלטות ותכנונים שכבר יש לכם, Hunch יודע לקרוא. הוא גם יודע לכתוב מסמכים מתוך הזיכרון שלו.

## מסמכי החלטות

הרבה צוותים שומרים החלטות כקבצים, שנקראים בדרך כלל ADR, בתיקייה כמו `docs/adr`. אפשר לתת ל-Hunch לקרוא אותם:

```console
$ hunch import-adr docs/adr --dry-run
$ hunch import-adr docs/adr
✓ imported 2 ADR(s) … 2 of them work as unsigned advice
```

מכאן הן עובדות כמו כל החלטה אחרת: העוזר מכיר אותן, ועל מה שהן דחו [יש מעקב](veto.md).

כשקובץ שיובא משתנה אחר כך:

- סטטוס חדש, כמו "Superseded by ADR-7" או "Rejected", נקלט ב-`hunch sync` אחרי שעשו לו commit. החלטה שאדם אישר נשארת כמו שהיא, ו-`hunch sync` מודיע לכם.
- על טקסט חדש או קובץ חדש בתיקייה הזאת, `hunch sync` ו-`hunch drift` מודיעים. כדי לקלוט אותו מריצים שוב את הייבוא. מה שלא ייבאתם לא מתווסף מעצמו. כדי להשאיר מסמך בחוץ כותבים `hunch: no` ב-front matter שלו, והוא לא יוזכר שוב.

בכיוון ההפוך, `hunch export-adr docs/decisions` כותב את ההחלטות שלכם כקבצים כאלה. לא עורכים אותם ידנית. בפעם הבאה הם נכתבים מחדש.

## כללים בתוך המסמכים שלכם

מסמנים פסקה, והיא הופכת לכלל:

```markdown
<!-- hunch:rule id=intl-dates scope=src/** severity=warning -->
Dates are formatted with Intl. We don't use a date library.
```

```bash
git add docs/style.md
hunch derive-rules docs
```

הפקודה `hunch derive-rules docs --check` נכשלת כשהמסמך והכלל כבר לא תואמים, וזה שימושי ב-CI. האפשרות `--accept-changes` קולטת את מה ששיניתם. רק אדם יכול להריץ אותה.

## תכנון

אפשר לתת ל-Hunch תכנון ב-Markdown עם תרשימי Mermaid, קובץ `.mmd` או תרשים draw.io. אחרי הקריאה הוא שואל על מה שהתכנון משאיר פתוח.

בצ'אט: "תייבא את design/checkout.md ותעבור איתי על השאלות הפתוחות."

```console
$ hunch import-hld design/checkout.md      # 4 components, 3 connections, 17 questions
$ hunch hld design/checkout.md             # shows the questions
$ hunch hld-answer design/checkout.md --question q_… "Orders are kept for ten years"
$ hunch hld-answer design/checkout.md --question q_… --skip
$ hunch hld-approve design/checkout.md     # when every question is answered
```

רק אדם יכול לאשר תכנון, בטרמינל. אחרי האישור הקובץ ננעל.

הפקודה `hunch export-hld` כותבת מסמך תכנון אחד מתוך הזיכרון, אל `docs/hld/HLD.md`. הפקודה `hunch export-hld --check` אומרת מתי הוא לא מעודכן, ו-`hunch sync` מעדכן אותו. מסמך שערכתם או נעלתם נשאר כמו שהוא.

## נעילת קובץ

נעילה קושרת קובץ לאישור שלכם. העוזר לא יכול לשנות אותו, וכל שינוי אחר מתגלה. האישור נושא את השם שלכם כפי שהוא מופיע ב-Git. כדי להשתמש בשם אחר מוסיפים `--reviewed-by <name>`.

| פקודה | מה היא עושה |
| --- | --- |
| `hunch lock design/checkout.md` | נועלת אותו. שואלת אתכם בטרמינל |
| `hunch locks --check` | נכשלת כשקובץ נעול השתנה |
| `hunch unlock design/checkout.md` | משחררת אותו. שואלת אתכם בטרמינל |

## מפרטים

מפרט הוא קובץ Markdown רגיל ב-repository שלכם. אין מה לייבא. שורה אחת בראש הקובץ מסמנת אותו:

```markdown
---
hunch: spec
---
# Checkout
```

לא חייבים להוסיף את זה ידנית. כשיש בפרויקט מסמכים שנראים כמו מפרט, העוזר שואל אתכם פעם אחת אילו מהם עדיין תקפים, ומסמן אותם. אפשר גם לעשות את זה לבד:

```console
$ hunch specs
No document is marked as a spec.

These read like specs:
  docs/checkout-design.md
Mark the ones that still hold: hunch specs --mark <files...>

$ hunch specs --mark docs/checkout-design.md
✓ docs/checkout-design.md

$ hunch specs
Specs:
  docs/checkout-design.md  (names 3 code files; last edited 2026-11-02, that code changed in 4 commits since)
```

מכאן, כשהעוזר פותח את `src/checkout/pay.js` והמפרט מזכיר את הקובץ הזה, הוא מקבל את המשפט שמזכיר אותו, עם הקובץ והשורה להמשך קריאה. לכן כדאי לכתוב את שם הקובץ במקום שבו מתארים מה הוא צריך לעשות.

- קובץ שכבר יש לו `type: spec` ב-front matter נחשב גם הוא.
- קובץ עם תאריך בשם, [מסמך החלטה](#decision-documents) ממוספר, או קובץ עם `status: draft`, `superseded` או `shipped`, נחשב היסטוריה ונשאר שקט. בקובץ עם תאריך, `hunch: spec` גובר על התאריך.
- כשיותר משני מפרטים מזכירים קובץ, העוזר מקבל את אלה שעוסקים בהכי מעט קבצים, החדשים קודם, ואת השמות של האחרים.
- כשמשנים שם של קובץ, המפרט ממשיך לעבוד עם השם הישן. הפקודה `hunch drift` אומרת באיזו שורה צריך את השם החדש.
- קבצי `.md` ו-`.mdx` נחשבים, בכל תיקייה. לא נכללים קבצים ש-Git מתעלם מהם, תיקיות מוסתרות וקוד של אחרים, כמו `vendor/` או `node_modules/`.
- הפקודה `hunch specs` מציגה גם מסמכים מסומנים שנשארים שקטים בגלל הסטטוס שלהם, ו-`hunch specs --mark` אומרת את זה מיד.
- מפרט מיידע, הוא לא חוסם. דבר שאסור שיקרה אף פעם הופכים [לכלל](memory.md).

## כשהחלטה משתנה

מסמכים חוזרים על החלטות, ומתיישנים כשהחלטה מוחלפת. כשהעוזר מחליף החלטה, Hunch אומר לו מיד אילו שורות נכתבו עבור הישנה. הוא מציע את הטקסט החדש, ואתם אומרים כן:

```console
$ hunch supersede dec_e290237499 --by dec_a97788f0df
✓ dec_e290237499 superseded by dec_a97788f0df …
Written for the replaced decision:
- docs/cart.md:3 "A cart is kept for a day."
```

שורה מתגלה כשהיא מזכירה את ההחלטה, או כשהיא נכתבה באותו commit ואומרת את אותו דבר. לפי הנושא לבדו Hunch לא מנחש.

אם השורה נשארת כמו שהיא, תשמעו עליה שוב:

- במשך חודש היא מופיעה ב-`hunch drift` וב-`hunch sync`, גם כשמישהו אחר בצוות החליף את ההחלטה. שורה שעדיין נכונה יכולה להישאר; אחרי החודש הזה אף אחד לא מזכיר אותה.
- כשיש שורה כזאת במפרט, העוזר קורא לידה שמאז התקבלה החלטה חדשה יותר.

אותו דבר נכון להחלטה שמבטלים עם `hunch remove`. הפקודה מציגה את השורות שנכתבו עבורה, ו-`hunch drift` ממשיך לציין מסמך שמזכיר את ההחלטה, עד שכתוב בטקסט שהיא ירדה מהפרק.

## לשמור על מסמך נכון

שמים סימון מעל פסקה שחוזרת על החלטה:

```markdown
<!-- hunch:topic cart-life dec_e290237499 -->
We keep a cart for 24 hours.
<!-- /hunch:topic -->
```

כשההחלטה מוחלפת, שומעים על זה:

```console
$ hunch drift
· docs.md — line 3: prose pinned to superseded dec_e290237499 (topic "cart-life");
  the current decision is dec_a97788f0df — "Cart kept for a week".
  Reconcile the prose with it, then re-pin.
```

את הטקסט שלכם Hunch לא משנה.

## ויקי

```bash
hunch wiki --no-llm
```

הפקודה כותבת ויקי קטן אל `wiki/`: סקירה, מה בתוקף עכשיו, עמוד לכל חלק בקוד ומפה שאפשר לפתוח בדפדפן. בלי `--no-llm`, המנוי של העוזר כותב את ההקדמות. הפקודה `hunch wiki --check` אומרת אילו עמודים לא מעודכנים, ו-`hunch wiki --heal` כותבת אותם מחדש.

כדאי לעבור עליו לפני שמפרסמים. יש בו מה שיש בזיכרון שלכם.

## מגבלות

- מסמך שיובא הוא בגדר עצה עד שאדם מאשר אותו.
- קובץ עם סימוני כללים נקרא רק אחרי שהוסיפו אותו ל-Git.
- תרשימים נקראים כטקסט. תמונה Hunch לא יכול לקרוא.
