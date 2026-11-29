/* ODICOLOR WORLD — MODÈLE (logique pure, testable sous Node). Une COUCHE de lecture au-dessus de bureau/ville/modele-commune.js : aucune donnée n'est écrite, aucune fiche n'est dupliquée
   (l'identifiant d'un établissement reste le `uid` du modèle : SIRET, code EBP ou référence de source). La représentation graphique est séparée des données métier :
   rien ici ne déplace, n'invente ni n'embellit une coordonnée, une commune ou un chiffre.
   Statut PRINCIPAL (une couleur) : client actif | prospect | client dormant | non qualifié. Risque et opportunité sont des INDICATEURS complémentaires (pastilles) qui n'écrasent jamais le statut.
   Chaque indicateur chiffré porte sa provenance : réel (source datée) | estimé | indisponible. Une absence d'information n'est jamais présentée comme une absence de potentiel. */
(function (racine) {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  const L0 = node ? require('../bureau-logique.js') : racine.BureauLogique;
  const STATUTS = Object.freeze({
    client_actif: { couleur: '#2FB86C', libelle: 'Client actif', icone: '●' },
    prospect: { couleur: '#3E86F0', libelle: 'Prospect', icone: '◆' },
    client_dormant: { couleur: '#F0952B', libelle: 'Client dormant', icone: '◐' },
    non_qualifie: { couleur: '#6E737B', libelle: 'Non qualifié', icone: '?' }
  });
  const BADGES = Object.freeze({
    risque: { couleur: '#D41F2B', libelle: 'Compte à risque', icone: '!' },
    opportunite: { couleur: '#9B5CF6', libelle: 'Opportunité prioritaire', icone: '★' }
  });
  const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  function statutPrincipal(e) {
    if (e.categorie === 'client') {
      if (e.dormant) return 'client_dormant';
      if (e.achat && e.achat.niveau === 'a_verifier' && e.qualification === 'a_verifier' && /dormant/i.test(e.achat.motif || '')) return 'client_dormant'; // dormant déclaré par Airtable, à vérifier
      return 'client_actif';
    }
    if (e.categorie === 'prospect') return 'prospect';
    return 'non_qualifie'; // « à qualifier » et « hors cible » : jamais classés concurrent, carrosserie ou client sans preuve
  }
  // Risque : seulement une information RÉELLE (compte bloqué dans l'export EBP). Aucun score de risque inventé.
  function risque(e) { const a = (e.alertes || []).find(x => x.type === 'compte_bloque'); return a ? { raison: 'Compte bloqué dans EBP', source: a.source, date: a.date || null } : null; }
  // Opportunité prioritaire (règle de départ, réglable) : prospect dont l'activité carrosserie est CONFIRMÉE (jamais « probable ») et sans aucune étape terrain enregistrée.
  function opportunite(e) {
    if (e.categorie !== 'prospect' || !e.activite || e.activite.valeur !== 'carrosserie' || e.activite.probable || e.etapeTerrain) return null;
    return { raison: 'Prospect carrosserie confirmé (' + e.activite.source + '), aucune visite enregistrée', source: e.activite.source };
  }
  const jamaisVisite = e => e.categorie === 'prospect' && e.portee === 'mes_garages' && !e.etapeTerrain;
  function enrichir(e) {
    const s = statutPrincipal(e), r = risque(e), o = opportunite(e);
    return { uid: e.uid, nom: e.nom.valeur, numero: e.numero, insee: e.insee, commune: e.commune, dep: e.dep, statut: s, risque: r, opportunite: o, jamaisVisite: jamaisVisite(e), portee: e.portee,
      segment: e.segment, activite: e.activite ? { valeur: e.activite.valeur, probable: !!e.activite.probable, source: e.activite.source } : null, source: e };
  }
  const score = x => (x.opportunite ? 4 : 0) + (x.risque ? 4 : 0) + (x.statut === 'client_dormant' ? 3 : 0) + (x.statut === 'prospect' && x.activite && x.activite.valeur === 'carrosserie' ? 1 : 0) + (x.portee === 'mes_garages' ? 0.5 : 0);
  function justification(x) {
    const t = [];
    if (x.opportunite) t.push(x.opportunite.raison);
    if (x.risque) t.push(x.risque.raison + (x.risque.date ? ' (' + x.risque.date + ')' : ''));
    if (x.statut === 'client_dormant') { const d = x.source.dormant || x.source.achat; t.push('Client dormant : ' + ((d && d.motif) || 'à vérifier')); }
    if (!t.length && x.statut === 'prospect') t.push('Prospect' + (x.activite ? ' ' + x.activite.valeur + (x.activite.probable ? ' (probable)' : '') : ''));
    return t.join(' ; ');
  }
  function resumerEtabs(liste) {
    const r = { total: liste.length, parStatut: { client_actif: 0, prospect: 0, client_dormant: 0, non_qualifie: 0 }, risques: 0, opportunites: 0, jamaisVisites: 0, mesGarages: 0, carrosseriesConfirmees: 0, carrosseriesProbables: 0 };
    for (const x of liste) {
      r.parStatut[x.statut]++; if (x.risque) r.risques++; if (x.opportunite) r.opportunites++; if (x.jamaisVisite) r.jamaisVisites++; if (x.portee === 'mes_garages') r.mesGarages++;
      if (x.activite && x.activite.valeur === 'carrosserie') { if (x.activite.probable) r.carrosseriesProbables++; else r.carrosseriesConfirmees++; }
    }
    r.couverturePct = r.total ? Math.round(r.mesGarages / r.total * 100) : null; // mes garages / établissements recensés (le recensement n'est pas une liste de carrosseries)
    return r;
  }
  /* Construit la vue WORLD : r = résultat de ModeleCommune.construire. Chaque établissement apparaît UNE fois (conservation vérifiable par `bilan`). */
  function construire(r) {
    const communes = new Map(), parUid = new Map(); let n = 0;
    for (const c of r.communes.values()) {
      const l = c.etablissements.map(enrichir); l.forEach(x => parUid.set(x.uid, x)); n += l.length;
      const res = resumerEtabs(l), top = l.map(x => ({ x, s: score(x) })).filter(o => o.s > 0).sort((a, b) => b.s - a.s || a.x.nom.localeCompare(b.x.nom)).slice(0, 5)
        .map(o => ({ uid: o.x.uid, nom: o.x.nom, statut: o.x.statut, risque: !!o.x.risque, opportunite: !!o.x.opportunite, raison: justification(o.x) }));
      communes.set(c.insee, { insee: c.insee, commune: c.commune, dep: c.dep, etabs: l, resume: res, prioritaires: top });
    }
    const deps = new Map();
    for (const c of communes.values()) { if (!deps.has(c.dep)) { const D = L0.depInfo(c.dep); deps.set(c.dep, { dep: c.dep, nom: D ? D.nom : c.dep, communes: [], etabs: [] }); } const d = deps.get(c.dep); d.communes.push(c); d.etabs.push(...c.etabs); }
    for (const d of deps.values()) { d.resume = resumerEtabs(d.etabs); d.communes.sort((a, b) => a.commune.localeCompare(b.commune)); }
    const tous = [...communes.values()].flatMap(c => c.etabs);
    return { arrete: r.arrete, communes, deps: [...deps.values()].sort((a, b) => a.dep.localeCompare(b.dep)), parUid, idf: resumerEtabs(tous), aClasser: r.aClasser.length, bilan: { placees: n, aClasser: r.aClasser.length, ecartees: r.ecartees.length, dansLeModele: r.bilan.etablissements, coherent: n + r.aClasser.length === r.bilan.etablissements } };
  }
  const indic = (valeur, statut, source, note) => ({ valeur: valeur == null ? null : valeur, statut, source: source || null, note: note || null }); // statut : reel | estime | indisponible
  /* Commandement commercial. Rien n'est affiché comme réel sans source : CA = factures EBP du mois de l'export (réel) ; marge, encaissements, impayés, potentiel, évolution = indisponibles tant que la donnée n'est pas fournie. */
  function commandement(w, opts = {}) {
    const arrete = (opts.arrete || w.arrete || '').slice(0, 10), objectif = Number.isFinite(opts.objectifMensuelEur) ? opts.objectifMensuelEur : null;
    // CA : JAMAIS recalculé ici. Un seul calcul dans le Bureau (bureau/ca-facture.js : factures − avoirs, sans doublon, périmètre IDF) est réutilisé tel quel, pour que les chiffres ne divergent pas.
    const c = opts.ca, ca = c && c.statut === 'renseigne' && Number.isFinite(c.totalCents) ? indic(Math.round(c.totalCents) / 100, 'reel', 'CA facturé HT ' + c.libelleMois + ' (export EBP du ' + (c.arrete || arrete) + ', avoirs déduits, calcul du Bureau)', c.nonAttribue && c.nonAttribue.cents ? 'Dont ' + (c.nonAttribue.cents / 100) + ' € non attribués à une commune' : null) : indic(null, 'indisponible', null, 'CA facturé non calculé (export EBP absent ou incomplet)');
    const I = w.idf;
    return {
      arrete, objectifMensuelEur: indic(objectif, objectif == null ? 'indisponible' : 'reel', objectif == null ? null : 'Objectif fixé par le propriétaire'),
      caMois: ca, progressionObjectifPct: ca.valeur != null && objectif ? indic(Math.round(ca.valeur / objectif * 100), 'reel', 'CA du mois / objectif') : indic(null, 'indisponible', null, 'CA du mois ou objectif manquant'),
      marge: indic(null, 'indisponible', null, 'Aucune donnée de coût d\'achat dans les exports chargés'),
      encaissements: indic(null, 'indisponible', null, 'Règlements EBP non chargés'), impayes: indic(null, 'indisponible', null, 'Échéancier EBP non chargé'),
      prospectsPrioritaires: indic(I.opportunites, 'reel', 'Règle : prospect carrosserie confirmé sans visite enregistrée'),
      potentielCommercial: indic(null, 'indisponible', null, 'Aucun potentiel mensuel renseigné : absence d\'information ≠ absence de potentiel'),
      garagesJamaisVisites: indic(I.jamaisVisites, 'reel', 'Aucune étape terrain enregistrée (≠ jamais passé : l\'absence de saisie ne prouve rien)'),
      clientsAReconquerir: indic(I.parStatut.client_dormant, 'reel', 'Dormants EBP + dormants déclarés Airtable (à vérifier)'),
      comptesARisque: indic(I.risques, 'reel', 'Comptes bloqués dans EBP'),
      couverture: indic(I.couverturePct, 'estime', 'Mes garages / établissements recensés', 'Le recensement 45.20A n\'est pas une liste de carrosseries'),
      evolutionPortefeuille: indic(null, 'indisponible', null, 'Aucun historique de portefeuille chargé')
    };
  }
  /* « Charlie, … » : réponses CALCULÉES à partir des données (pas un agent IA). Si l'agent ou la voix ne sont pas disponibles, ce mode manuel reste complet. */
  function interpreter(texte) {
    const t = norm(texte);
    if (/prepar\w* .*journee|ma journee/.test(t)) return 'journee';
    if (/prospects? .*prioritaires?|prioritaires? .*prospects?/.test(t)) return 'prospects';
    if (/(risque|perdre|reconquer|dormant)/.test(t)) return 'perdre';
    if (/(jamais|pas encore) .*visit|jamais .*vu/.test(t)) return 'jamais_visites';
    if (/(developper|augmenter|ou .*chiffre|ou .*ca\b)/.test(t)) return 'developper';
    return null;
  }
  function repondre(w, texte) {
    const intention = interpreter(texte), tous = [...w.parUid.values()];
    const fiche = x => ({ uid: x.uid, nom: x.nom, commune: x.commune, statut: x.statut, raison: justification(x) });
    const NOTE = 'Réponse calculée à partir des données chargées (pas un agent IA).';
    if (!intention) return { intention: null, titre: 'Demande non reconnue', note: 'Essaie : « montre-moi mes prospects prioritaires », « prépare ma journée de travail », « clients que je risque de perdre », « garages jamais visités », « où développer mon chiffre d\'affaires ».', lignes: [] };
    if (intention === 'journee') return { intention, titre: 'Ta journée de travail', note: 'La tournée officielle vient de la feuille de Laurent et du service CHARLIE : ODICOLOR WORLD ne la recalcule pas et ne la modifie pas.', action: { type: 'ouvrir_tournee' }, lignes: [] };
    if (intention === 'prospects') { const l = tous.filter(x => x.opportunite).sort((a, b) => a.commune.localeCompare(b.commune) || a.nom.localeCompare(b.nom)); return { intention, titre: 'Prospects prioritaires : ' + l.length, note: NOTE, lignes: l.slice(0, 30).map(fiche), uids: l.map(x => x.uid) }; }
    if (intention === 'perdre') { const l = tous.filter(x => x.risque || x.statut === 'client_dormant').sort((a, b) => score(b) - score(a) || a.nom.localeCompare(b.nom)); return { intention, titre: 'Clients à reconquérir ou à risque : ' + l.length, note: NOTE + ' Un dormant dont l\'historique est incomplet reste « à vérifier ».', lignes: l.slice(0, 30).map(fiche), uids: l.map(x => x.uid) }; }
    if (intention === 'jamais_visites') { const l = tous.filter(x => x.jamaisVisite).sort((a, b) => a.commune.localeCompare(b.commune)); return { intention, titre: 'Garages sans visite enregistrée : ' + l.length, note: NOTE + ' Aucune visite enregistrée ne veut pas dire jamais visité.', lignes: l.slice(0, 30).map(fiche), uids: l.map(x => x.uid) }; }
    const c = [...w.communes.values()].map(k => ({ k, v: k.resume.opportunites * 2 + k.resume.parStatut.client_dormant + k.resume.risques })).filter(o => o.v > 0).sort((a, b) => b.v - a.v || a.k.commune.localeCompare(b.k.commune)).slice(0, 8);
    return { intention, titre: 'Où chercher du chiffre d\'affaires', note: NOTE + ' Pistes d\'après les données, pas une prévision de CA.', lignes: c.map(o => ({ commune: o.k.commune, insee: o.k.insee, raison: o.k.resume.opportunites + ' opportunité(s) prioritaire(s), ' + o.k.resume.parStatut.client_dormant + ' client(s) dormant(s), ' + o.k.resume.risques + ' compte(s) à risque' })) };
  }
  const NR = 'Non renseigné';
  /* Résumé de lecture d'UNE fiche existante (même enregistrement : uid). Aucune valeur inventée : absent = « Non renseigné ». Action recommandée = règle explicite, jamais une promesse. */
  function resumeFiche(x) {
    const e = x.source, d = e.dernierAchat;
    let action = 'Aucune action recommandée par les données chargées.';
    if (x.risque) action = 'Vérifier le compte bloqué dans EBP avant toute visite ou relance.';
    else if (x.statut === 'client_dormant') action = 'Relancer ce client dormant' + (d ? ' (dernier achat le ' + d.date + ')' : ' (historique incomplet : vérifier d\'abord)') + '.';
    else if (x.opportunite) action = 'Planifier une première visite (prospect carrosserie confirmé, aucune visite enregistrée).';
    else if (x.statut === 'non_qualifie') action = 'Qualifier cet établissement avant toute démarche : activité et statut non confirmés.';
    return { uid: x.uid, nom: x.nom, commune: x.commune || NR, statut: x.statut, badges: [x.risque ? 'risque' : null, x.opportunite ? 'opportunite' : null].filter(Boolean),
      siret: e.siret ? e.siret.valeur : NR, contact: e.interlocuteur ? 'Un interlocuteur est enregistré (voir la fiche complète)' : NR,
      visites: e.etapeTerrain ? e.etapeTerrain.valeur + (e.etapeTerrain.date ? ' (' + e.etapeTerrain.date + ')' : '') : NR,
      derniereCommande: d ? d.date + ' (' + d.type + ' ' + d.no + ', export EBP du ' + d.exportDu + ')' : NR, chiffreAffaires: NR, relancePrevue: NR, produitsMarques: NR,
      sources: [...new Set(e.sources.map(z => z.source))], avertissements: e.avertissements || [], actionRecommandee: action };
  }
  const api = { resumeFiche, STATUTS, BADGES, statutPrincipal, risque, opportunite, jamaisVisite, construire, commandement, interpreter, repondre, justification, norm };
  if (node) module.exports = api; else racine.WorldModele = api;
})(typeof self !== 'undefined' ? self : this);
