// Podsjetnici za lov: zakazivanje (Android: sistemski alarmi, rade i kad je app ugašena; inače obavijest dok je app otvorena).
import { cachedProfile } from './auth.js';
import { loadJSON, saveSoft } from './storage.js';
import { idbAll } from './db.js';
import { cachedSekcije } from './sekcije-ui.js';
import { ODAZIV_KEY } from './odaziv.js';
import { toast } from './ui.js';
import { PODSJETNIK_KEY, PODSJETNIK_JAVLJENO_KEY, remindersEnabled, buildReminders, dueNow } from './podsjetnik.js';

const CHECK_MS = 60000;
const FALLBACK_WINDOW_MS = 15 * 60000;

export function initPodsjetnik() {
  let lastNative = null;

  const compute = async (from) => {
    const me = cachedProfile();
    if (!me?.id || !remindersEnabled(loadJSON(PODSJETNIK_KEY, null))) return [];
    const [recs, ctx] = await Promise.all([idbAll('lovovi').catch(() => []), cachedSekcije().catch(() => ({}))]);
    return buildReminders(recs, { myId: me.id, clanovi: ctx.clanovi || [], odgovori: loadJSON(ODAZIV_KEY, {}), from });
  };

  const sync = async () => {
    try {
      const native = globalThis.AndroidNotif?.zakazi;
      if (native) {
        const list = await compute(Date.now());
        const json = JSON.stringify(list.map(({ id, kada, naslov, tekst }) => ({ id, kada, naslov, tekst })));
        if (json !== lastNative) { globalThis.AndroidNotif.zakazi(json); lastNative = json; }
        return;
      }
      const now = Date.now();
      const due = dueNow(await compute(now - FALLBACK_WINDOW_MS), loadJSON(PODSJETNIK_JAVLJENO_KEY, []), now);
      if (!due.length) return;
      saveSoft(PODSJETNIK_JAVLJENO_KEY, [...loadJSON(PODSJETNIK_JAVLJENO_KEY, []), ...due.map((x) => x.kljuc)].slice(-100));
      for (const x of due) {
        toast(`${x.naslov} — ${x.tekst}`, 8000);
        if (globalThis.AndroidNotif?.poruka) globalThis.AndroidNotif.poruka(x.naslov, x.tekst, 1);
      }
    } catch (err) {
      console.warn('podsjetnici', err.message);
    }
  };

  // Prekidač u Postavke → Podaci
  const sw = document.getElementById('podsjetnici-lov');
  if (sw) {
    sw.checked = remindersEnabled(loadJSON(PODSJETNIK_KEY, null));
    sw.addEventListener('change', () => {
      saveSoft(PODSJETNIK_KEY, { on: sw.checked });
      toast(sw.checked ? 'Podsjetnici za lov su uključeni' : 'Podsjetnici za lov su isključeni');
      sync();
    });
  }
  for (const ev of ['lovovi:preuzeti', 'lovovi:promjena', 'odaziv:poslan', 'sekcije:promjena']) document.addEventListener(ev, () => { sync(); });
  setTimeout(sync, 8000);
  setInterval(sync, CHECK_MS);
  globalThis.__podsjetnik = { sync }; // e2e testovi
}

export function clearReminders() {
  try { globalThis.AndroidNotif?.zakazi?.('[]'); } catch { /* nije bitno */ }
}
