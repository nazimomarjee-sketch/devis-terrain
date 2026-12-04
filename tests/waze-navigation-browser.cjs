'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {chromium}=require('playwright');
test('Tournée Samsung émulée : adresse manquante, étape suivante individuelle, Waze sur étape et fiche',async()=>{
  const root=path.resolve(__dirname,'..');
  const app=http.createServer((req,res)=>{
    const p=new URL(req.url,'http://localhost').pathname;
    const f=path.resolve(root,'.'+(p==='/'?'/index.html':p));
    if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return;}
    res.setHeader('content-type',f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':'application/octet-stream');
    res.end(fs.readFileSync(f));
  });
  let browser;
  try {
    await new Promise((ok,ko)=>{app.once('error',ko);app.listen(0,'127.0.0.1',ok)});
    const origin='http://127.0.0.1:'+app.address().port;
    browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.CHROMIUM || undefined});
    const page=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true}),errs=[];
    page.on('pageerror',e=>errs.push(e.message));
    await page.route(u=>u.origin!==origin,r=>r.abort());
    await page.goto(origin+'/#/reglages');
    await page.getByRole('button',{name:'Télécharger une sauvegarde chiffrée',exact:true}).waitFor();
    await page.addStyleTag({content:'#v25-maj{display:none!important}'});
    await page.evaluate(async()=>{
      await putMany('clients',[
        {id:101,nom:'PREMIER FICTIF',ville:'Massy',cp:'91300'},
        {id:102,nom:'SECOND FICTIF',ent:{siren:'000000001',nom:'SECOND FICTIF',adresse:'10 rue des Tests 91120 Palaiseau',lat:48.75,lng:2.24,lu:'2026-11-30'}},
        {id:103,nom:'TROISIÈME FICTIF',ent:{siren:'000000002',nom:'TROISIÈME FICTIF',adresse:'20 rue de l’Été 91300 Massy',lu:'2026-11-30'}}
      ]);
      await ecrireTournees({[aujourdhui()]:{ids:[101,102,103],res:{}}});
    });
    await page.goto(origin+'/#/tournee');
    await page.getByText('Prochain arrêt : PREMIER FICTIF · adresse à vérifier.').waitFor();
    assert.equal(await page.getByRole('link',{name:/Waze : prochain arrêt/}).count(),0);
    await page.getByRole('button',{name:'SECOND FICTIF, détails'}).click();
    const second=page.getByRole('link',{name:'Ouvrir dans Waze : SECOND FICTIF'});
    const secondUrl='https://waze.com/ul?ll=48.750000,2.240000&navigate=yes';
    assert.equal(await second.getAttribute('href'),secondUrl);
    await page.getByRole('button',{name:'PREMIER FICTIF, détails'}).click();
    await page.locator('.t-liste .t-ligne').first().getByRole('button',{name:'Vu',exact:true}).click();
    const next=page.getByRole('link',{name:'Waze : prochain arrêt : SECOND FICTIF'});
    assert.equal(await next.getAttribute('href'),secondUrl);
    assert.deepEqual(await page.evaluate(()=>lireTournees().then(t=>t[aujourdhui()].ids)),[101,102,103]);
    await page.goto(origin+'/#/client/103');
    const fiche=page.getByRole('link',{name:'Ouvrir dans Waze : TROISIÈME FICTIF'});
    const u=new URL(await fiche.getAttribute('href'));
    assert.equal(u.searchParams.get('q'),'20 rue de l’Été 91300 Massy');
    assert.equal(await page.getByText('20 rue de l’Été 91300 Massy',{exact:true}).count(),1);
    assert.deepEqual(errs,[]);
  } finally {await browser?.close();if(app.listening)await new Promise(ok=>app.close(ok));}
});
