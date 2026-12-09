'use strict';
// Worker d'entrée : routage, refus d'origine, aucun Durable Object créé pour un identifiant inconnu, en-têtes de sécurité.
const {test}=require('node:test');const a=require('node:assert/strict');
async function monde(){
 const worker=(await import('../workers/commandes-app.mjs')).default;let gets=0,derniere=null;
 const env={ODICOLOR_MAGASINS:'M1,M2',ASSETS:{fetch:async r=>new Response('<html lang="fr">'+new URL(r.url).pathname,{status:new URL(r.url).pathname==='/absent.js'?404:200})},
  MAGASIN:{idFromName:x=>x,get:id=>{gets++;return {fetch:async r=>{derniere={id,url:r.url,magasin:r.headers.get('x-magasin'),methode:r.method};return new Response(JSON.stringify({ok:true}),{status:200});}};}}};
 const appel=(m,u,h={},corps)=>worker.fetch(new Request('https://app.invalid'+u,{method:m,headers:h,body:corps}),env);
 return {appel,get gets(){return gets},get derniere(){return derniere}};
}
const T='Bearer M1.'+'a'.repeat(48);
test('en-têtes de sécurité stricts sur toutes les réponses, page servie sans cache partagé',async()=>{
 const w=await monde();for(const u of ['/','/app.js','/inconnu']){
  const r=await w.appel('GET',u);a.match(r.headers.get('content-security-policy'),/default-src 'none'/);a.doesNotMatch(r.headers.get('content-security-policy'),/unsafe/);
  a.equal(r.headers.get('x-content-type-options'),'nosniff');a.equal(r.headers.get('x-frame-options'),'DENY');a.equal(r.headers.get('referrer-policy'),'no-referrer');
 }
 a.equal((await w.appel('GET','/')).status,200);a.equal((await w.appel('GET','/index.html')).status,404);a.equal((await w.appel('GET','/app.js?x=1')).status,404);
 a.equal((await w.appel('GET','/../wrangler.jsonc')).status,404);a.equal((await w.appel('PUT','/')).status,405);a.equal((await w.appel('DELETE','/api/commandes')).status,405);
});
test('API : jeton requis, magasin inconnu sans effet (aucun DO créé), origine croisée refusée',async()=>{
 const w=await monde();
 a.equal((await w.appel('GET','/api/commandes')).status,401);
 a.equal((await w.appel('GET','/api/commandes',{authorization:'Bearer zzz'})).status,401);
 a.equal((await w.appel('GET','/api/commandes',{authorization:'Bearer M9.'+'a'.repeat(48)})).status,401);
 a.equal(w.gets,0);
 a.equal((await w.appel('GET','/api/commandes',{authorization:T,'sec-fetch-site':'cross-site'})).status,403);
 a.equal((await w.appel('POST','/api/commandes/creer',{authorization:T,origin:'https://evil.invalid'},'{}')).status,403);
 a.equal(w.gets,0);
 const r=await w.appel('GET','/api/commandes',{authorization:T,'sec-fetch-site':'same-origin'});a.equal(r.status,200);a.equal(w.gets,1);a.equal(w.derniere.magasin,'M1');
 a.equal(r.headers.get('cache-control'),'no-store');a.equal(r.headers.get('access-control-allow-origin'),null);
 await w.appel('POST','/api/commandes/creer',{authorization:T},'{}');a.equal(w.derniere.methode,'POST');
});
test('administration : le magasin vient du chemin, identifiants inconnus ignorés, chemin réécrit pour le DO',async()=>{
 const w=await monde();
 a.equal((await w.appel('GET','/admin/M9/appareils',{authorization:T})).status,401);a.equal(w.gets,0);
 a.equal((await w.appel('GET','/admin/appareils',{authorization:T})).status,404);
 const r=await w.appel('GET','/admin/M2/appareils',{authorization:'Bearer '+'x'.repeat(30)});a.equal(r.status,200);a.equal(w.derniere.url,'https://app.invalid/admin/appareils');a.equal(w.derniere.magasin,'M2');
});
