// Javlja serveru da je korisnik online i koju verziju ima (admin to vidi u Korisnici i odobrenja).
// Rijetko (najviše jednom u 10 min) i samo kad ima veze, da ne troši besplatni server.

import { getClient, cachedProfile } from './auth.js';
import { connectionQuality } from './net.js';
import { HEARTBEAT_MS, shouldBeat } from './aktivnost.js';

const KEY = 'lovac.aktivnost.zadnje';
let nemaTabele = false;

function lastBeat() {
  try { return Number(localStorage.getItem(KEY)) || NaN; } catch { return NaN; }
}

export async function beat({ force = false } = {}) {
  const me = cachedProfile();
  const sb = getClient();
  if (!me?.id || !sb || nemaTabele || (!force && connectionQuality() === 'nema')) return false; // izričit poziv (force) ne čeka ocjenu veze: zahtjev ima vlastiti rok
  if (!force && !shouldBeat(lastBeat())) return false;
  try {
    const { error } = await sb.from('aktivnost').upsert(
      { korisnik_id: me.id, verzija: globalThis.APP_VER || null, platforma: globalThis.AndroidGps ? 'apk' : 'web' },
      { onConflict: 'korisnik_id' },
    );
    if (error) {
      if (/PGRST205|42P01|does not exist|schema cache/i.test(`${error.code} ${error.message}`)) nemaTabele = true;
      return false;
    }
    localStorage.setItem(KEY, String(Date.now()));
    return true;
  } catch { return false; }
}

// Redovi oznaka "smije vidjeti zadnje prijave": administrator vidi sve, ostali samo svoj red; bez tabele (060) ili veze null (pozivalac zadržava ranije stanje).
export async function loadViewFlags() {
  const sb = getClient();
  if (!sb) return null;
  try {
    const { data, error } = await sb.from('aktivnost_pregled').select('*');
    return error ? null : (data || []);
  } catch { return null; }
}

export function initAktivnost() {
  setTimeout(() => beat(), 15000);
  setInterval(() => beat(), HEARTBEAT_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') beat(); });
  globalThis.__aktivnost = { beat };
}
