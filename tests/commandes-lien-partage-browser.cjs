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
  browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
});
after(async()=>{await browser?.close();if(server?.listening)await new Promise(r=>server.close(r));});
test('fiche client : lien « Envoyer à Mohamed (suivi partagé) » seulement si le lien est réglé, client transmis, ancienne commande locale conservée',async()=>{
  const context=await browser.newContext({...devices['Galaxy S9+']});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/#/reglages');
  await page.getByRole('button',{name:'Télécharger une sauvegarde chiffrée',exact:true}).waitFor();
  await page.evaluate(async()=>{await putMany('clients',[{id:1,nom:'Garage & fictif',ville:'Massy',statutCrm:'client'}]);});
  await page.goto(origin+'/#/client/1');await fermerBanniere(page);
  await page.getByRole('link',{name:'Nouvelle commande'}).first().waitFor();
  assert.equal(await page.getByRole('link',{name:/suivi partagé/}).count(),0); // pas de lien tant que l'adresse n'est pas réglée
  await page.evaluate(async()=>{await put('meta',{...S,commandesUrl:'https://commandes.example.invalid'},'settings');});
  await page.reload();await fermerBanniere(page);
  const lien=page.getByRole('link',{name:/Envoyer à Mohamed \(suivi partagé\)/});await lien.waitFor();
  const href=await lien.getAttribute('href');
  assert.equal(href,'https://commandes.example.invalid/#/nouvelle?client='+encodeURIComponent('Garage & fictif'));
  assert.equal(await lien.getAttribute('rel'),'noopener');
  await page.evaluate(async()=>{await put('meta',{...S,commandesUrl:'javascript:alert(1)'},'settings');});
  await page.reload();await fermerBanniere(page);await page.getByRole('link',{name:'Nouvelle commande'}).first().waitFor();
  assert.equal(await page.getByRole('link',{name:/suivi partagé/}).count(),0); // lien invalide ignoré
  assert.deepEqual(errors,[]);
  await context.close();
});
