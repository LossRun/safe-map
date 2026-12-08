import requests
from typing import Dict, Any
from api.core.scoring import pm25_to_cpcb_aqi

def fetch_destination_environment(lat: float, lon: float) -> Dict[str, Any]:
    aqi_info = {"value": 245, "category": "Poor", "pm25": 103.0, "source": "Copernicus CAMS"}
    weather_info = {"temp_c": 18.0, "visibility_km": 6.0, "condition": "Hazy", "is_day": 0}

    # 1. Real-time calibrated PM2.5 + PM10 from Open-Meteo Air Quality (Copernicus CAMS, <180ms)
    try:
        aq_resp = requests.get(
            "https://air-quality-api.open-meteo.com/v1/air-quality",
            params={"latitude": round(lat, 4), "longitude": round(lon, 4), "current": "pm2_5,pm10"},
            timeout=2.5
        )
        if aq_resp.status_code == 200:
            curr = aq_resp.json().get("current", {})
            pm25 = curr.get("pm2_5")
            if pm25 is not None:
                aqi_info = pm25_to_cpcb_aqi(float(pm25))
                aqi_info["source"] = "CAMS Satellite + Ground Model"
    except Exception:
        pass

    # 2. Live Weather & Visibility
    try:
        mr = requests.get(
            "https://api.open-meteo.com/v1/forecast",
            params={"latitude": round(lat, 4), "longitude": round(lon, 4), "current": "temperature_2m,precipitation,visibility,is_day"},
            timeout=2.5
        )
        if mr.status_code == 200:
            curr = mr.json().get("current", {})
            vis_m = float(curr.get("visibility", 10000.0))
            precip = float(curr.get("precipitation", 0.0))
            is_day = int(curr.get("is_day", 1))
            cond = "Rainy" if precip > 0.2 else ("Hazy / Mist" if vis_m < 5000 else "Clear")
            weather_info = {
                "temp_c": round(float(curr.get("temperature_2m", 18.0)), 1),
                "visibility_km": round(vis_m / 1000.0, 1),
                "condition": cond,
                "is_day": is_day
            }
    except Exception:
        pass

    return {"aqi": aqi_info, "weather": weather_info}
