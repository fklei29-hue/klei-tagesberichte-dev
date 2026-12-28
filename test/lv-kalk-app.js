// ══════ ANGEBOTSKALKULATION (LV) IN DER KLEI-APP ══════
// Bindet das Modul terrasuite-lv-kalkulation.js in den Reiter Kalkulation ein (Controlling,
// Bauleiter, Baurechner) und verbindet es mit den Daten der App:
//   - Kalkulationen in der App speichern/oeffnen: Tabelle br_kalkulationen, kategorie 'angebot_lv',
//     das ganze Projekt liegt in der Spalte parameter. Lesen und Schreiben darf nur die Rolle admin (SQL v22).
//   - LV eines App-Projekts laden bzw. das LV der Kalkulation an ein Projekt uebergeben: Tabelle
//     lv_positionen. Die lesen ALLE angemeldeten Mitarbeiter, deshalb gehen dorthin nie Preise.
//   - Kalkulierte Stunden als Plan-Stunden des Projekts setzen (Soll/Ist im Cockpit).
//   - Mengen aus der Kalkulation Sportplatzbau uebernehmen.
// Normales Skript (kein ES-Modul): nutzt sb, toast, tsAttr, _dfEsc, projektOpts usw. aus der index.html.
var LVK_KATEGORIE='angebot_lv';
var _lvkGeladen=false,_lvkFehler=false,_lvkCallbacks=[];
var _lvkListe=[];        // gespeicherte Kalkulationen (id, name, updated_at)
var _lvkBeschaeftigt=false;

function lvkIstAdmin(){return !!istAdminEcht;}
function lvkNutzer(){return idSicher(currentUser&&currentUser.id);}
function lvkEl(panelId){return document.querySelector('#'+panelId+'-lvkalk terrasuite-lv-kalkulation');}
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
  s.src='./terrasuite-lv-kalkulation.js';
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
  panel.appendChild(sec);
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
    ['apanel-kalk','appanel-kalk','brpanel-kalk'].forEach(function(id){if(id!==panelId&&lvkEl(id)){lvkEl(id).remove();lvkZu(id);}});
    slot.innerHTML='<div class="lvk-leiste" style="margin-bottom:10px"></div>';
    var el=document.createElement('terrasuite-lv-kalkulation');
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
    knopf('Mengen aus Sportplatzbau laden','lvkAusSportplatz')+'</div>';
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
  try{await fn();}
  catch(e){console.error('Angebotskalkulation: '+was,e);toast(was+' fehlgeschlagen: '+lvkFehlerText(e),'err');}
  finally{_lvkBeschaeftigt=false;}
}

// ---------- Speichern und Oeffnen ----------
// projekt.app = {id, stand, pruef}: Zeile in br_kalkulationen, deren updated_at und Pruefsumme des
// gespeicherten Inhalts. Beispiel, leeres Projekt und fremde Dateien haben keinen Verweis und
// koennen deshalb keine gespeicherte Kalkulation ueberschreiben.
function lvkInhalt(el){var p=el.getProjekt();delete p.app;return p;}
function lvkPruef(p){
  var t=JSON.stringify(p),h=5381;
  for(var i=0;i<t.length;i++)h=((h*33)^t.charCodeAt(i))>>>0;
  return t.length+'-'+h;
}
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
    if(lvkUngespeichert(el)&&!confirm('Die geoeffnete Kalkulation "'+el.getProjekt().meta.name+'" hat Aenderungen, die nicht in der App gespeichert sind. Trotzdem ersetzen?'))return;
    var r=await sb.from('br_kalkulationen').select('id,name,parameter,updated_at').eq('id',id).maybeSingle();
    if(r.error)throw r.error;
    if(!r.data||!r.data.parameter||!Array.isArray(r.data.parameter.positionen))throw new Error('Kalkulation nicht gefunden oder leer');
    if(!el.isConnected)return;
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
  var p=lvkInhalt(el),a=alsNeu?null:lvkVerweis(el);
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
  el.setAppStand({id:r.data[0].id,stand:r.data[0].updated_at,pruef:lvkPruef(p)});
  toast('Kalkulation gespeichert: '+name,'ok');
  await lvkListeLaden(panelId);
  lvkStatus(panelId);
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
    var el=lvkEl(panelId),sp=document.querySelector('#'+panelId+' terrasuite-kalkulation');if(!el)return;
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
