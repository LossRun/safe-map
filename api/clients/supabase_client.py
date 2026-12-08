import requests
from datetime import datetime, timezone, timedelta
from typing import Dict, List, Any, Optional
from api.config import SUPABASE_URL, SUPABASE_KEY


def _headers() -> Dict[str, str]:
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation"
    }


def get_cached_route(cache_key: str) -> Optional[Dict[str, Any]]:
    if not SUPABASE_URL or not SUPABASE_KEY:
        return None
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        url = (
            f"{SUPABASE_URL}/rest/v1/route_cache"
            f"?cache_key=eq.{cache_key}&expires_at=gt.{now_iso}&select=payload"
        )
        resp = requests.get(url, headers=_headers(), timeout=3)
        if resp.status_code == 200:
            rows = resp.json()
            if rows and isinstance(rows, list):
                return rows[0].get("payload")
    except Exception:
        pass
    return None


def save_cached_route(cache_key: str, payload: Dict[str, Any], ttl_hours: int = 12) -> None:
    if not SUPABASE_URL or not SUPABASE_KEY:
        return
    try:
        expires_at = (datetime.now(timezone.utc) + timedelta(hours=ttl_hours)).isoformat()
        url = f"{SUPABASE_URL}/rest/v1/route_cache?on_conflict=cache_key"
        headers = _headers()
        headers["Prefer"] = "resolution=merge-duplicates"
        requests.post(
            url,
            json={"cache_key": cache_key, "payload": payload, "expires_at": expires_at},
            headers=headers,
            timeout=3
        )
    except Exception:
        pass


def fetch_active_hazards(bbox: tuple) -> List[Dict[str, Any]]:
    if not SUPABASE_URL or not SUPABASE_KEY:
        return []
    south, west, north, east = bbox
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        url = (
            f"{SUPABASE_URL}/rest/v1/hazard_pins"
            f"?lat=gte.{south}&lat=lte.{north}"
            f"&lon=gte.{west}&lon=lte.{east}"
            f"&expires_at=gt.{now_iso}"
            f"&select=id,lat,lon,category,description,upvotes,created_at"
        )
        resp = requests.get(url, headers=_headers(), timeout=3)
        if resp.status_code == 200:
            return resp.json() or []
    except Exception:
        pass
    return []


def insert_hazard_pin(lat: float, lon: float, category: str, description: str = "") -> Dict[str, Any]:
    expires_at = (datetime.now(timezone.utc) + timedelta(hours=72)).isoformat()
    url = f"{SUPABASE_URL}/rest/v1/hazard_pins"
    body = {
        "lat": float(lat),
        "lon": float(lon),
        "category": category,
        "description": description[:150],
        "upvotes": 1,
        "expires_at": expires_at
    }
    resp = requests.post(url, json=body, headers=_headers(), timeout=5)
    if resp.status_code in (200, 201):
        rows = resp.json()
        return rows[0] if rows else body
    return body
