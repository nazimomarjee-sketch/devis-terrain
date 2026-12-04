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
