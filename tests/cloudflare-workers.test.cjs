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
    else if(champs.includes('Action'))record={id:'recAAAAAAAAAAAAAA',fields:{Action:'Livraison fictive','Établissement':'Garage échéance fictif',Type:'Livraison',
      'Échéance':'2026-01-01','Responsable':'Nazim','Prochaine étape':'Étape fictive',Notes:'NE PAS EXFILTRER'}};
    else if(champs.includes('Opportunité'))record={fields:{Opportunité:'Offre fictive','Établissement':'Garage fictif','Étape':'Offre','Prochaine action':'Préparer'}};
    return Response.json({records:record?[record]:[]});
  }});
  const ASSETS={fetch:async r=>{
    assert.equal(r.headers.has('Cf-Access-Jwt-Assertion'),false);
    const chemin=new URL(r.url).pathname;
    assets.push(chemin);return new Response(chemin==='/index.html'?fs.readFileSync(path.join(root,'index.html'),'utf8'):'asset');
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
test('Accueil du jour : propriétaire exact, action minimale, aucune écriture ni cache',async()=>{
  const f=await fixture(),endpoint='/api/accueil/aujourdhui';
  assert.equal((await f.requete(endpoint,{jwt:null})).status,401);
  assert.equal((await f.requete(endpoint,{jwt:await f.signer({email:'autre@example.invalid'})})).status,401);
  assert.equal((await f.requete(endpoint,{method:'POST'})).status,405);
  const vars={ODICOLOR_ACCUEIL_AIRTABLE_CONFIG:JSON.stringify({table:'tblUUUUUUUUUUUUUU',dossiersExplicites:[]})};
  const r=await f.requete(endpoint,{vars});assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'private, no-store');
  assert.deepEqual((await r.json()).actions,[{compte:'Garage échéance fictif',type:'Livraison',suite:'Étape fictive'}]);
  assert.equal((await f.requete(endpoint+'?table=autre',{vars})).status,404);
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
  const login=await f.requete('/bureau/connexion');assert.equal(login.status,303);assert.equal(login.headers.get('Location'),'/bureau/terrain/#/clients');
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
test('fiches et photos : exact propriétaire, activation volontaire, projection minimale, lien privé non exposé',async()=>{
  const {construireWorker}=await import('../workers/odicolor.mjs');
  const pair=await keys,key=await crypto.subtle.exportKey('jwk',pair.publicKey);
  const rec='recQWERTYASDFGHJK',att='attQWERTYASDFGHJK', autre='attAAAAAAAAAAAAAA',comptes='tblEEEEEEEEEEEEEE';
  const base='/api/fiches-airtable', cds='/cdn-cgi/access/certs', mockUrl='https://v5.airtableusercontent.com/synthetic-link?signature=mock',
    bytes=new Uint8Array([255,216,255,1,2,3]), appels=[];
  const adresse=()=>'https://external.invalid/no-touch';
  let variante='',clock=timestamp,annules=0;
  const w=construireWorker({maintenant:()=>clock,transport:async(u,opts)=>{
    const x=new URL(u);appels.push(x.origin+x.pathname);assert.equal(opts.redirect,'manual');
    if(x.pathname===cds)return Response.json({keys:[{...key,kid:'current',use:'sig'}]});
    if(x.hostname==='v5.airtableusercontent.com'){
      assert.equal(opts.headers.Authorization,undefined);assert.equal(opts.headers.Cookie,undefined);assert.equal(opts.cache,'no-store');
      if(['annule type','annule longueur','annule apres exact'].includes(variante)){
        let lu=0;
        const body=new ReadableStream({pull(controller){controller.enqueue(lu++===0?bytes:new Uint8Array([0]));},
          cancel(){annules++;}},{highWaterMark:0});
        return new Response(body,{headers:{'Content-Type':variante==='annule type'?'image/svg+xml':'image/jpeg',
          ...(variante==='annule longueur'?{'Content-Length':String(bytes.length+1)}:{})}});
      }
      if(variante==='redirect')return new Response(null,{status:302,headers:{Location:adresse()}});
      if(variante==='bad type')return new Response("<svg/>",{headers:{'Content-Type':'image/svg+xml'}});
      if(variante==='overflow')return new Response(new Uint8Array(99),{headers:{'Content-Type':'image/jpeg'}});
      if(variante==='bad bytes')return new Response(new Uint8Array(bytes.length),{headers:{'Content-Type':'image/jpeg'}});
      if(variante==='expired')clock+=130000;
      return new Response(bytes,{headers:{'Content-Type':'image/jpeg'}});
    }
    assert.equal(x.origin,'https://api.airtable.com');assert.ok(opts.headers.Authorization?.startsWith('Bearer '));
    if(x.pathname==='/v0/meta/whoami')return Response.json({id:'usrAAAAAAAAAAAAAA',scopes:['data.records:read']});
    assert.ok(x.pathname.endsWith('/'+comptes));
    assert.deepEqual(x.searchParams.getAll('fields[]'),['Établissement','Ville','Photos terrain']);
    assert.ok(['RECORD_ID()="'+rec+'"','NOT({Photos terrain}=BLANK())'].includes(x.searchParams.get('filterByFormula')));
    const first={id:att,type:'image/jpeg',size:bytes.length,url:mockUrl,filename:'NE PAS EXPOSER'};
    if(variante==='foreign')first.url=adresse();
    if(variante==='oversize')first.size=100000000;
    const second={id:autre,type:'image/svg+xml',size:bytes.length,url:mockUrl};
    return Response.json({records:[{id:variante==='wrong record'?'recAAAAAAAAAAAAAA':rec,fields:{
      'Établissement':'Garage photo fictif','Ville':'Ville fictive','Notes':'NE PAS EXPOSER','Photos terrain':[first,second]}}]});
  }});
  const val=b64(JSON.stringify({alg:'RS256',kid:'current'}))+'.'+b64(JSON.stringify({
    iss:issuer,aud:[aud],exp:timestamp/1000+120,iat:timestamp/1000-1,type:'app',email:mail,sub}));
  const jwt=val+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,Buffer.from(val)));
  const req=(p,options={})=>w.fetch(new Request(origin+p,{method:options.method,headers:{
    ...(options.anon?{}:{'Cf-Access-Jwt-Assertion':jwt}),...options.headers
  }}),{...env,ODICOLOR_AIRTABLE_PHOTOS_ACTIF:options.off?'non':'oui',ODICOLOR_AIRTABLE_COMPTES:comptes});
  for(const p of [base,base+'/'+rec,base+'/'+rec+'/photo/'+att])assert.equal((await req(p,{anon:true})).status,401);
  assert.deepEqual(appels,[]);
  assert.equal((await req(base,{off:true})).status,404);
  assert.equal((await req(base+'?catalogue=autre')).status,404);
  assert.equal((await req(base,{method:'POST'})).status,405);
  assert.equal((await req(base,{headers:{'Sec-Fetch-Site':'same-site'}})).status,401);
  const list=await req(base);
  assert.equal(list.status,200);assert.equal(list.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(await list.json(),{fiches:[{id:rec,nom:'Garage photo fictif',ville:'Ville fictive',total:2}]});
  const fiche=await req(base+'/'+rec);
  assert.deepEqual(await fiche.json(),{id:rec,nom:'Garage photo fictif',ville:'Ville fictive',total:2,photos:[{id:att}]});
  assert.equal(appels.some(x=>x.startsWith('https://v5.')),false);
  assert.equal((await req(base+'/'+rec+'/photo/'+autre)).status,404);
  const preview=base+'/'+rec+'/photo/'+att;
  for(const cas of ['foreign','oversize','wrong record']){
    variante=cas;
    const avant=appels.filter(x=>x.startsWith('https://v5.')).length;
    assert.equal((await req(preview)).status,cas==='wrong record'?503:404);
    assert.equal(appels.filter(x=>x.startsWith('https://v5.')).length,avant);
  }
  for(const cas of ['redirect','bad type','overflow','bad bytes']){
    variante=cas;assert.equal((await req(preview)).status,503);
  }
  for(const cas of ['annule type','annule longueur','annule apres exact']){
    variante=cas;
    const avant=annules;
    assert.equal((await req(preview)).status,503);
    assert.equal(annules,avant+1,cas);
  }
  variante='';
  const image=await req(preview);
  assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/jpeg');
  assert.equal(image.headers.get('cache-control'),'private, no-store');
  assert.equal(image.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()),bytes);
  variante='expired';assert.equal((await req(preview)).status,401);
  assert.equal(appels.some(x=>x.startsWith('https://external.invalid')),false);
});
test('voix facultative : owner et activation nécessaires, uniquement scripts vocaux sous CSP WASM',async()=>{
  const f=await fixture(),racine='/voix-fr/v1/',p=racine+'tts-espeak-fr.worker.mjs';
  const vars={ODICOLOR_CF_VOIX_FR_ACTIF:'oui'};
  assert.equal((await f.requete(p,{jwt:null,vars})).status,401);
  assert.equal((await f.requete(p)).status,404);
  assert.equal((await f.requete(p+'?cache=1',{vars})).status,404);
  assert.equal((await f.requete(p,{vars,method:'POST'})).status,405);
  assert.equal((await f.requete(racine+'vosk.wasm',{vars})).status,404);
  assert.deepEqual(f.assets,[]);
  const r=await f.requete(p,{vars});assert.equal(r.status,200);
  assert.equal(r.headers.get('Content-Type'),'text/javascript; charset=utf-8');
  assert.match(r.headers.get('Content-Security-Policy'),/script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'/);
  const a=await f.requete(racine+'espeak-ng_1.52.0+dfsg.orig.tar.gz',{vars});
  assert.equal(a.status,200);
  assert.equal(a.headers.get('Content-Type'),'application/gzip');
  assert.doesNotMatch(a.headers.get('Content-Security-Policy')||'',/wasm-unsafe-eval/);
  const page=await f.requete('/',{vars});
  assert.doesNotMatch(page.headers.get('Content-Security-Policy')||'',/wasm-unsafe-eval|unsafe-eval/);
  assert.deepEqual(f.assets,[p,racine+'espeak-ng_1.52.0+dfsg.orig.tar.gz','/index.html']);
});
test('clients Airtable : trois pages couvrent toutes les catégories et l’absence de photo ne filtre aucune fiche',async()=>{
  const {construireWorker}=await import('../workers/odicolor.mjs');
  const pair=await keys,key=await crypto.subtle.exportKey('jwk',pair.publicKey);
  const cpts='tblEEEEEEEEEEEEEE',base='/api/comptes-airtable',rec=i=>'rec'+String(i).padStart(14,'0');
  const statuses=['Client','Prospect','Dormant','À exclure','À vérifier',undefined];
  const phases=['itrA1/recA1','itrA2/recA2'],lues=[];
  const fiches=Array.from({length:68},(_,i)=>({id:rec(i),fields:{'Établissement':'GARAGE TEST '+i,Ville:'Ville test','Statut compte':statuses[i%statuses.length],
    Adresse:'1 rue Fictive 12345 Ville test', Notes:'NE PAS SORTIR', 'Photos terrain':[]}}));
  const worker=construireWorker({maintenant:()=>timestamp,transport:async(u,init)=>{
    const x=new URL(u);assert.equal(init.method||'GET','GET');
    if(x.origin===issuer)return Response.json({keys:[{...key,kid:'current',use:'sig'}]});
    if(x.pathname==='/v0/meta/whoami')return Response.json({id:'usrAAAAAAAAAAAAAA',scopes:['data.records:read']});
    assert.ok(x.pathname.endsWith('/'+cpts));
    const query=x.searchParams,fields=query.getAll('fields[]'), formule=query.get('filterByFormula');
    if(formule){
      assert.deepEqual(fields,['Établissement','Ville','Adresse','Statut compte','Photos terrain']);
      assert.equal(formule,'RECORD_ID()="'+rec(3)+'"');
      return Response.json({records:[fiches[3]]});
    }
    assert.deepEqual(fields,['Établissement','Ville','Statut compte']);
    assert.equal(query.get('pageSize'),'25');assert.equal(query.get('sort[0][field]'),'Établissement');
    const off=query.get('offset');
    const page=off?phases.indexOf(off)+1:0;
    lues.push(page);
    return Response.json({records:fiches.slice(page*25,(page+1)*25),...(phases[page]?{offset:phases[page]}:{})});
  }});
  const val=b64(JSON.stringify({alg:'RS256',kid:'current'}))+'.'+b64(JSON.stringify({iss:issuer,aud:[aud],
    exp:timestamp/1000+120,iat:timestamp/1000-1,type:'app',email:mail,sub}));
  const jwt=val+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,Buffer.from(val)));
  const req=(p,options={})=>worker.fetch(new Request(origin+p,{method:options.method,headers:{
    ...(options.anon?{}:{'Cf-Access-Jwt-Assertion':jwt}),...options.headers
  }}),{...env,ODICOLOR_AIRTABLE_COMPTES:cpts,ODICOLOR_AIRTABLE_PHOTOS_ACTIF:options.off?'non':'oui'});
  assert.equal((await req(base,{anon:true})).status,401);
  assert.equal((await req(base,{off:true})).status,404);
  assert.equal((await req(base+'?base=intrus')).status,404);
  assert.equal((await req(base+'/page/%2F')).status,404);
  assert.equal((await req(base,{method:'POST'})).status,405);
  const collec=[];
  let p=base;
  while(p){
    const x=await req(p);assert.equal(x.status,200);assert.equal(x.headers.get('cache-control'),'private, no-store');
    const d=await x.json();
    assert.ok(d.fiches.every(x=>!Object.hasOwn(x,'adresse')&&!Object.hasOwn(x,'photos')));
    collec.push(...d.fiches);p=d.suite?base+'/page/'+d.suite:null;
  }
  assert.deepEqual(lues,[0,1,2]);assert.equal(collec.length,fiches.length);
  assert.deepEqual(new Set(collec.map(x=>x.statut)),new Set([...statuses.slice(0,-1),null]));
  const fiche=await req(base+'/'+rec(3));
  assert.deepEqual(await fiche.json(),{id:rec(3),nom:'GARAGE TEST 3',ville:'Ville test',statut:'À exclure',
    adresse:'1 rue Fictive 12345 Ville test',total:0,photos:[]});
});

test('Laurent : adresse privée réservée au propriétaire et au libellé exact en cours',async()=>{
  const f=await fixture(), adresse='1 rue Privée fictive';
  const date='2026-12-05', bonne={nom:'Garage fictif',adresse,codePostal:'91000',ville:'Commune fictive'};
  function options(liaison){return {vars:{ODICOLOR_LAURENT_ARRETS_VERIFIES:JSON.stringify({[date]:[liaison]})}};}
  const valide=options(bonne);
  for(const jwt of [null,await f.signer({email:'different@example.invalid'})]){
    const r=await f.requete(t,{...valide,jwt});
    assert.equal(r.status,401);
    assert.equal((await r.text()).includes(adresse),false);
  }
  assert.equal(f.appels.some(u=>u.origin==='https://api.airtable.com'),false);
  const lecture=await f.requete(t,valide);
  assert.equal(lecture.status,200);
  assert.equal(lecture.headers.get('Cache-Control'),'private, no-store');
  assert.deepEqual((await lecture.json()).arrets,[bonne]);
  const modifie=await f.requete(t,options({...bonne,nom:'Autre garage fictif'}));
  assert.equal(Object.hasOwn(await modifie.json(),'arrets'),false);
});

test('tarif de vente : lecture propriétaire seule, sans Airtable, projection exacte et aucun cache',async()=>{
  const f=await fixture(), route='/api/carsystem/tarif';
  const base={version:1,marque:'Carsystem',nature:'tarif_vente_ht',devise:'EUR',
    source:{libelle:'Barème de vente fictif',confirmeLe:'2025-12-31'},
    articles:[{reference:'CAR 01234',designation:'Produit fictif',unite:'pièce',
      paliers:[{quantiteMin:1,puHtCentimes:100},{quantiteMin:5,puHtCentimes:75}]}]};
  const conf=doc=>({vars:{ODICOLOR_TARIF_CARSYSTEM_PRIVE:JSON.stringify(doc)}});
  for(const jwt of [null,await f.signer({email:'different@example.invalid'})]){
    const r=await f.requete(route,{...conf(base),jwt});assert.equal(r.status,401);
    assert.equal((await r.text()).includes('Produit fictif'),false);
  }
  assert.equal((await f.requete(route,{...conf(base),headers:{'Sec-Fetch-Site':'cross-site'}})).status,401);
  assert.equal((await f.requete(route,{...conf(base),method:'POST'})).status,405);
  assert.equal((await f.requete(route+'?devise=USD',conf(base))).status,404);
  assert.equal((await f.requete(route)).status,503);
  const a=base.articles[0];
  for(const mauvais of [
    {...base,nature:'tarif_achat'},
    {...base,source:{...base.source,confirmeLe:'2026-02-01'}},
    {...base,source:{...base.source,confirmeLe:'2025-12-02'}},
    {...base,articles:[a,{...a,reference:'CAR01234'}]},
    {...base,articles:[{...a,cost:'secret-cost'}]},
    {...base,articles:[{...a,paliers:[a.paliers[0],{quantiteMin:5,puHtCentimes:150}]}]}
  ]) {
    const r=await f.requete(route,conf(mauvais));assert.equal(r.status,503);assert.equal((await r.text()).includes('Produit fictif'),false);
  }
  const r=await f.requete(route,conf(base));assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'private, no-store');
  assert.deepEqual(await r.json(),base);
  assert.equal(f.appels.some(u=>u.origin==='https://api.airtable.com'),false);
});

test('entrée privée en ligne : mêmes emplacements de stockage, html et ressources sans ancien cache',async()=>{
  const f=await fixture(), site='/bureau/terrain/';
  for(const p of [site,site+'app.js'])assert.equal((await f.requete(p,{jwt:null})).status,401);
  assert.deepEqual(f.assets,[]);
  const r=await f.requete(site);
  assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'private, no-store');
  const html=await r.text();
  assert.match(html,/Version en ligne/);assert.doesNotMatch(html,/odicolor=|rel="manifest"/);
  const a=html.match(/src="(\/bureau\/terrain\/app\.js\?v=[a-f0-9]{64})" integrity="sha256-/)[1];
  assert.equal((await f.requete(a)).status,200);
  assert.deepEqual(f.assets,['/index.html','/app.js']);
  for(const p of [site+'app.js',site+'lien-secret.js',site+'app.js?v=000',site+'api/comptes-airtable',site+'?odicolor=old'])
    assert.equal((await f.requete(p)).status,404);
  assert.equal((await f.requete(site,{method:'HEAD'})).status,200);
});
