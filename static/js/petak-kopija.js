// Petkom kopija traga kretanja u lovu (čista logika). Server čuva tačke najviše 5 dana (migracija 057), pa se petkom, prije nego
// što najstariji tragovi nestanu, na telefon (Preuzimanja/Lovac) ili računar (download) snima kopija lovova zadnjih 7 dana.
import { groupTrails, withLocalPoints } from './lovtrag.js';

export const TRAIL_BACKUP_FORMAT = 'lovac-tragovi-kopija';
export const BACKUP_DAYS = 7;
export const MAX_BACKUP_HUNTS = 150;

export const isBackupDay = (date = new Date()) => date.getDay() === 5; // petak po satu telefona

export const dayKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const shouldBackup = (date, lastDone) => isBackupDay(date) && lastDone !== dayKey(date);

// Lovovi zadnjih 7 dana (u toku ili završeni) iz keša lovova, najnoviji prvi.
export function huntsForBackup(recs = [], today = new Date()) {
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - BACKUP_DAYS);
  return recs.filter((r) => r?.lov && ['u_toku', 'zavrsen'].includes(r.lov.status) && r.lov.datum && new Date(`${r.lov.datum}T12:00:00`) >= from)
    .sort((a, b) => String(b.lov.datum).localeCompare(String(a.lov.datum)) || String(a.lov.id).localeCompare(String(b.lov.id)))
    .slice(0, MAX_BACKUP_HUNTS);
}

const r5 = (v) => Math.round(v * 1e5) / 1e5;

// rowsByLov: Map lovId → redovi traga (keš/server); localByLov: Map lovId → moje neposlane tačke; vraća objekat kopije.
export function buildTrailBackup({ recs, rowsByLov, localByLov = new Map(), myId, nameOf = (id) => id, now = new Date() }) {
  const lovovi = recs.map((rec) => {
    const rows = withLocalPoints(rowsByLov.get(rec.lov.id) || [], localByLov.get(rec.lov.id) || [], myId);
    return {
      id: rec.lov.id, naziv: rec.lov.naziv || 'Lov', datum: rec.lov.datum, status: rec.lov.status, sekcija: rec.sekcija?.naziv || '', revir: rec.revir?.naziv || '',
      tragovi: groupTrails(rows).map((tr) => ({ lovac: tr.id, ime: nameOf(tr.id), metara: Math.round(tr.duzina), tacke: tr.tacke.map((p) => [r5(p.lat), r5(p.lon), Math.round(p.t / 1000)]) })),
    };
  });
  const tacaka = lovovi.reduce((n, l) => n + l.tragovi.reduce((m, t) => m + t.tacke.length, 0), 0);
  return { format: TRAIL_BACKUP_FORMAT, verzija: 1, napravljeno: now.toISOString(), napomena: 'Tačke: [lat, lon, vrijeme u sekundama]. Server čuva tragove najviše 5 dana. Ne zamjenjuje službeni lovački dnevnik.', lovovi, tacaka };
}

export const trailBackupFileName = (date = new Date()) => `lovac-tragovi-${dayKey(date)}.json`;
