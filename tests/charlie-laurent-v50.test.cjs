'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const L = require('../charlie-laurent-v50.js');
const d = '2026-12-04';
const exemple = {date:d, garages:['Garage test'], heures:{'Garage test':'10:00','Site sans RDV':'14:00'}, zone:'93', autres:{non:'inclus'}};
test('feuille : date stricte, seuls champs utiles, heures validées', () => {
  const x = L.normaliser(d, exemple);
  assert.deepEqual(x, {date:d, garages:['Garage test'], heures:{'Garage test':'10:00'}, zone:'93', statut:'', alertes:[]});
  assert.equal(L.normaliser('2026-12-07', exemple), null);
  assert.equal(L.normaliser(d, {...exemple, garages:[{nom:'Garage'}]}), null);
  assert.equal(L.normaliser(d, {...exemple, garages:Array(101).fill('garage test')}), null);
  assert.deepEqual(L.normaliser(d, {...exemple, heures:{'Garage test':'25:00'}}).heures, {});
});
test('lecture : requête bornée sur la même origine, sans jeton ni redirection', async () => {
  const r = await L.lire(d, async (url, opts) => {
    assert.equal(url, '/api/tournee/laurent/'+d);
    assert.deepEqual(opts.headers, {Accept:'application/json'});
    assert.equal(opts.redirect,'manual');
    assert.equal(opts.mode,'same-origin');
    assert.equal(opts.credentials,'same-origin');
    assert.equal(opts.cache,'no-store');
    return Response.json(exemple);
  });
  assert.equal(r.etat, 'ok');
  assert.equal(r.feuille.zone, '93');
  assert.deepEqual(await L.lire(d, async () => Response.json({garages:['x'.repeat(32000)]})), {etat:'invalide'});
  assert.deepEqual(await L.lire(d, async () => new Response('<html>')), {etat:'invalide'});
  for (const [status, etat] of [[302,'invalide'],[401,'acces_refuse'],[403,'acces_refuse'],[404,'absente'],[409,'conflit'],[500,'indisponible'],[504,'indisponible']])
    assert.deepEqual(await L.lire(d, async () => new Response('{}',{status})), {etat});
  assert.deepEqual(await L.lire(d, async () => { throw new Error('network'); }), {etat:'indisponible'});
});
