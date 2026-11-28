// Ekran "Novi lovac": admin, lovočuvar i lovovođa sekcije prave nalog i odmah dodaju lovca u sekciju;
// običan član sekcije samo PREDLAŽE — nalog ne radi dok ga lovovođa sekcije (ili admin) ne odobri.

import { cachedProfile, provisionUser, getClient } from './auth.js';
import { cachedSekcije, downloadSekcije } from './sekcije-ui.js';
import { myStatus, creationMode } from './sekcije.js';
import { toast, registerBackHandler, escapeHtml } from './ui.js';
import { ULOGE_NOVOG, assignRole } from './uloge-dodjela.js';
import { memberName } from './dijeljenje-ui.js';

const $ = (id) => document.getElementById(id);

export function initNoviLovac() {
  const screen = $('lovac-novi');
  const form = $('forma-lovac-novi');
  let allowed = []; // [{ sekcija, mode }]
  let ctxAll = { reviri: [], grupe: [], clanovi: [] };
  const NOVA = '__nova'; // izbor "nova grupa": lovac postaje grupovođa nove grupe u sekciji

  const me = () => cachedProfile();

  let grupaId = null; // lovac se pravi odmah u ovoj grupi (iz Struktura LD Grmeč)
  const open = async (sekcijaId, uloga, grupa) => {
    grupaId = grupa?.id || null;
    let ctx = await cachedSekcije();
    // Prvi put (prazan keš) sekcije se čekaju sa servera: bez njih bi admin dobio "nemaš pravo" iako ga ima.
    if (!ctx.sekcije.length) ctx = { ...ctx, ...(await downloadSekcije().catch(() => ({}))) };
    allowed = ctx.sekcije
      .filter((s) => s.aktivno !== false)
      .map((s) => ({ sekcija: s, mode: creationMode(myStatus(s, ctx.clanovi, me()?.id, Boolean(me()?.is_admin), ctx.lovocuvari)) }))
      .filter((x) => x.mode);
    if (!allowed.length) { toast('Nemaš pravo da praviš naloge'); return; }
    ctxAll = ctx;
    fillRevir(sekcijaId);
    // Grupe se preuzimaju u pozadini (ne čeka se server); izbor grupe se tada samo dopuni.
    if (!(ctx.grupe || []).length) downloadSekcije({ grupe: true }).then((d) => { ctxAll = { ...ctxAll, ...d }; if (!screen.hidden) fillGrupe(); }).catch(() => {});
    // Administrator pri pravljenju naloga odmah bira i ulogu (Korisnici i odobrenja → Novi korisnik)
    const admin = Boolean(me()?.is_admin);
    $('ln-uloga-blok').hidden = !admin;
    $('ln-uloga').innerHTML = ULOGE_NOVOG.map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.tekst)}</option>`).join('');
    if (uloga && [...$('ln-uloga').options].some((x) => x.value === uloga)) $('ln-uloga').value = uloga;
    $('ln-grupa-tekst').hidden = !grupaId;
    $('ln-grupa-izbor-blok').hidden = Boolean(grupaId);
    if (grupaId) {
      $('ln-grupa-tekst').textContent = `Novi lovac odmah ulazi u grupu: ${grupa.tekst || 'izabrana grupa'}.`;
      $('ln-uloga-blok').hidden = true;
      if ([...$('ln-sekcija').options].some((x) => x.value === sekcijaId)) $('ln-sekcija').value = sekcijaId;
    }
    $('ln-gotovo').hidden = true;
    form.hidden = false;
    $('ln-status').textContent = '';
    syncHint();
    screen.hidden = false;
  };

  // Redoslijed izbora: revir → sekcija u tom reviru → grupa (postojeća, nova ili bez grupe).
  const fillRevir = (sekcijaId) => {
    // Administrator vidi i revire koji još nemaju sekcije (npr. Jezerski), ostali samo revire u kojima smiju praviti naloge.
    const reviri = (ctxAll.reviri || []).filter((r) => r.aktivno !== false
      && (me()?.is_admin || allowed.some((x) => x.sekcija.revir_id === r.id)));
    const cilj = allowed.find((x) => x.sekcija.id === sekcijaId)?.sekcija.revir_id || reviri[0]?.id;
    $('ln-revir').innerHTML = reviri.map((r) => `<option value="${escapeHtml(r.id)}"${r.id === cilj ? ' selected' : ''}>${escapeHtml(r.naziv)}</option>`).join('');
    fillSekcije(sekcijaId);
  };
  const fillSekcije = (sekcijaId) => {
    const revir = $('ln-revir').value;
    const list = allowed.filter((x) => !revir || x.sekcija.revir_id === revir);
    $('ln-sekcija').innerHTML = !list.length ? '<option value="">— revir još nema sekcija —</option>' : list.map((x) => `<option value="${escapeHtml(x.sekcija.id)}"${x.sekcija.id === sekcijaId ? ' selected' : ''}>${escapeHtml(x.sekcija.naziv)}</option>`).join('');
    fillGrupe();
    syncHint();
  };
  const fillGrupe = () => {
    const sel = $('ln-grupa-izbor');
    const prev = sel.value;
    const sek = $('ln-sekcija').value;
    const grupe = (ctxAll.grupe || []).filter((g) => g.sekcija_id === sek);
    const ime = (id) => { const n = memberName(id); return n && n !== id ? n : ''; };
    sel.innerHTML = '<option value="">Bez grupe (rasporedit će ga lovovođa)</option>'
      + grupe.map((g) => `<option value="${escapeHtml(g.id)}">Grupa${ime(g.grupovodja_id) ? ` — grupovođa ${escapeHtml(ime(g.grupovodja_id))}` : ''}</option>`).join('')
      + `<option value="${NOVA}">Nova grupa (ovaj lovac je grupovođa)</option>`;
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    $('ln-grupa-izbor-blok').hidden = Boolean(grupaId) || modeFor(sek) !== 'direct';
  };

  const modeFor = (sekcijaId) => allowed.find((x) => x.sekcija.id === sekcijaId)?.mode;
  const syncHint = () => {
    $('ln-uputa').textContent = modeFor($('ln-sekcija').value) === 'direct'
      ? 'Nalog je odmah odobren i lovac je odmah član sekcije.'
      : 'Ti predlažeš lovca: nalog će raditi tek kad ga lovovođa sekcije odobri (najviše 5 predloga odjednom).';
    $('btn-ln-posalji').textContent = modeFor($('ln-sekcija').value) === 'direct' ? 'Napravi nalog' : 'Predloži lovca';
  };

  const close = () => { screen.hidden = true; form.reset(); };
  $('btn-ln-zatvori').addEventListener('click', close);
  $('ln-revir').addEventListener('change', () => fillSekcije(''));
  $('ln-sekcija').addEventListener('change', () => { fillGrupe(); syncHint(); });
  registerBackHandler(() => { if (screen.hidden) return false; close(); return true; });
  document.addEventListener('lovac:novi', (e) => open(e.detail?.sekcijaId, e.detail?.uloga, e.detail?.grupaId ? { id: e.detail.grupaId, tekst: e.detail.grupaTekst } : null));
  $('btn-ln-jos').addEventListener('click', () => { $('ln-gotovo').hidden = true; form.hidden = false; form.reset(); syncHint(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const sekcijaId = fd.get('sekcija');
    const status = $('ln-status');
    if (!sekcijaId) { status.textContent = 'Ovaj revir još nema sekcija: prvo napravi sekciju (Meni → Sekcije i pristup), pa dodaj lovca.'; return; }
    const btn = $('btn-ln-posalji');
    status.textContent = 'Šaljem…';
    btn.disabled = true;
    try {
      const r = await provisionUser({ ime: fd.get('ime'), prezime: fd.get('prezime'), nadimak: fd.get('nadimak'), pin: fd.get('pin'), sekcijaId });
      const ime = `${String(fd.get('ime')).trim()} ${String(fd.get('prezime')).trim()}`;
      const direct = r.odobren;
      status.textContent = '';
      let ulogaGreska = '';
      const izborGrupe = grupaId ? '' : String(fd.get('grupa') || '');
      const uloga = izborGrupe === NOVA ? 'grupovodja_grupe' : ($('ln-uloga-blok').hidden ? 'clan' : fd.get('uloga'));
      if (direct && uloga !== 'clan') {
        try {
          await assignRole(getClient(), uloga, { userId: r.id, sekcija: allowed.find((x) => x.sekcija.id === sekcijaId).sekcija });
        } catch (err) { ulogaGreska = ` Uloga nije postavljena (${err.message}) — postavi je u Korisnici → Upravljanje → Uloge.`; }
      }
      if (direct && (grupaId || (izborGrupe && izborGrupe !== NOVA))) {
        const { error } = await getClient().rpc('dodijeli_grupu', { p_sekcija: sekcijaId, p_korisnik: r.id, p_grupa: grupaId || izborGrupe });
        if (error) ulogaGreska = ` Lovac nije dodan u grupu (${error.message}) — dodaj ga u kartici Grupe.`;
      }
      $('ln-gotovo-tekst').textContent = direct
        ? `${ime} je dodan u sekciju i može se prijaviti imenom, prezimenom i PIN-om.${ulogaGreska}`
        : `${ime} je predložen. Može se prijaviti tek kad lovovođa sekcije odobri.`;
      form.hidden = true;
      $('ln-gotovo').hidden = false;
      downloadSekcije().then(() => $('btn-korisnici-osvjezi')?.click()).catch(() => {});
    } catch (err) {
      status.textContent = /fetch|network|timeout/i.test(err.message) || err.name === 'TimeoutError'
        ? 'Potreban je internet za pravljenje naloga.' : err.message;
    } finally {
      btn.disabled = false;
    }
  });
}
