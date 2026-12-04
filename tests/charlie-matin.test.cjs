'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../charlie-tournee-v50.js');
const L=require('../charlie-laurent-v50.js');
const A={nom:'Garage A',adresse:'10 rue Démo',codePostal:'75001',ville:'Ville Démo',lat:48.2,lng:2,action:'Revoir le devis.'};
const B={nom:'Garage B',adresse:'20 rue Démo',codePostal:'75001',ville:'Ville Démo',lat:48.1,lng:2};
const donnees={date:'2026-01-03',zone:'Secteur démo',garages:[A.nom,B.nom],arrets:[A,B]};
const options={depart:{lat:48,lng:2},heure:'08:00',visite:25,pause:20};
function lire(extra={}){return L.normaliser(donnees.date,{...donnees,...extra});}

test('arrêts alignés seulement, jamais un rapprochement local ou un faux trajet sur coordonnées de ville',()=>{
  const b=M.calculer(lire({arrets:[B,A]}),options);
  assert.equal(b.incomplets,2);
  assert.equal(b.estime,null);
  assert.equal(M.waze(b.ordre[0]),null);
  assert.deepEqual(b.ordre.map(o=>o.nom),[A.nom,B.nom]);
});
test('atelier avec adresse vérifiée mais sans coordonnées : Waze sans ETA, action authentique uniquement',()=>{
  const b=M.calculer(lire({arrets:[{...A,lat:undefined,lng:undefined},null]}),options);
  assert.equal(b.estime,null);
  assert.equal(b.incomplets,2);
  assert.match(M.waze(b.ordre[0]),/^https:\/\/waze\.com\/ul\?navigate=yes&q=/);
  assert.equal(b.ordre[0].action,'Revoir le devis.');
  assert.equal(b.ordre[1].action,'');
});
test('pas de départ par défaut ; voies distinctes : conduite, fin dernière visite et retour choisi',()=>{
  assert.equal(M.calculer(lire(),{...options,depart:null}).estime,null);
  const a=M.calculer(lire(),options);
  assert.equal(a.optimise,true);
  assert.equal(a.ordre[0].nom,B.nom);
  assert.equal(a.ordre[0].rangLaurent,2);
  assert.ok(a.estime.conduite>0);
  assert.equal(a.estime.retour,null);
  const r=M.calculer(lire(),{...options,retour:options.depart});
  assert.ok(r.estime.retour>r.estime.fin);
});
test('les rendez-vous de Laurent conservent son ordre ; respecter et signaler leurs horaires',()=>{
  const b=M.calculer(lire({heures:{[A.nom]:'09:45',[B.nom]:'10:00'}}),options);
  assert.equal(b.optimise,false);
  assert.deepEqual(b.ordre.map(o=>o.nom),[A.nom,B.nom]);
  assert.ok(b.ordre[0].arrivee < b.ordre[0].debut);
  assert.equal(M.heure(b.ordre[0].debut),'09:45');
  assert.equal(b.ordre[1].retard,true);
  assert.equal(M.heure(1455),'00:15 le lendemain');
});
test('ancien format sans enrichissement, coordonnées non numériques et adresse seulement partielle',()=>{
  assert.equal(M.calculer(lire({arrets:null}),options).incomplets,2);
  const b=M.calculer(lire({arrets:[{...A,lat:'48.2',codePostal:'75'},null]}),options);
  assert.equal(b.estime,null);
  assert.equal(M.waze(b.ordre[0]),null);
});
