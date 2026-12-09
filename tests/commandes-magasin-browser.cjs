'use strict';
// Rendez-vous avec heure et intégration à la tournée (émulation Chromium, Galaxy S9+, réseau coupé). DONNÉES FICTIVES. Émulation ≠ vrai Samsung.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium,devices}=require('playwright');
async function fermerBanniere(page){
  const bouton=page.getByRole('button',{name:'Plus tard',exact:true});
  if(await bouton.isVisible()) await bouton.click();
}
const root=path.resolve(__dirname,'..');let browser,server,origin;
before(async()=>{
  server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,file=path.resolve(root,'.'+(p==='/'?'/index.html':p));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream');res.setHeader('Cache-Control','no-store');res.end(fs.readFileSync(file));});
  await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r)});origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',headless:true,args:['--no-sandbox']});
});
after(async()=>{await browser?.close();if(server?.listening)await new Promise(r=>server.close(r));});
test('commande via fiche, persistance et sauvegarde ; aucune requête vers Mohamed',async()=>{
  const context=await browser.newContext({...devices['Galaxy S9+']});
  const page=await context.newPage(),errors=[],externe=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route(u=>!u.href.startsWith(origin),r=>{externe.push(r.request().url());return r.abort()});
  await page.goto(origin+'/#/reglages');
  await page.getByRole('button',{name:'Télécharger une sauvegarde chiffrée',exact:true}).waitFor();
  await page.evaluate(async()=>{await putMany('clients',[{id:1,nom:'Garage fictif',ville:'Massy',statutCrm:'client'}]);await put('meta',{...S,respNom:'Mohamed',respTel:'0600000000'},'settings');});
  await page.reload();await page.getByRole('button',{name:'Télécharger une sauvegarde chiffrée',exact:true}).waitFor();
  await page.goto(origin+'/#/');await fermerBanniere(page);
  await page.getByRole('link',{name:'Nouvelle commande'}).first().click();
  await page.getByLabel('Client',{exact:true}).selectOption('local:1');
  await page.getByLabel('Référence produit').fill('CARTON-FICTIF');
  await page.getByRole('button',{name:'Enregistrer le brouillon'}).click();
  await page.getByText('Prix à confirmer',{exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:/Envoyer à Mohamed/}).count(),0);
  const numero=await page.getByText(/CMD-.*Brouillon/).innerText();
  const restaure=await page.evaluate(async()=>{
    const api=ODICOLOR_BACKUP,source=await api.read(DB.db);
    const {file}=await api.encodeChiffre(source,'phrase fictive de restauration');
    const copie=await api.decode(file,{phrase:'phrase fictive de restauration'});
    const db=await new Promise((ok,ko)=>{const r=indexedDB.open('recette-vierge',2);r.onupgradeneeded=()=>api.schema(r.result);r.onsuccess=()=>ok(r.result);r.onerror=()=>ko(r.error);});
    await api.restore(db,copie,{requireEmpty:true});const contenu=await api.read(db);db.close();
    return contenu.meta.filter(([k])=>k.startsWith('commande-magasin-v1:')).map(([,v])=>[v.numero,v.total,v.statut]);
  });
  assert.deepEqual(restaure,[[numero.split(' · ')[0],null,'Brouillon']]);
  await page.goto(origin+'/#/client/1');await fermerBanniere(page);
  await page.getByRole('link',{name:'Nouvelle commande'}).click();
  await page.getByRole('button',{name:'Reprendre la commande'}).click();
  assert.equal(await page.getByLabel('Référence produit').inputValue(),'CARTON-FICTIF');
  await page.getByLabel('Quantité').fill('3');
  await page.getByLabel('Prix unitaire HT',{exact:true}).fill('9,99');
  await page.getByLabel('Remise en %').fill('10');
  await page.getByLabel('Conditions de règlement vérifiées').check();
  await page.getByRole('button',{name:'Enregistrer et vérifier'}).click();
  const link=page.getByRole('link',{name:/Envoyer à Mohamed/});
  await page.getByText(/Vérifier la commande · 26,97/).click();
  await link.waitFor({timeout:5000}).catch(async e=>{throw Error((await page.locator('#app').innerText()).slice(-1800),{cause:e})});
  aMatch(await link.getAttribute('href'),/^https:\/\/wa.me\/33600000000\?text=/);
  await page.reload();await fermerBanniere(page);await page.getByText(/Vérifier la commande · 26,97/).click();await link.waitFor({timeout:5000}).catch(async e=>{throw Error((await page.locator('#app').innerText()).slice(-1800),{cause:e})});await fermerBanniere(page);
  const b=await page.evaluate(async()=>{const d=await ODICOLOR_BACKUP.read(DB.db),{file}=await ODICOLOR_BACKUP.encodeChiffre(d,'phrase de test commande 2026'),o=await ODICOLOR_BACKUP.decode(file,{phrase:'phrase de test commande 2026'});return o.stores.meta.find(([k])=>k.startsWith('commande-magasin-v1:'))[1];});
  assert.equal(b.total,2697);assert.equal(b.statut,'À envoyer');
  assert.equal(b.numero,numero.split(' · ')[0]);
  assert.equal(await page.locator('article').filter({hasText:/CMD-/}).count(),1);
  const interception=context.waitForEvent('request',r=>r.url().startsWith('https://wa.me/'));
  await link.click();const requete=await interception;
  assert.match(new URL(requete.url()).searchParams.get('text'),/Total HT : 26,97/);
  await page.goto(origin+'/#/commandes-magasin/1');await fermerBanniere(page);
  await page.getByText(/Vérifier la commande · 26,97/).click();
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'J’ai envoyé le message'}).click();
  await page.getByText(/CMD-.*Transmise/).waitFor();
  assert.equal(await link.count(),0);assert.equal(externe.filter(u=>u.includes('wa.me')).length,1);
  assert.deepEqual(errors,[]);await context.close();
});
const aMatch=(text,pattern)=>assert.match(text,pattern);
test('une fiche Airtable rechargée ne montre pas les commandes d’un autre garage ; démo fermée',async()=>{
 const context=await browser.newContext({...devices['Galaxy S9+']});const page=await context.newPage();
 await context.route(u=>!u.href.startsWith(origin),r=>r.abort());
 await page.goto(origin+'/#/reglages');await page.getByRole('button',{name:'Télécharger une sauvegarde chiffrée',exact:true}).waitFor();
 await page.evaluate(async()=>{
   for (const [i,clientId,client] of [[1,'recAAAAAAAAAAAAAA','Garage A attendu'],[2,'recBBBBBBBBBBBBBB','Garage B à ne pas afficher']]){
     const m=window.ODICOLOR_COMMANDES,c=m.construire({clientId,client,mode:'retrait',lignes:[{ref:'TEST',q:1,pu:5}]},{uuid:'01234567-abcd-4567-8abc-0123456789a'+i,date:new Date().toISOString()});
     await put('meta',c,m.PREFIX+c.id);
   }
 });
 await page.goto(origin+'/#/commandes-magasin/recAAAAAAAAAAAAAA');await page.reload();
 await page.getByText('Garage A attendu',{exact:true}).waitFor();
 assert.equal(await page.getByText('Garage B à ne pas afficher').count(),0);
 assert.equal(await page.getByRole('link',{name:/Envoyer à Mohamed/}).count(),0);
 await page.evaluate(()=>put('meta',{active:true},'demo'));await page.reload();
 await page.getByText('Garage A attendu',{exact:true}).waitFor({state:'hidden'});
 await page.locator('#titre').filter({hasText:'Introuvable'}).waitFor();
 await context.close();
});
