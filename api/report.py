import json
from http.server import BaseHTTPRequestHandler
from api.clients.supabase_client import insert_hazard_pin

VALID_CATEGORIES = {
    "BROKEN_STREETLIGHT",
    "POTHOLE_WATERLOGGING",
    "UNSAFE_HARASSMENT_SPOT",
    "STRAY_DOG_PACK"
}


def handle_report_submission(body: dict) -> dict:
    lat = body.get("lat")
    lon = body.get("lon")
    category = body.get("category", "")
    description = str(body.get("description", "")).strip()

    if lat is None or lon is None:
        raise ValueError("Latitude and longitude are required.")

    lat_f = float(lat)
    lon_f = float(lon)

    if not (6.0 <= lat_f <= 37.5 and 68.0 <= lon_f <= 97.5):
        raise ValueError("Coordinates must be within India.")

    if category not in VALID_CATEGORIES:
        raise ValueError(f"Invalid hazard category: {category}")

    saved = insert_hazard_pin(lat_f, lon_f, category, description)
    return {"status": "ok", "pin": saved}


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            content_len = int(self.headers.get("Content-Length", 0))
            raw_body = self.rfile.read(content_len).decode("utf-8") if content_len > 0 else "{}"
            body = json.loads(raw_body)
            result = handle_report_submission(body)

            self.send_response(201)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(result).encode("utf-8"))
        except ValueError as ve:
            self.send_response(400)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(ve)}).encode("utf-8"))
        except Exception as exc:
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(exc)}).encode("utf-8"))
