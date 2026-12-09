// API du suivi partagé des commandes (vendeur ↔ magasin). Logique de requête commune au module de test (traiter)
// et au Durable Object (workers/commandes-do.mjs). Aucun secret dans le dépôt.
import {createRequire} from 'node:module';
const {Serveur}=createRequire(import.meta.url)('../socle/commandes-suivi.js');
export {Serveur};
export const MAX=20000, ID=/^[A-Za-z0-9-]{8,64}$/, ACTIONS=['creer','modifier','avancer','rapprocher','signaler','chiffrer'];
export const sha256=async t=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t)))].map(b=>b.toString(16).padStart(2,'0')).join('');
export const rep=(statut,corps)=>({statut,corps});
export const lireJeton=h=>/^Bearer ([A-Za-z0-9._~-]{16,200})$/.exec(h||'')?.[1]||null;
// Exécute UNE requête sur un Serveur déjà authentifié (session ouverte sous la clé `cle`). Ne persiste rien.
export function executer(srv,cle,req){
  const [,api,ressource,sous]=req.chemin.split('/');
  if(api!=='api'||ressource!=='commandes')return rep(404,{erreur:'Inconnu.'});
  try{
    if(req.methode==='GET'){
      if(!sous)return rep(200,{commandes:srv.liste(cle)});
      if(sous==='moi'){const s=srv.sessions.get(cle);return rep(200,{utilisateur:s.utilisateur,role:s.role,magasinId:s.magasinId});}
      return rep(200,{commande:srv.lire(cle,sous)});
    }
    if(req.methode!=='POST'||!ACTIONS.includes(sous))return rep(405,{erreur:'Méthode refusée.'});
    if(typeof req.corps!=='string'||req.corps.length>MAX)return rep(413,{erreur:'Requête trop grande.'});
    let op;try{op=JSON.parse(req.corps);}catch{return rep(400,{erreur:'JSON illisible.'});}
    if(!op||typeof op!=='object'||Array.isArray(op))return rep(400,{erreur:'Opération illisible.'});
    if(op.id!==undefined&&!ID.test(String(op.id)))return rep(400,{erreur:'Identifiant invalide.'});
    return rep(200,srv[sous==='rapprocher'?'rapprocherEbp':sous](cle,op));
  }catch(e){const nf=/introuvable|accès refusé/.test(e.message);return rep(nf?404:503,{erreur:nf?e.message:'Service indisponible.'});}
}
// Version sans Durable Object (tests de logique) : `sessions` = { sha256(jeton): {utilisateur, role, magasinId} }.
let file=Promise.resolve();
export function traiter(req,ctx){const r=file.then(()=>traiterUne(req,ctx),()=>traiterUne(req,ctx));file=r.catch(()=>{});return r;}
async function traiterUne(req,{sessions,stockage,horloge}){
  const jeton=lireJeton(req.entetes?.authorization), h=jeton&&await sha256(jeton);
  const profil=h&&Object.hasOwn(sessions,h)?sessions[h]:null;
  if(!profil)return rep(401,{erreur:'Authentification requise.'});
  const srv=new Serveur({horloge});
  const etat=await stockage.lire();if(etat)srv.importer(etat);
  try{srv.ouvrirSession(jeton,profil);}catch{return rep(403,{erreur:'Session invalide.'});}
  const avant=JSON.stringify(srv.exporter());
  const r=executer(srv,jeton,req);
  try{const apres=JSON.stringify(srv.exporter());if(apres!==avant)await stockage.ecrire(JSON.parse(apres));}
  catch{return rep(503,{erreur:'Service indisponible.'});}
  return r;
}
