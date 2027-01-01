// ══════ ANGEBOTSKALKULATION (LV) IN DER KLEI-APP ══════
// Bindet das Modul klei-app-lv-kalkulation.js in den Reiter Kalkulation ein (Controlling,
// Bauleiter, Baurechner) und verbindet es mit den Daten der App:
//   - Kalkulationen in der App speichern/oeffnen: Tabelle br_kalkulationen, kategorie 'angebot_lv',
//     das ganze Projekt liegt in der Spalte parameter. Lesen und Schreiben darf nur die Rolle admin (SQL v22).
//   - LV eines App-Projekts laden bzw. das LV der Kalkulation an ein Projekt uebergeben: Tabelle
//     lv_positionen. Die lesen ALLE angemeldeten Mitarbeiter, deshalb gehen dorthin nie Preise.
//   - Kalkulierte Stunden als Plan-Stunden des Projekts setzen (Soll/Ist im Cockpit).
//   - Mengen aus der Kalkulation Sportplatzbau uebernehmen.
//   - Angebot als PDF, ohne interne Ansaetze.
// Normales Skript (kein ES-Modul): nutzt sb, toast, tsAttr, _dfEsc, projektOpts usw. aus der index.html.
var LVK_KATEGORIE='angebot_lv';
var _lvkGeladen=false,_lvkFehler=false,_lvkCallbacks=[];
var _lvkListe=[];        // gespeicherte Kalkulationen (id, name, updated_at)
var _lvkBeschaeftigt=false;

function lvkIstAdmin(){return !!istAdminEcht;}
function lvkNutzer(){return idSicher(currentUser&&currentUser.id);}
function lvkEl(panelId){return document.querySelector('#'+panelId+'-lvkalk klei-app-lv-kalkulation');}
function lvkFehlerText(e){return e&&e.message?e.message:String(e);}
function lvkLadeModul(cb){
  if(_lvkGeladen){cb();return;}
  _lvkCallbacks.push(cb);
  if(_lvkCallbacks.length>1)return; // laedt bereits
  _lvkFehler=false;
  var fertig=function(ok){
    _lvkGeladen=ok;_lvkFehler=!ok;
    var cbs=_lvkCallbacks;_lvkCallbacks=[];
    cbs.forEach(function(f){f();});
  };
  var s=document.createElement('script');
  s.type='module';
  s.src='./klei-app-lv-kalkulation.js';
  s.onload=function(){fertig(true);};
  s.onerror=function(){s.remove();fertig(false);};
  document.head.appendChild(s);
}

// ---------- Aufbau ----------
function lvkRender(panelId){
  var panel=document.getElementById(panelId);if(!panel)return;
  var sec=document.getElementById(panelId+'-lvkalk');
  // Anderer Nutzer an demselben Geraet: nichts vom Vorgaenger stehen lassen
  if(sec&&sec.getAttribute('data-nutzer')!==lvkNutzer()){sec.remove();sec=null;}
  if(sec)return;
  sec=document.createElement('div');
  sec.className='a-sec';sec.id=panelId+'-lvkalk';
  sec.setAttribute('data-nutzer',lvkNutzer());
  sec.innerHTML='<div class="a-sec-title">Angebotskalkulation (LV)</div>'+
    '<div style="font-size:11px;color:var(--m);line-height:1.5;margin-bottom:10px">Kalkulation ueber die Angebotssumme fuer ein Leistungsverzeichnis: je Position Kolonne und Tagesleistung, Stoffe, Geraet und Fremdleistung. Daraus entstehen Einheitspreise, Schlussblatt, Aufteilung auf Partnerfirmen und Kapazitaetsabgleich.</div>'+
    '<div class="lvk-slot"></div>';
  (document.getElementById(panelId+'-kv-lv')||panel).appendChild(sec);
  lvkZu(panelId);
}
function lvkSlot(panelId){return document.querySelector('#'+panelId+'-lvkalk .lvk-slot');}
function lvkZu(panelId){
  var slot=lvkSlot(panelId);if(!slot)return;
  slot.innerHTML='<button class="btn btn-p" type="button" '+tsAttr('lvkOeffnen(\''+panelId+'\')')+'>Oeffnen</button>';
}
function lvkOeffnen(panelId){
  var slot=lvkSlot(panelId);
  if(!slot||lvkEl(panelId))return;
  slot.innerHTML='<div style="color:var(--m);font-size:11px;padding:8px">Modul wird geladen...</div>';
  var nutzer=lvkNutzer();
  lvkLadeModul(function(){
    if(!slot.isConnected||nutzer!==lvkNutzer())return;
    if(_lvkFehler){
      lvkZu(panelId);
      toast('Angebotskalkulation konnte nicht geladen werden. Bitte Verbindung pruefen.','err');
      return;
    }
    // Nur eine offene Kalkulation gleichzeitig, sonst ueberschreiben sich zwei Reiter gegenseitig
    var andere=['apanel-kalk','appanel-kalk','brpanel-kalk'].filter(function(id){return id!==panelId&&lvkEl(id);});
    // Liegt dort ein Stand, der im Browser nicht gesichert werden konnte, ginge er beim Schliessen verloren
    if(andere.some(function(id){var e=lvkEl(id);e.sichernJetzt();return e.ungesichert();})){
      lvkZu(panelId);
      toast('Nicht geoeffnet: Im anderen Bereich der App ist eine Kalkulation mit ungesicherten Aenderungen offen. Bitte dort zuerst sichern.','err');
      return;
    }
    ['apanel-kalk','appanel-kalk','brpanel-kalk'].forEach(function(id){if(id!==panelId&&lvkEl(id)){lvkEl(id).remove();lvkZu(id);}});
    slot.innerHTML='<div class="lvk-leiste" style="margin-bottom:10px"></div>';
    var el=document.createElement('klei-app-lv-kalkulation');
    el.setAttribute('data-nutzer',nutzer);
    el.style.padding='10px';el.style.borderRadius='10px';
    slot.appendChild(el);
    el.addEventListener('lv-kalkulation-change',function(){lvkStatus(panelId);});
    lvkLeiste(panelId);
    if(lvkIstAdmin())lvkListeLaden(panelId);
  });
}
function lvkLeiste(panelId){
  var l=document.querySelector('#'+panelId+'-lvkalk .lvk-leiste');if(!l)return;
  var P='\''+panelId+'\'';
  var knopf=function(text,fn,stark){return '<button class="btn'+(stark?' btn-p':'')+'" type="button" style="font-size:11px" '+tsAttr(fn+'('+P+')')+'>'+text+'</button>';};
  var reihe='<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">';
  var html='';
  if(lvkIstAdmin()){
    html+='<div class="fg"><label>Gespeicherte Kalkulationen (nur Admin)</label><select class="lvk-liste"><option value="">- wird geladen -</option></select></div>'+
      reihe+knopf('Oeffnen','lvkLaden')+knopf('In der App speichern','lvkSpeichern',true)+knopf('Als neue Kalkulation speichern','lvkSpeichernNeu')+'</div>'+
      '<div class="lvk-status" style="font-size:11px;color:var(--m);margin:6px 0 10px"></div>';
  }
  html+='<div class="fg"><label>Projekt der App</label><select class="lvk-projekt">'+projektOpts('')+'</select></div>'+
    reihe+knopf('LV aus Projekt laden','lvkAusProjekt')+
    (lvkIstAdmin()?knopf('LV ohne Preise an Projekt uebergeben','lvkAnProjekt')+knopf('Stunden als Plan-Stunden setzen','lvkPlanStunden'):'')+
    knopf('Mengen aus Sportplatzbau laden','lvkAusSportplatz')+knopf('Angebot als PDF','lvkPdf')+'</div>';
  l.innerHTML=html;
  lvkStatus(panelId);
}
function lvkProjektWahl(panelId){
  var s=document.querySelector('#'+panelId+'-lvkalk .lvk-projekt');
  var p=s&&s.value?projektFind(function(x){return String(x.id)===s.value;}):null;
  if(!p)toast('Bitte zuerst ein Projekt der App waehlen','err');
  return p;
}
function lvkProjName(p){return (p.nr?p.nr+' ':'')+p.name;}
// Jede Aktion laeuft nur einmal gleichzeitig; Fehler werden immer angezeigt.
async function lvkAktion(was,fn){
  if(_lvkBeschaeftigt){toast('Bitte warten, die letzte Aktion laeuft noch','err');return;}
  _lvkBeschaeftigt=true;
  try{
    // tsTap unterdrueckt den Fokuswechsel: die letzte Eingabe zuerst uebernehmen, sonst rechnet die Aktion mit dem alten Wert
    document.querySelectorAll('klei-app-lv-kalkulation').forEach(function(el){if(el.uebernehmen)el.uebernehmen();});
    await fn();
  }
  catch(e){console.error('Angebotskalkulation: '+was,e);toast(was+' fehlgeschlagen: '+lvkFehlerText(e),'err');}
  finally{_lvkBeschaeftigt=false;}
}

// ---------- Speichern und Oeffnen ----------
// projekt.app = {id, stand, pruef}: Zeile in br_kalkulationen, deren updated_at und Pruefsumme des
// gespeicherten Inhalts. Beispiel, leeres Projekt und fremde Dateien haben keinen Verweis und
// koennen deshalb keine gespeicherte Kalkulation ueberschreiben.
// Pruefsumme: lvkPruef() in index.html, sie wird auch beim Abmelden gebraucht.
function lvkInhalt(el){var p=el.getProjekt();delete p.app;return p;}
function lvkVerweis(el){var a=el.getProjekt().app;return a&&idSicher(a.id)?a:null;}
function lvkUngespeichert(el){var a=lvkVerweis(el);return !a||a.pruef!==lvkPruef(lvkInhalt(el));}
function lvkStatus(panelId){
  var s=document.querySelector('#'+panelId+'-lvkalk .lvk-status'),el=lvkEl(panelId);if(!s||!el)return;
  var a=lvkVerweis(el);
  if(!a){s.textContent='Diese Kalkulation ist noch nicht in der App gespeichert, nur in diesem Browser.';s.style.color='var(--earth)';return;}
  var offen=lvkUngespeichert(el);
  s.textContent='In der App gespeichert am '+azFmtDT(a.stand)+(offen?'. Seitdem geaendert, bitte speichern.':'.');
  s.style.color=offen?'var(--earth)':'var(--g)';
}
async function lvkListeLaden(panelId){
  var liste=[],start=0,fehler='';
  while(true){
    var r=await sb.from('br_kalkulationen').select('id,name,updated_at').eq('kategorie',LVK_KATEGORIE).order('updated_at',{ascending:false}).order('id').range(start,start+999);
    if(r.error){fehler=lvkFehlerText(r.error);break;}
    liste=liste.concat(r.data||[]);
    if(!r.data||r.data.length<1000)break;
    start+=1000;
  }
  var s=document.querySelector('#'+panelId+'-lvkalk .lvk-liste');if(!s)return;
  if(fehler){
    console.error('Kalkulationen laden:',fehler);
    s.innerHTML='<option value="">- konnte nicht geladen werden -</option>';
    toast('Gespeicherte Kalkulationen konnten nicht geladen werden: '+fehler,'err');
    return;
  }
  _lvkListe=liste;
  var el=lvkEl(panelId),a=el?lvkVerweis(el):null;
  s.innerHTML='<option value="">'+(liste.length?'- Kalkulation waehlen -':'- noch keine gespeichert -')+'</option>'+
    liste.map(function(k){return '<option value="'+idSicher(k.id)+'"'+(a&&a.id===k.id?' selected':'')+'>'+_dfEsc(k.name)+' ('+azFmtDT(k.updated_at)+')</option>';}).join('');
}
function lvkLaden(panelId){
  return lvkAktion('Oeffnen',async function(){
    var s=document.querySelector('#'+panelId+'-lvkalk .lvk-liste'),el=lvkEl(panelId);if(!s||!el)return;
    var id=idSicher(s.value);
    if(!id){toast('Bitte zuerst eine gespeicherte Kalkulation waehlen','err');return;}
    if((lvkUngespeichert(el)||el.offeneAntwort())&&!confirm('Die geoeffnete Kalkulation "'+el.getProjekt().meta.name+'" hat Aenderungen, die nicht in der App gespeichert sind. Trotzdem ersetzen?'))return;
    var vorher=lvkPruef(lvkInhalt(el)),stand=el.stand,antwort=el.antwortStand();
    var r=await sb.from('br_kalkulationen').select('id,name,parameter,updated_at').eq('id',id).maybeSingle();
    if(r.error)throw r.error;
    if(!r.data||!r.data.parameter||!Array.isArray(r.data.parameter.positionen))throw new Error('Kalkulation nicht gefunden oder leer');
    if(!el.isConnected)return;
    el.uebernehmen();
    // Waehrend des Ladens weitergearbeitet: nicht ersetzen, die Rueckfrage galt dem Stand davor
    if(el.stand!==stand||el.antwortStand()!==antwort||lvkPruef(lvkInhalt(el))!==vorher){toast('Nicht geoeffnet: Die Kalkulation wurde waehrend des Ladens geaendert. Bitte noch einmal oeffnen.','err');return;}
    el.setProjekt(r.data.parameter);
    el.setAppStand({id:r.data.id,stand:r.data.updated_at,pruef:lvkPruef(lvkInhalt(el))});
    lvkStatus(panelId);
    toast('Kalkulation geoeffnet: '+r.data.name,'ok');
  });
}
function lvkSpeichern(panelId){return lvkAktion('Speichern',function(){return lvkSichern(panelId,false);});}
function lvkSpeichernNeu(panelId){return lvkAktion('Speichern',function(){return lvkSichern(panelId,true);});}
async function lvkSichern(panelId,alsNeu){
  var el=lvkEl(panelId);if(!el)return;
  var p=lvkInhalt(el),vorher=lvkVerweis(el),a=alsNeu?null:vorher,stand=el.stand;
  var name=String(p.meta.name||'').trim();
  if(!name){toast('Bitte in der Uebersicht einen Projektnamen eintragen','err');return;}
  if(!a&&_lvkListe.some(function(k){return k.name===name;})&&!confirm('Es gibt schon eine gespeicherte Kalkulation "'+name+'". Zusaetzlich eine zweite mit demselben Namen anlegen?'))return;
  var zeile={name:name,kunde:p.meta.auftraggeber||null,kategorie:LVK_KATEGORIE,parameter:p,updated_at:new Date().toISOString()};
  var r;
  if(a){
    // Nur speichern, wenn seit dem Oeffnen niemand anderes gespeichert hat
    r=await sb.from('br_kalkulationen').update(zeile).eq('id',a.id).eq('updated_at',a.stand).select('id,updated_at');
    if(r.error)throw r.error;
    if(!r.data||!r.data.length){
      toast('Nicht gespeichert: Diese Kalkulation wurde inzwischen an anderer Stelle geaendert oder geloescht. Bitte neu oeffnen oder als neue Kalkulation speichern.','err');
      return;
    }
  }else{
    r=await sb.from('br_kalkulationen').insert(zeile).select('id,updated_at');
    if(r.error)throw r.error;
    if(!r.data||!r.data.length)throw new Error('keine Bestaetigung vom Server');
  }
  lvkStandEintragen(el,stand,vorher,p,{id:r.data[0].id,stand:r.data[0].updated_at,pruef:lvkPruef(p)});
  toast('Kalkulation gespeichert: '+name,'ok');
  await lvkListeLaden(panelId);
  lvkStatus(panelId);
}
// Waehrend des Speicherns kann der Editor geschlossen oder eine andere Kalkulation geladen worden sein.
// Den neuen Verweis bekommt nur derselbe Entwurf oder ein inhaltlich gleicher Stand. Sonst wuerde die Versionspruefung
// beim naechsten Speichern Aenderungen uebersehen; so meldet sie dann den Konflikt.
function lvkStandEintragen(el,stand,vorher,p,neu){
  var ziel=el.isConnected?el:document.querySelector('klei-app-lv-kalkulation');
  if(!ziel||ziel.getAttribute('data-nutzer')!==el.getAttribute('data-nutzer'))return;
  var jetzt=lvkVerweis(ziel);
  var gleich=(ziel===el&&el.stand===stand)||
    ((vorher?!!jetzt&&jetzt.id===vorher.id&&jetzt.stand===vorher.stand:!jetzt)&&lvkPruef(lvkInhalt(ziel))===neu.pruef);
  if(!gleich)return;
  ziel.setAppStand(neu);
  if(ziel!==el){var sec=ziel.closest('.a-sec');if(sec)lvkStatus(sec.id.replace(/-lvkalk$/,''));}
}

// ---------- LV und Projekte der App ----------
async function lvkLvLesen(pid,auchInaktive){
  var alle=[],start=0;
  while(true){
    var q=sb.from('lv_positionen').select('id,pos_nr,gewerk,bezeichnung,einheit,menge_soll,sort,aktiv').eq('projekt_id',pid);
    if(!auchInaktive)q=q.eq('aktiv',true);
    var r=await q.order('sort',{ascending:true}).order('id').range(start,start+999);
    if(r.error)throw r.error;
    alle=alle.concat(r.data||[]);
    if(!r.data||r.data.length<1000)break;
    start+=1000;
  }
  return alle;
}
function lvkTitelVon(oz){var t=String(oz).split('.');return t.length>1?t.slice(0,-1).join('.'):t[0];}
function lvkPosition(oz,kurz,menge,einheit,bem){
  return {oz:oz,kurz:kurz,menge:menge,einheit:einheit,titel:lvkTitelVon(oz),kol:'',tl:0,haupt:0,verl:0,bet:0,sonst:0,nu:0,aktiv:1,bem:bem||''};
}
function lvkAusProjekt(panelId){
  return lvkAktion('LV laden',async function(){
    var el=lvkEl(panelId),pr=lvkProjektWahl(panelId);if(!el||!pr)return;
    var lv=await lvkLvLesen(pr.id,false);
    if(!lv.length){toast('Zu diesem Projekt gibt es noch kein LV in der App','err');return;}
    var name=el.getProjekt().meta.name;
    if(!confirm(lv.length+' LV-Positionen von "'+lvkProjName(pr)+'" in die geoeffnete Kalkulation "'+name+'" uebernehmen? Vorhandene Positionen bleiben unveraendert.'))return;
    var titel={};
    var neu=lv.map(function(z){
      var oz=String(z.pos_nr||'').trim().replace(/\.$/,'');
      if(z.gewerk&&!titel[lvkTitelVon(oz)])titel[lvkTitelVon(oz)]=z.gewerk;
      return lvkPosition(oz,z.bezeichnung||'',Number(z.menge_soll)||0,z.einheit||'','');
    }).filter(function(z){return z.oz;});
    if(!el.isConnected)return;
    var n=el.addPositionen(neu,titel);
    toast(n+' Positionen uebernommen'+(lv.length>n?', '+(lv.length-n)+' waren schon vorhanden':''),'ok');
  });
}
// Bei Kalkulationen mit Partnerfirmen: nur der Anteil des eigenen Betriebs gehoert in die App.
// Gibt das Kuerzel der Firma zurueck oder '' bei Abbruch.
function lvkFirma(el,was){
  var f=el.getResult().firmen;
  if(f.length===1)return f[0].id;
  var e=prompt(was+'\nKuerzel des eigenen Betriebs eingeben: '+f.map(function(x){return x.id+' = '+x.name;}).join(', '));
  if(e===null)return '';
  e=e.trim().toUpperCase();
  for(var i=0;i<f.length;i++)if(String(f[i].id).toUpperCase()===e)return f[i].id;
  toast('Firma nicht gefunden: '+e,'err');
  return '';
}
function lvkAnProjekt(panelId){
  return lvkAktion('LV uebergeben',async function(){
    var el=lvkEl(panelId),pr=lvkProjektWahl(panelId);if(!el||!pr)return;
    var firma=lvkFirma(el,'Es werden nur die Positionen des eigenen Betriebs uebergeben.');if(!firma)return;
    var p=el.getProjekt(),titel={};
    p.titel.forEach(function(t){titel[t.oz]=t.name||'';});
    var pos=el.getResult().positionen.filter(function(x){return x.imAngebot&&x.firma===firma;});
    if(!pos.length){toast('Die Kalkulation hat fuer diesen Betrieb keine Positionen im Angebot','err');return;}
    var da={},sort=0;
    (await lvkLvLesen(pr.id,true)).forEach(function(z){da[String(z.pos_nr).trim()]=1;sort=Math.max(sort,Number(z.sort)||0);});
    // Bewusst ohne Preise: lv_positionen lesen alle angemeldeten Mitarbeiter
    var neu=pos.filter(function(x){return !da[x.oz];}).map(function(x){
      return {projekt_id:pr.id,pos_nr:x.oz,gewerk:titel[x.titel]||null,bezeichnung:x.kurz||('Position '+x.oz),einheit:x.einheit||null,menge_soll:Number(x.menge)||0,sort:++sort,aktiv:true};
    });
    var schon=pos.length-neu.length;
    if(!neu.length){toast('Alle '+schon+' Positionen stehen schon im LV dieses Projekts','ok');return;}
    if(!confirm(neu.length+' Positionen aus "'+p.meta.name+'" in das LV von "'+lvkProjName(pr)+'" schreiben (Nummer, Text, Menge, Einheit, keine Preise)?'+(schon?' '+schon+' sind schon vorhanden und bleiben unveraendert.':'')+' Alle Mitarbeiter koennen sie danach im Bericht auswaehlen.'))return;
    var fertig=0;
    try{
      for(var i=0;i<neu.length;i+=500){
        var r=await sb.from('lv_positionen').insert(neu.slice(i,i+500)).select('id');
        if(r.error)throw r.error;
        fertig+=(r.data||[]).length;
      }
    }catch(e){
      throw new Error(lvkFehlerText(e)+(fertig?' ('+fertig+' von '+neu.length+' geschrieben, der Rest kommt beim naechsten Versuch dazu)':''));
    }finally{
      // Zwischenspeicher der App verwerfen, damit Bericht und Cockpit das neue LV zeigen
      delete LVPOS[pr.id];
      if(fertig){
        try{_ctrlLV[pr.id]=await lvkLvLesen(pr.id,false);}
        catch(e2){console.error('LV nach der Uebergabe nicht neu geladen',e2);toast('LV gespeichert, Anzeige im Cockpit bitte neu laden','err');}
      }
    }
    if(fertig!==neu.length)throw new Error('nur '+fertig+' von '+neu.length+' Positionen bestaetigt');
    toast(fertig+' Positionen an '+lvkProjName(pr)+' uebergeben','ok');
  });
}
function lvkPlanStunden(panelId){
  return lvkAktion('Plan-Stunden setzen',async function(){
    var el=lvkEl(panelId),pr=lvkProjektWahl(panelId);if(!el||!pr)return;
    var firma=lvkFirma(el,'Es zaehlen nur die Lohnstunden des eigenen Betriebs.');if(!firma)return;
    var h=Math.round(Number(el.getResult().firmen.find(function(x){return x.id===firma;}).stunden)||0);
    if(h<=0){toast('Die Kalkulation enthaelt noch keine Lohnstunden','err');return;}
    var alt=getPlanH(pr.id);
    if(!confirm('Plan-Stunden von "'+lvkProjName(pr)+'" auf '+h+' h setzen?'+(alt>0?' Bisher stehen dort '+alt+' h.':'')))return;
    await setPlanH(pr.id,h); // meldet Erfolg und Fehler selbst
  });
}

// ---------- Kalkulation Sportplatzbau ----------
// Uebernimmt Text, Menge und Einheit der aktiven Positionen als eigenen Abschnitt. Die Richtpreise
// bleiben draussen: sie enthalten schon Zuschlaege und wuerden sonst doppelt gerechnet.
function lvkAusSportplatz(panelId){
  return lvkAktion('Uebernahme aus Sportplatzbau',async function(){
    var el=lvkEl(panelId),sp=document.querySelector('#'+panelId+' klei-app-kalkulation');if(!el)return;
    var r=sp&&sp.getResult?sp.getResult():null;
    if(!r){toast('Die Kalkulation Sportplatzbau ist noch nicht geladen','err');return;}
    var p=el.getProjekt(),kopf=0;
    p.positionen.forEach(function(q){kopf=Math.max(kopf,parseInt(q.oz,10)||0);});
    kopf++;
    var neu=[],titel={},g=0;
    r.gruppen.forEach(function(gr){
      var akt=gr.positionen.filter(function(x){return x.aktiv&&x.menge>0;});
      if(!akt.length)return;
      g++;titel[kopf+'.'+g]=gr.bereich;
      akt.forEach(function(x,i){neu.push(lvkPosition(kopf+'.'+g+'.'+(i+1)*10,x.n,x.menge,x.u,'Menge aus Kalkulation Sportplatzbau'));});
    });
    if(!neu.length){toast('Keine aktiven Positionen in der Kalkulation Sportplatzbau','err');return;}
    if(!confirm(neu.length+' Positionen aus der Kalkulation Sportplatzbau als Abschnitt '+kopf+' in "'+p.meta.name+'" uebernehmen? Es kommen nur Text, Menge und Einheit, keine Richtpreise.'))return;
    toast(el.addPositionen(neu,titel)+' Positionen als Abschnitt '+kopf+' uebernommen','ok');
  });
}

// ---------- Angebot als PDF ----------
// Enthaelt nur, was der Auftraggeber sehen darf: Nummer, Text, Menge, Einheit, Einheitspreis, Gesamtpreis.
// Loehne, Zuschlaege, Einzelkosten, Firmenaufteilung und Bemerkungen bleiben draussen.
function lvkPdfText(t){
  return String(t==null?'':t).replace(/\u20ac/g,'EUR').replace(/\u2264/g,'<=').replace(/\u2265/g,'>=').replace(/[\u2010-\u2015\u2212]/g,'-')
    .replace(/[\u201c-\u201f]/g,'"').replace(/[\u2018-\u201b]/g,"'").replace(/\u2026/g,'...').replace(/[\u2022\u25cf]/g,'-').replace(/\u2300/g,'\u00d8')
    .replace(/[\u202f\u2007\u2009]/g,' ').replace(/\s+/g,' ').replace(/[^\x20-\x7e\u00a0-\u00ff]/g,'?').trim();
}
function lvkZahl(x,d){return (Number(x)||0).toLocaleString('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d});}
function lvkPdf(panelId){
  return lvkAktion('PDF erstellen',async function(){
    var el=lvkEl(panelId);if(!el)return;
    if(!window.jspdf||!window.jspdf.jsPDF)throw new Error('PDF-Bibliothek nicht geladen');
    var p=el.getProjekt(),r=el.getResult();
    var pos=r.positionen.filter(function(x){return x.imAngebot;});
    if(!pos.length){toast('Die Kalkulation hat keine Positionen im Angebot','err');return;}
    var fehler=pos.filter(function(x){return x.fehler;}).length,leer=pos.filter(function(x){return !x.fehler&&!x.ep;}).length,warn=[];
    if(fehler)warn.push(fehler+' Position(en) mit Formelfehler');
    if(leer)warn.push(leer+' Position(en) ohne Preis');
    // Hinweise der Rechnung (z. B. nicht verteilte Umlage) bedeuten falsche Preise; die Formelfehler stehen schon oben
    var hinweise=r.hinweise.filter(function(h){return h.indexOf('Formel- oder Zuordnungsfehler')<0;});
    var text=(warn.length?['- '+warn.join(' und ')+' im Angebot']:[]).concat(hinweise.map(function(h){return '- '+h;}));
    if(text.length&&!confirm('Achtung, das Angebot kann falsche Preise enthalten:\n\n'+text.join('\n')+'\n\nPDF trotzdem erstellen?'))return;
    lvkPdfBauen(p,r).save('Angebot_'+(lvkPdfText(p.meta.name).replace(/[^\w\u00c0-\u00ff-]+/g,'_').slice(0,60)||'Kalkulation')+'.pdf');
    toast('Angebot als PDF erstellt','ok');
  });
}
function lvkPdfBauen(p,r){
  var doc=new window.jspdf.jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
  var M=15,R=195,UNTEN=278,y=M,GRUEN=[50,120,20],DUNKEL=[30,30,30],GRAU=[100,100,100];
  var X={oz:M,text:M+21,menge:134,eh:136,ep:169,gp:R},TB=78;
  var S=r.schluss;
  function schrift(gr,fett,farbe){doc.setFont('helvetica',fett?'bold':'normal');doc.setFontSize(gr);var f=farbe||DUNKEL;doc.setTextColor(f[0],f[1],f[2]);}
  function txt(t,x,yy,rechts){doc.text(lvkPdfText(t),x,yy,rechts?{align:'right'}:undefined);}
  function linie(yy,farbe,dicke){var f=farbe||[210,210,210];doc.setDrawColor(f[0],f[1],f[2]);doc.setLineWidth(dicke||0.2);doc.line(M,yy,R,yy);}
  function kopfzeile(){
    doc.setFillColor(238,242,234);doc.rect(M,y,R-M,6.5,'F');schrift(8,true);
    txt('Pos.',X.oz+1,y+4.4);txt('Leistung',X.text,y+4.4);txt('Menge',X.menge,y+4.4,true);txt('Einh.',X.eh,y+4.4);txt('EP in EUR',X.ep,y+4.4,true);txt('GP in EUR',X.gp-1,y+4.4,true);
    y+=10.5;
  }
  function platz(h,tabelle){if(y+h<=UNTEN)return;doc.addPage();y=M;if(tabelle)kopfzeile();}
  // Briefkopf wie im Tagesbericht
  if(FIRMA_LOGO_DATA){
    try{var b=doc.getImageProperties(FIRMA_LOGO_DATA);doc.addImage(FIRMA_LOGO_DATA,'PNG',M,y,Math.min(14*b.width/b.height,52),14);}
    catch(e){console.error('Angebot: Logo nicht eingefuegt',e);toast('PDF ohne Logo: '+lvkFehlerText(e),'err');}
  }
  schrift(11,true);txt(FIRMA_NAME,R,y+7,true);
  schrift(8,false,GRAU);txt(FIRMA_ADRESSE,R,y+12,true);txt(FIRMA_TEL+' - '+FIRMA_WEB,R,y+17,true);
  y+=22;linie(y,GRUEN,1);y+=11;
  schrift(18,true);txt((TESTMODUS?'TEST - ':'')+'Angebot',M,y);
  schrift(9,false,GRAU);txt('Datum '+new Date().toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'}),R,y,true);y+=8;
  schrift(12,true);doc.splitTextToSize(lvkPdfText(p.meta.name),R-M).forEach(function(z){doc.text(z,M,y);y+=5.5;});y+=1;
  [['Auftraggeber',p.meta.auftraggeber],['Vergabe-Nr.',p.meta.vergabeNr],['Abgabe',p.meta.abgabe?String(p.meta.abgabe).split('-').reverse().join('.'):'']].forEach(function(z){
    if(!z[1])return;
    schrift(9,false,GRAU);txt(z[0],M,y);schrift(9,false);
    doc.splitTextToSize(lvkPdfText(z[1]),R-M-30).forEach(function(t){doc.text(t,M+30,y);y+=5;});
  });
  y+=4;kopfzeile();
  var titel=r.titel.filter(function(t){return t.an&&r.positionen.some(function(x){return x.titel===t.oz&&x.imAngebot;});});
  titel.forEach(function(t){
    platz(16,true);
    schrift(9.5,true);
    var tz=doc.splitTextToSize(lvkPdfText(t.name||'Titel '+t.oz),X.ep-X.text);
    txt(t.oz,X.oz+1,y);doc.text(tz,X.text,y);y+=tz.length*4.2+1.8;
    r.positionen.forEach(function(x){
      if(x.titel!==t.oz||!x.imAngebot)return;
      schrift(8.5,false);
      var z=doc.splitTextToSize(lvkPdfText(x.kurz||'Position '+x.oz),TB),h=z.length*3.8+2.4;
      platz(h,true);schrift(8.5,false);
      var eh=doc.splitTextToSize(lvkPdfText(x.einheit),12)[0]||'';
      txt(x.oz,X.oz+1,y);doc.text(z,X.text,y);txt(lvkZahl(x.menge,3).replace(/,?0+$/,''),X.menge,y,true);txt(eh,X.eh,y);txt(lvkZahl(x.ep,2),X.ep,y,true);txt(lvkZahl(x.gp,2),X.gp-1,y,true);
      y+=h;linie(y-3.4,[230,230,230],0.1);
    });
    platz(9,true);schrift(9,true);txt('Summe '+t.oz,X.text,y+0.6);txt(lvkZahl(t.gp,2),X.gp-1,y+0.6,true);y+=8.5;
  });
  // Zusammenstellung: netto = Summe der gerundeten Gesamtpreise, Umsatzsteuer auf Cent gerundet
  var netto=S.netto,satz=Number(r.annahmen.mwst)||0,ust=S.mwst;
  platz(Math.min(14+titel.length*5+24,120));y+=4;
  schrift(12,true);txt('Zusammenstellung',M,y);y+=7;
  titel.forEach(function(t){
    platz(6);schrift(9,false);
    txt(t.oz,X.oz+1,y);doc.text(doc.splitTextToSize(lvkPdfText(t.name||'Titel '+t.oz),120)[0]||'',X.text,y);txt(lvkZahl(t.gp,2),X.gp-1,y,true);y+=5;
  });
  platz(24);linie(y-1.5,DUNKEL,0.3);y+=4;
  [['Angebotssumme netto',netto],['zuzueglich '+lvkZahl(satz*100,2).replace(/,?0+$/,'')+' % Umsatzsteuer',ust],['Angebotssumme brutto',S.brutto]].forEach(function(z,i){
    schrift(i===2?11:9.5,i!==1);txt(z[0].replace('zuzueglich','zuz\u00fcglich'),X.text,y);txt(lvkZahl(z[1],2)+' EUR',X.gp-1,y,true);y+=6;
  });
  var n=doc.getNumberOfPages();
  for(var i=1;i<=n;i++){
    doc.setPage(i);linie(284);schrift(7.5,false,GRAU);
    doc.text(doc.splitTextToSize(lvkPdfText(FIRMA_NAME+' - Angebot '+p.meta.name),150)[0],M,288.5);txt('Seite '+i+' von '+n,R,288.5,true);
  }
  return doc;
}
