// Trag kretanja u lovu bez signala: tačke ostaju na telefonu (najviše 5 dana), šalju se kad se veza vrati — i poslije kraja lova —
// a petkom se pravi kopija traga lovova zadnjih 7 dana.
import { test, expect } from '@playwright/test';
import { serveTiles } from './helpers.mjs';

const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LOVAC = { id: ID(3), ime: 'Lovro', prezime: 'Lovac', odobren: true, is_admin: false };
const LOV = ID(900);
const R = ID(100), S = ID(200);

function makeServer() {
  const s = { hang: false, posts: [], rpcs: [] };
  const db = {
    korisnici: [LOVAC], reviri: [{ id: R, naziv: 'Krupa', aktivno: true }],
    sekcije: [{ id: S, revir_id: R, naziv: 'Krupa 1', grupovodja_id: null, aktivno: true }],
    sekcija_clanovi: [{ sekcija_id: S, korisnik_id: LOVAC.id, status: 'odobren' }],
    lovovi: [{ id: LOV, naziv: 'Pogon', status: 'zavrsen', datum: '2026-11-26', revir_id: R, sekcija_id: S, kraj: '2026-11-26T12:00:00Z', promijenjeno: '2026-11-26T12:00:00Z', organizator_id: LOVAC.id }],
    lov_ucesnici: [{ lov_id: LOV, korisnik_id: LOVAC.id, uloga: 'strijelac' }],
    lov_tragovi: [{ lov_id: LOV, korisnik_id: LOVAC.id, lat: 44.8, lon: 16.1, t: '2026-11-26T08:00:00Z', primljeno: '2026-11-26T08:00:00Z' }],
  };
  s.db = db;
  s.handle = async (route) => {
    if (s.hang) return new Promise(() => {});
    const req = route.request(); const url = new URL(req.url()); const table = url.pathname.split('/').pop();
    const json = (st, b) => route.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.pathname.includes('/rpc/')) { s.rpcs.push(table); return json(200, table === 'ocisti_stare_tragove' ? 0 : []); }
    if (req.method() === 'POST') { s.posts.push({ table, rows: [].concat(req.postDataJSON()) }); return json(201, []); }
    if (req.method() === 'GET') return json(200, db[table] || []);
    return route.fulfill({ status: 204, body: '' });
  };
  return s;
}

async function setup(page, server, init = () => {}, arg = null) {
  await serveTiles(page);
  await page.route('**/static/js/config.js', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/SUPABASE_URL = '[^']*'/, "SUPABASE_URL = 'https://lazni.supabase.test'") });
  });
  await page.route(/lazni\.supabase\.test\/auth\//, () => new Promise(() => {}));
  await page.route(/lazni\.supabase\.test\/rest\/v1\//, (r) => server.handle(r));
  await page.addInitScript((u) => {
    window.__sacuvano = [];
    window.AndroidShare = { sacuvaj: (n, m, c) => { window.__sacuvano.push({ n, c }); return 'preuzimanja'; }, shareText: () => {}, shareFile: () => {} };
    localStorage.setItem('lovac.profil', JSON.stringify(u));
    localStorage.setItem('sb-lazni-auth-token', JSON.stringify({ access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: u.id, aud: 'authenticated', role: 'authenticated' } }));
  }, LOVAC);
  await page.addInitScript(init, arg);
}

test('trag snimljen bez signala se šalje kad se veza vrati, i poslije kraja lova; tačke starije od 5 dana se ne šalju', async ({ page }) => {
  test.setTimeout(180000);
  const server = makeServer();
  server.hang = true; // nema signala
  const now = Date.now();
  await setup(page, server, ([lov, n]) => {
    const t = (d) => n - d * 86400000;
    localStorage.setItem(`lovac.lovtrag.bafer.${lov}`, JSON.stringify([
      { lat: 44.7, lon: 16.0, t: t(7) }, { lat: 44.8, lon: 16.1, t: t(1) }, { lat: 44.81, lon: 16.11, t: t(1) + 60000 }, { lat: 44.82, lon: 16.12, t: t(0.5) }]));
  }, [LOV, now]);
  await page.goto('/');
  await expect(page.locator('#ekran-mapa')).toBeVisible();
  await page.waitForTimeout(12000); // prvi krug slanja pada na mrtvoj vezi
  expect(server.posts.filter((p) => p.table === 'lov_tragovi')).toHaveLength(0);
  expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]').length, `lovac.lovtrag.bafer.${LOV}`)).toBeGreaterThanOrEqual(3); // ništa nije izgubljeno
  server.hang = false; // signal se vrati
  await page.evaluate(() => globalThis.__tragRed.run(true));
  await expect.poll(() => server.posts.filter((p) => p.table === 'lov_tragovi').length, { timeout: 60000 }).toBe(1);
  const sent = server.posts.find((p) => p.table === 'lov_tragovi').rows;
  expect(sent).toHaveLength(3); // tačka od prije 7 dana je istekla
  expect(sent.every((r) => r.lov_id === LOV && r.korisnik_id === LOVAC.id)).toBe(true);
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), `lovac.lovtrag.bafer.${LOV}`)).toBeNull();
  await page.evaluate(() => globalThis.__tragRed.run(true));
  await expect.poll(() => server.rpcs.includes('ocisti_stare_tragove'), { timeout: 20000 }).toBe(true);
  // ponovo: ništa novo (idempotentno)
  await page.evaluate(() => globalThis.__tragRed.run());
  await page.waitForTimeout(1500);
  expect(server.posts.filter((p) => p.table === 'lov_tragovi')).toHaveLength(1);
});

test('petkom se snima kopija traga lovova zadnjih 7 dana (jednom), drugim danom ne', async ({ page }) => {
  test.setTimeout(120000);
  const server = makeServer();
  await setup(page, server);
  await page.clock.setFixedTime(new Date(2026, 10, 27, 9, 0, 0)); // petak
  await page.goto('/');
  await expect(page.locator('#ekran-mapa')).toBeVisible();
  await page.waitForTimeout(3000);
  await page.evaluate(async (lov) => {
    const open = () => new Promise((res) => { const r = indexedDB.open('lovac'); r.onsuccess = () => res(r.result); });
    const db = await open();
    await new Promise((res) => { const tx = db.transaction(['lovovi', 'arhiva'], 'readwrite');
      tx.objectStore('lovovi').put({ id: lov.id, lov, ucesnici: [], stanovi: [], sektori: [], sekcija: { naziv: 'Krupa 1' }, revir: { naziv: 'Krupa' } });
      tx.objectStore('arhiva').put({ id: `trag:${lov.id}`, rows: [
        { korisnik_id: 'u1', lat: 44.8, lon: 16.1, t: '2026-11-26T08:00:00Z' }, { korisnik_id: 'u1', lat: 44.801, lon: 16.101, t: '2026-11-26T08:01:00Z' }], kursor: null });
      tx.oncomplete = res; });
  }, server.db.lovovi[0]);
  await page.evaluate(() => globalThis.__petakKopija.run());
  await expect.poll(() => page.evaluate(() => window.__sacuvano.length), { timeout: 60000 }).toBe(1);
  const f = await page.evaluate(() => window.__sacuvano[0]);
  expect(f.n).toBe('lovac-tragovi-2026-11-27.json');
  const body = JSON.parse(f.c);
  expect(body.format).toBe('lovac-tragovi-kopija');
  expect(body.tacaka).toBe(2);
  expect(body.lovovi[0].naziv).toBe('Pogon');
  // drugi put istog petka: ništa novo
  await page.evaluate(() => globalThis.__petakKopija.run());
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__sacuvano.length)).toBe(1);
});
