'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {request}=require('node:http');
const {once}=require('node:events');
const {createHash}=require('node:crypto');
const {creer}=require('../scripts/serveur-demo.cjs');
const {creerProprietaire,LOGIN,CALLBACK,LOGOUT}=require('../scripts/proprietaire-airtable.cjs');
const host='terrain.test.invalid', origine='https://'+host;
const scope='user.email:read', account='usr12345678901234', email='owner@example.invalid';
const prefix='Basic '+Buffer.from('local:Mot-de-passe-test').toString('base64');
const authCfg={clientId:'cltExampleTest123',origine,cle:'12'.repeat(32),id:account,email};
const cap=/^__Host-odicolor-owner=/;
const token=()=>Response.json({token_type:'Bearer ',access_token:'access-symbolic-test',refresh_token:'refresh-symbolic-test',scope});
const who=(fields={})=>Response.json({id:account,email:'Owner@example.invalid',scopes:[scope],...fields});
function requete(port,path,opts={}) {
  return new Promise((ok,ko)=>{
    const req=request({hostname:'127.0.0.1',port,path,method:opts.method||'GET',
      headers:{host,'x-forwarded-proto':'https',...opts.headers}}, res=>{
      let body='';res.setEncoding('utf8');res.on('data',x=>body+=x);
      res.on('end',()=>ok({status:res.statusCode,headers:res.headers,body}));
    });
    req.on('error',ko); req.end();
  });
}
async function serveur(t,options={}) {
  const calls=[], plans=[], config=options.config||authCfg;
  let time=1000000000;
  let portfolioLectures=0;
  let identity=()=>who();
  let beforeToken=()=>{};
  const s=creer({user:'local',pass:'Mot-de-passe-test',mode:options.mode||'terrain-prive',proxyRailway:true,
    oauthProprietaire:{...config,maintenant:()=>time,fetcher:async(url,request)=>{
      calls.push({url,request});
      if (url==='https://airtable.com/oauth2/v1/token') {await beforeToken();return token();}
      assert.equal(url,'https://api.airtable.com/v0/meta/whoami');
      return identity();
    }}, proprietaireUnique:true, // ancien réglage ne doit jamais ouvrir de données à un visiteur Basic
    planning:async date=>{plans.push(date);return {statut:200,corps:{date}};},
    briefing:async()=>({statut:200,corps:{source:'test'}}),
    portefeuille:async()=>{portfolioLectures++;return {statut:200,corps:{nature:'test'}};}
  });
  t.after(()=>s.close());s.listen(0,'127.0.0.1');await once(s,'listening');
  const ask=(path,opts)=>requete(s.address().port,path,opts);
  async function begin(opts) {
    const r=await ask(LOGIN,opts);
    assert.equal(r.status,303);
    const cookie=r.headers['set-cookie'][0];
    assert.match(cookie,/^__Host-odicolor-oauth=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=480; Secure; HttpOnly; SameSite=Lax$/);
    const url=new URL(r.headers.location);
    assert.equal(url.origin,'https://airtable.com');
    assert.equal(url.pathname,'/oauth2/v1/authorize');
    assert.equal(url.searchParams.get('redirect_uri'),origine+CALLBACK);
    assert.equal(url.searchParams.get('scope'),scope);
    assert.equal(url.searchParams.get('code_challenge_method'),'S256');
    return {tx:cookie.split(';')[0], p:url.searchParams};
  }
  const callback=(p,{code='code-test-opaque',c=''}={})=>CALLBACK+'?'+new URLSearchParams({state:p.get('state'),code,code_challenge:p.get('code_challenge'),code_challenge_method:'S256'})+c;
  return {ask,begin,callback,calls,plans,portfolioLectures:()=>portfolioLectures,changeTime:x=>time+=x,changeIdentity:f=>identity=f,slowToken:f=>beforeToken=f};
}
test('owner OAuth PKCE sans secret : Basic conserve l’app et perd toutes les données métier ; propriétaire accède sans Basic',async t=>{
  const x=await serveur(t);
  const api='/api/tournee/laurent/2026-12-10', note='/api/charlie/briefing';
  assert.equal((await x.ask('/',{headers:{authorization:prefix}})).status,200);
  assert.equal((await x.ask('/')).status,401);
  assert.equal((await x.ask(api,{headers:{authorization:prefix}})).status,401);
  assert.equal((await x.ask(note,{headers:{authorization:prefix}})).status,401);
  assert.deepEqual(x.plans,[]);
  const a=await x.begin();
  const r=await x.ask(x.callback(a.p),{headers:{cookie:a.tx}});
  assert.equal(r.status,303);assert.equal(r.headers.location,'/#/charlie');
  assert.equal(r.headers['cache-control'],'private, no-store');assert.equal(r.headers['referrer-policy'],'no-referrer');
  const sid=r.headers['set-cookie'].find(c=>cap.test(c));
  assert.match(sid,/; Path=\/; Max-Age=2700; Secure; HttpOnly; SameSite=Lax$/);
  assert.doesNotMatch(JSON.stringify(r),/access-symbolic|refresh-symbolic|code-test-opaque|owner@example/i);
  const v=x.calls[0].request;
  assert.equal(v.headers.Authorization,undefined);assert.equal(v.body.get('client_id'),authCfg.clientId);
  assert.equal(v.body.get('redirect_uri'),origine+CALLBACK);
  assert.equal(v.body.get('grant_type'),'authorization_code');
  assert.equal(createHash('sha256').update(v.body.get('code_verifier')).digest('base64url'),a.p.get('code_challenge'));
  assert.equal(x.calls[1].request.headers.Authorization,'Bearer access-symbolic-test');
  const headers={cookie:sid.split(';')[0]};
  assert.equal((await x.ask('/',{headers})).status,200);
  assert.equal((await x.ask(api,{headers})).status,200);
  assert.deepEqual(x.plans,['2026-12-10']);
  assert.equal((await x.ask(note,{headers})).status,200);
  assert.deepEqual(JSON.parse((await x.ask('/auth/airtable/session',{headers})).body),{disponible:true,active:true,secondesRestantes:2700});
  assert.deepEqual(JSON.parse((await x.ask('/auth/airtable/session',{headers:{authorization:prefix}})).body),{disponible:true,active:false,secondesRestantes:0});
  assert.equal((await x.ask('/auth/airtable/session',{headers:{...headers,'sec-fetch-site':'same-site'}})).status,403);
  const pont=await x.ask('/bureau/connexion');assert.equal(pont.status,200);
  assert.match(pont.body,/ODICOLOR_AUTH_V1/);assert.match(pont.body,/Mise à jour nécessaire/);
  assert.match(pont.headers['content-security-policy'],/frame-ancestors 'none'/);

  assert.equal((await x.ask(note,{headers:{...headers,'sec-fetch-site':'cross-site'}})).status,401);
  assert.equal((await x.ask(note,{headers:{...headers,'x-forwarded-proto':'http'}})).status,401);
  assert.equal((await x.ask(note,{headers:{...headers,cookie:headers.cookie+'; '+headers.cookie}})).status,401);
  assert.equal((await x.ask(note,{headers:{cookie:headers.cookie.replace(/\.[A-Za-z0-9_-]+$/, '.'+'a'.repeat(43))}})).status,401);
  assert.equal((await x.ask(LOGIN,{headers})).headers.location,'/#/charlie');
  assert.equal((await x.ask(LOGOUT,{method:'POST',headers:{...headers,origin:'https://other.invalid'}})).status,403);
  assert.equal((await x.ask(LOGOUT,{method:'POST',headers:{...headers,origin:origine}})).status,204);
  assert.equal((await x.ask(note,{headers})).status,401);
});
test('sessions expirées, callbacks étrangers, incohérents, rejoués ou annulés ne délivrent pas de session',async t=>{
  const x=await serveur(t);
  assert.equal((await x.ask(LOGIN,{headers:{host:'foreign.invalid'}})).status,400);
  assert.equal((await x.ask(LOGIN+'?next=https://foreign.invalid')).status,400);
  assert.equal((await x.ask(LOGIN,{headers:{'sec-fetch-mode':'no-cors'}})).status,403);
  const a=await x.begin(), b=await x.begin();
  assert.equal((await x.ask(x.callback(a.p),{headers:{cookie:b.tx}})).status,403);
  assert.equal((await x.ask(x.callback(a.p,{c:'&code=duplicate'}),{headers:{cookie:a.tx}})).status,403);
  assert.equal((await x.ask(x.callback(a.p),{headers:{cookie:a.tx}})).status,403);
  assert.equal(x.calls.length,0);
  const r=await x.ask(CALLBACK+'?state='+b.p.get('state')+'&code=minimal-test',{headers:{cookie:b.tx}});
  assert.equal(r.status,303);
  const sid=r.headers['set-cookie'].find(c=>cap.test(c)).split(';')[0];
  assert.equal((await x.ask(x.callback(b.p),{headers:{cookie:b.tx}})).status,403);
  x.changeTime(2701);
  assert.equal((await x.ask('/api/charlie/briefing',{headers:{cookie:sid}})).status,401);
  const perimee=await x.begin();x.changeTime(481);
  assert.equal((await x.ask(x.callback(perimee.p),{headers:{cookie:perimee.tx}})).status,403);
  const annulee=await x.begin();
  const ec=await x.ask(CALLBACK+'?state='+annulee.p.get('state')+'&error=access_denied',{headers:{cookie:annulee.tx}});
  assert.equal(ec.status,403);assert.equal((await x.ask(x.callback(annulee.p),{headers:{cookie:annulee.tx}})).status,403);
});
test('identités exactes : vérifier les deux si présentes, sinon e-mail exact ou id immuable',async t=>{
  for (const [config, identite, statut] of [
    [authCfg,{id:'usrOther123456789'},403],
    [authCfg,{email:'comparable@example.invalid'},403],
    [authCfg,{scopes:[scope,'data.records:read']},403],
    [{...authCfg,id:undefined},{},303],
    [{...authCfg,id:undefined},{email:'owner@example.invalid.attacker.invalid'},403],
    [{...authCfg,email:undefined},{email:undefined},303],
  ]) {
    const x=await serveur(t,{config});x.changeIdentity(()=>who(identite));
    const a=await x.begin();const r=await x.ask(x.callback(a.p),{headers:{cookie:a.tx}});
    assert.equal(r.status,statut);
    assert.equal((r.headers['set-cookie']||[]).some(c=>cap.test(c)),statut===303);
  }
  assert.throws(()=>creerProprietaire({...authCfg,email:'*@example.invalid'}),/invalide/);
  assert.throws(()=>creerProprietaire({...authCfg,origine:'http://terrain.test.invalid'}),/invalide/);
  assert.throws(()=>creerProprietaire({...authCfg,id:undefined,email:undefined}),/invalide/);
});
test('une déconnexion interrompt aussi une autorisation déjà en cours ; démo sans routes OAuth',async t=>{
  const x=await serveur(t);const a=await x.begin();
  let debloquer, enCours;
  const debut=new Promise(ok=>{enCours=ok;});
  x.slowToken(()=>new Promise(ok=>{debloquer=ok;enCours();}));
  const r=x.ask(x.callback(a.p),{headers:{cookie:a.tx}});
  await debut;
  assert.equal((await x.ask(LOGOUT,{method:'POST',headers:{cookie:a.tx,origin:origine}})).status,204);
  debloquer();
  const apres=await r;assert.equal(apres.status,403);assert.ok(!(apres.headers['set-cookie']||[]).some(c=>cap.test(c)));
  const d=await serveur(t,{mode:'demo-prive'});
  assert.equal((await d.ask(LOGIN)).status,404);
  assert.equal((await d.ask('/api/charlie/briefing',{headers:{authorization:prefix}})).status,404);
});
test('le service worker laisse les navigations d’authentification hors du cache PWA',()=>{
  const text=require('node:fs').readFileSync(require('node:path').join(__dirname,'../sw.js'),'utf8');
  assert.match(text,/if\(u\.pathname\.startsWith\(new URL\('auth\/',self\.registration\.scope\)\.pathname\)\)return;[\s\S]*if\(request\.mode==='navigate'\)/);
});

test('portefeuille réservé au propriétaire exact, sans query ou écriture',async t=>{
  const x=await serveur(t), p='/api/charlie/portefeuille';
  assert.equal((await x.ask(p,{headers:{authorization:prefix}})).status,401);
  assert.equal(x.portfolioLectures(),0);
  const a=await x.begin();
  const r=await x.ask(x.callback(a.p),{headers:{cookie:a.tx}});
  const headers={cookie:r.headers['set-cookie'].find(c=>cap.test(c)).split(';')[0]};
  assert.equal((await x.ask(p+'?lot=autre',{headers})).status,404);
  assert.equal((await x.ask(p,{headers,method:'POST'})).status,405);
  assert.equal((await x.ask(p,{headers:{...headers,'sec-fetch-site':'same-site'}})).status,401);
  assert.equal(x.portfolioLectures(),0);
  const pR=await x.ask(p,{headers});
  assert.equal(pR.status,200);assert.equal(pR.headers['cache-control'],'private, no-store');assert.equal(x.portfolioLectures(),1);
});
