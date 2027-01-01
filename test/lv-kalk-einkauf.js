// lv-kalk-einkauf.js
// Einkauf zur Angebotskalkulation (LV): Bedarf je Preis, Anfragen an Lieferanten, Antwortpreise einlesen.
// Reine Logik ohne DOM und ohne Netzwerk - läuft im Browser und in Node.
//
// Die Anfragen liegen im Projekt: projekt.anfragen = [{ id, lieferant, ort, datum, frist, gueltigBis,
//   artikel: [{ key, name, einheit, menge, preis, bem, wahl, pruef }] }]
// preis ist null, solange kein Angebot eingetragen ist. Was an den Lieferanten geht (Datei und Text),
// enthält nie eigene Preise, Zuschläge oder den Namen des Projekts.
import { exprNames, faktorVon, felderLesen, mehrdeutig, mengeLesen } from './lv-kalk-engine.js';

export const BETON = '#beton'; // Betonpreis steht in den Annahmen, nicht in der Preisliste
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const text = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

export function einheitKurz(e) { return text(e).replace(/^(EUR|€)\s*\/\s*/i, ''); }

// Wie viel von einem Preis steckt in einer Formel? "2,2*(schotter+fracht)" -> 2,2 für schotter.
// null, wenn die Formel nicht geradlinig vom Preis abhängt: dann lässt sich keine Menge ableiten.
export function mengeJeEinheit(formel, key, vars) {
  try { return faktorVon(formel, key, vars); }
  catch (e) { return null; } // Formelfehler zeigt die Kalkulation schon an der Position
}

// Bedarf je Preis über alle angebotenen Positionen, Verschnitt eingerechnet, teuerste zuerst.
export function bedarf(projekt, res) {
  const B = {}, liste = [];
  // Eine Rechenvariable mit demselben Kürzel geht in der Kalkulation vor: dann ist es dort kein Einkaufspreis
  const variable = { H: 1 };
  for (const v of res.annahmen.variablen || []) if (v.key) variable[v.key] = 1;
  const neu = (key, name, gruppe, einheit, preis, guete, quelle, gueltigBis) => {
    if (has(B, key)) return;
    B[key] = { key, name, gruppe, einheit, preis, guete, quelle, gueltigBis: gueltigBis || '', menge: 0, kosten: 0, oz: [], unklar: false };
    liste.push(B[key]);
  };
  for (const p of projekt.preise || []) if (p.key && !has(variable, p.key)) neu(p.key, p.name || p.key, p.gruppe || 'Preise', einheitKurz(p.einheit), +p.preis || 0, p.guete || '', p.quelle || '', p.gueltigBis);
  const an = res.annahmen;
  neu(BETON, 'Beton frei Baustelle', 'Beton (aus den Annahmen)', 'm3', +an.beton || 0, an.betonGuete || '', an.betonQuelle || '', an.betonGueltigBis);
  (projekt.positionen || []).forEach((q, i) => {
    const x = res.positionen[i];
    if (!x || !x.imAngebot) return;
    const dazu = (b, je) => {
      if (je == null) b.unklar = true; else b.menge += je * x.menge;
      if (b.oz.indexOf(x.oz) < 0) b.oz.push(x.oz);
    };
    for (const feld of ['haupt', 'sonst', 'nu']) {
      for (const k of new Set(exprNames(q[feld]))) {
        if (!has(B, k)) continue;
        const je = mengeJeEinheit(q[feld], k, res.vars);
        dazu(B[k], je == null ? null : je * (feld === 'haupt' ? 1 + x.verl : 1));
      }
    }
    if (x.bet) dazu(B[BETON], x.bet);
  });
  // Pauschale Ansätze in Euro sind nichts, was man anfragen kann
  const out = liste.filter(b => b.oz.length && !/^(€|EUR)$/i.test(b.einheit));
  out.forEach(b => { b.kosten = b.menge * b.preis; });
  return out.sort((a, b) => Math.abs(b.kosten) - Math.abs(a.kosten));
}

export function anfragen(projekt) { return Array.isArray(projekt.anfragen) ? projekt.anfragen.filter(a => a && Array.isArray(a.artikel)) : []; }

export function neueAnfrage(projekt, zeilen, heute) {
  const da = anfragen(projekt);
  const a = { id: da.reduce((m, x) => Math.max(m, +x.id || 0), 0) + 1, lieferant: '', ort: '', datum: heute, frist: '', gueltigBis: '',
    artikel: zeilen.map(b => ({ key: b.key, name: b.name, einheit: b.einheit, menge: b.unklar ? 0 : mengeRunden(b.menge), preis: null, bem: '', wahl: 1, pruef: '' })) };
  projekt.anfragen = da.concat([a]);
  return a;
}
export function mengeRunden(m) { const f = Math.abs(m) >= 100 ? 1 : 100; return Math.round(m * f) / f; }

const zahl = (x, max) => (+x || 0).toLocaleString('de-DE', { maximumFractionDigits: max == null ? 2 : max, useGrouping: false });
// Excel führt Text als Formel aus, der mit = + - @ beginnt; ein Hochkomma davor verhindert das.
const zelle = s => { let t = text(s); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };

// Datei für den Lieferanten: ohne eigene Preise, die Preisspalte ist leer.
export function anfrageCSV(a) {
  const z = [['Kürzel', 'Bezeichnung', 'Menge', 'Einheit', 'Preis netto je Einheit', 'Bemerkung'].map(zelle).join(';')];
  for (const x of a.artikel) z.push([zelle(x.key), zelle(x.name), x.menge ? zahl(x.menge) : '', zelle(x.einheit), '', ''].join(';'));
  return z.join('\r\n');
}
const tag = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d.split('-').reverse().join('.') : '';
export function anfrageText(a) {
  const z = ['Guten Tag,', '', 'bitte bieten Sie uns folgende Artikel und Leistungen an' + (text(a.ort) ? ', Lieferort ' + text(a.ort) : '') + ':', ''];
  a.artikel.forEach((x, i) => z.push((i + 1) + '. ' + text(x.name) + (x.menge ? ': ca. ' + zahl(x.menge) + ' ' + x.einheit : (x.einheit ? ' (Preis je ' + x.einheit + ')' : ''))));
  z.push('', 'Bitte nennen Sie den Nettopreis je Einheit, ob die Lieferung enthalten ist, und wie lange der Preis gilt.');
  if (tag(a.frist)) z.push('Wir brauchen Ihr Angebot bis zum ' + tag(a.frist) + '.');
  z.push('', 'Mit freundlichen Grüßen');
  return z.join('\n');
}

// Preis aus einem Eingabefeld oder einer Datei: { preis, pruef } oder null, wenn es keine Zahl ist.
// "1.250" kann 1250 oder 1,25 heißen: wird als 1250 gelesen und zum Prüfen markiert.
export function preisLesen(s) {
  let t = text(s).replace(/^'/, '').replace(/(€|EUR)/gi, '').replace(/\s/g, '');
  let pruef = '';
  if (mehrdeutig(t)) { pruef = 'Punkt als Tausenderpunkt gelesen'; t = t.replace('.', ''); }
  const p = mengeLesen(t);
  if (!isFinite(p)) return null;
  return { preis: p, pruef: p <= 0 ? 'Preis ist null oder negativ' : pruef };
}

const norm = e => text(e).toLowerCase().replace(/²/g, '2').replace(/³/g, '3').replace(/\.$/, '');
// Spalte mit dem Preis je Einheit. Gesamt- und Bruttopreise zählen nicht; -1, wenn es nicht eindeutig ist.
function preisSpalte(kopf) {
  const eigene = kopf.findIndex(t => /^preis netto je einheit$/i.test(t)); if (eigene >= 0) return eigene;
  const l = kopf.map((t, i) => ({ t, i })).filter(x => /preis|^(ep|e-preis)\b/i.test(x.t) && !/gesamt|summe|total|brutto|betrag|position|zeile|^gp|liste|rabatt|alt/i.test(x.t));
  return l.length === 1 ? l[0].i : -1;
}
// Antwort des Lieferanten (ausgefüllte Datei oder aus Excel kopiert) in die Anfrage eintragen.
// bisher: { Kürzel: bisheriger Preis }, um Gesamtpreise und falsche Einheiten zu erkennen.
// Ist die Preisspalte unklar, bleibt die Anfrage unverändert.
export function antwortEinlesen(a, inhalt, bisher) {
  const erg = { gelesen: 0, ohnePreis: 0, unbekannt: [], ungueltig: [], doppelt: [], abgewaehlt: [], spalteUnklar: false };
  const artikel = a.artikel.map(x => Object.assign({}, x)), hatte = new Map();
  let s = { key: 0, einheit: 3, preis: 4, bem: 5 }, mitKopf = false;
  // Genau gleiches Kürzel zuerst; andere Schreibweise nur, wenn sie eindeutig ist ("sand" und "Sand" sind zwei Preise)
  const finde = k => {
    const g = artikel.find(x => x.key === k); if (g) return g;
    const l = artikel.filter(x => x.key.toLowerCase() === k.toLowerCase()); return l.length === 1 ? l[0] : null;
  };
  // Ein früher eingetragener Preis, den diese Antwort nicht bestätigt, darf nicht angekreuzt bleiben
  const zweifel = (x, grund) => { if (x.preis != null) { x.wahl = 0; erg.abgewaehlt.push(x.name); } x.pruef = grund; };
  const unklar = () => { erg.gelesen = 0; erg.spalteUnklar = true; return erg; };
  for (const c of felderLesen(String(inhalt || '').replace(/^\ufeff/, ''))) {
    if (!c.some(Boolean)) continue;
    const key = text(c[s.key]).replace(/^'/, ''), x = key ? finde(key) : null;
    const k = c.findIndex(t => /^k(ü|ue)rzel$/i.test(t));
    if (k >= 0 || (!x && c.some(t => /preis|^(ep|gp)\b/i.test(t)) && !c.some(t => /\d/.test(t)))) { // Kopfzeile
      const p = k >= 0 ? preisSpalte(c) : -1;
      if (p < 0) return unklar();
      s = { key: k, preis: p, einheit: c.findIndex(t => /^(einheit|einh\.?|me)$/i.test(t)), bem: c.findIndex(t => /^bemerkung/i.test(t)) };
      mitKopf = true; continue;
    }
    if (!key) continue;
    if (!x) { erg.unbekannt.push(key); continue; }
    if (!mitKopf && c.slice(6).some(Boolean)) return unklar(); // zusätzliche Spalten, aber keine Kopfzeile
    const roh = text(c[s.preis]), r = roh ? preisLesen(roh) : null;
    if (hatte.has(x)) { // die erste Zeile gilt, bei abweichendem Inhalt nur nach Prüfung
      erg.doppelt.push(x.name);
      if (hatte.get(x) !== roh) zweifel(x, 'mehrere Zeilen mit verschiedenen Preisen');
      continue;
    }
    hatte.set(x, roh);
    if (!roh) { erg.ohnePreis++; if (x.preis != null) zweifel(x, 'in der letzten Antwort ohne Preis'); continue; }
    if (!r) { erg.ungueltig.push(x.name); zweifel(x, 'Preis in der letzten Antwort nicht lesbar'); continue; }
    const einh = s.einheit >= 0 ? text(c[s.einheit]) : '', alt = bisher && has(bisher, x.key) ? +bisher[x.key] : 0;
    x.preis = r.preis; x.pruef = r.pruef;
    if (einh && norm(einh) !== norm(x.einheit)) x.pruef = 'Einheit geändert: ' + einh + ' statt ' + (x.einheit || 'ohne Einheit');
    else if (!x.pruef && !mitKopf && !einh && x.einheit) x.pruef = 'Zeile ohne Kopfzeile und ohne Einheit';
    else if (!x.pruef && alt > 0 && (r.preis > 3 * alt || r.preis < alt / 3)) x.pruef = 'weicht stark vom bisherigen Preis ab, Gesamtpreis oder andere Einheit?';
    if (s.bem >= 0 && c[s.bem]) x.bem = text(c[s.bem]);
    x.wahl = x.pruef ? 0 : 1; // Zweifelhaftes nie von selbst übernehmen
    erg.gelesen++;
  }
  if (hatte.size) artikel.forEach(x => { if (!hatte.has(x) && x.preis != null && x.wahl) zweifel(x, 'in der letzten Antwort nicht enthalten'); });
  a.artikel = artikel;
  return erg;
}

// Günstigstes gültiges Angebot anderer Lieferanten für denselben Artikel, ohne abgewählte Zweifelsfälle
export function bestesAnderes(projekt, a, key, heute) {
  let best = null;
  for (const b of anfragen(projekt)) {
    if (b === a || (b.gueltigBis && b.gueltigBis < heute)) continue;
    for (const x of b.artikel) if (x.key === key && x.preis != null && !(x.pruef && !x.wahl) && (!best || x.preis < best.preis)) best = { preis: x.preis, lieferant: b.lieferant || 'Anfrage ' + b.id };
  }
  return best;
}

// Ausgewählte Angebotspreise in die Preisbasis schreiben; gibt die Anzahl zurück.
export function preiseUebernehmen(projekt, a, heute) {
  let n = 0;
  const quelle = 'Angebot ' + (text(a.lieferant) || 'Anfrage ' + a.id);
  for (const x of a.artikel) {
    if (!x.wahl || x.preis == null) continue;
    if (x.key === BETON) {
      Object.assign(projekt.annahmen, { beton: x.preis, betonGuete: 'hoch', betonQuelle: quelle, betonGueltigBis: a.gueltigBis || '' });
      n++; continue;
    }
    const p = (projekt.preise || []).find(y => y.key === x.key);
    if (!p) continue;
    Object.assign(p, { preis: x.preis, guete: 'hoch', quelle, stand: String(heute).slice(0, 7), gueltigBis: a.gueltigBis || '' });
    n++;
  }
  return n;
}
