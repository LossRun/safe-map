import os

ORS_API_KEY = os.getenv(
    "ORS_API_KEY",
    "eyJvcmciOiI1YjNjZTM1OTc4NTExMTAwMDFjZjYyNDgiLCJpZCI6ImFiOTM0ZjEzOTZkNDQ0YmM4MWI0MzYyYTllMTExZjkwIiwiaCI6Im11cm11cjY0In0="
)

OPENAQ_API_KEY = os.getenv(
    "OPENAQ_API_KEY",
    "c9da7ff710d1fcb598267b708c45e15dffe90941a0963ac0c3d3109bf3b04cee"
)

SUPABASE_URL = os.getenv(
    "SUPABASE_URL",
    "https://pehrbweqxvmrjwfvaiex.supabase.co"
)

SUPABASE_KEY = os.getenv(
    "SUPABASE_KEY",
    "sb_publishable_hdULJUgPMn6JwfE0jSeh_w_5tr2w8iS"
)

ORS_BASE_URLS = [
    "https://api.heigit.org",
    "https://api.openrouteservice.org"
]

OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter"
]
