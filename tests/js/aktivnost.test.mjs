import test from 'node:test';
import assert from 'node:assert/strict';
import { onlineText, versionState, versionText, latestKnown, shouldBeat } from '../../static/js/aktivnost.js';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const ago = (min) => new Date(NOW - min * 60000).toISOString();

test('onlineText: sada, minute, sati, dani, nikad', () => {
  assert.equal(onlineText(ago(3), NOW), 'Online sada');
  assert.equal(onlineText(ago(45), NOW), 'Online prije 45 min');
  assert.equal(onlineText(ago(5 * 60), NOW), 'Online prije 5 h');
  assert.equal(onlineText(ago(24 * 60), NOW), 'Online prije 1 dan');
  assert.equal(onlineText(ago(3 * 24 * 60), NOW), 'Online prije 3 dana');
  assert.equal(onlineText(null, NOW), 'Online: još se nije javio');
});

test('versionState i tekst: starija se označava, nepoznata se ne izmišlja', () => {
  assert.equal(versionState('v2.1.4', 'v2.1.4'), 'nova');
  assert.equal(versionState('v2.1.0', 'v2.1.4'), 'stara');
  assert.equal(versionState('v2.0.9', 'v2.1.0'), 'stara');
  assert.equal(versionState(null, 'v2.1.4'), 'nepoznata');
  assert.equal(versionText('v2.1.0', 'v2.1.4'), 'Verzija v2.1.0 (starija od zadnje)');
  assert.equal(versionText(undefined, 'v2.1.4'), 'Verzija: nije javljena');
});

test('latestKnown: najviša viđena verzija', () => {
  assert.equal(latestKnown([{ verzija: 'v2.0.9' }, { verzija: 'v2.1.3' }, { verzija: 'x' }], 'v2.1.0'), 'v2.1.3');
  assert.equal(latestKnown([], 'v2.1.0'), 'v2.1.0');
});

test('shouldBeat: najviše jednom u 10 minuta', () => {
  assert.equal(shouldBeat(NaN, NOW), true);
  assert.equal(shouldBeat(NOW - 5 * 60000, NOW), false);
  assert.equal(shouldBeat(NOW - 11 * 60000, NOW), true);
});

import { canSeeActivity, activityLine } from '../../static/js/aktivnost.js';

test('aktivnost vide samo administrator i predsjednik, ne lovočuvar ni lovovođe', () => {
  const ctx = { drustvoUloge: [
    { korisnik_id: 'p1', uloga: 'predsjednik' },
    { korisnik_id: 'lc', uloga: 'lovocuvar' },
    { korisnik_id: 'lv', uloga: 'lovovodja_drustva' },
  ], revirVodje: [{ korisnik_id: 'rv', revir_id: 'r1' }], sekcije: [{ grupovodja_id: 'ls' }] };
  assert.equal(canSeeActivity({ id: 'a', is_admin: true }, ctx), true);
  assert.equal(canSeeActivity({ id: 'p1' }, ctx), true);
  for (const id of ['lc', 'lv', 'rv', 'ls', 'lovac']) assert.equal(canSeeActivity({ id }, ctx), false, id);
  assert.equal(canSeeActivity(null, ctx), false);
});

test('activityLine: online, verzija i slučaj bez javljanja', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  assert.equal(activityLine({ zadnje_online: '2026-11-30T09:00:00Z', verzija: 'v2.1.4' }, now), 'Online prije 3 h · v2.1.4');
  assert.equal(activityLine(undefined, now), 'Online: još se nije javio · verzija nije javljena');
});
