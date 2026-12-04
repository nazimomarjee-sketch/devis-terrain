'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const {creer}=require('../scripts/serveur-demo.cjs');
test('offre Carsystem locale : aucun prix avant validation, vrai palier exact après import, persistance sur cet appareil',async()=>{
  const username='terrain-test',password='mot-de-passe-de-test-234';
  const server=creer({user:username,pass:password,mode:'terrain-prive'});let browser;
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
    const context=await browser.newContext({...devices['Galaxy S9+'],locale:'fr-FR',httpCredentials:{username,password,origin}});
    const page=await context.newPage(),api=[],errors=[];
    page.on('request',r=>{if(r.url().includes('/api/'))api.push(r.url());});
    page.on('pageerror',e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date('2028-02-05T13:00:00+01:00'));
    await page.goto(origin+'/#/catalogue');
    await page.getByText('Offre Carsystem par quantité',{exact:true}).click();
    const ref=page.getByRole('searchbox',{name:'Référence Carsystem exacte'});
    const quantite=page.getByRole('spinbutton',{name:'Quantité Carsystem'});
    assert.equal(await ref.isDisabled(),true);
    await page.getByText('Importer un tarif de vente validé',{exact:true}).click();
    const doc={version:1,marque:'Carsystem',nature:'tarif_vente_ht',devise:'EUR',
      source:{libelle:'Document test',dateDocument:'2028-01-01',valideDu:'2028-01-01',valideAu:'2028-03-31'},
      articles:[{reference:'A-42.01',designation:'Boîte test',unite:'Boîte',paliers:
        [{quantiteMin:1,puHtCentimes:123},{quantiteMin:12,puHtCentimes:111}]}]};
    const choisir=d=>page.getByLabel('Importer un tarif de vente Carsystem vérifié')
      .setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(d))});
    await choisir({...doc,nature:'prix_achat_ht'});
    await page.getByText(/^Fichier refusé/).waitFor();assert.equal(await ref.isDisabled(),true);
    await choisir(doc);
    assert.equal(await ref.isDisabled(),true);
    await page.getByRole('button',{name:'Confirmer le tarif de vente HT'}).click();
    await ref.fill('A4201');await page.getByText('Référence exacte absente du tarif.').waitFor();
    await ref.fill('A-42.01');await quantite.fill('12');
    await page.getByText(/13,32.*HT pour 12/).waitFor();
    await page.reload();await page.getByText('Offre Carsystem par quantité',{exact:true}).click();
    await ref.fill('A-42.01');await quantite.fill('12');
    await page.getByText(/13,32.*HT pour 12/).waitFor();
    await page.goto(origin+'/#/catalogues-pdf');
    const pdf=page.getByRole('link',{name:'Voir le catalogue officiel 2026/27 (EN)'});
    assert.equal(await pdf.getAttribute('href'),'https://www.carsystem.org/fileadmin/CS-Kataloge-2026/Carsystem-product-catalogue-HQ-2026-27-EN.pdf');
    assert.equal(api.length,0);assert.deepEqual(errors,[]);
  }finally{await browser?.close();await new Promise(r=>server.close(r));}
});
test('tarif Laurent privé : accès explicite, unité exacte, effacement à la fermeture ou hors ligne, aucune sauvegarde',async()=>{
  const username='terrain-test',password='mot-de-passe-de-test-234';
  const server=creer({user:username,pass:password,mode:'terrain-prive'});let browser;
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
    const context=await browser.newContext({...devices['Galaxy S9+'],locale:'fr-FR',httpCredentials:{username,password,origin}});
    const apis=[], page=await context.newPage();
    await context.route(origin+'/auth/airtable/session',r=>{apis.push('session');return r.fulfill({json:{active:true,disponible:true,secondesRestantes:30}});});
    await context.route(origin+'/api/carsystem/tarif',r=>{
      apis.push('tarif');assert.equal(r.request().method(),'GET');
      return r.fulfill({headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'},body:JSON.stringify({
        version:1,marque:'Carsystem',nature:'tarif_vente_ht',devise:'EUR',source:{libelle:'PRIVÉ FIXTURE',confirmeLe:'2028-01-20'},
        articles:[
          {reference:'CAR 123456',designation:'Produit synthétique',unite:'boîte',paliers:[{quantiteMin:1,puHtCentimes:123}]},
          {reference:'CAR123456',designation:'Produit synthétique',unite:'carton',paliers:[{quantiteMin:1,puHtCentimes:999}]}]
      })});
    });
    await page.clock.setFixedTime(new Date('2028-02-05T13:00:00+01:00'));
    await page.goto(origin+'/#/catalogue');
    const ouvert=page.getByText('Offre Carsystem par quantité',{exact:true}), charge=page.getByRole('button',{name:'Charger le tarif Laurent'});
    assert.deepEqual(apis,[]);await ouvert.click();
    await page.getByText(/tarif HT confirmé le.*à revalider après 30 jours/i).waitFor();
    assert.deepEqual(apis,['session','tarif']);
    await page.getByRole('searchbox',{name:'Référence Carsystem exacte'}).fill('synthétique');
    await page.getByRole('button',{name:'CAR 123456 · Produit synthétique'}).click();
    await page.getByText('Choisis l’unité exacte du tarif, sans conversion.').waitFor();
    const prix=page.getByText(/9,99.*HT pour 1/);
    await page.getByRole('combobox',{name:'Unité tarifaire Carsystem'}).selectOption('carton');await prix.waitFor();
    const db=await page.evaluate(()=>ODICOLOR_BACKUP.read(DB.db));
    assert.doesNotMatch(JSON.stringify(db),/PRIVÉ FIXTURE|CAR123456/);
    await context.setOffline(true);await prix.waitFor({state:'detached'});
    await page.getByText(/tarif HT confirmé le/).waitFor({state:'detached'});
    await context.setOffline(false);
    await charge.click();await page.getByText(/tarif HT confirmé le/).waitFor();
    await ouvert.click();
    await page.getByText(/tarif HT confirmé le/).waitFor({state:'detached'});
    const lectures=apis.length;await ouvert.click();
    await page.getByText(/tarif HT confirmé le/).waitFor();
    assert.equal(apis.length,lectures+2);
    assert.equal(await page.getByRole('searchbox',{name:'Référence Carsystem exacte'}).inputValue(),'');
  }finally{await browser?.close();await new Promise(r=>server.close(r));}
});
