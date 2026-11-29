// Petak: automatska kopija traga kretanja zadnjih 7 dana (jednom, kad se aplikacija otvori ili već radi petkom).
import { getClient, cachedProfile } from './auth.js';
import { idbAll, idbGet } from './db.js';
import { connectionQuality } from './net.js';
import { loadJSON, saveSoft } from './storage.js';
import { cachedSekcije } from './sekcije-ui.js';
import { memberName } from './dijeljenje-ui.js';
import { shareFile } from './dijeljenje.js';
import { BUFFER_PREFIX } from './trag-red.js';
import { shouldBackup, dayKey, huntsForBackup, buildTrailBackup, trailBackupFileName } from './petak-kopija.js';
import { toast } from './ui.js';

const DONE_KEY = 'lovac.kopija.petak';
const FETCH_WAIT_MS = 20000;
const MAX_FETCH = 40;

// Bez dijaloga: Android 10+ upisuje u Preuzimanja/Lovac, preglednik preuzima fajl; stariji Android (dijeljenje traži izbor) se preskače.
function saveSilently(name, content) {
  const bridge = globalThis.AndroidShare;
  if (bridge) return bridge.sacuvaj ? bridge.sacuvaj(name, 'application/json', content) === 'preuzimanja' : false;
  shareFile(name, 'application/json', content);
  return true;
}

const waitFor = (lovId) => new Promise((resolve) => {
  const done = (e) => { if (e.detail?.lovId === lovId) { document.removeEventListener('lovtrag:preuzet', done); clearTimeout(t); resolve(); } };
  const t = setTimeout(() => { document.removeEventListener('lovtrag:preuzet', done); resolve(); }, FETCH_WAIT_MS);
  document.addEventListener('lovtrag:preuzet', done);
});

export function initPetakKopija() {
  let busy = false;

  const run = async () => {
    const now = new Date();
    if (busy || !shouldBackup(now, loadJSON(DONE_KEY, null)) || !cachedProfile()?.id) return;
    busy = true;
    try {
      const recs = huntsForBackup(await idbAll('lovovi'), now);
      if (!recs.length) { saveSoft(DONE_KEY, dayKey(now)); return; }
      const rowsByLov = new Map();
      let fetched = 0;
      let nedostaje = 0;
      for (const rec of recs) {
        let cache = await idbGet('arhiva', `trag:${rec.lov.id}`).catch(() => null);
        if (!cache?.rows?.length && connectionQuality() !== 'nema' && getClient() && fetched < MAX_FETCH) {
          fetched += 1;
          document.dispatchEvent(new CustomEvent('lovtrag:preuzmi', { detail: { lovId: rec.lov.id } }));
          await waitFor(rec.lov.id);
          cache = await idbGet('arhiva', `trag:${rec.lov.id}`).catch(() => null);
        }
        if (!cache?.rows?.length) nedostaje += 1;
        rowsByLov.set(rec.lov.id, cache?.rows || []);
      }
      // Trag nekih lovova nije stigao (nema veze): kopija se odgađa do večeri, pa se snima ono što postoji
      if (nedostaje && now.getHours() < 18) return;
      const localByLov = new Map(recs.map((r) => [r.lov.id, loadJSON(`${BUFFER_PREFIX}${r.lov.id}`, [])]));
      const ctx = await cachedSekcije();
      const backup = buildTrailBackup({ recs: recs.map((r) => ({ ...r, sekcija: r.sekcija || ctx.sekcije.find((s) => s.id === r.lov.sekcija_id) })), rowsByLov, localByLov, myId: cachedProfile().id, nameOf: memberName, now });
      if (!backup.tacaka) { saveSoft(DONE_KEY, dayKey(now)); return; }
      if (saveSilently(trailBackupFileName(now), JSON.stringify(backup))) {
        saveSoft(DONE_KEY, dayKey(now));
        toast(`Petak: kopija traga lovova (${backup.lovovi.length}) je sačuvana`);
      } else if (loadJSON('lovac.kopija.petak.obavijest', null) !== dayKey(now)) {
        saveSoft('lovac.kopija.petak.obavijest', dayKey(now));
        toast('Petak: kopiju traga treba sačuvati ručno (Postavke → Podaci → Rezervna kopija); ova verzija Androida ne dozvoljava automatsko čuvanje');
      }
    } catch (err) {
      console.warn('petak kopija', err.message);
    } finally { busy = false; }
  };

  setInterval(run, 3600000);
  setTimeout(run, 25000);
  globalThis.__petakKopija = { run };
}
