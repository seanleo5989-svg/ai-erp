# תמונות המוצר: מקור והנחיות

עודכן 05.12.2026.

ב-`app/assets/products/` יש 27 תמונות, אחת לכל מוצר. שם הקובץ הוא המק"ט, למשל `SE-AU-3001.webp`.

**איך נוצרו:**
- ב-ChatGPT דרך Codex CLI, במנוי של שון. בלי עלות נוספת ובלי Higgsfield.
- המודל `gpt-5.6-sol` עם כלי יצירת התמונות של Codex.
- בממוצע 4–9 אלף טוקנים ו-35–60 שניות לתמונה.

**מה הן מציגות:** מכשיר כללי שנראה כמו סוג המוצר. הן לא צילום של הדגם האמיתי. לכן בחנות מופיעה על כל תמונה התווית **"תמונה להמחשה"**, וב-`store-data.js` המקור שלהן רשום `imageSource: 'ai'`. בתמונה ממוזערת בסל אין תווית, כי אין לה מקום.

**בדיקה לפני התקנה:**
- 27 מתוך 27 נבדקו בעין: סוג המוצר נכון, ואין לוגו, טקסט, מספרים או סימני מים.
- הגדלה נוספת: מקשי המקלדת, גוף המצלמה, הקונסולה והבקר, פני השעון, גב הטלפון ומסך המשחק.

**הקובץ:** WebP ‏1200×900 (יחס 4:3), איכות 80. כ-27KB לתמונה, ו-734KB לכל ה-27.

## סגנון משותף (מתווסף לכל הנחיה)
> Studio product photo on a pure black background, one thin warm yellow rim light (#FFD23F) from the left edge, soft silver highlights, subtle reflection on a glossy black floor. Landscape 4:3, product centred with generous empty margin around it. Photorealistic, premium, sharp. Generic design: NO logos, NO brand names, NO text, NO numbers, NO watermarks anywhere in the image.

ההנחיה לכל מוצר נמצאת ב-`scripts/product_images.py`, במילון `PRODUCTS`. היא מתארת את המראה הכללי של הדגם (צבע, צורה, זווית), בלי שם מותג.

## יצירה מחדש של תמונה
1. מוחקים את ה-PNG של המוצר מ-`%TEMP%\shon-product-images\out\`. בלי זה, הסקריפט מדלג על מוצר שכבר יש לו קובץ.
2. יוצרים את התמונה מחדש:
   ```powershell
   python -X utf8 scripts/product_images.py generate SE-AU-3001
   ```
3. בודקים את התמונה בעין: לוגו, טקסט, מספרים, סוג המוצר.
4. מתקינים: PNG הופך ל-WebP, והמק"ט נרשם כ-`'ai'`:
   ```powershell
   python -X utf8 scripts/product_images.py install SE-AU-3001
   ```
5. מריצים `node --test tests/*.test.js`.

Codex רק יוצר את התמונה ולא מריץ פקודות. הסקריפט מעתיק אותה מ-`~/.codex/generated_images/`. אם Codex לא מחובר, אין יצירה, ומה שכבר בחנות לא משתנה.

## כשיהיה צילום אמיתי
- שומרים אותו באותו שם קובץ.
- משנים את המקור ב-`imageSource` ל-`'photo'`, והתווית יורדת.
- צילום של דגם דומה מסמנים `'similar'`, והתווית נשארת.
- מורידים צילום רק אחרי ששון מאשר רשימה: שם קובץ, מקור וגודל.

## זכויות
- [[לבדיקה: תנאי השימוש של OpenAI בתמונות שנוצרו, לפני כל פרסום ציבורי. לא נבדק]]
- צילומי יצרן או חנות שייכים להם. בפרויקט הכיתה משתמשים בהם להדגמה בלבד, ורושמים מקור לכל תמונה.
