import math
from typing import List, Tuple, Dict, Any

EARTH_RADIUS_M = 6371000.0


def snap_coord(val: float, decimals: int = 3) -> float:
    return round(float(val), decimals)


def make_route_cache_key(origin: List[float], destination: List[float], profile: str) -> str:
    o_lon, o_lat = snap_coord(origin[0]), snap_coord(origin[1])
    d_lon, d_lat = snap_coord(destination[0]), snap_coord(destination[1])
    return f"v1:{profile}:{o_lat},{o_lon}->{d_lat},{d_lon}"


def equirectangular_distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = phi2 - phi1
    d_lam = math.radians(lon2 - lon1)
    x = d_lam * math.cos((phi1 + phi2) * 0.5)
    y = d_phi
    return EARTH_RADIUS_M * math.sqrt(x * x + y * y)


def downsample_polyline(coords: List[List[float]], step_meters: float = 100.0) -> List[List[float]]:
    """
    Reduces high-density [lon, lat] polylines to evenly spaced ~100m anchor points.
    """
    if not coords or len(coords) <= 2:
        return coords

    sampled = [coords[0]]
    acc_dist = 0.0

    for i in range(len(coords) - 1):
        lon1, lat1 = coords[i][0], coords[i][1]
        lon2, lat2 = coords[i + 1][0], coords[i + 1][1]
        seg_dist = equirectangular_distance_m(lat1, lon1, lat2, lon2)
        acc_dist += seg_dist
        if acc_dist >= step_meters:
            sampled.append(coords[i + 1])
            acc_dist = 0.0

    if sampled[-1] != coords[-1]:
        sampled.append(coords[-1])

    return sampled


def compute_union_bbox(routes_coords: List[List[List[float]]], buffer_deg: float = 0.005) -> Tuple[float, float, float, float]:
    """
    Returns (min_lat, min_lon, max_lat, max_lon) covering all candidate routes + ~550m buffer.
    """
    min_lat, min_lon = 90.0, 180.0
    max_lat, max_lon = -90.0, -180.0

    for line in routes_coords:
        for lon, lat in line:
            if lat < min_lat:
                min_lat = lat
            if lat > max_lat:
                max_lat = lat
            if lon < min_lon:
                min_lon = lon
            if lon > max_lon:
                max_lon = lon

    return (
        round(min_lat - buffer_deg, 5),
        round(min_lon - buffer_deg, 5),
        round(max_lat + buffer_deg, 5),
        round(max_lon + buffer_deg, 5),
    )


def count_nearby_points(
    sampled_coords: List[List[float]],
    points: List[Dict[str, Any]],
    radius_m: float
) -> int:
    """
    Counts unique POIs within radius_m of any downsampled route waypoint.
    """
    if not sampled_coords or not points:
        return 0

    matched_ids = set()
    for idx, pt in enumerate(points):
        p_lat = pt.get("lat")
        p_lon = pt.get("lon")
        if p_lat is None or p_lon is None:
            continue
        uid = pt.get("id", idx)
        for lon, lat in sampled_coords:
            if abs(lat - p_lat) > 0.01 or abs(lon - p_lon) > 0.01:
                continue
            if equirectangular_distance_m(lat, lon, p_lat, p_lon) <= radius_m:
                matched_ids.add(uid)
                break

    return len(matched_ids)
