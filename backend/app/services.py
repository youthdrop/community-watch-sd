from urllib.parse import quote

import httpx

SANGIS_QUERY_URL = (
    "https://geo.sandag.org/server/rest/services/Hosted/"
    "Municipal_Boundaries/FeatureServer/0/query"
)
NOMINATIM_URL = "https://nominatim.openstreetmap.org/reverse"


async def check_san_diego_boundary(latitude: float, longitude: float) -> tuple[bool, str | None]:
    params = {
        "f": "json",
        "where": "UPPER(name) = 'SAN DIEGO'",
        "geometry": f"{longitude},{latitude}",
        "geometryType": "esriGeometryPoint",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "name",
        "returnGeometry": "false",
    }
    async with httpx.AsyncClient(timeout=12.0) as client:
        response = await client.get(SANGIS_QUERY_URL, params=params)
        response.raise_for_status()
        data = response.json()
    features = data.get("features", [])
    if not features:
        return False, None
    jurisdiction = features[0].get("attributes", {}).get("name") or "San Diego"
    return True, jurisdiction


async def reverse_geocode(latitude: float, longitude: float) -> str:
    params = {
        "format": "jsonv2",
        "lat": latitude,
        "lon": longitude,
        "zoom": 18,
        "addressdetails": 1,
    }
    headers = {"User-Agent": "CommunityWatchSD/1.0 contact=admin@communitywatchsd.org"}
    try:
        async with httpx.AsyncClient(timeout=12.0, headers=headers) as client:
            response = await client.get(NOMINATIM_URL, params=params)
            response.raise_for_status()
            data = response.json()
        return data.get("display_name") or f"{latitude:.6f}, {longitude:.6f}"
    except (httpx.HTTPError, ValueError):
        return f"{latitude:.6f}, {longitude:.6f}"
