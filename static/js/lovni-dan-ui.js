// Lovni dan: karta cijelog društva za vodstvo (telefon i računar). Svaka sekcija ima svoju boju, područje (omotač lovaca)
// i spisak sa brojevima. Pozicije se čitaju jednim skupnim upitom (po 60 lovova) svakih 20 s dok je pregled otvoren i
// stranica vidljiva; bez veze ostaje zadnje stanje sa oznakom starosti.
import { getClient, cachedProfile } from './auth.js';
import { idbAll } from './db.js';
import { connectionQuality } from './net.js';
import { cachedSekcije } from './sekcije-ui.js';
import { memberName } from './dijeljenje-ui.js';
import { supervisedHunts } from './lov-nadzor.js';
import { collectPages } from './pregled.js';
import { dayOverview, dayLegendText, lovniDanAge } from './lovni-dan.js';
import { registerBackHandler, escapeHtml, toast } from './ui.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 30000;
const CHUNK = 60;
const FRESH_OP = { zivo: 1, staro: 0.8, 'bez-signala': 0.45 };
const STATE_TEXT = { zivo: 'uživo', staro: 'staro', 'bez-signala': 'bez signala' };

export function initLovniDan(L, map) {
  const panel = $('lovni-dan');
  if (!panel) return;
  const layer = L.layerGroup();
  let open = false;
  let rows = [];
  let fetchedAt = 0;
  let failed = false;
  let timer = null;
  let overview = { sections: [], lovova: 0, lovaca: 0, aktivnih: 0 };
  const hidden = new Set();
  let fittedOnce = false;
  let busy = false;

  const compute = async () => {
    const me = cachedProfile();
    const ctx = await cachedSekcije();
    const recs = await idbAll('lovovi');
    const sup = supervisedHunts(ctx, recs, me, memberName);
    const scopeIds = new Set(sup.reviri.flatMap((r) => r.lovovi.map((l) => l.id)));
    return { ctx, recs, scopeIds };
  };

  const fetchPositions = async (ids) => {
    const sb = getClient();
    const out = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      out.push(...await collectPages((a, z) => sb.from('lov_pozicije').select('lov_id,korisnik_id,lat,lon,t').in('lov_id', part)
        .order('lov_id').order('korisnik_id').range(a, z).then(({ data, error }) => { if (error) throw error; return data || []; })));
    }
    return out;
  };

  const popupHtml = (s, m) => `<div class="lvd-popup"><b>${escapeHtml(m.ime)}</b><br><span class="lvd-tacka" style="background:${s.boja}"></span>${escapeHtml(s.naziv)}
    <br><span class="sitno">${escapeHtml(m.grupa)} · ${STATE_TEXT[m.stanje]}, ${lovniDanAge(Date.parse(m.t))}</span></div>`;

  const radius = () => { const z = map.getZoom(); return z >= 16 ? 9 : z >= 14 ? 7 : z >= 12 ? 5 : 4; };

  const drawMap = () => {
    layer.clearLayers();
    const r = radius();
    for (const s of overview.sections) {
      if (hidden.has(s.id) || !s.members.length) continue;
      const h = s.hull;
      const style = { color: s.boja, weight: 2, dashArray: '6 6', fillColor: s.boja, fillOpacity: 0.12, interactive: false };
      if (h.length >= 3) L.polygon(h, style).addTo(layer);
      else if (h.length === 2) L.polyline(h, { color: s.boja, weight: 3, dashArray: '6 6', interactive: false }).addTo(layer);
      else if (h.length === 1) L.circle(h[0], { ...style, radius: 150 }).addTo(layer);
      for (const m of s.members) {
        L.circleMarker([m.lat, m.lon], { radius: r, color: '#fff', weight: 1.5, fillColor: s.boja, fillOpacity: FRESH_OP[m.stanje] || 0.6, className: 'lvd-tacka-karta' })
          .bindPopup(() => popupHtml(s, m)).addTo(layer);
      }
      const c = L.latLngBounds(h.length ? h : s.members.map((m) => [m.lat, m.lon])).getCenter();
      L.marker(c, { interactive: false, icon: L.divIcon({ className: 'lvd-oznaka', html: `<span style="border-color:${s.boja}">${escapeHtml(s.naziv)}</span>`, iconSize: [0, 0] }) }).addTo(layer);
    }
  };

  const legendHtml = () => overview.sections.map((s) => `<li class="lvd-red${hidden.has(s.id) ? ' skriveno' : ''}" data-sid="${escapeHtml(s.id)}">
    <label class="lvd-prikaz"><input type="checkbox" ${hidden.has(s.id) ? '' : 'checked'} aria-label="Prikaži ${escapeHtml(s.naziv)}"><span class="lvd-boja" style="background:${s.boja}"></span></label>
    <button type="button" class="lvd-zum" data-akcija="zum"><b>${escapeHtml(s.naziv)}</b><span class="sitno">${escapeHtml([s.revir, dayLegendText(s)].filter(Boolean).join(' · '))}</span></button></li>`).join('');

  const renderPanel = () => {
    $('lvd-lovaca').textContent = String(overview.lovaca);
    $('lvd-lovova').textContent = String(overview.lovova);
    $('lvd-sekcija').textContent = String(overview.sections.length);
    $('lvd-lista').innerHTML = legendHtml() || '<li class="sitno">Trenutno nema lova u toku.</li>';
    const st = $('lvd-stanje');
    st.dataset.stanje = failed ? 'staro' : 'ok';
    st.textContent = !fetchedAt ? 'Učitavam pozicije…' : failed ? `Nema veze — zadnje stanje ${lovniDanAge(fetchedAt)}` : `Osvježeno ${lovniDanAge(fetchedAt)}`;
  };

  const fitAll = () => {
    const pts = overview.sections.filter((s) => !hidden.has(s.id)).flatMap((s) => s.members.map((m) => [m.lat, m.lon]));
    if (!pts.length) return;
    const wide = window.innerWidth >= 900;
    map.fitBounds(pts, { paddingTopLeft: [wide ? 380 : 24, 90], paddingBottomRight: [24, wide ? 90 : Math.round(window.innerHeight * 0.4)], maxZoom: 16, animate: false });
  };

  const rebuild = async () => {
    const { ctx, recs, scopeIds } = await compute();
    overview = dayOverview({ ctx, hunts: recs, positions: rows, scopeIds, nameOf: memberName });
    drawMap();
    renderPanel();
    return scopeIds;
  };

  const poll = async () => {
    if (!open || busy) return;
    busy = true;
    try {
      const scopeIds = await rebuild();
      if (connectionQuality() === 'nema' || !getClient()) { failed = true; renderPanel(); return; }
      try {
        rows = await fetchPositions([...scopeIds]);
        fetchedAt = Date.now(); failed = false;
      } catch (err) {
        failed = true; console.warn('lovni dan', err.message);
      }
      await rebuild();
      if (!fittedOnce && overview.lovaca) { fittedOnce = true; fitAll(); }
    } finally { busy = false; }
  };

  const start = async () => {
    if (open) return;
    open = true; fittedOnce = false; rows = []; fetchedAt = 0; failed = false;
    panel.hidden = false;
    document.body.classList.add('lovni-dan-otvoren');
    layer.addTo(map);
    document.dispatchEvent(new CustomEvent('arhiva:zatvorena', { detail: {} }));
    await poll();
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
    if (!overview.sections.length) toast('Trenutno nema lova u toku');
  };
  const stop = () => {
    if (!open) return;
    open = false;
    clearInterval(timer); timer = null;
    panel.hidden = true;
    document.body.classList.remove('lovni-dan-otvoren');
    map.removeLayer(layer);
    layer.clearLayers();
  };

  document.addEventListener('lovnidan:prikazi', start);
  $('btn-lvd-zatvori').addEventListener('click', stop);
  $('btn-lvd-sve').addEventListener('click', () => { hidden.clear(); drawMap(); renderPanel(); fitAll(); });
  $('btn-lvd-sklopi').addEventListener('click', () => {
    const sk = panel.classList.toggle('sklopljen');
    $('btn-lvd-sklopi').setAttribute('aria-expanded', String(!sk));
  });
  $('lvd-lista').addEventListener('change', (e) => {
    const sid = e.target.closest('[data-sid]')?.dataset.sid;
    if (!sid) return;
    if (e.target.checked) hidden.delete(sid); else hidden.add(sid);
    drawMap(); renderPanel();
  });
  $('lvd-lista').addEventListener('click', (e) => {
    const b = e.target.closest('[data-akcija="zum"]');
    if (!b) return;
    const s = overview.sections.find((x) => x.id === b.closest('[data-sid]').dataset.sid);
    if (!s?.members.length) return;
    hidden.delete(s.id); drawMap(); renderPanel();
    const wide = window.innerWidth >= 900;
    map.fitBounds(s.members.map((m) => [m.lat, m.lon]), { paddingTopLeft: [wide ? 380 : 24, 90], paddingBottomRight: [24, wide ? 90 : Math.round(window.innerHeight * 0.4)], maxZoom: 16, animate: false });
  });
  map.on('zoomend', () => { if (open) drawMap(); });
  document.addEventListener('visibilitychange', () => { if (open && !document.hidden) poll(); });
  registerBackHandler(() => { if (!open) return false; stop(); return true; });
  globalThis.__lovniDan = { poll, stop, rows: () => rows };
}
