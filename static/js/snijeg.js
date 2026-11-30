// Snijeg iz Open-Meteo prognoze (čista logika). Granicu iznad koje nastupa lovostaj unosi ADMIN
// (spisak snijeg_granica); kod ne zna nijednu vrijednost, bez unosa je odgovor "nije uneseno".

import { pickRule } from './propisi.js';

const HOUR = 3600000;

// Prognoza starog keša nema podatak o snijegu: mora se ponovo preuzeti.
export function hasSnow(fc) {
  return fc?.v >= 2;
}

const cm = (m) => (m == null ? null : Math.round(m * 100));

function sumSnowfall(sati, from, to) {
  let sum = 0;
  let any = false;
  for (const s of sati) {
    if (s.t >= from && s.t < to && s.snijegPad != null) { sum += s.snijegPad; any = true; }
  }
  return any ? Math.round(sum * 10) / 10 : null;
}

// Trenutna debljina (cm), promjena u 24 h i snijeg koji je pao / pada.
export function snowReading(fc, now = Date.now()) {
  const sati = fc?.sati || [];
  const cur = sati.find((s) => now >= s.t && now < s.t + HOUR);
  if (!cur || cur.snijeg == null) return null;
  const before = sati.find((s) => now - 24 * HOUR >= s.t && now - 24 * HOUR < s.t + HOUR);
  const depth = cm(cur.snijeg);
  const prev = before?.snijeg != null ? cm(before.snijeg) : null;
  return {
    cm: depth,
    promjena24: prev == null ? null : depth - prev,
    palo24: sumSnowfall(sati, now - 24 * HOUR, now),
    pasce24: sumSnowfall(sati, now, now + 24 * HOUR),
  };
}

// Poređenje sa granicom koju je unio admin; vrsta sa vlastitom granicom ima prednost.
export function snowVerdict(depthCm, rules, vrstaKod = null) {
  const rule = pickRule(rules || [], vrstaKod);
  if (!rule || !Number.isFinite(rule.visina_cm)) return { stanje: 'nema-pravila', rule: null, granica: null, razlika: null };
  const razlika = depthCm - rule.visina_cm;
  return { stanje: razlika > 0 ? 'iznad' : 'ispod', rule, granica: rule.visina_cm, razlika };
}

export function verdictText(v) {
  if (v.stanje === 'nema-pravila') return 'Granicu visine snijega još nije unio administrator.';
  const g = `granica ${v.granica} cm`;
  if (v.stanje === 'iznad') return `Snijeg je iznad granice (${g}, za ${v.razlika} cm) — provjeri da li je nastupio lovostaj.`;
  return `Snijeg je ispod granice (${g}, još ${-v.razlika} cm do nje).`;
}

export function changeText(r) {
  const parts = [];
  if (r.promjena24 != null) parts.push(r.promjena24 === 0 ? 'bez promjene u 24 h' : `${r.promjena24 > 0 ? '+' : '−'}${Math.abs(r.promjena24)} cm u 24 h`);
  if (r.pasce24 != null && r.pasce24 > 0) parts.push(`do sutra se očekuje još ${String(r.pasce24).replace('.', ',')} cm`);
  else if (r.palo24 != null && r.palo24 > 0) parts.push(`palo ${String(r.palo24).replace('.', ',')} cm u zadnja 24 h`);
  return parts.join(' · ');
}

// Granice po vrstama (osim opšte), za prikaz ispod glavne.
export function speciesLimits(rules) {
  return (rules || []).filter((r) => r.aktivno !== false && r.vrsta_kod && Number.isFinite(r.visina_cm));
}

// Tekst kartice za izabranu tačku na karti: cm, promjena, poređenje sa granicom administratora.
export function pointSnowLines(reading, verdict) {
  if (!reading) return ['Podatak o snijegu za ovu tačku nije dostupan.'];
  const lines = [`Snijeg: ${reading.cm} cm`];
  const change = changeText(reading);
  if (change) lines.push(change);
  lines.push(verdictText(verdict));
  return lines;
}
