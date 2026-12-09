'use strict';
const {test}=require('node:test');
const a=require('node:assert/strict');
const m=require('../commandes-magasin.js');
const date='2026-12-08T19:00:00Z', uuid='01234567-abcd-4567-8abc-0123456789ab';
const input={clientId:'recBBBBBBBBBBBBBB',client:'Garage fictif',paiementVerifie:true,mode:'retrait',note:'Vendredi',lignes:[{ref:'ABC2',designation:'Produit fictif',q:'3',pu:'9,99',remise:'10'},{ref:'Q',q:'0,5',pu:'1,01'}]};
const faire=(v=input)=>m.construire(v,{uuid,date});
test('commande indépendante, identifiant stable et calcul HT exact',()=>{
 const c=faire();a.equal(c.numero,'CMD-01234567-ABCD-4567-8ABC-0123456789AB');a.equal(c.statut,'À envoyer');
 a.deepEqual(c.lignes.map(l=>l.ht),[2697,51]);a.equal(c.total,2748);
 a.match(m.message(c),/Total HT : 27,48/);
});
test('pas de prix inventé, de quantité nulle, de remise excessive ni de garage non identifié',()=>{
 for(const patch of [{pu:''},{q:0},{remise:'101'},{ref:''},{pu:'1e2'}])a.throws(()=>faire({...input,lignes:[{...input.lignes[0],...patch}]}));
 a.throws(()=>faire({...input,clientId:'Garage fictif'}));
});
test('ouvrir WhatsApp ne change pas le statut ni le contenu',()=>{
 const c=faire();const url=new URL(m.destination(c,'33600000000'));
 a.equal(url.hostname,'wa.me');a.equal(url.pathname,'/33600000000');a.equal(url.searchParams.get('text'),m.message(c));
 a.equal(c.statut,'À envoyer');a.throws(()=>m.destination(c,''));a.throws(()=>m.destination(c,'33600000000?redirect=1'));
});
test('sépare envoi déclaré, réception et facture ; bloque le saut et le renvoi',()=>{
 const c=faire();a.throws(()=>m.avancer(c,'Facturée dans EBP',{type:'facture-ebp',reference:'F1'},date));
 a.throws(()=>m.avancer(c,'Transmise',null,date));
 const t=m.avancer(c,'Transmise',{type:'declaration-envoi',reference:'WhatsApp déclaré'},date);
 a.equal(t.statut,'Transmise');a.equal(c.statut,'À envoyer');a.throws(()=>m.destination(t,'33600000000'));
 a.throws(()=>m.avancer(t,'Confirmée par Mohamed',{type:'declaration-envoi',reference:'WhatsApp déclaré'},date));
});
test('sauvegarde : classements et montants trafiqués rejetés',()=>{
 const c=faire(), key=m.PREFIX+c.id;
 a.equal(m.valide(c,key),true);a.equal(m.valide(c,key+'1'),false);
 a.equal(m.valide({...c,total:c.total-1},key),false);
 a.equal(m.valide({...c,statut:'Facturée dans EBP'},key),false);
 a.throws(()=>m.destination(faire({...input,paiementVerifie:false}),'33600000000'));
});
test('livraison : adresse et date valides obligatoires ; plafond actif',()=>{
 a.throws(()=>faire({...input,mode:'livraison'}));
 a.throws(()=>faire({...input,mode:'livraison',adresseLivraison:'Rue du test',dateLivraison:'2026-02-31'}));
 a.equal(faire({...input,mode:'livraison',adresseLivraison:'Rue du test',dateLivraison:'2026-12-10'}).dateLivraison,'2026-12-10');
 a.throws(()=>faire({...input,lignes:[{...input.lignes[0],remise:'61'}]}));
});
