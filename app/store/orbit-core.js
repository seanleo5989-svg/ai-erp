/* ספירלת המוצרים בעמוד קטגוריה: החישובים בלבד (בלי DOM), כדי שאפשר יהיה לבדוק אותם ב-Node.
   כל כרטיס נמצא ב"היסט" o מהכרטיס שבמרכז: 0 = במרכז, 1 = הבא, -1 = הקודם. היסט שבור (1.4) = באמצע גרירה.
   כדי שהסיבוב ייראה רציף גם עם 2–5 מוצרים, הרשימה משוכפלת לפחות ל-7 משבצות: 5 נראות (‎-2 עד 2) ושתיים מאחור,
   כך שכרטיס שעובר מקצה לקצה עושה את זה כשהוא שקוף. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SEOrbit = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MIN_SLOTS = 7;
  const VISIBLE = 2;      // כמה כרטיסים נראים מכל צד
  const STEP = 0.64;      // המרחק בין המרכז לכרטיס הראשון, ביחידות של רוחב כרטיס
  const STEP_FAR = 0.4;   // המרחק בין כרטיס ראשון לשני
  const TURN = 38;        // הזווית (במעלות) של כרטיס בצד
  const DEPTH = 0.42;     // כמה עמוק נכנס כל כרטיס, ביחידות של רוחב כרטיס

  /* כמה משבצות ליצור עבור n מוצרים: הכפולה הקטנה ביותר של n שהיא לפחות 7 */
  function slotCount(n) {
    if (!Number.isInteger(n) || n < 1) return 0;
    return n * Math.ceil(MIN_SLOTS / n);
  }

  /* היסט מעגלי של משבצת i ממשבצת המרכז, בטווח ‎[-m/2, m/2)‎. עובד גם עם היסט שבור */
  function offset(i, active, m) {
    if (!m) return 0;
    const d = (((i - active) % m) + m) % m;
    return d >= m / 2 ? d - m : d;
  }

  /* מיקום של כרטיס לפי ההיסט שלו. w = רוחב כרטיס בפיקסלים. dir = 1 משמאל לימין, ‎-1 בעברית (הבא משמאל) */
  function pose(o, w, dir) {
    const a = Math.abs(o);
    const s = o < 0 ? -1 : 1;
    const reach = Math.min(a, 1) * STEP + Math.max(0, Math.min(a, VISIBLE + 1) - 1) * STEP_FAR;
    return {
      x: Math.round(dir * s * reach * w * 10) / 10 || 0, // || 0: בלי "-0" במרכז
      z: Math.round(-Math.min(a, VISIBLE + 1) * DEPTH * w * 10) / 10 || 0,
      ry: Math.round(-dir * s * Math.min(a, 1) * TURN * 10) / 10 || 0,
      opacity: a <= VISIBLE ? 1 : Math.max(0, Math.round((1 - (a - VISIBLE) / 0.6) * 100) / 100),
      dim: Math.round(Math.min(a * 0.3, 0.75) * 100) / 100,
      zIndex: 100 - Math.round(a * 10),
    };
  }

  /* כמה צעדים לזוז אחרי גרירה של dx פיקסלים. גרירה קצרה (מעל 30px) עדיין מזיזה צעד אחד */
  function stepsForDrag(dx, w, dir) {
    if (!w) return 0;
    const raw = dx / (dir * STEP * w);
    let steps = Math.round(raw);
    if (steps === 0 && Math.abs(dx) > 30) steps = raw > 0 ? 1 : -1;
    return -steps;
  }

  /* כמה "היסט" מוסיפה גרירה של dx פיקסלים כרגע (כדי שהכרטיסים יזוזו עם האצבע) */
  function dragShift(dx, w, dir) {
    return w ? dx / (dir * STEP * w) : 0;
  }

  return { MIN_SLOTS, VISIBLE, slotCount, offset, pose, stepsForDrag, dragShift };
}));
