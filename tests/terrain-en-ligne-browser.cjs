'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const http=require('node:http'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const {chromium,devices}=require('playwright');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.woff2':'font/woff2'};
const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVH0AAAAASUVORK5CYII=','base64');
test('un ancien cache reste actif, mais la nouvelle entrée ouvre vrais menus et mêmes données sans effacement',async()=>{
  const {selectionEnLigne:choisir,htmlEnLigne}=await import('../workers/terrain-en-ligne.mjs');
  const old=await fs.mkdtemp(path.join(os.tmpdir(),'odicolor-ancien-controle-'));
  const origin='127.0.0.1';
  const id='recAAAAAAAAAAAAAA',att='attBBBBBBBBBBBBBB',nom='Garage fictif réseau',apis=[];
  let versionServeur=old;
  const srv=http.createServer(async(req,res)=>{
    const u=new URL(req.url,'http://'+origin), rp=u.pathname;
    const send=(b,type='application/json',status=200)=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store'});res.end(typeof b==='object'&&!Buffer.isBuffer(b)?JSON.stringify(b):b)};
    if(rp.startsWith('/api/')||rp.startsWith('/auth/')){
      apis.push(rp);
      if(rp==='/auth/airtable/session')return send({disponible:true,active:true,secondesRestantes:120,fournisseur:'cloudflare'});
      if(rp==='/api/accueil/aujourdhui')return send({source:'Airtable',date:'2026-12-04',
        actions:[{compte:'Garage test livraison',type:'Livraison',suite:'Récupérer le produit au dépôt'},
          {compte:'Garage test rappel',type:'Relance',suite:'Vérifier la prochaine action'}],
        laurent:{etat:'prevu',garage:'Garage test Laurent',zone:'93',nombre:4}});
      if(rp==='/api/charlie/portefeuille')return send({source:'airtable_import_ebp',nature:'portefeuille_non_factures',controle:'a_controler',
        depuis:2026,anneeFichier:2026,arreteConnu:false,totalCentimes:1390000,decembreCentimes:61234,decembreProvisoire:true});
      if(rp==='/api/comptes-airtable')return send({fiches:[{id,nom,ville:'Ville fictive',statut:'Prospect'}],suite:null});
      if(rp==='/api/comptes-airtable/'+id)return send({id,nom,ville:'Ville fictive',total:1,photos:[{id:att}]});
      if(rp==='/api/fiches-airtable/'+id+'/photo/'+att)return send(photo,'image/png');
      return send({erreur:'Fixture'},'application/json',404);
    }
    const sel=choisir(rp,u.search);
    if(sel?.refuse)return send('inconnu','text/plain',404);
    const file=sel?.cible??(rp==='/'?'/index.html':rp);
    if(!/^\/[A-Za-z0-9._/-]+$/.test(file)||file.includes('..'))return send('inconnu','text/plain',404);
    try {
      const b=await fs.readFile(path.join(sel?root:versionServeur,file));
      send(sel?.page?htmlEnLigne(b.toString('utf8')):b,mime[path.extname(file)]||'application/octet-stream');
    }catch{send('inconnu','text/plain',404);}
  });
  let browser;
  try {
    execFileSync('git',['archive','5728159057cb0b35df6423ee02ec26a225b9a379','-o',path.join(old,'old.tar')],{cwd:root});
    execFileSync('tar',['xf',path.join(old,'old.tar'),'-C',old]);
    await new Promise(r=>srv.listen(0,origin,r));const web='http://'+origin+':'+srv.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
    const ctx=await browser.newContext({...devices['Galaxy S9+'],locale:'fr-FR'});ctx.setDefaultTimeout(7500);
    const stale=await ctx.newPage();await stale.goto(web+'/#/charlie');
    await stale.waitForFunction(()=>window.ODICOLOR_PWA?.release);
    const oldRelease=await stale.evaluate(()=>window.ODICOLOR_PWA.release);
    await stale.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await stale.reload();
    await stale.waitForFunction(()=>navigator.serviceWorker.controller!==null&&typeof put==='function'&&Boolean(DB.db));
    await stale.evaluate(()=>put('meta',{intact:true},'debug-stockage-synthetique'));
    versionServeur=root;
    const page=await ctx.newPage();
    await page.goto(web+'/bureau/terrain/#/clients');
    assert.equal(await stale.evaluate(()=>window.ODICOLOR_PWA.release),oldRelease);
    await page.getByText('Version en ligne',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>!!navigator.serviceWorker.controller),true);
    assert.notEqual(await page.evaluate(()=>window.ODICOLOR_PWA.release),oldRelease);
    assert.equal(await page.evaluate(()=>window.ODICOLOR_PWA.terrainEnLigne),true);
    await page.getByRole('button',{name:/Garage fictif réseau/}).click();
    await page.getByRole('heading',{name:nom,exact:true}).waitFor();
    const couverture=page.getByRole('img',{name:'Photo terrain 1',exact:true});
    await couverture.waitFor();await couverture.evaluate(i=>i.decode());
    assert.deepEqual(await page.evaluate(()=>get('meta','debug-stockage-synthetique')),{intact:true});
    await page.getByRole('button',{name:'Nouvelle commande'}).click();
    await page.getByLabel('Référence produit').fill('CARTON-RECETTE');
    await page.getByRole('button',{name:'Enregistrer le brouillon'}).click();
    await page.getByText('Prix à confirmer',{exact:true}).waitFor();
    const numero=await page.getByText(/CMD-.*Brouillon/).innerText();
    await page.getByRole('link',{name:'Accueil',exact:true}).click();
    await page.getByRole('link',{name:'Nouvelle commande'}).click();
    await page.getByRole('button',{name:'Reprendre la commande'}).click();
    assert.equal(await page.getByLabel('Client',{exact:true}).inputValue(),id);
    await page.getByRole('button',{name:'Enregistrer le brouillon'}).click();
    await page.getByText(numero,{exact:true}).waitFor();
    assert.equal(await page.locator('article').filter({hasText:/CMD-/}).count(),1);
    await page.getByRole('link',{name:'Catalogue',exact:true}).click();
    await page.getByRole('link',{name:/Catalogues fournisseurs/}).click();
    await page.getByRole('link',{name:/catalogue officiel 2026\/27/}).waitFor();
    await page.goto(web+'/bureau/terrain/#/charlie');
    await page.getByRole('button',{name:'Parler à CHARLIE',exact:true}).click();
    await page.getByRole('textbox',{name:'Ta question',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Vérifier le micro local',exact:true}).isVisible(),false);
    await page.clock.setFixedTime(new Date('2026-12-04T10:00:00Z'));
    await page.getByRole('link',{name:'Accueil',exact:true}).click();
    await page.getByRole('heading',{name:'CA facturé HT ce mois',exact:true}).waitFor();
    await page.locator('.v23-releve').getByText(/612,34/).waitFor();
    assert.match(await page.locator('.v49-ca-resume').innerText(),/Non renseigné/);
    assert.match(await page.locator('.v23-releve').innerText(),/provisoire/);
    assert.equal(await page.getByRole('progressbar',{name:/Avancement indicatif/}).getAttribute('aria-valuenow'),'12');
    const jalon=await page.locator('.v23-jalons li[aria-current="date"]').innerText();
    assert.match(jalon,/Déc/);
    assert.match(jalon,/5\s000\s*€/);
    assert.doesNotMatch(jalon,/Indicatif/);
    assert.match(await page.locator('.v23-releve').innerText(),/de l’objectif de décembre/);
    assert.ok(apis.includes('/api/charlie/portefeuille'));
    await page.getByRole('heading',{name:'Aujourd’hui',exact:true}).waitFor();
    await page.getByText('Garage test livraison',{exact:true}).waitFor();
    await page.getByText('Garage test rappel',{exact:true}).waitFor();
    await page.getByText('Garage test Laurent',{exact:true}).waitFor();
    assert.match(await page.locator('.v23-aujourdhui').innerText(),/Premier garage prévu par Laurent · passage non confirmé/);
    assert.match(await page.locator('.v23-aujourdhui').innerText(),/état non vérifié ici/);
    assert.equal(await page.getByRole('textbox',{name:'Ta question à CHARLIE',exact:true}).count(),0);

    assert.ok(apis.includes('/api/comptes-airtable'));
    assert.equal(stale.isClosed(),false);
  } finally {await browser?.close(); await new Promise(r=>srv.close(r)); await fs.rm(old,{force:true,recursive:true});}
});
