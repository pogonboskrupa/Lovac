// Podsjetnici za lov: Android zakazuje sistemske alarme (AndroidNotif.zakazi), preglednik/starija aplikacija pokazuje
// obavijest dok je aplikacija otvorena. Računa se iz lokalnog keša, bez interneta.
import { test, expect } from '@playwright/test';
import { makeWorld, startSim, ID } from './sim-svijet.mjs';

test.use({ timezoneId: 'Europe/Sarajevo' });

async function seedSekcije(page, db) {
  await page.evaluate((rows) => new Promise((res) => {
    const r = indexedDB.open('lovac');
    r.onsuccess = () => { const tx = r.result.transaction('spiskovi', 'readwrite'); tx.objectStore('spiskovi').put({ id: 'sekcije', rows }); tx.oncomplete = res; };
  }), { reviri: db.reviri, sekcije: db.sekcije, clanovi: db.sekcija_clanovi, grupovodje: [], lovocuvari: [] });
}

function world() {
  const w = makeWorld({ uToku: false });
  w.sekcije[0].grupovodja_id = ID(2);
  for (const l of w.lovovi) l.organizator_id = ID(2);
  return w;
}
// 23.11.2026 u 07:00 UTC je ponedjeljak; lov je 25.11. sa okupljanjem u 09:00
const addLov = (sim) => {
  const l = { id: ID(450), revir_id: ID(100), sekcija_id: ID(200), naziv: 'Pogon Vučjak', datum: '2026-11-25', status: 'planiran',
    organizator_id: ID(2), napomena: 'Okupljanje u 09:00.', promijenjeno: new Date(sim.now).toISOString() };
  sim.db.lovovi.push(l);
  sim.db.lov_ucesnici.push({ lov_id: l.id, korisnik_id: ID(2), uloga: 'vodja' });
};

test('Android: svi podsjetnici se zakazuju jednim spiskom, isključivanje ih ukida', async ({ page }) => {
  test.setTimeout(180000);
  await page.addInitScript(() => { window.__zak = []; window.AndroidNotif = { zakazi: (j) => window.__zak.push(JSON.parse(j)), poruka: () => {}, prikazi: () => {}, vibriraj: () => {}, imaDozvolu: () => true }; });
  const sim = await startSim(page, world(), { rpc: true, recv: true });
  await seedSekcije(page, sim.db);
  addLov(sim);
  await sim.run(20000);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('lovovi:promjena')));
  await expect.poll(async () => { await sim.run(10000); return page.evaluate(() => (window.__zak.at(-1) || []).length); }, { timeout: 60000, intervals: [100] }).toBe(3);
  const list = await page.evaluate(() => window.__zak.at(-1));
  expect(list.map((x) => x.naslov)).toEqual(['Sutra lov: Pogon Vučjak', 'Danas lov: Pogon Vučjak', 'Za sat vremena: Pogon Vučjak']);
  expect(list[0].tekst).toContain('Okupljanje u 09:00');
  // 24.11. u 18:00 po sarajevskom vremenu = 17:00 UTC
  expect(list[0].kada).toBe(Date.parse('2026-11-24T17:00:00Z'));
  expect(list[2].kada).toBe(Date.parse('2026-11-25T07:00:00Z'));
  await page.evaluate(() => { const c = document.getElementById('podsjetnici-lov'); c.checked = false; c.dispatchEvent(new Event('change')); });
  await expect.poll(async () => { await sim.run(10000); return page.evaluate(() => JSON.stringify(window.__zak.at(-1))); }, { timeout: 30000, intervals: [100] }).toBe('[]');
});

test('bez native alarma: obavijest se pokaže kad vrijeme dođe, jednom', async ({ page }) => {
  test.setTimeout(180000);
  const sim = await startSim(page, world(), { rpc: true, recv: true });
  await seedSekcije(page, sim.db);
  addLov(sim);
  await sim.run(20000);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('lovovi:promjena')));
  await sim.run(60000);
  await expect(page.locator('#poruka')).not.toContainText('Sutra lov');
  // pomakni sat do 24.11. 18:01 po Sarajevu (17:01 UTC)
  const cilj = Date.parse('2026-11-24T17:01:00Z');
  await page.clock.fastForward(cilj - sim.now);
  sim.now = cilj;
  await sim.run(60000);
  await expect(page.locator('#poruka')).toContainText('Sutra lov: Pogon Vučjak');
});
