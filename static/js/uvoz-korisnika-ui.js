// Ekran "Uvoz korisnika" (admin): tabela → provjera bez izmjena → pravljenje naloga, uloga i grupa red po red.
// Logika je u uvoz-korisnika.js; ovdje su samo DOM i veza sa serverom.
import { cachedProfile, getClient, provisionUser, syntheticEmail } from './auth.js';
import { cachedSekcije, downloadSekcije } from './sekcije-ui.js';
import { memberName } from './dijeljenje-ui.js';
import { connectionQuality } from './net.js';
import { loadJSON } from './storage.js';
import { assignRole } from './uloge-dodjela.js';
import { saveFile } from './dijeljenje.js';
import { toCsv } from './odstrel.js';
import { toast, registerBackHandler, escapeHtml } from './ui.js';
import { parseTable, mapRows, planImport, executionOrder, runImport, resultColumns, summaryText, KOLONE_NASLOVI } from './uvoz-korisnika.js';

const $ = (id) => document.getElementById(id);
const PRIKAZ_GRESAKA = 150;

// Interni emailovi postojećih članova (da se već postojeći nalog prepozna prije slanja)
function existingEmails() {
  const out = new Set();
  for (const u of loadJSON('lovac.clanovi', [])) {
    try { out.add(syntheticEmail(u.ime, u.prezime, u.nadimak || '')); } catch { /* nepotpun zapis */ }
  }
  return out;
}

export function initUvozKorisnika() {
  const screen = $('uvoz-korisnika');
  if (!screen) return;
  let ctx = null;
  let plan = null;
  let rezultati = [];
  let osvjezeno = null;
  let tece = false;
  let zaustavi = false;

  const status = (t) => { $('uvoz-status').textContent = t; };
  const reset = () => {
    plan = null; rezultati = [];
    $('uvoz-izvjestaj').hidden = true; $('uvoz-rezultat').hidden = true;
    $('btn-uvoz-pokreni').disabled = true;
  };

  const open = async () => {
    if (!cachedProfile()?.is_admin) { toast('Uvoz korisnika je samo za administratora'); return; }
    screen.hidden = false;
    reset(); status('');
    ctx = await cachedSekcije();
    // Svježi podaci o strukturi (sekcije, grupe) su potrebni za provjeru: provjera ih čeka ako još nisu stigli.
    osvjezeno = downloadSekcije({ grupe: true }).then((d) => { ctx = { ...ctx, ...d }; }).catch(() => {});
  };
  const close = () => { if (tece) { toast('Uvoz je u toku — prvo ga zaustavi'); return; } screen.hidden = true; };

  const provjeri = async () => {
    if (osvjezeno) { status('Učitavam strukturu…'); await osvjezeno; status(''); }
    const tekst = $('uvoz-tekst').value;
    if (!tekst.trim()) { status('Zalijepi redove ili izaberi CSV fajl.'); return; }
    const { redovi, zaglavlje } = mapRows(parseTable(tekst));
    if (!redovi.length) { status('Tabela nema nijedan red.'); return; }
    plan = planImport(redovi, ctx || {}, existingEmails(), memberName);
    const n = plan.ok.length; const g = plan.greske.length;
    const vodstvo = plan.ok.filter((p) => p.ulogaId !== 'clan').length;
    const grupe = plan.ok.filter((p) => p.ulogaId === 'grupovodja_grupe').length;
    const bezPina = plan.ok.filter((p) => !p.sifra).length;
    $('uvoz-brojke').innerHTML = `<div class="ld-ploca"><b>${plan.ukupno}</b><span>redova</span></div>
      <div class="ld-ploca"><b>${n}</b><span>ispravnih</span></div>
      <div class="ld-ploca" data-ima="${g > 0}"><b>${g}</b><span>sa greškom</span></div>
      <div class="ld-ploca"><b>${vodstvo}</b><span>sa ulogom vodstva</span></div>
      <div class="ld-ploca"><b>${grupe}</b><span>novih grupa</span></div>
      <div class="ld-ploca"><b>${bezPina}</b><span>PIN se generiše</span></div>`;
    const pokaz = plan.greske.slice(0, PRIKAZ_GRESAKA);
    $('uvoz-greske').innerHTML = pokaz.map((p) => `<li data-red="${p.red}"><b>Red ${p.red}</b> · ${escapeHtml(`${p.ime} ${p.prezime}`.trim() || '—')}: ${escapeHtml(p.greske.join('; '))}</li>`).join('')
      + (plan.greske.length > PRIKAZ_GRESAKA ? `<li class="sitno">… i još ${plan.greske.length - PRIKAZ_GRESAKA} redova sa greškom</li>` : '');
    $('uvoz-izvjestaj').hidden = false;
    $('uvoz-rezultat').hidden = true;
    $('btn-uvoz-pokreni').disabled = !n;
    $('btn-uvoz-pokreni').textContent = n ? `Napravi ${n} naloga${g ? ` (preskače ${g} sa greškom)` : ''}` : 'Nema ispravnih redova';
    status(zaglavlje ? '' : 'Zaglavlje nije prepoznato: koristi se redoslijed kolona IME, PREZIME, ŠIFRA, ULOGA, REVIR, SEKCIJA, GRUPA, NADIMAK.');
  };

  const izvrsi = async () => {
    if (!plan?.ok.length || tece) return;
    if (!getClient() || connectionQuality() === 'nema') { status('Za pravljenje naloga potreban je internet.'); return; }
    tece = true; zaustavi = false;
    $('btn-uvoz-pokreni').disabled = true; $('btn-uvoz-stani').hidden = false;
    $('uvoz-napredak').hidden = false; $('uvoz-napredak').max = plan.ok.length; $('uvoz-napredak').value = 0;
    const sb = getClient();
    // postojeće grupe: ključ je isti kao u planu (sekcija | normalizovano ime grupovođe)
    const postojece = new Map();
    for (const p of plan.ok) {
      if (!p.grupaKljuc || p.ulogaId === 'grupovodja_grupe') continue;
      const [sid, ime] = p.grupaKljuc.split('|');
      const g = (ctx?.grupe || []).find((x) => x.sekcija_id === sid && normName(memberName(x.grupovodja_id)) === ime);
      if (g) postojece.set(p.grupaKljuc, g.id);
    }
    const sekcijaZa = (id) => (ctx?.sekcije || []).find((s) => s.id === id);
    const deps = {
      provision: (a) => provisionUser(a),
      assign: (uloga, { userId, sekcijaId }) => assignRole(sb, uloga, { userId, sekcija: sekcijaZa(sekcijaId) }),
      findGroup: async (sekcijaId, userId) => {
        const { data } = await sb.from('grupe').select('id').eq('sekcija_id', sekcijaId).eq('grupovodja_id', userId);
        return data?.[0]?.id || null;
      },
      toGroup: async (sekcijaId, userId, grupaId) => {
        const { error } = await sb.rpc('dodijeli_grupu', { p_sekcija: sekcijaId, p_korisnik: userId, p_grupa: grupaId });
        if (error) throw new Error(error.message);
      },
      pause: () => new Promise((r) => setTimeout(r, 120)), // ne opterećuje besplatni server
    };
    const { rezultati: r, prekinuto } = await runImport(executionOrder(plan.ok), deps, {
      postojece, stop: () => zaustavi,
      onProgress: (n, ukupno) => { $('uvoz-napredak').value = n; status(`Pravim naloge… ${n} / ${ukupno}`); },
    });
    rezultati = r;
    tece = false;
    $('btn-uvoz-stani').hidden = true; $('uvoz-napredak').hidden = true;
    const brojke = {
      napravljeno: r.filter((x) => !x.greska && !x.preskoceno).length,
      djelimicno: r.filter((x) => x.djelimicno).length,
      preskoceno: r.filter((x) => x.preskoceno).length,
      greske: r.filter((x) => x.greska).length + (plan?.greske.length || 0),
    };
    $('uvoz-rezultat-tekst').textContent = `${summaryText(brojke)}${prekinuto ? '. Uvoz je prekinut: ponovi ga, već napravljeni nalozi se preskaču.' : '.'}`;
    $('uvoz-rezultat').hidden = false;
    status('');
    downloadSekcije({ grupe: true }).then((d) => { ctx = { ...ctx, ...d }; }).catch(() => {});
    document.dispatchEvent(new CustomEvent('korisnici:promjena'));
  };

  const normName = (s) => String(s || '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

  const izvezi = () => {
    if (!rezultati.length) return;
    const csv = toCsv(rezultati, resultColumns());
    const kako = saveFile(`uvoz-korisnika-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv', csv);
    toast(kako === 'preuzimanja' ? 'Sačuvano u Preuzimanja/Lovac' : 'Spisak je spreman');
  };

  const predlozak = () => {
    const csv = toCsv([
      { ime: 'Ado', prezime: 'Primjer', sifra: '', uloga: 'Grupovođa', revir: 'Krupa', sekcija: 'Krupa 1', grupa: '', nadimak: '' },
      { ime: 'Beno', prezime: 'Primjer', sifra: '', uloga: 'Lovac', revir: 'Krupa', sekcija: 'Krupa 1', grupa: 'Ado Primjer', nadimak: '' },
    ], KOLONE_NASLOVI.map((label, i) => ({ key: ['ime', 'prezime', 'sifra', 'uloga', 'revir', 'sekcija', 'grupa', 'nadimak'][i], label })));
    saveFile('uvoz-korisnika-predlozak.csv', 'text/csv', csv);
    toast('Predložak je spreman');
  };

  $('btn-korisnici-uvoz')?.addEventListener('click', open);
  $('btn-uvoz-zatvori').addEventListener('click', close);
  registerBackHandler(() => { if (screen.hidden) return false; close(); return true; });
  $('btn-uvoz-provjeri').addEventListener('click', provjeri);
  $('uvoz-tekst').addEventListener('input', reset);
  $('uvoz-fajl').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    $('uvoz-tekst').value = await f.text();
    e.target.value = '';
    provjeri();
  });
  // pravljenje naloga je nepovratno: drugi dodir (natpis dugmeta se mijenja sa brojem naloga, pa se čuva trenutni)
  let natpis = ''; let tajmer = null;
  $('btn-uvoz-pokreni').addEventListener('click', () => {
    const b = $('btn-uvoz-pokreni');
    if (!b.dataset.potvrda) {
      natpis = b.textContent; b.dataset.potvrda = '1'; b.textContent = 'Dodirni ponovo — pravi naloge';
      tajmer = setTimeout(() => { delete b.dataset.potvrda; b.textContent = natpis; }, 4000);
      return;
    }
    clearTimeout(tajmer); delete b.dataset.potvrda; b.textContent = natpis;
    izvrsi();
  });
  $('btn-uvoz-stani').addEventListener('click', () => { zaustavi = true; status('Zaustavljam poslije trenutnog reda…'); });
  $('btn-uvoz-izvoz').addEventListener('click', izvezi);
  $('btn-uvoz-predlozak').addEventListener('click', predlozak);
}
