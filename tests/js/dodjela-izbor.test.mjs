import test from 'node:test';
import assert from 'node:assert/strict';
import { elsewhereIds, isElsewhere, groupLeaderCandidates } from '../../static/js/grupe.js';
import { ldCandidates, groupAddable, groupLeaderChoices } from '../../static/js/ld-grmec.js';
import { leaderTargets, addTargets } from '../../static/js/korisnici-pregled.js';

const ctx = {
  sekcije: [{ id: 's1', naziv: 'S1', aktivno: true, grupovodja_id: null }, { id: 's2', naziv: 'S2', aktivno: true, grupovodja_id: 'lv2' }],
  grupe: [{ id: 'g1', sekcija_id: 's1', grupovodja_id: 'gv1' }, { id: 'g2', sekcija_id: 's2', grupovodja_id: 'gv2' }],
  clanovi: [
    { sekcija_id: 's1', korisnik_id: 'gv1', status: 'odobren', grupa_id: 'g1' },
    { sekcija_id: 's1', korisnik_id: 'a', status: 'odobren', grupa_id: null },
    { sekcija_id: 's1', korisnik_id: 'dvije', status: 'odobren', grupa_id: null },
    { sekcija_id: 's2', korisnik_id: 'dvije', status: 'odobren', grupa_id: null },
    { sekcija_id: 's2', korisnik_id: 'b', status: 'odobren', grupa_id: null },
  ],
  drustvoUloge: [], revirVodje: [], lovocuvari: [], izvanPregleda: [],
};
const ime = (id) => id;

test('ko je vezan za drugu sekciju (član, lovovođa, grupovođa) se prepoznaje', () => {
  const e = elsewhereIds('s1', ctx);
  for (const id of ['b', 'dvije', 'lv2', 'gv2']) assert.ok(e.has(id), id);
  for (const id of ['a', 'gv1']) assert.ok(!e.has(id), id);
  assert.equal(isElsewhere('a', 's1', ctx), false);
  assert.equal(isElsewhere('b', 's1', ctx), true);
});

test('izbornici za grupu i sekciju ne nude članove drugih sekcija', () => {
  assert.deepEqual(groupAddable('s1', ctx, ime).map((x) => x.id), ['a']);
  assert.deepEqual(groupLeaderChoices('s1', 'g1', ctx, ime).map((x) => x.id), ['a']);
  assert.deepEqual(groupLeaderCandidates('s1', ctx.grupe, ctx.clanovi, ime, [], ctx.sekcije).map((x) => x.id), ['a']);
  const users = ['a', 'b', 'dvije', 'slobodan'].map((id) => ({ id, odobren: true }));
  const ids = ldCandidates({ uloga: 'lovovodja_sekcije', sekcijaId: 's1' }, ctx, users, ime).map((x) => x.id);
  assert.deepEqual(ids.sort(), ['a', 'slobodan']);
  // uloga izvan sekcije (npr. lovovođa revira) nema to ograničenje
  assert.ok(ldCandidates({ uloga: 'lovovodja_revira', revirId: 'r' }, ctx, users, ime).some((x) => x.id === 'b'));
});

test('Korisnici: lovovođa sekcije i "Dodaj u sekciju" samo uz razriješenu vezu', () => {
  assert.deepEqual(leaderTargets('b', [], ctx).map((t) => t.id), ['s2']); // član samo s2
  assert.deepEqual(leaderTargets('dvije', [], ctx), []); // vezan za obje
  assert.deepEqual(leaderTargets('slobodan', [], ctx).map((t) => t.id).sort(), ['s1', 's2'].filter((x) => x !== 's2' || true).sort().filter((x) => x === 's1' || x === 's2'));
  assert.deepEqual(addTargets('b', ctx), []); // već član s2: prvo razriješiti
  assert.equal(addTargets('slobodan', ctx).length, 2);
});
