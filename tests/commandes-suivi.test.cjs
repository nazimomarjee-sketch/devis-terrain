'use strict';
// Recette FICTIVE du suivi partagé vendeur-magasin : aucune donnée réelle, aucun réseau, rien écrit dans Airtable.
const {test}=require('node:test');
const a=require('node:assert/strict');
const {Serveur}=require('../socle/commandes-suivi.js');
const uuid='01234567-abcd-4567-8abc-0123456789ab', uuid2='11111111-abcd-4567-8abc-0123456789ab';
const saisie={clientId:'recBBBBBBBBBBBBBB',client:'Garage fictif',paiementVerifie:true,mode:'retrait',note:'',lignes:[{ref:'ABC2',designation:'Produit fictif',q:'3',pu:'9,99',remise:'10'}]};
const sansPrix={...saisie,lignes:[{ref:'ABC2',designation:'Produit fictif',q:'1'}]};
let n=0;const op=(x={})=>({opId:'op-'+String(++n).padStart(6,'0'),...x});
function monde(){
 let t=0;const s=new Serveur({horloge:()=>new Date(Date.UTC(2026,11,9,8,0,t++)).toISOString()});
 s.ouvrirSession('jeton-vendeur-1',{utilisateur:'vendeur1',role:'vendeur',magasinId:'M1'});
 s.ouvrirSession('jeton-vendeur-1b',{utilisateur:'vendeur1',role:'vendeur',magasinId:'M1'}); // 2e appareil du même vendeur
 s.ouvrirSession('jeton-vendeur-2',{utilisateur:'vendeur2',role:'vendeur',magasinId:'M1'});
 s.ouvrirSession('jeton-vendeur-3',{utilisateur:'vendeur3',role:'vendeur',magasinId:'M2'});
 s.ouvrirSession('jeton-magasin-1',{utilisateur:'magasin1',role:'magasin',magasinId:'M1'});
 s.ouvrirSession('jeton-magasin-1b',{utilisateur:'magasin1b',role:'magasin',magasinId:'M1'});
 s.ouvrirSession('jeton-magasin-2',{utilisateur:'magasin2',role:'magasin',magasinId:'M2'});
 s.ouvrirSession('jeton-ebp-00',{utilisateur:'rapprochement',role:'ebp'});
 s.ouvrirSession('jeton-direction',{utilisateur:'direction',role:'direction'});
 return s;
}
const V1='jeton-vendeur-1',M1='jeton-magasin-1',E='jeton-ebp-00';
function jusquaLivree(s,id=uuid){
 let c=s.creer(V1,op({uuid:id,commande:saisie})).commande;
 for(const [j,vers,preuve] of [[V1,'Transmise'],[M1,'Confirmée par Mohamed'],[M1,'En préparation'],[M1,'Prête'],[M1,'Livrée',{reference:'Bon de remise fictif n°1'}]]){
  const r=s.avancer(j,op({id:c.id,revisionLue:c.revision,vers,preuve}));a.equal(r.statut,'applique',vers+' : '+r.motif);c=r.commande;
 }
 return c;
}
test('parcours complet : transmission déclarée ≠ réception confirmée, puis facturation seulement par pièce EBP',()=>{
 const s=monde();let c=jusquaLivree(s);a.equal(c.statut,'Livrée');a.equal(c.total,2697);
 a.equal(c.historique.find(h=>h.statut==='Transmise').reference,'Transmission déclarée par le vendeur (réception non confirmée)');
 a.equal(s.avancer(E,op({id:c.id,revisionLue:c.revision,vers:'Facturée dans EBP'})).statut,'refuse'); // ne se déclare pas
 a.equal(s.avancer(V1,op({id:c.id,revisionLue:c.revision,vers:'Facturée dans EBP'})).statut,'refuse');
 a.match(s.rapprocherEbp(E,op({id:c.id,revisionLue:c.revision,reference:'F-INEXISTANTE'})).motif,/pas de facturation sans preuve/);
 s.importerPieceEbp({reference:'F-001',clientId:'recBBBBBBBBBBBBBB',htCents:2697});
 const r=s.rapprocherEbp(E,op({id:c.id,revisionLue:c.revision,reference:'F-001'}));a.equal(r.statut,'applique');a.equal(r.commande.statut,'Facturée dans EBP');
 a.equal(r.commande.historique.at(-1).reference,'F-001');
 // la pièce ne sert qu'une fois
 const d=s.creer(V1,op({uuid:uuid2,commande:saisie})).commande;
 a.match(s.rapprocherEbp(E,op({id:d.id,revisionLue:d.revision,reference:'F-001'})).motif,/livrée/); // pas encore livrée
 const d2=jusquaLivree(s,'22222222-abcd-4567-8abc-0123456789ab'); // 2e commande livrée, même montant : la pièce déjà utilisée est refusée
 a.match(s.rapprocherEbp(E,op({id:d2.id,revisionLue:d2.revision,reference:'F-001'})).motif,/déjà rapprochée/);a.equal(s.lire(V1,d2.id).statut,'Livrée');
});
test('rapprochement refusé si la pièce ne concorde pas (total ou client)',()=>{
 const s=monde();const c=jusquaLivree(s);
 s.importerPieceEbp({reference:'F-BAD',clientId:'recBBBBBBBBBBBBBB',htCents:2696});
 s.importerPieceEbp({reference:'F-CLI',clientId:'recCCCCCCCCCCCCCC',htCents:2697});
 for(const reference of ['F-BAD','F-CLI'])a.match(s.rapprocherEbp(E,op({id:c.id,revisionLue:c.revision,reference})).motif,/ne concorde pas/);
 a.equal(s.lire(V1,c.id).statut,'Livrée');
 a.throws(()=>s.importerPieceEbp({reference:'F-BAD',clientId:'x',htCents:1}),/déjà importée/);
});
test('contrôle des rôles : chacun ne pose que ses états ; pas de saut, pas de retour, livraison sans preuve refusée',()=>{
 const s=monde();let c=s.creer(V1,op({uuid,commande:saisie})).commande;
 a.equal(s.avancer(M1,op({id:c.id,revisionLue:c.revision,vers:'Transmise'})).statut,'refuse'); // magasin ne voit pas encore la commande
 a.equal(s.avancer(V1,op({id:c.id,revisionLue:c.revision,vers:'Prête'})).statut,'refuse'); // rôle
 c=s.avancer(V1,op({id:c.id,revisionLue:c.revision,vers:'Transmise'})).commande;
 a.equal(s.avancer(M1,op({id:c.id,revisionLue:c.revision,vers:'Prête'})).statut,'refuse'); // saut
 a.equal(s.avancer('jeton-direction',op({id:c.id,revisionLue:c.revision,vers:'Confirmée par Mohamed'})).statut,'refuse'); // direction lecture seule
 c=s.avancer(M1,op({id:c.id,revisionLue:c.revision,vers:'Confirmée par Mohamed'})).commande;
 a.equal(s.avancer(M1,op({id:c.id,revisionLue:c.revision,vers:'Transmise'})).statut,'refuse'); // retour
 for(const vers of ['En préparation','Prête'])c=s.avancer(M1,op({id:c.id,revisionLue:c.revision,vers})).commande;
 for(const preuve of [undefined,{},{reference:'  '}])a.match(s.avancer(M1,op({id:c.id,revisionLue:c.revision,vers:'Livrée',preuve})).motif,/sans preuve/);
 a.equal(s.lire(V1,c.id).statut,'Prête');
});
test('accès refusé aux personnes non autorisées, sans révéler l’existence de la commande',()=>{
 const s=monde();const c=s.creer(V1,op({uuid,commande:saisie})).commande;
 const msg=(()=>{try{s.lire('jeton-inconnu-xx',c.id)}catch(e){return e.message}})();a.match(msg,/Session inconnue/);
 for(const j of ['jeton-vendeur-2','jeton-vendeur-3','jeton-magasin-1','jeton-magasin-2','jeton-ebp-00'])a.throws(()=>s.lire(j,c.id),/introuvable ou accès refusé/);
 a.throws(()=>s.lire('jeton-vendeur-2','00000000-0000-4000-8000-000000000000'),/introuvable ou accès refusé/); // même message qu'une commande existante
 a.equal(s.avancer('jeton-vendeur-2',op({id:c.id,revisionLue:c.revision,vers:'Transmise'})).motif,'Commande introuvable ou accès refusé.');
 a.equal(s.modifier('jeton-vendeur-2',op({id:c.id,revisionLue:c.revision,commande:saisie})).statut,'refuse');
 a.deepEqual(s.liste('jeton-vendeur-2'),[]);a.deepEqual(s.liste('jeton-vendeur-3'),[]);a.equal(s.liste('jeton-direction').length,1);
 // magasin : voit seulement les commandes transmises de SON périmètre
 a.deepEqual(s.liste(M1),[]);
 s.avancer(V1,op({id:c.id,revisionLue:c.revision,vers:'Transmise'}));
 a.equal(s.liste(M1).length,1);a.deepEqual(s.liste('jeton-magasin-2'),[]);a.throws(()=>s.lire('jeton-magasin-2',c.id),/accès refusé/);
 // un vendeur ne peut ni créer pour un autre rôle ni se faire passer pour magasin
 a.equal(s.creer(M1,op({uuid:uuid2,commande:saisie})).statut,'refuse');
 // session révoquée
 s.revoquer(V1);a.equal(s.creer(V1,op({uuid:uuid2,commande:saisie})).statut,'refuse');a.throws(()=>s.liste(V1),/révoquée/);
});
test('tentatives en double : même opération rejouée = premier résultat ; restauration sans doublon',()=>{
 const s=monde();const o=op({uuid,commande:saisie});
 const r1=s.creer(V1,o),r2=s.creer(V1,o);a.equal(r1.statut,'applique');a.equal(r2.dejaRecu,true);a.equal(r2.commande.revision,r1.commande.revision);a.equal(s.liste(V1).length,1);
 // coupure puis seconde soumission avec un NOUVEL identifiant d'opération (restauration d'une sauvegarde) : pas de doublon
 const r3=s.creer('jeton-vendeur-1b',op({uuid,commande:saisie}));a.equal(r3.statut,'existe');a.equal(s.liste(V1).length,1);a.equal(r3.commande.revision,r1.commande.revision);
 // un autre vendeur ne peut pas « restaurer » le même numéro
 a.equal(s.creer('jeton-vendeur-2',op({uuid,commande:saisie})).statut,'refuse');
 // même identifiant d'opération, contenu différent : refusé
 a.match(s.creer(V1,{...o,uuid:uuid2}).motif,/déjà utilisé avec un autre contenu/);
 // transition rejouée : appliquée une seule fois
 const c=r1.commande,t=op({id:c.id,revisionLue:c.revision,vers:'Transmise'});
 a.equal(s.avancer(V1,t).statut,'applique');a.equal(s.avancer(V1,t).dejaRecu,true);
 a.equal(s.lire(V1,c.id).historique.filter(h=>h.statut==='Transmise').length,1);a.equal(s.lire(V1,c.id).revision,c.revision+1);
 // transition rejouée avec un NOUVEL opId sur révision périmée : conflit, pas de seconde application
 const r=s.avancer(V1,op({id:c.id,revisionLue:c.revision,vers:'Transmise'}));a.equal(r.statut,'conflit');
});
test('conflits de mise à jour : deux appareils, rien n’est écrasé, la version serveur est renvoyée',()=>{
 const s=monde();let c=s.creer(V1,op({uuid,commande:sansPrix,brouillon:true})).commande;
 a.equal(c.statut,'Brouillon');a.equal(c.total,null);
 // appareils 1 et 1b lisent la même révision, saisissent des prix différents
 const A=s.modifier(V1,op({id:c.id,revisionLue:c.revision,brouillon:true,commande:{...sansPrix,lignes:[{...sansPrix.lignes[0],pu:'5'}]}}));
 a.equal(A.statut,'applique');a.equal(A.commande.total,500);
 const B=s.modifier('jeton-vendeur-1b',op({id:c.id,revisionLue:c.revision,brouillon:true,commande:{...sansPrix,lignes:[{...sansPrix.lignes[0],pu:'7'}]}}));
 a.equal(B.statut,'conflit');a.equal(B.serveur.total,500);a.equal(B.serveur.revision,c.revision+1);a.equal(s.lire(V1,c.id).total,500);
 // reprise humaine : l'appareil 1b repart de la révision serveur
 const C2=s.modifier('jeton-vendeur-1b',op({id:c.id,revisionLue:B.serveur.revision,commande:{...sansPrix,lignes:[{...sansPrix.lignes[0],pu:'7'}]}}));
 a.equal(C2.statut,'applique');a.equal(C2.commande.statut,'À envoyer');a.equal(C2.commande.total,700);
 // conflit magasin : deux sessions magasin posent le même état en même temps → une seule application
 let d=s.avancer(V1,op({id:c.id,revisionLue:C2.commande.revision,vers:'Transmise'})).commande;
 const x=s.avancer(M1,op({id:d.id,revisionLue:d.revision,vers:'Confirmée par Mohamed'})),y=s.avancer('jeton-magasin-1b',op({id:d.id,revisionLue:d.revision,vers:'Confirmée par Mohamed'}));
 a.equal(x.statut,'applique');a.equal(y.statut,'conflit');a.equal(s.lire(M1,d.id).historique.filter(h=>h.statut==='Confirmée par Mohamed').length,1);
 // une commande transmise n'est plus modifiable par le vendeur
 a.match(s.modifier(V1,op({id:d.id,revisionLue:s.lire(V1,d.id).revision,commande:saisie})).motif,/non modifiable/);
});
test('prix manquant : « À confirmer », jamais d’ancien tarif repris, pas de transmission sans prix',()=>{
 const s=monde();const c=s.creer(V1,op({uuid,commande:sansPrix,brouillon:true})).commande;
 a.equal(c.lignes[0].pu,null);a.equal(c.total,null);
 a.match(require('../commandes-magasin.js').message(c),/Prix à confirmer/);
 a.equal(s.avancer(V1,op({id:c.id,revisionLue:c.revision,vers:'Transmise'})).statut,'refuse'); // brouillon : saut
 a.match(s.modifier(V1,op({id:c.id,revisionLue:c.revision,commande:sansPrix})).motif,/invalide|Quantité, prix/); // « À envoyer » exige un prix
 a.equal(s.lire(V1,c.id).statut,'Brouillon');
 a.equal(s.creer(V1,op({uuid:uuid2,commande:sansPrix})).statut,'refuse'); // hors brouillon, le prix est obligatoire
});
test('historique et audit : ajout seul, acteur et rôle tracés, refus journalisés',()=>{
 const s=monde();const c=jusquaLivree(s);const h=s.lire(V1,c.id);
 a.equal(h.journal.length,6);a.deepEqual(h.journal.map(j=>j.revision),[1,2,3,4,5,6]);
 a.deepEqual(h.journal.map(j=>j.role),['vendeur','vendeur','magasin','magasin','magasin','magasin']);
 a.equal(h.historique.map(x=>x.statut).join('>'),'À envoyer>Transmise>Confirmée par Mohamed>En préparation>Prête>Livrée');
 s.avancer(V1,op({id:c.id,revisionLue:99,vers:'Facturée dans EBP'}));
 const refus=s.audit.filter(e=>e.type==='refus');a.ok(refus.length>=1);a.ok(s.audit.every(Object.isFrozen));
 a.ok(s.audit.every((e,i)=>e.n===i+1));
 // copies : modifier une vue ne change pas le serveur
 const v=s.lire(V1,c.id);v.statut='Facturée dans EBP';v.historique.length=0;a.equal(s.lire(V1,c.id).statut,'Livrée');
});
test('sabotage contrôlé : sans pièce EBP concordante, jamais de statut « Facturée »',()=>{
 const s=monde();const c=jusquaLivree(s);
 for(const j of [V1,M1,'jeton-direction','jeton-ebp-00'])a.notEqual(s.avancer(j,op({id:c.id,revisionLue:c.revision,vers:'Facturée dans EBP',preuve:{reference:'F-INVENTEE'}})).statut,'applique');
 a.equal(s.lire(V1,c.id).statut,'Livrée');a.equal(s.liste('jeton-direction').some(x=>x.statut==='Facturée dans EBP'),false);
});
test('« Prix à confirmer » : part chez le magasin sans prix, se chiffre ensuite, la facturation attend le prix',()=>{
 const s=monde();
 const r=s.creer(V1,op({uuid,commande:sansPrix,transmettre:true,urgence:'urgente'}));
 a.equal(r.statut,'applique');a.equal(r.commande.statut,'Transmise');a.equal(r.commande.total,null);a.equal(r.commande.urgence,'urgente');a.equal(r.commande.lignes[0].pu,null);
 a.equal(s.creer(V1,op({uuid:uuid2,commande:sansPrix})).statut,'refuse'); // sans « transmettre », le prix reste obligatoire hors brouillon
 a.equal(s.creer(V1,op({uuid:uuid2,commande:{...saisie,paiementVerifie:false},transmettre:true})).statut,'refuse'); // règlement non vérifié
 a.equal(s.creer(V1,op({uuid:uuid2,commande:saisie,transmettre:true,brouillon:true})).statut,'refuse');
 a.equal(s.creer(V1,op({uuid:uuid2,commande:saisie,urgence:'maximale'})).statut,'refuse');
 let c=r.commande;
 for(const [j,vers,preuve] of [[M1,'Confirmée par Mohamed'],[M1,'En préparation'],[M1,'Prête'],[M1,'Livrée',{reference:'Bon n°1'}]])c=s.avancer(j,op({id:c.id,revisionLue:c.revision,vers,preuve})).commande;
 s.importerPieceEbp({reference:'F-9',clientId:'recBBBBBBBBBBBBBB',htCents:1000});
 a.match(s.rapprocherEbp(E,op({id:c.id,revisionLue:c.revision,reference:'F-9'})).motif,/Prix à confirmer/);
 a.equal(s.chiffrer(M1,op({id:c.id,revisionLue:c.revision,prix:[{ref:'ABC2',pu:'10'}]})).statut,'refuse'); // magasin ne chiffre pas
 a.equal(s.chiffrer(V1,op({id:c.id,revisionLue:c.revision,prix:[{ref:'ZZZ',pu:'10'}]})).statut,'refuse');
 const ch=s.chiffrer(V1,op({id:c.id,revisionLue:c.revision,prix:[{ref:'ABC2',pu:'10'}]}));a.equal(ch.statut,'applique');a.equal(ch.commande.total,1000);
 a.equal(s.chiffrer(V1,op({id:c.id,revisionLue:ch.commande.revision,prix:[{ref:'ABC2',pu:'11'}]})).statut,'refuse'); // déjà chiffrée : pas de réécriture
 a.equal(s.rapprocherEbp(E,op({id:c.id,revisionLue:ch.commande.revision,reference:'F-9'})).commande.statut,'Facturée dans EBP');
});
