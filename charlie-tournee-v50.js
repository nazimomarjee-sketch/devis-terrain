'use strict';
/* ODICOLOR V50 — « Ma tournée CHARLIE » (Samsung). Interface compacte, gros boutons, dernière tournée consultable hors ligne.
 * La tournée historique (#/tournee) n'est JAMAIS remplacée : si ce module ou le moteur tombe, elle fonctionne comme avant.
 * Une seule source de données : IndexedDB (meta.charlieTournee) + clients/tournées existants de l'application.
 * Visites et notes restent sur le téléphone. La feuille de Laurent est lue sur la même origine.
 */
(function () {
  if (typeof TourneeOpt === 'undefined' || typeof h !== 'function' || typeof montrer !== 'function') return;
  const T = TourneeOpt;
  const secDuJour = (d = new Date()) => d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  const lireMeta = async (k, defaut) => { try { const v = await get('meta', k); return v == null ? defaut : v; } catch (e) { return defaut; } };
  const ecrireMeta = (k, v) => put('meta', v, k);
  const CC = typeof CharlieCommercial !== 'undefined' ? CharlieCommercial : null, CX = typeof CharlieContexte !== 'undefined' ? CharlieContexte : null;
  if (!CX) return;
  const REGL_DEF = CX.REGL_DEF;

  // ----- état persistant (une tournée du jour + dernière tournée pour l'hors-ligne) -----
  async function chargerEtat() {
    const e = await lireMeta('charlieTournee', null);
    return e && typeof e === 'object' ? e : null;
  }
  async function sauverEtat(e) { e.maj = new Date().toISOString(); await ecrireMeta('charlieTournee', e); }
  // Mémoire de la tournée : journal local (borné).
  async function memoriser(evt) {
    try { const J = T.journaliser(await lireMeta('charlieJournal', null), evt); await ecrireMeta('charlieJournal', J); } catch (e) { /* journal facultatif */ }
  }
  const reglages = async () => ({ ...REGL_DEF, ...(await lireMeta('charlieReglages', {})), appli: 'waze', osrm: '', vroom: '' });
  const aliasLire = () => lireMeta('charlieAlias', {});

  // ----- données de l'application → entrées du moteur -----
  // Feuille de Laurent : CHARLIE (cockpit/Airtable) d'abord, dernier cache ensuite, feuille de l'application en dernier recours.
  async function chargerLaurent(jour) {
    const cache = await lireMeta('charlieLaurentPrivee', {});
    const { etat, feuille } = typeof CharlieLaurent !== 'undefined' ? await CharlieLaurent.lire(jour) : { etat: 'invalide' };
    let L = null;
    if (etat === 'ok') {
      L = cache[jour] = { ...feuille, recuLe: new Date().toISOString() };
      Object.keys(cache).sort().slice(0, -30).forEach(k => delete cache[k]);
    } else if (etat === 'indisponible') {
      L = cache[jour] || null;
    } else if (cache[jour]) {
      // Ne pas faire revivre une feuille désavouée par le serveur derrière une future coupure.
      delete cache[jour];
    }
    if (etat !== 'indisponible') {
      try { await ecrireMeta('charlieLaurentPrivee', cache); } catch (e) { /* le verdict courant prime sur le cache */ }
    }
    if (!L) return { etat };
    const ageMin = Math.floor(Math.max(0, Date.now() - Date.parse(L.recuLe)) / 60000);
    const age = Number.isFinite(ageMin) ? (ageMin < 60 ? ageMin + ' min' : Math.floor(ageMin / 60) + ' h') : 'inconnu';
    return { etat, feuille: { noms: L.garages, heures: L.heures, zone: L.zone, statut: L.statut || null, alertes: L.alertes,
      source: etat === 'ok' ? 'Feuille de Laurent (serveur)' : 'Feuille de Laurent en cache · copie du ' +
        new Date(L.recuLe).toLocaleString('fr-FR') + ' · âge : ' + age } };
  }
  async function contexte(avecLaurent = true) {
    const [clients, devis, appris, R, caStore, alias] = [await getAll('clients'), await getAll('devis'), await lireMeta('charlieAppris', null), await reglages(), await lireMeta('caFacture', null), await aliasLire()];
    const now = new Date(), auj = jourLocal(now);
    if (typeof ODICOLOR_CARTE !== 'undefined' && typeof ODICOLOR_COMMUNES_CENTRES !== 'undefined') { try { ODICOLOR_CARTE.charger(ODICOLOR_COMMUNES_CENTRES); } catch (e) { /* déjà chargé */ } }
    const placer = (c) => {
      const p = typeof ODICOLOR_CARTE !== 'undefined' ? ODICOLOR_CARTE.placer(c) : null;
      if (p && p.precision) return p;
      if (typeof ODICOLOR_CHARLIE_CENTRES_92 === 'undefined') return null;
      const cp = String(c.cp || (c.ent && c.ent.cp) || '').trim();
      const nom = T.nomCleExporte(c.villeProspection || c.ville || '');
      const lignes = ODICOLOR_CHARLIE_CENTRES_92.filter(r => (cp ? r[4].split(' ').includes(cp) : !!nom)
        && (!nom || T.nomCleExporte(r[1]) === nom));
      return lignes.length === 1 ? { lat: lignes[0][2], lng: lignes[0][3], precision: 'commune' } : null;
    };
    let laurent = [], laurentInfo = null, secteurs = T.secteursDuJour(auj);
    const lue = avecLaurent ? await chargerLaurent(auj) : {}, L = lue.feuille;
    if (L) {
      const res = CX.resoudreLaurent({ noms: L.noms, clients, alias, heures: L.heures }); laurent = res.laurent; laurentInfo = { ...res, source: L.source, zone: L.zone, statut: L.statut, alertes: L.alertes };
      const sz = T.parserSecteurs(L.zone); if (sz.length) secteurs = sz;
    } else {
      // Repli : feuille de route de l'application (plan du jour : visites, étapes, visites reportées).
      const P = typeof planSemaine === 'function' ? planSemaine(devis, clients, now) : { plan: {} }, vus = new Set();
      for (const it of ((P.plan && P.plan[auj]) || [])) {
        const m = /^#\/client\/(\d+)$/.exec(it.href || ''); if (!m || !['Visite', 'Étape'].includes(it.tag) || vus.has(m[1])) continue;
        vus.add(m[1]); const c = clients.find((x) => String(x.id) === m[1]), l = { id: m[1] };
        if (c && c.rdv && c.rdv.date === auj && T.hms(c.rdv.heure) != null) l.heure = c.rdv.heure;
        laurent.push(l);
      }
      const raison = ({ acces_refuse: 'accès à la feuille refusé', absente: 'pas de feuille pour cette date',
        conflit: 'plusieurs feuilles en conflit', invalide: 'réponse de la feuille invalide' })[lue.etat] || 'feuille de Laurent indisponible';
      laurentInfo = { source: 'planning du téléphone (' + raison + ')', inconnus: [], ambigus: [], repetitions: [], complet: true };
    }
    const H = CX.horairesDuJour(R, auj), opt = CX.optionsMoteur(R);
    const ctxFns = { placer, finance: CX.financeParClient({ clients, caStore, maintenant: now.getTime(), enRetard: (f, ms) => typeof enRetard === 'function' && enRetard(f, ms) }),
      echeance: (c) => (typeof echeance === 'function' ? echeance(c, now.getTime()) : null), relanceDue: (d, ms) => relanceDue(d, ms), montantHt: (d) => totaux(d).ht / 100 };
    return { clients, devis, appris, R, now, auj, laurent, laurentInfo, secteurs, ctxFns, plage: H.plage, pauses: H.pauses, erreursHoraires: H.erreurs, opt, maintenant: now.getTime() };
  }
  const positionActuelle = () => new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, source: 'GPS du téléphone' }), () => ok(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });
  // ----- actions -----
  async function optimiser(etat0) {
    const C = await contexte(); let depart = await positionActuelle();
    if (!depart) { const d = await lireMeta('charlieDepart', null); if (d && T.posOk(d)) depart = { ...d, source: 'dernier départ mémorisé' }; }
    if (!depart && typeof ODICOLOR_COMMUNES_CENTRES !== 'undefined') { for (const insee of T.DEFAUTS.rattachement.insee) { const r = ODICOLOR_COMMUNES_CENTRES.find((x) => x[0] === insee); if (r) { depart = { lat: r[2], lng: r[3], source: 'rattachement ' + T.DEFAUTS.rattachement.nom + ' (centre de commune)' }; break; } } }
    if (!depart) { toast('Position de départ introuvable : active la localisation du téléphone.', true); return null; }
    await ecrireMeta('charlieDepart', { lat: depart.lat, lng: depart.lng });
    const r = await T.organiserJournee({ clients: C.clients, devis: C.devis, laurent: C.laurent, depart, plage: C.plage, pauses: C.pauses, appris: C.appris, maintenant: C.maintenant, ctxFns: C.ctxFns, secteurs: C.secteurs, ...C.opt });
    const etat = etat0 && etat0.jour === C.auj ? etat0 : { jour: C.auj, plan: null, curseur: 0, reel: [], faits: [], retires: [] };
    etat.proposition = { plan: r.plan || null, statut: r.statut, trace: r.trace.map((t) => ({ agent: t.agent, statut: t.statut, resume: t.resume })), exclus: r.exclus || [], erreur: r.erreur || null, audit: r.audit || null, genereLe: new Date().toISOString(), departSource: depart.source, laurent: C.laurent.map((l) => l.id), laurentInfo: C.laurentInfo, erreursHoraires: C.erreursHoraires,
      candidats: (r.candidats || []).map((c) => { const { tel, adresse, ...reste } = c; return reste; }), plage: C.plage, pauses: C.pauses, secteurs: C.secteurs };
    etat.depart = { lat: depart.lat, lng: depart.lng };
    if (r.plan && r.plan.statut === 'CONFLIT_A_RESOUDRE') {
      try { const sc = await T.proposerScenarios({ jour: C.auj, candidats: r.candidats, depart, plage: C.plage, pauses: C.pauses, ...C.opt });
        etat.proposition.scenarios = sc.scenarios.map((x) => ({ id: x.id, titre: x.titre, complet: x.complet, resume: x.resume, modificationsLaurent: x.modificationsLaurent, hypotheses: x.hypotheses, nonServis: x.nonServis, plan: x.plan ? { ...x.plan, requete: undefined } : null }));
        etat.proposition.sansPosition = sc.sansPosition; } catch (e) { /* les scénarios sont une aide : la proposition reste valable */ }
    }
    await sauverEtat(etat); return etat;
  }
  async function valider(etat) {
    const p = etat.proposition && etat.proposition.plan; if (!p || (etat.proposition.audit && !etat.proposition.audit.ok)) return;
    const T0 = await lireTournees(), ancien = T0[etat.jour];
    if (ancien && Array.isArray(ancien.ids) && ancien.ids.length && !ancien.charlie) {
      throw new Error('Une tournée habituelle est déjà enregistrée pour aujourd’hui. Elle n’a pas été modifiée.');
    }
    const pr = etat.proposition; etat.candidats = pr.candidats; etat.plage = pr.plage; etat.pauses = pr.pauses; etat.secteurs = pr.secteurs;
    etat.plan = { ...p, requete: undefined, valideLe: new Date().toISOString() }; etat.curseur = 0; memoriser({ type: 'proposition_validee', jour: etat.jour, moteur: p.moteur, ecarts: (p.ecartsLaurent || []).length }); delete etat.proposition;
    const dejaRenseignes = ancien ? (ancien.ids || []).filter(id => ancien.res && ancien.res[id]) : [];
    T0[etat.jour] = { ...ancien, ids: [...new Set([...dejaRenseignes, ...p.ordre.map(o => Number(o.garageId))])], res: (ancien && ancien.res) || {}, debut: (ancien && ancien.debut) || new Date().toISOString(), termine: false, charlie: true };
    await ecrireTournees(T0); await sauverEtat(etat);
  }
  const prochain = (etat) => etat.plan && etat.plan.ordre.filter((o) => !etat.faits.includes(o.garageId) && !etat.retires.includes(o.garageId))[etat.curseur || 0] || null;
  const restants = (etat) => etat.plan ? etat.plan.ordre.filter((o) => !etat.faits.includes(o.garageId) && !etat.retires.includes(o.garageId)) : [];
  async function enregistrerSortie(etat, o, resultat, dureeS, note) {
    const c = await get('clients', Number(o.garageId)), now = new Date();
    if (c) { if (typeof marquerVisite === 'function') await marquerVisite(c, resultat === 'vu' ? 'vu' : 'absent'); if (note) { const cc = await get('clients', c.id); const v = cc.visites && cc.visites[cc.visites.length - 1]; if (v && v.date === jourLocal(now)) { v.note = String(note).slice(0, 2000); await putMany('clients', [cc]); } } }
    const fin = secDuJour(now); etat.reel.push({ garageId: o.garageId, arriveeS: resultat === 'vu' ? fin - dureeS : fin, finS: fin, resultat });
    etat.faits.push(o.garageId); etat.curseur = 0;
    const T0 = await lireTournees(); if (T0[etat.jour] && T0[etat.jour].charlie) { T0[etat.jour].res[o.garageId] = resultat === 'vu' ? 'vu' : 'absent'; await ecrireTournees(T0); }
    const A = T.apprendre(await lireMeta('charlieAppris', null), { garageId: o.garageId, resultat, dureeS, jour: now.getDay(), debutS: resultat === 'vu' ? fin - dureeS : fin, finS: fin });
    await ecrireMeta('charlieAppris', A); await sauverEtat(etat);
    const prevu = etat.plan && etat.plan.ordre.find((x) => x.garageId === o.garageId);
    memoriser({ type: resultat === 'vu' ? 'visite' : 'absent', jour: etat.jour, garageId: o.garageId, dureeS: resultat === 'vu' ? dureeS : undefined, dureePrevueS: prevu ? prevu.duree : undefined, resultat });
    if (!restants(etat).length && etat.plan) memoriser({ type: 'journee', jour: etat.jour, prevus: etat.plan.ordre.length, faits: etat.faits.length, absents: etat.reel.filter((r) => r.resultat === 'absent').length, finReelleS: fin, finPrevueS: etat.plan.ordre.length ? etat.plan.ordre[etat.plan.ordre.length - 1].finS : undefined });
  }
  async function recalculer(etat, evenement) {
    const C = await contexte(), { candidats } = T.construireCandidats({ clients: C.clients, devis: C.devis, laurent: C.laurent, appris: C.appris, plage: C.plage, maintenant: C.maintenant, ctxFns: C.ctxFns, secteurs: C.secteurs, ...C.opt });
    let pos = await positionActuelle(); const dernier = etat.reel.length ? etat.plan.ordre.find((o) => o.garageId === etat.reel[etat.reel.length - 1].garageId) : null;
    if (!pos && dernier) pos = { ...dernier.pos, source: 'dernier garage visité' }; if (!pos) pos = etat.depart;
    const rec = await T.recalculer({ candidats, tous: candidats, faits: etat.faits, retires: etat.retires, planPrecedent: etat.plan, positionActuelle: pos, depart: etat.depart, maintenantS: secDuJour(), plage: C.plage, pauses: C.pauses, pauseFaite: secDuJour() > (C.pauses[0] ? C.pauses[0].creneau[1] : 0), laurent: C.laurent.map((l) => l.id) }, evenement);
    etat.proposition = { plan: rec, statut: rec.statut, modifications: rec.modifications, proches: rec.propositionsProches, evenement: rec.evenement, audit: T.auditerProposition(rec, { candidats, clients: C.clients, laurent: C.laurent }), trace: [{ agent: 'optimiseur', statut: rec.repli ? 'REPLI' : 'OK', resume: 'Recalcul : ' + rec.moteur }], exclus: [], genereLe: new Date().toISOString() };
    memoriser({ type: evenement.type === 'retard' || evenement.type === 'ajout' ? 'retard' : evenement.type, jour: etat.jour, garageId: evenement.id, minutes: evenement.minutes });
    await sauverEtat(etat); return etat;
  }
  async function validerRecalcul(etat) {
    const p = etat.proposition.plan, deja = etat.plan.ordre.filter((o) => etat.faits.includes(o.garageId));
    etat.plan = { ...p, requete: undefined, ordre: deja.concat(p.ordre.map((o, i) => ({ ...o, rang: deja.length + i + 1 }))), valideLe: new Date().toISOString() };
    const T0 = await lireTournees(), ancien = T0[etat.jour];
    if (ancien && ancien.charlie) {
      const dejaRenseignes = (ancien.ids || []).filter(id => ancien.res && ancien.res[id]);
      ancien.ids = [...new Set([...dejaRenseignes, ...etat.plan.ordre.map(o => Number(o.garageId))])];
      await ecrireTournees(T0);
    }
    delete etat.proposition; etat.curseur = 0; await sauverEtat(etat);
  }

  // Dictée de visite : le même verrou local français que la conversation.
  let dicteeRapport, generationDictee = 0, pageEnPause = false;
  const audioActif = () => !pageEnPause && !document.hidden && location.hash === '#/charlie';
  function arreterDictee() { ++generationDictee; dicteeRapport?.(); }
  function cablerDictee(zone, bouton) {
    if (typeof CharlieDialogue === 'undefined') return;
    const voix = CharlieDialogue.voixLocale();
    let prete = false, ecoute = false, controle = false;
    const libelle = '🎤 DICTER MON RAPPORT';
    const disponible = () => audioActif() && bouton.isConnected;
    const fini = () => { ecoute = false; bouton.textContent = libelle; };
    bouton.onclick = async () => {
      if (!disponible() || controle) return;
      zone.style.display = 'block';
      if (ecoute) { if (!voix.terminerEcoute()) fini(); return; }
      const courant = ++generationDictee;
      if (!prete) {
        controle = true;
        bouton.textContent = 'VÉRIFICATION DU MICRO…';
        const locale = await voix.verifier();
        if (courant !== generationDictee || !disponible()) return;
        controle = false; prete = locale;
      }
      const erreur = () => { fini(); if (disponible()) { zone.focus(); toast('Dictée locale indisponible. Tu peux saisir ton rapport.'); } };
      if (!prete) return erreur();
      // Vérifier encore après l'attente, puis couper l'autre micro ou la lecture juste avant la capture.
      if (courant !== generationDictee || !disponible()) return;
      dialogueUi?.interrompreAudio();
      ecoute = true; bouton.textContent = '■ ARRÊTER LA DICTÉE';
      if (!voix.ecouter({
        recu:texte => {
          if (courant === generationDictee && disponible()) zone.value = ((zone.value ? zone.value + ' ' : '') + texte).slice(0, 2000);
        },
        termine:fini, erreur
      })) erreur();
    };
    dicteeRapport = () => { voix.annulerVerification(); voix.arreter(); controle = false; fini(); };
  }

  // ----- vérification des adresses (BAN, gratuit) : uniquement après confirmation, adresse seule sans nom -----
  async function verifierAdresses() {
    const cl = (await getAll('clients')).filter((c) => !(c.ent && T.posOk({ lat: c.ent.lat, lng: c.ent.lng })) && ((c.ent && c.ent.adresse) || c.ville || c.villeProspection));
    if (!cl.length) { toast('Toutes les adresses connues ont déjà une position.'); return; }
    if (!navigator.onLine) { toast('Pas de réseau : vérification impossible hors ligne.', true); return; }
    if (!confirm('Vérifier ' + cl.length + ' adresse(s) ?\nSeul le texte de l’adresse est envoyé à api-adresse.data.gouv.fr (service public gratuit). Aucun nom de garage, aucun téléphone.')) return;
    let ok = 0, doute = 0;
    for (const c of cl.slice(0, 60)) {
      const q = ((c.ent && c.ent.adresse) || '') + ' ' + (c.villeProspection || c.ville || '');
      try {
        const r = await fetch('https://api-adresse.data.gouv.fr/search/?limit=1&q=' + encodeURIComponent(q.trim()), { credentials: 'omit', referrerPolicy: 'no-referrer' }), j = await r.json(), f = j.features && j.features[0];
        if (f && f.properties && f.properties.score >= 0.8 && f.properties.type !== 'municipality') {
          const [lng, lat] = f.geometry.coordinates; if (!T.posOk({ lat, lng })) { doute++; continue; }
          c.ent = { ...(c.ent || {}), lat, lng, geo: { source: 'BAN', score: Math.round(f.properties.score * 100) / 100, libelle: String(f.properties.label || '').slice(0, 160), verifieLe: new Date().toISOString() } };
          await putMany('clients', [c]); ok++;
        } else doute++;
      } catch (e) { doute++; }
    }
    toast(ok + ' position(s) vérifiée(s), ' + doute + ' adresse(s) à contrôler à la main.', doute > 0 && !ok);
  }

  // ----- affichage -----
  const fmtMin = (m) => (m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') : m + ' min');
  const gros = (txt, fn, cls) => h('button', { class: 'btn charlie-b ' + (cls || ''), type: 'button', onclick: fn }, txt);
  let dialogueUi, generationRendu = 0;
  function quitterVocal() {
    ++generationRendu;
    arreterDictee(); dicteeRapport = null;
    dialogueUi?.fermer();
    dialogueUi = undefined;
  }
  addEventListener('hashchange', () => { if (location.hash !== '#/charlie') quitterVocal(); });
  addEventListener('pagehide', () => {
    pageEnPause = true; ++generationRendu; arreterDictee(); dialogueUi?.fermer();
    // L'interface et ses références existent toujours après une vraie restauration BFCache.
  });
  addEventListener('pageshow', () => { pageEnPause = false; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { arreterDictee(); dialogueUi?.suspendre(); }
  });
  function blocDialogue() {
    if (typeof CharlieDialogueUI === 'undefined') return null;
    if (!dialogueUi) dialogueUi = CharlieDialogueUI.panneau({ h, avantAudio:arreterDictee, actif:audioActif,
      lireLocal:async () => {
        const [clients, tournee, tournees, factures] = await Promise.all([getAll('clients'), chargerEtat(), lireTournees(), lireMeta('caFacture', null)]);
        return { auj:jourLocal(new Date()), clients, tournee, tournees,
          calculerMois:typeof ODICOLOR_CA !== 'undefined' ? mois => ODICOLOR_CA.calculerMois(factures, mois) : null };
      } });
    return dialogueUi.zone;
  }
  const navWaze = o => o && o.posQualite === 'gps' ? T.lienNavigation(o.pos, 'waze') : null;
  async function pageCharlie() {
    const rendu = ++generationRendu;
    let etat = await chargerEtat(); const auj = jourLocal(new Date());
    const hier = etat && etat.jour !== auj;
    const redessiner = () => pageCharlie();
    const R = await reglages();
    const cible = etat && !hier ? prochain(etat) : null, rests = etat && !hier ? restants(etat) : [];
    const encart = [];
    if (hier) encart.push(h('div', { class: 'carte alerte' }, 'Dernière tournée enregistrée : ' + dateFr(etat.jour + 'T12:00:00') + ' (consultation hors ligne). Appuie sur OPTIMISER pour préparer aujourd’hui.'));
    // --- carte « prochain garage »
    const entete = h('div', { class: 'carte obj charlie-prochain' });
    if (cible) {
      const lien = navWaze(cible);
      entete.append(h('small', { class: 'etiq' }, 'PROCHAIN · ' + (rests.length) + ' restant(s)' + (T.secteursDuJour(auj).length ? ' · secteur ' + T.secteursDuJour(auj).join('/') : '')), h('div', { class: 'charlie-nom' }, cible.nom),
        h('div', { class: 'charlie-ligne' }, cible.debut + ' · ' + cible.duree / 60 + ' min · trajet ' + cible.trajetMin + ' min / ' + cible.trajetKm + ' km'),
        h('small', { class: 'mut' }, (cible.laurent ? 'Feuille de Laurent' : 'Ajout CHARLIE') + ' · ' + (cible.type || '').replace(/_/g, ' ') + ' · score ' + cible.score + (cible.rdv ? ' · RDV fixé' : '') + (String(cible.dureeSource || '').startsWith('HYP') ? ' · durée = hypothèse' : '')),
        h('a', { class: 'btn sec', href: '#/client/' + cible.garageId }, 'Fiche du garage'),
        lien ? null : h('small', { class: 'mut' }, 'Adresse à vérifier sur la fiche. Le centre de la commune ne sert pas de destination Waze.'));
    } else if (etat && etat.plan && !hier) entete.append(h('strong', {}, rests.length ? 'Aucune visite sélectionnée' : '✅ Tournée terminée'), h('div', { class: 'charlie-ligne' }, etat.faits.length + ' garage(s) traité(s)'));
    else entete.append(h('strong', {}, hier ? 'Tournée du ' + dateFr(etat.jour + 'T12:00:00') : 'Pas de tournée validée'), h('small', { class: 'mut' }, hier ? 'Lecture seule (hors ligne)' : 'Appuie sur OPTIMISER pour préparer la journée.'));
    // --- boutons
    const zoneRapport = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'Rapport de visite (dicté ou saisi)…', 'aria-label': 'Rapport de visite', style: 'display:none;width:100%' });
    const bDicter = h('button', { class: 'btn charlie-b sec', type: 'button' }, '🎤 DICTER MON RAPPORT');
    const attente = h('p', { class: 'mut', role: 'status', hidden: true }, 'CHARLIE prépare la tournée et vérifie la feuille de Laurent…');
    let occupee = false;
    const occupe = async (fn) => {
      if (occupee) return;
      occupee = true;
      arreterDictee();
      try { await fn(); redessiner(); }
      catch (e) { toast('CHARLIE : ' + e.message + ' — la tournée habituelle reste disponible.', true); }
      finally { occupee = false; }
    };
    const aller = (res, f) => async () => occupe(async () => {
      if (!etat || !cible) { toast('Aucune visite en cours.', true); return; }
      await f(res);
    });
    const gps = () => { if (!cible) { toast('Aucun garage suivant.', true); return; } const u = navWaze(cible); if (!u) { toast('Vérifie l’adresse sur la fiche du garage avant le départ.', true); return; } etat.gpsA = Date.now(); etat.gpsId = cible.garageId; sauverEtat(etat).catch(() => toast('Heure de départ non enregistrée.', true)); window.open(u, '_blank', 'noopener'); };
    const terminee = aller('vu', async () => {
      const estim = etat.gpsId === cible.garageId && etat.gpsA ? Math.round((Date.now() - etat.gpsA) / 60000 - cible.trajetMin) : cible.duree / 60;
      const saisie = prompt('Durée réelle de la visite chez ' + cible.nom + ' (minutes) :', String(Math.max(5, Math.min(180, estim))));
      if (saisie === null) return; const d = Math.round(Number(saisie.replace(',', '.')));
      if (!(d >= 1 && d <= 480)) { toast('Durée invalide.', true); return; }
      await enregistrerSortie(etat, cible, 'vu', d * 60, zoneRapport.value.trim()); toast('Visite enregistrée : ' + cible.nom);
    });
    const absent = aller('absent', async () => {
      await enregistrerSortie(etat, cible, 'absent', 0, ''); etat.retires.push(cible.garageId); await sauverEtat(etat);
      await recalculer(etat, { type: 'absent', id: cible.garageId }); toast('Absent noté. Nouvelle organisation proposée : à valider.');
    });
    const annule = aller('annule', async () => { etat.retires.push(cible.garageId); await sauverEtat(etat); await recalculer(etat, { type: 'annule', id: cible.garageId }); toast('Rendez-vous annulé. Nouvelle organisation proposée : à valider.'); });
    const suivant = () => { if (!etat || rests.length < 2) { toast('Pas d’autre garage dans la tournée.', true); return; } etat.curseur = ((etat.curseur || 0) + 1) % rests.length; sauverEtat(etat); redessiner(); };
    const recalc = () => occupe(async () => { if (!etat || !etat.plan) { toast('Valide d’abord une tournée.', true); return; } const m = prompt('Retard éventuel en minutes (0 si aucun) :', '0'); if (m === null) return; await recalculer(etat, Number(m) > 0 ? { type: 'retard', minutes: Number(m) } : { type: 'ajout' }); });
    const optim = () => occupe(async () => {
      attente.hidden = false;
      try {
        if (etat && !hier && etat.plan && etat.faits.length) { await recalculer(etat, { type: 'ajout' }); return; }
        const e = await optimiser(etat && !hier ? etat : null); if (e) etat = e;
      } finally { attente.hidden = true; }
    });
    const grille = h('div', { class: 'charlie-grille' }, gros('🗺 MA TOURNÉE', redessiner, 'sec'), gros('⚡ OPTIMISER', optim), gros('📍 GPS WAZE', gps), gros('➡ CLIENT SUIVANT', suivant, 'sec'),
      gros('✅ VISITE TERMINÉE', terminee, 'vert'), gros('🚪 CLIENT ABSENT', absent, 'ambre'), gros('🔄 RECALCULER', recalc, 'sec'), bDicter);
    // --- champ de commande
    const champ = h('input', { type: 'text', placeholder: '« Charlie, le client est absent »', 'aria-label': 'Commande à Charlie', style: 'flex:1 1 200px' });
    const cmd = async () => {
      const c = T.interpreterCommande(champ.value); champ.value = '';
      if (!c) { toast('Commande non comprise : je ne devine pas.', true); return; }
      ({ organiser: optim, absent, annule, recalculer: recalc, retard: recalc, suivant, termine: terminee, gps, dicter: () => bDicter.onclick() })[c.action]();
    };
    champ.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); cmd(); } });
    const barre = h('div', { class: 'actions' }, champ, h('button', { class: 'btn sec', type: 'button', onclick: cmd }, 'Envoyer'));
    // --- proposition en attente (écarts avec Laurent et agents)
    const prop = etat && etat.proposition ? bloc_proposition(etat, redessiner, occupe) : null;
    // --- liste compacte + bilan
    const liste = rests.length ? h('div', { class: 'carte' }, h('small', { class: 'etiq' }, 'À VENIR'), rests.map((o, i) => h('div', { class: 'ligne charlie-lg' }, h('span', { class: 'g' }, h('strong', {}, o.debut + ' ' + o.nom), h('br'), h('small', {}, (o.laurent ? 'Laurent' : 'Ajout CHARLIE') + ' · ' + o.duree / 60 + ' min · ' + o.trajetKm + ' km')), h('a', { class: 'btn sec', href: '#/client/' + o.garageId }, 'Fiche')))) : null;
    const bilan = etat && etat.plan && etat.reel && etat.reel.length ? bloc_bilan(etat) : null;
    const reglages_ = bloc_reglages(R, redessiner);
    const tot = etat && etat.plan && !hier ? h('p', { class: 'mut' }, etat.plan.totaux.visites + ' visites · ' + etat.plan.totaux.km + ' km · conduite ' + fmtMin(etat.plan.totaux.conduiteMin) + ' · clients ' + fmtMin(etat.plan.totaux.clientMin) + ' · ' + etat.plan.source) : null;
    const pastille = h('small', { class: 'mut', role: 'status' }, 'Les visites et les rapports restent sur ce téléphone.');
    const factures = typeof ODICOLOR_CA !== 'undefined' ? ODICOLOR_CA.calculerMois(await lireMeta('caFacture', null), auj.slice(0, 7)) : null;
    const objectif = h('p', { class: 'mut' }, 'Objectif : 20 000 € HT facturés par mois d’ici fin février. ',
      factures && (factures.nFactures + factures.nAvoirs) ? 'Pièces du mois enregistrées sur ce téléphone : ' +
        new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(factures.totalCents / 100) + ' HT.' :
        'Aucune facture ni aucun avoir du mois enregistré sur ce téléphone.');

    const LI = (etat && etat.proposition && etat.proposition.laurentInfo) || null;
    const aConfirmer = LI && (LI.inconnus.length || LI.ambigus.length) ? h('div', { class: 'carte alerte' }, h('strong', {}, 'Feuille de Laurent : ' + (LI.inconnus.length + LI.ambigus.length) + ' garage(s) à rapprocher'),
      h('small', { class: 'mut', style: 'display:block' }, 'Source : ' + LI.source + '. CHARLIE ne devine jamais : confirme la bonne fiche (mémorisé pour les prochaines fois).'),
      LI.inconnus.concat(LI.ambigus).map((x) => h('div', { class: 'charlie-lg' }, h('div', {}, '#' + x.rang + ' ' + x.nom), (x.candidats || []).length ? h('div', { class: 'actions' }, x.candidats.map((c) => h('button', { class: 'btn sec', type: 'button', onclick: async () => { const A = await aliasLire(); A[T.nomCleExporte(x.nom)] = c.id; await ecrireMeta('charlieAlias', A); memoriser({ type: 'note', jour: auj, note: 'Rapprochement confirmé : ' + x.nom + ' → #' + c.id }); toast('Rapprochement mémorisé. Relance OPTIMISER.'); redessiner(); } }, c.nom + (c.sim ? ' (' + Math.round(c.sim * 100) + ' %)' : '')))) : h('small', { class: 'mut' }, 'Aucune fiche proche : à créer ou à corriger dans la base.'))),
      LI.repetitions.length ? h('small', { class: 'mut', style: 'display:block' }, 'Répétitions dans la feuille (conservées, à clarifier avec Laurent) : ' + LI.repetitions.map((r) => r.nom + ' (rangs ' + r.rangs.join(', ') + ')').join(' ; ')) : null) : null;
    let matin = null, soir = null;
    if (CC && etat && etat.plan && !hier) {
      try { const C0 = await contexte(false), M = CC.preparerMatin({ jour: auj, plan: etat.plan, clients: C0.clients, finance: C0.ctxFns.finance });
        matin = h('details', { class: 'carte' }, h('summary', {}, 'Préparation du matin : mes 3 actions'), M.troisActions.map((a) => h('div', { class: 'charlie-lg' }, h('strong', {}, a.ordre + '. ' + a.action), h('br'), h('small', { class: 'mut' }, 'Preuve : ' + a.preuve))),
          M.vigilance.length ? h('div', {}, h('small', { class: 'etiq' }, 'POINTS DE VIGILANCE'), M.vigilance.map((v) => h('small', { style: 'display:block' }, '⚠ ' + v))) : null,
          h('small', { class: 'mut', style: 'display:block' }, M.transition), h('small', { class: 'mut', style: 'display:block' }, M.avertissement),
          M.fiches.map((f) => h('details', {}, h('summary', {}, f.heure + ' ' + f.nom + (f.laurent ? ' · Laurent' : '')), h('small', { style: 'display:block' }, 'CA 12 mois : ' + f.resume.ca12 + ' · dernière facture : ' + f.resume.derniereFacture + ' · visites vues : ' + f.resume.visitesVues), f.vigilance.map((v) => h('small', { style: 'display:block' }, '⚠ ' + v)), h('small', { class: 'etiq' }, 'QUESTIONS À POSER'), f.questions.map((q) => h('small', { style: 'display:block' }, '• ' + q)), f.informationsManquantes.map((x) => h('small', { class: 'mut', style: 'display:block' }, 'ℹ ' + x)))),
          h('details', {}, h('summary', {}, 'Objections possibles (trames)'), M.objections.map((o) => h('div', {}, h('small', {}, '« ' + o.objection + ' » → ' + o.approche)))));
        if (etat.reel && etat.reel.length) { const B = CC.bilanSoir({ jour: auj, plan: etat.plan, reel: etat.reel, journal: await lireMeta('charlieJournal', null) });
          soir = h('details', { class: 'carte' }, h('summary', {}, 'Bilan du soir : prévu / réalisé'), h('small', { style: 'display:block' }, B.resultatsCommerciaux.visitesVues + ' vue(s), ' + B.resultatsCommerciaux.absents + ' absent(s) · devis et commandes : à saisir (non disponible)'),
            B.difficultes.map((d) => h('small', { style: 'display:block' }, '• ' + d)), B.relances.length ? h('small', { class: 'etiq' }, 'RELANCES À PRÉPARER') : null, B.relances.map((r) => h('small', { style: 'display:block' }, '• ' + (r.nom || '#' + r.garageId) + ' : ' + r.action)),
            B.ajustementsProposes.map((a) => h('small', { class: 'mut', style: 'display:block' }, '→ ' + a.message + ' (à valider)')), h('small', { class: 'mut', style: 'display:block' }, 'Journée suivante : ' + B.journeeSuivante)); }
      } catch (e) { /* aide à la décision : jamais bloquante */ }
    }
    const lecons = T.enseignements(await lireMeta('charlieJournal', null)).slice(0, 5);
    const appris_ = lecons.length ? h('details', { class: 'carte' }, h('summary', {}, 'Ce que CHARLIE a appris (' + lecons.length + ')'), lecons.map((l) => h('div', { class: 'charlie-lg' }, h('small', {}, '• ' + l.message + ' (n=' + l.n + ', ' + l.confiance + ')'))), h('small', { class: 'mut' }, 'Propositions seulement : rien n’est modifié sans ton accord.')) : null;
    if (rendu !== generationRendu || pageEnPause || location.hash !== '#/charlie') return;
    // L'ancien bouton est resté utilisable pendant les lectures. Garder son arrêt jusqu'au remplacement, sans await.
    arreterDictee(); dicteeRapport = null;
    cablerDictee(zoneRapport, bDicter);
    montrer('Ma tournée', encart, pastille, aConfirmer, entete, blocDialogue(), prop, attente, grille, zoneRapport, barre, liste, tot, bilan, matin, soir, objectif, appris_, reglages_, h('a', { class: 'btn sec', href: '#/tournee' }, 'Tournée habituelle (inchangée)'));
  }
  function bloc_proposition(etat, redessiner, occupe) {
    const p = etat.proposition;
    if (p.erreur || !p.plan) return h('div', { class: 'carte erreur', role: 'alert' }, h('strong', {}, 'CHARLIE n’a pas pu optimiser : '), p.erreur || 'aucun résultat', h('br'), h('small', {}, 'Ta tournée habituelle et la feuille de Laurent restent utilisables.'), (p.exclus || []).length ? h('p', { class: 'mut' }, 'À corriger : ' + p.exclus.map((e) => (e.nom || 'garage #' + e.id) + ' (' + e.raison + ')').join(', ')) : null);
    const auditKo = p.audit && !p.audit.ok, pl = p.plan, ecarts = pl.ecartsLaurent || [], mods = p.modifications || [];
    return h('div', { class: 'carte ' + (auditKo || p.statut === 'CONFLIT_A_RESOUDRE' ? 'alerte' : 'obj') },
      h('div', { class: 'elan-tete' }, h('strong', {}, p.evenement ? 'Nouvelle organisation proposée' : 'Proposition de CHARLIE'), h('span', { class: 'tag warn' }, 'À VALIDER')),
      auditKo ? h('p', {}, '⛔ Audit refusé : ' + p.audit.violations.map((v) => v.code).join(', ') + '. Rien n’est appliqué.') : null,
      p.statut === 'CONFLIT_A_RESOUDRE' ? h('p', {}, '⚠ Une visite obligatoire de Laurent ne tient pas : ' + pl.nonPlanifies.filter((n) => n.obligatoire).map((n) => n.nom + ' (' + n.raison + ')').join(' ; ')) : null,
      p.laurentInfo && p.laurentInfo.source ? h('small', { class: 'mut', style: 'display:block' }, 'Source : ' + p.laurentInfo.source) : null,
      p.laurentInfo && p.laurentInfo.statut ? h('small', { class: 'mut', style: 'display:block' }, 'Feuille de Laurent : ' + ({ passages_prevus_non_confirmes: 'prévision (passages non confirmés)', rotation_a_confirmer: 'rotation de décembre à confirmer (prévision)' }[p.laurentInfo.statut] || p.laurentInfo.statut)) : null,
      p.laurentInfo && (p.laurentInfo.alertes || []).map(a => h('small', { class: 'mut', style: 'display:block' }, a)),
      h('p', { class: 'mut' }, pl.ordre.length + ' visite(s) · ' + pl.totaux.km + ' km · conduite ' + fmtMin(pl.totaux.conduiteMin) + ' · fin ' + (pl.ordre.length ? pl.ordre[pl.ordre.length - 1].fin : '—') + ' · moteur ' + pl.moteur + (pl.referenceLaurent && pl.referenceLaurent.faisable ? ' · ordre de Laurent : ' + pl.referenceLaurent.km + ' km' : pl.referenceLaurent ? ' · ordre de Laurent infaisable tel quel' : '')),
      (pl.alertes || []).map((a) => h('small', { class: 'mut', style: 'display:block' }, 'ℹ ' + a)),
      pl.ordre.length ? h('details', {}, h('summary', {}, 'Visites proposées (' + pl.ordre.length + ')'),
        h('ol', {}, pl.ordre.map(o => h('li', {}, h('strong', {}, o.debut + ' · ' + o.nom), o.laurent ? ' · Laurent' : ' · Ajout CHARLIE')))) : null,

      ecarts.length || mods.length ? h('div', {}, h('small', { class: 'etiq' }, 'ÉCARTS À VALIDER'), ecarts.concat(mods).map((e) => h('div', {}, '• ' + libEcart(e)))) : h('p', { class: 'mut' }, 'Aucun écart avec la feuille de Laurent.'),
      (p.scenarios || []).length ? h('details', { open: true }, h('summary', {}, h('strong', {}, 'Journée surchargée : ' + p.scenarios.length + ' scénario(s) à valider avec Laurent')),
        h('small', { class: 'mut', style: 'display:block' }, 'Aucun n’est appliqué. La feuille de Laurent fait foi tant qu’il n’a pas donné son accord.'),
        p.scenarios.map((sc) => h('div', { class: 'charlie-lg' }, h('strong', {}, sc.titre), h('br'), h('small', {}, sc.resume && sc.resume.visites != null ? sc.resume.visites + ' visite(s) · ' + sc.resume.km + ' km · retour ' + (sc.resume.retour || '—') : (sc.resume && sc.resume.jour1 ? sc.resume.jour1.visites + ' visite(s) ce jour' : 'insuffisant')), (sc.modificationsLaurent || []).slice(0, 4).map((m) => h('small', { class: 'mut', style: 'display:block' }, '• ' + (m.nom ? m.nom + ' : ' : '') + m.detail)),
          sc.plan && sc.id !== 'A_PROGRAMME_LAURENT' ? h('button', { class: 'btn sec', type: 'button', onclick: async () => { if (!confirm('Ce scénario modifie la feuille de Laurent :\n' + (sc.modificationsLaurent || []).map((m) => '• ' + m.detail).join('\n') + '\n\nContinuer seulement si Laurent est d’accord. La proposition devra encore être validée.')) return; etat.proposition.plan = sc.plan; etat.proposition.statut = sc.plan.statut; etat.proposition.scenarioChoisi = sc.id; delete etat.proposition.scenarios; memoriser({ type: 'ecart_laurent', jour: etat.jour, motif: sc.id, ecarts: (sc.modificationsLaurent || []).length }); await sauverEtat(etat); redessiner(); } }, 'Choisir ce scénario') : null))) : null,
      (p.proches || []).length ? h('div', {}, h('small', { class: 'etiq' }, 'À PROXIMITÉ (vol d’oiseau)'), p.proches.map((x) => h('div', {}, '• ' + x.nom + ' · ' + x.distanceKm + ' km · score ' + x.score + ' (' + x.type.replace(/_/g, ' ') + ')'))) : null,
      h('details', {}, h('summary', {}, 'Détail des agents'), (p.trace || []).map((t) => h('div', {}, h('small', {}, t.agent + ' · ' + t.statut + ' · ' + t.resume)))),
      h('div', { class: 'actions' }, auditKo ? null : h('button', { class: 'btn gros vert', type: 'button', onclick: () => occupe(async () => { p.evenement ? await validerRecalcul(etat) : await valider(etat); toast('Tournée validée.'); }) }, '✔ VALIDER'),
        h('button', { class: 'btn sec', type: 'button', onclick: async () => { memoriser({ type: 'proposition_refusee', jour: etat.jour }); delete etat.proposition; await sauverEtat(etat); toast('Proposition refusée : programme inchangé.'); redessiner(); } }, 'Refuser')));
  }
  const libEcart = (e) => ({ LAURENT_RETIRE: () => '⚠ Visite de Laurent non planifiable : ' + (e.nom || e.garageId), AJOUT_CHARLIE: () => 'Ajout CHARLIE : ' + (e.nom || e.garageId), ORDRE_MODIFIE: () => 'Ordre de Laurent modifié pour réduire les trajets',
    RETIRE: () => 'Retiré (' + e.raison + ') : #' + e.garageId, ABANDONNE: () => 'Abandonné, ne tient plus : #' + e.garageId, AJOUTE: () => 'Ajouté : #' + e.garageId, REORDONNE: () => 'Ordre des visites restantes modifié' }[e.code] || (() => e.code))();
  function bloc_bilan(etat) {
    const c = T.comparerPrevuReel(etat.plan, etat.reel);
    return h('details', { class: 'carte' }, h('summary', {}, 'Prévu / réalisé : ' + c.vus + ' vu(s), ' + c.absents + ' absent(s) sur ' + c.prevus + ' prévus'),
      c.lignes.map((l) => h('div', { class: 'charlie-lg' }, h('small', {}, (l.nom || '#' + l.garageId) + ' · ' + l.resultat + (l.ecartArriveeMin != null ? ' · écart ' + (l.ecartArriveeMin > 0 ? '+' : '') + l.ecartArriveeMin + ' min' : '') + (l.dureeReelleMin != null && l.resultat === 'vu' ? ' · ' + l.dureeReelleMin + ' min (prévu ' + l.dureePrevueMin + ')' : '') + (l.horsPlan ? ' · hors plan' : '')))),
      h('small', { class: 'mut' }, c.ordreRespecte ? 'Ordre respecté.' : 'Ordre différent du plan.'), c.nonFaits.length ? h('small', { class: 'mut', style: 'display:block' }, 'Non faits : ' + c.nonFaits.map((n) => n.nom).join(', ')) : null);
  }
  function bloc_reglages(R, redessiner) {
    const champ = (cle, lib, type = 'text') => { const i = h('input', { type, value: R[cle] == null ? '' : R[cle], 'aria-label': lib, style: 'width:100%' }); i.onchange = async () => { const v = type === 'number' ? (i.value.trim() === '' ? null : Number(i.value)) : i.value.trim(); await ecrireMeta('charlieReglages', { ...(await lireMeta('charlieReglages', {})), [cle]: v }); toast('Enregistré.'); }; return h('label', {}, lib, i); };
    return h('details', { class: 'carte' }, h('summary', {}, 'Réglages CHARLIE'),
      h('small', { class: 'mut' }, 'Horaires et pause = hypothèses de départ, à ajuster. Les temps de trajet sont estimés.'),
      champ('debut', 'Début de journée (HH:MM)'), champ('fin', 'Fin de journée (HH:MM)'), champ('pauseDebut', 'Pause : au plus tôt'), champ('pauseFin', 'Pause : au plus tard'), champ('pauseMin', 'Durée de pause (min)', 'number'),
      h('details', {}, h('summary', {}, 'Durées de visite et priorités'), h('small', { class: 'mut' }, 'Vide = hypothèse 30 min, puis durées apprises de tes visites réelles (dès 2 visites par garage).'),
        champ('dureeVisiteMin', 'Durée générale d’une visite (min)', 'number'), champ('dureeProspectMin', 'Prospect (min)', 'number'), champ('dureeClientMin', 'Client (min)', 'number'), champ('dureeDevisMin', 'Devis à relancer (min)', 'number'), champ('dureeDormantMin', 'Client dormant (min)', 'number'),
        champ('caFort', 'CA 12 mois « fort » (€ HT)', 'number'), champ('caMoyen', 'CA 12 mois « moyen » (€ HT)', 'number'), champ('reachatJours', 'Réachat : jours depuis la dernière facture', 'number')),
      h('details', {}, h('summary', {}, 'Horaires par jour de la semaine'), h('small', { class: 'mut' }, 'Vide = horaires généraux. Ex. vendredi : fin 16:00.'),
        [[1, 'Lundi'], [2, 'Mardi'], [3, 'Mercredi'], [4, 'Jeudi'], [5, 'Vendredi']].map(([d, nom]) => h('div', { class: 'actions' }, h('span', { style: 'min-width:80px' }, nom), ['debut', 'fin'].map((k) => { const i = h('input', { type: 'text', placeholder: k === 'debut' ? 'début' : 'fin', value: ((R.jours || {})[d] || {})[k] || '', 'aria-label': nom + ' ' + k, style: 'width:80px' }); i.onchange = async () => { const r0 = await lireMeta('charlieReglages', {}), j = { ...(r0.jours || {}) }; j[d] = { ...(j[d] || {}), [k]: i.value.trim() }; if (!j[d][k]) delete j[d][k]; await ecrireMeta('charlieReglages', { ...r0, jours: j }); toast('Enregistré.'); }; return i; })))),
      h('p', { class: 'mut' }, 'Navigation : Waze.'),
      h('button', { class: 'btn sec', type: 'button', onclick: verifierAdresses }, 'Vérifier les adresses (confirmation demandée)'),
      h('button', { class: 'btn sec', type: 'button', onclick: exporterBureau }, 'Secours : exporter la tournée pour le Bureau (fichier)'));
  }

  // Export vers le cockpit Bureau : fichier local choisi par l'utilisateur (même canal que « Lien avec le PC »), aucun envoi réseau.
  async function exporterBureau() {
    const etat = await chargerEtat(); if (!etat || !etat.plan) { toast('Aucune tournée validée à exporter.', true); return; }
    const o = { schema: 'charlie-tournee/v1', jour: etat.jour, exporteLe: new Date().toISOString(), plan: { ...etat.plan, requete: undefined }, reel: etat.reel || [], faits: etat.faits || [], retires: etat.retires || [], depart: etat.depart || null };
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' })), download: 'charlie-tournee-' + etat.jour + '.json' }); document.body.appendChild(a); a.click(); a.remove(); toast('Fichier prêt : à ouvrir dans le cockpit Bureau.');
  }

  // Pendant une tournée, les prochains garages restent prioritaires sur le petit écran.
  const tourneeAvant = pageTournee;
  pageTournee = async function () {
    await tourneeAvant();
    if (location.hash === '#/tournee' && !app.querySelector('.charlie-entree')) {
      const lien = h('a', { class: 'btn gros charlie-entree', href: '#/charlie' }, '🧭 Tournée optimisée CHARLIE');
      const garages = app.querySelector('.t-liste');
      if (garages) garages.after(lien);
      else app.prepend(lien);
    }
  };
  window.ODICOLOR_CHARLIE = { ouvrir: pageCharlie };
})();
