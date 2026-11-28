import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gatherTime, localMs, reminderId, relevantHunts, buildReminders, dueNow, remindersEnabled } from '../../static/js/podsjetnik.js';

const clanovi = [{ sekcija_id: 's1', korisnik_id: 'ja', status: 'odobren', grupa_id: 'g1' }];
const hunt = (extra = {}, ucesnici = []) => ({ id: 'l1', lov: { id: 'l1', naziv: 'Pogon', status: 'planiran', datum: '2030-03-10', sekcija_id: 's1', napomena: 'Okupljanje u 07:30. Kod kuće.', ...extra }, ucesnici });
const base = new Date(2030, 2, 1, 12, 0).getTime();

test('vrijeme okupljanja iz napomene', () => {
  assert.deepEqual(gatherTime('Okupljanje u 07:30. Kod kuće.'), { h: 7, min: 30 });
  assert.equal(gatherTime('bez vremena'), null);
  assert.equal(gatherTime('Okupljanje u 25:00'), null);
});

test('podsjetnici: dan prije u 18:00, ujutro u 6:30 (kad okupljanje nije rano) i sat prije', () => {
  const r = buildReminders([hunt({ napomena: 'Okupljanje u 09:00.' })], { myId: 'ja', clanovi, from: base });
  assert.deepEqual(r.map((x) => x.kljuc.split(':')[1]), ['dan_prije', 'jutro', 'sat_prije']);
  assert.equal(r[0].kada, localMs('2030-03-10', 18, 0, -1));
  assert.equal(r[1].kada, localMs('2030-03-10', 6, 30));
  assert.equal(r[2].kada, localMs('2030-03-10', 8, 0));
  assert.match(r[0].tekst, /Još nisi javio/);
  assert.match(r[0].tekst, /Okupljanje u 09:00/);
});

test('rano okupljanje nema jutarnji podsjetnik (bio bi uz "za sat"), bez vremena nema "za sat"', () => {
  assert.deepEqual(buildReminders([hunt()], { myId: 'ja', clanovi, from: base }).map((x) => x.kljuc.split(':')[1]), ['dan_prije', 'sat_prije']);
  assert.deepEqual(buildReminders([hunt({ napomena: '' })], { myId: 'ja', clanovi, from: base }).map((x) => x.kljuc.split(':')[1]), ['dan_prije', 'jutro']);
});

test('prošla vremena se ne zakazuju; odgovor "ne" gasi, "da" mijenja tekst', () => {
  const kasno = new Date(2030, 2, 9, 19, 0).getTime();
  assert.deepEqual(buildReminders([hunt({ napomena: '' })], { myId: 'ja', clanovi, from: kasno }).map((x) => x.kljuc.split(':')[1]), ['jutro']);
  assert.deepEqual(buildReminders([hunt()], { myId: 'ja', clanovi, odgovori: { l1: { odgovor: 'ne' } }, from: base }), []);
  assert.match(buildReminders([hunt()], { myId: 'ja', clanovi, odgovori: { l1: { odgovor: 'da' } }, from: base })[0].tekst, /^Dolaziš\./);
});

test('ko je na lovu (učesnik/organizator) dobija podsjetnik i bez članstva; tuđa grupa i završen lov ne', () => {
  assert.equal(relevantHunts([hunt({}, [{ korisnik_id: 'ja' }])], { myId: 'ja', clanovi: [] }).length, 1);
  assert.equal(relevantHunts([hunt({ organizator_id: 'ja' })], { myId: 'ja', clanovi: [] }).length, 1);
  assert.equal(relevantHunts([hunt({ grupa_id: 'g2' })], { myId: 'ja', clanovi }).length, 0);
  assert.equal(relevantHunts([hunt({ status: 'zavrsen' })], { myId: 'ja', clanovi }).length, 0);
  assert.equal(relevantHunts([hunt()], { myId: null, clanovi }).length, 0);
});

test('id alarma je stabilan; dueNow bira upravo prošle koji nisu prikazani; prekidač', () => {
  assert.equal(reminderId('l1', 'jutro'), reminderId('l1', 'jutro'));
  assert.notEqual(reminderId('l1', 'jutro'), reminderId('l1', 'sat_prije'));
  const list = [{ kljuc: 'a', kada: 100 }, { kljuc: 'b', kada: 200 }, { kljuc: 'c', kada: 900 }];
  assert.deepEqual(dueNow(list, ['a'], 500).map((x) => x.kljuc), ['b']);
  assert.equal(remindersEnabled(null), true);
  assert.equal(remindersEnabled({ on: false }), false);
});
