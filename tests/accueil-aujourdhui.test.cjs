'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const depuis=()=>import('../workers/accueil-aujourdhui.mjs');
const date='2026-12-04',heure=()=>Date.parse(date+'T09:00:00Z'),table='tblAAAAAAAAAAAAAA',exact='recBBBBBBBBBBBBBB';
const record=(id,personne,jour=date)=>({id,fields:{Action:'Action fictive',Établissement:id,Type:'Relance',Responsable:personne,Échéance:jour,
  'Prochaine étape':'Action à revoir',Notes:'Secret à exclure', 'Résultat observable':'Non utilisé'}});
test('projection du jour Paris, propriétaire et exception précise uniquement, aucun résultat ni statut inventé',async()=>{
  const {lireAccueilAujourdhui,dateParis}=await depuis();let query;
  assert.equal(dateParis(Date.parse('2026-12-03T23:11Z')),date);
  assert.equal(dateParis(Date.parse('2027-07-12T22:11Z')),'2027-07-13');
  const r=await lireAccueilAujourdhui({client:{table:async(t,q)=>(query={t,q},[
    record(exact,''),record('recAAAAAAAAAAAAAA','Nazim'),record('recCCCCCCCCCCCCCC','Autre Responsable'),
    record('recDDDDDDDDDDDDDD',''),record('recEEEEEEEEEEEEEE','Nazim','2026-12-05')])},
    config:JSON.stringify({table,dossiersExplicites:[exact]}),planning:async d=>({statut:200,corps:{date:d,garages:['Premier prévu','Second prévu'],zone:'95'}}),maintenant:heure});
  assert.equal(query.t,table);assert.match(query.q.formule,/2026-12-04/);
  assert.deepEqual(r.corps.actions.map(x=>x.compte),[exact,'recAAAAAAAAAAAAAA']);
  assert.deepEqual(r.corps.laurent,{etat:'prevu',garage:'Premier prévu',zone:'95',nombre:2});
  assert.doesNotMatch(JSON.stringify(r),/Secret|Résultat observable|en retard|réalisé/);
});
test('indisponibilité, aucun résultat et conflit sont distincts',async()=>{
  const {lireAccueilAujourdhui}=await depuis();
  const client={table:async()=>[]};
  const avec=JSON.stringify({table,dossiersExplicites:[]});
  const bad=await lireAccueilAujourdhui({client,config:'',planning:async()=>({statut:409}),maintenant:heure});
  assert.equal(bad.corps.actions,null);assert.equal(bad.corps.laurent.etat,'conflit');
  const ok=await lireAccueilAujourdhui({client,config:avec,planning:async()=>({statut:404}),maintenant:heure});
  assert.deepEqual(ok.corps.actions,[]);assert.equal(ok.corps.laurent.etat,'absente');
  const indispo=await lireAccueilAujourdhui({client,config:avec,planning:async()=>{throw Error('down')},maintenant:heure});
  assert.equal(indispo.corps.laurent.etat,'indisponible');
});
