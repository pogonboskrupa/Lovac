// Crtanje kartice korisnika u ekranu Korisnici i odobrenja (čiste funkcije koje vraćaju HTML; stanje otvorenih panela i
// izbora u listama je ovdje, da preživi ponovno crtanje). Radnje i veza sa serverom su u admin.js.

import { escapeHtml } from './ui.js';
import { initialsOf } from './lokacija.js';
import { profileRoles } from './profil.js';
import { requestFor, requestLine } from './grupovodja-zahtjev.js';
import { onlineText, versionText, versionState, latestKnown } from './aktivnost.js';
import { userState, STATE_LABELS, sectionLines, approvableRequests, approveLabel, registeredText, roleInfo, sectionTargets, addTargets, leaderTargets, rolesText } from './korisnici-pregled.js';
import { isElsewhere } from './grupe.js';
import { trialLeftText } from './probni.js';
import { drustvoSlot, revirVodjaTargets, ULOGA_LOVOCUVAR, ULOGA_LOVOVODJA_DRUSTVA, ULOGA_PREDSJEDNIK } from './hijerarhija.js';

// Otvoreni paneli "Upravljanje" ostaju otvoreni poslije ponovnog crtanja (poslije svake radnje lista se osvježi),
// a izbor u padajućim listama se pamti po korisniku (podaci sa servera stižu i dok admin bira).
export const otvoreno = new Set();
export const izbori = new Map();
const izbor = (uid, ime) => izbori.get(`${uid}|${ime}`) || '';

const select = (uid, ime, placeholder, options, label) => {
  const cur = izbor(uid, ime);
  return `<select data-izbor="${escapeHtml(ime)}" aria-label="${escapeHtml(label)}"><option value="">${escapeHtml(placeholder)}</option>${options.map((o) => `<option value="${escapeHtml(o.id)}"${o.id === cur ? ' selected' : ''}>${escapeHtml(o.tekst)}</option>`).join('')}</select>`;
};

function sectionsBlock(u, info, data) {
  const rows = [...info.clan.map((c) => ({ ...c, status: 'odobren' })), ...info.traze.map((c) => ({ ...c, status: 'ceka' }))];
  const targets = sectionTargets(u.id, data);
  const addable = addTargets(u.id, data);
  const list = rows.map((m) => `
    <div class="kor-sek" data-sid="${escapeHtml(m.id)}" data-status="${m.status}">
      <div class="kor-sek-ime"><b>${escapeHtml(m.tekst)}</b>
        <span class="kor-cip">${m.status === 'ceka' ? 'traži ulaz' : 'član'}</span>${info.vodi.some((v) => v.id === m.id) ? '<span class="kor-cip kor-uloga">lovovođa sekcije</span>' : ''}</div>
      <div class="kor-sek-akcije">
        ${select(u.id, `cilj:${m.id}`, 'Premjesti u…', targets, `Premjesti ${u.ime} iz ${m.tekst} u`)}
        <button type="button" class="dugme" data-akcija="premjesti">Premjesti</button>
        <button type="button" class="dugme" data-akcija="ukloni-sek" data-dvaput="Dodirni ponovo — ${m.status === 'ceka' ? 'odbija zahtjev' : 'uklanja iz sekcije'}">${m.status === 'ceka' ? 'Odbij' : 'Ukloni'}</button>
      </div>
    </div>`).join('');
  const add = u.odobren && addable.length ? `
    <div class="kor-sek kor-sek-dodaj">
      <div class="kor-sek-ime"><b>Dodaj u sekciju</b></div>
      <div class="kor-sek-akcije">${select(u.id, 'dodaj', 'Izaberi sekciju…', addable, `Dodaj ${u.ime} u sekciju`)}
        <button type="button" class="dugme" data-akcija="dodaj-sek">Dodaj</button></div>
    </div>` : (u.odobren && rows.some((r) => r.status === 'odobren') ? '<p class="sitno">Za dodavanje u drugu sekciju prvo ga ukloni iz ove ili koristi Premjesti.</p>' : '');
  return `<h4 class="kor-podnaslov">Sekcije</h4>${list || '<p class="sitno">Nije član nijedne sekcije.</p>'}${add}`;
}

export const imeKorisnika = (users, id) => { const x = users.find((u) => u.id === id); return x ? `${x.ime} ${x.prezime}` : ''; };

// Lovočuvar društva / lovovođa društva: jedno dugme (postavi / skini); kad je mjesto puno kaže ko ga drži.
function drustvoGrupa(u, data, grupa, uloga, naslov, napomena, users) {
  const slot = drustvoSlot(u.id, uloga, data.drustvoUloge || [], (id) => imeKorisnika(users, id));
  const tijelo = slot.ima
    ? `<span class="kor-uloga-red"><span>${escapeHtml(naslov)}</span><button type="button" class="dugme" data-akcija="${grupa}-skini" data-dvaput="Dodirni ponovo — skida ulogu">Skini</button></span>`
    : slot.slobodno
      ? `<button type="button" class="dugme" data-akcija="${grupa}-postavi">Postavi za: ${escapeHtml(naslov)}</button>`
      : `<span class="sitno">Mjesto je popunjeno (${escapeHtml(slot.zauzeli.join(', '))}). Prvo skini postojećeg.</span>`;
  return `<div class="kor-uloga-grupa" data-grupa="${grupa}"><b>${escapeHtml(naslov)}</b><span class="sitno">${escapeHtml(napomena)}</span>${tijelo}</div>`;
}

// Grupovođa grupe: grupa nema naziv, pa su redovi sekcije u kojima korisnik vodi grupu; postavlja se u sekciji u kojoj je član.
function grupaGrupa(u, data) {
  const naziv = (id) => (data.sekcije || []).find((x) => x.id === id)?.naziv || 'sekcija';
  const vodi = (data.grupe || []).filter((g) => g.grupovodja_id === u.id);
  const mete = (data.sekcije || []).filter((sek) => sek.aktivno !== false
    && (data.clanovi || []).some((c) => c.sekcija_id === sek.id && c.korisnik_id === u.id && c.status === 'odobren')
    && !vodi.some((g) => g.sekcija_id === sek.id) && !isElsewhere(u.id, sek.id, data)).map((sek) => ({ id: sek.id, tekst: sek.naziv }));
  const chips = vodi.map((g) => `<span class="kor-uloga-red" data-gid="${escapeHtml(g.id)}"><span>${escapeHtml(naziv(g.sekcija_id))}</span>
    <button type="button" class="dugme" data-akcija="gg-skini" data-dvaput="Dodirni ponovo — uklanja grupu (lovci ostaju bez grupe)">Skini</button></span>`).join('');
  return `<div class="kor-uloga-grupa" data-grupa="gg"><b>Grupovođa grupe</b><span class="sitno">Grupa nema naziv; vodi je grupovođa. Mora biti član sekcije.</span>
    ${chips || '<span class="sitno">Ne vodi nijednu grupu.</span>'}
    ${mete.length ? `<div class="kor-sek-akcije">${select(u.id, 'gg', 'Izaberi sekciju…', mete, `Postavi ${u.ime} za grupovođu grupe`)}
      <button type="button" class="dugme" data-akcija="gg-postavi">Postavi za grupovođu grupe</button></div>` : ''}</div>`;
}

// Lovovođa revira: jedan po reviru; imenovanje zamjenjuje sadašnjeg.
function revirVodjaGrupa(u, data, users) {
  const mine = (data.revirVodje || []).filter((v) => v.korisnik_id === u.id);
  const naziv = (id) => (data.reviri || []).find((r) => r.id === id)?.naziv || 'revir';
  const targets = revirVodjaTargets(u.id, data.reviri || [], data.revirVodje || [], (id) => imeKorisnika(users, id))
    .map((t) => ({ id: t.id, tekst: t.trenutni ? `${t.tekst} — zamjenjuje: ${t.trenutni}` : t.tekst }));
  const chips = mine.map((v) => `<span class="kor-uloga-red" data-revir="${escapeHtml(v.revir_id)}"><span>${escapeHtml(naziv(v.revir_id))}</span>
    <button type="button" class="dugme" data-akcija="lvr-skini" data-dvaput="Dodirni ponovo — skida lovovođu revira">Skini</button></span>`).join('');
  return `<div class="kor-uloga-grupa" data-grupa="lvr"><b>Lovovođa revira</b><span class="sitno">Jedan po reviru; organizuje lov u svom reviru.</span>
    ${chips || '<span class="sitno">Nije lovovođa nijednog revira.</span>'}
    ${targets.length ? `<div class="kor-sek-akcije">${select(u.id, 'lvr', 'Izaberi revir…', targets, `Postavi ${u.ime} za lovovođu revira`)}
      <button type="button" class="dugme" data-akcija="lvr-postavi">Postavi za lovovođu revira</button></div>` : ''}</div>`;
}

function rolesBlock(u, info, data, users) {
  if (!u.odobren) return '<h4 class="kor-podnaslov">Uloge</h4><p class="sitno">Uloge se dodjeljuju tek kad je nalog odobren.</p>';
  const gv = leaderTargets(u.id, users, data).map((t) => ({ id: t.id, tekst: t.trenutni ? `${t.tekst} — zamjenjuje: ${t.trenutni}` : t.tekst }));
  const chips = (arr, akcija, kljuc, poruka) => arr.map((x) => `<span class="kor-uloga-red" data-${kljuc}="${escapeHtml(x.id)}"><span>${escapeHtml(x.tekst)}</span>
    <button type="button" class="dugme" data-akcija="${akcija}" data-dvaput="${escapeHtml(poruka)}">Skini</button></span>`).join('');
  return `<h4 class="kor-podnaslov">Uloge</h4>
    <div class="kor-uloga-grupa" data-grupa="gv"><b>Lovovođa sekcije</b>
      ${chips(info.vodi, 'gv-skini', 'sid', 'Dodirni ponovo — skida lovovođu sekcije') || '<span class="sitno">Nije lovovođa sekcije nijedne sekcije.</span>'}
      ${gv.length ? `<div class="kor-sek-akcije">${select(u.id, 'gv', 'Izaberi sekciju…', gv, `Postavi ${u.ime} za lovovođu sekcije`)}
        <button type="button" class="dugme" data-akcija="gv-postavi">Postavi za lovovođu sekcije</button></div>` : ''}</div>
    ${grupaGrupa(u, data)}
    ${drustvoGrupa(u, data, 'pred', ULOGA_PREDSJEDNIK, 'Predsjednik', 'Predsjednik udruženja; samo jedan.', users)}
    ${drustvoGrupa(u, data, 'lcd', ULOGA_LOVOCUVAR, 'Lovočuvar društva', 'Radi na cijelom području; društvo ima najviše 2 lovočuvara.', users)}
    ${drustvoGrupa(u, data, 'ldd', ULOGA_LOVOVODJA_DRUSTVA, 'Lovovođa društva', 'Glavni lovovođa; društvo ima samo jednog.', users)}
    ${revirVodjaGrupa(u, data, users)}
    <div class="kor-uloga-grupa" data-grupa="admin"><b>Administrator</b>
      <button type="button" class="dugme" data-akcija="admin">${u.is_admin ? 'Ukloni admina' : 'Postavi za admina'}</button></div>`;
}

export function userRow(u, meId, data, users, now = Date.now()) {
  const ja = u.id === meId;
  const state = userState(u, now);
  const reqs = approvableRequests(u.id, data);
  const gvZahtjev = ja ? null : requestFor(u.id, data.gvZahtjevi || []);
  const gvDugmad = gvZahtjev ? `<button type="button" class="dugme glavno" data-akcija="gv-zahtjev-odobri">Odobri kao grupovođu</button>
    <button type="button" class="dugme" data-akcija="gv-zahtjev-odbij" data-dvaput="Dodirni ponovo — odbija zahtjev">Odbij zahtjev</button>` : '';
  const odobri = ja ? '' : `<button type="button" class="dugme${u.odobren ? '' : ' glavno'}" data-akcija="odobri">${u.odobren ? 'Opozovi pristup' : approveLabel(reqs)}</button>`;
  const obrisi = ja ? '' : '<button type="button" class="dugme" data-akcija="obrisi" data-dvaput="Dodirni ponovo za brisanje">Obriši</button>';
  const skriven = (data.izvanPregleda || []).some((x) => x.korisnik_id === u.id);
  const pregled = `<button type="button" class="dugme" data-akcija="pregled">${skriven ? 'Vrati u preglede' : 'Sakrij iz pregleda'}</button>`;
  const sek = sectionLines(u.id, data);
  const info = roleInfo(u.id, data);
  const lines = [];
  if (state === 'probni') lines.push(`Probni period: još ${trialLeftText(u, now)}`);
  if (sek.traze.length) lines.push(`Traži ulaz: ${sek.traze.join(', ')}`);
  if (sek.clan.length) lines.push(`Član: ${sek.clan.join(', ')}`);
  if (!lines.length && state !== 'odobren' && state !== 'admin') lines.push('Nije tražio nijednu sekciju');
  const reg = registeredText(u, now);
  if (reg) lines.push(reg);
  const akt = (data.aktivnost || []).find((x) => x.korisnik_id === u.id);
  const najnovija = latestKnown(data.aktivnost || [], globalThis.APP_VER || null);
  const aktLines = data.aktivnost ? [onlineText(akt?.zadnje_online, now), versionText(akt?.verzija, najnovija)] : [];
  const roles = u.odobren ? profileRoles(u, data).filter((r) => !['lovac', 'admin'].includes(r.kod)) : [];
  const name = `${u.ime} ${u.prezime}${u.nadimak ? ` (${u.nadimak})` : ''}`;
  return `
    <li class="trag-red tr-kartica kor-kartica" data-id="${escapeHtml(u.id)}" data-stanje="${state}">
      <div class="kor-glava">
        <span class="sk-avatar" aria-hidden="true">${escapeHtml(initialsOf(`${u.ime} ${u.prezime}`))}</span>
        <div class="kor-tekst">
          <b>${escapeHtml(name)}</b>${ja ? ' <span class="sitno">(ti)</span>' : ''}
          <span class="kor-cip" data-stanje="${state}">${STATE_LABELS[state]}</span>
        </div>
      </div>
      ${roles.length ? `<div class="kor-uloge">${roles.map((r) => `<span class="kor-cip kor-uloga" data-uloga="${r.kod}">${escapeHtml(r.tekst)}</span>`).join('')}</div>` : ''}
      ${lines.map((l) => `<p class="sitno kor-red">${escapeHtml(l)}</p>`).join('')}
      ${aktLines.length ? `<p class="sitno kor-red kor-akt" data-online="${akt && Date.now() - Date.parse(akt.zadnje_online) < 20 * 60000 ? 'da' : 'ne'}" data-verzija="${versionState(akt?.verzija, najnovija)}">${aktLines.map((l) => escapeHtml(l)).join(' · ')}</p>` : ''}
      ${gvZahtjev ? `<p class="sitno kor-red kor-gv-zahtjev">${escapeHtml(requestLine(gvZahtjev, data.sekcije, data.reviri))}</p>` : ''}
      <div class="red-dugmadi">${gvDugmad}${odobri}</div>
      <details class="kor-vise"${otvoreno.has(u.id) ? ' open' : ''}>
        <summary>Upravljanje</summary>
        ${sectionsBlock(u, info, data)}
        ${ja ? '' : rolesBlock(u, info, data, users)}
        <h4 class="kor-podnaslov">Nalog</h4>
        <div class="red-dugmadi">
          <input name="novo-ime" maxlength="40" value="${escapeHtml(u.ime)}" placeholder="Ime" aria-label="Ime korisnika">
          <input name="novo-prezime" maxlength="40" value="${escapeHtml(u.prezime)}" placeholder="Prezime" aria-label="Prezime korisnika">
          <button type="button" class="dugme" data-akcija="ime">Spremi ime i prezime</button>
        </div>
        <div class="red-dugmadi">
          <input name="novi-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" placeholder="Novi PIN" aria-label="Novi PIN za ${escapeHtml(u.ime)}">
          <button type="button" class="dugme" data-akcija="pin">Postavi PIN</button>
        </div>
        ${u.odobren ? `<div class="red-dugmadi"><button type="button" class="dugme" data-akcija="akt-pregled" aria-pressed="${(data.pregledAkt || []).some((r) => r.korisnik_id === u.id)}">${(data.pregledAkt || []).some((r) => r.korisnik_id === u.id) ? 'Ukini pregled zadnjih prijava' : 'Dozvoli pregled zadnjih prijava'}</button></div>` : ''}
        <div class="red-dugmadi">${pregled}${obrisi}</div>
      </details>
    </li>`;
}
