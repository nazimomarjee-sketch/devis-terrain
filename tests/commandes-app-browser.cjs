'use strict';
// Recette navigateur FICTIVE de l'application Commandes : le vrai Worker + DO SQLite émulé, Chromium en émulation Samsung (Galaxy S9+) et PC magasin.
// Émulation ≠ vrai Samsung : ce test ne vaut pas recette réelle.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {chromium,devices}=require('playwright');
let browser,S,jV,jM,idV,sortie;
const CAPT=process.env.ODICOLOR_CAPTURE_DIR;
before(async()=>{
  require('node:child_process').execFileSync(process.execPath,[path.resolve(__dirname,'../scripts/preparer-assets-commandes.cjs')],{stdio:'ignore'});
  const {demarrer}=await import('./_serveur-commandes.mjs');
  S=await demarrer({fichierSqlite:path.join(fs.mkdtempSync(path.join(os.tmpdir(),'cmd-')),'m1.sqlite')});
  const v=await S.admin('POST','/appareils',{nom:'Samsung Nazim',utilisateur:'nazim',role:'vendeur'}),m=await S.admin('POST','/appareils',{nom:'Poste magasin',utilisateur:'mohamed',role:'magasin'});
  jV=v.corps.jeton;idV=v.corps.id;jM=m.corps.jeton;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
});
after(async()=>{await browser?.close();await S?.fermer();});
async function profil(jeton,opts){
  const ctx=await browser.newContext(opts),page=await ctx.newPage(),erreurs=[],externes=[];
  page.on('pageerror',e=>erreurs.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&!/net::ERR|Failed to load resource/.test(m.text()))erreurs.push(m.text());});
  await ctx.route(u=>!u.href.startsWith(S.origine),r=>{externes.push(r.request().url());return r.abort();});
  await page.goto(S.origine+'/#/appairer/'+jeton);
  return {ctx,page,erreurs,externes};
}
const samsung={...devices['Galaxy S9+']},pc={viewport:{width:1280,height:800}};
async function capture(page,nom){if(CAPT){fs.mkdirSync(CAPT,{recursive:true});await page.screenshot({path:path.join(CAPT,nom+'.png'),fullPage:true});}}
async function creer(page,{produit='CARTON-FICT',prix='9,99',urgent=false,note=''}={}){
  await page.getByRole('button',{name:'＋ Nouvelle commande'}).click();
  await page.getByLabel('Garage',{exact:true}).fill('Garage fictif');
  await page.getByLabel('Référence produit').fill(produit);
  if(prix)await page.getByLabel('Prix HT unitaire').fill(prix);
  if(note)await page.getByLabel('Commentaire pour Mohamed').fill(note);
  if(urgent)await page.getByLabel('Commande urgente').check();
  await page.getByLabel('Conditions de règlement vérifiées').check();
  await page.getByRole('button',{name:'Envoyer à Mohamed'}).click();
}
test('parcours complet vendeur (Samsung) ↔ magasin (PC) avec urgence, commentaire, indisponibilité, livraison avec preuve',async()=>{
  const v=await profil(jV,samsung),m=await profil(jM,pc);
  try{
    await v.page.getByText(/nazim · Vendeur/).waitFor();await m.page.getByText(/mohamed · Magasin/).waitFor();
    assert.equal(v.page.url().includes('appairer'),false); // jeton retiré de l'adresse
    await creer(v.page,{urgent:true,note:'Vendredi avant 10 h'});
    await v.page.getByText('Envoyée · réception non confirmée').waitFor();
    assert.equal(await v.page.getByText('Reçue par Mohamed').count(),0); // pas de fausse confirmation
    await capture(v.page,'vendeur-samsung-envoyee');
    await m.page.getByRole('button',{name:'Actualiser'}).click();
    await m.page.getByText('URGENT').waitFor();await m.page.getByText('Commentaire : Vendredi avant 10 h').waitFor();
    await capture(m.page,'magasin-pc-nouvelles');
    await m.page.getByRole('button',{name:'Confirmer la réception'}).click();
    await v.page.getByRole('button',{name:'Actualiser'}).click();
    await v.page.getByText('Reçue par Mohamed ✔').first().waitFor();
    // indisponibilité signalée par le magasin, visible côté vendeur
    await m.page.getByRole('button',{name:'En cours (1)'}).click();
    await m.page.getByRole('button',{name:'Signaler un produit indisponible'}).click();
    await m.page.getByLabel('Indisponible CARTON-FICT').check();await m.page.getByLabel('Motif CARTON-FICT').fill('Rupture, retour jeudi');
    await m.page.getByRole('button',{name:'Enregistrer le signalement'}).click();
    await v.page.getByRole('button',{name:'Actualiser'}).click();
    await v.page.getByText('CARTON-FICT : Rupture, retour jeudi').waitFor();
    await capture(v.page,'vendeur-samsung-indispo');
    await m.page.getByRole('button',{name:'Préparation en cours'}).click();
    await m.page.getByRole('button',{name:'Commande prête'}).click();
    await m.page.getByRole('button',{name:'Livrer (preuve de remise)'}).click();
    await m.page.getByRole('button',{name:'Confirmer la livraison'}).click();
    await m.page.getByText(/Indique qui a reçu/).waitFor(); // preuve obligatoire
    await m.page.getByLabel('Preuve de remise (obligatoire)').fill('Reçu par M. Dupont, bon 1234');
    await m.page.getByRole('button',{name:'Confirmer la livraison'}).click();
    await m.page.getByRole('button',{name:'Historique (1)'}).click();
    await m.page.getByText('Livrée').first().waitFor();
    await v.page.getByRole('button',{name:'Actualiser'}).click();
    await v.page.getByText('Livrée',{exact:true}).first().waitFor();
    assert.equal(await v.page.getByText('Facturée (EBP)').count(),0); // jamais facturée sans pièce EBP
    // format mobile : pas de défilement horizontal, boutons ≥ 44 px
    const larg=await v.page.evaluate(()=>({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,min:Math.min(...[...document.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height))}));
    assert.ok(larg.sw<=larg.cw+1,'défilement horizontal sur mobile');assert.ok(larg.min>=44,'bouton trop petit : '+larg.min);
    for(const x of [v,m]){assert.deepEqual(x.erreurs,[]);assert.deepEqual(x.externes,[]);}
  }finally{await v.ctx.close();await m.ctx.close();}
});
test('hors connexion : commande enregistrée sur le téléphone puis envoyée seule au retour du réseau, sans doublon, même après redémarrage du serveur',async()=>{
  const v=await profil(jV,samsung),m=await profil(jM,pc);
  try{
    await v.page.getByText(/nazim · Vendeur/).waitFor();
    const avant=(await S.ctl.requetes.length);
    await v.ctx.setOffline(true);
    await v.page.evaluate(()=>window.dispatchEvent(new Event('offline')));
    await creer(v.page,{produit:'HORS-LIGNE',prix:'5'});
    await v.page.getByText(/enregistrée\(s\) sur ce téléphone/).waitFor();
    await v.page.getByText(/Hors connexion · 1 en attente/).waitFor();
    // la file survit à un rechargement hors connexion
    await v.page.reload();await v.page.getByText(/Hors connexion · 1 en attente/).waitFor({timeout:15000});
    S.ctl.redemarrerDO(); // le serveur redémarre pendant la coupure
    await v.ctx.setOffline(false);await v.page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await v.page.getByText('En ligne',{exact:true}).waitFor({timeout:15000});
    await v.page.getByText('HORS-LIGNE').first().waitFor();
    await m.page.getByRole('button',{name:'Actualiser'}).click();
    await m.page.getByText('HORS-LIGNE').waitFor();
    const n=(await S.admin('GET','/sauvegarde')).corps.etat.commandes.filter(c=>c.lignes[0].ref==='HORS-LIGNE').length;assert.equal(n,1);
    await v.page.getByRole('button',{name:'Actualiser'}).click();assert.equal(await v.page.getByText('HORS-LIGNE').count(),1);
    for(const x of [v,m])assert.deepEqual(x.erreurs,[]);
  }finally{await v.ctx.close();await m.ctx.close();}
});
test('serveur injoignable puis rétabli : l’envoi reprend avec le même identifiant, aucun doublon',async()=>{
  const v=await profil(jV,samsung);
  try{
    await v.page.getByText(/nazim · Vendeur/).waitFor();
    S.ctl.coupure=true;
    await creer(v.page,{produit:'COUPURE-SERV',prix:'7'});
    await v.page.getByText(/Hors connexion · 1 en attente/).waitFor({timeout:20000});
    S.ctl.coupure=false;
    await v.page.getByRole('button',{name:'Actualiser'}).click();
    await v.page.getByText('En ligne',{exact:true}).waitFor({timeout:15000});await v.page.getByText('COUPURE-SERV').waitFor();
    assert.equal((await S.admin('GET','/sauvegarde')).corps.etat.commandes.filter(c=>c.lignes[0].ref==='COUPURE-SERV').length,1);
  }finally{await v.ctx.close();}
});
test('« Prix à confirmer » : envoi sans prix, le vendeur chiffre ensuite',async()=>{
  const v=await profil(jV,samsung),m=await profil(jM,pc);
  try{
    await v.page.getByText(/nazim · Vendeur/).waitFor();
    await creer(v.page,{produit:'SANS-PRIX',prix:''});
    await v.page.getByText('Prix à confirmer').first().waitFor();
    await m.page.getByRole('button',{name:'Actualiser'}).click();await m.page.getByText(/SANS-PRIX .* Prix à confirmer/).waitFor();
    await v.page.getByRole('button',{name:'Saisir les prix à confirmer'}).first().click();
    await v.page.getByLabel('Prix HT SANS-PRIX').fill('12,50');await v.page.getByRole('button',{name:'Enregistrer les prix'}).click();
    await v.page.getByText(/SANS-PRIX .* 12,50/).waitFor({timeout:15000});
  }finally{await v.ctx.close();await m.ctx.close();}
});
test('entrée depuis une fiche client (lien profond) : client prérempli et verrouillé',async()=>{
  const v=await profil(jV,samsung);
  try{
    await v.page.getByText(/nazim · Vendeur/).waitFor();
    await v.page.goto(S.origine+'/#/nouvelle?clientId=recBBBBBBBBBBBBBB&client=Garage%20de%20la%20fiche');
    await v.page.getByRole('heading',{name:'Nouvelle commande'}).waitFor();
    assert.equal(await v.page.getByLabel('Garage',{exact:true}).inputValue(),'Garage de la fiche');
    assert.equal(await v.page.getByLabel('Garage',{exact:true}).getAttribute('readonly')!==null,true);
  }finally{await v.ctx.close();}
});
test('révocation d’un appareil : accès refusé immédiatement, aucune donnée affichée ; données XSS affichées en texte',async()=>{
  const a=await S.admin('POST','/appareils',{nom:'Tel perdu',utilisateur:'perdu',role:'vendeur'});
  const p=await profil(a.corps.jeton,samsung);
  try{
    await p.page.getByText(/perdu · Vendeur/).waitFor();
    await creer(p.page,{produit:'<img src=x onerror=alert(1)>',prix:'1'});
    await p.page.getByText('<img src=x onerror=alert(1)>',{exact:false}).first().waitFor();
    assert.equal(await p.page.locator('#app img').count(),0);
    assert.equal((await S.admin('POST','/revoquer',{id:a.corps.id})).statut,200);
    await p.page.getByRole('button',{name:'Actualiser'}).click();
    await p.page.getByRole('heading',{name:'Accès refusé ou révoqué'}).waitFor();
    assert.equal(await p.page.getByText('<img').count(),0);
    // la page seule, sans jeton, ne donne accès à rien
    const brut=await fetch(S.origine+'/api/commandes');assert.equal(brut.status,401);
    const csp=(await fetch(S.origine+'/')).headers.get('content-security-policy');assert.match(csp,/default-src 'none'/);assert.doesNotMatch(csp,/unsafe-inline/);
  }finally{await p.ctx.close();}
});
