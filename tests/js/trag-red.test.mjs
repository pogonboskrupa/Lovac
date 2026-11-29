import test from 'node:test';
import assert from 'node:assert/strict';
import { pruneExpired, pushPoint, TRAG_ROK_MS } from '../../static/js/lovtrag.js';
import { BUFFER_PREFIX, lovIdOfKey, orphanKeys, planFlush, isTrailRejection, SEND_ROK_MS } from '../../static/js/trag-red.js';
import { isBackupDay, shouldBackup, dayKey, huntsForBackup, buildTrailBackup, trailBackupFileName, TRAIL_BACKUP_FORMAT } from '../../static/js/petak-kopija.js';

const day = 86400000;

test('neposlane tačke traga čekaju najviše 5 dana; bafer drži ~5 dana tačaka', () => {
  const now = Date.parse('2026-11-29T10:00:00Z');
  const buf = [{ lat: 1, lon: 1, t: now - 6 * day }, { lat: 1, lon: 1, t: now - 4 * day }, { lat: 1, lon: 1, t: now }, { lat: 1, lon: 1, t: NaN }];
  assert.equal(pruneExpired(buf, now).length, 2);
  assert.equal(TRAG_ROK_MS, 5 * day);
  let b = [];
  for (let i = 0; i < 6100; i++) b = pushPoint(b, { lat: 1, lon: 1, t: i });
  assert.equal(b.length, 6000, '5 dana × tačka svakih 90 s = 4800 stane');
});

test('bafer traga: ključevi svih lovova osim aktivnog (aktivni šalje uzivo-ui); paketi po 200; istekle tačke se ne šalju', () => {
  const keys = [`${BUFFER_PREFIX}l1`, `${BUFFER_PREFIX}l2`, 'drugo.nesto'];
  assert.equal(lovIdOfKey(keys[0]), 'l1');
  assert.equal(lovIdOfKey('drugo.nesto'), null);
  assert.deepEqual(orphanKeys(keys, 'l1'), [`${BUFFER_PREFIX}l2`]);
  assert.deepEqual(orphanKeys(keys, null), [`${BUFFER_PREFIX}l1`, `${BUFFER_PREFIX}l2`]);
  const now = Date.now();
  const buf = Array.from({ length: 450 }, (_, i) => ({ lat: 1, lon: 1, t: now - i * 1000 })).concat([{ lat: 1, lon: 1, t: now - 9 * day }]);
  const p = planFlush(buf, now);
  assert.equal(p.tacaka, 450);
  assert.deepEqual(p.chunks.map((c) => c.length), [200, 200, 50]);
  assert.equal(planFlush(null, now).tacaka, 0);
  // tačka tik ispod 5 dana se ne šalje: jedna starija tačka bi server odbio kao cijeli paket
  assert.equal(planFlush([{ lat: 1, lon: 1, t: now - 5 * day + 1000 }, { lat: 1, lon: 1, t: now - 4 * day }], now).tacaka, 1);
  assert.ok(SEND_ROK_MS < 5 * day);
  assert.ok(isTrailRejection({ code: '42501' }) && isTrailRejection({ message: 'new row violates row-level security policy' }));
  assert.ok(!isTrailRejection({ message: 'Failed to fetch' }) && !isTrailRejection(null));
});

test('petak: kopija samo petkom i jednom po danu; lovovi zadnjih 7 dana', () => {
  const petak = new Date(2026, 10, 27, 9, 0); // 27.11.2026. je petak
  const subota = new Date(2026, 10, 28, 9, 0);
  assert.ok(isBackupDay(petak) && !isBackupDay(subota));
  assert.equal(dayKey(petak), '2026-11-27');
  assert.ok(shouldBackup(petak, null) && shouldBackup(petak, '2026-11-20'));
  assert.ok(!shouldBackup(petak, '2026-11-27'), 'već urađeno danas');
  assert.ok(!shouldBackup(subota, null));
  const recs = [
    { lov: { id: 'a', datum: '2026-11-26', status: 'zavrsen', naziv: 'A' } }, { lov: { id: 'b', datum: '2026-11-19', status: 'zavrsen' } },
    { lov: { id: 'c', datum: '2026-11-21', status: 'u_toku' } }, { lov: { id: 'd', datum: '2026-11-27', status: 'planiran' } },
  ];
  assert.deepEqual(huntsForBackup(recs, petak).map((r) => r.lov.id), ['a', 'c']);
});

test('kopija traga: tačke po lovcu zaokružene, lokalne neposlane tačke se dodaju, ime i lov', () => {
  const rec = { lov: { id: 'a', datum: '2026-11-26', status: 'zavrsen', naziv: 'Pogon' }, sekcija: { naziv: 'Krupa 1' }, revir: { naziv: 'Krupa' } };
  const rows = new Map([['a', [{ korisnik_id: 'u1', lat: 44.123456789, lon: 16.1, t: '2026-11-26T08:00:00Z' }, { korisnik_id: 'u1', lat: 44.1236, lon: 16.1, t: '2026-11-26T08:01:00Z' }]]]);
  const local = new Map([['a', [{ lat: 44.2, lon: 16.2, t: Date.parse('2026-11-26T08:02:00Z') }]]]);
  const b = buildTrailBackup({ recs: [rec], rowsByLov: rows, localByLov: local, myId: 'u1', nameOf: (id) => `Ime ${id}`, now: new Date('2026-11-27T09:00:00Z') });
  assert.equal(b.format, TRAIL_BACKUP_FORMAT);
  assert.equal(b.tacaka, 3);
  assert.equal(b.lovovi[0].sekcija, 'Krupa 1');
  assert.equal(b.lovovi[0].tragovi[0].ime, 'Ime u1');
  assert.deepEqual(b.lovovi[0].tragovi[0].tacke[0], [44.12346, 16.1, Date.parse('2026-11-26T08:00:00Z') / 1000]);
  assert.equal(trailBackupFileName(new Date(2026, 10, 27)), 'lovac-tragovi-2026-11-27.json');
});
