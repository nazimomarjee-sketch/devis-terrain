'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const {creer}=require('../scripts/serveur-demo.cjs');
const username='terrain-test',password='mot-de-passe-de-test-234';
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVH0AAAAASUVORK5CYII=','base64');
test('Clients → fiche Airtable exacte → photo synthétique, sans persistance puis masquée hors ligne',async()=>{
  const server=creer({user:username,pass:password,mode:'terrain-prive'});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
  try {
    const context=await browser.newContext({...devices['Galaxy S9+'],locale:'fr-FR',httpCredentials:{username,password,origin}});
    const id='recQWERTYASDFGHJK',id2='recAAAAAAAAAAAAAA',att='attQWERTYASDFGHJK', base='/api/fiches-airtable';
    const appels=[],nom='GARAGE FICHE SYNTHÉTIQUE',ville='Ville synthétique', errors=[];
    let refuser=false,holdFermer,held=false;
    await context.route(origin+'/auth/airtable/session',route=>route.fulfill({json:{disponible:true,active:true,secondesRestantes:60}}));
    await context.route(origin+base+'**',async route=>{
      const chemin=new URL(route.request().url()).pathname;
      appels.push(chemin);assert.equal(route.request().method(),'GET');
      if(refuser){held=true;await new Promise(r=>{holdFermer=r;});}
      try {
        if(chemin===base)return await route.fulfill({json:{fiches:[{id,nom,ville,total:1},{id:id2,nom,ville:'Autre ville',total:1}]}});
        if(chemin===base+'/'+id)return await route.fulfill({json:{id,nom,ville,total:1,photos:[{id:att}]}});
        if(chemin===base+'/'+id+'/photo/'+att)return await route.fulfill({contentType:'image/png',body:PNG});
        assert.fail(chemin);
      }catch(e){if(!refuser)throw e;}
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/#/clients');
    await page.getByRole('link',{name:'Fiches Airtable avec photos'}).click();
    await page.getByRole('heading',{name:'Fiches Airtable avec photos'}).waitFor();
    assert.deepEqual(appels,[]);
    const btn=()=>page.getByRole('button',{name:nom+' · '+ville,exact:true});
    const lister=()=>page.getByRole('button',{name:'Voir les fiches avec photos'}).click();
    await lister();await btn().click();
    await page.getByRole('heading',{name:nom}).waitFor();
    assert.deepEqual(appels,[base,base+'/'+id]);assert.equal(page.url(),origin+'/#/fiches-airtable');
    await page.getByRole('button',{name:'Voir la photo 1'}).click();
    const image=page.getByRole('img',{name:'Photo terrain 1'});
    await image.waitFor();
    await image.evaluate(e=>e.decode());
    const blob=await image.getAttribute('src');assert.match(blob,/^blob:/);
    assert.deepEqual(appels,[base,base+'/'+id,base+'/'+id+'/photo/'+att]);
    const sauvegarde=await page.evaluate(()=>ODICOLOR_BACKUP.read(DB.db));
    assert.doesNotMatch(JSON.stringify(sauvegarde),/GARAGE FICHE SYNTHÉTIQUE|recQWERTY|attQWERTY/);
    const cache=await page.evaluate(async()=>{const out=[];for(const k of await caches.keys())out.push(...await (await caches.open(k)).keys());return out.map(r=>r.url);});
    assert.ok(cache.every(x=>!x.includes('/api/fiches-airtable')));
    await context.setOffline(true);
    await image.waitFor({state:'detached'});
    await page.getByRole('heading',{name:nom}).waitFor({state:'detached'});
    assert.equal(await page.evaluate(async u=>{try{await fetch(u);return true;}catch{return false;}},blob),false);
    await context.setOffline(false);
    await lister();await btn().click();await page.getByRole('heading',{name:nom}).waitFor();
    refuser=true;await page.getByRole('button',{name:'Voir la photo 1'}).click();
    await new Promise((ok,ko)=>{const a=setInterval(()=>{if(held){clearInterval(a);clearTimeout(t);ok();}},10),t=setTimeout(()=>{clearInterval(a);ko(Error('photo non demandée'));},2000);});
    await page.getByRole('link',{name:'Retour aux clients du téléphone'}).click();
    holdFermer();
    await page.getByRole('link',{name:'Fiches Airtable avec photos'}).waitFor();
    assert.equal(await image.count(),0);assert.deepEqual(errors,[]);
  } finally {await browser.close();await new Promise(r=>server.close(r));}
});
