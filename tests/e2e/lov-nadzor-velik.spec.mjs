// Simulacija za vodstvo: 10 sekcija × 12 grupa (5–10 lovaca u grupi), u svakoj grupi lov U TOKU (120 lovova, ~900 lovaca).
// Mjeri: koliko traje otvaranje taba "Lov", koliko zahtjeva i bajtova troši telefon vodstva (lažni server kao pravi:
// najviše 1000 redova), da li je pregled tačan i da li karta jednog lova ostaje brza.
import { test, expect } from '@playwright/test';
import { startSim } from './sim-svijet.mjs';

const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SEKCIJA = 10, GRUPA = 12;
let seed = 42;
const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed % (b - a + 1)); };

function bigWorld() {
  const iso = (ms) => new Date(ms).toISOString();
  const now = Date.now();
  const pred = { id: ID(1), ime: 'Petar', prezime: 'Predsjednik', odobren: true, is_admin: false };
  const korisnici = [pred];
  const reviri = [1, 2, 3].map((i) => ({ id: ID(100 + i), naziv: ['Krupa', 'Otoka', 'Jezerski'][i - 1], aktivno: true }));
  const sekcije = [], sekcija_clanovi = [], grupe = [], lovovi = [], lov_ucesnici = [], lov_pozicije = [];
  const pos = new Map();
  let uid = 1000, ucesnika = 0;
  for (let s = 0; s < SEKCIJA; s++) {
    const sid = ID(200 + s);
    sekcije.push({ id: sid, revir_id: reviri[s % 3].id, naziv: `Sekcija ${s + 1}`, grupovodja_id: null, aktivno: true });
    for (let g = 0; g < GRUPA; g++) {
      const gid = ID(10000 + s * 100 + g), lid = ID(20000 + s * 100 + g);
      const n = rnd(5, 10);
      const clanovi = [];
      for (let i = 0; i < n; i++) {
        const u = { id: ID(++uid), ime: `Lovac${uid}`, prezime: `S${s + 1}G${g + 1}`, odobren: true, is_admin: false };
        korisnici.push(u); clanovi.push(u);
        sekcija_clanovi.push({ sekcija_id: sid, korisnik_id: u.id, status: 'odobren', grupa_id: gid });
        pos.set(u.id, { lat: 44.8 + s * 0.01 + g * 0.001, lon: 16.0 + i * 0.001 });
      }
      grupe.push({ id: gid, sekcija_id: sid, grupovodja_id: clanovi[0].id, dozvola_visih: false });
      lovovi.push({ id: lid, naziv: `Pogon S${s + 1}G${g + 1}`, status: 'u_toku', revir_id: reviri[s % 3].id, sekcija_id: sid, grupa_id: gid,
        pocetak: iso(now - rnd(10, 180) * 60000), organizator_id: clanovi[0].id, promijenjeno: iso(now - 600000) });
      clanovi.forEach((u, i) => { lov_ucesnici.push({ lov_id: lid, korisnik_id: u.id, uloga: i === 0 ? 'vodja' : (i % 3 === 0 ? 'pogonic' : 'strijelac') }); ucesnika++; });
    }
  }
  return { korisnici, reviri, sekcije, sekcija_clanovi, grupe, drustvo_uloge: [{ korisnik_id: pred.id, uloga: 'predsjednik' }], revir_vodje: [],
    lovovi, lov_ucesnici, lov_pozicije, lov_tragovi: [], stanovi: [], sektori: [], sos: [], poruke: [], lov_dogadjaji: [], lov_odazivi: [], pos, ucesnika };
}

test(`vodstvo: ${SEKCIJA} sekcija × ${GRUPA} grupa, lov u toku u svakoj — tab Lov je brz, tačan i štedljiv`, async ({ page }) => {
  test.setTimeout(300000);
  const world = bigWorld();
  const sim = await startSim(page, world, { rpc: true, recv: true });
  const tab = page.locator('#btn-lov-nadzor');
  await sim.run(60000); // prvo preuzimanje lovova, sekcija i članova
  await expect(tab).toBeVisible({ timeout: 60000 });
  await expect(tab).toContainText(String(SEKCIJA * GRUPA));

  const t0 = Date.now();
  await tab.click();
  await expect(page.locator('#lnz-sadrzaj .ln-lov')).toHaveCount(SEKCIJA * GRUPA, { timeout: 15000 });
  const otvaranje = Date.now() - t0;
  const dom = await page.evaluate(() => ({ cvorova: document.querySelectorAll('#lov-nadzor *').length, reviri: document.querySelectorAll('#lnz-sadrzaj .ln-revir').length }));
  await expect(page.locator('#lnz-stat-lovaca')).toHaveText(String(world.ucesnika));
  // lov u grupi se prepoznaje po grupovođi, ne piše "cijela sekcija"
  await expect(page.locator('#lnz-sadrzaj .ln-lov').first()).toContainText('grupa — grupovođa Lovac');
  expect(dom.reviri).toBe(3);

  // 10 minuta mirovanja na tabu: budžet zahtjeva i prometa za telefon vodstva
  sim.reset();
  await sim.run(600000);
  const rep = sim.report(10);
  console.log(`otvaranje taba: ${otvaranje} ms, DOM čvorova: ${dom.cvorova}, lovaca: ${world.ucesnika}`);
  console.log(`vodstvo na tabu Lov: ${rep.zahtjevaMin.toFixed(1)} zahtjeva/min, ${rep.kbMin.toFixed(0)} KB/min`);
  for (const [k, c, kb] of rep.po.slice(0, 8)) console.log(`  ${k}: ${c} zaht., ${kb} KB`);
  expect(otvaranje).toBeLessThan(5000);
  expect(rep.zahtjevaMin).toBeLessThan(40);
  expect(rep.kbMin).toBeLessThan(300);

  // karta jednog lova: pozicije samo tog lova, ne svih 900 lovaca
  world.lov_pozicije = [];
  const prvi = page.locator('#lnz-sadrzaj .ln-lov').first();
  await prvi.locator('[data-akcija="na-karti"]').click();
  await expect(page.locator('#arh-karta')).toBeVisible();
  await sim.run(10000);
  const markera = await page.locator('.uc-marker, .uc-grupa').count();
  expect(markera).toBeGreaterThan(0);
  expect(markera).toBeLessThan(30); // lovci jednog lova (grupisani markeri se broje dvaput), ne svih ~870
});

test('lovni dan: sve sekcije na jednoj karti, svaka svojom bojom (telefon i računar)', async ({ page }) => {
  test.setTimeout(300000);
  const world = bigWorld();
  const sim = await startSim(page, world, { rpc: true, recv: true });
  await sim.run(60000);
  await expect(page.locator('#btn-lov-nadzor')).toBeVisible({ timeout: 60000 });
  await page.locator('#btn-lov-nadzor').click();
  await page.locator('#btn-lnz-svi').click();
  await expect(page.locator('#lovni-dan')).toBeVisible();
  await sim.run(10000);
  await expect(page.locator('#lvd-lista .lvd-red')).toHaveCount(SEKCIJA);
  await expect(page.locator('#lvd-sekcija')).toHaveText(String(SEKCIJA));
  const boje = await page.locator('#lvd-lista .lvd-boja').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  expect(new Set(boje).size).toBe(SEKCIJA);
  const tacke = await page.locator('path.lvd-tacka-karta').count();
  expect(tacke).toBeGreaterThan(300);
  expect(Number(await page.locator('#lvd-lovaca').textContent())).toBeGreaterThan(300);
  // boje na karti odgovaraju spisku
  const naKarti = await page.locator('path.lvd-tacka-karta').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('fill')))]);
  expect(naKarti.length).toBe(SEKCIJA);
  // sakrivanje jedne sekcije
  const prije = tacke;
  await page.locator('#lvd-lista .lvd-red').first().locator('input').uncheck();
  expect(await page.locator('path.lvd-tacka-karta').count()).toBeLessThan(prije);
  await page.locator('#btn-lvd-sve').click();
  expect(await page.locator('path.lvd-tacka-karta').count()).toBe(prije);
  // zum na sekciju
  await page.locator('#lvd-lista .lvd-zum').nth(2).click();
  // promet: pozicije svih lovova u 2 zahtjeva po krugu
  sim.reset();
  await sim.run(120000);
  const rep = sim.report(2);
  console.log(`lovni dan: ${rep.zahtjevaMin.toFixed(1)} zahtjeva/min, ${rep.kbMin.toFixed(0)} KB/min`, rep.po.slice(0, 3));
  // ~870 lovaca na karti istovremeno (iznad stvarnog maksimuma od ~400): pozicije svih lovova svakih 30 s
  expect(rep.zahtjevaMin).toBeLessThan(30);
  expect(rep.kbMin).toBeLessThan(450);
  if (process.env.SNIMCI_DIR) {
    await page.locator('#btn-lvd-sve').click();
    await page.screenshot({ path: `${process.env.SNIMCI_DIR}/lovni-dan-telefon.png` });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(500);
    await page.locator('#btn-lvd-sve').click();
    await page.screenshot({ path: `${process.env.SNIMCI_DIR}/lovni-dan-racunar.png` });
  }
  await page.locator('#btn-lvd-zatvori').click();
  await expect(page.locator('#lovni-dan')).toBeHidden();
  expect(await page.locator('path.lvd-tacka-karta').count()).toBe(0);
});
