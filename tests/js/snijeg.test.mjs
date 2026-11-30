import test from 'node:test';
import assert from 'node:assert/strict';
import { parseForecast } from '../../static/js/vjetar.js';
import { hasSnow, snowReading, snowVerdict, verdictText, changeText, speciesLimits } from '../../static/js/snijeg.js';
import { DEFAULT_SPISKOVI } from '../../static/js/spiskovi.js';

const H = 3600;
const T0 = 1_700_000_000;
const json = {
  hourly: {
    time: Array.from({ length: 72 }, (_, i) => T0 + (i - 24) * H),
    snow_depth: Array.from({ length: 72 }, (_, i) => (i < 24 ? 0.1 : 0.3)),
    snowfall: Array.from({ length: 72 }, (_, i) => (i >= 24 && i < 30 ? 0.5 : 0)),
  },
};
const fc = parseForecast(json, 1);
const now = (T0 + 5 * H) * 1000 + 60000;

test('parseForecast nosi snijeg i verziju keša', () => {
  assert.equal(fc.v, 2);
  assert.equal(hasSnow(fc), true);
  assert.equal(hasSnow({ sati: [] }), false);
});

test('snowReading: centimetri, promjena u 24 h i palo/pašće', () => {
  const r = snowReading(fc, now);
  assert.equal(r.cm, 30);
  assert.equal(r.promjena24, 20);
  assert.equal(r.palo24, 3);
  assert.equal(r.pasce24, 0);
  assert.equal(snowReading({ sati: [] }, now), null);
  assert.equal(snowReading({ sati: [{ t: now - 1000, snijeg: null }] }, now), null);
});

test('granicu daje samo admin: bez reda nema zadane vrijednosti', () => {
  assert.deepEqual(DEFAULT_SPISKOVI.snijeg_granica, []);
  const v = snowVerdict(40, []);
  assert.equal(v.stanje, 'nema-pravila');
  assert.match(verdictText(v), /nije unio administrator/);
});

test('poređenje sa granicom: iznad samo kad je strogo veće', () => {
  const rules = [{ vrsta_kod: null, visina_cm: 30, aktivno: true }];
  assert.equal(snowVerdict(31, rules).stanje, 'iznad');
  assert.equal(snowVerdict(30, rules).stanje, 'ispod');
  assert.match(verdictText(snowVerdict(40, rules)), /iznad granice \(granica 30 cm, za 10 cm\)/);
  assert.match(verdictText(snowVerdict(20, rules)), /još 10 cm/);
});

test('granica vrste ima prednost, neaktivna se ignoriše', () => {
  const rules = [{ vrsta_kod: null, visina_cm: 30 }, { vrsta_kod: 'zec', visina_cm: 10 }, { vrsta_kod: 'srna', visina_cm: 50, aktivno: false }];
  assert.equal(snowVerdict(20, rules, 'zec').stanje, 'iznad');
  assert.equal(snowVerdict(20, rules, 'srna').granica, 30);
  assert.deepEqual(speciesLimits(rules).map((r) => r.vrsta_kod), ['zec']);
});

test('changeText', () => {
  assert.equal(changeText({ promjena24: 5, pasce24: 2, palo24: 1 }), '+5 cm u 24 h · do sutra se očekuje još 2 cm');
  assert.equal(changeText({ promjena24: -3, pasce24: 0, palo24: 0 }), '−3 cm u 24 h');
  assert.equal(changeText({ promjena24: 0, pasce24: null, palo24: null }), 'bez promjene u 24 h');
});

import { pointSnowLines } from '../../static/js/snijeg.js';

test('pointSnowLines: kartica izabrane tačke', () => {
  assert.deepEqual(pointSnowLines(null, null), ['Podatak o snijegu za ovu tačku nije dostupan.']);
  const r = { cm: 35, promjena24: 5, pasce24: 0, palo24: 0 };
  const l = pointSnowLines(r, snowVerdict(35, [{ vrsta_kod: null, visina_cm: 30 }]));
  assert.equal(l[0], 'Snijeg: 35 cm');
  assert.match(l.at(-1), /iznad granice/);
  assert.match(pointSnowLines(r, snowVerdict(35, []))[2], /nije unio administrator/);
});
