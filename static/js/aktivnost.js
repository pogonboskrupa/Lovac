// Kad je korisnik zadnji put bio online i koju verziju ima (čista logika). Vrijeme upisuje server; ovdje samo prikaz.

import { parseVersion } from './update.js';

export const HEARTBEAT_MS = 15 * 60000;
export const ONLINE_MS = 20 * 60000; // javlja se svakih 15 min, pa 20 min znači "sada je u aplikaciji"

export function onlineText(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return 'Online: još se nije javio';
  const ms = Math.max(0, now - t);
  if (ms < ONLINE_MS) return 'Online sada';
  const min = Math.floor(ms / 60000);
  if (min < 60) return `Online prije ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `Online prije ${h} h`;
  const d = Math.floor(h / 24);
  return `Online prije ${d} ${d === 1 ? 'dan' : 'dana'}`;
}

// 'nova' = ista ili novija od zadnje objavljene, 'stara' = starija, 'nepoznata' = nije javljena.
export function versionState(userVer, latestVer) {
  const u = parseVersion(userVer);
  const l = parseVersion(latestVer);
  if (!u) return 'nepoznata';
  if (!l) return 'nova';
  for (let i = 0; i < 3; i++) if (u[i] !== l[i]) return u[i] > l[i] ? 'nova' : 'stara';
  return 'nova';
}

export function versionText(userVer, latestVer) {
  const st = versionState(userVer, latestVer);
  if (st === 'nepoznata') return 'Verzija: nije javljena';
  return `Verzija ${userVer}${st === 'stara' ? ' (starija od zadnje)' : ''}`;
}

// Zadnja objavljena verzija među svim javljenim i onom koju ima admin (nije izmišljena: samo ono što je viđeno).
export function latestKnown(rows = [], own = null) {
  let best = own;
  for (const r of rows) {
    const v = parseVersion(r.verzija);
    if (!v) continue;
    const b = parseVersion(best);
    if (!b || v[0] > b[0] || (v[0] === b[0] && (v[1] > b[1] || (v[1] === b[1] && v[2] > b[2])))) best = r.verzija;
  }
  return best;
}

export function shouldBeat(lastIso, now = Date.now(), minMs = 10 * 60000) {
  return !Number.isFinite(lastIso) || now - lastIso >= minMs;
}

// Ko smije vidjeti aktivnost drugih: SAMO korisnik kojeg je označio administrator (tabela aktivnost_pregled, migracija 060).
// Uloga se ne izvodi iz imena, a provodi je server (RLS); ovo samo odlučuje da li se uopšte traži i prikazuje.
export function canSeeActivity(me, ctx = {}) {
  if (!me?.id) return false;
  return (ctx.pregled || []).some((r) => r.korisnik_id === me.id);
}

// Jedan red za pregled članova: "Online prije 3 h · v2.1.4"; bez reda aktivnosti piše da se nije javio.
export function activityLine(row, now = Date.now()) {
  return `${onlineText(row?.zadnje_online, now)} · ${row?.verzija || 'verzija nije javljena'}`;
}
