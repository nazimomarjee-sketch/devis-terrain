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
test('Tournée V50 : origine et données conservées, Laurent, Waze, visite unique, hors ligne',async()=>{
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
    assert.ok(appels>=1);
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
test('copie Laurent datée utilisée sur panne, jamais après un conflit officiel',async()=>{
  const context=await browser.newContext({httpCredentials:{username,password,origin:url},timezoneId:'Europe/Paris'});
  try {
    let code=200;
    await context.route(url+'/api/tournee/laurent/'+date, route=>
      route.fulfill({status:code,json:code===200?{date,zone:'91/92',garages:['Garage Test']}:{} }));
    const page=await context.newPage();await page.clock.setFixedTime(new Date(date+'T08:30:00+01:00'));
    await page.goto(url+'/#/charlie');await page.locator('.charlie-grille').waitFor();
    await page.evaluate(async()=>putMany('clients',[{id:35001,nom:'Garage Test',ville:'Palaiseau',cp:'91120',priorite:'A',statutCrm:'client',visites:[],ent:{lat:48.7309,lng:2.2713}}]));
    const preparer=()=>page.getByRole('button',{name:/OPTIMISER/}).click();
    await preparer();await page.getByText('Source : Feuille de Laurent (serveur)',{exact:true}).waitFor();
    code=503;await preparer();await page.getByText(/Source : Feuille de Laurent en cache · copie du .* âge : 0 min/).waitFor();
    code=409;await preparer();await page.getByText(/Source : planning du téléphone \(plusieurs feuilles en conflit\)/).waitFor();
    assert.equal(await page.evaluate(async d=>Object.hasOwn(await get('meta','charlieLaurentPrivee'),d),date),false);
    code=503;await preparer();await page.getByText(/Source : planning du téléphone \(feuille de Laurent indisponible\)/).waitFor();
  } finally {await context.close();}
});
