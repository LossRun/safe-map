code = '''import json
from http.server import SimpleHTTPRequestHandler, HTTPServer
from api.navigate import run_navigation_pipeline
from api.report import handle_report_submission

class LocalDevHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        super().end_headers()

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
            body = json.loads(raw)
            if self.path == "/api/navigate":
                self._send_json(200, run_navigation_pipeline(body))
            elif self.path == "/api/report":
                self._send_json(201, handle_report_submission(body))
            else:
                self._send_json(404, {"error": "Not found"})
        except ValueError as ve:
            self._send_json(400, {"error": str(ve)})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def _send_json(self, status, data):
        payload = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

if __name__ == "__main__":
    print("SafeRoute running at http://127.0.0.1:8000")
    HTTPServer(("127.0.0.1", 8000), LocalDevHandler).serve_forever()
'''
open("dev_server.py", "w").write(code)
print("dev_server.py updated!")
