'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const {creer}=require('../scripts/serveur-demo.cjs');
const username='terrain-test',password='mot-de-passe-de-test-234',date='2026-12-10';
let browser,server,url;
before(async()=>{
  server=creer({user:username,pass:password,mode:'terrain-prive'});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));url='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
});
after(async()=>{await browser?.close();server?.close()});
const options=()=>({...devices['Galaxy S9+'],httpCredentials:{username,password,origin:url},locale:'fr-FR',timezoneId:'Europe/Paris'});
async function installer(page) {
  await page.clock.setFixedTime(new Date(date+'T08:30:00+01:00'));
  await page.goto(url+'/#/charlie');
  await page.locator('.charlie-grille').waitFor();
  await page.evaluate(async jour=>{
    await putMany('clients',[{id:35001,nom:'Garage Azur Test',ville:'Palaiseau',cp:'91120',priorite:'A',statutCrm:'client',visites:[],ent:{adresse:'11 rue Test'}}]);
    await ecrireTournees({[jour]:{ids:[35001],res:{},rdv:{35001:'09:15'}}});
  },date);
  await page.getByRole('button',{name:'Parler à CHARLIE',exact:true}).click();
}
const ask=(page,texte)=>page.getByLabel('Ta question',{exact:true}).fill(texte)
  .then(()=>page.getByRole('button',{name:'Envoyer',exact:true}).click());
test('dialogue sur l’entrée protégée : contexte local, seule requête Airtable fixe, historique non persisté',async()=>{
  const context=await browser.newContext(options());
  try {
    let briefing=0, active=true;
    await context.route(url+'/auth/airtable/session',route=>route.fulfill({json:{disponible:true,active,secondesRestantes:active?120:0}}));
    await context.route(url+'/auth/airtable/logout',route=>{active=false;return route.fulfill({status:204});});
    await context.route(url+'/api/charlie/briefing',route=>{
      briefing++;assert.equal(route.request().method(),'GET');assert.equal(route.request().postData(),null);
      assert.equal(new URL(route.request().url()).search,'');
      return route.fulfill({ json:{source:'Airtable',luA:'2026-12-10T07:30:00Z',
        opportunites:[{nom:'Offre test 1',compte:'Garage test',etape:'Conquête',prochaineAction:'Vérifier le tarif'}],finances:{importe:false}} });
    });
    const page=await context.newPage(),erreurs=[];page.on('pageerror',e=>erreurs.push(e.message));
    await installer(page);
    await ask(page,'Quel est mon prochain garage dans la tournée du téléphone ?');
    await page.getByText('Prochain arrêt : Garage Azur Test à 09:15', {exact:false}).waitFor();
    await ask(page,'Et son adresse ?');
    await page.getByText('Garage Azur Test : 11 rue Test', {exact:false}).waitFor();
    assert.equal(briefing,0);
    await ask(page,'Montre mon briefing Airtable');
    await page.getByText('Offre test 1 (Conquête) : Vérifier le tarif',{exact:false}).waitFor();assert.equal(briefing,1);
    await page.getByText('Connexion propriétaire et feuille de Laurent',{exact:true}).click();
    await page.getByRole('button',{name:'Se déconnecter'}).click();
    await page.getByText(/Déconnecté. Tes tournées locales/).waitFor();
    assert.equal(await page.getByRole('log').innerText(),'');
    await ask(page,'Et son adresse ?');
    await page.getByText('De quel garage parles-tu ?', {exact:false}).waitFor();
    await page.goto(url+'/#/tournee');await page.locator('.charlie-entree').waitFor();
    await page.locator('.charlie-entree').click();
    await page.getByRole('button',{name:'Parler à CHARLIE',exact:true}).click();
    assert.equal(await page.getByRole('log').innerText(),'');
    const traces=await page.evaluate(async()=>{
      const db=await new Promise(ok=>{const r=indexedDB.open('devis-terrain');r.onsuccess=()=>ok(r.result);});
      const meta=await new Promise(ok=>{const r=db.transaction('meta').objectStore('meta').getAll();r.onsuccess=()=>ok(r.result);});
      const cachesVisibles=[];for(const k of await caches.keys())for(const r of await (await caches.open(k)).keys())cachesVisibles.push(r.url);
      return JSON.stringify([meta,{...localStorage},cachesVisibles]);
    });
    assert.doesNotMatch(traces,/Offre test 1|Et son adresse|api\/charlie\/briefing/);
    assert.deepEqual(erreurs,[]);
  } finally {await context.close();}
});
test('micro/lecture câblés uniquement via une capacité française explicitement locale (simulation)',async()=>{
  const context=await browser.newContext(options());
  try {
    await context.addInitScript(()=>{
      window.audioTest={controles:[],recognitions:[],lectures:[],pret:false};
      class R {
        static async available(opts){window.audioTest.controles.push(opts);return window.audioTest.pret?'available':'downloadable';}
        get processLocally(){return this.l;}set processLocally(v){this.l=v;}
        constructor(){window.audioTest.last=this;}
        start(){window.audioTest.recognitions.push({local:this.l,lang:this.lang});}
        abort(){this.onend();}
        stop(){this.onend();}
      }
      Object.defineProperty(window,'SpeechRecognition',{value:R});
      Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(t){this.text=t;}}});
      Object.defineProperty(window,'speechSynthesis',{value:{
        getVoices:()=>[{lang:'fr-FR',localService:false},{lang:'fr-FR',localService:true}],
        speak:u=>{window.audioTest.lectures.push({lang:u.lang,locale:u.voice.localService,texte:u.text});},cancel:()=>{}
      }});
    });
    const page=await context.newPage();await installer(page);
    const discussion=page.locator('#charlie-dialogue-contenu');
    const reglages=page.getByRole('region',{name:'Voix et historique de CHARLIE'});
    assert.deepEqual(await discussion.getByRole('button').allTextContents(),['Envoyer']);
    const attente = discussion.locator('[role=status]');
    assert.equal(await attente.count(),1);
    assert.equal(await attente.isVisible(),false);
    assert.equal(await attente.textContent(),'CHARLIE consulte…');
    assert.equal(await page.getByRole('button',{name:'Vérifier le micro local',exact:true}).count(),0);
    await page.getByText('Réglages CHARLIE',{exact:true}).click();
    assert.equal(await reglages.getByRole('button',{name:'Vérifier le micro local',exact:true}).count(),1);
    await page.getByRole('button',{name:'Vérifier le micro local',exact:true}).click();
    await page.getByText('Micro local français indisponible', {exact:false}).waitFor();
    assert.ok(await page.getByRole('button',{name:'Vérifier le micro local',exact:true}).isDisabled());
    await page.getByRole('button',{name:'Fermer la conversation'}).click();
    await page.evaluate(()=>{window.audioTest.pret=true;});
    await page.getByRole('button',{name:'Parler à CHARLIE',exact:true}).click();
    await page.getByRole('button',{name:'Vérifier le micro local',exact:true}).click();
    await page.getByRole('button',{name:'Parler',exact:true}).click();
    await page.getByText('Écoute locale…',{exact:true}).waitFor();
    await page.evaluate(()=>{
      const r=[{transcript:'Quel est mon prochain garage dans la tournée du téléphone ?'}];r.isFinal=true;
      window.audioTest.last.onresult({results:[r]});window.audioTest.last.onend();
    });
    await page.getByText('Prochain arrêt : Garage Azur Test à 09:15',{exact:false}).waitFor();
    await page.getByRole('button',{name:'Écouter la réponse',exact:true}).click();
    const aud=await page.evaluate(()=>({recognitions:audioTest.recognitions,lectures:audioTest.lectures,controles:audioTest.controles}));
    assert.deepEqual(aud.recognitions,[{local:true,lang:'fr-FR'}]);
    assert.ok(aud.controles.every(c=>c.processLocally && c.langs[0]==='fr-FR'));
    assert.equal(aud.lectures[0].locale,true);assert.match(aud.lectures[0].texte,/Garage Azur Test/);
  } finally {await context.close();}
});
test('aucune capture différée après masquage, micros et lecture exclusifs, restauration du même DOM',async()=>{
  const context=await browser.newContext(options());
  try {
    await context.addInitScript(()=>{
      let masque=false;
      window.audioCourse={verifs:[],departs:0,entrants:0,lectures:0,sorties:0,superpositions:0,
        masquer(v){masque=v;document.dispatchEvent(new Event('visibilitychange'));}};
      const a=window.audioCourse;
      Object.defineProperty(document,'hidden',{get:()=>masque});
      class R {
        static available(opts) { return new Promise(ok=>a.verifs.push({opts,ok})); }
        get processLocally(){return this.l;} set processLocally(v){this.l=v;}
        start(){ a.departs++; if (a.entrants || a.sorties) a.superpositions++; a.entrants++; this.actif=true; }
        abort(){ if(this.actif){a.entrants--;this.actif=false;} this.onend?.(); }
        stop(){ this.abort(); }
      }
      Object.defineProperty(window,'SpeechRecognition',{value:R});
      Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(t){this.text=t;}}});
      Object.defineProperty(window,'speechSynthesis',{value:{
        getVoices:()=>[{lang:'fr-FR',localService:true}],
        speak:()=>{a.lectures++;if(a.entrants||a.sorties)a.superpositions++;a.sorties++;},
        cancel:()=>{a.sorties=0;}
      }});
    });
    const page=await context.newPage();await installer(page);
    const rapport=()=>page.getByRole('button',{name:/DICTER MON RAPPORT/}).click();
    const enAttente=n=>page.waitForFunction(n=>audioCourse.verifs.length===n,n);
    const resolve=()=>page.evaluate(()=>{const v=audioCourse.verifs.shift();if(v)v.ok('available');});
    const etat=()=>page.evaluate(()=>[audioCourse.departs,audioCourse.entrants,audioCourse.lectures,audioCourse.sorties,audioCourse.superpositions]);
    await rapport();await enAttente(1);
    await page.evaluate(()=>audioCourse.masquer(true));
    await resolve();
    await page.evaluate(()=>audioCourse.masquer(false));
    assert.deepEqual(await etat(),[0,0,0,0,0]);

    await page.getByText('Réglages CHARLIE',{exact:true}).click();
    await page.getByRole('button',{name:'Vérifier le micro local',exact:true}).click();
    await enAttente(1);
    await page.evaluate(()=>audioCourse.masquer(true));
    await resolve();
    await page.evaluate(()=>audioCourse.masquer(false));
    await page.getByRole('button',{name:'Vérifier le micro local',exact:true}).click();
    await enAttente(1);await resolve();
    await page.getByRole('button',{name:'Parler',exact:true}).waitFor();
    await ask(page,'Quel est mon prochain garage dans la tournée du téléphone ?');
    await page.getByText('Prochain arrêt : Garage Azur Test à 09:15',{exact:false}).waitFor();

    await rapport();await enAttente(1);
    await page.getByRole('button',{name:'Écouter la réponse',exact:true}).click();
    await resolve();
    await page.waitForFunction(()=>audioCourse.sorties===1);
    assert.deepEqual(await etat(),[0,0,1,1,0]);

    await rapport();await enAttente(1);await resolve();
    await page.waitForFunction(()=>audioCourse.entrants===1);
    assert.deepEqual(await etat(),[1,1,1,0,0]);
    await page.getByRole('button',{name:'Parler',exact:true}).click();
    await page.waitForFunction(()=>audioCourse.departs===2);
    assert.deepEqual(await etat(),[2,1,1,0,0]);

    await page.getByText('Réglages CHARLIE',{exact:true}).click();
    assert.deepEqual(await etat(),[2,0,1,0,0]);
    assert.equal(await page.getByRole('button',{name:'Parler',exact:true}).count(),0);
    await page.getByText('Réglages CHARLIE',{exact:true}).click();
    await page.getByRole('button',{name:'Parler',exact:true}).click();
    await page.waitForFunction(()=>audioCourse.departs===3);

    // Rejoue les événements BFCache sans nouvelle navigation : même nœud, mêmes handlers, aucun micro réactivé.
    await page.evaluate(()=>{
      window.panneauBF=document.querySelector('.charlie-dialogue');
      dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
      dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    });
    assert.deepEqual(await etat(),[3,0,1,0,0]);
    assert.ok(await page.evaluate(()=>window.panneauBF===document.querySelector('.charlie-dialogue')));
    await page.getByRole('button',{name:'Parler à CHARLIE',exact:true}).click();
    await ask(page,'Quel est mon prochain garage dans la tournée du téléphone ?');
    await page.getByText('Prochain arrêt : Garage Azur Test à 09:15',{exact:false}).waitFor();
  } finally {await context.close();}
});
test('le rendu garde le bon arrêt micro jusqu’au remplacement et ignore un rendu plus ancien',async()=>{
  const context=await browser.newContext(options());
  try {
    await context.addInitScript(()=>{
      let ouverts=0;
      class R {
        static async available(){return 'available';}
        get processLocally(){return this.l;} set processLocally(v){this.l=v;}
        start(){ouverts++;this.actif=true;}
        abort(){if(this.actif){ouverts--;this.actif=false;}this.onend?.();}
        stop(){this.abort();}
      }
      Object.defineProperty(window,'SpeechRecognition',{value:R});
      window.combienMicros=()=>ouverts;
    });
    const page=await context.newPage();await installer(page);
    await page.evaluate(()=>{
      const original=IDBObjectStore.prototype.get;
      window.attentesRendu=[];
      IDBObjectStore.prototype.get=function(k){
        if (k!=='caFacture') return original.call(this,k);
        const requete={result:undefined};
        window.attentesRendu.push(()=>requete.onsuccess());
        return requete;
      };
      window.ancienneGrille=document.querySelector('.charlie-grille');
    });
    const redessiner=()=>page.getByRole('button',{name:/MA TOURNÉE/}).click();
    const parler=()=>page.getByRole('button',{name:/DICTER MON RAPPORT/}).click();
    const controles=n=>page.waitForFunction(n=>attentesRendu.length===n,n);
    await redessiner();await controles(1);
    assert.ok(await page.evaluate(()=>ancienneGrille.isConnected));
    await parler();await page.waitForFunction(()=>combienMicros()===1);
    await page.evaluate(()=>attentesRendu.shift()());
    await page.waitForFunction(()=>!ancienneGrille.isConnected);
    assert.equal(await page.evaluate(()=>combienMicros()),0);

    await redessiner();await controles(1);
    await redessiner();await controles(2);
    await page.evaluate(()=>{window.grillePendantLectures=document.querySelector('.charlie-grille');attentesRendu.pop()();});
    await page.waitForFunction(()=>!grillePendantLectures.isConnected);
    await parler();await page.waitForFunction(()=>combienMicros()===1);
    await page.evaluate(()=>{window.grilleRecente=document.querySelector('.charlie-grille');attentesRendu.shift()();});
    // Laisser le rendu ancien terminer sa lecture du journal IndexedDB avant contrôle.
    await page.waitForTimeout(100);
    assert.ok(await page.evaluate(()=>grilleRecente.isConnected));
    assert.equal(await page.evaluate(()=>combienMicros()),1);
    await page.getByRole('button',{name:/ARRÊTER LA DICTÉE/}).click();
    assert.equal(await page.evaluate(()=>combienMicros()),0);
  } finally {await context.close();}
});
test('portefeuille privé : affichage et réponse séparés des factures, puis disparition à la déconnexion',async()=>{
  const context=await browser.newContext(options());
  try {
    let owner=true, lectures=0;
    await context.route(url+'/auth/airtable/session',route=>route.fulfill({json:{disponible:true,active:owner,secondesRestantes:owner?120:0}}));
    await context.route(url+'/auth/airtable/logout',route=>{owner=false;return route.fulfill({status:204});});
    await context.route(url+'/api/charlie/portefeuille',route=>{
      assert.equal(route.request().method(),'GET');assert.equal(route.request().postData(),null);
      assert.equal(new URL(route.request().url()).search,'');lectures++;
      return route.fulfill({json:{source:'airtable_import_ebp',nature:'portefeuille_non_factures',controle:'a_controler',
        depuis:2024,anneeFichier:2027,arreteConnu:false,totalCentimes:1234567,decembreCentimes:98765,decembreProvisoire:true,
        notes:'NOTE_PRIVEE_FICTIVE'}});
    });
    const page=await context.newPage();await installer(page);
    await page.getByText('Connexion propriétaire et feuille de Laurent',{exact:true}).click();
    const bouton=page.getByRole('button',{name:'Lire le CA du portefeuille'});
    await bouton.waitFor();assert.equal(lectures,0);
    await bouton.click();
    const fiche=page.locator('.charlie-prive-portefeuille');
    await fiche.getByText(/Total HT du fichier 2027/).waitFor();
    assert.match(await fiche.innerText(),/depuis 2024.*ne montre que 2027.*arrêté inconnue/);
    assert.match(await fiche.innerText(),/Décembre 2027 \(provisoire\) : 987,65/);
    assert.doesNotMatch(await fiche.innerText(),/NOTE_PRIVEE/);
    await ask(page,'Quel est le chiffre du portefeuille ?');
    const fil=page.getByRole('log');
    await fil.getByText(/pas du chiffre d’affaires facturé vérifié/).waitFor();
    assert.equal(lectures,2);
    await page.getByRole('button',{name:'Se déconnecter'}).click();
    await page.getByText(/Déconnecté. Tes tournées locales/).waitFor();
    assert.equal(await fiche.innerText(),'');assert.equal(await fil.innerText(),'');
    assert.doesNotMatch(JSON.stringify(await page.evaluate(()=>ODICOLOR_BACKUP.read(DB.db))),/1234567|NOTE_PRIVEE|98765/);
  } finally {await context.close();}
});
