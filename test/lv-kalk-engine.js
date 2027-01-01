// lv-kalk-engine.js
// Angebotskalkulation für Leistungsverzeichnisse (Kalkulation über die Angebotssumme).
// Reine Rechenlogik ohne DOM - läuft im Browser und in Node.
//
// Rechenweg je Position:
//   Aufwandswert [h/Einheit] = AK der Kolonne x Stunden je Tag / Tagesleistung x (1 + Erschwernis)
//   Lohn    = Aufwandswert x Mittellohn der ausführenden Firma
//   Stoffe  = (Hauptstoff x (1 + Verlust) + Beton m3 x Betonpreis + Sonstiges) x (1 + Preisreserve)
//   Gerät   = Gerätekosten der Kolonne je Tag / Tagesleistung x (1 + Erschwernis)
//   NU      = Fremdleistung je Einheit
//   EKT     = Lohn + Stoffe + Gerät + NU
// Schlussblatt:
//   Herstellkosten = Summe EKT + Baustellengemeinkosten
//   Angebotssumme  = Herstellkosten / (1 - AGK - Wagnis und Gewinn)
//   Umlage         = Angebotssumme - Summe EKT; feste Zuschläge auf Stoffe, Gerät und NU,
//                    der Rest wird auf den Lohn gelegt (ergibt den Zuschlag auf Lohn)
//   EP = Lohn x (1 + Zuschlag Lohn) + Stoffe x (1 + zS) + Gerät x (1 + zG) + NU x (1 + zN)

export const SCHEMA = 'klei-app-lv-kalk/1';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; };

// Kaufmännisches Runden auf 2 Stellen (wie RUNDEN in der Tabellenkalkulation).
export function round2(x) {
  const s = x < 0 ? -1 : 1;
  return s * Math.round(Math.abs(x) * 100 + 1e-7) / 100;
}

// Kleiner Formelrechner: Zahlen (Punkt oder Komma), + - * /, Klammern und Namen
// (Preis-Kürzel, Variablen, H). Kein eval - unbekannte Namen sind ein Fehler.
function formel(v, name, op) {
  let s = String(v).trim();
  if (s[0] === '=') s = s.slice(1);
  if (!s) return op.zahl(0);
  let i = 0;
  const peek = () => { while (s[i] === ' ') i++; return s[i]; };
  function prim() {
    const c = peek();
    if (c === '(') { i++; const x = expr(); if (peek() !== ')') throw new Error('Klammer nicht geschlossen'); i++; return x; }
    if (c === '-') { i++; return op.minus(op.zahl(0), prim()); }
    if (c === '+') { i++; return prim(); }
    const rest = s.slice(i);
    // Deutsche Schreibweise mit Tausenderpunkten: nur, wenn sie eindeutig ist
    const t = /^\d{1,3}(?:(?:\.\d{3})+,\d+|(?:\.\d{3}){2,})(?![\d.,])/.exec(rest);
    if (t) { i += t[0].length; return op.zahl(parseFloat(t[0].replace(/\./g, '').replace(',', '.'))); }
    const m = /^(\d+(?:[.,]\d+)?|[.,]\d+)/.exec(rest);
    if (m) { i += m[0].length; return op.zahl(parseFloat(m[0].replace(',', '.'))); }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (id) {
      i += id[0].length;
      return name(id[0]);
    }
    throw new Error('Formelfehler an Stelle ' + (i + 1));
  }
  function term() {
    let x = prim();
    for (;;) {
      const c = peek();
      if (c === '*') { i++; x = op.mal(x, prim()); }
      else if (c === '/') { i++; x = op.durch(x, prim()); }
      else return x;
    }
  }
  function expr() {
    let x = term();
    for (;;) {
      const c = peek();
      if (c === '+') { i++; x = op.plus(x, term()); }
      else if (c === '-') { i++; x = op.minus(x, term()); }
      else return x;
    }
  }
  const r = expr();
  if (peek() !== undefined) throw new Error('Formelfehler an Stelle ' + (i + 1));
  return r;
}
const NULLTEILER = 'Division durch null';
const RECHNEN = {
  zahl: x => x, plus: (a, b) => a + b, minus: (a, b) => a - b, mal: (a, b) => a * b,
  durch: (a, b) => { if (b === 0) throw new Error(NULLTEILER); return a / b; },
};
const wert = (vars, id) => { if (!vars || !has(vars, id)) throw new Error('Unbekannter Name: ' + id); return vars[id]; };
export function evalExpr(v, vars) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const r = formel(v, id => wert(vars, id), RECHNEN);
  return isFinite(r) ? r : 0;
}

// Faktor, mit dem ein Name in die Formel eingeht: "2,2*(schotter+fracht)" -> 2,2 für schotter.
// Gerechnet wird mit Paaren (fester Teil f, Faktor k). Fehler, wenn der Name nicht geradlinig eingeht.
const LINEAR = {
  zahl: x => ({ f: x, k: 0 }), plus: (a, b) => ({ f: a.f + b.f, k: a.k + b.k }), minus: (a, b) => ({ f: a.f - b.f, k: a.k - b.k }),
  mal: (a, b) => { if (a.k && b.k) throw new Error('nicht geradlinig'); return { f: a.f * b.f, k: a.f * b.k + a.k * b.f }; },
  durch: (a, b) => { if (b.k) throw new Error('nicht geradlinig'); if (b.f === 0) throw new Error(NULLTEILER); return { f: a.f / b.f, k: a.k / b.f }; },
};
export function faktorVon(v, name, vars) {
  if (v == null || typeof v === 'number') return 0;
  const k = formel(v, id => (id === name ? { f: 0, k: 1 } : { f: wert(vars, id), k: 0 }), LINEAR).k;
  if (!isFinite(k)) throw new Error('Faktor zu groß');
  return k;
}


// Namen, die in einer Formel vorkommen (für "wo wird dieser Preis verwendet").
export function exprNames(v) {
  if (typeof v !== 'string') return [];
  return v.match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
}

// Mittellohn einer Firma: gewichteter Tariflohn -> Mittellohn A -> Mittellohn ASL.
export function mittellohn(firma) {
  const l = (firma && firma.lohn) || {};
  if (l.direkt != null && l.direkt !== '') {
    const d = num(l.direkt);
    return { tarif: d, a: d, asl: d, anteile: 1, direkt: true };
  }
  const g = l.gruppen || [];
  const anteile = g.reduce((s, x) => s + num(x.anteil), 0);
  const tarif = g.reduce((s, x) => s + num(x.anteil) * num(x.lohn), 0);
  const a = tarif * (1 + num(l.steigerung)) * (1 + num(l.ueAnteil) * num(l.ueZuschlag)) + num(l.zulage);
  const asl = a * (1 + num(l.lzk)) + num(l.lnk);
  return { tarif, a, asl, anteile, direkt: false };
}

const tage = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

// Werktage Montag bis Samstag, beide Tage eingeschlossen. Die Datumsfelder sind reine Kalendertage (UTC).
export function werktageMoSa(beginn, ende) {
  const anzahl = Math.round(tage(beginn, ende)) + 1;
  if (!(anzahl > 0)) return 0;
  const start = new Date(Date.parse(beginn)).getUTCDay();
  let w = Math.floor(anzahl / 7) * 6;
  for (let i = 0; i < anzahl % 7; i++) if ((start + i) % 7 !== 0) w++;
  return w;
}

export function bauzeit(t) {
  t = t || {};
  if (!t.beginn || !t.ende || isNaN(Date.parse(t.beginn)) || isNaN(Date.parse(t.ende))) {
    return { monate: num(t.monate), wochen: Math.round(num(t.monate) * 30.4 / 7), werktage: 0, verfuegbar: num(t.arbeitstage) };
  }
  const d = tage(t.beginn, t.ende);
  const werktage = werktageMoSa(t.beginn, t.ende);
  return {
    monate: (d + 1) / 30.4,
    wochen: Math.round(d / 7),
    werktage,
    verfuegbar: werktage - num(t.feiertage) - num(t.schlechtwetter) - num(t.sperrtage),
  };
}

export function titelVon(p) {
  if (p.titel) return p.titel;
  const t = String(p.oz || '').split('.');
  return t.length > 1 ? t.slice(0, -1).join('.') : t[0];
}

const ozKey = oz => String(oz).split('.').map(x => parseInt(x, 10) || 0);
export function ozCompare(a, b) {
  const x = ozKey(a), y = ozKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

export function calculate(projekt) {
  const pr = projekt || {};
  const an = Object.assign({ htag: 8, erschwernis: 0, beton: 0, stoffreserve: 0, agk: 0, wug: 0, zStoffe: 0, zGeraet: 0, zNu: 0, mwst: 0.19, umlageModus: 'lohn' }, pr.annahmen || {});
  const htag = num(an.htag), ersch = num(an.erschwernis);
  const hinweise = [];

  const firmen = (pr.firmen && pr.firmen.length ? pr.firmen : [{ id: 'A', name: 'Eigenleistung', lohn: { direkt: 0 } }]);
  const F = {};
  for (const f of firmen) {
    F[f.id] = { id: f.id, name: f.name || f.id, rolle: f.rolle || '', aufschlag: num(f.aufschlagHU), ml: mittellohn(f),
      stunden: 0, ekl: 0, eks: 0, ekg: 0, ekn: 0, ekt: 0, gp: 0 };
    if (!F[f.id].ml.direkt && Math.abs(F[f.id].ml.anteile - 1) > 0.001) hinweise.push('Lohngruppen von ' + F[f.id].name + ' ergeben nicht 100 %.');
  }
  const lead = firmen[0].id;

  const vars = Object.create(null);
  for (const p of pr.preise || []) if (p.key) vars[p.key] = num(p.preis);
  for (const v of an.variablen || []) if (v.key) vars[v.key] = num(v.wert);
  vars.H = htag * (1 + ersch);

  const K = {};
  for (const k of pr.kolonnen || []) {
    K[k.id] = { id: k.id, name: k.name || k.id, ak: num(k.ak), geraetTag: (k.geraete || []).reduce((s, g) => s + num(g.tag), 0) + num(k.geraetTag),
      fenster: num(k.fenster), anteilMeilenstein: num(k.anteilMeilenstein), tageMeilenstein: num(k.tageMeilenstein), tage: {}, stunden: 0 };
  }
  const T = {};
  for (const t of pr.titel || []) T[t.oz] = { oz: t.oz, name: t.name || '', an: t.an === 0 || t.an === false ? 0 : 1, firma: has(F, t.firma) ? t.firma : lead, bem: t.bem || '', gp: 0, ekt: 0, stunden: 0, n: 0 };

  const ev = (v, p, feld) => {
    try { return evalExpr(v, vars); }
    catch (e) { p.fehler = (p.fehler ? p.fehler + '; ' : '') + feld + ': ' + e.message; return 0; }
  };

  // 1. Einzelkosten je Position
  const pos = [];
  for (const q of pr.positionen || []) {
    const tk = titelVon(q);
    if (!T[tk]) T[tk] = { oz: tk, name: '', an: 1, firma: lead, bem: '', gp: 0, ekt: 0, stunden: 0, n: 0 };
    const t = T[tk], f = F[t.firma], k = K[q.kol];
    const p = { oz: q.oz, kurz: q.kurz || '', menge: num(q.menge), einheit: q.einheit || '', titel: tk, firma: f.id, kol: q.kol || '',
      aktiv: q.aktiv === 0 || q.aktiv === false ? 0 : 1, bem: q.bem || '', fehler: '' };
    p.imAngebot = p.aktiv * t.an;
    if (q.kol && !k) p.fehler = 'Kolonne ' + q.kol + ' fehlt';
    p.ak = k ? k.ak : 0;
    p.geraetTag = k ? k.geraetTag : 0;
    p.tl = ev(q.tl, p, 'Tagesleistung');
    p.aw = p.tl > 0 ? p.ak * htag / p.tl * (1 + ersch) : 0;
    p.lohn = p.aw * f.ml.asl;
    p.haupt = ev(q.haupt, p, 'Hauptstoff');
    p.verl = num(q.verl);
    p.bet = ev(q.bet, p, 'Beton');
    p.sonst = ev(q.sonst, p, 'Sonstige Stoffe');
    p.stoffe = (p.haupt * (1 + p.verl) + p.bet * num(an.beton) + p.sonst) * (1 + num(an.stoffreserve));
    p.geraet = p.tl > 0 ? p.geraetTag / p.tl * (1 + ersch) : 0;
    p.nu = ev(q.nu, p, 'Fremdleistung');
    p.ekt = p.lohn + p.stoffe + p.geraet + p.nu;
    p.stunden = p.aw * p.menge * p.imAngebot;
    p.kolTage = p.tl > 0 ? p.menge / p.tl * (1 + ersch) * p.imAngebot : 0;
    pos.push(p);
    const m = p.menge * p.imAngebot;
    f.ekl += p.lohn * m; f.eks += p.stoffe * m; f.ekg += p.geraet * m; f.ekn += p.nu * m; f.stunden += p.stunden;
    if (k) { k.tage[f.id] = (k.tage[f.id] || 0) + p.kolTage; k.stunden += p.stunden; }
  }

  // 2. Schlussblatt
  const S = { ekl: 0, eks: 0, ekg: 0, ekn: 0, stunden: 0 };
  for (const id in F) { const f = F[id]; f.ekt = f.ekl + f.eks + f.ekg + f.ekn; S.ekl += f.ekl; S.eks += f.eks; S.ekg += f.ekg; S.ekn += f.ekn; S.stunden += f.stunden; }
  S.ekt = S.ekl + S.eks + S.ekg + S.ekn;
  const zeit = bauzeit(pr.termine);
  const basis = { fix: 1, monate: zeit.monate, wochen: zeit.wochen, lohnstunden: S.stunden, ekt: S.ekt, nu: S.ekn };
  const bgk = (pr.bgk || []).map(b => {
    const menge = (has(basis, b.basis) ? basis[b.basis] : 1) * num(b.faktor == null ? 1 : b.faktor);
    const satz = b.satz === 'ml' ? F[lead].ml.asl : num(b.satz);
    return { name: b.name || '', basis: b.basis || 'fix', menge, einheit: b.einheit || '', satz, betrag: menge * satz, bem: b.bem || '' };
  });
  S.bgk = bgk.reduce((s, b) => s + b.betrag, 0) + num(an.bgkPauschal) + S.ekt * num(an.bgkProzent);
  S.bgkPct = S.ekt > 0 ? S.bgk / S.ekt : 0;
  S.hk = S.ekt + S.bgk;
  const agk = num(an.agk), wug = num(an.wug);
  if (agk + wug >= 1) hinweise.push('AGK + Wagnis und Gewinn müssen unter 100 % liegen.');
  S.soll = agk + wug < 1 ? S.hk / (1 - agk - wug) : S.hk;
  S.agk = S.soll * agk; S.wug = S.soll * wug;
  S.umlage = S.soll - S.ekt;
  let zl, zs, zg, zn;
  if (an.umlageModus === 'gleich') {
    zl = zs = zg = zn = S.ekt > 0 ? S.umlage / S.ekt : 0;
  } else {
    zs = num(an.zStoffe); zg = num(an.zGeraet); zn = num(an.zNu);
    zl = S.ekl > 0 ? (S.umlage - S.eks * zs - S.ekg * zg - S.ekn * zn) / S.ekl : 0;
    if (S.ekl <= 0 && S.ekt > 0) {
      const offen = S.umlage - S.eks * zs - S.ekg * zg - S.ekn * zn;
      const eur = Math.abs(offen).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' EUR';
      if (offen > 0.005) hinweise.push('Keine Lohnkosten im Angebot: Die Umlage kann nicht auf den Lohn gelegt werden. In den Preisen fehlen ' + eur + ' für Gemeinkosten und Zuschläge. Abhilfe: im Reiter Annahmen die Umlage gleichmäßig verteilen oder feste Zuschläge eintragen.');
      else if (offen < -0.005) hinweise.push('Keine Lohnkosten im Angebot: Die festen Zuschläge liegen ' + eur + ' über der gesamten Umlage.');
    }
    if (zl < 0) hinweise.push('Der Zuschlag auf Lohn ist negativ: Die festen Zuschläge auf Stoffe, Gerät und NU sind höher als die gesamte Umlage.');
  }
  S.zl = zl; S.zs = zs; S.zg = zg; S.zn = zn;
  S.umlStoffe = S.eks * zs; S.umlGeraet = S.ekg * zg; S.umlNu = S.ekn * zn; S.umlLohn = S.ekl * zl;
  S.mlMittel = S.stunden > 0 ? S.ekl / S.stunden : F[lead].ml.asl;
  S.verrechnungslohn = S.mlMittel * (1 + zl);

  // 3. Einheitspreise
  S.summeGP = 0; S.aufschlagHU = 0;
  const A = {};
  for (const p of pos) {
    const f = F[p.firma], h = 1 + f.aufschlag;
    p.epLohn = p.lohn * (1 + zl) * h; p.epStoffe = p.stoffe * (1 + zs) * h; p.epGeraet = p.geraet * (1 + zg) * h; p.epNu = p.nu * (1 + zn) * h;
    p.ep = round2(p.epLohn + p.epStoffe + p.epGeraet + p.epNu);
    p.gp = round2(p.ep * p.menge);
    p.gpAngebot = p.gp * p.imAngebot;
    S.summeGP += p.gpAngebot;
    f.gp += p.gpAngebot;
    const t = T[p.titel];
    t.gp += p.gpAngebot; t.ekt += p.ekt * p.menge * p.imAngebot; t.stunden += p.stunden; t.n++;
    const a = String(p.oz).split('.')[0];
    A[a] = (A[a] || 0) + p.gpAngebot;
  }
  for (const id in F) {
    const f = F[id];
    S.aufschlagHU += f.gp * f.aufschlag / (1 + f.aufschlag);
    f.verrechnungslohn = f.ml.asl * (1 + zl) * (1 + f.aufschlag);
    f.anteil = S.summeGP > 0 ? f.gp / S.summeGP : 0;
    f.bgkAnteil = S.ekt > 0 ? S.bgk * f.ekt / S.ekt : 0;
    f.agk = f.gp / (1 + f.aufschlag) * agk;
    f.wug = f.gp / (1 + f.aufschlag) * wug;
    f.rest = f.gp - f.bgkAnteil;
  }
  S.abweichung = S.summeGP - S.soll - S.aufschlagHU;
  S.lohnAnteil = S.soll > 0 ? S.ekl * (1 + zl) / S.soll : 0;
  S.stoffAnteil = S.soll > 0 ? S.eks * (1 + zs) / S.soll : 0;
  // Netto, Umsatzsteuer und Brutto auf Cent, damit Übersicht und PDF dieselben Beträge zeigen
  S.netto = round2(S.summeGP);
  S.mwst = round2(S.netto * num(an.mwst));
  S.brutto = round2(S.netto + S.mwst);

  // 4. Kapazität
  const src = {};
  for (const f of firmen) src[f.id] = f.betrieb || {};
  for (const id in F) {
    const f = F[id], b = src[id], jahr = num(b.mitarbeiter) * num(b.stundenJahr);
    f.kap = {
      gebundeneAK: zeit.verfuegbar > 0 && htag > 0 ? f.stunden / (zeit.verfuegbar * htag) : 0,
      einsetzbareAK: num(b.einsetzbareAK),
      anteilJahr: jahr > 0 ? f.stunden / jahr : 0,
      umsatzAnteil: num(b.umsatz) > 0 ? f.gp / num(b.umsatz) : 0,
      agkJeStunde: jahr > 0 ? num(b.agkJahr) / jahr : 0,
      platzhalter: !!b.platzhalter,
    };
    f.kap.auslastung = f.kap.einsetzbareAK > 0 ? f.kap.gebundeneAK / f.kap.einsetzbareAK : 0;
    f.kap.agkBedarf = f.kap.agkJeStunde * f.stunden;
    f.kap.agkDelta = f.agk - f.kap.agkBedarf;
  }
  const kolonnen = Object.keys(K).map(id => {
    const k = K[id];
    k.noetig = {}; k.noetigMeilenstein = {}; k.tageGesamt = 0;
    for (const fid in k.tage) {
      k.tageGesamt += k.tage[fid];
      k.noetig[fid] = k.fenster > 0 ? Math.ceil(k.tage[fid] / k.fenster - 1e-9) : 0;
      k.noetigMeilenstein[fid] = k.tageMeilenstein > 0 ? Math.ceil(k.tage[fid] * k.anteilMeilenstein / k.tageMeilenstein - 1e-9) : 0;
    }
    return k;
  });

  const titel = Object.keys(T).sort(ozCompare).map(k => T[k]);
  const abschnitte = Object.keys(A).sort(ozCompare).map(k => ({ oz: k, gp: A[k] }));
  const nFehler = pos.filter(p => p.fehler).length;
  if (nFehler) hinweise.push(nFehler + ' Position(en) mit Formel- oder Zuordnungsfehler.');
  return { annahmen: an, firmen: firmen.map(f => F[f.id]), positionen: pos, titel, abschnitte, schluss: S, bgk, zeit, kolonnen, hinweise, vars };
}

// Rechenweg einer Position in lesbaren Schritten (für das Positionsblatt und die Erklärung).
export function erklaerePosition(res, oz) {
  const p = res.positionen.find(x => x.oz === oz);
  if (!p) return [];
  const an = res.annahmen, S = res.schluss, f = res.firmen.find(x => x.id === p.firma);
  const n = (x, d) => (+x).toLocaleString('de-DE', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d });
  const pc = x => n(x * 100, 1) + ' %';
  const h = 1 + f.aufschlag;
  const out = [];
  if (p.tl > 0) {
    out.push({ t: 'Aufwandswert', f: p.ak + ' AK x ' + n(an.htag, 1) + ' h / ' + n(p.tl, 1) + ' ' + p.einheit + ' je Tag x ' + n(1 + an.erschwernis, 2), w: n(p.aw, 3) + ' h/' + p.einheit });
    out.push({ t: 'Lohn', f: n(p.aw, 3) + ' h x ' + n(f.ml.asl) + ' EUR/h (Mittellohn ' + f.name + ')', w: n(p.lohn) });
  } else out.push({ t: 'Lohn', f: 'keine Tagesleistung - Position ohne eigene Lohnstunden', w: n(0) });
  out.push({ t: 'Stoffe', f: '(' + n(p.haupt) + ' x ' + n(1 + p.verl, 2) + ' + ' + n(p.bet, 3) + ' m3 x ' + n(an.beton) + ' + ' + n(p.sonst) + ') x ' + n(1 + an.stoffreserve, 2), w: n(p.stoffe) });
  out.push({ t: 'Gerät', f: p.tl > 0 ? n(p.geraetTag, 0) + ' EUR/Tag / ' + n(p.tl, 1) + ' x ' + n(1 + an.erschwernis, 2) : 'kein Kolonnengerät', w: n(p.geraet) });
  out.push({ t: 'Fremdleistung / NU', f: 'Preis je ' + p.einheit, w: n(p.nu) });
  out.push({ t: 'Einzelkosten (EKT)', f: 'Lohn + Stoffe + Gerät + NU', w: n(p.ekt), s: 1 });
  out.push({ t: 'Lohn mit Zuschlag', f: n(p.lohn) + ' x (1 + ' + pc(S.zl) + ')', w: n(p.epLohn / h) });
  out.push({ t: 'Stoffe mit Zuschlag', f: n(p.stoffe) + ' x (1 + ' + pc(S.zs) + ')', w: n(p.epStoffe / h) });
  out.push({ t: 'Gerät mit Zuschlag', f: n(p.geraet) + ' x (1 + ' + pc(S.zg) + ')', w: n(p.epGeraet / h) });
  out.push({ t: 'NU mit Zuschlag', f: n(p.nu) + ' x (1 + ' + pc(S.zn) + ')', w: n(p.epNu / h) });
  if (f.aufschlag) out.push({ t: 'Aufschlag Hauptunternehmer', f: 'x (1 + ' + pc(f.aufschlag) + ')', w: '' });
  out.push({ t: 'Einheitspreis (EP)', f: 'Summe, auf Cent gerundet', w: n(p.ep), s: 1 });
  out.push({ t: 'Gesamtpreis (GP)', f: n(p.menge, 3) + ' ' + p.einheit + ' x ' + n(p.ep), w: n(p.gp), s: 1 });
  return out;
}

// Positionsliste als CSV (Semikolon, Dezimalkomma) - z. B. für die Übernahme ins Preisblatt.
export function toCSV(res) {
  const d = (x, k) => (+x).toFixed(k == null ? 2 : k).replace('.', ',');
  const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
  const rows = [['OZ', 'Kurztext', 'Menge', 'Einheit', 'Firma', 'im Angebot', 'Aufwandswert h', 'Lohn', 'Stoffe', 'Geraet', 'NU', 'EKT', 'EP', 'GP', 'EP-Anteil Lohn', 'EP-Anteil Stoffe', 'EP-Anteil Geraet', 'EP-Anteil NU'].join(';')];
  for (const p of res.positionen) {
    rows.push([q(p.oz), q(p.kurz), d(p.menge, 3), q(p.einheit), q(p.firma), p.imAngebot, d(p.aw, 3), d(p.lohn), d(p.stoffe), d(p.geraet), d(p.nu), d(p.ekt), d(p.ep), d(p.gp), d(p.epLohn), d(p.epStoffe), d(p.epGeraet), d(p.epNu)].join(';'));
  }
  return rows.join('\r\n');
}

// Text in Zeilen und Felder zerlegen. Felder in Anführungszeichen dürfen Trennzeichen und Zeilenumbrüche
// enthalten ("" = ein Anführungszeichen). Fehlt das Ende, bleibt das Anführungszeichen normaler Text.
const POSITIONSZEILE = /[\r\n][ "]*\d+(\.\d+)*\.?[ "]*[;\t]/;
function feldInAnfuehrung(s, i, sep) {
  let k = i + 1, inhalt = '', einzelne = false;
  while (k < s.length) {
    if (s[k] !== '"') {
      // Einzelne Anführungszeichen im Text (Zollangaben) sind nur innerhalb einer Zeile eindeutig
      if (s[k] === '\n' && einzelne) return null;
      inhalt += s[k++]; continue;
    }
    if (s[k + 1] === '"') { inhalt += '"'; k += 2; continue; }
    let e = k + 1; while (s[e] === ' ') e++;
    if (e >= s.length || s[e] === sep || s[e] === '\n' || s[e] === '\r') return { inhalt, ende: e };
    if (inhalt.indexOf('\n') >= 0) return null;
    einzelne = true; inhalt += s[k++];
  }
  return null;
}
export function felderLesen(text) {
  const s = String(text || ''), zeilen = [];
  let i = 0;
  while (i < s.length) {
    // Trennzeichen steht direkt hinter der OZ; Zeichen im Kurztext zählen nicht
    const nl = s.indexOf('\n', i), roh = s.slice(i, nl < 0 ? s.length : nl), t = /^\s*"?\s*[\d.]*\s*"?\s*([;\t])/.exec(roh);
    const sep = t ? t[1] : (roh.indexOf('\t') >= 0 ? '\t' : ';');
    const zeile = [];
    for (;;) {
      while (s[i] === ' ') i++;
      const f = s[i] === '"' ? feldInAnfuehrung(s, i, sep) : null;
      let feld;
      if (f) { feld = f.inhalt; i = f.ende; if (POSITIONSZEILE.test(feld)) zeile.pruefen = true; }
      else {
        let e = i; while (e < s.length && s[e] !== sep && s[e] !== '\n' && s[e] !== '\r') e++;
        feld = s.slice(i, e); i = e;
      }
      zeile.push(feld.replace(/\s+/g, ' ').trim());
      if (s[i] === sep) { i++; continue; }
      break;
    }
    if (s[i] === '\r') i++;
    if (s[i] === '\n') i++;
    zeilen.push(zeile);
  }
  return zeilen;
}

// Menge in deutscher oder technischer Schreibweise; NaN, wenn der Text keine eindeutige Zahl ist.
// Tausenderpunkte nur in vollen Dreiergruppen. Ein einzelner Punkt ist wie bisher ein Dezimalpunkt.
export function mengeLesen(text) {
  let m = text.replace(/\s/g, '');
  if (/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(m) || /^[+-]?\d{1,3}(\.\d{3}){2,}$/.test(m)) m = m.replace(/\./g, '');
  m = m.replace(',', '.');
  return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(m) ? parseFloat(m) : NaN;
}

// LV aus Text einlesen: je Zeile OZ; Kurztext; Menge; Einheit (Semikolon oder Tabulator, z. B. aus Excel kopiert).
// Zeilen, deren Menge keine Zahl ist, werden nicht übernommen; ihre OZ stehen in der Eigenschaft "verworfen".
// "punkt" nennt OZ mit Mengen wie 1.250: gelesen als 1,25, mit tausender = true als 1250.
// "pruefen" nennt OZ, deren mehrzeiliger Text eine weitere Position enthalten könnte.
// Zahl ohne Beiwerk: Leerzeichen, Hochkomma aus Excel, Währung. Ein Prozentzeichen bleibt stehen, 15% ist kein Preis
export const zahlText = s => String(s == null ? '' : s).replace(/\s|€|EUR/gi, '').replace(/^'/, '');
export const mehrdeutig = s => /^[+-]?[1-9]\d{0,2}\.\d{3}$/.test(zahlText(s)); // 1.250: Tausenderpunkt oder Komma?
export function importLV(text, tausender) {
  const out = [], verworfen = [], pruefen = [], punkt = [];
  for (const c of felderLesen(text)) {
    if (c.length < 3 || !/^\d+(\.\d+)*\.?$/.test(c[0])) continue;
    const oz = c[0].replace(/\.$/, '');
    if (!c[2]) continue; // Titelzeile ohne Menge
    if (c.pruefen) pruefen.push(oz);
    const unklar = mehrdeutig(c[2]), menge = mengeLesen(unklar && tausender ? zahlText(c[2]).replace('.', '') : c[2].trim().replace(/^'/, ''));
    if (!isFinite(menge)) { verworfen.push(oz); continue; }
    if (unklar) punkt.push(oz);
    out.push({ oz, kurz: c[1], menge, einheit: c[3] || '', titel: titelVon({ oz }), kol: '', tl: 0, haupt: 0, verl: 0, bet: 0, sonst: 0, nu: 0, aktiv: 1, bem: '' });
  }
  out.verworfen = verworfen; out.pruefen = pruefen; out.punkt = punkt;
  return out;
}

export function leeresProjekt() {
  return {
    schema: SCHEMA,
    meta: { name: 'Neues Projekt', auftraggeber: '', vergabeNr: '', abgabe: '', stand: new Date().toISOString().slice(0, 10), hinweis: '' },
    annahmen: { htag: 8, erschwernis: 0, beton: 0, stoffreserve: 0, agk: 0, wug: 0, zStoffe: 0, zGeraet: 0, zNu: 0, mwst: 0.19, umlageModus: 'lohn', variablen: [] },
    termine: { beginn: '', meilenstein: '', ende: '', feiertage: 0, schlechtwetter: 0, sperrtage: 0 },
    firmen: [{ id: 'A', name: 'Eigener Betrieb', rolle: '', aufschlagHU: 0,
      lohn: { gruppen: [{ name: 'Vorarbeiter', anteil: 0.2, lohn: 0 }, { name: 'Facharbeiter', anteil: 0.6, lohn: 0 }, { name: 'Helfer', anteil: 0.2, lohn: 0 }], steigerung: 0, ueAnteil: 0, ueZuschlag: 0, zulage: 0, lzk: 0, lnk: 0 },
      betrieb: { mitarbeiter: 0, stundenJahr: 1600, einsetzbareAK: 0, umsatz: 0, agkJahr: 0 } }],
    titel: [], kolonnen: [{ id: 'OHNE', name: 'ohne eigene Kolonne (Lieferung / Fremdleistung)', ak: 0, geraete: [] }], preise: [], bgk: [], positionen: [],
  };
}
