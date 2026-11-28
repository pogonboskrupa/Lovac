// Novi grupovođa se može sam registrovati (čista logika): želja se pamti lokalno dok ne stigne na server, a vodstvo je
// odobrava (migracija 055, tabela `zahtjevi_grupovodje`). Aplikacija ne daje ulogu sama — samo bilježi zahtjev.

export const WISH_KEY = 'lovac.grupovodja.zahtjev';

// Želja nosi i vlasnika: telefon može biti zajednički, pa je tuđa želja ne smije poslati kao zahtjev novog naloga.
export function parseWish(raw, userId = null) {
  const id = raw && typeof raw === 'object' ? String(raw.sekcijaId || '') : '';
  if (!id) return null;
  if (userId && raw.korisnikId && raw.korisnikId !== userId) return null;
  return { sekcijaId: id, korisnikId: raw.korisnikId || null };
}

// Šta znači greška servera pri slanju zahtjeva: gotovo (već postoji), odbijeno (nema prava — ne ponavlja se),
// nema-tabele (migracija 055 nije pokrenuta — čeka), veza (ponovi kasnije).
export function classifyError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || err || '');
  if (code === '23505' || /duplicate key/i.test(msg)) return 'gotovo';
  if (['PGRST205', '42P01'].includes(code) || /Could not find the table|does not exist/i.test(msg)) return 'nema-tabele';
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) return 'odbijeno';
  return 'veza';
}

// Tekst uz korisnika na ekranu Korisnici i odobrenja.
export function requestLine(zahtjev, sekcije = [], reviri = []) {
  const s = sekcije.find((x) => x.id === zahtjev?.sekcija_id);
  if (!s) return 'Traži ulogu grupovođe';
  const r = reviri.find((x) => x.id === s.revir_id);
  return `Traži ulogu grupovođe: ${s.naziv}${r ? ` (${r.naziv})` : ''}`;
}

export const requestFor = (userId, zahtjevi = []) => zahtjevi.find((z) => z.korisnik_id === userId) || null;
