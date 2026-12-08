import json
from http.server import BaseHTTPRequestHandler
from concurrent.futures import ThreadPoolExecutor

from api.core.geometry import (
    make_route_cache_key,
    compute_union_bbox,
    equirectangular_distance_m
)
from api.core.overpass import fetch_osm_safety_features
from api.core.scoring import score_candidate_route
from api.clients.ors import fetch_alternative_routes
from api.clients.openaq import fetch_destination_environment
from api.clients.supabase_client import (
    get_cached_route,
    save_cached_route,
    fetch_active_hazards
)


def _compute_destination_havens(dest_lon: float, dest_lat: float, safe_havens: list) -> list:
    nearby = []
    for h in safe_havens:
        dist = equirectangular_distance_m(dest_lat, dest_lon, h["lat"], h["lon"])
        if dist <= 1500.0:
            nearby.append({
                "name": h.get("name", "Safe Haven"),
                "type": h.get("type", "police"),
                "distance_m": round(dist)
            })
    nearby.sort(key=lambda x: x["distance_m"])
    return nearby[:5]


def run_navigation_pipeline(body: dict) -> dict:
    origin = body.get("origin")
    destination = body.get("destination")
    profile = body.get("profile", "foot-walking")
    context_mode = body.get("context_mode", "day")

    if not origin or not destination or len(origin) < 2 or len(destination) < 2:
        raise ValueError("Valid origin and destination [lon, lat] coordinates are required.")

    cache_key = make_route_cache_key(origin, destination, profile)
    cached = get_cached_route(cache_key)

    # Always fetch fresh live hazard pins so newly reported spots apply immediately
    rough_bbox = compute_union_bbox([[origin, destination]], buffer_deg=0.008)
    live_hazards = fetch_active_hazards(rough_bbox)

    if cached and not live_hazards:
        return {**cached, "from_server_cache": True}

    ors_features = fetch_alternative_routes(origin, destination, profile)
    if not ors_features:
        raise RuntimeError("No routes could be generated between these points.")

    all_coords = [f.get("geometry", {}).get("coordinates", []) for f in ors_features]
    union_bbox = compute_union_bbox(all_coords, buffer_deg=0.005)

    # Parallel fan-out across Overpass, OpenAQ/Weather, and Supabase Hazards
    with ThreadPoolExecutor(max_workers=3) as pool:
        f_osm = pool.submit(fetch_osm_safety_features, union_bbox)
        f_env = pool.submit(fetch_destination_environment, float(destination[1]), float(destination[0]))
        f_haz = pool.submit(fetch_active_hazards, union_bbox)

        osm_data = f_osm.result()
        env_data = f_env.result()
        hazards = f_haz.result()

    vis_km = env_data.get("weather", {}).get("visibility_km", 10.0)
    is_day = env_data.get("weather", {}).get("is_day", 1)

    scored_routes = []
    for idx, feat in enumerate(ors_features):
        scored = score_candidate_route(
            ors_feature=feat,
            osm_data=osm_data,
            hazards=hazards,
            district_safety_index=74.0,
            visibility_km=vis_km,
            context_mode=context_mode,
            route_index=idx
        )
        scored_routes.append(scored)

    scored_routes.sort(key=lambda r: r["safety_score"], reverse=True)

    dest_havens = _compute_destination_havens(
        float(destination[0]),
        float(destination[1]),
        osm_data.get("safe_havens", [])
    )

    response_payload = {
        "solar_phase": "daylight" if is_day == 1 else "night",
        "routes": scored_routes,
        "destination_dossier": {
            "aqi": env_data.get("aqi"),
            "weather": env_data.get("weather"),
            "safe_havens": dest_havens,
            "district": {
                "name": "NCR / Regional Urban Sector",
                "safety_index": 74
            }
        },
        "map_overlays": {
            "safe_havens": osm_data.get("safe_havens", [])[:40],
            "hazards": hazards
        }
    }

    if not hazards:
        save_cached_route(cache_key, response_payload, ttl_hours=12)

    return response_payload


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            content_len = int(self.headers.get("Content-Length", 0))
            raw_body = self.rfile.read(content_len).decode("utf-8") if content_len > 0 else "{}"
            body = json.loads(raw_body)
            result = run_navigation_pipeline(body)

            self.send_response(200)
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
