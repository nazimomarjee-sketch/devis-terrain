'use strict';
/* ODICOLOR — SERVEUR DE DÉMONSTRATION PRIVÉE (aucune dépendance). Sert UNIQUEMENT les fichiers de l'application (liste de pwa-release.json), derrière un mot de passe.
   La démo et l'ancien accès Basic ne voient jamais les données Airtable. Seule la session OAuth propriétaire ouvre la lecture métier.
   Variables : DEMO_USER, DEMO_PASS (≥ 12 caractères, OBLIGATOIRES, jamais dans le dépôt), PORT. Sans mot de passe valide, le serveur refuse de démarrer.
   Accès libre limité à : /sante (état), manifeste et icônes (le navigateur les demande sans identifiants). Tout le reste : authentification Basic.
   Protection : comparaison à temps constant, 5 échecs/minute/adresse puis blocage, X-Robots-Tag noindex, aucune liste de répertoire. */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { isIP } = require('node:net');
const { creerClient, creerPlanning, creerBriefing } = require('./tournee-airtable.cjs');
const { CHEMIN:CHEMIN_PORTEFEUILLE, creerPortefeuille } = require('./portefeuille-airtable.cjs');
const { creerProprietaire, LOGIN, CALLBACK, LOGOUT, STATUT } = require('./proprietaire-airtable.cjs');
const RACINE = path.resolve(__dirname, '..');
const release = JSON.parse(fs.readFileSync(path.join(RACINE, 'pwa-release.json'), 'utf8'));
const FICHIERS = new Set([...release.assets.map(a => a.path), 'index.html', 'sw.js', 'pwa-client.js', 'recuperation-v47.html', 'recuperation-v47.js']);
// Liste fermée : uniquement les ressources référencées par la page Bureau.
const BUREAU = new Set(['bureau/index.html']);
for (const m of fs.readFileSync(path.join(RACINE, 'bureau/index.html'), 'utf8').matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/g)) {
  if (/^(?:[a-z0-9-]+\/)*[a-z0-9.-]+\.(?:js|css)$/i.test(m[1])) BUREAU.add('bureau/' + m[1]);
}
for (const f of BUREAU) FICHIERS.add(f);
const PUBLICS = new Set(['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'logo-96.png']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const egal = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };

function creer({ user, pass, mode = 'demo-prive', journal = () => {}, planning, briefing, portefeuille, oauthProprietaire, proxyRailway = false }) {
  if (!['demo-prive', 'terrain-prive'].includes(mode)) throw new Error('Mode de service inconnu.');
  if (!user || !pass || String(pass).length < 12) throw new Error('DEMO_USER et DEMO_PASS (12 caractères minimum) sont obligatoires : démarrage refusé.');
  const proprietaire = mode === 'terrain-prive' ? creerProprietaire({...oauthProprietaire, proxyRailway}) : null;
  const echecs = new Map();
  const bloque = ip => { const e = echecs.get(ip); return !!e && e.n >= 5 && Date.now() - e.t < 60000; };
  let prochainNettoyage = 0;
  const echec = ip => {
    const maintenant = Date.now(), e = echecs.get(ip);
    if (maintenant >= prochainNettoyage || echecs.size >= 4096) {
      for (const [cle, valeur] of echecs) if (maintenant - valeur.t >= 60000) echecs.delete(cle);
      prochainNettoyage = maintenant + 60000;
    }
    if (e && maintenant - e.t < 60000) { e.n++; return; }
    if (echecs.size < 4096 || echecs.has(ip)) echecs.set(ip, { n: 1, t: maintenant });
  };
  const enTetes = (type, extra = {}) => ({ 'Content-Type': type, 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...extra });
  return http.createServer(async (req, res) => {
    // X-Real-IP est fourni par la passerelle publique Railway. Ne l'utiliser que
    // sur le service dont tous les accès passent par ce proxy configuré.
    const reelle = req.headers['x-real-ip'];
    const ip = proxyRailway && typeof reelle === 'string' && isIP(reelle)
      ? reelle : (req.socket.remoteAddress || 'inconnue');
    let url, chemin;
    try { url = new URL(req.url, 'http://x'); chemin = decodeURIComponent(url.pathname); }
    catch (_) { res.writeHead(400, enTetes('text/plain')); return res.end('Requête invalide'); }
    if (chemin === '/bureau/connexion' && mode === 'terrain-prive' && proprietaire) {
      if (req.method !== 'GET' || req.url !== chemin) { res.writeHead(400,enTetes('text/plain',{'Cache-Control':'no-store'})); return res.end('Requête invalide'); }
      const nonce=crypto.randomBytes(18).toString('base64');
      res.writeHead(200,enTetes('text/html; charset=utf-8',{'Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}));
      return res.end(require('./connexion-pwa.cjs').pageConnexion(nonce));
    }
    if (chemin === LOGIN || chemin === CALLBACK || chemin === LOGOUT || chemin === STATUT) {
      if (!proprietaire) { res.writeHead(404,enTetes('text/plain',{'Cache-Control':'no-store'})); return res.end('Introuvable'); }
      return proprietaire.route(req,res,url,chemin,ip);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, enTetes('text/plain', { Allow: 'GET, HEAD' })); return res.end('Méthode non autorisée'); }
    if (chemin === '/sante') { res.writeHead(200, enTetes('application/json', { 'Cache-Control': 'no-store' })); return res.end(JSON.stringify({ ok: true, release: release.id.slice(0, 12), mode })); }
    const nom = chemin === '/' ? 'index.html' : /^\/bureau\/?$/.test(chemin) ? 'bureau/index.html' : chemin.replace(/^\//, '');
    if (chemin === '/bureau') { res.writeHead(302, enTetes('text/plain', {Location:'/bureau/'})); return res.end(); }
    const estProprietaire = proprietaire?.proprietaire(req) === true;
    const apiTerrain = mode === 'terrain-prive' && chemin.startsWith('/api/');
    if (apiTerrain && proprietaire && (!estProprietaire || req.headers['sec-fetch-site'] === 'cross-site' ||
        (chemin===CHEMIN_PORTEFEUILLE&&req.headers['sec-fetch-site']==='same-site'))) {
      res.writeHead(401,enTetes('application/json; charset=utf-8',{'Cache-Control':'private, no-store',Vary:'Cookie'}));
      return res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ erreur:'Connexion propriétaire requise.', connexion:LOGIN }));
    }
    if (!PUBLICS.has(nom) && !estProprietaire) {
      if (bloque(ip)) { res.writeHead(429, enTetes('text/plain', { 'Retry-After': '60' })); return res.end('Trop d’essais. Réessaie dans une minute.'); }
      const h = req.headers.authorization || '', m = /^Basic (.+)$/.exec(h); let ok = false;
      if (m) { const [u, ...p] = Buffer.from(m[1], 'base64').toString('utf8').split(':'); ok = egal(u, user) & egal(p.join(':'), pass); }
      if (!ok) { if (m) echec(ip); res.writeHead(401, enTetes('text/plain', { 'WWW-Authenticate': 'Basic realm="' + (mode === 'terrain-prive' ? 'ODICOLOR espace de travail' : 'ODICOLOR démonstration privée') + '", charset="UTF-8"', 'Cache-Control': 'no-store' })); return res.end('Authentification requise'); }
    }
    if (apiTerrain) {
      const headers = enTetes('application/json; charset=utf-8', { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' });
      const m = /^\/api\/tournee\/laurent\/(\d{4}-\d{2}-\d{2})$/.exec(chemin);
      const cheminBriefing = chemin === '/api/charlie/briefing';
      const cheminPortefeuille = chemin === CHEMIN_PORTEFEUILLE && req.url === CHEMIN_PORTEFEUILLE;
      if (!m && !cheminBriefing && !cheminPortefeuille) { res.writeHead(404, headers); return res.end(); }
      if (req.method !== 'GET') { res.writeHead(405, { ...headers, Allow: 'GET' }); return res.end(); }
      let resultat;
      try {
        if (estProprietaire) resultat = cheminPortefeuille ? await portefeuille?.() :
          cheminBriefing ? await briefing?.() : await planning?.(m[1]);
      } catch (_) { /* aucun détail en réponse */ }
      if(cheminPortefeuille && !proprietaire?.proprietaire(req)){
        res.writeHead(401,headers);return res.end(JSON.stringify({erreur:'Connexion propriétaire requise.'}));
      }
      res.writeHead(resultat?.statut || 503, headers);
      return res.end(JSON.stringify(resultat?.corps || { erreur: 'Accès aux données Airtable indisponible.' }));
    }
    if (!FICHIERS.has(nom)) { res.writeHead(404, enTetes('text/plain')); return res.end('Introuvable'); }
    const f = path.join(RACINE, nom); let octets; try { octets = fs.readFileSync(f); } catch (_) { res.writeHead(404, enTetes('text/plain')); return res.end('Introuvable'); }
    const html = BUREAU.has(nom) || nom === 'index.html' || nom === 'sw.js' || nom === 'pwa-client.js' || nom === 'recuperation-v47.html' || nom === 'manifest.webmanifest';
    res.writeHead(200, enTetes(TYPES[path.extname(nom)] || 'application/octet-stream', { 'Cache-Control': html ? 'no-store' : 'private, max-age=31536000, immutable', 'Content-Length': octets.length }));
    res.end(req.method === 'HEAD' ? undefined : octets); journal(nom);
  });
}
module.exports = { creer, FICHIERS, PUBLICS };
if (require.main === module) {
  const port = Number(process.env.PORT) || 8080;
  let s;
  try {
    const client = creerClient({ base: process.env.ODICOLOR_AIRTABLE_BASE, jeton: process.env.ODICOLOR_AIRTABLE_READ_TOKEN, patVerifie: process.env.ODICOLOR_AIRTABLE_READ_VERIFIE === 'oui' });
    s = creer({
      user: process.env.DEMO_USER, pass: process.env.DEMO_PASS, mode: process.env.ODICOLOR_MODE || 'demo-prive',
      proxyRailway: process.env.ODICOLOR_PROXY_RAILWAY === 'oui',
      oauthProprietaire: {
        clientId:process.env.ODICOLOR_OWNER_OAUTH_CLIENT_ID, origine:process.env.ODICOLOR_OWNER_OAUTH_ORIGIN,
        cle:process.env.ODICOLOR_OWNER_SESSION_KEY, id:process.env.ODICOLOR_OWNER_AIRTABLE_ID,
        email:process.env.ODICOLOR_OWNER_AIRTABLE_EMAIL,
      },
      planning: creerPlanning({ table: process.env.ODICOLOR_AIRTABLE_TOURNEES, client }),
      briefing: creerBriefing({ client, opportunitesId: process.env.ODICOLOR_AIRTABLE_OPPORTUNITES, importsId: process.env.ODICOLOR_AIRTABLE_IMPORTS_EBP }),
      portefeuille:creerPortefeuille({client,table:process.env.ODICOLOR_AIRTABLE_IMPORTS_EBP,
        lot:process.env.ODICOLOR_AIRTABLE_PORTEFEUILLE_LOT,depuis:process.env.ODICOLOR_PORTEFEUILLE_DEPUIS,
        anneeFichier:process.env.ODICOLOR_PORTEFEUILLE_ANNEE_FICHIER,
        decembre:process.env.ODICOLOR_AIRTABLE_PORTEFEUILLE_DECEMBRE_ACTIF==='oui'}),
    });
  } catch (e) { console.error(e.message); process.exit(1); }
  s.listen(port, '0.0.0.0', () => console.log((process.env.ODICOLOR_MODE === 'terrain-prive' ? 'Espace de travail ODICOLOR prêt sur le port ' : 'Démonstration privée ODICOLOR prête sur le port ') + port + ' · version ' + release.id.slice(0, 12)));
}
