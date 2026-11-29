import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionColors, convexHull, dayOverview, dayLegendText, lovniDanAge, SECTION_COLORS } from '../../static/js/lovni-dan.js';

const reviri = [{ id: 'r1', naziv: 'Krupa' }, { id: 'r2', naziv: 'Otoka' }];
const sekcije = Array.from({ length: 14 }, (_, i) => ({ id: `s${String(i).padStart(2, '0')}`, revir_id: i % 2 ? 'r2' : 'r1', naziv: `Sekcija ${i + 1}` }));
const now = Date.parse('2026-11-29T08:00:00Z');
const iso = (secAgo) => new Date(now - secAgo * 1000).toISOString();

test('boje sekcija: različite, stabilne (ne zavise od redoslijeda učitavanja) i vraćaju se u krug tek poslije cijele palete', () => {
  const a = sectionColors(sekcije, reviri);
  const b = sectionColors([...sekcije].reverse(), reviri);
  assert.deepEqual([...a], [...b].sort((x, y) => x[0].localeCompare(y[0])).sort((x, y) => [...a.keys()].indexOf(x[0]) - [...a.keys()].indexOf(y[0])));
  assert.equal(new Set([...a.values()].slice(0, SECTION_COLORS.length)).size, SECTION_COLORS.length, 'prvih 12 sekcija ima 12 različitih boja');
  assert.equal(a.get('s00'), SECTION_COLORS[0], 'prva sekcija prvog revira (po nazivu) dobija prvu boju');
});

test('konveksni omotač: kvadrat sa tačkom unutra daje 4 ugla; manje od 3 tačke vraća ono što ima', () => {
  const h = convexHull([[0, 0], [0, 2], [2, 2], [2, 0], [1, 1], [1, 1]]);
  assert.equal(h.length, 4);
  assert.ok(!h.some((p) => p[0] === 1 && p[1] === 1));
  assert.equal(convexHull([[1, 1], [1, 1]]).length, 1);
  assert.equal(convexHull([[0, 0], [1, 1]]).length, 2);
  assert.equal(convexHull([[0, 0], [1, 1], [2, 2]]).length, 2, 'kolinearne tačke nemaju površinu');
});

const hunt = (id, sek, grupa, status = 'u_toku') => ({ lov: { id, naziv: `Pogon ${id}`, status, sekcija_id: sek, grupa_id: grupa, revir_id: 'r1' }, ucesnici: [{ korisnik_id: 'a' }, { korisnik_id: 'b' }] });

test('pregled lovnog dana: lovci po sekcijama, samo lovovi u toku i u opsegu, ko ne dijeli ili je stariji od 30 min se ne crta', () => {
  const ctx = { sekcije, reviri, grupe: [{ id: 'g1', sekcija_id: 's00', grupovodja_id: 'gv' }] };
  const hunts = [hunt('l1', 's00', 'g1'), hunt('l2', 's01', null), hunt('l3', 's02', null, 'zavrsen'), hunt('l4', 's03', null)];
  const positions = [
    { lov_id: 'l1', korisnik_id: 'a', lat: 44.8, lon: 16.1, t: iso(30) },
    { lov_id: 'l1', korisnik_id: 'b', lat: 44.81, lon: 16.1, t: iso(5 * 60) },
    { lov_id: 'l1', korisnik_id: 'c', lat: 44.8, lon: 16.11, t: iso(20 * 60) },
    { lov_id: 'l1', korisnik_id: 'd', lat: 44.8, lon: 16.1, t: iso(45 * 60) }, // predugo: nema
    { lov_id: 'l2', korisnik_id: 'e', lat: 44.9, lon: 16.2, t: iso(10) },
    { lov_id: 'l3', korisnik_id: 'f', lat: 44.9, lon: 16.2, t: iso(10) }, // lov završen
    { lov_id: 'l4', korisnik_id: 'g', lat: 44.9, lon: 16.2, t: iso(10) }, // van opsega
    { lov_id: 'l1', korisnik_id: 'x', lat: null, lon: 16.1, t: iso(10) },
  ];
  const ov = dayOverview({ ctx, hunts, positions, scopeIds: new Set(['l1', 'l2', 'l3']), nameOf: (id) => `Ime ${id}`, now });
  assert.equal(ov.sections.length, 2);
  const s0 = ov.sections.find((s) => s.id === 's00');
  assert.equal(s0.members.length, 3);
  assert.equal(s0.aktivnih, 1);
  assert.equal(s0.ucesnika, 2);
  assert.equal(s0.members[0].grupa, 'grupa — grupovođa Ime gv');
  assert.equal(s0.members.find((m) => m.id === 'c').stanje, 'bez-signala');
  assert.equal(ov.sections.find((s) => s.id === 's01').members[0].grupa, 'cijela sekcija');
  assert.ok(!ov.sections.some((s) => s.id === 's02' || s.id === 's03'));
  assert.notEqual(s0.boja, ov.sections.find((s) => s.id === 's01').boja);
  assert.equal(ov.lovaca, 4);
  assert.equal(s0.hull.length, 3);
});

test('tekstovi: legenda i starost', () => {
  assert.equal(dayLegendText({ lovova: 1, members: [1, 2], aktivnih: 0 }), '1 lov · 2 na karti');
  assert.equal(dayLegendText({ lovova: 12, members: new Array(50), aktivnih: 41 }), '12 lovova · 50 na karti (41 uživo)');
  assert.equal(lovniDanAge(now - 3000, now), 'upravo');
  assert.equal(lovniDanAge(now - 40000, now), 'prije 40 s');
  assert.equal(lovniDanAge(now - 5 * 60000, now), 'prije 5 min');
});
