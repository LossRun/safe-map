const TIERS = { safe: '#30d158', moderate: '#ff9f0a', risky: '#ff453a' };
function pinIcon(type) {
  const o = type === 'origin', c = o ? '#0a84ff' : '#ff453a', bg = o ? 'rgba(10,132,255,.28)' : 'rgba(255,69,58,.28)';
  return L.divIcon({ className: 'custom-drag-pin', iconSize: [44, 38], iconAnchor: [22, 27],
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translateY(-10px)"><span style="font:700 9px 'JetBrains Mono',monospace;padding:1px 5px;border-radius:4px;background:#14161c;color:${c};border:1px solid rgba(255,255,255,.2);margin-bottom:2px">${o ? 'START' : 'END'}</span><div style="width:22px;height:22px;border-radius:50%;background:${bg};display:flex;align-items:center;justify-content:center"><div style="width:11px;height:11px;border-radius:50%;background:${c};border:2.5px solid #fff"></div></div></div>` });
}
function bearing(a, b) {
  const r = Math.PI / 180, dL = (b[1] - a[1]) * r, l1 = a[0] * r, l2 = b[0] * r;
  return ((Math.atan2(Math.sin(dL) * Math.cos(l2), Math.cos(l1) * Math.sin(l2) - Math.sin(l1) * Math.cos(l2) * Math.cos(dL)) * 180) / Math.PI + 360) % 360;
}
function offsetLane(pts, m = -7) {
  if (pts.length < 2) return pts;
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dLat = b[0] - a[0], dLon = (b[1] - a[1]) * Math.cos((p[0] * Math.PI) / 180), len = Math.hypot(dLat, dLon) || 1;
    return [p[0] + (-dLon / len) * (m / 111320), p[1] + ((dLat / len) / Math.cos((p[0] * Math.PI) / 180)) * (m / 111320)];
  });
}
export class SafeMapController {
  constructor(id = 'map') {
    this.map = L.map(id, { zoomControl: false, attributionControl: true }).setView([28.5892, 77.3625], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap', maxZoom: 19 }).addTo(this.map);
    this.routes = L.layerGroup().addTo(this.map); this.havens = L.layerGroup().addTo(this.map); this.hazards = L.layerGroup().addTo(this.map);
    this.userMarker = null; this.originMarker = null; this.destMarker = null; this.onDrag = null; this.pinMode = false; this.onPin = null; this._anim = null;
    this.map.on('click', (e) => { if (this.pinMode && this.onPin) this.onPin(e.latlng.lat, e.latlng.lng); });
  }
  getBounds() { return this.map.getBounds(); }
  getCenter() { return this.map.getCenter(); }
  zoomIn() { this.map.zoomIn(); }
  zoomOut() { this.map.zoomOut(); }
  setUserLocation(lat, lon, pan = true) {
    const icon = L.divIcon({ className: 'user-location-marker', iconSize: [34, 34], iconAnchor: [17, 17], html: '<div class="user-blue-dot-wrap"><div class="user-blue-halo"></div><div class="user-blue-core"></div></div>' });
    if (this.userMarker) this.userMarker.setLatLng([lat, lon]); else this.userMarker = L.marker([lat, lon], { icon, zIndexOffset: 800, interactive: false }).addTo(this.map);
    if (pan) this.map.flyTo([lat, lon], 15, { duration: 0.7 });
  }
  setPinMode(on, cb = null) { this.pinMode = on; this.onPin = cb; document.getElementById('map')?.classList.toggle('pin-cursor', on); }
  setEndpoints(orig, dest, cb = null) {
    if (cb) this.onDrag = cb;
    if (orig) { if (this.originMarker) this.originMarker.setLatLng([orig[1], orig[0]]); else { this.originMarker = L.marker([orig[1], orig[0]], { icon: pinIcon('origin'), draggable: true, zIndexOffset: 900 }).addTo(this.map); this.originMarker.on('dragend', e => { const p = e.target.getLatLng(); this.onDrag?.('origin', [p.lng, p.lat]); }); } }
    if (dest) { if (this.destMarker) this.destMarker.setLatLng([dest[1], dest[0]]); else { this.destMarker = L.marker([dest[1], dest[0]], { icon: pinIcon('dest'), draggable: true, zIndexOffset: 950 }).addTo(this.map); this.destMarker.on('dragend', e => { const p = e.target.getLatLng(); this.onDrag?.('destination', [p.lng, p.lat]); }); } }
  }
  renderRoutes(list, sel = 0, retLane = false, onSel = null) {
    if (this._anim) cancelAnimationFrame(this._anim); this.routes.clearLayers(); if (!list?.length) return;
    const bounds = L.latLngBounds(); let casing = null, line = null, coords = [];
    list.map((r, i) => ({ r, i })).sort((a, b) => (a.i === sel ? 1 : b.i === sel ? -1 : 0)).forEach(({ r, i }) => {
      const raw = r.geometry.map(c => [c[1], c[0]]); raw.forEach(p => bounds.extend(p));
      const isSel = i === sel, pts = offsetLane(raw, isSel ? -7 : 7);
      if (isSel) {
        coords = pts;
        casing = L.polyline([], { color: '#050608', weight: 9, opacity: 0.92 }).addTo(this.routes);
        line = L.polyline([], { color: '#0a84ff', weight: 5, opacity: 0.98 }).addTo(this.routes);
        const step = Math.max(2, Math.floor(pts.length / 6));
        for (let k = step; k < pts.length - 1; k += step) L.marker(pts[k], { interactive: false, zIndexOffset: 750, icon: L.divIcon({ className: 'route-chevron-marker', iconSize: [18, 18], iconAnchor: [9, 9], html: `<div class="route-arrow-badge" style="transform:rotate(${(bearing(pts[k], pts[k + 1]) - 90).toFixed(0)}deg)">›</div>` }) }).addTo(this.routes);
        if (retLane) {
          const retPts = offsetLane([...raw].reverse(), -7);
          L.polyline(retPts, { color: '#30d158', weight: 4, opacity: 0.85, dashArray: '8, 7' }).addTo(this.routes);
          for (let k = step; k < retPts.length - 1; k += step) L.marker(retPts[k], { interactive: false, zIndexOffset: 740, icon: L.divIcon({ className: 'route-chevron-marker', iconSize: [18, 18], iconAnchor: [9, 9], html: `<div class="route-arrow-badge ret" style="transform:rotate(${(bearing(retPts[k], retPts[k + 1]) - 90).toFixed(0)}deg)">›</div>` }) }).addTo(this.routes);
        }
      } else {
        L.polyline(pts, { color: '#050608', weight: 6, opacity: 0.45 }).addTo(this.routes);
        L.polyline(pts, { color: TIERS[r.tier] || '#636366', weight: 3.5, opacity: 0.65, dashArray: '6, 6' }).on('click', () => onSel?.(i)).addTo(this.routes);
      }
    });
    if (line && coords.length) { let s = 0; const draw = () => { s++; const slice = coords.slice(0, Math.max(2, Math.ceil((s / 18) * coords.length))); casing.setLatLngs(slice); line.setLatLngs(slice); if (s < 18) this._anim = requestAnimationFrame(draw); }; this._anim = requestAnimationFrame(draw); }
    if (bounds.isValid()) { const d = window.innerWidth >= 769; this.map.fitBounds(bounds, { paddingTopLeft: d ? [430, 80] : [34, 84], paddingBottomRight: d ? [60, 60] : [34, Math.round(window.innerHeight * 0.55)] }); }
  }
  renderSafeHavens(list = []) { this.havens.clearLayers(); list.forEach(h => L.circleMarker([h.lat, h.lon], { radius: 5.5, fillColor: h.type === 'police' ? '#0a84ff' : '#30d158', color: '#090a0d', weight: 2, fillOpacity: 0.9 }).bindPopup(`<strong>${h.name}</strong>`).addTo(this.havens)); }
  renderHazards(list = []) { this.hazards.clearLayers(); list.forEach(p => L.circleMarker([p.lat, p.lon], { radius: 6.5, fillColor: '#ff453a', color: '#fff', weight: 2, fillOpacity: 0.95 }).bindPopup(`<strong>${p.category.replace(/_/g, ' ')}</strong><br><small>${p.description || ''}</small>`).addTo(this.hazards)); }
}
