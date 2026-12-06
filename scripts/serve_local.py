"""שרת מקומי לתצוגה: מגיש רק את app/ (דף הנחיתה, החנות, מערכת הצוות ודף התשלום המדומה).

שאר תיקיות הפרויקט (.env, config, data, workflows וכו') לא נגישות דרכו.
מאזין ל-127.0.0.1 בלבד.

הרצה:  python scripts/serve_local.py [port]      (ברירת מחדל 8795)
"""
from __future__ import annotations

import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
ALLOWED = ("app",)


class Handler(SimpleHTTPRequestHandler):
    def _allowed(self) -> bool:
        path = unquote(urlsplit(self.path).path)
        if path in ("", "/"):
            return True
        first = path.lstrip("/").split("/", 1)[0]
        if first not in ALLOWED:
            return False
        target = (ROOT / path.lstrip("/")).resolve()
        return any(target == (ROOT / a).resolve() or (ROOT / a).resolve() in target.parents for a in ALLOWED)

    def do_GET(self):  # noqa: N802
        path = urlsplit(self.path).path
        if path in ("", "/"):
            self.send_response(302)
            self.send_header("Location", "/app/")
            self.end_headers()
            return
        if not self._allowed():
            self.send_error(404)
            return
        super().do_GET()

    def do_HEAD(self):  # noqa: N802
        if not self._allowed():
            self.send_error(404)
            return
        super().do_HEAD()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()


def main() -> int:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8795
    handler = partial(Handler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"serving app/ on http://127.0.0.1:{port}/app/  (landing; store: /app/store/  staff CRM: /app/crm/)", flush=True)
        httpd.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
