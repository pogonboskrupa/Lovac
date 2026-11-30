// Administracija korisnika. Pravo provjerava SERVER (admin_* funkcije provjeravaju je_admin());
// skrivanje u UI-ju je samo pogodnost, ne zaštita.
import { getClient, cachedProfile, validatePin, renameUser } from './auth.js';
import { registerBackHandler, wireTwoTap, escapeHtml, toast } from './ui.js';
import { idbGet } from './db.js';
import { saveSoft } from './storage.js';
import { connectionQuality } from './net.js';
import { usersOverview, filterUsers, filterCounts, reviewOrder, sectionLines, USER_FILTERS, pendingBadgeText, approvableRequests, rolesOverview, rolesText } from './korisnici-pregled.js';
import { downloadSekcije } from './sekcije-ui.js';
import { loadViewFlags } from './aktivnost-ui.js';
import { collectPages } from './pregled.js';
import { assignRole } from './uloge-dodjela.js';
import { ULOGA_LOVOCUVAR, ULOGA_LOVOVODJA_DRUSTVA, ULOGA_PREDSJEDNIK } from './hijerarhija.js';
import { otvoreno, izbori, imeKorisnika, userRow } from './admin-render.js';

const $ = (id) => document.getElementById(id);
// Upisan tekst se pamti na SVAKI unos (ne tek pri crtanju): ponovno crtanje može doći u bilo kojem trenutku između dva unosa.
const upisano = new Map();
const q = async (promise) => {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
};
export const CEKA_KEY = 'lovac.korisnici.cekaju';

// Neodobreni prvi (njih admin traži), zatim po prezimenu.
export function sortUsers(users) {
  return [...users].sort((a, b) => (a.odobren - b.odobren)
    || String(a.prezime).localeCompare(String(b.prezime), 'bs')
    || String(a.ime).localeCompare(String(b.ime), 'bs'));
}

async function callRpc(fn, args) {
  const sb = getClient();
  if (!sb) throw new Error('Server nije podešen');
  const { error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message);
}

async function loadUsers() {
  const sb = getClient();
  if (!sb) throw new Error('Server nije podešen');
  // Server vraća najviše 1000 redova po zahtjevu, a bez poretka stranice nisu pouzdane: čita se po id-u, stranicu po stranicu.
  const all = await collectPages(async (from, to) => {
    const { data, error } = await sb.from('korisnici').select('*').order('id').range(from, to);
    if (error) throw new Error(error.message);
    return data || [];
  });
  return sortUsers(all);
}


export function initAdmin() {
  document.addEventListener('korisnici:promjena', renderPendingBadge);
  setTimeout(() => refreshPendingBadge(), 12000);
  setInterval(() => refreshPendingBadge(), 5 * 60000);
  const panel = $('korisnici');
  const status = $('korisnici-status');
  let users = [];
  let aktivnost = [];
  let pregledAkt = [];

  let filter = 'svi';
  let query = '';
  let sekcija = '';
  let sekData = { reviri: [], sekcije: [], clanovi: [], grupovodje: [], lovocuvari: [], drustvoUloge: [], revirVodje: [], grupe: [] };
  const sb = () => getClient();

  const sekcijaOpcije = () => {
    const rev = (id) => sekData.reviri.find((r) => r.id === id)?.naziv;
    const opts = sekData.sekcije.filter((x) => x.aktivno !== false)
      .map((x) => ({ id: x.id, tekst: rev(x.revir_id) ? `${x.naziv} (${rev(x.revir_id)})` : x.naziv }))
      .sort((x, y) => x.tekst.localeCompare(y.tekst, 'bs'));
    return `<option value="">Sve sekcije</option>${opts.map((o) => `<option value="${escapeHtml(o.id)}"${o.id === sekcija ? ' selected' : ''}>${escapeHtml(o.tekst)}</option>`).join('')}<option value="bez"${sekcija === 'bez' ? ' selected' : ''}>Bez sekcije</option>`;
  };

  const draw = () => {
    // Paneli "Upravljanje" koji su otvoreni SADA (događaj toggle stiže asinhrono, pa bi ponovno crtanje odmah poslije
    // dodira zatvorilo panel koji je lovac upravo otvorio).
    for (const d of $('korisnici-spisak').querySelectorAll('details.kor-vise')) {
      const id = d.closest('[data-id]')?.dataset.id;
      if (id) { if (d.open) otvoreno.add(id); else otvoreno.delete(id); }
    }
    const me = cachedProfile()?.id;
    const now = Date.now();
    const o = usersOverview(users, now);
    $('korisnici-ceka').textContent = String(o.ceka);
    $('kor-hero-probni').textContent = String(o.probni);
    $('kor-hero-odobreni').textContent = String(o.odobreni);
    $('kor-hero-admini').textContent = String(o.admini);
    $('kor-hero-uloge').textContent = users.length ? rolesText(rolesOverview(users, sekData, now)) : '';
    const counts = filterCounts(users, now, sekData);
    $('kor-filter').innerHTML = USER_FILTERS.map(([k, naziv]) => `<button type="button" data-filter="${k}" aria-pressed="${k === filter}">${naziv} (${counts[k]})</button>`).join('');
    $('kor-sekcija').innerHTML = sekcijaOpcije();
    const shown = reviewOrder(filterUsers(users, { filter, q: query, now, data: sekData, sekcija, extra: (u) => { const s = sectionLines(u.id, sekData); return [...s.traze, ...s.clan].join(' '); } }), now);
    $('korisnici-spisak').innerHTML = shown.map((u) => userRow(u, me, { ...sekData, aktivnost, pregledAkt }, users, now)).join('');
    // upisan tekst (ime, prezime, PIN) preživi ponovno crtanje kad stignu podaci sa servera
    $('korisnici-spisak').querySelectorAll('li[data-id] input[name]').forEach((inp) => {
      const v = upisano.get(`${inp.closest('li[data-id]').dataset.id}|${inp.name}`);
      if (v !== undefined) inp.value = v;
    });
    $('korisnici-prazno').hidden = shown.length > 0 || !users.length;
    // radnje koje traže drugi dodir (brisanje, uklanjanje iz sekcije, skidanje uloge)
    $('korisnici-spisak').querySelectorAll('[data-dvaput]').forEach((b) => {
      wireTwoTap(b, b.dataset.dvaput, () => act(b));
    });
  };

  const run = async (fn, okMsg) => {
    status.textContent = 'Šaljem…';
    try {
      await fn();
      upisano.clear(); // radnja je uspjela: upisano (ime, PIN) više ne treba vraćati
      status.textContent = '';
      toast(okMsg);
      // sekcije i uloge su se promijenile: svježi podaci prije ponovnog crtanja
      try { sekData = { ...sekData, ...(await downloadSekcije({ grupe: true })) }; } catch { /* ostaje keš */ }
      await render({ refresh: false });
    } catch (err) {
      status.textContent = err.message;
    }
  };

  // Otvoreno sa dugmeta: ako je značka tvrdila da neko čeka, a niko ne čeka, to se kaže (značka je bila zastarjela).
  let pocetniFilter = false;

  const render = async ({ refresh = true } = {}) => {
    status.textContent = 'Učitavam…';
    try {
      users = await loadUsers();
      status.textContent = '';
    } catch (err) {
      status.textContent = `Nema veze sa serverom (${err.message})`;
      return;
    }
    // Sekcije iz keša (ko je gdje i ko je šta); u pozadini se osvježe sa servera, bez keša se redovi jednostavno ne prikazuju.
    try { sekData = { ...sekData, ...((await idbGet('spiskovi', 'sekcije'))?.rows || {}) }; } catch { /* keš nije obavezan */ }
    saveSoft(CEKA_KEY, usersOverview(users).ceka + usersOverview(users).probni);
    saveSoft('lovac.korisnici.sazetak', usersOverview(users)); // prikazuje ga tab Struktura LD Grmeč
    document.dispatchEvent(new CustomEvent('korisnici:promjena'));
    if (pocetniFilter) {
      pocetniFilter = false;
      // Ko čeka odluku je u spisku prvi (reviewOrder): zaostala pretraga i izbor sekcije iz ranijeg otvaranja ga ne smiju sakriti.
      if (usersOverview(users).ceka + usersOverview(users).probni > 0) { query = ''; sekcija = ''; const t = $('kor-trazi'); if (t) t.value = ''; }
      if (usersOverview(users).ceka + usersOverview(users).probni === 0 && Number(localStorage.getItem('lovac.korisnici.stara') || 0) > 0) {
        status.textContent = 'Trenutno niko ne čeka odobrenje (broj na dugmetu je bio zastario).';
      }
    }
    draw();
    // Kad je ko bio online i koju verziju ima (migracija 059): u pozadini, spisak se ne čeka na to; bez tabele ili veze ostaje prazno.
    loadViewFlags().then((fl) => {
      if (!fl || JSON.stringify(fl) === JSON.stringify(pregledAkt)) return;
      pregledAkt = fl;
      draw();
    });
    sb().from('aktivnost').select('*').then(({ data: akt, error: aErr }) => {
      const novo = aErr ? [] : (akt || []);
      if (JSON.stringify(novo) === JSON.stringify(aktivnost)) return;
      aktivnost = novo;
      draw();
    }).catch(() => { /* ostaje kako je */ });
    // Zahtjevi za ulogu grupovođe (migracija 055) u pozadini: spisak se ne čeka na njih; bez tabele ili veze ostaje prazno.
    sb().from('zahtjevi_grupovodje').select('*').then(({ data: gvz, error: gvErr }) => {
      const novi = gvErr ? [] : (gvz || []);
      // Ponovno crtanje samo kad se nešto promijenilo: svako crtanje poništi izbor u listama koje admin upravo bira.
      if (JSON.stringify(novi) === JSON.stringify(sekData.gvZahtjevi || [])) return;
      sekData = { ...sekData, gvZahtjevi: novi };
      draw();
    }).catch(() => { /* ostaje kako je */ });
    if (refresh) downloadSekcije({ grupe: true }).then((d) => { sekData = { ...sekData, ...d }; draw(); }).catch(() => { /* ostaje keš */ });
  };

  // jedna radnja nad korisnikom; poziva je običan klik i drugi dodir
  const act = async (btn) => {
    const row = btn.closest('[data-id]');
    const u = users.find((x) => x.id === row?.dataset.id);
    if (!u) return;
    const sekRow = btn.closest('[data-sid]');
    const val = (ime) => row.querySelector(`select[data-izbor="${ime}"]`)?.value || '';
    const led = (sid) => sekData.sekcije.find((x) => x.id === sid);
    const need = (v, poruka) => { if (!v) status.textContent = poruka; return Boolean(v); };
    switch (btn.dataset.akcija) {
      case 'odobri': {
        const reqs = u.odobren ? [] : approvableRequests(u.id, sekData);
        await run(async () => {
          await callRpc('admin_odobri', { p_korisnik: u.id, p_odobren: !u.odobren });
          // Odobren nalog sa zahtjevom za sekciju: odmah ga primi u traženu sekciju (admin smije; inače bi čekao u drugom ekranu).
          for (const r of reqs) {
            const { error } = await sb().from('sekcija_clanovi').update({ status: 'odobren' }).eq('sekcija_id', r.sekcija_id).eq('korisnik_id', u.id);
            if (error) throw new Error(`Nalog je odobren, ali prijem u sekciju nije uspio: ${error.message}`);
          }
        }, u.odobren ? 'Pristup opozvan' : reqs.length ? 'Korisnik odobren i primljen u sekciju' : 'Korisnik odobren');
        break;
      }
      case 'gv-zahtjev-odobri':
        await run(() => callRpc('odobri_grupovodju', { p_korisnik: u.id }), 'Grupovođa odobren: nalog, sekcija i grupa su napravljeni');
        break;
      case 'gv-zahtjev-odbij':
        await run(async () => {
          const { error } = await sb().from('zahtjevi_grupovodje').delete().eq('korisnik_id', u.id);
          if (error) throw new Error(error.message);
        }, 'Zahtjev za grupovođu odbijen');
        break;
      case 'obrisi':
        await run(() => callRpc('admin_obrisi_korisnika', { p_korisnik: u.id }), 'Korisnik obrisan');
        break;
      case 'admin':
        await run(() => callRpc('admin_postavi_ulogu', { p_korisnik: u.id, p_admin: !u.is_admin }), 'Uloga promijenjena');
        break;
      case 'pregled': {
        // korisnik ostaje u aplikaciji, samo se ne prikazuje u Članovi i grupe / Struktura LD (migracija 049)
        const skriven = (sekData.izvanPregleda || []).some((x) => x.korisnik_id === u.id);
        await run(async () => {
          const { error } = skriven
            ? await sb().from('izvan_pregleda').delete().eq('korisnik_id', u.id)
            : await sb().from('izvan_pregleda').insert({ korisnik_id: u.id, postavio: cachedProfile()?.id });
          if (error) throw new Error(error.code === 'PGRST205' ? 'Server još nema migraciju 049 (izvan_pregleda)' : error.message);
          sekData = { ...sekData, izvanPregleda: skriven ? sekData.izvanPregleda.filter((x) => x.korisnik_id !== u.id) : [...(sekData.izvanPregleda || []), { korisnik_id: u.id }] };
        }, skriven ? 'Vraćen u preglede' : 'Sklonjen iz pregleda');
        break;
      }
      case 'ime': {
        const ime = row.querySelector('input[name="novo-ime"]').value;
        const prezime = row.querySelector('input[name="novo-prezime"]').value;
        await run(() => renameUser({ userId: u.id, ime, prezime, nadimak: u.nadimak || '' }), 'Ime i prezime su promijenjeni (prijava ide novim imenom)');
        break;
      }
      case 'akt-pregled': {
        // Označeni korisnik smije vidjeti zadnje prijave (060); admin postavlja i skida oznaku.
        const ima = pregledAkt.some((r) => r.korisnik_id === u.id);
        await run(async () => {
          const q = ima
            ? sb().from('aktivnost_pregled').delete().eq('korisnik_id', u.id)
            : sb().from('aktivnost_pregled').insert({ korisnik_id: u.id, postavio: cachedProfile()?.id });
          const { error } = await q;
          if (error) throw new Error(/PGRST205|42P01/.test(`${error.code}`) ? 'Server još nema ovu mogućnost (migracija 060)' : error.message);
          pregledAkt = ima ? pregledAkt.filter((r) => r.korisnik_id !== u.id) : [...pregledAkt, { korisnik_id: u.id }];
        }, ima ? 'Pregled zadnjih prijava ukinut' : 'Pregled zadnjih prijava dozvoljen');
        break;
      }
      case 'pin': {
        const pin = row.querySelector('input[name="novi-pin"]').value;
        const err = validatePin(pin);
        if (err) { status.textContent = err; return; }
        await run(() => callRpc('admin_reset_pin', { p_korisnik: u.id, p_pin: pin }), 'PIN promijenjen');
        break;
      }
      case 'premjesti': {
        const from = sekRow?.dataset.sid;
        const to = sekRow?.querySelector('select[data-izbor^="cilj:"]')?.value;
        if (!need(to, 'Izaberi sekciju u koju se premješta')) return;
        if (sekRow.dataset.status === 'ceka') {
          // zahtjev: server prebacuje i bilježi odluku "prebačen" (podnosilac dobija obavijest)
          await run(() => callRpc('premjesti_zahtjev', { p_iz: from, p_u: to, p_korisnik: u.id }), 'Zahtjev prebačen u drugu sekciju');
        } else {
          // član: prvo upis u novu sekciju, pa brisanje iz stare (ako pukne usred puta, ostaje u obje, ništa se ne gubi)
          await run(async () => {
            await q(sb().from('sekcija_clanovi').insert({ sekcija_id: to, korisnik_id: u.id, status: 'odobren' }));
            await q(sb().from('sekcija_clanovi').delete().eq('sekcija_id', from).eq('korisnik_id', u.id));
            if (led(from)?.grupovodja_id === u.id) await q(sb().from('sekcije').update({ grupovodja_id: null }).eq('id', from));
          }, `Premješten u ${sekcijaNaziv(to)}`);
        }
        break;
      }
      case 'ukloni-sek': {
        const from = sekRow?.dataset.sid;
        await run(async () => {
          await q(sb().from('sekcija_clanovi').delete().eq('sekcija_id', from).eq('korisnik_id', u.id));
          if (led(from)?.grupovodja_id === u.id) await q(sb().from('sekcije').update({ grupovodja_id: null }).eq('id', from));
        }, sekRow.dataset.status === 'ceka' ? 'Zahtjev odbijen' : 'Uklonjen iz sekcije');
        break;
      }
      case 'dodaj-sek': {
        const to = val('dodaj');
        if (!need(to, 'Izaberi sekciju')) return;
        await run(() => q(sb().from('sekcija_clanovi').insert({ sekcija_id: to, korisnik_id: u.id, status: 'odobren' })), `Dodan u ${sekcijaNaziv(to)}`);
        break;
      }
      case 'gv-postavi': {
        const to = val('gv');
        if (!need(to, 'Izaberi sekciju')) return;
        await run(() => q(sb().from('sekcije').update({ grupovodja_id: u.id }).eq('id', to)), `${u.ime} ${u.prezime} je lovovođa sekcije: ${sekcijaNaziv(to)}`);
        break;
      }
      case 'gv-skini': {
        const sid = btn.closest('[data-sid]').dataset.sid;
        await run(() => q(sb().from('sekcije').update({ grupovodja_id: null }).eq('id', sid).eq('grupovodja_id', u.id)), 'Lovovođa sekcije skinut sa sekcije');
        break;
      }
      case 'gg-postavi': {
        const to = val('gg');
        if (!need(to, 'Izaberi sekciju')) return;
        const sek = sekData.sekcije.find((x) => x.id === to);
        await run(() => assignRole(sb(), 'grupovodja_grupe', { userId: u.id, sekcija: sek }), `${u.ime} ${u.prezime} je grupovođa grupe: ${sekcijaNaziv(to)}`);
        break;
      }
      case 'gg-skini': {
        const gid = btn.closest('[data-gid]').dataset.gid;
        await run(() => q(sb().from('grupe').delete().eq('id', gid)), 'Grupa je uklonjena');
        break;
      }
      case 'pred-postavi':
        await run(() => q(sb().from('drustvo_uloge').insert({ korisnik_id: u.id, uloga: ULOGA_PREDSJEDNIK })), `${u.ime} ${u.prezime} je predsjednik`);
        break;
      case 'pred-skini':
        await run(() => q(sb().from('drustvo_uloge').delete().eq('korisnik_id', u.id).eq('uloga', ULOGA_PREDSJEDNIK)), 'Predsjednik skinut');
        break;
      case 'lcd-postavi':
        await run(() => q(sb().from('drustvo_uloge').insert({ korisnik_id: u.id, uloga: ULOGA_LOVOCUVAR })), `${u.ime} ${u.prezime} je lovočuvar društva`);
        break;
      case 'lcd-skini':
        await run(() => q(sb().from('drustvo_uloge').delete().eq('korisnik_id', u.id).eq('uloga', ULOGA_LOVOCUVAR)), 'Lovočuvar društva skinut');
        break;
      case 'ldd-postavi':
        await run(() => q(sb().from('drustvo_uloge').insert({ korisnik_id: u.id, uloga: ULOGA_LOVOVODJA_DRUSTVA })), `${u.ime} ${u.prezime} je lovovođa društva`);
        break;
      case 'ldd-skini':
        await run(() => q(sb().from('drustvo_uloge').delete().eq('korisnik_id', u.id).eq('uloga', ULOGA_LOVOVODJA_DRUSTVA)), 'Lovovođa društva skinut');
        break;
      case 'lvr-postavi': {
        const to = val('lvr');
        if (!need(to, 'Izaberi revir')) return;
        await run(async () => {
          // jedan lovovođa po reviru: sadašnji se prvo skida (server to traži), pa ide novi
          await q(sb().from('revir_vodje').delete().eq('revir_id', to));
          await q(sb().from('revir_vodje').insert({ revir_id: to, korisnik_id: u.id }));
        }, `${u.ime} ${u.prezime} je lovovođa revira`);
        break;
      }
      case 'lvr-skini': {
        const rid = btn.closest('[data-revir]').dataset.revir;
        await run(() => q(sb().from('revir_vodje').delete().eq('korisnik_id', u.id).eq('revir_id', rid)), 'Lovovođa revira skinut');
        break;
      }
      default:
    }
  };
  const sekcijaNaziv = (id) => sekData.sekcije.find((x) => x.id === id)?.naziv || 'sekciju';

  $('korisnici-spisak').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-akcija]');
    if (!btn || btn.dataset.dvaput) return;
    act(btn);
  });
  $('korisnici-spisak').addEventListener('change', (e) => {
    const sel = e.target.closest('select[data-izbor]');
    const id = sel?.closest('[data-id]')?.dataset.id;
    if (id) izbori.set(`${id}|${sel.dataset.izbor}`, sel.value);
  });

  $('korisnici-spisak').addEventListener('input', (e) => {
    const inp = e.target;
    const id = inp.closest?.('li[data-id]')?.dataset.id;
    if (id && inp.name) upisano.set(`${id}|${inp.name}`, inp.value);
  });
  $('korisnici-spisak').addEventListener('toggle', (e) => {
    const id = e.target.closest?.('[data-id]')?.dataset.id;
    if (!id || !e.target.matches('details.kor-vise')) return;
    if (e.target.open) otvoreno.add(id); else otvoreno.delete(id);
  }, true);
  $('kor-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (b) { filter = b.dataset.filter; draw(); }
  });
  $('kor-sekcija').addEventListener('change', (e) => { sekcija = e.target.value; draw(); });
  $('kor-trazi').addEventListener('input', (e) => { query = e.target.value; draw(); });

  $('btn-korisnici').addEventListener('click', async () => {
    $('postavke').hidden = true;
    panel.hidden = false;
    pocetniFilter = true;
    try { localStorage.setItem('lovac.korisnici.stara', String(JSON.parse(localStorage.getItem(CEKA_KEY) || '0') || 0)); } catch { /* nije bitno */ }
    await render();
  });
  $('btn-korisnici-zatvori').addEventListener('click', () => { panel.hidden = true; });
  $('btn-korisnici-osvjezi').addEventListener('click', render);
  $('btn-korisnici-novi').addEventListener('click', () => document.dispatchEvent(new CustomEvent('lovac:novi', {})));
  registerBackHandler(() => {
    if (panel.hidden) return false;
    panel.hidden = true;
    return true;
  });
}

// Broj neodobrenih (probni + čekaju) jednim laganim HEAD upitom: značka se ne smije oslanjati na zadnje otvaranje ekrana,
// jer se stanje u međuvremenu mijenja (odobri ga grupovođa/lovočuvar, nalog se obriše).
let zadnjaProvjera = 0;
export async function refreshPendingBadge({ force = false } = {}) {
  if (!cachedProfile()?.is_admin) return;
  if (!force && Date.now() - zadnjaProvjera < 60000) return;
  const sb = getClient();
  if (!sb || connectionQuality() === 'nema') return;
  zadnjaProvjera = Date.now();
  try {
    const { count, error } = await sb.from('korisnici').select('id', { count: 'exact', head: true }).eq('odobren', false);
    if (error || count == null) return;
    saveSoft(CEKA_KEY, count);
    renderPendingBadge();
  } catch { /* značka ostaje kakva je */ }
}

// Značka na dugmetu "Korisnici i odobrenja": koliko ih čeka odluku (iz zadnjeg učitavanja, bez dodatnih zahtjeva).
export function renderPendingBadge() {
  const el = $('korisnici-znacka');
  if (!el) return;
  let n = 0;
  try { n = Number(JSON.parse(localStorage.getItem(CEKA_KEY) || '0')) || 0; } catch { /* nije bitno */ }
  el.textContent = pendingBadgeText(n);
  el.hidden = n <= 0;
}

// Prikaz admin dijela postavki prema keširanom profilu (server svejedno provjerava).
export function refreshAdminVisibility() {
  const sec = $('postavke-admin');
  if (sec) sec.hidden = !cachedProfile()?.is_admin;
  renderPendingBadge();
  refreshPendingBadge();
}
