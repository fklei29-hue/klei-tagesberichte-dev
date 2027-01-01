// =============================================================================
// KLEI App · Angebotskalkulation für Leistungsverzeichnisse · Web Component
//
//   <script type="module" src="./klei-app-lv-kalkulation.js"></script>
//   <klei-app-lv-kalkulation></klei-app-lv-kalkulation>
//
// Rechnet komplett über lv-kalk-engine.js (Kalkulation über die Angebotssumme):
// Kolonne + Tagesleistung -> Aufwandswert -> Lohn, dazu Stoffe, Gerät, Fremdleistung,
// Baustellengemeinkosten und Umlage -> Einheitspreis je LV-Position.
//
// Das Projekt (LV, Ansätze, Preise) wird laufend im Browser gesichert (localStorage) und kann als
// JSON-Datei gesichert und wieder geladen werden. Das Modul selbst sendet nichts an einen Server;
// das Speichern in der App übernimmt lv-kalk-app.js.
//
// Attribut data-nutzer: eigener Speicherplatz je angemeldetem Nutzer (gemeinsam benutzte Geräte).
//
// API:
//   el.getProjekt() / el.setProjekt(obj)   Projekt lesen / setzen
//   el.getResult()                          aktuelles Ergebnis (Engine-Objekt)
//   el.addPositionen(liste, titelNamen)     Positionen ergänzen, vorhandene OZ bleiben; gibt die Anzahl zurück
//   el.setAppStand(obj)                     Verweis auf den in der App gespeicherten Stand (projekt.app)
//   el.sichernJetzt() / el.verwerfen()      Browser-Speicher sofort schreiben / leeren (Abmelden)
//   el.uebernehmen()                        noch nicht bestätigte Eingabe im aktiven Feld übernehmen
//   el.ungesichert()                        true = Stand liegt nur im Arbeitsspeicher (Speicher voll oder anderer Tab)
//   el.offeneAntwort()                      true = eingefügte Lieferantenantwort ist noch nicht eingelesen
//   el.antwortStand()                       Vergleichswert dazu: ändert sich mit Text und laufendem Dateilesen
//   el.stand                                Zähler, steigt mit jedem Austausch des ganzen Projekts
//   Event 'lv-kalkulation-change'           detail = Ergebnisobjekt
// =============================================================================

import { calculate, erklaerePosition, toCSV, importLV, mehrdeutig, zahlText, leeresProjekt, exprNames, ozCompare, SCHEMA } from './lv-kalk-engine.js';
import { BETON, bedarf, anfragen, neueAnfrage, anfrageCSV, anfrageText, preisLesen, antwortEinlesen, bestesAnderes, preiseUebernehmen } from './lv-kalk-einkauf.js';
import { DEMO_PROJEKT } from './lv-kalk-demo.js';

const KEY = 'klei-app-lv-kalk-projekt';
const SEITE = 400; // so viele Positionen zeigt die Liste auf einmal
const TABS = [['ueb', 'Übersicht'], ['pos', 'Positionen'], ['preise', 'Preise'], ['eink', 'Einkauf'], ['ann', 'Annahmen'], ['kol', 'Kolonnen'], ['bgk', 'BGK'], ['kap', 'Kapazität'], ['hilfe', 'So wird gerechnet']];
const BASIS = { fix: 'feste Menge', monate: 'Monate Bauzeit', wochen: 'Wochen Bauzeit', lohnstunden: 'Lohnstunden', ekt: 'Einzelkosten (EKT)', nu: 'Fremdleistungen' };
const GUETE = { hoch: '#57c274', mittel: '#e0a33e', niedrig: '#e05a5a' };

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (x, d) => (+x || 0).toLocaleString('de-DE', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d });
const eur = x => n(x, 2) + ' €';
const eur0 = x => n(x, 0) + ' €';
const pct = (x, d) => n((+x || 0) * 100, d == null ? 1 : d) + ' %';
const heute = () => { const d = new Date(), z = x => (x < 10 ? '0' : '') + x; return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
const datum = d => String(d || '').split('-').reverse().join('.');
const reineZahl = s => /^[+-]?[\d.,\s]*\d[\d.,\s]*(€|EUR)?$/i.test(String(s).trim());

const STYLE = `
  :host{--bg:#0f1512;--surface:#182420;--surface2:#1f2f28;--line:#2b3f36;--text:#e8f0ea;--muted:#93a89b;
    --accent:#57c274;--warn:#e0a33e;--radius:14px;
    display:block;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
    color:var(--text);background:var(--bg);padding:14px;box-sizing:border-box;font-size:13px;line-height:1.4;
    -webkit-text-size-adjust:100%;text-size-adjust:100%}
  *{box-sizing:border-box}
  .card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:14px;margin-bottom:12px}
  h3{margin:0 0 10px;font-size:14.5px}
  h4{margin:14px 0 6px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.4px}
  p{margin:0 0 8px}
  label{display:block;font-size:10.5px;color:var(--muted);margin:8px 0 3px;font-weight:600;text-transform:uppercase;letter-spacing:.4px}
  input,select,textarea{width:100%;min-width:0;background:var(--surface2);color:var(--text);border:1px solid var(--line);border-radius:9px;padding:8px;font-size:14px;font-family:inherit}
  input[type=checkbox]{width:16px;height:16px;padding:0;margin:0;accent-color:var(--accent);flex:none}
  input.r{text-align:right}
  textarea{min-height:110px;font-size:12.5px}
  .head{display:flex;justify-content:space-between;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:10px}
  .pname{font-size:15px;font-weight:800;overflow-wrap:anywhere}
  .psub{font-size:11px;color:var(--muted)}
  .sum{text-align:right}.sum b{font-size:19px;color:var(--accent);white-space:nowrap}
  .tabs{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;margin-bottom:6px;scrollbar-width:thin}
  .tab{flex:none;border:1px solid var(--line);background:var(--surface);color:var(--muted);border-radius:999px;padding:7px 12px;font-size:12.5px;font-weight:700;cursor:pointer}
  .tab.on{background:var(--accent);color:var(--bg);border-color:var(--accent)}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
  .kpi{background:var(--surface2);border:1px solid var(--line);border-radius:11px;padding:9px 10px}
  .kpi span{display:block;font-size:10px;color:var(--muted);text-transform:uppercase;letter-spacing:.4px}
  .kpi b{font-size:15px;white-space:nowrap}
  .kv{display:flex;justify-content:space-between;font-size:12.5px;padding:6px 0;border-bottom:1px dashed var(--line);gap:10px}
  .kv:last-child{border-bottom:none}.kv>span:first-child{color:var(--muted)}.kv b,.kv>span:last-child{text-align:right;white-space:nowrap}
  .kv b.w{white-space:normal}.kv.s{font-weight:800}.kv.s>span:first-child{color:var(--text)}.kv.s b{color:var(--accent)}
  .kv small{display:block;color:var(--muted);font-weight:400;white-space:normal;text-align:left;font-size:10.5px}
  .f2{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:0 10px}
  .btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
  .btn{border:none;border-radius:10px;padding:9px 12px;font-size:12.5px;font-weight:700;cursor:pointer;background:linear-gradient(135deg,#57c274,#3fa85e);color:#06140b}
  .btn.ghost{background:var(--surface2);color:var(--text);border:1px solid var(--line)}
  .btn.warn{background:var(--surface2);color:var(--warn);border:1px solid var(--warn)}
  .note{font-size:11px;color:var(--muted);padding-top:6px}
  .warnbox{border:1px solid var(--warn);color:var(--warn);border-radius:10px;padding:8px 10px;font-size:12px;margin-bottom:10px}
  .badge{display:inline-block;border:1px solid var(--line);border-radius:6px;padding:0 5px;font-size:10px;font-weight:700;color:var(--muted);white-space:nowrap}
  .thead{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:9px 0;border-bottom:1px solid var(--line);cursor:pointer;font-weight:700;font-size:12.5px}
  .thead .tn{min-width:0;overflow-wrap:anywhere}.thead .ts{white-space:nowrap;color:var(--accent)}
  .thead.off{opacity:.45}
  .prow{display:grid;grid-template-columns:64px minmax(0,1fr) 92px 84px 104px;gap:8px;padding:7px 0;border-bottom:1px dashed var(--line);cursor:pointer;align-items:baseline;font-size:12.5px}
  .prow:hover{background:var(--surface2)}
  .prow .oz{color:var(--muted);font-size:11px}.prow .kt{min-width:0;overflow-wrap:anywhere}
  .prow .m,.prow .ep,.prow .gp{text-align:right;white-space:nowrap}.prow .m{color:var(--muted);font-size:11.5px}.prow .gp{font-weight:700}
  .prow.off{opacity:.4}.prow.leer .ep{color:var(--warn)}
  .bar{height:6px;border-radius:3px;background:var(--surface2);overflow:hidden;margin-top:3px}.bar i{display:block;height:100%;background:var(--accent)}
  .lang{white-space:pre-wrap;font-size:12px;color:var(--muted);max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:9px;padding:8px;margin-top:6px}
  details summary{cursor:pointer;color:var(--muted);font-size:12px}
  .row{display:grid;gap:6px;align-items:center;padding:6px 0;border-bottom:1px dashed var(--line)}
  .row .nm{min-width:0;overflow-wrap:anywhere;font-size:12.5px}.row .nm small{display:block;color:var(--muted);font-size:10.5px}
  .row .v{text-align:right;white-space:nowrap;font-size:12.5px}
  .rp{grid-template-columns:minmax(0,1fr) 96px 58px}
  .rg{grid-template-columns:minmax(0,1fr) 70px 90px}
  .re{grid-template-columns:22px minmax(0,1fr) 96px 100px}
  .ra{grid-template-columns:22px minmax(0,1fr) 104px 104px}
  .rt{grid-template-columns:22px minmax(0,1fr) 78px 96px}
  .rb{grid-template-columns:minmax(0,1.6fr) minmax(0,1fr) 78px 86px 96px 26px}
  .x{background:none;border:none;color:var(--muted);cursor:pointer;font-size:15px;padding:0}
  ol.steps{padding-left:18px;margin:0}ol.steps li{margin-bottom:8px}
  code{background:var(--surface2);border-radius:5px;padding:1px 4px;font-size:12px}
  @media (max-width:640px){
    :host{padding:6px}.card{padding:11px}
    .prow{grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr);grid-template-areas:"kt kt kt" "m ep gp";row-gap:3px}
    .prow .oz{display:none}.prow .kt{grid-area:kt}.prow .m{grid-area:m;text-align:left}.prow .ep{grid-area:ep}.prow .gp{grid-area:gp}
    .re,.ra{grid-template-columns:22px minmax(0,1fr) minmax(0,1fr)}.re>.nm,.ra>.nm{grid-column:2/-1}.re>:nth-child(3),.ra>:nth-child(3){grid-column:2;text-align:left}
    .rb{grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) 26px;grid-template-areas:"nm nm nm x" "ba fa sa sa" "be be be be"}
    .rb>:nth-child(1){grid-area:nm}.rb>:nth-child(2){grid-area:ba}.rb>:nth-child(3){grid-area:fa}.rb>:nth-child(4){grid-area:sa}.rb>:nth-child(5){grid-area:be}.rb>:nth-child(6){grid-area:x}
  }
`;

class KleiAppLvKalkulation extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.tab = 'ueb'; this.q = ''; this.ff = ''; this.nurLeer = false; this.offen = {}; this.sel = null; this.basis = null; this.msg = '';
    this.max = SEITE; this.stand = 0; this._zuletzt = null; this._warnung = ''; this.lvText = '';
    this.anf = null; this.wahl = {}; this.nurOffen = true; this.antwort = '';
    this.p = null;
  }
  connectedCallback() {
    if (!this.p) this.p = this._laden() || JSON.parse(JSON.stringify(DEMO_PROJEKT));
    const sr = this.shadowRoot;
    sr.addEventListener('click', e => this._click(e));
    sr.addEventListener('pointerdown', e => { this._druck = !!(e.target.closest && e.target.closest('[data-act]')); });
    this._onLos = () => { this._druck = false; if (this._nzOffen) setTimeout(() => { if (this._nzOffen && !this._druck) this._neuZeichnen(); }, 80); };
    window.addEventListener('pointerup', this._onLos); window.addEventListener('pointercancel', this._onLos);
    sr.addEventListener('change', e => this._change(e));
    sr.addEventListener('input', e => { const t = e.target; if (t.dataset && t.dataset.lvtext != null) this.lvText = t.value; if (t.dataset && t.dataset.antwort != null) this.antwort = t.value; if (t.dataset && t.dataset.such != null) { this.q = t.value; this.max = SEITE; this._body(); } });
    this._onHide = () => { this._flush(); if (document.visibilityState !== 'hidden') this._abgleich(); };
    this._onStorage = e => { if (e.key === this._key()) this._abgleich(); };
    window.addEventListener('storage', this._onStorage);
    window.addEventListener('pagehide', this._onHide);
    document.addEventListener('visibilitychange', this._onHide);
    this._calc(); this.render();
  }
  disconnectedCallback() {
    this._flush();
    window.removeEventListener('pointerup', this._onLos); window.removeEventListener('pointercancel', this._onLos);
    window.removeEventListener('pagehide', this._onHide);
    window.removeEventListener('storage', this._onStorage);
    document.removeEventListener('visibilitychange', this._onHide);
  }

  // ---- öffentliche API
  getProjekt() { return JSON.parse(JSON.stringify(this.p)); }
  setProjekt(obj) { this.p = this._norm(obj); this.stand++; this.sel = null; this._einkaufLeeren(); this.basis = null; this.max = SEITE; this._calc(); this._sichern(); this.render(); }
  _einkaufLeeren() { this.anf = null; this.wahl = {}; this.antwort = ''; }
  getResult() { return this.r; }
  addPositionen(liste, titelNamen) {
    const p = this.p, hat = {}; let c = 0;
    p.positionen.forEach(q => { hat[q.oz] = 1; });
    (liste || []).forEach(q => { if (!hat[q.oz]) { hat[q.oz] = 1; p.positionen.push(q); c++; } });
    p.positionen.sort((x, y) => ozCompare(x.oz, y.oz));
    this.p = this._norm(p);
    if (titelNamen) this.p.titel.forEach(t => { if (!t.name && titelNamen[t.oz]) t.name = titelNamen[t.oz]; });
    this._calc(); this._sichern(); this.render();
    return c;
  }
  setAppStand(obj) { if (!this.isConnected) return; if (obj) this.p.app = obj; else delete this.p.app; this._sichern(); }
  sichernJetzt() { this.uebernehmen(); this._flush(); }
  offeneAntwort() { return !!this._liest || !!String(this.antwort || '').trim(); }
  antwortStand() { return (this._liest ? '1' : '0') + '|' + (this._leseNr || 0) + '|' + this.antwort; }
  ungesichert() { return !!this._dirty; }
  uebernehmen() {
    const t = this.shadowRoot.activeElement;
    if (!t || !t.dataset || !t.dataset.path || t.tagName !== 'INPUT' || t.type === 'checkbox') return;
    if (t.value === t.defaultValue || t._uebernommen === t.value) return;
    this._eingabe(t); this._neuZeichnen();
  }
  verwerfen() {
    this._dirty = false; clearTimeout(this._t); this._zuletzt = null; this._warnen('');
    try { localStorage.removeItem(this._key()); } catch (e) { console.error('Angebotskalkulation: Browser-Speicher nicht geleert', e); }
  }
  _key() { const u = this.dataset.nutzer; return u ? KEY + '-' + u : KEY; }

  // ---- Daten
  _norm(o) {
    const l = leeresProjekt(), p = Object.assign({}, l, o || {});
    p.schema = SCHEMA;
    p.meta = Object.assign({}, l.meta, p.meta); p.annahmen = Object.assign({}, l.annahmen, p.annahmen); p.termine = Object.assign({}, l.termine, p.termine);
    for (const k of ['firmen', 'titel', 'kolonnen', 'preise', 'bgk', 'positionen']) if (!Array.isArray(p[k])) p[k] = l[k];
    if (!p.firmen.length) p.firmen = l.firmen;
    if (!p.annahmen.variablen) p.annahmen.variablen = [];
    // Anfragen aus fremden Dateien: nur brauchbare Einträge behalten. Fehlen sie, bleibt das Feld weg (Prüfsumme gespeicherter Stände).
    if (p.anfragen !== undefined) p.anfragen = anfragen(p).map(a => Object.assign(a, { artikel: a.artikel.filter(x => x && typeof x.key === 'string') }));
    const hat = {}; p.titel.forEach(t => { hat[t.oz] = 1; });
    p.positionen.forEach(q => { if (!q.titel) q.titel = String(q.oz).split('.').slice(0, -1).join('.') || String(q.oz); if (!hat[q.titel]) { hat[q.titel] = 1; p.titel.push({ oz: q.titel, name: '', an: 1, firma: p.firmen[0].id }); } });
    p.titel.sort((a, b) => ozCompare(a.oz, b.oz));
    return p;
  }
  _laden() {
    try { const s = localStorage.getItem(this._key()); this._zuletzt = s; return s ? this._norm(JSON.parse(s)) : null; }
    catch (e) { console.error('Angebotskalkulation: Stand im Browser nicht lesbar', e); return null; }
  }
  _sichern() { this._dirty = true; clearTimeout(this._t); this._t = setTimeout(() => this._flush(), 400); }
  _flush() {
    if (!this._dirty) return;
    clearTimeout(this._t);
    try {
      const da = localStorage.getItem(this._key());
      // Ein anderer Tab hat inzwischen gespeichert: nicht überschreiben, sondern fragen
      if (da !== null && da !== this._zuletzt) { this._warnen('tab'); return; }
      const s = JSON.stringify(this.p);
      localStorage.setItem(this._key(), s);
      this._zuletzt = s; this._dirty = false; this._warnen('');
    } catch (e) { console.error('Angebotskalkulation: Browser-Speicher nicht geschrieben', e); this._warnen('speicher'); }
  }
  // Stand eines anderen Tabs übernehmen, wenn hier nichts Ungesichertes liegt; sonst Hinweis mit Auswahl.
  _abgleich() {
    let da = null;
    try { da = localStorage.getItem(this._key()); } catch (e) { console.error('Angebotskalkulation: Browser-Speicher nicht lesbar', e); return; }
    if (da === null || da === this._zuletzt) return;
    const t = this.shadowRoot.activeElement;
    const tippt = t && t.dataset && t.dataset.path && t.tagName === 'INPUT' && t.type !== 'checkbox' && t.value !== t.defaultValue;
    if (this._dirty || tippt || this.offeneAntwort()) { this._dirty = true; this._warnen('tab'); return; }
    this._fremdLaden(da);
  }
  _fremdLaden(da) {
    let o;
    try { o = this._norm(JSON.parse(da)); } catch (e) { console.error('Angebotskalkulation: Stand des anderen Tabs nicht lesbar', e); this._dirty = true; this._warnen('tab'); return; }
    clearTimeout(this._t); this._dirty = false; this._zuletzt = da; this._warnung = '';
    const app = x => (x.app && x.app.id) || '';
    if (app(o) !== app(this.p) || o.meta.name !== this.p.meta.name) this.basis = null; // anderes Projekt: Vergleichssumme passt nicht mehr
    this.p = o; this.stand++; this._einkaufLeeren();
    if (this.sel && !o.positionen.some(q => q.oz === this.sel)) this.sel = null;
    this.msg = 'Stand aus dem anderen Tab übernommen.';
    this._calc(); this.render();
  }
  // Nur die Hinweiszeile ändern: Ein komplettes Neuzeichnen würde eine laufende Eingabe löschen.
  _warnen(art) { if (this._warnung === art) return; this._warnung = art; const b = this.shadowRoot.getElementById('speicher'); if (b) b.innerHTML = this._warnHtml(); }
  _warnHtml() {
    if (this._warnung === 'speicher') return '<div class="warnbox"><b>Nicht gesichert:</b> Speichern im Browser nicht möglich. Bitte das Projekt in der App speichern oder in der Übersicht als Datei sichern.</div>';
    if (this._warnung === 'tab') return '<div class="warnbox"><b>Nicht gesichert:</b> Die Kalkulation wurde in einem anderen Tab geändert. Welcher Stand soll bleiben? Der andere geht verloren.<div class="btns"><button class="btn" data-act="tabhier">Stand hier behalten</button><button class="btn ghost" data-act="tabandere">Stand des anderen Tabs laden</button></div></div>';
    return '';
  }
  _calc() {
    this.r = calculate(this.p);
    this.idx = {}; this.p.positionen.forEach((q, i) => { this.idx[q.oz] = i; });
    this.dispatchEvent(new CustomEvent('lv-kalkulation-change', { detail: this.r, bubbles: true, composed: true }));
  }
  _set(path, val) {
    const k = path.split('.'); let o = this.p;
    for (let i = 0; i < k.length - 1; i++) { if (o[k[i]] == null) o[k[i]] = {}; o = o[k[i]]; }
    o[k[k.length - 1]] = val;
  }
  _get(path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), this.p); }

  // ---- Ereignisse
  _change(e) {
    const t = e.target, d = t.dataset || {};
    if (d.datei != null) { this._datei(t); return; }
    if (d.ff != null) { this.ff = t.value; this.max = SEITE; this._body(); return; }
    if (d.leer != null) { this.nurLeer = t.checked; this.max = SEITE; this._body(); return; }
    if (d.antwortdatei != null) { this._antwortDatei(t); return; }
    if (d.wahl != null) { this.wahl[d.wahl] = t.checked; const z = this.shadowRoot.getElementById('wahlzahl'); if (z) z.textContent = this._wahlText(); return; }
    if (d.offen != null) { this.nurOffen = t.checked; this._body(); return; }
    if (!d.path) return;
    if (t._uebernommen !== t.value || t.type === 'checkbox') this._eingabe(t);
    this._neuZeichnen();
  }
  // Wert eines Eingabefelds in das Projekt schreiben und rechnen
  _eingabe(t) {
    const d = t.dataset;
    let v = t.value;
    t._uebernommen = v;
    // 1.250 kann 1250 oder 1,25 heißen: in allen Zahlenfeldern gleich behandeln, nicht raten
    const kern = zahlText(String(v).trim().replace(/^'?\s*=/, '')).replace('%', '');
    if (d.typ !== 'txt' && d.typ !== 'chk' && mehrdeutig(kern)) { this.msg = this._punktText(kern.replace(/^[+-]/, '')); return; }
    if (d.typ === 'num' || d.typ === 'pct') {
      const l = String(v).trim() === '' ? { preis: 0 } : preisLesen(d.typ === 'pct' ? String(v).replace('%', '') : v);
      if (!l) { this.msg = '"' + v + '" ist keine Zahl. Der bisherige Wert bleibt.'; return; }
      v = d.typ === 'pct' ? l.preis / 100 : l.preis;
    }
    else if (d.typ === 'preis') {
      const x = this._get(d.path.replace(/\.preis$/, '')), l = String(v).trim() === '' ? { preis: null, pruef: '' } : preisLesen(v);
      if (!l) { this.msg = '"' + v + '" ist kein Preis. Der bisherige Wert bleibt.'; return; }
      x.pruef = l.pruef; x.wahl = l.pruef ? 0 : 1; v = l.preis;
    }
    else if (d.typ === 'chk') v = t.checked ? 1 : 0;
    else if (d.typ === 'expr') { const s = String(v).trim().replace(/^=/, ''); const l = reineZahl(s) ? preisLesen(s) : null;
      const u = l ? null : /(?:^|[^\w.,])([1-9]\d{0,2}\.\d{3})(?![\d.,])/.exec(s);
      if (u) { this.msg = this._punktText(u[1]); return; }
      v = s === '' ? 0 : (l ? l.preis : '=' + s);
    }
    this._herkunft(d.path, v);
    this._set(d.path, v);
    this._calc(); this._sichern();
  }
  _punktText(z) { return '"' + z + '" ist nicht eindeutig. Bitte ohne Punkt (' + z.replace('.', '') + ') oder mit Komma (' + z.replace('.', ',') + ') schreiben. Der bisherige Wert bleibt.'; }
  // Von Hand geänderte Preise nicht mehr dem alten Angebot zuschreiben
  _herkunft(pfad, v) {
    const m = /^preise\.(\d+)\.preis$/.exec(pfad), vorher = q => 'von Hand eingetragen' + (q ? ', vorher ' + String(q).replace(/^von Hand eingetragen(, vorher )?/, '') : '').replace(/, vorher $/, '');
    if (m) {
      const p = this.p.preise[+m[1]];
      if (p && +p.preis !== v) { p.quelle = vorher(p.quelle); p.stand = heute().slice(0, 7); p.gueltigBis = ''; if (p.guete === 'hoch') p.guete = 'mittel'; }
    } else if (pfad === 'annahmen.beton') {
      const a = this.p.annahmen;
      if (a.betonQuelle && +a.beton !== v) { a.betonQuelle = vorher(a.betonQuelle); a.betonGueltigBis = ''; a.betonGuete = 'mittel'; }
    }
  }
  _neuZeichnen() {
    clearTimeout(this._nz);
    this._nz = setTimeout(() => {
      // Ein Knopf ist gerade gedrückt: erst nach dem Loslassen zeichnen, sonst verschwindet er vor dem Klick
      if (this._druck) { this._nzOffen = true; return; }
      const a = this.shadowRoot.activeElement, fp = a && a.dataset ? a.dataset.path : null;
      this.render();
      if (fp) { const el = this.shadowRoot.querySelector('[data-path="' + fp + '"]'); if (el) { el.focus(); if (el.select && el.type !== 'checkbox') el.select(); } }
    }, 0);
  }
  _click(e) {
    const t = e.target.closest('[data-act]'); if (!t) return;
    const a = t.dataset.act, v = t.dataset.v;
    this.uebernehmen(); // auf dem iPad bleibt das Feld beim Tippen auf einen Knopf manchmal aktiv
    const p = this.p;
    if (a === 'tabhier') {
      try { this._zuletzt = localStorage.getItem(this._key()); } catch (e) { console.error('Angebotskalkulation: Browser-Speicher nicht lesbar', e); }
      this._dirty = true; this._flush(); return;
    }
    if (a === 'tabandere') {
      let da = null;
      try { da = localStorage.getItem(this._key()); } catch (e) { console.error('Angebotskalkulation: Browser-Speicher nicht lesbar', e); }
      if (da !== null) this._fremdLaden(da); else { this.msg = 'Der andere Tab hat seinen Stand inzwischen gelöscht. Der Stand hier bleibt.'; this._flush(); this.render(); }
      return;
    }
    if (a === 'tab') { this.tab = v; this.sel = null; this.anf = null; this.antwort = ''; this.max = SEITE; }
    else if (a === 'mehr') this.max += SEITE;
    else if (a === 'titel') this.offen[v] = !this.offen[v];
    else if (a === 'pos') { this.sel = v; this.tab = 'pos'; }
    else if (a === 'zurueck') this.sel = null;
    else if (a === 'nav') { const i = this.idx[this.sel] + (+v); if (p.positionen[i]) this.sel = p.positionen[i].oz; }
    else if (a === 'merken') this.basis = this.r.schluss.summeGP;
    else if (a === 'json') this._download(JSON.stringify(p, null, 1), (p.meta.name || 'projekt').replace(/[^\wäöüÄÖÜß-]+/g, '_') + '.json', 'application/json');
    else if (a === 'csv') this._download('\ufeff' + toCSV(this.r), 'kalkulation.csv', 'text/csv');
    else if (a === 'laden') { this.shadowRoot.querySelector('[data-datei]').click(); return; }
    else if (a === 'demo') { if (!confirm('Beispielprojekt laden? Das aktuelle Projekt im Browser wird ersetzt - vorher als Datei sichern.')) return; this.setProjekt(JSON.parse(JSON.stringify(DEMO_PROJEKT))); this.verwerfen(); return; }
    else if (a === 'neu') { if (!confirm('Leeres Projekt anlegen? Das aktuelle Projekt im Browser wird ersetzt - vorher als Datei sichern.')) return; this.setProjekt(leeresProjekt()); return; }
    else if (a === 'lv') {
      const lvt = this.shadowRoot.querySelector('[data-lvtext]').value;
      let neu = importLV(lvt);
      if (neu.punkt.length) {
        if (!confirm(neu.punkt.length + ' Menge(n) sind nicht eindeutig, weil 1.250 auch 1,25 heißen kann: ' + neu.punkt.slice(0, 8).join(', ') + (neu.punkt.length > 8 ? ' ...' : '') + '\n\nOK = Tausenderpunkt, also 1250\nAbbrechen = nichts übernehmen und die Mengen zuerst mit Komma schreiben')) { this.msg = 'Nichts übernommen. Der eingefügte Text steht noch da.'; this.render(); return; }
        neu = importLV(lvt, true);
      }
      if (!neu.length) { this.msg = 'Keine LV-Zeilen erkannt. Erwartet wird je Zeile: OZ; Kurztext; Menge; Einheit.'; }
      else { this.lvText = ''; const c = this.addPositionen(neu); this.msg = c + ' Position(en) übernommen, ' + (neu.length - c) + ' waren schon vorhanden.'; }
      if (neu.pruefen.length) this.msg += ' Bitte prüfen: Im Text von ' + neu.pruefen.slice(0, 10).join(', ') + ' steht eine Zeile, die wie eine eigene Position aussieht. Fehlt dort ein Anführungszeichen?';
      if (neu.verworfen.length) this.msg += ' ' + neu.verworfen.length + ' Zeile(n) nicht übernommen, weil die Menge keine Zahl ist: ' + neu.verworfen.slice(0, 10).join(', ') + (neu.verworfen.length > 10 ? ' ...' : '');
    }
    else if (a === 'add') {
      if (v === 'preis') { const k = (prompt('Kürzel für den neuen Preis (Buchstaben/Ziffern, z. B. schotter):') || '').trim(); if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || k === 'H' || p.preise.some(x => x.key === k)) { if (k) alert('Kürzel ungültig oder schon vergeben.'); return; } p.preise.push({ key: k, gruppe: 'Eigene Preise', name: k, einheit: '', preis: 0, stand: new Date().toISOString().slice(0, 7), quelle: '', guete: 'niedrig', hinweis: '' }); }
      else if (v === 'bgk') p.bgk.push({ name: 'Neue Kostenart', basis: 'fix', faktor: 1, satz: 0, einheit: 'psch', bem: '' });
      else if (v === 'kol') { const k = (prompt('Kürzel der neuen Kolonne (z. B. PFL):') || '').trim().toUpperCase(); if (!k || p.kolonnen.some(x => x.id === k)) return; p.kolonnen.push({ id: k, name: 'Neue Kolonne', ak: 3, geraete: [{ name: 'Gerät', tag: 0 }], fenster: 0, anteilMeilenstein: 0, tageMeilenstein: 0 }); }
      else if (v === 'geraet') p.kolonnen[+t.dataset.i].geraete.push({ name: 'Gerät', tag: 0 });
      else if (v === 'gruppe') p.firmen[+t.dataset.i].lohn.gruppen.push({ name: 'Lohngruppe', anteil: 0, lohn: 0 });
      else if (v === 'firma') { const k = (prompt('Kürzel der Firma (ein Buchstabe, z. B. B):') || '').trim().toUpperCase(); if (!k || p.firmen.some(x => x.id === k)) return; const f = leeresProjekt().firmen[0]; f.id = k; f.name = 'Partnerfirma ' + k; p.firmen.push(f); }
    }
    else if (a === 'del') { const arr = this._get(v); const i = +t.dataset.i; if (Array.isArray(arr) && confirm('Eintrag löschen?')) arr.splice(i, 1); else return; }
    else if (a.indexOf('ek') === 0) { if (this._einkaufAktion(a, v) === false) return; }
    else if (a === 'posdel') {
      const i = this.idx[this.sel], q = p.positionen[i], x = this.r.positionen[i];
      if (!q || !confirm('Position ' + q.oz + ' "' + (q.kurz || '') + '" (' + eur(x.gp) + ') endgültig aus dieser Kalkulation löschen?')) return;
      p.positionen.splice(i, 1); this.sel = null; this.msg = 'Position ' + q.oz + ' gelöscht.';
    }
    this._calc();
    if (a === 'lv' || a === 'add' || a === 'del' || a === 'posdel') this._sichern(); // Blättern allein ist keine Änderung
    this.render();
  }

  // ---- Einkauf: Anfragen an Lieferanten und deren Preise
  _anfrage() { return anfragen(this.p).find(a => a.id === this.anf) || null; }
  _wahlText() { const c = Object.keys(this.wahl).filter(k => this.wahl[k]).length; return c === 1 ? '1 Artikel ausgewählt' : c + ' Artikel ausgewählt'; }
  // false = nichts neu zeichnen
  _einkaufAktion(a, v) {
    const p = this.p, A = this._anfrage();
    if (a === 'ekgruppe') {
      const l = this._bedarfListe().filter(b => b.gruppe === v), alle = l.every(b => this.wahl[b.key]);
      l.forEach(b => { this.wahl[b.key] = !alle; });
    }
    else if (a === 'ekneu') {
      const l = bedarf(p, this.r).filter(b => this.wahl[b.key]);
      if (!l.length) { this.msg = 'Bitte zuerst Artikel ankreuzen.'; return true; }
      this.anf = neueAnfrage(p, l, heute()).id; this.wahl = {}; this.antwort = ''; this._sichern(); window.scrollTo(0, 0);
    }
    else if (a === 'ekauf') { this.anf = +v; this.antwort = ''; }
    else if (a === 'ekzu') { this.anf = null; this.antwort = ''; }
    else if (!A) return true;
    else if (a === 'ekcsv') { this._download('\ufeff' + anfrageCSV(A), 'Preisanfrage_' + ((A.lieferant || '').replace(/[^\wäöüÄÖÜß-]+/g, '_') || A.id) + '.csv', 'text/csv'); return false; }
    else if (a === 'ektext') { this._kopieren(anfrageText(A)); return false; }
    else if (a === 'eklesen') {
      if (this._antwort(A, this.antwort)) { this.antwort = ''; this._leseNr = (this._leseNr || 0) + 1; this._liest = this.inert = false; } // eine noch laufende Datei zählt nicht mehr
      return true;
    }
    else if (a === 'ekalle') { A.artikel.forEach(x => { if (x.preis != null && !x.pruef) x.wahl = 1; }); this._sichern(); }
    else if (a === 'ekdatei') { this.shadowRoot.querySelector('[data-antwortdatei]').click(); return false; }
    else if (a === 'ekdel') {
      if (!confirm('Anfrage "' + (A.lieferant || 'ohne Lieferant') + '" mit den eingetragenen Angebotspreisen löschen? Schon übernommene Preise bleiben.')) return false;
      p.anfragen = anfragen(p).filter(x => x !== A); this.anf = null; this._sichern();
    }
    else if (a === 'ekueb') {
      const l = A.artikel.filter(x => x.wahl && x.preis != null);
      if (!l.length) { this.msg = 'Kein Angebotspreis angekreuzt.'; return true; }
      if (!String(A.lieferant || '').trim()) { this.msg = 'Bitte zuerst den Lieferanten eintragen, damit die Herkunft der Preise nachvollziehbar bleibt.'; return true; }
      const neu = this._probe(A).schluss.summeGP, alt = this.r.schluss.summeGP;
      if (!confirm(l.length + ' Preis(e) von "' + A.lieferant + '" übernehmen? Die bisherigen Preise werden ersetzt.\n\nAngebotssumme netto: ' + eur(alt) + ' -> ' + eur(neu))) return false;
      const c = preiseUebernehmen(p, A, heute()); this._sichern();
      this.msg = c + ' Preis(e) übernommen. Angebotssumme netto vorher ' + eur(alt) + ', jetzt ' + eur(neu) + '.' + (c < l.length ? ' ' + (l.length - c) + ' Artikel gibt es in der Preisliste nicht mehr.' : '');
    }
    return true;
  }
  _bisher() { const B = {}; this.p.preise.forEach(x => { B[x.key] = +x.preis || 0; }); B[BETON] = +this.r.annahmen.beton || 0; return B; }
  _probe(A) { const q = JSON.parse(JSON.stringify(this.p)); preiseUebernehmen(q, A, heute()); return calculate(q); }
  _antwort(A, t) {
    if (!String(t || '').trim()) { this.msg = 'Bitte zuerst die Antwort einfügen.'; return false; }
    const e = antwortEinlesen(A, t, this._bisher());
    if (e.kopfFehlt) { this.msg = 'Nichts eingelesen. Die erste Zeile muss die Überschriften der Anfragedatei enthalten: "Kürzel", "Einheit" und "Preis netto je Einheit", jede genau einmal. Bitte die Kopfzeile mitkopieren oder die Preise unten eintippen.'; return false; }
    const teil = (l, s) => l.length ? ' ' + s + l.slice(0, 6).join(', ') + (l.length > 6 ? ' ...' : '') + '.' : '';
    this.msg = e.gelesen + ' Preis(e) eingelesen, noch nicht übernommen. Bitte prüfen und ankreuzen.' + (e.ohnePreis ? ' ' + e.ohnePreis + ' Zeile(n) ohne Preis.' : '') +
      teil(e.ungueltig, 'Preis nicht lesbar bei: ') + teil(e.abgewaehlt, 'Früherer Preis nicht bestätigt, Haken entfernt: ') + teil(e.doppelt, 'Doppelte Zeile, die erste gilt: ') + teil(e.unbekannt, 'Nicht in dieser Anfrage: ') +
      '';
    this._sichern();
    return e.gelesen > 0;
  }
  _antwortDatei(inp) {
    const f = inp.files && inp.files[0], A = this._anfrage(); if (!f || !A) return;
    inp.value = '';
    if (/\.(xlsx?|ods|pdf)$/i.test(f.name)) { this.msg = 'Diese Datei kann hier nicht gelesen werden. Excel: Tabelle mit Kopfzeile markieren, kopieren und einfügen. PDF: Preise von Hand eintragen.'; this.render(); return; }
    const rd = new FileReader(), stand = this.stand, vorher = JSON.stringify(A.artikel);
    // Nur die zuletzt gewählte Datei zählt, egal welche zuerst fertig gelesen ist
    const nr = this._leseNr = (this._leseNr || 0) + 1;
    this._liest = this.inert = true; // solange gelesen wird, ist keine Eingabe möglich, die verloren gehen könnte
    rd.onerror = () => { if (nr !== this._leseNr) return; this._liest = this.inert = false; this.msg = 'Datei konnte nicht gelesen werden.'; this.render(); };
    rd.onload = () => {
      if (nr !== this._leseNr) return;
      this._liest = this.inert = false;
      if (stand !== this.stand || this._anfrage() !== A) return; // inzwischen anderes Projekt oder andere Anfrage offen
      if (vorher !== JSON.stringify(A.artikel)) { this.msg = 'Datei nicht eingelesen, weil die Anfrage inzwischen geändert wurde. Bitte die Datei noch einmal laden.'; this.render(); return; }
      // Excel speichert CSV je nach Auswahl als UTF-8 oder als Windows-1252
      let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(rd.result); } catch (e) { t = new TextDecoder('windows-1252').decode(rd.result); }
      this._antwort(A, t); this._calc(); this.render();
    };
    rd.readAsArrayBuffer(f);
  }
  _kopieren(t) {
    const fertig = ok => { this.msg = ok ? 'Anfragetext kopiert. Jetzt in die E-Mail einfügen.' : 'Kopieren nicht möglich. Bitte den Text unten unter "Anfragetext ansehen" markieren.'; this.render(); };
    if (!navigator.clipboard) { fertig(false); return; }
    navigator.clipboard.writeText(t).then(() => fertig(true), e => { console.error('Anfragetext nicht kopiert', e); fertig(false); });
  }
  _bedarfListe() { return bedarf(this.p, this.r).filter(b => !this.nurOffen || b.guete !== 'hoch' || this._alt(b.gueltigBis)); }
  _alt(d) { return !!d && d < heute(); }
  _gueltig(d) { return d ? ' · <span' + (this._alt(d) ? ' style="color:var(--warn)"' : '') + '>' + (this._alt(d) ? 'abgelaufen am ' : 'gültig bis ') + esc(datum(d)) + '</span>' : ''; }
  _eink() {
    const A = this._anfrage(); if (A) return this._anfBlatt(A);
    const l = this._bedarfListe(), gr = [], by = {};
    l.forEach(b => { if (!by[b.gruppe]) { by[b.gruppe] = []; gr.push(b.gruppe); } by[b.gruppe].push(b); });
    const an = anfragen(this.p);
    return (an.length ? '<div class="card"><h3>Anfragen</h3>' + an.map(a => {
      const c = a.artikel.filter(x => x.preis != null).length;
      return '<div class="thead" data-act="ekauf" data-v="' + esc(+a.id) + '"><span class="tn">' + esc(a.lieferant || 'Lieferant noch offen') + '<br><span class="psub">vom ' + esc(datum(a.datum)) + this._gueltig(a.gueltigBis) + '</span></span><span class="ts">' + c + ' von ' + a.artikel.length + ' Preisen</span></div>';
    }).join('') + '</div>' : '') +
      '<div class="card"><h3>Bedarf aus der Kalkulation</h3><div class="note" style="padding:0 0 6px">Artikel ankreuzen und eine Anfrage anlegen. Für einen Preisvergleich dieselben Artikel bei mehreren Lieferanten anfragen. Mengen mit Verschnitt, teuerste Gruppe zuerst.</div>' +
      '<label style="display:flex;gap:8px;align-items:center;text-transform:none;font-size:12px"><input type="checkbox" data-offen' + (this.nurOffen ? ' checked' : '') + '> nur Preise ohne gültiges Angebot</label>' +
      (gr.map(g => '<h4>' + esc(g) + '</h4><div class="btns" style="margin:0 0 4px"><button class="btn ghost" data-act="ekgruppe" data-v="' + esc(g) + '">Gruppe ankreuzen</button></div>' + by[g].map(b =>
        '<div class="row re"><input type="checkbox" data-wahl="' + esc(b.key) + '"' + (this.wahl[b.key] ? ' checked' : '') + '><div class="nm">' + esc(b.name) + '<small>' + (b.guete ? '<b style="color:' + (GUETE[b.guete] || 'inherit') + '">' + esc(b.guete) + '</b> · ' : '') + 'in ' + b.oz.length + ' Pos. · ' + n(b.preis) + ' €' + (b.einheit ? '/' + esc(b.einheit) : '') + this._gueltig(b.gueltigBis) + '</small></div>' +
        '<div class="v">' + (b.unklar ? 'Menge prüfen' : n(b.menge, Math.abs(b.menge) >= 100 ? 0 : 2) + ' ' + esc(b.einheit)) + '</div><div class="v"><b>' + (b.unklar ? '–' : eur0(b.kosten)) + '</b></div></div>').join('')).join('') || '<div class="note">Keine offenen Preise. Haken oben entfernen, um alle zu sehen.</div>') +
      '<div class="btns"><button class="btn" data-act="ekneu">Anfrage anlegen</button></div><div class="note" id="wahlzahl">' + this._wahlText() + '</div></div>';
  }
  _anfBlatt(A) {
    const i = this.p.anfragen.indexOf(A), P = 'anfragen.' + i + '.', B = this._bisher();
    const neu = A.artikel.some(x => x.wahl && x.preis != null) ? this._probe(A).schluss.summeGP : null, alt = this.r.schluss.summeGP;
    return '<div class="btns" style="margin:0 0 10px"><button class="btn ghost" data-act="ekzu">← Einkauf</button></div>' +
      '<div class="card"><h3>1. Anfrage verschicken</h3><div class="f2">' + this._f('Lieferant', P + 'lieferant', 'txt') + this._f('Lieferort (steht in der Anfrage)', P + 'ort', 'txt') + this._f('Angebot erbeten bis', P + 'frist', 'txt', 'type="date"') + '</div>' +
      '<div class="btns"><button class="btn" data-act="ektext">Text für E-Mail kopieren</button><button class="btn ghost" data-act="ekcsv">Datei für Excel</button></div>' +
      '<div class="note">Text und Datei enthalten keine eigenen Preise und nicht den Projektnamen. Die App verschickt nichts.</div>' +
      '<details style="margin-top:8px"><summary>Anfragetext ansehen</summary><div class="lang">' + esc(anfrageText(A)) + '</div></details></div>' +
      '<div class="card"><h3>2. Antwort eintragen</h3><div class="note" style="padding:0 0 6px">Preise unten eintippen, die ausgefüllte CSV-Datei laden oder die Tabelle mit der Kopfzeile aus Excel kopieren und hier einfügen.</div>' +
      '<textarea data-antwort placeholder="Ausgefüllte Anfragedatei mit Kopfzeile" style="min-height:70px">' + esc(this.antwort) + '</textarea>' +
      '<div class="btns"><button class="btn ghost" data-act="eklesen">Eingefügte Preise lesen</button><button class="btn ghost" data-act="ekdatei">CSV-Datei laden</button></div>' +
      '<div class="f2">' + this._f('Angebot gültig bis', P + 'gueltigBis', 'txt', 'type="date"') + '</div></div>' +
      '<div class="card"><h3>3. Prüfen und übernehmen</h3>' + A.artikel.map((x, j) => {
        const Q = P + 'artikel.' + j + '.', da = Object.prototype.hasOwnProperty.call(B, x.key), b = bestesAnderes(this.p, A, x.key, heute()), d = da && x.preis != null && B[x.key] ? x.preis / B[x.key] - 1 : 0;
        const info = ['ca. ' + n(x.menge, Math.abs(x.menge) >= 100 ? 0 : 2) + ' ' + esc(x.einheit)];
        if (b) info.push('<span' + (x.preis != null && b.preis < x.preis ? ' style="color:var(--warn)"' : '') + '>anderes Angebot ' + n(b.preis) + ' € (' + esc(b.lieferant) + ')</span>');
        if (x.bem) info.push(esc(x.bem));
        if (!da) info.push('<b style="color:var(--warn)">steht nicht mehr in der Preisliste</b>');
        if (x.pruef) info.push('<b style="color:var(--warn)">Bitte prüfen: ' + esc(x.pruef) + '</b>');
        else if (Math.abs(d) > 0.3) info.push('<b style="color:var(--warn)">weicht ' + (d > 0 ? '+' : '') + pct(d, 0) + ' ab, Einheit prüfen</b>');
        return '<div class="row ra">' + this._chk(Q + 'wahl', x.wahl) + '<div class="nm">' + esc(x.name) + '<small>' + info.join(' · ') + '</small></div><div class="v">' + (da ? n(B[x.key]) + ' €' : '–') + '<br><span class="psub">bisher' + (d ? ', ' + (d > 0 ? '+' : '') + pct(d) : '') + '</span></div>' + this._in(Q + 'preis', 'preis', 'placeholder="€/' + esc(x.einheit) + '" title="Angebotspreis netto"') + '</div>';
      }).join('') +
      (neu == null ? '' : '<div class="kv s" style="margin-top:8px"><span>Angebotssumme netto mit den angekreuzten Preisen<small>bisher ' + eur(alt) + '</small></span><b>' + eur(neu) + ' (' + (neu - alt >= 0 ? '+' : '') + eur0(neu - alt) + ')</b></div>') +
      '<div class="btns"><button class="btn ghost" data-act="ekalle">Alle Preise ohne Hinweis ankreuzen</button><button class="btn" data-act="ekueb">Angekreuzte Preise übernehmen</button><button class="btn warn" data-act="ekdel">Anfrage löschen</button></div></div>';
  }
  _datei(inp) {
    const f = inp.files && inp.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { try { const o = JSON.parse(rd.result); if (!o || !Array.isArray(o.positionen)) throw new Error('keine Projektdatei'); if (!confirm('Projektdatei "' + ((o.meta && o.meta.name) || f.name) + '" laden? Die geöffnete Kalkulation "' + this.p.meta.name + '" wird ersetzt - vorher in der App speichern oder als Datei sichern.')) return; this.msg = 'Projekt "' + ((o.meta && o.meta.name) || f.name) + '" geladen.'; this.setProjekt(o); } catch (err) { this.msg = 'Datei konnte nicht gelesen werden: ' + err.message; this.render(); } };
    rd.readAsText(f); inp.value = '';
  }
  _download(text, name, typ) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: typ + ';charset=utf-8' })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---- Eingabefelder
  _in(path, typ, extra) {
    let v = this._get(path);
    if (typ === 'pct') v = n((+v || 0) * 100, 2).replace(/,?0+$/, '');
    else if (typ === 'num') v = String(+v || 0).replace('.', ',');
    else if (typ === 'preis') v = v == null ? '' : String(v).replace('.', ',');
    else if (typ === 'expr') v = typeof v === 'number' ? String(v).replace('.', ',') : (v || '');
    return '<input ' + (typ === 'txt' || typ === 'expr' ? '' : 'class="r" inputmode="decimal" ') + 'data-path="' + path + '" data-typ="' + typ + '" value="' + esc(v == null ? '' : v) + '" ' + (extra || '') + '>';
  }
  _f(label, path, typ, extra) { return '<div><label>' + label + '</label>' + this._in(path, typ, extra) + '</div>'; }
  _sel(path, opts, cur) { return '<select data-path="' + path + '" data-typ="txt">' + opts.map(o => '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>'; }
  _chk(path, on) { return '<input type="checkbox" data-path="' + path + '" data-typ="chk"' + (on ? ' checked' : '') + '>'; }

  // ---- Rendern
  render() {
    clearTimeout(this._nz); this._nzOffen = false;
    const sr = this.shadowRoot, r = this.r, p = this.p, y = window.scrollY;
    sr.innerHTML = '<style>' + STYLE + '</style>' +
      '<div class="head"><div><div class="pname">' + esc(p.meta.name) + '</div><div class="psub">' + esc([p.meta.auftraggeber, p.meta.vergabeNr, p.meta.abgabe ? 'Abgabe ' + p.meta.abgabe.split('-').reverse().join('.') : ''].filter(Boolean).join(' · ')) + '</div></div>' +
      '<div class="sum"><div class="psub">Angebotssumme netto</div><b>' + eur(r.schluss.summeGP) + '</b></div></div>' +
      '<div class="tabs">' + TABS.map(t => '<button class="tab' + (this.tab === t[0] ? ' on' : '') + '" data-act="tab" data-v="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div id="speicher">' + this._warnHtml() + '</div>' +
      (this.msg ? '<div class="warnbox">' + esc(this.msg) + '</div>' : '') +
      (r.hinweise.length ? '<div class="warnbox">' + r.hinweise.map(esc).join('<br>') + '</div>' : '') +
      '<div id="body"></div><input type="file" accept=".json,application/json" data-datei hidden><input type="file" accept=".csv,.txt,text/csv,text/plain" data-antwortdatei hidden>';
    this.msg = '';
    this._body();
    window.scrollTo(0, y);
  }
  _body() {
    const b = this.shadowRoot.getElementById('body'); if (!b) return;
    const a = this.shadowRoot.activeElement, such = a && a.dataset && a.dataset.such != null, at = such ? a.selectionStart : 0;
    b.innerHTML = this.tab === 'pos' ? (this.sel ? this._blatt() : this._pos()) : this['_' + this.tab]();
    if (such) { const el = this.shadowRoot.querySelector('[data-such]'); if (el) { el.focus(); el.setSelectionRange(at, at); } }
  }
  _fn(id) { const f = this.r.firmen.find(x => x.id === id); return f ? f.name : id; }

  _ueb() {
    const r = this.r, S = r.schluss, p = this.p, top = r.positionen.filter(x => x.imAngebot).sort((a, b) => b.gpAngebot - a.gpAngebot).slice(0, 12);
    const max = Math.max(1, ...r.abschnitte.map(a => a.gp)), gl = p.gliederung || {};
    const delta = this.basis == null ? '' : '<div class="kv s"><span>Änderung seit gemerktem Stand</span><b>' + (S.summeGP - this.basis >= 0 ? '+' : '') + eur(S.summeGP - this.basis) + '</b></div>';
    return '<div class="card"><div class="grid">' +
      [['Angebotssumme brutto', eur0(S.brutto)], ['Einzelkosten (EKT)', eur0(S.ekt)], ['Baustellengemeinkosten', eur0(S.bgk) + ' · ' + pct(S.bgkPct)], ['Zuschlag auf Lohn', pct(S.zl)], ['Verrechnungslohn', eur(S.verrechnungslohn) + '/h'], ['Lohnstunden', n(S.stunden, 0) + ' h']]
        .map(k => '<div class="kpi"><span>' + k[0] + '</span><b>' + k[1] + '</b></div>').join('') + '</div>' + delta +
      '<div class="btns"><button class="btn ghost" data-act="merken">Stand merken (Vergleich)</button></div></div>' +
      (r.firmen.length > 1 ? '<div class="card"><h3>Aufteilung auf die Firmen</h3>' + r.firmen.map(f => '<div class="kv"><span>' + esc(f.name) + (f.rolle ? ' <span class="badge">' + esc(f.rolle) + '</span>' : '') + '<small>' + n(f.stunden, 0) + ' h · Verrechnungslohn ' + eur(f.verrechnungslohn) + '/h</small></span><b>' + eur0(f.gp) + ' · ' + pct(f.anteil) + '</b></div>').join('') + '</div>' : '') +
      '<div class="card"><h3>Abschnitte</h3>' + r.abschnitte.map(a => '<div class="kv"><span style="flex:1;min-width:0">' + esc(a.oz + ' ' + (gl[a.oz] || '')) + '<div class="bar"><i style="width:' + (a.gp / max * 100).toFixed(1) + '%"></i></div></span><b>' + eur0(a.gp) + '</b></div>').join('') + '</div>' +
      '<div class="card"><h3>Die größten Positionen</h3>' + top.map(x => this._prow(x)).join('') + '<div class="note">Diese Positionen entscheiden über die Angebotssumme - hier lohnen sich Lieferantenangebote und genaue Ansätze am meisten.</div></div>' +
      '<div class="card"><h3>Projekt</h3><div class="f2">' + this._f('Projektname', 'meta.name', 'txt') + this._f('Auftraggeber', 'meta.auftraggeber', 'txt') + this._f('Vergabe-Nr.', 'meta.vergabeNr', 'txt') + this._f('Abgabe', 'meta.abgabe', 'txt', 'type="date"') + '</div>' +
      (p.meta.hinweis ? '<div class="note">' + esc(p.meta.hinweis) + '</div>' : '') +
      '<div class="btns"><button class="btn" data-act="json">Projekt als Datei sichern</button><button class="btn ghost" data-act="laden">Projektdatei laden</button><button class="btn ghost" data-act="csv">Positionen als CSV</button><button class="btn ghost" data-act="demo">Beispielprojekt</button><button class="btn warn" data-act="neu">Leeres Projekt</button></div>' +
      '<div class="note">Eingaben werden laufend in diesem Browser gesichert und beim Abmelden vom Gerät gelöscht. Für ein anderes Gerät oder andere Personen: oben in der App speichern (nur Admin) oder als Datei sichern.</div>' +
      '<details style="margin-top:10px"' + (this.lvText ? ' open' : '') + '><summary>LV-Positionen einfügen (aus Excel kopiert oder CSV)</summary><textarea data-lvtext placeholder="1.1.10; Baustelle einrichten; 1; psch&#10;1.2.10; Pflaster 20/10/8 liefern und verlegen; 850; m2">' + esc(this.lvText) + '</textarea><div class="btns"><button class="btn ghost" data-act="lv">Positionen übernehmen</button></div><div class="note">Je Zeile: OZ; Kurztext; Menge; Einheit - getrennt durch Semikolon oder Tabulator.</div></details></div>';
  }
  _prow(x) {
    return '<div class="prow' + (x.imAngebot ? '' : ' off') + (x.imAngebot && x.ekt === 0 ? ' leer' : '') + '" data-act="pos" data-v="' + esc(x.oz) + '"><div class="oz">' + esc(x.oz) + '</div><div class="kt">' + esc(x.kurz) + (x.fehler ? ' <span class="badge" style="color:var(--warn)">Fehler</span>' : '') + '</div><div class="m">' + n(x.menge, x.menge % 1 ? 2 : 0) + ' ' + esc(x.einheit) + '</div><div class="ep">' + (x.imAngebot && x.ekt === 0 ? 'offen' : n(x.ep)) + '</div><div class="gp">' + n(x.gp) + '</div></div>';
  }
  _pos() {
    const r = this.r, q = this.q.trim().toLowerCase();
    const passt = x => (!this.ff || x.firma === this.ff) && (!this.nurLeer || (x.imAngebot && (x.ekt === 0 || x.fehler))) && (!q || x.oz.toLowerCase().indexOf(q) === 0 || x.kurz.toLowerCase().indexOf(q) >= 0);
    const filter = '<div class="card"><div class="f2"><div><label>Suche (OZ oder Text)</label><input data-such value="' + esc(this.q) + '" placeholder="z. B. Pflaster oder 5.1"></div>' +
      (r.firmen.length > 1 ? '<div><label>Firma</label><select data-ff><option value="">alle</option>' + r.firmen.map(f => '<option value="' + esc(f.id) + '"' + (this.ff === f.id ? ' selected' : '') + '>' + esc(f.name) + '</option>').join('') + '</select></div>' : '') + '</div>' +
      '<label style="display:flex;gap:8px;align-items:center;text-transform:none;font-size:12px"><input type="checkbox" data-leer' + (this.nurLeer ? ' checked' : '') + '> nur Positionen ohne Ansatz oder mit Fehler</label></div>';
    const flach = q || this.nurLeer;
    const by = {}; r.positionen.forEach(x => { if (passt(x)) (by[x.titel] = by[x.titel] || []).push(x); });
    let html = '', cnt = 0, rest = 0;
    for (const t of r.titel) {
      const list = by[t.oz]; if (!list) continue;
      const auf = flach || this.offen[t.oz];
      html += '<div class="thead' + (t.an ? '' : ' off') + '" data-act="titel" data-v="' + esc(t.oz) + '"><span class="tn">' + (auf ? '▾ ' : '▸ ') + esc(t.oz + ' ' + t.name) + (r.firmen.length > 1 ? ' <span class="badge">' + esc(this._fn(t.firma)) + '</span>' : '') + '</span><span class="ts">' + eur0(t.gp) + '</span></div>';
      if (auf) {
        const zeigen = list.slice(0, Math.max(0, this.max - cnt)), fehlt = list.length - zeigen.length;
        html += zeigen.map(x => this._prow(x)).join(''); cnt += zeigen.length; rest += fehlt;
        if (fehlt) html += '<div class="note">' + fehlt + ' Position(en) dieses Titels noch nicht angezeigt</div>';
      }
    }
    return filter + '<div class="card">' + (html || '<div class="note">Keine Positionen gefunden.</div>') +
      (rest ? '<div class="warnbox" style="margin-top:10px">' + rest + ' weitere Position(en) sind noch nicht angezeigt.<div class="btns"><button class="btn" data-act="mehr">Weitere anzeigen</button></div></div>' : '') + '</div>';
  }
  _blatt() {
    const r = this.r, i = this.idx[this.sel], q = this.p.positionen[i], x = r.positionen[i];
    if (!q) { this.sel = null; return this._pos(); }
    const P = 'positionen.' + i + '.', steps = erklaerePosition(r, x.oz);
    const names = [...new Set(['tl', 'haupt', 'bet', 'sonst', 'nu'].flatMap(k => exprNames(q[k])))].filter(k => k in r.vars);
    const pm = {}; this.p.preise.forEach(pp => { pm[pp.key] = pp; });
    return '<div class="btns" style="margin:0 0 10px"><button class="btn ghost" data-act="zurueck">← Liste</button><button class="btn ghost" data-act="nav" data-v="-1">‹ vorige</button><button class="btn ghost" data-act="nav" data-v="1">nächste ›</button></div>' +
      '<div class="card"><h3>' + esc(x.oz + ' ' + x.kurz) + '</h3><div class="kv"><span>Menge</span><b>' + n(x.menge, 3) + ' ' + esc(x.einheit) + '</b></div><div class="kv"><span>Ausführende Firma (über den Titel ' + esc(x.titel) + ')</span><b>' + esc(this._fn(x.firma)) + '</b></div>' +
      (x.fehler ? '<div class="warnbox" style="margin-top:8px">' + esc(x.fehler) + '</div>' : '') +
      (q.lang ? '<details><summary>Langtext des LV</summary><div class="lang">' + esc(q.lang) + '</div></details>' : '') + '</div>' +
      '<div class="card"><h3>Ansatz</h3><label style="display:flex;gap:8px;align-items:center;text-transform:none;font-size:12.5px">' + this._chk(P + 'aktiv', q.aktiv !== 0) + ' Position wird angeboten</label>' +
      '<div class="f2"><div><label>Kolonne</label>' + this._sel(P + 'kol', this.p.kolonnen.map(k => [k.id, k.id + ' · ' + k.name + ' (' + k.ak + ' AK)']), q.kol) + '</div>' +
      this._f('Tagesleistung (' + esc(x.einheit) + ' je Tag)', P + 'tl', 'expr') + this._f('Hauptstoff (€ je ' + esc(x.einheit) + ')', P + 'haupt', 'expr') + this._f('Verlust / Verschnitt (%)', P + 'verl', 'pct') +
      this._f('Beton (m³ je ' + esc(x.einheit) + ')', P + 'bet', 'expr') + this._f('Sonstige Stoffe (€)', P + 'sonst', 'expr') + this._f('Fremdleistung / NU (€)', P + 'nu', 'expr') + '</div>' +
      this._f('Bemerkung / Preisbasis', P + 'bem', 'txt') +
      (names.length ? '<div class="note">Verwendet: ' + names.map(k => '<code>' + esc(k) + '</code> = ' + n(r.vars[k]) + (pm[k] ? ' (' + esc(pm[k].name) + ')' : k === 'H' ? ' (Stunden je Tag x Erschwernis)' : '')).join(' · ') + '</div>' : '') +
      '<div class="note">Zahl oder Formel mit Preis-Kürzeln, z. B. <code>2,3*(schotter+fracht)</code>. Kürzel stehen im Reiter Preise.</div></div>' +
      '<div class="card"><h3>So entsteht der Einheitspreis</h3>' + steps.map(s => '<div class="kv' + (s.s ? ' s' : '') + '"><span>' + esc(s.t) + '<small>' + esc(s.f) + '</small></span><b>' + esc(s.w) + '</b></div>').join('') +
      '<div class="kv"><span>Lohnstunden dieser Position</span><b>' + n(x.aw * x.menge, 1) + ' h</b></div><div class="kv"><span>Kolonnentage</span><b>' + n(x.tl > 0 ? x.menge / x.tl * (1 + r.annahmen.erschwernis) : 0, 1) + '</b></div></div>' +
      '<div class="btns" style="margin:0 0 12px"><button class="btn warn" data-act="posdel">Position löschen</button></div><div class="note" style="padding:0 0 12px">Nur nicht anbieten? Dann oben den Haken "Position wird angeboten" entfernen, der Ansatz bleibt erhalten.</div>';
  }
  _preise() {
    const p = this.p, use = {};
    p.positionen.forEach(q => { const s = new Set(['tl', 'haupt', 'bet', 'sonst', 'nu'].flatMap(k => exprNames(q[k]))); s.forEach(k => { use[k] = (use[k] || 0) + 1; }); });
    let html = '', g = null;
    p.preise.forEach((x, i) => {
      if (x.gruppe !== g) { g = x.gruppe; html += '<h4>' + esc(g || 'Preise') + '</h4>'; }
      html += '<div class="row rp"><div class="nm"><code>' + esc(x.key) + '</code> ' + esc(x.name) + '<small>' + (x.guete ? '<b style="color:' + (GUETE[x.guete] || 'inherit') + '">' + esc(x.guete) + '</b> · ' : '') + esc([x.stand, x.quelle].filter(Boolean).join(' · ')) + this._gueltig(x.gueltigBis) + (use[x.key] ? ' · in ' + use[x.key] + ' Pos.' : ' · nicht verwendet') + '</small></div>' + this._in('preise.' + i + '.preis', 'num') + '<div class="v">' + esc(x.einheit) + '</div></div>';
    });
    return '<div class="card"><h3>Preisbasis</h3><div class="note" style="padding:0 0 6px">Ein Preis wirkt auf alle Positionen, in deren Formel sein Kürzel steht. Nach Eingang eines Lieferantenangebots hier überschreiben - die Einheitspreise rechnen sofort neu.</div>' + (html || '<div class="note">Noch keine Preise angelegt.</div>') + '<div class="btns"><button class="btn ghost" data-act="add" data-v="preis">+ Preis</button></div></div>';
  }
  _ann() {
    const p = this.p, r = this.r;
    const firmen = p.firmen.map((f, i) => {
      const F = 'firmen.' + i + '.', R = r.firmen[i];
      return '<div class="card"><h3>Mittellohn ' + esc(f.name) + '</h3><div class="f2">' + this._f('Name', F + 'name', 'txt') + this._f('Rolle', F + 'rolle', 'txt') + '</div>' +
        f.lohn.gruppen.map((g, j) => '<div class="row rg"><div>' + this._in(F + 'lohn.gruppen.' + j + '.name', 'txt') + '</div>' + this._in(F + 'lohn.gruppen.' + j + '.anteil', 'pct', 'title="Anteil in %"') + this._in(F + 'lohn.gruppen.' + j + '.lohn', 'num', 'title="Stundenlohn"') + '</div>').join('') +
        '<div class="note">Je Zeile: Lohngruppe, Anteil in %, Stundenlohn in €.</div><div class="btns"><button class="btn ghost" data-act="add" data-v="gruppe" data-i="' + i + '">+ Lohngruppe</button></div>' +
        '<div class="f2">' + this._f('Erwartete Tariferhöhung (%)', F + 'lohn.steigerung', 'pct') + this._f('Anteil Überstunden (%)', F + 'lohn.ueAnteil', 'pct') + this._f('Überstundenzuschlag (%)', F + 'lohn.ueZuschlag', 'pct') + this._f('Zulagen (€/h)', F + 'lohn.zulage', 'num') + this._f('Lohnzusatzkosten (%)', F + 'lohn.lzk', 'pct') + this._f('Lohnnebenkosten (€/h)', F + 'lohn.lnk', 'num') + (i > 0 ? this._f('Aufschlag Hauptunternehmer (%)', F + 'aufschlagHU', 'pct') : '') + '</div>' +
        '<div class="kv"><span>Gewichteter Stundenlohn</span><b>' + eur(R.ml.tarif) + '</b></div><div class="kv"><span>Mittellohn A (mit Zuschlägen)</span><b>' + eur(R.ml.a) + '</b></div><div class="kv s"><span>Mittellohn ASL (Kalkulationslohn)</span><b>' + eur(R.ml.asl) + '</b></div><div class="kv"><span>Verrechnungslohn inkl. Umlage</span><b>' + eur(R.verrechnungslohn) + '</b></div></div>';
    }).join('');
    const fo = p.firmen.map(f => [f.id, f.name]);
    return '<div class="card"><h3>Leistung und Stoffe</h3><div class="f2">' + this._f('Arbeitszeit je Tag (h)', 'annahmen.htag', 'num') + this._f('Erschwernis Bauablauf (%)', 'annahmen.erschwernis', 'pct') + this._f('Beton frei Bau (€/m³)', 'annahmen.beton', 'num') + this._f('Preisreserve Stoffe (%)', 'annahmen.stoffreserve', 'pct') + '</div>' +
      (p.annahmen.variablen || []).map((v, i) => '<div class="row rp"><div class="nm"><code>' + esc(v.key) + '</code> ' + esc(v.name) + '</div>' + this._in('annahmen.variablen.' + i + '.wert', 'num') + '<div></div></div>').join('') + '</div>' +
      '<div class="card"><h3>Umlage</h3><div class="f2">' + this._f('Allgemeine Geschäftskosten (%)', 'annahmen.agk', 'pct') + this._f('Wagnis und Gewinn (%)', 'annahmen.wug', 'pct') + '<div><label>Verteilung der Umlage</label>' + this._sel('annahmen.umlageModus', [['lohn', 'feste Zuschläge, Rest auf Lohn'], ['gleich', 'gleichmäßig auf alle Kosten']], p.annahmen.umlageModus) + '</div>' +
      (p.annahmen.umlageModus === 'gleich' ? '' : this._f('Zuschlag Stoffe (%)', 'annahmen.zStoffe', 'pct') + this._f('Zuschlag Gerät (%)', 'annahmen.zGeraet', 'pct') + this._f('Zuschlag NU (%)', 'annahmen.zNu', 'pct')) + this._f('Umsatzsteuer (%)', 'annahmen.mwst', 'pct') + '</div>' +
      '<div class="note">AGK und Wagnis/Gewinn beziehen sich auf die Angebotssumme. Bei "Rest auf Lohn" ergibt sich der Zuschlag auf Lohn aus dem Schlussblatt (aktuell ' + pct(r.schluss.zl) + ').</div></div>' +
      firmen + '<div class="btns" style="margin:-4px 0 12px"><button class="btn ghost" data-act="add" data-v="firma">+ Firma (Bietergemeinschaft / Partner)</button></div>' +
      '<div class="card"><h3>LV-Titel: Umfang und Firma</h3>' + p.titel.map((t, i) => { const R = r.titel.find(x => x.oz === t.oz) || { gp: 0 }; return '<div class="row rt">' + this._chk('titel.' + i + '.an', t.an !== 0) + '<div class="nm">' + esc(t.oz + ' ' + (t.name || '')) + (t.bem ? '<small>' + esc(t.bem) + '</small>' : '') + '</div>' + (fo.length > 1 ? this._sel('titel.' + i + '.firma', fo, t.firma) : '<div></div>') + '<div class="v">' + eur0(R.gp) + '</div></div>'; }).join('') + '<div class="note">Haken = Titel wird angeboten. Die Firma bestimmt, mit welchem Mittellohn die Positionen des Titels gerechnet werden.</div></div>';
  }
  _kol() {
    const p = this.p, r = this.r;
    return p.kolonnen.map((k, i) => {
      const R = r.kolonnen.find(x => x.id === k.id) || { tage: {}, noetig: {}, geraetTag: 0, stunden: 0, tageGesamt: 0 }, K = 'kolonnen.' + i + '.';
      return '<div class="card"><h3><code>' + esc(k.id) + '</code> ' + esc(k.name) + '</h3><div class="f2">' + this._f('Bezeichnung', K + 'name', 'txt') + this._f('Arbeitskräfte (AK)', K + 'ak', 'num') + this._f('Einsatzfenster (Arbeitstage)', K + 'fenster', 'num') + '</div>' +
        (k.geraete || []).map((g, j) => '<div class="row rp">' + this._in(K + 'geraete.' + j + '.name', 'txt') + this._in(K + 'geraete.' + j + '.tag', 'num') + '<div class="v">€/Tag <button class="x" data-act="del" data-v="' + K + 'geraete" data-i="' + j + '" title="löschen">×</button></div></div>').join('') +
        '<div class="btns"><button class="btn ghost" data-act="add" data-v="geraet" data-i="' + i + '">+ Gerät</button></div>' +
        '<div class="kv s"><span>Gerätekosten je Kolonnentag</span><b>' + eur0(R.geraetTag) + '</b></div><div class="kv"><span>Benötigte Kolonnentage</span><b>' + n(R.tageGesamt, 1) + '</b></div><div class="kv"><span>Lohnstunden</span><b>' + n(R.stunden, 0) + ' h</b></div>' +
        (k.fenster ? Object.keys(R.noetig).map(f => '<div class="kv"><span>Kolonnen nötig · ' + esc(this._fn(f)) + '</span><b>' + R.noetig[f] + '</b></div>').join('') : '') + '</div>';
    }).join('') + '<div class="btns"><button class="btn ghost" data-act="add" data-v="kol">+ Kolonne</button></div><div class="note">Gerätesätze = Vorhaltung und Betriebsstoffe ohne Bediener. Sie werden über die Tagesleistung auf die Einheit umgelegt.</div>';
  }
  _bgk() {
    const p = this.p, r = this.r, S = r.schluss;
    return '<div class="card"><h3>Baustellengemeinkosten</h3>' + p.bgk.map((b, i) => { const R = r.bgk[i], B = 'bgk.' + i + '.'; return '<div class="row rb">' + this._in(B + 'name', 'txt') + this._sel(B + 'basis', Object.keys(BASIS).map(k => [k, BASIS[k]]), b.basis) + this._in(B + 'faktor', 'num', 'title="Menge bzw. Faktor auf die Bezugsgröße"') + (b.satz === 'ml' ? '<div class="v">Mittellohn</div>' : this._in(B + 'satz', 'num', 'title="€ je Einheit"')) + '<div class="v"><b>' + eur0(R.betrag) + '</b></div><button class="x" data-act="del" data-v="bgk" data-i="' + i + '" title="löschen">×</button></div>'; }).join('') +
      '<div class="note">Je Zeile: Kostenart, Bezugsgröße, Menge/Faktor, Satz in €. Betrag = Bezugsgröße x Faktor x Satz.</div><div class="btns"><button class="btn ghost" data-act="add" data-v="bgk">+ Kostenart</button></div>' +
      '<div class="kv s" style="margin-top:8px"><span>Summe Baustellengemeinkosten</span><b>' + eur0(S.bgk) + '</b></div><div class="kv"><span>in % der Einzelkosten</span><b>' + pct(S.bgkPct) + '</b></div><div class="kv"><span>Bauzeit</span><b>' + n(r.zeit.monate, 1) + ' Monate</b></div></div>' +
      '<div class="card"><h3>Schlussblatt</h3>' + [['Einzelkosten Lohn', S.ekl], ['Einzelkosten Stoffe', S.eks], ['Einzelkosten Gerät', S.ekg], ['Einzelkosten Fremdleistungen', S.ekn], ['Einzelkosten der Teilleistungen', S.ekt, 1], ['Baustellengemeinkosten', S.bgk], ['Herstellkosten', S.hk, 1], ['Allgemeine Geschäftskosten', S.agk], ['Wagnis und Gewinn', S.wug], ['Angebotssumme netto (Soll)', S.soll, 1], ['Umlage gesamt', S.umlage], ['davon auf Stoffe (' + pct(S.zs) + ')', S.umlStoffe], ['davon auf Gerät (' + pct(S.zg) + ')', S.umlGeraet], ['davon auf Fremdleistungen (' + pct(S.zn) + ')', S.umlNu], ['davon auf Lohn (' + pct(S.zl) + ')', S.umlLohn], ['Summe der Gesamtpreise', S.summeGP, 1], ['Rundungsdifferenz', S.abweichung]]
        .map(k => '<div class="kv' + (k[2] ? ' s' : '') + '"><span>' + k[0] + '</span><b>' + eur(k[1]) + '</b></div>').join('') + '</div>';
  }
  _kap() {
    const p = this.p, r = this.r, z = r.zeit;
    return '<div class="card"><h3>Termine und Arbeitstage</h3><div class="f2">' + this._f('Ausführungsbeginn', 'termine.beginn', 'txt', 'type="date"') + this._f('Fertigstellung', 'termine.ende', 'txt', 'type="date"') + this._f('Feiertage', 'termine.feiertage', 'num') + this._f('Schlechtwettertage', 'termine.schlechtwetter', 'num') + this._f('Sperrtage', 'termine.sperrtage', 'num') + '</div>' +
      '<div class="kv"><span>Bauzeit</span><b>' + n(z.monate, 1) + ' Monate</b></div><div class="kv s"><span>Verfügbare Arbeitstage (Montag bis Samstag)</span><b>' + n(z.verfuegbar, 0) + '</b></div></div>' +
      p.firmen.map((f, i) => { const R = r.firmen[i], k = R.kap, B = 'firmen.' + i + '.betrieb.'; if (!f.betrieb) f.betrieb = {};
        return '<div class="card"><h3>' + esc(f.name) + '</h3>' + (k.platzhalter ? '<div class="warnbox">Betriebsdaten sind Platzhalter - bitte mit den echten Zahlen überschreiben.</div>' : '') +
          '<div class="f2">' + this._f('Gewerbliche Mitarbeiter', B + 'mitarbeiter', 'num') + this._f('Produktive Stunden je MA und Jahr', B + 'stundenJahr', 'num') + this._f('Für das Projekt einsetzbare AK', B + 'einsetzbareAK', 'num') + this._f('Jahresumsatz netto (€)', B + 'umsatz', 'num') + this._f('AGK des Betriebs pro Jahr (€)', B + 'agkJahr', 'num') + '</div>' +
          [['Lohnstunden im Angebot', n(R.stunden, 0) + ' h'], ['Im Mittel gebundene AK', n(k.gebundeneAK, 1)], ['Auslastung der einsetzbaren AK', pct(k.auslastung, 0), k.auslastung > 1], ['Anteil an der Jahreskapazität', pct(k.anteilJahr, 0)], ['Leistungsanteil zum Jahresumsatz', pct(k.umsatzAnteil, 0), k.umsatzAnteil > 0.3], ['AGK-Bedarf nach Stundenanteil', eur0(k.agkBedarf)], ['AGK-Deckung im Angebot', eur0(R.agk)], ['Über-/Unterdeckung AGK', eur0(k.agkDelta), k.agkDelta < 0]]
            .map(x => '<div class="kv"><span>' + x[0] + '</span><b' + (x[2] ? ' style="color:var(--warn)"' : '') + '>' + x[1] + '</b></div>').join('') + '</div>'; }).join('') +
      '<div class="card"><h3>Kolonnenbedarf</h3>' + r.kolonnen.filter(k => k.tageGesamt > 0).map(k => '<div class="kv"><span>' + esc(k.id + ' · ' + k.name) + '<small>' + n(k.tageGesamt, 1) + ' Kolonnentage · ' + n(k.stunden, 0) + ' h' + (k.fenster ? ' · Fenster ' + k.fenster + ' Tage' : '') + '</small></span><b class="w">' + (k.fenster ? Object.keys(k.noetig).map(f => esc(this._fn(f)) + ': ' + k.noetig[f]).join(' · ') : '–') + '</b></div>').join('') + '<div class="note">Kolonnen nötig = Kolonnentage / Einsatzfenster, aufgerundet. Das Einsatzfenster je Kolonne steht im Reiter Kolonnen.</div></div>';
  }
  _hilfe() {
    const r = this.r, S = r.schluss, x = r.positionen.filter(q => q.imAngebot && q.tl > 0).sort((a, b) => b.gpAngebot - a.gpAngebot)[0];
    return '<div class="card"><h3>So wird gerechnet</h3><p>Das Modul rechnet eine <b>Kalkulation über die Angebotssumme</b>: Erst werden für jede LV-Position die reinen Kosten ermittelt, dann werden alle Kosten, die keiner Position gehören, über Zuschläge auf die Positionen verteilt.</p><ol class="steps">' +
      '<li><b>Leistung.</b> Jede Position bekommt eine Kolonne und eine Tagesleistung. Daraus folgt der Aufwandswert: AK x Stunden je Tag / Tagesleistung, erhöht um den Erschwerniszuschlag.</li>' +
      '<li><b>Lohn.</b> Aufwandswert x Mittellohn der Firma, die den LV-Titel ausführt. Der Mittellohn entsteht aus den Lohngruppen, Überstunden, Zulagen, Lohnzusatz- und Lohnnebenkosten.</li>' +
      '<li><b>Stoffe.</b> Hauptstoff mit Verlust, Beton und sonstige Stoffe, erhöht um die Preisreserve. Preise kommen aus dem Reiter Preise und können in Formeln stehen.</li>' +
      '<li><b>Gerät.</b> Gerätekosten der Kolonne je Tag, geteilt durch die Tagesleistung.</li>' +
      '<li><b>Fremdleistung.</b> Nachunternehmer, Entsorgung, Lieferung mit Einbau - als Preis je Einheit.</li>' +
      '<li><b>Schlussblatt.</b> Einzelkosten ' + eur0(S.ekt) + ' + Baustellengemeinkosten ' + eur0(S.bgk) + ' = Herstellkosten. Geteilt durch (1 − AGK − Wagnis/Gewinn) ergibt sich die Angebotssumme ' + eur0(S.soll) + '.</li>' +
      '<li><b>Umlage.</b> Die Differenz von ' + eur0(S.umlage) + ' wird verteilt: ' + pct(S.zs) + ' auf Stoffe, ' + pct(S.zg) + ' auf Gerät, ' + pct(S.zn) + ' auf Fremdleistungen, der Rest auf den Lohn (' + pct(S.zl) + '). So entsteht der Verrechnungslohn von ' + eur(S.verrechnungslohn) + ' je Stunde.</li>' +
      '<li><b>Einheitspreis.</b> Lohn, Stoffe, Gerät und Fremdleistung jeweils mit ihrem Zuschlag, auf Cent gerundet. EP x Menge = Gesamtpreis.</li></ol></div>' +
      (x ? '<div class="card"><h3>Beispiel: ' + esc(x.oz + ' ' + x.kurz) + '</h3>' + erklaerePosition(r, x.oz).map(s => '<div class="kv' + (s.s ? ' s' : '') + '"><span>' + esc(s.t) + '<small>' + esc(s.f) + '</small></span><b>' + esc(s.w) + '</b></div>').join('') + '<div class="btns"><button class="btn ghost" data-act="pos" data-v="' + esc(x.oz) + '">Position öffnen</button></div></div>' : '') +
      '<div class="card"><h3>Was die Zahlen wert sind</h3><p>Das Ergebnis ist so gut wie die Ansätze: Tagesleistungen aus der eigenen Nachkalkulation, Löhne aus der Lohnbuchhaltung und Preise aus Lieferantenangeboten machen aus der Schätzung ein Angebot. Preise mit der Einstufung <b style="color:' + GUETE.niedrig + '">niedrig</b> sind Schätzwerte ohne belastbare Quelle.</p><p class="note">Kapazität: Die Lohnstunden und Kolonnentage aus den Positionen werden den verfügbaren Arbeitstagen und den einsetzbaren Arbeitskräften gegenübergestellt (Reiter Kapazität).</p></div>';
  }
}

if (!customElements.get('klei-app-lv-kalkulation')) customElements.define('klei-app-lv-kalkulation', KleiAppLvKalkulation);
