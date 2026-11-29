// Šalje trag kretanja snimljen bez signala (vidi trag-red.js) i jednom dnevno traži od servera da obriše tačke starije od 5 dana.
import { getClient, cachedProfile } from './auth.js';
import { connectionQuality, onQualityChange } from './net.js';
import { loadJSON, saveSoft } from './storage.js';
import { isNetworkFailure } from './sync.js';
import { removeSentPoints } from './lovtrag.js';
import { BUFFER_PREFIX, lovIdOfKey, orphanKeys, planFlush, isTrailRejection, trailSummaryText } from './trag-red.js';
import { toast } from './ui.js';

const CLEAN_KEY = 'lovac.tragovi.ocisceno';
const ACTIVE_KEY = 'lovac.tragovi.snimao'; // telefon koji snima trag u lovu (samo on traži čišćenje; server ga radi za sve)
const POLL_MS = 60000;

const storageKeys = () => { try { return Object.keys(localStorage).filter((k) => k.startsWith(BUFFER_PREFIX)); } catch { return []; } };
const online = () => connectionQuality() !== 'nema' && Boolean(getClient());

export function initTragRed() {
  let activeLovId = null;
  let busy = false;
  const startedAt = Date.now();

  const flushKey = async (key) => {
    const me = cachedProfile();
    const lovId = lovIdOfKey(key);
    const plan = planFlush(loadJSON(key, []));
    if (!plan.tacaka) { saveSoft(key, null); try { localStorage.removeItem(key); } catch { /* bez bafera nema šta brisati */ } return 0; }
    let poslano = 0;
    for (const chunk of plan.chunks) {
      const { error } = await getClient().from('lov_tragovi').upsert(
        chunk.map((p) => ({ lov_id: lovId, korisnik_id: me.id, t: new Date(p.t).toISOString(), lat: p.lat, lon: p.lon })),
        { onConflict: 'lov_id,korisnik_id,t', ignoreDuplicates: true });
      if (error) {
        // odbijen paket (npr. lov završen prije više od 5 dana): izbacuje se samo taj paket, ostale tačke se i dalje šalju
        if (isTrailRejection(error)) { saveSoft(key, removeSentPoints(loadJSON(key, []), chunk)); continue; }
        throw error;
      }
      saveSoft(key, removeSentPoints(loadJSON(key, []), chunk));
      poslano += chunk.length;
    }
    return poslano;
  };

  const flushAll = async () => {
    if (storageKeys().length) saveSoft(ACTIVE_KEY, Date.now());
    if (busy || !online() || !cachedProfile()?.id) return;
    busy = true;
    try {
      let ukupno = 0;
      for (const key of orphanKeys(storageKeys(), activeLovId)) {
        try { ukupno += await flushKey(key); } catch (err) { if (!isNetworkFailure(err)) console.warn('trag lova (bez signala)', err.message); break; }
      }
      if (ukupno) toast(trailSummaryText(ukupno));
    } finally { busy = false; }
  };

  const dailyClean = async (force = false) => {
    // čišćenje nije hitno: ne odmah pri pokretanju (ne miješa se u prvi krug zahtjeva)
    if (!online() || (!force && Date.now() - startedAt < 90000) || Date.now() - loadJSON(ACTIVE_KEY, 0) > 7 * 86400000 || Date.now() - loadJSON(CLEAN_KEY, 0) < 86400000) return;
    const { error } = await getClient().rpc('ocisti_stare_tragove');
    if (!error || error.code === 'PGRST202') saveSoft(CLEAN_KEY, Date.now()); // bez migracije 057 funkcije nema: ne ponavlja se stalno
  };

  const run = (force = false) => { flushAll().then(() => dailyClean(force === true)).catch(() => {}); };
  document.addEventListener('lov:aktivan', (e) => { activeLovId = e.detail?.lov?.lov?.id || null; });
  onQualityChange((q, raw) => { if (q !== 'nema' && raw !== 'nema') run(); });
  setInterval(() => run(), POLL_MS);
  setTimeout(() => run(), 10000);
  globalThis.__tragRed = { run };
}
