'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../tournee-routage.js'), P = require('../tournee-planif.js');
const pts = [{ lat: 48.7133, lng: 2.2467 }, { lat: 48.75, lng: 2.25 }, { lat: 48.8, lng: 2.26 }];
const rep = (corps, ok = true, status = 200) => async (url, init) => { rep.derniere = { url, init }; return { ok, status, json: async () => corps }; };

test('matrice : URL = coordonnées seules, sans cookie ni référent ; réponse validée', async () => {
  const f = rep({ code: 'Ok', durations: [[0, 300, 700], [300, 0, 450], [700, 450, 0]], distances: [[0, 4000, 9000], [4000, 0, 6000], [9000, 6000, 0]] });
  const M = await R.matrice(pts, { fetchImpl: f });
  assert.match(rep.derniere.url, /^https:\/\/router\.project-osrm\.org\/table\/v1\/driving\/2\.246700,48\.713300;2\.250000,48\.750000;2\.260000,48\.800000\?annotations=duration,distance$/);
  assert.equal(rep.derniere.init.credentials, 'omit'); assert.equal(rep.derniere.init.referrerPolicy, 'no-referrer');
  assert.match(M.source, /sans trafic temps réel/);
  const t = R.trajetDepuis(M); assert.deepEqual(t(pts[0], pts[2]), { km: 9, s: 700 }); assert.equal(t(pts[0], { lat: 1, lng: 1 }), null);
});
test('réponses invalides, HTTP en erreur, trop de points, délai : refusés (l’appelant retombe sur l’estimation)', async () => {
  await assert.rejects(R.matrice(pts, { fetchImpl: rep({ code: 'NoRoute' }) }), /invalide/);
  await assert.rejects(R.matrice(pts, { fetchImpl: rep({ code: 'Ok', durations: [[0]], distances: [[0]] }) }), /invalide/);
  await assert.rejects(R.matrice(pts, { fetchImpl: rep({ code: 'Ok', durations: [[0, -1, 1], [1, 0, 1], [1, 1, 0]], distances: [[0, 1, 1], [1, 0, 1], [1, 1, 0]] }) }), /invalide/);
  await assert.rejects(R.matrice(pts, { fetchImpl: rep({}, false, 429) }), /429/);
  await assert.rejects(R.matrice(Array.from({ length: 61 }, (_, i) => ({ lat: 48 + i / 1000, lng: 2 })), { fetchImpl: rep({}) }), /invalides/);
  await assert.rejects(R.matrice([pts[0], { lat: 'x', lng: 1 }], { fetchImpl: rep({}) }), /invalides/);
  await assert.rejects(R.matrice(pts, {}), /non configuré/);
  const lent = (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => { const e = new Error('abort'); e.name = 'AbortError'; rej(e); }));
  await assert.rejects(R.matrice(pts, { fetchImpl: lent, delaiMs: 20 }), /délai dépassé/);
});
test('itinéraire : tracé réel [lat,lng], km et minutes validés', async () => {
  const f = rep({ code: 'Ok', routes: [{ distance: 12345, duration: 1500, geometry: { type: 'LineString', coordinates: [[2.2467, 48.7133], [2.25, 48.75], [2.26, 48.8]] } }] });
  const r = await R.itineraire(pts, { fetchImpl: f });
  assert.deepEqual(r.geometrie[1], [48.75, 2.25]); assert.equal(r.km, 12.3); assert.equal(r.min, 25); assert.match(rep.derniere.url, /\/route\/v1\/driving\/.*overview=full&geometries=geojson/);
  await assert.rejects(R.itineraire(pts, { fetchImpl: rep({ code: 'Ok', routes: [{ distance: 1, duration: 1, geometry: { type: 'LineString', coordinates: [[999, 1], [1, 1]] } }] }) }), /invalide/);
  await assert.rejects(R.itineraire(pts, { fetchImpl: rep({ code: 'Ok', routes: [] }) }), /invalide/);
});
test('planificateur + routage : les temps routiers remplacent l’estimation ; point hors matrice = estimation signalée', async () => {
  const M = await R.matrice(pts, { fetchImpl: rep({ code: 'Ok', durations: [[0, 300, 700], [300, 0, 450], [700, 450, 0]], distances: [[0, 4000, 9000], [4000, 0, 6000], [9000, 6000, 0]] }) });
  const plan = { depart: { pos: pts[0] }, debutS: 8 * 3600, pause: null, arrets: [P.arret({ id: 1, nom: 'A', pos: pts[1] }), P.arret({ id: 2, nom: 'B', pos: pts[2] })] };
  const e = P.evaluer(plan, { trajet: R.trajetDepuis(M), sourceTrajet: M.source });
  assert.equal(e.etapes[0].trajetMin, 5); assert.equal(e.etapes[0].trajetKm, 4); assert.match(e.source, /OSRM/);
  const hors = P.evaluer({ ...plan, arrets: plan.arrets.concat(P.arret({ id: 3, nom: 'C', pos: { lat: 48.9, lng: 2.3 } })) }, { trajet: R.trajetDepuis(M) });
  assert.ok(hors.alertes.some((a) => a.code === 'ROUTAGE_PARTIEL'));
});
