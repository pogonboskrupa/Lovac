// Podsjetnici za lov (čista logika): dan prije u 18:00, ujutro u 6:30 i sat prije okupljanja. Računaju se iz lokalnog
// keša lovova, pa rade bez interneta; na Androidu ih zakazuje sistem (AndroidNotif.zakazi) i kad je aplikacija ugašena.
// Aplikacija ne zamjenjuje poziv lovovođe: podsjetnik samo podsjeća na lov koji je već u rasporedu.

export const PODSJETNIK_KEY = 'lovac.podsjetnici';        // { on: boolean }, zadano uključeno
export const PODSJETNIK_JAVLJENO_KEY = 'lovac.podsjetnici.javljeno'; // fallback u pregledniku: ključevi već prikazanih

export const remindersEnabled = (raw) => raw?.on !== false;

// "Okupljanje u 06:30." u napomeni (forma lova upisuje to na početak napomene).
export function gatherTime(napomena) {
  const m = /okupljanje u (\d{1,2}):(\d{2})/i.exec(String(napomena || ''));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? { h, min } : null;
}

// 'YYYY-MM-DD' + sat u LOKALNOM vremenu telefona (lov je na lokalni dan, ne na UTC).
export function localMs(dateIso, h = 0, min = 0, dayShift = 0) {
  const [y, mo, d] = String(dateIso).split('-').map(Number);
  if (!y || !mo || !d) return NaN;
  return new Date(y, mo - 1, d + dayShift, h, min, 0, 0).getTime();
}

// Stabilan cijeli broj za alarm (isti lov i vrsta uvijek isti id, pa novi spisak zamjenjuje stari).
export function reminderId(lovId, vrsta) {
  let h = 7;
  for (const c of `${lovId}:${vrsta}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 1000 + (h % 1000000);
}

const approvedIn = (sekcijaId, clanovi, myId, grupaId) => clanovi.some((c) => c.sekcija_id === sekcijaId && c.korisnik_id === myId
  && c.status === 'odobren' && (!grupaId || c.grupa_id === grupaId));

// Na koje planirane lovove me treba podsjetiti: organizator, učesnik ili član sekcije/grupe koji nije rekao "ne".
export function relevantHunts(recs = [], { myId, clanovi = [], odgovori = {} } = {}) {
  if (!myId) return [];
  return recs.filter((r) => {
    const l = r?.lov;
    if (!l || l.status !== 'planiran' || !l.datum) return false;
    const mine = l.organizator_id === myId || (r.ucesnici || []).some((u) => u.korisnik_id === myId);
    if (mine) return true;
    if (odgovori[r.id]?.odgovor === 'ne') return false;
    return Boolean(l.sekcija_id) && approvedIn(l.sekcija_id, clanovi, myId, l.grupa_id || null);
  });
}

// from: najraniji trenutak koji još računamo (zadano sada); vraća [{ id, kada, naslov, tekst, kljuc }] po vremenu.
export function buildReminders(recs, { myId, clanovi = [], odgovori = {}, from = Date.now() } = {}) {
  const out = [];
  for (const r of relevantHunts(recs, { myId, clanovi, odgovori })) {
    const l = r.lov;
    const naziv = l.naziv || 'Lov';
    const gather = gatherTime(l.napomena);
    const mine = l.organizator_id === myId || (r.ucesnici || []).some((u) => u.korisnik_id === myId);
    const answered = odgovori[r.id]?.odgovor;
    const status = mine || answered === 'da' ? 'Dolaziš.' : 'Još nisi javio/la dolaziš li.';
    const kad = gather ? ` Okupljanje u ${String(gather.h).padStart(2, '0')}:${String(gather.min).padStart(2, '0')}.` : '';
    const add = (vrsta, kada, naslov, tekst) => {
      if (Number.isFinite(kada) && kada > from) out.push({ id: reminderId(r.id, vrsta), kada, naslov, tekst, kljuc: `${r.id}:${vrsta}` });
    };
    add('dan_prije', localMs(l.datum, 18, 0, -1), `Sutra lov: ${naziv}`, `${status}${kad}`);
    const sat = gather ? localMs(l.datum, gather.h, gather.min) - 3600000 : NaN;
    // Jutarnji podsjetnik samo kad okupljanje nije rano (inače bi stigao tik uz podsjetnik "za sat").
    if (!gather || localMs(l.datum, gather.h, gather.min) >= localMs(l.datum, 8, 30)) add('jutro', localMs(l.datum, 6, 30), `Danas lov: ${naziv}`, `${status}${kad}`);
    add('sat_prije', sat, `Za sat vremena: ${naziv}`, `${status}${kad}`);
  }
  return out.sort((a, b) => a.kada - b.kada);
}

// Rezerva (preglednik, starija aplikacija): podsjetnici čije je vrijeme upravo prošlo (do 15 min) i nisu već prikazani.
export const dueNow = (list, javljeno = [], now = Date.now()) => list.filter((x) => x.kada <= now && !javljeno.includes(x.kljuc));
