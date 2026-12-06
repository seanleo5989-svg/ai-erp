/* Shon Electronics · נתוני הפתיחה של החנות והמערכת.
   הקובץ נטען פעם אחת כבסיס. כל שינוי (הזמנה, סטטוס, פנייה) נשמר ב-localStorage דרך store-db.js.
   ערך '@today±N' הופך לתאריך יחסי ליום הטעינה הראשונה.
   מחירים: מחירי החנות בש"ח כולל מע"מ 18%. מפרטים: נתוני יצרן מרכזיים בלבד. */
(function (root) {
  'use strict';

  const categories = [
    { id: 'laptops', name: 'מחשבים ניידים', short: 'ניידים', line: 'עוצמה שנכנסת לתיק.' },
    { id: 'phones', name: 'סמארטפונים', short: 'סמארטפונים', line: 'המצלמה, המשרד והארנק. ביד אחת.' },
    { id: 'audio', name: 'אודיו', short: 'אודיו', line: 'שקט כשצריך. סאונד כשרוצים.' },
    { id: 'gaming', name: 'גיימינג', short: 'גיימינג', line: 'עוד סיבוב אחד.' },
    { id: 'displays', name: 'מסכים וטלוויזיות', short: 'מסכים', line: 'שחור אמיתי. צבע מדויק.' },
    { id: 'cameras', name: 'צילום ורחפנים', short: 'צילום', line: 'הרגע, בחדות מלאה.' },
    { id: 'wearables', name: 'שעונים חכמים', short: 'שעונים', line: 'הבריאות שלך, על פרק כף היד.' },
    { id: 'accessories', name: 'אביזרים ומקלדות', short: 'אביזרים', line: 'הפרטים שעושים את העבודה.' },
  ];

  // warranty: חודשי אחריות לפי מדיניות האחריות של החנות
  const products = [
    // מחשבים ניידים
    { sku: 'SE-LT-1001', brand: 'Apple', model: 'MacBook Pro 14" M4 Pro', category: 'laptops', kind: 'laptop', price: 10490, stock: 6, warranty: 36, featured: true,
      name: 'MacBook Pro 14 אינץ\' עם שבב M4 Pro',
      summary: 'מחשב העבודה המקצועי של Apple: ביצועים לעריכת וידאו ופיתוח, ומסך XDR בהיר במיוחד.',
      highlights: ['שבב Apple M4 Pro', 'מסך Liquid Retina XDR 14.2 אינץ\'', 'יציאות Thunderbolt 5'],
      specs: [['מעבד', 'Apple M4 Pro, 12 ליבות CPU, 16 ליבות GPU'], ['זיכרון', '24GB זיכרון מאוחד'], ['אחסון', '512GB SSD'], ['מסך', 'Liquid Retina XDR 14.2 אינץ\''], ['סוללה', 'עד 22 שעות צפייה בווידאו (לפי היצרן)']] },
    { sku: 'SE-LT-1002', brand: 'Apple', model: 'MacBook Air 13" M4', category: 'laptops', kind: 'laptop', price: 4990, stock: 14, warranty: 24,
      name: 'MacBook Air 13 אינץ\' עם שבב M4',
      summary: 'דק, שקט לגמרי (בלי מאוורר) ומחזיק יום עבודה שלם.',
      highlights: ['שבב Apple M4', 'מסך Liquid Retina 13.6 אינץ\'', 'עד 18 שעות סוללה (לפי היצרן)'],
      specs: [['מעבד', 'Apple M4, 10 ליבות CPU, 8 ליבות GPU'], ['זיכרון', '16GB זיכרון מאוחד'], ['אחסון', '256GB SSD'], ['מסך', 'Liquid Retina 13.6 אינץ\''], ['קירור', 'פסיבי, ללא מאוורר']] },
    { sku: 'SE-LT-1003', brand: 'ASUS ROG', model: 'Zephyrus G16 (2025)', category: 'laptops', kind: 'laptop', price: 13990, stock: 3, warranty: 36, featured: true,
      name: 'ASUS ROG Zephyrus G16 עם RTX 5080',
      summary: 'מחשב גיימינג דק בגוף אלומיניום, עם מסך OLED מהיר ועוצמה גם ליצירת תוכן.',
      highlights: ['NVIDIA GeForce RTX 5080 Laptop GPU', 'Intel Core Ultra 9 285H', 'מסך OLED 2.5K 240Hz'],
      specs: [['מעבד', 'Intel Core Ultra 9 285H'], ['כרטיס גרפי', 'NVIDIA GeForce RTX 5080 Laptop GPU'], ['זיכרון', '32GB'], ['אחסון', '2TB SSD'], ['מסך', '16 אינץ\' OLED 2.5K 240Hz']] },
    { sku: 'SE-LT-1004', brand: 'ASUS ROG', model: 'Strix SCAR 18 (2025)', category: 'laptops', kind: 'laptop', price: 18990, stock: 2, warranty: 36,
      name: 'ASUS ROG Strix SCAR 18 עם RTX 5090',
      summary: 'תחליף לשולחן גיימינג: המעבד והכרטיס החזקים בסדרה, ומסך Mini LED 18 אינץ\'.',
      highlights: ['NVIDIA GeForce RTX 5090 Laptop GPU', 'Intel Core Ultra 9 275HX', 'מסך Mini LED 18 אינץ\' 240Hz'],
      specs: [['מעבד', 'Intel Core Ultra 9 275HX'], ['כרטיס גרפי', 'NVIDIA GeForce RTX 5090 Laptop GPU'], ['זיכרון', '32GB DDR5'], ['אחסון', '2TB SSD'], ['מסך', '18 אינץ\' Mini LED 2.5K 240Hz']] },
    { sku: 'SE-LT-1005', brand: 'Razer', model: 'Blade 16 (2025)', category: 'laptops', kind: 'laptop', price: 19490, stock: 0, warranty: 36, preorder: true,
      name: 'Razer Blade 16 עם RTX 5090',
      summary: 'גוף אלומיניום שחור ומדויק, מסך OLED 240Hz וביצועי דגל.',
      highlights: ['NVIDIA GeForce RTX 5090 Laptop GPU', 'AMD Ryzen AI 9 365', 'מסך OLED QHD+ 240Hz'],
      specs: [['מעבד', 'AMD Ryzen AI 9 365'], ['כרטיס גרפי', 'NVIDIA GeForce RTX 5090 Laptop GPU'], ['זיכרון', '32GB'], ['אחסון', '2TB SSD'], ['מסך', '16 אינץ\' OLED QHD+ 240Hz']] },

    // סמארטפונים
    { sku: 'SE-PH-2001', brand: 'Apple', model: 'iPhone 17 Pro', category: 'phones', kind: 'phone', price: 5490, stock: 11, warranty: 24, featured: true,
      name: 'iPhone 17 Pro 256GB',
      summary: 'שלוש מצלמות 48MP, שבב A19 Pro ומסך ProMotion.',
      highlights: ['שבב A19 Pro', 'מערך מצלמות 48MP משולש', 'מסך Super Retina XDR עם ProMotion'],
      specs: [['שבב', 'A19 Pro'], ['מסך', 'Super Retina XDR 6.3 אינץ\' עם ProMotion'], ['מצלמות', 'ראשית, רחבה וטלפוטו, 48MP כל אחת'], ['נפח', '256GB'], ['טעינה', 'USB-C']] },
    { sku: 'SE-PH-2002', brand: 'Samsung', model: 'Galaxy S25 Ultra', category: 'phones', kind: 'phone', price: 5290, stock: 9, warranty: 24,
      name: 'Samsung Galaxy S25 Ultra 512GB',
      summary: 'מצלמת 200MP, עט S Pen מובנה ומסגרת טיטניום.',
      highlights: ['Snapdragon 8 Elite for Galaxy', 'מצלמה ראשית 200MP', 'עט S Pen מובנה'],
      specs: [['מעבד', 'Snapdragon 8 Elite for Galaxy'], ['מסך', 'Dynamic AMOLED 2X 6.9 אינץ\' 120Hz'], ['זיכרון', '12GB'], ['נפח', '512GB'], ['מסגרת', 'טיטניום']] },
    { sku: 'SE-PH-2003', brand: 'Samsung', model: 'Galaxy Z Fold7', category: 'phones', kind: 'foldable', price: 8490, stock: 4, warranty: 24,
      name: 'Samsung Galaxy Z Fold7 512GB',
      summary: 'טאבלט של 8 אינץ\' שנסגר לטלפון. הדק והקל בסדרה.',
      highlights: ['מסך פנימי 8 אינץ\'', 'מצלמה ראשית 200MP', 'Snapdragon 8 Elite for Galaxy'],
      specs: [['מסך פנימי', '8 אינץ\' Dynamic AMOLED 2X'], ['מסך חיצוני', '6.5 אינץ\''], ['מעבד', 'Snapdragon 8 Elite for Galaxy'], ['זיכרון', '12GB'], ['נפח', '512GB']] },

    // אודיו
    { sku: 'SE-AU-3001', brand: 'Sony', model: 'WH-1000XM6', category: 'audio', kind: 'headphones', price: 1790, stock: 18, warranty: 24, featured: true,
      name: 'Sony WH-1000XM6 אוזניות עם סינון רעשים',
      summary: 'סינון הרעשים המוביל של Sony, במבנה מתקפל לנסיעות.',
      highlights: ['מעבד סינון רעשים QN3', 'עד 30 שעות עם סינון פעיל (לפי היצרן)', 'חיבור לשני מכשירים במקביל'],
      specs: [['סוג', 'על-אוזן, אלחוטיות, מתקפלות'], ['סינון רעשים', 'אקטיבי, מעבד HD QN3'], ['סוללה', 'עד 30 שעות עם סינון פעיל (לפי היצרן)'], ['חיבור', 'Bluetooth, multipoint'], ['טעינה', 'USB-C']] },
    { sku: 'SE-AU-3002', brand: 'Apple', model: 'AirPods Pro 3', category: 'audio', kind: 'earbuds', price: 1149, stock: 25, warranty: 24, inEar: true,
      name: 'AirPods Pro 3',
      summary: 'סינון רעשים אקטיבי, חיישן דופק לאימונים ונרתיק USB-C.',
      highlights: ['סינון רעשים אקטיבי', 'חיישן דופק באימונים', 'נרתיק טעינה USB-C'],
      specs: [['סוג', 'תוך-אוזן, אלחוטיות'], ['סינון רעשים', 'אקטיבי ומצב שקיפות'], ['בריאות', 'מדידת דופק באימונים'], ['טעינה', 'USB-C']] },
    { sku: 'SE-AU-3003', brand: 'Bose', model: 'QuietComfort Ultra Headphones', category: 'audio', kind: 'headphones', price: 1690, stock: 7, warranty: 24,
      name: 'Bose QuietComfort Ultra Headphones',
      summary: 'נוחות לשעות ארוכות וסאונד מרחבי Immersive Audio.',
      highlights: ['סינון רעשים CustomTune', 'Immersive Audio מרחבי', 'כריות רכות לשימוש ממושך'],
      specs: [['סוג', 'על-אוזן, אלחוטיות'], ['סינון רעשים', 'אקטיבי, CustomTune'], ['סאונד', 'Immersive Audio'], ['טעינה', 'USB-C']] },
    { sku: 'SE-AU-3004', brand: 'Sonos', model: 'Arc Ultra', category: 'audio', kind: 'soundbar', price: 4490, stock: 5, warranty: 24,
      name: 'Sonos Arc Ultra מקרן קול',
      summary: 'Dolby Atmos בתצורת 9.1.4 מבר אחד, עם בס עמוק מטכנולוגיית Sound Motion.',
      highlights: ['Dolby Atmos 9.1.4', 'וופר Sound Motion', 'כיול חדר Trueplay'],
      specs: [['ערוצים', '9.1.4'], ['פורמטים', 'Dolby Atmos'], ['חיבור', 'Wi-Fi, Bluetooth, HDMI eARC'], ['כיול', 'Trueplay']] },

    // גיימינג
    { sku: 'SE-GM-4001', brand: 'Sony', model: 'PlayStation 5 Pro', category: 'gaming', kind: 'console', price: 3390, stock: 8, warranty: 12, featured: true,
      name: 'PlayStation 5 Pro',
      summary: 'גרפיקה חדה יותר ותדירות פריימים יציבה יותר, עם 2TB לספריית משחקים גדולה.',
      highlights: ['אחסון SSD 2TB', 'שדרוג תמונה PSSR', 'Wi-Fi 7'],
      specs: [['אחסון', '2TB SSD'], ['רשת', 'Wi-Fi 7'], ['כונן דיסקים', 'לא כלול, נמכר בנפרד'], ['באריזה', 'קונסולה ובקר DualSense']] },
    { sku: 'SE-GM-4002', brand: 'Nintendo', model: 'Switch 2', category: 'gaming', kind: 'handheld', price: 2190, stock: 12, warranty: 12,
      name: 'Nintendo Switch 2',
      summary: 'מסך גדול יותר, Joy-Con מגנטיים ופלט 4K בעגינה לטלוויזיה.',
      highlights: ['מסך 7.9 אינץ\' 1080p עד 120Hz', 'אחסון 256GB', 'פלט 4K בעגינה'],
      specs: [['מסך', '7.9 אינץ\' 1080p, עד 120Hz, HDR'], ['אחסון', '256GB'], ['בקרים', 'Joy-Con 2 מגנטיים'], ['טלוויזיה', 'עד 4K בעגינה']] },
    { sku: 'SE-GM-4003', brand: 'ASUS ROG', model: 'Ally X', category: 'gaming', kind: 'handheld', price: 3690, stock: 4, warranty: 12,
      name: 'ASUS ROG Ally X מחשב גיימינג נייד',
      summary: 'ספריית המשחקים של המחשב, בכף היד, עם סוללה של 80Wh.',
      highlights: ['AMD Ryzen Z1 Extreme', '24GB זיכרון, 1TB SSD', 'סוללה 80Wh'],
      specs: [['מעבד', 'AMD Ryzen Z1 Extreme'], ['זיכרון', '24GB LPDDR5X'], ['אחסון', '1TB SSD'], ['מסך', '7 אינץ\' FHD 120Hz'], ['סוללה', '80Wh']] },
    { sku: 'SE-GM-4004', brand: 'Logitech G', model: 'PRO X SUPERLIGHT 2', category: 'gaming', kind: 'mouse', price: 649, stock: 21, warranty: 12,
      name: 'Logitech G PRO X SUPERLIGHT 2 עכבר גיימינג',
      summary: 'עכבר תחרותי של 60 גרם עם חיישן HERO 2 וחיבור LIGHTSPEED.',
      highlights: ['משקל 60 גרם', 'חיישן HERO 2', 'אלחוטי LIGHTSPEED'],
      specs: [['משקל', '60 גרם'], ['חיישן', 'HERO 2'], ['חיבור', 'LIGHTSPEED אלחוטי'], ['טעינה', 'USB-C']] },

    // מסכים וטלוויזיות
    { sku: 'SE-DS-5001', brand: 'ASUS ROG', model: 'Swift OLED PG27UCDM', category: 'displays', kind: 'monitor', price: 4690, stock: 3, warranty: 24, featured: true,
      name: 'ASUS ROG Swift OLED PG27UCDM 27 אינץ\'',
      summary: '4K ב-240Hz על פאנל QD-OLED: חדות של מסך עבודה ומהירות של מסך תחרותי.',
      highlights: ['QD-OLED 4K', 'רענון 240Hz', 'זמן תגובה 0.03ms'],
      specs: [['גודל', '27 אינץ\''], ['פאנל', 'QD-OLED'], ['רזולוציה', '3840×2160'], ['רענון', '240Hz'], ['זמן תגובה', '0.03ms (GtG)']] },
    { sku: 'SE-DS-5002', brand: 'Samsung', model: 'Odyssey OLED G8 (G80SD)', category: 'displays', kind: 'monitor', price: 3990, stock: 6, warranty: 24,
      name: 'Samsung Odyssey OLED G8 32 אינץ\'',
      summary: 'מסך QD-OLED שטוח ב-4K ו-240Hz, לעבודה ולמשחק.',
      highlights: ['QD-OLED 4K', 'רענון 240Hz', 'מסך שטוח 32 אינץ\''],
      specs: [['גודל', '32 אינץ\''], ['פאנל', 'QD-OLED'], ['רזולוציה', '3840×2160'], ['רענון', '240Hz']] },
    { sku: 'SE-DS-5003', brand: 'LG', model: 'OLED evo C5 65"', category: 'displays', kind: 'tv', price: 9990, stock: 2, warranty: 24,
      name: 'LG OLED evo C5 65 אינץ\'',
      summary: 'שחור אמיתי וצבע מדויק בסלון, עם מעבד α9 Gen8.',
      highlights: ['OLED evo 4K', 'מעבד α9 AI Gen8', 'עד 144Hz לגיימינג'],
      specs: [['גודל', '65 אינץ\''], ['פאנל', 'OLED evo'], ['רזולוציה', '4K'], ['מעבד', 'α9 AI Processor Gen8'], ['מערכת', 'webOS']] },

    // צילום ורחפנים
    { sku: 'SE-CM-6001', brand: 'Sony', model: 'Alpha 7 IV', category: 'cameras', kind: 'camera', price: 9490, stock: 3, warranty: 24,
      name: 'Sony Alpha 7 IV גוף בלבד',
      summary: 'מצלמת פול-פריים היברידית לצילום ולווידאו, עם ייצוב בגוף.',
      highlights: ['חיישן פול-פריים 33MP', 'ייצוב בגוף 5 צירים', 'וידאו 4K'],
      specs: [['חיישן', 'פול-פריים Exmor R 33MP'], ['מעבד', 'BIONZ XR'], ['ייצוב', 'בגוף, 5 צירים'], ['וידאו', '4K'], ['באריזה', 'גוף בלבד, ללא עדשה']] },
    { sku: 'SE-CM-6002', brand: 'DJI', model: 'Mini 4 Pro', category: 'cameras', kind: 'drone', price: 3890, stock: 5, warranty: 24, featured: true,
      name: 'DJI Mini 4 Pro רחפן',
      summary: 'פחות מ-249 גרם, עם חיישני מכשולים לכל הכיוונים ווידאו 4K HDR.',
      highlights: ['משקל מתחת ל-249 גרם', 'זיהוי מכשולים בכל הכיוונים', 'וידאו 4K HDR'],
      specs: [['משקל', 'מתחת ל-249 גרם'], ['וידאו', '4K/60fps HDR'], ['בטיחות', 'זיהוי מכשולים בכל הכיוונים'], ['שלט', 'DJI RC 2']] },
    { sku: 'SE-CM-6003', brand: 'DJI', model: 'Osmo Pocket 3', category: 'cameras', kind: 'gimbal', price: 2390, stock: 9, warranty: 24,
      name: 'DJI Osmo Pocket 3 מצלמת גימבל',
      summary: 'חיישן 1 אינץ\' על גימבל 3 צירים, בגודל של כף יד.',
      highlights: ['חיישן CMOS 1 אינץ\'', 'גימבל 3 צירים', 'מסך מגע מסתובב 2 אינץ\''],
      specs: [['חיישן', 'CMOS 1 אינץ\''], ['ייצוב', 'גימבל מכני 3 צירים'], ['וידאו', '4K'], ['מסך', '2 אינץ\', מסתובב']] },

    // שעונים חכמים
    { sku: 'SE-WR-7001', brand: 'Apple', model: 'Apple Watch Series 11', category: 'wearables', kind: 'watch', price: 1990, stock: 10, warranty: 12,
      name: 'Apple Watch Series 11 46 מ"מ GPS',
      summary: 'ניטור בריאות ושינה, אימונים והתראות, במסך שתמיד דולק.',
      highlights: ['מסך Always-On Retina', 'ניטור שינה ובריאות', 'עד 24 שעות סוללה (לפי היצרן)'],
      specs: [['גודל', '46 מ"מ'], ['קישוריות', 'GPS'], ['מסך', 'Always-On Retina'], ['סוללה', 'עד 24 שעות (לפי היצרן)']] },
    { sku: 'SE-WR-7002', brand: 'Garmin', model: 'fēnix 8 AMOLED 47mm', category: 'wearables', kind: 'watch-round', price: 4290, stock: 3, warranty: 12,
      name: 'Garmin fēnix 8 AMOLED 47 מ"מ',
      summary: 'שעון הרפתקאות עם מסך AMOLED, פנס LED ורמקול מובנה.',
      highlights: ['מסך AMOLED', 'פנס LED מובנה', 'רמקול ומיקרופון לשיחות'],
      specs: [['גודל', '47 מ"מ'], ['מסך', 'AMOLED'], ['תוספות', 'פנס LED, רמקול ומיקרופון'], ['ניווט', 'מפות מובנות']] },
    { sku: 'SE-WR-7003', brand: 'Samsung', model: 'Galaxy Watch8 44mm', category: 'wearables', kind: 'watch-round', price: 1390, stock: 8, warranty: 12,
      name: 'Samsung Galaxy Watch8 44 מ"מ',
      summary: 'שעון Wear OS דק, עם ניטור שינה ובריאות לאורך היום.',
      highlights: ['מסך Super AMOLED', 'Wear OS', 'ניטור שינה ובריאות'],
      specs: [['גודל', '44 מ"מ'], ['מסך', 'Super AMOLED'], ['מערכת', 'Wear OS']] },

    // אביזרים ומקלדות
    { sku: 'SE-AC-8001', brand: 'Logitech', model: 'MX Master 3S', category: 'accessories', kind: 'mouse', price: 429, stock: 30, warranty: 12,
      name: 'Logitech MX Master 3S עכבר אלחוטי',
      summary: 'העכבר של אנשי המקצוע: לחיצות שקטות וגלגל MagSpeed מהיר.',
      highlights: ['חיישן 8K DPI', 'לחיצות שקטות', 'גלגל MagSpeed'],
      specs: [['חיישן', '8,000 DPI'], ['חיבור', 'Bluetooth ומקלט Logi Bolt'], ['טעינה', 'USB-C']] },
    { sku: 'SE-AC-8002', brand: 'Keychron', model: 'Q1 Max', category: 'accessories', kind: 'keyboard', price: 949, stock: 6, warranty: 12,
      name: 'Keychron Q1 Max מקלדת מכנית',
      summary: 'גוף אלומיניום, תושבת גאסקט ומתגים להחלפה חמה. אלחוטית.',
      highlights: ['גוף אלומיניום CNC', 'אלחוטית: 2.4GHz ו-Bluetooth', 'מתגים בהחלפה חמה'],
      specs: [['פריסה', '75%'], ['גוף', 'אלומיניום CNC'], ['חיבור', '2.4GHz, Bluetooth, כבל'], ['תוכנה', 'QMK/VIA']] },
  ];

  const customers = [
    { id: 'CUST-0001', name: 'נועה לוי', email: 'noa.levi@example.com', phone: '050-000-0101', type: 'B2C', city: 'תל אביב', since: '@today-410', marketing: true },
    { id: 'CUST-0002', name: 'יוסי מזרחי', email: 'yossi.m@example.com', phone: '052-000-0102', type: 'B2C', city: 'חיפה', since: '@today-260', marketing: false },
    { id: 'CUST-0003', name: 'דנה כהן', email: 'dana.cohen@example.org', phone: '054-000-0103', company: 'סטודיו כהן לעיצוב', type: 'B2B', city: 'רמת השרון', since: '@today-300', marketing: true },
    { id: 'CUST-0004', name: 'אבי פרץ', email: 'avi.peretz@example.net', phone: '050-000-0104', type: 'B2C', city: 'באר שבע', since: '@today-120', marketing: false },
    { id: 'CUST-0005', name: 'מיכל אברהם', email: 'michal.a@example.com', phone: '053-000-0105', company: 'משרד אברהם רואי חשבון', type: 'B2B', city: 'ירושלים', since: '@today-190', marketing: true },
    { id: 'CUST-0006', name: 'עומר ביטון', email: 'omer.biton@example.org', phone: '052-000-0106', type: 'B2C', city: 'אשדוד', since: '@today-75', marketing: false },
    { id: 'CUST-0007', name: 'שירה גולן', email: 'shira.golan@example.com', phone: '054-000-0107', type: 'B2C', city: 'רמת גן', since: '@today-40', marketing: true },
    { id: 'CUST-0008', name: 'רון שפירא', email: 'ron.s@example.net', phone: '050-000-0108', company: 'שפירא לוגיסטיקה', type: 'B2B', city: 'פתח תקווה', since: '@today-150', marketing: false },
    { id: 'CUST-0009', name: 'תמר אוחיון', email: 'tamar.o@example.com', phone: '058-000-0109', type: 'B2C', city: 'נתניה', since: '@today-30', marketing: false },
    { id: 'CUST-0010', name: 'איתי ברק', email: 'itai.barak@example.org', phone: '052-000-0110', type: 'B2C', city: 'הרצליה', since: '@today-12', marketing: true },
    { id: 'CUST-0011', name: 'ליאת דהן', email: 'liat.dahan@example.com', phone: '050-000-0111', company: 'גן ילדים קשת', type: 'B2B', city: 'ראשון לציון', since: '@today-95', marketing: false },
    { id: 'CUST-0012', name: 'אלון חדד', email: 'alon.h@example.net', phone: '054-000-0112', type: 'B2C', city: 'מודיעין', since: '@today-6', marketing: false },
  ];

  // status: received | paid | packing | shipped | delivered | cancelled | return_requested | refunded
  // shipping.method: courier | locker | express   payment.method: card | bit | wallet | bank  (installments רק בכרטיס)
  const orders = [
    { id: 'SE-10231', customerId: 'CUST-0001', createdAt: '@today-48', status: 'delivered', lines: [['SE-AU-3001', 1]], shipping: { method: 'courier', city: 'תל אביב' }, payment: { method: 'card', paidAt: '@today-48' } },
    { id: 'SE-10232', customerId: 'CUST-0005', createdAt: '@today-46', status: 'delivered', lines: [['SE-DS-5002', 3], ['SE-AC-8001', 3]], shipping: { method: 'courier', city: 'ירושלים' }, payment: { method: 'bank', paidAt: '@today-44' } },
    { id: 'SE-10233', customerId: 'CUST-0003', createdAt: '@today-39', status: 'delivered', lines: [['SE-LT-1001', 1]], shipping: { method: 'express', city: 'רמת השרון' }, payment: { method: 'card', installments: 6, paidAt: '@today-39' } },
    { id: 'SE-10234', customerId: 'CUST-0008', createdAt: '@today-37', status: 'delivered', lines: [['SE-LT-1002', 4]], shipping: { method: 'courier', city: 'פתח תקווה' }, payment: { method: 'bank', paidAt: '@today-35' } },
    { id: 'SE-10235', customerId: 'CUST-0002', createdAt: '@today-30', status: 'refunded', lines: [['SE-AU-3003', 1]], shipping: { method: 'locker', city: 'חיפה' }, payment: { method: 'bit', paidAt: '@today-30' }, note: 'ביטול בחרטה בתוך 14 יום. זוכה בניכוי דמי ביטול.' },
    { id: 'SE-10236', customerId: 'CUST-0011', createdAt: '@today-27', status: 'delivered', lines: [['SE-AC-8002', 2], ['SE-WR-7003', 1]], shipping: { method: 'courier', city: 'ראשון לציון' }, payment: { method: 'bank', paidAt: '@today-25' } },
    { id: 'SE-10237', customerId: 'CUST-0004', createdAt: '@today-19', status: 'delivered', lines: [['SE-GM-4001', 1]], shipping: { method: 'courier', city: 'באר שבע' }, payment: { method: 'wallet', paidAt: '@today-19' } },
    { id: 'SE-10238', customerId: 'CUST-0006', createdAt: '@today-14', status: 'return_requested', lines: [['SE-WR-7001', 1]], shipping: { method: 'locker', city: 'אשדוד' }, payment: { method: 'bit', paidAt: '@today-14' } },
    { id: 'SE-10239', customerId: 'CUST-0007', createdAt: '@today-9', status: 'delivered', lines: [['SE-PH-2001', 1], ['SE-AU-3002', 1]], shipping: { method: 'express', city: 'רמת גן' }, payment: { method: 'card', paidAt: '@today-9' } },
    { id: 'SE-10240', customerId: 'CUST-0003', createdAt: '@today-6', status: 'shipped', lines: [['SE-CM-6003', 1]], shipping: { method: 'courier', city: 'רמת השרון' }, payment: { method: 'card', paidAt: '@today-6' } },
    { id: 'SE-10241', customerId: 'CUST-0009', createdAt: '@today-4', status: 'shipped', lines: [['SE-GM-4002', 1], ['SE-GM-4004', 1]], shipping: { method: 'courier', city: 'נתניה' }, payment: { method: 'card', installments: 3, paidAt: '@today-4' } },
    { id: 'SE-10242', customerId: 'CUST-0001', createdAt: '@today-2', status: 'packing', lines: [['SE-CM-6002', 1]], shipping: { method: 'courier', city: 'תל אביב' }, payment: { method: 'card', paidAt: '@today-2' } },
    { id: 'SE-10243', customerId: 'CUST-0010', createdAt: '@today-1', status: 'paid', lines: [['SE-LT-1003', 1]], shipping: { method: 'express', city: 'הרצליה' }, payment: { method: 'bit', paidAt: '@today-1' } },
    { id: 'SE-10244', customerId: 'CUST-0008', createdAt: '@today-1', status: 'received', lines: [['SE-DS-5001', 2]], shipping: { method: 'courier', city: 'פתח תקווה' }, payment: { method: 'bank' }, note: 'לקוח עסקי. תשלום בהעברה בנקאית לפי חשבונית עסקה.' },
    { id: 'SE-10245', customerId: 'CUST-0012', createdAt: '@today', status: 'received', lines: [['SE-PH-2002', 1]], shipping: { method: 'locker', city: 'מודיעין' }, payment: { method: 'card' } },
    { id: 'SE-10246', customerId: 'CUST-0004', createdAt: '@today', status: 'cancelled', lines: [['SE-LT-1005', 1]], shipping: { method: 'courier', city: 'באר שבע' }, payment: { method: 'card' }, note: 'בוטל לבקשת הלקוח לפני תשלום. הדגם בהזמנה מוקדמת.' },
  ];

  // type: return | warranty | delivery | question     status: open | waiting | resolved
  const tickets = [
    { id: 'T-3101', customerId: 'CUST-0006', orderId: 'SE-10238', type: 'return', status: 'open', createdAt: '@today-2',
      subject: 'החזרת שעון בתוך 14 יום',
      messages: [
        { from: 'customer', at: '@today-2', text: 'השעון לא מתאים לי. הוא באריזה המקורית, אפשר להחזיר?' },
        { from: 'staff', at: '@today-1', text: 'כן. זה בתוך 14 יום מהקבלה. פתחנו בקשת החזרה ונשלח הנחיות אריזה. בהחזרה בחרטה חלים דמי ביטול של 5% או 100 ₪, הנמוך מביניהם.' },
      ] },
    { id: 'T-3102', customerId: 'CUST-0009', orderId: 'SE-10241', type: 'delivery', status: 'waiting', createdAt: '@today-1',
      subject: 'מתי השליח מגיע?',
      messages: [
        { from: 'customer', at: '@today-1', text: 'ההזמנה יצאה. אפשר לדעת מתי היא מגיעה לנתניה?' },
        { from: 'staff', at: '@today-1', text: 'לנתניה זמן האספקה הוא 1–3 ימי עסקים. השליח יתאם איתך מראש. נעדכן כאן כשיהיה חלון שעות.' },
      ] },
    { id: 'T-3103', customerId: 'CUST-0003', orderId: 'SE-10233', type: 'warranty', status: 'resolved', createdAt: '@today-12',
      subject: 'שאלה על אחריות למחשב',
      messages: [
        { from: 'customer', at: '@today-12', text: 'כמה שנות אחריות יש על ה-MacBook Pro?' },
        { from: 'staff', at: '@today-12', text: 'מחשבים ניידים בדרגת פרימיום אצלנו מגיעים עם 36 חודשי אחריות מיום הרכישה, לפי החשבונית.' },
      ] },
    { id: 'T-3104', customerId: 'CUST-0012', orderId: null, type: 'question', status: 'open', createdAt: '@today',
      subject: 'S25 Ultra או iPhone 17 Pro לצילום?',
      messages: [
        { from: 'customer', at: '@today', text: 'מתלבט בין השניים בעיקר בשביל צילום לילה וזום. מה ההבדל?' },
      ] },
  ];

  // status: open | in_progress | done    priority: high | normal | low
  const tasks = [
    { id: 'TSK-501', title: 'לתאם תשלום בהעברה בנקאית עם שפירא לוגיסטיקה', status: 'open', due: '@today', priority: 'high', related: { type: 'order', id: 'SE-10244' }, role: 'sales' },
    { id: 'TSK-502', title: 'לעקוב אחרי התשלום בהזמנה של אלון חדד: עוד לא שולמה', status: 'open', due: '@today', priority: 'high', related: { type: 'order', id: 'SE-10245' }, role: 'sales' },
    { id: 'TSK-503', title: 'לאשר החזרת שעון ולהפיק תווית משלוח חוזר', status: 'in_progress', due: '@today+1', priority: 'normal', related: { type: 'ticket', id: 'T-3101' }, role: 'ops' },
    { id: 'TSK-504', title: 'לארוז ולמסור לשליח את הרחפן של נועה לוי', status: 'open', due: '@today', priority: 'normal', related: { type: 'order', id: 'SE-10242' }, role: 'ops' },
    { id: 'TSK-505', title: 'להזמין מלאי Razer Blade 16 (הזמנות מוקדמות)', status: 'open', due: '@today+2', priority: 'high', related: { type: 'product', id: 'SE-LT-1005' }, role: 'manager' },
    { id: 'TSK-506', title: 'לחזור לאלון חדד עם השוואת מצלמות', status: 'open', due: '@today+1', priority: 'normal', related: { type: 'ticket', id: 'T-3104' }, role: 'sales' },
    { id: 'TSK-507', title: 'לסגור זיכוי על הזמנה SE-10235', status: 'done', due: '@today-20', priority: 'normal', related: { type: 'order', id: 'SE-10235' }, role: 'manager' },
  ];

  // flow: order-intake | lead-intake | invoice | sales-agent | support-agent | error-handler
  const automations = [
    { at: '@today', flow: 'order-intake', status: 'ok', text: 'הזמנה SE-10245 נקלטה, ונפתחה משימה למעקב אחרי התשלום', ref: 'SE-10245' },
    { at: '@today', flow: 'support-agent', status: 'ok', text: 'פנייה T-3104 סווגה כשאלת מוצר והועברה לנציג מכירות', ref: 'T-3104' },
    { at: '@today-1', flow: 'invoice', status: 'ok', text: 'הופקה חשבונית מס-קבלה להזמנה SE-10243', ref: 'SE-10243' },
    { at: '@today-1', flow: 'order-intake', status: 'ok', text: 'הזמנה SE-10244 נקלטה. לקוח עסקי, תשלום בהעברה', ref: 'SE-10244' },
    { at: '@today-2', flow: 'lead-intake', status: 'warning', text: 'פנייה כפולה מאותו מייל זוהתה ואוחדה לליד קיים', ref: 'gilad.n@example.com' },
    { at: '@today-3', flow: 'sales-agent', status: 'ok', text: 'טיוטת מענה ללקוח עסקי נוצרה ונשמרה לאישור נציג', ref: 'yael.r@example.net' },
    { at: '@today-5', flow: 'error-handler', status: 'error', text: 'שליחת עדכון משלוח נכשלה פעם אחת, ונשלחה שוב בהצלחה', ref: 'SE-10240' },
  ];

  root.SE_DATA = {
    version: 8,
    // תמונות מוצר שקיימות ב-assets/products/ (מפתח = מק"ט או קטגוריה). רק מה שרשום כאן נטען, כדי שלא יהיו בקשות לקבצים חסרים
    images: ['SE-AC-8001', 'SE-AC-8002', 'SE-AU-3001', 'SE-AU-3002', 'SE-AU-3003', 'SE-AU-3004', 'SE-CM-6001', 'SE-CM-6002', 'SE-CM-6003', 'SE-DS-5001', 'SE-DS-5002', 'SE-DS-5003', 'SE-GM-4001', 'SE-GM-4002', 'SE-GM-4003', 'SE-GM-4004', 'SE-LT-1001', 'SE-LT-1002', 'SE-LT-1003', 'SE-LT-1004', 'SE-LT-1005', 'SE-PH-2001', 'SE-PH-2002', 'SE-PH-2003', 'SE-WR-7001', 'SE-WR-7002', 'SE-WR-7003'],
    // מקור כל תמונה ב-images. ai = נוצרה ב-ChatGPT דרך Codex במנוי של שון (05.12.2026): לא צילום של המוצר עצמו,
    // ולכן בחנות היא מסומנת "תמונה להמחשה". similar = צילום של דגם דומה, מסומן באותו אופן
    imageSource: {'SE-AC-8001': 'ai', 'SE-AC-8002': 'ai', 'SE-AU-3001': 'ai', 'SE-AU-3002': 'ai', 'SE-AU-3003': 'ai', 'SE-AU-3004': 'ai', 'SE-CM-6001': 'ai', 'SE-CM-6002': 'ai', 'SE-CM-6003': 'ai', 'SE-DS-5001': 'ai', 'SE-DS-5002': 'ai', 'SE-DS-5003': 'ai', 'SE-GM-4001': 'ai', 'SE-GM-4002': 'ai', 'SE-GM-4003': 'ai', 'SE-GM-4004': 'ai', 'SE-LT-1001': 'ai', 'SE-LT-1002': 'ai', 'SE-LT-1003': 'ai', 'SE-LT-1004': 'ai', 'SE-LT-1005': 'ai', 'SE-PH-2001': 'ai', 'SE-PH-2002': 'ai', 'SE-PH-2003': 'ai', 'SE-WR-7001': 'ai', 'SE-WR-7002': 'ai', 'SE-WR-7003': 'ai'},
    // תיק תמונות (מסך "תיק תמונות" במערכת הצוות): מה צריך לכל סוג מוצר ומאיפה אפשר להביא.
    // אין כאן קישורים: מחפשים את הדגם באתר עצמו, ומורידים רק אחרי אישור של שון לרשימה (שם קובץ, מקור, גודל)
    media: {
      file: 'WebP · 1200×900',
      format: 'יחס 4:3, רקע כהה אחיד או שקוף. שם הקובץ הוא המק"ט',
      folder: 'app/assets/products/',
      rights: 'צילומי מוצר שייכים ליצרן או לחנות שצילמה אותם. בפרויקט הכיתה משתמשים בהם להדגמה בלבד, ורושמים מאיפה הגיעה כל תמונה. לפני פרסום ציבורי בודקים את תנאי השימוש של המקור.',
      ai: 'התמונות הנוכחיות נוצרו ב-ChatGPT דרך Codex, במנוי של שון (05.12.2026), בסגנון אחד: רקע שחור, קו אור צהוב, בלי לוגו ובלי טקסט. הן לא צילום של המוצר האמיתי, ולכן בחנות מופיעה עליהן התווית "תמונה להמחשה".',
      sources: [
        { id: 'maker', name: 'אתר היצרן', hint: 'דף המוצר או אזור העיתונות (Press / Media) באתר היצרן.' },
        { id: 'ksp', name: 'KSP', hint: 'מחפשים את הדגם באתר, ושומרים את התמונה הראשית של המוצר.' },
        { id: 'alm', name: 'א.ל.מ', hint: 'מחפשים את הדגם באתר, ושומרים את התמונה הראשית של המוצר.' },
        { id: 'store', name: 'חנות אלקטרוניקה אחרת', hint: 'כותבים בהערה איזו חנות.' },
        { id: 'google', name: 'חיפוש תמונות בגוגל', hint: 'רק כדי למצוא את המקור. מורידים מהאתר המקורי, לא מתוצאות החיפוש.' },
        { id: 'ai', name: 'נוצר ב-AI (ChatGPT דרך Codex)', hint: 'תמונה להמחשה, לא צילום של המוצר עצמו. בחנות היא מסומנת כך.' },
        { id: 'similar', name: 'דגם דומה', hint: 'לא אותו מוצר בדיוק. בחנות צריך לציין "תמונה להמחשה".' },
        { id: 'art', name: 'נשארים עם האיור', hint: 'בלי צילום. האיור כבר מוצג בחנות.' },
      ],
      shots: {
        laptop: ['פתוח, מבט חזית: מסך ומקלדת', 'זווית 3/4', 'סגור, מבט מהצד (עובי)'],
        phone: ['חזית, מסך דלוק', 'גב: אי המצלמות', 'צד: כפתורים ועובי'],
        foldable: ['פתוח לגמרי, חזית', 'מקופל: המסך החיצוני', 'צד: הציר'],
        headphones: ['זווית 3/4, הקשת למעלה', 'מקופלות או בנרתיק', 'פרט: כרית אוזן ובקרים'],
        earbuds: ['נרתיק פתוח עם האוזניות', 'אוזנייה אחת מקרוב', 'נרתיק סגור'],
        soundbar: ['חזית ישרה', 'זווית 3/4', 'גב: חיבורים'],
        console: ['קונסולה ובקר, זווית 3/4', 'הבקר לבד', 'הקונסולה עומדת, חזית'],
        handheld: ['חזית, מסך דלוק', 'זווית 3/4', 'גב וידיות'],
        mouse: ['מבט מלמעלה', 'זווית 3/4', 'צד: כפתורים'],
        monitor: ['חזית, מסך דלוק', 'זווית 3/4', 'גב ומעמד'],
        tv: ['חזית, מסך דלוק', 'זווית 3/4 (עובי)', 'מעמד ורגליים'],
        camera: ['חזית עם עדשה', 'גב: מסך וכפתורים', 'מבט מלמעלה'],
        drone: ['פתוח, זווית 3/4', 'מקופל', 'השלט'],
        gimbal: ['חזית, ראש המצלמה פתוח', 'מבט מהצד', 'בכף היד, להמחשת גודל'],
        watch: ['חזית, מסך דלוק', 'צד: כתר וכפתור', 'מונח עם הרצועה'],
        'watch-round': ['חזית, מסך דלוק', 'צד: כתר וכפתורים', 'מונח עם הרצועה'],
        keyboard: ['מבט מלמעלה', 'זווית 3/4', 'צד: גובה המקשים'],
      },
    },
    vatRate: 0.18,
    freeShippingFrom: 499,
    shippingMethods: [
      { id: 'courier', name: 'שליח עד הבית', price: 39, eta: '1–6 ימי עסקים, לפי אזור', freeAbove: true },
      { id: 'locker', name: 'נקודת איסוף או לוקר', price: 25, eta: '1–6 ימי עסקים, לפי אזור', freeAbove: false },
      { id: 'express', name: 'אקספרס, יום העסקים הבא', price: 69, eta: 'בהזמנה עד 14:00, באזור המרכז', freeAbove: false },
    ],
    paymentMethods: [
      { id: 'card', name: 'כרטיס אשראי', note: 'משלמים בעמוד המאובטח של ספק הסליקה. אפשר לחלק לתשלומים.' },
      { id: 'bit', name: 'Bit', note: 'משלמים באפליקציה, דרך עמוד הסליקה.' },
      { id: 'wallet', name: 'Apple Pay / Google Pay', note: 'משלמים בארנק הדיגיטלי שבטלפון או במחשב.' },
      { id: 'bank', name: 'העברה בנקאית', note: 'פרטי החשבון נשלחים במייל. ההזמנה יוצאת אחרי שההעברה נקלטת.' },
    ],
    // תשלומים בכרטיס, תמיד ללא ריבית: עד 12, ובקנייה מעל 2,000 ₪ עד 36 (החלטת שון, 04.12.2026)
    installments: { max: 12, maxAbove: 36, above: 2000 },
    roles: [
      { id: 'manager', name: 'מנהל/ת חנות' },
      { id: 'sales', name: 'מכירות ושירות' },
      { id: 'ops', name: 'מחסן ומשלוחים' },
    ],
    // חשבונות הצגה לפרויקט. נשמרת רק טביעת סיסמה (PBKDF2), לא הסיסמה. הסיסמאות כתובות ב-docs/front-guide.md
    logins: {
      staff: [
        { username: 'manager', role: 'manager', cred: { alg: 'pbkdf2-sha256', iter: 100000, salt: 'ac99d5f71c4f45a23e831652843d7e22', hash: '838cfbe62153cc56c1bc66b0563e89303d347e4993b804d9875020601342092a' } },
        { username: 'sales', role: 'sales', cred: { alg: 'pbkdf2-sha256', iter: 100000, salt: '8abd2d0c9ee93fa39f33a2203e324c93', hash: 'd35aa7a383db84bfee99a0abb9c2b564db2d2629d40f45c7ad28f80e51ec0aa9' } },
        { username: 'warehouse', role: 'ops', cred: { alg: 'pbkdf2-sha256', iter: 100000, salt: 'e6a12961e8d1df097a6e2efe6125a6b3', hash: '8fde932379775606b0fe5205bc434dfab65eb8ebd7e1c8240d6bf053510187a4' } },
      ],
      customers: {
        'CUST-0001': { alg: 'pbkdf2-sha256', iter: 100000, salt: '9a75a50936310116b13e14ff7b568695', hash: 'ebf9e67e8e29097acf557a37e4d8e7116b0a9ab4dd8e2c9d3d770364e4b2ce93' },
        'CUST-0002': { alg: 'pbkdf2-sha256', iter: 100000, salt: 'a4e754335b97016742eb0c045bdcd9ac', hash: '050dbf0e578b4b264edfb7e49f77306295bc9209a44f487b54bd7ff47bd7ae74' },
        'CUST-0003': { alg: 'pbkdf2-sha256', iter: 100000, salt: '76271b60cf58f52a3928959ddb831f08', hash: '3273bb02ea59652f7c443089a73ea4d56dc31dae1cfd81adf23de18e00f3f7ea' },
        'CUST-0004': { alg: 'pbkdf2-sha256', iter: 100000, salt: '6dc0fb972108b1dcd1a3446af832868e', hash: 'bdca537e9a3e5b34a0d542e8c78bf9a1d347bfd6f968caf83a99b009416d7941' },
        'CUST-0005': { alg: 'pbkdf2-sha256', iter: 100000, salt: '726bbf53f85895e8a0ec63974df22c88', hash: 'ce4dfcfa4678dfc7561db1751b10f60ebf2007848c72c11e2f22fea241a03ef9' },
        'CUST-0006': { alg: 'pbkdf2-sha256', iter: 100000, salt: '156819ffa41247c82b509ca688915211', hash: '6861c86dc3d7fb50131a6009248dc86fb873a9da5ab3f965d130b7f1a81b13b7' },
        'CUST-0007': { alg: 'pbkdf2-sha256', iter: 100000, salt: '8ffb234603faa272601530cf7d0ee8cb', hash: '013c3543ca38c87730abc3f0dab2b5da1c2a6489ca66fc20421f233ea756c708' },
        'CUST-0008': { alg: 'pbkdf2-sha256', iter: 100000, salt: 'b5dba55ed3f6e92c2c553b808209bea0', hash: 'd907ba85bc73ed3554140b2e35f159a7d887358c84fa9d583128d06b635d42b8' },
        'CUST-0009': { alg: 'pbkdf2-sha256', iter: 100000, salt: 'e50810282a60cb0e2c2a2a92d5f8fa10', hash: 'ee592676e7980667e51e302136e75460b781d1268bbe74a537e911a92535c784' },
        'CUST-0010': { alg: 'pbkdf2-sha256', iter: 100000, salt: 'df8c1282ce4e420d1e6d45f94d706193', hash: '31370e4b89571f07dfce3bea3dde1c88235b17516017bb0766e0605a71fbf761' },
        'CUST-0011': { alg: 'pbkdf2-sha256', iter: 100000, salt: '383d98f85e8f37f9c850737c0019503b', hash: 'ef82b59a3913d80d163fb1a80ab8369238a73b50ae419b51ec01562f7607096e' },
        'CUST-0012': { alg: 'pbkdf2-sha256', iter: 100000, salt: '7192889191b666f68949ddbbf6d1406a', hash: '64fa6f3e3a9b680bf14c4443e27a4f086aaa75b0688cc85a173f884a2bc65a07' },
      },
    },
    categories,
    products,
    customers,
    orders,
    tickets,
    tasks,
    automations,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
