'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../tournee-planif.js');

const H = 3600, base = { nom: 'Départ', pos: { lat: 48.7133, lng: 2.2467 } };
const mk = (id, lat, extra = {}) => ({ id, nom: 'Garage ' + id, pos: { lat, lng: 2.25 }, ...extra });
const plan = (arrets, extra = {}) => ({ depart: base, debutS: 8 * H, pause: null, arrets: arrets.map(P.arret), ...extra });
const ids = (p) => p.arrets.map((a) => a.id);

test('évaluation : horaires, km, retour estimé à Palaiseau, source étiquetée estimation', () => {
  const e = P.evaluer(plan([mk('A', 48.75), mk('B', 48.8)]));
  assert.equal(e.ok, true); assert.equal(e.totaux.visites, 2);
  assert.equal(e.etapes[0].debut, '08:' + e.etapes[0].debut.slice(3)); // part de 08:00 + trajet
  assert.ok(e.totaux.km > 0 && e.totaux.retourS > e.etapes[1].finS);
  assert.equal(e.totaux.retourNom, 'Palaiseau'); assert.match(e.source, /ESTIMATION/);
  assert.equal(e.etapes[0].trajetKm > 0, true);
});

test('optimisation : ordre défait remis dans l’ordre géographique, moins de km, aucun arrêt perdu', () => {
  const p = plan([mk('C', 48.85), mk('A', 48.75), mk('D', 48.9), mk('B', 48.8)]);
  const o = P.optimiser(p);
  const optimum = P.evaluer(plan([mk('A', 48.75), mk('B', 48.8), mk('C', 48.85), mk('D', 48.9)])).totaux.km; // aller-retour : ordre monotone (dans un sens ou l'autre)
  assert.ok(Math.abs(P.evaluer(o).totaux.km - optimum) < 0.2, ids(o).join());
  assert.ok(P.evaluer(o).totaux.km < P.evaluer(p).totaux.km);
  assert.deepEqual(ids(o).slice().sort(), ['A', 'B', 'C', 'D']);
});

test('économies : même matrice des deux côtés, positives, jamais négatives', () => {
  const p = plan([mk('C', 48.85), mk('A', 48.75), mk('D', 48.9), mk('B', 48.8)]);
  const r = P.economies(p);
  assert.equal(r.ok, true); assert.ok(r.kmEconomises > 0); assert.ok(r.minutesEconomisees > 0);
  assert.ok(r.avant.km > r.apres.km); assert.match(r.note, /pas un kilométrage mesuré/);
  const deja = P.economies(P.optimiser(p));
  assert.equal(deja.kmEconomises, 0);
});

test('ordre manuel : déplacer / ajouter / retirer sans mutation, évaluation immédiate', () => {
  const p = plan([mk('A', 48.75), mk('B', 48.8), mk('C', 48.85)]);
  const d = P.deplacer(p, 'C', 0); assert.deepEqual(ids(d), ['C', 'A', 'B']); assert.deepEqual(ids(p), ['A', 'B', 'C']);
  assert.ok(P.evaluer(d).totaux.km > P.evaluer(p).totaux.km);
  const a = P.ajouter(p, mk('Z', 48.76), 1); assert.deepEqual(ids(a), ['A', 'Z', 'B', 'C']);
  assert.throws(() => P.ajouter(p, mk('A', 48.75)), /déjà présent/);
  const r = P.retirer(a, 'Z'); assert.deepEqual(ids(r), ['A', 'B', 'C']);
  assert.throws(() => P.retirer(p, 'X'), /inconnu/); assert.throws(() => P.deplacer(p, 'X', 0), /inconnu/);
});

test('statuts : fait / absent / reporté sortent du calcul et ne sont jamais supprimés', () => {
  let p = plan([mk('A', 48.75), mk('B', 48.8), mk('C', 48.85)]);
  const tot = P.evaluer(p).totaux;
  p = P.marquer(p, 'B', 'absent'); p = P.marquer(p, 'C', 'reporte');
  assert.equal(P.evaluer(p).totaux.visites, 1); assert.ok(P.evaluer(p).totaux.km < tot.km);
  assert.equal(p.arrets.length, 3); assert.deepEqual(p.arrets.map((a) => a.statut), ['a_faire', 'absent', 'reporte']);
  assert.throws(() => P.marquer(p, 'A', 'inconnu'), /Statut/);
  assert.equal(P.prochainArret(p).id, 'A'); assert.equal(P.prochainArret(P.marquer(p, 'A', 'fait')), null);
});

test('horaires d’ouverture : attente à l’ouverture, fermeture signalée, jamais ignorée', () => {
  const ouvertTard = plan([mk('A', 48.75, { creneaux: [[10 * H, 12 * H]] })]);
  const e = P.evaluer(ouvertTard); assert.equal(e.etapes[0].debut, '10:00'); assert.ok(e.etapes[0].flags.includes('ATTENTE_OUVERTURE')); assert.ok(e.totaux.attenteMin > 60);
  const ferme = plan([mk('A', 48.75, { creneaux: [[8 * H, 8 * H + 600]] })]);
  const f = P.evaluer(ferme); assert.ok(f.etapes[0].flags.includes('FERME')); assert.equal(f.alertes[0].code, 'FERME'); assert.equal(f.violations, 1);
});

test('rendez-vous fixe : pas d’arrivée en avance, retard au-delà de la tolérance signalé', () => {
  const ok = P.evaluer(plan([mk('A', 48.75, { rdv: { debutS: 9 * H } })])); assert.equal(ok.etapes[0].debut, '09:00'); assert.equal(ok.violations, 0);
  const tard = P.evaluer(plan([mk('A', 48.75, { rdv: { debutS: 7 * H + 50 * 60 } })])); assert.ok(tard.alertes.some((a) => a.code === 'RDV_MANQUE'));
});

test('optimisation : le rendez-vous de Laurent à heure fixe est respecté même si le voisin est plus proche', () => {
  const p = plan([mk('LOIN', 48.9, { rdv: { debutS: 8 * H + 40 * 60 }, laurent: true }), mk('PROCHE', 48.72), mk('MOYEN', 48.78)]);
  const o = P.optimiser(p), e = P.evaluer(o);
  assert.equal(e.alertes.filter((a) => a.code === 'RDV_MANQUE').length, 0, JSON.stringify(e.alertes));
  assert.equal(ids(o).length, 3);
});

test('pause déjeuner : insérée une seule fois, absente si déjà faite', () => {
  const longue = plan([mk('A', 48.75, { duree: 3 * H }), mk('B', 48.76), mk('C', 48.77)], { debutS: 9 * H, pause: P.DEFAUTS.pause });
  const e = P.evaluer(longue); assert.equal(e.etapes.filter((x) => x.type === 'pause').length, 1);
  const faite = P.evaluer({ ...longue, pauseFaite: true }); assert.equal(faite.etapes.filter((x) => x.type === 'pause').length, 0);
});

test('retour tardif signalé', () => {
  const e = P.evaluer(plan([mk('A', 48.75, { duree: 9 * H })])); assert.ok(e.alertes.some((a) => a.code === 'RETOUR_TARD'));
});

test('recalcul depuis le GPS : repart de la position et de l’heure actuelles, ignore les faits', () => {
  let p = plan([mk('A', 48.75), mk('B', 48.8), mk('C', 48.85)]);
  p = P.marquer({ ...p, pause: P.DEFAUTS.pause }, 'A', 'fait');
  const gps = { lat: 48.79, lng: 2.25 };
  const r = P.recalculerDepuis(p, gps, 10 * H);
  assert.equal(r.depart.pos.lat, 48.79); assert.equal(r.debutS, 10 * H); assert.equal(r.pauseFaite, false);
  assert.equal(P.evaluer(r).etapes[0].garageId, 'B'); assert.equal(r.arrets.find((a) => a.id === 'A').statut, 'fait');
  assert.equal(P.recalculerDepuis(p, gps, 14.5 * H).pauseFaite, true);
  assert.throws(() => P.recalculerDepuis(p, { lat: 'x' }, 9 * H), /GPS/);
});

test('position inconnue : jamais de trajet inventé', () => {
  const sans = P.evaluer(plan([mk('A', 48.75), { id: 'X', nom: 'Sans adresse' }]));
  assert.ok(sans.alertes.some((a) => a.code === 'SANS_POSITION')); assert.equal(sans.totaux.visites, 1);
  assert.equal(P.evaluer({ ...plan([mk('A', 48.75)]), depart: { pos: null } }).ok, false);
});

test('routeur injecté : utilisé tel quel ; réponse invalide refusée', () => {
  const e = P.evaluer(plan([mk('A', 48.75)]), { trajet: () => ({ km: 10, s: 600 }), sourceTrajet: 'OSRM' });
  assert.equal(e.totaux.km, 20); assert.equal(e.source, 'OSRM');
  assert.throws(() => P.evaluer(plan([mk('A', 48.75)]), { trajet: () => ({ km: -1, s: 1 }) }), /invalide/);
});

test('liens de navigation : coordonnées uniquement, Waze par défaut', () => {
  const w = P.lienNavigation({ lat: 48.75, lng: 2.25 }); assert.equal(w, 'https://waze.com/ul?ll=48.750000,2.250000&navigate=yes');
  assert.match(P.lienNavigation({ lat: 48.75, lng: 2.25 }, 'google'), /google\.com\/maps\/dir/); assert.equal(P.lienNavigation(null), null);
  assert.ok(!/Garage/.test(w));
});

test('l’optimiseur de V50 reste utilisable en parallèle (aucune régression)', () => {
  const T = require('../charlie-optimiseur-v50.js');
  assert.equal(typeof T.proposerTournee, 'function'); assert.equal(typeof T.lienNavigation, 'function');
});

test('doublon de fiche prouvé : conserver la visite traitée, sans effacer des homonymes ni supposer sur centres de commune', () => {
  const a = mk('a', 48.8, { nom:'Garage Étoile', adresse:'1 rue Fictive' });
  const a2 = mk('a2', 48.8, { nom:'garage etoile', adresse:'1 rue fictive', statut:'fait' });
  const b = mk('b', 48.8, { nom:'Un autre garage', adresse:'1 rue fictive' });
  const c = mk('c', 48.8, { nom:'Garage Étoile', adresse:'14 rue Fictive' });
  const d = mk('d', 48.83, { nom:'Garage Lune', precision:'commune' });
  const e = mk('e', 48.83, { nom:'Garage Lune', precision:'commune' });
  const liste = [a,a2,b,c,d,e].map(P.arret);
  const resultat = P.dedoublonner(liste);
  assert.deepEqual(resultat.uniques.map(a=>a.id), ['a2','b','c','d','e']);
  assert.deepEqual(resultat.doublons.map(a=>a.id), ['a']);
  assert.equal(liste.length,6);
  assert.throws(()=>P.ajouter(plan([a]),a2), /déjà présent/);
});

test('pause comprise dans le retour franchissant le créneau, km et durée cohérents', () => {
  const local = plan([mk('a',48.8,{duree:1800})], { debutS:11*H, pause:P.DEFAUTS.pause });
  const opt={trajet:()=>({km:10,s:1200})};
  const e=P.evaluer(local,opt);
  assert.equal(e.totaux.retourS,13*H+5*60);
  assert.equal(e.totaux.km,20);
  assert.equal(e.totaux.pauseMin,45);
  assert.equal((e.totaux.retourS-local.debutS)/60,e.totaux.conduiteMin+e.totaux.clientMin+e.totaux.attenteMin+e.totaux.pauseMin);
  assert.equal(P.evaluer({...local,debutS:9*H},opt).totaux.pauseMin,0);
  assert.equal(P.evaluer({...local,debutS:14*H},opt).totaux.pauseImpossible,true);
});

test('arrivé et livré sont deux pointages idempotents : un seul passage et une livraison', () => {
  const a=P.enregistrerPassage({},12,'arrive','2026-12-11T08:03:00.000Z');
  assert.equal(P.enregistrerPassage(a,12,'arrive','2026-12-11T08:03:01.000Z'),a);
  const b=P.enregistrerPassage(a,12,'livre','2026-12-11T08:08:00.000Z');
  assert.equal(P.enregistrerPassage(b,12,'livre','2026-12-11T08:08:01.000Z'),b);
  assert.equal(P.bilanPassages(b,[12]).passages,1);
  assert.equal(P.bilanPassages(b,[12]).livraisons,1);
  const c=P.enregistrerPassage(b,13,'livre','2026-12-11T08:02:00.000Z');
  const d=P.enregistrerPassage(c,14,'arrive','2026-12-11T08:30:00.000Z');
  const r=P.bilanPassages(d,[12,13]);
  assert.equal(r.passages,3); assert.equal(r.livraisons,2); assert.equal(r.horsTournee,1);
  assert.equal(r.respecte,false); assert.deepEqual(r.lignes.map(x=>x.id),['13','12','14']);
  assert.throws(()=>P.enregistrerPassage(d,'__proto__','arrive','2026-12-11T08:30:00.000Z'),/invalide/);
});
