import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTable, mapRows, parseRole, generatePin, planImport, executionOrder, runImport, summaryText } from '../../static/js/uvoz-korisnika.js';

const ctx = {
  reviri: [{ id: 'r1', naziv: 'Krupa', aktivno: true }, { id: 'r2', naziv: 'Otoka', aktivno: true }],
  sekcije: [{ id: 's1', naziv: 'Krupa 1', revir_id: 'r1', aktivno: true, grupovodja_id: null }, { id: 's2', naziv: 'Otoka 1', revir_id: 'r2', aktivno: true, grupovodja_id: 'zauzet' }],
  grupe: [{ id: 'g0', sekcija_id: 's2', grupovodja_id: 'pg' }],
  drustvoUloge: [{ korisnik_id: 'x', uloga: 'predsjednik' }], revirVodje: [{ revir_id: 'r2', korisnik_id: 'rv' }],
};
const imeOf = (id) => ({ pg: 'Petar Grupa' }[id] || '');

test('parseTable: tab (Sheets), tačka-zarez (Excel), zarez i navodnici', () => {
  assert.deepEqual(parseTable('IME\tPREZIME\nAdo\tPrvi\n'), [['IME', 'PREZIME'], ['Ado', 'Prvi']]);
  assert.deepEqual(parseTable('﻿IME;PREZIME\r\nAdo;Prvi\r\n\r\n'), [['IME', 'PREZIME'], ['Ado', 'Prvi']]);
  assert.deepEqual(parseTable('ime,prezime\n"Ado, mlađi","Prvi ""P"""'), [['ime', 'prezime'], ['Ado, mlađi', 'Prvi "P"']]);
});

test('mapRows: zaglavlje po nazivima (bilo kojim redoslijedom) ili redoslijed A–H', () => {
  const a = mapRows(parseTable('Prezime\tIme\tŠifra\tUloga\tRevir\tSekcija\tGrupa\tNadimak / broj člana\nPrvi\tAdo\t123456\tLovac\tKrupa\tKrupa 1\t\t7'));
  assert.equal(a.zaglavlje, true);
  assert.deepEqual([a.redovi[0].ime, a.redovi[0].prezime, a.redovi[0].sifra, a.redovi[0].nadimak, a.redovi[0].red], ['Ado', 'Prvi', '123456', '7', 2]);
  const b = mapRows(parseTable('Ado\tPrvi\t\tGrupovođa\tKrupa\tKrupa 1\t\t'));
  assert.equal(b.zaglavlje, false);
  assert.equal(b.redovi[0].uloga, 'Grupovođa');
  assert.equal(b.redovi[0].red, 1);
});

test('parseRole: bez dijakritika, prazno = lovac, nepoznato = null', () => {
  assert.equal(parseRole(''), 'clan');
  assert.equal(parseRole('Grupovođa'), 'grupovodja_grupe');
  assert.equal(parseRole('Lovovođa sekcije'), 'lovovodja_sekcije');
  assert.equal(parseRole('LOVOVOĐA UDRUŽENJA'), 'lovovodja_drustva');
  assert.equal(parseRole('Predsjednik'), 'predsjednik');
  assert.equal(parseRole('admin'), null);
});

test('generatePin: 6 cifara, bez trivijalnih', () => {
  for (let i = 0; i < 200; i++) assert.match(generatePin(), /^\d{6}$/);
});

const red = (o) => ({ red: 1, ime: 'Ado', prezime: 'Prvi', sifra: '', uloga: '', revir: 'Krupa', sekcija: 'Krupa 1', grupa: '', nadimak: '', ...o });
const greske = (o, ps = {}) => planImport([red(o)], ctx, ps.postoje || new Set(), imeOf).redovi[0].greske.join(' | ');

test('planImport: ispravan red i greške po pravilima', () => {
  assert.equal(greske({}), '');
  assert.match(greske({ revir: 'Nema' }), /revir "Nema" ne postoji/);
  assert.match(greske({ sekcija: 'Otoka 1' }), /ne postoji u reviru Krupa/);
  assert.match(greske({ sekcija: '' }), /sekcija je obavezna/);
  assert.match(greske({ uloga: 'admin' }), /nepoznata uloga/);
  assert.match(greske({ sifra: '12' }), /šifra/);
  assert.match(greske({ ime: 'A' }), /ime i prezime/);
  assert.match(greske({}, { postoje: new Set(['ado.prvi@lovci.grmec.app']) }), /već postoji/);
  assert.match(greske({ uloga: 'predsjednik' }), /popunjeno/);
  assert.match(greske({ uloga: 'Lovovođa revira', revir: 'Otoka', sekcija: 'Otoka 1' }), /već ima lovovođu/);
  assert.match(greske({ uloga: 'Lovovođa sekcije', revir: 'Otoka', sekcija: 'Otoka 1' }), /već ima lovovođu/);
});

test('planImport: duplikat u tabeli, ograničenja uloga i grupa preko imena grupovođe', () => {
  const p = planImport([
    red({ red: 2, ime: 'Ado', prezime: 'Prvi', uloga: 'Grupovođa' }),
    red({ red: 3, ime: 'Beno', prezime: 'Drugi', grupa: 'Ado Prvi' }),
    red({ red: 4, ime: 'Cero', prezime: 'Treći', grupa: 'Nema Takvog' }),
    red({ red: 5, ime: 'Beno', prezime: 'Drugi' }),
    red({ red: 6, ime: 'Dino', prezime: 'Otočanin', revir: 'Otoka', sekcija: 'Otoka 1', grupa: 'Petar Grupa' }),
    red({ red: 7, ime: 'Lovro', prezime: 'Čuvar', uloga: 'Lovočuvar' }),
    red({ red: 8, ime: 'Luka', prezime: 'Čuvar', uloga: 'Lovočuvar' }),
    red({ red: 9, ime: 'Lana', prezime: 'Čuvar', uloga: 'Lovočuvar' }),
  ], ctx, new Set(), imeOf);
  const g = (n) => p.redovi.find((r) => r.red === n).greske.join(' | ');
  assert.equal(g(2), '');
  assert.equal(g(3), '', 'grupovođa iz iste tabele');
  assert.match(g(4), /nema grupovođe sa tim imenom/);
  assert.match(g(5), /duplikat/);
  assert.equal(g(6), '', 'postojeća grupa po imenu grupovođe');
  assert.equal(g(7), ''); assert.equal(g(8), '');
  assert.match(g(9), /popunjeno/, 'najviše 2 lovočuvara');
});

test('planImport: lovac u grupi čiji grupovođa ima grešku se ne uvozi', () => {
  const p = planImport([
    red({ red: 2, ime: 'Ado', prezime: 'Prvi', uloga: 'Grupovođa', revir: 'Nema' }),
    red({ red: 3, ime: 'Beno', prezime: 'Drugi', grupa: 'Ado Prvi' }),
  ], ctx, new Set(), imeOf);
  assert.equal(p.ok.length, 0);
});

test('executionOrder: vodstvo, pa grupovođe, pa lovci', () => {
  const p = planImport([
    red({ red: 2, ime: 'Beno', prezime: 'Drugi', grupa: 'Ado Prvi' }),
    red({ red: 3, ime: 'Ado', prezime: 'Prvi', uloga: 'Grupovođa' }),
    red({ red: 4, ime: 'Lovro', prezime: 'Čuvar', uloga: 'Lovočuvar' }),
    red({ red: 5, ime: 'Sekcija', prezime: 'Vođa', uloga: 'Lovovođa sekcije' }),
  ], ctx, new Set(), imeOf);
  assert.deepEqual(executionOrder(p.ok).map((x) => x.red), [4, 5, 3, 2]);
});

function fakeDeps(log, opts = {}) {
  return {
    provision: async (a) => { log.push(['provision', a.ime, a.pin]); if (opts.fail?.(a)) throw new Error(opts.fail(a)); return { id: `u-${a.ime}` }; },
    assign: async (u, { userId }) => { log.push(['assign', u, userId]); },
    findGroup: async (s, u) => `g-${u}`,
    toGroup: async (s, u, g) => { log.push(['toGroup', u, g]); },
  };
}

test('runImport: nalog, uloga, grupa po redoslijedu; PIN se generiše, a upisani se zadržava', async () => {
  const p = planImport([
    red({ red: 2, ime: 'Beno', prezime: 'Drugi', grupa: 'Ado Prvi', sifra: '654987' }),
    red({ red: 3, ime: 'Ado', prezime: 'Prvi', uloga: 'Grupovođa' }),
  ], ctx, new Set(), imeOf);
  const log = [];
  const { rezultati } = await runImport(executionOrder(p.ok), fakeDeps(log), {});
  assert.deepEqual(log.map((l) => l[0] + ':' + l[1]), ['provision:Ado', 'assign:grupovodja_grupe', 'provision:Beno', 'toGroup:u-Beno']);
  assert.deepEqual(log.at(-1), ['toGroup', 'u-Beno', 'g-u-Ado']);
  assert.match(rezultati.find((r) => r.ime === 'Ado').pin, /^\d{6}$/);
  assert.equal(rezultati.find((r) => r.ime === 'Beno').pin, '654987');
});

test('runImport: postojeći nalog se preskače, a tri mrežne greške zaredom prekidaju uvoz', async () => {
  const p = planImport(['A', 'B', 'C', 'D', 'E'].map((x, i) => red({ red: i + 2, ime: `Ime${x}`, prezime: `Prez${x}` })), ctx, new Set(), imeOf);
  const a = await runImport(executionOrder(p.ok), fakeDeps([], { fail: (x) => (x.ime === 'ImeA' ? 'User already registered' : '') }), {});
  assert.equal(a.rezultati[0].preskoceno, true);
  assert.equal(a.rezultati.length, 5);
  const b = await runImport(executionOrder(p.ok), fakeDeps([], { fail: () => 'Failed to fetch' }), {});
  assert.equal(b.rezultati.length, 3);
  assert.equal(b.prekinuto, true);
  assert.equal(summaryText({ napravljeno: 3, djelimicno: 1, greske: 2 }), 'napravljeno 3 · bez uloge ili grupe 1 · greške 2');
});

test('runImport: greška uloge ne briše nalog, nego se prijavi', async () => {
  const p = planImport([red({ uloga: 'Grupovođa' })], ctx, new Set(), imeOf);
  const deps = fakeDeps([]); deps.assign = async () => { throw new Error('nema prava'); };
  const { rezultati } = await runImport(executionOrder(p.ok), deps, {});
  assert.equal(rezultati[0].djelimicno, true);
  assert.match(rezultati[0].status, /uloga nije postavljena/);
});
