// Uvoz korisnika iz tabele (Google Sheets / Excel, zalijepljeno ili CSV): čista logika bez DOM-a i mreže.
// Kolone: IME, PREZIME, ŠIFRA (PIN, prazno = generiše se), ULOGA, REVIR, SEKCIJA, GRUPA (ime grupovođe), NADIMAK / BROJ ČLANA.
// Uloga se nikad ne izvodi iz imena: dolazi isključivo iz kolone ULOGA.

import { normalizeText } from './pretraga.js';
import { syntheticEmail, validateName, validateNadimak, validatePin } from './auth.js';
import { ULOGA_LOVOCUVAR, ULOGA_LOVOVODJA_DRUSTVA, ULOGA_PREDSJEDNIK } from './hijerarhija.js';

export const KOLONE = ['ime', 'prezime', 'sifra', 'uloga', 'revir', 'sekcija', 'grupa', 'nadimak'];
export const KOLONE_NASLOVI = ['IME', 'PREZIME', 'ŠIFRA', 'ULOGA', 'REVIR', 'SEKCIJA', 'GRUPA', 'NADIMAK / BROJ ČLANA'];

// Nazivi kolona koje prepoznajemo u zaglavlju (bez dijakritika, malim slovima).
const ALIJASI = {
  ime: ['ime'], prezime: ['prezime'], sifra: ['sifra', 'pin', 'lozinka'], uloga: ['uloga'], revir: ['revir'],
  sekcija: ['sekcija'], grupa: ['grupa', 'grupovodja', 'grupa grupovodja'], nadimak: ['nadimak', 'broj clana', 'nadimak broj clana', 'nadimak / broj clana', 'nadimak/broj clana'],
};

// normalizeText pretvara đ u d, pa se i "dj" svodi na d: "Đurić", "Djuric" i "Grupovođa", "Grupovodja" su isto. Isto vrijedi za ključeve ispod.
const norm = (s) => normalizeText(s).replace(/dj/g, 'd').replace(/\s+/g, ' ').trim();
const ULOGE = new Map([
  ['', 'clan'], ['lovac', 'clan'], ['clan', 'clan'],
  ['grupovodja', 'grupovodja_grupe'], ['grupovodja grupe', 'grupovodja_grupe'],
  ['lovovodja sekcije', 'lovovodja_sekcije'], ['vodja sekcije', 'lovovodja_sekcije'],
  ['lovovodja revira', 'lovovodja_revira'], ['vodja revira', 'lovovodja_revira'],
  ['lovovodja udruzenja', ULOGA_LOVOVODJA_DRUSTVA], ['lovovodja drustva', ULOGA_LOVOVODJA_DRUSTVA],
  ['lovocuvar', ULOGA_LOVOCUVAR], ['lovocuvar udruzenja', ULOGA_LOVOCUVAR], ['lovocuvar drustva', ULOGA_LOVOCUVAR],
  ['predsjednik', ULOGA_PREDSJEDNIK],
].map(([k, v]) => [norm(k), v]));

export const ULOGA_TEKST = {
  clan: 'Lovac', grupovodja_grupe: 'Grupovođa', lovovodja_sekcije: 'Lovovođa sekcije', lovovodja_revira: 'Lovovođa revira',
  [ULOGA_LOVOVODJA_DRUSTVA]: 'Lovovođa udruženja', [ULOGA_LOVOCUVAR]: 'Lovočuvar', [ULOGA_PREDSJEDNIK]: 'Predsjednik',
};

// Redoslijed izvršavanja: vodstvo prije grupovođa, grupovođe prije lovaca (lovac ulazi u grupu čiji grupovođa već postoji).
const FAZA = { [ULOGA_PREDSJEDNIK]: 1, [ULOGA_LOVOCUVAR]: 1, [ULOGA_LOVOVODJA_DRUSTVA]: 1, lovovodja_revira: 2, lovovodja_sekcije: 3, grupovodja_grupe: 4, clan: 5 };

const MAX = { [ULOGA_PREDSJEDNIK]: 1, [ULOGA_LOVOCUVAR]: 2, [ULOGA_LOVOVODJA_DRUSTVA]: 1 };

// Čita CSV / TSV: razdjelnik se pogađa iz prvog reda (tab iz Sheets-a, ; iz Excela, , iz CSV-a), navodnici i prelomi u ćeliji su podržani.
export function parseTable(text) {
  const src = String(text ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const prvi = src.split('\n').find((l) => l.trim()) || '';
  const sep = [['\t', (prvi.match(/\t/g) || []).length], [';', (prvi.match(/;/g) || []).length], [',', (prvi.match(/,/g) || []).length]]
    .sort((a, b) => b[1] - a[1])[0];
  const delim = sep[1] ? sep[0] : '\t';
  const rows = [];
  let row = []; let cell = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && !cell) q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

// Zaglavlje se prepoznaje po nazivima kolona; bez zaglavlja važi redoslijed A–H (IME, PREZIME, ŠIFRA, ULOGA, REVIR, SEKCIJA, GRUPA, NADIMAK).
export function mapRows(table) {
  if (!table.length) return { redovi: [], zaglavlje: false };
  const prvi = table[0].map(norm);
  const idx = {};
  for (const [kljuc, alijasi] of Object.entries(ALIJASI)) {
    const i = prvi.findIndex((c) => alijasi.map(norm).includes(c));
    if (i >= 0) idx[kljuc] = i;
  }
  const zaglavlje = idx.ime !== undefined && idx.prezime !== undefined;
  const mapa = zaglavlje ? idx : Object.fromEntries(KOLONE.map((k, i) => [k, i]));
  const data = zaglavlje ? table.slice(1) : table;
  const redovi = data.map((r, i) => ({
    red: i + (zaglavlje ? 2 : 1),
    ...Object.fromEntries(KOLONE.map((k) => [k, mapa[k] !== undefined ? (r[mapa[k]] || '').trim() : ''])),
  }));
  return { redovi, zaglavlje };
}

export function parseRole(text) {
  return ULOGE.get(norm(text)) ?? null;
}

// Nasumičan PIN od 6 cifara (server traži 6–8). Bez ponavljanja iste cifre i jednostavnog niza.
export function generatePin(rand = (n) => { const a = new Uint32Array(1); globalThis.crypto.getRandomValues(a); return a[0] % n; }) {
  for (;;) {
    const pin = Array.from({ length: 6 }, () => rand(10)).join('');
    if (!/^(\d)\1{5}$/.test(pin) && pin !== '123456' && pin !== '654321') return pin;
  }
}

const fullName = (r) => `${r.ime} ${r.prezime}`;
const emailOf = (r) => { try { return syntheticEmail(r.ime, r.prezime, r.nadimak); } catch { return ''; } };

// ctx: { reviri, sekcije, grupe, drustvoUloge, revirVodje }, postoje: Set internih emailova koji već postoje, imeOf(id) = ime i prezime.
// Vraća { redovi: [{ ...red, uloga, ulogaId, revirId, sekcijaId, grupaKljuc, greske[], upozorenja[], faza }], ok, greske, preskoceno }.
export function planImport(redovi, ctx = {}, postoje = new Set(), imeOf = () => '') {
  const reviri = (ctx.reviri || []).filter((r) => r.aktivno !== false);
  const sekcije = (ctx.sekcije || []).filter((s) => s.aktivno !== false);
  const revirPoImenu = (t) => reviri.find((r) => norm(r.naziv) === norm(t));
  const sekcijaPoImenu = (t, revirId) => sekcije.filter((s) => norm(s.naziv) === norm(t) && (!revirId || s.revir_id === revirId));
  const vecUDatoteci = new Set();
  const zauzeto = { drustvo: {}, revir: new Set(), sekcija: new Set() };
  for (const u of ctx.drustvoUloge || []) zauzeto.drustvo[u.uloga] = (zauzeto.drustvo[u.uloga] || 0) + 1;
  const vodeRevir = new Set((ctx.revirVodje || []).map((v) => v.revir_id));
  const vodeSekciju = new Set(sekcije.filter((s) => s.grupovodja_id).map((s) => s.id));

  const plan = redovi.map((r) => {
    const greske = []; const upozorenja = [];
    const e = validateName(r.ime) || validateName(r.prezime);
    if (e) greske.push(`ime i prezime: ${e.toLowerCase()}`);
    const en = validateNadimak(r.nadimak);
    if (en) greske.push(en);
    if (r.sifra && validatePin(r.sifra)) greske.push('šifra mora imati 6 do 8 cifara (ili ostavi prazno)');
    const ulogaId = parseRole(r.uloga);
    if (ulogaId === null) greske.push(`nepoznata uloga "${r.uloga}"`);
    const revir = r.revir ? revirPoImenu(r.revir) : null;
    if (!r.revir) greske.push('revir je obavezan'); else if (!revir) greske.push(`revir "${r.revir}" ne postoji`);
    let sekcija = null;
    if (!r.sekcija) greske.push('sekcija je obavezna (nalog mora biti u nekoj sekciji)');
    else if (revir) {
      const m = sekcijaPoImenu(r.sekcija, revir.id);
      if (m.length === 1) [sekcija] = m; else greske.push(`sekcija "${r.sekcija}" ne postoji u reviru ${revir.naziv}`);
    }
    const email = emailOf(r);
    if (email) {
      if (postoje.has(email)) greske.push('već postoji nalog sa istim imenom (dodaj nadimak ili broj člana ako je drugi lovac)');
      else if (vecUDatoteci.has(email)) greske.push('duplikat u tabeli (isto ime, prezime i nadimak)');
      vecUDatoteci.add(email);
    }
    // Pravila uloga: ne smije se prepisati postojeće vodstvo, a mjesta su ograničena
    if (ulogaId in MAX) {
      const ima = (zauzeto.drustvo[ulogaId] || 0);
      if (ima >= MAX[ulogaId]) greske.push(`${ULOGA_TEKST[ulogaId]}: mjesto je popunjeno — prvo skini postojećeg u Struktura LD Grmeč`);
      else zauzeto.drustvo[ulogaId] = ima + 1;
    }
    if (ulogaId === 'lovovodja_revira' && revir) {
      if (vodeRevir.has(revir.id) || zauzeto.revir.has(revir.id)) greske.push(`revir ${revir.naziv} već ima lovovođu`);
      else zauzeto.revir.add(revir.id);
    }
    if (ulogaId === 'lovovodja_sekcije' && sekcija) {
      if (vodeSekciju.has(sekcija.id) || zauzeto.sekcija.has(sekcija.id)) greske.push(`sekcija ${sekcija.naziv} već ima lovovođu`);
      else zauzeto.sekcija.add(sekcija.id);
    }
    if (!r.sifra) upozorenja.push('PIN će biti generisan');
    return { ...r, ulogaId, revirId: revir?.id || null, sekcijaId: sekcija?.id || null, email, greske, upozorenja, faza: FAZA[ulogaId] || 5 };
  });

  // Grupa: ime grupovođe te sekcije — iz iste tabele (red sa ulogom Grupovođa) ili već postojeće grupe
  const grupovodje = new Map(); // `${sekcijaId}|${ime}` → { izTabele: red } ili { postojeca: grupaId }
  for (const g of ctx.grupe || []) {
    const ime = imeOf(g.grupovodja_id);
    if (ime) grupovodje.set(`${g.sekcija_id}|${norm(ime)}`, { postojeca: g.id });
  }
  for (const p of plan) if (p.ulogaId === 'grupovodja_grupe' && p.sekcijaId && !p.greske.length) grupovodje.set(`${p.sekcijaId}|${norm(fullName(p))}`, { izTabele: p.red });
  for (const p of plan) {
    if (p.ulogaId === 'grupovodja_grupe') {
      if (p.grupa && norm(p.grupa) !== norm(fullName(p))) p.upozorenja.push('kolona GRUPA se kod grupovođe ignoriše (grupu vodi on sam)');
      p.grupaKljuc = p.sekcijaId ? `${p.sekcijaId}|${norm(fullName(p))}` : null;
    } else if (p.grupa) {
      if (!p.sekcijaId) continue;
      const k = `${p.sekcijaId}|${norm(p.grupa)}`;
      if (!grupovodje.has(k)) p.greske.push(`grupa "${p.grupa}": nema grupovođe sa tim imenom u sekciji ${p.sekcija} (upiši ime i prezime grupovođe)`);
      else p.grupaKljuc = k;
      if (p.ulogaId !== 'clan') p.upozorenja.push('uloga vodstva sa grupom: lovac se dodaje u grupu poslije dodjele uloge');
    }
  }
  // grupovođa čiji red ima grešku povlači sve lovce u njegovu grupu
  for (const p of plan) {
    if (p.grupa && p.ulogaId !== 'grupovodja_grupe' && p.grupaKljuc && !p.greske.length) {
      const v = grupovodje.get(p.grupaKljuc);
      if (v?.izTabele && plan.find((x) => x.red === v.izTabele)?.greske.length) p.greske.push('grupovođa te grupe ima grešku u tabeli');
    }
  }
  const ok = plan.filter((p) => !p.greske.length);
  return { redovi: plan, ok, greske: plan.filter((p) => p.greske.length), ukupno: plan.length };
}

// Redoslijed izvršavanja (stabilan unutar faze, po redu u tabeli).
export function executionOrder(ok) {
  return [...ok].sort((a, b) => a.faza - b.faza || a.red - b.red);
}

export function resultColumns() {
  return [
    { key: 'ime', label: 'Ime' }, { key: 'prezime', label: 'Prezime' }, { key: 'nadimak', label: 'Nadimak / broj člana' },
    { key: 'pin', label: 'PIN' }, { key: 'uloga', label: 'Uloga' }, { key: 'revir', label: 'Revir' }, { key: 'sekcija', label: 'Sekcija' },
    { key: 'grupa', label: 'Grupa' }, { key: 'status', label: 'Status' },
  ];
}

// Bosanski izvještaj poslije uvoza.
export function summaryText({ napravljeno = 0, djelimicno = 0, preskoceno = 0, greske = 0 }) {
  const dijelovi = [`napravljeno ${napravljeno}`];
  if (djelimicno) dijelovi.push(`bez uloge ili grupe ${djelimicno}`);
  if (preskoceno) dijelovi.push(`preskočeno ${preskoceno}`);
  if (greske) dijelovi.push(`greške ${greske}`);
  return dijelovi.join(' · ');
}

export const TEMPLATE_CSV_HEADER = KOLONE_NASLOVI;

const jeMreza = (m) => /failed to fetch|network|timeout|abort|load failed/i.test(String(m));
const jeDuplikat = (m) => /already|postoji|duplicate|23505|registered/i.test(String(m));

// Izvršava plan red po red. deps: { provision({ime,prezime,nadimak,pin,sekcijaId}) → {id}, assign(uloga,{userId,sekcijaId}),
// findGroup(sekcijaId,userId) → grupaId, toGroup(sekcijaId,userId,grupaId), pause() }. `postojece`: Map grupaKljuc → id grupe koja već postoji.
// Poslije tri uzastopne mrežne greške staje (nema smisla nastaviti bez veze). Nalog se nikad ne briše: greška uloge/grupe se samo javi.
export async function runImport(ordered, deps, { postojece = new Map(), onProgress = () => {}, stop = () => false } = {}) {
  const grupe = new Map(postojece);
  const rezultati = [];
  let mrezne = 0;
  for (const p of ordered) {
    if (stop()) break;
    const pin = p.sifra || generatePin();
    const r = { red: p.red, ime: p.ime, prezime: p.prezime, nadimak: p.nadimak, pin, uloga: ULOGA_TEKST[p.ulogaId] || '', revir: p.revir, sekcija: p.sekcija, grupa: p.grupa, status: 'napravljen' };
    try {
      const u = await deps.provision({ ime: p.ime, prezime: p.prezime, nadimak: p.nadimak, pin, sekcijaId: p.sekcijaId });
      mrezne = 0;
      const upozorenja = [];
      if (p.ulogaId !== 'clan') {
        try {
          await deps.assign(p.ulogaId, { userId: u.id, sekcijaId: p.sekcijaId });
          if (p.ulogaId === 'grupovodja_grupe') {
            const gid = await deps.findGroup(p.sekcijaId, u.id);
            if (gid && p.grupaKljuc) grupe.set(p.grupaKljuc, gid);
          }
        } catch (e) { upozorenja.push(`uloga nije postavljena (${e.message})`); }
      }
      if (p.ulogaId !== 'grupovodja_grupe' && p.grupaKljuc) {
        const gid = grupe.get(p.grupaKljuc);
        if (!gid) upozorenja.push('grupa nije pronađena');
        else {
          try { await deps.toGroup(p.sekcijaId, u.id, gid); } catch (e) { upozorenja.push(`nije dodan u grupu (${e.message})`); }
        }
      }
      if (upozorenja.length) { r.status = `napravljen, ali: ${upozorenja.join('; ')}`; r.djelimicno = true; }
    } catch (e) {
      r.pin = '';
      if (jeDuplikat(e.message)) { r.status = 'preskočen: nalog već postoji'; r.preskoceno = true; mrezne = 0; }
      else { r.status = `greška: ${e.message}`; r.greska = true; mrezne = jeMreza(e.message) ? mrezne + 1 : 0; }
    }
    rezultati.push(r);
    onProgress(rezultati.length, ordered.length, r);
    if (mrezne >= 3) break;
    if (deps.pause) await deps.pause();
  }
  return { rezultati, prekinuto: rezultati.length < ordered.length };
}
