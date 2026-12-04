'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../app.js'),'utf8');
const {cibleWaze,prochainArretWaze}=vm.runInNewContext(source.slice(source.indexOf('const posClient ='),source.indexOf('// ----- tournée suivie'))+'\n({cibleWaze,prochainArretWaze})');
test('Waze émet exactement une destination GPS précise, sans nom ni autre identifiant',()=>{
  const lien=new URL(cibleWaze({nom:'Garage confidentiel',tel:'0600000000',ent:{lat:48.750291,lng:2.248319,adresse:'10 rue du Test 91120 Palaiseau'}}).url);
  assert.equal(lien.origin,'https://waze.com');assert.equal(lien.pathname,'/ul');
  assert.deepEqual([...lien.searchParams.entries()],[['ll','48.750291,2.248319'],['navigate','yes']]);
});
test('recherche Waze uniquement pour une adresse complète et issue de la fiche officielle ou vérifiée terrain',()=>{
  const adresse='42 bis avenue d’Été & Fils 91300 Massy';
  assert.equal(new URL(cibleWaze({ent:{adresse}}).url).searchParams.get('q'),adresse);
  assert.equal(new URL(cibleWaze({adresse,adresseVerifiee:true,ent:{lat:48.7,lng:2.2}}).url).searchParams.get('q'),adresse);
  assert.equal(cibleWaze({nom:'Garage',ville:'Massy',cp:'91300',adresse}),null);
  assert.equal(cibleWaze({ent:{adresse:'91300 Massy',lat:91,lng:2.2}}),null);
  assert.equal(cibleWaze({ent:{lat:0,lng:0}}),null);
  assert.equal(cibleWaze({ent:{lat:'48.7',lng:'2.2'}}),null);
});
test('la tournée conserve son ordre sans sauter le premier arrêt non géolocalisé',()=>{
  const premier={nom:'Premier'},second={nom:'Second',ent:{lat:48.7,lng:2.2}};
  const comptes=new Map([[2,second],[1,premier]]);
  assert.equal(prochainArretWaze([1,2],{},comptes).client,premier);
  assert.equal(prochainArretWaze([1,2],{},comptes).cible,null);
  assert.equal(prochainArretWaze([1,2],{1:'vu'},comptes).client,second);
  assert.equal(prochainArretWaze([1,2],{1:'absent',2:'vu'},comptes),null);
  assert.equal(prochainArretWaze([3,2],{},comptes).client,undefined);
});
