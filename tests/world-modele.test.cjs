'use strict';
// ODICOLOR WORLD — modèle (couche de lecture). Données FICTIVES uniquement. Vérifie : conservation des établissements, règles de statut, provenance des indicateurs,
// réponses de CHARLIE calculées sur les données, aucune mutation des entrées, performance sur ≥ 1 000 établissements.
const test = require('node:test'), assert = require('node:assert/strict');
const CF = require('../bureau/ca-facture.js'), MC = require('../bureau/ville/modele-commune.js'), F = require('../bureau/ville/fictif-idf.js'), L0 = require('../bureau/bureau-logique.js'), W = require('../bureau/world/world-modele.js'), J = require('../bureau/world/jeu-essai.js');
const demo = () => F.avecDemoBureau(L0.garagesDemo(2026));

test('conservation : chaque établissement du modèle apparaît UNE fois dans WORLD, aucun doublon, aucun perdu', () => {
  const r = MC.construire(demo()), w = W.construire(r), uids = [...w.communes.values()].flatMap(c => c.etabs.map(e => e.uid));
  assert.equal(new Set(uids).size, uids.length, 'doublons'); assert.equal(uids.length + r.aClasser.length, r.bilan.etablissements); assert.ok(w.bilan.coherent);
  for (const c of r.communes.values()) for (const e of c.etablissements) assert.ok(w.parUid.has(e.uid), 'perdu : ' + e.uid);
});

test('aucune mutation : les données d\'entrée et le modèle de commune ne sont jamais modifiés par WORLD', () => {
  const d = demo(), avant = JSON.stringify(d), r = MC.construire(d), ra = JSON.stringify([...r.communes.values()].map(c => c.etablissements));
  const w = W.construire(r); W.commandement(w, { objectifMensuelEur: 20000 }); ['Charlie, montre-moi mes prospects prioritaires', 'clients que je risque de perdre', 'garages jamais visités', 'où développer mon chiffre d\'affaires'].forEach(t => W.repondre(w, t));
  assert.equal(JSON.stringify(d), avant); assert.equal(JSON.stringify([...r.communes.values()].map(c => c.etablissements)), ra);
});

test('statuts : un dormant reste un client, hors cible / à qualifier = non qualifié, risque et opportunité sont des pastilles qui n\'écrasent pas le statut', () => {
  const w = W.construire(MC.construire(demo())), tous = [...w.parUid.values()];
  for (const x of tous) {
    if (x.source.categorie === 'client') assert.ok(['client_actif', 'client_dormant'].includes(x.statut), x.nom);
    if (['a_qualifier', 'hors_cible'].includes(x.source.categorie)) assert.equal(x.statut, 'non_qualifie');
    if (x.risque) assert.ok(x.source.alertes.some(a => a.type === 'compte_bloque'), 'risque sans preuve EBP');
    if (x.opportunite) { assert.equal(x.statut, 'prospect'); assert.equal(x.source.activite.probable, false, 'opportunité sur activité seulement probable'); assert.ok(!x.source.etapeTerrain); }
  }
  assert.ok(tous.some(x => x.risque && x.statut.startsWith('client')), 'un compte à risque garde son statut de client');
  assert.ok(tous.filter(x => x.source.portee === 'marche' && x.statut === 'non_qualifie').length > 0, 'SIRENE seul = non qualifié, jamais carrosserie confirmée');
  assert.ok(!tous.some(x => x.portee === 'marche' && x.opportunite), 'aucune opportunité fondée sur l\'annuaire seul');
});

test('indicateurs : chaque valeur réelle a une source ; marge, encaissements, impayés, potentiel, évolution restent indisponibles sans donnée ; rien n\'est estimé en silence', () => {
  const d = demo(), m = MC.construire(d), w = W.construire(m), ca = CF.calculer({ pieces: d.piecesEbp, avoirs: d.avoirsEbp, clientsEbp: d.clientsEbp, modele: m, arrete: d.arrete, aujourdhui: d.arrete }), C = W.commandement(w, { ca, arrete: d.arrete, objectifMensuelEur: 20000 });
  for (const [k, i] of Object.entries(C)) { if (i && typeof i === 'object' && 'statut' in i) { assert.ok(['reel', 'estime', 'indisponible'].includes(i.statut), k); if (i.statut === 'reel') assert.ok(i.source, k + ' réel sans source'); if (i.statut === 'indisponible') assert.equal(i.valeur, null, k); } }
  for (const k of ['marge', 'encaissements', 'impayes', 'potentielCommercial', 'evolutionPortefeuille']) assert.equal(C[k].statut, 'indisponible', k);
  assert.equal(C.caMois.statut, 'reel'); assert.match(C.caMois.source, /export EBP du 2026-11-06.*avoirs déduits/); assert.equal(C.caMois.valeur, ca.totalCents / 100, 'même chiffre que le CA facturé du Bureau (aucune divergence)'); assert.equal(C.couverture.statut, 'estime');
  const sans = W.commandement(w, { objectifMensuelEur: null }); assert.equal(sans.caMois.statut, 'indisponible'); assert.equal(sans.objectifMensuelEur.statut, 'indisponible'); assert.equal(sans.progressionObjectifPct.statut, 'indisponible');
});

test('CHARLIE (mode manuel) : les cinq demandes sont comprises et répondues à partir des données ; une demande inconnue est dite non reconnue ; aucune activité d\'agent inventée', () => {
  const w = W.construire(MC.construire(demo()));
  const cas = [['Charlie, montre-moi mes prospects prioritaires.', 'prospects'], ['Charlie, prépare ma journée de travail.', 'journee'], ['Charlie, montre-moi les clients que je risque de perdre.', 'perdre'], ['Charlie, affiche les garages que je n\'ai jamais visités.', 'jamais_visites'], ['Charlie, où puis-je développer mon chiffre d\'affaires ?', 'developper']];
  for (const [t, i] of cas) { const r = W.repondre(w, t); assert.equal(r.intention, i, t); assert.ok(r.titre); }
  assert.equal(W.repondre(w, 'Charlie, prépare ma journée de travail.').action.type, 'ouvrir_tournee', 'la tournée vient de la feuille de Laurent, pas de WORLD');
  const p = W.repondre(w, 'prospects prioritaires'); assert.equal(p.uids.length, w.idf.opportunites); assert.match(p.note, /pas un agent IA/);
  assert.equal(W.repondre(w, 'blabla').intention, null);
  assert.ok(W.repondre(w, 'garages jamais visités').uids.every(u => w.parUid.get(u).jamaisVisite));
});

test('fiche : absent = « Non renseigné », action recommandée issue d\'une règle explicite, même uid que le modèle', () => {
  const w = W.construire(MC.construire(demo())), x = [...w.parUid.values()].find(e => e.opportunite), f = W.resumeFiche(x);
  assert.equal(f.uid, x.uid); assert.equal(f.relancePrevue, 'Non renseigné'); assert.equal(f.produitsMarques, 'Non renseigné'); assert.match(f.actionRecommandee, /première visite/);
  const bloque = [...w.parUid.values()].find(e => e.risque); assert.match(W.resumeFiche(bloque).actionRecommandee, /compte bloqué/);
});

test('charge : 1 500 établissements fictifs en moins de 1 s, conservation et statuts cohérents ; 5 000 sans dépasser 3 s', () => {
  for (const [n, max] of [[1500, 1000], [5000, 3000]]) {
    const t = Date.now(), d = J.generer(n), r = MC.construire(d), w = W.construire(r), ms = Date.now() - t;
    assert.ok(ms < max, n + ' établissements : ' + ms + ' ms'); assert.equal(w.bilan.placees + w.bilan.aClasser, n); assert.ok(w.bilan.coherent);
    assert.equal(Object.values(w.idf.parStatut).reduce((a, b) => a + b, 0), w.bilan.placees);
  }
});

test('serveur de démonstration privé : WORLD et chacune de ses dépendances sont servies derrière mot de passe, jamais sans authentification', async () => {
  const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), demo = require('../scripts/serveur-demo.cjs');
  const creer = demo.creer || demo; const srv = creer({ user: 'essai', pass: 'mot-de-passe-essai-12345' });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port, auth = 'Basic ' + Buffer.from('essai:mot-de-passe-essai-12345').toString('base64');
  const get = (u, h = {}) => new Promise((ok, ko) => http.get({ host: '127.0.0.1', port, path: u, headers: h }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); }).on('error', ko));
  try {
    const html = fs.readFileSync(path.join(__dirname, '../bureau/world/world.html'), 'utf8'), refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((r) => !/index\.html$/.test(r));
    for (const r of ['world.html', ...refs]) { const u = '/' + path.posix.normalize(path.posix.join('bureau/world', r)); assert.equal(await get(u), 401, 'sans mot de passe : ' + u); assert.equal(await get(u, { Authorization: auth }), 200, 'servi : ' + u); }
  } finally { srv.close(); }
});
