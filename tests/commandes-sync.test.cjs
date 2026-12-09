'use strict';
// Recette FICTIVE bout en bout : client → API → stockage persistant simulé, avec coupures réseau. Aucun réseau réel.
const {test}=require('node:test');
const a=require('node:assert/strict');
const {client}=require('../commandes-sync.js');
const saisie={clientId:'recBBBBBBBBBBBBBB',client:'Garage fictif',paiementVerifie:true,mode:'retrait',note:'',lignes:[{ref:'ABC2',designation:'Produit fictif',q:'3',pu:'9,99',remise:'10'}]};
const U='01234567-abcd-4567-8abc-0123456789ab';
const JV='jeton-vendeur-fictif-0001', JV2='jeton-vendeur2-fictif-002', JM='jeton-magasin-fictif-0001', JM2='jeton-magasin2-fictif-02', JE='jeton-ebp-fictif-00000001', JX='jeton-inconnu-fictif-00001';
async function monde(){
 const {traiter,sha256}=await import('../workers/commandes-suivi.mjs');
 const sessions={[await sha256(JV)]:{utilisateur:'v1',role:'vendeur',magasinId:'M1'},[await sha256(JV2)]:{utilisateur:'v2',role:'vendeur',magasinId:'M1'},
  [await sha256(JM)]:{utilisateur:'m1',role:'magasin',magasinId:'M1'},[await sha256(JM2)]:{utilisateur:'m2',role:'magasin',magasinId:'M2'},[await sha256(JE)]:{utilisateur:'ebp',role:'ebp'}};
 let etat=null,ecritures=0,panneStockage=false,t=0;
 const stockage={lire:async()=>etat&&JSON.parse(JSON.stringify(etat)),ecrire:async e=>{if(panneStockage)throw Error('panne');etat=JSON.parse(JSON.stringify(e));ecritures++;}};
 const horloge=()=>new Date(Date.UTC(2026,11,9,8,0,t++)).toISOString();
 const net={coupe:false,perdreReponse:0,envoyes:0};
 const fetchFn=async(url,o)=>{
  if(net.coupe)throw new TypeError('network down');
  net.envoyes++;
  const u=new URL(url,'https://x.invalid');
  const r=await traiter({methode:o.method,chemin:u.pathname,entetes:o.headers,corps:o.body},{sessions,stockage,horloge});
  if(net.perdreReponse>0){net.perdreReponse--;throw new TypeError('reponse perdue');}
  return {status:r.statut,json:async()=>r.corps};
 };
 let nClient=0;
 const mem=()=>{let e=null;return {lire:async()=>e&&JSON.parse(JSON.stringify(e)),ecrire:async x=>{e=JSON.parse(JSON.stringify(x));}};};
 const cl=(jeton)=>client({jeton,fetchFn,stockage:mem(),genId:(()=>{let i=0;const p=jeton.slice(6,9)+(++nClient);return()=>p+'-op-'+String(++i).padStart(5,'0');})()});
 return {cl,net,stockage,get ecritures(){return ecritures},panne:v=>{panneStockage=v},get etat(){return etat}};
}
test('vendeur → magasin : transmission, confirmation, préparation, prête, livraison ; avancement visible côté vendeur',async()=>{
 const m=await monde(),v=m.cl(JV),mg=m.cl(JM);
 await v.empiler('creer',{uuid:U,commande:saisie});a.equal((await v.synchroniser()).envoyees,1);
 const [c]=await v.rafraichir();a.equal(c.statut,'À envoyer');
 await v.empiler('avancer',{id:c.id,revisionLue:c.revision,vers:'Transmise'});await v.synchroniser();
 a.equal((await mg.rafraichir()).length,1);
 let cur=(await mg.rafraichir())[0];
 for(const [vers,preuve] of [['Confirmée par Mohamed'],['En préparation'],['Prête'],['Livrée',{reference:'Bon fictif 1'}]]){
  await mg.empiler('avancer',{id:cur.id,revisionLue:cur.revision,vers,preuve});a.equal((await mg.synchroniser()).envoyees,1);cur=(await mg.rafraichir())[0];a.equal(cur.statut,vers);
 }
 const av=await (async()=>{await v.rafraichir();return v.avancement();})();a.equal(av.commandes[0].statut,'Livrée');a.equal(av.enAttente,0);
});
test('interruption réseau : file conservée, renvoi avec le même opId, aucune double application',async()=>{
 const m=await monde(),v=m.cl(JV);
 m.net.coupe=true;await v.empiler('creer',{uuid:U,commande:saisie});
 let b=await v.synchroniser();a.equal(b.interrompu,true);a.equal((await v.avancement()).enAttente,1);a.equal(m.net.envoyes,0);
 m.net.coupe=false;m.net.perdreReponse=1; // le serveur applique mais la réponse se perd
 b=await v.synchroniser();a.equal(b.interrompu,true);a.equal((await v.avancement()).enAttente,1);
 b=await v.synchroniser();a.equal(b.envoyees,1);a.equal((await v.avancement()).enAttente,0);
 const l=await v.rafraichir();a.equal(l.length,1);a.equal(l[0].revision,1);a.equal(m.ecritures,1);
});
test('doublon : même commande soumise par deux appareils / restaurée = une seule commande',async()=>{
 const m=await monde(),v=m.cl(JV),v1b=m.cl(JV);
 await v.empiler('creer',{uuid:U,commande:saisie});await v1b.empiler('creer',{uuid:U,commande:saisie});
 await v.synchroniser();const b=await v1b.synchroniser();a.equal(b.envoyees,1);
 a.equal((await v.rafraichir()).length,1);
 const w=m.cl(JV2);await w.empiler('creer',{uuid:U,commande:saisie});const bw=await w.synchroniser();a.equal(bw.alertes,1);a.equal((await w.rafraichir()).length,0);
});
test('conflit : conservé en alerte avec la version serveur ; rien n’est écrasé',async()=>{
 const m=await monde(),v=m.cl(JV),v1b=m.cl(JV);
 await v.empiler('creer',{uuid:U,commande:{...saisie,lignes:[{ref:'ABC2',q:'1'}]},brouillon:true});await v.synchroniser();
 const [c]=await v.rafraichir();
 await v.empiler('modifier',{id:c.id,revisionLue:c.revision,brouillon:true,commande:{...saisie,lignes:[{ref:'ABC2',q:'1',pu:'5'}]}});
 await v1b.empiler('modifier',{id:c.id,revisionLue:c.revision,brouillon:true,commande:{...saisie,lignes:[{ref:'ABC2',q:'1',pu:'7'}]}});
 await v.synchroniser();const b=await v1b.synchroniser();a.equal(b.alertes,1);
 const al=(await v1b.avancement()).alertes[0];a.equal(al.statut,'conflit');a.equal(al.serveur.total,500);a.equal((await v.rafraichir())[0].total,500);
});
test('restauration : redémarrage du serveur depuis le stockage persistant, rien de perdu, pas de doublon au rejeu',async()=>{
 const m=await monde(),v=m.cl(JV);
 await v.empiler('creer',{uuid:U,commande:saisie});await v.synchroniser();
 const instantane=JSON.stringify(m.etat); // sauvegarde
 const l1=await v.rafraichir();
 // « nouveau serveur » : même stockage, état relu à chaque requête → identique
 a.deepEqual(await v.rafraichir(),l1);
 // restauration d'un état plus ancien puis rejeu de l'opération déjà appliquée : la commande n'apparaît qu'une fois
 await m.stockage.ecrire(JSON.parse(instantane));
 const v2=m.cl(JV);await v2.empiler('creer',{uuid:U,commande:saisie});await v2.synchroniser();a.equal((await v2.rafraichir()).length,1);
});
test('authentification et rôles : jeton inconnu/absent refusé, magasin d’un autre périmètre aveugle, vendeur ne livre pas',async()=>{
 const m=await monde();
 const x=m.cl(JX);await x.empiler('creer',{uuid:U,commande:saisie});const b=await x.synchroniser();a.equal(b.auth,true);a.equal((await x.avancement()).enAttente,1);
 await assert_rejects(()=>x.rafraichir());
 const v=m.cl(JV),m2=m.cl(JM2),mg=m.cl(JM);
 await v.empiler('creer',{uuid:U,commande:saisie});await v.synchroniser();const [c]=await v.rafraichir();
 await v.empiler('avancer',{id:c.id,revisionLue:c.revision,vers:'Transmise'});await v.synchroniser();
 a.equal((await m2.rafraichir()).length,0);a.equal((await mg.rafraichir()).length,1);
 await m2.empiler('avancer',{id:c.id,revisionLue:c.revision+1,vers:'Confirmée par Mohamed'});a.equal((await m2.synchroniser()).alertes,1);
 await v.empiler('avancer',{id:c.id,revisionLue:c.revision+1,vers:'Confirmée par Mohamed'});a.equal((await v.synchroniser()).alertes,1);
 const e=m.cl(JE);await e.empiler('avancer',{id:c.id,revisionLue:c.revision+1,vers:'Facturée dans EBP'});a.equal((await e.synchroniser()).alertes,1);
 a.equal((await v.rafraichir())[0].statut,'Transmise');
});
test('panne de stockage : rien n’est annoncé comme appliqué, l’opération reste en file puis passe au retour du service',async()=>{
 const m=await monde(),v=m.cl(JV);
 await v.empiler('creer',{uuid:U,commande:saisie});m.panne(true);
 const b=await v.synchroniser();a.equal(b.interrompu,true);a.equal((await v.avancement()).enAttente,1);a.equal(m.etat,null);
 m.panne(false);a.equal((await v.synchroniser()).envoyees,1);a.equal((await v.rafraichir()).length,1);
});
test('entrées hostiles : corps trop grand, JSON invalide, chemin inconnu',async()=>{
 const {traiter,sha256}=await import('../workers/commandes-suivi.mjs');
 const sessions={[await sha256(JV)]:{utilisateur:'v1',role:'vendeur',magasinId:'M1'}};let etat=null;
 const stockage={lire:async()=>etat,ecrire:async e=>{etat=e;}};const en={authorization:'Bearer '+JV};
 const r=(chemin,corps,methode='POST')=>traiter({methode,chemin,entetes:en,corps},{sessions,stockage});
 a.equal((await r('/api/commandes/creer','x'.repeat(30000))).statut,413);
 a.equal((await r('/api/commandes/creer','{pas du json')).statut,400);
 a.equal((await r('/api/commandes/creer','[]')).statut,400);
 a.equal((await r('/api/autre','{}')).statut,404);
 a.equal((await r('/api/commandes/supprimer','{}')).statut,405);
 a.equal((await r('/api/commandes/../x','{}','GET')).statut,404);
 a.equal((await traiter({methode:'GET',chemin:'/api/commandes',entetes:{},corps:''},{sessions,stockage})).statut,401);
});
async function assert_rejects(f){let ok=false;try{await f()}catch{ok=true}a.ok(ok);}
