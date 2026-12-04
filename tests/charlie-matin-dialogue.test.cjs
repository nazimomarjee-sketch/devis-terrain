'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('../charlie-dialogue-v51.js');
const local=async()=>({auj:'2026-01-03',clients:[]});
test('les trois formulations du terrain ouvrent la tournée sans inventer ni géolocaliser',async()=>{
  const d=D.creer({lireLocal:local});
  for (const q of ['Mon briefing de ce matin','Par qui je commence ?','À quelle heure je termine ?']) {
    const r=await d.demander(q);
    assert.equal(r.matin,true); assert.match(r.texte,/choisis ton départ/); assert.doesNotMatch(r.texte,/\d{2}:\d{2}/);
  }
});
test('seul le résultat authentifié déjà affiché aujourd’hui sert au résumé',async()=>{
  const s={date:'2026-01-03',zone:'Secteur démo',total:3,nom:'Garage A Test',action:'Revoir le devis.',optimise:false};
  const d=D.creer({lireLocal:local,matin:async()=>s});
  assert.match((await d.demander('Par qui je commence ?')).texte,/pas un ordre optimisé.*Garage A Test.*Revoir le devis/);
  assert.match((await d.demander('À quelle heure je termine ?')).texte,/Pas d’heure de fin estimée/);
  s.fin='13:50';s.optimise=true;
  const r=await d.demander('Mon briefing de ce matin');
  assert.match(r.texte,/secteur Secteur démo.*3 arrêt.*recommandé.*13:50, sans trafic Waze/);
});

test('prochain garage sans date : briefing privé ou bouton Tournée, jamais une date demandée',async()=>{
  for (const q of ['Quel est mon prochain garage ?', 'CHARLIE, c’est quoi mon prochain client ?',
    'Mon prochain arrêt aujourd’hui ?', 'Quel est mon prochain garage ce matin ?', 'Je vais chez qui ensuite ?']) {
    const d=D.creer({lireLocal:async()=>{throw new Error('Pas de repli sur le planning du téléphone.');}});
    const r=await d.demander(q);
    assert.equal(r.matin,true); assert.match(r.texte,/Ma tournée avec Laurent/);
    assert.doesNotMatch(r.texte,/Indique la date|Garage [AB] Test|\d{2}:\d{2}/);
  }
  const d=D.creer({lireLocal:local,matin:async()=>({date:'2026-01-03',nom:'Garage A Test',optimise:true})});
  const r=await d.demander('Quel est mon prochain garage ?');
  assert.match(r.texte,/pas le suivi des passages.*Premier garage recommandé.*Garage A Test/);
  assert.match(r.source,/03\/01\/2026/);
});
test('date explicite, jour relatif et jour imprécis ne demandent jamais le briefing de ce matin',async()=>{
  const d=D.creer({
    lireLocal:async()=>({auj:'2026-01-03',clients:[{id:2,nom:'Garage B Test'}],tournees:{'2026-01-04':{ids:[2],res:{}}}}),
    matin:async()=>{throw new Error('Mauvais jour');}
  });
  assert.match((await d.demander('Quel est mon prochain garage demain ?')).texte,/Garage B Test.*04\/01\/2026/);
  assert.match((await d.demander('Quel est mon prochain garage le 04/01/2026 ?')).texte,/Garage B Test.*04\/01\/2026/);
  assert.match((await d.demander('Quel est mon prochain garage le 31/02/2026 ?')).texte,/date est invalide/);
  assert.match((await d.demander('Quel est mon prochain garage mercredi prochain ?')).texte,/Indique la date/);
});


test('date seule après clarification de la tournée Laurent, avec validation et reprise',async()=>{
  const lus=[];
  const d=D.creer({lireLocal:local,laurent:async date=>{
    lus.push(date);return {etat:'ok',feuille:{date,zone:'Démo',garages:['Garage Test A','Garage Test B']}};
  }});
  assert.match((await d.demander('Ma tournée de Laurent jeudi prochain ?')).texte,/Indique la date de la tournée de Laurent/);
  assert.match((await d.demander('31/02/2026')).texte,/Indique la date/);
  assert.deepEqual(lus,[]);
  const r=await d.demander('10/12/2026');
  assert.match(r.texte,/secteur Démo.*2 passages prévus.*Garage Test A/);
  assert.equal(r.dateLaurent,'2026-12-10'); assert.match(r.source,/Airtable/);
  await d.demander('11/12/2026'); assert.deepEqual(lus,['2026-12-10']);
});
test('date donnée pour un autre sujet ne détourne jamais la conversation vers Laurent',async()=>{
  const d=D.creer({lireLocal:local,laurent:async()=>{throw new Error('Détournement daté !');}});
  assert.doesNotMatch((await d.demander('10/12/2026')).texte,/Tournée de Laurent du/);
  await d.demander('Quel est mon prochain garage mercredi prochain ?');
  await d.demander('Mes factures du 10/12/2026 ?');
  await d.demander('10/12/2026');
  await d.demander('Dernière visite jeudi prochain ?');
  assert.doesNotMatch((await d.demander('10/12/2026')).texte,/Tournée de Laurent du/);
});
test('aucune tournée et connexion absente ne sont pas confondues',async()=>{
  const d=D.creer({lireLocal:local,laurent:async date=>date.endsWith('-10')?{etat:'absente'}:null});
  assert.match((await d.demander('Tournée de Laurent le 10/12/2026')).texte,/Aucune tournée/);
  assert.match((await d.demander('Tournée de Laurent le 11/12/2026')).texte,/pas pu vérifier/);
});
