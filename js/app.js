import { SafeMapController } from './map.js';
import { searchPlaces, fetchNearbyRecommendations, reverseGeocode, fetchSafeRoutes, submitHazardPin } from './api.js';

const WEIGHTS = { day: { g: .2, l: .1, c: .25, i: .3, d: .15, h: 1 }, night: { g: .3, l: .35, c: .2, i: .05, d: .1, h: 1.35 }, solo: { g: .35, l: .3, c: .2, i: .05, d: .1, h: 1.5 } };
const state = { origin: null, destination: null, originLabel: '', destLabel: '', profile: 'foot-walking', contextMode: 'day', autoNight: false, routes: [], selIdx: 0, safehavens: [], hazards: [], pinCoords: null, pickerTarget: null, spin: 0, retLane: false, sheet: 'half', compass: 0, stepIdx: 0, voice: true, sim: null, checkSec: 0, checkTimer: null, callTimer: null, callSec: 0 };
const mapCtrl = new SafeMapController('map');
const $ = (id) => document.getElementById(id);

function buzz(ms = 12) { try { navigator.vibrate?.(ms); } catch (_) {} }
document.addEventListener('pointerdown', (e) => { if (e.target.closest('button,.chip,.route-card,.sos-item,.guider-tile')) buzz(10); }, { passive: true });

function speak(txt) { if (state.voice && 'speechSynthesis' in window) try { window.speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(txt); u.rate = 1.02; window.speechSynthesis.speak(u); } catch (_) {} }
function setSheet(s) { state.sheet = s; const el = $('bottomSheet'); el.classList.remove('state-collapsed', 'state-half', 'state-expanded'); el.classList.add(`state-${s}`); }
function setStatus(msg, err = false) { const el = $('statusMessage'); if (!msg) return el.classList.add('hidden'); if (state.sheet === 'collapsed') setSheet('half'); el.textContent = msg; el.style.color = err ? '#fca5a5' : '#94a3b8'; el.classList.remove('hidden'); }
function debounce(fn, ms = 300) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

async function loadNearby(lat, lon) {
  const st = $('nearbyStatus'); if (st) { st.textContent = 'Scanning nearby...'; st.classList.remove('hidden'); }
  const list = await fetchNearbyRecommendations(lat, lon);
  $('presetChips').querySelectorAll('.dynamic-place-chip').forEach(n => n.remove());
  if (st) st.classList.add('hidden');
  list.forEach(p => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip dynamic-place-chip'; b.dataset.lat = p.lat; b.dataset.lon = p.lon; b.dataset.name = p.name; b.textContent = p.name; $('presetChips').appendChild(b); });
}

function bindInput(inId, clrId, which) {
  const inp = $(inId), clr = $(clrId), box = $('inlineSuggestions');
  const run = debounce(async () => {
    const q = inp.value.trim(); clr.classList.toggle('hidden', !q); if (q.length < 2) return box.classList.add('hidden');
    const res = await searchPlaces(q, mapCtrl.getBounds()); box.innerHTML = ''; if (!res.length) return box.classList.add('hidden');
    res.forEach(item => {
      const li = document.createElement('li'); li.textContent = item.label;
      li.onclick = () => { const name = item.label.split(',').slice(0, 2).join(', '); inp.value = name; box.classList.add('hidden'); if (which === 'origin') { state.origin = item.coords; state.originLabel = name; } else { state.destination = item.coords; state.destLabel = name; } mapCtrl.setEndpoints(state.origin, state.destination, onDragEnd); if (state.origin && state.destination) runNav(false); };
      box.appendChild(li);
    });
    box.classList.remove('hidden');
  });
  inp.oninput = () => { if (which === 'origin') state.origin = null; else state.destination = null; run(); };
  clr.onclick = () => { inp.value = ''; clr.classList.add('hidden'); box.classList.add('hidden'); if (which === 'origin') state.origin = null; else state.destination = null; inp.focus(); };
}
function recalc() {
  if (!state.routes.length) return;
  const w = WEIGHTS[state.contextMode] || WEIGHTS.day;
  state.routes = state.routes.map(r => {
    const s = r.subscores || {}; let sc = w.g * (s.guard ?? 65) + w.l * (s.light ?? 65) + w.c * (s.crowd ?? 65) + w.i * (s.infra ?? 70) + w.d * (s.district ?? 70) - (s.hazard_penalty ?? 0) * w.h;
    if ((state.contextMode === 'night' || state.contextMode === 'solo') && (s.light ?? 65) < 40) sc = Math.min(sc, 48);
    sc = Math.max(5, Math.min(99, Number(sc.toFixed(1))));
    return { ...r, safety_score: sc, tier: sc >= 80 ? 'safe' : (sc >= 55 ? 'moderate' : 'risky') };
  }).sort((a, b) => b.safety_score - a.safety_score);
  state.selIdx = 0; renderCards(); mapCtrl.renderRoutes(state.routes, 0, state.retLane, selectRoute);
}
function selectRoute(i) { state.selIdx = i; renderCards(); mapCtrl.renderRoutes(state.routes, i, state.retLane, selectRoute); }
function renderCards() {
  const c = $('routesContainer'); c.innerHTML = ''; if (!state.routes.length) return;
  const top = state.routes[state.selIdx] || state.routes[0];
  $('collapsedSummaryText').textContent = `${top.name} · ${top.duration_min} min · Safety ${top.safety_score}`;
  const steps = top.turn_steps?.length ? top.turn_steps : [{ instruction: `Follow ${top.name}`, distance_m: Math.round(top.distance_km * 1000) }];
  $('stepsTotalMeta').textContent = `${top.duration_min} min · ${top.distance_km} km`;
  $('stepsList').innerHTML = steps.map((st, i) => `<li><span>${i + 1}. ${st.instruction}</span><span class="mono">${st.distance_m > 0 ? st.distance_m + ' m' : 'Goal'}</span></li>`).join('');
  state.routes.forEach((r, i) => {
    const s = r.subscores || {}, card = document.createElement('div'); card.className = `route-card ${i === state.selIdx ? 'selected' : ''}`;
    card.innerHTML = `<div class="r-top"><div><div class="r-title">${r.name} ${i === 0 ? '<span class="safest-tag">Safest</span>' : ''}</div><div class="r-meta mono">${r.duration_min} min · ${r.distance_km} km</div></div><div class="score-badge ${r.tier}">${r.safety_score}</div></div><div class="mini-bars"><div class="m-bar-item"><span>Light ${Math.round(s.light ?? 65)}%</span><div class="m-track"><div class="m-fill" style="width:${s.light ?? 65}%"></div></div></div><div class="m-bar-item"><span>Crowd ${Math.round(s.crowd ?? 65)}%</span><div class="m-track"><div class="m-fill" style="width:${s.crowd ?? 65}%;background:#10b981"></div></div></div><div class="m-bar-item"><span>Guard ${Math.round(s.guard ?? 65)}%</span><div class="m-track"><div class="m-fill" style="width:${s.guard ?? 65}%;background:#f59e0b"></div></div></div></div>`;
    card.onclick = () => selectRoute(i); c.appendChild(card);
  });
  $('quickNavBar').classList.remove('hidden');
}
async function onDragEnd(which, coords) {
  const q = `Pinned (${coords[1].toFixed(4)}, ${coords[0].toFixed(4)})`;
  if (which === 'origin') { state.origin = coords; $('originInput').value = q; $('clearOriginBtn').classList.remove('hidden'); } else { state.destination = coords; $('destInput').value = q; $('clearDestBtn').classList.remove('hidden'); }
  if (state.origin && state.destination) runNav(false);
  const lbl = await reverseGeocode(coords[1], coords[0]);
  if (which === 'origin') { state.originLabel = lbl; $('originInput').value = lbl; loadNearby(coords[1], coords[0]); } else { state.destLabel = lbl; $('destInput').value = lbl; }
}
async function runNav(bypass = false) {
  try {
    $('inlineSuggestions').classList.add('hidden');
    if (!$('originInput').value.trim() && !state.origin) return setStatus('Enter or pin a starting point.', true);
    if (!$('destInput').value.trim() && !state.destination) return setStatus('Enter or pin a destination.', true);
    $('findRouteBtn').disabled = true; $('findRouteBtn').textContent = 'Analyzing...'; $('routesContainer').innerHTML = ''; $('quickNavBar').classList.add('hidden'); $('skeletonLoader').classList.remove('hidden'); setStatus('');
    if (!state.origin) { const r = await searchPlaces($('originInput').value, mapCtrl.getBounds()); if (!r.length) throw new Error('Starting point not found.'); state.origin = r[0].coords; state.originLabel = r[0].label.split(',')[0]; }
    if (!state.destination) { const r = await searchPlaces($('destInput').value, mapCtrl.getBounds()); if (!r.length) throw new Error('Destination not found.'); state.destination = r[0].coords; state.destLabel = r[0].label.split(',')[0]; }
    mapCtrl.setEndpoints(state.origin, state.destination, onDragEnd);
    const data = await fetchSafeRoutes({ origin: state.origin, destination: state.destination, profile: state.profile, contextMode: state.contextMode, bypassCache: bypass });
    state.routes = data.routes || []; state.safehavens = data.map_overlays?.safe_havens || []; state.hazards = data.map_overlays?.hazards || [];
    if (data.solar_phase === 'night' && !state.autoNight && state.contextMode === 'day') { state.autoNight = true; $('segThumb').style.transform = 'translateX(48px)'; state.contextMode = 'night'; }
    $('skeletonLoader').classList.add('hidden'); recalc(); mapCtrl.renderSafeHavens(state.safehavens); mapCtrl.renderHazards(state.hazards);
    const d = data.destination_dossier || {}, aqi = d.aqi || {}, hv = d.safe_havens || [], w = d.weather || {}, dist = d.district || {};
    $('dossierTitle').textContent = state.destLabel || 'Destination'; $('dossierAqi').textContent = aqi.value != null ? `AQI ${aqi.value}` : 'N/A'; $('dossierAqiSub').textContent = `${aqi.category || 'Moderate'} · PM2.5 ${aqi.pm25 ?? '--'}`; $('miniDossierLabel').textContent = `AQI ${aqi.value ?? '--'}`;
    $('dossierHavenDist').textContent = hv.length ? `${hv[0].distance_m} m` : '> 1.5 km'; $('dossierHavenName').textContent = hv.length ? hv[0].name : 'None nearby';
    $('dossierVis').textContent = `${w.visibility_km ?? 10} km`; $('dossierWeatherSub').textContent = `${w.condition || 'Clear'} · ${w.temp_c ?? '--'}°C`;
    $('dossierDistrictScore').textContent = `${dist.safety_index ?? 74}/100`; $('dossierDistrictName').textContent = dist.name || 'Regional';
    $('havenList').innerHTML = hv.length ? hv.slice(0, 4).map(h => `<li><span>${h.name}</span><span>${h.distance_m}m</span></li>`).join('') : '<li><span>No emergency POIs within 1.5 km</span><span>--</span></li>';
  } catch (e) { $('skeletonLoader').classList.add('hidden'); setStatus(e.message || 'Route error', true); } finally { $('findRouteBtn').disabled = false; $('findRouteBtn').textContent = 'Find Safe Route'; }
}
function showStep(idx, voice = true) {
  const act = state.routes[state.selIdx] || state.routes[0]; if (!act) return;
  const steps = act.turn_steps?.length ? act.turn_steps : [{ instruction: act.name, distance_m: Math.round(act.distance_km * 1000) }];
  state.stepIdx = Math.max(0, Math.min(steps.length - 1, idx)); const st = steps[state.stepIdx], mod = (st.modifier || '').toLowerCase();
  $('navTurnIcon').style.transform = mod.includes('left') ? 'rotate(-90deg)' : (mod.includes('right') ? 'rotate(90deg)' : 'rotate(0deg)');
  $('navStepDist').textContent = st.distance_m > 0 ? `${st.distance_m} m` : 'Arrived'; $('navStepCounter').textContent = `${state.stepIdx + 1} / ${steps.length}`; $('navStepText').textContent = st.instruction;
  $('navProgressFill').style.width = `${Math.round(((state.stepIdx + 1) / steps.length) * 100)}%`;
  const frac = 1 - state.stepIdx / Math.max(1, steps.length), rem = Math.max(1, Math.round(act.duration_min * frac));
  $('hudEtaText').textContent = `${rem} min`; $('hudDistArriveText').textContent = `${(act.distance_km * frac).toFixed(1)} km · Arrive ${new Date(Date.now() + rem * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  if (st.location?.length === 2) { mapCtrl.setUserLocation(st.location[1], st.location[0], false); mapCtrl.map.flyTo([st.location[1], st.location[0]], 17, { duration: 0.6 }); }
  if (voice) speak(st.distance_m > 0 ? `In ${st.distance_m} meters, ${st.instruction}` : st.instruction);
}
function locateMe(fill = false) {
  const fb = () => { const c = mapCtrl.getCenter(); loadNearby(c.lat, c.lng); };
  if (!navigator.geolocation) return fb();
  navigator.geolocation.getCurrentPosition(async p => {
    const { latitude: lat, longitude: lon } = p.coords; mapCtrl.setUserLocation(lat, lon, true); loadNearby(lat, lon);
    if (fill || !state.origin) { state.origin = [lon, lat]; $('originInput').value = `My GPS (${lat.toFixed(4)}, ${lon.toFixed(4)})`; $('clearOriginBtn').classList.remove('hidden'); const l = await reverseGeocode(lat, lon); state.originLabel = l; $('originInput').value = l; }
  }, fb, { enableHighAccuracy: true, timeout: 4000 });
}
$('startTimerBtn').onclick = () => {
  if (state.checkTimer) { clearInterval(state.checkTimer); state.checkTimer = null; $('checkInPill').classList.add('hidden'); return; }
  state.checkSec = 15 * 60; $('checkInPill').classList.remove('hidden');
  state.checkTimer = setInterval(() => {
    state.checkSec--;
    const m = String(Math.floor(state.checkSec / 60)).padStart(2, '0'), s = String(state.checkSec % 60).padStart(2, '0');
    $('checkInTimerText').textContent = `${m}:${s}`;
    if (state.checkSec <= 0) { clearInterval(state.checkTimer); state.checkTimer = null; $('checkInPill').classList.add('hidden'); $('sosModal').classList.remove('hidden'); buzz([200, 100, 200]); }
  }, 1000);
};
$('checkInSafeBtn').onclick = () => { clearInterval(state.checkTimer); state.checkTimer = null; $('checkInPill').classList.add('hidden'); setStatus('Check-in confirmed. Stay safe!'); };
$('fakeCallBtn').onclick = () => { $('fakeCallScreen').classList.remove('hidden'); $('callStatusText').textContent = 'Calling...'; buzz([300, 200, 300, 200, 300]); };
$('acceptCallBtn').onclick = () => { state.callSec = 0; $('callStatusText').textContent = '00:00'; if (state.callTimer) clearInterval(state.callTimer); state.callTimer = setInterval(() => { state.callSec++; $('callStatusText').textContent = `00:${String(state.callSec).padStart(2, '0')}`; }, 1000); };
$('declineCallBtn').onclick = () => { if (state.callTimer) clearInterval(state.callTimer); $('fakeCallScreen').classList.add('hidden'); };
async function routeToNearestHaven() {
  const pt = state.origin || [mapCtrl.getCenter().lng, mapCtrl.getCenter().lat];
  setStatus('Locating nearest police or medical safe haven...');
  const res = await searchPlaces('police station hospital', mapCtrl.getBounds());
  if (!res.length) return setStatus('No safe haven found nearby.', true);
  if (!state.origin) { state.origin = pt; $('originInput').value = 'Current Location'; }
  state.destination = res[0].coords; state.destLabel = res[0].label.split(',')[0]; $('destInput').value = state.destLabel; $('clearDestBtn').classList.remove('hidden'); runNav(false);
}
$('nearestShelterBtn').onclick = routeToNearestHaven; $('safeHavenQuickBtn').onclick = routeToNearestHaven;
loadNearby(28.5892, 77.3625); locateMe(false); bindInput('originInput', 'clearOriginBtn', 'origin'); bindInput('destInput', 'clearDestBtn', 'destination');
$('presetChips').onclick = e => { const ch = e.target.closest('.chip'); if (!ch) return; if (ch.dataset.gps) return locateMe(true); state.destination = [+ch.dataset.lon, +ch.dataset.lat]; state.destLabel = ch.dataset.name; $('destInput').value = ch.dataset.name; $('clearDestBtn').classList.remove('hidden'); mapCtrl.setEndpoints(state.origin, state.destination, onDragEnd); if (state.origin) runNav(false); else mapCtrl.map.flyTo([+ch.dataset.lat, +ch.dataset.lon], 15); };
const prevPick = debounce(async () => { if (state.pickerTarget) { const c = mapCtrl.getCenter(); $('pickerLabel').textContent = await reverseGeocode(c.lat, c.lng); } }, 300);
mapCtrl.map.on('movestart', () => { if (state.pickerTarget) { $('pickerPin').classList.add('lifted'); $('pickerLabel').textContent = `${mapCtrl.getCenter().lat.toFixed(4)}, ${mapCtrl.getCenter().lng.toFixed(4)}`; } });
mapCtrl.map.on('moveend', () => { if (state.pickerTarget) { $('pickerPin').classList.remove('lifted'); prevPick(); } });
function openPick(t) { state.pickerTarget = t; $('pickerSub').textContent = t === 'origin' ? 'SET STARTING POINT' : 'SET DESTINATION'; $('pickerLabel').textContent = `${mapCtrl.getCenter().lat.toFixed(4)}, ${mapCtrl.getCenter().lng.toFixed(4)}`; $('bottomSheet').classList.add('hidden'); $('centerPickerOverlay').classList.remove('hidden'); prevPick(); }
function closePick() { state.pickerTarget = null; $('centerPickerOverlay').classList.add('hidden'); $('bottomSheet').classList.remove('hidden'); }
$('pickOriginBtn').onclick = () => openPick('origin'); $('pickDestBtn').onclick = () => openPick('destination'); $('cancelPickerBtn').onclick = closePick;
$('confirmPickerBtn').onclick = async () => { const c = mapCtrl.getCenter(), coords = [c.lng, c.lat], t = state.pickerTarget, q = `Pinned (${c.lat.toFixed(4)}, ${c.lng.toFixed(4)})`; closePick(); if (t === 'origin') { state.origin = coords; $('originInput').value = q; $('clearOriginBtn').classList.remove('hidden'); } else { state.destination = coords; $('destInput').value = q; $('clearDestBtn').classList.remove('hidden'); } mapCtrl.setEndpoints(state.origin, state.destination, onDragEnd); if (state.origin && state.destination) runNav(false); const l = await reverseGeocode(c.lat, c.lng); if (t === 'origin') { state.originLabel = l; $('originInput').value = l; loadNearby(c.lat, c.lng); } else { state.destLabel = l; $('destInput').value = l; } };
let dy0 = 0, h0 = 0;
$('sheetHandleZone').addEventListener('touchstart', e => { dy0 = e.touches[0].clientY; h0 = $('bottomSheet').getBoundingClientRect().height; $('bottomSheet').classList.add('dragging'); }, { passive: true });
$('sheetHandleZone').addEventListener('touchmove', e => { $('bottomSheet').style.height = `${Math.max(76, Math.min(window.innerHeight * 0.86, h0 + dy0 - e.touches[0].clientY))}px`; }, { passive: true });
$('sheetHandleZone').addEventListener('touchend', () => { $('bottomSheet').classList.remove('dragging'); const h = $('bottomSheet').getBoundingClientRect().height; $('bottomSheet').style.height = ''; setSheet(h < window.innerHeight * 0.24 ? 'collapsed' : (h > window.innerHeight * 0.64 ? 'expanded' : 'half')); });
$('sheetHandleZone').onclick = () => setSheet(state.sheet === 'collapsed' ? 'half' : (state.sheet === 'half' ? 'expanded' : 'collapsed'));
$('collapsedBar').onclick = () => { setSheet('half'); setTimeout(() => $('destInput').focus(), 120); };
$('startNavBtn').onclick = () => { if (!state.routes.length) return; $('topBar').classList.add('hidden'); $('bottomSheet').classList.add('hidden'); $('navBanner').classList.remove('hidden'); $('liveNavHud').classList.remove('hidden'); showStep(0, true); };
$('simWalkBtn').onclick = () => { if (state.sim) { clearInterval(state.sim); state.sim = null; $('simLabel').textContent = 'Demo'; return; } $('simLabel').textContent = 'Stop'; state.sim = setInterval(() => { const tot = (state.routes[state.selIdx]?.turn_steps || []).length || 1; if (state.stepIdx + 1 >= tot) { clearInterval(state.sim); state.sim = null; $('simLabel').textContent = 'Demo'; return; } showStep(state.stepIdx + 1, true); }, 2600); };
$('voiceToggleBtn').onclick = () => { state.voice = !state.voice; $('voiceOnIcon').classList.toggle('hidden', !state.voice); $('voiceOffIcon').classList.toggle('hidden', state.voice); if (!state.voice && 'speechSynthesis' in window) window.speechSynthesis.cancel(); };
$('prevStepBtn').onclick = () => showStep(state.stepIdx - 1, true); $('nextStepBtn').onclick = () => showStep(state.stepIdx + 1, true); $('hudRecenterBtn').onclick = () => showStep(state.stepIdx, false);
$('endNavBtn').onclick = () => { if (state.sim) { clearInterval(state.sim); state.sim = null; $('simLabel').textContent = 'Demo'; } if ('speechSynthesis' in window) window.speechSynthesis.cancel(); $('navBanner').classList.add('hidden'); $('liveNavHud').classList.add('hidden'); $('topBar').classList.remove('hidden'); $('bottomSheet').classList.remove('hidden'); setSheet('half'); if (state.routes.length) mapCtrl.renderRoutes(state.routes, state.selIdx, state.retLane, selectRoute); };
$('roundTripBtn').onclick = () => { state.retLane = !state.retLane; $('roundTripBtn').classList.toggle('active', state.retLane); if (state.routes.length) mapCtrl.renderRoutes(state.routes, state.selIdx, state.retLane, selectRoute); };
$('toggleStepsBtn').onclick = () => { $('toggleStepsBtn').classList.toggle('active'); $('stepsDrawer').classList.toggle('hidden'); };
$('sosOpenBtn').onclick = () => $('sosModal').classList.remove('hidden'); $('closeSosModal').onclick = () => $('sosModal').classList.add('hidden');
$('sosShareLocBtn').onclick = async () => { const p = state.origin || [77.3625, 28.5892], t = `SOS: https://maps.google.com/?q=${p[1].toFixed(5)},${p[0].toFixed(5)}`; try { if (navigator.share) await navigator.share({ title: 'SOS', text: t }); else { await navigator.clipboard.writeText(t); setStatus('SOS GPS link copied.'); } } catch (_) {} $('sosModal').classList.add('hidden'); };
$('compassBtn').onclick = () => { state.compass += 360; $('compassNeedle').style.transition = 'transform .4s'; $('compassNeedle').style.transform = `rotate(${state.compass}deg)`; if (state.routes.length) mapCtrl.renderRoutes(state.routes, state.selIdx, state.retLane, selectRoute); };
$('locateMeBtn').onclick = () => locateMe(true); $('zoomInBtn').onclick = () => mapCtrl.zoomIn(); $('zoomOutBtn').onclick = () => mapCtrl.zoomOut();
$('swapBtn').onclick = () => { state.spin += 180; $('swapBtn').style.transform = `rotate(${state.spin}deg)`; [state.origin, state.destination] = [state.destination, state.origin]; [state.originLabel, state.destLabel] = [state.destLabel, state.originLabel]; [$('originInput').value, $('destInput').value] = [$('destInput').value, $('originInput').value]; if (state.origin && state.destination) { mapCtrl.setEndpoints(state.origin, state.destination, onDragEnd); runNav(false); } };
$('routeForm').onsubmit = e => { e.preventDefault(); runNav(false); };
$('contextToggle').onclick = e => { const b = e.target.closest('.seg'); if (!b) return; state.contextMode = b.dataset.mode; $('segThumb').style.transform = `translateX(${(b.dataset.mode === 'day' ? 0 : (b.dataset.mode === 'night' ? 1 : 2)) * 48}px)`; $('contextToggle').querySelectorAll('.seg').forEach(x => x.classList.toggle('active', x === b)); recalc(); };
$('travelModeToggle').onclick = e => { const b = e.target.closest('.m-btn'); if (!b) return; $('travelModeToggle').querySelectorAll('.m-btn').forEach(x => x.classList.remove('active')); b.classList.add('active'); state.profile = b.dataset.profile; if (state.origin && state.destination) runNav(false); };
$('shareTripBtn').onclick = async () => { const b = state.routes[state.selIdx] || state.routes[0]; if (!b) return; const t = `SafeRoute (${state.contextMode.toUpperCase()}): ${b.name} (${b.duration_min} min) · Score ${b.safety_score}/100`; try { if (navigator.share) await navigator.share({ title: 'SafeRoute', text: t }); else { await navigator.clipboard.writeText(t); setStatus('Copied.'); } } catch (_) {} };
$('openDossierBtn').onclick = () => $('dossierDrawer').classList.remove('hidden'); $('closeDossierBtn').onclick = () => $('dossierDrawer').classList.add('hidden');
function exitPin() { $('reportPinToggle').classList.remove('active'); $('pinModeBanner').classList.add('hidden'); mapCtrl.setPinMode(false); }
$('reportPinToggle').onclick = () => { if (mapCtrl.pinMode) return exitPin(); $('reportPinToggle').classList.add('active'); $('pinModeBanner').classList.remove('hidden'); mapCtrl.setPinMode(true, (lat, lon) => { state.pinCoords = { lat, lon }; $('modalCoordsText').textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`; $('hazardModal').classList.remove('hidden'); exitPin(); }); };
$('cancelPinMode').onclick = exitPin; $('closeHazardModal').onclick = () => $('hazardModal').classList.add('hidden');
$('hazardForm').onsubmit = async e => { e.preventDefault(); if (!state.pinCoords) return; try { await submitHazardPin({ lat: state.pinCoords.lat, lon: state.pinCoords.lon, category: $('hazardCategory').value, description: $('hazardDesc').value }); state.hazards.push({ lat: state.pinCoords.lat, lon: state.pinCoords.lon, category: $('hazardCategory').value, description: $('hazardDesc').value }); mapCtrl.renderHazards(state.hazards); $('hazardModal').classList.add('hidden'); $('hazardDesc').value = ''; if (state.origin && state.destination) runNav(true); } catch (err) { alert(err.message || 'Save failed'); } };
