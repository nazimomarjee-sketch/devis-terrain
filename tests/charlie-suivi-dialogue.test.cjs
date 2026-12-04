'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('../charlie-dialogue-v51.js');
const date='2026-12-10',q='Tournée de Laurent le 10/12/2026';
const base={zone:'Secteur démo',garages:['Garage Alpha','Garage Bravo','Garage Charlie']};
const resultat=(d,f=base)=>({etat:'ok',feuille:{date:d,...f}});
const local=async()=>({auj:'2027-01-03',clients:[]});
test('les suites de Laurent suivent uniquement l’ordre planifié et revérifient la date originale',async()=>{
  const lus=[];
  const dialog=D.creer({lireLocal:async()=>assert.fail('Pas de lecture locale'),matin:async()=>assert.fail('Pas de briefing courant'),
    laurent:async d=>{lus.push(d);return resultat(d);}});
  const r=await dialog.demander(q);
  assert.match(r.texte,/Garage Alpha/);assert.doesNotMatch(r.texte,/Garage Bravo/);
  const a=await dialog.demander('CHARLIE, et après ?');
  assert.match(a.texte,/n° 2 prévu le 10\/12\/2026 : Garage Bravo.*pas un suivi des visites/);
  assert.equal(a.dateLaurent,date);assert.equal(a.garage,null);assert.match(a.source,/Airtable/);
  assert.match((await dialog.demander('Dans quel secteur ?')).texte,/10\/12\/2026.*Secteur démo/);
  assert.match((await dialog.demander('Combien de passages ?')).texte,/3 passages prévus.*pas des visites confirmées/);
  assert.match((await dialog.demander('Et après ?')).texte,/n° 3 prévu.*Garage Charlie/);
  for(let n=0;n<2;n++)assert.match((await dialog.demander('Et après ?')).texte,/Pas d’autre passage prévu/);
  assert.deepEqual(lus,Array(7).fill(date));
});
test('pas de fuite d’une ancienne feuille en cas d’expiration, de changement, ou après ouverture d’une nouvelle conversation',async()=>{
  for(const erreur of [null,{etat:'acces_refuse'},resultat(date,{...base,garages:[...base.garages].reverse()}),resultat('2026-12-11')]){
    let r=resultat(date),lus=0;
    const creer=()=>D.creer({lireLocal:local,laurent:async()=>{lus++;return r;}});
    const dialog=creer();await dialog.demander(q);r=erreur;
    const suite=await dialog.demander('Et après ?');
    assert.match(suite.texte,/ne peux plus vérifier|a changé/);assert.doesNotMatch(suite.texte,/Garage |Secteur démo/);
    assert.match((await dialog.demander('Dans quel secteur ?')).texte,/Précise la tournée et sa date/);
    assert.match((await creer().demander('Combien de passages ?')).texte,/Précise la tournée et sa date/);
    assert.equal(lus,2);
  }
});
test('le jour de semaine seul est borné à la semaine de la dernière tournée exacte ; rien si ambigu',async()=>{
  const lus=[];
  const dialog=D.creer({lireLocal:local,laurent:async d=>{lus.push(d);return resultat(d);}});
  await dialog.demander('Et jeudi ?');assert.deepEqual(lus,[]);
  await dialog.demander('Tournée de Laurent le 04/01/2027');
  assert.match((await dialog.demander('Et jeudi ?')).texte,/07\/01\/2027/);
  assert.match((await dialog.demander('Et jeudi ?')).texte,/Indique la date/);
  assert.deepEqual(lus,['2027-01-04','2027-01-07']);
  await dialog.demander('Tournée de Laurent le 31/12/2026');
  assert.match((await dialog.demander('Et dimanche ?')).texte,/03\/01\/2027/);
  assert.match((await dialog.demander('Et après-demain ?')).texte,/Indique la date/);
  assert.deepEqual(lus,['2027-01-04','2027-01-07','2026-12-31','2027-01-03']);
});
test('une autre question ou l’abandon d’une lecture effacent le contexte ; aucun résultat tardif',async()=>{
  const controle=new AbortController();let suite;
  const dialog=D.creer({lireLocal:local,laurent:async d=>suite?suite:resultat(d),briefing:async()=>null});
  await dialog.demander(q);
  await dialog.demander('Quelles opportunités Airtable ?');
  assert.match((await dialog.demander('Et après ?')).texte,/Précise la tournée/);
  await dialog.demander(q);
  let liberer;suite=new Promise(r=>{liberer=r});
  const travail=dialog.demander('Et après ?',controle.signal);
  controle.abort();liberer(resultat(date));assert.equal(await travail,null);
  assert.match((await dialog.demander('Et après ?')).texte,/Précise la tournée/);
});
test('une feuille vide et un secteur non renseigné ne sont pas inventés',async()=>{
  const dialog=D.creer({lireLocal:local,laurent:async d=>resultat(d,{zone:'',garages:[]})});
  await dialog.demander(q);
  assert.match((await dialog.demander('Combien de passages ?')).texte,/Aucun passage prévu/);
  assert.match((await dialog.demander('Dans quel secteur ?')).texte,/secteur n’est pas renseigné/);
  assert.match((await dialog.demander('Et après ?')).texte,/Pas d’autre passage prévu/);
});
test('une demande explicite de la tournée de Laurent sans date demande la date avant toute lecture',async()=>{
  const lus=[];
  const dialog=D.creer({lireLocal:async()=>assert.fail('Pas de repli local'),laurent:async d=>{lus.push(d);return resultat(d);}});
  assert.match((await dialog.demander('Donne-moi la tournée de Laurent')).texte,/Indique la date de la tournée de Laurent/);
  assert.deepEqual(lus,[]);
  assert.match((await dialog.demander('10/12/2026')).texte,/10\/12\/2026.*Garage Alpha/);
  assert.deepEqual(lus,[date]);
});
