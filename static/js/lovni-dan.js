// Lovni dan za vodstvo (čista logika): sve sekcije koje love na jednoj karti, svaka svojom bojom.
// Podaci su pozicije lovaca u lovovima U TOKU (server ih vodstvu pušta, migracije 050 i 055) i keš lovova/sekcija.
import { sharingState } from './lokacija.js';

// Boje biraju se da se razlikuju međusobno i na topo, satelitskoj i terenskoj podlozi (ne zavise od teme).
export const SECTION_COLORS = ['#e6194b', '#3b6fe0', '#f58231', '#16a34a', '#911eb4', '#0891b2', '#d4a017', '#c026d3', '#7c4a1d', '#0f766e', '#65a30d', '#be185d'];

const byName = (a, b) => String(a || '').localeCompare(String(b || ''), 'bs');

// Boja sekcije je stabilna: određuje je redoslijed po reviru i nazivu, ne redoslijed učitavanja.
export function sectionColors(sekcije = [], reviri = []) {
  const revirName = new Map(reviri.map((r) => [r.id, r.naziv]));
  const sorted = [...sekcije].sort((a, b) => byName(revirName.get(a.revir_id), revirName.get(b.revir_id)) || byName(a.naziv, b.naziv) || byName(a.id, b.id));
  return new Map(sorted.map((s, i) => [s.id, SECTION_COLORS[i % SECTION_COLORS.length]]));
}

// Konveksni omotač (monotone chain) tačaka [lat, lon]; manje od 3 različite tačke vraća ono što ima.
export function convexHull(points) {
  const uniq = [...new Map(points.map((p) => [`${p[0]},${p[1]}`, p])).values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  if (uniq.length < 3) return uniq;
  const cross = (o, a, b) => (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);
  const build = (pts) => {
    const h = [];
    for (const p of pts) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); }
    h.pop();
    return h;
  };
  return [...build(uniq), ...build([...uniq].reverse())];
}

// hunts: keš lovova [{ lov, ucesnici }] (samo u toku se računaju); positions: redovi lov_pozicije;
// scopeIds: skup id-eva lovova u opsegu vodstva (supervisedHunts); vraća sekcije sa lovcima na terenu.
export function dayOverview({ ctx = {}, hunts = [], positions = [], scopeIds = null, nameOf = (id) => id, now = Date.now() } = {}) {
  const colors = sectionColors(ctx.sekcije, ctx.reviri);
  const sekcije = new Map((ctx.sekcije || []).map((s) => [s.id, s]));
  const revir = new Map((ctx.reviri || []).map((r) => [r.id, r.naziv]));
  const grupe = new Map((ctx.grupe || []).map((g) => [g.id, g]));
  const huntOf = new Map();
  for (const rec of hunts) if (rec?.lov?.status === 'u_toku' && (!scopeIds || scopeIds.has(rec.lov.id))) huntOf.set(rec.lov.id, rec);
  const out = new Map();
  const sect = (id) => {
    if (!out.has(id)) {
      const s = sekcije.get(id);
      out.set(id, { id, naziv: s?.naziv || 'Sekcija', revir: revir.get(s?.revir_id) || '', boja: colors.get(id) || SECTION_COLORS[0], lovova: 0, ucesnika: 0, aktivnih: 0, members: [], hull: [] });
    }
    return out.get(id);
  };
  for (const rec of huntOf.values()) {
    const sec = sect(rec.lov.sekcija_id);
    sec.lovova += 1;
    sec.ucesnika += (rec.ucesnici || []).length;
  }
  for (const p of positions) {
    const rec = huntOf.get(p.lov_id);
    if (!rec || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const stanje = sharingState(p.t, now);
    if (stanje === 'nema') continue;
    const sec = sect(rec.lov.sekcija_id);
    const g = rec.lov.grupa_id ? grupe.get(rec.lov.grupa_id) : null;
    sec.members.push({ id: p.korisnik_id, ime: nameOf(p.korisnik_id), lat: p.lat, lon: p.lon, t: p.t, stanje, lovId: rec.lov.id, lov: rec.lov.naziv || 'Lov',
      grupa: !rec.lov.grupa_id ? 'cijela sekcija' : g ? `grupa — grupovođa ${nameOf(g.grupovodja_id) || '—'}` : 'grupa' });
    if (stanje === 'zivo') sec.aktivnih += 1;
  }
  const sections = [...out.values()].sort((a, b) => byName(a.revir, b.revir) || byName(a.naziv, b.naziv));
  for (const s of sections) s.hull = convexHull(s.members.map((m) => [m.lat, m.lon]));
  return { sections, lovova: sections.reduce((n, s) => n + s.lovova, 0), lovaca: sections.reduce((n, s) => n + s.members.length, 0), aktivnih: sections.reduce((n, s) => n + s.aktivnih, 0) };
}

export function dayLegendText(s) {
  const lov = `${s.lovova} ${s.lovova === 1 ? 'lov' : 'lovova'}`;
  return `${lov} · ${s.members.length} na karti${s.aktivnih ? ` (${s.aktivnih} uživo)` : ''}`;
}

export function lovniDanAge(t, now = Date.now()) {
  const s = Math.round((now - t) / 1000);
  if (!Number.isFinite(s) || s < 0) return '—';
  if (s < 10) return 'upravo';
  if (s < 90) return `prije ${s} s`;
  return `prije ${Math.round(s / 60)} min`;
}
