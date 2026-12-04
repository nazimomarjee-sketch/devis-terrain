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
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
    const context=await browser.newContext({...devices['Galaxy S9+'],locale:'fr-FR',httpCredentials:{username,password,origin}});
    const id='recQWERTYASDFGHJK',id2='recAAAAAAAAAAAAAA',att='attQWERTYASDFGHJK', base='/api/fiches-airtable';
    const appels=[],nom='GARAGE FICHE SYNTHÉTIQUE',ville='Ville synthétique', errors=[];
    let refuser=false,holdFermer,held=false;
    await context.route(origin+'/auth/airtable/session',route=>route.fulfill({json:{disponible:true,active:true,secondesRestantes:60}}));
    await context.route(origin+base+'**',async route=>{
      const chemin=new URL(route.request().url()).pathname;
      appels.push(chemin);assert.equal(route.request().method(),'GET');
      if(refuser&&chemin.includes('/photo/')){held=true;await new Promise(r=>{holdFermer=r;});}
      try {
        if(chemin===base)return await route.fulfill({json:{fiches:[{id,nom,ville,total:1},{id:id2,nom,ville:'Autre ville',total:1}]}});
        if(chemin===base+'/'+id)return await route.fulfill({json:{id,nom,ville,total:1,photos:[{id:att}]}});
        if(chemin===base+'/'+id+'/photo/'+att)return await route.fulfill({contentType:'image/png',body:PNG});
        assert.fail(chemin);
      }catch(e){if(!refuser)throw e;}
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/#/fiches-airtable');
    await page.getByRole('heading',{name:'Fiches Airtable avec photos'}).waitFor();
    assert.deepEqual(appels,[]);
    const btn=()=>page.getByRole('button',{name:nom+' · '+ville,exact:true});
    const lister=()=>page.getByRole('button',{name:'Voir les fiches avec photos'}).click();
    await lister();await btn().click();
    await page.getByRole('heading',{name:nom}).waitFor();
    assert.equal(page.url(),origin+'/#/fiches-airtable');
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
    refuser=true;await lister();await btn().click();await page.getByRole('heading',{name:nom}).waitFor();
    await new Promise((ok,ko)=>{const a=setInterval(()=>{if(held){clearInterval(a);clearTimeout(t);ok();}},10),t=setTimeout(()=>{clearInterval(a);ko(Error('photo non demandée'));},2000);});
    await page.getByRole('link',{name:'Retour aux clients du téléphone'}).click();
    holdFermer();
    await page.getByRole('heading',{name:'Clients enregistrés sur ce téléphone'}).waitFor();
    assert.equal(await image.count(),0);assert.deepEqual(errors,[]);
  } finally {await browser?.close();await new Promise(r=>server.close(r));}
});
test('Clients affiche d’abord les fiches Airtable sans photo, page suivante, statut, et Waze seulement sur la fiche exacte',async()=>{
  const server=creer({user:username,pass:password,mode:'terrain-prive'});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
    const context=await browser.newContext({...devices['Galaxy S9+'],locale:'fr-FR',httpCredentials:{username,password,origin}});
    const id='recQWERTYASDFGHJK',id2='recAAAAAAAAAAAAAA', base='/api/comptes-airtable',next='c3ludGhldGlxdWU';
    const appels=[],nom='GARAGE SANS PHOTO',ville='Ville synthétique',errors=[];
    await context.route(origin+'/auth/airtable/session',route=>route.fulfill({json:{disponible:true,active:true,secondesRestantes:60}}));
    await context.route(origin+base+'**',async route=>{
      const chemin=new URL(route.request().url()).pathname;appels.push(chemin);
      if(chemin===base)return route.fulfill({json:{fiches:[{id,nom,ville,statut:'À exclure'}],suite:next}});
      if(chemin===base+'/page/'+next)return route.fulfill({json:{fiches:[{id:id2,nom:'AUTRE FICHE',ville,statut:'Client'}],suite:null}});
      if(chemin===base+'/'+id)return route.fulfill({json:{id,nom,ville,statut:'À exclure',adresse:'2 rue Fictive 12345 Ville synthétique',total:0,photos:[]}});
      assert.fail(chemin);
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/#/clients');
    const fiche=page.getByRole('button',{name:nom+' · '+ville,exact:true});
    await fiche.waitFor();
    assert.deepEqual(appels,[base]);
    await page.getByRole('heading',{name:'Clients enregistrés sur ce téléphone'}).waitFor();
    await page.getByText('À exclure',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Voir plus de fiches Airtable'}).click();
    await page.getByRole('button',{name:/AUTRE FICHE/}).waitFor();
    await fiche.click();
    await page.getByRole('heading',{name:nom}).waitFor();
    assert.deepEqual(appels,[base,base+'/page/'+next,base+'/'+id]);
    const w=page.getByRole('link',{name:'Ouvrir cette adresse dans Waze'});
    assert.equal(await w.getAttribute('href'),'https://waze.com/ul?navigate=yes&q='+encodeURIComponent('2 rue Fictive 12345 Ville synthétique'));
    await page.getByText('Aucune photo terrain disponible.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:/Agrandir la photo/}).count(),0);
    assert.equal(await page.getByRole('link',{name:'Appeler ce garage'}).count(),0);
    await page.getByRole('button',{name:'Fermer la fiche privée'}).click();
    await page.getByRole('heading',{name:nom}).waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
  } finally {await browser?.close();await new Promise(r=>server.close(r));}
});
test('fiche terrain mobile : photo dans le bandeau sans action, état, contact et prochaine action au-dessus du défilement',async()=>{
  const server=creer({user:username,pass:password,mode:'terrain-prive'});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
    const id='recBBBBBBBBBBBBBB',att1='attBBBBBBBBBBBBBB',att2='attCCCCCCCCCCCCCC';
    const base='/api/comptes-airtable',media='/api/fiches-airtable/'+id+'/photo/';
    for(const viewport of [{width:360,height:740},{width:320,height:658}]){
      const ctx=await browser.newContext({...devices['Galaxy S9+'],viewport,locale:'fr-FR',httpCredentials:{username,password,origin}});
      try {
        const appels=[],errors=[],nom='GARAGE ATELIER DÉMONSTRATION',ville='94000 Ville fictive';
        await ctx.route(origin+'/auth/airtable/session',r=>r.fulfill({json:{disponible:true,active:true,secondesRestantes:60}}));
        await ctx.route(origin+'/api/**',r=>{
          const p=new URL(r.request().url()).pathname;appels.push(p);
          assert.equal(r.request().method(),'GET');assert.equal(r.request().postData(),null);
          if(p===base)return r.fulfill({json:{fiches:[{id,nom,ville,statut:'Prospect'}],suite:null}});
          if(p===base+'/'+id)return r.fulfill({json:{id,nom,ville,statut:'Prospect',adresse:'2 rue Fictive',total:2,photos:[{id:att1},{id:att2}],
            travail:{segment:'B',telephone:'0123456789',contact:{nom:'Prénom Démo',role:'Responsable peinture',telephone:'01 23 45 67 89'},
              prochaineRelance:{date:'2026-12-10',libelle:'Confirmer le passage'},
              derniereInteraction:{date:'2026-12-01',libelle:'Passage atelier'},
              visites:[{date:'2026-12-01',libelle:'Passage atelier'}],actions:[{date:null,libelle:'Préparer une offre',statut:'À faire'}],
              opportunites:[{libelle:'Offre fictive',etape:'Conquête'}],lectures:{visites:'disponible',contacts:'disponible',actions:'disponible',opportunites:'disponible'}}}});
          if(p===media+att1||p===media+att2)return r.fulfill({contentType:'image/png',body:process.env.ODICOLOR_FICHE_FIXTURE_PNG?require('node:fs').readFileSync(process.env.ODICOLOR_FICHE_FIXTURE_PNG):PNG});
          return r.fulfill({status:404});
        });
        const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
        await page.goto(origin+'/#/clients');
        const row=page.getByRole('button',{name:nom+' · '+ville,exact:true});
        await row.waitFor();assert.deepEqual(appels,[base]);
        await row.click();
        const hero=page.locator('.odic-fiche-hero'), cover=hero.getByRole('img',{name:'Photo terrain 1'});
        await cover.waitFor();await cover.evaluate(e=>e.decode());
        assert.deepEqual(appels,[base,base+'/'+id,media+att1]);
        assert.equal(await hero.getByRole('heading',{name:nom}).count(),1);
        assert.equal(await hero.getByText('Prospect',{exact:true}).count(),1);
        assert.equal(await hero.getByText('Segment B',{exact:true}).count(),1);
        const appeler=page.getByRole('link',{name:'Appeler ce garage'});
        const waze=page.getByRole('link',{name:'Ouvrir cette adresse dans Waze'});
        assert.equal(await appeler.getAttribute('href'),'tel:0123456789');
        assert.equal(await waze.getAttribute('href'),'https://waze.com/ul?navigate=yes&q='+encodeURIComponent('2 rue Fictive 94000 Ville fictive'));
        for(const c of [appeler,waze]){
          const b=await c.boundingBox();assert.ok(b.height>=44&&b.height<=48,JSON.stringify(b));
        }
        for(const c of [page.getByText('Confirmer le passage',{exact:false}),page.getByText('Prénom Démo',{exact:false})]){
          const b=await c.boundingBox();assert.ok(b.y>=0&&b.y+b.height<=viewport.height,JSON.stringify({b,viewport}));
        }
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),viewport.width);
        if(process.env.ODICOLOR_FICHE_CAPTURE&&viewport.width===360)await page.screenshot({path:process.env.ODICOLOR_FICHE_CAPTURE});
        await page.getByRole('button',{name:'Agrandir la photo terrain'}).click();
        assert.equal(await hero.getByRole('button',{name:'Réduire la photo terrain'}).getAttribute('aria-expanded'),'true');
        await hero.getByRole('button',{name:'Réduire la photo terrain'}).click();
        const ancienne=await cover.getAttribute('src');
        await page.getByRole('button',{name:'Photo suivante'}).click();
        await hero.getByRole('img',{name:'Photo terrain 2'}).waitFor();
        assert.equal(await page.evaluate(u=>fetch(u).then(()=>true,()=>false),ancienne),false);
        await page.getByText('Historique terrain',{exact:true}).click();
        await page.getByText('Offre fictive · Conquête',{exact:true}).waitFor();
        assert.deepEqual(appels,[base,base+'/'+id,media+att1,media+att2]);
        assert.deepEqual(errors,[]);
      } finally {await ctx.close();}
    }
  } finally {await browser?.close();await new Promise(r=>server.close(r));}
});
