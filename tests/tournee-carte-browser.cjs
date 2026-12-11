'use strict';
// Carte et ordre de la tournée (V51) — Chromium émulant un Samsung. Émulation ≠ vrai Samsung. DONNÉES FICTIVES.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');let browser,server,origin;
before(async()=>{
  server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,file=path.resolve(root,'.'+(p==='/'?'/index.html':p));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':file.endsWith('.woff2')?'font/woff2':'application/octet-stream');res.end(fs.readFileSync(file));});
  await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r)});origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
});
after(async()=>{await browser?.close();if(server?.listening)await new Promise(r=>server.close(r));});
async function ouvrir(w=360,h=740,avecEtat=true){
  const context=await browser.newContext({locale:'fr-FR',viewport:{width:w,height:h},isMobile:true,hasTouch:true,deviceScaleFactor:2,geolocation:{latitude:48.79,longitude:2.25},permissions:['geolocation']}),page=await context.newPage(),errs=[],ext=[];
  page.on('pageerror',e=>errs.push(e.message));page.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))ext.push(r.url())});
  await context.route(u=>!u.href.startsWith(origin),r=>r.abort());
  await page.goto(origin+'/#/reglages');await page.getByRole('button',{name:'Télécharger une sauvegarde chiffrée',exact:true}).waitFor();
  await page.addStyleTag({content:'#v25-maj{display:none!important}'});
  if(avecEtat)await page.evaluate(()=>{const g=(id,nom,lat,extra={})=>({id:String(id),nom,pos:{lat,lng:2.25+Number(id)*.008},duree:1800,creneaux:[[8*3600,17*3600]],score:10,laurent:false,rdv:false,...extra});
    const c=[g(1,'GARAGE FICTIF C',48.85),g(2,'GARAGE FICTIF A',48.75),g(3,'GARAGE FICTIF D',48.9,{laurent:true}),g(4,'GARAGE FICTIF B',48.8),g(5,'GARAGE FICTIF HORS',48.72)];
    return put('meta',{jour:aujourdhui(),depart:{lat:48.7133,lng:2.2467},candidats:c,plan:{ordre:[1,2,3,4].map(i=>({garageId:String(i)}))},faits:[],retires:[],curseur:0,reel:[]},'charlieTournee')});
  return {context,page,errs,ext};
}
const ordreAffiche=page=>page.locator('.tc-ligne .tc-nom').allInnerTexts().then(a=>a.map(t=>(/FICTIF (\w+)/.exec(t)||[])[1]));
test('sans tournée validée : message clair, aucun plantage',async()=>{
  const {context,page,errs}=await ouvrir(360,740,false);await page.goto(origin+'/#/tournee-carte');
  await page.getByText(/Aucun arrêt pour ce jour/).waitFor();assert.deepEqual(errs,[]);await context.close();
});
test('carte numérotée, bilan km / retour Palaiseau, Waze en un clic sans nom de client, aucun appel externe',async()=>{
  const {context,page,errs,ext}=await ouvrir();await page.goto(origin+'/#/tournee-carte');
  await page.locator('.tc-carte').waitFor();assert.equal(await page.locator('.tc-pt').count(),4);
  assert.deepEqual(await page.locator('.tc-pt text').evaluateAll(n=>n.map(x=>x.textContent)),['1','2','3','4']);
  assert.match(await page.locator('.tc-retour').innerText(),/Retour estimé à Palaiseau : \d\d:\d\d/);
  const w=await page.getByRole('link',{name:/Waze/}).getAttribute('href');assert.match(w,/^https:\/\/waze\.com\/ul\?ll=[\d.]+,[\d.]+&navigate=yes$/);assert.ok(!/GARAGE/i.test(w));
  assert.match(await page.locator('.tc-bilan small').innerText(),/ESTIMATION/);
  assert.deepEqual(ext,[],'aucune requête externe par défaut');
  assert.match(await page.locator('.tc-legende').innerText(),/Aperçu schématique hors ligne/);
  assert.deepEqual(errs,[]);await context.close();
});
test('ordre manuel, optimisation avec gain, ajout, retrait, statuts, persistance après rechargement',async()=>{
  const {context,page,errs}=await ouvrir();await page.goto(origin+'/#/tournee-carte');await page.locator('.tc-carte').waitFor();
  assert.deepEqual(await ordreAffiche(page),['C','A','D','B']);
  await page.locator('.tc-ligne').nth(1).getByRole('button',{name:/Descendre/}).click();
  await page.locator('.tc-ligne').nth(1).filter({hasText:'FICTIF D'}).waitFor();assert.deepEqual(await ordreAffiche(page),['C','D','A','B']);
  await page.getByRole('button',{name:/Optimiser l’ordre/}).click();await page.locator('.tc-eco').waitFor();
  assert.match(await page.locator('.tc-eco b').innerText(),/Gain estimé : [\d.]+ km et \d+ min/);assert.match(await page.locator('.tc-eco small').innerText(),/pas un kilométrage mesuré/);
  await page.getByRole('button',{name:/Appliquer cet ordre/}).click();await page.locator('.tc-eco').waitFor({state:'detached'});
  const apres=await ordreAffiche(page);assert.deepEqual([...apres].sort(),['A','B','C','D']);assert.notDeepEqual(apres,['C','D','A','B']);
  await page.locator('.tc-actions select').selectOption({label:'GARAGE FICTIF HORS'});await page.locator('.tc-ligne').nth(4).waitFor();assert.equal(await page.locator('.tc-ligne').count(),5);
  page.once('dialog',d=>d.accept());await page.locator('.tc-ligne').filter({hasText:'HORS'}).getByRole('button',{name:/Retirer/}).click();await page.locator('.tc-ligne').nth(4).waitFor({state:'detached'});assert.equal(await page.locator('.tc-ligne').count(),4);
  await page.locator('.tc-ligne').first().getByRole('button',{name:/Absent/}).click();await page.locator('.tc-ligne.tc-absent').waitFor();assert.equal(await page.locator('.tc-pt').count(),3);
  assert.equal(await page.locator('.tc-ligne.tc-absent').count(),1);
  await page.reload();await page.locator('.tc-carte').waitFor();assert.equal(await page.locator('.tc-pt').count(),3);assert.equal(await page.locator('.tc-ligne.tc-absent').count(),1);
  assert.deepEqual(errs,[]);await context.close();
});
test('recalcul depuis le GPS, fait / reporté, aucune modification de la tournée CHARLIE',async()=>{
  const {context,page,errs}=await ouvrir();await page.goto(origin+'/#/tournee-carte');await page.locator('.tc-carte').waitFor();
  const avant=await page.evaluate(()=>get('meta','charlieTournee').then(e=>JSON.stringify(e.plan.ordre)));
  await page.locator('.tc-ligne').first().getByRole('button',{name:/Visité/}).click();
  await page.locator('.tc-ligne').nth(1).getByRole('button',{name:/Reporté/}).click();
  await page.getByRole('button',{name:/Recalculer depuis ma position/}).click();await page.getByText(/Tournée recalculée depuis ta position/).waitFor();
  assert.equal(await page.locator('.tc-ligne.tc-fait').count(),1);assert.equal(await page.locator('.tc-ligne.tc-reporte').count(),1);assert.equal(await page.locator('.tc-pt').count(),2);
  assert.equal(await page.evaluate(()=>get('meta','charlieTournee').then(e=>JSON.stringify(e.plan.ordre))),avant);
  assert.deepEqual(errs,[]);await context.close();
});
test('formats Samsung 360×740 et 320×658 : pas de défilement horizontal, boutons ≥ 44 px',async()=>{
  for(const [w,h] of [[360,740],[320,658]]){const {context,page}=await ouvrir(w,h);await page.goto(origin+'/#/tournee-carte');await page.locator('.tc-carte').waitFor();
    const m=await page.evaluate(()=>({deb:document.documentElement.scrollWidth-document.documentElement.clientWidth,petits:[...document.querySelectorAll('.tc-boutons button,.tc-actions button')].filter(b=>{const r=b.getBoundingClientRect();return r.height<44||r.width<44}).length}));
    assert.ok(m.deb<=0,w+' débordement '+m.deb);assert.equal(m.petits,0);await page.screenshot({path:process.env.CAPS?path.join(process.env.CAPS,'tournee-carte-'+w+'.png'):undefined,fullPage:false});await context.close();}
});

test('aucun appel externe lors de l’organisation ou d’un rechargement',async()=>{
  const {context,page,errs,ext}=await ouvrir();
  await page.goto(origin+'/#/tournee-carte');
  await page.getByRole('button',{name:/Optimiser l’ordre/}).click();
  await page.locator('.tc-eco').waitFor();
  await page.reload(); await page.locator('.tc-carte').waitFor();
  assert.deepEqual(ext,[]);
  assert.deepEqual(errs,[]);await context.close();
});

test('depuis Tournée : préparer un jour futur, affiner puis confirmer une livraison sans transfert',async()=>{
  const {context,page,errs,ext}=await ouvrir(360,740,false);
  await page.evaluate(()=>putMany('clients',[
    {id:901,nom:'GARAGE FICTIF LIVRAISON',ville:'Montreuil',cp:'93100',ent:{lat:48.862,lng:2.442}},
    {id:902,nom:'Garage fictif Livraison',ville:'Montreuil',cp:'93100',ent:{lat:48.862,lng:2.442}},
    {id:903,nom:'GARAGE FICTIF VOISIN',ville:'Montreuil',cp:'93100',ent:{lat:48.862,lng:2.442}}
  ]));
  await page.goto(origin+'/#/tournee');
  await page.getByRole('link',{name:/Tournée vente/}).click();
  await page.getByLabel('Date de la tournée').fill('2027-01-08');
  await page.waitForURL(/tournee-carte\/2027-01-08$/);
  await page.getByRole('searchbox',{name:'Rechercher un client'}).fill('livraison');
  assert.equal(await page.locator('.tc-actions select option').count(),3);
  await page.locator('.tc-actions select').selectOption('901');
  await page.locator('.tc-ligne').waitFor();
  await page.locator('.tc-actions select').selectOption('902');
  assert.equal(await page.locator('.tc-ligne').count(),1);
  await page.getByText('Affiner cet arrêt',{exact:true}).click();
  await page.getByLabel('Type de mission').selectOption('livraison');
  await page.getByLabel('Objectif commercial').fill('Remettre un carton fictif');
  await page.getByLabel('Durée de l’arrêt (minutes)').fill('15');
  await page.getByLabel('Heure du rendez-vous').fill('09:30');
  await page.getByLabel('Horaires d’ouverture').fill('09:00-12:00, 14:00-18:00');
  await page.getByRole('button',{name:'Enregistrer l’arrêt'}).click();
  await page.locator('.tc-commercial').getByText('Livraison · Remettre un carton fictif').waitFor();
  await page.getByText('Affiner départ, retour et pause',{exact:true}).click();
  await page.getByLabel('Heure de départ').fill('07:30');
  await page.getByLabel('Retour',{exact:true}).fill('Pantin');
  await page.getByLabel('Durée de pause',{exact:true}).fill('0');
  await page.getByRole('button',{name:'Enregistrer les horaires'}).click();
  await page.getByText(/Départ 07:30/).waitFor();
  await page.getByRole('button',{name:'Confirmer la tournée'}).click();
  await page.getByText('Confirmée sur ce téléphone',{exact:true}).waitFor();
  await page.reload();
  await page.locator('.tc-commercial').getByText('Livraison · Remettre un carton fictif').waitFor();
  assert.match(await page.locator('.tc-retour').innerText(),/Pantin/);
  assert.match(await page.locator('.tc-ligne .tc-nom').innerText(),/RDV 09:30/);
  assert.ok(await page.getByText('Confirmée sur ce téléphone',{exact:true}).isVisible());
  if (process.env.CAPS) await page.screenshot({path:path.join(process.env.CAPS,'tournee-vente-confirmee.png'),fullPage:true});
  assert.deepEqual(ext,[]); assert.deepEqual(errs,[]);await context.close();
});

test('Arrivé et Livré : idempotents, réouverture et historique exact, co-localisés distincts, pas de facture',async()=>{
  const {context,page,errs,ext}=await ouvrir(360,740,false);
  await page.evaluate(async()=>{
    await putMany('clients',[
      {id:901,nom:'Atelier FICTIF U',ville:'Montreuil',cp:'93100',ent:{lat:48.862,lng:2.442}},
      {id:902,nom:'Atelier FICTIF V',ville:'Montreuil',cp:'93100',ent:{lat:48.862,lng:2.442}}
    ]);
    const t=await lireTournees();t[aujourdhui()]={ids:[901,902],res:{}};await ecrireTournees(t);
  });
  await page.goto(origin+'/#/tournee-carte');
  const prochain=page.locator('.tc-prochain');
  const premier=prochain.getByRole('button',{name:'Arrivé',exact:true});
  await premier.evaluate(b=>{b.click(); b.click();});
  await prochain.getByRole('button',{name:'Arrivée notée',exact:true}).waitFor();
  await prochain.getByRole('button',{name:'Livré',exact:true}).click();
  await prochain.getByText('Prochain arrêt · Atelier FICTIF V').waitFor();
  const second=prochain.getByRole('button',{name:'Livré',exact:true});
  await second.evaluate(b=>{b.click(); b.click();});
  await page.getByText('Passages effectués : 2 · Livraisons : 2',{exact:true}).waitFor();
  await page.reload();
  await page.getByText('Passages effectués : 2 · Livraisons : 2',{exact:true}).waitFor();
  const data=await page.evaluate(async()=>({t:(await get('meta','tourneeCarte')).parJour[aujourdhui()],devis:(await getAll('devis')).length}));
  assert.deepEqual(Object.keys(data.t.journal['901']).sort(),['arrive','livre']);
  assert.deepEqual(Object.keys(data.t.journal['902']),['livre']);assert.equal(data.devis,0);
  await page.goto(origin+'/#/client/901');
  await page.getByText('Passages de tournée (1)',{exact:true}).click();
  assert.match(await page.locator('details[open]').getByText(/Arrivé .* Livré /).innerText(),/Arrivé/);
  assert.deepEqual(ext,[]);assert.deepEqual(errs,[]);await context.close();
});
