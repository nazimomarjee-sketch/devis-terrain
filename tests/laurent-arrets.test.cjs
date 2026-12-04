const test = require('node:test');
const assert = require('node:assert/strict');
const charger = import('../workers/laurent-arrets.mjs');
const date = '2026-12-07';
const garages = ['Garage exemple A', 'Garage exemple B'];
const plan = {statut:200,corps:{date,garages,zone:'95'}};
const ancre = {nom:garages[0],adresse:'1 rue Exemple',ville:'Commune exemple',codePostal:'95000'};
const lier = (liste,jour=date) => JSON.stringify({[jour]:liste});
test('les adresses confirmées sortent dans l’ordre exact; jamais de données de paiement, HTML ou faux GPS', async () => {
  const {ajouterArretsVerifies:f} = await charger;
  const lu=f(plan,lier([{...ancre,modeReglement:'inconnu',lat:49,lng:999},{nom:garages[1],adresse:'<a>',ville:'Commune',codePostal:'95000'}]));
  assert.deepEqual(lu.corps.arrets,[ancre,null]);
  assert.equal(plan.corps.arrets,undefined);
});
test('un arrêt déplacé, ajouté, mal formé ou daté autrement ne peut détourner Waze', async () => {
  const {ajouterArretsVerifies:f} = await charger;
  for(const config of [lier([ancre]),lier([{nom:garages[1]},ancre]),lier([ancre,null]),lier([ancre,{nom:garages[1]}],'2026-12-17'),'bad',undefined])
    assert.equal(f(plan,config),plan);
});
test('aucune information ajoutée aux erreurs du planning', async () => {
  const {ajouterArretsVerifies:f} = await charger;
  const err={statut:404,corps:{erreur:'Aucune tournée'}};
  assert.equal(f(err,lier([ancre,{nom:garages[1]}])),err);
});
