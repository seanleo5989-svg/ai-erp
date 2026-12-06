/* Shon Electronics · איורי קו לסוגי מוצרים (מחשב נייד, טלפון, אוזניות...).
   מוצגים באריח המוצר כשאין צילום. ציור מקורי בקוד, בלי תמונות מהרשת ובלי AI.
   שפה אחת לכולם: קו כסוף 1.75, משטח זכוכית שקוף מעט, ונקודת אור צהובה אחת (לד, ברק על מסך, טבעת).
   viewBox 120×90 (יחס 4:3 כמו האריח). SVG נבנה עם createElementNS, כך שאין צורך בסקריפט או בסגנון inline (CSP). */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const SILVER = '#C9CDD4';
  const VOLT = '#FFD23F';

  // כל פריט: [תג, מאפיינים, סגנון]. סגנונות: line, soft (קו חלש), glass (משטח), fill, accent, dot, keys
  const R = (x, y, w, h, rx) => ['rect', { x, y, width: w, height: h, rx }];
  const C = (cx, cy, r) => ['circle', { cx, cy, r }];
  const P = (d) => ['path', { d }];
  const E = (cx, cy, rx, ry) => ['ellipse', { cx, cy, rx, ry }];
  const with_ = (shape, style, extra) => [shape[0], { ...shape[1], ...(extra || {}) }, style];

  const ART = {
    laptop: [
      with_(R(28, 14, 64, 42, 3.5), 'line'), with_(R(32, 18, 56, 34, 1.5), 'glass'),
      with_(P('M16 58 H104 L99 65 H21 Z'), 'line'), with_(P('M52 58 V60 H68 V58'), 'soft'),
      with_(P('M38 48 L52 22'), 'accent', { opacity: 0.55 }),
    ],
    phone: [
      with_(R(44, 8, 32, 74, 7), 'line'), with_(R(47, 11, 26, 68, 5), 'glass'),
      with_(R(54, 15, 12, 3.5, 1.75), 'fill'), with_(P('M76.5 26 V34'), 'line'),
      with_(P('M52 70 L68 38'), 'accent', { opacity: 0.55 }),
    ],
    foldable: [
      with_(R(26, 12, 68, 66, 6), 'line'), with_(R(29, 15, 62, 60, 4), 'glass'),
      with_(P('M60 16 V74'), 'soft', { 'stroke-dasharray': '2 3' }), with_(C(84, 20, 1.6), 'fill'),
      with_(P('M36 66 L52 30'), 'accent', { opacity: 0.55 }),
    ],
    headphones: [
      with_(P('M32 54 V44 C32 22 88 22 88 44 V54'), 'line'), with_(P('M36 47 C38 30 82 30 84 47'), 'soft'),
      with_(R(24, 48, 16, 28, 7), 'line'), with_(R(80, 48, 16, 28, 7), 'line'),
      with_(P('M40 53 V71'), 'soft'), with_(P('M80 53 V71'), 'soft'), with_(C(32, 70, 1.4), 'dot'),
    ],
    earbuds: [
      with_(R(38, 42, 44, 34, 14), 'line'), with_(P('M38 55 H82'), 'soft'), with_(C(60, 65, 1.5), 'dot'),
      with_(C(47, 22, 6), 'line'), with_(P('M47 28 L45 36'), 'line'), with_(C(73, 22, 6), 'line'), with_(P('M73 28 L75 36'), 'line'),
    ],
    soundbar: [
      with_(R(10, 44, 100, 16, 8), 'line'),
      with_(P('M21 52 H99'), 'line', { 'stroke-dasharray': '0.1 3.4', 'stroke-width': 2.2, opacity: 0.7 }),
      with_(P('M55 47.5 H65'), 'accent'), with_(P('M18 68 H102'), 'soft', { opacity: 0.25 }),
    ],
    console: [
      with_(P('M33 38 C35 32 41 30 47 32 H73 C79 30 85 32 87 38 L93 60 C95 68 88 73 82 67 L75 59 H45 L38 67 C32 73 25 68 27 60 Z'), 'line'),
      with_(P('M41 42 V50 M37 46 H45'), 'line'), with_(C(52, 53, 3.6), 'line'), with_(C(68, 53, 3.6), 'line'),
      with_(C(79, 42, 1.6), 'fill'), with_(C(84, 46, 1.6), 'fill'), with_(C(79, 50, 1.6), 'fill'), with_(C(74, 46, 1.6), 'fill'),
      with_(P('M53 35.5 H67'), 'accent'),
    ],
    handheld: [
      with_(R(14, 28, 92, 38, 12), 'line'), with_(R(34, 32, 52, 30, 2), 'glass'),
      with_(C(24, 40, 4), 'line'), with_(P('M24 51 V58 M20.5 54.5 H27.5'), 'line'), with_(C(96, 55, 4), 'line'),
      with_(C(96, 37, 1.5), 'fill'), with_(C(100, 41, 1.5), 'fill'), with_(C(96, 45, 1.5), 'fill'), with_(C(92, 41, 1.5), 'fill'),
      with_(P('M40 57 L52 36'), 'accent', { opacity: 0.55 }),
    ],
    mouse: [
      with_(P('M60 12 C75 12 84 24 84 40 V54 C84 70 73 80 60 80 C47 80 36 70 36 54 V40 C36 24 45 12 60 12 Z'), 'line'),
      with_(P('M60 12 V35'), 'soft'), with_(P('M37 37 Q60 41 83 37'), 'soft'), with_(R(57.5, 19, 5, 10, 2.5), 'accent'),
    ],
    monitor: [
      with_(R(16, 10, 88, 52, 3), 'line'), with_(R(19, 13, 82, 46, 1.5), 'glass'),
      with_(P('M56 62 L54 74 H66 L64 62'), 'line'), with_(P('M42 76 H78'), 'line'),
      with_(P('M27 54 L43 18'), 'accent', { opacity: 0.55 }),
    ],
    tv: [
      with_(R(8, 14, 104, 58, 2), 'line'), with_(R(10.5, 16.5, 99, 53, 1), 'glass'),
      with_(P('M26 72 L22 79 M94 72 L98 79'), 'line'), with_(P('M19 64 L37 24'), 'accent', { opacity: 0.55 }),
    ],
    camera: [
      with_(P('M46 32 L51 22 H69 L74 32'), 'line'), with_(R(20, 32, 80, 42, 6), 'line'), with_(P('M32 33 V73'), 'soft'),
      with_(R(26, 26.5, 9, 5, 1.5), 'line'), with_(C(64, 53, 15), 'line'), with_(C(64, 53, 9.5), 'soft'), with_(C(64, 53, 5), 'glass'),
      with_(P('M57 47 A9 9 0 0 1 65 44.5'), 'accent'),
    ],
    drone: [
      with_(R(48, 38, 24, 14, 5), 'line'),
      with_(P('M48 41 L31 30 M72 41 L89 30 M48 49 L31 60 M72 49 L89 60'), 'line'),
      with_(C(30, 30, 2.2), 'fill'), with_(C(90, 30, 2.2), 'fill'), with_(C(30, 60, 2.2), 'fill'), with_(C(90, 60, 2.2), 'fill'),
      with_(E(30, 26.5, 13, 2.6), 'soft'), with_(E(90, 26.5, 13, 2.6), 'soft'), with_(E(30, 56.5, 13, 2.6), 'soft'), with_(E(90, 56.5, 13, 2.6), 'soft'),
      with_(P('M60 52 V54'), 'line'), with_(C(60, 57.5, 3.5), 'line'), with_(C(60, 45, 1.5), 'dot'),
    ],
    gimbal: [
      with_(R(49, 36, 22, 46, 8), 'line'), with_(R(53, 42, 14, 16, 2), 'glass'), with_(C(60, 68, 2.2), 'line'),
      with_(P('M60 31 V36'), 'line'), with_(C(60, 21, 10), 'line'), with_(C(60, 21, 4.5), 'glass'),
      with_(P('M57.5 19 A3 3 0 0 1 61 17.5'), 'accent'),
    ],
    watch: [
      with_(P('M49 24 L51 8 H69 L71 24 M49 66 L51 82 H69 L71 66'), 'soft'),
      with_(R(42, 22, 36, 46, 10), 'line'), with_(R(45.5, 25.5, 29, 39, 7.5), 'glass'), with_(R(78, 34, 3.5, 9, 1.5), 'line'),
      with_(P('M53 50 A8 8 0 1 1 67 50'), 'accent'),
    ],
    'watch-round': [
      with_(P('M50 28 L52 8 H68 L70 28 M50 62 L52 82 H68 L70 62'), 'soft'),
      with_(C(60, 45, 20), 'line'), with_(C(60, 45, 16.5), 'soft'), with_(C(60, 45, 14), 'glass'),
      with_(P('M80 38 H83 M80 52 H83'), 'line'), with_(P('M60 45 V36 M60 45 L66 49'), 'accent'),
    ],
    keyboard: [
      with_(R(10, 30, 100, 38, 6), 'line'),
      with_(P('M18 38 H102 M18 45.5 H102 M18 53 H102'), 'keys'),
      with_(P('M36 60.5 H84'), 'keys', { 'stroke-dasharray': 'none' }),
      with_(P('M18 38 H24'), 'accent', { 'stroke-width': 5, 'stroke-linecap': 'butt' }),
    ],
  };

  const STYLE = {
    line: { fill: 'none', stroke: SILVER, 'stroke-width': 1.75 },
    soft: { fill: 'none', stroke: SILVER, 'stroke-width': 1.25, opacity: 0.45 },
    glass: { fill: 'rgba(255,255,255,0.045)', stroke: 'none' },
    fill: { fill: SILVER, stroke: 'none' },
    accent: { fill: 'none', stroke: VOLT, 'stroke-width': 1.75 },
    dot: { fill: VOLT, stroke: 'none' },
    keys: { fill: 'none', stroke: SILVER, 'stroke-width': 5, 'stroke-dasharray': '6 2', 'stroke-linecap': 'butt', opacity: 0.55 },
  };

  function draw(kind) {
    const parts = ART[kind];
    if (!parts) return null;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 120 90');
    svg.setAttribute('class', 'media-art');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    parts.forEach(([tag, attrs, style]) => {
      const node = document.createElementNS(NS, tag);
      const all = { ...STYLE[style], ...attrs };
      Object.keys(all).forEach((k) => node.setAttribute(k, String(all[k])));
      svg.append(node);
    });
    return svg;
  }

  root.SEIcons = { draw, kinds: Object.keys(ART) };
})(typeof globalThis !== 'undefined' ? globalThis : this);
