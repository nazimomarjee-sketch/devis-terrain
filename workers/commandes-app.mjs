// Worker d'entrée de l'application « Commandes » (vendeur + magasin) : lien unique, deux profils selon le jeton de l'appareil.
// Worker SÉPARÉ de la production (wrangler.commandes.jsonc). NON déployé. Aucun secret dans le dépôt :
// ODICOLOR_ADMIN_HASH est un secret Cloudflare ; ODICOLOR_MAGASINS est une variable non sensible (liste d'identifiants).
import {MagasinDO} from './commandes-do.mjs';
export {MagasinDO};
const ENTETES={
 'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
 'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
 'Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
const STATIQUES={'/':['/index.html','text/html; charset=utf-8'],'/app.js':['/app.js','text/javascript; charset=utf-8'],'/app.css':['/app.css','text/css; charset=utf-8'],
 '/sync.js':['/sync.js','text/javascript; charset=utf-8'],'/commandes-magasin.js':['/commandes-magasin.js','text/javascript; charset=utf-8'],
 '/sw.js':['/sw.js','text/javascript; charset=utf-8'],'/manifest.webmanifest':['/manifest.webmanifest','application/manifest+json'],'/icon.svg':['/icon.svg','image/svg+xml']};
const rep=(corps,statut=200,extra={})=>new Response(corps,{status:statut,headers:{...ENTETES,...extra}});
const json=(o,s=200)=>rep(JSON.stringify(o),s,{'Content-Type':'application/json; charset=utf-8'});
const magasinsAutorises=env=>new Set(String(env.ODICOLOR_MAGASINS||'M1').split(',').map(x=>x.trim()).filter(x=>/^[A-Z0-9]{1,8}$/.test(x)));
export default {
 async fetch(req,env){
  try{
   const url=new URL(req.url),p=url.pathname;
   if(!['GET','HEAD','POST'].includes(req.method))return json({erreur:'Méthode refusée.'},405);
   if(p.startsWith('/api/')||p.startsWith('/admin/')){
    const site=req.headers.get('Sec-Fetch-Site');
    if(site==='cross-site'||site==='same-site'||(req.headers.has('Origin')&&req.headers.get('Origin')!==url.origin))return json({erreur:'Origine refusée.'},403);
    let magasin,chemin=p;
    if(p.startsWith('/admin/')){const m=/^\/admin\/([A-Z0-9]{1,8})(\/.*)?$/.exec(p);if(!m)return json({erreur:'Introuvable.'},404);magasin=m[1];chemin='/admin'+(m[2]||'');}
    else{const t=/^Bearer ([A-Z0-9]{1,8})\.[a-f0-9]{48}$/.exec(req.headers.get('authorization')||'');if(!t)return json({erreur:'Authentification requise.'},401);magasin=t[1];}
    if(!magasinsAutorises(env).has(magasin))return json({erreur:'Authentification requise.'},401); // aucun DO créé pour un identifiant inconnu
    const h=new Headers(req.headers);h.set('x-magasin',magasin);
    const r=await env.MAGASIN.get(env.MAGASIN.idFromName(magasin)).fetch(new Request(url.origin+chemin+url.search,{method:req.method,headers:h,body:req.method==='POST'?await req.text():undefined}));
    return rep(await r.text(),r.status,{'Content-Type':'application/json; charset=utf-8'});
   }
   const s=STATIQUES[p];if(!s||url.search)return json({erreur:'Introuvable.'},404);
   const a=await env.ASSETS.fetch(new Request(url.origin+s[0]));if(a.status!==200)return json({erreur:'Introuvable.'},404);
   return rep(req.method==='HEAD'?null:a.body,200,{'Content-Type':s[1],'Cache-Control':'no-cache'});
  }catch{return json({erreur:'Service indisponible.'},503);}
 }
};
