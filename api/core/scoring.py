import math
from typing import Dict, List, Any
from api.core.geometry import downsample_polyline, count_nearby_points, equirectangular_distance_m

WEIGHT_MATRIX = {
    "day":   {"guard": 0.20, "light": 0.10, "crowd": 0.25, "infra": 0.30, "district": 0.15, "hazard_mult": 1.0},
    "night": {"guard": 0.30, "light": 0.35, "crowd": 0.20, "infra": 0.05, "district": 0.10, "hazard_mult": 1.35},
    "solo":  {"guard": 0.35, "light": 0.30, "crowd": 0.20, "infra": 0.05, "district": 0.10, "hazard_mult": 1.50},
}

HAZARD_SEVERITY = {
    "UNSAFE_HARASSMENT_SPOT": 25.0,
    "POTHOLE_WATERLOGGING": 12.0,
    "BROKEN_STREETLIGHT": 10.0,
    "STRAY_DOG_PACK": 10.0,
}

# OpenRouteService extra_info waytype codes
WAYTYPE_SCORES = {
    1: 95.0,   # State Road / Primary
    2: 90.0,   # Road / Secondary
    3: 75.0,   # Street / Residential
    4: 40.0,   # Path / Unlit alley
    5: 35.0,   # Track
    6: 80.0,   # Cycleway
    7: 78.0,   # Footway
    8: 55.0,   # Steps
    10: 60.0,  # Construction
}


def compute_road_infra_score(ors_feature: Dict[str, Any], total_dist_m: float) -> float:
    extras = ors_feature.get("properties", {}).get("extras", {})
    waytypes = extras.get("waytype", {}).get("values", [])
    coords = ors_feature.get("geometry", {}).get("coordinates", [])

    if not waytypes or len(coords) < 2 or total_dist_m <= 0:
        return 72.0

    weighted_sum = 0.0
    covered_dist = 0.0

    for start_idx, end_idx, code in waytypes:
        seg_dist = 0.0
        for i in range(start_idx, min(end_idx, len(coords) - 1)):
            lon1, lat1 = coords[i][0], coords[i][1]
            lon2, lat2 = coords[i + 1][0], coords[i + 1][1]
            seg_dist += equirectangular_distance_m(lat1, lon1, lat2, lon2)
        score = WAYTYPE_SCORES.get(code, 70.0)
        weighted_sum += score * seg_dist
        covered_dist += seg_dist

    if covered_dist <= 0:
        return 72.0
    return round(min(100.0, max(20.0, weighted_sum / covered_dist)), 1)


def score_candidate_route(
    ors_feature: Dict[str, Any],
    osm_data: Dict[str, Any],
    hazards: List[Dict[str, Any]],
    district_safety_index: float = 72.0,
    visibility_km: float = 10.0,
    context_mode: str = "day",
    route_index: int = 0
) -> Dict[str, Any]:
    props = ors_feature.get("properties", {})
    summary = props.get("summary", {})
    coords = ors_feature.get("geometry", {}).get("coordinates", [])

    dist_m = float(summary.get("distance", 1000.0))
    dur_s = float(summary.get("duration", 600.0))
    dist_km = max(0.2, dist_m / 1000.0)
    dur_min = max(1, round(dur_s / 60.0))

    sampled = downsample_polyline(coords, step_meters=100.0)

    n_police = count_nearby_points(sampled, osm_data.get("police", []), radius_m=550.0)
    n_hosp = count_nearby_points(sampled, osm_data.get("hospitals", []), radius_m=450.0)
    n_lamps = count_nearby_points(sampled, osm_data.get("streetlamps", []), radius_m=60.0)
    n_lit = count_nearby_points(sampled, osm_data.get("lit_ways", []), radius_m=80.0)
    n_active = count_nearby_points(sampled, osm_data.get("active_pois", []), radius_m=150.0)

    # 1. Guardian / Emergency Proximity Score
    guard_density = (1.5 * n_police + 1.0 * n_hosp) / dist_km
    s_guard = 100.0 * (1.0 - math.exp(-0.75 * guard_density))
    s_guard = max(25.0, min(98.0, s_guard))

    # 2. Road Infrastructure Score
    s_infra = compute_road_infra_score(ors_feature, dist_m)

    # 3. Illumination & Visibility Score (blends OSM tags + road class baseline)
    lamp_density = (n_lamps + 2.0 * n_lit) / dist_km
    osm_light_score = 100.0 * (1.0 - math.exp(-0.35 * lamp_density))
    road_light_baseline = s_infra * 0.78
    raw_light = max(osm_light_score, road_light_baseline)

    vis_mult = 1.0 if visibility_km >= 8.0 else (0.85 if visibility_km >= 4.0 else 0.65)
    s_light = min(98.0, max(20.0, raw_light * vis_mult))

    # 4. Crowd / Eyes-on-the-Street Score
    crowd_density = n_active / dist_km
    s_crowd = 100.0 * (1.0 - math.exp(-0.45 * crowd_density))
    s_crowd = max(30.0, min(98.0, s_crowd))

    # 5. District Historical Baseline
    s_district = float(district_safety_index)

    # 6. Community Hazard Penalty
    hazard_penalty = 0.0
    matched_hazards = 0
    for h in hazards:
        h_lat, h_lon = h.get("lat"), h.get("lon")
        if h_lat is None or h_lon is None:
            continue
        for lon, lat in sampled:
            if equirectangular_distance_m(lat, lon, h_lat, h_lon) <= 100.0:
                base_sev = HAZARD_SEVERITY.get(h.get("category", ""), 10.0)
                upvotes = int(h.get("upvotes", 0))
                hazard_penalty += base_sev * (1.0 + 0.15 * min(5, upvotes))
                matched_hazards += 1
                break
    hazard_penalty = min(45.0, hazard_penalty)

    w = WEIGHT_MATRIX.get(context_mode, WEIGHT_MATRIX["day"])
    composite = (
        w["guard"] * s_guard
        + w["light"] * s_light
        + w["crowd"] * s_crowd
        + w["infra"] * s_infra
        + w["district"] * s_district
        - hazard_penalty * w["hazard_mult"]
    )

    if context_mode in ("night", "solo") and s_light < 40.0:
        composite = min(composite, 48.0)

    final_score = round(max(5.0, min(99.0, composite)), 1)
    tier = "safe" if final_score >= 80.0 else ("moderate" if final_score >= 55.0 else "risky")

    # Extract major street name from ORS steps
    steps = props.get("segments", [{}])[0].get("steps", [])
    named_steps = [st.get("name") for st in steps if st.get("name") and st.get("name") != "-"]
    via_name = f"Via {named_steps[0]}" if named_steps else f"Corridor {route_index + 1}"

    highlights = []
    if n_police > 0:
        highlights.append(f"{n_police} police post{'s' if n_police > 1 else ''}")
    if n_hosp > 0:
        highlights.append(f"{n_hosp} medical spot{'s' if n_hosp > 1 else ''}")
    if n_active > 0:
        highlights.append(f"{n_active} active shops/hubs")
    if matched_hazards > 0:
        highlights.append(f"⚠️ {matched_hazards} reported hazard{'s' if matched_hazards > 1 else ''}")
    if not highlights:
        highlights.append(f"{round(s_infra)}% main-road coverage")

    return {
        "name": via_name,
        "duration_min": dur_min,
        "distance_km": round(dist_km, 2),
        "safety_score": final_score,
        "tier": tier,
        "trade_off_summary": " · ".join(highlights),
        "geometry": coords, "turn_steps": props.get("turn_steps", []),
        "subscores": {
            "guard": round(s_guard, 1),
            "light": round(s_light, 1),
            "crowd": round(s_crowd, 1),
            "infra": round(s_infra, 1),
            "district": round(s_district, 1),
            "hazard_penalty": round(hazard_penalty, 1),
        },
        "counts": {
            "police": n_police,
            "hospitals": n_hosp,
            "active_pois": n_active,
            "hazards": matched_hazards,
        },
    }


def pm25_to_cpcb_aqi(pm25: float) -> Dict[str, Any]:
    breakpoints = [
        (0.0, 30.0, 0, 50, "Good"),
        (30.1, 60.0, 51, 100, "Satisfactory"),
        (60.1, 90.0, 101, 200, "Moderate"),
        (90.1, 120.0, 201, 300, "Poor"),
        (120.1, 250.0, 301, 400, "Very Poor"),
        (250.1, 500.0, 401, 500, "Severe"),
    ]
    c = max(0.0, float(pm25))
    for c_low, c_high, i_low, i_high, cat in breakpoints:
        if c <= c_high:
            aqi = ((i_high - i_low) / (c_high - c_low)) * (c - c_low) + i_low
            return {"value": round(aqi), "category": cat, "pm25": round(c, 1)}
    return {"value": 450, "category": "Severe", "pm25": round(c, 1)}
