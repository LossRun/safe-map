CREATE TABLE IF NOT EXISTS public.route_cache (
  cache_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hazard_pins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  category TEXT NOT NULL,
  description TEXT DEFAULT '',
  upvotes INTEGER DEFAULT 1,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hazard_pins_lat_lon ON public.hazard_pins (lat, lon);
CREATE INDEX IF NOT EXISTS idx_hazard_pins_expires ON public.hazard_pins (expires_at);

ALTER TABLE public.route_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hazard_pins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all route_cache" ON public.route_cache;
CREATE POLICY "Allow all route_cache" ON public.route_cache FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all hazard_pins" ON public.hazard_pins;
CREATE POLICY "Allow all hazard_pins" ON public.hazard_pins FOR ALL USING (true) WITH CHECK (true);
