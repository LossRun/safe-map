import requests
from typing import List, Dict, Any

def _format_maneuver(step: dict) -> str:
    m = step.get("maneuver", {})
    m_type = m.get("type", "continue")
    mod = m.get("modifier", "")
    name = step.get("name", "")
    road = f" onto {name}" if name else ""
    if m_type == "depart":
        return f"Head {mod or 'forward'}{road}".strip()
    if m_type == "arrive":
        return "Arrive at destination"
    if m_type in ("turn", "end of road", "fork", "on ramp", "off ramp"):
        return f"Turn {mod}{road}".strip().capitalize()
    if m_type == "roundabout":
        return f"Enter roundabout{road}"
    return f"Continue{road}"

def _osrm_fetch(coords_str: str, osrm_profile: str, alternatives: str = "true") -> List[Dict[str, Any]]:
    url = f"https://router.project-osrm.org/route/v1/{osrm_profile}/{coords_str}?alternatives={alternatives}&geometries=geojson&overview=full&steps=true"
    resp = requests.get(url, timeout=3.0)
    if resp.status_code != 200:
        return []
    out = []
    for r in resp.json().get("routes", []):
        legs = r.get("legs", [])
        raw_steps = legs[0].get("steps", []) if legs else []
        parsed_steps = []
        for s in raw_steps:
            m = s.get("maneuver", {})
            parsed_steps.append({
                "instruction": _format_maneuver(s),
                "distance_m": round(float(s.get("distance", 0))),
                "modifier": m.get("modifier", "straight"),
                "type": m.get("type", "turn"),
                "location": m.get("location", [])
            })
        out.append({
            "type": "Feature",
            "geometry": r.get("geometry", {}),
            "properties": {
                "summary": {"distance": r.get("distance", 1000.0), "duration": r.get("duration", 600.0)},
                "segments": [{"steps": [{"name": s.get("name", "")} for s in raw_steps]}],
                "turn_steps": parsed_steps,
                "extras": {}
            }
        })
    return out

def fetch_alternative_routes(origin: List[float], destination: List[float], profile: str = "foot-walking") -> List[Dict[str, Any]]:
    osrm_profile = "foot" if profile == "foot-walking" else "driving"
    features = []
    try:
        features = _osrm_fetch(f"{origin[0]},{origin[1]};{destination[0]},{destination[1]}", osrm_profile, "3")
    except Exception:
        pass
    if len(features) == 1:
        mid_lon = (origin[0] + destination[0]) / 2.0 + 0.0035
        mid_lat = (origin[1] + destination[1]) / 2.0 - 0.0035
        try:
            alt = _osrm_fetch(f"{origin[0]},{origin[1]};{mid_lon:.5f},{mid_lat:.5f};{destination[0]},{destination[1]}", osrm_profile, "false")
            if alt:
                features.append(alt[0])
        except Exception:
            pass
    return features[:3]
