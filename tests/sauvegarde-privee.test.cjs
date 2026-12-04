'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const B=require('../sauvegarde-locale.js');
test('export courant et archive excluent cache, rapprochements et proposition fournisseur non validée ; originaux et plan validé intacts',async()=>{
  const plan={valideLe:'2026-12-10',ordre:[{garageId:'1',nom:'garage local'}]};
  const stores={clients:[],devis:[],articles:[],meta:[
    ['charlieLaurentPrivee',{garages:['CACHE_PRIVE']}],['charlieLaurent',{garages:['ANCIEN_CACHE_PRIVE']}],['charlieAlias',{ALIAS_PRIVE:1}],
    ['charlieTournee',{jour:'2026-12-10',plan,faits:['1'],reel:[],proposition:{laurentInfo:{source:'Feuille de Laurent (serveur)',inconnus:[{nom:'PROPOSITION_PRIVEE'}]}}}],
    ['charlieJournal',{v:1,evenements:[{type:'note',note:'Rapprochement confirmé : GARAGE_PRIVE → #1'},{type:'note',note:'Observation locale'}]}]
  ]};
  const entree={...stores,recuperations:[{id:'exemple',date:'2026-12-10',stores}]};
  const sauvegarde=await B.encode(entree), relue=await B.decode(sauvegarde.file);
  const nettoye=JSON.stringify(relue);
  assert.doesNotMatch(nettoye,/CACHE_PRIVE|PROPOSITION_PRIVEE|GARAGE_PRIVE|ALIAS_PRIVE|charlieLaurent/);
  for (const extrait of [relue.stores,relue.stores.recuperations[0].stores]) {
    const m=new Map(extrait.meta);
    assert.deepEqual(m.get('charlieTournee'),{jour:'2026-12-10',plan,faits:['1'],reel:[]});
    assert.deepEqual(m.get('charlieJournal').evenements,[{type:'note',note:'Observation locale'}]);
  }
  assert.match(JSON.stringify(entree),/PROPOSITION_PRIVEE/);
  assert.doesNotMatch(JSON.stringify(B.pcExchange(stores)),/PRIVE/);
  const locale={proposition:{laurentInfo:{source:'planning du téléphone (sans données Airtable)'},plan}};
  assert.strictEqual(B.tourneeSansPrive(locale),locale);
});
