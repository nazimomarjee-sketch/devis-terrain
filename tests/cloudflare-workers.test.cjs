'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),origin='https://odicolor.example.workers.dev',issuer='https://mock-team.cloudflareaccess.com';
const aud='a'.repeat(64),mail='owner@example.invalid',lot='recTTTTTTTTTTTTTT',sub='owner-access-id';
const env={ODICOLOR_CF_ORIGIN:origin,ODICOLOR_CF_ACCESS_ISSUER:issuer,ODICOLOR_CF_ACCESS_AUD:aud,
  ODICOLOR_CF_OWNER_EMAIL:mail,ODICOLOR_CF_OWNER_SUB:sub,ODICOLOR_AIRTABLE_BASE:'appAAAAAAAAAAAAAA',
  ODICOLOR_AIRTABLE_READ_TOKEN:'mock-read-only-key-111111111',ODICOLOR_AIRTABLE_TOURNEES:'tblBBBBBBBBBBBBBB',
  ODICOLOR_AIRTABLE_OPPORTUNITES:'tblCCCCCCCCCCCCCC',ODICOLOR_AIRTABLE_IMPORTS_EBP:'tblDDDDDDDDDDDDDD',
  ODICOLOR_AIRTABLE_PORTEFEUILLE_LOT:lot,ODICOLOR_PORTEFEUILLE_DEPUIS:'2025',ODICOLOR_PORTEFEUILLE_ANNEE_FICHIER:'2026',
  ODICOLOR_AIRTABLE_PORTEFEUILLE_DECEMBRE_ACTIF:'oui'};
const c='/api/charlie/portefeuille',t='/api/tournee/laurent/2026-12-05',b='/api/charlie/briefing';
const keys=crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',hash:'SHA-256',modulusLength:2048,publicExponent:new Uint8Array([1,0,1])},true,['sign','verify']);
const b64=x=>Buffer.from(x).toString('base64url');
const timestamp=1767225600000;
async function fixture({rediriger}={}){
  const {construireWorker}=await import('../workers/odicolor.mjs');
  const pair=await keys, key=await crypto.subtle.exportKey('jwk',pair.publicKey);
  let now=timestamp;
  async function signer(payload={},header={}){
    const value=b64(JSON.stringify({alg:'RS256',kid:'current',...header}))+'.'+b64(JSON.stringify({
      iss:issuer,aud:[aud],exp:timestamp/1000+120,iat:timestamp/1000-1,type:'app',email:mail,sub,...payload}));
    return value+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,Buffer.from(value)));
  }
  const appels=[],assets=[];
  let adversaire;
  const worker=construireWorker({maintenant:()=>now,transport:async(u,init)=>{
    const url=new URL(u);appels.push(url);assert.equal(init.method||'GET','GET');assert.equal(init.redirect,'manual');
    if(rediriger?.(url))return new Response(null,{status:302,headers:{Location:'https://redirection-interdite.example/'}});
    if(url.origin===issuer){
      assert.equal(url.pathname,'/cdn-cgi/access/certs');assert.equal(init.headers.Authorization,undefined);
      return Response.json({keys:[{...key,kid:'current',use:'sig'}]});
    }
    assert.equal(url.origin,'https://api.airtable.com');assert.equal(init.headers.Authorization,'Bearer '+env.ODICOLOR_AIRTABLE_READ_TOKEN);
    if(url.pathname==='/v0/meta/whoami')return Response.json({id:'usrAAAAAAAAAAAAAA',scopes:['data.records:read']});
    if(adversaire)adversaire();
    const formule=url.searchParams.get('filterByFormula'), champs=url.searchParams.getAll('fields[]');
    let record;
    if(formule.startsWith('RECORD_ID')){
      assert.deepEqual(champs,['Total HT EBP','Statut contrôle','Décembre HT']);
      record={id:lot,fields:{'Total HT EBP':123.45,'Décembre HT':1.23,'Statut contrôle':'À contrôler',Notes:'NE PAS EXFILTRER'}};
    }else if(champs.includes('Tournée'))record={fields:{Tournée:'Laurent | test',Date:'2026-12-05',Zone:'91','Comptes prévus':'1. Garage fictif'}};
    else if(champs.includes('Opportunité'))record={fields:{Opportunité:'Offre fictive','Établissement':'Garage fictif','Étape':'Offre','Prochaine action':'Préparer'}};
    return Response.json({records:record?[record]:[]});
  }});
  const ASSETS={fetch:async r=>{
    assert.equal(r.headers.has('Cf-Access-Jwt-Assertion'),false);
    assets.push(new URL(r.url).pathname);return new Response('asset');
  }};
  const owner=await signer();
  const requete=(p,{jwt=owner,headers={},method='GET',host=origin,vars={}}={})=>worker.fetch(new Request(host+p,{method,headers:{
    ...headers,...(jwt?{'Cf-Access-Jwt-Assertion':jwt}:{})}}),{...env,...vars,ASSETS});
  return {requete,signer,owner,appels,assets,avancer:n=>{now+=n;},adversaire:f=>{adversaire=f;}};
}
test('Worker fermé sur toutes les entrées, sans lire Airtable ni servir un asset',async()=>{
  const f=await fixture();
  for(const p of ['/', '/index.html','/sw.js','/manifest.webmanifest','/bureau/','/bureau/connexion','/auth/airtable/session',c,t,b]){
    for(const headers of [{},{Cookie:'CF_Authorization='+f.owner},{Authorization:'Basic abc'}, {'Cf-Access-Authenticated-User-Email':mail}]){
      const r=await f.requete(p,{jwt:null,headers});assert.equal(r.status,401);assert.equal(r.headers.get('Cache-Control'),'private, no-store');
    }
  }
  assert.equal((await f.requete(c,{host:'https://preview.example.workers.dev'})).status,503);
  assert.equal((await f.requete(c,{vars:{ODICOLOR_CF_ACCESS_AUD:''}})).status,503);
  assert.deepEqual(f.appels,[]);assert.deepEqual(f.assets,[]);
});
test('JWT propriétaire seulement : signature, alg, temps, type, issuer, AUD unique, sub et identité',async()=>{
  const f=await fixture();
  for(const p of [{email:'other@example.invalid'},{iss:'https://another.cloudflareaccess.com'},{aud:['b'.repeat(64)]},
    {aud:[aud,'b'.repeat(64)]},{iat:timestamp/1000+31},{exp:timestamp/1000-1},{nbf:timestamp/1000+20},{type:'org'},
    {sub:'other'}, {sub:''}, {email:''}]){
    assert.equal((await f.requete(c,{jwt:await f.signer(p)})).status,401);
  }
  for(const h of [{alg:'none'},{alg:'HS256'},{kid:'other'},{crit:['jku']}]){
    assert.equal((await f.requete(c,{jwt:await f.signer({},h)})).status,401);
  }
  const [a,b,z]=f.owner.split('.');
  assert.equal((await f.requete(c,{jwt:[a,b,(z[0]==='Q'?'Z':'Q')+z.slice(1)].join('.')})).status,401);
  assert.equal(f.appels.every(r=>r.origin===issuer),true);
  assert.deepEqual(f.assets,[]);
});
test('navigation et statut propriétaire, les trois seules lectures Airtable sont minimisées et jamais mises en cache',async()=>{
  const f=await fixture();
  const index=await f.requete('/');assert.equal(index.status,200);assert.deepEqual(f.assets,['/index.html']);
  const login=await f.requete('/bureau/connexion');assert.equal(login.status,303);assert.equal(login.headers.get('Location'),'/#/charlie');
  const session=await f.requete('/auth/airtable/session');assert.deepEqual(await session.json(),{disponible:true,active:true,fournisseur:'cloudflare',secondesRestantes:120});
  for(const [p,champ] of [[c,'totalCentimes'],[t,'garages'],[b,'opportunites']]){
    const r=await f.requete(p);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');
    const body=await r.json();assert.ok(body[champ]);assert.equal(JSON.stringify(body).includes('NE PAS EXFILTRER'),false);
  }
  assert.equal(f.appels.filter(r=>r.origin===issuer).length,1);
});
test('routes non canoniques, méthodes de mutation et autre origine ne lisent rien',async()=>{
  const f=await fixture();
  for(const p of [c+'?lot=other','/api/charlie/relance','/api/charlie/%70ortefeuille',t+'?priv=true',
    '/auth/airtable/login','/auth/airtable/logout','/cdn-cgi/access/logout']){
    assert.equal((await f.requete(p)).status,404);
  }
  for(const method of ['POST','PUT','PATCH','DELETE','HEAD','OPTIONS'])
    assert.equal((await f.requete(c,{method})).status,405);
  for(const headers of [{'Sec-Fetch-Site':'cross-site'},{'Sec-Fetch-Site':'same-site'},{Origin:'https://other.example'}])
    assert.equal((await f.requete(c,{headers})).status,401);
  assert.equal(f.appels.every(r=>r.origin===issuer),true);assert.deepEqual(f.assets,[]);
});
test('expiration pendant la lecture : aucune réponse métier',async()=>{
  const f=await fixture();f.adversaire(()=>f.avancer(200000));
  for(const p of [c,t,b]){
    const r=await f.requete(p);assert.equal(r.status,401);assert.equal(Object.hasOwn(await r.json(),'source'),false);
  }
});
test('déploiement Worker-first fermé et liste chiffrée/restrictive des assets publics de code uniquement',()=>{
  const config=JSON.parse(fs.readFileSync(path.join(root,'wrangler.jsonc')));
  assert.equal(config.preview_urls,false);assert.equal(config.assets.run_worker_first,true);
  assert.equal(config.assets.html_handling,'none');assert.equal(config.assets.not_found_handling,'none');
  assert.ok(fs.readFileSync(path.join(root,'sw.js'),'utf8').includes("if(u.pathname.startsWith(new URL('cdn-cgi/',self.registration.scope).pathname))return;"));
  const allow=[...require('../scripts/serveur-demo.cjs').FICHIERS].sort();
  assert.ok(allow.includes('sw.js'));assert.ok(allow.includes('index.html'));assert.ok(allow.includes('recuperation-v47.html'));
  execFileSync(process.execPath,['scripts/preparer-assets-workers.cjs'],{cwd:root});
  const stage=fs.readdirSync(path.join(root,'.workers-assets'),{recursive:true,withFileTypes:true}).filter(x=>x.isFile())
    .map(x=>path.relative(path.join(root,'.workers-assets'),path.join(x.parentPath,x.name))).sort();
  assert.deepEqual(stage,allow);assert.equal(stage.some(f=>/^scripts|^tests|^docs|^\./.test(f)),false);
});

test('redirection de la JWKS ou d’Airtable : fermeture, aucun second hôte atteint',async()=>{
  for(const domaine of [issuer,'https://api.airtable.com']){
    const f=await fixture({rediriger:u=>u.origin===domaine});
    const r=await f.requete(c);
    assert.equal(r.status,domaine===issuer?401:503);
    assert.equal(f.appels.some(u=>u.hostname==='redirection-interdite.example'),false);
    assert.equal(f.appels.filter(u=>u.origin===domaine).length,1);
  }
});
