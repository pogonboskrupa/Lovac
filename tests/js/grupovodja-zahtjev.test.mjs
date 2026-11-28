import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWish, classifyError, requestLine, requestFor } from '../../static/js/grupovodja-zahtjev.js';

test('želja za grupovođu: samo sa sekcijom', () => {
  assert.deepEqual(parseWish({ sekcijaId: 's1' }), { sekcijaId: 's1', korisnikId: null });
  assert.equal(parseWish({ sekcijaId: 's1', korisnikId: 'a' }, 'b'), null); // tuđa želja na zajedničkom telefonu
  assert.equal(parseWish({ sekcijaId: 's1', korisnikId: 'a' }, 'a').sekcijaId, 's1');
  for (const x of [null, {}, { sekcijaId: '' }, 'x']) assert.equal(parseWish(x), null);
});

test('greške slanja zahtjeva: gotovo, odbijeno, nema tabele, veza', () => {
  assert.equal(classifyError({ code: '23505' }), 'gotovo');
  assert.equal(classifyError({ code: '42501', message: 'new row violates row-level security policy' }), 'odbijeno');
  assert.equal(classifyError({ code: 'PGRST205' }), 'nema-tabele');
  assert.equal(classifyError({ message: 'Failed to fetch' }), 'veza');
});

test('tekst zahtjeva sa sekcijom i revirom; zahtjev po korisniku', () => {
  const sek = [{ id: 's1', naziv: 'Krupa 1', revir_id: 'r1' }];
  assert.equal(requestLine({ sekcija_id: 's1' }, sek, [{ id: 'r1', naziv: 'Krupa' }]), 'Traži ulogu grupovođe: Krupa 1 (Krupa)');
  assert.equal(requestLine({ sekcija_id: 'x' }, sek, []), 'Traži ulogu grupovođe');
  assert.equal(requestFor('u1', [{ korisnik_id: 'u1' }]).korisnik_id, 'u1');
  assert.equal(requestFor('u2', [{ korisnik_id: 'u1' }]), null);
});
