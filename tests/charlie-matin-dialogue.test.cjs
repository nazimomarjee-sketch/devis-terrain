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
