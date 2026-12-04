'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const {creer}=require('../scripts/serveur-demo.cjs');
const date='2026-01-03';
test('Samsung émulé : planning privé, consentement GPS, estimation, Waze, conservation du départ seul et masquage hors ligne',async()=>{
  const username='terrain-test',password='mot-de-passe-de-test-234';
  const server=creer({user:username,pass:password,mode:'terrain-prive'});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
  const context=await browser.newContext({...devices['Galaxy S9+'],httpCredentials:{username,password,origin:url},
    locale:'fr-FR',timezoneId:'Europe/Paris',geolocation:{latitude:48,longitude:2,accuracy:20},permissions:['geolocation']});
  try {
    let getFeuille=0, permis=true;
    const externe = [];
    context.on('request',r=>{if(!r.url().startsWith(url+'/'))externe.push(r.url());});
    await context.route(url+'/auth/airtable/session',route=>route.fulfill({json:{disponible:true,active:permis,secondesRestantes:permis?120:0}}));
    await context.route(url+'/api/tournee/laurent/'+date,route=>{
      assert.equal(route.request().method(),'GET'); assert.equal(route.request().postData(),null); getFeuille++;
      return route.fulfill({json:{date,zone:'Secteur démo',garages:['Garage A Test','Garage B Test'],
        arrets:[{nom:'Garage A Test',adresse:'10 rue Démo',codePostal:'75001',ville:'Ville Démo',lat:48.2,lng:2},
          {nom:'Garage B Test',adresse:'20 rue Démo',codePostal:'75001',ville:'Ville Démo',lat:48.1,lng:2,action:'Revoir le devis.'}]}});
    });
    const page=await context.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date(date+'T08:00:00+01:00'));
    await page.goto(url+'/#/charlie');
    await page.getByRole('heading',{name:'Ma tournée avec Laurent'}).waitFor();
    assert.equal(getFeuille,0);
    const bloc=page.locator('.charlie-briefing-matin');
    await page.getByRole('button',{name:'Parler à CHARLIE',exact:true}).click();
    const demander = async q => {
      await page.getByLabel('Ta question',{exact:true}).fill(q);
      await page.getByRole('button',{name:'Envoyer la question',exact:true}).click();
    };
    await demander('Quel est mon prochain garage ?');
    await page.getByRole('button',{name:'Ouvrir ma tournée avec Laurent',exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Préparer ma tournée');
    await bloc.getByRole('button',{name:'Préparer ma tournée'}).click();
    await bloc.getByText('Garage A Test',{exact:true}).last().waitFor();
    assert.equal(await bloc.getByText(/ESTIMATION/).count(),0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('odicolor.departLaurent.v1')),null);
    await bloc.getByRole('button',{name:'Utiliser ma position actuelle'}).click();
    await bloc.getByText(/ESTIMATION, sans trafic Waze/).waitFor();
    await bloc.getByText('Action sur place : Revoir le devis.').waitFor();
    await bloc.getByRole('heading',{name:'Ordre proposé par CHARLIE'}).waitFor();
    await bloc.getByText('Voir l’ordre d’origine de Laurent',{exact:true}).click();
    assert.equal(await bloc.locator('details > ol > li').first().innerText(),'Garage A Test');
    await demander('À quelle heure je termine ?');
    await page.getByRole('log').getByText(/Fin estimée de la dernière visite à [0-9:]+, sans trafic Waze/).waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem('odicolor.departLaurent.v1')),null);
    const navigation=await bloc.getByRole('link',{name:'Ouvrir dans Waze'}).first().getAttribute('href');
    assert.match(decodeURIComponent(navigation),/waze\.com\/ul.*20 rue Démo/);
    await bloc.getByText('Réglages des estimations',{exact:true}).click();
    await bloc.getByRole('checkbox').check();
    await bloc.getByText(/retour au départ/).last().waitFor();
    await bloc.getByRole('button',{name:'Mémoriser ce départ ici'}).click();
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('odicolor.departLaurent.v1'))),{lat:48,lng:2});
    await page.reload();
    await bloc.getByRole('button',{name:'Utiliser mon départ enregistré'}).click();
    await bloc.getByText(/pas ta position actuelle/).waitFor();
    await bloc.getByRole('button',{name:'Préparer ma tournée'}).click();
    await bloc.getByText(/ESTIMATION, sans trafic Waze/).waitFor();
    await page.getByRole('button',{name:'Parler à CHARLIE',exact:true}).click();
    await demander('Quel est mon prochain garage ?');
    await page.getByRole('log').getByText(/pas le suivi des passages.*Premier garage recommandé.*Garage B Test/).waitFor();
    await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
    assert.equal(await page.getByRole('log').innerText(),'');
    assert.equal(await bloc.getByText('Garage A Test',{exact:true}).count(),0);
    assert.equal(await bloc.getByText(/ESTIMATION/).count(),0);
    const traces=await page.evaluate(async()=>{
      const db=await new Promise(ok=>{const r=indexedDB.open('devis-terrain');r.onsuccess=()=>ok(r.result);});
      const meta=await new Promise(ok=>{const r=db.transaction('meta').objectStore('meta').getAll();r.onsuccess=()=>ok(r.result);});
      const cached=[]; for(const key of await caches.keys())for(const r of await (await caches.open(key)).keys())cached.push(r.url);
      return JSON.stringify([meta,{...localStorage},cached]);
    });
    assert.doesNotMatch(traces,/Garage [AB] Test|Revoir le devis|\/api\/tournee\/laurent/);
    await bloc.getByRole('button',{name:'Oublier le départ enregistré'}).click();
    assert.equal(await page.evaluate(()=>localStorage.getItem('odicolor.departLaurent.v1')),null);
    await demander('Ma tournée de Laurent jeudi prochain ?');
    await page.getByRole('log').getByText(/Indique la date de la tournée de Laurent/).waitFor();
    await demander('03/01/2026');
    await page.getByRole('log').getByText(/Tournée de Laurent du 03\/01\/2026, secteur Secteur démo : 2 passages prévus.*Garage A Test/).waitFor();
    await bloc.getByLabel('Date',{exact:true}).fill('2026-01-04');
    await page.getByRole('log').getByRole('button',{name:'Ouvrir ma tournée avec Laurent',exact:true}).last().click();
    assert.equal(await bloc.getByLabel('Date',{exact:true}).inputValue(),'2026-01-03');
    assert.equal(getFeuille,3); assert.deepEqual(externe,[]); assert.deepEqual(errors,[]);
  } finally {await browser.close(); await new Promise(r=>server.close(r));}
});
