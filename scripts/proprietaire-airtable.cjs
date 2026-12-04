'use strict';
// Authentification uniquement. Le jeton OAuth d'identité ne devient jamais un jeton métier.
const { randomBytes, createHash, createHmac, timingSafeEqual } = require('node:crypto');
const LOGIN = '/auth/airtable/login', CALLBACK = '/auth/airtable/callback', LOGOUT = '/auth/airtable/logout';
const STATUT = '/auth/airtable/session';
const AUTHORIZE = 'https://airtable.com/oauth2/v1/authorize', TOKEN = 'https://airtable.com/oauth2/v1/token';
const WHOAMI = 'https://api.airtable.com/v0/meta/whoami', SCOPE = 'user.email:read';
const TX = '__Host-odicolor-oauth', SESSION = '__Host-odicolor-owner';
const DUREE_TX = 8 * 60, DUREE_SESSION = 45 * 60;
const alea = () => randomBytes(32).toString('base64url');
const opaque = s => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
const hash = s => createHash('sha256').update(s).digest('base64url');
const egal = (a,b) => typeof a === 'string' && typeof b === 'string' &&
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const emailOk = s => typeof s === 'string' && s.length <= 254 && /^[a-zA-Z0-9.!#$%&'+=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s);
const idOk = s => typeof s === 'string' && /^usr[A-Za-z0-9]{14}$/.test(s);
const cookie = (nom, valeur, duree) => nom + '=' + valeur + '; Path=/; Max-Age=' + duree + '; Secure; HttpOnly; SameSite=Lax';
function lireCookie(req, nom) {
  const valeurs = String(req.headers.cookie || '').split(';').map(s => s.trim()).filter(s => s.startsWith(nom+'='));
  return valeurs.length === 1 ? valeurs[0].slice(nom.length+1) : '';
}
function secondes() { return Math.floor(Date.now()/1000); }
async function lireJSON(r) {
  if (!r.ok || !/^application\/json(?:;|$)/i.test(r.headers.get('content-type') || '') || !r.body) throw Error();
  const lecteur = r.body.getReader(), d = new TextDecoder('utf-8', { fatal:true });
  let texte = '', taille = 0;
  for (;;) {
    const {value,done} = await lecteur.read();
    if (done) break;
    taille += value.length;
    if (taille > 32768) { lecteur.cancel().catch(() => {}); throw Error(); }
    texte += d.decode(value, {stream:true});
  }
  return JSON.parse(texte + d.decode());
}
function creerProprietaire({clientId, origine, cle, id, email, proxyRailway=false, fetcher=fetch, maintenant=secondes} = {}) {
  if (![clientId, origine, cle, id, email].some(Boolean)) return null;
  let site;
  try { site = new URL(origine); } catch (_) {}
  if (!site || site.protocol !== 'https:' || site.origin !== origine || site.username || site.password ||
      typeof clientId !== 'string' || !/^[A-Za-z0-9._~-]{6,160}$/.test(clientId) ||
      typeof cle !== 'string' || !/^[a-fA-F0-9]{64}$/.test(cle) || (!id && !email) ||
      (id && !idOk(id)) || (email && !emailOk(email))) {
    throw new Error('Configuration OAuth propriétaire incomplète ou invalide.');
  }
  const callback = site.origin + CALLBACK, emailCanon = email?.toLowerCase();
  const key = Buffer.from(cle, 'hex');
  const signer = s => createHmac('sha256',key).update(JSON.stringify(['odicolor-owner-v1',origine,clientId,id||'',emailCanon||'',s])).digest('base64url');
  const transactions = new Map(), sessions = new Map();
  function purger(map, t) { for (const [k,v] of map) if (v.exp <= t) map.delete(k); }
  function surOrigine(req) {
    return typeof req.headers.host === 'string' && req.headers.host.toLowerCase() === site.host &&
      (req.socket.encrypted === true || (proxyRailway && req.headers['x-forwarded-proto'] === 'https'));
  }
  function supprimerTentatives(req) {
    const n = lireCookie(req,TX);
    if (opaque(n)) for (const [k,v] of transactions) if (egal(n,v.nonce)) transactions.delete(k);
  }
  function cleSession(req) {
    if (!surOrigine(req)) return null;
    const c = lireCookie(req,SESSION), m = /^([A-Za-z0-9_-]{43})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(c);
    if (!m || !egal(signer(m[1]+'.'+m[2]),m[3])) return null;
    const s = sessions.get(m[1]), t = maintenant();
    if (!s || s.exp <= t || s.exp !== Number(m[2])) return null;
    return m[1];
  }
  const proprietaire = req => cleSession(req) !== null;
  function repondre(res,status,extra={},body='') {
    res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'private, no-store',
      'Vary':'Cookie','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",...extra});
    res.end(body);
  }
  function rediriger(res,cible,sc) {
    return repondre(res,303,{Location:cible,...(sc?{'Set-Cookie':sc}:{})});
  }
  async function route(req,res,url,chemin,ip) {
    const brut = req.url.split('?',1)[0];
    if (!surOrigine(req) || brut !== chemin) return repondre(res,400,{},'Requête invalide.');
    if (chemin === STATUT) {
      if (req.method !== 'GET') return repondre(res,405,{Allow:'GET'});
      if (url.search || ['cross-site','same-site'].includes(req.headers['sec-fetch-site'])) return repondre(res,403);
      const k = cleSession(req), s = k && sessions.get(k);
      return repondre(res,200,{'Content-Type':'application/json; charset=utf-8'},JSON.stringify({
        disponible:true, active:Boolean(s), secondesRestantes: s ? Math.max(0,s.exp-maintenant()) : 0
      }));
    }
    if (chemin === LOGOUT) {
      if (req.method !== 'POST') return repondre(res,405,{Allow:'POST'});
      if (req.headers.origin !== site.origin || url.search) return repondre(res,403,{},'Requête refusée.');
      const k = cleSession(req);
      if (k) sessions.delete(k);
      supprimerTentatives(req);
      return repondre(res,204,{'Set-Cookie':[cookie(SESSION,'',0),cookie(TX,'',0)]});
    }
    if (req.method !== 'GET') return repondre(res,405,{Allow:'GET'});
    if (req.headers['sec-fetch-mode'] && req.headers['sec-fetch-mode'] !== 'navigate') return repondre(res,403,{},'Navigation requise.');
    if (chemin === LOGIN) {
      if (url.search) return repondre(res,400,{},'Requête invalide.');
      if (proprietaire(req)) return rediriger(res,'/#/charlie');
      const t = maintenant();
      purger(transactions,t); purger(sessions,t);
      supprimerTentatives(req);
      if (transactions.size >= 512 || [...transactions.values()].filter(v=>v.ip===ip).length >= 6) {
        return repondre(res,429,{'Retry-After':'60'},'Trop de tentatives. Réessaie dans un instant.');
      }
      const state = alea(), nonce = alea(), verifier = alea(), challenge = hash(verifier);
      transactions.set(state,{nonce,verifier,challenge,ip,exp:t+DUREE_TX});
      const cible = new URL(AUTHORIZE);
      cible.search = new URLSearchParams({client_id:clientId,redirect_uri:callback,response_type:'code',scope:SCOPE,state,
        code_challenge:challenge,code_challenge_method:'S256'}).toString();
      return rediriger(res,cible.href,cookie(TX,nonce,DUREE_TX));
    }
    if (chemin !== CALLBACK) return repondre(res,404);
    const p = url.searchParams, state = p.get('state'), nonce = lireCookie(req,TX);
    const entree = opaque(state) && opaque(nonce) && p.getAll('state').length === 1 ? transactions.get(state) : null;
    const refus = (status=403, sc) => repondre(res,status,sc?{'Set-Cookie':sc}:{},'Connexion propriétaire refusée. Ouvre de nouveau la connexion ODICOLOR.');
    if (!entree || entree.utilisee || entree.exp <= maintenant() || !egal(entree.nonce,nonce)) return refus();
    // Consommer avant tout await : une transaction liée au navigateur ne sert qu'une fois.
    entree.utilisee = true;
    const nettoyer = cookie(TX,'',0);
    const champs = new Set(['state','code','code_challenge','code_challenge_method','error','error_description']);
    if ([...p.keys()].some(k=>!champs.has(k) || p.getAll(k).length !== 1) || p.has('error') || p.has('error_description') ||
        (p.has('code_challenge') !== p.has('code_challenge_method')) ||
        (p.has('code_challenge') && (!egal(p.get('code_challenge'),entree.challenge) || p.get('code_challenge_method')!=='S256'))) { transactions.delete(state); return refus(403,nettoyer); }
    const code = p.get('code');
    if (!code || code.length > 4096 || /[^\x21-\x7e]/.test(code)) { transactions.delete(state); return refus(403,nettoyer); }
    try {
      const signal = AbortSignal.timeout(8500);
      const r = await fetcher(TOKEN,{method:'POST',redirect:'error',cache:'no-store',signal,
        headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
        body:new URLSearchParams({code,client_id:clientId,redirect_uri:callback,grant_type:'authorization_code',code_verifier:entree.verifier})});
      const j = await lireJSON(r), acces = j?.access_token;
      if (typeof acces !== 'string' || !acces || acces.length > 8192 || /[^\x21-\x7e]/.test(acces) ||
          String(j.token_type).trim().toLowerCase()!=='bearer' || j.scope !== SCOPE) return refus(403,nettoyer);
      const info = await lireJSON(await fetcher(WHOAMI,{method:'GET',redirect:'error',cache:'no-store',signal,
        headers:{Authorization:'Bearer '+acces,Accept:'application/json'}}));
      if (!idOk(info?.id) || (id && !egal(info.id,id)) ||
          (emailCanon && (!emailOk(info.email) || !egal(info.email.toLowerCase(),emailCanon))) ||
          !Array.isArray(info.scopes) || info.scopes.length!==1 || info.scopes[0]!==SCOPE) return refus(403,nettoyer);
      const t = maintenant();
      if (transactions.get(state) !== entree || entree.exp <= t) return refus(403,nettoyer);
      purger(sessions,t);
      if (sessions.size >= 64) return refus(503,nettoyer);
      const existante = cleSession(req); if (existante) sessions.delete(existante);
      const sid = alea(), exp = t+DUREE_SESSION;
      sessions.set(sid,{exp});
      return rediriger(res,'/#/charlie',[nettoyer,cookie(SESSION,sid+'.'+exp+'.'+signer(sid+'.'+exp),DUREE_SESSION)]);
    } catch (_) { return refus(502,nettoyer); }
    finally { transactions.delete(state); }
  }
  return {route,proprietaire};
}
module.exports = { creerProprietaire, LOGIN, CALLBACK, LOGOUT, STATUT };
