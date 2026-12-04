import packVoix from '../voix-src/pack.json' with {type:'json'};
const ACTIFS_VOCAUX=new Set(Object.values(packVoix).map(e=>e.chemin));
import planning from '../scripts/tournee-airtable.cjs';
import portefeuille from '../scripts/portefeuille-airtable.cjs';
import {CHEMIN_TARIF_CARSYSTEM,lireTarifCarsystem} from './carsystem-tarif.mjs';
import {CHEMIN_TERRAIN,selectionEnLigne,htmlEnLigne} from './terrain-en-ligne.mjs';
import {ajouterArretsVerifies} from './laurent-arrets.mjs';
import {CHEMIN_AUJOURDHUI,lireAccueilAujourdhui} from './accueil-aujourdhui.mjs';
import {lireComptes,lirePhotos,routeComptes,routePhotos} from './photos-airtable.mjs';

const CERTS='/cdn-cgi/access/certs';
const LOGIN='/bureau/connexion';
const SESSION='/auth/airtable/session';
const AUJ=/^\/api\/tournee\/laurent\/(20\d\d-\d\d-\d\d)$/;
const BRIEF='/api/charlie/briefing';
const PORT=portefeuille.CHEMIN;
const SECURITY={
  'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex, nofollow',
  'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', 'X-Frame-Options':'DENY'
};
const sansCache=(corps,status=200,headers={})=>new Response(corps,{status,headers:{...SECURITY,...headers}});
const json=(corps,status=200,headers={})=>sansCache(JSON.stringify(corps),status,{'Content-Type':'application/json; charset=utf-8',...headers});
const echoue=()=>json({erreur:'Connexion propriétaire requise.'},401);
const s=(x)=>typeof x==='string'?x:'';
const moins=(x)=>s(x).toLowerCase();
const email=(x)=>x.length<=254 && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(x);
function config(env){
  const origin=s(env.ODICOLOR_CF_ORIGIN), issuer=s(env.ODICOLOR_CF_ACCESS_ISSUER), aud=s(env.ODICOLOR_CF_ACCESS_AUD);
  const owner=moins(env.ODICOLOR_CF_OWNER_EMAIL), sub=s(env.ODICOLOR_CF_OWNER_SUB);
  if(!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin)||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)||
      !/^[a-f0-9]{64}$/.test(aud)||!email(owner)||(sub&&!/^[a-zA-Z0-9_-]{1,128}$/.test(sub)))return null;
  return {origin,issuer,aud,owner,sub};
}
function octets(t){
  if(!/^[A-Za-z0-9_-]+$/.test(t)||t.length%4===1)throw Error();
  return Uint8Array.from(atob(t.replace(/-/g,'+').replace(/_/g,'/')), x=>x.charCodeAt(0));
}
function objet(t){
  const x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(octets(t)));
  if(!x||typeof x!=='object'||Array.isArray(x))throw Error();
  return x;
}
const valideKid=(x)=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
function temps(p,sec){
  return Number.isSafeInteger(p.exp)&&p.exp>sec&&Number.isSafeInteger(p.iat)&&p.iat<=sec+30&&p.iat<p.exp&&
    (p.nbf===undefined||(Number.isSafeInteger(p.nbf)&&p.nbf<=sec));
}
export function construireWorker({transport=(...a)=>fetch(...a),maintenant=Date.now}={}){
  // Workers n'implémente pas toujours redirect:'error'. Ne suivre aucun
  // redirect, y compris vers un autre hôte, et refuser explicitement sa réponse.
  async function sansRedirection(url,options){
    const r=await transport(url,{...options,redirect:'manual'});
    if(r.redirected||r.type==='opaqueredirect'||(r.status>=300&&r.status<400))throw Error('Redirection refusée');
    return r;
  }
  // Pas de promesse/I/O partagé entre requêtes Workers : seulement des clés publiques déjà importées.
  let cles;
  async function cle(issuer,kid){
    const t=maintenant();
    if(cles?.issuer!==issuer||cles.expire<=t||(!cles.map.has(kid)&&cles.relire<=t)){
      const r=await sansRedirection(issuer+CERTS,{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(3500)});
      if(!r.ok)throw Error();
      const raw=await r.text();
      if(raw.length>64000)throw Error();
      const doc=JSON.parse(raw);
      if(!Array.isArray(doc.keys)||!doc.keys.length||doc.keys.length>8)throw Error();
      const map=new Map();
      for(const j of doc.keys){
        if(!valideKid(j.kid)||j.kty!=='RSA'||(j.alg&&j.alg!=='RS256')||(j.use&&j.use!=='sig'))continue;
        if(map.has(j.kid))throw Error();
        const k=await crypto.subtle.importKey('jwk',{kty:'RSA',n:j.n,e:j.e,ext:false},{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
        if(k.algorithm.modulusLength<2048)throw Error();
        map.set(j.kid,k);
      }
      cles={issuer,map,expire:t+300000,relire:t+30000};
    }
    return cles.map.get(kid);
  }
  async function proprietaire(req,c){
    try{
      const jeton=s(req.headers.get('Cf-Access-Jwt-Assertion'));
      if(jeton.length>16384)return null;
      const parties=jeton.split('.');
      if(parties.length!==3)return null;
      const [a,b,z]=parties, h=objet(a), p=objet(b);
      if(h.alg!=='RS256'||!valideKid(h.kid)||h.crit!==undefined||p.type!=='app'||p.iss!==c.issuer||
          !Array.isArray(p.aud)||p.aud.length!==1||p.aud[0]!==c.aud||!valideKid(p.sub)||
          s(p.email).trim()!==s(p.email)||moins(p.email)!==c.owner||(c.sub&&p.sub!==c.sub)||
          !temps(p,Math.floor(maintenant()/1000)))return null;
      const k=await cle(c.issuer,h.kid);
      if(!k||!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',k,octets(z),new TextEncoder().encode(a+'.'+b))||
          !temps(p,Math.floor(maintenant()/1000)))return null;
      return p;
    }catch{return null;}
  }
  return {async fetch(req,env){
    try{
      const url=new URL(req.url), c=config(env);
      if(!c||url.origin!==c.origin)return json({erreur:'Accès indisponible.'},503);
      const path=url.pathname, site=req.headers.get('Sec-Fetch-Site'), api=path.startsWith('/api/'), session=path===SESSION;
      if((api||session)&&(site==='cross-site'||site==='same-site'||(req.headers.has('Origin')&&req.headers.get('Origin')!==c.origin)))return echoue();
      const p=await proprietaire(req,c);
      if(!p)return echoue();
      if(req.method!=='GET'&&(req.method!=='HEAD'||api||session||path===LOGIN))
        return json({erreur:'Méthode non autorisée.'},405,{Allow:api||session||path===LOGIN?'GET':'GET, HEAD'});
      if(path===LOGIN&&!url.search)return sansCache(null,303,{Location:CHEMIN_TERRAIN+'#/clients'});
      if(session&&!url.search)return json({disponible:true,active:true,fournisseur:'cloudflare',
        secondesRestantes:Math.max(0,Math.min(2700,p.exp-Math.floor(maintenant()/1000)))});
      if(api&&!url.search){
        if(path===CHEMIN_TARIF_CARSYSTEM){
          const tarif=lireTarifCarsystem(env.ODICOLOR_TARIF_CARSYSTEM_PRIVE,maintenant());
          return tarif&&temps(p,Math.floor(maintenant()/1000))?json(tarif):
            json({erreur:'Tarif de vente validé indisponible.'},503);
        }
        const date=AUJ.exec(path)?.[1];
        const photosAutorisees=env.ODICOLOR_AIRTABLE_PHOTOS_ACTIF==='oui';
        const comptesAutorises=(photosAutorisees||env.ODICOLOR_AIRTABLE_COMPTES_ACTIFS==='oui')&&/^tbl[A-Za-z0-9]{14}$/.test(env.ODICOLOR_AIRTABLE_COMPTES||'');
        const com=comptesAutorises?routeComptes(path):null;
        const photo=photosAutorisees?routePhotos(path):null;
        if(!date&&path!==BRIEF&&path!==PORT&&path!==CHEMIN_AUJOURDHUI&&!photo&&!com)return json({erreur:'Introuvable.'},404);
        // I/O et caches d'application propres à cette requête; aucune donnée métier ne sort du Worker avant vérification.
        const client=planning.creerClient({base:env.ODICOLOR_AIRTABLE_BASE,jeton:env.ODICOLOR_AIRTABLE_READ_TOKEN,
          patVerifie:env.ODICOLOR_AIRTABLE_READ_VERIFIE==='oui',transport:sansRedirection,maintenant});
        const r=path===CHEMIN_AUJOURDHUI ? await lireAccueilAujourdhui({
          client,config:env.ODICOLOR_ACCUEIL_AIRTABLE_CONFIG,maintenant,
          planning:planning.creerPlanning({table:env.ODICOLOR_AIRTABLE_TOURNEES,client,maintenant})}) :
          com ? await lireComptes(com,{
          client,table:env.ODICOLOR_AIRTABLE_COMPTES,photosAutorisees,
          travailAutorise:env.ODICOLOR_AIRTABLE_FICHES_DETAIL_ACTIF==='oui',
          tablesLiees:{contacts:env.ODICOLOR_AIRTABLE_CONTACTS,visites:env.ODICOLOR_AIRTABLE_VISITES},maintenant}) :
          photo ? await lirePhotos(photo,{client,table:env.ODICOLOR_AIRTABLE_COMPTES,transport:sansRedirection}) :
          date ? ajouterArretsVerifies(await planning.creerPlanning({table:env.ODICOLOR_AIRTABLE_TOURNEES,client,maintenant})(date),
            env.ODICOLOR_LAURENT_ARRETS_VERIFIES) :
          path===BRIEF ? await planning.creerBriefing({client,opportunitesId:env.ODICOLOR_AIRTABLE_OPPORTUNITES,
            importsId:env.ODICOLOR_AIRTABLE_IMPORTS_EBP,maintenant})() :
          await portefeuille.creerPortefeuille({client,table:env.ODICOLOR_AIRTABLE_IMPORTS_EBP,
            lot:env.ODICOLOR_AIRTABLE_PORTEFEUILLE_LOT,depuis:env.ODICOLOR_PORTEFEUILLE_DEPUIS,
            anneeFichier:env.ODICOLOR_PORTEFEUILLE_ANNEE_FICHIER,
            decembre:env.ODICOLOR_AIRTABLE_PORTEFEUILLE_DECEMBRE_ACTIF==='oui'})?.();
        if(!temps(p,Math.floor(maintenant()/1000)))return echoue();
        if(r?.octets)return sansCache(r.octets,200,{'Content-Type':r.type,'Content-Disposition':'inline',
          'Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox"});
        return r ? json(r.corps,r.statut) : json({erreur:'Accès aux données Airtable indisponible.'},503);
      }
      const vocal=path.startsWith('/voix-fr/');
      const nomVocal=ACTIFS_VOCAUX.has(path);
      if(vocal && (!nomVocal || url.search || env.ODICOLOR_CF_VOIX_FR_ACTIF!=='oui'))return json({erreur:'Introuvable.'},404);
      if(api||path.startsWith('/auth/')||path===LOGIN||path.startsWith('/cdn-cgi/')||
          (!nomVocal && !/^\/[A-Za-z0-9._/-]*$/.test(path))||path.includes('//'))return json({erreur:'Introuvable.'},404);
      const terrain=selectionEnLigne(path,url.search);
      if(terrain?.refuse)return json({erreur:'Introuvable.'},404);
      if(terrain?.redirection)return sansCache(null,308,{Location:terrain.redirection});
      if(path==='/bureau')return sansCache(null,308,{Location:'/bureau/'});
      const cible=terrain?.cible??(path==='/'?'/index.html':path==='/bureau/'?'/bureau/index.html':path);
      const asset=await env.ASSETS.fetch(new Request(c.origin+cible,{method:req.method}));
      if(asset.status!==200)return json({erreur:'Introuvable.'},404);
      if(terrain?.page)return sansCache(req.method==='HEAD'?null:htmlEnLigne(await asset.text()),200,{'Content-Type':'text/html; charset=utf-8'});
      const headers=new Headers(asset.headers);
      for(const [k,v] of Object.entries(SECURITY))headers.set(k,v);
      if(vocal && /\.m?js$/.test(cible)){
        headers.set('Content-Type','text/javascript; charset=utf-8');
        headers.set('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'; base-uri 'none'");
      }
      if(vocal && /\.(?:md|txt|dsc|sh)$/.test(cible))headers.set('Content-Type','text/plain; charset=utf-8');
      if(vocal && cible.endsWith('.tar.gz'))headers.set('Content-Type','application/gzip');
      if(vocal && cible.endsWith('.tar.xz'))headers.set('Content-Type','application/x-xz');
      return new Response(req.method==='HEAD'?null:asset.body,{status:200,headers});
    }catch{return json({erreur:'Accès indisponible.'},503);}
  }};
}
export default construireWorker();
