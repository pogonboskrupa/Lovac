// Slanje zahtjeva za ulogu grupovođe poslije registracije (offline-first: želja čeka lokalno dok ne stigne).
import { getClient, cachedProfile } from './auth.js';
import { loadJSON, saveSoft } from './storage.js';
import { connectionQuality } from './net.js';
import { WISH_KEY, parseWish, classifyError } from './grupovodja-zahtjev.js';

let busy = false;

export function rememberGroupLeaderWish(sekcijaId) {
  saveSoft(WISH_KEY, sekcijaId ? { sekcijaId: String(sekcijaId), korisnikId: cachedProfile()?.id || null } : null);
}

export async function flushGroupLeaderWish() {
  const wish = parseWish(loadJSON(WISH_KEY, null), cachedProfile()?.id);
  if (!wish || busy || connectionQuality() === 'nema' || !getClient()) return false;
  busy = true;
  try {
    const { error } = await getClient().from('zahtjevi_grupovodje').insert({ sekcija_id: wish.sekcijaId });
    const kind = error ? classifyError(error) : 'gotovo';
    if (kind === 'gotovo' || kind === 'odbijeno') saveSoft(WISH_KEY, null);
    return kind === 'gotovo';
  } catch {
    return false;
  } finally {
    busy = false;
  }
}

export function initGroupLeaderWish() {
  setTimeout(() => { flushGroupLeaderWish(); }, 12000);
  setInterval(() => { if (parseWish(loadJSON(WISH_KEY, null), cachedProfile()?.id)) flushGroupLeaderWish(); }, 120000);
}
