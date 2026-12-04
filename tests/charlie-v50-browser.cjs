'use strict';
// Vraie entrée protégée (comme Railway), Chromium Galaxy simulé, données et réponse API synthétiques.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const {creer}=require('../scripts/serveur-demo.cjs');
const username='terrain-test',password='mot-de-passe-de-test-234',date='2026-12-10';
let browser,server,url;
before(async()=>{
  server=creer({user:username,pass:password,mode:'terrain-prive'});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  url='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--no-sandbox']});
});
after(async()=>{await browser?.close();server?.close()});
test('Tournée V50 : origine et données conservées, optimiseur local, Waze, visite unique, hors ligne',async()=>{
  const context=await browser.newContext({...devices['Galaxy S9+'],httpCredentials:{username,password,origin:url},
    timezoneId:'Europe/Paris',locale:'fr-FR',geolocation:{latitude:48.7263,longitude:2.2696},permissions:['geolocation']});
  try {
    let appels = 0, waze;
    await context.route(url+'/api/tournee/laurent/'+date, async route=>{
      appels++;
      assert.equal(route.request().method(),'GET');
      await route.fulfill({json:{date,zone:'91/92',statut:'prévision',garages:['Garage exact Test','Garage approximatif Test']}});
    });
    await context.route('https://waze.com/**',route=>{waze=route.request().url();return route.fulfill({body:'waze destination test'});});
    const page=await context.newPage(),erreurs=[];page.on('pageerror',e=>erreurs.push(e.message));
    await page.clock.setFixedTime(new Date(date+'T08:30:00+01:00'));
    await page.goto(url+'/#/tournee');await page.locator('.charlie-entree').waitFor();
    await page.evaluate(async()=>{
      await putMany('clients',[
        {id: 35001,nom:'Garage exact Test', ville:'Palaiseau',cp:'91120',priorite:'A',statutCrm:'client',visites:[],ent:{lat:48.7309,lng:2.2713,adresse:'1 rue test'}},
        {id: 35002,nom:'Garage approximatif Test',ville:'Massy',cp:'91300',priorite:'A',statutCrm:'client',visites:[],ent:{}}
      ]);
      await put('meta',{2026:'ne pas écraser'},'testV47');
    });
    await page.goto(url+'/#/tournee');
    await page.locator('.charlie-entree').click();
    await page.locator('.charlie-grille').waitFor();
    assert.equal(await page.locator('.charlie-b').count(),8);
    assert.ok(await page.locator('.charlie-b').evaluateAll(a=>a.every(b=>b.getBoundingClientRect().height>=60)));
    await page.getByRole('button',{name:/OPTIMISER/}).click();
    await page.getByText('Proposition de CHARLIE',{exact:false}).first().waitFor();
    assert.equal(appels,0,'optimiser ne lit jamais Airtable');
    await page.getByText('Visites proposées (2)',{exact:true}).click();
    assert.match(await page.locator('#app').innerText(),/Garage exact Test/);
    await page.getByRole('button',{name:'✔ VALIDER'}).click();
    await page.locator('.charlie-nom').waitFor();
    assert.equal(await page.locator('.charlie-nom').innerText(),'Garage exact Test');
    await page.getByRole('button',{name:/GPS WAZE/}).click();
    await page.waitForTimeout(500);
    assert.match(waze,/^https:\/\/waze\.com\/ul\?ll=48\.730900,2\.271300&navigate=yes$/);
    page.once('dialog',d=>d.accept('25'));
    await page.getByRole('button',{name:/VISITE TERMINÉE/}).click();
    await page.locator('.charlie-nom').filter({hasText:'Garage approximatif Test'}).waitFor();
    assert.equal(await page.evaluate(async()=>(await get('clients',35001)).visites.length),1);
    assert.deepEqual(await page.evaluate(()=>get('meta','testV47')),{2026:'ne pas écraser'});
    assert.match(await page.locator('#app').innerText(),/Le centre de la commune ne sert pas de destination Waze/);
    waze=undefined;
    await page.getByRole('button',{name:/GPS WAZE/}).click();
    await page.getByText('Vérifie l’adresse sur la fiche du garage avant le départ.',{exact:true}).waitFor();assert.equal(waze,undefined);
    await page.evaluate(()=>navigator.serviceWorker.ready);
    await page.reload();await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    const cachesOff=await page.evaluate(async()=>{const out=[];for(const k of await caches.keys())for(const r of await (await caches.open(k)).keys())out.push(new URL(r.url).pathname);return out;});
    assert.ok(cachesOff.includes('/charlie-tournee-v50.js'));assert.ok(!cachesOff.some(x=>x.startsWith('/api/')));
    await context.setOffline(true);
    await page.reload();await page.locator('.charlie-grille').waitFor();
    assert.equal(await page.evaluate(async()=>(await get('clients',35001)).visites.length),1);
    assert.deepEqual(erreurs,[]);
  } finally {await context.close();}
});
test('une tournée terrain existante n’est pas écrasée par une proposition V50',async()=>{
  const context=await browser.newContext({httpCredentials:{username,password,origin:url},timezoneId:'Europe/Paris'});
  try {
    const page=await context.newPage();await page.clock.setFixedTime(new Date(date+'T08:30:00+01:00'));
    await page.goto(url+'/#/charlie');await page.locator('.charlie-grille').waitFor();
    await page.evaluate(async(d)=>{
      await putMany('clients',[{id:35001,nom:'Garage Test',ville:'Palaiseau',cp:'91120',priorite:'A',statutCrm:'client',visites:[],ent:{lat:48.7309,lng:2.2713,adresse:'1 rue test'}}]);
      await ecrireTournees({[d]:{ids:[35001],res:{35001:'vu'},debut:'2026-12-10T07:30:00Z',termine:false}});
    },date);
    await page.getByRole('button',{name:/OPTIMISER/}).click();
    await page.getByRole('button',{name:'✔ VALIDER'}).click();
    await page.getByText(/Une tournée habituelle est déjà enregistrée/).waitFor();
    const res=await page.evaluate(async(d)=>(await lireTournees())[d],date);
    assert.equal(res.res[35001],'vu');assert.equal(res.charlie,undefined);
  } finally {await context.close();}
});
test('feuille Airtable en mémoire, effacée à la déconnexion et au passage hors ligne ou expiré, sans toucher à la copie ancienne',async()=>{
  const context=await browser.newContext({httpCredentials:{username,password,origin:url},timezoneId:'Europe/Paris'});
  try {
    let code=200, active=false, duree=20, lectures=0, finirSortie;
    await context.route(url+'/auth/airtable/session', route=>route.fulfill({json:{disponible:true,active,secondesRestantes:active?duree:0}}));
    await context.route(url+'/auth/airtable/logout', async route=>{
      assert.equal(route.request().method(),'POST');await new Promise(ok=>{finirSortie=ok;});active=false;return route.fulfill({status:204});
    });
    await context.route(url+'/api/tournee/laurent/'+date, route=>{
      lectures++;return route.fulfill({status:code,json:code===200?{date,zone:'91/92',garages:['GARAGE AIRTABLE CONFIDENTIEL - TEST']}:{} });
    });
    const page=await context.newPage();await page.clock.install({time:new Date(date+'T08:30:00+01:00')});
    await page.goto(url+'/#/charlie');await page.locator('.charlie-grille').waitFor();
    await page.evaluate(async d=>{
      await putMany('clients',[{id:35001,nom:'Garage Test',ville:'Palaiseau',cp:'91120',priorite:'A',statutCrm:'client',visites:[],ent:{lat:48.7309,lng:2.2713}}]);
      await put('meta',{[d]:{garages:['CACHE ANCIEN CONFIDENTIEL - TEST']}},'charlieLaurentPrivee');
      await put('meta',{jour:d,proposition:{laurentInfo:{source:'Feuille de Laurent (serveur)',inconnus:[{nom:'PROPOSITION ANCIENNE CONFIDENTIELLE - TEST'}]}}},'charlieTournee');
    },date);
    await page.getByText('Connexion propriétaire et feuille de Laurent',{exact:true}).click();
    await page.getByRole('link',{name:'Se connecter à Airtable'}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Se connecter à Airtable'}).getAttribute('href'),'/bureau/connexion');
    assert.equal(lectures,0);
    assert.doesNotMatch(await page.locator('#app').innerText(),/CACHE ANCIEN|PROPOSITION ANCIENNE/);
    const verifier=()=>page.getByRole('button',{name:'Vérifier la connexion'}).click();
    const afficher=()=>page.getByRole('button',{name:'Lire la feuille de Laurent'}).click();
    const feuille=page.getByText('GARAGE AIRTABLE CONFIDENTIEL - TEST',{exact:true});
    active=true;await verifier();await afficher();await feuille.waitFor();
    await page.getByRole('button',{name:'Se déconnecter'}).click();
    await page.getByText('Déconnexion en cours…',{exact:true}).waitFor();
    assert.ok(await page.getByRole('button',{name:'Vérifier la connexion'}).isDisabled());
    assert.equal(await page.getByRole('link',{name:'Se connecter à Airtable'}).count(),0);
    await feuille.waitFor({state:'detached'});
    for(let i=0;i<20&&!finirSortie;i++)await page.waitForTimeout(20);
    assert.equal(typeof finirSortie,'function');finirSortie();
    await page.getByText(/Déconnecté. Tes tournées locales/).waitFor();
    assert.ok(await page.evaluate(async d=>Object.hasOwn(await get('meta','charlieLaurentPrivee'),d),date),'la copie d’origine n’est pas écrasée');
    assert.doesNotMatch(JSON.stringify(await page.evaluate(()=>ODICOLOR_BACKUP.read(DB.db))),/GARAGE AIRTABLE CONFIDENTIEL/);
    active=true;await verifier();await afficher();await feuille.waitFor();
    await context.setOffline(true);
    await feuille.waitFor({state:'detached'});
    await context.setOffline(false);
    duree=3;await verifier();await afficher();await feuille.waitFor();
    await page.clock.fastForward(2500);await feuille.waitFor({state:'detached'});
    duree=20;code=503;await verifier();await afficher();await page.getByText('Feuille momentanément indisponible.').waitFor();
    assert.doesNotMatch(await page.locator('#app').innerText(),/CONFIDENTIEL/);
  } finally {await context.close();}
});
test('Access : fermer les données masque immédiatement le panneau sans déconnecter les autres applications',async()=>{
  const context=await browser.newContext({httpCredentials:{username,password,origin:url},timezoneId:'Europe/Paris'});
  try {
    let verifications=0, sorties=0;
    await context.route(url+'/auth/airtable/session',route=>{
      verifications++;return route.fulfill({json:{disponible:true,active:true,secondesRestantes:120,fournisseur:'cloudflare'}});
    });
    await context.route(url+'/auth/airtable/logout',route=>{sorties++;return route.fulfill({status:204});});
    await context.route(url+'/cdn-cgi/access/logout',route=>{sorties++;return route.fulfill({body:'Sortie Access simulée'});});
    await context.route(url+'/api/tournee/laurent/'+date,route=>route.fulfill({json:{date,zone:'91',garages:['CONFIDENTIEL ACCESS - SYNTHÉTIQUE']}}));
    const page=await context.newPage();await page.clock.setFixedTime(new Date(date+'T08:30:00+01:00'));
    await page.goto(url+'/#/charlie');await page.locator('.charlie-grille').waitFor();
    await page.getByText('Connexion propriétaire et feuille de Laurent',{exact:true}).click();
    await page.getByRole('button',{name:'Lire la feuille de Laurent'}).click();
    const prive=page.getByText('CONFIDENTIEL ACCESS - SYNTHÉTIQUE',{exact:true});await prive.waitFor();
    await page.getByRole('button',{name:'Fermer les données privées'}).click();
    await prive.waitFor({state:'detached'});
    assert.equal(sorties,0);
    const v=verifications;
    await page.getByText('Connexion propriétaire et feuille de Laurent',{exact:true}).click();
    await page.getByText('Connexion propriétaire et feuille de Laurent',{exact:true}).click();
    assert.equal(verifications,v);
    const confirmation=page.getByRole('link',{name:'Confirmer la déconnexion Cloudflare'});
    assert.equal(await confirmation.count(),0);
    await page.getByText('Fermer aussi ma session Cloudflare',{exact:true}).click();
    await page.getByText(/Cela déconnecte aussi les autres applications/).waitFor();
    assert.equal(await confirmation.getAttribute('href'),'/cdn-cgi/access/logout');
    assert.equal(sorties,0);
    await page.getByRole('button',{name:'Vérifier la connexion'}).click();
    await page.getByRole('button',{name:'Lire la feuille de Laurent'}).click();
    await prive.waitFor();assert.equal(sorties,0);
    assert.doesNotMatch(JSON.stringify(await page.evaluate(()=>ODICOLOR_BACKUP.read(DB.db))),/CONFIDENTIEL ACCESS/);
  } finally {await context.close();}
});
