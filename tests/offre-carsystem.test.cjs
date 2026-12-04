'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const {verifier,calculer}=require('../offre-carsystem.js');
function doc(){return {version:1,marque:'Carsystem',nature:'tarif_vente_ht',devise:'EUR',
  source:{libelle:'Document de vente synthétique',dateDocument:'2028-01-01',valideDu:'2028-01-02',valideAu:'2028-04-30'},
  articles:[{reference:'A-42.01',designation:'Article fictif',unite:'Boîte de test',
    paliers:[{quantiteMin:3,puHtCentimes:123},{quantiteMin:12,puHtCentimes:111}]}]};}
test('prix de vente HT exact et calcul entier par palier',()=>{
  const t=verifier(doc()),jour='2028-02-29';
  assert.equal(calculer(t,'A-42',12,jour).etat,'reference_absente');
  assert.equal(calculer(t,'A4201',12,jour).etat,'reference_absente');
  assert.equal(calculer(t,'A-42.01',2,jour).etat,'palier_absent');
  assert.equal(calculer(t,'A-42.01',11,jour).totalHtCentimes,1353);
  assert.deepEqual(calculer(t,'a-42.01',12,jour),{etat:'ok',reference:'A-42.01',designation:'Article fictif',
    unite:'Boîte de test',quantite:12,quantiteMin:12,puHtCentimes:111,totalHtCentimes:1332});
  for(const n of [0,1.5,NaN,Infinity,'12',100001])assert.equal(calculer(t,'A-42.01',n,jour).etat,'quantite_invalide');
  for(const d of ['2028-01-01','2028-05-01','2028-02-31'])assert.equal(calculer(t,'A-42.01',12,d).etat,'tarif_indisponible');
});
test('refuse coûts, catalogue PDF, montant ambigu, palier non trié et doublon de référence',()=>{
  const invalide=fn=>{const d=doc();fn(d);assert.equal(verifier(d),null);};
  invalide(d=>{d.nature='prix_achat_ht';});
  invalide(d=>{d.nature='catalogue_produits';});
  invalide(d=>{d.articles[0].paliers[0].puHtCentimes='1,23';});
  invalide(d=>{d.articles[0].paliers[0].puHtCentimes=12.3;});
  invalide(d=>{d.articles[0].paliers[0].quantiteMin=12;});
  invalide(d=>{d.articles.push({...d.articles[0],reference:'a-42.01'});});
  invalide(d=>{d.source.valideAu='2028-02-31';});
  invalide(d=>{d.articles[0].paliers[0].coutAchat=100;});
});
test('source serveur datée, pas de fausse expiration ni conversion entre unités ou références',()=>{
  const d=doc();
  d.source={libelle:'Document privé synthétique',confirmeLe:'2028-02-01'};
  d.articles[0].reference='CAR 123456';
  d.articles.push({...d.articles[0],reference:'CAR123456',unite:'Carton de test',paliers:[{quantiteMin:1,puHtCentimes:2400}]});
  const t=verifier(d,true);
  assert.equal(verifier(d),null,'un tarif serveur sans fin connue ne peut pas être importé comme fichier local');
  assert.equal(calculer(t,'CAR 123456',12,'2028-01-31').etat,'tarif_indisponible');
  assert.equal(calculer(t,'CAR 123456',12,'2028-03-02').etat,'tarif_indisponible');
  assert.deepEqual(calculer(t,'CAR123456',12,'2028-02-29'),{etat:'unite_a_choisir',unites:['Boîte de test','Carton de test']});
  assert.equal(calculer(t,'CAR123456',12,'2028-02-29','Boîte de test').totalHtCentimes,1332);
  assert.equal(calculer(t,'CAR 123456',12,'2028-02-29','Carton de test').totalHtCentimes,28800);
  assert.equal(calculer(t,'CAR-123456',12,'2028-02-29','Boîte de test').etat,'reference_absente');
  assert.equal(calculer(t,'CAR123456',2,'2028-02-29','Boîte de test').etat,'palier_absent');
  d.articles[1].unite='boîte de test';
  assert.equal(verifier(d,true),null);
});
