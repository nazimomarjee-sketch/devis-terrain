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
