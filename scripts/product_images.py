"""תמונות המוצר של החנות: יצירה ב-ChatGPT דרך Codex CLI (במנוי של שון), והתקנה בחנות.

  python -X utf8 scripts/product_images.py generate [SKU ...]   # יוצר PNG לכל מק"ט שעוד אין לו קובץ בתיקיית העבודה
  python -X utf8 scripts/product_images.py install  [SKU ...]   # PNG -> WebP 1200x900 ב-app/assets/products, ורישום ב-store-data.js

תיקיית העבודה: %TEMP%/shon-product-images (out/<sku>.png, log.jsonl). כדי ליצור מחדש תמונה אחת מוחקים את ה-PNG שלה.
Codex רק יוצר את התמונה ולא מריץ פקודות. הסקריפט לוקח אותה מ-~/.codex/generated_images/<session>/.
התקנה מסמנת את המק"טים שהותקנו כ-'ai' (בחנות: "תמונה להמחשה"), ולא משנה מקור של תמונות אחרות.
ההנחיות והסגנון מתועדים גם ב-docs/image-prompts.md. נוצר ב-05.12.2026.
"""
import json, os, pathlib, re, shutil, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parents[1]
WORK = pathlib.Path(os.environ.get('TEMP', '.')) / 'shon-product-images'
OUT = WORK / 'out'
GEN = pathlib.Path.home() / '.codex' / 'generated_images'
CODEX = shutil.which('codex') or str(pathlib.Path.home() / 'AppData/Local/Programs/OpenAI/Codex/bin/codex.exe')
MODEL = 'gpt-5.6-sol'  # ברירת המחדל בהגדרות של Codex לא עבדה ב-05.12.2026

STYLE = ("Studio product photo on a pure black background, one thin warm yellow rim light (#FFD23F) from the left edge, "
         "soft silver highlights, subtle reflection on a glossy black floor. Landscape 4:3, product centred with generous empty margin around it. "
         "Photorealistic, premium, sharp. Generic design: NO logos, NO brand names, NO text, NO numbers, NO watermarks anywhere in the image.")

PRODUCTS = {
    'SE-LT-1001': 'a premium 14-inch aluminium laptop in space black, open at about 110 degrees, thin screen bezels, the screen shows an abstract dark wallpaper with a soft golden glow, 3/4 front view',
    'SE-LT-1002': 'an ultra-thin 13-inch laptop in silver aluminium with a flat even-thickness body, open, the screen shows an abstract deep blue-black wallpaper, 3/4 front view',
    'SE-LT-1003': 'a slim 16-inch gaming laptop in dark eclipse grey with a subtle diagonal light strip across the lid, open at an angle so lid and soft white backlit keyboard are both visible',
    'SE-LT-1004': 'a large 18-inch performance gaming laptop in black with angular vents and a thin light bar along the front edge glowing warm yellow, open, backlit keyboard, 3/4 front view',
    'SE-LT-1005': 'a sleek 16-inch matte black machined-aluminium gaming laptop, open, minimal design, keyboard with a soft backlight, 3/4 front view',
    'SE-PH-2001': 'a premium smartphone in silver titanium seen from the back at a 3/4 angle, with a large horizontal camera plateau holding three lenses; a second identical phone stands behind it showing the front screen with a dark abstract wallpaper',
    'SE-PH-2002': 'a large smartphone with flat sides and squared corners in titanium black, five separate vertical camera rings on the back, a slim black stylus lying beside it',
    'SE-PH-2003': 'a book-style foldable smartphone standing on its edge, half unfolded like an open book, the large inner screen shows a dark abstract wallpaper, very slim profile, graphite colour',
    'SE-AU-3001': 'premium over-ear wireless noise-cancelling headphones, matte black with brushed silver sliders, shown at a 3/4 angle',
    'SE-AU-3002': 'a white glossy wireless earbuds charging case with its lid open, two white in-ear earbuds with short stems resting in front of the case',
    'SE-AU-3003': 'premium over-ear noise-cancelling headphones in a warm sandstone off-white colour with oval earcups and a slim padded headband, 3/4 view',
    'SE-AU-3004': 'a long slim premium soundbar in matte black with a fine perforated grille wrapping around it and softly rounded ends, front 3/4 view',
    'SE-GM-4001': 'a tall futuristic game console standing vertically, curved white side panels around a glossy black core, with a two-tone white and black wireless gamepad in front of it',
    'SE-GM-4002': 'a handheld hybrid game console with a large central screen and two detachable controllers on its sides, black with subtle dark blue and dark red accents on the controller rails, screen lit with an abstract colourful game scene',
    'SE-GM-4003': 'a black handheld gaming PC with a 7-inch screen in the centre, two analog sticks, four face buttons, a d-pad and sculpted grips, screen lit with an abstract game scene',
    'SE-GM-4004': 'an ultra-light symmetrical wireless gaming mouse in white with a minimal smooth shell, top 3/4 view',
    'SE-DS-5001': 'a 27-inch OLED gaming monitor with ultra-thin bezels on a sharp angular dark metal stand, the screen shows a vivid abstract dark scene with yellow highlights',
    'SE-DS-5002': 'a 32-inch flat OLED monitor in silver with a slim metal stand, the screen shows deep blacks with abstract light streaks',
    'SE-DS-5003': 'a 65-inch ultra-thin OLED television on a low centre pedestal stand, the screen shows a dark abstract landscape with a golden horizon, front 3/4 view',
    'SE-CM-6001': 'a black full-frame mirrorless camera body with a standard zoom lens attached, 3/4 front view',
    'SE-CM-6002': 'a small grey foldable camera drone with its four arms unfolded and propellers attached, a small gimbal camera under the nose, hovering just above the floor',
    'SE-CM-6003': 'a pocket-size handheld gimbal camera: a small black handle with a 2-inch rotating screen and a tiny three-axis gimbal camera head on top, standing upright',
    'SE-WR-7001': 'a rectangular smartwatch with rounded corners in jet black aluminium with a black sport band, the screen shows a minimal watch face with yellow accents',
    'SE-WR-7002': 'a rugged round multisport GPS watch with a titanium bezel and five metal side buttons, black silicone band, the bright screen shows a data-rich round watch face',
    'SE-WR-7003': 'a round smartwatch in a cushion-shaped graphite case with a black sport band, the screen shows a minimal round watch face',
    'SE-AC-8001': 'an ergonomic wireless productivity mouse in graphite grey with a sculpted thumb rest and a side scroll wheel, 3/4 view',
    'SE-AC-8002': 'a 75 percent mechanical keyboard with a heavy dark grey aluminium case, grey and black keycaps with a single yellow escape key, and a rotary knob at the top right corner, 3/4 view from the front',
}

INSTRUCTIONS = ("Use your image generation tool to generate exactly ONE image with the prompt below. "
                "Do not run any shell commands, do not create or edit any files, and do not generate more than one image. "
                "When the image has been generated, reply with the single word DONE.\n\nImage prompt: ")


def log(rec):
    with (WORK / 'log.jsonl').open('a', encoding='utf-8') as f:
        f.write(json.dumps(rec, ensure_ascii=False) + '\n')
    print(json.dumps(rec, ensure_ascii=False), flush=True)
    return rec


def generate_one(sku):
    dst = OUT / f'{sku}.png'
    if dst.exists():
        return {'sku': sku, 'status': 'skip'}
    run_dir = WORK / 'run'
    run_dir.mkdir(exist_ok=True)
    t0 = time.time()
    try:
        p = subprocess.run([CODEX, 'exec', '-m', MODEL, '--skip-git-repo-check', '--sandbox', 'read-only', '-C', str(run_dir),
                            INSTRUCTIONS + f'{PRODUCTS[sku]}. {STYLE}'],
                           stdin=subprocess.DEVNULL, capture_output=True, timeout=900, encoding='utf-8', errors='replace')
        out = (p.stdout or '') + '\n' + (p.stderr or '')
    except subprocess.TimeoutExpired:
        return log({'sku': sku, 'status': 'timeout', 'sec': round(time.time() - t0)})
    sid = (re.search(r'session id:\s*([0-9a-f-]{20,})', out) or [None, None])[1]
    files = sorted((GEN / sid).glob('*.png'), key=lambda f: f.stat().st_mtime) if sid and (GEN / sid).exists() else []
    if not files:
        return log({'sku': sku, 'status': 'no-image', 'sid': sid, 'sec': round(time.time() - t0), 'tail': out[-600:]})
    shutil.copy2(files[-1], dst)
    return log({'sku': sku, 'status': 'ok', 'sid': sid, 'sec': round(time.time() - t0), 'bytes': dst.stat().st_size})


def generate(skus):
    unknown = [s for s in skus if s not in PRODUCTS]
    if unknown:
        raise SystemExit(f'no prompt for: {unknown}')
    with ThreadPoolExecutor(max_workers=3) as ex:
        results = list(ex.map(generate_one, skus or list(PRODUCTS)))
    ok = [r for r in results if r['status'] in ('ok', 'skip')]
    print(f'{len(ok)}/{len(results)} ready in {OUT}. Check every image (logos, text, numbers, product type) before install.')


def install(skus):
    from PIL import Image
    dest = ROOT / 'app' / 'assets' / 'products'
    dest.mkdir(parents=True, exist_ok=True)
    skus = skus or sorted(f.stem for f in OUT.glob('*.png'))
    for sku in skus:
        im = Image.open(OUT / f'{sku}.png').convert('RGB')
        w, h = im.size
        if abs(w / h - 4 / 3) > 0.01:  # חיתוך מרכזי ליחס 4:3
            if w / h > 4 / 3:
                nw = round(h * 4 / 3); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
            else:
                nh = round(w * 3 / 4); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
        im.resize((1200, 900), Image.LANCZOS).save(dest / f'{sku}.webp', 'WEBP', quality=80, method=6)
        print(f'{sku}.webp {(dest / f"{sku}.webp").stat().st_size // 1024} KB')

    data = ROOT / 'app' / 'shared' / 'js' / 'store-data.js'
    raw = data.read_bytes().decode('utf-8')
    nl = '\r\n' if '\r\n' in raw else '\n'
    s = raw.replace('\r\n', '\n')
    current = re.search(r"    imageSource: \{([^}]*)\},\n", s)
    sources = dict(re.findall(r"'([A-Z0-9-]+)': '([a-z]+)'", current.group(1))) if current else {}
    sources.update({sku: 'ai' for sku in skus})
    have = sorted(f.stem for f in dest.glob('*.webp'))
    sources = {k: sources.get(k, 'photo') for k in have}
    s, n1 = re.subn(r"    images: \[[^\]]*\],\n", "    images: [" + ", ".join(f"'{k}'" for k in have) + "],\n", s, count=1)
    s, n2 = re.subn(r"    imageSource: \{[^}]*\},\n", "    imageSource: {" + ", ".join(f"'{k}': '{v}'" for k, v in sources.items()) + "},\n", s, count=1)
    if n1 != 1 or n2 != 1:
        raise SystemExit('store-data.js: images / imageSource lines not found')
    data.write_bytes(s.replace('\n', nl).encode('utf-8'))
    print(f'store-data.js: {len(have)} images. Run: node --test tests/*.test.js')


if __name__ == '__main__':
    if len(sys.argv) < 2 or sys.argv[1] not in ('generate', 'install'):
        raise SystemExit(__doc__)
    OUT.mkdir(parents=True, exist_ok=True)
    (generate if sys.argv[1] == 'generate' else install)(sys.argv[2:])
