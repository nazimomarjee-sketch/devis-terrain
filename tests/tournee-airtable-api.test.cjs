'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { creer } = require('../scripts/serveur-demo.cjs');
const { creerPlanning, creerBriefing, dateValide } = require('../scripts/tournee-airtable.cjs');
const date = '2026-12-07';
const jeton = 'pat.fictif.lecture.abcdefghijklmnop';
const config = { base: 'app12345678901234', table: 'tbl12345678901234', jeton };
const jour = { fields: { 'Tournée': 'Laurent | 2026-12-07', Date: date, Zone: '95', 'Comptes prévus': '1. Atelier Exemple\n2. Garage Témoin', 'Notes': 'NON AUTORISÉ PAR CE CONTRAT' } };
const entree = '/api/tournee/laurent/' + date;
const auth = 'Basic ' + Buffer.from('local:Mot-de-passe-test').toString('base64');

test('planning Laurent : date calendaire, pagination inutile, lecture bornée et projection minimale', async () => {
  const calls = [];
  let maintenant = Date.parse(date);
  const lecture = creerPlanning({ ...config, maintenant: () => maintenant, transport: async (url, opts) => {
    const u = new URL(url); calls.push([u, opts]);
    if (u.pathname.endsWith('/whoami')) return Response.json({ id: 'usr12345678901234', scopes: ['data.records:read'] });
    return Response.json({ records: [jour] });
  } });
  assert.equal(dateValide('2026-02-29'), false);
  assert.equal(dateValide('2028-02-29'), true);
  assert.equal((await lecture('2026-13-01')).statut, 400);
  const premier = await lecture(date);
  assert.equal(premier.statut, 200);
  assert.deepEqual(premier.corps.garages, ['Atelier Exemple', 'Garage Témoin']);
  assert.ok(!JSON.stringify(premier).includes('NON AUTORISÉ'));
  assert.ok(!JSON.stringify(premier).includes(jeton));
  assert.equal((await lecture(date)).corps.luA, premier.corps.luA);
  assert.equal(calls.length, 2);
  assert.equal(calls[1][0].hostname, 'api.airtable.com');
  assert.match(calls[1][0].searchParams.get('filterByFormula'), /2026-12-07/);
  assert.deepEqual(calls[1][0].searchParams.getAll('fields[]'), ['Tournée', 'Date', 'Zone', 'Comptes prévus']);
  assert.equal(calls[1][1].method, 'GET');
  assert.equal(calls[1][1].redirect, 'error');
  maintenant += 121000;
  assert.notEqual((await lecture(date)).corps.luA, premier.corps.luA);
  assert.equal(calls.length, 3);
});

test('jeton absent ou trop large : pas de récupération ; planning ambigu ou altéré : pas de résultat', async () => {
  assert.equal((await creerPlanning()(date)).statut, 503);
  let requetes = 0;
  const tropLarge = creerPlanning({ ...config, transport: async () => {
    requetes++;
    return Response.json({ id: 'usr12345678901234', scopes: ['data.records:read', 'data.records:write'] });
  } });
  assert.equal((await tropLarge(date)).statut, 503);
  assert.equal(requetes, 1);
  for (const [resultat, code] of [[[], 404], [[jour, jour], 409], [[{ fields: { ...jour.fields, Date: '2026-12-08' } }], 503]]) {
    const lecture = creerPlanning({ ...config, transport: async url => new URL(url).pathname.endsWith('/whoami')
      ? Response.json({ id: 'usr12345678901234', scopes: ['data.records:read'] }) : Response.json({ records: resultat }) });
    assert.equal((await lecture(date)).statut, code);
  }
});

test('Airtable masque les portées d’un PAT : attestation de provisionnement obligatoire', async () => {
  const pat = { ...config, jeton: 'patExample123.' + 'a'.repeat(64), transport: async url =>
      new URL(url).pathname.endsWith('/whoami')
        ? Response.json({ id: 'usr12345678901234' }) : Response.json({ records: [jour] }) };
  assert.equal((await creerPlanning(pat)(date)).statut, 503);
  assert.equal((await creerPlanning({ ...pat, patVerifie: true })(date)).statut, 200);
});

test('frontière HTTP : authentification terrain, lecture seule, sans cache ni API côté démo', async t => {
  for (const mode of ['terrain-prive', 'demo-prive']) {
    let lectures = 0;
    const s = creer({ user: 'local', pass: 'Mot-de-passe-test', mode, proprietaireUnique: true, planning: async d => {
      lectures++;
      return { statut: 200, corps: { date: d, garages: ['Exemple'] } };
    } });
    t.after(() => s.close());
    s.listen(0, '127.0.0.1');
    await once(s, 'listening');
    const url = 'http://127.0.0.1:' + s.address().port + entree;
    assert.equal((await fetch(url)).status, 401);
    assert.equal(lectures, 0);
    const headers = { Authorization: auth };
    assert.equal((await fetch(url, { method: 'PUT', headers })).status, 405);
    assert.equal((await fetch(url, { method: 'HEAD', headers })).status, mode === 'terrain-prive' ? 405 : 404);
    assert.equal(lectures, 0);
    const rep = await fetch(url, { headers });
    assert.equal(rep.status, mode === 'terrain-prive' ? 200 : 404);
    if (mode === 'terrain-prive') {
      assert.equal(rep.headers.get('cache-control'), 'private, no-store');
      assert.equal(rep.headers.get('access-control-allow-origin'), null);
      assert.equal((await rep.json()).date, date);
    }
    assert.equal(lectures, mode === 'terrain-prive' ? 1 : 0);
  }
});

test('briefing : pipeline réel, aucune donnée financière inventée, cache et portées minimales', async () => {
  const appels = [];
  const briefing = creerBriefing({ opportunitesId: 'opp', importsId: 'ebp', maintenant: () => Date.parse('2026-12-04T00:00:00Z'), client: {
    async table(id, options) {
      appels.push([id,options]);
      if (id === 'ebp') return [];
      return [{fields:{'Opportunité':'Consommables témoin','Établissement':'Atelier Témoin','Étape':'Qualification','Contact privé':'ne pas renvoyer','Montant potentiel':200}}];
    }
  } });
  const res = await briefing();
  assert.equal(res.statut,200);
  assert.deepEqual(res.corps.opportunites,[{nom:'Consommables témoin',compte:'Atelier Témoin',etape:'Qualification',prochaineAction:null}]);
  assert.deepEqual(res.corps.finances,{importe:false});
  assert.equal(res.corps.objectifCents,2000000);
  assert.equal((await briefing()).statut,200);
  assert.equal(appels.length,2);
  assert.deepEqual(appels[0][1].champs,['Opportunité','Établissement','Étape','Prochaine action']);
  assert.match(appels[1][1].formule,/Factures \/ avoirs/);
  assert.ok(!JSON.stringify(res).includes('ne pas renvoyer'));
});
test('un login Terrain non attesté propriétaire ne peut pas ouvrir l’API métier',async t=>{
  let appels=0;
  const s=creer({user:'local',pass:'Mot-de-passe-test',mode:'terrain-prive',briefing:async()=>{appels++;return {statut:200,corps:{}};}});
  t.after(()=>s.close());s.listen(0,'127.0.0.1');await once(s,'listening');
  const rep=await fetch('http://127.0.0.1:'+s.address().port+'/api/charlie/briefing',{headers:{Authorization:auth}});
  assert.equal(rep.status,503);assert.equal(appels,0);
});
