'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {creerPortefeuille,CHEMIN}=require('../scripts/portefeuille-airtable.cjs');
const P=require('../charlie-portefeuille-v51.js'), D=require('../charlie-dialogue-v51.js');
const lot='rec12345678901234', table='tbl12345678901234', depuis='2024', anneeFichier='2027';
const fictif=()=>({id:lot,fields:{'Total HT EBP':12345.67,'Statut contrôle':'À contrôler','Décembre HT':987.65, Notes:'SECRET_FICTIF', Période:'PÉRIODE_NON_TRUSTÉE'}});
test('un seul lot exact et une projection fixe ; décembre optional, aucun nom, note ou date brute',async()=>{
  let trace=[];
  const cfg={table,lot,depuis,anneeFichier,client:{async table(...args){trace.push(args);return [fictif()];}}};
  const r=await creerPortefeuille(cfg)();
  assert.equal(r.statut,200);
  assert.deepEqual(r.corps,{source:'airtable_import_ebp',nature:'portefeuille_non_factures',controle:'a_controler',
    depuis:2024,anneeFichier:2027,arreteConnu:false,totalCentimes:1234567,decembreCentimes:null,decembreProvisoire:true});
  assert.deepEqual(trace,[[table,{champs:['Total HT EBP','Statut contrôle'],maximum:2,formule:'RECORD_ID()="'+lot+'"'}]]);
  trace=[];
  const decembre=await creerPortefeuille({...cfg,decembre:true})();
  assert.equal(decembre.corps.decembreCentimes,98765);
  assert.deepEqual(trace[0][1].champs,['Total HT EBP','Statut contrôle','Décembre HT']);
  assert.doesNotMatch(JSON.stringify(decembre),/SECRET_FICTIF|NON_TRUST|rec123/);
});
test('un lot incorrect, ambigu, validé différemment ou avec un montant mal typé est fermé',async()=>{
  const cfg={table,lot,depuis,anneeFichier};
  assert.equal(creerPortefeuille({...cfg,lot:'not-an-id',client:{table(){throw Error();}}}),null);
  assert.equal(creerPortefeuille({...cfg,depuis:'2030',client:{table(){throw Error();}}}),null);
  for(const records of [
    [],[fictif(),fictif()],[{...fictif(),id:'rec22222222222222'}],
    [{...fictif(),fields:{...fictif().fields,'Statut contrôle':'Validé'}}],
    [{...fictif(),fields:{...fictif().fields,'Total HT EBP':'12345,67'}}],
    [{...fictif(),fields:{...fictif().fields,'Total HT EBP':1234.567}}],
    [{...fictif(),fields:{...fictif().fields,'Décembre HT':false}}]
  ]){
    const r=await creerPortefeuille({...cfg,decembre:true,client:{async table(){return records;}}})();
    assert.equal(r.statut,503);assert.deepEqual(r.corps,{erreur:'Portefeuille non disponible.'});
  }
  const p=await creerPortefeuille({...cfg,decembre:true,client:{async table(){
    const x=fictif();delete x.fields['Décembre HT'];return [x];
  }}})();
  assert.equal(p.corps.decembreCentimes,null);
});
test('lecture bornée sans query ni jeton ; réponse française distincte du CA facturé, sans estimation ni année inventée',async()=>{
  const p={source:'airtable_import_ebp',nature:'portefeuille_non_factures',controle:'a_controler',
    depuis:2024,anneeFichier:2027,arreteConnu:false,totalCentimes:1234567,decembreCentimes:null,decembreProvisoire:true};
  let portefeuille=0,local=0;
  const dialogue=D.creer({lireLocal:async()=>{local++;return {auj:'2027-12-04'};},portefeuille:signal=>P.lire(async(url,opts)=>{
    portefeuille++;assert.equal(url,CHEMIN);assert.equal(opts.method,'GET');assert.equal(opts.mode,'same-origin');
    assert.equal(opts.credentials,'same-origin');assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');
    assert.equal(opts.body,undefined);assert.deepEqual(opts.headers,{Accept:'application/json'});
    return Response.json({...p,notes:'TEXTE_FICTIF'});
  },signal)});
  const bilan=await dialogue.demander('Charlie, quel est le chiffre du portefeuille ?');
  assert.match(bilan.texte,/Total HT du fichier 2027 : 12[\u202f\u00a0 ]345,67/);
  assert.match(bilan.texte,/depuis 2024.*ne montre que 2027.*arrêté inconnue/);
  assert.match(bilan.texte,/Décembre 2027 \(provisoire\) : Aucun montant/);
  assert.match(bilan.texte,/pas du chiffre d’affaires facturé vérifié/);
  assert.doesNotMatch(bilan.texte,/TEXTE_FICTIF/);
  assert.doesNotMatch((await dialogue.demander('Et pour le mois de décembre ?')).texte,/Total HT du fichier/);
  const an=await dialogue.demander('Et pour 2024 ?');
  assert.match(an.texte,/pas donner de montant pour 2024/);assert.doesNotMatch(an.texte,/12[\u202f\u00a0 ]345,67/);
  const autre=await dialogue.demander('Quel est mon CA facturé ?');
  assert.match(autre.texte,/Aucune facture/);assert.equal(portefeuille,3);assert.equal(local,1);
  assert.equal(await P.lire(async()=>Response.json({...p,decembreProvisoire:false})),null);
  assert.equal(await P.lire(async()=>Response.json({...p,notes:'X'.repeat(2500)})),null);
});
