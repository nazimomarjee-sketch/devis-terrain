'use strict';
/* ODICOLOR — planificateur de tournée (module PUR : aucun réseau, stockage ni DOM).
 * Complète charlie-optimiseur-v50.js sans le remplacer : il ajoute ce que le moteur ne faisait pas
 *   - ordre MANUEL (déplacer / ajouter / retirer un arrêt), réévaluation immédiate de la journée ;
 *   - statuts d'arrêt : a_faire / fait / absent / reporte ;
 *   - horaires d'ouverture, rendez-vous fixes, priorités, pause déjeuner, retour estimé à Palaiseau ;
 *   - recalcul depuis la position GPS ; kilomètres et minutes ÉCONOMISÉS (même matrice des deux côtés) ;
 *   - liens de navigation (Waze en un clic) : coordonnées seulement, jamais de nom ni de note.
 * Trajets : estimation par défaut (vol d'oiseau × facteur route ÷ vitesse) — étiquetée « estimation ».
 * Un routeur réel se branche en passant opt.trajet(a, b) -> { km, s } (aucun service appelé d'office).
 * Aucune valeur inventée : durée de visite 30 min = HYPOTHÈSE nommée ; Palaiseau = centre de commune (non une adresse).
 */
(function (racine) {
  const H = 3600;
  const DEFAUTS = Object.freeze({
    debutS: 8 * H, finJourneeS: 17 * H,
    pause: { creneau: [12 * H, 14 * H], duree: 45 * 60 },     // HYPOTHÈSE : déjeuner 45 min entre 12h et 14h
    dureeVisite: 30 * 60,                                     // HYPOTHÈSE tant qu'aucune visite n'est mesurée
    toleranceRdv: 10 * 60,
    vitesseKmh: 40, facteurRoute: 1.35,                       // HYPOTHÈSES de l'estimation (pas de routage réel)
    retour: { nom: 'Palaiseau', pos: { lat: 48.7133, lng: 2.2467 }, qualite: 'centre de commune' }
  });
  const STATUTS = ['a_faire', 'fait', 'absent', 'reporte'];
  const posOk = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
  const fmt = (s) => { if (!Number.isFinite(s)) return null; const m = Math.round(s / 60); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

  function distanceKm(a, b) {
    const r = (d) => d * Math.PI / 180, R = 6371, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng);
    const x = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  /** Trajet estimé { km, s } : repli quand aucun routeur n'est injecté. */
  function trajetEstime(a, b, opt = {}) {
    const f = opt.facteurRoute || DEFAUTS.facteurRoute, v = opt.vitesseKmh || DEFAUTS.vitesseKmh;
    const km = distanceKm(a, b) * f;
    return { km, s: Math.round(km / v * H) };
  }
  const trajetDe = (opt) => {
    if (typeof opt.trajet !== 'function') { const f = (a, b) => trajetEstime(a, b, opt); f.partiel = 0; return f; }
    const f = (a, b) => {
      const t = opt.trajet(a, b);
      if (t == null) { f.partiel++; return trajetEstime(a, b, opt); } // position absente de la matrice du routeur : estimation, signalée
      if (!Number.isFinite(t.km) || !Number.isFinite(t.s) || t.km < 0 || t.s < 0) throw new Error('Trajet invalide fourni par le routeur');
      return t;
    };
    f.partiel = 0; return f;
  };

  /** Un arrêt normalisé. creneaux : [[debutS, finS]] (horaires d'ouverture du jour) ; vide = ouvert toute la journée (non renseigné). */
  function arret(a) {
    if (!a || a.id == null) throw new Error('Arrêt sans identifiant.');
    return {
      id: String(a.id), nom: String(a.nom || a.id), pos: posOk(a.pos) ? { lat: a.pos.lat, lng: a.pos.lng } : null,
      duree: Number.isFinite(a.duree) && a.duree > 0 ? a.duree : DEFAUTS.dureeVisite, dureeSource: Number.isFinite(a.duree) && a.duree > 0 ? 'saisie' : 'HYPOTHÈSE 30 min',
      creneaux: Array.isArray(a.creneaux) ? a.creneaux.filter((c) => Array.isArray(c) && c[1] > c[0]).map((c) => [c[0], c[1]]) : [],
      rdv: a.rdv && Number.isFinite(a.rdv.debutS) ? { debutS: a.rdv.debutS } : null,
      laurent: !!a.laurent, priorite: Number.isFinite(a.priorite) ? a.priorite : 0,
      precision: a.precision || a.pos?.precision || null, statut: STATUTS.includes(a.statut) ? a.statut : 'a_faire', adresse: a.adresse || null, tel: a.tel || null, action: String(a.action || '').trim().slice(0, 150),
      mission: ['livraison', 'visite', 'relance', 'prospection'].includes(a.mission) ? a.mission : 'visite',
      note: String(a.note || '').trim().slice(0,480),
      prochaineAction: String(a.prochaineAction || '').trim().slice(0,150)
    };
  }
  const actif = (a) => a.statut === 'a_faire';

  /** Évalue la journée : horaires d'arrivée, attentes, alertes, kilomètres, retour estimé. Ne modifie rien. */
  function evaluer(plan, opt = {}) {
    const trajet = trajetDe(opt), tol = opt.toleranceRdv != null ? opt.toleranceRdv : DEFAUTS.toleranceRdv;
    const finJ = plan.finJourneeS != null ? plan.finJourneeS : DEFAUTS.finJourneeS;
    const retour = plan.retour || DEFAUTS.retour;
    const pause = plan.pauseFaite ? null : (plan.pause === undefined ? DEFAUTS.pause : plan.pause);
    let t = plan.debutS != null ? plan.debutS : DEFAUTS.debutS, pos = plan.depart && plan.depart.pos, pauseSaisie = !pause;
    const alertes = [], etapes = [];
    let km = 0, conduite = 0, client = 0, attente = 0, rang = 0, violations = 0, coutPriorite = 0;
    const t0 = t;
    let pauseS = 0, pauseImpossible = false;
    function poserPause(debut) {
      if (!pause || pauseSaisie || pauseImpossible) return debut;
      const pDebut = Math.max(debut, pause.creneau[0]), pFin = pDebut + pause.duree;
      if (pFin > pause.creneau[1]) {
        pauseImpossible = true; violations++;
        alertes.push({ code:'PAUSE_HORS_PLAGE', texte:'Pause non placée : le créneau se termine à '+fmt(pause.creneau[1])+'.' });
        return debut;
      }
      attente += pDebut - debut; pauseSaisie = true; pauseS = pause.duree;
      etapes.push({ type:'pause',debutS:pDebut,finS:pFin });
      return pFin;
    }
    if (!posOk(pos)) return { ok: false, erreur: 'Point de départ inconnu : position non vérifiée.', etapes: [], totaux: null, alertes: ['Point de départ inconnu.'] };
    for (const a of plan.arrets) {
      if (!actif(a)) continue;
      if (!a.pos) { alertes.push({ code: 'SANS_POSITION', garageId: a.id, texte: a.nom + ' : adresse non localisée, trajet non calculable.' }); violations++; continue; }
      const tr = trajet(pos, a.pos); km += tr.km; conduite += tr.s;
      let arrivee = t + tr.s, debut = arrivee, flags = [];
      if (a.rdv) { // rendez-vous fixé : on n'arrive pas en avance sur le client, on le signale si on arrive trop tard
        if (debut < a.rdv.debutS) { attente += a.rdv.debutS - debut; debut = a.rdv.debutS; }
        else if (debut > a.rdv.debutS + tol) { flags.push('RDV_MANQUE'); violations++; alertes.push({ code: 'RDV_MANQUE', garageId: a.id, texte: 'Rendez-vous ' + a.nom + ' de ' + fmt(a.rdv.debutS) + ' : arrivée prévue ' + fmt(arrivee) + ' (+' + Math.round((arrivee - a.rdv.debutS) / 60) + ' min).' }); }
      }
      if (!pauseSaisie && debut >= pause.creneau[0]) debut = poserPause(debut);
      if (a.rdv && debut > a.rdv.debutS + tol && !flags.includes('RDV_MANQUE')) {
        flags.push('RDV_MANQUE'); violations++;
        alertes.push({code:'RDV_MANQUE',garageId:a.id,texte:'Rendez-vous '+a.nom+' de '+fmt(a.rdv.debutS)+' incompatible avec la pause.'});
      }
      if (a.creneaux.length) { // horaires d'ouverture : prochain créneau où la visite entière tient
        const cr = a.creneaux.slice().sort((x, y) => x[0] - y[0]).find((c) => c[1] - Math.max(c[0], debut) >= a.duree);
        if (!cr) { flags.push('FERME'); violations++; alertes.push({ code: 'FERME', garageId: a.id, texte: a.nom + ' : fermé ou trop tard à ' + fmt(debut) + ' (ouvert ' + a.creneaux.map((c) => fmt(c[0]) + '–' + fmt(c[1])).join(' / ') + ').' }); }
        else if (cr[0] > debut) { attente += cr[0] - debut; flags.push('ATTENTE_OUVERTURE'); debut = cr[0]; }
      }
      const fin = debut + a.duree; client += a.duree; coutPriorite += (a.priorite || 0) * (debut - t0);
      etapes.push({ type: 'visite', rang: ++rang, garageId: a.id, nom: a.nom, arriveeS: arrivee, debutS: debut, finS: fin, arrivee: fmt(arrivee), debut: fmt(debut), fin: fmt(fin),
        trajetKm: Math.round(tr.km * 10) / 10, trajetMin: Math.round(tr.s / 60), flags, laurent: a.laurent, rdv: !!a.rdv, pos: a.pos });
      t = fin; pos = a.pos;
    }
    let retourS = null;
    if (etapes.length && posOk(retour.pos)) {
      const tr = trajet(pos, retour.pos); km += tr.km; conduite += tr.s;
      if (!pauseSaisie && t + tr.s > pause.creneau[0]) t = poserPause(t);
      retourS = t + tr.s;
      if (retourS > finJ) { violations++; alertes.push({ code: 'RETOUR_TARD', texte: 'Retour à ' + (retour.nom || 'la base') + ' estimé ' + fmt(retourS) + ', après ' + fmt(finJ) + '.' }); }
    }
    if (trajet.partiel) alertes.push({ code: 'ROUTAGE_PARTIEL', texte: trajet.partiel + ' trajet(s) estimé(s) faute de routage pour ces positions.' });
    return { ok: true, etapes, alertes, violations, coutPriorite,
      totaux: { visites: rang, km: Math.round(km * 10) / 10, conduiteMin: Math.round(conduite / 60), clientMin: Math.round(client / 60), attenteMin: Math.round(attente / 60), pauseMin:Math.round(pauseS/60), pauseImpossible, retourS, retour: fmt(retourS), retourNom: retour.nom || null },
      source: typeof opt.trajet === 'function' ? (opt.sourceTrajet || 'ROUTEUR INJECTÉ') : 'ESTIMATION (vol d’oiseau × ' + DEFAUTS.facteurRoute + ', ' + DEFAUTS.vitesseKmh + ' km/h) — pas de routage réel, pas de trafic' };
  }

  // ---------- modifications manuelles : toujours un NOUVEAU plan (immutabilité), jamais d'arrêt perdu ----------
  const copie = (plan, arrets) => ({ ...plan, arrets });
  function deplacer(plan, id, versIndex) {
    const arrets = plan.arrets.slice(), i = arrets.findIndex((a) => a.id === String(id));
    if (i < 0) throw new Error('Arrêt inconnu : ' + id);
    const [x] = arrets.splice(i, 1); arrets.splice(Math.max(0, Math.min(arrets.length, versIndex)), 0, x); return copie(plan, arrets);
  }
  // Même garage à la même adresse ; deux sociétés réellement distinctes au même site restent possibles.
  const nettoyer = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function doublon(a, b) {
    if (String(a.id) === String(b.id)) return true;
    const nom = nettoyer(a.nom);
    if (!nom || nom !== nettoyer(b.nom)) return false;
    const adrA = nettoyer(a.adresse), adrB = nettoyer(b.adresse);
    if (adrA && adrB) return adrA === adrB;
    return a.precision !== 'commune' && b.precision !== 'commune' && posOk(a.pos) && posOk(b.pos) && distanceKm(a.pos, b.pos) < .02;
  }
  function dedoublonner(arrets) {
    const uniques = [], doublons = [];
    for (const a of arrets) {
      const i = uniques.findIndex(b => doublon(a,b)), b = uniques[i];
      if (!b) uniques.push(a);
      else if (actif(b) && !actif(a)) { doublons.push(b); uniques[i] = a; }
      else doublons.push(a);
    }
    return { uniques, doublons };
  }
  function ajouter(plan, a, index) {
    const n = arret(a); if (plan.arrets.some((x) => doublon(x, n))) throw new Error('Arrêt déjà présent : ' + n.id);
    const arrets = plan.arrets.slice(); arrets.splice(index == null ? arrets.length : Math.max(0, Math.min(arrets.length, index)), 0, n); return copie(plan, arrets);
  }
  function retirer(plan, id) {
    if (!plan.arrets.some((a) => a.id === String(id))) throw new Error('Arrêt inconnu : ' + id);
    return copie(plan, plan.arrets.filter((a) => a.id !== String(id)));
  }
  function marquer(plan, id, statut) {
    if (!STATUTS.includes(statut)) throw new Error('Statut inconnu : ' + statut);
    if (!plan.arrets.some((a) => a.id === String(id))) throw new Error('Arrêt inconnu : ' + id);
    return copie(plan, plan.arrets.map((a) => (a.id === String(id) ? { ...a, statut } : a)));
  }

  // ---------- optimisation : 2-opt + déplacement d'un arrêt, sur le MÊME évaluateur que l'affichage ----------
  const cout = (plan, opt) => { const e = evaluer(plan, opt); if (!e.ok) return Infinity; const T = e.totaux; return e.violations * 1e7 + T.conduiteMin * 60 + T.attenteMin * 60 + e.coutPriorite * 0.002 + (T.retourS || 0) * 0.01; };
  /** Ordonne les arrêts « à faire » ; les autres gardent leur place. Un rendez-vous fixe n'est jamais supprimé, un arrêt n'est jamais perdu. */
  function optimiser(plan, opt = {}) {
    const idxActifs = plan.arrets.map((a, i) => (actif(a) ? i : -1)).filter((i) => i >= 0);
    let seq = idxActifs.map((i) => plan.arrets[i]);
    const poser = (s) => { const arrets = plan.arrets.slice(); idxActifs.forEach((i, k) => { arrets[i] = s[k]; }); return copie(plan, arrets); };
    const trajet = trajetDe(opt);
    // départ glouton : plus proche voisin (rdv triés par heure en priorité de rang)
    const restant = seq.slice(), init = []; let pos = plan.depart && plan.depart.pos;
    while (restant.length && posOk(pos)) {
      restant.sort((a, b) => (a.pos && b.pos ? trajet(pos, a.pos).s - trajet(pos, b.pos).s : a.pos ? -1 : 1)); const a = restant.shift(); init.push(a); if (a.pos) pos = a.pos;
    }
    if (init.length === seq.length) seq = init;
    if (cout(plan, opt) < cout(poser(seq), opt)) seq = idxActifs.map(i => plan.arrets[i]);
    let meilleur = cout(poser(seq), opt), amelioré = true, tours = 0;
    while (amelioré && tours++ < 30) {
      amelioré = false;
      for (let i = 0; i < seq.length - 1; i++) for (let j = i + 1; j < seq.length; j++) { // 2-opt
        const s = seq.slice(0, i).concat(seq.slice(i, j + 1).reverse(), seq.slice(j + 1)), c = cout(poser(s), opt);
        if (c + 1e-9 < meilleur) { meilleur = c; seq = s; amelioré = true; }
      }
      for (let i = 0; i < seq.length; i++) for (let j = 0; j < seq.length; j++) { // déplacement d'un arrêt
        if (i === j) continue; const s = seq.slice(); const [x] = s.splice(i, 1); s.splice(j, 0, x); const c = cout(poser(s), opt);
        if (c + 1e-9 < meilleur) { meilleur = c; seq = s; amelioré = true; }
      }
    }
    return poser(seq);
  }

  /** Économies : ordre de référence (saisi / feuille de Laurent) contre ordre optimisé, MÊME matrice, mêmes contraintes. */
  function economies(plan, opt = {}, ordreReference) {
    const ref = ordreReference ? ordonner(plan, ordreReference) : plan, optim = optimiser(ref, opt);
    const a = evaluer(ref, opt), b = evaluer(optim, opt);
    if (!a.ok || !b.ok) return { ok: false, erreur: (a.erreur || b.erreur) };
    const km = Math.round((a.totaux.km - b.totaux.km) * 10) / 10, min = (a.totaux.conduiteMin + a.totaux.attenteMin) - (b.totaux.conduiteMin + b.totaux.attenteMin);
    const retourGagneMin = a.totaux.retourS != null && b.totaux.retourS != null ? Math.round((a.totaux.retourS - b.totaux.retourS) / 60) : null;
    return { ok: true, plan: optim, avant: a.totaux, apres: b.totaux, kmEconomises: Math.max(0, km), minutesEconomisees: Math.max(0, min), retourGagneMin: retourGagneMin == null ? null : Math.max(0, retourGagneMin),
      alertesAvant: a.violations, alertesApres: b.violations, source: b.source,
      note: 'Économie calculée entre deux ordres avec la même estimation de trajet ; ce n’est pas un kilométrage mesuré.' };
  }
  function ordonner(plan, ids) {
    const map = new Map(plan.arrets.map((a) => [a.id, a])), vus = new Set(), arrets = [];
    ids.map(String).forEach((id) => { if (map.has(id) && !vus.has(id)) { arrets.push(map.get(id)); vus.add(id); } });
    plan.arrets.forEach((a) => { if (!vus.has(a.id)) arrets.push(a); });
    return copie(plan, arrets);
  }

  /** Recalcul depuis la position GPS réelle et l'heure actuelle : les arrêts faits / absents / reportés sortent du calcul. */
  function recalculerDepuis(plan, gps, maintenantS, opt = {}) {
    if (!posOk(gps)) throw new Error('Position GPS invalide.');
    const p = plan.pause === undefined ? DEFAUTS.pause : plan.pause;
    const deja = plan.pauseFaite || (p && maintenantS >= p.creneau[1]);
    return optimiser({ ...plan, depart: { nom: 'Position actuelle', pos: { lat: gps.lat, lng: gps.lng } }, debutS: maintenantS, pauseFaite: !!deja }, opt);
  }

  /** Lien de navigation : coordonnées uniquement. Waze n'accepte qu'une destination par lien : on ouvre l'arrêt SUIVANT. */
  function lienNavigation(pos, appli) {
    if (!posOk(pos)) return null;
    const ll = pos.lat.toFixed(6) + ',' + pos.lng.toFixed(6);
    return appli === 'google' ? 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + ll : 'https://waze.com/ul?ll=' + ll + '&navigate=yes';
  }
  const prochainArret = (plan) => plan.arrets.find((a) => actif(a) && a.pos) || null;

  // Un événement par type et par ID stable dans le journal d'une date de tournée.
  const instant = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s) && Number.isFinite(Date.parse(s)) ? s : null;
  function enregistrerPassage(journal, id, type, maintenant = new Date().toISOString()) {
    if (!['arrive','livre'].includes(type) || !instant(maintenant) || !/^[1-9]\d{0,14}$/.test(String(id))) throw new Error('Passage invalide.');
    const avant = Object.hasOwn(journal,id) ? journal[id] : {};
    if (instant(avant[type])) return journal;
    return { ...journal, [id]: { ...avant, [type]: maintenant } };
  }
  function bilanPassages(journal, ordreInitial) {
    const ordre = new Map((ordreInitial || []).map((id,i)=>[String(id),i+1]));
    const lignes = Object.entries(journal || {}).flatMap(([id,j]) => {
      if (!j || typeof j !== 'object') return [];
      const arrive=instant(j.arrive), livre=instant(j.livre);
      const premier=[arrive,livre].filter(Boolean).sort()[0];
      return premier ? [{id,arrive,livre,premier,prevu:ordre.get(id) || null}] : [];
    }).sort((a,b)=>a.premier.localeCompare(b.premier) || a.id.localeCompare(b.id));
    const vus = lignes.filter(x=>x.prevu!==null);
    return { passages:lignes.length, livraisons:lignes.filter(x=>x.livre).length, horsTournee:lignes.filter(x=>x.prevu===null).length,
      respecte:vus.length>1 ? vus.every((x,i)=>i===0 || x.prevu>vus[i-1].prevu) : null, lignes };
  }

  const API = { DEFAUTS, STATUTS, arret, evaluer, deplacer, ajouter, retirer, marquer, optimiser, economies, ordonner, recalculerDepuis, lienNavigation, prochainArret, trajetEstime, distanceKm, fmt, posOk, dedoublonner, enregistrerPassage, bilanPassages };
  if (typeof module === 'object' && module.exports) module.exports = API; else racine.TourneePlanif = API;
})(typeof window !== 'undefined' ? window : globalThis);
