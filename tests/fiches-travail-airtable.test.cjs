'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');

const id=(p,c)=>p+c.repeat(14);
const service=id('tbl','A'),selected=id('rec','A'),foreign=id('rec','B');
const tablesLiees={contacts:id('tbl','B'),visites:id('tbl','C'),actions:id('tbl','D'),opportunites:id('tbl','E')};
const x=id('rec','C'),d=id('rec','D'),e=id('rec','E'),f=id('rec','F'),g=id('rec','G'),h=id('rec','H'),i=id('rec','I');
const row=(id,fields,compte=selected)=>({id,fields:{...fields,'Compte lié':[compte]}});
const now=Date.parse('2029-01-03T08:30:00Z');
const ancien='2028-12-27T14:00:00.000Z', recent='2029-01-02T09:30:00.000Z', futur='2029-01-05T10:00:00.000Z';
async function fixture({main={},liens={},fail,desactiver=false}={}){
  const {lireComptes}=await import('../workers/photos-airtable.mjs');
  const appels=[];
  const client={table:async(table,opts)=>{
    appels.push({table,...opts});
    if(table===fail)throw Error('erreur fournisseur');
    if(table===service)return [{id:selected,fields:{Établissement:'GARAGE SYNTHÉTIQUE',Ville:'Ville test','Statut compte':'À vérifier',
      Adresse:'1 rue Fictive 12345 Ville test',Segment:'B','Téléphone':'01 02 03 04 05',
      Décideur:'Contact test','Fonction décideur':'Gérance','Fournisseur actuel':'Fabricant fictif','Système peinture':'Système fictif',
      'Étape commerciale':'Visite','Dernière interaction':'2029-01-01','Prochaine action':'Recontacter\nle garage',
      'Date prochaine action':'2029-01-05',Contacts:[x,d],'Visites & Audits':[e,f,g],Actions:[h],Opportunités:[i],
      Notes:'NE PAS EXPOSER', 'CA 12 mois':123456, ...main}}];
    if(Object.hasOwn(liens,table))return liens[table];
    if(table===tablesLiees.contacts)return [
      row(x,{Contact:'Contact test',Fonction:'Autre rôle','Téléphone':'+33 1 11 22 33 44',Email:'private@example.invalid'}),
      row(d,{Contact:'Autre contact','Décideur':true,'Téléphone':'01 00 00 00 00'})];
    if(table===tablesLiees.visites)return [
      row(e,{'Visite / Audit':'Visite confirmée',Date:recent,'Personnes rencontrées':'MÉMO MASQUÉ',Décision:'DÉTAIL NON PROJETÉ'}),
      row(f,{'Visite / Audit':'Rendez-vous sans preuve',Date:ancien}),
      row(g,{'Visite / Audit':'Future visite',Date:futur,'Personnes rencontrées':'Ne doit pas passer'})];
    if(table===tablesLiees.actions)return [row(h,{Action:'Action enregistrée',Date:ancien,'Résultat observable':'Contenu non projeté'})];
    if(table===tablesLiees.opportunites)return [row(i,{'Opportunité':'Offre test','Étape':'Offre','Montant potentiel':901})];
    assert.fail('Table non prévue');
  },pageComptes:async(table,offset)=>{
    assert.equal(table,service);assert.equal(offset,undefined);
    appels.push({page:true});
    return {fiches:[{id:selected,fields:{Établissement:'GARAGE SYNTHÉTIQUE'}}]};
  }};
  const get=(sel={id:selected},suppl={})=>lireComptes(sel,{client,table:service,photosAutorisees:false,
    travailAutorise:!desactiver,tablesLiees,maintenant:()=>now,...suppl});
  return {get,appels};
}
test('fiche exacte : direct + liens réciproques seulement, actions et visites distinctes, aucune donnée financière ou note brute',async()=>{
  const {get,appels}=await fixture();
  const r=await get();
  assert.equal(r.statut,200);
  assert.deepEqual(r.corps.travail,{
    segment:'B',telephone:'01 02 03 04 05',contact:{nom:'Contact test',role:'Gérance',telephone:'+33 1 11 22 33 44'},
    fournisseur:'Fabricant fictif',systemePeinture:'Système fictif',etape:'Visite',
    derniereInteraction:{date:recent,libelle:'Visite confirmée'},prochaineRelance:{date:'2029-01-05',libelle:'Recontacter le garage'},
    visites:[{date:recent,libelle:'Visite confirmée'}],actions:[{date:ancien,libelle:'Action enregistrée',statut:null}],
    opportunites:[{libelle:'Offre test',etape:'Offre'}],
    lectures:{contacts:'disponible',visites:'disponible',actions:'disponible',opportunites:'disponible'},
  });
  assert.equal(appels.length,5);
  assert.equal(appels[0].formule,'RECORD_ID()="'+selected+'"');
  assert.equal(appels[0].maximum,2);
  assert.deepEqual(new Set(appels.slice(1).map(a=>a.table)),new Set(Object.values(tablesLiees)));
  assert.equal(appels.find(a=>a.table===tablesLiees.contacts).formule,'OR(RECORD_ID()="'+x+'",RECORD_ID()="'+d+'")');
  assert.equal(appels.find(a=>a.table===tablesLiees.visites).maximum,4);
  assert.ok(appels.slice(1).every(a=>a.champs.includes('Compte lié')&&!a.formule.includes(foreign)));
  assert.doesNotMatch(JSON.stringify(r),/NE PAS EXPOSER|private@example|123456|901|MÉMO|Résultat observable|Future visite|Rendez-vous sans preuve|"Compte lié"/);
});
test('fiche non enrichie hors activation et jamais d’enrichissement sur la liste',async()=>{
  const {get,appels}=await fixture({desactiver:true});
  assert.equal(Object.hasOwn((await get()).corps,'travail'),false);
  assert.deepEqual(appels[0].champs,['Établissement','Ville','Adresse','Statut compte']);
  assert.equal(Object.hasOwn((await get({},{travailAutorise:true})).corps.fiches[0],'travail'),false);
  assert.deepEqual(appels[1],{page:true});
  assert.equal((await get({id:'invalid"}'})).statut,404);
  assert.equal(appels.length,2);
});
test('échec partiel : lien étranger ou ambigu, retour incomplet, plafond strict ; direct conservé',async()=>{
  const many=Array.from({length:25},(_,j)=>'rec'+String(j).padStart(14,'0'));
  const mock=await fixture({
    main:{Contacts:[x], Actions:many,Opportunités:[i]},
    liens:{[tablesLiees.contacts]:[row(x,{Contact:'Contact test','Téléphone':'01 77 77 77 77'},foreign)],
      [tablesLiees.visites]:[row(e,{'Visite / Audit':'Fiche incomplète',Date:recent,Décision:'Test'})],
      [tablesLiees.opportunites]:[{id:i,fields:{'Opportunité':'Compte partagé','Compte lié':[selected,foreign]}}]},
  });
  const r=await mock.get();
  assert.equal(r.statut,200);assert.equal(r.corps.travail.contact.nom,'Contact test');
  assert.equal(r.corps.travail.contact.telephone,null);
  assert.deepEqual(r.corps.travail.lectures,{contacts:'indisponible',visites:'indisponible',actions:'indisponible',opportunites:'indisponible'});
  assert.equal(mock.appels.some(a=>a.table===tablesLiees.actions),false);
  assert.doesNotMatch(JSON.stringify(r),/77 77|Fiche incomplète|Compte partagé/);
});
test('blancs et cas partiels : contact non nommé et dates incohérentes ne sont pas inventés',async()=>{
  const mock=await fixture({main:{
    Décideur:'','Fonction décideur':'',Contacts:[x,d],'Dernière interaction':'2029-02-31',
    'Date prochaine action':undefined,'Prochaine action':'Prendre contact',
  },liens:{[tablesLiees.contacts]:[
    row(x,{Contact:'Contact possible','Décideur':true}),
    row(d,{Contact:'Autre décideur','Décideur':true}),
  ]},fail:tablesLiees.actions});
  const r=await mock.get();
  assert.equal(r.statut,200);
  assert.equal(r.corps.travail.contact,null);
  assert.deepEqual(r.corps.travail.derniereInteraction,{date:recent,libelle:'Visite confirmée'});
  assert.deepEqual(r.corps.travail.prochaineRelance,{date:null,libelle:'Prendre contact'});
  assert.equal(r.corps.travail.lectures.actions,'indisponible');
  assert.equal(r.corps.travail.actions.length,0);
});
