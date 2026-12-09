// API du suivi partagé des commandes (vendeur ↔ magasin). NON branchée sur le Worker de production, NON déployée.
// Fonction pure : traiter(requete, {sessions, stockage}) → {statut, corps}. Aucun secret dans le dépôt :
// `sessions` = { [sha256(jeton) en hex]: {utilisateur, role, magasinId} } fournie par la configuration privée.
// `stockage` = { lire():Promise<état|null>, ecrire(état):Promise<void> } ; l'écriture doit être sérialisée
// (Durable Object ou équivalent mono-écrivain) : un simple KV ne suffit pas pour deux écrivains simultanés.
import {createRequire} from 'node:module';
const {Serveur}=createRequire(import.meta.url)('../socle/commandes-suivi.js');
const MAX=20000, ID=/^[A-Za-z0-9-]{8,64}$/;
export const sha256=async t=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const rep=(statut,corps)=>({statut,corps});
let file=Promise.resolve(); // sérialise les requêtes d'une même instance
export function traiter(req,ctx){const r=file.then(()=>traiterUne(req,ctx),()=>traiterUne(req,ctx));file=r.catch(()=>{});return r;}
async function traiterUne(req,{sessions,stockage,horloge}){
  const auth=/^Bearer ([A-Za-z0-9._~-]{16,200})$/.exec(req.entetes?.authorization||'');
  const profil=auth&&Object.hasOwn(sessions,await sha256(auth[1]))?sessions[await sha256(auth[1])]:null;
  if(!profil)return rep(401,{erreur:'Authentification requise.'});
  const jeton=auth[1];
  const srv=new Serveur({horloge});
  const etat=await stockage.lire();if(etat)srv.importer(etat);
  try{srv.ouvrirSession(jeton,profil);}catch{return rep(403,{erreur:'Session invalide.'});}
  const [,api,ressource,sous]=req.chemin.split('/');
  if(api!=='api'||ressource!=='commandes')return rep(404,{erreur:'Inconnu.'});
  try{
    if(req.methode==='GET'){
      if(!sous)return rep(200,{commandes:srv.liste(jeton)});
      return rep(200,{commande:srv.lire(jeton,sous)});
    }
    if(req.methode!=='POST'||!['creer','modifier','avancer','rapprocher'].includes(sous))return rep(405,{erreur:'Méthode refusée.'});
    if(typeof req.corps!=='string'||req.corps.length>MAX)return rep(413,{erreur:'Requête trop grande.'});
    let op;try{op=JSON.parse(req.corps);}catch{return rep(400,{erreur:'JSON illisible.'});}
    if(!op||typeof op!=='object'||Array.isArray(op))return rep(400,{erreur:'Opération illisible.'});
    if(op.id!==undefined&&!ID.test(String(op.id)))return rep(400,{erreur:'Identifiant invalide.'});
    const avant=JSON.stringify(srv.exporter());
    const r=srv[sous==='rapprocher'?'rapprocherEbp':sous](jeton,op);
    const apres=JSON.stringify(srv.exporter());
    if(apres!==avant)await stockage.ecrire(JSON.parse(apres)); // l'écriture échoue → exception → 503, rien n'est annoncé comme appliqué
    return rep(200,r);
  }catch(e){return rep(/introuvable|accès refusé/.test(e.message)?404:503,{erreur:/introuvable|accès refusé/.test(e.message)?e.message:'Service indisponible.'});}
}
