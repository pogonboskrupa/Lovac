// Trag kretanja u lovu bez signala (čista logika): neposlane tačke ostaju na telefonu u baferu `lovac.lovtrag.bafer.<lov>`
// do 5 dana i šalju se čim se veza vrati — i kad je lov u međuvremenu završen (migracija 057 prima do 5 dana poslije kraja).
import { pruneExpired, TRAG_ROK_MS } from './lovtrag.js';

// Server prima tačke mlađe od 5 dana (migracija 057), a jedna starija tačka odbija CIJELI paket: šalje se sa sat vremena rezerve.
export const SEND_ROK_MS = TRAG_ROK_MS - 3600000;

export const BUFFER_PREFIX = 'lovac.lovtrag.bafer.';

export const lovIdOfKey = (key) => (String(key).startsWith(BUFFER_PREFIX) ? String(key).slice(BUFFER_PREFIX.length) : null);

// Ključevi bafera svih lovova osim aktivnog (aktivni šalje uzivo-ui u svakom krugu).
export function orphanKeys(storageKeys, activeLovId = null) {
  return storageKeys.filter((k) => lovIdOfKey(k) && lovIdOfKey(k) !== activeLovId);
}

// Šta sa baferom: istekle tačke se odbacuju; prazan bafer se briše; paketi po 200.
export function planFlush(buffer, now = Date.now(), size = 200) {
  const keep = pruneExpired(Array.isArray(buffer) ? buffer : [], now, SEND_ROK_MS);
  const chunks = [];
  for (let i = 0; i < keep.length; i += size) chunks.push(keep.slice(i, i + size));
  return { tacaka: keep.length, chunks };
}

// Odbijanje servera (RLS/prava) se ne ponavlja zauvijek: lov je završen prije više od 5 dana ili lovac nije učesnik.
export const isTrailRejection = (err) => Boolean(err) && (err.code === '42501' || /row-level security|permission denied/i.test(String(err.message || '')));

export function trailSummaryText(n) {
  return `Trag iz perioda bez signala je poslan na server (${n} ${n === 1 ? 'tačka' : 'tačaka'})`;
}
