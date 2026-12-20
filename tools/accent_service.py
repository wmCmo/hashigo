"""The accent helper as a cloud service, for everyone who is not on Zach's laptop.

    ACCENT_SECRET=... PORT=8080 python tools/accent_service.py

Decision 87. Zach, 2026-12-20, on friends' cards having no OJAD: *"do you think we
can let the cloud use my pc workflow...?"*, then Cloud Run over a tunnel to his PC.

NOTHING HERE IS A SECOND PIPELINE: `derive` and `sentence` are the laptop
helper's own functions (`accent_helper.py`), with the same dictionaries pinned in
the image (`tools/accent-service/Dockerfile`), so a friend's 型 and OJAD are the
answers his laptop would give.

─── WHO CAN ASK ───────────────────────────────────────────────────────────────

Only the Hashigo Worker, which sends `X-Hashigo-Secret`. A request without the
secret, or with a wrong one, gets 401 and no work. With ACCENT_SECRET unset the
service refuses everything: it fails closed. `/health` answers without the
secret and says nothing but the analyser version.
"""
import hmac
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from accent_helper import VERSION, derive, sentence  # noqa: E402

SECRET = os.environ.get("ACCENT_SECRET", "")
# One friend's card is one key and one sentence; the Worker sends at most 50.
MAX_ITEMS = 50
MAX_BODY = 64 * 1024


def allowed(given):
    return SECRET != "" and hmac.compare_digest(given.encode("utf-8"), SECRET.encode("utf-8"))


class Handler(BaseHTTPRequestHandler):
    def _json(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):  # noqa: N802
        if self.path == "/health":
            self._json(200, {"ok": True, "version": VERSION})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):  # noqa: N802
        if not allowed(self.headers.get("X-Hashigo-Secret") or ""):
            self._json(401, {"error": "unauthorised"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY:
                self._json(413, {"error": "too large"})
                return
            body = json.loads(self.rfile.read(length) or b"{}")
            if self.path == "/derive":
                values = [str(v) for v in body.get("values", [])]
                if len(values) > MAX_ITEMS:
                    self._json(413, {"error": f"at most {MAX_ITEMS} at a time"})
                    return
                self._json(200, {"results": [derive(v) for v in values]})
            elif self.path == "/sentences":
                texts = [str(t) for t in body.get("texts", [])]
                if len(texts) > MAX_ITEMS:
                    self._json(413, {"error": f"at most {MAX_ITEMS} at a time"})
                    return
                self._json(200, {"lines": [sentence(t) for t in texts]})
            else:
                self._json(404, {"error": "not found"})
        except Exception as error:  # noqa: BLE001 - a bad request must not kill it
            self._json(500, {"error": type(error).__name__})

    def log_message(self, format, *args):  # noqa: A002
        pass  # no card text in the logs


def main():
    port = int(os.environ.get("PORT", "8080"))
    host = os.environ.get("HOST", "0.0.0.0")
    if SECRET == "":
        print("ACCENT_SECRET is not set: every request will be refused", flush=True)
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"accent service on {host}:{port} ({VERSION})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    raise SystemExit(main())
