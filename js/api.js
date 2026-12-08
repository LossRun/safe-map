async function fetchT(url, opts = {}, ms = 2500) {
  const c = new AbortController(), id = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(id); }
}
export async function searchPlaces(q, bounds = null) {
  if ((q = q.trim()).length < 2) return [];
  const out = [], c = bounds ? bounds.getCenter() : { lat: 28.5892, lng: 77.3625 };
  try {
    const r = await fetchT(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${c.lat.toFixed(4)}&lon=${c.lng.toFixed(4)}&limit=5`);
    if (r.ok) for (const f of ((await r.json()).features || [])) {
      const p = f.properties || {}, g = f.geometry?.coordinates;
      if (g) out.push({ label: [...new Set([p.name, p.street, p.district || p.city].filter(Boolean))].join(', '), coords: [g[0], g[1]] });
    }
  } catch (_) {}
  if (out.length < 2) try {
    const r = await fetchT(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=4`);
    if (r.ok) for (const i of await r.json()) out.push({ label: i.display_name.split(',').slice(0, 3).join(', '), coords: [parseFloat(i.lon), parseFloat(i.lat)] });
  } catch (_) {}
  return out.filter(x => x.label).slice(0, 5);
}
export async function fetchNearbyRecommendations(lat, lon) {
  const seen = new Set(), out = [];
  for (const term of ['metro', 'hospital', 'market', 'park']) {
    try {
      const r = await fetchT(`https://photon.komoot.io/api/?q=${term}&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&limit=2`, {}, 2000);
      if (!r.ok) continue;
      for (const f of ((await r.json()).features || [])) {
        const n = f.properties?.name, g = f.geometry?.coordinates;
        if (n && g && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); out.push({ name: n, lat: g[1], lon: g[0] }); break; }
      }
    } catch (_) {}
  }
  return out.slice(0, 4);
}
export async function reverseGeocode(lat, lon) {
  try {
    const r = await fetchT(`https://photon.komoot.io/reverse?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`, {}, 2000);
    if (r.ok) { const p = (await r.json()).features?.[0]?.properties; if (p) { const l = [...new Set([p.name, p.street, p.district || p.city].filter(Boolean))].slice(0, 2).join(', '); if (l) return l; } }
  } catch (_) {}
  return `Pinned (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
}
export async function fetchSafeRoutes(body) {
  const r = await fetch('/api/navigate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Routing failed'); return d;
}
export async function submitHazardPin(body) {
  const r = await fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Report failed'); return d;
}
